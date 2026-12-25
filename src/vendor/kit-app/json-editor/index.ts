// vendored from obsidian-kit@0.171.0, src/apps/json-editor/index.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** JSON Editor als App im Kit (Welle 42): `.json`- und `.jsonc`-Dateien als Baum oder Quelltext ansehen und bearbeiten, Codeblöcke und Embeds in Notizen darstellen, kaputte Blöcke per LLM reparieren, Befehle am Obsidian-CLI.
 *  Das Plugin im Repo trägt nur Manifest, `main.ts` (Klasse `extends Plugin`, ruft `mountJsonEditor`), `styles.css` (erzeugt aus `JSON_EDITOR_CSS` und den Kit-Konstanten) und Doku.
 *  Kein Export über das Haupt-Barrel; vendort wird `src/apps/json-editor/` über `tools/kit-sync` nach `src/vendor/kit-app/json-editor/`. */
import type { Plugin } from "obsidian";
import { initPluginLanguage } from "../../kit-obsidian/plugin-language";
import { JsonEditorApp } from "./obsidian/app";
import { JSON_EDITOR_STRINGS } from "./strings";
import { watchExternalSettings } from "../../kit-obsidian/external-settings";

export { JsonEditorApp, type JsonEditorSeam } from "./obsidian/app";
export { DEFAULT_SETTINGS, type JsonEditorSettings } from "./obsidian/SettingsTab";
export { JSON_VIEW_TYPE } from "./obsidian/JsonFileView";
export { JSON_EDITOR_STRINGS_EN, JSON_EDITOR_STRINGS_DE } from "./strings";

/** Registriert Texte, lädt Einstellungen und Faltzustand und meldet Ansicht, Codeblock- und Embed-Darstellung, Einstellungs-Tab, Befehle, CLI-Aktionen und die Dateiendungen an. Aufrufort: `onload`. */
export async function mountJsonEditor(plugin: Plugin): Promise<JsonEditorApp> {
  // Die Sprache vor jedem sichtbaren Text: Obsidian liest Befehlsnamen nur beim Registrieren.
  initPluginLanguage({ strings: JSON_EDITOR_STRINGS });
  const app = new JsonEditorApp(plugin);
  Object.defineProperties(plugin, {
    settings: {
      get: () => app.settings,
      set: (v: JsonEditorApp["settings"]) => {
        app.settings = v;
      },
      configurable: true,
    },
    repairService: { get: () => app.repairService, configurable: true },
    llm: { get: () => app.repairService.llm, configurable: true },
    collapseStates: { get: () => app.collapseStates, configurable: true },
    saveSettings: { value: () => app.saveSettings(), writable: true, configurable: true },
    persist: { value: () => app.persist(), writable: true, configurable: true },
  });
  // Vor dem ersten loadData: Sync vom anderen Gerät neu einlesen (Kit `external-settings`).
  const external = watchExternalSettings(plugin, () => [app.settings, app.collapseStates], (data) => app.reloadSettings(data));
  await external.start(() => app.load());
  return app;
}
