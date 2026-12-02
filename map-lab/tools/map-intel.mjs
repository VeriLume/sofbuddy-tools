import fs from "node:fs";
import path from "node:path";
import {
  EXAMPLES_DIR,
  REPO_ROOT,
  brushVertices,
  classnameOf,
  entityKeys,
  originOf,
  parseEntities,
  planeFromSide,
  slug,
  walkFiles,
} from "./maplib.mjs";

const EPSILON = 0.05;

function boundsOf(points) {
  if (!points.length) return null;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const point of points) {
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], point[axis]);
      max[axis] = Math.max(max[axis], point[axis]);
    }
  }
  return { min, max };
}

function sideNormal(side) {
  const plane = planeFromSide(side);
  return plane?.normal || null;
}

function textureRole(side, bounds) {
  const normal = sideNormal(side);
  if (!normal) return null;
  if (Math.abs(normal[2]) > 0.9) {
    const z = side.points[0][2];
    if (Math.abs(z - bounds.max[2]) <= EPSILON) return "floor";
    if (Math.abs(z - bounds.min[2]) <= EPSILON) return "ceiling";
  }
  return Math.abs(normal[2]) < 0.1 ? "wall" : "angled";
}

function median(values) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function nearestLightSpacing(origins) {
  const nearest = origins.flatMap((origin, index) => {
    let distance = Infinity;
    for (let other = 0; other < origins.length; other++) {
      if (other === index) continue;
      distance = Math.min(distance, Math.hypot(...origin.map((value, axis) => value - origins[other][axis])));
    }
    return Number.isFinite(distance) ? [distance] : [];
  });
  return median(nearest);
}

function increment(record, key, amount = 1) {
  record[key] = (record[key] || 0) + amount;
}

function convexHull(points) {
  const sorted = points
    .map(([x, y]) => [x, y])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .filter(
      (point, index, list) =>
        index === 0 ||
        Math.abs(point[0] - list[index - 1][0]) > EPSILON ||
        Math.abs(point[1] - list[index - 1][1]) > EPSILON
    );
  if (sorted.length < 3) return sorted;
  const turn = (o, a, b) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const point of sorted) {
    while (lower.length > 1 && turn(lower.at(-2), lower.at(-1), point) <= EPSILON) {
      lower.pop();
    }
    lower.push(point);
  }
  const upper = [];
  for (const point of sorted.slice().reverse()) {
    while (upper.length > 1 && turn(upper.at(-2), upper.at(-1), point) <= EPSILON) {
      upper.pop();
    }
    upper.push(point);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function xml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function floorLevels(brushes) {
  const candidates = [];
  for (const { brush, bounds } of brushes) {
    if (!bounds) continue;
    for (const side of brush.sides) {
      const normal = sideNormal(side);
      if (!normal || Math.abs(normal[2]) < 0.999) continue;
      const z = side.points[0][2];
      if (Math.abs(z - bounds.max[2]) <= EPSILON) candidates.push(z);
    }
  }
  const levels = [];
  for (const value of candidates.sort((a, b) => a - b)) {
    if (!levels.some((level) => Math.abs(level - value) <= 1)) levels.push(value);
  }
  return levels.slice(0, 8);
}

export function renderFloorplanSvg(report, z, options = {}) {
  const width = options.width || 960;
  const height = options.height || 720;
  const bounds = report.bounds;
  const minX = bounds?.min[0] ?? -512;
  const minY = bounds?.min[1] ?? -512;
  const spanX = Math.max(1, (bounds?.max[0] ?? 512) - minX);
  const spanY = Math.max(1, (bounds?.max[1] ?? 512) - minY);
  const padding = 32;
  const scale = Math.min((width - padding * 2) / spanX, (height - padding * 2) / spanY);
  const offsetX = (width - spanX * scale) / 2;
  const offsetY = (height - spanY * scale) / 2;
  const project = ([x, y]) => [offsetX + (x - minX) * scale, height - offsetY - (y - minY) * scale];
  const polygons = report.brushes
    .filter(({ bounds: box }) => box && z >= box.min[2] - EPSILON && z <= box.max[2] + EPSILON)
    .map(({ vertices }) => convexHull(vertices.map(([x, y]) => [x, y])))
    .filter((polygon) => polygon.length >= 3)
    .map((polygon) => {
      const points = polygon.map(project).map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
      return `<polygon points="${points}" fill="#70777e" stroke="#25292d" stroke-width="1"/>`;
    });
  const markers = report.entities.flatMap(({ origin, classname }) => {
    if (!origin || Math.abs(origin[2] - z) > 128) return [];
    const color = classname.includes("spawn")
      ? "#32c66a"
      : classname.startsWith("item_")
        ? "#ed5148"
        : classname === "light"
          ? "#ffd34e"
          : null;
    if (!color) return [];
    const [x, y] = project(origin);
    const radius = classname.includes("spawn") ? 4 : 3;
    return [`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${radius}" fill="${color}"/>`];
  });
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="100%" height="100%" fill="#f3f4f5"/>`,
    `<text x="20" y="28" font-family="sans-serif" font-size="16" fill="#222">${xml(report.name)} — z=${z}</text>`,
    ...polygons,
    ...markers,
    `</svg>`,
  ].join("\n");
}

function extractPrefabs(source, entities) {
  const prefabs = [];
  let groupIndex = 0;
  for (const entity of entities) {
    if (classnameOf(entity) !== "func_group" || !entity.brushes.length) continue;
    groupIndex++;
    const brushes = entity.brushes.map((brush) => ({
      brush,
      vertices: brushVertices(brush),
    }));
    const bounds = boundsOf(brushes.flatMap(({ vertices }) => vertices));
    if (!bounds) continue;
    const origin = bounds.min;
    const sourceStem = source.replace(/\.[^.]+$/, "").replace(/[\\/]/g, "-");
    const name = slug(
      `${sourceStem}-${entityKeys(entity).targetname || `group-${groupIndex}`}`
    );
    const normalizedBrushes = brushes.map(({ brush }) => ({
      sides: brush.sides.map((side) => ({
        points: side.points.map((point) =>
          point.map((value, axis) => Number((value - origin[axis]).toFixed(4)))
        ),
        texture: side.texture,
        numbers: side.numbers,
      })),
    }));
    const mapBrushes = brushes.map(({ brush }) => {
      const sides = brush.sides.map((side) => {
        const points = side.points
          .map((point) =>
            `( ${point.map((value, axis) => Number((value - origin[axis]).toFixed(4))).join(" ")} )`
          )
          .join(" ");
        return `${points} ${side.texture} ${side.numbers.join(" ")}`;
      });
      return `{\n${sides.join("\n")}\n}`;
    });
    prefabs.push({
      name,
      source,
      origin,
      size: bounds.max.map((value, axis) => value - origin[axis]),
      brushCount: brushes.length,
      brushes: normalizedBrushes,
      mapBrushes,
    });
  }
  return prefabs;
}

export function analyzeMapText(text, source = "map") {
  const parsed = parseEntities(text);
  const brushRecords = [];
  const entities = [];
  const entityCounts = {};
  const textureRoles = { floor: {}, wall: {}, ceiling: {}, angled: {} };
  const lightValues = [];
  const lightColors = {};
  const lightOrigins = [];
  const world = {};
  const prefabEntities = [];

  for (const entity of parsed.entities) {
    const classname = classnameOf(entity);
    const keys = entityKeys(entity);
    increment(entityCounts, classname || "(missing)");
    if (classname === "worldspawn") Object.assign(world, keys);
    const origin = originOf(entity);
    entities.push({ entity, classname, origin });
    if (classname === "light" && Number.isFinite(Number(keys.light))) {
      lightValues.push(Number(keys.light));
    }
    if (classname === "light") {
      if (origin) lightOrigins.push(origin);
      if (keys._color) increment(lightColors, keys._color);
    }
    if (classname === "func_group") prefabEntities.push(entity);
    for (const brush of entity.brushes) {
      const vertices = brushVertices(brush);
      const bounds = boundsOf(vertices);
      brushRecords.push({ brush, vertices, bounds, classname });
      if (bounds) {
        for (const side of brush.sides) {
          const role = textureRole(side, bounds);
          if (role) increment(textureRoles[role], side.texture);
        }
      }
    }
  }
  for (const brush of parsed.orphanBrushes) {
    const vertices = brushVertices(brush);
    const bounds = boundsOf(vertices);
    brushRecords.push({ brush, vertices, bounds, classname: "worldspawn" });
    if (bounds) {
      for (const side of brush.sides) {
        const role = textureRole(side, bounds);
        if (role) increment(textureRoles[role], side.texture);
      }
    }
  }

  const bounds = boundsOf(brushRecords.flatMap(({ vertices }) => vertices));
  const dimensions = brushRecords
    .map(({ bounds: box }) =>
      box ? box.max.map((value, axis) => value - box.min[axis]) : null
    )
    .filter(Boolean);
  const levels = floorLevels(brushRecords);
  const name = path.basename(source, path.extname(source));
  const report = {
    name,
    source,
    bounds,
    brushCount: brushRecords.length,
    validBrushCount: brushRecords.filter(({ bounds: box }) => box).length,
    floorLevels: levels,
    entities: entities.map(({ entity, classname, origin }) => ({ entity, classname, origin })),
    entityCounts,
    textureRoles,
    lightValues,
    lightColors,
    lightSpacing: nearestLightSpacing(lightOrigins),
    world,
    dimensions,
    brushes: brushRecords,
    prefabs: extractPrefabs(source, prefabEntities),
    parseErrors: parsed.errors,
  };
  const dna = {
    name,
    source,
    bounds,
    brushCount: report.brushCount,
    floorLevels: levels,
    entities: entityCounts,
    textures: Object.fromEntries(
      Object.entries(textureRoles).map(([role, textures]) => [
        role,
        Object.entries(textures).sort((a, b) => b[1] - a[1]).slice(0, 6),
      ])
    ),
    typicalBrushSize: [0, 1, 2].map((axis) => median(dimensions.map((size) => size[axis]))),
    lights: {
      count: lightValues.length,
      median: median(lightValues),
      range: lightValues.length ? [Math.min(...lightValues), Math.max(...lightValues)] : null,
      colors: Object.entries(lightColors).sort((a, b) => b[1] - a[1]).slice(0, 6),
      medianNearestSpacing: report.lightSpacing,
    },
    world: Object.fromEntries(
      ["sky", "_sun_light", "_sun_color", "_sun_ambient", "_sun_diffuse"]
        .filter((key) => world[key] != null)
        .map((key) => [key, world[key]])
    ),
    parseErrors: parsed.errors,
  };
  return { report, dna };
}

export function buildStyleBible(results) {
  const textureRoles = { floor: {}, wall: {}, ceiling: {}, angled: {} };
  const entityCounts = {};
  const allDimensions = [[], [], []];
  const lights = [];
  const lightColors = {};
  const lightSpacing = [];
  for (const { report } of results) {
    for (const role of Object.keys(textureRoles)) {
      for (const [texture, count] of Object.entries(report.textureRoles[role])) {
        increment(textureRoles[role], texture, count);
      }
    }
    for (const [classname, count] of Object.entries(report.entityCounts)) {
      increment(entityCounts, classname, count);
    }
    for (const size of report.dimensions) {
      for (let axis = 0; axis < 3; axis++) allDimensions[axis].push(size[axis]);
    }
    lights.push(...report.lightValues);
    for (const [color, count] of Object.entries(report.lightColors)) {
      increment(lightColors, color, count);
    }
    if (report.lightSpacing != null) lightSpacing.push(report.lightSpacing);
  }
  return {
    sourceMapCount: results.length,
    geometryAvailable: true,
    textureRoles: Object.fromEntries(
      Object.entries(textureRoles).map(([role, textures]) => [
        role,
        Object.entries(textures).sort((a, b) => b[1] - a[1]).slice(0, 20),
      ])
    ),
    entityCounts: Object.fromEntries(
      Object.entries(entityCounts).sort((a, b) => b[1] - a[1])
    ),
    typicalBrushSize: allDimensions.map(median),
    lights: {
      count: lights.length,
      median: median(lights),
      range: lights.length ? [Math.min(...lights), Math.max(...lights)] : null,
      colors: Object.entries(lightColors).sort((a, b) => b[1] - a[1]).slice(0, 12),
      medianNearestSpacing: median(lightSpacing),
    },
    caveat:
      "Computed only from available .map sources; BSP-only references are excluded.",
  };
}

export function expandMapSources(inputs) {
  if (inputs == null) {
    return walkFiles(EXAMPLES_DIR, { extSet: new Set([".map"]) });
  }
  const files = [];
  for (const input of inputs) {
    const abs = path.resolve(input);
    if (!fs.existsSync(abs)) throw new Error(`map source not found: ${input}`);
    const stat = fs.statSync(abs);
    if (stat.isDirectory()) {
      files.push(...walkFiles(abs, { extSet: new Set([".map"]) }));
    } else if (stat.isFile() && path.extname(abs).toLowerCase() === ".map") {
      files.push(abs);
    } else {
      throw new Error(`expected a .map file or directory: ${input}`);
    }
  }
  return Array.from(new Set(files)).sort();
}

export function distillMapFiles(inputs) {
  return expandMapSources(inputs).map((file) => {
    let relative = path.relative(EXAMPLES_DIR, file);
    if (relative.startsWith("..")) {
      relative = path.relative(REPO_ROOT, file);
      if (relative.startsWith("..")) relative = path.basename(file);
    }
    const source = relative.split(path.sep).join("/");
    return analyzeMapText(fs.readFileSync(file, "utf8"), source);
  });
}

export function writeDistillation(results, outputDir) {
  fs.mkdirSync(outputDir, { recursive: true });
  const prefabCatalog = [];
  for (const { report, dna } of results) {
    const stem = slug(report.source.replace(/\.[^.]+$/, ""));
    fs.writeFileSync(path.join(outputDir, `${stem}.dna.json`), `${JSON.stringify(dna, null, 2)}\n`);
    fs.writeFileSync(
      path.join(outputDir, `${stem}.prefabs.json`),
      `${JSON.stringify(report.prefabs, null, 2)}\n`
    );
    prefabCatalog.push(...report.prefabs);
    for (const z of report.floorLevels) {
      fs.writeFileSync(
        path.join(outputDir, `${stem}.z${String(z).replace("-", "m")}.svg`),
        renderFloorplanSvg(report, z)
      );
    }
  }
  const styleBible = buildStyleBible(results);
  fs.writeFileSync(path.join(outputDir, "style-bible.json"), `${JSON.stringify(styleBible, null, 2)}\n`);
  fs.writeFileSync(path.join(outputDir, "prefab-catalog.json"), `${JSON.stringify(prefabCatalog, null, 2)}\n`);
  return { mapCount: results.length, prefabCount: prefabCatalog.length, styleBible };
}
