/*
 * Soldier of Fortune .m32 texture reader.
 *
 * Format: 968-byte header, then up to 16 RGBA mip levels (R,G,B,A, rows top
 * to bottom). Documented by OpenMerc's SPEC-100; this is an independent
 * implementation of that on-disk layout.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.SofM32 = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const HEADER_SIZE = 968;
  const VERSION = 4;
  const MAX_MIPS = 16;
  const NAME_SIZE = 128;

  const SURF = {
    LIGHT: 0x1,
    SLICK: 0x2,
    SKY: 0x4,
    WARP: 0x8,
    TRANS33: 0x10,
    TRANS66: 0x20,
    FLOWING: 0x40,
    NODRAW: 0x80,
    HINT: 0x100,
    SKIP: 0x200,
    ALPHA: 0x800,
  };

  class FormatError extends Error {
    constructor(message) {
      super(message);
      this.name = "FormatError";
    }
  }

  function fixedString(bytes, offset, length) {
    let end = offset;
    const max = offset + length;
    while (end < max && bytes[end] !== 0) end++;
    let out = "";
    for (let i = offset; i < end; i++) out += String.fromCharCode(bytes[i]);
    return out;
  }

  function powerOfTwo(value) {
    return value > 0 && (value & (value - 1)) === 0;
  }

  function parse(input) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (bytes.length < HEADER_SIZE)
      throw new FormatError(`m32 smaller than header (${bytes.length} bytes)`);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    const version = view.getInt32(0, true);
    if (version !== VERSION)
      throw new FormatError(`unsupported m32 version ${version} (need 4)`);

    const widths = [];
    const heights = [];
    const offsets = [];
    for (let i = 0; i < MAX_MIPS; i++) {
      widths.push(view.getUint32(0x204 + i * 4, true));
      heights.push(view.getUint32(0x244 + i * 4, true));
      offsets.push(view.getUint32(0x284 + i * 4, true));
    }

    let mips = 0;
    while (mips < MAX_MIPS && widths[mips] && heights[mips]) mips++;
    if (mips === 0) throw new FormatError("m32 has no mip levels");

    const width = widths[0];
    const height = heights[0];
    if (!powerOfTwo(width) || !powerOfTwo(height))
      throw new FormatError(`m32 size ${width}x${height} is not power of two`);

    let expected = HEADER_SIZE;
    for (let i = 0; i < mips; i++) {
      if (offsets[i] !== expected)
        throw new FormatError(
          `m32 level ${i} offset ${offsets[i]}, expected ${expected}`
        );
      expected += widths[i] * heights[i] * 4;
    }
    if (expected > bytes.length)
      throw new FormatError("m32 pixel data is truncated");

    const flags = view.getUint32(0x2c4, true);
    const contents = view.getUint32(0x2c8, true);
    const value = view.getUint32(0x2cc, true);
    const kind = view.getUint32(0x378, true);
    const pixels = bytes.subarray(
      offsets[0],
      offsets[0] + width * height * 4
    );

    return {
      data: bytes,
      version,
      name: fixedString(bytes, 0x004, NAME_SIZE),
      altName: fixedString(bytes, 0x084, NAME_SIZE),
      animNext: fixedString(bytes, 0x104, NAME_SIZE),
      damagedName: fixedString(bytes, 0x184, NAME_SIZE),
      detailName: fixedString(bytes, 0x2dc, NAME_SIZE),
      widths,
      heights,
      offsets,
      width,
      height,
      mips,
      flags,
      contents,
      value,
      kind,
      material: (flags >>> 24) & 0xff,
      surfaceFlags: flags & 0xffffff,
      pixels,
      hasAlpha: Boolean(flags & SURF.ALPHA),
      bytes: bytes.length,
    };
  }

  function mipPixels(texture, level) {
    if (level < 0 || level >= texture.mips)
      throw new RangeError(`m32 mip ${level} out of range`);
    const w = texture.widths[level];
    const h = texture.heights[level];
    const start = texture.offsets[level];
    return texture.data.subarray(start, start + w * h * 4);
  }

  return { parse, mipPixels, FormatError, SURF, HEADER_SIZE, VERSION };
});
