import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  decompileBspFiles,
  planBspDecompilation,
} from "../sof-bsp-decompiler.mjs";
import { dotnetStatus, parseEntities, WORK_DIR } from "../maplib.mjs";

const kanejakuBsp = path.resolve(
  "map-lab/examples/unfiled/kanejaku/kanejaku.bsp"
);

test("plans recursive BSP batches with paths relative to their input root", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sof-bsp-decompiler-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const input = path.join(root, "examples");
  fs.mkdirSync(path.join(input, "small", "arena"), { recursive: true });
  fs.mkdirSync(path.join(input, "large", "city"), { recursive: true });
  fs.writeFileSync(path.join(input, "small", "arena", "arena.bsp"), "fixture");
  fs.writeFileSync(path.join(input, "large", "city", "city.bsp"), "fixture");
  const output = path.join(root, "work", "decompiled");

  const plan = planBspDecompilation([input], output);
  assert.deepEqual(
    plan.map(({ input: source, output: target }) => [
      path.relative(input, source),
      path.relative(output, target),
    ]),
    [
      ["large/city/city.bsp", "large/city/city.map"],
      ["small/arena/arena.bsp", "small/arena/arena.map"],
    ]
  );
});

test("rejects non-BSP file inputs and empty directories", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sof-bsp-decompiler-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const text = path.join(root, "not-a-map.txt");
  const empty = path.join(root, "empty");
  fs.writeFileSync(text, "fixture");
  fs.mkdirSync(empty);

  assert.throws(() => planBspDecompilation([text], path.join(root, "out")), /\.bsp file or directory/);
  assert.throws(() => planBspDecompilation([empty], path.join(root, "out")), /no \.bsp files/);
  assert.throws(
    () => decompileBspFiles([], { outputDir: root }),
    /only be written under map-lab\/work/
  );
});

test("Kanejaku has a valid SoF v46 22-lump header without the 184-byte marker", () => {
  const bsp = fs.readFileSync(kanejakuBsp);
  assert.equal(bsp.toString("ascii", 0, 4), "IBSP");
  assert.equal(bsp.readInt32LE(4), 46);
  const lumps = Array.from({ length: 22 }, (_, index) => ({
    offset: bsp.readInt32LE(8 + index * 8),
    length: bsp.readInt32LE(12 + index * 8),
  }));
  assert.ok(lumps.slice(0, 17).every(({ offset }) => offset !== 184));
  assert.ok(lumps.slice(17).some(({ length }) => length > 0));
  assert.ok(
    lumps.every(
      ({ offset, length }) =>
        offset >= 184 && length >= 0 && offset + length <= bsp.length
    )
  );
});

test(
  "decompiles Kanejaku when the .NET SDK is available",
  { skip: !dotnetStatus().compatible },
  (t) => {
    const outputDir = fs.mkdtempSync(path.join(WORK_DIR, "sof-decompiler-test-"));
    t.after(() => fs.rmSync(outputDir, { recursive: true, force: true }));
    const [result] = decompileBspFiles([kanejakuBsp], { outputDir });

    assert.equal(result.ok, true, result.error);
    assert.ok(fs.existsSync(result.output));
    assert.equal(result.entities, 101);
    const parsed = parseEntities(fs.readFileSync(result.output, "utf8"));
    const rotations = parsed.entities.flatMap((entity) =>
      entity.brushes.flatMap((brush) =>
        brush.sides.map((side) => side.numbers[2])
      )
    );
    assert.ok(
      rotations.some((rotation) => Math.abs(rotation) > 0.01),
      "decompiled brush sides should preserve nonzero texture rotations"
    );
  }
);
