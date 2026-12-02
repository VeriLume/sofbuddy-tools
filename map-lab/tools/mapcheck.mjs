#!/usr/bin/env node
/*
 * Validate a .map source and check the CTF layout basics.
 *
 * Usage:
 *   node map-lab/tools/mapcheck.mjs map-lab/work/foo/foo.map
 *   node map-lab/tools/mapcheck.mjs --json map-lab/templates/ctf-arena.map
 *   node map-lab/tools/mapcheck.mjs --strict map-lab/maps/*.map
 */
import path from "node:path";
import {
  formatLintReport,
  lintMapFile,
  relToRepo,
} from "./maplib.mjs";

const args = process.argv.slice(2);
const json = args.includes("--json");
const strict = args.includes("--strict");
const quiet = args.includes("--quiet");
const files = args.filter((arg) => !arg.startsWith("--"));

if (!files.length) {
  console.error("Usage: node map-lab/tools/mapcheck.mjs [--json] [--strict] <map>...");
  process.exit(2);
}

let failed = false;
for (const file of files) {
  const abs = path.resolve(file);
  let result;
  try {
    result = lintMapFile(abs);
  } catch (error) {
    console.error(`${file}: ${error.message || error}`);
    failed = true;
    continue;
  }
  if (!quiet || json) {
    if (json) {
      console.log(JSON.stringify({ file: relToRepo(abs), ...result }, null, 2));
    } else {
      console.log(formatLintReport(result));
      console.log("");
    }
  }
  if (!result.ok || (strict && result.warnings.length)) failed = true;
}
process.exit(failed ? 1 : 0);
