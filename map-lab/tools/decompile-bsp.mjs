#!/usr/bin/env node
import path from "node:path";
import { decompileBspFiles } from "./sof-bsp-decompiler.mjs";
import { WORK_DIR, relToLab } from "./maplib.mjs";

function usage() {
  console.log(
    "Usage: npm run map:decompile -- [--out work/decompiled] [--force] <bsp-file-or-directory...>\n" +
      "Recursively decompiles SoF BSP v46 maps while preserving paths relative to the input root.\n" +
      "Requires the .NET 8 SDK; outputs are restricted to map-lab/work/."
  );
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    usage();
    return;
  }
  let outputDir = path.join(WORK_DIR, "decompiled");
  let force = false;
  const inputs = [];
  for (let index = 0; index < args.length; index++) {
    if (args[index] === "--out") {
      if (!args[index + 1]) throw new Error("--out requires a directory");
      outputDir = path.resolve(args[++index]);
    } else if (args[index] === "--force") {
      force = true;
    } else if (args[index].startsWith("--")) {
      throw new Error(`unknown option: ${args[index]}`);
    } else {
      inputs.push(path.resolve(args[index]));
    }
  }
  const results = decompileBspFiles(inputs, { outputDir, force });
  for (const result of results) {
    const destination = relToLab(result.output);
    console.log(
      result.ok
        ? `OK  ${result.input} -> ${destination} (${result.entities} entities, ${result.brushes} brushes)`
        : `ERR ${result.input}: ${result.error}`
    );
  }
  const succeeded = results.filter((result) => result.ok).length;
  const failed = results.length - succeeded;
  console.log(`Decompiled ${succeeded}/${results.length} BSP(s) -> ${relToLab(outputDir)}`);
  if (failed) process.exitCode = 1;
}

try {
  main();
} catch (error) {
  console.error(error.message || error);
  process.exitCode = 1;
}
