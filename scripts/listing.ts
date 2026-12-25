/**
 * Aufnahmen fuer die Store-Bilder und den README-Clip: dunkel, ohne Seitenleisten, am Desktop mit 200 % Zoom, am Telefon in der Mobil-Emulation.
 * Die README-Bilder bleiben bei `shots.ts`; die Zustaende teilen sich beide ueber `motive.ts`. Vertrag: `docs/images/README.md` § Store listing.
 * Gemeinsame Schritte (dunkel, Fenstermass, Herkunft, Bild samt JSON): `tools/obsidian-cdp/listing.ts` im Dach.
 *
 * ```bash
 * npm run build && npm run shots -- --setup
 * # Zweitinstanz mit eigenem Profil und Port starten, Lock holen (Kopf von `shots.ts`), Arbeitsbaum committet
 * npm run listing -- --port <port> [--only ergebnis,ergebnis-mobil,jsonc-baum]
 * ```
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { argv, cwd, exit } from "node:process";

import { type Cdp, attachTo, bereiteInstanzVor, closeExtraLeaves, requireVisible } from "../../../tools/obsidian-cdp/cdp.js";
import { mobilAus, mobilEin } from "../../../tools/obsidian-cdp/chat-layout.js";
import { bereichSetzen, dunkelBereit, herkunftAus, nimmMotiv, sequenzSchrift, type Herkunft, type Motiv } from "../../../tools/obsidian-cdp/listing.js";
import type { Schritt } from "../../../tools/obsidian-cdp/sequenz.js";
import { aufnehmen, ergebnisSchreiben } from "../../../tools/obsidian-cdp/sequenz-aufnahme.js";
import type { Rect } from "../../../tools/obsidian-cdp/shot.js";
import { stagingVaultDir } from "../../../tools/obsidian-cdp/vault.js";
import { codeblockInNotiz, JSON_DATEI, JSONC_DATEI, oeffneJson, PLUGIN_ID, quelltextJsonc, REPO_NAME, schemaMeldung, standAbgleich, sucheDistanz, zeileMitKnoepfen, zustandZuruecksetzen } from "./motive.js";

const OUT_DIR = "out/listing";
const FIXTURE = "docs/images/fixture/notes";
/** Kuerzere Fassungen einiger Fixture-Dateien, nur fuer die Standbilder: In die Kaesten der Store-Bilder passen bei lesbarer Schrift rund 20 Zeichen je Zeile. */
const KURZFASSUNG = "docs/images/fixture/listing";
/** Standbilder am Desktop: Zoom 1 und vier Bildpunkte je CSS-Pixel. Mit 200 % Zoom und Dichte 2 entstehen gleich grosse Bilder, das Fenster muesste aber doppelt so hoch sein und passt nicht auf jeden Bildschirm (macOS begrenzt die Hoehe). */
const DICHTE = 4;
/** Breite und Hoehe des Blatts in CSS-Pixeln. Breiter als der Kasten im fertigen Bild (326 × 340 fuellen dort 652 × 680 Bildpunkte): schmaler laufen Knoepfe und Werte aus dem Blatt; den Ausschnitt waehlt clipwerk. */
const BLATT = [420, 340] as const;
/** `bedienung`: breiter, sonst stehen die Knoepfe der Zeile rechts neben dem Blatt. */
const BLATT_ZEILE = [520, 400] as const;
/** iPhone Pro Max. Bis 1.29.0 brach die Werkzeugleiste in der Emulation bei 402 × 874 um; seit 1.29.1 passt sie auch bei 390 Punkten in eine Zeile (336 von 350, Smoke M1). */
const TELEFON: Rect = { x: 0, y: 0, width: 440, height: 956 };
/** Sequenz: 800 × 340 CSS-Pixel bei 150 %. Hoeher darf das Blatt nicht sein, sonst faellt die Baumzeile (13 px) im Clip unter 26 px (Fensterhoehe dort 688). */
const SEQUENZ = { name: "jsonc-baum", zoom: 1.5, breite: 1200, hoehe: 510, dichte: 2 };
const KOMMENTARE = ["// Comments survive tree edits", "// Strict mode is on deliberately", "/* Anything outside src/ is built separately. */"];

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const flag = (name: string): string | undefined => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};

type Zustand = (cdp: Cdp) => Promise<boolean>;
const ZEILE = '.json-row[data-path="version"]';
const EINGABE = "input.json-inline-edit";

const baum = (datei: string): Zustand => (cdp) => oeffneJson(cdp, datei);

/** Am Telefon ist das Suchfeld eingeklappt; der Knopf oeffnet es wie fuer den Nutzer. */
const sucheMobil: Zustand = async (cdp) => {
  if (!(await sucheDistanz(cdp))) return false;
  return cdp.evaluate<boolean>(`
    const knopf = [...document.querySelectorAll(".json-search-toggle")].find((e) => e.getBoundingClientRect().width > 1);
    if (knopf && knopf.getAttribute("aria-pressed") !== "true") knopf.click();
    document.activeElement?.blur?.();
    await new Promise((r) => setTimeout(r, 500));
    return document.querySelectorAll(".json-match").length > 0;
  `);
};

/** Zeile mit Knoepfen, ihr Wert ist zum Aendern offen; die Knoepfe muessen deckend und innerhalb des Blatts stehen, sonst zeigt das Bild nur die Einfaerbung der Zeile. */
const knoepfe: Zustand = async (cdp) => {
  if (!(await zeileMitKnoepfen(cdp))) return false;
  const lage = await cdp.evaluate<{ ok: boolean; text: string }>(`
    const zeile = document.querySelector(${JSON.stringify(ZEILE)});
    const rechts = app.workspace.activeLeaf.view.contentEl.getBoundingClientRect().right;
    const k = [...zeile.querySelectorAll(".json-row-action")].map((e) => { const r = e.getBoundingClientRect(); return { t: e.textContent, x: Math.round(r.x), y: Math.round(r.y), r: Math.round(r.right), o: getComputedStyle(e.parentElement).opacity, f: getComputedStyle(e).color }; });
    return { ok: zeile.matches(":hover") && k.length > 0 && k.every((b) => b.o === "1" && b.r <= rechts), text: JSON.stringify({ hover: zeile.matches(":hover"), rechts, k }) };
  `);
  console.log(`      · Knoepfe: ${lage.text}`);
  if (!lage.ok) return false;
  // Der Wert wird wie vom Nutzer geaendert: Klick, neuer Text. Kein Enter, die Fixture bleibt, wie sie ist.
  const p = await cdp.evaluate<{ x: number; y: number }>(`const r = document.querySelector(${JSON.stringify(`${ZEILE} .json-string`)}).getBoundingClientRect(); return { x: r.x + 20, y: r.y + r.height / 2 };`);
  const m = { x: p.x, y: p.y, button: "left", clickCount: 1 };
  await cdp.send("Input.dispatchMouseEvent", { ...m, type: "mousePressed" });
  await cdp.send("Input.dispatchMouseEvent", { ...m, type: "mouseReleased" });
  await sleep(400);
  await cdp.send("Input.insertText", { text: "2.5.0" });
  await sleep(300);
  return cdp.evaluate<boolean>(`return document.querySelector(${JSON.stringify(EINGABE)})?.value === "2.5.0";`);
};

/** Langes Druecken auf die Zeile `version` als echte Touch-Geste; das Menue ist der Ersatz fuer die Knoepfe je Zeile. */
const menueMobil: Zustand = async (cdp) => {
  if (!(await oeffneJson(cdp, JSON_DATEI))) return false;
  const p = await cdp.evaluate<{ x: number; y: number }>(`
    const r = document.querySelector(${JSON.stringify(ZEILE)}).getBoundingClientRect();
    return { x: Math.round(r.left + 40), y: Math.round(r.top + r.height / 2) };
  `);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [p] });
  await sleep(900);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await sleep(700);
  const offen = (): Promise<boolean> => cdp.evaluate<boolean>(`return [...document.querySelectorAll(".menu .menu-item")].some((e) => e.getBoundingClientRect().height > 1);`);
  if (await offen()) return true;
  // Loest die Emulation aus dem Halten kein `contextmenu` aus, tut es der Rechtsklick: dasselbe Ereignis, dasselbe Menue.
  console.log("      · langes Druecken ohne Menue, nehme den Rechtsklick");
  await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", ...p, button: "right", clickCount: 1 });
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...p, button: "right", clickCount: 1 });
  await sleep(700);
  return offen();
};

interface Vorlage { name: string; hauptstelle: string; desktop: Zustand; mobil: Zustand; mobilStelle?: string; zeiger?: boolean; blatt?: readonly [number, number] }
const QUELLZEILE = ".workspace-leaf.mod-active .cm-line";
const VORLAGEN: Vorlage[] = [
  { name: "ergebnis", hauptstelle: ".json-row", desktop: baum(JSON_DATEI), mobil: baum(JSON_DATEI) },
  { name: "vorher", hauptstelle: QUELLZEILE, desktop: quelltextJsonc, mobil: quelltextJsonc },
  { name: "nachher", hauptstelle: ".json-row", desktop: baum(JSONC_DATEI), mobil: baum(JSONC_DATEI) },
  { name: "suche", hauptstelle: ".json-match", desktop: (cdp) => sucheDistanz(cdp, "units"), mobil: sucheMobil },
  { name: "schema", hauptstelle: ".json-schema-banner", desktop: schemaMeldung, mobil: schemaMeldung },
  { name: "codeblock", hauptstelle: ".json-codeblock .json-row", desktop: codeblockInNotiz, mobil: codeblockInNotiz },
  { name: "kommentare", hauptstelle: QUELLZEILE, desktop: quelltextJsonc, mobil: quelltextJsonc },
  // Zuletzt: das Menue bleibt am Telefon offen stehen.
  { name: "bedienung", hauptstelle: EINGABE, desktop: knoepfe, mobil: menueMobil, mobilStelle: ".menu .menu-item-title", zeiger: true, blatt: BLATT_ZEILE },
];

const zeigerWeg = (cdp: Cdp): Promise<unknown> => cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1, buttons: 0 });

const MOTIVE: Motiv<Cdp>[] = VORLAGEN.flatMap((v): Motiv<Cdp>[] => [
  {
    name: v.name, mobil: false, hauptstelle: v.hauptstelle,
    async run(cdp) {
      await zeigerWeg(cdp);
      const box = await bereichSetzen(cdp, ...(v.blatt ?? BLATT));
      if (!(await v.desktop(cdp))) return null;
      if (!v.zeiger) await zeigerWeg(cdp);
      await sleep(400);
      return box;
    },
  },
  { name: `${v.name}-mobil`, mobil: true, hauptstelle: v.mobilStelle ?? v.hauptstelle, 
    async run(cdp) {
      // Der Zeiger der Desktop-Bilder bleibt sonst stehen und faerbt eine Zeile ein; am Telefon gibt es kein Hover.
      await zeigerWeg(cdp);
      if (!(await v.mobil(cdp))) return null;
      await zeigerWeg(cdp);
      await sleep(600);
      const unterZeiger = await cdp.evaluate<number>(`return document.querySelectorAll(".json-row:hover").length;`);
      if (unterZeiger > 0) throw new Error("der Mauszeiger steht ueber einer Zeile");
      return TELEFON;
    },
  },
]);

/** Die Sequenz fuer den Clip. Schreibt erst, wenn die Datei auf der Platte den neuen Wert und alle Kommentare traegt; danach steht die Fixture wieder. */
async function sequenz(cdp: Cdp, herkunft: Herkunft): Promise<string> {
  const quelle = readFileSync(join(cwd(), FIXTURE, JSONC_DATEI), "utf-8");
  const platte = join(stagingVaultDir(REPO_NAME), JSONC_DATEI);
  await cdp.evaluate(`window.require("electron").webFrame.setZoomFactor(${SEQUENZ.zoom}); await new Promise((r) => setTimeout(r, 500)); return true;`);
  const box = await bereichSetzen(cdp, SEQUENZ.breite / SEQUENZ.zoom, SEQUENZ.hoehe / SEQUENZ.zoom);
  await zeigerWeg(cdp);
  if (!(await quelltextJsonc(cdp))) throw new Error("Quelltext kam nicht zustande");
  await sleep(500);
  const klicks: { key: string; x: number; y: number }[] = [];
  /** Echter Klick auf die Mitte von `finde` (Ausdruck, der ein Element liefert), danach warten, bis `fertig` gilt. */
  const klick = (key: string, finde: string, fertig: string) => async (): Promise<void> => {
    const p = await cdp.evaluate<{ x: number; y: number } | null>(`const e = ${finde}; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };`);
    if (!p) throw new Error(`${key}: Klickziel fehlt`);
    klicks.push({ key, x: Number(((p.x - box.x) / box.width).toFixed(4)), y: Number(((p.y - box.y) / box.height).toFixed(4)) });
    // Eingaben zaehlen auch mit Zoom in CSS-Pixeln, der Bildausschnitt dagegen in Fensterpixeln (gemessen 2026-12-22).
    const m = { x: p.x, y: p.y, button: "left", clickCount: 1 };
    await cdp.send("Input.dispatchMouseEvent", { ...m, type: "mouseMoved", button: "none" });
    await cdp.send("Input.dispatchMouseEvent", { ...m, type: "mousePressed" });
    await cdp.send("Input.dispatchMouseEvent", { ...m, type: "mouseReleased" });
    for (let i = 0; i < 40; i++) { if (await cdp.evaluate<boolean>(`return !!(${fertig});`)) { await sleep(300); return; } await sleep(100); }
    throw new Error(`${key}: Klick ohne Wirkung`);
  };
  const pille = (text: string): string => `[...document.querySelectorAll(".json-mode-pill")].find((e) => e.textContent.trim() === "${text}" && e.getBoundingClientRect().width > 1)`;
  const schritte: Schritt[] = [
    { key: "Tree", kind: "key", target: "umschalter", halt: 0.6, aktion: klick("Tree", pille("Tree"), `document.querySelector('.json-row[data-path="compilerOptions.outDir"]')`) },
    { key: "Wert", kind: "key", target: "outDir", halt: 0.4, aktion: klick("Wert", `[...document.querySelectorAll('.json-row[data-path="compilerOptions.outDir"] *')].filter((e) => e.textContent.includes("./dist")).at(-1)`, `document.querySelector("input.json-inline-edit")`) },
    { key: "./build", kind: "text", target: "outDir", halt: 0.2 },
    { key: "Enter", kind: "key", target: "outDir", halt: 0.6 },
    { key: "Source", kind: "key", target: "umschalter", halt: 0.6, aktion: klick("Source", pille("Source"), `document.querySelector(".cm-content")?.textContent.includes("./build")`) },
  ];
  try {
    const f = { x: box.x * SEQUENZ.zoom, y: box.y * SEQUENZ.zoom, width: box.width * SEQUENZ.zoom, height: box.height * SEQUENZ.zoom };
    const dpr = await cdp.evaluate<number>("return window.devicePixelRatio;");
    const herk: Record<string, unknown> = { ...herkunft, license: "AGPL-3.0-or-later", theme: "Standard dunkel (Obsidian)", zoom: SEQUENZ.zoom, inhalt: `Fixture ${JSONC_DATEI}`, klicks };
    const ergebnis = await aufnehmen(cdp, SEQUENZ.name, schritte, { outDir: join(OUT_DIR, SEQUENZ.name), modus: "schritt", clip: f, scale: (SEQUENZ.dichte * SEQUENZ.zoom) / dpr, anschlag: 0.1, vorhalt: 0.8, herkunft: herk });
    let text = "";
    // Der Baum hat die kleinste Schrift der Sequenz, gemessen wird sie dort.
    await cdp.evaluate(`${pille("Tree")}?.click(); await new Promise((r) => setTimeout(r, 700)); return true;`);
    const schrift = await sequenzSchrift(cdp, ".json-row", ergebnis.pixel_je_css);
    for (let i = 0; i < 30 && !text.includes('"./build"'); i++) { await sleep(200); text = readFileSync(platte, "utf-8"); }
    const fehlt = ['"./build"', ...KOMMENTARE].filter((t) => !text.includes(t));
    if (fehlt.length > 0) throw new Error(`in der Datei fehlt nach der Sequenz: ${fehlt.join(" | ")}`);
    return ergebnisSchreiben(join(OUT_DIR, SEQUENZ.name), { ...ergebnis, ...schrift });
  } finally {
    await cdp.evaluate(`await app.vault.modify(app.vault.getAbstractFileByPath(${JSON.stringify(JSONC_DATEI)}), ${JSON.stringify(quelle)}); return true;`);
  }
}

/** Die Dateien mit kurzer Fassung aus `ordner` in den Vault schreiben: aus KURZFASSUNG vor den Standbildern, aus FIXTURE vor der Sequenz und am Ende. */
async function dateienAus(cdp: Cdp, ordner: string): Promise<void> {
  for (const name of readdirSync(join(cwd(), KURZFASSUNG))) {
    const text = readFileSync(join(cwd(), ordner, name), "utf-8");
    const steht = await cdp.evaluate<boolean>(`
      const f = app.vault.getAbstractFileByPath(${JSON.stringify(name)});
      if (!f) return false;
      await app.vault.modify(f, ${JSON.stringify(text)});
      return (await app.vault.read(f)) === ${JSON.stringify(text)};
    `);
    if (!steht) throw new Error(`${name} aus ${ordner} steht nicht im Vault`);
  }
  await sleep(500);
}

/** `bedienung` laesst den Wert zum Aendern offen; ungeschlossen kam das naechste Motiv nicht zustande (gemessen 2026-12-22). Escape verwirft wie beim Nutzer. */
async function eingabeVerwerfen(cdp: Cdp): Promise<void> {
  if (!(await cdp.evaluate<boolean>(`return !!document.querySelector(${JSON.stringify(EINGABE)});`))) return;
  const k = { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 };
  await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...k });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...k });
  await sleep(500);
}

async function main(): Promise<void> {
  const namen = [...MOTIVE.filter((m) => !m.mobil).map((m) => m.name), SEQUENZ.name, ...MOTIVE.filter((m) => m.mobil).map((m) => m.name)];
  if (argv.includes("--list")) { console.log(namen.join("\n")); return; }
  const port = Number(flag("--port"));
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("--port <1024-65535> ist Pflicht (Port der eigenen Zweitinstanz), es gibt keinen Standardport.");
  const nur = flag("--only")?.split(",");
  const unbekannt = (nur ?? []).filter((n) => !namen.includes(n));
  if (unbekannt.length > 0) throw new Error(`Unbekanntes Motiv ${unbekannt.join(", ")}; bekannt: ${namen.join(", ")}`);
  const dran = namen.filter((n) => !nur || nur.includes(n));
  const abweichend = standAbgleich(cwd(), stagingVaultDir(REPO_NAME));
  if (abweichend.length > 0) throw new Error(`Der Vault traegt einen anderen Stand als der Arbeitsbaum: ${abweichend.join(", ")} (npm run build && npm run shots -- --setup, Instanz neu starten).`);

  const haenge = async (): Promise<Cdp> => {
    const c = await attachTo("workspace", port, REPO_NAME);
    if (!c) throw new Error(`Kein Obsidian-Fenster mit dem Vault "${REPO_NAME}" auf Port ${port}.`);
    await requireVisible(c);
    console.log(`Instanz: ${(await bereiteInstanzVor(c, { pluginIds: [PLUGIN_ID], nurVault: REPO_NAME, sprache: "en" })).hinweis}`);
    return c;
  };
  let cdp = await haenge();
  let fehler = 0;
  let mobil = false;
  try {
    const herkunft = await herkunftAus(cdp, cwd(), PLUGIN_ID);
    const bereit = async (): Promise<void> => {
      await cdp.evaluate(`for (const [k, v] of [["showRibbon", false], ["readableLineLength", false], ["showInlineTitle", false]]) app.vault.setConfig(k, v); return true;`);
      await closeExtraLeaves(cdp).catch(() => undefined);
      await dunkelBereit(cdp, { zoom: 1 });
    };
    if (dran.some((n) => !n.endsWith("-mobil"))) await bereit();
    await dateienAus(cdp, KURZFASSUNG);
    for (const name of dran) {
      try {
        await eingabeVerwerfen(cdp);
        if (name === SEQUENZ.name) {
          await dateienAus(cdp, FIXTURE);
          await zustandZuruecksetzen(cdp);
          try { console.log(`  ✓ ${await sequenz(cdp, herkunft)}`); } finally { await dateienAus(cdp, KURZFASSUNG); }
          continue;
        }
        const motiv = MOTIVE.find((m) => m.name === name) as Motiv<Cdp>;
        if (motiv.mobil && !mobil) {
          await cdp.evaluate(`window.require("electron").webFrame.setZoomFactor(1); return true;`);
          mobil = true;
          cdp = await mobilEin(cdp, haenge, { dichte: DICHTE, breite: TELEFON.width, hoehe: TELEFON.height });
          await bereit();
        }
        await zustandZuruecksetzen(cdp);
        console.log(`  ✓ ${await nimmMotiv(cdp, motiv, { outDir: OUT_DIR, dichte: DICHTE, herkunft })}`);
      } catch (e) {
        fehler++;
        console.log(`  ✗ ${name}: ${(e as Error).message}`);
      }
    }
  } finally {
    await dateienAus(cdp, FIXTURE).catch((e: Error) => { fehler++; console.log(`  ✗ Fixture steht nicht wieder: ${e.message}`); });
    if (mobil) await mobilAus(cdp);
    cdp.close();
  }
  if (fehler > 0) throw new Error(`${fehler} Motiv(e) offen`);
  console.log("\nJetzt die Bilder ANSEHEN.");
}

main().then(() => exit(0), (e: Error) => { console.error(e.message); exit(1); });
