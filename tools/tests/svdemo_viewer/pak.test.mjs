// Synthetic PACK archive test, including the lazy Blob path used for a
// dropped multi-hundred-megabyte pak0.pak.
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const PakLib = require("../../../public/replay/pak.js");
const Pak = PakLib.Pak;

function buildPak(files) {
  let dataOffset = 12;
  const payload = [];
  const entries = [];
  for (const [name, content] of files) {
    const bytes =
      typeof content === "string" ? Buffer.from(content, "ascii") : content;
    entries.push({ name, filepos: dataOffset, filelen: bytes.length });
    payload.push(bytes);
    dataOffset += bytes.length;
  }
  const dirofs = dataOffset;
  const dirlen = entries.length * 64;
  const out = Buffer.alloc(dirofs + dirlen);
  out.write("PACK", 0, "ascii");
  out.writeInt32LE(dirofs, 4);
  out.writeInt32LE(dirlen, 8);
  let pos = 12;
  for (const bytes of payload) {
    bytes.copy(out, pos);
    pos += bytes.length;
  }
  entries.forEach((entry, i) => {
    const off = dirofs + i * 64;
    out.write(entry.name, off, "ascii");
    out.writeInt32LE(entry.filepos, off + 56);
    out.writeInt32LE(entry.filelen, off + 60);
  });
  return out;
}

const fixture = buildPak([
  ["textures/test/floor.m32", Buffer.from([1, 2, 3, 4])],
  ["maps/test.bsp", "IBSP...."],
]);

const entries = PakLib.parse(fixture);
assert.equal(entries.length, 2);
assert.equal(entries[0].name, "textures/test/floor.m32");
assert.equal(entries[1].name, "maps/test.bsp");

const pak = new Pak(fixture, "fixture.pak");
await pak.open();
assert.equal(pak.entries.length, 2);
assert.equal(pak.has("TEXTURES/TEST/FLOOR.M32"), true);
assert.deepEqual(Array.from(await pak.get("textures/test/floor.m32")), [1, 2, 3, 4]);
assert.equal(await pak.get("missing.bsp"), null);
assert.deepEqual(pak.list("maps/"), ["maps/test.bsp"]);
assert.equal(
  pak.directory.offset,
  entries[entries.length - 1].filepos + entries[entries.length - 1].filelen
);

// Blob source: only the header and directory are read up front, file bytes
// are sliced on demand.
const blobPak = new Pak(new Blob([fixture]), "blob.pak");
await blobPak.open();
assert.deepEqual(Array.from(await blobPak.get("maps/test.bsp")), Array.from(Buffer.from("IBSP....", "ascii")));

const bad = Buffer.from(fixture);
bad.write("NOPE", 0, "ascii");
assert.throws(() => PakLib.parse(bad), /PACK/);
await assert.rejects(async () => new Pak(bad).open(), /PACK/);

// A stack mounts in order; a later pak overrides an earlier name.
const overlay = new Pak(
  buildPak([["textures/test/floor.m32", Buffer.from([9, 9, 9, 9])]]),
  "overlay.pak"
);
await overlay.open();
const stack = new PakLib.PakStack([pak]);
assert.deepEqual(Array.from(await stack.get("textures/test/floor.m32")), [1, 2, 3, 4]);
stack.add(overlay);
assert.deepEqual(Array.from(await stack.get("textures/test/floor.m32")), [9, 9, 9, 9]);
assert.deepEqual(Array.from(await stack.get("maps/test.bsp")), Array.from(Buffer.from("IBSP....", "ascii")));
assert.equal(stack.entries.length, 3);

console.log("svdemo viewer pak parser: all tests passed");
