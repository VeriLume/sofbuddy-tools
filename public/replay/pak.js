/*
 * Minimal Quake/Soldier of Fortune .pak reader.
 *
 * A pak is a 12-byte header ("PACK", directory offset, directory length)
 * followed by file data. Directory entries are 64 bytes: a 56-byte name,
 * a 32-bit file offset and a 32-bit length. This is the same container the
 * game mounts for pak0..pak9.
 *
 * The reader works on a Blob (a dropped File) without loading the archive:
 * only the directory is read up front and each asset is sliced on demand.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.SofPak = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const HEADER_SIZE = 12;
  const ENTRY_SIZE = 64;
  const NAME_SIZE = 56;

  class FormatError extends Error {
    constructor(message) {
      super(message);
      this.name = "FormatError";
    }
  }

  function ascii(bytes, offset, length) {
    let end = offset;
    const max = offset + length;
    while (end < max && bytes[end] !== 0) end++;
    let out = "";
    for (let i = offset; i < end; i++) out += String.fromCharCode(bytes[i]);
    return out;
  }

  function sourceSize(source) {
    if (typeof Blob !== "undefined" && source instanceof Blob) return source.size;
    if (source instanceof ArrayBuffer) return source.byteLength;
    if (ArrayBuffer.isView(source)) return source.byteLength;
    throw new TypeError("unsupported pak source");
  }

  async function readSource(source, offset, length) {
    if (typeof Blob !== "undefined" && source instanceof Blob) {
      const slice = source.slice(offset, offset + length);
      return new Uint8Array(await slice.arrayBuffer());
    }
    const bytes =
      source instanceof Uint8Array
        ? source
        : source instanceof ArrayBuffer
          ? new Uint8Array(source)
          : new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
    if (offset < 0 || length < 0 || offset + length > bytes.byteLength)
      throw new RangeError("pak read outside the archive");
    return bytes.subarray(offset, offset + length);
  }

  function parseEntries(bytes) {
    if (bytes.byteLength % ENTRY_SIZE !== 0)
      throw new FormatError("pak directory is not a whole number of entries");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const entries = [];
    for (let i = 0; i < bytes.byteLength / ENTRY_SIZE; i++) {
      const off = i * ENTRY_SIZE;
      const name = ascii(bytes, off, NAME_SIZE)
        .replace(/^[/\\]+/, "")
        .replace(/\\/g, "/");
      const filepos = view.getInt32(off + NAME_SIZE, true);
      const filelen = view.getInt32(off + NAME_SIZE + 4, true);
      if (!name || filepos < 0 || filelen < 0) continue;
      entries.push({ name, filepos, filelen });
    }
    return entries;
  }

  class Pak {
    constructor(source, name) {
      this.source = source;
      this.name = name || "pak";
      this.size = sourceSize(source);
      this.entries = null;
      this.byName = null;
      this.directory = null;
    }

    async open() {
      if (this.entries) return this;
      const header = await readSource(this.source, 0, HEADER_SIZE);
      if (
        header[0] !== 0x50 ||
        header[1] !== 0x41 ||
        header[2] !== 0x43 ||
        header[3] !== 0x4b
      )
        throw new FormatError("not a PACK archive");
      const view = new DataView(
        header.buffer,
        header.byteOffset,
        header.byteLength
      );
      const dirofs = view.getInt32(4, true);
      const dirlen = view.getInt32(8, true);
      if (
        dirofs < HEADER_SIZE ||
        dirlen < 0 ||
        dirlen % ENTRY_SIZE !== 0 ||
        dirofs + dirlen > this.size
      )
        throw new FormatError("pak directory is outside the archive");
      const directory = await readSource(this.source, dirofs, dirlen);
      this.entries = parseEntries(directory);
      this.byName = new Map();
      for (const entry of this.entries) {
        const key = entry.name.toLowerCase();
        if (!this.byName.has(key)) this.byName.set(key, entry);
      }
      this.directory = { offset: dirofs, length: dirlen };
      return this;
    }

    has(name) {
      return Boolean(this.byName && this.byName.has(String(name).toLowerCase()));
    }

    find(name) {
      return this.byName
        ? this.byName.get(String(name).toLowerCase()) || null
        : null;
    }

    async get(name) {
      const entry = this.find(name);
      if (!entry) return null;
      return this.readEntry(entry);
    }

    async readEntry(entry) {
      return readSource(this.source, entry.filepos, entry.filelen);
    }

    list(prefix) {
      const needle = prefix ? String(prefix).toLowerCase() : "";
      return this.entries
        .filter((entry) => entry.name.toLowerCase().startsWith(needle))
        .map((entry) => entry.name);
    }
  }

  // The game mounts pak0, pak1, ... with later archives overriding earlier
  // ones. A stack keeps that behaviour for files split across paks.
  class PakStack {
    constructor(paks) {
      this.paks = [];
      this.byName = new Map();
      for (const pak of paks || []) this.add(pak);
    }

    add(pak) {
      this.paks.push(pak);
      for (const entry of pak.entries) {
        this.byName.set(entry.name.toLowerCase(), { pak, entry });
      }
      return this;
    }

    get entries() {
      return this.paks.flatMap((pak) => pak.entries);
    }

    has(name) {
      return this.byName.has(String(name).toLowerCase());
    }

    find(name) {
      return this.byName.get(String(name).toLowerCase()) || null;
    }

    async get(name) {
      const hit = this.find(name);
      if (!hit) return null;
      return hit.pak.readEntry(hit.entry);
    }

    list(prefix) {
      const needle = prefix ? String(prefix).toLowerCase() : "";
      return this.entries
        .filter((entry) => entry.name.toLowerCase().startsWith(needle))
        .map((entry) => entry.name);
    }
  }

  // Synchronous directory parse, used by tests and by callers that already
  // hold the whole archive in memory.
  function parse(bytes) {
    if (bytes.byteLength < HEADER_SIZE) throw new FormatError("pak too small");
    if (
      bytes[0] !== 0x50 ||
      bytes[1] !== 0x41 ||
      bytes[2] !== 0x43 ||
      bytes[3] !== 0x4b
    )
      throw new FormatError("not a PACK archive");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const dirofs = view.getInt32(4, true);
    const dirlen = view.getInt32(8, true);
    if (
      dirofs < HEADER_SIZE ||
      dirlen < 0 ||
      dirlen % ENTRY_SIZE !== 0 ||
      dirofs + dirlen > bytes.byteLength
    )
      throw new FormatError("pak directory is outside the archive");
    return parseEntries(bytes.subarray(dirofs, dirofs + dirlen));
  }

  return { Pak, PakStack, parse, parseEntries, FormatError, HEADER_SIZE, ENTRY_SIZE };
});
