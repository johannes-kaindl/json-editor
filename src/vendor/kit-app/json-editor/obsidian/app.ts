// vendored from obsidian-kit@0.169.0, src/apps/json-editor/obsidian/app.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { settingsUnread } from "../../../kit-obsidian/external-settings";
import { Notice, type Plugin, type WorkspaceLeaf } from "obsidian";
import { mainMarkdownView } from "../../../kit-obsidian/main-markdown-view";
import { registerCliActions } from "../../../kit-obsidian/cli-actions";
import { t } from "../../../kit/i18n";
import { mergeSettings } from "../../../kit/settings";
import { loadLlmSettings } from "../../../kit/llm-settings";
import { type CollapseStates, capStates, recordFileState } from "../core/collapse-state";
import { renderJsonCodeblock } from "./CodeblockProcessor";
import { processJsonFileEmbeds } from "./FileEmbedProcessor";
import { JSON_VIEW_TYPE, JsonFileView } from "./JsonFileView";
import { DEFAULT_SETTINGS, type JsonEditorSettings, JsonEditorSettingsTab } from "./SettingsTab";
import { cliState, jsonCliActions } from "./cli";
import { repairAtCursor, repairFromBlock, repairFromFile } from "./repair-flow";
import { RepairService } from "./repair-service";

/** Was `mountJsonEditor` am Plugin-Objekt bereitstellt: die Naht für den Einstellungs-Tab, den GUI-Smoke, den Aufnahme-Treiber und die Tests. */
export interface JsonEditorSeam {
  settings: JsonEditorSettings;
  readonly repairService: RepairService;
  /** Die LLM-Anbindung der Reparatur (Kit-Verbindung). */
  readonly llm: RepairService["llm"];
  readonly collapseStates: CollapseStates;
  saveSettings(): Promise<void>;
  persist(): Promise<void>;
}

/** Der Zustand des Plugins und seine Verdrahtung mit Obsidian (Ansicht, Codeblöcke, Embeds, Befehle, Einstellungs-Tab, CLI, Dateiendungen). */
export class JsonEditorApp {
  settings: JsonEditorSettings = { ...DEFAULT_SETTINGS };
  private settingTab: JsonEditorSettingsTab | null = null;
  collapseStates: CollapseStates = {};
  private readonly extensions = { json: false, jsonc: false };
  readonly repairService: RepairService;

  constructor(private readonly plugin: Plugin) {
    this.repairService = new RepairService(
      plugin.app,
      plugin.manifest.id,
      () => this.settings,
      () => this.saveSettings(),
    );
  }

  /** Der eine Prüfweg für das Gespeicherte (Start und externe Änderung); die Einstellungen bleiben dasselbe Objekt, offene Ansichten halten es. */
  private readSettings(stored: { collapseState?: CollapseStates } | null): string[] {
    const { llm, dropped } = loadLlmSettings(stored);
    Object.assign(this.settings, mergeSettings(DEFAULT_SETTINGS, stored), llm);
    this.collapseStates = capStates(stored?.collapseState ?? {});
    return dropped;
  }

  /** data.json kam von außen (Sync): derselbe Prüfweg wie beim Start; abhängige Zustände und der Einstellungs-Tab ziehen nach. */
  reloadSettings(data: Record<string, unknown>): void {
    const dropped = this.readSettings(data);
    if (dropped.length > 0) console.warn("json-editor: request settings dropped", dropped);
    this.repairService.llm.invalidate();
    this.settingTab?.update();
  }

  async load(): Promise<void> {
    const plugin = this.plugin;
    // One read, two consumers: mergeSettings only picks up known setting keys,
    // so the collapse state has to be pulled out of the same payload by hand.
    const stored = (await plugin.loadData()) as { collapseState?: CollapseStates } | null;
    const dropped = this.readSettings(stored);
    if (dropped.length > 0) {
      new Notice(t("request.dropped", String(dropped.length)));
      console.warn("json-editor: request settings dropped", dropped);
    }
    // Nicht awaiten: onload darf nicht an einer Netz-Probe haengen. Die erste Aufloesung zieht
    // vorhandene Klartext-Schluessel in den Schluesselbund, auch wenn nie ein Tab geoeffnet wird.
    plugin.app.workspace.onLayoutReady(() => {
      void this.repairService.llm.resolve().catch(() => undefined);
    });
    const deps = { app: plugin.app, service: this.repairService, settings: () => this.settings };

    plugin.registerView(
      JSON_VIEW_TYPE,
      (leaf: WorkspaceLeaf) =>
        new JsonFileView(
          leaf,
          this.settings,
          {
            get: (filePath) => this.collapseStates[filePath]?.collapsed,
            set: (filePath, collapsedPaths) => {
              this.collapseStates = capStates(
                recordFileState(this.collapseStates, filePath, collapsedPaths, Date.now()),
              );
              // Der Stand entsteht beim Schließen oder Wechseln der Datei, nicht durch eine Einstellung: war data.json beim Start nicht lesbar, ersetzt er sie nicht.
              if (!settingsUnread(this.plugin)) void this.persist();
            },
          },
          (req) => repairFromFile(deps, req),
        ),
    );

    plugin.registerMarkdownCodeBlockProcessor("json", (src, el, ctx) =>
      renderJsonCodeblock(src, el, ctx, this.settings, "json", (b) =>
        repairFromBlock(deps, { ...b, ctx }),
      ),
    );

    plugin.registerMarkdownCodeBlockProcessor("jsonc", (src, el, ctx) =>
      renderJsonCodeblock(src, el, ctx, this.settings, "jsonc", (b) =>
        repairFromBlock(deps, { ...b, ctx }),
      ),
    );

    // `![[Datei.json]]` im Lesemodus: der Inhalt als eingeklappter Baum statt des Datei-Chips.
    plugin.registerMarkdownPostProcessor((el, ctx) =>
      processJsonFileEmbeds(plugin.app, el, ctx, this.settings),
    );

    this.settingTab = new JsonEditorSettingsTab(plugin.app, plugin as Plugin & JsonEditorSeam);
    plugin.addSettingTab(this.settingTab);

    plugin.addCommand({
      id: "repair-codeblock",
      name: t("cmd.repairCodeblock"),
      checkCallback: (checking: boolean) => {
        // Der aktive Editor (auch in einer Canvas-Karte), sonst die Notiz hinter einer fokussierten Seitenleiste.
        const active = plugin.app.workspace.activeEditor;
        const main = active?.editor ? null : mainMarkdownView(plugin.app);
        const editor = active?.editor ?? main?.editor ?? null;
        const host = active?.editor ? active : (main?.view ?? null);
        if (!editor || !host) return false;
        if (!checking) repairAtCursor(deps, editor, host);
        return true;
      },
    });

    plugin.addCommand({
      id: "focus-search",
      name: t("cmd.focusSearch"),
      checkCallback: (checking: boolean) => {
        const view = plugin.app.workspace.getActiveViewOfType(JsonFileView);
        if (!view) return false;
        if (!checking) view.focusSearch();
        return true;
      },
    });

    plugin.addCommand({
      id: "undo-edit",
      name: t("cmd.undoEdit"),
      checkCallback: (checking: boolean) => {
        const view = plugin.app.workspace.getActiveViewOfType(JsonFileView);
        if (!view || !view.canUndo()) return false;
        if (!checking) view.undo();
        return true;
      },
    });

    plugin.addCommand({
      id: "redo-edit",
      name: t("cmd.redoEdit"),
      checkCallback: (checking: boolean) => {
        const view = plugin.app.workspace.getActiveViewOfType(JsonFileView);
        if (!view || !view.canRedo()) return false;
        if (!checking) view.redo();
        return true;
      },
    });

    plugin.addCommand({
      id: "toggle-tree-source",
      name: t("cmd.toggleTreeSource"),
      // No default *command* hotkey (those are global and would shadow the core
      // "Toggle reading view"). Mod+E is instead handled by the view-local Scope
      // in JsonFileView (active only in JSON views, so it never overrides the
      // core binding elsewhere). This command stays for the palette + custom rebinding.
      checkCallback: (checking: boolean) => {
        const view = plugin.app.workspace.getActiveViewOfType(JsonFileView);
        if (!view) return false;
        if (!checking) view.toggleMode();
        return true;
      },
    });

    // No default hotkeys (audit 2.1) — these stay palette-only until the user
    // binds them, so they never shadow a core Obsidian binding.
    plugin.addCommand({
      id: "collapse-all",
      name: t("cmd.collapseAll"),
      checkCallback: (checking: boolean) => {
        const view = plugin.app.workspace.getActiveViewOfType(JsonFileView);
        if (!view) return false;
        if (!checking) view.collapseAll();
        return true;
      },
    });

    plugin.addCommand({
      id: "expand-all",
      name: t("cmd.expandAll"),
      checkCallback: (checking: boolean) => {
        const view = plugin.app.workspace.getActiveViewOfType(JsonFileView);
        if (!view) return false;
        if (!checking) view.expandAll();
        return true;
      },
    });

    plugin.addCommand({
      id: "collapse-to-default-depth",
      name: t("cmd.collapseToDefaultDepth"),
      checkCallback: (checking: boolean) => {
        const view = plugin.app.workspace.getActiveViewOfType(JsonFileView);
        if (!view) return false;
        if (!checking) view.collapseToDefaultDepth();
        return true;
      },
    });

    plugin.addCommand({
      id: "go-to-path",
      name: t("cmd.goToPath"),
      checkCallback: (checking: boolean) => {
        const view = plugin.app.workspace.getActiveViewOfType(JsonFileView);
        if (!view) return false;
        if (!checking) view.openGoToPath(plugin.app);
        return true;
      },
    });

    // The commands at the Obsidian CLI (`json-editor:status` and the actions of `obsidian/cli.ts`); nothing on an app without the API.
    registerCliActions(
      plugin,
      jsonCliActions(
        () => this.settings,
        (source, errorMessage, lang) => this.repairService.run(source, errorMessage, lang),
      ),
      {
        state: () =>
          cliState(this.settings, {
            extensions: this.extensions,
            collapseStatesStored: Object.keys(this.collapseStates).length,
            viewOpen: plugin.app.workspace.getLeavesOfType(JSON_VIEW_TYPE).length > 0,
          }),
      },
    );

    // Claim the .json file extension LAST and guard it: registerExtensions
    // throws hard if another plugin already handles .json. An uncaught throw
    // would abort onload and take down everything registered above, so we
    // degrade gracefully — the view + code-block rendering keep working.
    try {
      plugin.registerExtensions(["json"], JSON_VIEW_TYPE);
      this.extensions.json = true;
    } catch {
      new Notice(t("main.extTaken", ".json"));
    }
    // Separate try/catch so a .jsonc collision doesn't skip the .json claim
    // (and vice versa) — each extension degrades independently.
    try {
      plugin.registerExtensions(["jsonc"], JSON_VIEW_TYPE);
      this.extensions.jsonc = true;
    } catch {
      new Notice(t("main.extTaken", ".jsonc"));
    }
  }

  /**
   * The ONE place that writes data.json. saveData() replaces the whole file, so
   * settings and collapse state must always be written together — writing either
   * one alone would silently drop the other.
   */
  async persist(): Promise<void> {
    await this.plugin.saveData({ ...this.settings, collapseState: this.collapseStates });
  }

  async saveSettings(): Promise<void> {
    await this.persist();
  }
}
