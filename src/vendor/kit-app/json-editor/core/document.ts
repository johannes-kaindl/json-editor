// vendored from obsidian-kit@0.132.0, src/apps/json-editor/core/document.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** What the file view and the CLI actions decide the same way about the text of one `.json` or `.jsonc` file: which parser reads it,
 *  whether the tree may edit it, which value sits at a path, and the text a value edit produces. Pure: no Obsidian import. */
import { editValue } from "./edit";
import { jsoncEditValue, jsoncParse } from "./jsonc";
import { parse } from "./parse";
import { hasNumberRoundtripLoss } from "../../../kit/json-roundtrip";
import { serialize } from "./serialize";
import type { JsonPath, JsonValue, ParseResult, SerializeOptions } from "./types";

export interface JsonDocument {
  text: string;
  /** A `.jsonc` file: comments are allowed and an edit changes the text in place. */
  jsonc: boolean;
}

export function parseDocument(doc: JsonDocument): ParseResult {
  return doc.jsonc ? jsoncParse(doc.text) : parse(doc.text);
}

/** A document with numbers that cannot be written back unchanged: the tree shows it read-only. */
export function losesNumbers(doc: JsonDocument, value: JsonValue): boolean {
  return value !== null && hasNumberRoundtripLoss(doc.text);
}

/** Whether the tree takes `value` as a new value: a number has to be finite, and an integer one JavaScript holds exactly. */
export function canHoldInTree(value: JsonValue): boolean {
  if (typeof value !== "number") return true;
  return Number.isFinite(value) && !(Number.isInteger(value) && !Number.isSafeInteger(value));
}

/** The value at `path`, or undefined when any step is missing. Never walks the prototype chain. */
export function valueAtStrict(root: JsonValue, path: JsonPath): JsonValue | undefined {
  let cur: JsonValue | undefined = root;
  for (const seg of path) {
    if (Array.isArray(cur) && typeof seg === "number") cur = cur[seg];
    else if (
      cur !== null &&
      typeof cur === "object" &&
      !Array.isArray(cur) &&
      typeof seg === "string"
    ) {
      cur = Object.hasOwn(cur, seg) ? cur[seg] : undefined;
    } else return undefined;
    if (cur === undefined) return undefined;
  }
  return cur;
}

/** The new text and value of the file after one value edit: a `.jsonc` file changes only at that value, a `.json` file is serialized
 *  again with the indentation. `current` is the parsed value of `doc`. */
export function editDocumentValue(
  doc: JsonDocument,
  current: JsonValue,
  path: JsonPath,
  newValue: JsonValue,
  indent: SerializeOptions["indent"],
): { text: string; value: JsonValue } {
  if (doc.jsonc) {
    const text = jsoncEditValue(doc.text, path, newValue);
    const parsed = jsoncParse(text);
    return { text, value: parsed.ok ? parsed.value : current };
  }
  const value = editValue(current, path, newValue);
  return { text: serialize(value, { indent }), value };
}
