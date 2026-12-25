// vendored from obsidian-kit@0.171.0, src/apps/json-editor/obsidian/SettingsTab.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { type App, PluginSettingTab, type Setting, type SettingDefinitionItem } from "obsidian";
import type { Plugin } from "obsidian";
import { installSettingsOverviewRefresh, settingsOverviewDefinitions, type SettingsArea } from "../../../kit-obsidian/settings-overview";
import { descRow, rawSettingItem } from "../../../kit-obsidian/setting-rows";
import { type SettingControlHost, settingBodyHost } from "../../../kit-obsidian/settings_walker";
import { getLang, t } from "../../../kit/i18n";
import { type LlmSettings, defaultLlmSettings } from "../../../kit/llm-settings";
import type { RepairService } from "./repair-service";

export interface JsonEditorSettings extends LlmSettings {
  defaultMode: "tree" | "source";
  indent: 2 | 4 | "\t";
  markerStyle: "modern" | "classic";
  autoCollapseDepth: number;
  validateAgainstSchema: boolean;
  companionSchemaSuffix: string;
}

/**
 * A companion-schema suffix must be a bare filename fragment, never a path:
 * no separators and no parent-dir traversal (audit 2.20). Kept lenient enough
 * to allow conventional forms like ".schema.json" and ".json-schema".
 */
export function isValidCompanionSuffix(suffix: string): boolean {
  return suffix.length > 0 && !/[/\\]/.test(suffix) && !suffix.includes("..");
}

export const DEFAULT_SETTINGS: JsonEditorSettings = {
  defaultMode: "tree",
  indent: 2,
  markerStyle: "modern",
  autoCollapseDepth: 2,
  validateAgainstSchema: false,
  companionSchemaSuffix: ".schema.json",
  ...defaultLlmSettings(),
};

interface PluginWithSettings extends Plugin {
  settings: JsonEditorSettings;
  saveSettings(): Promise<void>;
  repairService: RepairService;
}

/** Settings are declared once, as data: Obsidian draws `getSettingDefinitions()`, which is also what makes them appear in settings search.
 *  Rows with their own rendering (`render`) run again every time the tab is shown, so "last request" is current without a refresh hook. */
export class JsonEditorSettingsTab extends PluginSettingTab implements SettingControlHost {
  constructor(
    app: App,
    private settingsPlugin: PluginWithSettings,
  ) {
    super(app, settingsPlugin);
    installSettingsOverviewRefresh(this, () => this.areas());
  }

  /** Die Zeilen nach Bereichen: Fachbereiche „Editor“ und „Schema“, dann Verbindung (Reparatur per LLM; feste Namen und Texte aus dem Kit). */
  private areas(): SettingsArea[] {
    return [
      {
        kind: "fach",
        name: t("set.areaEditor"),
        desc: t("set.areaEditorDesc"),
        items: [
          {
            name: t("set.defaultMode"),
            desc: t("set.defaultModeDesc"),
            control: {
              type: "dropdown",
              key: "defaultMode",
              options: { tree: t("view.tree"), source: t("view.source") },
            },
          },
          {
            name: t("set.indent"),
            desc: t("set.indentDesc"),
            control: {
              type: "dropdown",
              key: "indent",
              options: { "2": t("set.indent2"), "4": t("set.indent4"), tab: t("set.indentTab") },
            },
          },
          {
            name: t("set.marker"),
            desc: t("set.markerDesc"),
            control: {
              type: "dropdown",
              key: "markerStyle",
              options: { modern: t("set.markerModern"), classic: t("set.markerClassic") },
            },
          },
          {
            name: t("set.autoCollapse"),
            desc: t("set.autoCollapseDesc"),
            // K5: natives Zahlenfeld mit Grenze; außerhalb speichert Obsidian nichts und das Feld behält die Eingabe. 0 ist gültig (alles eingeklappt), `defaultValue` also die Vorgabe.
            control: { type: "number", key: "autoCollapseDepth", min: 0, step: 1, defaultValue: DEFAULT_SETTINGS.autoCollapseDepth },
          },
        ],
      },
      {
        kind: "fach",
        name: t("set.areaSchema"),
        desc: t("set.areaSchemaDesc"),
        items: [
          {
            name: t("set.validate"),
            desc: t("set.validateDesc"),
            control: { type: "toggle", key: "validateAgainstSchema" },
          },
          {
            name: t("set.suffix"),
            desc: t("set.suffixDesc"),
            control: { type: "text", key: "companionSchemaSuffix" },
          },
        ],
      },
      {
        kind: "connection",
        // Endpunkte, Modell, Anfrage-Abschnitt (Sampling, Denken): alles aus der Kit-Verbindung.
        items: [
          descRow(t("set.repair"), t("set.repairDesc")),
          rawSettingItem({ render: (setting: Setting) => { this.renderConnection(setting); } }),
        ],
      },
    ];
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    // UI-STANDARD §8 „Hilfe-Zeile": als erstes Element, vor jeder Überschrift; die Übersicht setzt sie.
    return settingsOverviewDefinitions({ help: { repo: "json-editor" }, areas: this.areas(), lang: getLang() });
  }

  /** Eigener Host, weil die Verbindung ihren Container bei jedem Neuzeichnen leert. */
  private renderConnection(setting: Setting): void {
    this.settingsPlugin.repairService.llm.renderSettings(settingBodyHost(setting), {
      lang: getLang(),
    });
  }

  hide(): void {
    this.settingsPlugin.repairService.llm.hideSettings();
    super.hide();
  }

  getControlValue(key: string): unknown {
    const s = this.settingsPlugin.settings;
    switch (key) {
      case "defaultMode":
        return s.defaultMode;
      // The control speaks "tab"; the setting stores an actual tab character.
      case "indent":
        return s.indent === "\t" ? "tab" : String(s.indent);
      case "markerStyle":
        return s.markerStyle;
      case "autoCollapseDepth":
        return s.autoCollapseDepth;
      case "validateAgainstSchema":
        return s.validateAgainstSchema;
      case "companionSchemaSuffix":
        return s.companionSchemaSuffix;
      default:
        return undefined;
    }
  }

  /**
   * Invalid input is dropped rather than stored — a negative depth or a suffix
   * containing a path separator would be applied to every file that opens
   * afterwards, so the setting keeps its previous value instead.
   */
  setControlValue(key: string, value: unknown): void {
    const s = this.settingsPlugin.settings;
    switch (key) {
      case "defaultMode":
        s.defaultMode = value as "tree" | "source";
        break;
      case "indent":
        s.indent = value === "tab" ? "\t" : (Number.parseInt(String(value), 10) as 2 | 4);
        break;
      case "markerStyle":
        s.markerStyle = value as "modern" | "classic";
        break;
      case "autoCollapseDepth": {
        const n = Number.parseInt(String(value), 10);
        if (!Number.isFinite(n) || n < 0) return;
        s.autoCollapseDepth = n;
        break;
      }
      case "validateAgainstSchema":
        s.validateAgainstSchema = Boolean(value);
        break;
      case "companionSchemaSuffix": {
        const trimmed = String(value).trim();
        if (!isValidCompanionSuffix(trimmed)) return;
        s.companionSchemaSuffix = trimmed;
        break;
      }
      default:
        return;
    }
    void this.settingsPlugin.saveSettings();
  }
}
