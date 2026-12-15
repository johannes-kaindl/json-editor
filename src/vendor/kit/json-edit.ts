// vendored from code-kit@0.127.2, src/ts/pure/json-edit.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Origin: json-editor `core/edit.ts`, `core/errors.ts` (obsidian-kit `src/apps/json-editor`, Welle 48, D28). Immutable edits of a value as
// `JSON.parse` returns it: set, add, delete, rename, change type, move. Every step looks at own properties only and builds objects without
// the `__proto__` setter, so a key of that name stays a key. The text edits of a commented file are in `jsonc-edit`.
import { CodedError } from "./coded-error";
import type { JsonPath } from "./json-path";
import type { JsonValue } from "./json-value";

export type JsonEditErrorCode =
  | "keyEmpty"
  | "keyExists"
  | "parentNotObject"
  | "parentNotArray"
  | "cannotDeleteRoot"
  | "cannotRenameRoot"
  | "cannotRenameIndex"
  | "indexOutOfBounds"
  | "keyNotFound"
  | "expectedIndexAt"
  | "expectedKeyAt"
  | "expectedIndexFor"
  | "expectedKeyFor"
  | "cannotDescend"
  | "cannotDeleteFrom"
  | "unsupportedType"
  | "numberTooLarge"
  | "numberNotFinite"
  | "keyAmbiguous"
  | "unsafeEdit";

/** `message` is the English text; `code` names the case and `args` the values the text mentions (`codedErrorText` translates it). */
export class JsonEditError extends CodedError<JsonEditErrorCode> {
  constructor(code: JsonEditErrorCode, message: string, args: readonly string[] = []) {
    super(code, message, args);
    this.name = "JsonEditError";
  }
}

export type JsonType = "string" | "number" | "boolean" | "null" | "object" | "array";

type JsonObject = { [k: string]: JsonValue };

/** One of the six JSON types of a value. */
export function jsonTypeOf(value: JsonValue): JsonType {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  switch (typeof value) {
    case "string":
      return "string";
    case "number":
      return "number";
    case "boolean":
      return "boolean";
    default:
      return "object";
  }
}

/** The value a changed type starts with: `""`, `0`, `false`, `null`, `{}` or `[]`. */
export function emptyJsonValue(type: JsonType): JsonValue {
  switch (type) {
    case "string":
      return "";
    case "number":
      return 0;
    case "boolean":
      return false;
    case "null":
      return null;
    case "object":
      return {};
    case "array":
      return [];
  }
}

/** For an entry that is there, or an `undefined` that the next step reports; the strict index check knows neither. */
const entry = <T>(value: T | undefined): T => value as T;

const isIndex = (n: number, length: number): boolean => Number.isInteger(n) && n >= 0 && n < length;

const own = (obj: JsonObject, key: string): JsonValue | undefined => (Object.hasOwn(obj, key) ? obj[key] : undefined);

/** Throws for a new value with `NaN` or `Infinity` in it, which `JSON.stringify` would write as `null`. Only new values are looked at: a
 *  number of the file that overflows does not block other edits. */
function assertFinite(newVal: JsonValue): void {
  if (typeof newVal === "number" && !Number.isFinite(newVal)) {
    throw new JsonEditError("numberNotFinite", `Not a finite number: ${String(newVal)}`, [String(newVal)]);
  }
  if (newVal !== null && typeof newVal === "object") Object.values(newVal).forEach(assertFinite);
}

/** `value` with `newVal` at `path`. A missing last key of an object is created; an array index has to exist. */
export function editValue(value: JsonValue, path: JsonPath, newVal: JsonValue): JsonValue {
  assertFinite(newVal);
  return setAt(value, path, newVal);
}

function setAt(value: JsonValue, path: JsonPath, newVal: JsonValue): JsonValue {
  if (path.length === 0) return newVal;
  const [head, ...rest] = path;

  if (Array.isArray(value)) {
    if (typeof head !== "number") {
      throw new JsonEditError("expectedIndexAt", `Expected numeric index at array, got ${typeof head}`, [typeof head]);
    }
    if (!isIndex(head, value.length)) throw new JsonEditError("indexOutOfBounds", "Index out of bounds");
    const copy = value.slice();
    copy[head] = setAt(entry(value[head]), rest, newVal);
    return copy;
  }

  if (value !== null && typeof value === "object") {
    if (typeof head !== "string") {
      throw new JsonEditError("expectedKeyAt", `Expected string key at object, got ${typeof head}`, [typeof head]);
    }
    // A computed key in a literal defines an own property, also for "__proto__".
    return { ...value, [head]: setAt(own(value, head) as JsonValue, rest, newVal) };
  }

  throw new JsonEditError("cannotDescend", `Cannot descend into ${typeof value} at path segment ${String(head)}`, [
    typeof value,
    String(head),
  ]);
}

function getAt(value: JsonValue, path: JsonPath): JsonValue {
  let cur: JsonValue = value;
  for (const seg of path) {
    if (Array.isArray(cur) && typeof seg === "number") cur = entry(cur[seg]);
    else if (cur !== null && typeof cur === "object" && !Array.isArray(cur) && typeof seg === "string") cur = entry(own(cur, seg));
    else {
      throw new JsonEditError("cannotDescend", `Cannot descend into ${typeof cur} at path segment ${String(seg)}`, [
        typeof cur,
        String(seg),
      ]);
    }
  }
  return cur;
}

function objectAt(value: JsonValue, path: JsonPath): JsonObject {
  const found = getAt(value, path);
  if (found === null || typeof found !== "object" || Array.isArray(found)) {
    throw new JsonEditError("parentNotObject", "Parent is not an object");
  }
  return found;
}

function arrayAt(value: JsonValue, path: JsonPath): JsonValue[] {
  const found = getAt(value, path);
  if (!Array.isArray(found)) throw new JsonEditError("parentNotArray", "Parent is not an array");
  return found;
}

export function addObjectKey(value: JsonValue, parentPath: JsonPath, key: string, newVal: JsonValue): JsonValue {
  if (key === "") throw new JsonEditError("keyEmpty", "Key cannot be empty");
  assertFinite(newVal);
  const obj = objectAt(value, parentPath);
  if (Object.hasOwn(obj, key)) throw new JsonEditError("keyExists", `Key "${key}" already exists`, [key]);
  return setAt(value, parentPath, { ...obj, [key]: newVal });
}

/** Appends `newVal`, or inserts it at `atIndex`. */
export function addArrayItem(value: JsonValue, parentPath: JsonPath, newVal: JsonValue, atIndex?: number): JsonValue {
  assertFinite(newVal);
  const updated = arrayAt(value, parentPath).slice();
  if (atIndex === undefined || atIndex >= updated.length) updated.push(newVal);
  else updated.splice(Math.max(0, atIndex), 0, newVal);
  return setAt(value, parentPath, updated);
}

/** Without the entry at `path`. A key or index that is not there changes nothing. */
export function deleteAt(value: JsonValue, path: JsonPath): JsonValue {
  if (path.length === 0) throw new JsonEditError("cannotDeleteRoot", "Cannot delete root");
  const parentPath = path.slice(0, -1);
  const last = path[path.length - 1];
  const parent = getAt(value, parentPath);

  if (Array.isArray(parent)) {
    if (typeof last !== "number") {
      throw new JsonEditError("expectedIndexFor", `Expected numeric index for array, got ${typeof last}`, [typeof last]);
    }
    if (!isIndex(last, parent.length)) return value;
    const updated = parent.slice();
    updated.splice(last, 1);
    return setAt(value, parentPath, updated);
  }

  if (parent !== null && typeof parent === "object") {
    if (typeof last !== "string") {
      throw new JsonEditError("expectedKeyFor", `Expected string key for object, got ${typeof last}`, [typeof last]);
    }
    if (!Object.hasOwn(parent, last)) return value;
    return setAt(value, parentPath, Object.fromEntries(Object.entries(parent).filter(([k]) => k !== last)));
  }

  throw new JsonEditError("cannotDeleteFrom", `Cannot delete from ${typeof parent}`, [typeof parent]);
}

/** The value at `path` replaced by the empty value of `newType`. The type it already has changes nothing. */
export function changeType(value: JsonValue, path: JsonPath, newType: JsonType): JsonValue {
  const current = getAt(value, path);
  if (current === undefined) {
    throw new JsonEditError("unsupportedType", "Unsupported value type: undefined", ["undefined"]);
  }
  if (jsonTypeOf(current) === newType) return value;
  return setAt(value, path, emptyJsonValue(newType));
}

export function moveArrayItem(value: JsonValue, parentPath: JsonPath, fromIdx: number, toIdx: number): JsonValue {
  const parent = arrayAt(value, parentPath);
  if (!isIndex(fromIdx, parent.length) || !Number.isInteger(toIdx)) {
    throw new JsonEditError("indexOutOfBounds", "Index out of bounds");
  }
  const to = Math.max(0, Math.min(toIdx, parent.length - 1));
  if (to === fromIdx) return value;
  const updated = parent.slice();
  updated.splice(to, 0, ...updated.splice(fromIdx, 1));
  return setAt(value, parentPath, updated);
}

/** Moves a key to position `toPos`. Integer-like keys keep the order JavaScript gives them. */
export function moveObjectKey(value: JsonValue, parentPath: JsonPath, key: string, toPos: number): JsonValue {
  const obj = objectAt(value, parentPath);
  const keys = Object.keys(obj);
  const from = keys.indexOf(key);
  if (from === -1) throw new JsonEditError("keyNotFound", "Key not found");
  const to = Math.max(0, Math.min(toPos, keys.length - 1));
  if (to === from) return value;
  keys.splice(from, 1);
  keys.splice(to, 0, key);
  return setAt(value, parentPath, Object.fromEntries(keys.map((k) => [k, entry(obj[k])])));
}

/** Renames the key at `path` and keeps its place. */
export function renameKey(value: JsonValue, path: JsonPath, newKey: string): JsonValue {
  if (path.length === 0) throw new JsonEditError("cannotRenameRoot", "Cannot rename root");
  if (newKey === "") throw new JsonEditError("keyEmpty", "Key cannot be empty");
  const parentPath = path.slice(0, -1);
  const oldKey = path[path.length - 1];
  if (typeof oldKey !== "string") {
    throw new JsonEditError("cannotRenameIndex", "Cannot rename an array index — use moveArrayItem (not in 1.0.0)");
  }
  if (oldKey === newKey) return value;

  const obj = objectAt(value, parentPath);
  if (!Object.hasOwn(obj, oldKey)) return value;
  if (Object.hasOwn(obj, newKey)) throw new JsonEditError("keyExists", `Key "${newKey}" already exists`, [newKey]);

  const updated = Object.fromEntries(Object.entries(obj).map(([k, v]) => [k === oldKey ? newKey : k, v]));
  return setAt(value, parentPath, updated);
}
