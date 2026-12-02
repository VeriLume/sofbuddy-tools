import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEntities } from "./maplib.mjs";
import {
  boxBrush,
  entity,
  pointEntity,
  serializeMap,
} from "./mapgen.mjs";

const DEFAULT_TEXTURES = {
  floor: "armory/1_concrete_floor",
  wall: "armory/1_concrete_floor2",
  ceiling: "armory/1_concrete_floor2",
};
const VALID_TEXTURE = /^[A-Za-z0-9_./-]+$/;
const SIDES = ["north", "east", "south", "west"];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function vector(value, label) {
  assert(
    Array.isArray(value) &&
      value.length === 3 &&
      value.every((part) => Number.isFinite(Number(part))),
    `${label} must be a three-number array`
  );
  return value.map(Number);
}

function snap(value, grid) {
  return Math.round(value / grid) * grid;
}

function texture(value, label) {
  const result = value || DEFAULT_TEXTURES[label];
  assert(typeof result === "string" && VALID_TEXTURE.test(result), `${label} texture is invalid`);
  return result;
}

function box(min, max, material) {
  if (max.some((value, axis) => value - min[axis] <= 0.001)) return null;
  return boxBrush(min, max, material);
}

function overlap(a0, a1, b0, b1) {
  return Math.max(a0, b0) < Math.min(a1, b1);
}

function opposite(side) {
  return { north: "south", east: "west", south: "north", west: "east" }[side];
}

function wallOpenings(room, side, connectionDefs, rooms, grid) {
  const result = [];
  for (const connection of connectionDefs) {
    let otherId;
    let roomSide;
    if (connection.from === room.id) {
      otherId = connection.to;
      roomSide = connection.side;
    } else if (connection.to === room.id) {
      otherId = connection.from;
      roomSide = opposite(connection.side);
    } else {
      continue;
    }
    if (roomSide !== side) continue;

    const other = rooms.get(otherId);
    const horizontalAxis = side === "east" || side === "west" ? 1 : 0;
    const roomMin = room.min[horizontalAxis];
    const roomMax = room.max[horizontalAxis];
    const otherMin = other.min[horizontalAxis];
    const otherMax = other.max[horizontalAxis];
    const low = Math.max(roomMin, otherMin);
    const high = Math.min(roomMax, otherMax);
    const width = snap(Number(connection.width ?? 128), grid);
    const offset = snap(Number(connection.offset ?? 0), grid);
    const height = snap(Number(connection.height ?? 128), grid);
    const center = snap((low + high) / 2 + offset, grid);
    const start = center - width / 2;
    const end = center + width / 2;
    assert(width > 0 && height > 0, "connection width and height must be positive");
    assert(start >= low && end <= high, `connection ${connection.from} -> ${connection.to} does not fit its shared wall`);
    assert(height < room.max[2] - room.min[2], "connection must leave solid wall above the opening");
    result.push({ start, end, height });
  }
  result.sort((a, b) => a.start - b.start);
  for (let index = 1; index < result.length; index++) {
    assert(result[index - 1].end <= result[index].start, `overlapping ${side} doorways in room ${room.id}`);
  }
  return result;
}

function wallBrushes(room, side, openings, material, thickness) {
  const [x0, y0, z0] = room.min;
  const [x1, y1, z1] = room.max;
  const horizontalAxis = side === "east" || side === "west" ? 1 : 0;
  const start = room.min[horizontalAxis];
  const end = room.max[horizontalAxis];
  const brushes = [];
  let cursor = start;
  const append = (from, to) => {
    let min;
    let max;
    if (side === "west") {
      min = [x0 - thickness, from, z0];
      max = [x0, to, z1];
    } else if (side === "east") {
      min = [x1, from, z0];
      max = [x1 + thickness, to, z1];
    } else if (side === "south") {
      min = [from, y0 - thickness, z0];
      max = [to, y0, z1];
    } else {
      min = [from, y1, z0];
      max = [to, y1 + thickness, z1];
    }
    const brush = box(min, max, material);
    if (brush) brushes.push(brush);
  };
  for (const opening of openings) {
    append(cursor, opening.start);
    if (opening.height < z1 - z0) {
      const minZ = z0 + opening.height;
      const min =
        side === "west"
          ? [x0 - thickness, opening.start, minZ]
          : side === "east"
            ? [x1, opening.start, minZ]
            : side === "south"
              ? [opening.start, y0 - thickness, minZ]
              : [opening.start, y1, minZ];
      const max =
        side === "west"
          ? [x0, opening.end, z1]
          : side === "east"
            ? [x1 + thickness, opening.end, z1]
            : side === "south"
              ? [opening.end, y0, z1]
              : [opening.end, y1 + thickness, z1];
      const header = box(min, max, material);
      if (header) brushes.push(header);
    }
    cursor = opening.end;
  }
  append(cursor, end);
  return brushes;
}

function normalizeRooms(blueprint, grid) {
  assert(Array.isArray(blueprint.rooms) && blueprint.rooms.length > 0, "blueprint needs at least one room");
  const rooms = new Map();
  for (const input of blueprint.rooms) {
    assert(input && typeof input === "object", "each room must be an object");
    assert(typeof input.id === "string" && input.id.trim(), "each room needs a non-empty id");
    assert(!rooms.has(input.id), `duplicate room id: ${input.id}`);
    const rawMin = vector(input.bounds?.min, `room ${input.id} bounds.min`);
    const rawMax = vector(input.bounds?.max, `room ${input.id} bounds.max`);
    const min = rawMin.map((value) => snap(value, grid));
    const max = rawMax.map((value) => snap(value, grid));
    assert(
      max.every((value, axis) => value > min[axis]),
      `room ${input.id} has zero or negative size after grid snapping`
    );
    rooms.set(input.id, {
      id: input.id,
      min,
      max,
      floorTexture: texture(input.floorTexture, "floor"),
      wallTexture: texture(input.wallTexture, "wall"),
      ceilingTexture: texture(input.ceilingTexture, "ceiling"),
    });
  }
  const entries = Array.from(rooms.values());
  for (let first = 0; first < entries.length; first++) {
    for (let second = first + 1; second < entries.length; second++) {
      const a = entries[first];
      const b = entries[second];
      const overlapsAllAxes = [0, 1, 2].every(
        (axis) => overlap(a.min[axis], a.max[axis], b.min[axis], b.max[axis])
      );
      assert(!overlapsAllAxes, `rooms ${a.id} and ${b.id} overlap`);
    }
  }
  return rooms;
}

function validateConnections(connectionDefs, rooms, grid) {
  assert(Array.isArray(connectionDefs || []), "connections must be an array");
  const graph = new Map(Array.from(rooms.keys(), (id) => [id, []]));
  for (const connection of connectionDefs || []) {
    assert(connection && typeof connection === "object", "each connection must be an object");
    const a = rooms.get(connection.from);
    const b = rooms.get(connection.to);
    assert(a && b && a !== b, "each connection must join two different existing rooms");
    assert(SIDES.includes(connection.side), `invalid connection side: ${connection.side}`);
    assert(a.min[2] === b.min[2], "connected rooms must have the same floor elevation");
    if (connection.side === "east") {
      assert(a.max[0] === b.min[0], `rooms ${a.id} and ${b.id} do not touch east/west`);
    } else if (connection.side === "west") {
      assert(a.min[0] === b.max[0], `rooms ${a.id} and ${b.id} do not touch west/east`);
    } else if (connection.side === "north") {
      assert(a.max[1] === b.min[1], `rooms ${a.id} and ${b.id} do not touch north/south`);
    } else {
      assert(a.min[1] === b.max[1], `rooms ${a.id} and ${b.id} do not touch south/north`);
    }
    const axis = connection.side === "east" || connection.side === "west" ? 1 : 0;
    assert(
      overlap(a.min[axis], a.max[axis], b.min[axis], b.max[axis]),
      `rooms ${a.id} and ${b.id} have no shared wall span`
    );
    assert(
      overlap(a.min[2], a.max[2], b.min[2], b.max[2]),
      `rooms ${a.id} and ${b.id} have no shared vertical span`
    );
    const width = snap(Number(connection.width ?? 128), grid);
    const height = snap(Number(connection.height ?? 128), grid);
    assert(
      Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0,
      "connection width and height must be positive numbers"
    );
    graph.get(a.id).push(b.id);
    graph.get(b.id).push(a.id);
  }
  const visited = new Set();
  const pending = [rooms.keys().next().value];
  while (pending.length) {
    const id = pending.pop();
    if (visited.has(id)) continue;
    visited.add(id);
    pending.push(...graph.get(id));
  }
  assert(visited.size === rooms.size, "all rooms must be connected by doorways");
}

function prefabBrushes(placement, catalog, grid, options) {
  assert(placement && typeof placement === "object", "each prefab placement must be an object");
  const prefab = catalog.find((item) => item.name === placement.id);
  assert(prefab, `unknown prefab id: ${placement.id}`);
  assert(Array.isArray(prefab.brushes), `prefab ${placement.id} has no structured brush data`);
  assert(
    Array.isArray(prefab.size) &&
      prefab.size.length === 3 &&
      prefab.size.every((value) => Number.isFinite(Number(value)) && Number(value) >= 0),
    `prefab ${placement.id} has invalid dimensions`
  );
  const origin = vector(placement.origin, `prefab ${placement.id} origin`).map((value) =>
    snap(value, grid)
  );
  const rotation = Number(placement.rotation || 0);
  assert([0, 90, 180, 270].includes(rotation), `prefab ${placement.id} rotation must be 0/90/180/270`);
  const [width, depth] = prefab.size;
  const [sizeX, sizeY, sizeZ] =
    rotation === 90 || rotation === 270
      ? [depth, width, prefab.size[2]]
      : [width, depth, prefab.size[2]];
  const contained = Array.from(options.rooms.values()).some(
    (room) =>
      origin[0] >= room.min[0] &&
      origin[1] >= room.min[1] &&
      origin[2] >= room.min[2] &&
      origin[0] + sizeX <= room.max[0] &&
      origin[1] + sizeY <= room.max[1] &&
      origin[2] + sizeZ <= room.max[2]
  );
  assert(contained, `prefab ${placement.id} must fit inside a room`);
  const rotate = ([x, y]) => {
    if (rotation === 90) return [depth - y, x];
    if (rotation === 180) return [width - x, depth - y];
    if (rotation === 270) return [y, width - x];
    return [x, y];
  };
  return prefab.brushes.map((brush) => {
    assert(Array.isArray(brush.sides) && brush.sides.length >= 4, `prefab ${placement.id} has an invalid brush`);
    const sides = brush.sides.map((side) => {
      assert(
        typeof side.texture === "string" && VALID_TEXTURE.test(side.texture),
        `prefab ${placement.id} has an invalid texture`
      );
      assert(
        Array.isArray(side.points) &&
          side.points.length === 3 &&
          side.points.every(
            (point) =>
              Array.isArray(point) &&
              point.length === 3 &&
              point.every((value) => Number.isFinite(Number(value)))
          ),
        `prefab ${placement.id} has invalid plane points`
      );
      assert(
        Array.isArray(side.numbers) && side.numbers.length >= 5 &&
          side.numbers.every((value) => Number.isFinite(Number(value))),
        `prefab ${placement.id} has invalid side texture fields`
      );
      const points = side.points.map((point) => {
        const [x, y] = rotate(point);
        return [origin[0] + x, origin[1] + y, origin[2] + point[2]];
      });
      return `${points
        .map((point) => `( ${point.map((value) => Number(value.toFixed(4))).join(" ")} )`)
        .join(" ")} ${side.texture} ${side.numbers.join(" ")}`;
    });
    return `{\n${sides.join("\n")}\n}`;
  });
}

export function buildBlueprint(blueprint, options = {}) {
  assert(blueprint && typeof blueprint === "object", "blueprint must be a JSON object");
  assert(
    blueprint.world == null ||
      (typeof blueprint.world === "object" && !Array.isArray(blueprint.world)),
    "world must be a JSON object"
  );
  assert(
    blueprint.entities == null || Array.isArray(blueprint.entities),
    "entities must be an array"
  );
  assert(
    blueprint.prefabs == null || Array.isArray(blueprint.prefabs),
    "prefabs must be an array"
  );
  const grid = Number(blueprint.grid || 16);
  const thickness = snap(Number(blueprint.wallThickness || 32), grid);
  assert(Number.isFinite(grid) && grid > 0, "grid must be a positive number");
  assert(Number.isFinite(thickness) && thickness > 0, "wallThickness must be positive");
  const rooms = normalizeRooms(blueprint, grid);
  const connections = blueprint.connections || [];
  validateConnections(connections, rooms, grid);

  const brushes = [];
  for (const room of rooms.values()) {
    const [x0, y0, z0] = room.min;
    const [x1, y1, z1] = room.max;
    brushes.push(box([x0, y0, z0 - thickness], [x1, y1, z0], room.floorTexture));
    brushes.push(box([x0, y0, z1], [x1, y1, z1 + thickness], room.ceilingTexture));
    for (const side of SIDES) {
      brushes.push(
        ...wallBrushes(
          room,
          side,
          wallOpenings(room, side, connections, rooms, grid),
          room.wallTexture,
          thickness
        )
      );
    }
  }

  const prefabCatalog = options.prefabCatalog || [];
  for (const placement of blueprint.prefabs || []) {
    brushes.push(...prefabBrushes(placement, prefabCatalog, grid, { rooms }));
  }
  const entities = (blueprint.entities || []).map((item) => {
    assert(item && typeof item === "object", "each entity must be an object");
    assert(typeof item.classname === "string" && item.classname, "each entity needs a classname");
    assert(item.classname.toLowerCase() !== "worldspawn", "worldspawn is defined by blueprint.world");
    const keys = item.keys || {};
    assert(typeof keys === "object" && !Array.isArray(keys), "entity keys must be an object");
    assert(!Object.hasOwn(keys, "classname"), "set classname on the entity, not entity.keys");
    if (item.origin) {
      return pointEntity(item.classname, vector(item.origin, `${item.classname} origin`), item.angle, keys);
    }
    return entity(item.classname, keys);
  });
  const world = { ...(blueprint.world || {}), classname: "worldspawn" };
  const text = serializeMap({
    world,
    brushes: brushes.filter(Boolean),
    entities,
  });
  const parsed = parseEntities(text);
  assert(parsed.errors.length === 0, `generated map failed parsing: ${parsed.errors.join("; ")}`);
  return {
    text,
    stats: {
      rooms: rooms.size,
      connections: connections.length,
      brushes: brushes.filter(Boolean).length,
      entities: entities.length,
      prefabPlacements: (blueprint.prefabs || []).length,
    },
  };
}

function usage() {
  console.log(
    "Usage: node map-lab/tools/blueprint-map.mjs <blueprint.json> --out <map.map> [--prefabs catalog.json] [--force]"
  );
}

function main() {
  const args = process.argv.slice(2);
  if (!args.length || args.includes("--help") || args.includes("-h")) {
    usage();
    if (!args.length) process.exitCode = 1;
    return;
  }
  const input = args[0];
  let output;
  let catalogPath;
  let force = false;
  for (let index = 1; index < args.length; index++) {
    if (args[index] === "--out") output = args[++index];
    else if (args[index] === "--prefabs") {
      catalogPath = args[++index];
      assert(catalogPath, "--prefabs requires a catalog path");
    }
    else if (args[index] === "--force") force = true;
    else throw new Error(`unknown option: ${args[index]}`);
  }
  assert(output, "--out is required");
  const inputPath = path.resolve(input);
  const outputPath = path.resolve(output);
  assert(path.extname(inputPath).toLowerCase() === ".json", "blueprint input must be JSON");
  assert(path.extname(outputPath).toLowerCase() === ".map", "output must have a .map extension");
  assert(force || !fs.existsSync(outputPath), `output already exists (use --force): ${outputPath}`);
  const blueprint = JSON.parse(fs.readFileSync(inputPath, "utf8"));
  const selectedCatalogPath = catalogPath
    ? path.resolve(catalogPath)
    : blueprint.prefabCatalog
      ? path.resolve(path.dirname(inputPath), blueprint.prefabCatalog)
      : null;
  const prefabCatalog = selectedCatalogPath
    ? JSON.parse(fs.readFileSync(selectedCatalogPath, "utf8"))
    : [];
  assert(Array.isArray(prefabCatalog), "prefab catalog must be a JSON array");
  const { text, stats } = buildBlueprint(blueprint, { prefabCatalog });
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, text, { flag: force ? "w" : "wx" });
  console.log(`wrote ${outputPath} (${stats.rooms} rooms, ${stats.connections} connections, ${stats.brushes} brushes)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error.message || error);
    process.exitCode = 1;
  }
}
