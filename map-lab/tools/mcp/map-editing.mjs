import { entityKeys, originOf, parseEntities } from "../maplib.mjs";
import { boxBrush } from "../mapgen.mjs";

const EPSILON = 0.01;

function vectorAdd(a, b) {
  return a.map((value, index) => value + b[index]);
}

function vectorSub(a, b) {
  return a.map((value, index) => value - b[index]);
}

function vectorScale(a, scale) {
  return a.map((value) => value * scale);
}

function dot(a, b) {
  return a.reduce((sum, value, index) => sum + value * b[index], 0);
}

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function plane(side) {
  const normal = cross(
    vectorSub(side.points[1], side.points[0]),
    vectorSub(side.points[2], side.points[0])
  );
  const length = Math.hypot(...normal);
  if (length < EPSILON) return null;
  const unit = vectorScale(normal, 1 / length);
  return { normal: unit, distance: dot(unit, side.points[0]), side };
}

function intersect(a, b, c) {
  const bc = cross(b.normal, c.normal);
  const determinant = dot(a.normal, bc);
  if (Math.abs(determinant) < 1e-8) return null;
  const ca = cross(c.normal, a.normal);
  const ab = cross(a.normal, b.normal);
  return bc.map(
    (value, axis) =>
      (a.distance * value + b.distance * ca[axis] + c.distance * ab[axis]) /
      determinant
  );
}

function brushPolygons(brush) {
  const planes = (brush.sides || []).map(plane).filter(Boolean);
  if (planes.length < 4) return [];

  // Every defining side point is inside each other convex-brush half-space.
  const samples = planes.flatMap((item) => item.side.points);
  const center = samples[0].map(
    (_, axis) => samples.reduce((sum, point) => sum + point[axis], 0) / samples.length
  );
  const oriented = planes.map((item) => {
    const side = dot(item.normal, center) - item.distance;
    return side <= 0
      ? item
      : { ...item, normal: vectorScale(item.normal, -1), distance: -item.distance };
  });
  const vertices = [];
  for (let i = 0; i < oriented.length - 2; i++) {
    for (let j = i + 1; j < oriented.length - 1; j++) {
      for (let k = j + 1; k < oriented.length; k++) {
        const point = intersect(oriented[i], oriented[j], oriented[k]);
        if (
          !point ||
          point.some((value) => !Number.isFinite(value) || Math.abs(value) > 131072) ||
          !oriented.every((item) => dot(item.normal, point) <= item.distance + EPSILON)
        ) {
          continue;
        }
        if (!vertices.some((existing) => Math.hypot(...vectorSub(existing, point)) <= EPSILON)) {
          vertices.push(point);
        }
      }
    }
  }

  return oriented
    .map((item) => {
      const points = vertices.filter(
        (point) => Math.abs(dot(item.normal, point) - item.distance) <= EPSILON * 2
      );
      if (points.length < 3) return null;
      const centroid = points[0].map(
        (_, axis) => points.reduce((sum, point) => sum + point[axis], 0) / points.length
      );
      const helper = Math.abs(item.normal[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
      const u = cross(helper, item.normal);
      const uLength = Math.hypot(...u);
      const unitU = vectorScale(u, 1 / uLength);
      const unitV = cross(item.normal, unitU);
      points.sort((a, b) => {
        const aa = Math.atan2(dot(vectorSub(a, centroid), unitV), dot(vectorSub(a, centroid), unitU));
        const ab = Math.atan2(dot(vectorSub(b, centroid), unitV), dot(vectorSub(b, centroid), unitU));
        return aa - ab;
      });
      return points;
    })
    .filter(Boolean);
}

function allBrushVertices(entity) {
  const result = [];
  for (const brush of entity.brushes || []) {
    const vertices = brushPolygons(brush).flat();
    result.push(...(vertices.length ? vertices : brush.sides.flatMap((side) => side.points)));
  }
  return result;
}

function boundsOf(points) {
  if (!points.length) return null;
  const clean = (value) => (Object.is(value, -0) ? 0 : value);
  return {
    min: [0, 1, 2].map((axis) => clean(Math.min(...points.map((point) => point[axis])))),
    max: [0, 1, 2].map((axis) => clean(Math.max(...points.map((point) => point[axis])))),
  };
}

export function entityInfo(entity, index) {
  const keys = entityKeys(entity);
  const vertices = allBrushVertices(entity);
  const origin = originOf(entity);
  const bounds = boundsOf(origin ? [...vertices, origin] : vertices);
  const metadata = Object.fromEntries(
    Object.entries(keys).filter(([key]) => key.startsWith("_tb_"))
  );
  return {
    id: keys._tb_id || `entity-${index}`,
    index,
    classname: keys.classname || "",
    properties: { ...keys },
    metadata,
    origin,
    bounds,
    textures: Array.from(
      new Set((entity.brushes || []).flatMap((brush) => brush.sides.map((side) => side.texture)))
    ).sort(),
    brushCount: (entity.brushes || []).length,
  };
}

export function mapOverview(text) {
  const parsed = parseEntities(text);
  if (parsed.errors.length) throw new Error(`invalid .map: ${parsed.errors.join("; ")}`);
  const entities = parsed.entities.map(entityInfo);
  const allVertices = parsed.entities.flatMap((entity) => {
    const points = allBrushVertices(entity);
    const origin = originOf(entity);
    return origin ? [...points, origin] : points;
  });
  for (const brush of parsed.orphanBrushes) {
    const vertices = brushPolygons(brush).flat();
    allVertices.push(...(vertices.length ? vertices : brush.sides.flatMap((side) => side.points)));
  }
  const orphanTextures = parsed.orphanBrushes.flatMap((brush) => brush.sides.map((side) => side.texture));
  const bounds = boundsOf(allVertices);
  return {
    entities: entities.length,
    worldBrushes: entities
      .filter((entity) => entity.classname.toLowerCase() === "worldspawn")
      .reduce((sum, entity) => sum + entity.brushCount, 0) + parsed.orphanBrushes.length,
    entityBrushes: entities.reduce((sum, entity) => sum + entity.brushCount, 0),
    bounds,
    textures: Array.from(new Set([...entities.flatMap((entity) => entity.textures), ...orphanTextures])).sort(),
    classes: entities.reduce((counts, entity) => {
      const key = entity.classname || "(missing classname)";
      counts[key] = (counts[key] || 0) + 1;
      return counts;
    }, {}),
    parseErrors: [],
  };
}

export function serializeMap(parsed) {
  const entities = parsed.entities.map((entity) => ({
    keys: { ...entity.keys },
    brushes: (entity.brushes || []).map((brush) => ({
      sides: brush.sides.map((side) => ({ ...side, points: side.points.map((point) => [...point]), numbers: [...side.numbers] })),
    })),
  }));
  if (parsed.orphanBrushes.length) {
    let world = entities.find((entity) => String(entity.keys.classname).toLowerCase() === "worldspawn");
    if (!world) {
      world = { keys: { classname: "worldspawn" }, brushes: [] };
      entities.unshift(world);
    }
    world.brushes.push(...parsed.orphanBrushes);
  }
  return entities
    .map((entity) => {
      const lines = ["{"];
      for (const [key, value] of Object.entries(entity.keys)) {
        if (value == null) continue;
        lines.push(`"${escapeQuoted(key)}" "${escapeQuoted(value)}"`);
      }
      for (const brush of entity.brushes || []) {
        lines.push("{");
        for (const side of brush.sides || []) {
          const points = side.points
            .map((point) => `( ${point.map(formatNumber).join(" ")} )`)
            .join(" ");
          const numeric = [
            ...side.numbers,
            ...[0, 0, 0, 0.5, 0.5, 0, 0, 0].slice(side.numbers.length),
          ];
          lines.push(`${points} ${side.texture} ${numeric.map(formatNumber).join(" ")}`);
        }
        lines.push("}");
      }
      lines.push("}");
      return lines.join("\n");
    })
    .join("\n\n") + "\n";
}

function formatNumber(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error("map contains a non-finite numeric value");
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(6)));
}

function escapeQuoted(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, " ");
}

export function resolveEntity(entities, selector) {
  if (Number.isInteger(selector)) {
    if (selector < 0 || selector >= entities.length) throw new Error(`entity index ${selector} does not exist`);
    return { entity: entities[selector], index: selector };
  }
  const id = String(selector ?? "");
  const index = entities.findIndex(
    (entity, i) => entity.keys._tb_id === id || `entity-${i}` === id
  );
  if (index < 0) throw new Error(`entity id "${id}" does not exist`);
  return { entity: entities[index], index };
}

export function addEntity(parsed, classname, properties = {}) {
  if (!classname || typeof classname !== "string") throw new Error("classname is required");
  const id = properties._tb_id || `tb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  if (parsed.entities.some((entity) => entity.keys._tb_id === id)) throw new Error(`duplicate _tb_id: ${id}`);
  const keys = { ...properties, classname, _tb_id: id };
  if (String(keys.classname).toLowerCase() === "worldspawn") throw new Error("worldspawn already belongs to the map");
  parsed.entities.push({ keys, brushes: [] });
  return entityInfo(parsed.entities.at(-1), parsed.entities.length - 1);
}

export function setEntityProperties(parsed, selector, properties) {
  if (!properties || typeof properties !== "object" || Array.isArray(properties)) {
    throw new Error("properties must be an object");
  }
  const { entity } = resolveEntity(parsed.entities, selector);
  for (const [key, value] of Object.entries(properties)) {
    if (!key.trim()) throw new Error("property names cannot be empty");
    if (["__proto__", "prototype", "constructor"].includes(key)) {
      throw new Error(`unsafe property name: ${key}`);
    }
    if (key === "classname" && value != null) {
      const current = String(entity.keys.classname || "").toLowerCase();
      const replacement = String(value).toLowerCase();
      if ((current === "worldspawn") !== (replacement === "worldspawn")) {
        throw new Error("worldspawn classname is protected");
      }
    }
    if (
      key === "_tb_id" &&
      value != null &&
      parsed.entities.some((candidate) => candidate !== entity && candidate.keys._tb_id === String(value))
    ) {
      throw new Error(`duplicate _tb_id: ${value}`);
    }
    if (value === null) delete entity.keys[key];
    else entity.keys[key] = String(value);
  }
  if (!entity.keys.classname) throw new Error("entity classname cannot be removed");
  return entity;
}

export function deleteEntity(parsed, selector) {
  const { entity, index } = resolveEntity(parsed.entities, selector);
  if (String(entity.keys.classname).toLowerCase() === "worldspawn") throw new Error("worldspawn cannot be deleted");
  parsed.entities.splice(index, 1);
  return { id: entity.keys._tb_id || `entity-${index}`, index };
}

export function addBrushBox(parsed, selector, min, max, texture) {
  if (!Array.isArray(min) || !Array.isArray(max) || min.length !== 3 || max.length !== 3 ||
      [...min, ...max].some((value) => !Number.isFinite(Number(value)))) {
    throw new Error("min and max must be three-number arrays");
  }
  if (min.some((value, axis) => Number(value) >= Number(max[axis]))) throw new Error("box min must be below max on every axis");
  if (!texture || typeof texture !== "string" || /[\s{}"\\]/.test(texture)) throw new Error("texture must be a non-empty MAP texture token");
  const { entity } = resolveEntity(parsed.entities, selector);
  const result = parseEntities(`{"classname" "worldspawn"\n${boxBrush(min.map(Number), max.map(Number), texture)}\n}`);
  if (result.errors.length || !result.entities[0].brushes.length) throw new Error("could not construct box brush");
  entity.brushes ??= [];
  entity.brushes.push(result.entities[0].brushes[0]);
  return entity.brushes.length - 1;
}

export function deleteBrush(parsed, selector, brushIndex) {
  const { entity } = resolveEntity(parsed.entities, selector);
  if (!Number.isInteger(brushIndex) || brushIndex < 0 || brushIndex >= entity.brushes.length) {
    throw new Error(`brush index ${brushIndex} does not exist on selected entity`);
  }
  entity.brushes.splice(brushIndex, 1);
  return brushIndex;
}

export function translateEntity(parsed, selector, delta) {
  if (!Array.isArray(delta) || delta.length !== 3 || delta.some((value) => !Number.isFinite(Number(value)))) {
    throw new Error("delta must be a three-number array");
  }
  const offset = delta.map(Number);
  const { entity } = resolveEntity(parsed.entities, selector);
  for (const brush of entity.brushes || []) {
    for (const side of brush.sides) side.points = side.points.map((point) => vectorAdd(point, offset));
  }
  const origin = originOf(entity);
  if (origin) entity.keys.origin = vectorAdd(origin, offset).map(formatNumber).join(" ");
  return entity;
}

export function orthographicSvg(text, view = "top") {
  const projections = {
    top: { axes: [0, 1], label: "Top (X/Y)" },
    front: { axes: [0, 2], label: "Front (X/Z)" },
    side: { axes: [1, 2], label: "Side (Y/Z)" },
  };
  const selected = projections[view];
  if (!selected) throw new Error("view must be top, front, or side");
  const parsed = parseEntities(text);
  if (parsed.errors.length) throw new Error(`invalid .map: ${parsed.errors.join("; ")}`);
  const entities = parsed.entities;
  const geometries = [];
  for (let entityIndex = 0; entityIndex < entities.length; entityIndex++) {
    const entity = entities[entityIndex];
    for (let brushIndex = 0; brushIndex < (entity.brushes || []).length; brushIndex++) {
      geometries.push({
        className: entity.keys.classname || "",
        entityIndex,
        brushIndex,
        polygons: brushPolygons(entity.brushes[brushIndex]),
      });
    }
  }
  const worldIndex = entities.findIndex(
    (entity) => String(entity.keys.classname || "").toLowerCase() === "worldspawn"
  );
  for (let brushIndex = 0; brushIndex < parsed.orphanBrushes.length; brushIndex++) {
    geometries.push({
      className: "worldspawn",
      entityIndex: worldIndex,
      brushIndex,
      polygons: brushPolygons(parsed.orphanBrushes[brushIndex]),
    });
  }
  const [axisX, axisY] = selected.axes;
  const vertices = geometries.flatMap((geometry) => geometry.polygons.flat()).concat(
    entities.map(originOf).filter(Boolean)
  );
  if (!vertices.length) throw new Error("map has no brush geometry or entity origins");
  let minX = Math.min(...vertices.map((point) => point[axisX]));
  let maxX = Math.max(...vertices.map((point) => point[axisX]));
  let minY = Math.min(...vertices.map((point) => point[axisY]));
  let maxY = Math.max(...vertices.map((point) => point[axisY]));
  const span = Math.max(maxX - minX, maxY - minY, 1);
  const padding = span * 0.06;
  minX -= padding; maxX += padding; minY -= padding; maxY += padding;
  const width = 1000;
  const height = 800;
  const scale = Math.min(width / (maxX - minX), height / (maxY - minY));
  const offsetX = (width - (maxX - minX) * scale) / 2;
  const offsetY = (height - (maxY - minY) * scale) / 2;
  const project = (point) => [
    offsetX + (point[axisX] - minX) * scale,
    height - offsetY - (point[axisY] - minY) * scale,
  ];
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${selected.label} map preview">`,
    `<rect width="${width}" height="${height}" fill="#151a22"/>`,
    `<text x="18" y="30" fill="#e7edf5" font-family="sans-serif" font-size="18">${selected.label}</text>`,
  ];
  for (const geometry of geometries) {
    for (const polygon of geometry.polygons) {
      const coords = polygon.map(project).map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
      parts.push(`<polygon points="${coords}" fill="#354354" fill-opacity="0.14" stroke="#92a9c1" stroke-width="1"/>`);
    }
  }
  for (let index = 0; index < entities.length; index++) {
    const origin = originOf(entities[index]);
    if (!origin) continue;
    const [x, y] = project(origin);
    const label = escapeXml(`${entities[index].keys.classname || "entity"} ${index}`);
    parts.push(`<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="3" fill="#ffc857"><title>${label}</title></circle>`);
  }
  parts.push("</svg>");
  return parts.join("");
}

function escapeXml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;",
  })[char]);
}

function scanQuoted(text, start, opening, closing) {
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (let index = start; index < text.length; index++) {
    const char = text[index];
    if (escaped) { escaped = false; continue; }
    if (char === "\\" && quoted) { escaped = true; continue; }
    if (char === '"') { quoted = !quoted; continue; }
    if (quoted) continue;
    if (char === opening) depth++;
    if (char === closing && --depth === 0) return index;
  }
  return -1;
}

export function parseFgd(text) {
  const classes = new Map();
  const header = /@(BaseClass|PointClass|SolidClass|KeyFrameClass)\b([\s\S]*?)=\s*([A-Za-z_][\w]*)\s*(?::\s*"((?:\\.|[^"\\])*)")?\s*\[/g;
  let match;
  while ((match = header.exec(text))) {
    const bodyStart = header.lastIndex;
    const bodyEnd = scanQuoted(text, bodyStart - 1, "[", "]");
    if (bodyEnd < 0) throw new Error(`unterminated FGD property block for ${match[3]}`);
    const bases = Array.from(match[2].matchAll(/\bbase\s*\(([^)]*)\)/gi))
      .flatMap((baseMatch) => baseMatch[1].split(",").map((value) => value.trim()).filter(Boolean));
    const properties = [];
    for (const line of text.slice(bodyStart, bodyEnd).split(/\r?\n/)) {
      const property = line.match(/^\s*([A-Za-z_][\w]*)\s*\(([^)]*)\)\s*:\s*"((?:\\.|[^"\\])*)"(?:\s*:\s*("(?:\\.|[^"\\])*"|[^\s]+))?/);
      if (!property) continue;
      properties.push({
        name: property[1],
        type: property[2].trim(),
        description: property[3].replace(/\\"/g, '"'),
        default: property[4]?.replace(/^"|"$/g, "").replace(/\\"/g, '"') ?? null,
      });
    }
    classes.set(match[3], {
      name: match[3],
      kind: match[1],
      description: (match[4] || "").replace(/\\"/g, '"'),
      bases,
      properties,
    });
    header.lastIndex = bodyEnd + 1;
  }
  const resolved = new Map();
  function resolve(name, ancestry = []) {
    if (resolved.has(name)) return resolved.get(name);
    const item = classes.get(name);
    if (!item) throw new Error(`FGD base class "${name}" is not defined`);
    if (ancestry.includes(name)) throw new Error(`FGD inheritance cycle: ${[...ancestry, name].join(" -> ")}`);
    const properties = new Map();
    for (const base of item.bases) {
      for (const property of resolve(base, [...ancestry, name]).properties) properties.set(property.name, property);
    }
    for (const property of item.properties) properties.set(property.name, property);
    const result = { ...item, properties: Array.from(properties.values()) };
    resolved.set(name, result);
    return result;
  }
  return Array.from(classes.keys()).map((name) => resolve(name));
}

export function entityWithFgdProperties(entity, classes) {
  const classname = entity.keys.classname;
  const definition = classes.find((item) => item.name === classname);
  return { entity: entityInfo(entity), fgdClass: definition || null };
}

const mapPathProperty = {
  path: { type: "string", description: "Repository-local .map. Edit operations are limited to map-lab/work/ or map-lab/maps/." },
};

export const MAP_EDITOR_TOOLS = [
  {
    name: "sof_map_overview",
    description: "Summarize a MAP source: bounds, classes, brush counts, and textures.",
    inputSchema: { type: "object", properties: mapPathProperty, required: ["path"], additionalProperties: false },
  },
  {
    name: "sof_map_list_entities",
    description: "List MAP entities with bounds, textures, properties, and _tb_* metadata.",
    inputSchema: { type: "object", properties: mapPathProperty, required: ["path"], additionalProperties: false },
  },
  {
    name: "sof_map_get_entity",
    description: "Get one entity by _tb_id or its current zero-based entity index.",
    inputSchema: {
      type: "object",
      properties: { ...mapPathProperty, entityId: { type: ["string", "integer"] } },
      required: ["path", "entityId"],
      additionalProperties: false,
    },
  },
  {
    name: "sof_map_add_entity",
    description: "Add a point or brush entity. A pre-edit snapshot is saved for undo.",
    inputSchema: {
      type: "object",
      properties: {
        ...mapPathProperty,
        classname: { type: "string" },
        properties: { type: "object", additionalProperties: { type: ["string", "number", "boolean"] } },
      },
      required: ["path", "classname"],
      additionalProperties: false,
    },
  },
  {
    name: "sof_map_set_entity_properties",
    description: "Set entity keys (null removes a key). A pre-edit snapshot is saved for undo.",
    inputSchema: {
      type: "object",
      properties: {
        ...mapPathProperty,
        entityId: { type: ["string", "integer"] },
        properties: { type: "object", additionalProperties: { type: ["string", "number", "boolean", "null"] } },
      },
      required: ["path", "entityId", "properties"],
      additionalProperties: false,
    },
  },
  {
    name: "sof_map_delete_entity",
    description: "Delete an entity by _tb_id or current zero-based index. Worldspawn is protected.",
    inputSchema: {
      type: "object",
      properties: { ...mapPathProperty, entityId: { type: ["string", "integer"] } },
      required: ["path", "entityId"],
      additionalProperties: false,
    },
  },
  {
    name: "sof_map_add_brush_box",
    description: "Add a convex axis-aligned box brush with the selected texture. A pre-edit snapshot is saved.",
    inputSchema: {
      type: "object",
      properties: {
        ...mapPathProperty,
        entityId: { type: ["string", "integer"], description: "Defaults to the worldspawn entity." },
        min: { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3 },
        max: { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3 },
        texture: { type: "string" },
      },
      required: ["path", "min", "max", "texture"],
      additionalProperties: false,
    },
  },
  {
    name: "sof_map_delete_brush",
    description: "Delete an entity brush by index. A pre-edit snapshot is saved for undo.",
    inputSchema: {
      type: "object",
      properties: {
        ...mapPathProperty,
        entityId: { type: ["string", "integer"], description: "Defaults to the worldspawn entity." },
        brushIndex: { type: "integer", minimum: 0 },
      },
      required: ["path", "brushIndex"],
      additionalProperties: false,
    },
  },
  {
    name: "sof_map_translate_entity",
    description: "Translate an entity's origin and all brush plane points. A pre-edit snapshot is saved.",
    inputSchema: {
      type: "object",
      properties: {
        ...mapPathProperty,
        entityId: { type: ["string", "integer"] },
        delta: { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3 },
      },
      required: ["path", "entityId", "delta"],
      additionalProperties: false,
    },
  },
  {
    name: "sof_map_preview_svg",
    description: "Render an orthographic top/front/side SVG from brush-face half-space intersections.",
    inputSchema: {
      type: "object",
      properties: {
        ...mapPathProperty,
        view: { type: "string", enum: ["top", "front", "side"] },
        out: { type: "string", description: "Optional SVG output under map-lab/work/ or map-lab/maps/." },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
  {
    name: "sof_map_fgd_classes",
    description: "Parse FGD class definitions and resolve inherited base properties. Supply path or configure SOF_MAP_FGD.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "FGD file path inside the repository; defaults to SOF_MAP_FGD." },
        classname: { type: "string", description: "Optional class to return." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "sof_map_undo_last_edit",
    description: "Restore the most recent unconsumed pre-edit snapshot for this map; snapshots remain listed.",
    inputSchema: { type: "object", properties: mapPathProperty, required: ["path"], additionalProperties: false },
  },
  {
    name: "sof_map_list_backups",
    description: "List stored map snapshots, optionally filtered to one source map.",
    inputSchema: {
      type: "object",
      properties: { path: { type: "string", description: "Optional .map path to filter backups." } },
      additionalProperties: false,
    },
  },
  {
    name: "sof_map_compile_ericw",
    description: "Compile a .map through the configured ericw Q2 pipeline, convert to SoF BSP v46, and run official SoF post-processing or lighting only.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        outPath: { type: "string", description: "Optional BSP output under map-lab/work/ or map-lab/maps/." },
        timeoutMs: { type: "integer", minimum: 1 },
        gameBaseDir: { type: "string", description: "Optional SoF Base directory; defaults to SOF_GAME_BASE." },
        nofill: { type: "boolean", description: "Skip EricW's leak-sealing check for diagnostic builds." },
        fitSofVisibility: { type: "boolean", description: "When needed, omit PHS and reuse PVS to fit SoF's visibility limit." },
        lightOnly: { type: "boolean", description: "Run official SoF lighting but retain EricW visibility." },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
  {
    name: "sof_map_launch",
    description: "Install a compiled BSP into SOF_GAME_MAPS_DIR and launch SOF_ENGINE with +map. Missing game configuration is an error.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Compiled BSP inside this repository." },
        gameMapsDir: { type: "string", description: "Optional override for SOF_GAME_MAPS_DIR." },
        enginePath: { type: "string", description: "Optional override for SOF_ENGINE." },
        engineRunner: { type: "string", description: "Optional runner override for SOF_ENGINE_RUNNER (for example wine)." },
        engineArgs: { type: "array", items: { type: "string" } },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
];

