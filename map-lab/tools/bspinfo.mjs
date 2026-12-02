#!/usr/bin/env node
/*
 * Inspect a compiled SoF BSP with the same parser the replay viewer uses.
 *
 * Usage:
 *   node map-lab/tools/bspinfo.mjs map-lab/work/foo/foo.bsp
 *   node map-lab/tools/bspinfo.mjs --json map-lab/examples/small/*.bsp
 */
import path from "node:path";
import { bspInfo, formatBspInfo, relToRepo } from "./maplib.mjs";

const args = process.argv.slice(2);
const json = args.includes("--json");
const files = args.filter((arg) => !arg.startsWith("--"));

if (!files.length) {
  console.error("Usage: node map-lab/tools/bspinfo.mjs [--json] <bsp>...");
  process.exit(2);
}

let failed = false;
for (const file of files) {
  const abs = path.resolve(file);
  try {
    const info = bspInfo(abs);
    if (json) console.log(JSON.stringify({ file: relToRepo(abs), ...info }, null, 2));
    else {
      console.log(formatBspInfo(info));
      console.log("");
    }
  } catch (error) {
    console.error(`${file}: ${error.message || error}`);
    failed = true;
  }
}
process.exit(failed ? 1 : 0);
