import assert from "node:assert/strict";
import test from "node:test";
import { convertQ2BspToSof46, validateSofBsp46 } from "../ericw-sof-export.mjs";
import { encodeMapForEricw } from "../legacy-map-encoding.mjs";

function makeQ2Bsp({ lightingBytes = 0 } = {}) {
  const lumps = Array.from({ length: 19 }, () => Buffer.alloc(0));
  lumps[0] = Buffer.from('{ "classname" "worldspawn" }\0');
  lumps[7] = Buffer.alloc(lightingBytes);

  lumps[2] = Buffer.alloc(4 * 12);
  [[0, 0, 0], [64, 0, 0], [64, 64, 0], [0, 64, 0]].forEach((point, i) => {
    point.forEach((value, axis) => lumps[2].writeFloatLE(value, i * 12 + axis * 4));
  });

  lumps[5] = Buffer.alloc(76);
  lumps[5].writeFloatLE(1, 0);
  lumps[5].writeFloatLE(1, 20);
  lumps[5].write("wall", 40, "ascii");
  lumps[5].writeInt32LE(-1, 72);

  lumps[6] = Buffer.alloc(20);
  lumps[6].writeUInt16LE(0, 0);
  lumps[6].writeInt16LE(0, 2);
  lumps[6].writeInt32LE(0, 4);
  lumps[6].writeInt16LE(4, 8);
  lumps[6].writeInt16LE(0, 10);
  lumps[6].set([0, 255, 255, 255], 12);
  lumps[6].writeInt32LE(0, 16);

  lumps[8] = Buffer.alloc(28);
  lumps[8].writeInt32LE(1, 0);
  lumps[8].writeInt16LE(0, 4);
  lumps[8].writeInt16LE(0, 6);
  [-64, -64, -64, 64, 64, 64].forEach((value, i) => lumps[8].writeInt16LE(value, 8 + i * 2));
  lumps[8].writeUInt16LE(0, 20);
  lumps[8].writeUInt16LE(1, 22);
  lumps[8].writeUInt16LE(0, 24);
  lumps[8].writeUInt16LE(1, 26);

  lumps[11] = Buffer.alloc(16);
  [[0, 1], [1, 2], [2, 3], [3, 0]].forEach(([a, b], i) => {
    lumps[11].writeUInt16LE(a, i * 4);
    lumps[11].writeUInt16LE(b, i * 4 + 2);
  });
  lumps[12] = Buffer.alloc(16);
  [0, 1, 2, 3].forEach((value, i) => lumps[12].writeInt32LE(value, i * 4));

  const headerSize = 8 + 19 * 8;
  const offsets = [];
  let fileSize = headerSize;
  for (const lump of lumps) {
    fileSize = (fileSize + 3) & ~3;
    offsets.push(fileSize);
    fileSize += lump.length;
  }
  const bsp = Buffer.alloc(fileSize);
  bsp.write("IBSP", 0, "ascii");
  bsp.writeInt32LE(38, 4);
  for (let i = 0; i < lumps.length; i++) {
    bsp.writeInt32LE(lumps[i].length ? offsets[i] : 0, 8 + i * 8);
    bsp.writeInt32LE(lumps[i].length, 12 + i * 8);
    if (lumps[i].length) lumps[i].copy(bsp, offsets[i]);
  }
  return bsp;
}

function lump(buffer, index) {
  const offset = buffer.readInt32LE(8 + index * 8);
  const length = buffer.readInt32LE(12 + index * 8);
  return buffer.subarray(offset, offset + length);
}

test("exports Q2 faces and leaves in the SoF v46 record layout", () => {
  const output = convertQ2BspToSof46(makeQ2Bsp());
  assert.deepEqual(validateSofBsp46(output), { version: 46, lumps: 22, faces: 1, leafs: 1 });
  assert.equal(output.toString("ascii", 0, 4), "IBSP");
  assert.equal(output.readInt32LE(4), 46);
  assert.equal(output.length >= 184, true);

  const face = lump(output, 6);
  assert.equal(face.length, 44);
  assert.equal(face.readUInt16LE(0), 0);
  assert.equal(face.readInt32LE(4), 0);
  assert.equal(face.readInt16LE(12), -1);
  assert.equal(face.readInt32LE(16), -1);
  assert.equal(face.readUInt16LE(20), 0);
  assert.deepEqual([...face.subarray(22, 26)], [0, 255, 255, 255]);
  assert.equal(face.readInt32LE(28), 0);
  assert.deepEqual([...face.subarray(32, 36)], [5, 5, 0, 0]);
  assert.deepEqual(
    [face.readInt16LE(36), face.readInt16LE(38), face.readInt16LE(40), face.readInt16LE(42)],
    [0, 0, 64, 64],
  );

  const leaf = lump(output, 8);
  assert.equal(leaf.length, 32);
  assert.equal(leaf.readInt32LE(0), 1);
  assert.equal(leaf.readInt16LE(8), 0);
  assert.deepEqual(
    Array.from({ length: 6 }, (_, i) => leaf.readInt16LE(10 + i * 2)),
    [-64, -64, -64, 64, 64, 64],
  );
  assert.equal(leaf.readUInt16LE(22), 0);
  assert.equal(leaf.readUInt16LE(24), 1);
  assert.equal(leaf.readUInt16LE(26), 0);
  assert.equal(leaf.readUInt16LE(28), 1);

  for (const index of [19, 20, 21]) assert.equal(lump(output, index).length, 0);
});

test("fits oversized visibility by reusing PVS for PHS when requested", () => {
  const q2 = makeQ2Bsp();
  const visibility = Buffer.alloc(0x180000 + 32);
  visibility.writeInt32LE(1, 0);
  visibility.writeInt32LE(12, 4);
  visibility.writeInt32LE(64, 8);
  visibility[12] = 0x01;
  visibility[13] = 0xff;
  visibility[64] = 0x02;
  const oldLength = q2.length;
  const visOffset = (oldLength + 3) & ~3;
  const expanded = Buffer.alloc(visOffset + visibility.length);
  q2.copy(expanded);
  visibility.copy(expanded, visOffset);
  expanded.writeInt32LE(visOffset, 8 + 3 * 8);
  expanded.writeInt32LE(visibility.length, 12 + 3 * 8);

  assert.throws(
    () => validateSofBsp46(convertQ2BspToSof46(expanded)),
    /exceeds MAX_MAP_VISIBILITY/,
  );
  const fitted = convertQ2BspToSof46(expanded, { fitSofVisibility: true });
  assert.equal(validateSofBsp46(fitted).version, 46);
  const fittedVisibility = lump(fitted, 3);
  assert.equal(fittedVisibility.length, 64);
  assert.equal(fittedVisibility.readInt32LE(4), fittedVisibility.readInt32LE(8));
  assert.deepEqual([...fittedVisibility.subarray(12, 14)], [0x01, 0xff]);

  const impossibleFit = Buffer.from(expanded);
  impossibleFit.writeInt32LE(0x180010, visOffset + 8);
  assert.throws(
    () => convertQ2BspToSof46(impossibleFit, { fitSofVisibility: true }),
    /PVS data cannot fit SoF/,
  );

  const invalidPvs = Buffer.from(expanded);
  invalidPvs.writeUInt8(0, visOffset + 12);
  invalidPvs.writeUInt8(0, visOffset + 13);
  assert.throws(
    () => convertQ2BspToSof46(invalidPvs, { fitSofVisibility: true }),
    /PVS row 0 has an invalid zero run/,
  );
});

test("rejects SoF lighting lumps over the SDK limit", () => {
  const output = convertQ2BspToSof46(makeQ2Bsp({ lightingBytes: 0x200001 }));
  assert.throws(
    () => validateSofBsp46(output),
    /LIGHTING lump length 2097153 exceeds MAX_MAP_LIGHTING/,
  );
});

test("rejects unsupported input versions and invalid face geometry", () => {
  const wrongVersion = makeQ2Bsp();
  wrongVersion.writeInt32LE(46, 4);
  assert.throws(() => convertQ2BspToSof46(wrongVersion), /expected Quake II version 38/);

  const invalidFace = makeQ2Bsp();
  const faceOffset = invalidFace.readInt32LE(8 + 6 * 8);
  invalidFace.writeInt32LE(999, faceOffset + 4);
  assert.throws(() => convertQ2BspToSof46(invalidFace), /outside its BSP lumps/);

  const invalidSoF = convertQ2BspToSof46(makeQ2Bsp());
  const faceLumpLengthOffset = 12 + 6 * 8;
  invalidSoF.writeInt32LE(45, faceLumpLengthOffset);
  assert.throws(() => validateSofBsp46(invalidSoF), /not divisible by record size 44/);
});

test("rejects invalid SoF facepoly counts and ranges", () => {
  const invalidCount = convertQ2BspToSof46(makeQ2Bsp());
  const faceOffset = invalidCount.readInt32LE(8 + 6 * 8);
  invalidCount.writeUInt16LE(0xffff, faceOffset + 20);
  assert.throws(() => validateSofBsp46(invalidCount), /Face 0 has 65535 facepolys but no firstpoly/);

  const invalidRange = convertQ2BspToSof46(makeQ2Bsp());
  const invalidRangeFaceOffset = invalidRange.readInt32LE(8 + 6 * 8);
  invalidRange.writeInt32LE(0, invalidRangeFaceOffset + 16);
  invalidRange.writeUInt16LE(1, invalidRangeFaceOffset + 20);
  assert.throws(() => validateSofBsp46(invalidRange), /Face 0 has an invalid facepoly range/);
});

test("encodes UTF-8 map text as SoF's single-byte charset without mojibake", () => {
  const source = Buffer.from('"message" "Map made by [Ç#] JÙL"\n', "utf8");
  const encoded = encodeMapForEricw(source);

  assert.equal(encoded.toString("hex"), Buffer.from('"message" "Map made by [\u00c7#] J\u00d9L"\n', "latin1").toString("hex"));
  assert.ok(encoded.includes(Buffer.from([0xc7])));
  assert.ok(encoded.includes(Buffer.from([0xd9])));
  const legacyInput = Buffer.from([0x4d, 0x61, 0x70, 0x20, 0xc7, 0x4c, 0x88]);
  assert.deepEqual(encodeMapForEricw(legacyInput), legacyInput);
  assert.throws(
    () => encodeMapForEricw(Buffer.from('"message" "snowman ☃"\n', "utf8")),
    /U\+2603.*single-byte text charset/
  );
});
