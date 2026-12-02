#!/usr/bin/env node
/*
 * End-to-end smoke test for the map lab.
 *
 * Validates the starter maps, compiles the geometry through the real SDK
 * tools, inspects the BSP and (if Chrome is available) renders one top-down
 * preview. Wine is required on Linux; Chrome is optional.
 *
 * Usage:
 *   node map-lab/tools/smoke.mjs
 *   npm run map:smoke
 */
import path from "node:path";
import {
  MAP_LAB,
  TEMPLATES_DIR,
  WORK_DIR,
  bspInfo,
  compileMap,
  formatBspInfo,
  labStatus,
  lintMapFile,
  previewMap,
  relToLab,
} from "./maplib.mjs";

const templates = ["tiny-box-ctf.map", "ctf-arena.map"];
const status = labStatus();
const failures = [];

console.log("SoF map lab smoke test");
console.log(`  compilers: ${status.compilers.map((c) => `${c.name}=${c.present}`).join(" ")}`);
console.log(`  wine: ${status.wine || "windows/direct"}`);
console.log(`  chrome: ${status.chrome || "not found"}`);
console.log("");

for (const name of templates) {
  const map = path.join(TEMPLATES_DIR, name);
  console.log(`== ${relToLab(map)}`);
  const lint = lintMapFile(map);
  if (!lint.ok) {
    failures.push(`${name}: ${lint.errors.length} lint errors`);
    for (const error of lint.errors) console.log(`  ERROR ${error}`);
    continue;
  }
  console.log(
    `  lint: ok (${lint.warnings.length} warnings) flags ${lint.ctf.flags.team1}/${lint.ctf.flags.team2} spawns ${lint.ctf.team1Spawns}/${lint.ctf.team2Spawns}`
  );
  const build = compileMap(map, {
    mode: "geometry",
    outDir: path.join(WORK_DIR, "smoke", path.basename(name, ".map")),
  });
  if (!build.ok) {
    failures.push(`${name}: compile failed: ${build.error}`);
    console.log(`  compile: FAILED (${build.error})`);
    continue;
  }
  console.log(`  compile: ok -> ${relToLab(build.bspPath)}`);
  const info = bspInfo(build.bspPath);
  console.log(
    `  bsp: ${info.faces} faces, ${info.textures.length} textures, flags ${info.ctf.flags.team1}/${info.ctf.flags.team2}, spawns ${info.ctf.team1Spawns}/${info.ctf.team2Spawns}`
  );
  if (!info.ctf.flags.team1 || !info.ctf.flags.team2) {
    failures.push(`${name}: BSP lost a CTF flag`);
  }
  if (name === "tiny-box-ctf.map" && status.chrome) {
    const preview = await previewMap({
      bspPath: build.bspPath,
      view: "top",
      outDir: path.join(WORK_DIR, "smoke", "tiny-box-ctf"),
      timeout: 60000,
    });
    if (!preview.ok) {
      failures.push(`preview failed: ${preview.chromeError || preview.stderr}`);
      console.log(`  preview: FAILED`);
    } else {
      console.log(`  preview: ${relToLab(preview.screenshot)}`);
    }
  }
  console.log("");
}

if (failures.length) {
  console.error("SMOKE FAILED");
  for (const failure of failures) console.error(`  ${failure}`);
  process.exit(1);
}
console.log("SMOKE OK");
