#!/usr/bin/env node
import path from "node:path";
import {
  distillMapFiles,
  writeDistillation,
} from "./map-intel.mjs";
import { WORK_DIR } from "./maplib.mjs";

function usage() {
  console.log(
    "Usage: node map-lab/tools/distill-examples.mjs [--out dir] [map.map-or-directory ...]\n" +
      "With no paths, distills every .map source under map-lab/examples/.\n" +
      "Outputs DNA JSON, elevation SVGs, style-bible.json and grouped-brush prefabs."
  );
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    usage();
    return;
  }
  let outputDir = path.join(WORK_DIR, "distilled");
  const maps = [];
  for (let index = 0; index < args.length; index++) {
    if (args[index] === "--out") {
      if (!args[index + 1]) throw new Error("--out requires a directory");
      outputDir = path.resolve(args[++index]);
    } else if (args[index].startsWith("--")) {
      throw new Error(`unknown option: ${args[index]}`);
    } else {
      maps.push(path.resolve(args[index]));
    }
  }
  const results = distillMapFiles(maps.length ? maps : undefined);
  if (!results.length) throw new Error("no .map sources found under the selected paths");
  const summary = writeDistillation(results, outputDir);
  console.log(
    `Distilled ${summary.mapCount} map(s), ${summary.prefabCount} grouped prefab(s) -> ${path.relative(process.cwd(), outputDir)}`
  );
}

try {
  main();
} catch (error) {
  console.error(error.message || error);
  process.exitCode = 1;
}
