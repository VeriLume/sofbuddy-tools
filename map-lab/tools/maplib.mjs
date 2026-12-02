/*
 * Shared implementation for the SoF map-lab tools.
 *
 * Everything here is dependency-free Node. The CLIs and the local MCP server
 * both call these functions so an agent gets the same validation, compile and
 * preview results whether it uses shell commands or MCP tools.
 */
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const REPO_ROOT = path.resolve(__dirname, "../..");
export const MAP_LAB = path.resolve(__dirname, "..");
export const EXAMPLES_DIR = path.join(MAP_LAB, "examples");
export const WORK_DIR = path.join(MAP_LAB, "work");
export const MAPS_DIR = path.join(MAP_LAB, "maps");
export const TEMPLATES_DIR = path.join(MAP_LAB, "templates");
export const SDK_BIN = path.join(REPO_ROOT, "sof-sdk", "Bin");
export const VIEWER_DIR = path.join(REPO_ROOT, "public", "replay");
export const ENTITIES_DEF = path.join(SDK_BIN, "entities.def");
export const DECOMPILER_PROJECT = path.join(
  MAP_LAB,
  "tools",
  "sof-bsp-decompiler",
  "SofBspDecompiler.csproj"
);

const CATEGORY_NAMES = new Set(["tiny", "small", "medium", "large"]);
const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);
const MAP_EXT = new Set([".map", ".bsp", ".txt", ".wrs"]);
const MAX_TEXT_BYTES = 16 * 1024 * 1024;
const BRUSH_EPSILON = 0.05;

export class MapLabError extends Error {
  constructor(message) {
    super(message);
    this.name = "MapLabError";
  }
}

// ---------------------------------------------------------------------------
// Paths and small helpers.
// ---------------------------------------------------------------------------
export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

export function isInside(parent, child) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

export function resolveInside(parent, rel) {
  const target = path.resolve(parent, rel);
  if (!isInside(parent, target)) {
    throw new MapLabError(`path escapes ${path.relative(REPO_ROOT, parent)}: ${rel}`);
  }
  return target;
}

export function slug(value) {
  return String(value)
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase() || "map";
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "?";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function readTextFile(file, maxBytes = MAX_TEXT_BYTES) {
  const stat = fs.statSync(file);
  if (stat.size > maxBytes) {
    throw new MapLabError(
      `${path.relative(REPO_ROOT, file)} is ${formatBytes(stat.size)}; limit is ${formatBytes(maxBytes)}`
    );
  }
  return fs.readFileSync(file, "utf8");
}

export function walkFiles(root, options = {}) {
  const result = [];
  if (!fs.existsSync(root)) return result;
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (options.skipDirs && options.skipDirs.includes(entry.name)) continue;
        stack.push(full);
      } else if (entry.isFile()) {
        if (options.extSet && !options.extSet.has(path.extname(entry.name).toLowerCase())) {
          continue;
        }
        result.push(full);
      }
    }
  }
  return result.sort();
}

export function dotnetStatus() {
  const executable = process.env.SOF_MAP_DOTNET || "dotnet";
  const result = spawnSync(executable, ["--version"], {
    encoding: "utf8",
    windowsHide: true,
  });
  const version = result.status === 0 ? result.stdout.trim() : null;
  const major = version ? Number(version.split(".")[0]) : null;
  return {
    executable,
    version,
    present: result.status === 0 && !result.error,
    compatible: result.status === 0 && !result.error && major >= 8,
    requiredMajor: 8,
  };
}

export function relToRepo(file) {
  return path.relative(REPO_ROOT, file).split(path.sep).join("/");
}

export function relToLab(file) {
  return path.relative(MAP_LAB, file).split(path.sep).join("/");
}

// ---------------------------------------------------------------------------
// .map / entity-text parser.
//
// The SoF .map grammar is close to Quake II:
//   entity := "{" ( key value | brush )* "}"
//   brush  := "{" side+ "}"
//   side   := "(" x y z ")" "(" x y z ")" "(" x y z ")" texture ...
// ---------------------------------------------------------------------------
function tokenize(text) {
  const tokens = [];
  let i = 0;
  let line = 1;
  let column = 1;
  const push = (type, value, startLine, startColumn) => {
    tokens.push({ type, value, line: startLine, column: startColumn });
  };
  const advance = (count) => {
    for (let n = 0; n < count; n++) {
      if (text[i] === "\n") {
        line++;
        column = 1;
      } else {
        column++;
      }
      i++;
    }
  };
  while (i < text.length) {
    const c = text[i];
    if (/\s/.test(c)) {
      advance(1);
      continue;
    }
    if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") advance(1);
      continue;
    }
    if (c === '"') {
      const startLine = line;
      const startColumn = column;
      advance(1);
      let value = "";
      while (i < text.length) {
        if (text[i] === "\\" && i + 1 < text.length) {
          value += text[i + 1];
          advance(2);
          continue;
        }
        if (text[i] === '"') {
          advance(1);
          break;
        }
        value += text[i];
        advance(1);
      }
      push("string", value, startLine, startColumn);
      continue;
    }
    if (c === "{" || c === "}" || c === "(" || c === ")") {
      push(c, c, line, column);
      advance(1);
      continue;
    }
    const startLine = line;
    const startColumn = column;
    let value = "";
    while (
      i < text.length &&
      !/\s/.test(text[i]) &&
      !'{}()"'.includes(text[i]) &&
      !(text[i] === "/" && text[i + 1] === "/")
    ) {
      value += text[i];
      advance(1);
    }
    if (!value) {
      // Unknown character; consume it to guarantee progress.
      value = c;
      advance(1);
    }
    push("word", value, startLine, startColumn);
  }
  return tokens;
}

function isNumericWord(token) {
  return (
    token &&
    token.type === "word" &&
    token.value !== "" &&
    Number.isFinite(Number(token.value))
  );
}

function parseMapText(text) {
  const tokens = tokenize(text);
  const errors = [];
  let index = 0;

  const peek = () => tokens[index];
  const next = () => tokens[index++];
  const expect = (type, message) => {
    const token = tokens[index];
    if (!token || token.type !== type) {
      const loc = token ? `line ${token.line}:${token.column}` : "end of file";
      errors.push(`${message} (${loc})`);
      return null;
    }
    index++;
    return token;
  };

  function parsePoint() {
    expect("(", "expected '(' for a plane point");
    const values = [];
    for (let i = 0; i < 3; i++) {
      const token = next();
      if (!token || !isNumericWord(token)) {
        errors.push(
          `expected a number in plane point (${token ? `line ${token.line}:${token.column}` : "eof"})`
        );
        return null;
      }
      values.push(Number(token.value));
    }
    expect(")", "expected ')' after a plane point");
    return values;
  }

  function parseSide() {
    const points = [];
    for (let i = 0; i < 3; i++) {
      const point = parsePoint();
      if (!point) return null;
      points.push(point);
    }
    const textureToken = next();
    if (!textureToken || (textureToken.type !== "word" && textureToken.type !== "string")) {
      errors.push(
        `expected a texture name after a plane (${textureToken ? `line ${textureToken.line}:${textureToken.column}` : "eof"})`
      );
      return null;
    }
    const numbers = [];
    while (isNumericWord(peek())) numbers.push(Number(next().value));
    if (numbers.length < 5) {
      errors.push(
        `side for texture "${textureToken.value}" has ${numbers.length} numeric fields; expected at least 5`
      );
    }
    const all = points.flat();
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let axis = 0; axis < 3; axis++) {
      for (const point of points) {
        min[axis] = Math.min(min[axis], point[axis]);
        max[axis] = Math.max(max[axis], point[axis]);
      }
    }
    return {
      texture: textureToken.value,
      points,
      numbers,
      bounds: { min, max },
      line: textureToken.line,
      flat: all,
    };
  }

  function parseBrush() {
    expect("{", "expected '{' to start a brush");
    const sides = [];
    while (index < tokens.length && peek().type !== "}") {
      const side = parseSide();
      if (!side) {
        // Recover to the next '}' or '('.
        while (index < tokens.length && peek().type !== "}" && peek().type !== "(") {
          index++;
        }
        if (peek() && peek().type === "(") {
          index++;
          continue;
        }
        break;
      }
      sides.push(side);
    }
    expect("}", "expected '}' to end a brush");
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const side of sides) {
      for (let axis = 0; axis < 3; axis++) {
        min[axis] = Math.min(min[axis], side.bounds.min[axis]);
        max[axis] = Math.max(max[axis], side.bounds.max[axis]);
      }
    }
    if (!sides.length) {
      errors.push("brush has no sides");
    } else {
      const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
      if (size.some((value) => value <= 0)) {
        errors.push(
          `brush has zero volume (size ${size.map((n) => n.toFixed(1)).join(" x ")}) near line ${sides[0].line}`
        );
      }
      if (sides.length < 4) {
        errors.push(`brush has only ${sides.length} sides; a convex brush needs at least 4`);
      }
    }
    return { sides, bounds: { min, max } };
  }

  function parseBlock(allowBrushes) {
    const start = expect("{", "expected '{'");
    if (!start) return null;
    if (peek() && peek().type === "(") {
      // A brush at top level (some editors emit world brushes outside the
      // worldspawn entity; accept it and merge it as an orphan brush).
      index--;
      return { kind: "brush", brush: parseBrush() };
    }
    const keys = {};
    const brushes = [];
    while (index < tokens.length && peek().type !== "}") {
      const token = peek();
      if (token.type === "string") {
        const key = next().value;
        const valueToken = next();
        if (!valueToken || valueToken.type !== "string") {
          errors.push(
            `key "${key}" at line ${token.line} has no quoted value`
          );
          if (valueToken) index--;
          continue;
        }
        if (Object.prototype.hasOwnProperty.call(keys, key)) {
          errors.push(`duplicate key "${key}" in one entity (line ${token.line})`);
        }
        keys[key] = valueToken.value;
        continue;
      }
      if (token.type === "{") {
        const before = errors.length;
        const brush = parseBrush();
        brushes.push(brush);
        if (errors.length !== before) {
          // Keep parsing after a bad brush; the error is already recorded.
        }
        continue;
      }
      errors.push(
        `unexpected token "${token.value}" inside entity (line ${token.line}:${token.column})`
      );
      index++;
    }
    expect("}", "expected '}' to end an entity");
    return {
      kind: "entity",
      entity: {
        keys,
        brushes,
        line: start.line,
      },
    };
  }

  const entities = [];
  const orphanBrushes = [];
  while (index < tokens.length) {
    if (peek().type === "{") {
      const block = parseBlock(true);
      if (!block) break;
      if (block.kind === "brush") orphanBrushes.push(block.brush);
      else entities.push(block.entity);
      continue;
    }
    const token = next();
    errors.push(
      `unexpected token "${token.value}" at top level (line ${token.line}:${token.column})`
    );
  }
  return { entities, orphanBrushes, errors, tokens: tokens.length };
}

export function parseEntities(text) {
  return parseMapText(text);
}

function subtract(a, b) {
  return a.map((value, index) => value - b[index]);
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

export function planeFromSide(side) {
  const normal = cross(
    subtract(side.points[1], side.points[0]),
    subtract(side.points[2], side.points[0])
  );
  const length = Math.hypot(...normal);
  if (length < BRUSH_EPSILON) return null;
  const unit = normal.map((value) => value / length);
  return { normal: unit, distance: dot(unit, side.points[0]), side };
}

function intersectPlanes(a, b, c) {
  const bc = cross(b.normal, c.normal);
  const determinant = dot(a.normal, bc);
  if (Math.abs(determinant) < BRUSH_EPSILON) return null;
  const ca = cross(c.normal, a.normal);
  const ab = cross(a.normal, b.normal);
  return bc.map(
    (value, index) =>
      (a.distance * value + b.distance * ca[index] + c.distance * ab[index]) /
      determinant
  );
}

export function brushVertices(brush) {
  const planes = brush.sides.map(planeFromSide).filter(Boolean);
  if (planes.length < 4) return [];
  const center = [0, 0, 0];
  let pointCount = 0;
  for (const side of brush.sides) {
    for (const point of side.points) {
      for (let axis = 0; axis < 3; axis++) center[axis] += point[axis];
      pointCount++;
    }
  }
  if (!pointCount) return [];
  for (let axis = 0; axis < 3; axis++) center[axis] /= pointCount;

  const vertices = [];
  for (let i = 0; i < planes.length - 2; i++) {
    for (let j = i + 1; j < planes.length - 1; j++) {
      for (let k = j + 1; k < planes.length; k++) {
        const point = intersectPlanes(planes[i], planes[j], planes[k]);
        if (!point || point.some((value) => Math.abs(value) > 131072)) continue;
        const inside = planes.every((plane) => {
          const centerSide = dot(plane.normal, center) - plane.distance;
          const pointSide = dot(plane.normal, point) - plane.distance;
          return (
            Math.abs(pointSide) <= BRUSH_EPSILON ||
            Math.abs(centerSide) <= BRUSH_EPSILON ||
            Math.sign(pointSide) === Math.sign(centerSide)
          );
        });
        if (
          inside &&
          !vertices.some((existing) =>
            existing.every(
              (value, axis) => Math.abs(value - point[axis]) <= BRUSH_EPSILON
            )
          )
        ) {
          vertices.push(point);
        }
      }
    }
  }
  return vertices;
}

// ---------------------------------------------------------------------------
// Entity summary helpers.
// ---------------------------------------------------------------------------
export function entityKeys(entity) {
  return entity && entity.keys ? entity.keys : entity || {};
}

export function classnameOf(entity) {
  return String(entityKeys(entity).classname || "").toLowerCase();
}

export function originOf(entity) {
  const origin = String(entityKeys(entity).origin || "").trim();
  if (!origin) return null;
  const parts = origin.split(/\s+/).map(Number);
  if (parts.length !== 3 || parts.some((value) => !Number.isFinite(value))) return null;
  return parts;
}

export function angleOf(entity) {
  const keys = entityKeys(entity);
  if (keys.angle != null) {
    const value = Number(keys.angle);
    return Number.isFinite(value) ? value : null;
  }
  if (keys.angles != null) {
    const parts = String(keys.angles).trim().split(/\s+/).map(Number);
    return parts.length ? parts[0] : null;
  }
  return null;
}

function distance3(a, b) {
  if (!a || !b) return Infinity;
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function distance2(a, b) {
  if (!a || !b) return Infinity;
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function countByClass(entities) {
  const counts = new Map();
  for (const entity of entities) {
    const cls = classnameOf(entity) || "(missing classname)";
    counts.set(cls, (counts.get(cls) || 0) + 1);
  }
  return Object.fromEntries(
    Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]))
  );
}

export function summarizeEntities(entities) {
  const byClass = countByClass(entities);
  const list = (predicate) => entities.filter(predicate);
  const ctfFlags = list((entity) => classnameOf(entity) === "item_ctf_flag");
  const ctfBases = list((entity) => classnameOf(entity) === "misc_ctf_base");
  const team1 = list((entity) => classnameOf(entity) === "info_player_team1");
  const team2 = list((entity) => classnameOf(entity) === "info_player_team2");
  const dm = list((entity) => classnameOf(entity) === "info_player_deathmatch");
  const start = list((entity) => classnameOf(entity) === "info_player_start");
  const intermission = list(
    (entity) => classnameOf(entity) === "info_player_intermission"
  );
  const lights = list((entity) => classnameOf(entity) === "light");
  const items = list((entity) => classnameOf(entity).startsWith("item_"));
  const weapons = list((entity) => classnameOf(entity).startsWith("item_weapon_"));
  const ammo = list((entity) => classnameOf(entity).startsWith("item_ammo_"));
  const health = list((entity) => classnameOf(entity).startsWith("item_health_"));
  const armor = list((entity) => classnameOf(entity) === "item_equip_armor");

  const flags = { team1: [], team2: [], other: [] };
  for (const flag of ctfFlags) {
    const team = String(entityKeys(flag).count || "");
    if (team === "1") flags.team1.push(flag);
    else if (team === "2") flags.team2.push(flag);
    else flags.other.push(flag);
  }
  const bases = { team1: [], team2: [], other: [] };
  for (const base of ctfBases) {
    const team = String(entityKeys(base).count || "");
    if (team === "1") bases.team1.push(base);
    else if (team === "2") bases.team2.push(base);
    else bases.other.push(base);
  }

  return {
    entityCount: entities.length,
    byClass,
    ctf: {
      flags,
      bases,
      team1Spawns: team1,
      team2Spawns: team2,
      dmSpawns: dm,
      starts: start,
      intermissions: intermission,
    },
    counts: {
      flags: ctfFlags.length,
      bases: ctfBases.length,
      team1Spawns: team1.length,
      team2Spawns: team2.length,
      dmSpawns: dm.length,
      starts: start.length,
      intermissions: intermission.length,
      weapons: weapons.length,
      ammo: ammo.length,
      health: health.length,
      armor: armor.length,
      items: items.length,
      lights: lights.length,
    },
  };
}

function pickOriginList(entities) {
  return entities.map(originOf).filter(Boolean);
}

function unionOriginBounds(entities) {
  const origins = pickOriginList(entities);
  if (!origins.length) return null;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const origin of origins) {
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], origin[axis]);
      max[axis] = Math.max(max[axis], origin[axis]);
    }
  }
  return { min, max };
}

// ---------------------------------------------------------------------------
// entities.def class list.
// ---------------------------------------------------------------------------
let classListCache = null;
export function knownClassnames() {
  if (classListCache) return classListCache;
  const set = new Set();
  try {
    const def = fs.readFileSync(ENTITIES_DEF, "utf8");
    for (const match of def.matchAll(/\/\*QUAKED\s+([^\s]+)/g)) {
      set.add(match[1].toLowerCase());
    }
  } catch {
    // The SDK is optional at runtime; validation still works without it.
  }
  classListCache = set;
  return set;
}

// ---------------------------------------------------------------------------
// Map linting.
// ---------------------------------------------------------------------------
export function lintMapText(text, options = {}) {
  const source = options.source || "map";
  const parsed = parseMapText(text);
  const errors = parsed.errors.slice();
  const warnings = [];
  const allEntities = parsed.entities;
  const world = allEntities.find((entity) => classnameOf(entity) === "worldspawn");
  const worldBrushes = (world ? world.brushes || [] : []).concat(parsed.orphanBrushes);
  const summary = summarizeEntities(allEntities);
  const known = knownClassnames();

  const stats = {
    source,
    entities: allEntities.length,
    brushes: worldBrushes.length,
    sides: worldBrushes.reduce((sum, brush) => sum + (brush.sides ? brush.sides.length : 0), 0),
    entityBrushes: allEntities.reduce(
      (sum, entity) =>
        classnameOf(entity) === "worldspawn"
          ? sum
          : sum + (entity.brushes ? entity.brushes.length : 0),
      0
    ),
    byClass: summary.byClass,
    counts: summary.counts,
    bounds: null,
    issues: { errors: errors.length, warnings: warnings.length },
  };

  if (!world) {
    errors.push("missing worldspawn entity");
  } else {
    const keys = entityKeys(world);
    if (!keys.message) warnings.push("worldspawn has no message key (map title shown in server browser)");
    if (!keys.sky) warnings.push("worldspawn has no sky key; outdoor surfaces will have no skybox");
    if (!keys._sun_light && !keys._sunlight && !keys.sunlight) {
      // Not every indoor map needs a sun; only warn when there is a sky key.
      if (keys.sky) {
        warnings.push("worldspawn has a sky but no _sun_light/_sun_diffuse keys");
      }
    }
  }

  if (!worldBrushes.length) {
    errors.push("no world brushes found (brushes must be inside worldspawn or before the first entity)");
  }

  // Brush-level checks.
  for (let brushIndex = 0; brushIndex < worldBrushes.length; brushIndex++) {
    const brush = worldBrushes[brushIndex];
    if (!brush.sides) continue;
    if (brush.sides.length !== 6 && brush.sides.length < 4) {
      warnings.push(`world brush ${brushIndex} has ${brush.sides.length} sides (box brushes normally have 6)`);
    }
  }

  // Classnames from entities.def.
  if (known.size) {
    for (const entity of allEntities) {
      const cls = classnameOf(entity);
      if (!cls) {
        warnings.push(`entity at line ${entity.line || "?"} has no classname`);
      } else if (!known.has(cls) && !cls.startsWith("light_")) {
        warnings.push(`unknown classname "${cls}" (not in sof-sdk/Bin/entities.def)`);
      }
    }
  }

  // CTF checks.
  const ctf = summary.ctf;
  const c = summary.counts;
  if (c.flags === 0 && c.bases === 0 && c.team1Spawns === 0 && c.team2Spawns === 0) {
    warnings.push("no CTF flags, bases or team spawns found; this is not a CTF layout");
  } else {
    if (!ctf.flags.team1.length) errors.push("missing item_ctf_flag with count 1");
    if (!ctf.flags.team2.length) errors.push("missing item_ctf_flag with count 2");
    if (!ctf.bases.team1.length) errors.push("missing misc_ctf_base with count 1");
    if (!ctf.bases.team2.length) errors.push("missing misc_ctf_base with count 2");
    if (ctf.flags.other.length) warnings.push("item_ctf_flag has count values other than 1/2");
    if (ctf.bases.other.length) warnings.push("misc_ctf_base has count values other than 1/2");
    if (c.team1Spawns === 0) errors.push("missing info_player_team1 spawns");
    if (c.team2Spawns === 0) errors.push("missing info_player_team2 spawns");
    if (c.team1Spawns > 0 && c.team1Spawns < 3) {
      warnings.push(`only ${c.team1Spawns} team1 spawn(s); 4+ reduces spawn camping`);
    }
    if (c.team2Spawns > 0 && c.team2Spawns < 3) {
      warnings.push(`only ${c.team2Spawns} team2 spawn(s); 4+ reduces spawn camping`);
    }
    if (!c.starts) warnings.push("no info_player_start (single-player map preview / editor spawn)");

    for (const [team, label] of [
      [ctf.flags.team1, "team1"],
      [ctf.flags.team2, "team2"],
    ]) {
      for (const flag of team) {
        const flagOrigin = originOf(flag);
        if (!flagOrigin) {
          errors.push(`${label} item_ctf_flag has no valid origin`);
          continue;
        }
        const baseList =
          label === "team1" ? ctf.bases.team1 : ctf.bases.team2;
        let nearest = null;
        let nearestDistance = Infinity;
        for (const base of baseList) {
          const baseOrigin = originOf(base);
          if (!baseOrigin) continue;
          const distance = distance3(flagOrigin, baseOrigin);
          if (distance < nearestDistance) {
            nearest = base;
            nearestDistance = distance;
          }
        }
        if (!nearest) {
          errors.push(`${label} flag has no matching misc_ctf_base`);
        } else if (nearestDistance > 96) {
          warnings.push(
            `${label} flag and base are ${nearestDistance.toFixed(0)} units apart; usually they sit on top of each other`
          );
        } else if (Math.abs((originOf(nearest)[2] || 0) - flagOrigin[2]) > 48) {
          warnings.push(`${label} flag/base vertical offset is large (${Math.abs((originOf(nearest)[2] || 0) - flagOrigin[2]).toFixed(0)} units)`);
        }
      }
    }

    const spawnSets = [
      [ctf.team1Spawns, "team1", ctf.flags.team1],
      [ctf.team2Spawns, "team2", ctf.flags.team2],
    ];
    for (const [spawns, label, flags] of spawnSets) {
      const origins = spawns.map(originOf).filter(Boolean);
      for (let i = 0; i < origins.length; i++) {
        for (let j = i + 1; j < origins.length; j++) {
          const d = distance3(origins[i], origins[j]);
          if (d < 48) {
            warnings.push(`${label} spawns ${i + 1} and ${j + 1} are only ${d.toFixed(0)} units apart`);
          }
        }
        if (flags.length) {
          const own = Math.min(...flags.map((flag) => distance2(origins[i], originOf(flag))));
          if (own < 96) {
            warnings.push(
              `${label} spawn ${i + 1} is ${own.toFixed(0)} units from its own flag (camping risk)`
            );
          }
        }
      }
    }

    const flag1 = ctf.flags.team1[0] ? originOf(ctf.flags.team1[0]) : null;
    const flag2 = ctf.flags.team2[0] ? originOf(ctf.flags.team2[0]) : null;
    if (flag1 && flag2) {
      const flagDistance = distance3(flag1, flag2);
      if (flagDistance < 512) {
        warnings.push(`flags are only ${flagDistance.toFixed(0)} units apart; this is very tight`);
      }
      if (flagDistance > 6000) {
        warnings.push(`flags are ${flagDistance.toFixed(0)} units apart; travel time may be excessive`);
      }
    }
  }

  if (c.weapons === 0) warnings.push("no item_weapon_* entities");
  if (c.lights === 0 && world && !entityKeys(world)._sun_light) {
    warnings.push("no light entities and no _sun_light; map may compile black");
  }
  if (!c.intermissions) warnings.push("no info_player_intermission; optional but useful for match end views");

  // Brush side points define planes; their intersection vertices define bounds.
  const vertices = worldBrushes.flatMap(brushVertices);
  const allPoints = [];
  if (vertices.length) {
    allPoints.push(...vertices);
  } else {
    for (const brush of worldBrushes) {
      for (const side of brush.sides || []) allPoints.push(...side.points);
    }
  }
  let bounds = null;
  if (allPoints.length) {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const point of allPoints) {
      for (let axis = 0; axis < 3; axis++) {
        min[axis] = Math.min(min[axis], point[axis]);
        max[axis] = Math.max(max[axis], point[axis]);
      }
    }
    bounds = { min, max };
  } else {
    bounds = unionOriginBounds(allEntities);
  }
  stats.bounds = bounds;
  if (bounds) {
    const span = [
      bounds.max[0] - bounds.min[0],
      bounds.max[1] - bounds.min[1],
      bounds.max[2] - bounds.min[2],
    ];
    stats.size = span;
    for (let axis = 0; axis < 2; axis++) {
      if (Math.abs(bounds.min[axis]) > 4096 || Math.abs(bounds.max[axis]) > 4096) {
        warnings.push(
          `map extends beyond +/-4096 on ${axis === 0 ? "X" : "Y"} (${bounds.min[axis].toFixed(0)}..${bounds.max[axis].toFixed(0)})`
        );
      }
    }
    if (span[2] > 3528) {
      warnings.push(`map height is ${span[2].toFixed(0)} units; tested safe limit is about 3528`);
    }
    if (span[2] <= 0) errors.push("map has no height");
  }

  stats.issues = { errors: errors.length, warnings: warnings.length };
  return {
    ok: errors.length === 0,
    errors,
    warnings,
    stats,
    ctf: {
      flags: {
        team1: ctf.flags.team1.length,
        team2: ctf.flags.team2.length,
        other: ctf.flags.other.length,
      },
      bases: {
        team1: ctf.bases.team1.length,
        team2: ctf.bases.team2.length,
        other: ctf.bases.other.length,
      },
      team1Spawns: c.team1Spawns,
      team2Spawns: c.team2Spawns,
      dmSpawns: c.dmSpawns,
      starts: c.starts,
      intermissions: c.intermissions,
      weapons: c.weapons,
      ammo: c.ammo,
      health: c.health,
      armor: c.armor,
      items: c.items,
      lights: c.lights,
    },
    entities: allEntities.map((entity) => ({
      classname: classnameOf(entity),
      origin: originOf(entity),
      line: entity.line,
    })),
  };
}

export function lintMapFile(file) {
  const text = readTextFile(file);
  return lintMapText(text, { source: relToLab(file) });
}

export function formatLintReport(result, options = {}) {
  const lines = [];
  const stats = result.stats;
  lines.push(`Map: ${stats.source}`);
  lines.push(
    `Entities ${stats.entities} · world brushes ${stats.brushes} · sides ${stats.sides} · entity brushes ${stats.entityBrushes}`
  );
  if (stats.size) {
    lines.push(
      `Size: ${stats.size.map((n) => n.toFixed(0)).join(" x ")} units`
    );
  }
  if (stats.bounds) {
    const b = stats.bounds;
    lines.push(
      `Bounds: (${b.min.map((n) => n.toFixed(0)).join(" ")} ) .. ( ${b.max
        .map((n) => n.toFixed(0))
        .join(" ")} )`
    );
  }
  const ctf = result.ctf;
  lines.push(
    `CTF: flags ${ctf.flags.team1}/${ctf.flags.team2} · bases ${ctf.bases.team1}/${ctf.bases.team2} · team spawns ${ctf.team1Spawns}/${ctf.team2Spawns} · weapons ${ctf.weapons} · items ${ctf.items} · lights ${ctf.lights}`
  );
  if (result.errors.length) {
    lines.push("");
    lines.push(`Errors (${result.errors.length}):`);
    for (const error of result.errors) lines.push(`  ERROR ${error}`);
  }
  if (result.warnings.length) {
    lines.push("");
    lines.push(`Warnings (${result.warnings.length}):`);
    for (const warning of result.warnings) lines.push(`  WARN  ${warning}`);
  }
  if (result.ok && !result.warnings.length) {
    lines.push("");
    lines.push("OK: no errors or warnings.");
  }
  if (options.json) return JSON.stringify(result, null, 2);
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// BSP inspection through the replay viewer's parser.
// ---------------------------------------------------------------------------
export function bspInfo(file) {
  const Bsp = require(path.join(VIEWER_DIR, "bsp.js"));
  const bytes = fs.readFileSync(file);
  const map = Bsp.parse(bytes);
  const summary = summarizeEntities(map.entities || []);
  const textures = Array.from(new Set((map.texinfo || []).map((info) => info.texture).filter(Boolean)));
  const originBounds = unionOriginBounds(map.entities || []);
  return {
    source: relToLab(file),
    version: map.version,
    bytes: bytes.length,
    stats: map.stats,
    faces: map.faces.length,
    rawFaces: map.stats ? map.stats.rawFaces : null,
    vertices: map.vertices.length,
    edges: map.edges.length,
    models: map.models.length,
    texinfo: map.texinfo.length,
    textures,
    bounds: map.bounds,
    entityOriginBounds: originBounds,
    entities: summary.entityCount,
    byClass: summary.byClass,
    counts: summary.counts,
    ctf: {
      flags: {
        team1: summary.ctf.flags.team1.length,
        team2: summary.ctf.flags.team2.length,
        other: summary.ctf.flags.other.length,
      },
      bases: {
        team1: summary.ctf.bases.team1.length,
        team2: summary.ctf.bases.team2.length,
        other: summary.ctf.bases.other.length,
      },
      team1Spawns: summary.ctf.team1Spawns.length,
      team2Spawns: summary.ctf.team2Spawns.length,
      dmSpawns: summary.ctf.dmSpawns.length,
      starts: summary.ctf.starts.length,
      intermissions: summary.ctf.intermissions.length,
      weapons: summary.counts.weapons,
      ammo: summary.counts.ammo,
      health: summary.counts.health,
      armor: summary.counts.armor,
      items: summary.counts.items,
      lights: summary.counts.lights,
    },
  };
}

export function formatBspInfo(info) {
  const lines = [];
  lines.push(`BSP: ${info.source} (v${info.version}, ${formatBytes(info.bytes)})`);
  lines.push(
    `World: ${info.stats.faces ?? info.faces} faces · ${info.vertices} vertices · ${info.texinfo} texinfo · ${info.textures.length} textures · ${info.models} models`
  );
  lines.push(
    `Bounds: (${info.bounds.minX.toFixed(0)} ${info.bounds.minY.toFixed(0)} ${info.bounds.minZ.toFixed(0)}) .. (${info.bounds.maxX.toFixed(0)} ${info.bounds.maxY.toFixed(0)} ${info.bounds.maxZ.toFixed(0)})`
  );
  lines.push(
    `Entities: ${info.entities} · flags ${info.ctf.flags.team1}/${info.ctf.flags.team2} · bases ${info.ctf.bases.team1}/${info.ctf.bases.team2} · team spawns ${info.ctf.team1Spawns}/${info.ctf.team2Spawns} · weapons ${info.ctf.weapons} · items ${info.ctf.items} · lights ${info.ctf.lights}`
  );
  const classes = Object.entries(info.byClass)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20);
  if (classes.length) {
    lines.push("Top classes:");
    for (const [cls, count] of classes) lines.push(`  ${cls} ${count}`);
  }
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Compiler pipeline.
// ---------------------------------------------------------------------------
function executable(name) {
  const full = path.join(SDK_BIN, name);
  if (!fs.existsSync(full)) {
    throw new MapLabError(`missing compiler ${relToRepo(full)}`);
  }
  return full;
}

function winePrefix() {
  if (process.platform === "win32") return [];
  const wine = process.env.SOF_MAP_WINE || "wine";
  return [wine];
}

function toWinePath(file) {
  if (process.platform === "win32") return file;
  const result = spawnSync("winepath", ["-w", file], {
    encoding: "utf8",
    timeout: 15000,
    env: { ...process.env, WINEDEBUG: "-all" },
  });
  const value = (result.stdout || "").trim();
  return result.status === 0 && value ? value : file;
}

function runProcess(command, args, options = {}) {
  const started = Date.now();
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    env: { ...process.env, WINEDEBUG: process.env.WINEDEBUG || "-all", ...options.env },
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    timeout: options.timeout == null ? 300000 : options.timeout,
  });
  const elapsedMs = Date.now() - started;
  const stdout = result.stdout || "";
  const stderr = result.stderr || "";
  return {
    command: [command, ...args].join(" "),
    status: result.status,
    signal: result.signal,
    elapsedMs,
    stdout,
    stderr,
    error: result.error ? String(result.error.message || result.error) : null,
  };
}

function runTool(name, args, cwd, timeout) {
  const exe = executable(name);
  const prefix = winePrefix();
  const result = runProcess(prefix[0] || exe, prefix.length ? [exe, ...args] : args, {
    cwd,
    timeout,
  });
  return { ...result, tool: name };
}

function logSection(lines, title, result) {
  lines.push(`\n===== ${title} =====`);
  lines.push(`$ ${result.command}`);
  if (result.error) lines.push(`spawn error: ${result.error}`);
  if (result.status != null) lines.push(`exit: ${result.status}`);
  if (result.signal) lines.push(`signal: ${result.signal}`);
  if (result.stdout) lines.push(result.stdout.trimEnd());
  if (result.stderr) lines.push(result.stderr.trimEnd());
}

export function compileMap(mapPath, options = {}) {
  if (!fs.existsSync(mapPath)) throw new MapLabError(`map not found: ${mapPath}`);
  if (path.extname(mapPath).toLowerCase() !== ".map") {
    throw new MapLabError("compileMap expects a .map source");
  }
  const mode = options.mode || "fast";
  if (!["geometry", "fast", "full"].includes(mode)) {
    throw new MapLabError(`unknown compile mode: ${mode}`);
  }
  const name = path.basename(mapPath, path.extname(mapPath));
  // Do not use a dot-prefixed stage directory: the 2000-era SoF vis/light
  // tools fail to open files below one (verified with sofvis.exe under Wine).
  const stage = path.join(WORK_DIR, "compile", slug(name));
  const baseMaps = path.join(stage, "base", "maps");
  ensureDir(baseMaps);
  fs.copyFileSync(mapPath, path.join(baseMaps, `${name}.map`));

  const gamedir = options.gamedir
    ? toWinePath(path.resolve(options.gamedir))
    : ".";
  const logLines = [
    `SoF map compile`,
    `source: ${mapPath}`,
    `stage: ${stage}`,
    `mode: ${mode}`,
    `gamedir: ${gamedir}`,
    `wine: ${winePrefix().join(" ") || "(direct windows)"}`,
  ];
  const commands = [];
  const run = (tool, args, timeout) => {
    const result = runTool(tool, args, baseMaps, timeout);
    commands.push(result);
    logSection(logLines, tool, result);
    if (result.status !== 0) {
      throw new MapLabError(
        `${tool} failed with ${result.status ?? result.signal ?? "unknown"}: ${result.stderr || result.stdout || result.error || ""}`.trim()
      );
    }
    return result;
  };

  let bspPath = null;
  let prtPath = null;
  try {
    run("sofbsp.exe", ["-leaktest", "-v", `${name}.map`], options.timeout || 300000);
    const bsp = path.join(baseMaps, `${name}.bsp`);
    if (!fs.existsSync(bsp)) throw new MapLabError("sofbsp finished but produced no .bsp");
    bspPath = bsp;
    const prt = path.join(baseMaps, `${name}.prt`);
    if (fs.existsSync(prt)) prtPath = prt;

    if (mode !== "geometry") {
      run(
        "sofvis.exe",
        mode === "fast" ? ["-fast", `${name}.bsp`] : [`${name}.bsp`],
        options.timeout || 300000
      );
    }

    if (mode === "fast") {
      run(
        "sofarghrad.exe",
        [
          "-lightmip",
          "2",
          "-chop",
          "512",
          "-choplight",
          "512",
          "-chopcurve",
          "512",
          "-chopsky",
          "256",
          "-chopwarp",
          "512",
          "-gamedir",
          gamedir,
          `${name}.bsp`,
        ],
        options.timeout || 300000
      );
    } else if (mode === "full") {
      run(
        "sofarghrad.exe",
        [
          "-extra",
          "-bounce",
          "64",
          "-chop",
          "32",
          "-chopsky",
          "256",
          "-gamedir",
          gamedir,
          `${name}.bsp`,
        ],
        options.timeout || 600000
      );
    }

    const outDir =
      options.outDir ||
      (isInside(MAPS_DIR, mapPath)
        ? path.dirname(mapPath)
        : path.join(WORK_DIR, slug(name)));
    ensureDir(outDir);
    const outputs = {};
    for (const ext of [".bsp", ".prt", ".pts", ".lit"]) {
      const src = path.join(baseMaps, `${name}${ext}`);
      if (!fs.existsSync(src)) continue;
      const dest = path.join(outDir, `${name}${ext}`);
      fs.copyFileSync(src, dest);
      outputs[ext.replace(".", "")] = dest;
    }
    const logPath = path.join(stage, "compile.log");
    logLines.push(`\noutputs:`);
    for (const [kind, file] of Object.entries(outputs)) logLines.push(`  ${kind}: ${file}`);
    logLines.push(`log: ${logPath}`);
    fs.writeFileSync(logPath, logLines.join("\n") + "\n", "utf8");
    return {
      ok: true,
      mode,
      source: mapPath,
      stage,
      outputs,
      bspPath: outputs.bsp || bspPath,
      prtPath,
      log: logLines.join("\n"),
      logPath,
      commands,
    };
  } catch (error) {
    const logPath = path.join(stage, "compile.log");
    logLines.push(`\nFAILED: ${error.message}`);
    logLines.push(`log: ${logPath}`);
    fs.writeFileSync(logPath, logLines.join("\n") + "\n", "utf8");
    return {
      ok: false,
      mode,
      source: mapPath,
      stage,
      error: error.message,
      log: logLines.join("\n"),
      logPath,
      commands,
    };
  }
}

// ---------------------------------------------------------------------------
// Headless preview through public/replay and Chrome.
// ---------------------------------------------------------------------------
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".bsp": "application/octet-stream",
  ".pak": "application/octet-stream",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".m32": "application/octet-stream",
  ".wrs": "application/octet-stream",
};

function findChrome() {
  const candidates = [
    process.env.CHROME_BIN,
    process.env.GOOGLE_CHROME_BIN,
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
    "chrome",
  ].filter(Boolean);
  for (const candidate of candidates) {
    const result = spawnSync(candidate, ["--version"], {
      encoding: "utf8",
      timeout: 10000,
    });
    if (result.status === 0) return candidate;
  }
  return null;
}

function startStaticServer(root) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      try {
        const url = new URL(req.url || "/", "http://127.0.0.1");
        let pathname = decodeURIComponent(url.pathname);
        if (process.env.MAP_LAB_DEBUG) {
          console.error(`[preview] ${req.method} ${pathname}`);
        }
        if (pathname.endsWith("/")) pathname += "index.html";
        const file = path.resolve(root, `.${pathname}`);
        if (!isInside(root, file) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
          res.statusCode = 404;
          res.end("not found");
          return;
        }
        res.statusCode = 200;
        res.setHeader("Content-Type", MIME[path.extname(file).toLowerCase()] || "application/octet-stream");
        res.setHeader("Cache-Control", "no-store");
        fs.createReadStream(file).pipe(res);
      } catch (error) {
        res.statusCode = 500;
        res.end(String(error.message || error));
      }
    });
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve({ server, port: address.port });
    });
  });
}

export async function previewMap(options = {}) {
  const bspPath = path.resolve(options.bspPath || "");
  if (!fs.existsSync(bspPath)) throw new MapLabError(`BSP not found: ${bspPath}`);
  if (!isInside(REPO_ROOT, bspPath)) {
    throw new MapLabError("preview BSP must be inside the repository so the viewer can load it");
  }
  const chrome = findChrome();
  if (!chrome) {
    throw new MapLabError(
      "no Chrome/Chromium found; set CHROME_BIN or install google-chrome/chromium"
    );
  }
  const view = options.view || "3d";
  if (!["3d", "top", "fp"].includes(view)) {
    throw new MapLabError(`unknown preview view: ${view}`);
  }
  const name = path.basename(bspPath, path.extname(bspPath));
  const outDir = options.outDir || path.join(WORK_DIR, slug(name));
  ensureDir(outDir);
  const out = options.out || path.join(outDir, `preview-${view}.png`);
  ensureDir(path.dirname(out));

  const { server, port } = await startStaticServer(REPO_ROOT);
  const query = new URLSearchParams();
  query.set("view", view);
  query.set("bsp", `/${relToRepo(bspPath)}`);
  query.set("free", "1");
  if (options.pakPath) {
    const pak = path.resolve(options.pakPath);
    if (!isInside(REPO_ROOT, pak)) {
      server.close();
      throw new MapLabError("preview PAK must be inside the repository");
    }
    query.set("pak", `/${relToRepo(pak)}`);
  }
  if (options.cam) query.set("cam", options.cam);
  if (options.gore === false) query.set("gore", "0");
  const url = `http://127.0.0.1:${port}/public/replay/?${query.toString()}`;

  const size = options.size || "1400,900";
  const budget = options.virtualTimeBudget || 7000;
  const userDataDir = path.join(WORK_DIR, ".chrome", slug(name) + "-" + Date.now());
  ensureDir(userDataDir);
  const args = [
    "--headless=new",
    "--no-sandbox",
    "--hide-scrollbars",
    "--enable-unsafe-swiftshader",
    "--disable-dev-shm-usage",
    `--user-data-dir=${userDataDir}`,
    `--window-size=${size}`,
    `--virtual-time-budget=${budget}`,
    `--screenshot=${out}`,
    url,
  ];
  if (process.env.MAP_LAB_DEBUG) {
    console.error(`[preview] ${chrome} ${args.join(" ")}`);
  }
  const chromeLog = path.join(outDir, "preview-chrome.log");
  const logFd = fs.openSync(chromeLog, "w");
  let chromeResult;
  try {
    // Chrome must run asynchronously: the local HTTP server lives in this
    // process, and a blocking spawnSync would stop the event loop from serving
    // the viewer page. Chrome also spawns children that inherit pipe handles,
    // so its output goes to a log file rather than a pipe.
    chromeResult = await new Promise((resolve) => {
      const child = spawn(chrome, args, {
        stdio: ["ignore", logFd, logFd],
      });
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        resolve({ status: null, signal: "SIGKILL", error: "timeout" });
      }, options.timeout || 120000);
      child.on("error", (error) => {
        clearTimeout(timer);
        resolve({ status: null, signal: null, error: String(error.message || error) });
      });
      child.on("exit", (code, signal) => {
        clearTimeout(timer);
        resolve({ status: code, signal, error: null });
      });
    });
  } finally {
    fs.closeSync(logFd);
    if (typeof server.closeAllConnections === "function") {
      server.closeAllConnections();
    }
    server.close();
    server.unref();
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // Chrome can still hold a lock on some machines; the directory is ignored.
    }
  }
  const ok = fs.existsSync(out) && fs.statSync(out).size > 0;
  let chromeLogText = "";
  try {
    chromeLogText = fs.readFileSync(chromeLog, "utf8");
  } catch {
    chromeLogText = "";
  }
  return {
    ok,
    url,
    screenshot: ok ? out : null,
    browser: chrome,
    chromeStatus: chromeResult.status,
    chromeError: chromeResult.error ? String(chromeResult.error.message || chromeResult.error) : null,
    stderr: chromeLogText,
  };
}

// ---------------------------------------------------------------------------
// Example catalog.
// ---------------------------------------------------------------------------
export function exampleCategory(file) {
  const rel = path.relative(EXAMPLES_DIR, file).split(path.sep);
  if (rel.length > 1 && CATEGORY_NAMES.has(rel[0])) return rel[0];
  return "unfiled";
}

function safeLint(file) {
  try {
    return lintMapFile(file);
  } catch (error) {
    return {
      ok: false,
      errors: [String(error.message || error)],
      warnings: [],
      stats: { source: relToLab(file), entities: 0, brushes: 0, sides: 0, byClass: {}, counts: {} },
      ctf: null,
    };
  }
}

function safeBspInfo(file) {
  try {
    return bspInfo(file);
  } catch (error) {
    return { source: relToLab(file), error: String(error.message || error) };
  }
}

function safeEntitySummary(file) {
  try {
    const parsed = parseEntities(readTextFile(file));
    return { source: relToLab(file), summary: summarizeEntities(parsed.entities), errors: parsed.errors };
  } catch (error) {
    return { source: relToLab(file), error: String(error.message || error) };
  }
}

export function buildExampleCatalog(options = {}) {
  const files = walkFiles(EXAMPLES_DIR, {
    skipDirs: ["analysis", "node_modules"],
  }).filter((file) => {
    const base = path.basename(file).toLowerCase();
    if (
      base === "readme.md" ||
      base === "shortlist.md" ||
      base === "sof1maps.md" ||
      base === "sof1maps.json" ||
      base === "catalog.md" ||
      base === "catalog.json" ||
      base === "source.txt" ||
      base === "notes.md"
    ) {
      return false;
    }
    if (base.startsWith(".")) return false;
    return [".map", ".bsp", ".txt", ".wrs"].includes(path.extname(base));
  });
  // A folder with a compiled BSP or editable .map does not need its entity
  // dump listed as a second catalog row; the dump stays on disk for reading.
  const foldersWithMap = new Set(
    files
      .filter((file) => [".map", ".bsp"].includes(path.extname(file).toLowerCase()))
      .map((file) => path.dirname(file))
  );
  const entriesFiles = files.filter(
    (file) =>
      path.extname(file).toLowerCase() !== ".txt" ||
      !foldersWithMap.has(path.dirname(file))
  );
  const entries = [];
  for (const file of entriesFiles) {
    const ext = path.extname(file).toLowerCase();
    const category = exampleCategory(file);
    const stat = fs.statSync(file);
    const base = {
      category,
      path: relToLab(file),
      name: path.basename(file, ext),
      type: ext.replace(".", ""),
      bytes: stat.size,
    };
    if (ext === ".map") {
      const lint = safeLint(file);
      entries.push({
        ...base,
        ok: lint.ok,
        errors: lint.errors.length,
        warnings: lint.warnings.length,
        counts: lint.stats.counts,
        ctf: lint.ctf,
        size: lint.stats.size,
        bounds: lint.stats.bounds,
        brushes: lint.stats.brushes,
        entities: lint.stats.entities,
      });
    } else if (ext === ".bsp") {
      const info = safeBspInfo(file);
      entries.push({
        ...base,
        error: info.error,
        counts: info.counts,
        ctf: info.ctf,
        bounds: info.bounds,
        faces: info.faces,
        entities: info.entities,
        textures: info.textures ? info.textures.length : null,
      });
    } else if (ext === ".txt") {
      const summary = safeEntitySummary(file);
      entries.push({
        ...base,
        error: summary.error,
        counts: summary.summary ? summary.summary.counts : null,
        ctf: summary.summary
          ? {
              flags: {
                team1: summary.summary.ctf.flags.team1.length,
                team2: summary.summary.ctf.flags.team2.length,
                other: summary.summary.ctf.flags.other.length,
              },
              bases: {
                team1: summary.summary.ctf.bases.team1.length,
                team2: summary.summary.ctf.bases.team2.length,
                other: summary.summary.ctf.bases.other.length,
              },
              team1Spawns: summary.summary.ctf.team1Spawns.length,
              team2Spawns: summary.summary.ctf.team2Spawns.length,
            }
          : null,
      });
    } else {
      entries.push({ ...base, note: MAP_EXT.has(ext) ? "auxiliary" : "asset" });
    }
  }
  const categoryOrder = { tiny: 0, small: 1, medium: 2, large: 3, unfiled: 4 };
  entries.sort(
    (a, b) =>
      (categoryOrder[a.category] ?? 9) - (categoryOrder[b.category] ?? 9) ||
      a.name.localeCompare(b.name)
  );
  const catalog = {
    generatedAt: new Date().toISOString(),
    root: relToLab(EXAMPLES_DIR),
    count: entries.length,
    entries,
  };
  if (options.write !== false) {
    ensureDir(EXAMPLES_DIR);
    fs.writeFileSync(path.join(EXAMPLES_DIR, "CATALOG.json"), JSON.stringify(catalog, null, 2) + "\n");
    fs.writeFileSync(path.join(EXAMPLES_DIR, "CATALOG.md"), formatCatalog(catalog) + "\n");
  }
  return catalog;
}

export function formatCatalog(catalog) {
  const lines = [];
  lines.push("# Example catalog");
  lines.push("");
  lines.push(
    `Generated ${catalog.generatedAt} by \`map-lab/tools/analyze-examples.mjs\`. Re-run after adding examples.`
  );
  lines.push("");
  if (!catalog.entries.length) {
    lines.push("No examples found yet. Add maps under `tiny/`, `small/`, `medium/` or `large/`.");
    return lines.join("\n");
  }
  lines.push("| category | map | type | team spawns | flags | bases | weapons | items | faces/brushes | notes |");
  lines.push("|---|---|---|---:|---:|---:|---:|---:|---:|---|");
  for (const entry of catalog.entries) {
    const ctf = entry.ctf || {};
    const flags = ctf.flags ? `${ctf.flags.team1}/${ctf.flags.team2}` : "?";
    const bases = ctf.bases ? `${ctf.bases.team1}/${ctf.bases.team2}` : "?";
    const spawns =
      ctf.team1Spawns != null ? `${ctf.team1Spawns}/${ctf.team2Spawns}` : "?";
    const counts = entry.counts || {};
    const notes = [];
    if (entry.error) notes.push(`error: ${entry.error}`);
    if (entry.errors) notes.push(`${entry.errors} errors`);
    if (entry.warnings) notes.push(`${entry.warnings} warnings`);
    if (entry.faces != null) notes.push(`${entry.faces} faces`);
    if (entry.brushes != null) notes.push(`${entry.brushes} brushes`);
    lines.push(
      `| ${entry.category} | \`${entry.name}\` | ${entry.type} | ${spawns} | ${flags} | ${bases} | ${counts.weapons ?? "?"} | ${counts.items ?? "?"} | ${entry.faces ?? entry.brushes ?? "?"} | ${notes.join("; ")} |`
    );
  }
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Workspace status for MCP/agent orientation.
// ---------------------------------------------------------------------------
export function labStatus() {
  const chrome = findChrome();
  const dotnet = dotnetStatus();
  const compilers = ["sofbsp.exe", "sofvis.exe", "sofarghrad.exe"].map((name) => {
    const file = path.join(SDK_BIN, name);
    return { name, present: fs.existsSync(file), path: relToRepo(file) };
  });
  const catalogPath = path.join(EXAMPLES_DIR, "CATALOG.json");
  let examples = 0;
  if (fs.existsSync(catalogPath)) {
    try {
      examples = JSON.parse(fs.readFileSync(catalogPath, "utf8")).count || 0;
    } catch {
      examples = 0;
    }
  } else {
    examples = walkFiles(EXAMPLES_DIR).filter((file) => MAP_EXT.has(path.extname(file).toLowerCase())).length;
  }
  const work = walkFiles(WORK_DIR, { skipDirs: ["compile", ".chrome"] }).filter(
    (file) => file.endsWith(".map")
  ).length;
  const maps = walkFiles(MAPS_DIR).filter((file) => file.endsWith(".map")).length;
  return {
    repo: REPO_ROOT,
    mapLab: MAP_LAB,
    wine: winePrefix().join(" ") || null,
    chrome,
    dotnet,
    decompilerProject: relToRepo(DECOMPILER_PROJECT),
    compilers,
    examples,
    workMaps: work,
    finishedMaps: maps,
    paths: {
      examples: relToLab(EXAMPLES_DIR),
      work: relToLab(WORK_DIR),
      maps: relToLab(MAPS_DIR),
      templates: relToLab(TEMPLATES_DIR),
    },
  };
}

export const constants = {
  REPO_ROOT,
  MAP_LAB,
  EXAMPLES_DIR,
  WORK_DIR,
  MAPS_DIR,
  TEMPLATES_DIR,
  SDK_BIN,
  VIEWER_DIR,
  ENTITIES_DEF,
  DECOMPILER_PROJECT,
};
