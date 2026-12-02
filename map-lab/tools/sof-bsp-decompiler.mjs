import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  DECOMPILER_PROJECT,
  REPO_ROOT,
  WORK_DIR,
  dotnetStatus,
  isInside,
  parseEntities,
  walkFiles,
} from "./maplib.mjs";

function commonAncestor(paths) {
  let candidate = path.resolve(paths[0]);
  while (!paths.every((other) => isInside(candidate, other))) {
    const parent = path.dirname(candidate);
    if (parent === candidate) throw new Error("could not determine common input directory");
    candidate = parent;
  }
  return candidate;
}

export function planBspDecompilation(inputs, outputDir) {
  if (!Array.isArray(inputs) || inputs.length === 0) {
    throw new Error("provide one or more .bsp files or directories");
  }

  const roots = [];
  const files = [];
  for (const input of inputs) {
    const abs = path.resolve(input);
    if (!fs.existsSync(abs)) throw new Error(`input not found: ${input}`);
    const stat = fs.statSync(abs);
    if (stat.isDirectory()) {
      roots.push(abs);
      files.push(...walkFiles(abs, { extSet: new Set([".bsp"]) }));
    } else if (stat.isFile() && path.extname(abs).toLowerCase() === ".bsp") {
      roots.push(path.dirname(abs));
      files.push(abs);
    } else {
      throw new Error(`input must be a .bsp file or directory: ${input}`);
    }
  }

  const uniqueFiles = Array.from(new Set(files)).sort();
  if (!uniqueFiles.length) throw new Error("no .bsp files found in the input paths");
  const sourceRoot = commonAncestor(roots);
  const outputRoot = path.resolve(outputDir);
  const plan = uniqueFiles.map((input) => {
    const relative = path.relative(sourceRoot, input);
    if (relative.startsWith("..") || path.isAbsolute(relative)) {
      throw new Error(`input is outside its common directory: ${input}`);
    }
    const output = path.resolve(
      outputRoot,
      relative.slice(0, -path.extname(relative).length) + ".map"
    );
    if (!isInside(outputRoot, output)) {
      throw new Error(`output path escapes output directory: ${relative}`);
    }
    return { input, output };
  });
  const destinations = new Set();
  for (const entry of plan) {
    if (destinations.has(entry.output)) {
      throw new Error(`multiple BSPs map to the same output: ${entry.output}`);
    }
    destinations.add(entry.output);
  }
  return plan;
}

function run(executable, args, options = {}) {
  return spawnSync(executable, args, {
    cwd: REPO_ROOT,
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true,
    ...options,
  });
}

export function decompileBspFiles(inputs, options = {}) {
  const outputDir = path.resolve(options.outputDir || path.join(WORK_DIR, "decompiled"));
  if (!isInside(WORK_DIR, outputDir)) {
    throw new Error("decompiled maps may only be written under map-lab/work/");
  }

  const plan = planBspDecompilation(inputs, outputDir);
  const results = plan.map(({ input, output }) => {
    if (fs.existsSync(output) && !options.force) {
      return { input, output, ok: false, error: "output exists (set force=true to replace it)" };
    }
    return { input, output, ok: null };
  });
  const pending = results.filter((result) => result.ok === null);
  if (!pending.length) return results;

  const runtime = dotnetStatus();
  if (!runtime.compatible) {
    throw new Error(
      `decompilation requires .NET SDK 8 or newer; detected ${runtime.version || "no dotnet"} ` +
        `(set SOF_MAP_DOTNET to the executable if needed)`
    );
  }

  const artifactsDir = path.join(WORK_DIR, "decompiler-artifacts");
  const build = run(runtime.executable, [
    "build",
    DECOMPILER_PROJECT,
    "--configuration",
    "Release",
    "--verbosity",
    "quiet",
    "--artifacts-path",
    artifactsDir,
  ]);
  if (build.error || build.status !== 0) {
    const details = [build.stdout, build.stderr].filter(Boolean).join("\n").trim();
    throw new Error(
      `could not build the SoF BSP decompiler${build.error ? `: ${build.error.message}` : ""}` +
        (details ? `\n${details.slice(-6000)}` : "")
    );
  }

  const assembly = path.join(
    artifactsDir,
    "bin",
    "SofBspDecompiler",
    "release",
    "SofBspDecompiler.dll"
  );
  if (!fs.existsSync(assembly)) {
    throw new Error(`decompiler build succeeded but assembly was not found: ${assembly}`);
  }

  for (const result of pending) {
    fs.mkdirSync(path.dirname(result.output), { recursive: true });
    const converted = run(runtime.executable, [
      assembly,
      result.input,
      "--out",
      result.output,
      ...(options.force ? ["--force"] : []),
    ]);
    const log = [converted.stdout, converted.stderr].filter(Boolean).join("\n").trim();
    if (converted.error || converted.status !== 0 || !fs.existsSync(result.output)) {
      result.ok = false;
      result.error = converted.error
        ? converted.error.message
        : log || `decompiler exited with status ${converted.status}`;
      continue;
    }

    const parsed = parseEntities(fs.readFileSync(result.output, "utf8"));
    if (parsed.errors.length) {
      result.ok = false;
      result.error = `output has ${parsed.errors.length} .map parse error(s): ${parsed.errors[0]}`;
      continue;
    }
    result.ok = true;
    result.entities = parsed.entities.length;
    result.brushes = parsed.entities.reduce((sum, entity) => sum + entity.brushes.length, 0);
    result.log = log;
  }
  return results;
}
