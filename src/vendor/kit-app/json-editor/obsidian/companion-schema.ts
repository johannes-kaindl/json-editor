// vendored from obsidian-kit@0.169.0, src/apps/json-editor/obsidian/companion-schema.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Which schema file belongs to a data file: the sibling of `name.json` with the suffix of the settings. The file view and the CLI ask here.
import { type App, type TFile, normalizePath } from "obsidian";

/** `null` for anything but a lower-case `.json` path and when there is no such file. */
export function companionSchemaFile(app: App, path: string, suffix: string): TFile | null {
  if (!path.endsWith(".json")) return null;
  return app.vault.getFileByPath(normalizePath(path.slice(0, -".json".length) + suffix));
}
