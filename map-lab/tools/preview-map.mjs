#!/usr/bin/env node
/*
 * Render a compiled BSP through public/replay with headless Chrome.
 *
 * No demo is needed: the viewer uses the map spawn/intermission point as the
 * free camera. Without a PAK it renders the geometry with checker textures,
 * which is ideal for layout feedback while iterating.
 *
 * Usage:
 *   node map-lab/tools/preview-map.mjs map-lab/work/foo/foo.bsp
 *   node map-lab/tools/preview-map.mjs --view top map-lab/work/foo/foo.bsp
 *   node map-lab/tools/preview-map.mjs --pak pak0.pak --cam 0,-600,80,90,-4 map.bsp
 */
import path from "node:path";
import { previewMap, relToRepo } from "./maplib.mjs";

const args = process.argv.slice(2);
const takeValue = (name, fallback = null) => {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};
const json = args.includes("--json");
const noGore = args.includes("--no-gore");
const valueOptions = new Set([
  "--view",
  "--pak",
  "--cam",
  "--out",
  "--size",
  "--timeout",
]);
const files = [];
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg.startsWith("--")) {
    if (valueOptions.has(arg)) i++;
    continue;
  }
  files.push(arg);
}
const bspArg = files[0];

if (!bspArg) {
  console.error(
    "Usage: node map-lab/tools/preview-map.mjs [--view 3d|top|fp] [--pak file] [--cam x,y,z,yaw,pitch] [--out file] [--size 1400,900] [--json] <bsp>"
  );
  process.exit(2);
}

const result = await previewMap({
  bspPath: path.resolve(bspArg),
  pakPath: takeValue("--pak"),
  view: takeValue("--view", "3d"),
  cam: takeValue("--cam"),
  out: takeValue("--out"),
  size: takeValue("--size", "1400,900"),
  timeout: Number(takeValue("--timeout", "120000")),
  gore: !noGore,
});

if (json) {
  console.log(JSON.stringify({ file: relToRepo(path.resolve(bspArg)), ...result }, null, 2));
} else if (result.ok) {
  console.log(`preview: ${result.screenshot}`);
  console.log(`url: ${result.url}`);
} else {
  console.error(`preview failed: ${result.chromeError || result.stderr || "unknown error"}`);
  console.error(`url: ${result.url}`);
}
process.exit(result.ok ? 0 : 1);
