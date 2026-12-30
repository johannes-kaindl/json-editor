// vendored from obsidian-kit@0.172.0, src/apps/json-editor/obsidian/RepairModal.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { type App, ButtonComponent, Modal } from "obsidian";
import { DROPS_LINES, LOSES_SECRET, refusedRepair, type RepairResult } from "../core/repair/client";
import type { FenceLang } from "../core/repair/client";
import {
  LLM_CONNECTION_STRINGS_DE,
  LLM_CONNECTION_STRINGS_EN,
  isManagerErrorCode,
  managerErrorText,
} from "../../../kit-obsidian/llm-connection-strings";
import { applyDestructive } from "../../../kit-obsidian/confirm";
import { renderRedline } from "../../../kit-obsidian/redline";
import { errorMessage } from "../../../kit/error-message";
import { getLang, t } from "../../../kit/i18n";
import { createRunSlot } from "../../../kit/run-slot";
import { copyToClipboard } from "../../../kit-obsidian/clipboard";
import { diffWords, wordDiffSegments } from "../../../kit/word-diff";

export type ApplyResult = "ok" | "stale" | "no-file" | "closes-fence";

export interface RepairModalOptions {
  /** Wohin der Vorschlag geschrieben wird; bestimmt nur die Texte. Default: ein Codeblock. */
  target?: "block" | "file";
  source: string;
  errorMessage: string;
  lang: FenceLang;
  /** Ein Lauf gegen das Modell; das Signal bricht ihn ab (Neu versuchen, Schliessen). */
  run(signal: AbortSignal): Promise<RepairResult>;
  /** Schreibt den Vorschlag in den Codeblock — nur nach Bestaetigung, nur dessen Inhalt. */
  apply(text: string): Promise<ApplyResult>;
  notice(text: string): void;
}

/** Bestaetigungs-Modal der Reparatur: links Original, rechts Vorschlag, Zeilen-Diff farbig
 *  darueber gelegt. Anwenden ist erst frei, wenn die Antwort mit demselben Parser gueltig ist —
 *  ein Fehlschlag zeigt seinen Grund statt eines Anwenden-Knopfs. Ausnahme: eine Antwort, der Zeilen fehlen, steht mit Vergleich da und laesst sich kopieren oder trotzdem anwenden. */
export class RepairModal extends Modal {
  private readonly runs = createRunSlot();
  private proposal: string | null = null;
  private bodyEl!: HTMLElement;
  private applyBtn!: ButtonComponent;
  private retryBtn!: ButtonComponent;
  private copyBtn: ButtonComponent | null = null;
  private btns!: HTMLElement;

  constructor(
    app: App,
    private readonly opts: RepairModalOptions,
  ) {
    super(app);
  }

  onOpen(): void {
    this.titleEl.setText(t("repair.title"));
    this.modalEl.addClass("json-repair-modal");
    const c = this.contentEl;
    c.createEl("p", { cls: "json-repair-error", text: t("repair.error", this.opts.errorMessage) });
    this.bodyEl = c.createDiv({ cls: "json-repair-body" });
    // Cancel links, Bestaetigen rechts (UI-STANDARD §2).
    const btns = c.createDiv({ cls: "modal-button-container" });
    this.btns = btns;
    new ButtonComponent(btns).setButtonText(t("repair.discard")).onClick(() => {
      this.close();
    });
    this.retryBtn = new ButtonComponent(btns).setButtonText(t("repair.retry")).onClick(() => {
      void this.attempt();
    });
    this.applyBtn = new ButtonComponent(btns)
      .setButtonText(t("repair.apply"))
      .setCta()
      .onClick(() => {
        void this.confirm();
      });
    this.applyBtn.setDisabled(true);
    void this.attempt();
  }

  onClose(): void {
    this.runs.abort();
    this.contentEl.empty();
  }

  private status(text: string, kind: "working" | "error" | "info"): void {
    this.bodyEl.empty();
    this.bodyEl.createEl("p", { cls: `json-repair-status is-${kind}`, text });
    this.bodyEl.setAttribute("role", kind === "error" ? "alert" : "status");
  }

  /** Ein Fehler über dem Vergleich: Solange „Anwenden“ frei ist, steht da, was es schreibt. Vorgelesen wird nur die Meldung. */
  private statusAbove(text: string, proposal: string): void {
    this.bodyEl.empty();
    this.bodyEl.removeAttribute("role");
    this.bodyEl.createEl("p", { cls: "json-repair-status is-error", text, attr: { role: "alert" } });
    this.drawDiff(proposal);
  }

  private async attempt(): Promise<void> {
    const run = this.runs.begin({ supersede: true });
    if (run === null) return;
    this.proposal = null;
    this.offerRefused(null);
    this.applyBtn.setDisabled(true);
    this.retryBtn.setDisabled(true);
    this.status(t("repair.working"), "working");
    const out = await this.opts.run(run.signal);
    // Geschlossen oder durch „Neu versuchen“ abgeloest: das Ergebnis gehoert niemandem mehr.
    if (!run.isCurrent()) return;
    run.finish();
    this.retryBtn.setDisabled(false);
    if (!out.ok) {
      if (this.showRefused(out)) return;
      this.status(this.errorText(out), "error");
      return;
    }
    if (out.text.trim() === this.opts.source.trim()) {
      this.status(t("repair.noChanges"), "info");
      return;
    }
    this.proposal = out.text;
    this.renderDiff(out.text);
    this.applyBtn.setDisabled(false);
  }

  /** Abgelehnt, weil Zeilen fehlen: der Vergleich zeigt welche; Uebernehmen bleibt die Entscheidung der Person. */
  private showRefused(out: Extract<RepairResult, { ok: false }>): boolean {
    const e = out.error;
    if (e.kind !== "invalid" || e.detail !== DROPS_LINES) return false;
    const refused = refusedRepair(this.opts.source, e.answer, this.opts.lang);
    if (refused === null) return false;
    this.statusAbove(t(refused.secretLost ? "repair.dropsLinesSecret" : "repair.dropsLinesReview"), refused.text);
    this.offerRefused(refused.text);
    if (!refused.secretLost) {
      this.proposal = refused.text;
      this.applyBtn.setDisabled(false);
    }
    return true;
  }

  /** „Kopieren“ und der rote Knopf „Trotzdem anwenden“ stehen nur bei einer abgelehnten Antwort da. */
  private offerRefused(text: string | null): void {
    this.copyBtn?.buttonEl.remove();
    this.copyBtn = null;
    if (text === null) {
      this.applyBtn.setButtonText(t("repair.apply")).removeDestructive().setCta();
      return;
    }
    this.applyBtn.setButtonText(t("repair.applyAnyway")).removeCta();
    applyDestructive(this.applyBtn);
    const copy = new ButtonComponent(this.btns).setButtonText(t("repair.copy")).onClick(() => {
      void copyToClipboard(text, { onCopied: () => { this.opts.notice(t("repair.copied")); } });
    });
    this.btns.insertBefore(copy.buttonEl, this.applyBtn.buttonEl);
    this.copyBtn = copy;
  }

  private errorText(out: Extract<RepairResult, { ok: false }>): string {
    const e = out.error;
    switch (e.kind) {
      case "no-endpoint":
        // Ein Manager-Code mit eigener Abhilfe (abgeschaltet, Schluessel fehlt, Manager antwortet nicht, Wahl verwaist)
        // bekommt den Kit-Text. `no-endpoint` selbst und eine Konfigurationsmeldung bleiben beim lokalen Text:
        // dort entscheidet nicht der Manager, und der Text nennt die Plugin-Einstellungen.
        return e.detail === "insecure-key" || (isManagerErrorCode(e.detail) && e.detail !== "no-endpoint")
          ? managerErrorText(
              getLang() === "de" ? LLM_CONNECTION_STRINGS_DE : LLM_CONNECTION_STRINGS_EN,
              e.detail,
            )
          : t("repair.noEndpoint");
      case "http":
        return t("repair.http", e.status, e.detail);
      case "timeout":
        return t("repair.timeout");
      case "empty":
        return t("repair.empty");
      case "invalid":
        if (e.detail === "Truncated answer") return t("repair.truncated");
        if (e.detail === DROPS_LINES) return t("repair.dropsLines");
        if (e.detail === LOSES_SECRET) return t("repair.losesSecret");
        return t("repair.invalid", e.detail);
      case "aborted":
      case "network":
        return t("repair.network");
    }
  }

  private renderDiff(proposal: string): void {
    this.bodyEl.empty();
    this.bodyEl.removeAttribute("role");
    this.drawDiff(proposal);
  }

  private drawDiff(proposal: string): void {
    const box = this.bodyEl.createDiv({ cls: "json-repair-diff" });
    box.createDiv({ cls: "json-repair-legend", text: t("repair.legend") });
    const { changes } = diffWords(this.opts.source, proposal);
    renderRedline(box, wordDiffSegments(this.opts.source, proposal, changes), {
      cls: "json-repair-redline",
      labels: { del: t("repair.aria.del"), ins: t("repair.aria.ins") },
    });
  }

  private async confirm(): Promise<void> {
    const { proposal } = this;
    if (proposal === null) return;
    this.applyBtn.setDisabled(true);
    // Ein neuer Vorschlag währenddessen stünde neben dem Ergebnis des alten.
    this.retryBtn.setDisabled(true);
    let result: ApplyResult;
    try {
      result = await this.opts.apply(proposal);
    } catch (e) {
      // Etwa: die Notiz ist gerade beschäftigt oder nicht in UTF-8. Der Vorschlag steht noch da, ein zweiter Versuch ist erlaubt.
      this.statusAbove(t("repair.applyFailed", errorMessage(e)), proposal);
      this.applyBtn.setDisabled(false);
      return;
    } finally {
      this.retryBtn.setDisabled(false);
    }
    if (result === "ok") {
      this.opts.notice(t(this.opts.target === "file" ? "repair.appliedFile" : "repair.applied"));
      this.close();
      return;
    }
    const stale = this.opts.target === "file" ? "repair.staleFile" : "repair.stale";
    this.status(t(result === "stale" ? stale : result === "closes-fence" ? "repair.closesFence" : "repair.noFile"), "error");
  }
}
