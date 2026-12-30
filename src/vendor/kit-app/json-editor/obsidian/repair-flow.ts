// vendored from obsidian-kit@0.172.0, src/apps/json-editor/obsidian/repair-flow.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { type App, type Editor, type MarkdownFileInfo, type MarkdownPostProcessorContext, Notice } from "obsidian";
import { jsonc } from "../core/jsonc";
import type { FenceLang } from "../core/repair/client";
import { CONFIRMED } from "../../../kit-obsidian/edit-note";
import { obsidianWritePorts } from "../../../kit-obsidian/write-ports";
import { BlockChangedError, type BlockLocation, type WritePorts, writeBlockBody, placeSection, BlockAmbiguousError } from "../../../kit/block-writer";
import { closesFence } from "../../../kit/fences";
import { quietJson } from "../../../kit/quiet-json";
import { t } from "../../../kit/i18n";
import { parseJson } from "../../../kit/json-document";
import { findRepairFence } from "../../../kit/text-repair";
import { type ApplyResult, RepairModal } from "./RepairModal";
import type { JsonEditorSettings } from "./SettingsTab";
import type { RepairService } from "./repair-service";

/** Was die Datei-Ansicht beim Klick auf „Reparieren“ übergibt: der ganze Dateitext, `apply` schreibt ihn zurück. */
export interface FileRepairRequest {
  source: string;
  errorMessage: string;
  lang: FenceLang;
  apply: (text: string) => Promise<ApplyResult>;
}

export interface RepairDeps {
  app: App;
  service: RepairService;
  settings: () => JsonEditorSettings;
}

function open(
  deps: RepairDeps,
  source: string,
  errorMessage: string,
  lang: FenceLang,
  apply: (text: string) => Promise<ApplyResult>,
  target: "block" | "file" = "block",
): void {
  new RepairModal(deps.app, {
    target,
    source,
    errorMessage,
    lang,
    apply,
    run: (signal) => deps.service.run(source, errorMessage, lang, signal),
    notice: (text) => {
      new Notice(text);
    },
  }).open();
}

/** Wuerde eine Zeile der Antwort den Block schliessen, der in Zeile `line` beginnt? Einzug beliebig, wie die Pruefung im Schreiber (code-kit `fence-body`), die ohnehin ablehnt;
 *  hier vorab gefragt, damit die Meldung nicht „Notiz geaendert“ heisst. */
function wouldCloseBlock(noteText: string, line: number, answer: string): boolean {
  const opening = (noteText.split("\n")[line] ?? "").trimStart();
  return closesFence(opening, answer.split("\n").map((l) => l.trimStart()).join("\n"));
}

/** Beide Wege in eine Notiz: Schlussleerraum der Antwort weg, dann der Kit-Schreiber. Er prueft Zaun-Sprache, Rumpf und Schlusszeile an der Stelle, schreibt ueber den offenen
 *  Editor (Strg+Z wirkt), sonst atomar ueber `vault.process`, und behaelt das Zeilenende der Notiz. `ok` heisst: Die Reparatur steht in der Datei; sonst wirft er mit einem Satz, der die Notiz nennt. */
async function writeRepair(ports: WritePorts, loc: BlockLocation, noteText: string, expected: string, proposal: string): Promise<ApplyResult> {
  const answer = quietJson(proposal.trimEnd().replace(/\r\n?/g, "\n"), expected);
  if (wouldCloseBlock(noteText, loc.lineStart, answer)) return "closes-fence";
  try {
    // Ein Editor ohne Datei (Textkarte einer Canvas) hat auf der Platte nichts, woran sich das Schreiben bestätigen ließe.
    await writeBlockBody(ports, loc, expected, answer, loc.path === "" ? undefined : CONFIRMED);
    return "ok";
  } catch (e) {
    if (e instanceof BlockChangedError) return "stale";
    throw e;
  }
}

/** Knopf im Parse-Fehler-Banner der Datei-Ansicht: derselbe Ablauf, der Dateitext statt des Codeblock-Inhalts. */
export function repairFromFile(deps: RepairDeps, req: FileRepairRequest): void {
  open(deps, req.source, req.errorMessage, req.lang, req.apply, "file");
}

/** Knopf in der Fehler-Titelzeile eines gerenderten Codeblocks. Die Position kommt erst beim
 *  Klick aus `getSectionInfo` (das Element haengt dann im DOM), geschrieben wird mit `writeBlockBody` des Kits —
 *  und nur, wenn Zaun-Sprache und Inhalt dort noch die sind, die das Modell gesehen hat. */
export function repairFromBlock(
  deps: RepairDeps,
  block: {
    source: string;
    errorMessage: string;
    lang: FenceLang;
    el: HTMLElement;
    ctx: MarkdownPostProcessorContext;
  },
): void {
  const { source, errorMessage, lang, el, ctx } = block;
  open(deps, source, errorMessage, lang, async (text) => {
    const file = deps.app.vault.getFileByPath(ctx.sourcePath);
    if (file === null) return "no-file";
    const info = ctx.getSectionInfo(el);
    if (info === null) return "stale";
    const ports = obsidianWritePorts(deps.app);
    // Aus einer Einbettung zählen die Zeilen im Ausschnitt.
    const place = await placeSection(ports, ctx.sourcePath, info);
    if (place === null) throw new BlockAmbiguousError();
    return writeRepair(ports, { path: ctx.sourcePath, ...place, fence: lang }, place.seen ?? info.text, source, text);
  });
}

/** Palettenbefehl: der ```json-/```jsonc-Block unter dem Cursor. */
export function repairAtCursor(deps: RepairDeps, editor: Editor, host: MarkdownFileInfo): void {
  const text = editor.getValue();
  const fence = findRepairFence(text, editor.getCursor().line, ["json", "jsonc"]);
  if (fence === null) {
    new Notice(t("repair.notInBlock"));
    return;
  }
  const parsed = fence.lang === "jsonc" ? jsonc.parse(fence.content) : parseJson(fence.content);
  if (parsed.ok) {
    new Notice(t("repair.alreadyValid"));
    return;
  }
  const file = host.file;
  open(deps, fence.content, parsed.error, fence.lang, (proposal) => {
    // Geschrieben wird in den Editor des Befehls, solange er dieselbe Datei zeigt (auch ohne Markdown-Blatt, etwa in einer Karte); sonst sucht der Kit-Weg die Notiz selbst.
    const same = host.file === file;
    const path = file?.path ?? "";
    if (!same && deps.app.vault.getFileByPath(path) === null) return Promise.resolve("no-file");
    const base = obsidianWritePorts(deps.app);
    const ports: WritePorts = { ...base, editorFor: (p) => (host.file === file && p === path ? editor : base.editorFor(p)) };
    return writeRepair(ports, { path, lineStart: fence.start, lineEnd: fence.end, fence: fence.lang, seen: text }, text, fence.content, proposal);
  });
}
