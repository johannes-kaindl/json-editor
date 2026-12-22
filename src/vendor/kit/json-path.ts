// vendored from code-kit@0.131.0, src/ts/pure/json-path.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Origin: obsidian-plugins json-editor `core/path.ts`, `core/paths.ts`, `core/search.ts` (Welle 48, D27). Paths into a JSON value:
// text to path and back, all paths of a value, and a search over keys and primitive values. Path strings are built from the parent's
// string, not from the root for every node, so that deep documents stay affordable.
import type { JsonValue } from "./json-value";

export type JsonPath = (string | number)[];

const IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

function append(prefix: string, seg: string | number): string {
  if (typeof seg === "number") return `${prefix}[${seg}]`;
  if (IDENTIFIER_RE.test(seg)) return prefix === "" ? seg : `${prefix}.${seg}`;
  return `${prefix}["${seg.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"]`;
}

/** The text of a built prefix: the value itself is `root`, so a top-level key of that name is quoted. */
function show(built: string, depth: number): string {
  if (depth === 0) return "root";
  return built === "root" ? '["root"]' : built;
}

/** `a.b[0]["odd key"]`; the empty path is `root`. */
export function pathToString(path: JsonPath): string {
  return show(path.reduce<string>(append, ""), path.length);
}

/** The inverse of `pathToString`. Also takes hand-typed text: an unclosed `[` is plain text. Linear. */
export function parsePathStr(pathStr: string): JsonPath {
  if (pathStr === "root") return [];
  const segments: JsonPath = [];
  let i = 0;
  let buf = "";
  let nextClose = -2;
  const flush = (): void => {
    if (buf.length > 0) {
      segments.push(buf);
      buf = "";
    }
  };
  while (i < pathStr.length) {
    const c = pathStr.charAt(i);
    if (c === ".") {
      flush();
      i++;
    } else if (c === "[") {
      flush();
      // Quoted key `["..."]`: scan for the closing `"]`; `\"` and `\\` are escapes. A bare `]` inside the key is part of it.
      if (pathStr[i + 1] === '"') {
        let j = i + 2;
        let raw = "";
        while (j < pathStr.length) {
          const next = pathStr[j + 1];
          if (pathStr[j] === "\\" && (next === '"' || next === "\\")) {
            raw += next;
            j += 2;
          } else if (pathStr[j] === '"' && next === "]") {
            break;
          } else {
            raw += pathStr.charAt(j);
            j++;
          }
        }
        segments.push(raw);
        i = j + 2;
      } else {
        // Cached: without it every unclosed `[` searched the whole rest again (quadratic on `[[[[`). -1 stays -1.
        if (nextClose !== -1 && nextClose < i) nextClose = pathStr.indexOf("]", i);
        if (nextClose === -1) {
          buf += c;
          i++;
        } else {
          segments.push(Number.parseInt(pathStr.slice(i + 1, nextClose), 10));
          i = nextClose + 1;
        }
      }
    } else {
      buf += c;
      i++;
    }
  }
  flush();
  return segments;
}

function childrenOf(v: JsonValue[] | { [k: string]: JsonValue }): [string | number, JsonValue][] {
  return Array.isArray(v) ? v.map((child, i) => [i, child]) : Object.entries(v);
}

/** Default bound of `collectPaths`: more paths than a picker can show, and building all of them would stall the UI. */
export const PATH_COLLECT_LIMIT = 5000;

/** Every addressable path in `value` as a string, in document order. `truncated` says that the limit cut the list short;
 *  callers must show that instead of presenting the list as complete. */
export function collectPaths(value: JsonValue, limit: number = PATH_COLLECT_LIMIT): { paths: string[]; truncated: boolean } {
  const paths: string[] = [];
  let truncated = false;
  const walk = (v: JsonValue, built: string, depth: number): void => {
    if (v === null || typeof v !== "object") return;
    for (const [segment, child] of childrenOf(v)) {
      if (truncated) return;
      if (paths.length >= limit) {
        truncated = true;
        return;
      }
      const next = append(built, segment);
      paths.push(show(next, depth + 1));
      walk(child, next, depth + 1);
    }
  };
  walk(value, "", 0);
  return { paths, truncated };
}

export interface JsonSearchOptions {
  matchKeys?: boolean;
  matchValues?: boolean;
}

export interface JsonSearchResult {
  /** Paths whose key or value matched. */
  matches: Set<string>;
  /** Paths of all ancestors of a match (to unfold them). */
  onPath: Set<string>;
  counts: { keys: number; values: number };
}

/** Case-insensitive substring search over object keys and primitive values (`null` as the text `null`). A blank query matches nothing. */
export function findMatches(value: JsonValue, query: string, opts: JsonSearchOptions = {}): JsonSearchResult {
  const result: JsonSearchResult = { matches: new Set(), onPath: new Set(), counts: { keys: 0, values: 0 } };
  if (query.trim() === "") return result;

  const needle = query.toLowerCase();
  const matchKeys = opts.matchKeys ?? true;
  const matchValues = opts.matchValues ?? true;
  const ancestors: string[] = [];
  let marked = 0;
  // Only the ancestors not yet marked: marking the whole chain for every match is cubic on deep documents.
  const markAncestors = (): void => {
    for (const ancestor of ancestors.slice(marked)) result.onPath.add(ancestor);
    marked = ancestors.length;
  };

  const walk = (v: JsonValue, built: string, depth: number): void => {
    if (v !== null && typeof v === "object") {
      const isList = Array.isArray(v);
      ancestors.push(show(built, depth));
      for (const [segment, child] of childrenOf(v)) {
        const next = append(built, segment);
        if (!isList && matchKeys && String(segment).toLowerCase().includes(needle)) {
          result.matches.add(show(next, depth + 1));
          result.counts.keys++;
          markAncestors();
        }
        walk(child, next, depth + 1);
      }
      ancestors.pop();
      marked = Math.min(marked, ancestors.length);
      return;
    }
    if (matchValues && String(v).toLowerCase().includes(needle)) {
      result.matches.add(show(built, depth));
      result.counts.values++;
      markAncestors();
    }
  };

  walk(value, "", 0);
  return result;
}
