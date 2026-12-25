// vendored from obsidian-kit@0.171.0, src/obsidian/setting-rows.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { SettingControl, SettingDefinitionItem, SettingDefinitionRender } from "obsidian";

/** Typ-Brücke für Einstellungs-Zeilen: der strenge Typ von Obsidian verlangt je Art andere Felder (eine `render`-Zeile darf kein `control` haben, `name` ist Pflicht).
 *
 *  Träger (gelesen am 2026-12-13): protocol-droid, filename-sanitizer, lingotuner, transmute, drawpad, json-editor, paperize, llm-lab (`obsidian/settings-tab.ts`, je eigenes `raw` oder `as unknown as`).
 *  Bestes Exemplar ist protocol-droids typisiertes `ItemDef`; die Varianten mit `def: object` prüften nichts, dafür stand nirgends ein Grund.
 *  Gegenüber dem Exemplar ist `RawSettingItem` um die Felder der anderen Träger weiter: `desc` als Fragment, `visible`, Regler-Optionen (`min`, `max`, `options` …). */
export interface RawSettingItem {
  name?: string;
  desc?: string | DocumentFragment;
  visible?: boolean | (() => boolean);
  control?: SettingControl | { type: string; key: string };
  render?: SettingDefinitionRender["render"];
}

/** Gibt `def` unverändert als `SettingDefinitionItem` zurück; der Compiler prüft vorher Feldnamen und Grundtypen.
 *  @example rawSettingItem({ name: t("device"), render: (s) => { this.renderDevice(s); } }) */
export function rawSettingItem(def: RawSettingItem): SettingDefinitionItem {
  return def as unknown as SettingDefinitionItem;
}

/** Eine Zeile ohne Regler (Hinweis, Erklärung): als `render`-Hatch, weil der native Renderer eine Zeile ohne Regler stillschweigend überspringt
 *  (belegt an yijing-oracle 2026-08-16). Ein Text steht zusätzlich als `desc` in der Definition, damit die Einstellungssuche ihn findet;
 *  eine Funktion wird erst beim Zeichnen ausgewertet (für Stände und für Fragmente, die sich nur einmal einhängen lassen).
 *  @example descRow(t("location.name"), () => t("location.desc", folder)) */
export function descRow(name: string, desc: string | (() => string | DocumentFragment)): SettingDefinitionItem {
  return rawSettingItem({
    name,
    ...(typeof desc === "string" ? { desc } : {}),
    render: (setting) => { setting.setDesc(typeof desc === "string" ? desc : desc()); },
  });
}
