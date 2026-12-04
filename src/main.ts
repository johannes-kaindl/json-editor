import { Notice, Plugin, type WorkspaceLeaf } from "obsidian";
import "./i18n/strings";
import { type CollapseStates, capStates, recordFileState } from "./core/collapse-state";
import { renderJsonCodeblock } from "./obsidian/CodeblockProcessor";
import { processJsonFileEmbeds } from "./obsidian/FileEmbedProcessor";
import { JSON_VIEW_TYPE, JsonFileView } from "./obsidian/JsonFileView";
import {
  DEFAULT_SETTINGS,
  type JsonEditorSettings,
  JsonEditorSettingsTab,
} from "./obsidian/SettingsTab";
import { cliState, jsonCliActions } from "./obsidian/cli";
import { repairAtCursor, repairFromBlock, repairFromFile } from "./obsidian/repair-flow";
import { RepairService } from "./obsidian/repair-service";
import { registerCliActions } from "./vendor/kit-obsidian/cli-actions";
import type { LlmConnection } from "./vendor/kit-obsidian/llm-connection";
import { initPluginLanguage } from "./vendor/kit-obsidian/plugin-language";
import { t } from "./vendor/kit/i18n";
import { loadLlmSettings } from "./vendor/kit/llm-settings";
import { mergeSettings } from "./vendor/kit/settings";

export default class JsonEditorPlugin extends Plugin {
  settings: JsonEditorSettings = { ...DEFAULT_SETTINGS };
  private collapseStates: CollapseStates = {};
  private settingTab: JsonEditorSettingsTab | null = null;
  private readonly extensions = { json: false, jsonc: false };
  readonly repairService = new RepairService(
    this.app,
    this.manifest.id,
    () => this.settings,
    () => this.saveSettings(),
  );

  /** Die LLM-Anbindung der Reparatur (Kit-Verbindung). */
  get llm(): LlmConnection {
    return this.repairService.llm;
  }

  async onload() {
    initPluginLanguage();
    // One read, two consumers: mergeSettings only picks up known setting keys,
    // so the collapse state has to be pulled out of the same payload by hand.
    const stored = (await this.loadData()) as { collapseState?: CollapseStates } | null;
    const { llm, dropped } = loadLlmSettings(stored);
    this.settings = { ...mergeSettings(DEFAULT_SETTINGS, stored), ...llm };
    this.collapseStates = capStates(stored?.collapseState ?? {});
    if (dropped.length > 0) {
      new Notice(t("request.dropped", String(dropped.length)));
      console.warn("json-editor: request settings dropped", dropped);
    }
    // Nicht awaiten: onload darf nicht an einer Netz-Probe haengen. Die erste Aufloesung zieht
    // vorhandene Klartext-Schluessel in den Schluesselbund, auch wenn nie ein Tab geoeffnet wird.
    this.app.workspace.onLayoutReady(() => {
      void this.llm.resolve().catch(() => undefined);
    });
    const deps = { app: this.app, service: this.repairService, settings: () => this.settings };

    this.registerView(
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
              void this.persist();
            },
          },
          (req) => repairFromFile(deps, req),
        ),
    );

    this.registerMarkdownCodeBlockProcessor("json", (src, el, ctx) =>
      renderJsonCodeblock(src, el, ctx, this.settings, "json", (b) =>
        repairFromBlock(deps, { ...b, ctx }),
      ),
    );

    this.registerMarkdownCodeBlockProcessor("jsonc", (src, el, ctx) =>
      renderJsonCodeblock(src, el, ctx, this.settings, "jsonc", (b) =>
        repairFromBlock(deps, { ...b, ctx }),
      ),
    );

    // `![[Datei.json]]` im Lesemodus: der Inhalt als eingeklappter Baum statt des Datei-Chips.
    this.registerMarkdownPostProcessor((el, ctx) =>
      processJsonFileEmbeds(this.app, el, ctx, this.settings),
    );

    this.settingTab = new JsonEditorSettingsTab(this.app, this);
    this.addSettingTab(this.settingTab);

    this.addCommand({
      id: "repair-codeblock",
      name: t("cmd.repairCodeblock"),
      editorCallback: (editor) => {
        repairAtCursor(deps, editor);
      },
    });

    this.addCommand({
      id: "focus-search",
      name: t("cmd.focusSearch"),
      checkCallback: (checking: boolean) => {
        const view = this.app.workspace.getActiveViewOfType(JsonFileView);
        if (!view) return false;
        if (!checking) view.focusSearch();
        return true;
      },
    });

    this.addCommand({
      id: "undo-edit",
      name: t("cmd.undoEdit"),
      checkCallback: (checking: boolean) => {
        const view = this.app.workspace.getActiveViewOfType(JsonFileView);
        if (!view || !view.canUndo()) return false;
        if (!checking) view.undo();
        return true;
      },
    });

    this.addCommand({
      id: "redo-edit",
      name: t("cmd.redoEdit"),
      checkCallback: (checking: boolean) => {
        const view = this.app.workspace.getActiveViewOfType(JsonFileView);
        if (!view || !view.canRedo()) return false;
        if (!checking) view.redo();
        return true;
      },
    });

    this.addCommand({
      id: "toggle-tree-source",
      name: t("cmd.toggleTreeSource"),
      // No default *command* hotkey (those are global and would shadow the core
      // "Toggle reading view"). Mod+E is instead handled by the view-local Scope
      // in JsonFileView (active only in JSON views, so it never overrides the
      // core binding elsewhere). This command stays for the palette + custom rebinding.
      checkCallback: (checking: boolean) => {
        const view = this.app.workspace.getActiveViewOfType(JsonFileView);
        if (!view) return false;
        if (!checking) view.toggleMode();
        return true;
      },
    });

    // No default hotkeys (audit 2.1) — these stay palette-only until the user
    // binds them, so they never shadow a core Obsidian binding.
    this.addCommand({
      id: "collapse-all",
      name: t("cmd.collapseAll"),
      checkCallback: (checking: boolean) => {
        const view = this.app.workspace.getActiveViewOfType(JsonFileView);
        if (!view) return false;
        if (!checking) view.collapseAll();
        return true;
      },
    });

    this.addCommand({
      id: "expand-all",
      name: t("cmd.expandAll"),
      checkCallback: (checking: boolean) => {
        const view = this.app.workspace.getActiveViewOfType(JsonFileView);
        if (!view) return false;
        if (!checking) view.expandAll();
        return true;
      },
    });

    this.addCommand({
      id: "collapse-to-default-depth",
      name: t("cmd.collapseToDefaultDepth"),
      checkCallback: (checking: boolean) => {
        const view = this.app.workspace.getActiveViewOfType(JsonFileView);
        if (!view) return false;
        if (!checking) view.collapseToDefaultDepth();
        return true;
      },
    });

    this.addCommand({
      id: "go-to-path",
      name: t("cmd.goToPath"),
      checkCallback: (checking: boolean) => {
        const view = this.app.workspace.getActiveViewOfType(JsonFileView);
        if (!view) return false;
        if (!checking) view.openGoToPath(this.app);
        return true;
      },
    });

    // The commands at the Obsidian CLI (`json-editor:status` and the actions of `obsidian/cli.ts`); nothing on an app without the API.
    registerCliActions(
      this,
      jsonCliActions(() => this.settings),
      {
        state: () =>
          cliState(this.settings, {
            extensions: this.extensions,
            collapseStatesStored: Object.keys(this.collapseStates).length,
            viewOpen: this.app.workspace.getLeavesOfType(JSON_VIEW_TYPE).length > 0,
          }),
      },
    );

    // Claim the .json file extension LAST and guard it: registerExtensions
    // throws hard if another plugin already handles .json. An uncaught throw
    // would abort onload and take down everything registered above, so we
    // degrade gracefully — the view + code-block rendering keep working.
    try {
      this.registerExtensions(["json"], JSON_VIEW_TYPE);
      this.extensions.json = true;
    } catch {
      new Notice(t("main.extTaken", ".json"));
    }
    // Separate try/catch so a .jsonc collision doesn't skip the .json claim
    // (and vice versa) — each extension degrades independently.
    try {
      this.registerExtensions(["jsonc"], JSON_VIEW_TYPE);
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
  private async persist(): Promise<void> {
    await this.saveData({ ...this.settings, collapseState: this.collapseStates });
  }

  async saveSettings(): Promise<void> {
    await this.persist();
  }
}
