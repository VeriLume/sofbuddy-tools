import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { boxBrush } from "../mapgen.mjs";
import { parseEntities } from "../maplib.mjs";
import {
  addBrushBox,
  addEntity,
  deleteBrush,
  deleteEntity,
  entityInfo,
  mapOverview,
  orthographicSvg,
  parseFgd,
  resolveEntity,
  serializeMap,
  setEntityProperties,
  translateEntity,
} from "../mcp/map-editing.mjs";

function fixture() {
  return `{
"classname" "worldspawn"
"message" "MCP test"
${boxBrush([-16, -24, 0], [16, 24, 32], "armory/test", { numbers: [1, 2, 37, 0.75, -1.25, 0, 0, 0] })}
}
{
"classname" "info_player_start"
"_tb_id" "spawn-a"
"_tb_label" "Entry"
"origin" "0 0 24"
}
`;
}

test("map overview reports intersected bounds, textures, and TrenchBroom metadata", () => {
  const text = fixture();
  const overview = mapOverview(text);
  assert.equal(overview.entities, 2);
  assert.deepEqual(overview.bounds, { min: [-16, -24, 0], max: [16, 24, 32] });
  assert.deepEqual(overview.textures, ["armory/test"]);

  const parsed = parseEntities(text);
  const entity = entityInfo(parsed.entities[1], 1);
  assert.equal(entity.id, "spawn-a");
  assert.deepEqual(entity.metadata, { _tb_id: "spawn-a", _tb_label: "Entry" });
  assert.equal(entity.bounds.min[2], 24);
});

test("map edits preserve side texture parameters and support add, set, translate, and delete", () => {
  const parsed = parseEntities(fixture());
  addEntity(parsed, "info_player_team1", { origin: "64 0 24", _tb_group: "blue" });
  const added = resolveEntity(parsed.entities, 2).entity;
  assert.equal(added.keys._tb_group, "blue");
  setEntityProperties(parsed, "spawn-a", { targetname: "start_here", _tb_label: "Updated" });
  translateEntity(parsed, "spawn-a", [16, 0, 8]);
  assert.equal(parsed.entities[1].keys.origin, "16 0 32");

  const world = parsed.entities[0];
  assert.equal(addBrushBox(parsed, 0, [-8, -8, 0], [8, 8, 16], "armory/test"), 1);
  deleteBrush(parsed, 0, 1);
  deleteEntity(parsed, 2);

  const written = serializeMap(parsed);
  const reparsed = parseEntities(written);
  assert.deepEqual(reparsed.errors, []);
  assert.equal(reparsed.entities.length, 2);
  assert.deepEqual(reparsed.entities[0].brushes[0].sides[0].numbers, [1, 2, 37, 0.75, -1.25, 0, 0, 0]);
  assert.equal(reparsed.entities[1].keys.targetname, "start_here");
  assert.equal(world.brushes.length, 1);
});

test("orthographic SVG draws brush faces from half-space intersections", () => {
  for (const view of ["top", "front", "side"]) {
    const svg = orthographicSvg(fixture(), view);
    assert.match(svg, /<svg/);
    assert.equal((svg.match(/<polygon /g) || []).length, 6);
    assert.equal((svg.match(/-?\d+\.\d+,-?\d+\.\d+ -?\d+\.\d+,-?\d+\.\d+ -?\d+\.\d+,-?\d+\.\d+ -?\d+\.\d+,-?\d+\.\d+/g) || []).length, 6);
  }
});

test("oblique brush bounds use all intersecting planes, not side anchor points", () => {
  const parsed = parseEntities(fixture());
  const angle = Math.PI / 4;
  for (const side of parsed.entities[0].brushes[0].sides) {
    side.points = side.points.map(([x, y, z]) => [
      x * Math.cos(angle) - y * Math.sin(angle),
      x * Math.sin(angle) + y * Math.cos(angle),
      z,
    ]);
  }
  const { bounds } = mapOverview(serializeMap(parsed));
  const expected = Math.sqrt(2) * 20;
  assert.ok(Math.abs(bounds.min[0] + expected) < 0.001);
  assert.ok(Math.abs(bounds.max[0] - expected) < 0.001);
  assert.ok(Math.abs(bounds.min[1] + expected) < 0.001);
  assert.ok(Math.abs(bounds.max[1] - expected) < 0.001);
});

test("FGD classes inherit and override base properties", () => {
  const classes = parseFgd(`
@BaseClass = Targetname [
 targetname(string) : "Target name" : ""
 spawnflags(flags) : "Flags"
]
@PointClass base(Targetname) size(-16 -16 -24, 16 16 32) = info_player_start : "Player start" [
 origin(vector) : "Origin" : "0 0 24"
 targetname(string) : "Spawn label" : "start"
]
`);
  const spawn = classes.find((item) => item.name === "info_player_start");
  assert.equal(spawn.bases[0], "Targetname");
  assert.deepEqual(spawn.properties.map((item) => item.name), ["targetname", "spawnflags", "origin"]);
  assert.equal(spawn.properties[0].description, "Spawn label");
  assert.equal(spawn.properties[2].default, "0 0 24");
});

test("FGD inheritance cycles are rejected", () => {
  assert.throws(
    () => parseFgd(`
@BaseClass base(B) = A [ a(string) : "A" ]
@BaseClass base(A) = B [ b(string) : "B" ]
`),
    /inheritance cycle/
  );
});

test("MCP edit creates a backup and undo restores the exact source", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
  const source = fixture();
  const name = `mcp-edit-test-${randomUUID()}`;
  const file = path.join(root, "map-lab", "work", `${name}.map`);
  const textFile = path.join(root, "map-lab", "work", `${name}.txt`);
  const relativePath = `work/${name}.map`;
  const backupDir = path.join(root, "map-lab", "work", ".mcp-backups");
  const backupDirExisted = fs.existsSync(backupDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, source);
  const call = (id, tool, args) => {
    const request = JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name: tool, arguments: args },
    });
    const response = spawnSync(process.execPath, ["map-lab/tools/mcp/server.mjs"], {
      cwd: root,
      input: `${request}\n`,
      encoding: "utf8",
      timeout: 15000,
    });
    assert.equal(response.status, 0, response.stderr);
    return JSON.parse(response.stdout);
  };
  try {
    const edit = call(1, "sof_map_add_entity", {
      path: relativePath,
      classname: "info_player_team1",
      properties: { origin: "64 0 24" },
    });
    assert.equal(edit.result.isError, undefined);
    assert.match(fs.readFileSync(file, "utf8"), /info_player_team1/);
    const undo = call(2, "sof_map_undo_last_edit", { path: relativePath });
    assert.equal(undo.result.isError, undefined);
    assert.equal(fs.readFileSync(file, "utf8"), source);
    const listed = call(3, "sof_map_list_backups", { path: relativePath });
    const backups = JSON.parse(listed.result.content[0].text);
    assert.deepEqual(backups.map((item) => item.kind).sort(), ["edit", "undo"]);

    const replacement = source.replace("MCP test", "MCP write replacement");
    const written = call(4, "sof_map_write", {
      path: relativePath,
      content: replacement,
      overwrite: true,
    });
    assert.match(written.result.content[0].text, /backup:/);
    const afterWrite = JSON.parse(call(5, "sof_map_list_backups", { path: relativePath }).result.content[0].text);
    const writeSnapshot = afterWrite.find((item) => item.reason === "sof_map_write overwrite");
    assert.ok(writeSnapshot);
    assert.equal(fs.readFileSync(path.resolve(root, writeSnapshot.snapshot), "utf8"), source);

    const built = call(6, "sof_map_build_blueprint", {
      blueprintPath: "templates/blueprint-example.json",
      outputPath: relativePath,
      overwrite: true,
    });
    assert.match(built.result.content[0].text, /backup:/);
    const afterBuild = JSON.parse(call(7, "sof_map_list_backups", { path: relativePath }).result.content[0].text);
    const buildSnapshot = afterBuild.find((item) => item.reason === "sof_map_build_blueprint overwrite");
    assert.ok(buildSnapshot);
    assert.equal(fs.readFileSync(path.resolve(root, buildSnapshot.snapshot), "utf8"), replacement);

    fs.writeFileSync(textFile, "before");
    const beforeTextWrite = backupFilesForSource(backupDir, path.relative(root, textFile));
    call(8, "sof_map_write", {
      path: `work/${name}.txt`,
      content: "after",
      overwrite: true,
    });
    assert.equal(fs.readFileSync(textFile, "utf8"), "after");
    assert.deepEqual(backupFilesForSource(backupDir, path.relative(root, textFile)), beforeTextWrite);
  } finally {
    fs.rmSync(file, { force: true });
    fs.rmSync(textFile, { force: true });
    if (fs.existsSync(backupDir)) {
      for (const entry of fs.readdirSync(backupDir)) {
        if (!entry.endsWith(".json")) continue;
        const manifestPath = path.join(backupDir, entry);
        const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
        if (manifest.source !== path.relative(root, file).split(path.sep).join("/")) continue;
        fs.rmSync(path.resolve(root, manifest.snapshot), { force: true });
        fs.rmSync(manifestPath, { force: true });
      }
    }
    if (!backupDirExisted && fs.existsSync(backupDir) && fs.readdirSync(backupDir).length === 0) {
      fs.rmdirSync(backupDir);
    }
  }
});

function backupFilesForSource(backupDir, source) {
  if (!fs.existsSync(backupDir)) return [];
  return fs.readdirSync(backupDir)
    .filter((entry) => entry.endsWith(".json"))
    .map((entry) => JSON.parse(fs.readFileSync(path.join(backupDir, entry), "utf8")))
    .filter((manifest) => manifest.source === source)
    .map((manifest) => manifest.id)
    .sort();
}

test("MCP launch captures engine output and rejects startup exits", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
  const bspPath = "map-lab/examples/tiny/boxctf/boxctf.bsp";
  assert.ok(fs.existsSync(path.join(root, bspPath)), "SoF v46 launch fixture should exist");
  const testId = randomUUID();
  const createdLogs = [];
  const spawnedPids = [];
  const launchLogDir = path.join(root, "map-lab", "work", "launch");
  const launchLogDirExisted = fs.existsSync(launchLogDir);
  const call = (id, args) => {
    const request = JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name: "sof_map_launch", arguments: args },
    });
    const result = spawnSync(process.execPath, ["map-lab/tools/mcp/server.mjs"], {
      cwd: root,
      input: `${request}\n`,
      encoding: "utf8",
      timeout: 15000,
    });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const mapsDirFor = (tag) => {
    const dir = path.join(root, "map-lab", "work", `launch-test-${testId}-${tag}`, "maps");
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  };
  try {
    const running = call(1, {
      path: bspPath,
      gameMapsDir: mapsDirFor("running"),
      enginePath: process.execPath,
      engineArgs: ["-e", "require('node:fs').writeSync(1,'ready stdout');require('node:fs').writeSync(2,'ready stderr');setTimeout(()=>process.exit(0),5000)"],
    });
    const started = JSON.parse(running.result.content[0].text);
    createdLogs.push(path.resolve(root, started.logPath));
    spawnedPids.push(started.pid);
    assert.equal(started.ok, true);
    assert.match(started.diagnostics, /ready stdout/);
    assert.match(started.diagnostics, /ready stderr/);
    assert.match(fs.readFileSync(path.resolve(root, started.logPath), "utf8"), /ready stdout/);

    const refused = call(2, {
      path: bspPath,
      gameMapsDir: mapsDirFor("refused"),
      enginePath: process.execPath,
      engineArgs: ["-e", "require('node:fs').writeSync(1,'map load refused');require('node:fs').writeSync(2,'missing asset');process.exit(13)"],
    });
    const failed = JSON.parse(refused.result.content[0].text);
    createdLogs.push(path.resolve(root, failed.logPath));
    assert.equal(refused.result.isError, true);
    assert.equal(failed.ok, false);
    assert.match(failed.error, /exited during startup wait/);
    assert.match(failed.diagnostics, /map load refused/);
    assert.match(failed.diagnostics, /missing asset/);
    assert.match(fs.readFileSync(path.resolve(root, failed.logPath), "utf8"), /missing asset/);
  } finally {
    for (const pid of spawnedPids) {
      if (!Number.isInteger(pid)) continue;
      try { process.kill(pid, "SIGTERM"); } catch { /* The test engine may have exited already. */ }
    }
    for (const log of createdLogs) fs.rmSync(log, { force: true });
    for (const tag of ["running", "refused"]) {
      fs.rmSync(path.join(root, "map-lab", "work", `launch-test-${testId}-${tag}`), {
        recursive: true,
        force: true,
      });
    }
    if (!launchLogDirExisted && fs.existsSync(launchLogDir) && fs.readdirSync(launchLogDir).length === 0) {
      fs.rmdirSync(launchLogDir);
    }
  }
});
