// vendored from obsidian-kit@0.161.0, src/apps/json-editor/obsidian/CopyButton.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { pathToString } from "../../../kit/json-path";
import type { JsonPath, JsonValue } from "../core/types";
import { createCopyButton } from "../../../kit-obsidian/copy-button";
import { t } from "../../../kit/i18n";

/** The copy button of a tree row (kit `createCopyButton`): a click copies the value as JSON, Alt-click the path. */
export function addCopyButton(
  row: HTMLElement,
  value: JsonValue,
  path: JsonPath,
  /** Announces the success. Without it only the glyph says so, and nobody hears a glyph: the aria-label replaces the content. */
  onCopied?: (what: "value" | "path") => void,
): HTMLElement {
  let what: "value" | "path" = "value";
  const { el } = createCopyButton(row, {
    label: t("row.copyValue"),
    cls: "json-copy-btn",
    stopClick: true,
    text: (event) => {
      what = event?.altKey ? "path" : "value";
      return what === "path" ? pathToString(path) : JSON.stringify(value, null, 2);
    },
    onCopied: () => onCopied?.(what),
  });
  el.title = t("copy.tip");
  return el;
}
