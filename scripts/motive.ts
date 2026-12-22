/**
 * Zustaende der Aufnahmen, gemeinsam fuer die README-Bilder (`shots.ts`) und die Store-Aufnahmen (`listing.ts`): Datei oeffnen, Ansicht herstellen, zuruecksetzen.
 * Was davon ins Bild kommt (Ausschnitt, Groesse, Thema), entscheidet der jeweilige Treiber.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { type Cdp, openExisting, pollUntil, setPluginSetting } from "../../../tools/obsidian-cdp/cdp.js";
import type { Rect } from "../../../tools/obsidian-cdp/shot.js";

export const PLUGIN_ID = "json-editor";
export const REPO_NAME = "json-editor";
export const JSON_DATEI = "trailhead.json";
export const JSONC_DATEI = "tsconfig.jsonc";
export const NOTIZ = "Release notes.md";
const PADDING = 12;
/** Eigene, kurze Datei fuers Schema-Bild: in `trailhead.json` liegt die verletzte Regel
 *  so weit unten, dass entweder das Fehler-Banner oder die markierte Zeile aus dem
 *  Ausschnitt faellt — ein Bild, das seine eigene Aussage nicht mehr traegt. */
export const SCHEMA_DATEI = "deploy.json";

/** Eine Datei in der Plugin-Ansicht oeffnen und auf den fertig gerenderten Baum warten.
 *
 *  Gewartet wird auf den Baum, nicht auf „Datei ist aktiv": dazwischen liegt Obsidians
 *  asynchrones Oeffnen, und in dieser Luecke fotografiert man ein leeres Blatt. */
export async function oeffneJson(cdp: Cdp, pfad: string): Promise<boolean> {
  const ok = await cdp.evaluate<boolean>(`
    const file = app.vault.getAbstractFileByPath(${JSON.stringify(pfad)});
    if (!file) return false;
    // Ist die Datei BEREITS offen, laedt openFile() sie nicht neu — und alles, was am
    // Laden haengt (Companion-Schema, Modus, Zuruecksetzen), passiert dann nicht. Das
    // sah wie ein defektes Rezept aus: Einstellung gesetzt, Datei offen, kein Banner.
    // Der Umweg ueber eine andere Datei erzwingt den Ladeweg.
    const aktiv = app.workspace.getActiveFile();
    if (aktiv && aktiv.path === file.path) {
      const andere = app.vault.getFiles().find((f) => f.path !== file.path && f.extension === "md");
      const blatt = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
      if (andere && blatt) {
        await blatt.openFile(andere);
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    let leaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
    if (!leaf || !leaf.parent) leaf = app.workspace.getLeaf(true);
    await leaf.openFile(file);
    app.workspace.setActiveLeaf(leaf, { focus: true });
    return true;
  `);
  if (!ok) return false;
  const baum = await pollUntil<boolean>(
    cdp,
    `
      const view = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)?.view;
      if (!view || view.getViewType() !== ${JSON.stringify(`${PLUGIN_ID}-view`)}) return null;
      const rows = view.containerEl.querySelectorAll(".json-row").length;
      return rows > 0 ? true : null;
    `,
    15_000,
    300,
  );
  return baum === true;
}

/** Auf ein Element WARTEN, das sichtbar ist — dieselbe Sichtbarkeitsregel wie oben. */
export async function warteAufSichtbar(cdp: Cdp, selektor: string, frist = 8000): Promise<boolean> {
  const da = await pollUntil<boolean>(
    cdp,
    `
      const view = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)?.view;
      if (!view) return null;
      const el = [...view.containerEl.querySelectorAll(${JSON.stringify(selektor)})]
        .find((e) => e.getBoundingClientRect().width > 1);
      return el ? true : null;
    `,
    frist,
    250,
  );
  return da === true;
}

/** Ausschnitt des Blattes, aber nur so hoch wie sein INHALT.
 *
 *  Ein Blatt ist immer fensterhoch; ein kurzer Baum darin fuellt ein Drittel und der
 *  Rest ist Leere, die jede Pruefung besteht. Gemessen wird deshalb die Unterkante des
 *  letzten sichtbaren BLATT-Elements (ohne Element-Kinder) — Container tragen den Text
 *  aller Nachfahren und reichen bis unten, ihre Kante waere wieder die des Blattes.
 */
export async function inhaltBox(cdp: Cdp, padding = PADDING): Promise<Rect | null> {
  return cdp.evaluate<Rect | null>(`
    const leaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
    const wurzel = leaf?.containerEl ?? leaf?.view?.containerEl;
    if (!wurzel) return null;
    const r = wurzel.getBoundingClientRect();
    let unten = 0;
    for (const el of wurzel.querySelectorAll("*")) {
      if (el.children.length > 0) continue;
      const b = el.getBoundingClientRect();
      if (b.width < 1 || b.height < 1) continue;
      if (b.bottom > unten && b.bottom <= r.bottom) unten = b.bottom;
    }
    const p = ${padding};
    const hoehe = unten > r.top ? unten - r.top + p : r.height;
    return {
      x: Math.max(0, Math.round(r.left)),
      y: Math.max(0, Math.round(r.top)),
      width: Math.round(r.width),
      height: Math.round(Math.min(hoehe, r.height)),
    };
  `);
}

/** Zustand vor jedem Bild zuruecksetzen. Welcher Zustand zurueckbleibt, darf das
 *  naechste Bild nicht bestimmen: die Suche des Such-Bildes filterte im naechsten Motiv
 *  weiter, und das sah aus wie ein Fehlschlag des Rezepts (gemessen 2026-08-22). */
export async function zustandZuruecksetzen(cdp: Cdp): Promise<void> {
  // Der Auslieferungszustand, nicht der zuletzt gesetzte: das Schema-Bild schaltet die
  // Validierung ein, und ohne dieses Zuruecksetzen trugen ALLE folgenden Bilder das
  // Fehler-Banner — korrektes Verhalten, im falschen Motiv (gemessen 2026-08-22).
  await setPluginSetting(cdp, PLUGIN_ID, "validateAgainstSchema", false);
  await cdp
    .evaluate(`
      const view = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)?.view;
      const input = view?.containerEl?.querySelector(".json-search-input");
      if (input && input.value !== "") {
        input.value = "";
        input.dispatchEvent(new Event("input", { bubbles: true }));
        await new Promise((r) => setTimeout(r, 300));
      }
      // Der Brotkrumen zeigt den zuletzt angeklickten Pfad. Innerhalb DERSELBEN Datei
      // ist das richtig; fuers naechste Motiv ist es ein Rest, der wie ein Fehler aussieht.
      view?.breadcrumb?.setPath([]);
      for (const t of document.querySelectorAll(".tooltip")) t.remove();
      return true;
    `)
    .catch(() => undefined);
}

/** Echter Maus-Hover auf ein Element: `Input.dispatchMouseEvent` loest CSS-:hover aus,
 *  ein synthetisches JS-Event in Electron nicht. Der Zeiger bleibt danach dort stehen —
 *  wer ihn wegbewegt, nimmt den Hover-Zustand mit. */
export async function zeigerAuf(cdp: Cdp, selektor: string): Promise<boolean> {
  const punkt = await cdp.evaluate<{ x: number; y: number } | null>(`
    const view = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)?.view;
    const el = [...(view?.containerEl?.querySelectorAll(${JSON.stringify(selektor)}) ?? [])]
      .find((e) => e.getBoundingClientRect().width > 1);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + 40), y: Math.round(r.top + r.height / 2) };
  `);
  if (!punkt) return false;
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: punkt.x, y: punkt.y, buttons: 0 });
  // Lange genug fuer die Einblendung: die Aktionen liegen unter einer CSS-Transition,
  // und ein Bild mitten darin zeigt sie halbtransparent — was wie ein Rendering-Fehler
  // aussieht statt wie ein Hover-Zustand.
  await new Promise((r) => setTimeout(r, 900));
  return true;
}

/** Baum von `trailhead.json`, Zeiger auf der Zeile `version`: ihre Knoepfe sind sichtbar, der Brotkrumen zeigt den Pfad. */
export async function zeileMitKnoepfen(cdp: Cdp): Promise<boolean> {
  if (!(await oeffneJson(cdp, JSON_DATEI))) return false;
  // Eine Zeile aktiv setzen, damit der Brotkrumen den Pfad zeigt — das ist die
  // halbe Aussage der Zeile darueber.
  await cdp.evaluate(`
    const view = app.workspace.getMostRecentLeaf(app.workspace.rootSplit).view;
    const row = view.containerEl.querySelector('.json-row[data-path="version"]');
    row?.querySelector(".json-key")?.click();
    await new Promise((r) => setTimeout(r, 300));
    return true;
  `);
  // ECHTER Maus-Hover: die Zeilen-Aktionen haengen an CSS-:hover, das ein
  // synthetisches JS-Event in Electron nicht ausloest. Der Zeiger bleibt fuer die
  // Aufnahme stehen (siehe `zeigerHalten`) — wer ihn wegbewegt, nimmt den Zustand mit.
  // Eine Zeile OHNE verschachtelte Kinder: bei einem Container-Wert hovern Zeile und
  // Container gleichzeitig, und im Bild stehen zwei Aktionsgruppen nebeneinander.
  if (!(await zeigerAuf(cdp, '.json-row[data-path="version"]'))) return false;
  const sichtbar = await cdp.evaluate<number>(`
    const view = app.workspace.getMostRecentLeaf(app.workspace.rootSplit).view;
    return [...view.containerEl.querySelectorAll(".json-row-action")]
      .filter((e) => e.getBoundingClientRect().width > 1).length;
  `);
  if (!sichtbar) {
    console.log("      · keine sichtbaren Zeilen-Aktionen — Hover-Zustand pruefen");
    return false;
  }
  return true;
}

/** `tsconfig.jsonc` im Quelltext. */
export async function quelltextJsonc(cdp: Cdp): Promise<boolean> {
  // Bewusst die .jsonc-Datei: die Kommentare sind das, was diesen Modus interessant
  // macht, und ein Bild von reinem JSON zeigte nur Syntaxfarben.
  if (!(await oeffneJson(cdp, JSONC_DATEI))) return false;
  await cdp.evaluate(`
    const view = app.workspace.getMostRecentLeaf(app.workspace.rootSplit).view;
    view.toggleMode();
    await new Promise((r) => setTimeout(r, 700));
    return true;
  `);
  if (!(await warteAufSichtbar(cdp, ".cm-content"))) return false;
  return true;
}

/** Baum von `trailhead.json` mit einer Suche, ohne Angabe nach `distanceKm`. */
export async function sucheDistanz(cdp: Cdp, begriff = "distanceKm"): Promise<boolean> {
  if (!(await oeffneJson(cdp, JSON_DATEI))) return false;
  const treffer = await cdp.evaluate<number>(`
    const view = app.workspace.getMostRecentLeaf(app.workspace.rootSplit).view;
    const input = view.containerEl.querySelector(".json-search-input");
    if (!input) return 0;
    input.value = ${JSON.stringify(begriff)};
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 600));
    return view.containerEl.querySelectorAll(".json-match").length;
  `);
  if (!treffer) return false;
  return true;
}

/** `deploy.json` mit Schema-Pruefung: Meldung ueber dem Baum, verletzte Zeilen markiert. */
export async function schemaMeldung(cdp: Cdp): Promise<boolean> {
  // Opt-in: die Validierung ist im Auslieferungszustand AUS (Audit 1.3). Der Treiber
  // schaltet sie fuer dieses eine Bild ein und im Einstellungs-Bild wieder zurueck —
  // sonst zeigte die Einstellungsseite einen Wert, den der Treiber gesetzt hat.
  await setPluginSetting(cdp, PLUGIN_ID, "validateAgainstSchema", true);
  if (!(await oeffneJson(cdp, SCHEMA_DATEI))) return false;
  const fehler = await pollUntil<number>(
    cdp,
    `
      const view = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)?.view;
      if (!view) return null;
      const banner = [...view.containerEl.querySelectorAll(".json-schema-banner")]
        .find((e) => e.getBoundingClientRect().width > 1);
      const marken = view.containerEl.querySelectorAll(".json-row-error").length;
      return banner && marken > 0 ? marken : null;
    `,
    12_000,
    400,
  );
  if (!fehler) return false;
  return true;
}

/** Notiz „Release notes“ in der Leseansicht, der JSON-Block steht als Baum darin. */
export async function codeblockInNotiz(cdp: Cdp): Promise<boolean> {
  if (!(await openExisting(cdp, NOTIZ, "preview"))) return false;
  const da = await pollUntil<boolean>(
    cdp,
    `
      const preview = document.querySelector(".markdown-reading-view");
      if (!preview) return null;
      return preview.querySelectorAll(".json-codeblock .json-row").length > 0 ? true : null;
    `,
    15_000,
    400,
  );
  if (!da) return false;
  return true;
}

export const PLUGIN_DATEIEN = ["main.js", "manifest.json", "styles.css"];

function hash(pfad: string): string {
  return createHash("sha256").update(readFileSync(pfad)).digest("hex").slice(0, 12);
}

/** Vergleicht Arbeitsbaum und Vault. Der Skill nennt „nimmt gegen den ALTEN Code auf"
 *  seine teuerste Falle und ueberlaesst sie der Disziplin — ein Hash macht daraus eine
 *  Zusicherung, und der Lauf kostet Millisekunden. */
export function standAbgleich(repoRoot: string, vaultDir: string): string[] {
  const pluginDir = join(vaultDir, ".obsidian", "plugins", PLUGIN_ID);
  const abweichend: string[] = [];
  for (const datei of PLUGIN_DATEIEN) {
    const hier = join(repoRoot, datei);
    const dort = join(pluginDir, datei);
    if (!existsSync(hier)) return [`${datei} fehlt im Arbeitsbaum — erst \`npm run build\``];
    if (!existsSync(dort) || hash(hier) !== hash(dort)) abweichend.push(datei);
  }
  return abweichend;
}
