// vendored from code-kit@0.131.0, src/ts/pure/regex-execute.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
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
  /** 0-based line number (0 for a multiline run). */
  line: number;
  /** Absolute offset at which the line starts; a renderer gets the position in the line as `start - lineStart` instead of guessing it. */
  lineStart: number;
  /** Absolute start offset. */
  start: number;
  /** Absolute end offset, exclusive. */
  end: number;
  /** The matched text. */
  matched: string;
  /** The replacement after `$` expansion. */
  replacement: string;
  /** The whole line before. */
  before: string;
  /** The whole line after, with ONLY this hit applied (display; the written text comes from `applyHitsToText` over all selected hits). */
  after: string;
};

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
function expand(replacement: string, match: RegExpExecArray): string {
  return unescapeTemplate(replacement).replace(/\$(\$|&|\d{1,2})/g, (whole, token: string) => {
    if (token === "$") return "$";
    if (token === "&") return match[0];
    const groups = match.length - 1;
    const both = Number(token);
    if (both >= 1 && both <= groups) return match[both] ?? "";
    const first = Number(token[0]);
    if (token.length === 2 && first >= 1 && first <= groups) return `${match[first] ?? ""}${token.slice(1)}`;
    return whole;
  });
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
    const expanded = expand(replacement, match);
    const localStart = match.index;
    const localEnd = match.index + match[0].length;
    hits.push({
      line,
      lineStart: baseOffset,
      start: baseOffset + localStart,
      end: baseOffset + localEnd,
      matched: match[0],
      replacement: expanded,
      before: lineText,
      after: lineText.slice(0, localStart) + expanded + lineText.slice(localEnd),
    });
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
