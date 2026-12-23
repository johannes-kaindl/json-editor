// vendored from code-kit@0.131.1, src/ts/pure/text-repair.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Repair of a broken text document by a model, in windows around the first parser error.
 *
 *  Origin: json-editor `src/core/repair/` (`windowed.ts`, `window.ts`, `prompt.ts`, `client.ts`, `fence.ts`; Welle 48, D30). The parser,
 *  the system prompts and the model call are ports, so the same run serves JSON, YAML frontmatter or Mermaid.
 *
 *  A large file does not go to the model as a whole: it gets the lines around the first parser error and returns only those; the caller's
 *  text is spliced and the WHOLE document is checked with the parser. A window can miss the cause (the parser names the first place where
 *  it cannot go on, not the cause), so there is a ladder: at most {@link REPAIR_MAX_WINDOW_ROUNDS} windows, then the whole document.
 *  The run costs at most `rounds + 1` model calls and parses the document once per round.
 *
 *  **What the parser check does not prove.** A valid result is not a faithful one. A CUT-OFF answer (`truncated`) is never accepted —
 *  not spliced, not taken as the document — because a cut at a line boundary can still parse (the app version accepted it). A complete
 *  answer that deletes is refused too: the first and last non-blank line sent must come back (unless the parser stopped on or next to
 *  them), and at most {@link MAX_LOST_LINES} non-blank lines may be missing (compared trimmed, so a CHANGED line counts as missing).
 *  What stays within that passes, also the deletion of up to {@link MAX_LOST_LINES} entries around the spot of the error: only the
 *  caller's diff preview protects against it, so show the user a diff before writing. */
import { findFenceAt } from "./fences";
import { unwrapAnswer } from "./llm-answer";
import { detectEol, lineWindow, spliceWindow, type TextWindow } from "./text-window";

/** Lines before and after the error line in a window of the first round. */
export const REPAIR_WINDOW_RADIUS = 20;
/** Windows pay off above this many lines; a smaller document goes as a whole. */
export const REPAIR_WINDOW_MIN_LINES = 200;
/** At most this many window calls per run (plus one with the whole document). */
export const REPAIR_MAX_WINDOW_ROUNDS = 3;

/** Non-blank lines of the text sent that an answer may leave out or change. */
const MAX_LOST_LINES = 3;

/** The first error of a text: the message and, if the parser names one, the offset. Never a guessed offset — it would send the wrong
 *  window (`offsetFromMessage` in `json-error-position` answers `null` for a message without a spot). */
export interface RepairFailure {
  message: string;
  offset: number | null;
}

/** The parser of the document kind: `null` for a valid text. It must not throw. */
export type RepairParser = (text: string) => RepairFailure | null;

/** System prompts for the whole document and for an excerpt. Say in the excerpt prompt that it starts and ends in the middle of the
 *  document and that only the given lines come back; the user message is built here (`Document:` / `Excerpt:`). */
export interface RepairPrompts {
  whole: string;
  excerpt: string;
}

export interface RepairMessage {
  role: "system" | "user";
  content: string;
}

/** What goes to the model: the messages and the text the answer budget is measured by ({@link repairMaxTokens}). */
export interface RepairRequest {
  messages: RepairMessage[];
  payload: string;
}

/** The answer of one model call. `truncated`: the answer was cut off (finish reason `length`);
 *  mandatory, so that no adapter forgets to read it. `E` is the caller's own connection error;
 *  it ends the run and comes back unchanged. */
export type RepairReply<E> = { ok: true; content: string; truncated: boolean } | { ok: false; error: E };

export type RepairAsk<E> = (request: RepairRequest) => Promise<RepairReply<E>>;

export type RepairResult<E> =
  | { ok: true; text: string }
  | { ok: false; error: E | { kind: "empty" } | { kind: "invalid"; detail: string; answer: string } };

export interface RepairPorts<E> {
  parse: RepairParser;
  prompts: RepairPrompts;
  ask: RepairAsk<E>;
}

export interface RepairOptions {
  minLines?: number | undefined;
  radius?: number | undefined;
  rounds?: number | undefined;
}

/** Answer budget in tokens: the repaired text is about as long as the broken one; chars/2 is generous, floor 2048, cap 16384. */
export function repairMaxTokens(payload: string): number {
  return Math.min(16384, Math.max(2048, Math.ceil(payload.length / 2) + 512));
}

export function buildRepairMessages(source: string, errorMessage: string, system: string): RepairMessage[] {
  return [
    { role: "system", content: system },
    { role: "user", content: `Parser error: ${errorMessage}\n\nDocument:\n${source}` },
  ];
}

/** `position N` and `line N column M` count in the whole document, which the excerpt does not show. The `(^|[^\s])` in front keeps the
 *  two expressions linear: a run of blanks is scanned from one start only (the app version was quadratic on a long run). */
function withoutPosition(message: string): string {
  return message
    .replace(/(^|[^\s])\s*\(line\s+\d+\s+column\s+\d+\)/gi, "$1")
    .replace(/(^|[^\s])\s+at\s+(?:position\s+\d+|line\s+\d+\s+column\s+\d+)/gi, "$1")
    .trim();
}

export function buildExcerptMessages(win: TextWindow, errorMessage: string, system: string): RepairMessage[] {
  const line = win.line - win.from + 1;
  return [
    { role: "system", content: system },
    {
      role: "user",
      content: [
        `Parser error: ${withoutPosition(errorMessage)}`,
        `The parser stopped at line ${line}, column ${win.col} of the excerpt below (lines ${win.from + 1} to ${win.to + 1} of ${win.total} of the document).`,
        "",
        `Excerpt:\n${win.text}`,
      ].join("\n"),
    },
  ];
}

const THINK_OPEN = "<think>";
const THINK_CLOSE = "</think>";
const MASKED_OPEN = "<\u0000think>";

/** {@link unwrapAnswer}, but a `<think>…</think>` that belongs to the document stays: when the text sent holds the tag, only a leading
 *  block of the answer counts as thinking (removing every pair emptied such values and the result still parsed). */
function unwrapFor(answer: string, sent: string, keepIndent: boolean): string {
  if (!sent.includes(THINK_OPEN)) return unwrapAnswer(answer, { keepIndent });
  let rest = answer;
  const lead = answer.trimStart();
  if (lead.startsWith(THINK_OPEN) && !sent.trimStart().startsWith(THINK_OPEN)) {
    const close = lead.indexOf(THINK_CLOSE);
    if (close >= 0) rest = lead.slice(close + THINK_CLOSE.length);
  }
  return unwrapAnswer(rest.replaceAll(THINK_OPEN, MASKED_OPEN), { keepIndent }).replaceAll(MASKED_OPEN, THINK_OPEN);
}

/** For every non-blank line: does it belong to a string value with real line breaks? That is a run from a line with an odd number
 *  of unescaped quotes to the next such line, with no quote in between (a PEM block). A single odd line opens nothing. */
function inMultilineString(lines: string[]): boolean[] {
  const quotes = lines.map((l) => l.replace(/\\./g, "").split('"').length - 1);
  const marked = lines.map(() => false);
  for (let i = 0; i < lines.length; i++) {
    if ((quotes[i] ?? 0) % 2 === 0) continue;
    let j = i + 1;
    while (j < lines.length && quotes[j] === 0) j++;
    if ((quotes[j] ?? 0) % 2 === 0) continue;
    marked.fill(true, i, j + 1);
    i = j;
  }
  return marked;
}

/** The pieces of a line between escaped line breaks (the two characters `\n` or `\r`), trimmed, blank ones left out. */
function escapedSegments(line: string): string[] {
  return line.split(/(?:\\r)?\\n|\\r/).map((l) => l.trim()).filter((l) => l !== "");
}

/** Whether an answer deletes too much of what was sent (see the module comment). `errorLine` is the 0-based line of `sent` on which the
 *  parser stopped; `null` if it named no spot — then the edges are only required when the answer has fewer lines than were sent.
 *
 *  Repairing a string value with real line breaks joins its lines into `\n` escapes. Only THOSE lines may be found again as pieces
 *  of an answer line; every other line must come back as a line, so a block folded into one string still counts as lost. */
function dropsLines(sent: string, got: string, errorLine: number | null): boolean {
  const all = sent.split("\n").map((l) => l.trim());
  const before = all.filter((l) => l !== "");
  const after = got.split("\n").map((l) => l.trim()).filter((l) => l !== "");
  const first = all.findIndex((l) => l !== "");
  if (first < 0) return false;
  let last = all.length - 1;
  while (all[last] === "") last--;
  const marked = inMultilineString(before);
  if (errorLine !== null || after.length < before.length) {
    const head = before[0] ?? "";
    const tail = before[before.length - 1] ?? "";
    const headBack = after[0] === head || (marked[0] === true && escapedSegments(after[0] ?? "")[0] === head);
    const end = after[after.length - 1] ?? "";
    const tailBack = end === tail || (marked[before.length - 1] === true && escapedSegments(end).pop() === tail);
    if ((errorLine === null || errorLine > first + 1) && !headBack) return true;
    if ((errorLine === null || errorLine < last - 1) && !tailBack) return true;
  }
  const have = new Map<string, number>();
  for (const l of after) have.set(l, (have.get(l) ?? 0) + 1);
  const take = (from: Map<string, number>, l: string): boolean => {
    const n = from.get(l) ?? 0;
    if (n > 0) from.set(l, n - 1);
    return n > 0;
  };
  let lost = 0;
  const joined: string[] = [];
  before.forEach((l, i) => {
    if (take(have, l)) return;
    if (marked[i] === true) joined.push(l);
    else lost++;
  });
  const pieces = new Map<string, number>();
  for (const [line, n] of have) {
    for (const piece of escapedSegments(line)) pieces.set(piece, (pieces.get(piece) ?? 0) + n);
  }
  for (const l of joined) if (!take(pieces, l)) lost++;
  return lost > MAX_LOST_LINES;
}

/** Line end, final line end, leading blank lines and first indentation of `source` back onto a trimmed answer, as far as it parses. */
function restoreLayout(source: string, text: string, parse: RepairParser): string {
  const body = text.replace(/\r\n/g, "\n").replace(/\n/g, detectEol(source));
  const lead = source.slice(0, source.length - source.trimStart().length);
  const tail = source.slice(source.trimEnd().length);
  return [lead + body + tail, body + tail].find((t) => parse(t) === null) ?? text;
}

/** The blank lines in front and the whitespace behind an excerpt are text of the document; unwrapping the answer cut them off. */
function withWindowEdges(sent: string, answer: string): string {
  const lead = /^(?:[ \t]*\n)*/.exec(sent)?.[0] ?? "";
  return lead + answer + sent.slice(sent.trimEnd().length);
}

/** Takes the document out of a whole-document answer and checks it with the parser (only that — {@link repairWindowed} also refuses
 *  answers that delete). `sent` is the text that was sent to the model. */
export function validateRepair(
  answer: string,
  parse: RepairParser,
  sent = "",
): { ok: true; text: string } | { ok: false; error: string } {
  const text = unwrapFor(answer, sent, false);
  if (text === "") return { ok: false, error: "Empty answer" };
  const failure = parse(text);
  return failure === null ? { ok: true, text } : { ok: false, error: failure.message };
}

/**
 * Runs the repair. `source` is the broken text, `errorMessage` the parser's message for it.
 *
 * A window round is progress when the parser, with the answer spliced in, fails LATER than before (or the document parses); then the
 * answer stays. LATER is measured from the end of the text: blanks put in in front of the error are no progress. Otherwise it is dropped and the next window is twice as large. A parser that names no spot leads to the whole document.
 * A connection error ends the run at once; a blank answer ends it as `empty`. The model sees LF only; a whole-document
 * answer gets line end, final line end and leading margin of the source back, as long as it parses.
 */
export async function repairWindowed<E>(
  source: string,
  errorMessage: string,
  { parse, prompts, ask }: RepairPorts<E>,
  options: RepairOptions = {},
): Promise<RepairResult<E>> {
  const minLines = options.minLines ?? REPAIR_WINDOW_MIN_LINES;
  const baseRadius = options.radius ?? REPAIR_WINDOW_RADIUS;
  const rounds = options.rounds ?? REPAIR_MAX_WINDOW_ROUNDS;

  const whole = async (doc: string, message: string): Promise<RepairResult<E>> => {
    const sent = doc.replace(/\r\n/g, "\n");
    const reply = await ask({ messages: buildRepairMessages(sent, message, prompts.whole), payload: sent });
    if (!reply.ok) return reply;
    if (reply.content.trim() === "") return { ok: false, error: { kind: "empty" } };
    const invalid = (detail: string): RepairResult<E> => ({ ok: false, error: { kind: "invalid", detail, answer: reply.content } });
    if (reply.truncated) return invalid("Truncated answer");
    const checked = validateRepair(reply.content, parse, sent);
    if (!checked.ok) return invalid(checked.error);
    const at = parse(sent)?.offset ?? null;
    const errorLine = at === null ? null : sent.slice(0, at).split("\n").length - 1;
    if (dropsLines(sent, checked.text, errorLine)) return invalid("Answer drops lines");
    return { ok: true, text: restoreLayout(doc, checked.text, parse) };
  };

  let working = source;
  let message = errorMessage;
  let offset = parse(working)?.offset ?? null;
  if (offset === null) return whole(source, errorMessage);
  if (lineWindow(working, offset, baseRadius).total <= minLines) return whole(source, errorMessage);

  let radius = baseRadius;
  for (let round = 0; round < rounds; round++) {
    const win = lineWindow(working, offset, radius);
    // A window that covers everything saves nothing.
    if (win.from === 0 && win.to === win.total - 1) break;
    const reply = await ask({ messages: buildExcerptMessages(win, message, prompts.excerpt), payload: win.text });
    if (!reply.ok) return reply;
    if (reply.content.trim() === "") return { ok: false, error: { kind: "empty" } };
    const bare = reply.truncated ? "" : unwrapFor(reply.content, win.text, true);
    const excerpt = bare === "" ? "" : withWindowEdges(win.text, bare);
    if (excerpt === "" || dropsLines(win.text, excerpt, win.line - win.from)) {
      radius *= 2;
      continue;
    }
    const candidate = spliceWindow(working, win, excerpt);
    const next = parse(candidate);
    if (next === null) return { ok: true, text: candidate };
    // Without a spot the round cannot be judged: whole document.
    if (next.offset === null) break;
    if (candidate.length - next.offset < working.length - offset) {
      working = candidate;
      offset = next.offset;
      message = next.message;
      radius = baseRadius;
    } else {
      radius *= 2;
    }
  }
  return whole(working, message);
}

export interface RepairFence<L extends string = string> {
  lang: L;
  /** Line of the opening fence (0-based). */
  start: number;
  /** Line of the closing fence. */
  end: number;
  content: string;
}

/** The CLOSED code block of one of `langs` that holds `line` (fence lines included), or `null`. A fence behind a list marker
 *  (`- ```json`) is none: its body lacks the list indent and would not fit back onto the lines of the note. */
export function findRepairFence<L extends string>(text: string, line: number, langs: readonly L[]): RepairFence<L> | null {
  const f = findFenceAt(text, line, { maxIndent: 3 });
  if (f === null || !f.closed) return null;
  const lang = langs.find((l) => l === f.lang);
  if (lang === undefined || !/^[ \t]*[`~]/.test(text.split("\n")[f.openLine] ?? "")) return null;
  return { lang, start: f.openLine, end: f.closeLine, content: f.body };
}
