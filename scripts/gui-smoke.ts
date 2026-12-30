/**
 * GUI-Smoke-Treiber — fährt die Checkliste aus `docs/SMOKE.md` gegen ein **laufendes**
 * Obsidian statt von Hand.
 *
 * Warum getrackt (CORE-TEST-02 b): die Praxis existiert in diesem Repo und hat sich
 * zweimal bezahlt gemacht — 1.10.1 (Lossy-Guard-Fehlalarm bei `.jsonc`-Kommentaren, 633
 * Tests grün) und 1.11.0 (der seit 1.10.2 tote Brotkrumen-Klick, 705 Tests grün). Beide
 * Male war es Handarbeit, und genau das verbietet (b): ein Werkzeug, das nur in einer
 * Session existiert, ist keine Praxis.
 *
 * Was er prüft, das die vitest-Suite strukturell nicht kann: echtes CSS und echte
 * Geometrie (happy-dom rechnet kein Layout), echtes Live-Preview-DOM, echte Mausklicks
 * (`isTrusted`), den echten Speicherweg auf die Platte, den echten Lebenszyklus.
 *
 * ## Lauf (Zweitinstanz, eigenes Profil, eigener Port — die reguläre Instanz wird nie angefasst)
 *
 * `--port` ist Pflicht (kein Standardport; 9222 gehört der regulären Instanz). Vertrauensdialog und Restricted
 * Mode eines frischen Profils erledigt `bereiteInstanzVor` (zentrale Brücke) vor der ersten Messung.
 *
 * Lauf: `tools/obsidian-cdp/messlauf.sh` (Dach, README § Messlauf in einem Aufruf) startet die Zweitinstanz, hält den Lock (`--exclusive focus`, davor, mit `export`)
 * und räumt auf; das Rezept steht nur dort. Für diesen Treiber: `REPO=json-editor PORT=9398 SMOKE_ARGS="--vault json-editor" OHNE_SETUP=1` (Port als Vorschlag, jeder freie geht).
 *
 * Weitere Läufe (als `SMOKE_ARGS`):
 *   --vault json-editor --section layout --keep
 *
 * Besonderheiten dieses Treibers (aus dem früheren Rezept übernommen):
 *   D="$STAGING_VAULTS_DIR/json-editor/.obsidian/plugins/json-editor"
 *   OBSIDIAN_PLUGIN_DIR="$D" npm run deploy   # Vault von Hand eingerichtet (kein buildVault)
 *
 * Der erste Lauf nach der Profilanlage ist ein Aufwärmlauf und zählt nicht.
 *
 * Bilanz in vier Zuständen (CORE-TEST-19, `createBilanz`): grün · rot · übersprungen · nichts gemessen. Der
 * Nenner ist die Soll-Liste der gewählten Abschnitte (`PUNKTE_JE_SECTION`, ohne `--section` alle) plus der
 * Vorlauf-Punkt; ein nie aufgezeichneter Punkt zählt als „nichts gemessen“ (Exit 1), ein Abbruch ist Exit 2.
 *
 * Zwei Schalter fuer die Klicks selbst — sie pruefen den PRUEFER, nicht den Prueflings:
 *
 * ```bash
 * npm run smoke:gui -- --klick-gegenprobe   # klickt nicht; jeder Klick-Punkt MUSS rot werden
 * npm run smoke:gui -- --halten 150         # Press/Release mit Haltedauer statt im selben Tick
 * ```
 *
 * ⚠️ Chromium drosselt das Rendering nicht-fokussierter Fenster: ohne Fokus bleibt der DOM
 * der Ansicht leer und man debuggt ein Phantom (CORE-TEST-02).
 */

import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cwd } from "node:process";

import {
  type Cdp,
  attachTo,
  beimAbbruch,
  bereiteInstanzVor,
  closeExtraLeaves,
  entferneFakeManager,
  installFakeManager,
  istAbgebrochen,
  klicke,
  pollUntil,
  releaseAlwaysOnTop,
  requireVisible,
  schliesseEinstellungen,
} from "../../../tools/obsidian-cdp/cdp.js";
import { echoText, startLlmStub } from "../../../tools/obsidian-cdp/llm-stub.js";
import { type Bilanz, createBilanz, parseArgs, runDriver } from "../../../tools/obsidian-cdp/bilanz.js";
import { mobilAus, mobilEin } from "../../../tools/obsidian-cdp/chat-layout.js";
import { aendereAusdruck, type FakeAenderung, type FakeAenderungErgebnis } from "../../../tools/obsidian-cdp/fake-manager.js";
import { bereichSetzen } from "../../../tools/obsidian-cdp/listing.js";
import { capture } from "../../../tools/obsidian-cdp/shot.js";
import { pruefeFarben, pruefeSuche } from "../../../tools/obsidian-cdp/texteditor.js";
import { buildHerkunft, requireEigenerBuild } from "../../../tools/obsidian-cdp/vault.js";
import { JSON_EDITOR_STRINGS } from "../src/vendor/kit-app/json-editor/strings.js";

/** In-page: the repair modal shows ONE redline column (since Welle 34). `cols[0]` = the original (same + struck-through), `cols[1]` = the proposal (same + underlined); an absent redline gives `[]`. */
const SPALTEN_JS = `
  const rl = document.querySelector(".json-repair-modal .okit-redline");
  const cols = rl ? [
    { textContent: [...rl.childNodes].filter((n) => n.nodeName !== "INS").map((n) => n.textContent).join("") },
    { textContent: [...rl.childNodes].filter((n) => n.nodeName !== "DEL").map((n) => n.textContent).join("") },
  ] : [];
`;


const PLUGIN_ID = "json-editor";
/** Interner View-Registrierungs-Key — NICHT die Plugin-id (`.claude/rules/ansicht-und-start.md`: nie ändern). */
const VIEW_TYPE = "json-editor-view";

/** Vom Lauf angelegte Dateien — das `finally` wirft sie gebündelt in den Papierkorb. */
const createdFiles = new Set<string>();

/**
 * Klick-Modus des Laufs — gesetzt aus `--halten` / `--klick-gegenprobe` (`parseArgs(...).klickModus()`).
 *
 * **Warum das ein Schalter ist und kein Handgriff:** ein Prüfpunkt hinter einem Klick kann
 * *grün am Falschen* sein — grün, obwohl der Klick nie ankam, weil die Bedingung schon
 * vorher wahr war. Das fällt nur auf, wenn man den Klick wegnimmt und **rot** erwartet.
 * Die Gegenprobe ist ein Flag, damit sie beim nächsten neuen Prüfpunkt einen Aufruf entfernt ist;
 * `--halten 150` misst die Schwelle, ab der ein Punkt kippt, statt sie zu schätzen. Der Klick-Weg
 * selbst (Lage vor dem Klick, Gegenprobe, Haltedauer) liegt zentral: `klicke` in `tools/obsidian-cdp/cdp.ts`.
 */
let klickModus: { haltenMs: number; gegenprobe: boolean } = { haltenMs: 0, gegenprobe: false };

/** Einziger Klick-Weg des Treibers — kein Prüfpunkt ruft `clickReal` direkt auf, sonst greift der Schalter nur bei der Hälfte. */
async function klick(cdp: Cdp, ausdruck: string): Promise<boolean> {
  return (await klicke(cdp, ausdruck, klickModus)).ok;
}

const SMOKE_JSON = "_json-smoke.json";
const SMOKE_JSONC = "_json-smoke.jsonc";
const SMOKE_BAD = "_json-smoke-bad.json";
const SMOKE_NOTE = "_json-smoke-block.md";
const SMOKE_EMBED_NOTE = "_json-smoke-embed.md";
const SMOKE_EMBED_FILE = "_json-smoke-embed.json";
const SMOKE_REPAIR_NOTE = "_json-smoke-repair.md";
const SMOKE_REPAIR_FILE = "_json-smoke-repair.json";

/** `--shot <pfad>`: Screenshot des Reparatur-Modals (Abschnitt F) fuer die Abnahme. */
let shotPfad: string | null = null;

/**
 * Prüfdatei mit Absicht in jedem Feld: `nested.deep.leaf` liegt drei Ebenen tief (für den
 * Sprung in einen eingeklappten Ast), `nested.deep.filler` macht den eingeklappten Teilbaum
 * breit (nur so fällt auf, wenn er weiter Platz beansprucht), und `marker` ist der Wert,
 * der beim Editieren auf die Platte wandern muss.
 */
const SMOKE_DATA = {
  marker: "unveraendert",
  zahl: 42,
  flag: true,
  nested: {
    deep: {
      leaf: "tief-innen",
      filler: "ein sehr langer Wert, damit der eingeklappte Teilbaum breit waere",
    },
  },
  liste: ["alpha", "beta"],
};

/** `.jsonc`-Probe. Der Bindestrich im Kommentar ist der historische Defekt aus 1.10.1:
 *  `Number("-")` ist `NaN`, und der Lossy-Number-Guard sperrte darauf das Tree-Editieren. */
const SMOKE_JSONC_TEXT = [
  "{",
  '  // Kommentar mit Binde-Strich — 1.10.1',
  '  "wert": "original",',
  '  "zahl": 7',
  "}",
].join("\n");

/** `.jsonc`-Probe fuer den Reorder: jeder Schluessel traegt einen anhaengenden Kommentar,
 *  und „Abschnitt" ist durch eine Leerzeile abgetrennt — die Zeile, die NICHT mitwandern
 *  darf. Ohne sie waere der Pruefpunkt blind fuer die halbe Regel. */
const SMOKE_JSONC_REORDER = [
  "{",
  "  // gehoert zu a",
  '  "a": 1,',
  "",
  "  // Abschnitt",
  "",
  "  // gehoert zu b",
  '  "b": 2',
  "}",
].join("\n");

const fence = "```";

// --- Protokoll ---------------------------------------------------------------

/** Soll-Liste je Abschnitt (der Nenner der Bilanz). `--section` fuehrt je Lauf nur einen Abschnitt aus; der Nenner
 *  ist dann dessen Liste plus der Vorlauf-Punkt, der in jedem Lauf misst. */
const PUNKTE_VORLAUF = ["Keine liegen gebliebenen Smoke-Dateien aus einem abgebrochenen frueheren Lauf"] as const;
const PUNKTE_JE_SECTION: Record<string, readonly string[]> = {
  ansicht: [
    "A1 .json öffnet in der Plugin-Ansicht",
    "A2 Tree rendert mit den erwarteten Schlüsseln",
    "A3 .jsonc mit Kommentar bleibt editierbar (kein Lossy-Banner)",
    "A4 Kaputtes JSON erzwingt Source-Modus + Fehler-Banner",
    "A5 Tree/Source-Pillen tragen aria-pressed und wechseln mit dem Modus",
    "A6 Suche im Quelltext: Mod+F führt ins Suchfeld, das Suchwort überschreibt nichts in der Datei, Escape führt zurück",
    "A7 Quelltext in Hell und Dunkel lesbar: Schreibmarke, Zeilennummern, Suchleiste, Treffer",
    "A8 Mod+Z im Quelltext nimmt das zuletzt Getippte zurück, eine Änderung von außen bleibt stehen",
  ],
  layout: [
    "B1 Trennkomma dockt am eingeklappten Wert an",
    "B2 Eingeklappter Teilbaum beansprucht keine Breite",
    "B3 Theme-Farben greifen (Key ≠ String, beide gesetzt)",
    "B4 [hidden]-Elemente sind wirklich unsichtbar",
    "B5 A11y-Ansage-Region ist unsichtbar, aber nicht stumm",
    "B6 Ein langer String bleibt in tiefer Verschachtelung lesbar (Mindestbreite)",
    "B7 Handy: der gefaltete Brotkrumen bleibt bei 354 px in einer Zeile, auch mit breiter Schrift und langen Schlüsseln",
  ],
  navigation: [
    "C1 collapse-all / expand-all wirken auf alle Container",
    "C2 Sprung in einen eingeklappten Ast macht die Zeile sichtbar",
    "C3 Suche markiert Treffer und zählt sie",
    "C4 Der Einklapp-Knopf lässt die erste Ebene sichtbar und klappt beim zweiten Klick alles auf",
    "C5 Fokus auf einen Zweig: die Zeilenaktion zeigt nur ihn, der Brotkrumen führt zurück, in 16 Ebenen Tiefe steht der String lesbar im Bild",
  ],
  editieren: [
    "D1 Echter Klick auf einen Wert öffnet das Inline-Feld",
    "D2 Geänderter Wert landet auf der Platte",
    "D3 Undo stellt den Dateiinhalt wieder her",
    "D4 .jsonc-Edit erhält die Kommentare",
    "D5 Reorder nimmt den anhängenden Kommentar mit, den abgetrennten nicht",
    "D6 Löschen eines Objekts mit Kindern: keine Rückfrage, Meldung mit Rückgängig, der Knopf stellt es wieder her",
    "D7 Nach Enter im Wertfeld steht die Werkzeugleiste an derselben Stelle, nichts scrollt",
  ],
  codeblock: [
    "E1 Gültiger ```json-Block rendert als Tree",
    "E2 Kaputter Block fällt auf die Fehler-Karte zurück",
    "E3 Copy-Knopf schreibt in die Zwischenablage",
    "E4 ![[Datei.json]] zeigt im Lesemodus den eingeklappten Baum statt des Datei-Chips",
    "E5 Der Embed-Baum klappt auf Klick auf, und die Kopfzeile trägt den Dateinamen",
    "E6 Im Embed steht die Wurzel-Klammer links, nicht zentriert",
  ],
  repair: [
    "F1 Fehlerkarte zeigt den Reparatur-Knopf",
    "F2 Klick öffnet das Modal mit Diff, Anwenden ist frei",
    "F3 Anfrage trägt Modell, Profilwerte und den Parser-Fehler",
    "F4 Anwenden ersetzt nur den Blockinhalt, der Rest bleibt byte-gleich",
    "F5 Modal schließt nach Anwenden",
    "F5b Block mit Schluss-Leerzeile in einer CRLF-Notiz: Anwenden schreibt (nicht „geändert“) und behält CRLF",
    "F6 Ungültige Antwort sperrt Anwenden und lässt die Notiz unberührt",
    "F7 Große Datei: die Anfrage trägt nur das Fenster, der Vorschlag die ganze Datei, Anwenden schreibt byte-genau",
    "F8 Ausgefallener gewählter Endpunkt: nichts wird gesendet, das Modal nennt den Grund; „Automatisch“ bleibt",
    "F9 Lässt sich nichts schreiben (Notiz nicht in UTF-8), nennt das Modal den Grund, der Vergleich bleibt, Anwenden ist wieder frei",
    "F10 Fehlen der Antwort Zeilen, steht der Vergleich da: Kopieren und „Trotzdem anwenden“, geschrieben wird erst nach dem Klick",
    "G1 Bearer-Token geht geschwärzt raus, der Vorschlag trägt das Original zurück",
    "G2 PEM als JSON-String (\\n escaped) geht geschwärzt raus und kommt wertgleich zurück",
    "G3 PEM mit echten Zeilenumbrüchen (kaputtes JSON) kommt als gültiges JSON zurück",
    "G4 Kein apiKey in data.json — der Schlüssel liegt im Schlüsselbund",
    "G5 Werte benannter Felder gehen als Platzhalter hinaus und stehen im Vorschlag wieder",
    "CL1 Claude im Manager: der Endpunkt kommt nur mit Opt-in, das Plugin wählt ihn",
    "CL2 Reparatur gegen den Claude-Stub: Messages-API mit Schlüssel, ohne temperature, Vorschlag im Modal",
    "CL3 Fehler der API (529): das Modal zeigt ihn, Anwenden bleibt gesperrt, die Notiz unberührt",
  ],
  "repair-datei": [
    "H1 Das Fehler-Banner der Datei-Ansicht trägt den Reparatur-Knopf",
    "H2 Klick öffnet das Modal mit Diff, Anwenden ist frei",
    "H3 Anwenden schreibt den Vorschlag in die Datei, das Banner verschwindet",
    "H4 Rückgängig holt den kaputten Text zurück",
    "H5 Gemma 4 ohne Öffner: der Vorschlag ist das JSON, der Denktext steht nicht darin",
  ],
  einstellungen: [
    "I1 Die Verbindungs-Zeile des Einstellungs-Tabs zeichnet bei jedem Öffnen neu, nicht nur beim ersten",
  ],
  mobil: [
    "M1 Handy, 390 Punkte: alle Knöpfe der Werkzeugleiste in einer Zeile, deutsch und englisch, Tippflächen 44 Punkte",
  ],
};
/** Wird in `main` mit der Soll-Liste der gewaehlten Abschnitte neu gebildet; bis dahin ohne Nenner. */
let bilanz: Bilanz = createBilanz();
const check = (name: string, passed: boolean, detail = ""): void => bilanz.record(name, passed, detail);
/** „Bewusst nicht gemessen“ = der Gegenstand wurde nicht erreicht (hier: die Szene stellt ihn nicht her) — nichts gemessen, nie gruen. */
const unmeasured = (name: string, reason: string): void => bilanz.unmeasured(name, reason);

// --- Szenen-Helfer -----------------------------------------------------------

/** Eine Datei anlegen (oder überschreiben) und im Hauptbereich öffnen.
 *
 *  Gewartet wird auf die **View-Instanz des Prüflings**, nicht auf „Datei ist aktiv":
 *  zwischen beidem liegt Obsidians asynchrones Öffnen, und in dieser Lücke misst jeder
 *  Prüfpunkt ein leeres Dokument. */
async function openJsonFile(cdp: Cdp, path: string, content: string): Promise<boolean> {
  createdFiles.add(path);
  const ok = await cdp.evaluate<boolean>(`
    const path = ${JSON.stringify(path)};
    const body = ${JSON.stringify(content)};
    const existing = app.vault.getAbstractFileByPath(path);
    if (existing) await app.vault.modify(existing, body);
    else await app.vault.create(path, body);
    const file = app.vault.getAbstractFileByPath(path);
    let leaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
    if (!leaf || !leaf.parent) leaf = app.workspace.getLeaf(true);
    await leaf.openFile(file);
    app.workspace.setActiveLeaf(leaf, { focus: true });
    return true;
  `);
  if (!ok) return false;
  const view = await pollUntil<string>(
    cdp,
    `
      const leaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
      const view = leaf?.view;
      if (!view) return null;
      const type = view.getViewType();
      if (type !== ${JSON.stringify(VIEW_TYPE)}) return type;
      // Auf gerendertes Wurzel-Element warten, nicht nur auf den View-Typ.
      return view.containerEl.querySelector(".json-tree-root, .cm-content, .json-error-banner")
        ? type
        : null;
    `,
    15_000,
    250,
  );
  return view === VIEW_TYPE;
}

/** Der View-Typ des aktiven Blattes — die ehrliche Antwort auf „wer hat die Datei". */
async function activeViewType(cdp: Cdp): Promise<string> {
  return cdp.evaluate<string>(`
    const leaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
    return leaf?.view?.getViewType() ?? "(kein Blatt)";
  `);
}

/** Ein Ausdruck, der im Renderer auf dem Container der Prüfling-View auswertet.
 *  `document.querySelector` allein würde bei mehreren offenen Blättern das falsche
 *  Dokument treffen. */
const inView = (body: string): string => `
  const leaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
  const view = leaf?.view;
  if (!view || !view.containerEl) return null;
  const root = view.containerEl;
  ${body}
`;

/**
 * Wie `inView`, aber als **Ausdruck** — `klick()` bekommt sein Ziel als Expression, nicht
 * als Statement-Block.
 *
 * Warum das nicht kosmetisch ist: die Messungen liefen laengst ueber `inView`, die KLICKS
 * aber über `document.querySelector`. Fallen beide auseinander, klickt der Treiber auf ein
 * anderes Element als das, an dem er hinterher misst. Eine Markdown-Ansicht haelt
 * Editor- und Lesemodus-Container **gleichzeitig** im DOM — der inaktive ist 0x0, steht im
 * Dokument aber VORNE. `document.querySelector(".json-codeblock-copy")` traf deshalb
 * zuverlaessig den unsichtbaren Zwilling (gemessen 2026-09-02: 4 Karten, 2 Knoepfe, ein
 * einziges Blatt).
 */
const elImView = (body: string): string => `(() => {
  const leaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
  const root = leaf?.view?.containerEl;
  if (!root) return null;
  ${body}
})()`;

/**
 * Ein ECHTER Tastendruck ueber den Host, nicht `new KeyboardEvent(...)`.
 *
 * Die Brücke kennt bisher nur `clickReal`; fuer Tasten gibt es kein Primitiv, also wird
 * `Input.dispatchKeyEvent` hier direkt gesendet — dieselbe Bauart, vier Zeilen. Wandert in
 * `tools/obsidian-cdp/`, sobald ein zweites Repo es braucht (n=2), nicht vorher.
 *
 * `modifiers: 1` ist Alt. Ein synthetisches Event traegt `isTrusted: false` und liefe an
 * jedem Host-Pfad vorbei, der an echter Eingabe haengt.
 */
async function pressKey(cdp: Cdp, key: string, modifiers = 0): Promise<void> {
  const codes: Record<string, number> = { ArrowDown: 40, ArrowUp: 38 };
  const common = { key, code: key, windowsVirtualKeyCode: codes[key] ?? 0, modifiers };
  await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...common });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...common });
}

/** Einen Plugin-Befehl über den Host ausführen — nicht die Methode direkt rufen.
 *  Die Registrierung ist Teil dessen, was hier geprüft wird. */
async function runCommand(cdp: Cdp, id: string): Promise<boolean> {
  return cdp.evaluate<boolean>(`
    const ok = app.commands.executeCommandById(${JSON.stringify(`${PLUGIN_ID}:${id}`)});
    await new Promise((r) => setTimeout(r, 500));
    return Boolean(ok);
  `);
}

/** Auf den Inhalt einer Datei warten. Der Schreibweg ist debounced (`requestSave`) —
 *  wer sofort liest, misst den Vorzustand und hält ihn für einen Defekt. */
async function fileContains(cdp: Cdp, path: string, needle: string): Promise<string | null> {
  return pollUntil<string>(
    cdp,
    `
      const file = app.vault.getAbstractFileByPath(${JSON.stringify(path)});
      if (!file) return null;
      const text = await app.vault.read(file);
      return text.includes(${JSON.stringify(needle)}) ? text : null;
    `,
    12_000,
    400,
  );
}

// --- Abschnitte --------------------------------------------------------------

interface Section {
  key: string;
  title: string;
  run: (cdp: Cdp) => Promise<void>;
}

/** CL1–CL3 — Claude (Anthropic API) ueber den LLM Endpoint Manager (Kit 0.62.0, Opt-in `transports.anthropic` in
 *  `repair-service.ts`). Gegenstelle ist der zentrale LLM-Stub im Anthropic-Modus (Messages-API, streng bei Pfad,
 *  `x-api-key`, `anthropic-version`, Pflichtfeldern); kein Aufruf an api.anthropic.com. Der Fake-Manager der Bruecke
 *  liefert den Endpunkt nur, wenn der Aufrufer `anthropic` unter den Transporten verlangt — das ist die Kontrolle in CL1. */
async function pruefeClaude(cdp: Cdp, notiz: (block: string) => string): Promise<void> {
  const [CL1, CL2, CL3] = PUNKTE_JE_SECTION.repair!.filter((n) => n.startsWith("CL"));
  const MODELL = "claude-haiku-5-5";
  const SCHLUESSEL = "sk-ant-smoke-json-editor";
  const MANAGER = "llm-endpoint-manager";
  const knopfSel = `.markdown-reading-view .json-codeblock.is-error .json-codeblock-repair`;
  const kaputt = '{"a": 1, "b": [1, 2,,]';
  let fehlerModus = false;
  let manager = false;
  const stub = await startLlmStub({
    cors: false,
    anbieter: "anthropic",
    schluessel: SCHLUESSEL,
    models: [{ id: MODELL, capabilities: { effort: { supported: true }, thinking: { types: { adaptive: { supported: true } } } } }],
    antwort: () => (fehlerModus ? { status: 529, fehler: "Overloaded", model: MODELL } : { text: '{"a": 1, "b": [1, 2]}', model: MODELL }),
  });
  try {
    await installFakeManager(cdp, {
      pluginId: MANAGER,
      endpunkte: [{
        id: "fake-claude", label: "Claude API", url: stub.url, models: [MODELL], defaultModel: MODELL, configModel: "default",
        provider: "anthropic", backend: "anthropic", apiKey: SCHLUESSEL, hasSecret: true, transport: "anthropic",
      }],
      invalidiere: [PLUGIN_ID],
    });
    manager = true;
    const sicht = await cdp.evaluate<{ ohne: number; mit: number; quelle: string; modell: string; familie: string | null; backend: string }>(`
      const api = app.plugins.plugins[${JSON.stringify(MANAGER)}].api;
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      p.settings.choice = {};
      p.llm.invalidate();
      await p.llm.resolve({ force: true });
      const src = p.llm.source();
      return {
        ohne: api.list({ capability: "chat" }).length,
        mit: api.list({ capability: "chat", transports: ["http", "anthropic"] }).length,
        quelle: src.backendSource, modell: src.model, familie: src.family, backend: src.backend,
      };
    `);
    check(
      CL1!,
      sicht.ohne === 0 && sicht.mit === 1 && sicht.quelle === "manager" && sicht.modell === MODELL && sicht.backend === "anthropic" && sicht.familie === "claude",
      `Kontrolle am Fake: list() ohne transports ${sicht.ohne}, mit ["http","anthropic"] ${sicht.mit}; Plugin: Backend ${sicht.backend} (Quelle ${sicht.quelle}), Familie ${String(sicht.familie)}, Modell ${sicht.modell}`,
    );

    const knopfDa = (): Promise<boolean | null> =>
      pollUntil<boolean>(cdp, inView(`return root.querySelector(${JSON.stringify(knopfSel)}) ? true : null;`), 15_000, 400);
    const schreibe = (block: string): Promise<unknown> =>
      cdp.evaluate(`
        const path = ${JSON.stringify(SMOKE_REPAIR_NOTE)};
        const body = ${JSON.stringify(notiz(block))};
        const existing = app.vault.getAbstractFileByPath(path);
        if (existing) await app.vault.modify(existing, body);
        else await app.vault.create(path, body);
        const file = app.vault.getAbstractFileByPath(path);
        let leaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
        if (!leaf || !leaf.parent) leaf = app.workspace.getLeaf(true);
        await leaf.openFile(file, { state: { mode: "preview" } });
        app.workspace.setActiveLeaf(leaf, { focus: true });
        return true;
      `);
    const schliesse = (): Promise<unknown> =>
      cdp.evaluate(`
        const b = document.querySelector(".json-repair-modal .modal-button-container button");
        if (b) b.click();
        return true;
      `);

    // CL2 — ein Lauf bis ins Diff-Modal
    createdFiles.add(SMOKE_REPAIR_NOTE);
    stub.loescheMitschnitt();
    await schreibe(kaputt);
    const da = await knopfDa();
    const geklickt = da ? await klick(cdp, elImView(`return root.querySelector(${JSON.stringify(knopfSel)});`)) : false;
    const diff = geklickt
      ? await pollUntil<{ links: string; rechts: string; anwenden: boolean }>(
          cdp,
          `
            ${SPALTEN_JS}
            if (cols.length !== 2) return null;
            const apply = document.querySelector(".json-repair-modal .modal-button-container button.mod-cta");
            return { links: cols[0].textContent, rechts: cols[1].textContent, anwenden: Boolean(apply) && !apply.disabled };
          `,
          15_000,
          300,
        )
      : null;
    const anfragen = stub.anfragen().filter((a) => a.route === "messages");
    const letzte = anfragen.at(-1);
    const body = (letzte?.json ?? {}) as Record<string, unknown>;
    const kopf = letzte?.header ?? {};
    const verbotene = ["temperature", "top_p", "top_k", "min_p", "presence_penalty"].filter((k) => k in body);
    // Der Block ist kurz, das Plugin gibt die Untergrenze 2048 (`repairMaxTokens`, `src/core/repair/client.ts`). Das Kit hebt sie für dieses Modell
    // auf die Reserve 4096: `claude-haiku-5-5` läuft auch bei Denken „aus“ mit effort „medium“ (gerechnet mit code-kit 0.96.0 und 0.97.0, beide gleich).
    const budget = 4096;
    const drahtOk = anfragen.length > 0 && body.model === MODELL && kopf["x-api-key"] === SCHLUESSEL
      && typeof kopf["anthropic-version"] === "string" && body.max_tokens === budget && body.stream !== true && verbotene.length === 0
      && stub.anfragen().every((a) => a.route !== "chat");
    check(
      CL2!,
      drahtOk && Boolean(diff) && diff!.links.includes(",,") && !diff!.rechts.includes(",,") && diff!.anwenden,
      `Anfragen ${anfragen.length}, x-api-key ${kopf["x-api-key"] === SCHLUESSEL ? "ok" : "FALSCH"}, anthropic-version ${String(kopf["anthropic-version"])}, max_tokens ${String(body.max_tokens)} (Budget ${budget}), stream ${String(body.stream)} (Messages-API: fehlt = aus), verbotene Felder: ${verbotene.length === 0 ? "keine" : verbotene.join(",")}; Modal ${diff ? "mit Diff, Anwenden aktiv" : geklickt ? "ohne Diff" : "nicht geoeffnet"}`,
    );
    await schliesse();
    await pollUntil<boolean>(cdp, `return document.querySelector(".json-repair-modal") ? null : true;`, 5000, 250);

    // CL3 — die API antwortet 529
    fehlerModus = true;
    await schreibe('{"a": 1, "b": [1, 2,,], "c": 3');
    const wieder = await knopfDa();
    const zweiter = wieder ? await klick(cdp, elImView(`return root.querySelector(${JSON.stringify(knopfSel)});`)) : false;
    const fehler = zweiter
      ? await pollUntil<{ text: string; gesperrt: boolean }>(
          cdp,
          `
            const st = document.querySelector(".json-repair-modal .json-repair-status.is-error");
            if (!st) return null;
            const apply = document.querySelector(".json-repair-modal .modal-button-container button.mod-cta");
            return { text: st.textContent, gesperrt: !apply || apply.disabled };
          `,
          15_000,
          300,
        )
      : null;
    const unveraendert = await cdp.evaluate<boolean>(`
      const file = app.vault.getAbstractFileByPath(${JSON.stringify(SMOKE_REPAIR_NOTE)});
      return (await app.vault.read(file)) === ${JSON.stringify(notiz('{"a": 1, "b": [1, 2,,], "c": 3'))};
    `);
    check(
      CL3!,
      Boolean(fehler) && /529|overload/i.test(fehler!.text) && fehler!.gesperrt && unveraendert,
      fehler ? `Meldung ${JSON.stringify(fehler.text.slice(0, 90))}, Anwenden ${fehler.gesperrt ? "gesperrt" : "FREI"}, Datei ${unveraendert ? "unberuehrt" : "GEAENDERT"}` : zweiter ? "kein Fehlerstatus im Modal" : "Knopf nicht klickbar",
    );
    await schliesse();
  } catch (e) {
    const schon = new Set(bilanz.eintraege().map((x) => x.name));
    for (const n of [CL1, CL2, CL3]) if (n !== undefined && !schon.has(n)) unmeasured(n, `Messung abgebrochen: ${(e as Error).message}`);
  } finally {
    if (manager) await entferneFakeManager(cdp, { pluginId: MANAGER, invalidiere: [PLUGIN_ID] }).catch(() => undefined);
    await stub.stop();
  }
}

/** F8 — zwei Endpunkte an einem Stub: `wahl` ist gewaehlt, `ersatz` waere der automatische. Wer die Anfrage bekam, sagt das Modell.
 *  Der Klick geht auf den Reparatur-Knopf der Fehlerkarte; gemessen werden die Anfragen am Draht und der Satz im Modal. */
async function pruefeAusfall(cdp: Cdp, notiz: (block: string) => string): Promise<void> {
  const F8 = PUNKTE_JE_SECTION.repair!.find((n) => n.startsWith("F8 "))!;
  const WAHL = "smoke-wahl";
  const ERSATZ = "smoke-ersatz";
  const knopfSel = `.markdown-reading-view .json-codeblock.is-error .json-codeblock-repair`;
  const stub = await startLlmStub({ cors: false, models: [WAHL, ERSATZ], antwort: () => ({ text: '{"a": 1, "b": [1, 2]}', model: WAHL }) });
  const teile: string[] = [];
  const fehler: string[] = [];
  const einbau = async (wahl: Record<string, string>): Promise<void> => {
    await installFakeManager(cdp, {
      endpunkte: [
        { id: "wahl", label: "Wahl", url: stub.url, models: [WAHL], defaultModel: WAHL },
        { id: "ersatz", label: "Ersatz", url: stub.url, models: [ERSATZ], defaultModel: ERSATZ },
      ],
      invalidiere: [PLUGIN_ID],
    });
    await cdp.evaluate(`const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]; p.settings.choice = ${JSON.stringify(wahl)}; p.llm.invalidate(); return true;`);
  };
  const aendere = async (a: FakeAenderung): Promise<void> => {
    const r = await cdp.evaluate<FakeAenderungErgebnis & { fehler?: string }>(aendereAusdruck(a));
    if (r.fehler !== undefined || r.unbekannt.length) throw new Error(`Fake-Manager: ${r.fehler ?? `unbekannte ID ${r.unbekannt.join(", ")}`}`);
  };
  /** Ein Reparaturlauf: wer wurde gefragt, und was steht danach im Modal? */
  const laufe = async (): Promise<{ modelle: string[]; meldung: string | null; vorschlag: boolean }> => {
    stub.loescheMitschnitt();
    if (!(await klick(cdp, elImView(`return root.querySelector(${JSON.stringify(knopfSel)});`)))) throw new Error("Reparatur-Knopf nicht klickbar");
    const ende = await pollUntil<{ meldung: string | null; vorschlag: boolean }>(
      cdp,
      `
        const st = document.querySelector(".json-repair-modal .json-repair-status.is-error");
        const apply = document.querySelector(".json-repair-modal .modal-button-container button.mod-cta");
        const vorschlag = Boolean(document.querySelector(".json-repair-modal .okit-redline")) && Boolean(apply) && !apply.disabled;
        return st || vorschlag ? { meldung: st ? st.textContent : null, vorschlag } : null;
      `,
      15_000,
      300,
    );
    await cdp.evaluate(`document.querySelector(".json-repair-modal .modal-button-container button")?.click(); return true;`);
    await pollUntil<boolean>(cdp, `return document.querySelector(".json-repair-modal") ? null : true;`, 5000, 250);
    const modelle = stub.anfragen().filter((a) => a.route === "chat").map((a) => String((a.json as { model?: string } | null)?.model));
    return { modelle, meldung: ende?.meldung ?? null, vorschlag: ende?.vorschlag ?? false };
  };
  const text = (r: Awaited<ReturnType<typeof laufe>>): string => `${r.modelle.length} Anfrage(n)${r.modelle.length ? ` an ${r.modelle.join(", ")}` : ""}${r.meldung ? `, Modal ${JSON.stringify(r.meldung.slice(0, 70))}` : r.vorschlag ? ", Vorschlag" : ", weder Meldung noch Vorschlag"}`;
  try {
    createdFiles.add(SMOKE_REPAIR_NOTE);
    await cdp.evaluate(`
      const path = ${JSON.stringify(SMOKE_REPAIR_NOTE)};
      const body = ${JSON.stringify(notiz('{"a": 1, "b": [1, 2,,]'))};
      const existing = app.vault.getAbstractFileByPath(path);
      if (existing) await app.vault.modify(existing, body); else await app.vault.create(path, body);
      let leaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
      if (!leaf || !leaf.parent) leaf = app.workspace.getLeaf(true);
      await leaf.openFile(app.vault.getAbstractFileByPath(path), { state: { mode: "preview" } });
      app.workspace.setActiveLeaf(leaf, { focus: true });
      return true;
    `);
    await pollUntil<boolean>(cdp, inView(`return root.querySelector(${JSON.stringify(knopfSel)}) ? true : null;`), 15_000, 400);
    for (const [fall, satz] of [["disabled", "is switched off"], ["not-found", "no longer exists"], ["secret-missing", "needs an API key"]] as const) {
      await einbau({ endpointId: "wahl", model: WAHL });
      const vor = await laufe(); // Kontrolle: vor dem Ausfall geht die Anfrage an den gewaehlten
      if (fall === "disabled") await aendere({ enabled: { wahl: false } });
      else if (fall === "not-found") await aendere({ entferne: ["wahl"] });
      else await cdp.evaluate(`app.plugins.plugins["llm-endpoint-manager"].api.materialize = async () => ({ error: "secret-missing" }); app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].llm.invalidate(); return true;`);
      const nach = await laufe();
      if (!(vor.modelle.length === 1 && vor.modelle[0] === WAHL && vor.vorschlag && nach.modelle.length === 0 && !nach.vorschlag && (nach.meldung ?? "").includes(satz))) fehler.push(fall);
      teile.push(`${fall}: vorher ${text(vor)}; nachher ${text(nach)}`);
    }
    await einbau({});
    await aendere({ enabled: { wahl: false } });
    const auto = await laufe();
    if (!(auto.modelle.length === 1 && auto.modelle[0] === ERSATZ && auto.vorschlag)) fehler.push("Automatisch");
    teile.push(`Automatisch: ${text(auto)}`);
    check(F8, fehler.length === 0, `${teile.join(" | ")}${fehler.length ? ` || FEHLER: ${fehler.join(", ")}` : ""}`);
  } catch (e) {
    unmeasured(F8, `Messung abgebrochen: ${(e as Error).message}${teile.length ? ` (bis dahin: ${teile.join(" | ")})` : ""}`);
  } finally {
    await entferneFakeManager(cdp, { invalidiere: [PLUGIN_ID] }).catch(() => undefined);
    await cdp.evaluate(`app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings.choice = {}; return true;`).catch(() => undefined);
    await stub.stop();
  }
}

/** A8 — echt getippt und echt gedrueckt. Dazwischen aendert jemand anderes die Datei: Rueckgaengig nimmt nur das Eigene zurueck. Danach wird noch einmal getippt: ab da holt kein Wiederholen
 *  mehr zurueck, was Rueckgaengig zu viel genommen haette. Bis Kit 0.171.1 tat Mod+Z hier nichts, deshalb misst der Punkt den Befehl „Bearbeitung rueckgaengig machen“ mit: er nahm die fremde Aenderung mit zurueck. */
async function pruefeRueckgaengig(cdp: Cdp, ansicht: string): Promise<{ ok: boolean; detail: string }> {
  const EIGEN = "GETIPPT";
  const editor = (rumpf: string): string => `
    const c = (${ansicht})?.querySelector(".cm-content"), v = c?.cmTile?.root?.view ?? c?.cmView?.rootView?.view;
    if (!v) return null;
    ${rumpf}`;
  const text = (): Promise<string | null> => cdp.evaluate(editor("return v.state.doc.toString();"));
  const platte = (bedingung: string): Promise<string | null> => pollUntil<string>(cdp, `const t = await app.vault.adapter.read(${JSON.stringify(SMOKE_JSON)}); return ${bedingung} ? t : null;`, 8000, 250);
  const vorher = await text();
  if (vorher === null) return { ok: false, detail: "kein Texteditor in der Ansicht" };
  await cdp.evaluate(editor(`const at = v.state.doc.toString().indexOf("unveraendert"); v.focus(); v.dispatch({ selection: { anchor: at } }); return true;`));
  await cdp.send("Input.insertText", { text: EIGEN });
  const getippt = await platte(`t.includes(${JSON.stringify(EIGEN)})`);
  if (getippt === null) return { ok: false, detail: "das Getippte kam nicht auf der Platte an" };
  await cdp.evaluate(`await app.vault.adapter.write(${JSON.stringify(SMOKE_JSON)}, ${JSON.stringify(getippt.replace("tief-innen", "von-aussen"))}); return true;`);
  const uebernommen = await pollUntil<boolean>(cdp, editor(`return v.state.doc.toString().includes("von-aussen") ? true : null;`), 8000, 250);
  if (uebernommen === null) return { ok: false, detail: "die Änderung von außen kam nicht in der Ansicht an" };
  await cdp.evaluate(editor("v.focus(); return true;"));
  const taste = { key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, modifiers: process.platform === "darwin" ? 4 : 2 };
  await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...taste });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...taste });
  const soll = vorher.replace("tief-innen", "von-aussen");
  const danach = await platte(`!t.includes(${JSON.stringify(EIGEN)})`);
  const imEditor = await text();
  // Zweite Runde ueber den Befehl, den es auch vor 0.171.2 gab, mit einer neuen Eingabe danach.
  const NEU = "DANACH";
  await cdp.evaluate(`await app.vault.adapter.write(${JSON.stringify(SMOKE_JSON)}, ${JSON.stringify(vorher)}); return true;`);
  const zurueckgesetzt = await pollUntil<boolean>(cdp, editor(`return v.state.doc.toString() === ${JSON.stringify(vorher)} ? true : null;`), 8000, 250);
  if (zurueckgesetzt === null) return { ok: false, detail: "die zweite Runde ließ sich nicht herstellen" };
  await cdp.evaluate(editor(`const at = v.state.doc.toString().indexOf("unveraendert"); v.focus(); v.dispatch({ selection: { anchor: at } }); return true;`));
  await cdp.send("Input.insertText", { text: EIGEN });
  const nochmal = await platte(`t.includes(${JSON.stringify(EIGEN)})`);
  if (nochmal === null) return { ok: false, detail: "das Getippte der zweiten Runde kam nicht auf der Platte an" };
  await cdp.evaluate(`await app.vault.adapter.write(${JSON.stringify(SMOKE_JSON)}, ${JSON.stringify(nochmal.replace("tief-innen", "von-aussen"))}); return true;`);
  if ((await pollUntil<boolean>(cdp, editor(`return v.state.doc.toString().includes("von-aussen") ? true : null;`), 8000, 250)) === null) return { ok: false, detail: "die Änderung von außen kam in der zweiten Runde nicht an" };
  await cdp.evaluate(`app.commands.executeCommandById(${JSON.stringify(`${PLUGIN_ID}:undo-edit`)}); return true;`);
  const eigenWeg = await pollUntil<boolean>(cdp, editor(`return v.state.doc.toString().includes(${JSON.stringify(EIGEN)}) ? null : true;`), 4000, 150);
  await cdp.evaluate(editor(`const at = v.state.doc.toString().indexOf("unveraendert"); v.focus(); v.dispatch({ selection: { anchor: at } }); return true;`));
  await cdp.send("Input.insertText", { text: NEU });
  const amEnde = await platte(`t.includes(${JSON.stringify(NEU)})`);
  // Die folgenden Abschnitte lesen dieselbe Datei: sie steht danach wieder wie vorher.
  await cdp.evaluate(`await app.vault.adapter.write(${JSON.stringify(SMOKE_JSON)}, ${JSON.stringify(vorher)}); return true;`);
  if ((await pollUntil<boolean>(cdp, editor(`return v.state.doc.toString() === ${JSON.stringify(vorher)} ? true : null;`), 8000, 250)) === null) return { ok: false, detail: "die Datei ließ sich nach der Messung nicht zurücksetzen" };
  const mangel = [
    ...(eigenWeg === null ? ["der Befehl nimmt das Getippte nicht zurück"] : []),
    ...(amEnde === null ? ["die neue Eingabe kam nicht auf der Platte an"] : amEnde.includes("von-aussen") ? [] : ["nach dem Befehl und einer neuen Eingabe ist die Änderung von außen auf der Platte verloren"]),
    ...(danach === null ? ["Mod+Z nimmt das Getippte nicht zurück"] : danach !== soll ? ["auf der Platte steht etwas anderes als vorher plus die Änderung von außen"] : []),
    ...(imEditor?.includes("von-aussen") ? [] : ["Mod+Z nimmt die Änderung von außen mit zurück"]),
  ];
  return { ok: mangel.length === 0, detail: mangel.length ? mangel.join(" · ") : "das Getippte ist weg, die Änderung von außen steht noch da, Ansicht und Platte gleich, auch nach dem Befehl und einer neuen Eingabe" };
}

/** F9 — eine Notiz mit einem Byte aus Latin-1: Obsidian zeigt sie, der Schreiber lehnt sie ab, sonst gingen ihre Umlaute verloren. Bis Kit 0.171.1 blieb das Modal ohne Meldung mit gesperrtem Knopf stehen. */
async function pruefeSchreibfehler(cdp: Cdp, notiz: string, knopfSel: string): Promise<void> {
  const F9 = PUNKTE_JE_SECTION.repair!.find((n) => n.startsWith("F9 "))!;
  const bytes = `${notiz}gr\xFC\xDFe\n`;
  const lesen = `Array.from(new Uint8Array(await app.vault.adapter.readBinary(${JSON.stringify(SMOKE_REPAIR_NOTE)}))).map((b) => String.fromCharCode(b)).join("")`;
  try {
    await cdp.evaluate(`
      const s = ${JSON.stringify(bytes)};
      await app.vault.adapter.writeBinary(${JSON.stringify(SMOKE_REPAIR_NOTE)}, Uint8Array.from(s, (c) => c.charCodeAt(0)).buffer);
      return true;
    `);
    const da = await pollUntil<boolean>(cdp, inView(`return root.querySelector(${JSON.stringify(knopfSel)}) && root.textContent.includes("gr\uFFFD") ? true : null;`), 15_000, 400);
    if (!da) { unmeasured(F9, "die Notiz mit dem Latin-1-Byte erschien nicht im Lesemodus"); return; }
    if (!(await klick(cdp, elImView(`return root.querySelector(${JSON.stringify(knopfSel)});`)))) { unmeasured(F9, "der Reparatur-Knopf war nicht klickbar"); return; }
    const anwenden = `document.querySelector(".json-repair-modal .modal-button-container button.mod-cta")`;
    const bereit = await pollUntil<boolean>(cdp, `const b = ${anwenden}; return document.querySelector(".json-repair-modal .okit-redline") && b && !b.disabled ? true : null;`, 15_000, 300);
    if (!bereit || !(await klick(cdp, anwenden))) { unmeasured(F9, "der Vorschlag wurde nicht anwendbar"); return; }
    const nach = await pollUntil<{ satz: string; frei: boolean; vergleich: boolean }>(cdp, `
      const st = document.querySelector(".json-repair-modal .json-repair-status.is-error"), b = ${anwenden};
      return st ? { satz: st.textContent, frei: Boolean(b) && !b.disabled, vergleich: Boolean(document.querySelector(".json-repair-modal .okit-redline")) } : null;
    `, 8000, 250);
    const gleich = (await cdp.evaluate<string>(`return ${lesen};`)) === bytes;
    check(F9, nach !== null && nach.frei && nach.vergleich && gleich, nach === null ? `keine Meldung im Modal, Datei ${gleich ? "unberührt" : "GEÄNDERT"}` : `Meldung ${JSON.stringify(nach.satz.slice(0, 90))}, Anwenden ${nach.frei ? "frei" : "GESPERRT"}, Vergleich ${nach.vergleich ? "steht noch da" : "WEG"}, Datei ${gleich ? "Byte für Byte gleich" : "GEÄNDERT"}`);
  } finally {
    await cdp.evaluate(`document.querySelector(".json-repair-modal .modal-button-container button")?.click(); return true;`).catch(() => undefined);
    await pollUntil<boolean>(cdp, `return document.querySelector(".json-repair-modal") ? null : true;`, 5000, 250).catch(() => null);
  }
}

/** F10 — eine gültige Antwort, der vier Zeilen fehlen: bis 1.30.4 lehnte das Modal sie nur ab. Jetzt steht der Vergleich da, die Antwort lässt sich kopieren
 *  oder trotzdem anwenden, und die Notiz ändert sich erst mit diesem Klick. */
async function pruefeVergleich(cdp: Cdp, notiz: (block: string) => string, knopfSel: string, antwort: string, kaputt: string): Promise<void> {
  const F10 = PUNKTE_JE_SECTION.repair!.find((n) => n.startsWith("F10 "))!;
  const vorher = notiz(kaputt);
  const lesen = `await app.vault.read(app.vault.getAbstractFileByPath(${JSON.stringify(SMOKE_REPAIR_NOTE)}))`;
  const namen = (key: "repair.copy" | "repair.applyAnyway"): string[] => [JSON_EDITOR_STRINGS.en[key], JSON_EDITOR_STRINGS.de[key]];
  const knopfMit = (texte: string[]): string =>
    `[...document.querySelectorAll(".json-repair-modal .modal-button-container button")].find((b) => ${JSON.stringify(texte)}.includes(b.textContent))`;
  try {
    await cdp.evaluate(`
      await app.vault.modify(app.vault.getAbstractFileByPath(${JSON.stringify(SMOKE_REPAIR_NOTE)}), ${JSON.stringify(vorher)});
      return true;
    `);
    // Die Karte des NEUEN Blocks, nicht die noch stehende des vorigen Punkts: sein Fehler steht hinter Position 50, der alte davor.
    const da = await pollUntil<boolean>(
      cdp,
      inView(`const k = root.querySelector(".markdown-reading-view .json-codeblock.is-error .json-codeblock-error"); const m = k && /position (\\d+)/.exec(k.textContent); return m && Number(m[1]) > 50 ? true : null;`),
      15_000,
      400,
    );
    if (!da) { unmeasured(F10, "die Notiz mit dem sechszeiligen Block erschien nicht im Lesemodus"); return; }
    if (!(await klick(cdp, elImView(`return root.querySelector(${JSON.stringify(knopfSel)});`)))) { unmeasured(F10, "der Reparatur-Knopf war nicht klickbar"); return; }
    const stand = await pollUntil<{ gestrichen: string; kopieren: boolean; trotzdem: boolean }>(cdp, `
      const del = [...document.querySelectorAll(".json-repair-modal .okit-redline del")].map((n) => n.textContent).join(" ");
      const k = ${knopfMit(namen("repair.copy"))}, t = ${knopfMit(namen("repair.applyAnyway"))};
      return del && k && t ? { gestrichen: del, kopieren: !k.disabled, trotzdem: !t.disabled } : null;
    `, 15_000, 300);
    if (shotPfad !== null) writeFileSync(shotPfad.replace(/\.png$/, "-vergleich.png"), await capture(cdp));
    const unberuehrt = (await cdp.evaluate<string>(`return ${lesen};`)) === vorher;
    const geklicktKopie = stand !== null && (await klick(cdp, knopfMit(namen("repair.copy"))));
    const ablage = geklicktKopie
      ? await pollUntil<boolean>(cdp, `return (await navigator.clipboard.readText()).trim() === ${JSON.stringify(antwort)} ? true : null;`, 5000, 250)
      : null;
    const nachKopie = (await cdp.evaluate<string>(`return ${lesen};`)) === vorher;
    const angewendet = stand !== null && (await klick(cdp, knopfMit(namen("repair.applyAnyway"))));
    const geschrieben = angewendet
      ? await pollUntil<boolean>(cdp, `return ${lesen} === ${JSON.stringify(notiz(antwort))} ? true : null;`, 8000, 300)
      : null;
    check(
      F10,
      stand !== null && stand.gestrichen.includes("zwei") && stand.kopieren && stand.trotzdem && unberuehrt && Boolean(ablage) && nachKopie && Boolean(geschrieben),
      stand === null
        ? "kein Vergleich mit Durchgestrichenem und beiden Knöpfen"
        : `durchgestrichen ${stand.gestrichen.includes("zwei") ? "die fehlenden Zeilen" : "NICHT die fehlenden Zeilen"}, Datei davor ${unberuehrt && nachKopie ? "unberührt" : "GEÄNDERT"}, Zwischenablage ${ablage ? "trägt die Antwort" : "OHNE die Antwort"}, nach „Trotzdem anwenden“ ${geschrieben ? "genau die Antwort" : "NICHT die Antwort"}`,
    );
  } finally {
    await cdp.evaluate(`document.querySelector(".json-repair-modal .modal-button-container button")?.click(); return true;`).catch(() => undefined);
    await pollUntil<boolean>(cdp, `return document.querySelector(".json-repair-modal") ? null : true;`, 5000, 250).catch(() => null);
    // Die gestapelten Meldungen dieses Punkts liegen sonst über dem Reparatur-Knopf des nächsten.
    await cdp.evaluate(`document.querySelectorAll(".notice").forEach((n) => n.remove()); return true;`).catch(() => undefined);
  }
}

/** D7 — die Lage der Werkzeugleiste und jeder `scrollTop` ueber dem Baum, vor und nach Enter im Wertfeld, in einem niedrigen Blatt
 *  (800 × 340: so faellt ein Rollen der Ansicht auf, gefunden in der Aufnahme `jsonc-baum`). Getippt wird echt (`isTrusted`). */
async function pruefeRuheNachEnter(cdp: Cdp): Promise<void> {
  const D7 = PUNKTE_JE_SECTION.editieren!.find((n) => n.startsWith("D7 "))!;
  const lage = (): Promise<{ oben: number; gescrollt: string[] } | null> =>
    cdp.evaluate(inView(`
      const leiste = root.querySelector(".json-toolbar");
      if (!leiste) return null;
      const gescrollt = [];
      for (let e = root.querySelector(".json-tree-root"); e; e = e.parentElement) if (e.scrollTop !== 0) gescrollt.push(e.className.split(" ").slice(0, 2).join(".") + " " + Math.round(e.scrollTop));
      return { oben: Math.round(leiste.getBoundingClientRect().top * 10) / 10, gescrollt };
    `));
  const fenster = await cdp.evaluate<number[]>(`return window.require("electron").remote.getCurrentWindow().getSize();`);
  try {
    const teile: string[] = [];
    const fehler: string[] = [];
    // Eine Zeile oben im Bild und eine, die der Nutzer erst heranrollt: beide duerfen sich durch das Bestaetigen nicht bewegen.
    for (const [pfad, rollen] of [["compilerOptions.outDir", 0], ["compilerOptions.o17", 150]] as const) {
      const optionen: Record<string, unknown> = { target: "ES2022", outDir: "./dist" };
      for (let i = 0; i < 24; i++) optionen[`o${i}`] = `wert ${i}`;
      await openJsonFile(cdp, SMOKE_JSON, JSON.stringify({ compilerOptions: optionen }, null, 2));
      await runCommand(cdp, "expand-all");
      await bereichSetzen(cdp, 800, 340);
      const zeile = `.json-row[data-path="${pfad}"]`;
      await cdp.evaluate(inView(`
        for (let e = root.querySelector(".json-tree-root"); e; e = e.parentElement) if (/auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight) { e.scrollTop = ${rollen}; break; }
        await new Promise((r) => setTimeout(r, 300));
        return true;
      `));
      // Der Klick-Helfer rollt sein Ziel selbst in die Mitte; das geschieht hier vorab, damit nur die Bewegung des Pruefling zaehlt.
      await cdp.evaluate(inView(`root.querySelector('${zeile} .json-editable')?.scrollIntoView({ block: "center" }); await new Promise((r) => setTimeout(r, 300)); return true;`));
      const vor = await lage();
      const offen = (await klick(cdp, elImView(`return root.querySelector('${zeile} .json-editable');`))) && (await pollUntil<boolean>(cdp, inView(`return root.querySelector(".json-inline-edit") ? true : null;`), 4000, 100));
      await cdp.send("Input.insertText", { text: "./build" });
      const imFeld = await lage();
      const k = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };
      await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", text: "\r", ...k });
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...k });
      const fertig = await pollUntil<boolean>(cdp, inView(`return !root.querySelector(".json-inline-edit") && root.querySelector('${zeile}')?.textContent.includes("./build") ? true : null;`), 4000, 100);
      await new Promise((r) => setTimeout(r, 400));
      const nach = await lage();
      const fokus = await cdp.evaluate<string | null>(`return document.activeElement?.getAttribute("data-path") ?? null;`);
      const still = Boolean(vor && imFeld && nach) && vor!.oben === nach!.oben && vor!.oben === imFeld!.oben && vor!.gescrollt.join() === nach!.gescrollt.join();
      if (!(offen && fertig && still && fokus === pfad)) fehler.push(pfad);
      const z = (l: typeof vor): string => (l ? `${l.oben} px (${l.gescrollt.join(", ") || "nichts gescrollt"})` : "—");
      teile.push(`${pfad}: Leiste oben vorher ${z(vor)}, im Feld ${z(imFeld)}, nach Enter ${z(nach)}, Fokus ${String(fokus)}`);
    }
    check(D7, fehler.length === 0, teile.join(" | "));
  } catch (e) {
    unmeasured(D7, `Messung abgebrochen: ${(e as Error).message}`);
  } finally {
    await cdp.evaluate(`window.require("electron").remote.getCurrentWindow().setSize(${fenster.join(", ")}); return true;`).catch(() => undefined);
  }
}

/** M1 — die echte Mobil-Emulation (390 × 844). Sie laedt Obsidian neu, deshalb laeuft der Punkt ganz am Ende und mit eigener Verbindung.
 *  Deutsch: die Texte der Umschalter werden eingesetzt (dieselben wie in der deutschen Oberflaeche), der Rest der Leiste ist sprachlos. */
async function pruefeMobil(cdp: Cdp, haenge: () => Promise<Cdp>): Promise<Cdp> {
  const M1 = PUNKTE_JE_SECTION.mobil![0]!;
  let c = cdp;
  try {
    c = await mobilEin(cdp, haenge);
    await openJsonFile(c, SMOKE_JSON, JSON.stringify(SMOKE_DATA, null, 2));
    const teile: string[] = [];
    let ok = true;
    for (const sprache of ["en", "de"] as const) {
      const texte = [JSON_EDITOR_STRINGS[sprache]["view.tree"], JSON_EDITOR_STRINGS[sprache]["view.source"]];
      const m = await c.evaluate<{ innen: number; belegt: number; zeilen: number; knoepfe: number; klein: string[]; abstand: string } | null>(inView(`
        const leiste = root.querySelector(".json-toolbar");
        if (!leiste) return null;
        [...leiste.querySelectorAll(".json-mode-pill")].forEach((e, i) => { e.textContent = ${JSON.stringify(texte)}[i]; });
        await new Promise((r) => setTimeout(r, 200));
        const st = getComputedStyle(leiste);
        const gruppen = [...leiste.children].filter((e) => e.matches(".json-toolbar-btn, .json-mode-toggle") && e.getClientRects().length > 0);
        const r = gruppen.map((e) => e.getBoundingClientRect());
        const mitte = new Set(r.map((x) => Math.round((x.top + x.bottom) / 2)));
        const tipp = [...leiste.querySelectorAll(".json-toolbar-btn, .json-mode-pill")].filter((e) => e.getClientRects().length > 0);
        return {
          innen: leiste.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight),
          belegt: Math.round((r.reduce((n, x) => n + x.width, 0) + parseFloat(st.columnGap) * (r.length - 1)) * 10) / 10,
          zeilen: mitte.size, knoepfe: tipp.length, abstand: st.columnGap,
          klein: tipp.map((e) => [e.className.split(" ").at(-1), e.getBoundingClientRect()]).filter(([, b]) => b.width < 43.5 || b.height < 43.5).map(([n, b]) => n + " " + Math.round(b.width) + "x" + Math.round(b.height)),
        };
      `));
      if (shotPfad !== null) writeFileSync(shotPfad.replace(/(\.png)?$/, `-mobil-${sprache}.png`), await capture(c));
      if (!m || m.zeilen !== 1 || m.knoepfe !== 6 || m.klein.length > 0) ok = false;
      teile.push(m ? `${sprache}: ${m.knoepfe} Knöpfe in ${m.zeilen} Zeile(n), belegt ${m.belegt} von ${m.innen} (Abstand ${m.abstand})${m.klein.length ? `, unter 44: ${m.klein.join(", ")}` : ""}` : `${sprache}: keine Werkzeugleiste`);
    }
    check(M1, ok, teile.join(" | "));
  } catch (e) {
    unmeasured(M1, `Messung abgebrochen: ${(e as Error).message}`);
  } finally {
    await c.evaluate(`const f = app.vault.getAbstractFileByPath(${JSON.stringify(SMOKE_JSON)}); if (f) await app.vault.delete(f); return true;`).catch(() => undefined);
    await mobilAus(c);
  }
  return c;
}

const SECTIONS: Section[] = [
  {
    key: "ansicht",
    title: "A — Datei-Ansicht (Host-Claim, Lebenszyklus)",
    run: async (cdp) => {
      const opened = await openJsonFile(cdp, SMOKE_JSON, JSON.stringify(SMOKE_DATA, null, 2));
      const type = await activeViewType(cdp);
      check(
        "A1 .json öffnet in der Plugin-Ansicht",
        opened && type === VIEW_TYPE,
        `View-Typ: ${type}`,
      );

      const tree = await cdp.evaluate<{ rows: number; keys: string[] } | null>(
        inView(`
          const rows = [...root.querySelectorAll(".json-row")];
          return {
            rows: rows.length,
            keys: [...root.querySelectorAll(".json-key")].map((k) => k.textContent.trim()),
          };
        `),
      );
      const hatSchluessel = Boolean(
        tree && tree.keys.some((k) => k.includes("marker")) && tree.keys.some((k) => k.includes("nested")),
      );
      check(
        "A2 Tree rendert mit den erwarteten Schlüsseln",
        Boolean(tree) && tree!.rows > 0 && hatSchluessel,
        tree ? `${tree.rows} Zeile(n), Schlüssel: ${tree.keys.slice(0, 4).join(", ")}` : "kein Baum",
      );

      // A3 — 1.10.1: Bindestrich im Kommentar löste den Lossy-Guard aus und sperrte den Tree.
      const openedJsonc = await openJsonFile(cdp, SMOKE_JSONC, SMOKE_JSONC_TEXT);
      const jsonc = await cdp.evaluate<{ lossy: boolean; editable: number; rows: number } | null>(
        inView(`
          // SICHTBARKEIT, nicht Existenz: der Banner haengt dauerhaft im DOM und wird nur
          // ueber \`hidden\` weggeschaltet. Wer ihn per querySelector zaehlt, misst ihn in
          // JEDEM Lauf als "da" — ein Pruefpunkt, der immer rot ist, sagt nichts.
          const banner = root.querySelector(".json-lossy-banner");
          return {
            lossy: Boolean(banner) && banner.getClientRects().length > 0,
            editable: root.querySelectorAll(".json-editable").length,
            rows: root.querySelectorAll(".json-row").length,
          };
        `),
      );
      check(
        "A3 .jsonc mit Kommentar bleibt editierbar (kein Lossy-Banner)",
        openedJsonc && Boolean(jsonc) && !jsonc!.lossy && jsonc!.editable > 0,
        jsonc
          ? `Lossy-Banner: ${jsonc.lossy ? "DA" : "keins"}, ${jsonc.editable} editierbare(r) Wert(e)`
          : "keine Ansicht",
      );

      // A4 — kaputtes JSON: der Modus wird erzwungen, nicht nur ein Banner gezeigt.
      await openJsonFile(cdp, SMOKE_BAD, '{"a": 1,,}');
      const bad = await pollUntil<{ banner: string; source: boolean }>(
        cdp,
        inView(`
          const banner = root.querySelector(".json-error-banner");
          if (!banner || banner.getClientRects().length === 0) return null;
          return {
            banner: banner.textContent.trim(),
            source: Boolean(root.querySelector(".cm-content")),
          };
        `),
        8000,
        300,
      );
      check(
        "A4 Kaputtes JSON erzwingt Source-Modus + Fehler-Banner",
        Boolean(bad) && bad!.source && /\d/.test(bad!.banner),
        bad ? `„${bad.banner}", CodeMirror: ${bad.source ? "da" : "fehlt"}` : "kein Banner",
      );

      // A5 — Tree/Source-Pillen sind Zustands-Knoepfe (UI-STANDARD §8): aria-pressed folgt dem Modus.
      const pillen = `[...root.querySelectorAll(".json-mode-pill")].map((b) => b.getAttribute("aria-pressed"))`;
      const offen5 = await openJsonFile(cdp, SMOKE_JSON, JSON.stringify(SMOKE_DATA, null, 2));
      const vorherPillen = offen5 ? await cdp.evaluate<Array<string | null>>(inView(`return ${pillen};`)) : [];
      const geklickt5 = offen5 && (await klick(cdp, elImView(`return root.querySelectorAll(".json-mode-pill")[1] ?? null;`)));
      const nachherPillen = geklickt5
        ? await pollUntil<Array<string | null>>(
            cdp,
            inView(`const a = ${pillen}; return a[1] === "true" ? a : null;`),
            5000,
            250,
          )
        : null;

      // A6/A7 — der Quelltext-Editor. Bis 1.30.1 sprang der Fokus nach Mod+F in den Text zurueck, und das Suchwort ueberschrieb die Markierung
      // in der Datei; im dunklen Design standen Schreibmarke und Suchleiste in hellen Farben. Gemessen, solange A5 den Quelltext zeigt.
      const ansicht = "app.workspace.getMostRecentLeaf(app.workspace.rootSplit)?.view?.containerEl";
      const quelltext = nachherPillen !== null;
      const farben = quelltext ? await pruefeFarben(cdp, ansicht, "marker") : { ok: false, detail: "der Quelltext ist nicht offen (A5)" };
      const suche = quelltext ? await pruefeSuche(cdp, ansicht, "marker", "zahl") : farben;
      const zurueck = quelltext ? await pruefeRueckgaengig(cdp, ansicht) : farben;
      // Zustand zurueck: die folgenden Abschnitte setzen den Tree-Modus voraus (die Ansicht behaelt ihn beim Wiederoeffnen).
      if (geklickt5) {
        await klick(cdp, elImView(`return root.querySelectorAll(".json-mode-pill")[0] ?? null;`));
        await pollUntil<boolean>(cdp, inView(`return root.querySelector(".json-tree-root") ? true : null;`), 5000, 250);
      }
      check(
        "A5 Tree/Source-Pillen tragen aria-pressed und wechseln mit dem Modus",
        JSON.stringify(vorherPillen) === '["true","false"]' && JSON.stringify(nachherPillen) === '["false","true"]',
        `vorher ${JSON.stringify(vorherPillen)}, nach Klick auf Source ${JSON.stringify(nachherPillen)}`,
      );
      check("A6 Suche im Quelltext: Mod+F führt ins Suchfeld, das Suchwort überschreibt nichts in der Datei, Escape führt zurück", suche.ok, suche.detail);
      check("A7 Quelltext in Hell und Dunkel lesbar: Schreibmarke, Zeilennummern, Suchleiste, Treffer", farben.ok, farben.detail);
      check("A8 Mod+Z im Quelltext nimmt das zuletzt Getippte zurück, eine Änderung von außen bleibt stehen", zurueck.ok, zurueck.detail);
    },
  },

  {
    key: "layout",
    title: "B — Layout & Theme (echtes CSS, echte Geometrie)",
    run: async (cdp) => {
      await openJsonFile(cdp, SMOKE_JSON, JSON.stringify(SMOKE_DATA, null, 2));
      await runCommand(cdp, "collapse-all");

      // B1 — 1.10.2: das Trennkomma war ein nackter Textnode in einer Flex-Zeile und
      // wurde hinter die GANZE Box des Wertes gesetzt. Zusammen mit einem eingeklappten
      // Teilbaum, der weiter die Breite seiner versteckten Kinder trug, driftete es pro
      // Zeile unterschiedlich weit nach rechts. Gemessen wird deshalb der Abstand,
      // nicht die Existenz einer Klasse — die Klasse gab es im Defektfall auch.
      const komma = await cdp.evaluate<{ elemente: number; luecke: number; text: string } | null>(
        inView(`
          // DIREKTE Kinder: \`querySelector\` findet sonst Chip und Komma verschiedener
          // Verschachtelungsebenen und vergleicht zwei Punkte, die nie zusammengehoerten
          // (gemessen im ersten Lauf: -437px, ein Treiberfehler, kein Befund).
          const container = [...root.querySelectorAll(".json-container")]
            .find((c) => c.querySelector(":scope > .json-collapse-chip") && c.querySelector(":scope > .json-comma"));
          if (!container) return null;
          const chip = container.querySelector(":scope > .json-collapse-chip");
          const comma = container.querySelector(":scope > .json-comma");
          const cr = chip.getBoundingClientRect();
          const kr = comma.getBoundingClientRect();
          return {
            elemente: root.querySelectorAll(".json-comma").length,
            luecke: Math.round(kr.left - cr.right),
            text: comma.textContent.trim(),
          };
        `),
      );
      check(
        "B1 Trennkomma dockt am eingeklappten Wert an",
        Boolean(komma) && komma!.text === "," && komma!.luecke >= 0 && komma!.luecke <= 24,
        komma ? `${komma.luecke}px hinter dem Collapse-Chip (${komma.elemente} Komma-Elemente)` : "kein Komma gefunden",
      );

      // B2 — „Höhe 0 heißt nicht Platz 0": eine Box mit `max-height: 0` trägt weiter die
      // intrinsische Breite ihrer versteckten Kinder. Nur echtes Layout beantwortet das.
      const eingeklappt = await cdp.evaluate<{ display: string; breite: number } | null>(
        inView(`
          const content = root.querySelector(".json-content.collapsed");
          if (!content) return null;
          return {
            display: getComputedStyle(content).display,
            breite: content.getBoundingClientRect().width,
          };
        `),
      );
      check(
        "B2 Eingeklappter Teilbaum beansprucht keine Breite",
        Boolean(eingeklappt) && eingeklappt!.display === "none" && eingeklappt!.breite === 0,
        eingeklappt ? `display: ${eingeklappt.display}, Breite: ${eingeklappt.breite}px` : "nichts eingeklappt",
      );

      await runCommand(cdp, "expand-all");

      // B3 — Theme-Variablen greifen wirklich. Erst Existenz belegen, dann Eigenschaft
      // prüfen: ein Vergleich gegen ein fehlendes Element wird sonst ausgerechnet im
      // Defektfall grün.
      const farben = await cdp.evaluate<{ key: string; str: string } | null>(
        inView(`
          const key = root.querySelector(".json-key");
          const str = root.querySelector(".json-string");
          if (!key || !str) return null;
          return { key: getComputedStyle(key).color, str: getComputedStyle(str).color };
        `),
      );
      const gesetzt = (c: string): boolean => c !== "" && !/rgba\(0, 0, 0, 0\)/.test(c);
      check(
        "B3 Theme-Farben greifen (Key ≠ String, beide gesetzt)",
        Boolean(farben) && gesetzt(farben!.key) && gesetzt(farben!.str) && farben!.key !== farben!.str,
        farben ? `Key ${farben.key} · String ${farben.str}` : "keine Elemente",
      );

      // B4 — die `[hidden]`-Falle (1.8.0): ein Klassen-`display:` schlägt das UA-
      // `[hidden] { display: none }` bei gleicher Spezifität. Gemessen wird die
      // Sichtbarkeit, nicht das Attribut — das Attribut stimmte im Defektfall.
      const versteckt = await cdp.evaluate<{ gefunden: number; sichtbar: string[] } | null>(
        inView(`
          const kandidaten = [...root.querySelectorAll("[hidden]")];
          if (kandidaten.length === 0) return null;
          const sichtbar = kandidaten
            .filter((el) => el.getClientRects().length > 0)
            .map((el) => el.className || el.tagName);
          return { gefunden: kandidaten.length, sichtbar };
        `),
      );
      if (!versteckt) {
        unmeasured("B4 [hidden]-Elemente sind wirklich unsichtbar", "kein [hidden]-Element in dieser Szene");
      } else {
        check(
          "B4 [hidden]-Elemente sind wirklich unsichtbar",
          versteckt.sichtbar.length === 0,
          `${versteckt.gefunden} geprüft${versteckt.sichtbar.length ? `, sichtbar trotz hidden: ${versteckt.sichtbar.join(", ")}` : ""}`,
        );
      }

      // B5 — die A11y-Ansage-Region traegt Text, den NIEMAND sehen soll. Der Unit-Test dazu
      // prueft die CSS-QUELLE (`position: absolute`, 1 px, `overflow: hidden`, kein `display: none`) und
      // kann nicht sagen, ob das auch WIRKT. Genau diese Haelfte misst hier der echte
      // Browser — und zwar in beide Richtungen, denn beide Fehler sind moeglich: sichtbar
      // (Text steht im Baum) und stumm (`display: none` nimmt das Element aus dem
      // Accessibility-Tree, dann wird nie etwas angesagt).
      const region = await cdp.evaluate<{
        w: number;
        h: number;
        display: string;
        visibility: string;
      } | null>(
        inView(`
          const el = root.querySelector(".json-a11y-announce");
          if (!el) return null;
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return {
            w: Math.round(r.width),
            h: Math.round(r.height),
            display: cs.display,
            visibility: cs.visibility,
          };
        `),
      );
      const unsichtbar = Boolean(region && region.w <= 2 && region.h <= 2);
      const hoerbar = Boolean(
        region && region.display !== "none" && region.visibility !== "hidden",
      );
      check(
        "B5 A11y-Ansage-Region ist unsichtbar, aber nicht stumm",
        Boolean(region) && unsichtbar && hoerbar,
        !region
          ? "keine .json-a11y-announce in der Ansicht"
          : `${region.w}x${region.h}px, display: ${region.display}, visibility: ${region.visibility}`,
      );

      // B6 — ein langer Wert (API-Schluessel) stand in tiefen Dateien Zeichen fuer Zeichen untereinander: jede
      // Ebene nahm ~21px Einzug, der Wert zahlt die Rechnung. Gemessen wird die echte Breite des Strings in
      // einer 16 Ebenen tiefen Datei. Gegenprobe im selben Lauf: ohne Mindestbreite und mit dem alten
      // overflow:hidden muss er spuerbar schmaler sein, sonst misst der Punkt den Fix gar nicht.
      const SCHLUESSEL = "sk-test-" + "Ab3dEf9hJk".repeat(8);
      let tief: Record<string, unknown> = { apiKey: SCHLUESSEL };
      for (let i = 0; i < 16; i++) tief = { ebene: tief };
      const offenB6 = await openJsonFile(cdp, SMOKE_JSON, JSON.stringify(tief, null, 2));
      await runCommand(cdp, "expand-all");
      const messeString = `
        const s = [...root.querySelectorAll(".json-string")].find((el) => el.textContent.includes("sk-test-"));
        if (!s) return null;
        const r = s.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height), pane: Math.round(root.getBoundingClientRect().width) };
      `;
      const mitDeckel = offenB6 ? await cdp.evaluate<{ w: number; h: number; pane: number } | null>(inView(messeString)) : null;
      // Fuer die Aufnahme zum String scrollen (er liegt in 16 Ebenen weit rechts unten) und die Scrollweite mitmessen.
      const zumString = `
        const s = [...root.querySelectorAll(".json-string")].find((el) => el.textContent.includes("sk-test-"));
        if (!s) return null;
        s.scrollIntoView({ block: "center", inline: "center" });
        let sc = s.parentElement;
        while (sc && !/(auto|scroll)/.test(getComputedStyle(sc).overflowX)) sc = sc.parentElement;
        const tb = root.querySelector(".json-toolbar");
        return {
          scrollLeft: sc ? Math.round(sc.scrollLeft) : -1,
          scrollW: sc ? sc.scrollWidth : -1,
          clientW: sc ? sc.clientWidth : -1,
          toolbarLinks: tb ? Math.round(tb.getBoundingClientRect().left) : null,
          paneLinks: sc ? Math.round(sc.getBoundingClientRect().left) : null,
        };
      `;
      const toolbarVorScroll = offenB6
        ? await cdp.evaluate<number | null>(inView(`const tb = root.querySelector(".json-toolbar"); return tb ? Math.round(tb.getBoundingClientRect().left) : null;`))
        : null;
      const scrollNachher = offenB6 ? await cdp.evaluate<unknown>(inView(zumString)) : null;
      console.log("SCROLL nachher", JSON.stringify(scrollNachher));
      const sn = scrollNachher as { scrollLeft: number; toolbarLinks: number | null; paneLinks: number | null } | null;
      // Gegenprobe der Werkzeugleiste: ohne `position: sticky` muss sie beim selben Scroll aus dem Bild wandern.
      const toolbarOhneSticky = offenB6
        ? await cdp.evaluate<number | null>(
            inView(`
              const st = document.createElement("style");
              st.textContent = ".json-toolbar { position: static !important; }";
              document.head.appendChild(st);
              const tb = root.querySelector(".json-toolbar");
              const links = tb ? Math.round(tb.getBoundingClientRect().left) : null;
              st.remove();
              return links;
            `),
          )
        : null;
      const seitlichGescrollt = Boolean(sn) && sn!.scrollLeft > 100;
      const toolbarBleibt = Boolean(sn) && sn!.toolbarLinks !== null && toolbarVorScroll !== null && Math.abs(sn!.toolbarLinks - toolbarVorScroll) <= 2;
      if (shotPfad !== null && offenB6) writeFileSync(`${shotPfad}-b6-nachher.png`, await capture(cdp));
      const ohneDeckel = offenB6
        ? await (async () => {
            await cdp.evaluate(
              inView(`
                const st = document.createElement("style");
                st.id = "smoke-ohne-boden";
                st.textContent = ".json-string { min-width: 0 !important; } .json-content { overflow: hidden !important; }";
                document.head.appendChild(st);
                return true;
              `),
            );
            console.log("SCROLL vorher", JSON.stringify(await cdp.evaluate<unknown>(inView(zumString))));
            if (shotPfad !== null) writeFileSync(`${shotPfad}-b6-vorher.png`, await capture(cdp));
            const m = await cdp.evaluate<{ w: number; h: number; pane: number } | null>(inView(messeString));
            await cdp.evaluate(inView(`document.getElementById("smoke-ohne-boden")?.remove(); return true;`));
            return m;
          })()
        : null;
      check(
        "B6 Ein langer String bleibt in tiefer Verschachtelung lesbar (Mindestbreite)",
        Boolean(mitDeckel) &&
          Boolean(ohneDeckel) &&
          mitDeckel!.w >= 200 &&
          mitDeckel!.h <= 200 &&
          mitDeckel!.w > ohneDeckel!.w + 100 &&
          seitlichGescrollt &&
          toolbarBleibt &&
          toolbarOhneSticky !== null &&
          toolbarVorScroll !== null &&
          toolbarVorScroll - toolbarOhneSticky > 100,
        mitDeckel && ohneDeckel
          ? `String ${mitDeckel.w}px breit, ${mitDeckel.h}px hoch (Pane ${mitDeckel.pane}px); ohne Boden ${ohneDeckel.w}px x ${ohneDeckel.h}px; Ansicht ${sn ? `${sn.scrollLeft}px seitlich gescrollt, Werkzeugleiste links bei ${sn.toolbarLinks} (vor dem Scrollen ${toolbarVorScroll}, ohne sticky ${toolbarOhneSticky})` : "nicht gescrollt"}`
          : "String nicht gefunden",
      );

      // B7 — Handy (is-mobile): der gefaltete Brotkrumen (root, …, drei Segmente, ⤢) brach am iPhone mit Theme-Schrift
      // in eine zweite Zeile um (Segmente 62 statt 49 px breit, 1.22.1 gemessen am Geraet; die Mobil-Emulation mit der
      // Mac-Schrift zeigte es nicht). Hier ohne `emulateMobile` (es laedt Obsidian neu und bricht den Lauf): die Klasse
      // `is-mobile` auf dem Body, die Werkzeugleiste auf 378 px (Brotkrumen 354 px) und eine breite Schrift (Monospace
      // 12 px: 7,2 px je Zeichen wie am Geraet). Zwei Faelle: Schluessel `ebene14` und sehr lange Schluessel.
      // Gegenprobe im selben Lauf: ohne Nowrap und ohne Schrumpfen muss derselbe Aufbau in zwei Zeilen brechen.
      const messeB7 = async (schluessel: string[], extraCss: string) => {
        const tiefB7: Record<string, unknown> = {};
        let cur: Record<string, unknown> = tiefB7;
        for (const k of schluessel) {
          const next: Record<string, unknown> = {};
          cur[k] = next;
          cur = next;
        }
        cur.marker = 1;
        if (!(await openJsonFile(cdp, SMOKE_JSON, JSON.stringify(tiefB7, null, 2)))) return null;
        await runCommand(cdp, "expand-all");
        return cdp.evaluate<{ zeilen: number; h: number; w: number; segMin: number; fokusB: number; fokusDrueber: number; ellipse: boolean } | null>(
          inView(`
            const pfad = ${JSON.stringify(schluessel.join("."))};
            const row = root.querySelector('.json-row[data-path="' + pfad + '"]');
            if (!row) return null;
            const warMobil = document.body.classList.contains("is-mobile");
            const st = document.createElement("style");
            st.id = "smoke-b7";
            st.textContent = ".json-toolbar { width: 378px !important; box-sizing: border-box !important; } .json-breadcrumb { font-family: monospace !important; font-size: 12px !important; }" + ${JSON.stringify(extraCss)};
            document.head.appendChild(st);
            document.body.classList.add("is-mobile");
            try {
              row.click();
              await new Promise((r) => setTimeout(r, 400));
              const bc = root.querySelector(".json-breadcrumb");
              if (!bc) return null;
              const r = bc.getBoundingClientRect();
              const kinder = [...bc.children].filter((e) => e.matches(".bc-seg, .bc-focus-btn"));
              const tops = new Set(kinder.map((e) => Math.round(e.getBoundingClientRect().top)));
              const segs = [...bc.querySelectorAll(".bc-seg")].map((e) => e.getBoundingClientRect().width);
              const f = bc.querySelector(".bc-focus-btn");
              const fr = f ? f.getBoundingClientRect() : null;
              return {
                zeilen: tops.size,
                h: Math.round(r.height),
                w: Math.round(r.width),
                segMin: Math.round(Math.min(...segs) * 10) / 10,
                fokusB: fr ? Math.round(fr.width * 10) / 10 : -1,
                fokusDrueber: fr ? Math.round(fr.right - r.right) : 999,
                ellipse: Boolean(bc.querySelector(".bc-ellipsis")),
              };
            } finally {
              st.remove();
              if (!warMobil) document.body.classList.remove("is-mobile");
            }
          `),
        );
      };
      const ebenen = Array.from({ length: 16 }, (_, i) => `ebene${i + 1}`);
      const langeSchluessel = [...Array.from({ length: 13 }, (_, i) => `e${i + 1}`), "konfiguration_mit_langem_namen", "noch_ein_sehr_langer_schluessel_name", "und_ein_dritter_langer_schluessel"];
      const b7Normal = await messeB7(ebenen, "");
      const b7Lang = await messeB7(langeSchluessel, "");
      const b7Gegenprobe = await messeB7(ebenen, ".json-breadcrumb { flex-wrap: wrap !important; } .bc-seg { flex-shrink: 0 !important; overflow: visible !important; }");
      const einZeilig = (m: typeof b7Normal): boolean =>
        Boolean(m) && m!.ellipse && m!.zeilen === 1 && m!.h <= 48 && m!.w >= 350 && m!.segMin >= 43.5 && m!.fokusB >= 43.5 && m!.fokusDrueber <= 1;
      check(
        "B7 Handy: der gefaltete Brotkrumen bleibt bei 354 px in einer Zeile, auch mit breiter Schrift und langen Schlüsseln",
        einZeilig(b7Normal) && einZeilig(b7Lang) && Boolean(b7Gegenprobe) && b7Gegenprobe!.zeilen >= 2,
        `ebene1…16: ${b7Normal ? `${b7Normal.zeilen} Zeile(n), ${b7Normal.w} x ${b7Normal.h} px, kleinstes Segment ${b7Normal.segMin} px, ⤢ ${b7Normal.fokusB} px, ${b7Normal.fokusDrueber} px ueber dem Rand` : "nicht gemessen"}; lange Schluessel: ${b7Lang ? `${b7Lang.zeilen} Zeile(n), ${b7Lang.h} px hoch, kleinstes Segment ${b7Lang.segMin} px, ⤢ ${b7Lang.fokusB} px` : "nicht gemessen"}; Gegenprobe (Umbruch erlaubt, kein Schrumpfen): ${b7Gegenprobe ? `${b7Gegenprobe.zeilen} Zeile(n), ${b7Gegenprobe.h} px hoch` : "nicht gemessen"}`,
      );
    },
  },

  {
    key: "navigation",
    title: "C — Navigation (Befehle, Sichtbarkeit, Fokus)",
    run: async (cdp) => {
      await openJsonFile(cdp, SMOKE_JSON, JSON.stringify(SMOKE_DATA, null, 2));

      await runCommand(cdp, "expand-all");
      const offen = await cdp.evaluate<number>(
        inView(`return root.querySelectorAll(".json-content.collapsed").length;`),
      );
      await runCommand(cdp, "collapse-all");
      const zu = await cdp.evaluate<{ collapsed: number; gesamt: number }>(
        inView(`
          return {
            collapsed: root.querySelectorAll(".json-content.collapsed").length,
            gesamt: root.querySelectorAll(".json-content").length,
          };
        `),
      );
      check(
        "C1 collapse-all / expand-all wirken auf alle Container",
        offen === 0 && zu.gesamt > 0 && zu.collapsed === zu.gesamt,
        `expand-all: ${offen} zu · collapse-all: ${zu.collapsed}/${zu.gesamt} zu`,
      );

      // C2 — der Defekt, der einen Monat lebte: `scrollToPath` expandierte die Vorfahren
      // seines Ziels nicht, und seit 1.10.2 (`display: none`) war der Sprung damit ein
      // vollständiger No-Op. Gefahren wird der NUTZERWEG: Zeile anklicken (echter Klick,
      // damit der Brotkrumen gesetzt wird), alles einklappen, Brotkrumen-Segment klicken.
      await runCommand(cdp, "expand-all");
      const zielVorhanden = await cdp.evaluate<boolean>(
        inView(`return Boolean(root.querySelector('.json-row[data-path="nested.deep.leaf"]'));`),
      );
      if (!zielVorhanden) {
        unmeasured("C2 Sprung in einen eingeklappten Ast macht die Zeile sichtbar", "Zielzeile nicht im Baum");
      } else {
        await klick(cdp, elImView(`return root.querySelector('.json-row[data-path="nested.deep.leaf"] .json-key');`));
        await new Promise((r) => setTimeout(r, 400));
        const segmente = await cdp.evaluate<string[]>(
          inView(`return [...root.querySelectorAll(".bc-seg")].map((s) => s.textContent.trim());`),
        );
        await runCommand(cdp, "collapse-all");
        const vorher = await cdp.evaluate<boolean>(
          inView(`
            const row = root.querySelector('.json-row[data-path="nested.deep.leaf"]');
            return Boolean(row) && row.getClientRects().length > 0;
          `),
        );
        // Auf das letzte Segment klicken: es zeigt auf die Zeile selbst, also genau den
        // Sprung, der im Defektfall nichts tat.
        const geklickt = await klick(
          cdp,
          elImView(`
            const segs = [...root.querySelectorAll(".bc-seg")];
            return segs.length ? segs[segs.length - 1] : null;
          `),
        );
        const nachher = await pollUntil<boolean>(
          cdp,
          inView(`
            const row = root.querySelector('.json-row[data-path="nested.deep.leaf"]');
            return Boolean(row) && row.getClientRects().length > 0;
          `),
          6000,
          300,
        );
        check(
          "C2 Sprung in einen eingeklappten Ast macht die Zeile sichtbar",
          segmente.length > 0 && geklickt && !vorher && nachher === true,
          `Brotkrumen: ${segmente.join(" › ") || "(leer)"} · vor dem Klick sichtbar: ${vorher ? "ja (Szene ungültig)" : "nein"} · danach: ${nachher ? "ja" : "nein"}`,
        );
      }

      // C3 — Suche: Trefferzahl und Weiterspringen. Gemessen wird, was im Baum markiert
      // ist, nicht was die Suchfunktion zurückgibt.
      await runCommand(cdp, "expand-all");
      const suche = await cdp.evaluate<{ treffer: number; zaehler: string; aktiv: string | null } | null>(
        inView(`
          const input = root.querySelector(".json-search-input");
          if (!input) return null;
          input.value = "alpha";
          input.dispatchEvent(new Event("input", { bubbles: true }));
          await new Promise((r) => setTimeout(r, 400));
          const aktiv = root.querySelector(".json-match-active");
          return {
            treffer: root.querySelectorAll(".json-match").length,
            zaehler: (root.querySelector(".json-search-count")?.textContent ?? "").trim(),
            aktiv: aktiv ? aktiv.getAttribute("data-path") : null,
          };
        `),
      );
      check(
        "C3 Suche markiert Treffer und zählt sie",
        Boolean(suche) && suche!.treffer > 0 && /\d/.test(suche!.zaehler),
        suche ? `${suche.treffer} markiert, Zähler „${suche.zaehler}"` : "keine Suchleiste",
      );

      // C4 — der Knopf der Werkzeugleiste (nicht der Befehl): „Alles einklappen“ laesst die erste Ebene sichtbar,
      // sonst muss man nach jedem Einklappen erst wieder aufklappen, um sich umzusehen.
      // C3 hat eine Suche offen gelassen; ein aktiver Filter blendet Zeilen aus und verfaelscht die Sichtbarkeitsmessung.
      await cdp.evaluate(
        inView(`
          const input = root.querySelector(".json-search-input");
          if (input) {
            input.value = "";
            input.dispatchEvent(new Event("input", { bubbles: true }));
          }
          return true;
        `),
      );
      await openJsonFile(cdp, SMOKE_JSON, JSON.stringify(SMOKE_DATA, null, 2));
      await runCommand(cdp, "expand-all");
      const knopf = `return root.querySelector(".json-collapse-toggle-btn");`;
      const erster = await klick(cdp, elImView(knopf));
      const nachErstem = erster
        ? await cdp.evaluate<{ wurzelZu: boolean; tieferOffen: number; tieferGesamt: number; marker: boolean; label: string } | null>(
            inView(`
              const cs = [...root.querySelectorAll(".json-container")];
              const wurzel = cs.find((c) => Number(c.dataset.depth) === 0);
              const tiefer = cs.filter((c) => Number(c.dataset.depth) >= 1);
              const row = root.querySelector('.json-row[data-path="marker"]');
              return {
                wurzelZu: Boolean(wurzel) && wurzel.classList.contains("is-collapsed"),
                tieferOffen: tiefer.filter((c) => !c.classList.contains("is-collapsed")).length,
                tieferGesamt: tiefer.length,
                marker: Boolean(row) && row.getClientRects().length > 0,
                label: root.querySelector(".json-collapse-toggle-btn")?.getAttribute("aria-label") ?? "",
              };
            `),
          )
        : null;
      const zweiter = erster && (await klick(cdp, elImView(knopf)));
      const nachZweitem = zweiter
        ? await cdp.evaluate<number>(inView(`return root.querySelectorAll(".json-content.collapsed").length;`))
        : -1;
      check(
        "C4 Der Einklapp-Knopf lässt die erste Ebene sichtbar und klappt beim zweiten Klick alles auf",
        Boolean(nachErstem) &&
          !nachErstem!.wurzelZu &&
          nachErstem!.tieferGesamt > 0 &&
          nachErstem!.tieferOffen === 0 &&
          nachErstem!.marker &&
          nachErstem!.label === "Expand all" &&
          nachZweitem === 0,
        nachErstem
          ? `Wurzel ${nachErstem.wurzelZu ? "ZU" : "offen"}, darunter ${nachErstem.tieferOffen}/${nachErstem.tieferGesamt} offen, erste Ebene ${nachErstem.marker ? "sichtbar" : "UNSICHTBAR"}, Knopf „${nachErstem.label}“; nach Klick 2: ${nachZweitem} zu`
          : "Knopf nicht klickbar",
      );

      // C5 — „Als Wurzel zeigen“: echter Klick auf die Zeilenaktion eines Containers, dann der Rueckweg ueber das
      // Wurzel-Segment des Brotkrumens. Danach die 16 Ebenen tiefe Datei: im Fokus steht der String im Bild, ohne
      // dass man 3000 px seitlich scrollen muss.
      await openJsonFile(cdp, SMOKE_JSON, JSON.stringify(SMOKE_DATA, null, 2));
      await runCommand(cdp, "expand-all");
      const fokusKnopf = `return root.querySelector('.json-row[data-path="nested"] > .json-row-actions .json-row-focus');`;
      // Der Knopf einer breiten Zeile liegt rechts ausserhalb des Sichtfensters (die Ansicht scrollt seitlich): erst hinscrollen.
      await cdp.evaluate(inView(`root.querySelector('.json-row[data-path="nested"] > .json-row-actions .json-row-focus')?.scrollIntoView({ inline: "center", block: "nearest" }); return true;`));
      const fokusGeklickt = await klick(cdp, elImView(fokusKnopf));
      if (fokusGeklickt) await new Promise((r) => setTimeout(r, 400));
      const imFokus = fokusGeklickt
        ? await cdp.evaluate<{ pfade: string[]; marker: boolean; wurzel: string } | null>(
            inView(`
              const pfade = [...root.querySelectorAll(".json-row")].map((r) => r.getAttribute("data-path"));
              return {
                pfade,
                marker: pfade.includes("marker"),
                wurzel: root.querySelector(".bc-seg-focus-root")?.textContent ?? "",
              };
            `),
          )
        : null;
      const zurueckGeklickt = fokusGeklickt && (await klick(cdp, elImView(`return root.querySelector(".bc-seg-root");`)));
      const wieder = zurueckGeklickt
        ? await cdp.evaluate<{ marker: boolean; markiert: number }>(
            inView(`
              return {
                marker: Boolean(root.querySelector('.json-row[data-path="marker"]')),
                markiert: root.querySelectorAll(".bc-seg-focus-root, .bc-seg-outside").length,
              };
            `),
          )
        : null;
      const SCHLUESSEL5 = "sk-test-" + "Ab3dEf9hJk".repeat(8);
      let tief5: Record<string, unknown> = { apiKey: SCHLUESSEL5 };
      for (let i = 0; i < 16; i++) tief5 = { ebene: tief5 };
      const offen5 = await openJsonFile(cdp, SMOKE_JSON, JSON.stringify(tief5, null, 2));
      await runCommand(cdp, "expand-all");
      const zweig = Array(14).fill("ebene").join(".");
      const tiefImFokus = offen5
        ? await cdp.evaluate<{ w: number; h: number; links: number; rechts: number; paneRechts: number } | null>(
            inView(`
              const btn = root.querySelector('.json-row[data-path="${zweig}"] > .json-row-actions .json-row-focus');
              if (!btn) return null;
              btn.click();
              await new Promise((r) => setTimeout(r, 300));
              const s = [...root.querySelectorAll(".json-string")].find((el) => el.textContent.includes("sk-test-"));
              if (!s) return null;
              const r = s.getBoundingClientRect();
              return { w: Math.round(r.width), h: Math.round(r.height), links: Math.round(r.left), rechts: Math.round(r.right), paneRechts: Math.round(root.getBoundingClientRect().right) };
            `),
          )
        : null;
      if (shotPfad !== null && tiefImFokus) writeFileSync(`${shotPfad}-c5-fokus-tief.png`, await capture(cdp));
      check(
        "C5 Fokus auf einen Zweig: die Zeilenaktion zeigt nur ihn, der Brotkrumen führt zurück, in 16 Ebenen Tiefe steht der String lesbar im Bild",
        Boolean(imFokus) &&
          imFokus!.pfade.length > 0 &&
          imFokus!.pfade.every((p) => p.startsWith("nested.")) &&
          !imFokus!.marker &&
          imFokus!.wurzel === "nested" &&
          Boolean(wieder) &&
          wieder!.marker &&
          wieder!.markiert === 0 &&
          Boolean(tiefImFokus) &&
          tiefImFokus!.w >= 200 &&
          tiefImFokus!.h <= 200 &&
          tiefImFokus!.rechts <= tiefImFokus!.paneRechts,
        imFokus
          ? `Fokus: ${imFokus.pfade.length} Zeile(n), Wurzel „${imFokus.wurzel}“, zurück: ${wieder ? (wieder.marker ? "ganze Datei" : "NICHT zurück") : "Klick fehlgeschlagen"}; tief: ${tiefImFokus ? `String ${tiefImFokus.w}×${tiefImFokus.h}px, rechts ${tiefImFokus.rechts} von ${tiefImFokus.paneRechts}` : "Fokus nicht erreicht"}`
          : "Zeilenaktion nicht klickbar",
      );

      // Aufräumen der Szene: Suche leeren, damit der nächste Abschnitt nicht gefiltert misst.
      await cdp.evaluate(
        inView(`
          const input = root.querySelector(".json-search-input");
          if (input) {
            input.value = "";
            input.dispatchEvent(new Event("input", { bubbles: true }));
          }
          return true;
        `),
      );
    },
  },

  {
    key: "editieren",
    title: "D — Editieren (echter Klick, echter Schreibweg)",
    run: async (cdp) => {
      await openJsonFile(cdp, SMOKE_JSON, JSON.stringify(SMOKE_DATA, null, 2));
      await runCommand(cdp, "expand-all");

      // D1 — echter Mausklick statt `element.click()`: ein synthetischer Klick trägt
      // `isTrusted: false` und läuft an Host-Pfaden vorbei, die an echten Zeigereingaben
      // hängen (Fokus, Blur, Tooltip). Ein Defekt genau dort bliebe unsichtbar.
      const geklickt = await klick(
        cdp,
        elImView(`return root.querySelector('.json-row[data-path="marker"] .json-editable');`),
      );
      const feld = await pollUntil<boolean>(
        cdp,
        inView(`return Boolean(root.querySelector(".json-inline-edit"));`),
        5000,
        200,
      );
      check(
        "D1 Echter Klick auf einen Wert öffnet das Inline-Feld",
        geklickt && feld === true,
        geklickt ? (feld ? "Feld offen" : "kein .json-inline-edit erschienen") : "Klickziel nicht gefunden",
      );

      // D2 — der Effekt ist die Datei auf der Platte, nicht der DOM-Zustand.
      const NEU = "geaendert-durch-smoke";
      await cdp.evaluate(
        inView(`
          const input = root.querySelector(".json-inline-edit");
          if (!input) return false;
          input.value = ${JSON.stringify(NEU)};
          input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
          await new Promise((r) => setTimeout(r, 300));
          return true;
        `),
      );
      const nachEdit = await fileContains(cdp, SMOKE_JSON, NEU);
      check(
        "D2 Geänderter Wert landet auf der Platte",
        Boolean(nachEdit),
        nachEdit ? "Datei trägt den neuen Wert" : "Datei unverändert (Schreibweg?)",
      );

      // D3 — Undo über den registrierten Befehl, gemessen wieder an der Datei.
      const undoLage = await cdp.evaluate<{ aktiv: string; kannUndo: boolean }>(`
        const leaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
        const v = leaf?.view;
        return {
          aktiv: app.workspace.getActiveFile()?.path ?? "(keine)",
          kannUndo: Boolean(v && typeof v.canUndo === "function" && v.canUndo()),
        };
      `);
      const undoOk = await runCommand(cdp, "undo-edit");
      const nachUndo = await fileContains(cdp, SMOKE_JSON, "unveraendert");
      // Die Vorbedingung gehoert MITGEPRUEFT, sonst misst dieser Punkt nichts: stand der
      // Ausgangswert vor dem Undo noch in der Datei (weil die Aenderung aus D2 gar nicht
      // ankam), dann ist „Ausgangswert zurueck" trivial wahr — der Punkt waere gruen, ohne
      // dass Undo irgendetwas getan haette. Gemessen 2026-09-02 mit `--klick-gegenprobe`:
      // ohne Klick fielen C2/D1/D2/D4/E3, D3 blieb als einziger faelschlich gruen.
      check(
        "D3 Undo stellt den Dateiinhalt wieder her",
        Boolean(nachEdit) && undoOk && Boolean(nachUndo),
        !nachEdit
          ? "Szene ungültig: die Änderung aus D2 stand gar nicht in der Datei — Undo hatte nichts rückgängig zu machen"
          : nachUndo
            ? "Ausgangswert zurück"
            : `Ausgangswert nicht zurück (Befehl lief: ${undoOk ? "ja" : "nein"}, canUndo: ${undoLage.kannUndo ? "ja" : "nein"}, aktive Datei: ${undoLage.aktiv})`,
      );

      // D4 — der duale Mutationspfad: eine `.jsonc`-Änderung darf die Kommentare nicht
      // wegwerfen. Auch das ist nur an der geschriebenen Datei zu sehen.
      await openJsonFile(cdp, SMOKE_JSONC, SMOKE_JSONC_TEXT);
      await runCommand(cdp, "expand-all");
      const jsoncGeklickt = await klick(
        cdp,
        elImView(`return root.querySelector('.json-row[data-path="wert"] .json-editable');`),
      );
      await cdp.evaluate(
        inView(`
          const input = root.querySelector(".json-inline-edit");
          if (!input) return false;
          input.value = "neu-mit-kommentar";
          input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
          await new Promise((r) => setTimeout(r, 300));
          return true;
        `),
      );
      const jsoncText = await fileContains(cdp, SMOKE_JSONC, "neu-mit-kommentar");
      check(
        "D4 .jsonc-Edit erhält die Kommentare",
        jsoncGeklickt && Boolean(jsoncText) && jsoncText!.includes("Binde-Strich"),
        jsoncText
          ? jsoncText.includes("Binde-Strich")
            ? "Kommentar steht noch in der Datei"
            : "Wert geschrieben, KOMMENTAR VERLOREN"
          : "Wert nicht geschrieben",
      );

      // D5 — Reorder nimmt den anhaengenden Kommentar mit (seit 2026-09-02). Gefahren wird
      // der Nutzerweg per Tastatur (Alt+Pfeil), nicht die Kernfunktion: gemessen werden soll
      // die ganze Kette Zeile → TreeView → jsonc.ts → Platte, und die Kernfunktion hat ihre
      // eigenen 7 Unit-Tests. Die zweite Haelfte der Regel steht mit in der Szene: der durch
      // eine Leerzeile abgetrennte Kommentar darf NICHT mitwandern.
      const REORDER = "_json-smoke-reorder.jsonc";
      await openJsonFile(cdp, REORDER, SMOKE_JSONC_REORDER);
      await runCommand(cdp, "expand-all");
      const zeileAktiv = await klick(
        cdp,
        elImView(`return root.querySelector('.json-row[data-path="a"] .json-key');`),
      );
      await pressKey(cdp, "ArrowDown", 1);
      // Gewartet wird auf einen Zustand, den es VOR der Bewegung nicht gibt. Die erste
      // Fassung pollte auf `"b"` — das stand schon in der Ausgangsdatei, der Poll kehrte
      // sofort zurueck und mass den Vorzustand. Der Schreibweg ist debounced (~2 s):
      // 500 ms nach der Taste traegt die Ansicht die neue Reihenfolge und die Platte noch
      // die alte (gemessen 2026-09-02).
      const bewegt = await fileContains(cdp, REORDER, "{\n  // gehoert zu b");
      // Gemessen wird die REIHENFOLGE der Marker in der Datei, nicht ihr blosses Vorkommen —
      // „alle vier noch da" war der alte Zustand und waere gruen geblieben.
      const reihenfolge = bewegt
        ? ["// gehoert zu b", '"b"', "// gehoert zu a", '"a"'].map((m) => bewegt.indexOf(m))
        : [];
      const sortiert = reihenfolge.every((v, i) => v >= 0 && (i === 0 || v > reihenfolge[i - 1]));
      const abschnittBlieb = Boolean(
        bewegt && bewegt.indexOf("// Abschnitt") > bewegt.indexOf('"b"'),
      );
      check(
        "D5 Reorder nimmt den anhängenden Kommentar mit, den abgetrennten nicht",
        zeileAktiv && sortiert && abschnittBlieb,
        !bewegt
          ? "Datei nicht lesbar"
          : !sortiert
            ? `Kommentar folgte seinem Element nicht (Marker-Positionen: ${reihenfolge.join(", ")})`
            : abschnittBlieb
              ? "anhängend gewandert, abgetrennt geblieben"
              : "der durch eine Leerzeile abgetrennte Kommentar ist mitgewandert",
      );

      // D6 — Löschen mit Inhalt (Welle 23, Entscheidung Johannes 2026-10-15): keine Rückfrage, die Zeile ist sofort weg, die Meldung
      // nennt sie und trägt „Undo“. Gemessen werden beide Hälften an der Datei auf der Platte: weg nach dem Löschen, zurück nach dem
      // Klick auf den Knopf der Meldung. Die Meldung ist Obsidians geteilter Toast; gesucht wird nach dem eigenen Knopf.
      await openJsonFile(cdp, SMOKE_JSON, JSON.stringify(SMOKE_DATA, null, 2));
      await runCommand(cdp, "expand-all");
      const geloescht = await klick(
        cdp,
        elImView(`return [...root.querySelectorAll('.json-row[data-path="liste"] .json-row-delete')].at(-1) ?? null;`),
      );
      const weg = geloescht ? await pollUntil<boolean>(cdp, `
        const f = app.vault.getAbstractFileByPath(${JSON.stringify(SMOKE_JSON)});
        const t = await app.vault.read(f);
        return t.includes("alpha") ? null : true;
      `, 8000, 300) : null;
      const meldung = weg
        ? await pollUntil<string>(cdp, `
            const k = [...(typeof activeDocument !== "undefined" ? activeDocument : document).querySelectorAll(".okit-notice-actions button")][0];
            return k ? (k.closest(".okit-notice")?.textContent ?? "") : null;
          `, 4000, 200)
        : null;
      if (shotPfad !== null && meldung) writeFileSync(shotPfad.replace(/(\.png)?$/, "-loeschen.png"), await capture(cdp));
      const zurueck = meldung
        ? await klick(cdp, `[...(typeof activeDocument !== "undefined" ? activeDocument : document).querySelectorAll(".okit-notice-actions button")][0] ?? null`)
        : false;
      const wieder = zurueck ? await fileContains(cdp, SMOKE_JSON, "alpha") : null;
      check(
        "D6 Löschen eines Objekts mit Kindern: keine Rückfrage, Meldung mit Rückgängig, der Knopf stellt es wieder her",
        Boolean(weg) && Boolean(meldung) && Boolean(wieder),
        !geloescht ? "Löschen-Knopf nicht klickbar" : !weg ? "Zeile blieb in der Datei" : !meldung ? "keine Meldung mit Rückgängig-Knopf" : wieder ? `weg, Meldung „${meldung.trim()}“, per Knopf zurück` : "Knopf stellte die Zeile nicht wieder her",
      );

      await pruefeRuheNachEnter(cdp);
    },
  },

  {
    key: "codeblock",
    title: "E — Codeblock in Notizen (Post-Processor, Lesemodus)",
    run: async (cdp) => {
      const note = [
        "# Smoke",
        "",
        `${fence}json`,
        '{ "block": "gueltig", "n": 1 }',
        fence,
        "",
        `${fence}json`,
        "{ kaputt ,,, }",
        fence,
        "",
      ].join("\n");
      createdFiles.add(SMOKE_NOTE);
      await cdp.evaluate(`
        const path = ${JSON.stringify(SMOKE_NOTE)};
        const body = ${JSON.stringify(note)};
        const existing = app.vault.getAbstractFileByPath(path);
        if (existing) await app.vault.modify(existing, body);
        else await app.vault.create(path, body);
        const file = app.vault.getAbstractFileByPath(path);
        let leaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
        if (!leaf || !leaf.parent) leaf = app.workspace.getLeaf(true);
        await leaf.openFile(file, { state: { mode: "preview" } });
        app.workspace.setActiveLeaf(leaf, { focus: true });
        return true;
      `);

      const bloecke = await pollUntil<{ ok: number; fehler: number; zeilen: number }>(
        cdp,
        `
          const preview = document.querySelector(".markdown-reading-view");
          if (!preview) return null;
          const ok = preview.querySelectorAll(".json-codeblock").length;
          const fehler = preview.querySelectorAll(".json-codeblock-error").length;
          if (ok === 0 && fehler === 0) return null;
          return { ok, fehler, zeilen: preview.querySelectorAll(".json-codeblock .json-row").length };
        `,
        15_000,
        400,
      );
      check(
        "E1 Gültiger ```json-Block rendert als Tree",
        Boolean(bloecke) && bloecke!.ok > 0 && bloecke!.zeilen > 0,
        bloecke ? `${bloecke.ok} Karte(n), ${bloecke.zeilen} Zeile(n)` : "kein Codeblock gerendert",
      );
      check(
        "E2 Kaputter Block fällt auf die Fehler-Karte zurück",
        Boolean(bloecke) && bloecke!.fehler > 0,
        bloecke ? `${bloecke.fehler} Fehler-Karte(n)` : "nicht messbar",
      );

      // E3 — der Copy-Knopf des Codeblocks hatte bis 1.11.2 GAR KEINEN Guard. Gemessen
      // wird die Zwischenablage selbst; ihr Vorwert wird in `main` zurückgeschrieben.
      // Der Knopf wird im SICHTBAREN Lesemodus-Container gesucht, wie E1/E2 auch. Ohne
      // diesen Scope trifft die Suche den Zwilling im Editor-Container: vorne im Dokument,
      // 0x0 gross, und der Pruefpunkt meldet „Knopf nicht gefunden" fuer einen Knopf, der
      // einwandfrei da ist (gemessen 2026-09-02).
      const kopiert = await klick(
        cdp,
        elImView(`return root.querySelector(".markdown-reading-view .json-codeblock-copy");`),
      );
      const inhalt = kopiert
        ? await pollUntil<string>(
            cdp,
            `
              try {
                const text = await navigator.clipboard.readText();
                return text && text.includes("gueltig") ? text : null;
              } catch (e) {
                return null;
              }
            `,
            6000,
            400,
          )
        : null;
      if (!kopiert) {
        unmeasured("E3 Copy-Knopf schreibt in die Zwischenablage", "Knopf nicht gefunden");
      } else if (inhalt === null) {
        // Zwei zulässige Ausgänge trennen: der Knopf kann geliefert haben, während das
        // LESEN der Zwischenablage im Renderer verweigert wird. Dann belegt die Notice
        // den Erfolg — falsch ist nur das stumme Dritte.
        const beschriftung = await cdp.evaluate<string>(
          inView(`
            const b = root.querySelector(".markdown-reading-view .json-codeblock-copy");
            return (b?.textContent ?? "").trim();
          `),
        );
        check(
          "E3 Copy-Knopf schreibt in die Zwischenablage",
          beschriftung.toLowerCase().includes("copied"),
          `Zwischenablage nicht lesbar; Knopf meldet „${beschriftung}"`,
        );
      } else {
        check("E3 Copy-Knopf schreibt in die Zwischenablage", true, "Zwischenablage trägt den Blockinhalt");
      }

      // E4/E5 — Datei-Embed im Lesemodus (Welle 23): `![[x.json]]` zeigt den Inhalt als eingeklappten Baum statt des Datei-Chips.
      // Gemessen am sichtbaren Lesemodus-Container wie E1/E2. Der Chip ist Obsidians Standard fuer ein Embed ohne eigene Darstellung;
      // Gegenprobe ist die Abwesenheit des Posters (Registrierung entfernen: kein `.json-file-embed`, E4 rot).
      createdFiles.add(SMOKE_EMBED_NOTE);
      createdFiles.add(SMOKE_EMBED_FILE);
      const embedDaten = JSON.stringify({ name: "embed-probe", settings: { depth: { deep: 1 } }, list: [1, 2, 3] }, null, 2);
      await cdp.evaluate(`
        const schreibe = async (path, body) => {
          const existing = app.vault.getAbstractFileByPath(path);
          if (existing) await app.vault.modify(existing, body);
          else await app.vault.create(path, body);
        };
        await schreibe(${JSON.stringify(SMOKE_EMBED_FILE)}, ${JSON.stringify(embedDaten)});
        await schreibe(${JSON.stringify(SMOKE_EMBED_NOTE)}, ${JSON.stringify(`# Embed\n\nVorher.\n\n![[${SMOKE_EMBED_FILE}]]\n\nNachher.\n`)});
        const file = app.vault.getAbstractFileByPath(${JSON.stringify(SMOKE_EMBED_NOTE)});
        let leaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
        if (!leaf || !leaf.parent) leaf = app.workspace.getLeaf(true);
        await leaf.openFile(file, { state: { mode: "preview" } });
        app.workspace.setActiveLeaf(leaf, { focus: true });
        return true;
      `);
      const embed = await pollUntil<{ baum: boolean; zeilen: number; eingeklappt: number; chip: boolean; label: string }>(
        cdp,
        `
          const preview = document.querySelector(".markdown-reading-view");
          const el = preview?.querySelector(".json-file-embed");
          if (!el || !el.querySelector(".json-tree-root")) return null;
          return {
            baum: true,
            zeilen: el.querySelectorAll(".json-row").length,
            eingeklappt: el.querySelectorAll(".json-content.collapsed").length,
            chip: Boolean(preview.querySelector(".file-embed-title")),
            label: (el.querySelector(".json-codeblock-label")?.textContent ?? "").trim(),
          };
        `,
        15_000,
        400,
      );
      check(
        "E4 ![[Datei.json]] zeigt im Lesemodus den eingeklappten Baum statt des Datei-Chips",
        Boolean(embed) && embed!.eingeklappt > 0 && embed!.zeilen > 0,
        embed ? `${embed.zeilen} Zeile(n), ${embed.eingeklappt} eingeklappte(r) Teilbaum/-bäume, Datei-Chip ${embed.chip ? "DA" : "weg"}` : "kein Baum im Embed (Standard-Chip?)",
      );
      if (shotPfad !== null && embed) writeFileSync(shotPfad.replace(/(\.png)?$/, "-embed.png"), await capture(cdp));
      const aufgeklappt = embed
        ? await klick(cdp, `document.querySelector(".markdown-reading-view .json-file-embed .json-container.is-collapsed .json-collapse-toggle")`)
        : false;
      const nachKlick = aufgeklappt
        ? await pollUntil<number>(
            cdp,
            `
              const n = document.querySelectorAll(".markdown-reading-view .json-file-embed .json-content.collapsed").length;
              return n < ${embed ? embed.eingeklappt : 0} ? n : null;
            `,
            6000,
            300,
          )
        : null;
      check(
        "E5 Der Embed-Baum klappt auf Klick auf, und die Kopfzeile trägt den Dateinamen",
        embed !== null && embed.label === SMOKE_EMBED_FILE && nachKlick !== null,
        embed ? `Kopfzeile „${embed.label}“, ${aufgeklappt ? (nachKlick !== null ? `nach Klick ${nachKlick} eingeklappt` : "Klick ohne Wirkung") : "Toggle nicht klickbar"}` : "nicht messbar (E4 fehlt)",
      );

      // E6 — der Datei-Embed ist Obsidians `.internal-embed.file-embed`; sein Theme setzt `text-align: center`, und die
      // Wurzelzeile erbte es (Klammern mitten im Block, Abnahme des Masters am Screenshot, Welle 23). Gemessen wird die Lage
      // der oeffnenden Wurzel-Klammer im Embed: links, also nahe dem linken Rand des Baums, und `text-align` nicht `center`.
      const lage = await cdp.evaluate<{ align: string; links: number; breite: number } | null>(`
        const el = document.querySelector(".markdown-reading-view .json-file-embed");
        const klammer = el?.querySelector(".json-tree-root > .json-container > .json-bracket");
        if (!el || !klammer) return null;
        const root = el.querySelector(".json-tree-root").getBoundingClientRect();
        return { align: getComputedStyle(klammer).textAlign, links: klammer.getBoundingClientRect().left - root.left, breite: root.width };
      `);
      check(
        "E6 Im Embed steht die Wurzel-Klammer links, nicht zentriert",
        lage !== null && lage.align !== "center" && lage.links < lage.breite * 0.25,
        lage ? `text-align ${lage.align}, Klammer ${Math.round(lage.links)} px vom linken Rand bei ${Math.round(lage.breite)} px Breite` : "Klammer nicht gefunden",
      );
    },
  },
  {
    key: "repair",
    title: "F — Reparatur per LLM (Fake-Endpunkt, Diff-Modal, Anwenden)",
    run: async (cdp) => {
      // Ein Fake-Endpunkt im Node-Prozess (zentraler LLM-Stub): die Antwort steuert der Lauf, damit der Pruefpunkt
      // die Reparatur misst und nicht die Laune eines Modells. Der Mitschnitt haelt den Request fest, den das
      // Plugin wirklich gesendet hat. Bewusst OHNE CORS (`cors: false`): die Reparatur fragt mit `stream: false`
      // ueber den Obsidian-Transport (`src/obsidian/repair-service.ts`), nicht ueber den Browser.
      let modus: "ok" | "kaputt" | "echo" | "fenster" | "fehlt" = "ok";
      // „fehlt“: gültiges JSON, dem vier der sechs Einträge fehlen.
      const sechs = ["eins", "zwei", "drei", "vier", "fuenf", "sechs"].map((k, i) => `  "${k}": ${i + 1}`);
      const nurZwei = `{\n${sechs[0]},\n${sechs[5]}\n}`;
      const stub = await startLlmStub({
        cors: false,
        models: ["qwen/qwen3.8-27b"],
        antwort: (a) => {
          // „echo": das Modell gibt das gesendete Dokument zurueck, ein Trennkomma vor `}` weniger —
          // so misst der Lauf, was von der Schwaerzung auf dem Draht ankommt und was zurueckkehrt.
          const frage = echoText(a.json) ?? "";
          const doc = frage.split("Document:\n")[1] ?? "";
          // „fenster": auf einen Ausschnitt (Kopfwort `Excerpt:`) antwortet das Modell mit dessen Zeilen, ein fehlendes Komma ergaenzt;
          // eine Anfrage mit dem GANZEN Dokument beantwortet es unveraendert — und damit falsch, F7 wuerde rot.
          const ausschnitt = frage.split("Excerpt:\n")[1];
          const text =
            modus === "fehlt"
              ? nurZwei
              : modus === "fenster"
              ? ausschnitt !== undefined
                ? ausschnitt.replace(/("x{40}\d+")\n/, "$1,\n")
                : doc
              : modus === "echo"
                ? doc.replace(/,(\s*)}/, "$1}")
                : modus === "ok"
                  ? '{"a": 1, "b": [1, 2]}'
                  : '{"a": 1,}';
          return { text, model: "qwen/qwen3.8-27b" };
        },
      });
      const fakePort = stub.port;
      const letzter = (): Record<string, unknown> | null => (stub.letzte("chat")?.json as Record<string, unknown> | null | undefined) ?? null;
      const letzterRoh = (): string => stub.letzte("chat")?.body ?? "";
      try {
        await cdp.evaluate(`
          const plugin = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          plugin.settings.endpoints = [{ url: "http://127.0.0.1:${fakePort}", model: "qwen/qwen3.8-27b" }];
          plugin.settings.choice = {};
          plugin.llm.invalidate();
          return true;
        `);

        const notiz = (block: string): string =>
          ["# Repair", "", `${fence}json`, block, fence, "", "danach steht Text", ""].join("\n");
        const vorher = notiz('{"a": 1, "b": [1, 2,,]');
        createdFiles.add(SMOKE_REPAIR_NOTE);
        await cdp.evaluate(`
          const path = ${JSON.stringify(SMOKE_REPAIR_NOTE)};
          const body = ${JSON.stringify(vorher)};
          const existing = app.vault.getAbstractFileByPath(path);
          if (existing) await app.vault.modify(existing, body);
          else await app.vault.create(path, body);
          const file = app.vault.getAbstractFileByPath(path);
          let leaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
          if (!leaf || !leaf.parent) leaf = app.workspace.getLeaf(true);
          await leaf.openFile(file, { state: { mode: "preview" } });
          app.workspace.setActiveLeaf(leaf, { focus: true });
          return true;
        `);
        const knopfSel = `.markdown-reading-view .json-codeblock.is-error .json-codeblock-repair`;
        const knopf = await pollUntil<boolean>(
          cdp,
          inView(`return root.querySelector(${JSON.stringify(knopfSel)}) ? true : null;`),
          15_000,
          400,
        );
        check("F1 Fehlerkarte zeigt den Reparatur-Knopf", Boolean(knopf), knopf ? "Knopf in der Titelzeile" : "kein Knopf");

        const geklickt = await klick(cdp, elImView(`return root.querySelector(${JSON.stringify(knopfSel)});`));
        const diff = geklickt
          ? await pollUntil<{ links: string; rechts: string; anwenden: boolean }>(
              cdp,
              `
                ${SPALTEN_JS}
                if (cols.length !== 2) return null;
                const apply = document.querySelector(".json-repair-modal .modal-button-container button.mod-cta");
                return { links: cols[0].textContent, rechts: cols[1].textContent, anwenden: Boolean(apply) && !apply.disabled };
              `,
              15_000,
              300,
            )
          : null;
        check(
          "F2 Klick öffnet das Modal mit Diff, Anwenden ist frei",
          Boolean(diff) && diff!.links.includes(",,") && !diff!.rechts.includes(",,") && diff!.anwenden,
          diff ? "Redline in einer Spalte (Original und Vorschlag), Anwenden aktiv" : geklickt ? "Modal ohne Diff" : "Knopf nicht klickbar",
        );
        const gesendet = letzter() as { model?: string; stream?: boolean; temperature?: number; messages?: { content: string }[] } | null;
        check(
          "F3 Anfrage trägt Modell, Profilwerte und den Parser-Fehler",
          gesendet?.model === "qwen/qwen3.8-27b" && gesendet.stream === false && gesendet.temperature === 0.1
            && (gesendet.messages?.[1]?.content ?? "").includes("Parser error"),
          gesendet ? `model ${gesendet.model}, temperature ${gesendet.temperature}, stream ${gesendet.stream}` : "kein Request angekommen",
        );
        if (shotPfad !== null) {
          writeFileSync(shotPfad, await capture(cdp));
          console.log(`    (Screenshot: ${shotPfad})`);
        }

        // Anwenden: nur der Blockinhalt aendert sich, der Rest der Notiz bleibt byte-gleich.
        const angewendet = await klick(cdp, `document.querySelector(".json-repair-modal .modal-button-container button.mod-cta")`);
        const nachher = angewendet
          ? await pollUntil<string>(
              cdp,
              `
                const file = app.vault.getAbstractFileByPath(${JSON.stringify(SMOKE_REPAIR_NOTE)});
                const text = await app.vault.read(file);
                return text.includes('"b": [1, 2]') && !text.includes(",,") ? text : null;
              `,
              8000,
              300,
            )
          : null;
        const soll = vorher.replace('{"a": 1, "b": [1, 2,,]', '{"a": 1, "b": [1, 2]}');
        check(
          "F4 Anwenden ersetzt nur den Blockinhalt, der Rest bleibt byte-gleich",
          nachher === soll,
          nachher === null ? "Datei unverändert" : nachher === soll ? "Datei = Soll" : "Datei weicht ab",
        );
        const zu = await pollUntil<boolean>(cdp, `return document.querySelector(".json-repair-modal") ? null : true;`, 5000, 250);
        // Ohne Klick gab es nie ein Modal, das sich schliessen koennte — „kein Modal da" waere sonst
        // ein falsches Gruen (Klick-Gegenprobe, 2026-09-25).
        check(
          "F5 Modal schließt nach Anwenden",
          angewendet && Boolean(zu),
          !angewendet ? "Anwenden nicht geklickt" : zu ? "geschlossen" : "noch offen",
        );

        // F5b — Schluss-Leerzeile und CRLF (Welle 33, `writeBlockBody` statt `spliceFence`): der Kit-Schreiber vergleicht den Rumpf exakt, der
        // alte schnitt am Ende Leerraum ab. Gemessen wird, was Obsidian dem Plugin als `source` gibt und ob Anwenden daran scheitert.
        const crlf = ["# Repair", "", `${fence}json`, '{"a": 1, "b": [1, 2,,]', "", fence, "", "danach steht Text", ""].join("\r\n");
        await cdp.evaluate(`
          const file = app.vault.getAbstractFileByPath(${JSON.stringify(SMOKE_REPAIR_NOTE)});
          await app.vault.modify(file, ${JSON.stringify(crlf)});
          let leaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
          if (!leaf || !leaf.parent) leaf = app.workspace.getLeaf(true);
          await leaf.openFile(file, { state: { mode: "preview" } });
          app.workspace.setActiveLeaf(leaf, { focus: true });
          return true;
        `);
        const da5b = await pollUntil<boolean>(cdp, inView(`return root.querySelector(${JSON.stringify(knopfSel)}) ? true : null;`), 15_000, 400);
        const klick5b = da5b ? await klick(cdp, elImView(`return root.querySelector(${JSON.stringify(knopfSel)});`)) : false;
        const bereit5b = klick5b
          ? await pollUntil<boolean>(
              cdp,
              `
                ${SPALTEN_JS}
                const apply = document.querySelector(".json-repair-modal .modal-button-container button.mod-cta");
                return cols.length === 2 && apply && !apply.disabled ? true : null;
              `,
              15_000,
              300,
            )
          : null;
        const anw5b = bereit5b ? await klick(cdp, `document.querySelector(".json-repair-modal .modal-button-container button.mod-cta")`) : false;
        const ergebnis5b = anw5b
          ? await pollUntil<{ text: string; hinweis: string }>(
              cdp,
              `
                const file = app.vault.getAbstractFileByPath(${JSON.stringify(SMOKE_REPAIR_NOTE)});
                const text = await app.vault.read(file);
                const st = document.querySelector(".json-repair-modal .json-repair-status.is-error");
                if (text.includes('"b": [1, 2]') && !text.includes(",,")) return { text, hinweis: "geschrieben" };
                return st ? { text, hinweis: "Hinweis: " + st.textContent } : null;
              `,
              8000,
              300,
            )
          : null;
        const t5b = ergebnis5b?.text ?? "";
        const gemischt = /(^|[^\r])\n/.test(t5b);
        check(
          "F5b Block mit Schluss-Leerzeile in einer CRLF-Notiz: Anwenden schreibt (nicht „geändert“) und behält CRLF",
          ergebnis5b?.hinweis === "geschrieben" && t5b.includes("\r\n") && !gemischt,
          ergebnis5b ? `${ergebnis5b.hinweis}; CRLF ${t5b.includes("\r\n") ? "ja" : "nein"}; gemischte Zeilenenden ${gemischt ? "JA" : "nein"}` : anw5b ? "weder Datei noch Hinweis" : "Modal nicht bereit",
        );
        await cdp.evaluate(`document.querySelector(".json-repair-modal .modal-button-container button")?.click(); return true;`).catch(() => undefined);

        await pruefeSchreibfehler(cdp, notiz('{"a": 1, "b": [1, 2,,]'), knopfSel);

        modus = "fehlt";
        // Das fehlerhafte zweite Komma steht hinter „fuenf“.
        await pruefeVergleich(cdp, notiz, knopfSel, nurZwei, `{\n${sechs.slice(0, 5).join(",\n")},,\n${sechs[5]}\n}`);

        // Ungueltige Modellantwort: Anwenden bleibt gesperrt, die Datei unangetastet.
        modus = "kaputt";
        await cdp.evaluate(`
          const file = app.vault.getAbstractFileByPath(${JSON.stringify(SMOKE_REPAIR_NOTE)});
          await app.vault.modify(file, ${JSON.stringify(vorher)});
          return true;
        `);
        const wieder = await pollUntil<boolean>(
          cdp,
          inView(`return root.querySelector(${JSON.stringify(knopfSel)}) ? true : null;`),
          15_000,
          400,
        );
        const zweiterKlick = wieder ? await klick(cdp, elImView(`return root.querySelector(${JSON.stringify(knopfSel)});`)) : false;
        const fehler = zweiterKlick
          ? await pollUntil<{ text: string; gesperrt: boolean }>(
              cdp,
              `
                const st = document.querySelector(".json-repair-modal .json-repair-status.is-error");
                if (!st) return null;
                const apply = document.querySelector(".json-repair-modal .modal-button-container button.mod-cta");
                return { text: st.textContent, gesperrt: Boolean(apply) && apply.disabled };
              `,
              15_000,
              300,
            )
          : null;
        const unveraendert = await cdp.evaluate<boolean>(`
          const file = app.vault.getAbstractFileByPath(${JSON.stringify(SMOKE_REPAIR_NOTE)});
          return (await app.vault.read(file)) === ${JSON.stringify(vorher)};
        `);
        check(
          "F6 Ungültige Antwort sperrt Anwenden und lässt die Notiz unberührt",
          Boolean(fehler) && fehler!.gesperrt && unveraendert,
          fehler ? `Fehlertext gezeigt, Anwenden gesperrt, Datei ${unveraendert ? "unberührt" : "GEÄNDERT"}` : "kein Fehlerstatus",
        );
        await cdp.evaluate(`
          const b = document.querySelector(".json-repair-modal .modal-button-container button");
          if (b) b.click();
          return true;
        `);

        // F7 — grosse Datei (Welle 27): ueber der Schwelle geht nur das Fenster um die Fehlerstelle an das Modell, der Vorschlag im
        // Modal traegt trotzdem die GANZE Datei, und Anwenden schreibt sie byte-genau. 400 Eintraege mit je 40 Fuellzeichen sind ein
        // Block von rund 24.000 Zeichen und 402 Zeilen, die Schwelle liegt bei 200 Zeilen; das Komma fehlt mitten im Block.
        // Gemessen wird die Laenge des Anfragekoerpers am Draht (der Stub haelt ihn fest) gegen die Laenge des Blocks, dazu, dass
        // weder der erste noch der letzte Eintrag darin steht. Gegenprobe: die Schwelle auf „nie Fenster" stellen — die Anfrage traegt
        // dann das ganze Dokument, der Stub antwortet unveraendert, F7 wird rot.
        modus = "fenster";
        stub.loescheMitschnitt();
        const eintrag = (i: number): string => `  "k${i}": "${"x".repeat(40)}${i}"`;
        const FEHLER_BEI = 200;
        const gut7 = `{\n${Array.from({ length: 400 }, (_, i) => `${eintrag(i)}${i < 399 ? "," : ""}`).join("\n")}\n}`;
        const kaputt7 = gut7.replace(`${eintrag(FEHLER_BEI)},`, eintrag(FEHLER_BEI));
        // Die Notiz wird in der Leaf neu geöffnet und aktiviert wie am Anfang des Abschnitts.
        await cdp.evaluate(`
          const file = app.vault.getAbstractFileByPath(${JSON.stringify(SMOKE_REPAIR_NOTE)});
          await app.vault.modify(file, ${JSON.stringify(notiz(kaputt7))});
          let leaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
          if (!leaf || !leaf.parent) leaf = app.workspace.getLeaf(true);
          await leaf.openFile(file, { state: { mode: "preview" } });
          app.workspace.setActiveLeaf(leaf, { focus: true });
          return true;
        `);
        // Warten auf die Karte des NEUEN Blocks in der LESEANSICHT: der alte Knopf steht, bis sie neu rendert, und neben ihr steht in
        // derselben Leaf der unsichtbare Live-Preview-Editor mit der alten Karte (`root.querySelector` ohne `.markdown-reading-view`
        // trifft zuerst ihn: erste Läufe, F7 rot). Der neue Fehler steht an einer Position ab 1000, der alte weit darunter.
        const da7 = await pollUntil<boolean>(
          cdp,
          inView(
            `const k = root.querySelector(".markdown-reading-view .json-codeblock.is-error .json-codeblock-error"); return k && /position \\d{4,}/.test(k.textContent) ? true : null;`,
          ),
          20_000,
          400,
        );
        const geklickt7 = Boolean(da7) && (await klick(cdp, elImView(`return root.querySelector(${JSON.stringify(knopfSel)});`)));
        const diff7 = geklickt7
          ? await pollUntil<{ rechts: string; anwenden: boolean }>(
              cdp,
              `
                ${SPALTEN_JS}
                if (cols.length !== 2) return null;
                const apply = document.querySelector(".json-repair-modal .modal-button-container button.mod-cta");
                return { rechts: cols[1].textContent, anwenden: Boolean(apply) && !apply.disabled };
              `,
              20_000,
              300,
            )
          : null;
        const draht7 = letzterRoh();
        const angewendet7 = Boolean(diff7?.anwenden) && (await klick(cdp, `document.querySelector(".json-repair-modal .modal-button-container button.mod-cta")`));
        const soll7 = notiz(gut7);
        const platte7 = angewendet7
          ? await pollUntil<string>(
              cdp,
              `
                const file = app.vault.getAbstractFileByPath(${JSON.stringify(SMOKE_REPAIR_NOTE)});
                const text = await app.vault.read(file);
                return text === ${JSON.stringify(soll7)} ? text : null;
              `,
              8000,
              300,
            )
          : null;
        const nurFenster =
          draht7.includes("Excerpt:") && !draht7.includes("Document:") && !draht7.includes(eintrag(0)) && !draht7.includes(eintrag(399)) && draht7.length < kaputt7.length / 4;
        const ganzerVorschlag = Boolean(diff7) && diff7!.rechts.includes(eintrag(0)) && diff7!.rechts.includes(eintrag(399)) && diff7!.rechts.includes(`${eintrag(FEHLER_BEI)},`);
        check(
          "F7 Große Datei: die Anfrage trägt nur das Fenster, der Vorschlag die ganze Datei, Anwenden schreibt byte-genau",
          nurFenster && ganzerVorschlag && platte7 === soll7,
          draht7 === ""
            ? da7
              ? `keine Anfrage angekommen (Knopf ${geklickt7 ? "geklickt" : "NICHT geklickt"}, Modal ${diff7 ? "mit Diff" : "ohne Diff"})`
              : `Karte des neuen Blocks nicht erschienen (Leseansicht zeigt weiter den alten Fehler)`
            : `Anfrage ${draht7.length} Zeichen bei ${kaputt7.length} im Block (${draht7.includes("Excerpt:") ? "Ausschnitt" : "GANZES Dokument"}), Vorschlag ${ganzerVorschlag ? "mit der ganzen Datei" : "OHNE die ganze Datei"}, Datei ${platte7 === soll7 ? "= Soll" : angewendet7 ? "weicht ab" : "nicht angewendet"}`,
        );
        await cdp.evaluate(`document.querySelector(".json-repair-modal .modal-button-container button:not(.mod-cta)")?.click(); return true;`).catch(() => undefined);

        // --- Verbindung (Kit): Schwaerzung, Schluesselbund -------------------------------
        // Ein Block mit Geheimnis durch das Modal schicken und die Spalten lesen.
        modus = "echo";
        const durchsModal = async (block: string): Promise<{ links: string; rechts: string } | null> => {
          stub.loescheMitschnitt();
          await cdp.evaluate(`
            const file = app.vault.getAbstractFileByPath(${JSON.stringify(SMOKE_REPAIR_NOTE)});
            await app.vault.modify(file, ${JSON.stringify(notiz(block))});
            return true;
          `);
          const da = await pollUntil<boolean>(
            cdp,
            inView(`return root.querySelector(${JSON.stringify(knopfSel)}) ? true : null;`),
            15_000,
            400,
          );
          if (!da) return null;
          if (!(await klick(cdp, elImView(`return root.querySelector(${JSON.stringify(knopfSel)});`)))) return null;
          const spalten = await pollUntil<{ links: string; rechts: string }>(
            cdp,
            `
              ${SPALTEN_JS}
              if (cols.length !== 2) return null;
              return { links: cols[0].textContent, rechts: cols[1].textContent };
            `,
            15_000,
            300,
          );
          await cdp.evaluate(`
            const b = document.querySelector(".json-repair-modal .modal-button-container button");
            if (b) b.click();
            return true;
          `);
          await pollUntil<boolean>(cdp, `return document.querySelector(".json-repair-modal") ? null : true;`, 5000, 250);
          return spalten;
        };
        const gueltig = (text: string): boolean => {
          try {
            JSON.parse(text);
            return true;
          } catch {
            return false;
          }
        };

        const bearer = "Bearer sk-live-abcdef0123456789ABCDEF";
        const v1 = await durchsModal(`{"auth": "${bearer}", "a": 1,}`);
        check(
          "G1 Bearer-Token geht geschwärzt raus, der Vorschlag trägt das Original zurück",
          Boolean(v1) && letzterRoh() !== "" && !letzterRoh().includes("sk-live-abcdef0123456789ABCDEF")
            && v1!.rechts.includes(bearer) && gueltig(v1!.rechts),
          v1
            ? `Draht ${letzterRoh().includes("sk-live-") ? "TRÄGT den Token" : "ohne Token"}, Vorschlag ${v1.rechts.includes(bearer) ? "mit Original" : "OHNE Original"}, JSON ${gueltig(v1.rechts) ? "gültig" : "UNGÜLTIG"}`
            : "kein Vorschlag",
        );

        const pemKoerper = "MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7";
        const pemEsc = `-----BEGIN PRIVATE KEY-----\\n${pemKoerper}\\n-----END PRIVATE KEY-----`;
        // „Gültig“ und „enthält den Körper“ sah eine verdoppelte Maskierung nicht (Kit vor 0.70.0: doppelter Backslash vor dem n, gültiges JSON mit
        // anderem Schlüsselwert): geprüft wird der WERT, so wie ihn der Parser aus der Originaldatei liest.
        const pemWert = (JSON.parse(`{"key": "${pemEsc}"}`) as { key: string }).key;
        const wertGleich = (text: string, soll: string): boolean => {
          try {
            return (JSON.parse(text) as { key?: unknown }).key === soll;
          } catch {
            return false;
          }
        };
        const v2 = await durchsModal(`{"key": "${pemEsc}", "a": 1,}`);
        check(
          "G2 PEM als JSON-String (\\n escaped) geht geschwärzt raus und kommt wertgleich zurück",
          Boolean(v2) && letzterRoh() !== "" && !letzterRoh().includes(pemKoerper)
            && gueltig(v2!.rechts) && wertGleich(v2!.rechts, pemWert),
          v2
            ? `Draht ${letzterRoh().includes(pemKoerper) ? "TRÄGT den Schlüssel" : "ohne Schlüssel"}, JSON ${gueltig(v2.rechts) ? "gültig" : "UNGÜLTIG"}, Wert ${wertGleich(v2.rechts, pemWert) ? "gleich dem Original" : "WEICHT AB (Backslash verdoppelt?)"}`
            : "kein Vorschlag",
        );

        const pemEcht = `-----BEGIN PRIVATE KEY-----\n${pemKoerper}\n-----END PRIVATE KEY-----`;
        const v3 = await durchsModal(`{"key": "${pemEcht}", "a": 1}`);
        check(
          "G3 PEM mit echten Zeilenumbrüchen (kaputtes JSON) kommt als gültiges JSON zurück",
          Boolean(v3) && letzterRoh() !== "" && !letzterRoh().includes(pemKoerper) && gueltig(v3!.rechts),
          v3
            ? `Draht ${letzterRoh().includes(pemKoerper) ? "TRÄGT den Schlüssel" : "ohne Schlüssel"}, JSON ${gueltig(v3.rechts) ? "gültig" : "UNGÜLTIG"}`
            : "kein Vorschlag",
        );

        // Erfundene Werte.
        const erfunden = ["Wolkenbruchgarten", "Haselnussleiter"];
        const v5 = await durchsModal(`{"password": "${erfunden[0]}", "clientSecret": "${erfunden[1]}", "a": 1,}`);
        const amDraht = erfunden.filter((w) => letzterRoh().includes(w));
        const zurueck = Boolean(v5) && erfunden.every((w) => v5!.rechts.includes(w));
        check(
          "G5 Werte benannter Felder gehen als Platzhalter hinaus und stehen im Vorschlag wieder",
          Boolean(v5) && letzterRoh() !== "" && amDraht.length === 0 && zurueck && gueltig(v5!.rechts),
          v5
            ? `Anfrage ${amDraht.length === 0 ? "ohne die Werte" : `TRÄGT ${amDraht.length} von 2 Werten`}, Vorschlag ${zurueck ? "mit beiden Werten" : "OHNE die Werte"}`
            : "kein Vorschlag",
        );

        // Schluesselbund: ein Endpunkt MIT Schluessel, dann die Aufloesung erzwingen und data.json lesen.
        const schluessel = await cdp.evaluate<{ apiKeyInData: boolean; secretId: boolean; hydrated: boolean }>(`
          const plugin = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          plugin.settings.endpoints = [{ url: "http://127.0.0.1:${fakePort}", model: "qwen/qwen3.8-27b", apiKey: "sk-smoke-keychain-0123456789" }];
          plugin.llm.invalidate();
          const src = await plugin.llm.resolve({ force: true });
          await new Promise((r) => setTimeout(r, 800));
          const pfad = app.vault.configDir + "/plugins/" + ${JSON.stringify(PLUGIN_ID)} + "/data.json";
          const data = JSON.parse(await app.vault.adapter.read(pfad));
          const eps = data.endpoints ?? [];
          return {
            apiKeyInData: JSON.stringify(data).includes("sk-smoke-keychain") || eps.some((e) => "apiKey" in e),
            secretId: eps.some((e) => typeof e.secretId === "string" && e.secretId !== ""),
            hydrated: src.config?.apiKey === "sk-smoke-keychain-0123456789",
          };
        `);
        check(
          "G4 Kein apiKey in data.json — der Schlüssel liegt im Schlüsselbund",
          !schluessel.apiKeyInData && schluessel.secretId && schluessel.hydrated,
          `apiKey in data.json: ${schluessel.apiKeyInData ? "JA" : "nein"}, secretId: ${schluessel.secretId ? "ja" : "NEIN"}, Aufloesung traegt den Schlüssel: ${schluessel.hydrated ? "ja" : "NEIN"}`,
        );

        await pruefeClaude(cdp, notiz);
        await pruefeAusfall(cdp, notiz);
      } finally {
        await stub.stop();
        await cdp
          .evaluate(`
            const plugin = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
            plugin.llm.invalidate();
            return true;
          `)
          .catch(() => undefined);
      }
    },
  },
  {
    key: "repair-datei",
    title: "H — Reparatur in der Datei-Ansicht (Banner-Knopf, Fake-Endpunkt)",
    run: async (cdp) => {
      const stub = await startLlmStub({
        cors: false,
        models: ["qwen/qwen3.8-27b"],
        antwort: () => ({ text: '{"a": 1, "b": 2}', model: "qwen/qwen3.8-27b" }),
      });
      const kaputt = '{"a": 1, "b": 2';
      try {
        await cdp.evaluate(`
          const plugin = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          plugin.settings.endpoints = [{ url: "http://127.0.0.1:${stub.port}", model: "qwen/qwen3.8-27b" }];
          plugin.settings.choice = {};
          plugin.llm.invalidate();
          return true;
        `);
        const offen = await openJsonFile(cdp, SMOKE_REPAIR_FILE, kaputt);
        const knopfSel = ".json-error-banner .json-codeblock-repair";
        const knopf = offen
          ? await pollUntil<boolean>(cdp, inView(`return root.querySelector(${JSON.stringify(knopfSel)}) ? true : null;`), 8000, 250)
          : null;
        check("H1 Das Fehler-Banner der Datei-Ansicht trägt den Reparatur-Knopf", Boolean(knopf), knopf ? "Knopf im Banner" : "kein Knopf");

        const geklickt = Boolean(knopf) && (await klick(cdp, elImView(`return root.querySelector(${JSON.stringify(knopfSel)});`)));
        const diff = geklickt
          ? await pollUntil<{ links: string; rechts: string; anwenden: boolean }>(
              cdp,
              `
                ${SPALTEN_JS}
                if (cols.length !== 2) return null;
                const apply = document.querySelector(".json-repair-modal .modal-button-container button.mod-cta");
                return { links: cols[0].textContent, rechts: cols[1].textContent, anwenden: Boolean(apply) && !apply.disabled };
              `,
              15_000,
              300,
            )
          : null;
        check(
          "H2 Klick öffnet das Modal mit Diff, Anwenden ist frei",
          Boolean(diff) && diff!.anwenden && diff!.rechts.includes("}") && !diff!.links.includes('2}'),
          diff ? "Redline in einer Spalte (Original und Vorschlag), Anwenden aktiv" : geklickt ? "Modal ohne Diff" : "Knopf nicht klickbar",
        );
        if (shotPfad !== null && diff) {
          writeFileSync(shotPfad.replace(/(\.png)?$/, "-datei.png"), await capture(cdp));
        }

        const angewendet = Boolean(diff) && (await klick(cdp, `document.querySelector(".json-repair-modal .modal-button-container button.mod-cta")`));
        const danach = angewendet
          ? await pollUntil<{ platte: string; banner: boolean }>(
              cdp,
              `
                const file = app.vault.getAbstractFileByPath(${JSON.stringify(SMOKE_REPAIR_FILE)});
                const platte = await app.vault.read(file);
                if (platte !== '{"a": 1, "b": 2}') return null;
                const leaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
                return { platte, banner: Boolean(leaf?.view?.containerEl?.querySelector(".json-error-banner")) };
              `,
              10_000,
              300,
            )
          : null;
        check(
          "H3 Anwenden schreibt den Vorschlag in die Datei, das Banner verschwindet",
          Boolean(danach) && !danach!.banner,
          danach ? `Datei = Vorschlag, Banner ${danach.banner ? "DA" : "weg"}` : angewendet ? "Datei unverändert" : "Anwenden nicht geklickt",
        );

        const rueck = danach
          ? await cdp.evaluate<boolean>(`
              const leaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
              leaf.view.undo();
              return true;
            `)
          : false;
        const zurueck = rueck
          ? await pollUntil<string>(
              cdp,
              `
                const file = app.vault.getAbstractFileByPath(${JSON.stringify(SMOKE_REPAIR_FILE)});
                const platte = await app.vault.read(file);
                return platte === ${JSON.stringify(kaputt)} ? platte : null;
              `,
              10_000,
              300,
            )
          : null;
        check("H4 Rückgängig holt den kaputten Text zurück", zurueck === kaputt, zurueck === kaputt ? "Datei = Original" : rueck ? "Datei weicht ab" : "kein Rückgängig (H3 fehlt)");

        // H5 — Gemma 4 auf LM Studio schreibt das Denken OHNE Öffner in `content` und beendet es mit `<channel|>`; das JSON folgt.
        // Der Stub antwortet so (Modell `google/gemma-4-e4b`). Ohne die Kit-Behandlung (obsidian-kit ab 0.60.3) stünde der Denktext samt
        // `<channel|>` im Vorschlag — die Reparatur zeigte Müll als „Vorschlag“ oder verwürfe ihn als ungültig.
        const denken = "Ich prüfe, welche Klammer fehlt.";
        await stub.stop();
        const gemmaStub = await startLlmStub({
          cors: false,
          models: ["google/gemma-4-e4b"],
          antwort: () => ({ text: `${denken}<channel|>{"a": 1, "b": 2}`, model: "google/gemma-4-e4b" }),
        });
        try {
          await cdp.evaluate(`
            const plugin = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
            plugin.settings.endpoints = [{ url: "http://127.0.0.1:${gemmaStub.port}", model: "google/gemma-4-e4b" }];
            plugin.settings.choice = {};
            plugin.llm.invalidate();
            return true;
          `);
          const offen5 = await openJsonFile(cdp, SMOKE_REPAIR_FILE, kaputt);
          const knopf5 = offen5
            ? await pollUntil<boolean>(cdp, inView(`return root.querySelector(${JSON.stringify(knopfSel)}) ? true : null;`), 8000, 250)
            : null;
          const geklickt5 = Boolean(knopf5) && (await klick(cdp, elImView(`return root.querySelector(${JSON.stringify(knopfSel)});`)));
          const diff5 = geklickt5
            ? await pollUntil<{ rechts: string; anwenden: boolean }>(
                cdp,
                `
                  ${SPALTEN_JS}
                  if (cols.length !== 2) return null;
                  const apply = document.querySelector(".json-repair-modal .modal-button-container button.mod-cta");
                  return { rechts: cols[1].textContent, anwenden: Boolean(apply) && !apply.disabled };
                `,
                15_000,
                300,
              )
            : null;
          check(
            "H5 Gemma 4 ohne Öffner: der Vorschlag ist das JSON, der Denktext steht nicht darin",
            Boolean(diff5) && diff5!.anwenden && diff5!.rechts.includes('"b": 2') && !diff5!.rechts.includes("channel") && !diff5!.rechts.includes("Klammer"),
            diff5 ? `Vorschlag „${diff5.rechts.slice(0, 60).replace(/\s+/g, " ")}“, Anwenden ${diff5.anwenden ? "aktiv" : "gesperrt"}` : geklickt5 ? "Modal ohne Diff" : "Knopf nicht klickbar",
          );
          await cdp.evaluate(`document.querySelector(".json-repair-modal .modal-button-container button:not(.mod-cta)")?.click(); return true;`).catch(() => undefined);
        } finally {
          await gemmaStub.stop();
        }
      } finally {
        await stub.stop();
        await cdp
          .evaluate(`
            const plugin = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
            plugin.llm.invalidate();
            return true;
          `)
          .catch(() => undefined);
      }
    },
  },
  {
    key: "einstellungen",
    title: "I — Einstellungs-Tab (Aufbau beim Öffnen)",
    run: async (cdp) => {
      // „Letzte Anfrage“ und Abweichungen der Verbindung sollen bei jedem Öffnen aktuell sein. Obsidian zeichnet eine `render`-Zeile bei jedem
      // erneuten Zeigen neu; gemessen wird genau das: `renderSettings` der Verbindung zählt mit, der Tab wird dreimal geöffnet und geschlossen.
      const schlaf = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
      const gefunden = await cdp.evaluate<boolean>(`
        const plugin = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        const llm = plugin?.llm;
        if (!llm) return false;
        const original = llm.renderSettings;
        window.__aufbauten = { n: 0, llm, original };
        llm.renderSettings = function (...a) { window.__aufbauten.n++; return original.apply(this, a); };
        return true;
      `);
      const zaehler: number[] = [];
      // `app.setting.open()` zeigt den zuletzt offenen Tab wieder und baut ihn dabei auf. Stand dort dieser Tab, zählt ein Öffnen doppelt
      // (2, 4, 6 statt 1, 3, 5 je nach Vorgeschichte, gemessen 2026-12-10). Deshalb liegt vor jedem Öffnen ein fremder Tab vorn.
      const parkeAufFremdemTab = async (): Promise<void> => {
        await cdp.evaluate(`app.setting.openTabById("editor"); return true;`);
        await schlaf(300);
      };
      if (gefunden) {
        try {
          await cdp.evaluate(`app.setting.open(); return true;`);
          await parkeAufFremdemTab();
          await schliesseEinstellungen(cdp);
          await schlaf(500);
          await cdp.evaluate(`window.__aufbauten.n = 0; return true;`);
          for (let i = 0; i < 3; i++) {
            await cdp.evaluate(`
              app.setting.open();
              app.setting.openTabById(${JSON.stringify(PLUGIN_ID)});
              return true;
            `);
            await schlaf(1200);
            zaehler.push(await cdp.evaluate<number>(`return window.__aufbauten.n;`));
            await parkeAufFremdemTab();
            // Die Brücke schließt und macht das Hauptfenster wieder zum aktiven Dokument (TREIBER-EINSTELLUNGEN).
            await schliesseEinstellungen(cdp);
            await schlaf(500);
          }
        } finally {
          await cdp.evaluate(`
            const m = window.__aufbauten;
            if (m) { m.llm.renderSettings = m.original; delete window.__aufbauten; }
            return true;
          `);
        }
      }
      const waechst = zaehler.join(",") === "1,2,3";
      check(
        "I1 Die Verbindungs-Zeile des Einstellungs-Tabs zeichnet bei jedem Öffnen neu, nicht nur beim ersten",
        waechst,
        zaehler.length === 0
          ? "Verbindung des Plugins nicht gefunden"
          : `Aufbauten nach dem 1., 2., 3. Öffnen (kumuliert): ${zaehler.join(", ")}${waechst ? "" : " — erwartet 1, 2, 3 (genau ein Aufbau je Öffnen)"}`,
      );
    },
  },
  {
    key: "mobil",
    title: "M — Handy-Emulation (läuft nach dem Aufräumen, sie lädt Obsidian neu)",
    run: async () => undefined,
  },
];

// --- Lauf --------------------------------------------------------------------

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const flag = (name: string): string | undefined => args.value(name);
  const port = Number(flag("port"));
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error("--port <1024-65535> ist Pflicht (kein Standardport: 9222 gehoert der regulaeren Instanz). Beispiel: npm run smoke:gui -- --port 9398 --vault json-editor");
  }
  const vault = flag("vault") ?? PLUGIN_ID;
  const keep = args.has("keep");
  const sectionArg = flag("section");
  klickModus = args.klickModus();
  shotPfad = flag("shot") ?? null;

  const sections = sectionArg ? SECTIONS.filter((s) => s.key === sectionArg) : SECTIONS;
  if (sections.length === 0) {
    throw new Error(
      `Unbekannter --section ${sectionArg}. Bekannt: ${SECTIONS.map((s) => s.key).join(", ")}`,
    );
  }

  // Soll-Liste der gewaehlten Abschnitte (plus Vorlauf-Punkt) = Nenner der Bilanz.
  const fehlt = sections.filter((s) => PUNKTE_JE_SECTION[s.key] === undefined).map((s) => s.key);
  if (fehlt.length > 0) throw new Error(`Abschnitt ohne Soll-Liste in PUNKTE_JE_SECTION: ${fehlt.join(", ")}`);
  bilanz = createBilanz({ punkte: [...PUNKTE_VORLAUF, ...sections.flatMap((s) => PUNKTE_JE_SECTION[s.key] ?? [])] });

  console.log(`Smoke json-editor — Obsidian auf Port ${port}`);
  if (klickModus.gegenprobe) {
    console.log(
      "⚠️  KLICK-GEGENPROBE: es wird nicht geklickt. Jeder klickabhaengige Pruefpunkt MUSS "
        + "rot werden — bleibt einer gruen, misst er etwas, das auch ohne den Klick wahr ist.",
    );
  }
  if (klickModus.haltenMs > 0) console.log(`Klick-Haltedauer: ${klickModus.haltenMs} ms`);
  const cdp = await attachTo("workspace", port, vault);
  if (!cdp) {
    throw new Error(
      `Kein Obsidian-Workspace-Fenster auf Port ${port}${vault ? ` fuer Vault „${vault}"` : ""}. `
        + `Laeuft Obsidian mit --remote-debugging-port=${port}?`,
    );
  }

  // Ausserhalb des `try`, damit das `finally` sie auch nach einem Abbruch mitten im Lauf
  // zurueckschreiben kann.
  let vaultBasis: string | null = null;
  let previousSettings: string | null = null;
  let previousClipboard: string | null = null;
  // Die `ungeklaert`-Warnung gehoert in die Abschlusszeile, nicht nur nach oben ins
  // Protokoll: wer eine Runde faehrt, liest die letzte Zeile — und ein Lauf, dessen
  // Herkunft ungeprueft blieb, darf nicht aussehen wie einer, der belegt ist.
  let herkunftsWarnung: string | null = null;

  // EIN Schritt raeumt zurueck, was dieser Lauf am Wirt aendert: der Normalweg im `finally` (`zustand.schliesse()`),
  // Ctrl-C/SIGTERM ueber das Abbruch-Modul der Bruecke (Hauptzweig gesperrt, der Schritt darf noch senden, danach
  // Bilanz, Exit 130). Idempotent, im Abbruch ohne Warten. Angelegt wird: Pruefdateien im Vault, Clipboard- und
  // Settings-Inhalt, Always-on-top des Fensters.
  const cleanupState = async (): Promise<void> => {
    if (previousClipboard) {
      await cdp
        .evaluate(`
          try { await navigator.clipboard.writeText(${JSON.stringify(previousClipboard)}); } catch (e) {}
          return true;
        `)
        .catch(() => undefined);
    }
    if (!keep) {
      await cdp
        .evaluate(`
          const pfade = ${JSON.stringify([...createdFiles])};
          const blaetter = [];
          app.workspace.iterateAllLeaves((l) => blaetter.push(l));
          for (const blatt of blaetter) {
            const datei = blatt.view?.file?.path;
            if (datei && pfade.includes(datei)) blatt.detach();
          }
          await new Promise((r) => setTimeout(r, ${istAbgebrochen() ? 300 : 2500}));
          for (const path of pfade) {
            const file = app.vault.getAbstractFileByPath(path);
            if (file) await app.fileManager.trashFile(file);
          }
          await new Promise((r) => setTimeout(r, ${istAbgebrochen() ? 0 : 800}));
          return true;
        `)
        .catch(() => undefined);
    } else {
      console.log(`(--keep: ${createdFiles.size} Pruefdatei(en) bleiben im Vault stehen)`);
    }
    if (!keep && vaultBasis !== null) {
      // Gegen den Abbruch: die kurze Wartezeit oben genuegt nicht immer, damit das Plugin beim Schliessen nichts mehr
      // schreibt — was dann noch liegt, nimmt der Node-Prozess weg (idempotent, `force` ohne Fehler bei fehlender Datei).
      for (const pfad of createdFiles) rmSync(join(vaultBasis, pfad), { force: true });
    }
  };

  // Zweiter Schritt: Settings zurueck. Getrennt, weil jeder Schritt im Abbruch hoechstens eine Sekunde hat.
  const einstellungenZurueck = async (): Promise<void> => {
    if (previousSettings !== null) {
      const zurueck = async (): Promise<string> =>
        cdp
          .evaluate<string>(`
            const plugin = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
            if (!plugin) return "(Plugin weg)";
            for (const key of Object.keys(plugin.settings)) delete plugin.settings[key];
            Object.assign(plugin.settings, JSON.parse(${JSON.stringify(previousSettings)}));
            for (const pfad of ${JSON.stringify([...createdFiles])}) {
              if (plugin.settings.collapseState) delete plugin.settings.collapseState[pfad];
              if (plugin.collapseStates) delete plugin.collapseStates[pfad];
            }
            await plugin.saveSettings?.();
            await new Promise((r) => setTimeout(r, ${istAbgebrochen() ? 0 : 600}));
            const pfad = app.vault.configDir + "/plugins/" + ${JSON.stringify(PLUGIN_ID)} + "/data.json";
            return JSON.stringify(JSON.parse(await app.vault.adapter.read(pfad)));
          `)
          .catch(() => "(Fehler)");
      let endstand = await zurueck();
      // Im Abbruch nicht warten: der Schritt hat hoechstens eine Sekunde (Abbruch-Modul der Bruecke).
      for (let runde = 0; runde < 5 && !istAbgebrochen(); runde++) {
        await new Promise((r) => setTimeout(r, 1200));
        const erneut = await zurueck();
        if (erneut === endstand) break;
        endstand = erneut;
      }
      const sollObjekt = JSON.parse(previousSettings) as {
        collapseState?: Record<string, unknown>;
      };
      if (sollObjekt.collapseState) {
        for (const pfad of createdFiles) delete sollObjekt.collapseState[pfad];
      }
      const soll = JSON.stringify(sollObjekt);
      console.log(
        endstand === soll
          ? "Einstellungen zurueckgeschrieben: data.json byte-gleich"
          : `Einstellungen ABWEICHUNG in data.json:\n  vorher:  ${soll}\n  nachher: ${endstand}`,
      );
    }
    await releaseAlwaysOnTop(cdp).catch(() => undefined);
  };

  // Vor der ersten Mutation anmelden.
  // Rueckwaerts abgearbeitet: erst die Dateien, dann die Einstellungen (das Plugin schreibt beim Schliessen eines
  // Blatts seinen Zustand, die Einstellungen kommen danach).
  const einstellungen = beimAbbruch(einstellungenZurueck, "Einstellungen zuruecksetzen");
  const zustand = beimAbbruch(cleanupState, "Pruefdateien und Clipboard zuruecksetzen");

  try {
    // Ohne Fokus drosselt Chromium den Renderer: der DOM der Ansicht bleibt leer, waehrend
    // die App-API den Zustand korrekt meldet — man debuggt ein Phantom. `Page.bringToFront`
    // allein genuegt auf macOS NICHT (es holt das Fenster in der App nach vorn, nicht die
    // App nach vorn), `requireVisible` erledigt den Rest (KEIN `osascript activate`: das aktiviert die regulaere Instanz statt der Zweitinstanz).
    await requireVisible(cdp);
    await new Promise((r) => setTimeout(r, 300));

    const vaultInfo = await cdp.evaluate<{ name: string; basePath: string; configDir: string }>(`
      if (!window.app) return null;
      return {
        name: app.vault.getName(),
        basePath: app.vault.adapter.basePath,
        configDir: app.vault.configDir,
      };
    `);
    if (!vaultInfo?.name) throw new Error("Obsidians `app` ist im Renderer nicht erreichbar.");
    console.log(`Vault: ${vaultInfo.name}`);

    // Laeuft dieser Lauf gegen den eigenen Stand? Die Frage, gegen die die Versionszeile
    // eine Zeile weiter unten strukturell blind ist: Store-Build und Repo-Build tragen
    // dieselbe Nummer. Am 2026-08-30 standen dachweit 69 von 150 gruenen Pruefpunkten auf
    // einem Build, der nicht belegt der Repo-Stand war — dieser Treiber war einer davon
    // (18/18 am 28.08. gegen die Store-Installation vom 23.08.).
    //
    // Der Pfad kommt aus der LAUFENDEN Instanz, nicht aus `stagingVaultDir(...)`: der
    // Treiber dockt per `--vault` an ein beliebiges Fenster an, und genau der Fehllauf
    // lief gegen einen fremden Vault. Ein Check gegen den konventionellen Staging-Pfad
    // haette also eine Datei geprueft, die mit dem Lauf nichts zu tun hat. Geprueft wird,
    // was gemessen wird (Lesson 2026-09-02, kuro-gamification).
    vaultBasis = vaultInfo.basePath;
    const pluginDir = join(vaultInfo.basePath, vaultInfo.configDir, "plugins", PLUGIN_ID);
    requireEigenerBuild(
      join(pluginDir, "main.js"),
      // Der Vergleichsstand muss FRISCH sein — `npm run deploy` baut ihn direkt davor.
      // Ohne ihn bleibt nur die billige Aussage (Store-Suffix ja/nein), und die belegt
      // den eigenen Stand nicht.
      join(cwd(), "main.js"),
      (meldung) => {
        herkunftsWarnung = meldung;
        console.warn(meldung);
      },
    );

    // Und dieselbe Frage fuer `styles.css`, denn der zentrale Guard kennt nur `main.js` —
    // `npm run deploy` kopiert aber beides. Abschnitt B misst **gerendertes CSS**
    // (Trennkomma-Geometrie, `display` des eingeklappten Teilbaums, Theme-Farben,
    // `[hidden]`-Sichtbarkeit); ein altes Stylesheet neben frischer `main.js` erzeugt dort
    // denselben unbelegten Stand, den der Guard eine Zeile hoeher gerade ausgeschlossen hat
    // — und er erschiene als Plugin-Befund, nicht als Deploy-Fehler.
    // Uebernommen aus local-image-generator (`e6fbb53`, via REGISTRY § Testing).
    const cssHerkunft = buildHerkunft(join(pluginDir, "styles.css"), join(cwd(), "styles.css"));
    if (cssHerkunft.art === "fehlt") {
      throw new Error(`Im Vault liegt kein styles.css: ${cssHerkunft.pfad}\nZuerst deployen.`);
    }
    if (cssHerkunft.art === "fremd") {
      const z = (n: number) => n.toLocaleString("de-DE");
      throw new Error(
        `Das styles.css im Vault ist nicht der gebaute Repo-Stand: ${cssHerkunft.pfad}\n` +
          `  im Vault: ${z(cssHerkunft.bytes)} Bytes\n` +
          `  gebaut:   ${z(cssHerkunft.erwarteteBytes)} Bytes\n` +
          "Abschnitt B misst gerendertes CSS. Zuerst deployen, dann erneut laufen.",
      );
    }

    // Das Plugin NEU LADEN, bevor irgendetwas gemessen wird. `npm run deploy` ersetzt nur
    // die Dateien; die laufende Instanz behaelt den alten Code im Speicher — ohne diesen
    // Schritt meldet der Smoke den zuletzt geladenen Stand als Ergebnis fuer den gerade
    // gebauten. (In 3d-codeblocks lief eine absichtlich kaputte Version so 13/13 gruen.)
    const instanz = await bereiteInstanzVor(cdp, { pluginIds: [PLUGIN_ID], nurVault: PLUGIN_ID, sprache: "en" });
    const plugin = await cdp.evaluate<{ ok: boolean; version?: string }>(`
      const id = ${JSON.stringify(PLUGIN_ID)};
      if (app.plugins.plugins[id]) {
        await app.plugins.disablePlugin(id);
        await new Promise((r) => setTimeout(r, 400));
      }
      await app.plugins.enablePlugin(id);
      await new Promise((r) => setTimeout(r, 1200));
      const p = app.plugins.plugins[id];
      return p ? { ok: true, version: p.manifest.version } : { ok: false };
    `);
    if (!plugin.ok) throw new Error(`Plugin ${PLUGIN_ID} ist nicht aktiv — ${instanz.hinweis}. Ggf. erst \`npm run deploy\`.`);
    // Die Version aus der DEPLOYTEN Datei, nicht aus `plugin.manifest`: Obsidian liest die
    // Manifeste beim Start und behaelt sie im Speicher — ein `npm run deploy` danach
    // aktualisiert den geladenen Code (enablePlugin liest main.js neu), aber nicht diese
    // Angabe. Im ersten Lauf meldete der Treiber deshalb 1.11.1 fuer einen 1.11.2-Deploy:
    // eine Zahl, die genau dann in die Irre fuehrt, wenn man ihr glauben will.
    const deployt = await cdp.evaluate<string>(`
      try {
        const pfad = app.vault.configDir + "/plugins/" + ${JSON.stringify(PLUGIN_ID)} + "/manifest.json";
        const roh = await app.vault.adapter.read(pfad);
        return JSON.parse(roh).version ?? "?";
      } catch (e) { return "?"; }
    `);
    console.log(`Plugin-Version: ${deployt} deployt, ${plugin.version} beim App-Start registriert\n`);

    // Alle Namen, die dieser Treiber je anlegt, tragen das Praefix `_json-smoke` (SMOKE_JSON/
    // SMOKE_JSONC/SMOKE_BAD/SMOKE_NOTE oben) — das macht liegen gebliebene Dateien aus einem
    // per SIGINT/SIGTERM abgebrochenen frueheren Lauf erkennbar, BEVOR dieser Lauf selbst
    // welche anlegt. `createdFiles` ist in diesem Lauf noch leer, das `finally` raeumt also
    // nur eigene Spuren weg, nie fremde.
    const leftover = await cdp.evaluate<string[]>(`
      const alle = [];
      app.vault.getAllLoadedFiles().forEach((f) => { if (f.path && f.path.startsWith("_json-smoke")) alle.push(f.path); });
      return alle;
    `);
    check(
      "Keine liegen gebliebenen Smoke-Dateien aus einem abgebrochenen frueheren Lauf",
      leftover.length === 0,
      leftover.length === 0
        ? "kein Rest im Vault"
        : `${leftover.length} Datei(en) gefunden und entfernt: ${leftover.join(", ")} — vermutlich Ctrl-C/Crash im vorigen Lauf vor dessen Aufraeumen; dieser Lauf faehrt normal weiter`,
    );
    if (leftover.length > 0) {
      await cdp.evaluate(`
        for (const path of ${JSON.stringify(leftover)}) {
          const file = app.vault.getAbstractFileByPath(path);
          if (file) await app.fileManager.trashFile(file);
        }
        return true;
      `);
    }

    await closeExtraLeaves(cdp).catch(() => undefined);

    // Vorwerte sichern. Ein Gesamt-Schnappschuss der Settings, nicht einzelne Felder: die
    // Wiederherstellung darf nicht daran haengen, dass jeder Abschnitt sauber zu Ende laeuft.
    previousSettings = await cdp.evaluate<string>(`
      return JSON.stringify(app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings ?? {});
    `);
    previousClipboard = await cdp
      .evaluate<string>(`try { return await navigator.clipboard.readText(); } catch (e) { return ""; }`)
      .catch(() => "");

    for (const section of sections) {
      console.log(`── ${section.title}`);
      await section.run(cdp);
      console.log("");
    }
  } finally {
    // Aufraeumen haengt nie am Ergebnis: auch ein abgebrochener Lauf gibt den Vault so
    // zurueck, wie er ihn vorgefunden hat. Derselbe Schritt wie beim Abbruch (`beimAbbruch` oben).
    await zustand.schliesse();
    await einstellungen.schliesse();
    if (istAbgebrochen()) return;   // das Modul druckt die Bilanz und beendet den Prozess selbst
    let mobil = cdp;
    if (sections.some((s) => s.key === "mobil")) {
      mobil = await pruefeMobil(cdp, async () => {
        const c = await attachTo("workspace", port, vault);
        if (!c) throw new Error("kein Fenster nach dem Umschalten auf die Mobil-Emulation");
        await requireVisible(c);
        return c;
      });
    }
    mobil.close();
    // Auch nach einem Abbruch: nie aufgezeichnete Punkte zaehlen als „nichts gemessen“.
    if (herkunftsWarnung !== null) {
      console.log("⚠️  Herkunft des gemessenen Builds ungeprueft — s. Warnung oben.");
    }
    bilanz.abschluss();
  }
}

runDriver(main);
