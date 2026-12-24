// vendored from code-kit@0.145.0, src/ts/pure/json-document.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Origin: json-editor `core/document.ts`, `core/parse.ts`, `core/serialize.ts` (Welle 48, D28). What a view and a command line decide the
// same way about the text of one `.json` or `.jsonc` file: which parser reads it, whether it may be rewritten, which value sits at a path,
// and the text a value edit produces. The `.jsonc` engine is passed in (`createJsoncEditor`), so that reading plain JSON needs no parser.
import { errorMessage } from "./error-message";
import { offsetFromMessage, offsetToLineCol } from "./json-error-position";
import { editValue } from "./json-edit";
import type { JsonPath } from "./json-path";
import { hasNumberRoundtripLoss } from "./json-roundtrip";
import type { JsonValue } from "./json-value";

export type JsonParseResult = { ok: true; value: JsonValue } | { ok: false; error: string; line: number; col: number };

export interface JsonDocument {
  text: string;
  /** A `.jsonc` file: comments are allowed and an edit changes the text in place. */
  jsonc: boolean;
}

/** What a `.jsonc` document needs from the engine; a `JsoncEditor` has both. */
export interface JsoncDocumentEngine {
  parse(text: string): JsonParseResult;
  editValue(src: string, path: JsonPath, newValue: JsonValue): string;
}

/** `JSON.parse` with the spot of the error. `error` is the engine's message and may quote the text. */
export function parseJson(text: string): JsonParseResult {
  if (text.trim() === "") return { ok: false, error: "Empty input", line: 1, col: 1 };
  try {
    return { ok: true, value: JSON.parse(text) as JsonValue };
  } catch (e) {
    const message = errorMessage(e);
    return { ok: false, error: message, ...errorPosition(text, message) };
  }
}

/** For an error banner only: a message without a position names the token, and its last occurrence is a guess. */
function errorPosition(text: string, message: string): { line: number; col: number } {
  const offset = offsetFromMessage(text, message);
  if (offset !== null) return offsetToLineCol(text, offset);
  const token = /Unexpected token '([^']+)'/i.exec(message)?.[1];
  if (token !== undefined) {
    const guess = text.lastIndexOf(token);
    if (guess >= 0) return offsetToLineCol(text, guess);
  }
  return { line: 1, col: 1 };
}

/** `JSON.stringify` with this indentation; `0` gives the compact form. */
export function serializeJson(value: JsonValue, indent: number | "\t"): string {
  return indent === 0 ? JSON.stringify(value) : JSON.stringify(value, null, indent);
}

export function parseDocument(doc: JsonDocument, jsonc: JsoncDocumentEngine): JsonParseResult {
  return doc.jsonc ? jsonc.parse(doc.text) : parseJson(doc.text);
}

/** A document with numbers that cannot be written back unchanged: show it read-only. */
export function losesNumbers(doc: JsonDocument, value: JsonValue): boolean {
  return value !== null && hasNumberRoundtripLoss(doc.text);
}

/** Whether `value` can be stored as typed: a number has to be finite, and an integer one JavaScript holds exactly. */
export function canHoldInTree(value: JsonValue): boolean {
  if (typeof value !== "number") return true;
  return Number.isFinite(value) && !(Number.isInteger(value) && !Number.isSafeInteger(value));
}

/** The value at `path`, or undefined when any step is missing. Never walks the prototype chain. */
export function valueAtStrict(root: JsonValue, path: JsonPath): JsonValue | undefined {
  let cur: JsonValue | undefined = root;
  for (const seg of path) {
    if (Array.isArray(cur) && typeof seg === "number") cur = cur[seg];
    else if (cur !== null && typeof cur === "object" && !Array.isArray(cur) && typeof seg === "string") {
      cur = Object.hasOwn(cur, seg) ? cur[seg] : undefined;
    } else return undefined;
    if (cur === undefined) return undefined;
  }
  return cur;
}

/** Text and value of the file after one value edit: a `.jsonc` file changes only at that value, a `.json` file is serialized again with
 *  `indent`. `current` is the parsed value of `doc`. */
export function editDocumentValue(
  doc: JsonDocument,
  current: JsonValue,
  path: JsonPath,
  newValue: JsonValue,
  indent: number | "\t",
  jsonc: JsoncDocumentEngine,
): { text: string; value: JsonValue } {
  if (doc.jsonc) {
    const text = jsonc.editValue(doc.text, path, newValue);
    const parsed = jsonc.parse(text);
    return { text, value: parsed.ok ? parsed.value : current };
  }
  const value = editValue(current, path, newValue);
  return { text: serializeJson(value, indent), value };
}
