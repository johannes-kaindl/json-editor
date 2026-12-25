// vendored from code-kit@0.148.1, src/ts/pure/regex-execute.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Origin: obsidian-plugins `obsidian-kit/src/apps/transmute/core/regex/execute.ts` (and `Hit` of `core/types.ts`, here `RegexHit` because `vector-index`
// already has a `Hit`), moved for the second user (the pseudonymizer). The code is the original's, but for the step after an empty match (by code point under
// `u`/`v`) and the options `ignoreTrailingCr` and `maxLineChars`.
//
// Limits a caller has to know: the time budget is checked BETWEEN lines only, and a multiline run has no time budget at all (guard and hit limit carry it).
// One match on a long line can therefore take seconds or never return (`\S+@\S+` on 100 000 characters without a space); `maxLineChars` bounds that.
// A caller checks `tooMany` / `timedOut` (`file-run`: `complete`) FIRST and reads `hits` only after that: the list of an incomplete run is partial or empty,
// and empty does NOT mean "nothing found" (`evaluate` gives `too-many` without a list, `file-run` gives `{ hits: [], complete: false }` for such a file).
// A caller that does not replace anything (every hit becomes a candidate) passes `"$&"` as the replacement and reads `matched`, `start` and `end`, with the
// same check before it.

import { indexAfterEmptyMatch } from "./user-regex";

/** One match in the scanned text. */
export type RegexHit = {
  /** 0-based number of the line the match starts in. */
  line: number;
  /** Absolute offset at which `before` starts (0 for a multiline run); a renderer gets the position in it as `start - lineStart` instead of guessing it. */
  lineStart: number;
  /** Absolute start offset. */
  start: number;
  /** Absolute end offset, exclusive. */
  end: number;
  /** The matched text. */
  matched: string;
  /** The replacement after `$` expansion. */
  replacement: string;
  /** The whole line before; the whole text for a multiline run. */
  before: string;
  /** `before` with ONLY this hit applied (display; the written text comes from `applyHitsToText` over all selected hits). */
  after: string;
};

/** One match found elsewhere (`WorkerMatch` of `web/regex-worker`): offsets in the whole text and what the groups 1, 2, … caught. */
export type FoundMatch = { start: number; end: number; matched: string; groups: readonly (string | undefined)[] };

/** Check `timedOut` and `tooMany` before reading `hits`: with either set the list is partial (possibly empty) and says nothing about the rest of the text. */
export type ExecuteResult = { hits: RegexHit[]; timedOut: boolean; timedOutAtLine: number | null; tooMany: boolean };
export type ExecuteOptions = {
  budgetMs: number;
  now: () => number;
  /** Limit for the WHOLE run. A pattern like `a*` matches the empty string at every position and every hit carries the full line in `before` and `after`;
   *  without a limit that is thousands of hits (and as many DOM rows) on one long line. */
  maxHits: number;
  /** Line by line only: match against each line without its trailing `\r` (CRLF text, where `\w+$` finds nothing otherwise). Offsets are unchanged and the
   *  `\r` stays in the text. Off by default, so that a pattern can look for `\r` itself. No effect on a multiline run. */
  ignoreTrailingCr?: boolean;
  /** Longest text one match may run over (UTF-16 units). A longer line ends the run like a torn time budget (`timedOut`, `timedOutAtLine`), in a multiline
   *  run a longer text does (`timedOutAtLine: 0`, no hits). Off by default. It bounds quadratic
   *  patterns (`\S+@\S+`): use at most a few thousand. A higher degree needs far less (`.*\s*.*=` took 4.7 s on 500 characters), and an exponential
   *  pattern hangs on a short line too. A value that is no number counts as 0. */
  maxLineChars?: number;
};

const TEMPLATE_ESCAPES: Record<string, string> = { n: "\n", t: "\t", "\\": "\\" };

/**
 * Resolves backslash escapes in the replacement TEMPLATE before the group references are inserted. `String.replace` knows `$` tokens only, so a typed
 * `\n` for an empty line arrived as the literal characters. It has to run BEFORE the `$` expansion: otherwise matched text that happens to contain `\n`
 * would be rewritten too, although it is the user's text and no escape of the replacement.
 */
function unescapeTemplate(template: string): string {
  return template.replace(/\\(n|t|\\)/g, (_, c: string) => TEMPLATE_ESCAPES[c] ?? "");
}

/** Expands `$1`..`$99`, `$&` and `$$` in the replacement the way `String.prototype.replace` does: `$10` with one group is group 1 and a `0`, a
 *  number without a group stays as written. */
function expand(replacement: string, matched: string, caught: readonly (string | undefined)[]): string {
  return unescapeTemplate(replacement).replace(/\$(\$|&|\d{1,2})/g, (whole, token: string) => {
    if (token === "$") return "$";
    if (token === "&") return matched;
    const groups = caught.length;
    const both = Number(token);
    if (both >= 1 && both <= groups) return caught[both - 1] ?? "";
    const first = Number(token[0]);
    if (token.length === 2 && first >= 1 && first <= groups) return `${caught[first - 1] ?? ""}${token.slice(1)}`;
    return whole;
  });
}

/** One match and where it stands: the hit with its replacement. `lineText` starts at `lineStart` (0 and the whole text for a multiline run). */
function hitOf(found: FoundMatch, replacement: string, line: number, lineStart: number, lineText: string): RegexHit {
  const expanded = expand(replacement, found.matched, found.groups);
  return {
    line,
    lineStart,
    start: found.start,
    end: found.end,
    matched: found.matched,
    replacement: expanded,
    before: lineText,
    after: lineText.slice(0, found.start - lineStart) + expanded + lineText.slice(found.end - lineStart),
  };
}

function collect(
  segment: string,
  re: RegExp,
  replacement: string,
  baseOffset: number,
  line: number,
  lineText: string,
  room: number,
): { hits: RegexHit[]; full: boolean } {
  const hits: RegexHit[] = [];
  re.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(segment)) !== null) {
    if (hits.length >= room) return { hits, full: true };
    const start = baseOffset + match.index;
    hits.push(hitOf({ start, end: start + match[0].length, matched: match[0], groups: match.slice(1) }, replacement, line, baseOffset, lineText));
    // An empty match would not move lastIndex, so it is pushed on by hand.
    if (match[0].length === 0) re.lastIndex = indexAfterEmptyMatch(segment, re.lastIndex, re);
  }
  return { hits, full: false };
}

/** Runs a compiled regex (with `g`) over `text`, line by line, or over the whole text when `multiline`. The flag `y` is dropped: a sticky regex would
 *  find a match only at the start of a line and report a complete run. The regex of the caller is not changed. */
export function runRule(
  text: string,
  re: RegExp,
  replacement: string,
  multiline: boolean,
  opts: ExecuteOptions,
): ExecuteResult {
  const every = re.sticky ? new RegExp(re.source, re.flags.replace("y", "")) : re;
  const cap = opts.maxLineChars ?? Infinity;
  const maxChars = Number.isNaN(cap) ? 0 : cap;

  if (multiline) {
    if (text.length > maxChars) return { hits: [], timedOut: true, timedOutAtLine: 0, tooMany: false };
    // Full-text path: no time budget possible, guard and limits carry it alone.
    const res = collect(text, every, replacement, 0, 0, text, opts.maxHits);
    // The hits come in order, so the line is counted on from hit to hit.
    let line = 0;
    let lineEnd = text.indexOf("\n");
    for (const hit of res.hits) {
      while (lineEnd !== -1 && lineEnd < hit.start) {
        line++;
        lineEnd = text.indexOf("\n", lineEnd + 1);
      }
      hit.line = line;
    }
    return { hits: res.hits, timedOut: false, timedOutAtLine: null, tooMany: res.full };
  }

  const start = opts.now();
  const lines = text.split("\n");
  const hits: RegexHit[] = [];
  let offset = 0;

  for (let i = 0; i < lines.length; i++) {
    if (opts.now() - start > opts.budgetMs) {
      return { hits, timedOut: true, timedOutAtLine: i, tooMany: false };
    }
    const lineText = lines[i] ?? "";
    const segment = opts.ignoreTrailingCr === true && lineText.endsWith("\r") ? lineText.slice(0, -1) : lineText;
    if (segment.length > maxChars) return { hits, timedOut: true, timedOutAtLine: i, tooMany: false };
    // The remaining allowance travels along: the limit holds for the whole run, not per line.
    const res = collect(segment, every, replacement, offset, i, lineText, opts.maxHits - hits.length);
    hits.push(...res.hits);
    if (res.full) return { hits, timedOut: false, timedOutAtLine: null, tooMany: true };
    offset += lineText.length + 1; // +1 for the \n
  }
  return { hits, timedOut: false, timedOutAtLine: null, tooMany: false };
}

/** The hits `runRule` would give, built from the matches of ONE pattern that ran elsewhere (`matchInWorker`), without running it again. `multiline` as in
 *  `runRule` (the worker ran with `perLine: false`). `null` when a match does not stand in `text` as written: the text is not the one that was searched, and
 *  nothing may be written from such a list. A list is no proof of the opposite: an empty match stands everywhere, and an `a` may be another `a`. A caller whose
 *  text can change while the worker runs compares the two texts. */
export function hitsOfMatches(text: string, matches: readonly FoundMatch[], replacement: string, multiline: boolean): RegexHit[] | null {
  const lines = text.split("\n");
  const starts: number[] = [];
  let offset = 0;
  for (const line of lines) {
    starts.push(offset);
    offset += line.length + 1;
  }
  const hits: RegexHit[] = [];
  for (const found of matches) {
    // the last line that starts at or before the match
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if ((starts[mid] ?? 0) <= found.start) low = mid;
      else high = mid - 1;
    }
    const lineStart = multiline ? 0 : starts[low] ?? 0;
    const lineText = multiline ? text : lines[low] ?? "";
    if (found.start < 0 || found.end > lineStart + lineText.length || text.slice(found.start, found.end) !== found.matched) return null;
    hits.push(hitOf(found, replacement, low, lineStart, lineText));
  }
  return hits;
}
