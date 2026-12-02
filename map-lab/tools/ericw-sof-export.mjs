#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const Q2_IDENT = "IBSP";
const Q2_VERSION = 38;
const SOF_VERSION = 46;
const Q2_HEADER_SIZE = 8 + 19 * 8;
const SOF_HEADER_SIZE = 8 + 22 * 8;
const MAX_SOF_VISIBILITY = 0x180000;
const MAX_SOF_LIGHTING = 0x200000;
const LUMP_FACES = 6;
const LUMP_LEAFS = 8;
const LUMP_VISIBILITY = 3;
const LUMP_VERTEXES = 2;
const LUMP_TEXINFO = 5;
const LUMP_EDGES = 11;
const LUMP_SURFEDGES = 12;
const SOF_LUMP_REGIONFACES = 19;
const SOF_LUMP_LIGHTS = 20;
const SOF_LUMP_REGIONS = 21;

function readLumps(buffer, count, headerSize) {
  const lumps = [];
  for (let i = 0; i < count; i++) {
    const offset = buffer.readInt32LE(8 + i * 8);
    const length = buffer.readInt32LE(12 + i * 8);
    if (offset < 0 || length < 0 || (length > 0 && (offset < headerSize || offset + length > buffer.length))) {
      throw new Error(`Invalid BSP lump ${i} bounds (${offset}, ${length})`);
    }
    lumps.push(buffer.subarray(offset, offset + length));
  }
  return lumps;
}

function checkedRecordCount(lump, stride, name) {
  if (lump.length % stride !== 0) {
    throw new Error(`${name} lump length ${lump.length} is not divisible by record size ${stride}`);
  }
  return lump.length / stride;
}

function surfaceExtents(face, lumps, faceIndex) {
  const texinfoIndex = face.readInt16LE(10);
  const firstedge = face.readInt32LE(4);
  const numedges = face.readInt16LE(8);
  if (numedges < 3 || firstedge < 0 || texinfoIndex < 0) {
    throw new Error(`Face ${faceIndex} has invalid geometry or texinfo`);
  }

  const vertices = lumps[LUMP_VERTEXES];
  const edges = lumps[LUMP_EDGES];
  const surfedges = lumps[LUMP_SURFEDGES];
  const texinfos = lumps[LUMP_TEXINFO];
  if (checkedRecordCount(vertices, 12, "VERTEXES") === 0 ||
      checkedRecordCount(edges, 4, "EDGES") === 0 ||
      checkedRecordCount(surfedges, 4, "SURFEDGES") < firstedge + numedges ||
      checkedRecordCount(texinfos, 76, "TEXINFO") <= texinfoIndex) {
    throw new Error(`Face ${faceIndex} references data outside its BSP lumps`);
  }

  const mins = [Infinity, Infinity];
  const maxs = [-Infinity, -Infinity];
  const texinfoOffset = texinfoIndex * 76;
  for (let edgeOffset = firstedge; edgeOffset < firstedge + numedges; edgeOffset++) {
    const surfedge = surfedges.readInt32LE(edgeOffset * 4);
    const edgeIndex = Math.abs(surfedge);
    if (edgeIndex * 4 + 4 > edges.length) {
      throw new Error(`Face ${faceIndex} references edge ${edgeIndex} outside EDGES`);
    }
    const vertexIndex = edges.readUInt16LE(edgeIndex * 4 + (surfedge < 0 ? 2 : 0));
    const vertexOffset = vertexIndex * 12;
    if (vertexOffset + 12 > vertices.length) {
      throw new Error(`Face ${faceIndex} references vertex ${vertexIndex} outside VERTEXES`);
    }
    const point = [
      vertices.readFloatLE(vertexOffset),
      vertices.readFloatLE(vertexOffset + 4),
      vertices.readFloatLE(vertexOffset + 8),
    ];
    for (let axis = 0; axis < 2; axis++) {
      const projectionOffset = texinfoOffset + axis * 16;
      const value = point[0] * texinfos.readFloatLE(projectionOffset) +
        point[1] * texinfos.readFloatLE(projectionOffset + 4) +
        point[2] * texinfos.readFloatLE(projectionOffset + 8) +
        texinfos.readFloatLE(projectionOffset + 12);
      mins[axis] = Math.min(mins[axis], value);
      maxs[axis] = Math.max(maxs[axis], value);
    }
  }

  return mins.map((min, axis) => {
    const textureMin = Math.floor(min / 16) * 16;
    const textureMax = Math.ceil(maxs[axis] / 16) * 16;
    const extent = textureMax - textureMin;
    if (textureMin < -32768 || textureMin > 32767 || extent < 0 || extent > 32767) {
      throw new Error(`Face ${faceIndex} texture extents exceed SoF BSP limits`);
    }
    return { textureMin, extent };
  });
}

function convertFaces(q2Faces, lumps) {
  const faceCount = checkedRecordCount(q2Faces, 20, "FACES");
  const sofFaces = Buffer.alloc(faceCount * 44);
  for (let i = 0; i < faceCount; i++) {
    const source = q2Faces.subarray(i * 20, i * 20 + 20);
    const targetOffset = i * 44;
    q2Faces.copy(sofFaces, targetOffset, i * 20, i * 20 + 12);

    sofFaces.writeInt16LE(-1, targetOffset + 12);
    sofFaces.writeInt32LE(-1, targetOffset + 16);
    sofFaces.writeUInt16LE(0, targetOffset + 20);
    source.copy(sofFaces, targetOffset + 22, 12, 16);
    sofFaces.writeInt32LE(source.readInt32LE(16), targetOffset + 28);

    const extents = surfaceExtents(source, lumps, i);
    const smax = extents[0].extent / 16 + 1;
    const tmax = extents[1].extent / 16 + 1;
    if (smax > 255 || tmax > 255) {
      throw new Error(`Face ${i} lightmap dimensions exceed SoF BSP limits`);
    }
    sofFaces[targetOffset + 32] = source.readInt32LE(16) < 0 ? 0 : smax;
    sofFaces[targetOffset + 33] = source.readInt32LE(16) < 0 ? 0 : tmax;
    sofFaces[targetOffset + 34] = 0;
    sofFaces[targetOffset + 35] = 0;
    sofFaces.writeInt16LE(extents[0].textureMin, targetOffset + 36);
    sofFaces.writeInt16LE(extents[1].textureMin, targetOffset + 38);
    sofFaces.writeInt16LE(extents[0].extent, targetOffset + 40);
    sofFaces.writeInt16LE(extents[1].extent, targetOffset + 42);
  }
  return sofFaces;
}

function convertLeafs(q2Leafs) {
  const leafCount = checkedRecordCount(q2Leafs, 28, "LEAFS");
  const sofLeafs = Buffer.alloc(leafCount * 32);
  for (let i = 0; i < leafCount; i++) {
    const sourceOffset = i * 28;
    const targetOffset = i * 32;
    q2Leafs.copy(sofLeafs, targetOffset, sourceOffset, sourceOffset + 8);
    sofLeafs.writeInt16LE(i === 0 ? 0 : -1, targetOffset + 8);
    q2Leafs.copy(sofLeafs, targetOffset + 10, sourceOffset + 8, sourceOffset + 28);
  }
  return sofLeafs;
}

function fitVisibilityToSofLimit(visibility) {
  if (visibility.length <= MAX_SOF_VISIBILITY) return visibility;
  if (visibility.length < 4) throw new Error("Q2 VISIBILITY lump is too short");

  const clusterCount = visibility.readInt32LE(0);
  const tableEnd = 4 + clusterCount * 8;
  if (clusterCount <= 0 || !Number.isSafeInteger(tableEnd) || tableEnd > visibility.length) {
    throw new Error(`Q2 VISIBILITY lump has an invalid cluster table (${clusterCount} clusters)`);
  }

  const pvsOffsets = [];
  let pvsEnd = Infinity;
  let maxPvsOffset = -Infinity;
  for (let i = 0; i < clusterCount; i++) {
    const pvsOffset = visibility.readInt32LE(4 + i * 8);
    const phsOffset = visibility.readInt32LE(8 + i * 8);
    if (pvsOffset < tableEnd || pvsOffset >= visibility.length ||
        phsOffset < tableEnd || phsOffset >= visibility.length) {
      throw new Error(`Q2 VISIBILITY cluster ${i} has an invalid PVS/PHS offset`);
    }
    pvsOffsets.push(pvsOffset);
    pvsEnd = Math.min(pvsEnd, phsOffset);
    maxPvsOffset = Math.max(maxPvsOffset, pvsOffset);
  }

  if (pvsEnd > MAX_SOF_VISIBILITY || pvsEnd <= tableEnd ||
      maxPvsOffset >= pvsEnd) {
    throw new Error(
      `Q2 PVS data cannot fit SoF's ${MAX_SOF_VISIBILITY}-byte VISIBILITY limit without truncation`,
    );
  }

  const rowBytes = Math.ceil(clusterCount / 8);
  for (let i = 0; i < pvsOffsets.length; i++) {
    let cursor = pvsOffsets[i];
    let decodedBytes = 0;
    while (decodedBytes < rowBytes) {
      if (cursor >= pvsEnd) {
        throw new Error(`Q2 VISIBILITY PVS row ${i} is truncated before the PHS data`);
      }
      const value = visibility[cursor++];
      if (value === 0) {
        if (cursor >= pvsEnd) {
          throw new Error(`Q2 VISIBILITY PVS row ${i} has a truncated zero run`);
        }
        const run = visibility[cursor++];
        if (run === 0 || decodedBytes + run > rowBytes) {
          throw new Error(`Q2 VISIBILITY PVS row ${i} has an invalid zero run`);
        }
        decodedBytes += run;
      } else {
        decodedBytes++;
      }
    }
  }

  const fitted = Buffer.from(visibility.subarray(0, pvsEnd));
  for (let i = 0; i < clusterCount; i++) {
    fitted.writeInt32LE(pvsOffsets[i], 8 + i * 8);
  }
  return fitted;
}

export function convertQ2BspToSof46(input, { fitSofVisibility = false } = {}) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (buffer.length < Q2_HEADER_SIZE || buffer.toString("ascii", 0, 4) !== Q2_IDENT) {
    throw new Error("Input is not a Quake II IBSP file");
  }
  const version = buffer.readInt32LE(4);
  if (version !== Q2_VERSION) {
    throw new Error(`Unsupported input BSP version ${version}; expected Quake II version ${Q2_VERSION}`);
  }

  const lumps = readLumps(buffer, 19, Q2_HEADER_SIZE);
  const sofLumps = lumps.slice();
  if (fitSofVisibility) {
    sofLumps[LUMP_VISIBILITY] = fitVisibilityToSofLimit(lumps[LUMP_VISIBILITY]);
  }
  sofLumps[LUMP_FACES] = convertFaces(lumps[LUMP_FACES], lumps);
  sofLumps[LUMP_LEAFS] = convertLeafs(lumps[LUMP_LEAFS]);
  sofLumps[SOF_LUMP_REGIONFACES] = Buffer.alloc(0);
  sofLumps[SOF_LUMP_LIGHTS] = Buffer.alloc(0);
  sofLumps[SOF_LUMP_REGIONS] = Buffer.alloc(0);

  const offsets = [];
  let totalSize = SOF_HEADER_SIZE;
  for (const lump of sofLumps) {
    if (lump.length === 0) {
      offsets.push(0);
      continue;
    }
    totalSize = Math.ceil(totalSize / 4) * 4;
    offsets.push(totalSize);
    totalSize += lump.length;
  }
  if (totalSize > 0x7fffffff) throw new Error("Converted BSP exceeds SoF's signed 32-bit file offset limit");

  const output = Buffer.alloc(totalSize);
  output.write(Q2_IDENT, 0, "ascii");
  output.writeInt32LE(SOF_VERSION, 4);
  for (let i = 0; i < sofLumps.length; i++) {
    const lump = sofLumps[i];
    output.writeInt32LE(offsets[i], 8 + i * 8);
    output.writeInt32LE(lump.length, 12 + i * 8);
    if (lump.length) lump.copy(output, offsets[i]);
  }
  return output;
}

export function validateSofBsp46(input) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (buffer.length < SOF_HEADER_SIZE || buffer.toString("ascii", 0, 4) !== Q2_IDENT) {
    throw new Error("Output is not a Soldier of Fortune BSP file");
  }
  const version = buffer.readInt32LE(4);
  if (version !== SOF_VERSION) throw new Error(`Unexpected SoF BSP version ${version}`);
  const lumps = readLumps(buffer, 22, SOF_HEADER_SIZE);
  if (lumps[7].length > MAX_SOF_LIGHTING) {
    throw new Error(
      `SoF LIGHTING lump length ${lumps[7].length} exceeds MAX_MAP_LIGHTING (${MAX_SOF_LIGHTING} bytes)`,
    );
  }
  if (lumps[LUMP_VISIBILITY].length > MAX_SOF_VISIBILITY) {
    throw new Error(
      `SoF VISIBILITY lump length ${lumps[LUMP_VISIBILITY].length} exceeds MAX_MAP_VISIBILITY (${MAX_SOF_VISIBILITY} bytes)`,
    );
  }
  const strides = new Map([
    [1, 20], [2, 12], [4, 28], [5, 76], [6, 44], [8, 32], [9, 2],
    [10, 2], [11, 4], [12, 4], [13, 48], [14, 12], [15, 4], [17, 8],
    [18, 8], [19, 8], [20, 36], [21, 76],
  ]);
  for (const [index, stride] of strides) checkedRecordCount(lumps[index], stride, `SoF lump ${index}`);
  const ranges = lumps
    .map((lump, index) => ({ index, start: lump.byteOffset, end: lump.byteOffset + lump.length }))
    .filter(({ end, start }) => end > start)
    .sort((a, b) => a.start - b.start);
  let lastEnd = ranges[0]?.end ?? -1;
  for (let i = 1; i < ranges.length; i++) {
    if (ranges[i].start < lastEnd) {
      throw new Error(`SoF lump ${ranges[i].index} overlaps a previous lump`);
    }
    lastEnd = Math.max(lastEnd, ranges[i].end);
  }
  const faceCount = lumps[LUMP_FACES].length / 44;
  const facepolyCount = lumps[19].length / 8;
  for (let i = 0; i < faceCount; i++) {
    const offset = i * 44;
    const firstpoly = lumps[LUMP_FACES].readInt32LE(offset + 16);
    const numpolys = lumps[LUMP_FACES].readUInt16LE(offset + 20);
    if (firstpoly === -1) {
      if (numpolys !== 0) {
        throw new Error(`Face ${i} has ${numpolys} facepolys but no firstpoly`);
      }
    } else if (
      firstpoly < 0 ||
      numpolys < 1 ||
      numpolys > 40 ||
      firstpoly + numpolys > facepolyCount
    ) {
      throw new Error(`Face ${i} has an invalid facepoly range (${firstpoly}, ${numpolys})`);
    }
  }
  return { version, lumps: lumps.length, faces: faceCount, leafs: lumps[LUMP_LEAFS].length / 32 };
}

function runCli() {
  const args = process.argv.slice(2);
  const positional = [];
  let outputPath;
  let force = false;
  let fitSofVisibility = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--out") outputPath = args[++i];
    else if (args[i] === "--force") force = true;
    else if (args[i] === "--fit-sof-visibility") fitSofVisibility = true;
    else if (args[i].startsWith("--")) throw new Error(`Unknown option ${args[i]}`);
    else positional.push(args[i]);
  }
  if (positional.length !== 1 || !positional[0] || !outputPath) {
    throw new Error("Usage: node map-lab/tools/ericw-sof-export.mjs <q2.bsp> --out <sof-v46.bsp> [--fit-sof-visibility] [--force]");
  }
  const inputPath = path.resolve(positional[0]);
  const destination = path.resolve(outputPath);
  if (inputPath === destination) throw new Error("Input and output paths must be different");
  if (fs.existsSync(destination) && !force) {
    throw new Error(`Output already exists (pass --force to replace): ${destination}`);
  }
  const input = fs.readFileSync(inputPath);
  const output = convertQ2BspToSof46(input, { fitSofVisibility });
  const summary = validateSofBsp46(output);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const tempPath = `${destination}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tempPath, output, { flag: "wx" });
    if (force) fs.renameSync(tempPath, destination);
    else {
      fs.linkSync(tempPath, destination);
      fs.unlinkSync(tempPath);
    }
  } catch (error) {
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    throw error;
  }
  console.log(`Wrote experimental SoF BSP v46 (${summary.faces} faces, ${summary.leafs} leafs): ${destination}`);
  if (fitSofVisibility) {
    console.warn("Visibility fitting is enabled; if needed, oversized PHS data will be omitted and PHS offsets will reuse PVS.");
  }
  console.warn("SoF-only region and light-source extension lumps are empty; validate in-game before release.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli();
}
