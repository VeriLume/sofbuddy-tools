import { TextDecoder } from "node:util";

export function encodeMapForEricw(input) {
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(input);
  } catch {
    text = Buffer.from(input).toString("latin1");
  }

  for (const character of text) {
    if (character.codePointAt(0) > 0xff) {
      const codePoint = character.codePointAt(0).toString(16).toUpperCase().padStart(4, "0");
      throw new Error(
        `MAP contains U+${codePoint}, which cannot be represented in SoF's single-byte text charset`
      );
    }
  }

  return Buffer.from(text, "latin1");
}
