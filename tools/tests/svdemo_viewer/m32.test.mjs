// Synthetic .m32 test: header offsets, mip chain and flags.
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const M32 = require("../../../public/replay/m32.js");

const HEADER = 968;
const widths = [4, 2, 1];
const heights = [4, 2, 1];
const levelBytes = widths.map((w, i) => w * heights[i] * 4);
const total = HEADER + levelBytes.reduce((a, b) => a + b, 0);
const data = Buffer.alloc(total);

data.writeInt32LE(4, 0);
data.write("test/floor", 0x004, "ascii");
data.write("alt/floor", 0x084, "ascii");
data.writeInt32LE(0x00000800 | (17 << 24), 0x2c4); // alpha + material 17
data.writeInt32LE(3, 0x378); // short chain kind
let offset = HEADER;
for (let i = 0; i < widths.length; i++) {
  data.writeUInt32LE(widths[i], 0x204 + i * 4);
  data.writeUInt32LE(heights[i], 0x244 + i * 4);
  data.writeUInt32LE(offset, 0x284 + i * 4);
  for (let p = 0; p < levelBytes[i]; p += 4) {
    data[offset + p] = i * 60 + 10;
    data[offset + p + 1] = 20;
    data[offset + p + 2] = 30;
    data[offset + p + 3] = p === 0 ? 128 : 255;
  }
  offset += levelBytes[i];
}

const tex = M32.parse(data);
assert.equal(tex.version, 4);
assert.equal(tex.name, "test/floor");
assert.equal(tex.altName, "alt/floor");
assert.equal(tex.width, 4);
assert.equal(tex.height, 4);
assert.equal(tex.mips, 3);
assert.equal(tex.material, 17);
assert.equal(tex.hasAlpha, true);
assert.equal(tex.pixels.length, 4 * 4 * 4);
assert.deepEqual(Array.from(tex.pixels.subarray(0, 4)), [10, 20, 30, 128]);
assert.equal(M32.mipPixels(tex, 1).length, 2 * 2 * 4);
assert.equal(M32.mipPixels(tex, 2).length, 1 * 1 * 4);

const badVersion = Buffer.from(data);
badVersion.writeInt32LE(3, 0);
assert.throws(() => M32.parse(badVersion), /version/);

const truncated = data.subarray(0, total - 4);
assert.throws(() => M32.parse(truncated), /truncated/);

console.log("svdemo viewer m32 parser: all tests passed");
