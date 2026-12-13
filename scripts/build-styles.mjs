#!/usr/bin/env node
// Erzeugt styles.css aus den vendorten CSS-Konstanten: erst die eigenen Regeln der App (JSON_EDITOR_CSS), danach die Kit-Bausteine, die sie zeichnet. Das Kit injiziert kein CSS.
// Aufruf: `npm run styles` (nach jedem Neu-Vendoring); `tests/wiring.test.ts` vergleicht styles.css damit. Die Konstanten sind reine Literale (Kit-Wächter), deshalb genügt der Text zwischen den Backticks.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCES = [
  ["src/vendor/kit-app/json-editor/css.ts", "JSON_EDITOR_CSS"],
  ["src/vendor/kit-obsidian/collapsible.ts", "COLLAPSIBLE_CSS"],
  ["src/vendor/kit-obsidian/endpoint-list.ts", "ENDPOINT_LIST_CSS"],
  ["src/vendor/kit-obsidian/request-section.ts", "REQUEST_SECTION_CSS"],
  ["src/vendor/kit-obsidian/redline.ts", "REDLINE_CSS"],
  ["src/vendor/kit-obsidian/status-indicator.ts", "STATUS_INDICATOR_CSS"],
  ["src/vendor/kit-obsidian/settings-overview.ts", "SETTINGS_OVERVIEW_CSS"],
  ["src/vendor/kit-obsidian/setting-body-host.ts", "SETTING_BODY_HOST_CSS"],
  ["src/vendor/kit-obsidian/copy-button.ts", "COPY_BUTTON_CSS"],
  ["src/vendor/kit-obsidian/action-notice.ts", "ACTION_NOTICE_CSS"],
];

// Angleich bis zur App in obsidian-kit: `createCopyButton` baut ein `clickable-icon`, die Nachbarn der Baumzeile (T, Stift, X) sind Obsidians
// normale Knöpfe. Ohne diese Regel ist der Kopier-Knopf 20 statt 30 px hoch und sitzt 5 px höher (gemessen 1.15.1). Gehört nach `json-editor/css.ts` im Kit.
const ROW_BUTTON_CSS = `
.json-tree-root .json-row .json-copy-btn {
  height: var(--input-height);
  background-color: var(--interactive-normal);
  box-shadow: var(--input-shadow);
  color: var(--text-normal);
}
`;

export function buildStyles() {
  const blocks = SOURCES.map(([file, name]) => {
    const m = new RegExp(`export const ${name}(?::\\s*string)? = \`([^\`]*)\``).exec(
      readFileSync(join(ROOT, file), "utf8"),
    );
    if (!m) throw new Error(`${name} fehlt in ${file}`);
    return `/* ── ${name} (${file}) ── */\n${m[1].trim()}`;
  });
  blocks.push(`/* ── ROW_BUTTON_CSS (scripts/build-styles.mjs) ── */\n${ROW_BUTTON_CSS.trim()}`);
  return `/* Erzeugt von scripts/build-styles.mjs aus den vendorten CSS-Konstanten — nicht hier ändern, die Quelle liegt in obsidian-kit. Nur Theme-Variablen (UI-STANDARD §3). */\n\n${blocks.join("\n\n")}\n`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  writeFileSync(join(ROOT, "styles.css"), buildStyles());
