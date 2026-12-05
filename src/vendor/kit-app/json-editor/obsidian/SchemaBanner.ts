// vendored from obsidian-kit@0.127.1, src/apps/json-editor/obsidian/SchemaBanner.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { t } from "../../../kit/i18n";
import { makeEl } from "./dom";
export class SchemaBanner {
  private el: HTMLDivElement;

  constructor() {
    this.el = makeEl("div");
    this.el.className = "json-schema-banner";
    // Fehleranzahl und Schema-Ladefehler erscheinen ohne Zutun des Nutzers — ohne
    // Live-Region erfaehrt ein Screenreader nie davon.
    this.el.setAttribute("role", "status");
    this.el.setAttribute("aria-live", "polite");
    this.el.hidden = true;
  }

  getElement(): HTMLDivElement {
    return this.el;
  }

  setErrors(count: number): void {
    if (count <= 0) {
      this.el.hidden = true;
      this.el.textContent = "";
      this.el.classList.remove("is-schema-parse-error");
      return;
    }
    this.el.hidden = false;
    this.el.classList.remove("is-schema-parse-error");
    this.el.textContent = t(count === 1 ? "schema.errors.one" : "schema.errors.many", count);
  }

  setSchemaParseError(message: string): void {
    this.el.hidden = false;
    this.el.classList.add("is-schema-parse-error");
    this.el.textContent = t("schema.notLoaded", message);
  }

  hide(): void {
    this.el.hidden = true;
    this.el.textContent = "";
    this.el.classList.remove("is-schema-parse-error");
  }
}
