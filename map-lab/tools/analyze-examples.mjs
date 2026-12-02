#!/usr/bin/env node
/*
 * Crawl map-lab/examples and write CATALOG.json + CATALOG.md.
 *
 * The catalog is intentionally a summary, not a copy of the examples. Agents
 * read it to pick reference maps and compare spawn/item budgets.
 *
 * Usage:
 *   node map-lab/tools/analyze-examples.mjs
 *   node map-lab/tools/analyze-examples.mjs --json
 */
import { buildExampleCatalog, formatCatalog } from "./maplib.mjs";

const args = process.argv.slice(2);
const json = args.includes("--json");
const catalog = buildExampleCatalog();
if (json) {
  console.log(JSON.stringify(catalog, null, 2));
} else {
  console.log(formatCatalog(catalog));
  console.log("");
  console.log(
    `Catalog: ${catalog.count} entries -> map-lab/examples/CATALOG.json, map-lab/examples/CATALOG.md`
  );
}
