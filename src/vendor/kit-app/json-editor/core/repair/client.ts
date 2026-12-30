// vendored from obsidian-kit@0.172.0, src/apps/json-editor/core/repair/client.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** The app's part of the repair run: sampling mode, the two system prompts, the parser of the block and the mapping of the connection
 *  result. The run itself (windows, truncation, lost lines) is the kit's (code-kit `text-repair`). Pure: no Obsidian import. */
import { readLlmResult } from "../../../../kit-obsidian/llm-ask";
import { offsetFromMessage, offsetOfLineCol } from "../../../../kit/json-error-position";
import { parseJson } from "../../../../kit/json-document";
import { lostSecrets, type RedactRules, WIDE_REDACT_RULES } from "../../../../kit/redact";
import {
  type RepairFailure,
  type RepairRequest,
  type RepairResult as KitRepairResult,
  repairWindowed,
  validateRepair,
} from "../../../../kit/text-repair";
import { jsonc } from "../jsonc";

/** Modus dieses Plugins in der Sampling-Profile-Tabelle: der Ablauf liefert ein schema-
 *  gebundenes Dokument, kein Gespraech — „structured". Nur EIN Modus, deshalb fest verdrahtet. */
export const MODE = "structured";

export type FenceLang = "json" | "jsonc";

const SYSTEM = [
  "You repair broken JSON.",
  "You receive a document and the error message of a strict JSON parser.",
  "Return the same document with the smallest possible change that makes it parse:",
  "fix syntax only (missing or extra commas, quotes, brackets and braces, unquoted keys, single quotes, trailing commas, stray text).",
  "Never rename keys, reorder entries, change values or add data that is not there.",
  "Answer with the repaired document only — no explanation, no Markdown fence.",
].join(" ");

const SYSTEM_JSONC = `${SYSTEM} The document may contain // and /* */ comments; keep them exactly where they are.`;

const SYSTEM_EXCERPT = [
  "You repair broken JSON.",
  "You receive an excerpt — consecutive lines — of a larger document, and the error message of a strict JSON parser for the whole document.",
  "The excerpt starts and ends in the middle of the document: brackets and braces that are opened or closed outside of it are expected, so do not add or remove one just to balance the excerpt.",
  "Return the same lines with the smallest possible change that fixes the syntax error at the reported spot:",
  "fix syntax only (missing or extra commas, quotes, brackets and braces, unquoted keys, single quotes, trailing commas, stray text).",
  "Never rename keys, reorder entries, change values or add data that is not there, and keep the indentation.",
  "Answer with the repaired lines only — no explanation, no Markdown fence, nothing from outside the excerpt.",
].join(" ");

const SYSTEM_EXCERPT_JSONC = `${SYSTEM_EXCERPT} The excerpt may contain // and /* */ comments; keep them exactly where they are.`;

/** The first error with the parser that rejected the text, `null` for a valid text. The offset is `null` for a strict message without
 *  a position: guessing one would send the wrong window. */
export function firstError(text: string, lang: FenceLang): RepairFailure | null {
  if (lang === "jsonc") {
    const r = jsonc.parse(text);
    return r.ok ? null : { message: r.error, offset: offsetOfLineCol(text, r.line, r.col) };
  }
  const r = parseJson(text);
  return r.ok ? null : { message: r.error, offset: offsetFromMessage(text, r.error) };
}

export type ConnectionError =
  | { kind: "no-endpoint"; detail: string }
  | { kind: "http"; status: number; detail: string }
  | { kind: "network" }
  | { kind: "aborted" }
  | { kind: "timeout" }
  | { kind: "empty" };

export type RepairError = ConnectionError | { kind: "invalid"; detail: string; answer: string };

export type RepairResult = KitRepairResult<ConnectionError>;

/** Ausgang der Verbindung, soweit die Abbildung ihn braucht — strukturell gehalten, damit der
 *  Kern die obsidian-Schicht (`LlmResult`) nicht importiert. */
export type ConnectionOutcome =
  | { ok: true; content: string; truncated?: boolean | undefined }
  | { ok: false; kind: string; detail: string; status?: number };

export type Answer = { ok: true; content: string; truncated: boolean } | { ok: false; error: ConnectionError };

/** `LlmResult` der Verbindung → Text samt `truncated` (`finishReason: "length"`) oder Fehler der Reparatur. */
export function outcomeToAnswer(r: ConnectionOutcome): Answer {
  const read = readLlmResult(r, { empty: "error" });
  if (read.ok) return { ok: true, content: read.content, truncated: read.truncated };
  switch (read.kind) {
    case "no-endpoint":
      return { ok: false, error: { kind: "no-endpoint", detail: read.detail } };
    case "aborted":
    case "timeout":
      return { ok: false, error: { kind: read.kind } };
    case "http":
    case "overflow":
      return { ok: false, error: { kind: "http", status: read.status ?? 0, detail: read.detail } };
    case "truncated":
    case "empty":
      return { ok: false, error: { kind: "empty" } };
    default:
      return { ok: false, error: { kind: "network" } };
  }
}

/** What the model does not get to see. The connection and the check of the answer have to use the same set. */
export const REPAIR_REDACT_RULES: RedactRules = WIDE_REDACT_RULES;

/** `detail` of an answer that no longer holds a password or key of the document. */
export const LOSES_SECRET = "Answer loses a secret";

/** `detail` of the kit for an answer that dropped or rewrote lines of the document. */
export const DROPS_LINES = "Answer drops lines";

/** The answer refused for dropping lines, as a document the person may still copy or apply: unwrapped, readable, with the line ends and the final line end of `source`. `secretLost`: a password or
 *  key of the document is missing, applying it is not offered. `null`: the answer does not parse, there is nothing to show. */
export function refusedRepair(source: string, answer: string, lang: FenceLang): { text: string; secretLost: boolean } | null {
  const sent = source.replace(/\r\n/g, "\n");
  const checked = validateRepair(answer, (text) => firstError(text, lang), sent);
  if (!checked.ok) return null;
  const tail = sent.slice(sent.trimEnd().length);
  const body = checked.text.replace(/\r\n/g, "\n").trimEnd() + tail;
  const text = source.includes("\r\n") ? body.replace(/\n/g, "\r\n") : body;
  return { text, secretLost: lostSecrets(source, text, REPAIR_REDACT_RULES, { json: true }) > 0 };
}

/** One repair run over `source`: a large document goes to the model in windows, the result is always the whole text. The model sees a placeholder for every secret, the connection puts the value back. An answer
 *  that left a placeholder out or rewrote it is refused: it would take the place of the value in the file. */
export async function runRepair(
  source: string,
  errorMessage: string,
  lang: FenceLang,
  ask: (request: RepairRequest) => Promise<ConnectionOutcome>,
): Promise<RepairResult> {
  const result = await repairWindowed<ConnectionError>(source, errorMessage, {
    parse: (text) => firstError(text, lang),
    prompts:
      lang === "jsonc" ? { whole: SYSTEM_JSONC, excerpt: SYSTEM_EXCERPT_JSONC } : { whole: SYSTEM, excerpt: SYSTEM_EXCERPT },
    ask: async (request) => outcomeToAnswer(await ask(request)),
  });
  // Werte werden verglichen, wie ein JSON-Leser sie liest: Zeilenumbrüche in einem Wert darf die Reparatur als \n schreiben.
  if (!result.ok || lostSecrets(source, result.text, REPAIR_REDACT_RULES, { json: true }) === 0) return result;
  return { ok: false, error: { kind: "invalid", detail: LOSES_SECRET, answer: result.text } };
}
