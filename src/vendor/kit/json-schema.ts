// vendored from code-kit@0.131.0, src/ts/pure/json-schema.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Origin: obsidian-plugins json-editor `core/schema.ts` (Welle 48, D29). Compile a JSON Schema (draft-07) that somebody else wrote,
// behind a size cap and a ReDoS guard, and report its errors as `JsonPath`. The interpreter is the caller's (`SchemaEngine`, in the
// app `@cfworker/json-schema`); this module has no dependency. The sibling `./validate-input` is a small subset of its own for tool
// arguments, without any of this.
//
// What is guarded and what is not (brakes, not guarantees, so loading a foreign schema should stay the user's choice):
// - `pattern` / `patternProperties`: length cap, the heuristic of `./user-regex`, then a timed probe (`./regex-probe`) up to
//   `maxLineChars`; a longer string or key is then refused.
// - One validation: the number of subschema applications, the number of reads, the time and the depth of the value are capped.
//   The engine runs on the calling thread and cannot be stopped from outside, so it is handed a schema whose every read is
//   counted. This is exact whatever way it resolves `$ref`, `$id` and anchors, which a static walk would have to imitate. One
//   regex run or one native comparison cannot be interrupted.
// - `uniqueItems`: the engine compares every pair, unseen by the count. So the value is checked here first, in linear time: without
//   a duplicate anywhere the engine reads no `uniqueItems`; with one it compares, up to `MAX_UNIQUE_WORK`.
// - The clock is the caller's: one that stands still, answers NaN or runs backwards ends a validation and refuses every pattern.
// - `multipleOf` is the engine's (4.1.8: exact decimals; 4.1.1: a tolerance of 1.19e-7), nothing is added here.
// - `format`: only the checks of the engine measured as linear stay, `url` is read as `uri`, anything else is ignored.

import { isRecord } from "./is-record";
import { DRAFT_07_META_SCHEMA } from "./json-schema-draft07";
import type { JsonPath } from "./json-path";
import type { JsonValue } from "./json-value";
import { probeGrowth } from "./regex-probe";
import { assessRegexRisk } from "./user-regex";

/** One finding of the engine, in the shape of `@cfworker/json-schema`'s `OutputUnit`. */
export interface SchemaEngineError {
  keyword: string;
  /** JSON pointer into the value, with or without a leading `#`, each segment `~`-escaped and then `encodeURI`-encoded. */
  instanceLocation: string;
  error: string;
}

/** Builds an interpreter for one schema; may throw. In the app: `(s) => new Validator(s, "7", false)`. */
export type SchemaEngine = (schema: object | boolean) => {
  validate(value: unknown): { valid: boolean; errors: SchemaEngineError[] };
};

export interface PathError {
  path: JsonPath;
  message: string;
}

export interface CompiledSchema {
  /** Never throws: a value or schema the engine cannot work through yields one error at the root. */
  validate: (value: JsonValue) => PathError[];
}

/** The compiler's own findings, so a UI can translate them. A text the engine produced has no code and stays as it is. */
export type SchemaErrorCode = "schemaTooLarge" | "schemaNotJson" | "schemaUnsafePattern" | "schemaNotDraft07";

export type SchemaCompileResult =
  | { ok: true; schema: CompiledSchema }
  | { ok: false; error: string; errorCode?: SchemaErrorCode; errorArgs?: readonly string[] };

export interface SchemaOptions {
  /** A monotonic clock in milliseconds, e.g. `() => performance.now()`. */
  now: () => number;
  /** Longest string or key a schema with a pattern is applied to. Default 4000. */
  maxLineChars?: number;
}

/** Longer schema texts are refused before parsing. */
const MAX_SCHEMA_CHARS = 1_000_000;
/** `assessRegexRisk` is quadratic in the length of the source. */
const MAX_PATTERN_CHARS = 2000;
/** All probes of one schema together. */
const MAX_PROBE_MS = 5000;
const DEFAULT_LINE_CHARS = 4000;
const MAX_VALUE_DEPTH = 256;
/** With `uniqueItems` in the schema every node of the value is numbered before the engine starts. */
const MAX_UNIQUE_NODES = 100_000;
/** The engine compares every pair of a list: list length times the size of its content, over all lists, when it has to compare. */
const MAX_UNIQUE_WORK = 5_000_000;
/** Subschema applications of one validation: a base plus so many per node of the value, never more than the maximum. */
const BASE_APPLICATIONS = 50_000;
const APPLICATIONS_PER_NODE = 20;
const MAX_APPLICATIONS = 2_000_000;
/** Backstop for work the application count does not see (wide `enum`, `required`, slow patterns). On the calling thread. */
const MAX_VALIDATE_MS = 500;
/** The same without a clock. */
const MAX_READS = 5_000_000;
/** How often a clock is asked for a new time before it counts as standing still (a coarse clock needs many calls). */
const MAX_CLOCK_CALLS = 5_000_000;
const MAX_MESSAGE_CHARS = 200;
/** The `format` checks of `@cfworker/json-schema` 4.1.8 that stayed in the low milliseconds on 50 000 hostile characters. */
const LINEAR_FORMATS = new Set([
  "date",
  "time",
  "date-time",
  "duration",
  "uri",
  "uri-reference",
  "uri-template",
  "email",
  "hostname",
  "ipv4",
  "ipv6",
  "regex",
  "uuid",
  "json-pointer",
  "json-pointer-uri-fragment",
  "relative-json-pointer",
]);

export function compileSchema(text: string, engine: SchemaEngine, options: SchemaOptions): SchemaCompileResult {
  if (text.length > MAX_SCHEMA_CHARS) {
    return { ok: false, error: "Schema is too large", errorCode: "schemaTooLarge" };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    const detail = message(e);
    return { ok: false, error: `Schema is not valid JSON: ${detail}`, errorCode: "schemaNotJson", errorArgs: [detail] };
  }

  const maxLineChars = options.maxLineChars ?? DEFAULT_LINE_CHARS;
  const patterns = findPatterns(parsed);
  const unsafe = patterns.unsafe ?? findSlowPattern(patterns.sources, options.now, maxLineChars);
  if (unsafe !== null) {
    const shown = shorten(unsafe);
    return {
      ok: false,
      error: `Schema contains a potentially unsafe regex pattern: ${shown}`,
      errorCode: "schemaUnsafePattern",
      errorArgs: [shown],
    };
  }

  const budget = createBudget(options.now);
  let validator: ReturnType<SchemaEngine>;
  let limits: ValueLimits;
  try {
    // The engine is lenient and does not refuse a malformed schema by itself, hence the pass against the meta-schema.
    if (!engine(DRAFT_07_META_SCHEMA).validate(parsed).valid || hasDuplicateEntries(parsed)) {
      return { ok: false, error: "Schema is not a valid JSON Schema (draft-07)", errorCode: "schemaNotDraft07" };
    }
    const guarded = guardSchema(parsed, budget);
    limits = { maxChars: patterns.sources.length > 0 ? maxLineChars : Infinity, unique: guarded.unique, opaque: guarded.opaque };
    validator = engine(guarded.schema);
  } catch (e) {
    return { ok: false, error: message(e) };
  }

  const validate = (value: JsonValue): PathError[] => {
    try {
      const copy = copyValue(value, limits);
      if (!copy.ok) return [{ path: [], message: `Schema could not be applied: ${copy.reason}` }];
      const applications = Math.min(BASE_APPLICATIONS + APPLICATIONS_PER_NODE * copy.nodes, MAX_APPLICATIONS);
      const result = budget.run(applications, copy.compare, () => validator.validate(copy.value));
      if (result.valid) return [];
      return reduceErrors(result.errors).map((e) => ({
        path: pointerToJsonPath(stripHash(e.instanceLocation), value),
        message: shorten(e.error),
      }));
    } catch (e) {
      // Over the budget, unresolved `$ref`, `$ref` to itself, a key that `encodeURI` refuses.
      return [{ path: [], message: `Schema could not be applied: ${message(e)}` }];
    }
  };

  return { ok: true, schema: { validate } };
}

function message(e: unknown): string {
  return shorten(e instanceof Error ? e.message : String(e));
}

/** First line, at most 200 characters: the engine lists every known URI after a `$ref` it cannot resolve. */
function shorten(text: string): string {
  const cut = text.slice(0, MAX_MESSAGE_CHARS + 1);
  const end = cut.indexOf("\n");
  const line = end < 0 ? cut : cut.slice(0, end);
  return line.length > MAX_MESSAGE_CHARS ? `${line.slice(0, MAX_MESSAGE_CHARS)}…` : line;
}

interface Budget {
  /** Count the reads of one schema node. Does nothing outside `run`. */
  count: (key: PropertyKey, amount: number) => void;
  /** Whether the engine may see `uniqueItems`: not when this value is known to hold no duplicate. */
  unique: () => boolean;
  run: <T>(applications: number, compare: number, fn: () => T) => T;
}

function createBudget(now: () => number): Budget {
  let limit = Infinity;
  let deadline = Infinity;
  let last = 0;
  let compare = -1;
  let applications = 0;
  let reads = 0;
  let unchecked = 0;
  let spent = false;
  return {
    unique: () => limit === Infinity || compare >= 0,
    count(key, amount) {
      if (limit === Infinity) return;
      // One application of `uniqueItems` compares the whole value at worst.
      const cost = key === "uniqueItems" && compare > 0 ? amount + Math.ceil(compare / 10) : amount;
      reads += cost;
      unchecked += cost;
      // The engine reads `$ref` exactly once per application of an object schema.
      if (key === "$ref") applications++;
      // The clock: every 1024 reads, and at every application that may start a regex or a comparison.
      if (unchecked >= 1024 || key === "pattern") {
        unchecked = 0;
        const time = now();
        // Negated, so that NaN counts as spent; a clock that goes back too.
        spent ||= !(time <= deadline && time >= last);
        last = time;
      }
      if (spent || reads > MAX_READS || applications > limit) {
        throw new Error("too much work (the schema fans out or is too expensive for this value)");
      }
    },
    run(allowed, work, fn) {
      limit = allowed;
      compare = work;
      last = now();
      deadline = last + MAX_VALIDATE_MS;
      applications = 0;
      reads = 0;
      unchecked = 0;
      spent = false;
      try {
        return fn();
      } finally {
        limit = Infinity;
      }
    },
  };
}

/** Wraps every object and array of the parsed schema (in place) so that reads are counted, and drops the `format`s that are not
 *  known to be linear. `enum` and `const` hold values and keep theirs. Iterative: the depth is the writer's. `opaque`: a map of
 *  names has an entry called `uniqueItems`, which a `$ref` to the map would read as the keyword and which cannot be hidden. */
function guardSchema(root: unknown, budget: Budget): { schema: object | boolean; unique: boolean; opaque: boolean } {
  let unique = false;
  let opaque = false;
  const wrap = (target: object, keywords: boolean): object =>
    new Proxy(target, {
      get(t, key, receiver) {
        const value = Reflect.get(t, key, receiver) as unknown;
        if (key === "uniqueItems" && keywords) {
          if (!value || !budget.unique()) return undefined;
          budget.count(key, 1);
          return value;
        }
        budget.count(key, 1);
        return value;
      },
      ownKeys(t) {
        const keys = Reflect.ownKeys(t);
        budget.count("", keys.length);
        return keys;
      },
    });
  if (root === null || typeof root !== "object") return { schema: root as boolean, unique, opaque };
  type Kind = "schema" | "map" | "data";
  const stack: [Record<string, unknown>, Kind][] = [[root as Record<string, unknown>, "schema"]];
  for (let entry = stack.pop(); entry !== undefined; entry = stack.pop()) {
    const [node, kind] = entry;
    if (kind !== "data" && !Array.isArray(node) && Object.prototype.hasOwnProperty.call(node, "uniqueItems") && node["uniqueItems"]) {
      unique = true;
      if (kind === "map") opaque = true;
    }
    if (kind === "schema" && !Array.isArray(node)) {
      if (Object.prototype.hasOwnProperty.call(node, "format")) {
        const format = node["format"];
        if (format === "url") node["format"] = "uri";
        else if (typeof format !== "string" || !LINEAR_FORMATS.has(format)) delete node["format"];
      }
    }
    for (const key of Object.keys(node)) {
      const child = node[key];
      if (child === null || typeof child !== "object") continue;
      let childKind: Kind = kind === "data" ? "data" : "schema";
      // In a map the keys are names, not keywords.
      if (kind === "schema" && !Array.isArray(node)) {
        if (key === "enum" || key === "const") childKind = "data";
        else if (MAP_KEYWORDS.has(key)) childKind = "map";
      }
      stack.push([child as Record<string, unknown>, childKind]);
      node[key] = wrap(child, childKind === "schema" && !Array.isArray(child));
    }
  }
  return { schema: wrap(root, !Array.isArray(root)), unique, opaque };
}

interface ValueLimits {
  maxChars: number;
  unique: boolean;
  opaque: boolean;
}

/** `compare`: -1 when the engine has no list to compare, else the work of comparing all of them once. */
type ValueCopy = { ok: true; value: unknown; nodes: number; compare: number } | { ok: false; reason: string };

/** The value as objects without a prototype (an interpreter that asks `"constructor" in value` finds none), within the limits. */
function copyValue(root: unknown, limits: ValueLimits): ValueCopy {
  let nodes = 0;
  const containers: object[] = [];
  const out: { value: unknown } = { value: undefined };
  const stack: [unknown, Record<string, unknown>, string | number, number][] = [[root, out, "value", 0]];
  const tooLong = (text: string): boolean => text.length > limits.maxChars;
  const longReason = `a string or key is longer than ${limits.maxChars} characters, which a schema with a pattern does not accept`;
  for (let entry = stack.pop(); entry !== undefined; entry = stack.pop()) {
    const [source, parent, at, depth] = entry;
    nodes++;
    if (limits.unique && nodes > MAX_UNIQUE_NODES) return { ok: false, reason: "the value is too large for uniqueItems" };
    if (typeof source === "string" && tooLong(source)) return { ok: false, reason: longReason };
    if (source === null || typeof source !== "object") {
      parent[at] = source;
      continue;
    }
    if (depth > MAX_VALUE_DEPTH) return { ok: false, reason: `the value is nested deeper than ${MAX_VALUE_DEPTH} levels` };
    if (Array.isArray(source)) {
      const list = new Array<unknown>(source.length);
      parent[at] = list;
      containers.push(list);
      for (let i = 0; i < source.length; i++) stack.push([source[i], list as unknown as Record<string, unknown>, i, depth + 1]);
      continue;
    }
    const record = Object.create(null) as Record<string, unknown>;
    parent[at] = record;
    containers.push(record);
    const entries = Object.entries(source);
    for (const [key, child] of entries) {
      if (tooLong(key)) return { ok: false, reason: longReason };
      // Set now, in the order of the source; the popped entry fills it.
      record[key] = null;
      stack.push([child, record, key, depth + 1]);
    }
  }
  let compare = -1;
  if (limits.unique) {
    const found = compareWork(containers);
    if (found.duplicate || limits.opaque) {
      if (found.work > MAX_UNIQUE_WORK) return { ok: false, reason: "too much to compare for uniqueItems (long lists with large entries)" };
      compare = found.work;
    }
  }
  return { ok: true, value: out.value, nodes, compare };
}

/** Whether a list holds two equal JSON values (key order ignored), and what comparing every pair costs. `containers` in the order
 *  found, so backwards every child comes before its parent: each node is numbered from the numbers of its children, which keeps
 *  this linear at any depth. */
function compareWork(containers: readonly object[]): { duplicate: boolean; work: number } {
  const numbers = new Map<string, number>();
  const known = new Map<object, { ref: string; size: number }>();
  let duplicate = false;
  let work = 0;
  for (let i = containers.length - 1; i >= 0; i--) {
    const node = containers[i] as Record<string, unknown> | unknown[];
    let size = 1;
    const ref = (child: unknown): string => {
      if (child !== null && typeof child === "object") {
        const done = known.get(child) as { ref: string; size: number };
        size += done.size;
        return done.ref;
      }
      size += typeof child === "string" ? 1 + (child.length >> 6) : 1;
      return typeof child === "string" ? JSON.stringify(child) : `${typeof child}:${String(child)}`;
    };
    let text: string;
    if (Array.isArray(node)) {
      const refs = node.map(ref);
      if (!duplicate && new Set(refs).size < refs.length) duplicate = true;
      if (node.length > 1) work += node.length * size;
      text = `[${refs.join(",")}]`;
    } else {
      text = `{${Object.keys(node)
        .sort()
        .map((key) => `${JSON.stringify(key)}:${ref(node[key])}`)
        .join(",")}}`;
    }
    let number = numbers.get(text);
    if (number === undefined) numbers.set(text, (number = numbers.size));
    known.set(node, { ref: `#${number}`, size });
  }
  return { duplicate, work };
}

/** Whether the clock moves forward at all: without that the probe measures nothing. */
function advances(now: () => number): boolean {
  const start = now();
  for (let i = 0; i < MAX_CLOCK_CALLS; i++) {
    const time = now();
    if (time !== start) return time > start;
  }
  return false;
}

/** The first pattern the timed probe refuses; with a clock that does not work, the first one. */
function findSlowPattern(sources: readonly string[], clock: () => number, maxLineChars: number): string | null {
  const first = sources[0];
  if (first === undefined) return null;
  if (!advances(clock)) return first;
  let last = -Infinity;
  let broken = false;
  const now = (): number => {
    const time = clock();
    broken ||= !(time >= last);
    last = time;
    return time;
  };
  const start = now();
  for (const regex of sources) {
    if (now() - start > MAX_PROBE_MS) return regex;
    if (!probeGrowth({ regex, flags: "u" }, { now, maxLineChars }).ok || broken) return regex;
  }
  return null;
}

/** All `pattern`s and `patternProperties` keys, and the first one the guard refuses, in document order. Iterative: the depth is
 *  the writer's. */
function findPatterns(root: unknown): { sources: string[]; unsafe: string | null } {
  const sources = new Set<string>();
  const found = (unsafe: string | null) => ({ sources: [...sources], unsafe });
  const stack: [string, unknown][] = [["", root]];
  for (let entry = stack.pop(); entry !== undefined; entry = stack.pop()) {
    const [key, node] = entry;
    const patterns: string[] = [];
    if (key === "pattern") {
      if (typeof node === "string") patterns.push(node);
      // `new RegExp(["(a+)+"])` is the text of the array, and a `$ref` can reach a place the meta-schema never looks at.
      else if (Array.isArray(node)) {
        try {
          patterns.push(String(node));
        } catch {
          return found(key);
        }
      }
    }
    if (key === "patternProperties" && isRecord(node)) patterns.push(...Object.keys(node));
    for (const p of patterns) {
      if (!sources.has(p) && (p.length > MAX_PATTERN_CHARS || !assessRegexRisk(p).ok)) return found(p);
      sources.add(p);
    }
    if (node === null || typeof node !== "object") continue;
    const children: [string, unknown][] = Array.isArray(node)
      ? node.map((item): [string, unknown] => ["", item])
      : Object.entries(node);
    for (const child of children.reverse()) stack.push(child);
  }
  return found(null);
}

/** Keywords whose value maps a name to a schema. */
const MAP_KEYWORDS = new Set(["properties", "patternProperties", "definitions", "$defs", "dependencies", "dependentSchemas"]);

const ONE_SCHEMA = ["additionalItems", "additionalProperties", "contains", "not", "if", "then", "else", "propertyNames"];
const SCHEMA_LIST = ["allOf", "anyOf", "oneOf"];
const SCHEMA_MAP = ["properties", "patternProperties", "definitions"];

/** `enum`, `type` and `required` (also under `dependencies`) must not name an entry twice. Only places that hold a schema. */
function hasDuplicateEntries(root: unknown): boolean {
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!isRecord(node)) continue;
    if (repeats(node["enum"]) || repeats(node["type"]) || repeats(node["required"])) return true;
    for (const k of ONE_SCHEMA) stack.push(node[k]);
    for (const k of [...SCHEMA_LIST, "items"]) {
      const v = node[k];
      if (Array.isArray(v)) for (const item of v) stack.push(item);
      else stack.push(v);
    }
    for (const k of SCHEMA_MAP) {
      const v = node[k];
      if (isRecord(v)) for (const item of Object.values(v)) stack.push(item);
    }
    const dependencies = node["dependencies"];
    if (isRecord(dependencies)) {
      for (const v of Object.values(dependencies)) {
        if (repeats(v)) return true;
        stack.push(v);
      }
    }
  }
  return false;
}

function repeats(list: unknown): boolean {
  if (!Array.isArray(list)) return false;
  const seen = new Set<string>();
  for (const item of list) seen.add(identity(item));
  return seen.size < list.length;
}

/** Equal text for equal JSON values, whatever the key order. */
function identity(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (typeof v === "number" && !Number.isFinite(v)) return `\u0000${v}`;
    return isRecord(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v;
  });
}

function stripHash(loc: string): string {
  return loc.startsWith("#") ? loc.slice(1) : loc;
}

/** Keywords whose error only wraps a more specific child error. `not`/`anyOf`/`oneOf`/`contains` can be the only signal and stay. */
const WRAPPER_KEYWORDS = new Set([
  "properties",
  "additionalProperties",
  "patternProperties",
  "items",
  "additionalItems",
  "prefixItems",
  "allOf",
  "$ref",
]);

/** Drop wrapper errors, a `false`-schema error beside a real one at the same place, and repeats. Linear in the number of errors. */
function reduceErrors(errors: SchemaEngineError[]): SchemaEngineError[] {
  const meaningful = errors.filter((e) => !WRAPPER_KEYWORDS.has(e.keyword));
  const explained = new Set(meaningful.filter((e) => e.keyword !== "false").map((e) => e.instanceLocation));
  const seen = new Set<string>();
  const out: SchemaEngineError[] = [];
  for (const e of meaningful) {
    if (e.keyword === "false" && explained.has(e.instanceLocation)) continue;
    const key = `${stripHash(e.instanceLocation)}\u0000${e.error}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(e);
  }
  return out;
}

/** `/a~1b/2` to `["a/b", 2]`. The value decides whether a numeric segment is an array index. */
function pointerToJsonPath(pointer: string, rootValue: JsonValue): JsonPath {
  if (pointer === "") return [];
  const result: JsonPath = [];
  let cur: unknown = rootValue;
  for (const raw of pointer.split("/").slice(1)) {
    const seg = decodeSegment(raw);
    if (Array.isArray(cur)) {
      const index = Number.parseInt(seg, 10);
      result.push(index);
      cur = cur[index];
    } else {
      result.push(seg);
      cur = isRecord(cur) ? cur[seg] : cur;
    }
  }
  return result;
}

function decodeSegment(seg: string): string {
  let text = seg;
  try {
    text = decodeURIComponent(seg);
  } catch {
    // Not from `encodeURI`: keep it as written.
  }
  return text.replace(/~1/g, "/").replace(/~0/g, "~");
}
