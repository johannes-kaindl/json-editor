// vendored from obsidian-kit@0.136.0, src/apps/json-editor/obsidian/GoToPathModal.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { type App, SuggestModal } from "obsidian";
import { t } from "../../../kit/i18n";

/**
 * "Go to path" — the tree's answer to VS Code's Go to Symbol, in Obsidian's own
 * quick-switcher idiom. Typing a path into a bare text field would be the worse
 * half of the same idea: you cannot type what you do not know exists.
 */
export class GoToPathModal extends SuggestModal<string> {
  constructor(
    app: App,
    private paths: string[],
    truncated: boolean,
    private onChoose: (pathStr: string) => void,
  ) {
    super(app);
    this.setPlaceholder(t("goto.placeholder"));
    // A capped list must say so — silently showing a prefix reads as "that path
    // does not exist" when it merely fell off the end.
    this.emptyStateText = truncated ? t("goto.noMatchCapped", paths.length) : t("goto.noMatch");
  }

  getSuggestions(query: string): string[] {
    const q = query.trim().toLowerCase();
    if (q === "") return this.paths;
    return this.paths.filter((p) => p.toLowerCase().includes(q));
  }

  renderSuggestion(pathStr: string, el: HTMLElement): void {
    el.setText(pathStr);
  }

  onChooseSuggestion(pathStr: string, _evt: MouseEvent | KeyboardEvent): void {
    this.onChoose(pathStr);
  }
}
