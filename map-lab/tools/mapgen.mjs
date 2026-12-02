/*
 * Small .map geometry generator for SoF brushes and starter CTF layouts.
 *
 * The point order below was verified against sofbsp.exe: a box brush with
 * this order compiles as a solid; swapping the second and third point of each
 * side makes sofbsp report "No visible sides on brush".
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LAB_ROOT = path.resolve(__dirname, "..");

const DEFAULT_SIDE = [0, 0, 0, 0.5, 0.5, 0, 0, 0]; // shiftx shifty rot sx sy contents flags value

function vec(value) {
  return `( ${value.map((n) => Number(n).toFixed(6).replace(/\.000000$/, "")).join(" ")} )`;
}

function side(points, texture, numbers = DEFAULT_SIDE) {
  const [a, b, c] = points;
  return `${vec(a)} ${vec(b)} ${vec(c)} ${texture} ${numbers.join(" ")}`;
}

export function boxBrush(min, max, texture, options = {}) {
  const [x0, y0, z0] = min;
  const [x1, y1, z1] = max;
  // These six planes point out of the box; this is the order sofbsp expects.
  const faces = [
    [[x0, y0, z0], [x1, y1, z0], [x0, y1, z0]], // -Z
    [[x0, y0, z1], [x1, y1, z1], [x1, y0, z1]], // +Z
    [[x0, y0, z0], [x1, y0, z1], [x1, y0, z0]], // -Y
    [[x0, y1, z0], [x1, y1, z1], [x0, y1, z1]], // +Y
    [[x0, y0, z0], [x0, y1, z1], [x0, y0, z1]], // -X
    [[x1, y0, z0], [x1, y1, z1], [x1, y1, z0]], // +X
  ];
  const numbers = options.numbers || DEFAULT_SIDE;
  return `{\n${faces.map((face) => side(face, texture, numbers)).join("\n")}\n}`;
}

export function roomBrushes(options) {
  const min = options.min || [-512, -512, 0];
  const max = options.max || [512, 512, 256];
  const t = options.thickness || 32;
  const floor = options.floorTexture || "armory/1_concrete_floor";
  const wall = options.wallTexture || "armory/1_concrete_floor2";
  const ceiling = options.ceilingTexture || wall;
  const out = [];
  out.push(boxBrush([min[0], min[1], min[2] - t], [max[0], max[1], min[2]], floor));
  out.push(boxBrush([min[0], min[1], max[2]], [max[0], max[1], max[2] + t], ceiling));
  out.push(boxBrush([min[0], max[1], min[2]], [max[0], max[1] + t, max[2]], wall));
  out.push(boxBrush([min[0], min[1] - t, min[2]], [max[0], min[1], max[2]], wall));
  out.push(boxBrush([max[0], min[1], min[2]], [max[0] + t, max[1], max[2]], wall));
  out.push(boxBrush([min[0] - t, min[1], min[2]], [min[0], max[1], max[2]], wall));
  return out;
}

export function crate(min, max, texture = "armory/3_woodfloor2") {
  return boxBrush(min, max, texture);
}

export function entity(classname, keys = {}) {
  const all = { classname, ...keys };
  const lines = ["{"];
  for (const [key, value] of Object.entries(all)) {
    if (value == null) continue;
    lines.push(`"${key}" "${String(value).replace(/"/g, '\\"')}"`);
  }
  lines.push("}");
  return lines.join("\n");
}

export function pointEntity(classname, origin, angle, keys = {}) {
  const data = { ...keys };
  if (origin) data.origin = origin.join(" ");
  if (angle != null) data.angle = String(angle);
  return entity(classname, data);
}

export function light(origin, brightness, color = null, extra = {}) {
  const data = { light: String(brightness), ...extra };
  if (color) data._color = color;
  return pointEntity("light", origin, null, data);
}

export function serializeMap(options) {
  const lines = ["{"];
  for (const [key, value] of Object.entries(options.world || {})) {
    if (value == null) continue;
    lines.push(`"${key}" "${String(value).replace(/"/g, '\\"')}"`);
  }
  for (const brush of options.brushes || []) lines.push(brush);
  lines.push("}");
  for (const item of options.entities || []) lines.push(item);
  return lines.join("\n") + "\n";
}

export function writeMap(outPath, options) {
  const text = serializeMap(options);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, text, "utf8");
  return text;
}

// ---------------------------------------------------------------------------
// Starter layouts.
// ---------------------------------------------------------------------------
export function tinyBoxCtf() {
  const brushes = roomBrushes({
    min: [-384, -320, 0],
    max: [384, 320, 256],
    thickness: 32,
    floorTexture: "armory/1_concrete_floor",
    wallTexture: "armory/1_concrete_floor2",
  });
  // Center and side cover.
  brushes.push(crate([-40, -40, 0], [40, 40, 64]));
  brushes.push(crate([-248, -176, 0], [-176, -112, 48]));
  brushes.push(crate([176, 112, 0], [248, 176, 48]));
  brushes.push(crate([-248, 112, 0], [-176, 176, 48]));
  brushes.push(crate([176, -176, 0], [248, -112, 48]));

  const entities = [
    pointEntity("info_player_start", [0, -280, 24], 90),
    pointEntity("info_player_intermission", [0, 0, 220], null, {
      angles: "0 90 0",
    }),
    pointEntity("item_ctf_flag", [-260, 0, 8], null, { count: "1" }),
    pointEntity("misc_ctf_base", [-260, 0, 24], null, { count: "1" }),
    pointEntity("item_ctf_flag", [260, 0, 8], null, { count: "2" }),
    pointEntity("misc_ctf_base", [260, 0, 24], null, { count: "2" }),
    pointEntity("info_player_team1", [-350, -135, 24], 0),
    pointEntity("info_player_team1", [-350, -45, 24], 0),
    pointEntity("info_player_team1", [-350, 45, 24], 0),
    pointEntity("info_player_team1", [-350, 135, 24], 0),
    pointEntity("info_player_team2", [350, -135, 24], 180),
    pointEntity("info_player_team2", [350, -45, 24], 180),
    pointEntity("info_player_team2", [350, 45, 24], 180),
    pointEntity("info_player_team2", [350, 135, 24], 180),
    pointEntity("item_weapon_shotgun", [-296, -72, 8], 0),
    pointEntity("item_weapon_shotgun", [296, 72, 8], 180),
    pointEntity("item_weapon_shotgun", [0, -272, 8], 0),
    pointEntity("item_weapon_shotgun", [0, 272, 8], 180),
    pointEntity("item_equip_armor", [0, 0, 64], null),
    pointEntity("item_health_small", [-144, 0, 8], null, { count: "25" }),
    pointEntity("item_health_small", [144, 0, 8], null, { count: "25" }),
    light([0, 0, 224], 500),
    light([-260, 0, 160], 300, "1 0.85 0.7"),
    light([260, 0, 160], 300, "0.7 0.85 1"),
    light([0, -280, 180], 220),
    light([0, 280, 180], 220),
  ];
  return {
    world: {
      classname: "worldspawn",
      message: "AI Tiny Box CTF",
      sky: "ny",
      _sun_light: "80",
      _sun_angle: "35 -55",
      _sun_color: "1 0.96 0.86",
      _sun_ambient: "8",
      _sun_diffuse: "20",
    },
    brushes,
    entities,
  };
}

export function arenaCtf() {
  const min = [-800, -544, 0];
  const max = [800, 544, 320];
  const brushes = roomBrushes({
    min,
    max,
    thickness: 32,
    floorTexture: "armory/1_concrete_floor",
    wallTexture: "armory/1_concrete_floor2",
  });
  // Central crate cluster and two mid-height pieces of cover.
  brushes.push(crate([-48, -48, 0], [48, 48, 96]));
  brushes.push(crate([-176, -208, 0], [-96, -128, 56]));
  brushes.push(crate([96, 128, 0], [176, 208, 56]));
  brushes.push(crate([-176, 128, 0], [-96, 208, 56]));
  brushes.push(crate([96, -208, 0], [176, -128, 56]));
  // Low walls near each base, leaving a door-width gap.
  brushes.push(crate([-560, -160, 0], [-528, -32, 112]));
  brushes.push(crate([-560, 32, 0], [-528, 160, 112]));
  brushes.push(crate([528, -160, 0], [560, -32, 112]));
  brushes.push(crate([528, 32, 0], [560, 160, 112]));

  const entities = [
    pointEntity("info_player_start", [0, -460, 24], 90),
    pointEntity("info_player_intermission", [0, 0, 288], null, {
      angles: "0 90 0",
    }),
    pointEntity("item_ctf_flag", [-600, 0, 8], null, { count: "1" }),
    pointEntity("misc_ctf_base", [-600, 0, 24], null, { count: "1" }),
    pointEntity("item_ctf_flag", [600, 0, 8], null, { count: "2" }),
    pointEntity("misc_ctf_base", [600, 0, 24], null, { count: "2" }),
  ];
  for (const y of [-160, -64, 64, 160]) {
    entities.push(pointEntity("info_player_team1", [-704, y, 24], 0));
    entities.push(pointEntity("info_player_team2", [704, y, 24], 180));
  }
  const item = (classname, origin, angle, keys) =>
    pointEntity(classname, origin, angle, keys);
  entities.push(
    item("item_weapon_shotgun", [-560, -104, 8], 0),
    item("item_weapon_shotgun", [-560, 104, 8], 0),
    item("item_weapon_shotgun", [560, -104, 8], 180),
    item("item_weapon_shotgun", [560, 104, 8], 180),
    item("item_weapon_shotgun", [0, -360, 8], 90),
    item("item_weapon_shotgun", [0, 360, 8], 270),
    item("item_weapon_assault_rifle", [-144, 0, 8], 0),
    item("item_weapon_assault_rifle", [144, 0, 8], 180),
    item("item_equip_armor", [-300, 0, 8], null),
    item("item_equip_armor", [300, 0, 8], null),
    item("item_health_small", [-300, -192, 8], null, { count: "25" }),
    item("item_health_small", [-300, 192, 8], null, { count: "25" }),
    item("item_health_small", [300, -192, 8], null, { count: "25" }),
    item("item_health_small", [300, 192, 8], null, { count: "25" }),
    item("item_health_large", [0, 0, 96], null),
    item("item_health_large", [-96, -128, 56], null),
    item("item_ammo_shotgun", [-80, -80, 8], null),
    item("item_ammo_shotgun", [80, 80, 8], null)
  );
  for (const [origin, brightness, color] of [
    [[0, 0, 280], 600, "1 0.95 0.82"],
    [[-600, 0, 220], 420, "1 0.82 0.68"],
    [[600, 0, 220], 420, "0.68 0.82 1"],
    [[-320, -320, 240], 300, null],
    [[-320, 320, 240], 300, null],
    [[320, -320, 240], 300, null],
    [[320, 320, 240], 300, null],
    [[0, -360, 200], 260, null],
    [[0, 360, 200], 260, null],
  ]) {
    entities.push(light(origin, brightness, color));
  }
  return {
    world: {
      classname: "worldspawn",
      message: "AI Arena CTF",
      sky: "ny",
      _sun_light: "100",
      _sun_angle: "35 -55",
      _sun_color: "1 0.96 0.86",
      _sun_ambient: "8",
      _sun_diffuse: "24",
    },
    brushes,
    entities,
  };
}

export function buildTemplate(name) {
  if (name === "tiny-box") return tinyBoxCtf();
  if (name === "arena") return arenaCtf();
  throw new Error(`unknown template: ${name}`);
}

function main() {
  const [, , template, ...args] = process.argv;
  if (!template || template === "--help" || template === "-h") {
    console.log("Usage: node mapgen.mjs <tiny-box|arena> [--out path]");
    process.exit(template ? 0 : 1);
  }
  let out = path.join(LAB_ROOT, "templates", `${template}.map`);
  const outIndex = args.indexOf("--out");
  if (outIndex >= 0) out = path.resolve(args[outIndex + 1]);
  const design = buildTemplate(template);
  writeMap(out, design);
  console.log(`wrote ${out}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
