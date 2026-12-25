// vendored from code-kit@0.148.1, src/ts/pure/regex-probe.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Origin: obsidian-plugins `obsidian-kit/src/apps/transmute/core/regex/probe.ts`, moved for the second user (the pseudonymizer). The rule parameter is the
// structural minimum `RegexRule`. Since Welle 47 it probes the start and end of many lines instead of the start of the longest one only. `probeGrowth`
// (Welle 48) is `tooSlow` and `classSamples` of the pattern file of the pseudonymizer (`apps/pseudonymizer/core/patterns`); one difference: its lines grew
// 64, 128, … 3999 (doubling, one match of a high degree hung for minutes), here from 16 in steps of 2 up to 64, then 1.25.
import { effectiveFlags, isMultilinePattern, type RegexRule } from "./regex-compile";
import { runRule } from "./regex-execute";

/**
 * Most text characters of one excerpt (a character that does not fit is appended to it).
 *
 * Small enough that the probe itself is not the bomb: the search space of a nested quantifier grows exponentially with the input, at 20 characters that
 * is about a million steps (milliseconds), at 40 it would be trillions.
 */
export const PROBE_CHARS = 20;

/** Most excerpts that are probed: a head and a tail per line, so the 100 longest lines that differ. */
export const PROBE_MAX_SAMPLES = 200;

/** Length of the first round and growth per round. An exponential pattern is caught in a short round, before a long excerpt makes the probe itself hang. */
const FIRST_CHARS = 4;
const STEP_CHARS = 2;

/** Budget of the whole probe, as a multiple of `budgetMs`, when the caller names none. */
const TOTAL_FACTOR = 10;

/** Most matches of one long line that are collected. */
const PROBE_MAX_HITS = 1000;

/** Appended to every excerpt, so that the match has to fail and backtrack: a pattern that succeeds at once shows nothing. */
const MISMATCH = "\u0000";

/** `budgetMs` is the limit of ONE excerpt, `totalBudgetMs` (default ten times that) the limit of the whole probe. Either one torn is a refusal. */
export type ProbeOptions = { now: () => number; budgetMs: number; totalBudgetMs?: number };

export type ProbeResult =
  | { ok: true }
  | { ok: false; ms: number; sampleChars: number; longestLine: number };

type Source = { text: string; tail: boolean };

/** One run the probe wants timed: one `exec` of the pattern on `input`, or with `all` every match of the line (as `runRule` does). */
export type ProbeStep = { input: string; all: boolean };

/** The course of a probe: it yields what to run, is given the milliseconds the run took and returns the verdict. Who runs it (this thread, a worker)
 *  is the business of the caller, so that the lines and budgets exist once. */
export type ProbeSteps = Generator<ProbeStep, ProbeResult, number>;

/** Head and tail of the lines, longest first and without repeats. A multiline pattern runs over the whole text, so its head and tail come first then. */
function sourcesOf(lines: readonly string[], whole: string | null): Source[] {
  const seen = new Set<string>();
  const out: Source[] = [];
  const add = (text: string, tail: boolean): void => {
    const part = tail ? text.slice(-PROBE_CHARS) : text.slice(0, PROBE_CHARS);
    const key = `${tail ? "t" : "h"}${part}`;
    if (part === "" || seen.has(key) || out.length >= PROBE_MAX_SAMPLES) return;
    seen.add(key);
    out.push({ text: part, tail });
  };
  if (whole !== null) {
    add(whole, false);
    add(whole, true);
  }
  for (const line of [...lines].sort((a, b) => b.length - a.length)) {
    if (out.length >= PROBE_MAX_SAMPLES) break;
    add(line, false);
    add(line, true);
  }
  return out;
}

/**
 * Canary run before a risky pattern the user has released.
 *
 * On the calling thread a running match can NOT be cancelled, and the time budget of `runRule` only takes effect between lines. The real protection
 * against a match that does not return is a worker with a time limit (`web/regex-worker` `matchInWorker`); this probe is for callers that match on
 * the main thread. One match
 * that runs away on ONE line never returns and freezes the window (seen for real).
 *
 * So it is measured first: the same pattern runs on short excerpts, the start and the end of many lines, each with a character appended that does not
 * fit. The rounds go from short to long excerpts and stop at the first one over the budget. The effort grows exponentially with the length, so a probe
 * that is already slow here is practically endless on the full line. The reverse does not hold: a pattern that passes can still run away, on much longer
 * lines (bound those with `maxLineChars` of `runRule`), in the middle of a long line or on a line beyond the cap. A slowly growing exponential stays under
 * the budget at 20 characters and passes too (`^(a{1,2})+$`; the risk rules of `user-regex` refuse it). The probe is a brake, not a guarantee.
 */
export function probeRisky(rule: RegexRule, text: string, opts: ProbeOptions): ProbeResult {
  return drive(rule, riskySteps(rule, text, opts.budgetMs, opts.totalBudgetMs), opts.now);
}

/** Runs the steps on this thread. */
function drive(rule: RegexRule, steps: ProbeSteps, now: () => number): ProbeResult {
  let next = steps.next();
  if (next.done) return next.value;
  const re = new RegExp(rule.regex, effectiveFlags(rule.flags));
  while (!next.done) {
    const { input, all } = next.value;
    const before = now();
    if (all) {
      runRule(input, re, "$&", input.includes("\n"), { budgetMs: Infinity, now, maxHits: PROBE_MAX_HITS });
    } else {
      re.lastIndex = 0;
      re.exec(input);
    }
    next = steps.next(now() - before);
  }
  return next.value;
}

/** Whether the pattern compiles. Broken syntax is no runtime risk; `evaluate` answers that. */
function compiles(rule: RegexRule): boolean {
  try {
    new RegExp(rule.regex, effectiveFlags(rule.flags));
    return true;
  } catch {
    return false;
  }
}

function* riskySteps(rule: RegexRule, text: string, budgetMs: number, givenTotalMs?: number): ProbeSteps {
  if (!compiles(rule)) return { ok: true };

  const lines = text.split("\n");
  let longestLine = 0;
  for (const line of lines) longestLine = Math.max(longestLine, line.length);

  const sources = sourcesOf(lines, isMultilinePattern(rule) ? text : null);
  const totalBudgetMs = givenTotalMs ?? budgetMs * TOTAL_FACTOR;
  const probed = new Set<string>();
  let total = 0;
  for (let round = FIRST_CHARS; ; round += STEP_CHARS) {
    const chars = Math.min(round, PROBE_CHARS);
    for (const source of sources) {
      const part = source.tail ? source.text.slice(-chars) : source.text.slice(0, chars);
      // The same text gives the same effort: once is enough.
      if (probed.has(part)) continue;
      probed.add(part);
      // One exec is enough: the expensive part is the first failing match attempt.
      const ms = yield* fastest({ input: part + MISMATCH, all: false }, (took) => took >= budgetMs);
      total += ms;
      if (ms >= budgetMs) return { ok: false, ms, sampleChars: part.length, longestLine };
      if (total >= totalBudgetMs) return { ok: false, ms: total, sampleChars: part.length, longestLine };
    }
    if (chars === PROBE_CHARS) return { ok: true };
  }
}

/** The time of one run. A run over the budget is repeated twice and the fastest counts: a loaded machine makes single runs slow, a
 *  slow pattern is slow every time. */
function* fastest(step: ProbeStep, over: (ms: number) => boolean): Generator<ProbeStep, number, number> {
  let best = Infinity;
  for (let attempt = 0; attempt < 3; attempt++) {
    const took = yield step;
    best = Math.min(best, took);
    if (!over(took)) break;
  }
  return best;
}

/** Characters a pattern class can be asked about: printable ASCII and a few from elsewhere. */
const CLASS_PROBES = [..."aA1 ", ...Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)), ..."\täÄéΩя中€\u00a0"];

/** For every class, short class and hex spelling of the pattern one character it matches, so that the lines also reach a class without a literal
 *  character (`[\x41-\x5a]`, `[^a-z]`). Eight at most. */
function classSamples(rule: RegexRule): string[] {
  const atoms = rule.regex.match(/\[(?:\\[\s\S]|[^\]\\])*\]|\\(?:x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|u\{[0-9a-fA-F]+\}|[pP]\{[^}]*\}|[wWdDsS])/g) ?? [];
  const out: string[] = [];
  for (const atom of new Set(atoms)) {
    let one: RegExp;
    try {
      one = new RegExp(`^(?:${atom})$`, rule.flags);
    } catch {
      continue;
    }
    const hit = CLASS_PROBES.find((c) => one.test(c));
    if (hit !== undefined && !out.includes(hit)) out.push(hit);
  }
  return out.slice(0, 8);
}

const PLAIN = String.raw`[^\\^$.*+?()[\]{}|]`;
/** One fixed character: itself, or an escape that stands for one (`\[`, `\_`, `\t`, `\x4b`, `\u004b`; `\u{4b}` only under `u` or `v`, elsewhere it repeats a `u`). */
const literalOf = (unicode: boolean): string =>
  String.raw`(?:${PLAIN}|\\(?:[^\p{L}\p{N}\s]|[tnrfv]|x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}${unicode ? String.raw`|u\{[0-9a-fA-F]+\}` : ""}))`;
const GROUP = String.raw`\((?:\?(?:[ims]*(?:-[ims]+)?):|\?<[\p{L}_$][^>]*>)?`;
const atomsOf = (unicode: boolean) => ({
  anchor: /\^|\\[bB]/uy,
  /** Outside a quantifier a `{`, `}` or `]` is a character of its own (without `u`). */
  literal: new RegExp(`${literalOf(unicode)}|[\\]{}]`, "uy"),
  /** A group of nothing but literal branches; group 1 is the first one. */
  words: new RegExp(String.raw`${GROUP}(${literalOf(unicode)}*)(?:\|${literalOf(unicode)}*)*\)`, "uy"),
  /** A class or an escape: some character, not a fixed one. */
  some: /\[(?:\\[\s\S]|[^\]\\])*\]|\\(?:[pP]\{[^}]*\}|u\{[^}]*\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[\s\S])|\./uy,
  open: new RegExp(String.raw`${GROUP}(?!\?)`, "uy"),
  quantifier: /(?:[*?]|\+|\{(\d+)(?:,\d*)?\})\??/uy,
});
const CONTROLS: Readonly<Record<string, string>> = { t: "\t", n: "\n", r: "\r", f: "\f", v: "\v" };
const unescaped = (text: string): string =>
  text.replace(/\\(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|u\{([0-9a-fA-F]+)\}|([\s\S]))/gu, (_m, x?: string, u?: string, braced?: string, one: string = "") => {
    const hex = x ?? u ?? braced;
    return hex === undefined ? (CONTROLS[one] ?? one) : String.fromCodePoint(parseInt(hex, 16));
  });

/** For every `(` of the pattern the place of its `)`. */
function closings(source: string): Map<number, number> {
  const out = new Map<number, number>();
  const open: number[] = [];
  for (const m of source.matchAll(/\\[\s\S]|\[(?:\\[\s\S]|[^\]\\])*\]|[()]/g)) {
    if (m[0] === "(") open.push(m.index);
    else if (m[0] === ")") out.set(open.pop() ?? -1, m.index);
  }
  return out;
}

/** The fixed texts a match of the pattern can begin with (`KD:…`, `\\[…`, the first word of `(?:Ticket|Fall)…`): one for every place where the pattern may go on differently, a
 *  repeated or optional character, an alternative, a group. `Betrag *:? *=` has `Betrag` and `Betrag=`: behind the longer one alone, a whole match, the expensive part is never
 *  reached. It ends at the first class behind fixed text; empty when the pattern begins with a class, a lookaround or an alternative without a text. Only the first branch of
 *  an alternation is read. A beginning longer than `longest` is left out.
 *  Limit: fixed text behind a class (`\d+ KD:…`, `\|\s*KD…`) is not put in front, so the part behind it is not reached. */
function fixedBeginnings(rule: RegexRule, longest: number): string[] {
  const source = rule.regex;
  const atoms = atomsOf(/[uv]/.test(rule.flags));
  let ends: Map<number, number> | undefined;
  let at = 0;
  let out = "";
  let ways = 1;
  const found: string[] = [];
  const take = (re: RegExp): RegExpExecArray | null => {
    re.lastIndex = at;
    const m = re.exec(source);
    if (m !== null) at = re.lastIndex;
    return m;
  };
  /** How often the atom just read has to occur. */
  const least = (): number => {
    const quantifier = take(atoms.quantifier);
    return quantifier === null || quantifier[0].startsWith("+") ? 1 : Number(quantifier[1] ?? 0);
  };
  while (at < source.length) {
    if (take(atoms.anchor) !== null) continue;
    const single = take(atoms.literal)?.[0];
    const words = single === undefined ? take(atoms.words) : null;
    const text = single ?? words?.[1];
    if (words !== null || (single !== undefined && /[*+?{]/.test(source.charAt(at)))) found.push(out);
    if (text === undefined && take(atoms.some) === null) {
      const from = at;
      found.push(out);
      if (take(atoms.open) === null) break;
      const inside = at;
      ends ??= closings(source);
      at = (ends.get(from) ?? source.length) + 1;
      if (least() > 0) at = inside;
      else if (out !== "") break; // like a class: the expensive part may be this group
      continue; // an optional group in front of all text is passed over whole
    }
    const times = least();
    if (text === undefined) {
      if (times > 0 || out !== "") break;
    } else if (times > 0) {
      const plain = unescaped(text);
      if (plain === "") continue;
      // `(?:s|ſ){21}` under `i` reads every `s` in two ways: put in front whole, the first line would already cost all 2^21 of them.
      const branches = (words?.[0] ?? "").replace(/\\[\s\S]/g, "").split("|").length;
      if (branches > 1) ways *= branches ** times;
      if (ways > MOST_WAYS) return beginnings(found);
      if (out.length + plain.length * times > longest) return beginnings(found);
      out += plain.repeat(times);
    }
  }
  return beginnings([...found, out]);
}
/** Without repeats and the empty one; of many the first ones and the last. */
function beginnings(found: readonly string[]): string[] {
  const all = [...new Set(found)].filter((text) => text !== "");
  return all.length > MOST_BEGINNINGS ? [...all.slice(0, MOST_BEGINNINGS - 1), ...all.slice(-1)] : all;
}
const MOST_BEGINNINGS = 5;
/** The alternatives a beginning may hold, multiplied. */
const MOST_WAYS = 256;
/** A longer beginning is not put in front: every short line behind it would cost a run over all of it, and a fast pattern (`={1500}[a-z]*$`) would use up the budget. */
const LONGEST_BEGINNING = 256;

/** Lines every pattern is tried on. */
const HOSTILE = ["a", "1", " ", "a ", "1 ", "a1", "a.", "1-", "a-", "a@", "a@a.", "A1 "];

/** Length of the first long line and the growth from one length to the next. A single match cannot be stopped, so a step may only cost a few times the one
 *  before: up to `ADDITIVE_UP_TO` two characters at a time (an exponential match grows at most four-fold), from there on by a factor (a search of the
 *  eighth degree grows about six-fold per step, and an exponential pattern has torn the budget long before). */
const FIRST_LINE = 16;
const ADDITIVE_UP_TO = 64;
const LINE_STEP = 2;
const LINE_GROWTH = 1.25;

export interface GrowthOptions {
  now: () => number;
  /** Longest the run over ONE line may take; the first pass (`probeRisky`) gets half of it per excerpt. Default 100. */
  sampleBudgetMs?: number;
  /** Longest all long lines together may take. Default 1000. */
  patternBudgetMs?: number;
  /** The longest line the caller will run the pattern on (its `maxLineChars`); the lines of the probe stay below it. Default 4000. */
  maxLineChars?: number;
  /** Ordinary text of the caller, probed with `probeRisky` beside the hostile lines. */
  corpus?: string;
}

/**
 * Probe for a pattern nobody vouches for (a JSON file, a model), when it is loaded: long lines that do not match, in growing length, built from the
 * characters and classes of the pattern itself and from its fixed beginning. It stops at the first length that is too slow, so it also finds the
 * polynomial patterns that pass `probeRisky` on 20 characters (`(a+)(a+)(a+)(a+)x`, `[\x41-\x5a]+-?[\x41-\x5a]+!`). A brake, not a guarantee: a text the
 * lines do not resemble can still be slow (`maxLineChars`, a worker with a time limit).
 */
export function probeGrowth(rule: RegexRule, opts: GrowthOptions): ProbeResult {
  return drive(rule, growthSteps(rule, opts), opts.now);
}

/** The course of `probeGrowth` for a caller that times the runs elsewhere (`web/regex-probe-worker`). */
export function* growthSteps(rule: RegexRule, opts: Omit<GrowthOptions, "now">): ProbeSteps {
  const sampleBudgetMs = opts.sampleBudgetMs ?? 100;
  const patternBudgetMs = opts.patternBudgetMs ?? 1000;
  const longest = (opts.maxLineChars ?? 4000) - 1;
  if (!compiles(rule)) return { ok: true };

  const short = yield* riskySteps(rule, `${opts.corpus ?? ""}\n${HOSTILE.map((s) => s.repeat(40)).join("\n")}`, sampleBudgetMs / 2);
  if (!short.ok) return short;

  const own = [...new Set(rule.regex.replace(/\\./g, "").replace(/[^\p{L}\p{N}@._\-/: ]/gu, ""))].slice(0, 8);
  const classes = classSamples(rule);
  const samples = [...new Set([...HOSTILE, ...own, own.join(""), ...classes, classes.join("")])].filter((s) => s !== "");
  // The fixed beginning is put in front, otherwise no line reaches the expensive part behind it.
  // The letters it begins with, as they stand, are one of them whatever follows (the only one up to 0.145.0).
  const plain = /^(?:\\b|\^)?([\p{L}\p{N}@_\-/: ]+)/u.exec(rule.regex)?.[1] ?? "";
  const heads = [...new Set(["", plain.length < longest ? plain : "", ...fixedBeginnings(rule, Math.min(longest - 1, LONGEST_BEGINNING))])];
  // Behind the letters it begins with, an odd number of them, the lines of 0.145.0 were filled with an odd number of characters. Only some patterns are slow there (`KD:(?:\d\d)*…\D$`),
  // so both are tried, `less` by one.
  const lines = samples.flatMap((sample) => heads.flatMap((head) => (head === plain && plain.length % 2 === 1 ? [0, 1] : [0]).map((less) => ({ sample, head, less }))));

  let total = 0;
  const refusedBy = function* (text: string): Generator<ProbeStep, ProbeResult | null, number> {
    const ms = yield* fastest({ input: text + MISMATCH, all: true }, (took) => took > sampleBudgetMs);
    total += ms;
    const torn = ms > sampleBudgetMs ? ms : total > patternBudgetMs ? total : null;
    return torn === null ? null : { ok: false, ms: torn, sampleChars: text.length, longestLine: longest };
  };
  const longer = (length: number): number => (length < ADDITIVE_UP_TO ? length + LINE_STEP : Math.ceil(length * LINE_GROWTH));

  // A beginning grows as well before it stands in front of a line whole: a part that may be empty reads all of it (`.*-?.*-?.*-?.*-?(?:={200}b|x)`), and one run over 200 characters takes
  // longer than ten seconds.
  const longestHead = Math.max(...heads.map((head) => head.length));
  for (let length = FIRST_CHARS, before = 0; before < longestHead; before = length, length = longer(length)) {
    for (const head of heads) {
      if (head.length <= before) continue; // it stood there whole
      const refused = yield* refusedBy(head.slice(0, length));
      if (refused !== null) return refused;
    }
  }

  // Behind a beginning nothing has been tried yet, so those lines start as short as `riskySteps` does; the others went through it.
  const first = Math.min(FIRST_LINE, longest);
  for (let length = heads.length === 1 ? first : Math.min(FIRST_CHARS, longest); ; length = Math.min(longer(length), longest)) {
    for (const { sample, head, less } of lines) {
      if (head === "" && length < first) continue;
      // The part behind the beginning grows in the same steps whatever its length: a jump there is the jump an exponential match may not take.
      const chars = Math.min(length, longest - head.length) - less;
      const refused = yield* refusedBy(head + sample.repeat(Math.ceil(chars / sample.length)).slice(0, chars));
      if (refused !== null) return refused;
    }
    if (length >= longest) return { ok: true };
  }
}
