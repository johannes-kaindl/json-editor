// vendored from obsidian-kit@0.171.0, src/obsidian/guarded-text-file-view.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * `TextFileView`, die beim Speichern nichts verliert. Herkunft: `source-preview-view.ts` (three-d-codeblocks, html-composer),
 * herausgehoben für json-editor (Welle 50).
 *
 * - `vault.read` zieht die BOM ab; beim Speichern kommt sie von der Platte zurück. `data` trägt sie dann, gelesen wird über `text`.
 * - Beim Dateiwechsel zeigt `this.file` schon die neue Datei, bevor ihr Text da ist: nichts davon landet in ihr.
 * - Während `save(true)` Getipptes wird mitgespeichert, bevor Obsidian aufräumt.
 * - Eine Datei, die kein UTF-8 ist, wird nie geschrieben: Obsidian liefert Ersatzzeichen für ihre Bytes, ein Speichern machte sie endgültig.
 *   Maßgeblich sind die Bytes unmittelbar vor jedem Schreiben. Ein Merker vom Laden genügt nicht: ein anderes Programm kann die Datei
 *   danach ersetzen, auch ohne dass sich der gelesene Text ändert.
 *
 * ## Benutzen
 *
 * `setViewData` ruft zuerst `adoptData(data, clear)`, `clear()` ruft `forgetData()`. Jede Eingabe prüft `isDataCurrent()`,
 * setzt den Text über `setText` und ruft `markTyped()` statt `requestSave()`. Wer eine Eingabe schon vorher abweisen will, fragt `refusesEdits()`.
 */
import { Notice, TextFileView, type App, type TFile } from "obsidian";
import { strictText } from "../kit/strict-text";
import { getLang } from "../kit/i18n";
import { withTimeout } from "../kit/timeout";

const BOM = "\uFEFF";
export const withoutBom = (text: string): string => (text.startsWith(BOM) ? text.slice(1) : text);

/** `text` aus einer Ansicht samt der BOM, die die Datei auf der Platte trägt: für einen Stand, der beim Zurückholen dieselben Bytes ergeben soll. Lässt sich die Datei nicht lesen, bleibt `text`. */
export async function withDiskBom(app: App, path: string, text: string): Promise<string> {
  if (text.startsWith(BOM)) return text;
  const disk = await app.vault.adapter.readBinary(path).then(strictText).catch(() => null);
  return disk?.startsWith(BOM) === true ? BOM + text : text;
}

const NOT_TEXT = {
  en: "This file is not UTF-8 text. You can read it here, but changes are not saved: saving would destroy characters.",
  de: "Diese Datei ist kein UTF-8-Text. Du kannst sie hier lesen, Änderungen werden aber nicht gespeichert: Dabei gingen Zeichen verloren.",
} as const;

/** So lange wartet ein Speichern auf die Bytes der Datei; danach gilt sie als nicht lesbar, und Schließen oder Dateiwechsel gehen weiter. */
const DISK_MS = 10_000;

export abstract class GuardedTextFileView extends TextFileView {
  /** Die Bytes der Datei sind nachweislich kein UTF-8, oder eine Eingabe wurde deshalb schon verworfen: bis zum nächsten Laden wird nichts geschrieben. */
  private notText = false;
  /** Der Text, zu dem die Meldung schon kam. */
  private toldFor: string | null = null;
  /** Zählt jedes Laden: ein Befund über die Bytes gilt nur für den Text, zu dem er gelesen wurde. */
  private loads = 0;
  /** Getippt und noch nicht sicher auf der Platte. */
  protected typed = false;
  /** Die Datei, zu der `data` gehört. */
  protected dataFile: TFile | null = null;

  /** `data` ohne BOM, für Editor, Parser und Vorschau. */
  protected get text(): string {
    return withoutBom(this.data ?? "");
  }

  /** Gehört `data` zu der Datei, die die Ansicht zeigt? */
  protected isDataCurrent(): boolean {
    return this.file === this.dataFile;
  }

  /** Neuer Text aus der Ansicht; eine vorhandene BOM bleibt. */
  protected setText(text: string): void {
    this.data = (this.data as string | null)?.startsWith(BOM) ? BOM + withoutBom(text) : withoutBom(text);
  }

  /** Darf an diesem Text nichts geändert werden? Sagt es dem Nutzer einmal je geladenem Text. Solange die Bytes noch gelesen werden, ist die Antwort nein: `save` prüft sie ohnehin. */
  protected refusesEdits(): boolean {
    if (this.notText) this.tellNotText();
    return this.notText;
  }

  private tellNotText(): void {
    if (this.toldFor === this.data) return;
    this.toldFor = this.data;
    new Notice(NOT_TEXT[getLang() === "de" ? "de" : "en"], 10000);
  }

  /** Text der Datei samt BOM; `null`: kein UTF-8, `undefined`: nicht lesbar. Ein Umbenennen genau dazwischen lässt den ersten Versuch scheitern; `file.path` trägt dann schon den neuen Pfad. */
  private async readDisk(file: TFile): Promise<string | null | undefined> {
    const read = async (): Promise<string | null | undefined> => {
      const r = await withTimeout(this.app.vault.adapter.readBinary(file.path), DISK_MS, window);
      return r.timedOut ? undefined : strictText(r.value);
    };
    return read().catch(() => read().catch(() => undefined));
  }

  /** Bytes, die kein UTF-8 sind, stehen im geladenen Text als U+FFFD: dann gleich nachsehen, damit die Ansicht Eingaben abweist, bevor jemand viel tippt. */
  private prove(): void {
    const load = ++this.loads;
    this.notText = false;
    const file = this.file;
    if (file === null || !this.data.includes("\uFFFD")) return;
    void this.readDisk(file).then((disk) => { if (load === this.loads && disk === null) this.notText = true; });
  }

  /** Es gilt wieder der zuletzt geladene oder gespeicherte Text: Obsidian vergleicht beim Speichern mit genau ihm und schreibt dann nichts. `lastSavedData` steht nicht in `obsidian.d.ts`. */
  private discardTyped(clear: boolean): void {
    const { lastSavedData } = this as unknown as { lastSavedData?: string | null };
    const typed = this.typed;
    this.typed = false;
    if (typeof lastSavedData === "string") this.data = lastSavedData;
    if (typed) this.tellNotText();
    if (typed && !clear) this.setViewData(this.data, false);
    // `setViewData` lädt denselben Text noch einmal: der Befund gilt weiter, bis Obsidian einen neuen Stand bringt.
    this.loads += 1;
    this.notText = true;
  }

  protected markTyped(): void {
    this.typed = true;
    this.requestSave();
  }

  /** `data` bleibt, wie Obsidian es liefert: eine zweite Ansicht bekommt den gespeicherten Text samt BOM; ohne sie schriebe ihr
   *  Schließen die BOM weg. */
  protected adoptData(data: string, clear: boolean): void {
    if (clear) { this.typed = false; this.toldFor = null; }
    this.data = data;
    this.dataFile = this.file;
    this.prove();
  }

  protected forgetData(): void {
    this.data = "";
    this.typed = false;
    this.dataFile = null;
    this.notText = false;
    this.toldFor = null;
    this.loads += 1;
  }

  /**
   * Ob die Datei eine BOM hat, wird erst beim Speichern von der Platte gelesen (kein Merker: er gälte leicht für die falsche Datei
   * oder einen alten Stand). `data` trägt die BOM nur, wenn der zuletzt gespeicherte Stand sie trägt — sonst wiche Obsidians
   * Zusammenführung mit externen Änderungen ab. Grenze: eine externe Änderung zwischen zwei eigenen Speicherungen kann an einer
   * BOM-Datei anders zusammengeführt werden als ohne BOM.
   */
  override async save(clear?: boolean): Promise<void> {
    const file = this.file;
    // Die neue Datei lädt noch: `data` gehört zur alten, die Obsidian beim Entladen gespeichert hat.
    if (file && this.dataFile && file !== this.dataFile) return;
    if (this.notText) this.discardTyped(clear === true);
    // `save(true)` räumt nach dem Schreiben auf: Getipptes während des Schreibens wäre weg. Deshalb zuerst ohne Aufräumen
    // speichern, bis der Text stillsteht; danach schreibt `super.save(true)` nichts Neues mehr.
    if (clear && this.typed) {
      let seen: string;
      do {
        seen = this.data;
        await this.save();
        if (this.file !== file) return;
      } while (this.data !== seen);
    }
    if (file && this.typed && file === this.dataFile) {
      let load: number;
      let disk: string | null | undefined;
      do {
        load = this.loads;
        disk = await this.readDisk(file);
        // Inzwischen eine andere Datei geladen: ihr Speichern übernimmt sie selbst.
        if (this.file !== file) return;
        // Kam währenddessen ein neuer Stand (etwa die Reparatur), gilt der Befund für die alten Bytes: noch einmal lesen.
      } while (load !== this.loads);
      // Nicht lesbar und Ersatzzeichen im Text: ob sie echt sind, weiß dann niemand, also nicht schreiben.
      if (disk === null || (disk === undefined && this.data.includes("\uFFFD"))) this.discardTyped(clear === true);
      else if (this.typed && disk?.startsWith(BOM) === true && !this.data.startsWith(BOM)) this.data = BOM + this.data;
    }
    const text = this.data;
    await super.save(clear);
    if (this.file === file && this.data === text) this.typed = false;
  }
}
