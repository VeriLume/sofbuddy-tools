import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { boxBrush } from "../mapgen.mjs";
import { lintMapText, parseEntities, planeFromSide } from "../maplib.mjs";
import { buildBlueprint } from "../blueprint-map.mjs";
import {
  analyzeMapText,
  buildStyleBible,
  expandMapSources,
  renderFloorplanSvg,
  writeDistillation,
} from "../map-intel.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

test("derives exact brush bounds and surface roles from plane intersections", () => {
  const text = fs.readFileSync(path.join(root, "templates/ctf-arena.map"), "utf8");
  const { report, dna } = analyzeMapText(text, "ctf-arena.map");

  assert.deepEqual(report.bounds, {
    min: [-832, -576, -32],
    max: [832, 576, 352],
  });
  assert.equal(report.validBrushCount, report.brushCount);
  assert.ok(report.floorLevels.includes(0));
  assert.ok(report.textureRoles.floor["armory/1_concrete_floor"] > 0);
  assert.ok(report.textureRoles.ceiling["armory/1_concrete_floor"] > 0);
  assert.ok(Buffer.byteLength(JSON.stringify(dna)) < 2048);
});

test("emits SVG floorplans and extracts normalized func_group prefabs", () => {
  const world = `{\n"classname" "worldspawn"\n${boxBrush(
    [-128, -128, -32],
    [128, 128, 0],
    "test/floor"
  )}\n}`;
  const group = `{\n"classname" "func_group"\n"targetname" "cover_cluster"\n${boxBrush(
    [32, -16, 0],
    [96, 16, 48],
    "test/metal"
  )}\n}`;
  const { report } = analyzeMapText(`${world}\n${group}\n`, "prefab.map");
  const svg = renderFloorplanSvg(report, 0);

  assert.match(svg, /<svg/);
  assert.match(svg, /z=0/);
  assert.equal(report.prefabs.length, 1);
  assert.equal(report.prefabs[0].name, "prefab-cover_cluster");
  assert.deepEqual(report.prefabs[0].size, [64, 32, 48]);
  assert.equal(report.prefabs[0].brushes[0].sides.length, 6);
  assert.match(report.prefabs[0].mapBrushes[0], /test\/metal/);
  const built = buildBlueprint(
    {
      rooms: [{ id: "room", bounds: { min: [-128, -128, 0], max: [128, 128, 256] } }],
      prefabs: [{ id: report.prefabs[0].name, origin: [-32, -16, 0], rotation: 0 }],
    },
    { prefabCatalog: report.prefabs }
  );
  assert.equal(built.stats.prefabPlacements, 1);
  assert.match(built.text, /test\/metal/);
});

test("aggregates a compact style bible and writes expected distillation files", (t) => {
  const text = fs.readFileSync(path.join(root, "templates/ctf-arena.map"), "utf8");
  const result = analyzeMapText(text, "ctf-arena.map");
  const output = fs.mkdtempSync(path.join(process.cwd(), "map-intel-test-"));
  t.after(() => fs.rmSync(output, { recursive: true, force: true }));

  const bible = buildStyleBible([result]);
  const written = writeDistillation([result], output);
  assert.equal(bible.sourceMapCount, 1);
  assert.equal(written.mapCount, 1);
  assert.ok(fs.existsSync(path.join(output, "ctf-arena.dna.json")));
  assert.ok(fs.existsSync(path.join(output, "style-bible.json")));
  assert.ok(fs.existsSync(path.join(output, "prefab-catalog.json")));
  assert.ok(fs.readdirSync(output).some((file) => file.endsWith(".svg")));
});

test("expands map directories recursively for decompiler distillation", (t) => {
  const input = fs.mkdtempSync(path.join(process.cwd(), "map-intel-input-"));
  t.after(() => fs.rmSync(input, { recursive: true, force: true }));
  fs.mkdirSync(path.join(input, "nested"));
  fs.writeFileSync(path.join(input, "nested", "recovered.map"), "map");
  fs.writeFileSync(path.join(input, "nested", "ignore.txt"), "not a map");

  assert.deepEqual(expandMapSources([input]), [path.join(input, "nested", "recovered.map")]);
});

test("map lint bounds use brush-plane intersections rather than side anchors", () => {
  const parsed = parseEntities(
    `{\n"classname" "worldspawn"\n${boxBrush([-10, -10, -10], [10, 10, 10], "test/solid")}\n}`
  );
  const brush = parsed.entities[0].brushes[0];
  const sides = brush.sides.map((side) => {
    const normal = planeFromSide(side).normal;
    const axis = normal.findIndex((value) => Math.abs(value) > 0.9);
    const tangent = [0, 0, 0];
    tangent[(axis + 1) % 3] = Math.sign(normal[axis]) * 16384;
    const points = side.points.map((point) =>
      point.map((value, index) => value + tangent[index])
    );
    return `${points.map((point) => `( ${point.join(" ")} )`).join(" ")} ${side.texture} ${side.numbers.join(" ")}`;
  });
  const text = `{\n"classname" "worldspawn"\n{\n${sides.join("\n")}\n}\n}\n`;
  const lint = lintMapText(text, { source: "shifted-plane-anchors.map" });

  assert.deepEqual(lint.stats.bounds, { min: [-10, -10, -10], max: [10, 10, 10] });
  assert.ok(!lint.warnings.some((warning) => warning.includes("map height is")));
});
