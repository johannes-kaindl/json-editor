// vendored from obsidian-kit@0.132.0, src/apps/json-editor/obsidian/LargeFileBanner.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { t } from "../../../kit/i18n";
import { makeEl } from "./dom";
/**
 * Warn banner shown when a file is too large to render as a tree responsively
 * (audit 4.1). Carries a "Load tree anyway" button so the user can opt in.
 * Standard DOM only (textContent/hidden, no innerHTML).
 */
export class LargeFileBanner {
  private el: HTMLDivElement;
  private msgEl: HTMLSpanElement;

  constructor(onLoadAnyway: () => void) {
    this.el = makeEl("div");
    this.el.className = "json-large-file-banner";
    // Erscheint ohne Zutun des Nutzers (beim Oeffnen der Datei) — ohne Live-Region
    // erfaehrt ein Screenreader nie davon. `polite`, nicht `alert`: die Meldung ist
    // wichtig, aber sie muss nicht mitten in einen Satz hineinsprechen.
    this.el.setAttribute("role", "status");
    this.el.setAttribute("aria-live", "polite");
    this.el.hidden = true;

    this.msgEl = makeEl("span");
    this.msgEl.className = "json-large-file-message";
    this.el.appendChild(this.msgEl);

    const btn = makeEl("button");
    btn.type = "button";
    btn.className = "json-large-file-load";
    btn.textContent = t("large.load");
    btn.title = t("large.tip");
    btn.addEventListener("click", () => onLoadAnyway());
    this.el.appendChild(btn);
  }

  getElement(): HTMLDivElement {
    return this.el;
  }

  show(message: string): void {
    this.el.hidden = false;
    this.msgEl.textContent = message;
  }

  hide(): void {
    this.el.hidden = true;
    this.msgEl.textContent = "";
  }
}
