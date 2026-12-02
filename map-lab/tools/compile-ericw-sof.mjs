#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { convertQ2BspToSof46, validateSofBsp46 } from "./ericw-sof-export.mjs";
import { encodeMapForEricw } from "./legacy-map-encoding.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const WORK_ROOT = path.join(REPO_ROOT, "map-lab/work/ericw-sof");

function requiredValue(args, index, option) {
  const value = args[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${option} requires a value`);
  return value;
}

function parseArgs(args) {
  const options = {
    input: null,
    out: null,
    binDir: process.env.SOF_MAP_ERICW_BIN ?? null,
    sofBinDir: process.env.SOF_MAP_SDK_BIN ?? path.join(REPO_ROOT, "sof-sdk/Bin"),
    gamedir: null,
    timeout: 0,
    force: false,
    sofPostprocess: false,
    sofLightOnly: false,
    fitSofVisibility: false,
    nofill: false,
  };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--out") options.out = requiredValue(args, i++, arg);
    else if (arg === "--bin-dir") options.binDir = requiredValue(args, i++, arg);
    else if (arg === "--sof-bin-dir") options.sofBinDir = requiredValue(args, i++, arg);
    else if (arg === "--gamedir") options.gamedir = requiredValue(args, i++, arg);
    else if (arg === "--timeout") {
      const value = requiredValue(args, i++, arg);
      options.timeout = Number(value);
    }
    else if (arg === "--sof-postprocess") options.sofPostprocess = true;
    else if (arg === "--sof-light-only") options.sofLightOnly = true;
    else if (arg === "--fit-sof-visibility") options.fitSofVisibility = true;
    else if (arg === "--nofill") options.nofill = true;
    else if (arg === "--force") options.force = true;
    else if (arg.startsWith("--")) throw new Error(`Unknown option ${arg}`);
    else if (options.input) throw new Error("Provide exactly one MAP input");
    else options.input = arg;
  }
  if (!options.input || !options.out || !options.binDir) {
    throw new Error(
      "Usage: npm run map:compile-ericw-sof -- --bin-dir <ericw-bin> --out <sof-v46.bsp> [--nofill] [--fit-sof-visibility] [--sof-postprocess | --sof-light-only] [--sof-bin-dir <sdk-bin>] [--gamedir <sof-game-base>] [--timeout ms] [--force] <map.map>",
    );
  }
  if (!Number.isFinite(options.timeout) || options.timeout < 0 || (options.timeout !== 0 && options.timeout < 1)) {
    throw new Error("--timeout must be a positive number of milliseconds");
  }
  if ((options.sofPostprocess || options.sofLightOnly) && !options.gamedir) {
    throw new Error("--sof-postprocess and --sof-light-only require --gamedir pointing to the SoF Base directory");
  }
  if (options.sofPostprocess && options.sofLightOnly) {
    throw new Error("Choose either --sof-postprocess or --sof-light-only, not both");
  }
  if (options.sofPostprocess && options.fitSofVisibility) {
    throw new Error("--fit-sof-visibility cannot be combined with --sof-postprocess; use --sof-light-only");
  }
  return options;
}

function toWinePath(file) {
  if (process.platform === "win32") return file;
  const result = spawnSync("winepath", ["-w", file], {
    encoding: "utf8",
    timeout: 15000,
    env: { ...process.env, WINEDEBUG: "-all" },
  });
  const value = (result.stdout || "").trim();
  if (result.status !== 0 || !value) {
    throw new Error(`Could not convert SoF game directory to a Wine path: ${file}`);
  }
  return value;
}

function runSofPostprocess(q2BspPath, convertedBsp, runDir, sofTools, timeout, gamedir, runVisibility) {
  const mapsDir = path.join(runDir, "base", "maps");
  const bspPath = path.join(mapsDir, "compiled-sof.bsp");
  const prtPath = path.join(mapsDir, "compiled-sof.prt");
  const q2PrtPath = q2BspPath.replace(/\.bsp$/i, ".prt");
  if (runVisibility && !fs.existsSync(q2PrtPath)) throw new Error(`Missing ericw portal file: ${q2PrtPath}`);
  fs.mkdirSync(mapsDir, { recursive: true });
  fs.writeFileSync(bspPath, convertedBsp);

  const runner = process.platform === "win32" ? null : (process.env.SOF_MAP_WINE ?? "wine");
  if (runVisibility) {
    fs.copyFileSync(q2PrtPath, prtPath);
    const visArgs = ["-fast", path.basename(bspPath)];
    const [visExecutable, visCommand] = runner ? [runner, [sofTools.vis, ...visArgs]] : [sofTools.vis, visArgs];
    runTool("sofvis", visExecutable, visCommand, path.join(runDir, "sofvis.log"), mapsDir, timeout);
  }

  const lightArgs = [
    "-lightmip", "2", "-chop", "512", "-choplight", "512", "-chopcurve", "512",
    "-chopsky", "256", "-chopwarp", "512", "-gamedir", gamedir, path.basename(bspPath),
  ];
  const [lightExecutable, lightCommand] = runner ? [runner, [sofTools.light, ...lightArgs]] : [sofTools.light, lightArgs];
  runTool("sofarghrad", lightExecutable, lightCommand, path.join(runDir, "sofarghrad.log"), mapsDir, timeout);
  return fs.readFileSync(bspPath);
}

function resolveTool(binDir, name) {
  for (const candidate of [path.join(binDir, name), path.join(binDir, `${name}.exe`)]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  throw new Error(`Cannot find ${name} in ericw-tools bin directory: ${binDir}`);
}

function runTool(name, executable, args, logPath, cwd, timeout) {
  const result = spawnSync(executable, args, {
    cwd,
    encoding: "utf8",
    timeout: timeout || undefined,
    maxBuffer: 64 * 1024 * 1024,
  });
  const log = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  fs.writeFileSync(logPath, log);
  if (result.error) throw new Error(`${name} could not complete: ${result.error.message} (log: ${logPath})`);
  if (/ERROR OCCURRED WHEN TRYING TO PARSE ARGUMENTS|unknown option/i.test(log)) {
    throw new Error(`${name} rejected its arguments (log: ${logPath})\n${log}`);
  }
  if (result.status !== 0) {
    throw new Error(`${name} exited with status ${result.status} (log: ${logPath})\n${log}`);
  }
  return log;
}

function writeOutput(destination, contents, force) {
  if (fs.existsSync(destination) && !force) {
    throw new Error(`Output already exists (pass --force to replace): ${destination}`);
  }
  const tempPath = `${destination}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tempPath, contents, { flag: "wx" });
    if (force) fs.renameSync(tempPath, destination);
    else {
      fs.linkSync(tempPath, destination);
      fs.unlinkSync(tempPath);
    }
  } catch (error) {
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    throw error;
  }
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const input = path.resolve(options.input);
  const destination = path.resolve(options.out);
  const binDir = path.resolve(options.binDir);
  const sofBinDir = path.resolve(options.sofBinDir);
  if (!fs.existsSync(input) || !fs.statSync(input).isFile()) throw new Error(`MAP input does not exist: ${input}`);
  if (!fs.existsSync(binDir) || !fs.statSync(binDir).isDirectory()) {
    throw new Error(`ericw-tools bin directory does not exist: ${binDir}`);
  }
  if (path.resolve(input) === destination) throw new Error("The BSP output path must not replace the MAP input");
  if (fs.existsSync(destination) && !options.force) {
    throw new Error(`Output already exists (pass --force to replace): ${destination}`);
  }
  fs.mkdirSync(path.dirname(destination), { recursive: true });

  const tools = Object.fromEntries(["qbsp", "vis", "light"].map((name) => [name, resolveTool(binDir, name)]));
  let sofTools = null;
  if (options.sofPostprocess || options.sofLightOnly) {
    if (!fs.existsSync(sofBinDir) || !fs.statSync(sofBinDir).isDirectory()) {
      throw new Error(`SoF SDK tools directory does not exist: ${sofBinDir}`);
    }
    sofTools = {
      vis: resolveTool(sofBinDir, "sofvis.exe"),
      light: resolveTool(sofBinDir, "sofarghrad.exe"),
    };
  }
  const resolvedGamedir = options.gamedir ? path.resolve(options.gamedir) : null;
  if (resolvedGamedir && (!fs.existsSync(resolvedGamedir) || !fs.statSync(resolvedGamedir).isDirectory())) {
    throw new Error(`SoF game directory does not exist: ${resolvedGamedir}`);
  }
  const gamedir = resolvedGamedir
    ? (process.platform === "win32" ? resolvedGamedir : toWinePath(resolvedGamedir))
    : ".";
  fs.mkdirSync(WORK_ROOT, { recursive: true });
  const runDir = fs.mkdtempSync(path.join(WORK_ROOT, `${path.basename(input, path.extname(input))}-`));
  const legacyInput = path.join(runDir, "input.map");
  fs.writeFileSync(legacyInput, encodeMapForEricw(fs.readFileSync(input)));
  const q2BspPath = path.join(runDir, "compiled-q2.bsp");

  const qbspArgs = ["-q2bsp", "-notex"];
  if (options.nofill) qbspArgs.push("-nofill");
  qbspArgs.push(legacyInput, q2BspPath);
  runTool("qbsp", tools.qbsp, qbspArgs, path.join(runDir, "qbsp.log"), runDir, options.timeout);
  runTool("vis", tools.vis, ["-fast", q2BspPath], path.join(runDir, "vis.log"), runDir, options.timeout);
  runTool("light", tools.light, ["-quiet", q2BspPath], path.join(runDir, "light.log"), runDir, options.timeout);

  let output = convertQ2BspToSof46(fs.readFileSync(q2BspPath), {
    fitSofVisibility: options.fitSofVisibility,
  });
  if (options.fitSofVisibility) {
    console.warn("Visibility fitting is enabled; if needed, oversized PHS data will be omitted and PHS offsets will reuse PVS.");
  }
  if (options.sofPostprocess || options.sofLightOnly) {
    output = runSofPostprocess(
      q2BspPath, output, runDir, sofTools, options.timeout, gamedir, options.sofPostprocess,
    );
  }
  const summary = validateSofBsp46(output);
  writeOutput(destination, output, options.force);
  console.log(`Wrote experimental SoF BSP v46 (${summary.faces} faces, ${summary.leafs} leafs): ${destination}`);
  if (options.sofPostprocess || options.sofLightOnly) {
    console.warn(options.sofLightOnly
      ? "Official SoF lighting processed the export; EricW visibility was retained. Verify in-game before release."
      : "Official SoF vis/light processed the export; verify the map in-game before release.");
  } else {
    console.warn("SoF-only region and light-source extension lumps are empty; use --sof-postprocess or validate in-game.");
  }
  console.log(`ericw logs and intermediate BSP: ${runDir}`);
}

main();
