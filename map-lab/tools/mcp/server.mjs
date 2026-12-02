#!/usr/bin/env node
/*
 * Minimal dependency-free MCP stdio server for the SoF map lab.
 *
 * Tools:
 *   sof_map_lab_status  – workspace, compilers, Wine, Chrome, example counts
 *   sof_map_examples    – catalog of reference maps
 *   sof_map_read        – read a map/doc/entity file under map-lab
 *   sof_map_write       – write a .map/.md/.json/.txt under work/ or maps/
 *   sof_map_validate    – parse and lint a .map (CTF checks)
 *   sof_map_compile     – sofbsp -> sofvis -> sofarghrad
 *   sof_map_bsp_info    – inspect a compiled BSP
 *   sof_map_preview     – headless screenshot of a BSP in public/replay
 *   sof_map_catalog     – refresh examples/CATALOG.json + CATALOG.md
 *   sof_map_decompile   – recover editable brush/entity data from SoF BSP v46
 *   sof_map_distill     – map DNA, floorplans, style bible and grouped prefabs
 *   sof_map_build_blueprint – deterministically turn room JSON into .map
 *
 * Start with: node map-lab/tools/mcp/server.mjs
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { randomUUID } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import {
  EXAMPLES_DIR,
  MAP_LAB,
  MAPS_DIR,
  REPO_ROOT,
  WORK_DIR,
  bspInfo,
  buildExampleCatalog,
  compileMap,
  ensureDir,
  formatLintReport,
  isInside,
  labStatus,
  lintMapFile,
  previewMap,
  parseEntities,
  relToLab,
  relToRepo,
  readTextFile,
} from "../maplib.mjs";
import {
  MAP_EDITOR_TOOLS,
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
} from "./map-editing.mjs";
import { buildBlueprint } from "../blueprint-map.mjs";
import { distillMapFiles, writeDistillation } from "../map-intel.mjs";
import { decompileBspFiles } from "../sof-bsp-decompiler.mjs";

const SERVER = { name: "sof-map-lab", version: "1.0.0" };
const PROTOCOL_VERSION = "2024-11-05";
const BACKUP_DIR = path.join(WORK_DIR, ".mcp-backups");
const ENGINE_STARTUP_WAIT_MS = 1000;
const ENGINE_DIAGNOSTIC_TAIL_BYTES = 16 * 1024;

function send(message) {
  process.stdout.write(JSON.stringify(message) + "\n");
}

function textContent(text) {
  return { type: "text", text };
}

function errorResult(message) {
  return { content: [textContent(message)], isError: true };
}

function candidatePaths(input) {
  if (path.isAbsolute(input)) return [path.resolve(input)];
  const candidates = [path.resolve(MAP_LAB, input), path.resolve(REPO_ROOT, input)];
  return Array.from(new Set(candidates));
}

function resolveReadPath(input) {
  if (!input) throw new Error("path is required");
  const candidates = candidatePaths(input);
  const abs = candidates.find((candidate) => fs.existsSync(candidate));
  if (!abs) throw new Error(`file not found: ${input}`);
  if (!isInside(REPO_ROOT, abs)) throw new Error(`path is outside the repository: ${input}`);
  const real = fs.realpathSync(abs);
  if (!isInside(REPO_ROOT, real)) throw new Error(`path resolves outside the repository: ${input}`);
  return real;
}

function resolveOutputPath(input) {
  if (!input) throw new Error("path is required");
  const candidates = candidatePaths(input);
  const abs =
    candidates.find(
      (candidate) => isInside(WORK_DIR, candidate) || isInside(MAPS_DIR, candidate)
    ) || candidates[0];
  const allowed = isInside(WORK_DIR, abs) || isInside(MAPS_DIR, abs);
  if (!allowed) {
    throw new Error("outputs are only allowed under map-lab/work/ or map-lab/maps/");
  }
  let existing = abs;
  while (!fs.existsSync(existing)) {
    const parent = path.dirname(existing);
    if (parent === existing) break;
    existing = parent;
  }
  const realExisting = fs.realpathSync(existing);
  const safeRoots = [WORK_DIR, MAPS_DIR].map((root) => fs.realpathSync(root));
  if (!safeRoots.some((root) => isInside(root, realExisting))) {
    throw new Error("output path resolves through a symlink outside map-lab/work/ or map-lab/maps/");
  }
  return abs;
}

function resolveWritePath(input) {
  if (!input) throw new Error("path is required");
  const abs = resolveOutputPath(input);
  const ext = path.extname(abs).toLowerCase();
  if (![".map", ".md", ".json", ".txt"].includes(ext)) {
    throw new Error(`refusing to write ${ext || "extensionless"} file; use .map/.md/.json/.txt`);
  }
  return abs;
}

function resolveEditableMap(input) {
  const abs = resolveWritePath(input);
  if (path.extname(abs).toLowerCase() !== ".map") throw new Error("editing tools expect a .map source");
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw new Error(`map not found: ${input}`);
  return abs;
}

function resolveMapSource(input) {
  const abs = resolveReadPath(input);
  if (path.extname(abs).toLowerCase() !== ".map") throw new Error("expected a .map source");
  if (!fs.statSync(abs).isFile()) throw new Error(`map source is not a file: ${input}`);
  return abs;
}

function readParsedMap(abs) {
  const parsed = parseEntities(fs.readFileSync(abs, "utf8"));
  if (parsed.errors.length) throw new Error(`invalid .map: ${parsed.errors.join("; ")}`);
  return parsed;
}

function worldspawnIndex(parsed) {
  const index = parsed.entities.findIndex(
    (entity) => String(entity.keys.classname || "").toLowerCase() === "worldspawn"
  );
  if (index < 0) throw new Error("map has no worldspawn entity");
  return index;
}

function atomicWrite(file, content) {
  ensureDir(path.dirname(file));
  const temporary = `${file}.mcp-${process.pid}-${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, content, { flag: "wx" });
    fs.renameSync(temporary, file);
  } catch (error) {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    throw error;
  }
}

function backupFiles() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs.readdirSync(BACKUP_DIR)
    .filter((name) => name.endsWith(".json"))
    .map((name) => {
      try {
        return JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, name), "utf8"));
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function createSnapshot(mapPath, content, kind = "edit", reason = null) {
  ensureDir(BACKUP_DIR);
  const id = `${Date.now()}-${randomUUID()}`;
  const snapshot = path.join(BACKUP_DIR, `${id}.map`);
  const manifestPath = path.join(BACKUP_DIR, `${id}.json`);
  const manifest = {
    id,
    source: relToRepo(mapPath),
    snapshot: relToRepo(snapshot),
    createdAt: new Date().toISOString(),
    kind,
    reason,
    consumed: false,
  };
  fs.writeFileSync(snapshot, content, { flag: "wx" });
  try {
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { flag: "wx" });
  } catch (error) {
    fs.unlinkSync(snapshot);
    throw error;
  }
  return manifest;
}

function commitMapEdit(mapPath, parsed, description) {
  const nextText = serializeMap(parsed);
  const validated = parseEntities(nextText);
  if (validated.errors.length) throw new Error(`edit would produce invalid MAP: ${validated.errors.join("; ")}`);
  const before = fs.readFileSync(mapPath, "utf8");
  const backup = createSnapshot(mapPath, before, "edit", description);
  atomicWrite(mapPath, nextText);
  return { description, backupId: backup.id, path: relToRepo(mapPath) };
}

function groupedDiagnostics(log) {
  const errors = [];
  const warnings = new Map();
  for (const rawLine of log.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/\b(?:error|fatal)\b|failed with|could not complete|cannot find/i.test(line)) {
      if (!errors.includes(line)) errors.push(line);
    }
    if (/\bwarning\b|\bwarn(?:ing)?\s*:/i.test(line)) {
      const current = warnings.get(line) || { message: line, count: 0 };
      current.count++;
      warnings.set(line, current);
    }
  }
  return { errors, warnings: [...warnings.values()] };
}

function recentCompilerFiles(root, newerThan) {
  if (!fs.existsSync(root)) return [];
  const found = [];
  const stack = [root];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const file = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(file);
      else if (/\.(?:log|pts)$/i.test(entry.name)) {
        const stat = fs.statSync(file);
        if (stat.mtimeMs >= newerThan) found.push(file);
      }
    }
  }
  return found;
}

function leakPointsFromLogs(log, files) {
  const points = [];
  const inline = /(?:leak(?:ed)?(?:\s+at|\s+point)?|point file)[^\n]*?(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/gi;
  for (const match of log.matchAll(inline)) {
    points.push(match.slice(1, 4).map(Number));
  }
  for (const file of files.filter((item) => item.endsWith(".pts"))) {
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const values = line.trim().split(/\s+/).map(Number);
      if (values.length === 3 && values.every(Number.isFinite)) points.push(values);
    }
  }
  return points.filter((point, index) =>
    !points.slice(0, index).some((other) => other.every((value, axis) => value === point[axis]))
  );
}

function readLogTail(file) {
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size;
    const length = Math.min(size, ENGINE_DIAGNOSTIC_TAIL_BYTES);
    const buffer = Buffer.alloc(length);
    fs.readSync(fd, buffer, 0, length, Math.max(0, size - length));
    return { text: buffer.toString("utf8"), truncated: size > length };
  } finally {
    fs.closeSync(fd);
  }
}

async function launchEngine(executable, args, cwd, logPath) {
  ensureDir(path.dirname(logPath));
  const logFd = fs.openSync(logPath, "wx");
  fs.writeSync(logFd, `[${new Date().toISOString()}] starting engine: ${executable}\n`);
  let descriptorOpen = true;
  const closeLogDescriptor = () => {
    if (!descriptorOpen) return;
    descriptorOpen = false;
    fs.closeSync(logFd);
  };
  let child;
  try {
    child = spawn(executable, args, {
      cwd,
      detached: true,
      stdio: ["ignore", logFd, logFd],
      windowsHide: true,
    });
  } catch (error) {
    closeLogDescriptor();
    const log = readLogTail(logPath);
    return {
      ok: false,
      error: `engine failed to start: ${error.message}`,
      pid: null,
      diagnostics: log.text,
      diagnosticsTruncated: log.truncated,
      logPath,
    };
  }
  return await new Promise((resolve) => {
    let settled = false;
    let spawned = false;
    const finish = (ok, error = null) => {
      if (settled) return;
      settled = true;
      closeLogDescriptor();
      const log = readLogTail(logPath);
      resolve({
        ok,
        error,
        pid: ok ? child.pid : null,
        diagnostics: log.text,
        diagnosticsTruncated: log.truncated,
        logPath,
      });
    };
    child.once("error", (error) => finish(false, `engine failed to start: ${error.message}`));
    child.once("exit", (code, signal) => {
      if (!settled) {
        finish(false, `engine exited during startup wait (code ${code ?? "null"}, signal ${signal ?? "none"})`);
      }
    });
    child.once("spawn", () => {
      spawned = true;
      closeLogDescriptor();
      setTimeout(() => {
        if (settled) return;
        if (!spawned || child.exitCode !== null || child.signalCode !== null) {
          finish(false, `engine exited during startup wait (code ${child.exitCode ?? "null"}, signal ${child.signalCode ?? "none"})`);
          return;
        }
        try {
          process.kill(child.pid, 0);
        } catch (error) {
          finish(false, `engine is no longer running after startup wait: ${error.message}`);
          return;
        }
        child.unref();
        finish(true);
      }, ENGINE_STARTUP_WAIT_MS);
    });
  });
}

const TOOLS = [
  {
    name: "sof_map_lab_status",
    description:
      "Show map-lab status: examples, Wine, Chrome, SoF compilers and .NET 8 availability for BSP decompilation. Call this first.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "sof_map_examples",
    description:
      "List the curated reference maps in map-lab/examples with their CTF/entity metrics. Use this to choose a size category and compare spawn, flag, weapon and item budgets.",
    inputSchema: {
      type: "object",
      properties: {
        category: {
          type: "string",
          enum: ["tiny", "small", "medium", "large", "unfiled"],
          description: "Optional category filter.",
        },
        refresh: {
          type: "boolean",
          description: "Re-scan examples before listing (default true).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "sof_map_read",
    description:
      "Read a .map, .md, .json or .txt file under the repository. Use for examples, templates, reference docs and existing work.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path relative to map-lab/ or absolute inside the repo." },
        maxBytes: { type: "number", description: "Maximum bytes to read (default 2000000)." },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
  {
    name: "sof_map_write",
    description:
      "Create or overwrite a .map/.md/.json/.txt file under map-lab/work/ (scratch) or map-lab/maps/ (finished). Parent directories are created.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Target path under map-lab/work/ or map-lab/maps/." },
        content: { type: "string", description: "Full text content." },
        overwrite: { type: "boolean", description: "Allow replacing an existing file (default false)." },
      },
      required: ["path", "content"],
      additionalProperties: false,
    },
  },
  {
    name: "sof_map_validate",
    description:
      "Parse and lint a .map source. Checks brush structure, worldspawn, CTF flags/bases, team spawns, flag/base pairing, spawn separation, map bounds, lighting and unknown classnames.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path to the .map file." },
        strict: { type: "boolean", description: "Treat warnings as failures." },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
  {
    name: "sof_map_compile",
    description:
      "Compile a .map with sofbsp -> sofvis -> sofarghrad. Modes: geometry (fast layout check), fast (default), full (slower final lighting). Returns the output BSP path and compiler log.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path to the .map source." },
        mode: { type: "string", enum: ["geometry", "fast", "full"], description: "Compile mode (default fast)." },
        gamedir: {
          type: "string",
          description: "Optional SoF game directory containing textures/ for sofarghrad.",
        },
        outDir: { type: "string", description: "Optional output directory for the .bsp/.prt." },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
  {
    name: "sof_map_bsp_info",
    description:
      "Inspect a compiled BSP: faces, vertices, textures, models, bounds, entity classes and CTF counts.",
    inputSchema: {
      type: "object",
      properties: { path: { type: "string", description: "Path to the .bsp." } },
      required: ["path"],
      additionalProperties: false,
    },
  },
  {
    name: "sof_map_preview",
    description:
      "Render a compiled BSP through public/replay in headless Chrome and return a PNG (3D, top-down or flat first-person). Without a PAK it uses checker textures, which is ideal for layout iteration.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path to the .bsp." },
        pak: { type: "string", description: "Optional PAK path inside the repository." },
        view: { type: "string", enum: ["3d", "top", "fp"], description: "View mode (default 3d)." },
        cam: { type: "string", description: "Optional camera x,y,z,yaw,pitch." },
        out: { type: "string", description: "Optional PNG output path." },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
  {
    name: "sof_map_catalog",
    description:
      "Rebuild map-lab/examples/CATALOG.json and CATALOG.md from the maps currently in examples/.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "sof_map_decompile",
    description:
      "Decompile SoF BSP v46 files or directories to editable .map drafts under map-lab/work/. Requires .NET 8; recovered geometry is not guaranteed to recompile leak-free.",
    inputSchema: {
      type: "object",
      properties: {
        paths: {
          type: "array",
          items: { type: "string" },
          description: "One or more repository .bsp paths or directories, recursively scanned.",
        },
        outputDir: {
          type: "string",
          description: "Output directory under map-lab/work/ (default work/decompiled).",
        },
        overwrite: {
          type: "boolean",
          description: "Allow replacing existing .map files (default false).",
        },
      },
      required: ["paths"],
      additionalProperties: false,
    },
  },
  {
    name: "sof_map_distill",
    description:
      "Analyze editable .map sources or directories and write compact map DNA, elevation floorplan SVGs, a texture/entity style bible and normalized func_group prefab candidates under map-lab/work/ or map-lab/maps/.",
    inputSchema: {
      type: "object",
      properties: {
        paths: {
          type: "array",
          items: { type: "string" },
          description: "Optional .map files or directories. Defaults to sources under map-lab/examples/.",
        },
        outputDir: {
          type: "string",
          description: "Output directory under map-lab/work/ or map-lab/maps/ (default work/distilled).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "sof_map_build_blueprint",
    description:
      "Build a deterministic sealed .map from a JSON room/connection blueprint, point entities and optional normalized prefab catalog. Output must be under map-lab/work/ or map-lab/maps/.",
    inputSchema: {
      type: "object",
      properties: {
        blueprintPath: { type: "string", description: "Blueprint .json path under the repository." },
        outputPath: { type: "string", description: "Target .map path under map-lab/work/ or map-lab/maps/." },
        prefabCatalog: { type: "string", description: "Optional prefab catalog JSON path; defaults to blueprint.prefabCatalog." },
        overwrite: { type: "boolean", description: "Allow replacing an existing map (default false)." },
      },
      required: ["blueprintPath", "outputPath"],
      additionalProperties: false,
    },
  },
  ...MAP_EDITOR_TOOLS,
];

function toolResult(text, extraContent = []) {
  return { content: [textContent(text), ...extraContent] };
}

async function callTool(name, args) {
  switch (name) {
    case "sof_map_lab_status": {
      const status = labStatus();
      return toolResult(JSON.stringify(status, null, 2));
    }
    case "sof_map_examples": {
      const catalog =
        args.refresh === false
          ? readCatalog()
          : buildExampleCatalog({ write: true });
      const filtered =
        args.category
          ? catalog.entries.filter((entry) => entry.category === args.category)
          : catalog.entries;
      const lines = [`Examples: ${filtered.length}`, ""];
      for (const entry of filtered) {
        const counts = entry.counts || {};
        const ctf = entry.ctf || {};
        lines.push(
          `- [${entry.category}] ${entry.path} (${entry.type})` +
            ` spawns ${ctf.team1Spawns ?? "?"}/${ctf.team2Spawns ?? "?"}` +
            ` flags ${ctf.flags?.team1 ?? "?"}/${ctf.flags?.team2 ?? "?"}` +
            ` weapons ${counts.weapons ?? "?"} items ${counts.items ?? "?"}`
        );
      }
      lines.push("", `Catalog: ${relToLab(EXAMPLES_DIR)}/CATALOG.md`);
      return toolResult(lines.join("\n"));
    }
    case "sof_map_read": {
      const abs = resolveReadPath(args.path);
      const maxBytes = Math.max(1, Math.min(16 * 1024 * 1024, args.maxBytes || 2_000_000));
      const stat = fs.statSync(abs);
      if (stat.size > maxBytes) {
        throw new Error(`file is ${stat.size} bytes; maxBytes is ${maxBytes}`);
      }
      return toolResult(fs.readFileSync(abs, "utf8"));
    }
    case "sof_map_write": {
      const abs = resolveWritePath(args.path);
      if (fs.existsSync(abs) && !args.overwrite) {
        throw new Error(`file already exists (set overwrite=true): ${relToLab(abs)}`);
      }
      const backup =
        path.extname(abs).toLowerCase() === ".map" && fs.existsSync(abs) && args.overwrite
          ? createSnapshot(abs, fs.readFileSync(abs, "utf8"), "edit", "sof_map_write overwrite")
          : null;
      ensureDir(path.dirname(abs));
      fs.writeFileSync(abs, String(args.content ?? ""), "utf8");
      return toolResult(
        `wrote ${relToLab(abs)} (${String(args.content ?? "").length} bytes)` +
          (backup ? `\nbackup: ${backup.id}` : "")
      );
    }
    case "sof_map_validate": {
      const abs = resolveReadPath(args.path);
      const result = lintMapFile(abs);
      const strictFail = Boolean(args.strict) && result.warnings.length > 0;
      const report = formatLintReport(result);
      return {
        content: [textContent(report)],
        isError: !result.ok || strictFail,
      };
    }
    case "sof_map_compile": {
      const abs = resolveReadPath(args.path);
      if (path.extname(abs).toLowerCase() !== ".map") throw new Error("compile expects a .map");
      const result = compileMap(abs, {
        mode: args.mode || "fast",
        gamedir: args.gamedir || null,
        outDir: args.outDir ? resolveOutputPath(args.outDir) : null,
      });
      const tail = result.log ? result.log.slice(-8000) : "";
      const summary = result.ok
        ? `compiled ${relToRepo(abs)} (${result.mode})\nBSP: ${relToRepo(result.bspPath)}\nLog: ${relToRepo(result.logPath)}`
        : `compile failed: ${result.error}\nLog: ${relToRepo(result.logPath)}`;
      return {
        content: [textContent(`${summary}\n\n${tail}`)],
        isError: !result.ok,
      };
    }
    case "sof_map_bsp_info": {
      const abs = resolveReadPath(args.path);
      if (path.extname(abs).toLowerCase() !== ".bsp") throw new Error("bsp_info expects a .bsp");
      return toolResult(JSON.stringify(bspInfo(abs), null, 2));
    }
    case "sof_map_preview": {
      const abs = resolveReadPath(args.path);
      if (path.extname(abs).toLowerCase() !== ".bsp") throw new Error("preview expects a .bsp");
      const result = await previewMap({
        bspPath: abs,
        pakPath: args.pak ? resolveReadPath(args.pak) : null,
        view: args.view || "3d",
        cam: args.cam || null,
        out: args.out ? resolveOutputPath(args.out) : null,
      });
      if (!result.ok) {
        return errorResult(
          `preview failed: ${result.chromeError || result.stderr || "unknown error"}\nURL: ${result.url}`
        );
      }
      const content = [textContent(`preview: ${relToRepo(result.screenshot)}\nurl: ${result.url}`)];
      try {
        const data = fs.readFileSync(result.screenshot).toString("base64");
        content.push({ type: "image", data, mimeType: "image/png" });
      } catch {
        // Text path is still useful if the image cannot be read.
      }
      return { content };
    }
    case "sof_map_catalog": {
      const catalog = buildExampleCatalog({ write: true });
      return toolResult(
        `catalog: ${catalog.count} entries\n${relToLab(EXAMPLES_DIR)}/CATALOG.json\n${relToLab(EXAMPLES_DIR)}/CATALOG.md`
      );
    }
    case "sof_map_decompile": {
      if (!Array.isArray(args.paths) || args.paths.length === 0) {
        throw new Error("paths must contain one or more .bsp files or directories");
      }
      const inputs = args.paths.map((input) => {
        const abs = resolveReadPath(input);
        if (fs.statSync(abs).isFile() && path.extname(abs).toLowerCase() !== ".bsp") {
          throw new Error(`decompile expects .bsp sources or directories: ${input}`);
        }
        return abs;
      });
      const outputDir = resolveOutputPath(args.outputDir || "work/decompiled");
      const results = decompileBspFiles(inputs, {
        outputDir,
        force: Boolean(args.overwrite),
      });
      const succeeded = results.filter((result) => result.ok).length;
      const lines = [
        `decompiled ${succeeded}/${results.length} BSP(s)`,
        `output: ${relToRepo(outputDir)}`,
      ];
      for (const result of results) {
        lines.push(
          result.ok
            ? `OK  ${relToRepo(result.input)} -> ${relToRepo(result.output)} (${result.entities} entities, ${result.brushes} brushes)`
            : `ERR ${relToRepo(result.input)}: ${result.error}`
        );
      }
      return {
        content: [textContent(lines.join("\n"))],
        isError: succeeded !== results.length,
      };
    }
    case "sof_map_distill": {
      const inputs = args.paths
        ? args.paths.map((input) => resolveReadPath(input))
        : undefined;
      const results = distillMapFiles(inputs);
      if (!results.length) {
        throw new Error("no .map sources found under map-lab/examples/");
      }
      const outputDir = resolveOutputPath(args.outputDir || "work/distilled");
      const summary = writeDistillation(results, outputDir);
      return toolResult(
        `distilled ${summary.mapCount} map(s), ${summary.prefabCount} grouped prefab(s)\noutput: ${relToRepo(outputDir)}\nstyle bible: ${relToRepo(path.join(outputDir, "style-bible.json"))}`
      );
    }
    case "sof_map_build_blueprint": {
      const blueprintPath = resolveReadPath(args.blueprintPath);
      if (path.extname(blueprintPath).toLowerCase() !== ".json") {
        throw new Error("blueprintPath must be a .json file");
      }
      const blueprint = JSON.parse(readTextFile(blueprintPath));
      let prefabCatalog = [];
      if (args.prefabCatalog || blueprint.prefabCatalog) {
        const catalogPath = args.prefabCatalog
          ? resolveReadPath(args.prefabCatalog)
          : resolveReadPath(
              path.resolve(path.dirname(blueprintPath), blueprint.prefabCatalog)
            );
        if (path.extname(catalogPath).toLowerCase() !== ".json") {
          throw new Error("prefabCatalog must be a .json file");
        }
        prefabCatalog = JSON.parse(readTextFile(catalogPath));
        if (!Array.isArray(prefabCatalog)) throw new Error("prefab catalog must be a JSON array");
      }
      const { text, stats } = buildBlueprint(blueprint, { prefabCatalog });
      const outputPath = resolveWritePath(args.outputPath);
      if (fs.existsSync(outputPath) && !args.overwrite) {
        throw new Error(`file already exists (set overwrite=true): ${relToLab(outputPath)}`);
      }
      const backup =
        path.extname(outputPath).toLowerCase() === ".map" && fs.existsSync(outputPath) && args.overwrite
          ? createSnapshot(outputPath, fs.readFileSync(outputPath, "utf8"), "edit", "sof_map_build_blueprint overwrite")
          : null;
      ensureDir(path.dirname(outputPath));
      fs.writeFileSync(outputPath, text, "utf8");
      return toolResult(
        `built ${relToRepo(outputPath)}\n${stats.rooms} rooms, ${stats.connections} connections, ${stats.brushes} brushes, ${stats.entities} entities` +
          (backup ? `\nbackup: ${backup.id}` : "")
      );
    }
    case "sof_map_overview": {
      const abs = resolveMapSource(args.path);
      return toolResult(JSON.stringify(mapOverview(fs.readFileSync(abs, "utf8")), null, 2));
    }
    case "sof_map_list_entities": {
      const abs = resolveMapSource(args.path);
      const parsed = readParsedMap(abs);
      return toolResult(JSON.stringify(parsed.entities.map(entityInfo), null, 2));
    }
    case "sof_map_get_entity": {
      const abs = resolveMapSource(args.path);
      const parsed = readParsedMap(abs);
      const { entity, index } = resolveEntity(parsed.entities, args.entityId);
      return toolResult(JSON.stringify(entityInfo(entity, index), null, 2));
    }
    case "sof_map_add_entity": {
      const abs = resolveEditableMap(args.path);
      const parsed = readParsedMap(abs);
      const created = addEntity(parsed, args.classname, args.properties || {});
      const edit = commitMapEdit(abs, parsed, `added ${args.classname}`);
      return toolResult(JSON.stringify({ ...edit, entity: created }, null, 2));
    }
    case "sof_map_set_entity_properties": {
      const abs = resolveEditableMap(args.path);
      const parsed = readParsedMap(abs);
      const entity = setEntityProperties(parsed, args.entityId, args.properties);
      const edit = commitMapEdit(abs, parsed, "updated entity properties");
      return toolResult(JSON.stringify({ ...edit, entity: entityInfo(entity, parsed.entities.indexOf(entity)) }, null, 2));
    }
    case "sof_map_delete_entity": {
      const abs = resolveEditableMap(args.path);
      const parsed = readParsedMap(abs);
      const deleted = deleteEntity(parsed, args.entityId);
      const edit = commitMapEdit(abs, parsed, `deleted entity ${deleted.id}`);
      return toolResult(JSON.stringify({ ...edit, deleted }, null, 2));
    }
    case "sof_map_add_brush_box": {
      const abs = resolveEditableMap(args.path);
      const parsed = readParsedMap(abs);
      const brushIndex = addBrushBox(parsed, args.entityId ?? worldspawnIndex(parsed), args.min, args.max, args.texture);
      const edit = commitMapEdit(abs, parsed, "added box brush");
      return toolResult(JSON.stringify({ ...edit, brushIndex }, null, 2));
    }
    case "sof_map_delete_brush": {
      const abs = resolveEditableMap(args.path);
      const parsed = readParsedMap(abs);
      const brushIndex = deleteBrush(parsed, args.entityId ?? worldspawnIndex(parsed), args.brushIndex);
      const edit = commitMapEdit(abs, parsed, `deleted brush ${brushIndex}`);
      return toolResult(JSON.stringify({ ...edit, brushIndex }, null, 2));
    }
    case "sof_map_translate_entity": {
      const abs = resolveEditableMap(args.path);
      const parsed = readParsedMap(abs);
      const entity = translateEntity(parsed, args.entityId, args.delta);
      const edit = commitMapEdit(abs, parsed, "translated entity");
      return toolResult(JSON.stringify({ ...edit, entity: entityInfo(entity, parsed.entities.indexOf(entity)) }, null, 2));
    }
    case "sof_map_preview_svg": {
      const abs = resolveMapSource(args.path);
      const svg = orthographicSvg(fs.readFileSync(abs, "utf8"), args.view || "top");
      let output = null;
      if (args.out) {
        output = resolveOutputPath(args.out);
        if (path.extname(output).toLowerCase() !== ".svg") throw new Error("SVG output path must end in .svg");
        if (fs.existsSync(output)) throw new Error(`SVG output already exists: ${relToRepo(output)}`);
        ensureDir(path.dirname(output));
        fs.writeFileSync(output, svg, { flag: "wx" });
      }
      return toolResult(output ? `wrote ${relToRepo(output)}\n${svg}` : svg);
    }
    case "sof_map_fgd_classes": {
      const fgdPath = args.path || process.env.SOF_MAP_FGD;
      if (!fgdPath) throw new Error("FGD path is required (or set SOF_MAP_FGD); no FGD is bundled with this workspace");
      const abs = resolveReadPath(fgdPath);
      if (path.extname(abs).toLowerCase() !== ".fgd") throw new Error("FGD path must end in .fgd");
      const classes = parseFgd(readTextFile(abs));
      const selected = args.classname
        ? classes.filter((item) => item.name === args.classname)
        : classes;
      if (args.classname && !selected.length) throw new Error(`FGD class not found: ${args.classname}`);
      return toolResult(JSON.stringify(selected, null, 2));
    }
    case "sof_map_list_backups": {
      const source = args.path ? relToRepo(resolveEditableMap(args.path)) : null;
      const backups = backupFiles().filter((item) => !source || item.source === source);
      return toolResult(JSON.stringify(backups, null, 2));
    }
    case "sof_map_undo_last_edit": {
      const abs = resolveEditableMap(args.path);
      const source = relToRepo(abs);
      const target = backupFiles().find((item) => item.source === source && item.kind === "edit" && !item.consumed);
      if (!target) throw new Error(`no undoable edit snapshot for ${source}`);
      const snapshotPath = path.resolve(REPO_ROOT, target.snapshot);
      if (!isInside(BACKUP_DIR, snapshotPath) || !fs.existsSync(snapshotPath)) {
        throw new Error("backup snapshot is missing or outside the backup store");
      }
      const restored = fs.readFileSync(snapshotPath, "utf8");
      const validation = parseEntities(restored);
      if (validation.errors.length) throw new Error(`snapshot is invalid: ${validation.errors.join("; ")}`);
      createSnapshot(abs, fs.readFileSync(abs, "utf8"), "undo", "undo last edit");
      atomicWrite(abs, restored);
      target.consumed = true;
      fs.writeFileSync(path.join(BACKUP_DIR, `${target.id}.json`), `${JSON.stringify(target, null, 2)}\n`);
      return toolResult(`restored ${source} from snapshot ${target.id}`);
    }
    case "sof_map_compile_ericw": {
      const input = resolveReadPath(args.path);
      if (path.extname(input).toLowerCase() !== ".map") throw new Error("compile expects a .map source");
      const binDir = process.env.SOF_MAP_ERICW_BIN;
      if (!binDir || !fs.existsSync(binDir) || !fs.statSync(binDir).isDirectory()) {
        throw new Error("ericw compiler directory is not configured; set SOF_MAP_ERICW_BIN to a directory containing qbsp, vis and light");
      }
      const sdkBin = process.env.SOF_MAP_SDK_BIN || path.join(REPO_ROOT, "sof-sdk", "Bin");
      if (!fs.existsSync(sdkBin)) throw new Error(`SoF SDK tools are not available: ${sdkBin}`);
      const gameBaseDir = args.gameBaseDir || process.env.SOF_GAME_BASE;
      if (!gameBaseDir || !fs.existsSync(gameBaseDir) || !fs.statSync(gameBaseDir).isDirectory()) {
        throw new Error("SoF Base directory is not configured; pass gameBaseDir or set SOF_GAME_BASE");
      }
      if (args.fitSofVisibility && !args.lightOnly) {
        throw new Error("fitSofVisibility requires lightOnly because full SoF post-processing recomputes visibility");
      }
      const timeoutMs = args.timeoutMs || 600000;
      const mapName = path.basename(input, path.extname(input));
      const label = `${mapName}-${Date.now()}-${randomUUID().slice(0, 8)}`;
      const defaultDir = path.join(WORK_DIR, "ericw-mcp", label);
      const destination = args.outPath ? resolveOutputPath(args.outPath) : path.join(defaultDir, `${mapName}.bsp`);
      if (path.extname(destination).toLowerCase() !== ".bsp") throw new Error("BSP output path must end in .bsp");
      if (fs.existsSync(destination)) throw new Error(`BSP output already exists: ${relToRepo(destination)}`);
      ensureDir(path.dirname(destination));
      const started = Date.now();
      const script = path.join(MAP_LAB, "tools", "compile-ericw-sof.mjs");
      const commandArgs = [
        script,
        "--bin-dir", path.resolve(binDir),
        "--sof-bin-dir", path.resolve(sdkBin),
        "--gamedir", path.resolve(gameBaseDir),
        "--out", destination,
        args.lightOnly ? "--sof-light-only" : "--sof-postprocess",
        "--timeout", String(timeoutMs),
      ];
      if (args.nofill) commandArgs.push("--nofill");
      if (args.fitSofVisibility) commandArgs.push("--fit-sof-visibility");
      commandArgs.push(input);
      const result = spawnSync(process.execPath, commandArgs, {
        cwd: REPO_ROOT,
        encoding: "utf8",
        timeout: timeoutMs + 30000,
        maxBuffer: 64 * 1024 * 1024,
      });
      let log = `${result.stdout || ""}\n${result.stderr || ""}`;
      const logFiles = recentCompilerFiles(path.join(WORK_DIR, "ericw-sof"), started);
      for (const file of logFiles.filter((item) => item.endsWith(".log"))) {
        log += `\n${fs.readFileSync(file, "utf8")}`;
      }
      const diagnostics = groupedDiagnostics(log);
      const success = result.status === 0 && fs.existsSync(destination);
      if (!success && !diagnostics.errors.length) {
        diagnostics.errors.push(result.error?.message || `compiler exited with status ${result.status ?? "unknown"}`);
      }
      const response = {
        ok: success,
        source: relToRepo(input),
        bsp: success ? relToRepo(destination) : null,
        errors: diagnostics.errors,
        groupedWarnings: diagnostics.warnings,
        leakCoordinates: leakPointsFromLogs(log, logFiles),
        logs: log.slice(-24000),
      };
      return {
        content: [textContent(JSON.stringify(response, null, 2))],
        isError: !success,
      };
    }
    case "sof_map_launch": {
      const bspPath = resolveReadPath(args.path);
      if (path.extname(bspPath).toLowerCase() !== ".bsp") throw new Error("launch expects a compiled .bsp file");
      const bsp = bspInfo(bspPath);
      if (bsp.version !== 46) throw new Error(`launch expects a Soldier of Fortune BSP v46 (found v${bsp.version})`);
      const gameMapsDir = args.gameMapsDir || process.env.SOF_GAME_MAPS_DIR;
      const engineInput = args.enginePath || process.env.SOF_ENGINE;
      if (!gameMapsDir) throw new Error("game maps directory is not configured; set SOF_GAME_MAPS_DIR or pass gameMapsDir");
      if (!engineInput) throw new Error("SoF engine is not configured; set SOF_ENGINE or pass enginePath");
      const mapsDir = path.resolve(gameMapsDir);
      const enginePath = path.resolve(engineInput);
      const engineRunner = args.engineRunner || process.env.SOF_ENGINE_RUNNER || null;
      if (!fs.existsSync(mapsDir) || !fs.statSync(mapsDir).isDirectory()) throw new Error(`configured game maps directory does not exist: ${mapsDir}`);
      if (!fs.existsSync(enginePath) || !fs.statSync(enginePath).isFile()) throw new Error(`configured engine executable does not exist: ${enginePath}`);
      if (process.platform !== "win32" && enginePath.toLowerCase().endsWith(".exe") && !engineRunner) {
        throw new Error("Windows SoF engine detected on this platform; configure SOF_ENGINE_RUNNER (for example wine)");
      }
      if (process.platform !== "win32" && !engineRunner && (fs.statSync(enginePath).mode & 0o111) === 0) {
        throw new Error(`configured engine is not executable: ${enginePath}`);
      }
      const mapName = path.basename(bspPath, path.extname(bspPath));
      const installedPath = path.join(mapsDir, `${mapName}.bsp`);
      if (path.resolve(installedPath) !== path.resolve(bspPath) && fs.existsSync(installedPath)) {
        throw new Error(`refusing to overwrite existing game map: ${installedPath}`);
      }
      let engineArgs = args.engineArgs;
      if (!engineArgs && process.env.SOF_ENGINE_ARGS) {
        try { engineArgs = JSON.parse(process.env.SOF_ENGINE_ARGS); }
        catch { throw new Error("SOF_ENGINE_ARGS must be a JSON string array"); }
      }
      if (engineArgs != null && (!Array.isArray(engineArgs) || engineArgs.some((value) => typeof value !== "string"))) {
        throw new Error("engineArgs must be an array of strings");
      }
      if (path.resolve(installedPath) !== path.resolve(bspPath)) {
        fs.copyFileSync(bspPath, installedPath, fs.constants.COPYFILE_EXCL);
      }
      const launchArgs = [...(engineArgs || []), "+map", mapName];
      const executable = engineRunner || enginePath;
      const processArgs = engineRunner ? [enginePath, ...launchArgs] : launchArgs;
      const safeName = mapName.replace(/[^a-zA-Z0-9._-]+/g, "-") || "map";
      const logPath = path.join(
        WORK_DIR,
        "launch",
        `${safeName}-${Date.now()}-${randomUUID().slice(0, 8)}.log`
      );
      const launch = await launchEngine(executable, processArgs, path.dirname(enginePath), logPath);
      const response = {
        ok: launch.ok,
        installed: installedPath,
        engine: enginePath,
        runner: engineRunner,
        pid: launch.pid,
        map: mapName,
        startupWaitMs: ENGINE_STARTUP_WAIT_MS,
        diagnostics: launch.diagnostics,
        diagnosticsTruncated: launch.diagnosticsTruncated,
        logPath: relToRepo(launch.logPath),
        ...(launch.error ? { error: launch.error } : {}),
      };
      return {
        content: [textContent(JSON.stringify(response, null, 2))],
        isError: !launch.ok,
      };
    }
    default:
      throw new Error(`unknown tool: ${name}`);
  }
}

function readCatalog() {
  const file = path.join(EXAMPLES_DIR, "CATALOG.json");
  if (fs.existsSync(file)) {
    try {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      // fall through
    }
  }
  return buildExampleCatalog({ write: true });
}

async function handleRequest(request) {
  const { id, method, params } = request;
  if (method === "initialize") {
    const requested = params && params.protocolVersion;
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: requested || PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: SERVER,
      },
    };
  }
  if (method === "notifications/initialized") return null;
  if (method === "ping") return { jsonrpc: "2.0", id, result: {} };
  if (method === "tools/list") {
    return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
  }
  if (method === "tools/call") {
    const name = params && params.name;
    const args = (params && params.arguments) || {};
    try {
      const result = await callTool(name, args);
      return { jsonrpc: "2.0", id, result };
    } catch (error) {
      return { jsonrpc: "2.0", id, result: errorResult(String(error.message || error)) };
    }
  }
  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `method not found: ${method}` },
  };
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of rl) {
  const trimmed = line.trim();
  if (!trimmed) continue;
  let request;
  try {
    request = JSON.parse(trimmed);
  } catch (error) {
    send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } });
    continue;
  }
  if (!request || request.id == null) {
    // Notification: no response is expected.
    if (request && request.method === "notifications/initialized") continue;
    continue;
  }
  const response = await handleRequest(request);
  if (response) send(response);
}
