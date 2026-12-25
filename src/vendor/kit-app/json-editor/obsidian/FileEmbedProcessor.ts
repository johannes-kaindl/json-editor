// vendored from obsidian-kit@0.171.0, src/apps/json-editor/obsidian/FileEmbedProcessor.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { App, MarkdownPostProcessorContext } from "obsidian";
import { resolveLinkTarget } from "../../../kit-obsidian/resolve-link";
import type { CodeblockLang } from "./CodeblockProcessor";
import { renderJsonCodeblock } from "./CodeblockProcessor";
import type { JsonEditorSettings } from "./SettingsTab";
import { withoutBom } from "../../../kit-obsidian/guarded-text-file-view";

/** Groesser als das lassen wir den Standard-Chip stehen: ein Embed liest die ganze Datei und rendert sie im Lesemodus. */
const MAX_EMBED_BYTES = 512 * 1024;

const JSON_EXTENSIONS: readonly string[] = ["json", "jsonc"];

/** `![[Datei.json]]` im Lesemodus: statt des Datei-Chips der Inhalt als eingeklappter, schreibgeschuetzter Baum.
 *  Der Baum ist derselbe wie im Code-Block (`renderJsonCodeblock`); die Kopfzeile traegt den Dateinamen statt „JSON“.
 *  Ein Embed mit Ueberschrift oder Block (`#…`) und ein fremdes Format bleiben unberuehrt. */
export function processJsonFileEmbeds(
  app: App,
  el: HTMLElement,
  ctx: MarkdownPostProcessorContext,
  settings: JsonEditorSettings,
): void {
  const embeds = Array.from(el.querySelectorAll<HTMLElement>(".internal-embed[src]"));
  for (const embed of embeds) {
    // Obsidian haengt bei `![[x.json|Alias]]` den Alias an `src`, bei `#Teil` den Teil; die Zerlegung und Aufloesung macht obsidian-kit `resolveLinkTarget`.
    const r = resolveLinkTarget(app, embed.getAttribute("src") ?? "", ctx.sourcePath, {
      extensions: JSON_EXTENSIONS,
    });
    if (!r.ok || r.subpath !== "") continue;
    const file = r.file;
    if ((file.stat?.size ?? 0) > MAX_EMBED_BYTES) continue;
    const lang: CodeblockLang = file.extension.toLowerCase() === "jsonc" ? "jsonc" : "json";
    void app.vault
      .cachedRead(file)
      .then((raw) => {
        // Nach dem Speichern einer BOM-Datei liefert Obsidians Cache den Text samt BOM.
        const text = withoutBom(raw);
        if (!embed.isConnected) return;
        embed.empty();
        embed.classList.add("json-file-embed");
        // Eingeklappt: nur die oberste Ebene steht offen, der Rest klappt der Leser selbst auf.
        renderJsonCodeblock(text, embed, ctx, { ...settings, autoCollapseDepth: 0 }, lang);
        const label = embed.querySelector(".json-codeblock-label");
        if (label)
          label.textContent = embed.querySelector(".is-error") ? `${file.name} · error` : file.name;
      })
      .catch(() => undefined);
  }
}
