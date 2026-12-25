// vendored from obsidian-kit@0.171.0, src/apps/json-editor/obsidian/GoToPathModal.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { App } from "obsidian";
import { pickItem } from "../../../kit-obsidian/pick-note";
import { t } from "../../../kit/i18n";

/**
 * "Go to path" — the tree's answer to VS Code's Go to Symbol, in Obsidian's own
 * quick-switcher idiom. Typing a path into a bare text field would be the worse
 * half of the same idea: you cannot type what you do not know exists.
 * Resolves with the chosen path, `null` on cancel. A substring filter keeps the order of the tree.
 */
export function pickPath(app: App, paths: readonly string[], truncated: boolean): Promise<string | null> {
  return pickItem(app, {
    items: (query) => {
      const q = query.trim().toLowerCase();
      return q === "" ? paths : paths.filter((p) => p.toLowerCase().includes(q));
    },
    itemText: (pathStr) => pathStr,
    placeholder: t("goto.placeholder"),
    // A capped list must say so — silently showing a prefix reads as "that path
    // does not exist" when it merely fell off the end.
    emptyText: truncated ? t("goto.noMatchCapped", paths.length) : t("goto.noMatch"),
  });
}
