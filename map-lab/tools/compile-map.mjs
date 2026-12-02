#!/usr/bin/env node
/*
 * Compile a .map with the SoF SDK tools (sofbsp -> sofvis -> sofarghrad).
 *
 * The map is staged under map-lab/work/compile/<name>/base/maps because
 * sofbsp's SetQdirFromPath needs a path containing "base".
 *
 * Usage:
 *   node map-lab/tools/compile-map.mjs map-lab/work/foo/foo.map
 *   node map-lab/tools/compile-map.mjs --mode full --out map-lab/maps/foo map-lab/work/foo/foo.map
 *   node map-lab/tools/compile-map.mjs --json map-lab/templates/ctf-arena.map
 */
import path from "node:path";
import { compileMap, relToRepo } from "./maplib.mjs";

const args = process.argv.slice(2);
const json = args.includes("--json");
const valueOptions = new Set(["--mode", "--out", "--timeout", "--gamedir"]);
const modeIndex = args.indexOf("--mode");
const outIndex = args.indexOf("--out");
const timeoutIndex = args.indexOf("--timeout");
const gamedirIndex = args.indexOf("--gamedir");
const mode = modeIndex >= 0 ? args[modeIndex + 1] : "fast";
const outDir = outIndex >= 0 ? path.resolve(args[outIndex + 1]) : null;
const timeout = timeoutIndex >= 0 ? Number(args[timeoutIndex + 1]) : undefined;
const gamedir = gamedirIndex >= 0 ? path.resolve(args[gamedirIndex + 1]) : null;
const files = [];
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg.startsWith("--")) {
    if (valueOptions.has(arg)) i++;
    continue;
  }
  files.push(arg);
}

if (!files.length) {
  console.error(
    "Usage: node map-lab/tools/compile-map.mjs [--mode geometry|fast|full] [--out dir] [--gamedir dir] [--timeout ms] [--json] <map>..."
  );
  process.exit(2);
}

if (!["geometry", "fast", "full"].includes(mode)) {
  console.error(`Unknown mode: ${mode}`);
  process.exit(2);
}

let failed = false;
for (const file of files) {
  const abs = path.resolve(file);
  const result = compileMap(abs, {
    mode,
    outDir,
    gamedir,
    timeout: Number.isFinite(timeout) ? timeout : undefined,
  });
  if (json) {
    console.log(JSON.stringify({ file: relToRepo(abs), ...result }, null, 2));
  } else {
    console.log(result.log);
    if (result.ok) {
      console.log(`OK: ${result.bspPath}`);
    } else {
      console.error(`FAILED: ${result.error}`);
    }
  }
  if (!result.ok) failed = true;
}
process.exit(failed ? 1 : 0);
