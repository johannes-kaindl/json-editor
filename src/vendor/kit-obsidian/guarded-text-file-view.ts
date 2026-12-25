// vendored from obsidian-kit@0.169.0, src/obsidian/guarded-text-file-view.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * `TextFileView`, die beim Speichern nichts verliert. Herkunft: `source-preview-view.ts` (three-d-codeblocks, html-composer),
 * herausgehoben für json-editor (Welle 50).
 *
 * - `vault.read` zieht die BOM ab; beim Speichern kommt sie von der Platte zurück. `data` trägt sie dann, gelesen wird über `text`.
 * - Beim Dateiwechsel zeigt `this.file` schon die neue Datei, bevor ihr Text da ist: nichts davon landet in ihr.
 * - Während `save(true)` Getipptes wird mitgespeichert, bevor Obsidian aufräumt.
 *
 * ## Benutzen
 *
 * `setViewData` ruft zuerst `adoptData(data, clear)`, `clear()` ruft `forgetData()`. Jede Eingabe prüft `isDataCurrent()`,
 * setzt den Text über `setText` und ruft `markTyped()` statt `requestSave()`.
 */
import { TextFileView, type TFile } from "obsidian";

const BOM = "\uFEFF";
export const withoutBom = (text: string): string => (text.startsWith(BOM) ? text.slice(1) : text);

export abstract class GuardedTextFileView extends TextFileView {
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

  protected markTyped(): void {
    this.typed = true;
    this.requestSave();
  }

  /** `data` bleibt, wie Obsidian es liefert: eine zweite Ansicht bekommt den gespeicherten Text samt BOM; ohne sie schriebe ihr
   *  Schließen die BOM weg. */
  protected adoptData(data: string, clear: boolean): void {
    if (clear) this.typed = false;
    this.data = data;
    this.dataFile = this.file;
  }

  protected forgetData(): void {
    this.data = "";
    this.typed = false;
    this.dataFile = null;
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
    if (file && this.typed && file === this.dataFile && !this.data.startsWith(BOM)) {
      // Ein Umbenennen genau dazwischen lässt den ersten Versuch scheitern; `file.path` trägt dann schon den neuen Pfad.
      const read = (): Promise<string> => this.app.vault.adapter.read(file.path);
      const raw = await read().catch(() => read().catch(() => ""));
      // Inzwischen eine andere Datei geladen: ihr Speichern übernimmt sie selbst.
      if (this.file !== file) return;
      if (this.typed && raw.startsWith(BOM) && !this.data.startsWith(BOM)) this.data = BOM + this.data;
    }
    const text = this.data;
    await super.save(clear);
    if (this.file === file && this.data === text) this.typed = false;
  }
}
