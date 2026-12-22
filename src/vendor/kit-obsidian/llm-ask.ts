// vendored from obsidian-kit@0.161.0, src/obsidian/llm-ask.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { ChatErrorKind } from "./chat-client";
import type { AskReply, TextMessage } from "../kit/answer-retry";
import type { SourceKind } from "../kit/endpoint-source";
import type { LlmConnection } from "./llm-connection";

/** Brücke von der Kit-Verbindung (`LlmConnection.complete` → `LlmResult`) zu den Verbrauchern einer Antwort: `askFor` liefert die Form,
 *  die `askUntilValid` (code-kit `answer-retry`, vendort unter `vendor/code-kit/pure/answer-retry`) als `ask` nimmt (`TextMessage[] → AskReply`, wirft bei einem Fehler), `readLlmResult`
 *  ist die Abbildung ohne Wurf für Träger, die ein Ergebnis zurückgeben statt zu werfen. Kein `obsidian`-Import, nur Typen der Verbindung.
 *
 *  Herkunft (Welle 40, K5 neu zugeschnitten auf K14): svg-studio `src/obsidian/llm-ask.ts:1-60` (Vorlage: `askFor`, `LlmAskError`),
 *  3d-codeblocks `src/obsidian/prompt-panel.ts:99-113` (Ergebnis statt Wurf, Abschneiden ist ein Fehler), json-editor
 *  `src/core/repair/client.ts:36-67` (`outcomeToAnswer`: ein Schuss ohne Rückfrage, leerer Text ist ein Fehler).
 *
 *  Gemeinsam (alle drei): ein Abbruch des Signals gilt als Abbruch, auch wenn das Ergebnis noch `ok` ankam; ein Fehlschlag trägt Art, Text und
 *  bei `no-endpoint` die Art der Quelle. Die Unterschiede, je mit Grund, sind Optionen:
 *  - `truncated` — `"validate"` (Standard; svg-studio, json-editor): die Antwort kommt mit `truncated: true` an, der Prüfer des Trägers urteilt
 *    (ein am Limit abgeschnittenes Dokument scheitert am Parser, und `askUntilValid` weiß, was es der Rückfrage sagt). `"error"` (3d-codeblocks): ein
 *    abgeschnittenes JSON-Dokument ist nie eine Teilantwort, die Rückfrage hilft nicht; der Lauf endet mit dem Hinweis des Trägers.
 *  - `empty` — `"pass"` (Standard; svg-studio, 3d-codeblocks): leerer Text geht an den Prüfer, in einer Rückfrageschleife ist „leer“ ein Grund zu fragen.
 *    `"error"` (json-editor): ein Schuss ohne Schleife, ein leerer Text ist dort eine eigene Meldung. Verglichen wird getrimmt.
 *  Der Text einer Antwort ist `content`, fehlt er, der gestreamte Text (`streamed`). */

/** Was die Brücke vom Ergebnis der Verbindung liest; strukturell gehalten, damit auch ein Kern ohne die obsidian-Schicht (json-editor `ConnectionOutcome`)
 *  sie ruft. `LlmResult` passt. */
export type LlmOutcome =
  | { ok: true; content: string; truncated?: boolean | undefined }
  | { ok: false; kind: string; detail: string; status?: number | undefined; source?: { kind: SourceKind } | undefined };

/** Art eines Fehlschlags: die Fehlerarten des Chat-Clients, dazu `no-endpoint` (die Verbindung fand keinen Endpunkt) und `empty` (nur mit `empty: "error"`). */
export type LlmFailureKind = ChatErrorKind | "no-endpoint" | "empty";

export interface LlmFailure {
  kind: LlmFailureKind;
  /** Meldung des Servers oder der Verbindung, eine Zeile; bei Abbruch durch das Signal `"aborted"`. */
  detail: string;
  /** HTTP-Status, wenn der Server einen nannte. */
  status?: number;
  /** Bei `no-endpoint`: woher der Endpunkt kommen sollte (Endpunkt-Manager oder lokale Liste); sonst `null`. */
  sourceKind: SourceKind | null;
}

export type LlmReading = { ok: true; content: string; truncated: boolean } | ({ ok: false } & LlmFailure);

export interface ReadLlmOptions {
  /** Ein abgebrochenes Signal macht jedes Ergebnis zum Abbruch. */
  signal?: AbortSignal | undefined;
  /** Der bisher gestreamte Text; gilt, wenn `content` leer ist. */
  streamed?: string | undefined;
  truncated?: "validate" | "error" | undefined;
  empty?: "pass" | "error" | undefined;
}

const KNOWN_KINDS: readonly string[] = ["aborted", "timeout", "network", "http", "overflow", "truncated", "no-endpoint"];

/** `LlmResult` → Text oder Fehlschlag, ohne den Text zu prüfen. Wirft nie. Eine unbekannte Fehlerart der Verbindung gilt als `network`. */
export function readLlmResult(r: LlmOutcome, o: ReadLlmOptions = {}): LlmReading {
  if (o.signal?.aborted) return { ok: false, kind: "aborted", detail: "aborted", sourceKind: null };
  if (!r.ok) {
    const known = r.kind === "deadline" ? "timeout" : r.kind; // harte Gesamtfrist des Chat-Clients (`totalTimeoutMs`)
    const kind = (KNOWN_KINDS.includes(known) ? known : "network") as LlmFailureKind;
    return {
      ok: false,
      kind,
      detail: r.detail,
      ...(r.status !== undefined ? { status: r.status } : {}),
      sourceKind: kind === "no-endpoint" ? (r.source?.kind ?? null) : null,
    };
  }
  const truncated = r.truncated === true;
  if (truncated && o.truncated === "error") return { ok: false, kind: "truncated", detail: "truncated", sourceKind: null };
  const content = r.content !== "" ? r.content : (o.streamed ?? "");
  if (o.empty === "error" && content.trim() === "") return { ok: false, kind: "empty", detail: "empty", sourceKind: null };
  return { ok: true, content, truncated };
}

/** Warum eine Anfrage keine Antwort brachte; `kind`, `detail`, `status` und `sourceKind` wie {@link LlmFailure}. */
export class LlmAskError extends Error {
  readonly kind: LlmFailureKind;
  readonly detail: string;
  readonly status: number | undefined;
  readonly sourceKind: SourceKind | null;

  constructor(f: LlmFailure) {
    super(f.detail);
    this.name = "LlmAskError";
    this.kind = f.kind;
    this.detail = f.detail;
    this.status = f.status;
    this.sourceKind = f.sourceKind;
  }
}

export interface AskForOptions {
  signal: AbortSignal;
  onToken?: (text: string) => void;
  onReasoning?: (text: string) => void;
  /** Der bisher gelieferte Text war Denken (Gemma 4 ohne Öffner): die Anzeige verwirft ihn. */
  onContentReset?: () => void;
  /** Vor jeder Anfrage, 1-basiert: der erste Versuch ist 1, die Rückfrage danach 2. */
  onAttempt?: (n: number) => void;
  truncated?: ReadLlmOptions["truncated"];
  empty?: ReadLlmOptions["empty"];
  /** `false`, wenn die Antwort ein vorhandenes Dokument zurückschreibt (`ChatRequest.normalizeChars`). */
  normalizeChars?: boolean;
}

/** Eine Anfrage an das Modell als `ask` für `askUntilValid`. Bei einem Fehlschlag wirft sie {@link LlmAskError} (`askUntilValid` wiederholt keine
 *  geworfene Anfrage: ein zweites Fragen behebt weder einen Abbruch noch einen fehlenden Endpunkt noch einen Fehler des Servers). */
export function askFor(llm: Pick<LlmConnection, "complete">, o: AskForOptions): (messages: TextMessage[]) => Promise<AskReply> {
  let attempt = 0;
  return async (messages) => {
    attempt += 1;
    o.onAttempt?.(attempt);
    let streamed = "";
    const r = await llm.complete(
      { messages },
      {
        signal: o.signal,
        ...(o.normalizeChars !== undefined ? { normalizeChars: o.normalizeChars } : {}),
        onToken: (text) => { streamed += text; o.onToken?.(text); },
        ...(o.onReasoning ? { onReasoning: o.onReasoning } : {}),
        onContentReset: () => { streamed = ""; o.onContentReset?.(); },
      },
    );
    const read = readLlmResult(r, { signal: o.signal, streamed, truncated: o.truncated, empty: o.empty });
    if (!read.ok) throw new LlmAskError(read);
    return { content: read.content, truncated: read.truncated };
  };
}
