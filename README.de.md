# JSON Editor für Obsidian

**`.json`- und `.jsonc`-Dateien direkt in Obsidian ansehen und bearbeiten — mit Umschalter zwischen Baum und Quelltext, und Kommentaren, die das Bearbeiten überleben.**

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](https://github.com/johannes-kaindl/json-editor/blob/main/LICENSE) [![Docs: CC BY-SA 4.0](https://img.shields.io/badge/docs-CC%20BY--SA%204.0-lightgrey.svg)](https://github.com/johannes-kaindl/json-editor/blob/main/LICENSE-DOCS) [![Release](https://img.shields.io/github/v/release/johannes-kaindl/json-editor?label=release)](https://github.com/johannes-kaindl/json-editor/releases) [![Obsidian](https://img.shields.io/badge/obsidian-1.16.2%2B-purple)](https://obsidian.md)

Rendert außerdem `` ```json ``- und `` ```jsonc ``-Codeblöcke in Markdown-Notizen als aufklappbare, theme-treue Bäume. Jede strukturelle Änderung an einer `.jsonc`-Datei wird als gezielte Textänderung angewendet — Kommentare und Formatierung bleiben genau da, wo du sie hingeschrieben hast.

**Zielplattform:** Obsidian 1.16.2+ auf Desktop und Mobile. Keine entfernten Ressourcen, keine Telemetrie; ein externer Dienst nur, wenn du für die optionale LLM-Reparatur selbst einen gehosteten Endpunkt einträgst.

> **Hinweis:** Diese Übersetzung folgt der englischen [`README.md`](README.md). Bei Abweichungen gilt die englische Fassung.

<p align="center"><img src="https://raw.githubusercontent.com/johannes-kaindl/json-editor/main/docs/images/hero-clip.webp" width="800" alt="Eine .jsonc-Datei als Quelltext in Obsidian; ein Klick auf „Tree“ macht daraus einen farbigen, klappbaren Baum, dann wird der Wert von outDir angeklickt, von ./dist auf ./build geändert und mit Enter bestätigt"></p>

---

## Worum es geht

JSON in Obsidian — ohne auf die Bedienung zu verzichten, die man von einem echten Editor erwartet. Eine `.json`-Datei öffnet sich in einer eigenen Ansicht mit zwei Modi:

- **Baum-Modus** — Werte auf- und zuklappen, direkt bearbeiten, per Hinzufügen/Umbenennen/Löschen/Umsortieren/Typwechsel umbauen; eine Brotkrumen-Leiste folgt dabei der Cursor-Position.
- **Quelltext-Modus** — CodeMirror 6 mit Zeilennummern, einem Banner für Parse-Fehler und `Cmd/Strg+F`-Suche.
- **Schema-bewusst (optional)** — die zuschaltbare JSON-Schema-Validierung markiert ungültige Zeilen in Echtzeit gegen eine begleitende `*.schema.json`-Datei.

Zusätzlich rendert das Plugin `` ```json ``-Blöcke in gewöhnlichen Markdown-Notizen als schreibgeschützte, aufklappbare Bäume — damit Konfigurations-Schnipsel und API-Beispiele aufhören, unlesbare Textwände zu sein.

Deine Dateien bleiben in deinem Vault; nur die optionale LLM-Reparatur kann einen Teil davon hinausschicken. Das Plugin nutzt Obsidians eigene CSS-Variablen und folgt damit dem Theme, das du gerade verwendest — hell, dunkel, minimal, was auch immer.

---

## Funktionen

- **Ansicht für `.json`- und `.jsonc`-Dateien** mit Baum↔Quelltext-Umschalter in einer gemeinsamen Werkzeugleiste.
- **Kommentar-Erhalt bei `.jsonc`** — eine JSONC-Datei (mit Kommentaren und abschließenden Kommas) lässt sich im Baum bearbeiten; jede Änderung wird als gezielte Textänderung auf den Quelltext angewendet, Kommentare und Formatierung bleiben erhalten. Öffnen und Speichern ohne Änderung ist byte-identisch. `.json` bleibt streng (ein Kommentar ist dort ein Fehler). Beim Umsortieren wandert ein Kommentar mit seinem Element: der dahinter in derselben Zeile und die Kommentarzeilen direkt darüber. Ein durch eine Leerzeile abgesetzter Kommentar gilt als Überschrift seiner Stelle und bleibt dort.
- **Werte direkt bearbeiten** im Baum-Modus — Wert anklicken, `Enter` übernimmt, `Esc` verwirft.
- **Struktur bearbeiten** — Schlüssel zu Objekten hinzufügen (`+ Schlüssel hinzufügen` am Ende jedes Containers), Elemente an Arrays anhängen, Objekt-Schlüssel umbenennen (✎), beliebige Zeile löschen (✕ oder `Backspace`/`Entf` auf der fokussierten Zeile).
- **Umsortieren per Drag-and-Drop** — beim Überfahren einer Zeile erscheint ein `⋮⋮`-Griff; damit innerhalb des Containers nach oben/unten ziehen. Nur innerhalb desselben Elternknotens; rückgängig machbar.
- **Typwechsel** — jede Zeile hat eine `T`-Schaltfläche zum Wechseln des JSON-Typs (Zeichenkette / Zahl / Wahrheitswert / Null / Objekt / Liste). Destruktiv, aber rückgängig machbar.
- **Rückgängig / Wiederholen** — `Cmd/Strg+Z` nimmt die letzte Änderung zurück, `Cmd/Strg+Umschalt+Z` stellt sie wieder her. **Baum- und Quelltext-Modus teilen sich einen Verlauf** (bis zu 100 Schritte), er übersteht den Moduswechsel. Die Befehle *Bearbeitung rückgängig machen*, *Bearbeitung wiederholen* und *Suche fokussieren* kommen **ohne voreingestellte Tastenkürzel**: Eine ansichts-lokale Tastenbelegung behandelt `Cmd/Strg+Z` / `Umschalt+Z` / `F`, solange die JSON-Ansicht den Fokus hat; eigene Kürzel legst du in den Einstellungen fest. Während du in einem Wertefeld tippst, bleibt `Cmd/Strg+Z` diesem Feld überlassen; von dort geht *Bearbeitung rückgängig machen* durch den gemeinsamen Verlauf. Ändert ein Abgleich oder ein anderes Programm die offene Datei, nimmt Rückgängig nur deine eigenen Änderungen zurück; betreffen beide dieselbe Stelle, endet der Verlauf dort.
- **Suchen & Filtern** — `Cmd/Strg+F` öffnet eine Live-Suche, die den Baum strikt auf passende Schlüssel und Werte filtert (Teilzeichenkette, Groß-/Kleinschreibung egal); im Quelltext-Modus öffnet sich stattdessen CodeMirrors Suchleiste. `Enter` / `Umschalt+Enter` springen zum nächsten bzw. vorherigen Treffer (der Zähler zeigt `3/17`), `Esc` leert die Suche bzw. gibt den Fokus frei. Beim Leeren der Suche kehrt der Klappzustand von vorher zurück.
- **JSON-Schema-Validierung (zuschaltbar)** — in den Einstellungen aktivierbar; lädt automatisch eine begleitende `data.schema.json` neben `data.json`. Ein Banner zeigt die Fehleranzahl, betroffene Zeilen bekommen einen roten Rahmen samt Erklärung beim Überfahren. Standardmäßig aus — das automatische Laden von Schema-Dateien aus einem geteilten Vault ist eine Vertrauensentscheidung.
- **Großdatei-Schutz** — Dateien jenseits eines Render-Budgets (~1 MB bzw. ~15.000 Knoten) öffnen im Quelltext-Modus mit einem Banner *Baum trotzdem laden*, damit eine mehrere Megabyte große Datei die Oberfläche nie beim Öffnen einfriert.
- **Schutz vor verlustbehafteten Zahlen** — Dateien mit Ganzzahlen, die JSON nicht exakt darstellen kann (> 2^53), öffnen den Baum schreibgeschützt mit einem Banner; der Quelltext-Modus bleibt bearbeitbar, sodass eine Änderung keine 64-Bit-IDs stillschweigend beschädigen kann.
- **Dateien in anderer Kodierung** — eine Datei, die kein UTF-8-Text ist (etwa Latin-1), wird gezeigt, aber nie geändert; ein Hinweis sagt es.
- **Tastaturnavigation** — `Tab` fokussiert den Baum; `↓`/`↑` laufen durch die sichtbaren Zeilen; `→`/`←` klappen auf/zu bzw. springen zu Kind/Elternknoten; `Pos1`/`Ende` springen zur ersten/letzten sichtbaren Zeile; `Enter`/`F2` öffnen die Direktbearbeitung. WAI-ARIA-Baumrollen (`role="tree"`, `role="treeitem"`, `aria-expanded`) für Screenreader.
- **Alles zuklappen / aufklappen** — eine Schaltfläche in der Werkzeugleiste schaltet zwischen beidem um; die Befehle *Alles einklappen*, *Alles ausklappen* und *Auf Standardtiefe einklappen* stehen zusätzlich in der Befehlspalette. **Der Klappzustand wird je Datei gemerkt** (die 50 zuletzt geöffneten) und übersteht das Schließen.
- **Zu einem Pfad springen** — eine Auswahlliste im Stil des Schnellumschalters über alle Pfade der Datei; die Auswahl scrollt zur passenden Zeile.
- **Lange Werte werden gekürzt** dargestellt (ab 120 Zeichen, mit *Mehr anzeigen*). Bearbeiten und Kopieren nutzen immer den vollständigen Wert.
- **Brotkrumen-Leiste** mit dem aktuellen Pfad; ein Klick auf ein Segment scrollt im Baum dorthin zurück.
- **Kopier-Schaltflächen** beim Überfahren — Klick kopiert den Wert, `Alt`+Klick den JSON-Pfad.
- **Kaputtes JSON per LLM reparieren** — ein ungültiger `` ```json ``-/`` ```jsonc ``-Block zeigt in seiner Fehlerkarte einen *Reparieren*-Knopf (der Befehl *JSON im aktuellen Codeblock reparieren* wirkt am Cursor). Block (bei einem langen nur die Zeilen um den Fehler) und Parser-Fehler gehen an ein Sprachmodell; du siehst die Änderung Wort für Wort in einer Spalte, und geschrieben wird erst nach *Anwenden*. Siehe [Reparatur per LLM](#reparatur-per-llm).
- **Theme-treue Gestaltung** über Obsidians CSS-Variablen — keine fest verdrahteten Farben.
- **Eingebettete Codeblöcke** — `` ```json ``- und `` ```jsonc ``-Blöcke in jeder Markdown-Notiz werden als betitelte Karte mit aufklappbarem Baum gerendert (in `` ```jsonc `` sind Kommentare erlaubt). Blöcke über 20 Zeilen klappen automatisch zu. Ungültiges JSON erscheint als gestaltete Fehlerkarte mit Zeilen-/Spaltenangabe statt als Absturz.
- **Eingebettete JSON-Dateien** — `![[settings.json]]` (oder `.jsonc`) in einer Notiz zeigt im Lesemodus den Inhalt der Datei als eingeklappten, schreibgeschützten Baum mit dem Dateinamen als Titel, statt nur eines Datei-Chips. Ausnahmen: Dateien über 512 KB, `![[datei.json#teil]]` und Dateien, die sich nicht parsen lassen (Fehlerkarte); bearbeitet wird dort nichts, dafür die Datei öffnen.
- **Einstellungen** — Standardansicht, Einrückung (2 / 4 / Tabulator), Markierungsstil im Baum (modern / klassisch), Tiefe für automatisches Einklappen, Prüfung gegen ein JSON-Schema (zuschaltbar), Endung der Schema-Datei.
- **Keine Telemetrie, keine entfernten Ressourcen.** Alle Bestandteile werden mit dem Plugin ausgeliefert.

---

## So sieht es aus

<img src="https://raw.githubusercontent.com/johannes-kaindl/json-editor/main/docs/images/tree-view.png" width="820" alt="Baummodus aus der Nähe: eine Zeile ist überfahren und zeigt ihre Aktionen — kopieren, Typ wechseln, umbenennen, löschen — mit Ziehgriff links, während der Brotkrumen darüber dem aktiven Pfad folgt.">

<sub>Baummodus: eine Zeile überfahren zeigt Umbenennen, Löschen, Typwechsel und Ziehgriff; der Brotkrumen folgt dem aktiven Pfad.</sub>

<img src="https://raw.githubusercontent.com/johannes-kaindl/json-editor/main/docs/images/source-view.png" width="820" alt="Quelltextmodus mit einer .jsonc-Datei in CodeMirror, mit Rahmen und Zeilennummern; die Zeilen- und Blockkommentare sind erhalten, die Pille „Source“ ist aktiv.">

<sub>Quelltextmodus bei einer <code>.jsonc</code>-Datei — Kommentare und Formatierung überleben Baum-Edits.</sub>

<img src="https://raw.githubusercontent.com/johannes-kaindl/json-editor/main/docs/images/search.png" width="820" alt="Suche im Baummodus: die Anfrage distanceKm trifft drei Zeilen, der Zähler zeigt „3 matches“, und der Baum ist auf die Treffer samt ihrer Elternknoten gefiltert.">

<sub><code>Cmd/Strg+F</code> filtert den Baum auf Treffer und zählt sie; <code>Enter</code> springt von Treffer zu Treffer.</sub>

<img src="https://raw.githubusercontent.com/johannes-kaindl/json-editor/main/docs/images/schema-validation.png" width="820" alt="Optionale Schema-Prüfung: ein Banner meldet „3 schema errors“, zwei Zeilen sind rot umrandet — eine Replikat-Zahl über dem erlaubten Höchstwert und ein Timeout unter dem geforderten Mindestwert.">

<sub>Die opt-in Schema-Prüfung markiert die verletzenden Zeilen und zählt sie im Banner.</sub>

<img src="https://raw.githubusercontent.com/johannes-kaindl/json-editor/main/docs/images/codeblock-in-note.png" width="820" alt="Ein ```json-Block in einer Markdown-Notiz, im Lesemodus als schreibgeschützter, klappbarer Baum gerendert, mit Kopieren-Knopf in der Kopfzeile.">

<sub>Ein <code>```json</code>-Block in einer Notiz, im Lesemodus schreibgeschützt gerendert.</sub>

<a href="https://raw.githubusercontent.com/johannes-kaindl/json-editor/main/docs/images/settings.png"><img src="https://raw.githubusercontent.com/johannes-kaindl/json-editor/main/docs/images/thumbs/settings.png" width="380" alt="Der Einstellungs-Tab des Plugins mit seinen drei Abschnitten: Editor mit Standardansicht, Einrückung, Markierungsstil im Baum und Tiefe für automatisches Einklappen; Schema mit der Prüfung und der Endung der Schema-Datei; Verbindung mit dem Endpunkt für die LLM-Reparatur."></a>

<sub>Für die volle Auflösung auf die Vorschau klicken.</sub>

---

## Voraussetzungen

| | |
|---|---|
| **Obsidian** | 1.16.2 oder neuer (`minAppVersion`). API-Schlüssel der LLM-Reparatur liegen im Obsidian-Schlüsselbund (`app.secretStorage`). |
| **Plattform** | Desktop und Mobile. Nicht desktop-only; der Baum hat ein eigenes Touch-Bedienmodell (Langdruck-Menü statt Hover-Schaltflächen, `Alt`+Pfeiltasten zum Umsortieren). |
| **Abhängigkeiten** | Keine zu installieren. Die beiden Laufzeit-Bibliotheken (`@cfworker/json-schema`, `jsonc-parser`) sind in `main.js` eingebunden. |
| **Netzwerk** | Keine Telemetrie, keine entfernten Ressourcen, kein Nachladen von Schemata über das Netz. Anfragen gehen nur an deine eingerichteten LLM-Endpunkte: eine Anfrage nach der Modellliste beim Start von Obsidian und im Einstellungs-Tab, um zu sehen, welcher erreichbar ist (ohne Notizinhalt, ein hinterlegter API-Schlüssel geht mit), und für die optionale [LLM-Reparatur](#reparatur-per-llm), wenn du *Reparieren* drückst, der kaputte Block (bei einem langen die Zeilen um den Fehler) an den Endpunkt, den du eingerichtet hast — der eigene Rechner bei einem lokalen Server, Anthropic bei Claude, sonst der eingetragene Anbieter. |
| **Bauen aus dem Quelltext** | Node.js 20+ und npm (siehe [Entwicklung](#entwicklung)). |

---

## Installation

### Aus dem Community-Plugin-Verzeichnis (empfohlen)

Gelistet seit dem 12. Juli 2026. In Obsidian: **Einstellungen → Community-Plugins → Durchsuchen → nach „JSON Editor" suchen → Installieren → Aktivieren**. Aktualisierungen kommen danach wie bei jedem anderen Community-Plugin über Obsidian.

### Mit dem AnySource Sideloader

Der [AnySource Sideloader](https://git.jkaindl.de/jkaindl/anysource-sideloader) installiert und aktualisiert Obsidian-Plugins aus jedem Git-Forge. Abonniere nach der Installation unter **Browse catalogs** diesen Katalog:

```
https://git.jkaindl.de/jkaindl/anysource-sideloader/raw/branch/main/catalog.json
```

JSON Editor steht darin und wird aus dem Forgejo-Release installiert. Aktualisierungen erscheinen wie bei jedem Store-Update, sichtbar und nie ohne Rückfrage.

### Von Hand

1. `main.js`, `manifest.json` und `styles.css` aus dem [neuesten Release](https://github.com/johannes-kaindl/json-editor/releases/latest) herunterladen. Jedes Release enthält auch `checksums.sha256`, damit prüfst du den Download: `shasum -a 256 -c --ignore-missing checksums.sha256`
2. Die drei Dateien nach `.obsidian/plugins/json-editor/` in deinem Vault legen.
3. In Obsidian: **Einstellungen → Community-Plugins → Installiert → „JSON Editor" aktivieren**.

Schon von Hand installiert und du willst Aktualisierungen? Der AnySource Sideloader erkennt Plugins, die schon im Vault liegen, und kann sie ohne Neuinstallation übernehmen.

### Aus dem Quelltext

```bash
git clone https://git.jkaindl.de/jkaindl/json-editor.git
cd json-editor
npm install
npm run build
# main.js, manifest.json, styles.css nach <vault>/.obsidian/plugins/json-editor/ kopieren
```

---

## Verwendung

- **Eine `.json`-Datei öffnen** — die Ansicht des Plugins ist als Standard für diese Dateiendung registriert.
- **Modus wechseln** über die Schalter **Baum / Quelle** rechts in der Werkzeugleiste oder mit <kbd>Cmd/Strg</kbd>+<kbd>E</kbd>, solange eine JSON-Datei den Fokus hat (das schaltet ausschließlich innerhalb von JSON-Ansichten um — Obsidians „Leseansicht umschalten" bleibt überall sonst unberührt). Eine eigene Taste kannst du dem Befehl *Baum- und Quellansicht umschalten* geben.
- **Werte bearbeiten** im Baum-Modus per Klick. Strings bekommen ein Eingabefeld, Zahlen eine numerische Prüfung, Booleans einen Umschalter. <kbd>Enter</kbd> übernimmt, <kbd>Esc</kbd> verwirft.
- **Struktur bearbeiten** — `+ Schlüssel hinzufügen` / `+ Eintrag hinzufügen` am Ende jedes Containers; beim Überfahren einer Zeile erscheinen ✎ (umbenennen), ✕ (löschen), `⋮⋮` (ziehen zum Umsortieren) und `T` (JSON-Typ wechseln). <kbd>Backspace</kbd>/<kbd>Entf</kbd> entfernt die fokussierte Zeile.
- **Freien Text bearbeiten** im Quelltext-Modus — volles CodeMirror mit `Cmd/Strg+F`. Beim Zurückwechseln wird der Baum aus dem aktuellen Text neu aufgebaut.
- **Kopieren** über die Schaltfläche beim Überfahren — Klick = Wert, <kbd>Alt</kbd>+Klick = JSON-Pfad (z. B. `$.users[2].address.city`).
- **In Markdown-Notizen** wird ein JSON-Codeblock als aufklappbarer Baum gerendert:
  ````markdown
  ```json
  { "feature": "tree-rendered", "collapsible": true }
  ```
  ````
- **Umsortieren** mit <kbd>Alt</kbd>+<kbd>↑</kbd> / <kbd>Alt</kbd>+<kbd>↓</kbd> (Tastatur) oder durch Ziehen am `⋮⋮`-Griff (Maus).
- **Den ganzen Baum zu- oder aufklappen** über die Schaltfläche in der Werkzeugleiste oder die Befehle *Alles einklappen* / *Alles ausklappen*. *Auf Standardtiefe einklappen* stellt den Zustand einer frisch geöffneten Datei wieder her. Wo du den Baum verlassen hast, wird je Datei gemerkt.
- **Zu einem Pfad springen** über den Befehl *Zu Pfad springen* und dann einen beliebigen Teil davon tippen.

### Auf Mobilgeräten

Überfahren und Drag-and-Drop gibt es auf Touch-Geräten nicht, deshalb sind die Zeilenaktionen in einem Menü zusammengefasst:

- **Langdruck auf eine Zeile** öffnet ihr Aktionsmenü: *Wert kopieren · Pfad kopieren · Als Wurzel zeigen* (nur Objekte und Listen) *· Schlüssel umbenennen · Typ ändern · Nach oben · Nach unten · Löschen*.
- **Einfacher Tipp** auf einen Wert bearbeitet ihn; ein Tipp auf den Pfeil klappt auf und zu.
- **Rückgängig/Wiederholen** erscheinen als Schaltflächen in der Werkzeugleiste (auf Touch gibt es kein <kbd>Cmd/Strg+Z</kbd>).

---

## Befehlszeile

Das Plugin meldet Befehle an der Kommandozeile von Obsidian an (in den allgemeinen Einstellungen von Obsidian einschalten). Die Befehle brauchen Obsidian ab 1.12.2, das Plugin ohnehin 1.16.2. Sie arbeiten gegen die laufende Desktop-App und antworten auf Englisch. In einem Vault, der nicht der Standard-Vault ist, erreicht sie nur `vault=<name>` an **erster** Stelle; ohne antwortet die Kommandozeile `Error: Command … not found`. Der Exit-Code der Kommandozeile ist auch bei Fehlern 0 und stderr bleibt leer: `ok` in der Antwort mit `format=json` lesen oder über `obsidian-shell run` aufrufen, das daraus Exit 20 macht.

| Befehl | Parameter | Wirkung |
|---|---|---|
| `json-editor:status` | | Befehle, Einstellungen, ob das Plugin `.json` und `.jsonc` hält, Zahl der eingetragenen Reparatur-Endpunkte (keine Adresse, kein Schlüssel) |
| `json-editor:check` | `path=` oder `file=` | Liest: ob die Datei parst (sonst Zeile und Spalte), leer ist, Zahlen beim Neuschreiben ändern würde, zu groß für den Baum ist |
| `json-editor:search` | `path=` oder `file=`, `query=`, `limit=` (50, höchstens 1000) | Liest: Pfade, deren Schlüssel oder Wert passt; Werte werden nicht ausgegeben |
| `json-editor:paths` | `path=` oder `file=`, `limit=` (100, höchstens 5000) | Liest: die Pfade der Datei in Dokumentreihenfolge |
| `json-editor:set-value` | `path=` oder `file=`, `at=`, `value=`, `dry-run` | Schreibt: einen Text-, Zahlen- oder Wahrheitswert |
| `json-editor:validate` | `path=` oder `file=`, `target=` | Liest: prüft eine Datei gegen ein JSON-Schema (`target=`, sonst die zugehörige Schema-Datei, wenn die Schema-Prüfung in den Einstellungen an ist) und nennt die Pfade mit Fehlern |
| `json-editor:repair-file` | `path=` oder `file=`, `dry-run` | Nur Vorschau: **schickt eine Datei, die nicht parst, an den eingerichteten Endpunkt** und nennt die Zeilen, die die Reparatur ändern würde; geschrieben wird nichts, angewendet wird nur in der App |

`path=` ist der genaue Pfad ab der Vault-Wurzel, `file=` wird wie ein Wikilink aufgelöst (mit Endung, etwa `file=notes.jsonc`). Jeder Befehl außer `status` nimmt eine `.json`- oder `.jsonc`-Datei. `at=` ist ein Pfad in der Datei, so wie `paths` und `search` ihn schreiben (`name`, `tags[0]`, `["a key"]`). `value=` ist JSON-Text, ein Text braucht also seine doppelten Anführungszeichen innerhalb der Shell-Anführungszeichen. Gib keine Geheimnisse auf der Befehlszeile ein, Shells speichern den Verlauf.

```text
$ obsidian vault=<vault> json-editor:search path=data/garden.json query=ro
2 matches for "ro" in data/garden.json.
name
tags[1]

$ obsidian vault=<vault> json-editor:check path=data/broken.json
data/broken.json is not valid JSON (line 1, column 12: Unexpected token 'P').
```

`set-value` tut, was der Wert-Editor des Baums tut, und nicht mehr: Es ersetzt einen Text, eine Zahl oder einen Wahrheitswert durch einen Wert desselben Typs. Ein Probelauf schreibt nichts (Antworten gekürzt auf die Felder mit dem Ergebnis):

```text
$ obsidian vault=<vault> json-editor:set-value path=data/notes.jsonc at=title 'value="Red tulip, early"' dry-run format=json
{"ok":true,"effect":"none","dry_run":true,"planned":{"effect":"changed","paths":["data/notes.jsonc"]},"data":{"at":"title","type":"string", …}, …}

$ obsidian vault=<vault> json-editor:set-value path=data/notes.jsonc at=title 'value="Red tulip, early"' format=json
{"ok":true,"effect":"changed","paths":["data/notes.jsonc"],"data":{"at":"title","type":"string", …}, …}

$ obsidian vault=<vault> json-editor:set-value path=data/ids.json at=label 'value="b"' format=json
{"ok":false,"error":{"code":"refused","message":"data/ids.json holds numbers that would change on rewriting, so the tree shows it read-only","hint":"Edit it in Source mode in the app."}, …}
```

- **Was geschrieben wird:** Eine `.jsonc`-Datei ändert sich nur an diesem Wert, Kommentare bleiben. Eine `.json`-Datei wird mit der Einrückung der Einstellungen neu geschrieben, genau wie nach einer Änderung im Baum. Eine Änderung über die Befehlszeile steht nicht im Verlauf einer offenen Ansicht.
- **Was abgelehnt wird:** eine Datei, die nicht parst, eine Datei, die kein UTF-8-Text ist, eine Datei, deren Zahlen sich beim Neuschreiben ändern würden, `null`, ein Objekt oder eine Liste an der Stelle `at=` und ein Wert eines anderen Typs. Typwechsel, Hinzufügen, Umbenennen, Verschieben und Löschen von Einträgen und das Anwenden einer LLM-Reparatur bleiben in der App.
- **Was eine Antwort enthält:** `search` und `paths` nennen Schlüssel als Teil der Pfade, und die Fehlerstelle von `check` kann das eine Zeichen nennen, an dem der Parser stehen blieb. `set-value` wiederholt den alten Wert nicht.

---

## Konfiguration

| Einstellung | Standard | Wirkung |
|---|---|---|
| Standardansicht | `Baum` | Modus, in dem `.json`-Dateien öffnen (`Baum` / `Quelle`). |
| Einrückung | `Zwei Leerzeichen` | Einrückung beim Serialisieren (`Zwei Leerzeichen` / `Vier Leerzeichen` / `Tabulator`). |
| Markierungsstil im Baum | `Modern (saubere Einrückung)` | Darstellung der Baum-Verbindungslinien (`Modern (saubere Einrückung)` / `Klassisch (┐├┘)`). |
| Tiefe für automatisches Einklappen | `2` | Baumknoten tiefer als dieser Wert starten zugeklappt. |
| Gegen JSON-Schema prüfen | `aus` | Lädt bei Aktivierung automatisch eine begleitende `*.schema.json` neben der geöffneten Datei und markiert Validierungsfehler live. Standardmäßig aus (das automatische Laden von Vault-Dateien ist eine Vertrauensentscheidung). |
| Endung der Schema-Datei | `.schema.json` | Endung, über die das Schwester-Schema gefunden wird (`data.json` → `data.schema.json`). |
| Endpunkte (mit dem LLM Endpoint Manager: Endpunkt) | ein lokaler Endpunkt | Wohin die LLM-Reparatur ihre Anfrage schickt (siehe [Reparatur per LLM](#reparatur-per-llm)). API-Schlüssel liegen im Obsidian-Schlüsselbund, nicht in `data.json`. |
| Anfrage | Modell-Vorgaben | Sampling-Werte und Denkstufe der Reparatur-Anfrage, je Modellfamilie. |

Die Einstellungen liegen unter **Einstellungen → Community-Plugins → JSON Editor**, in den Abschnitten **Editor**, **Schema** und **Verbindung**.

---

## Reparatur per LLM

Ein ungültiger `` ```json ``- oder `` ```jsonc ``-Codeblock erscheint als Fehlerkarte. Sie hat in der Titelzeile einen **Reparieren**-Knopf; der Befehl **JSON im aktuellen Codeblock reparieren** macht dasselbe für den Block unter dem Cursor im Editor. In der Datei-Ansicht zeigt eine `.json`- oder `.jsonc`-Datei, die nicht parst, denselben **Reparieren**-Knopf in ihrem Fehler-Banner; Anwenden schreibt als eine Änderung in die Datei, die Rückgängig zurücknimmt.

1. Der Text des Blocks und die Fehlermeldung des Parsers gehen an ein Sprachmodell, mit der Anweisung, so wenig wie möglich zu ändern und nur das Dokument zu antworten. Ein Text mit mehr als 200 Zeilen geht nur zum Teil: die 20 Zeilen vor und nach dem ersten Fehler. Das Modell antwortet nur mit diesen Zeilen, das Plugin setzt sie wieder ein und prüft das ganze Dokument; reicht das nicht, wächst das Fenster (höchstens drei Fenster), zuletzt geht der ganze Text wie bisher. Nennt der Parser für seinen Fehler keine Stelle (zum Beispiel ein Komma vor `]`), geht gleich der ganze Text.
2. Die Antwort wird mit demselben Parser geprüft, der den Block abgelehnt hat. Nur eine gültige Antwort lässt sich anwenden; bei einer ungültigen steht der Grund im Modal.
3. Ein Modal zeigt das Dokument einmal, Wort für Wort: was die Reparatur entfernt, ist durchgestrichen, was sie hinzufügt, ist unterstrichen (eine Zeile darüber sagt es; die Markierung hängt nicht an Rot und Grün). **Anwenden** ersetzt nur den Inhalt genau dieses Codeblocks (der Rest der Notiz bleibt byte-gleich), **Neu versuchen** fragt das Modell erneut, **Verwerfen** schreibt nichts. Statt eines Passworts oder Schlüssels, den das Plugin erkennt, bekommt das Modell einen Platzhalter. Lässt seine Antwort den Platzhalter weg oder schreibt ihn um, wird die Reparatur abgelehnt, und das Fenster sagt es. Verliert oder ändert die Antwort mehr Zeilen des Dokuments, als die Reparatur braucht, wird sie nicht übernommen: Das Fenster zeigt den Vergleich und bietet **Antwort kopieren** und **Trotzdem anwenden** (nur **Antwort kopieren**, wenn ein Passwort oder Schlüssel verloren ginge). Lässt sich die Notiz oder Datei nicht schreiben, nennt das Fenster den Grund, und *Anwenden* bleibt möglich.

<img src="https://raw.githubusercontent.com/johannes-kaindl/json-editor/main/docs/images/repair-modal.png" width="820" alt="Der Reparatur-Dialog: oben der Parser-Fehler, darunter das reparierte Dokument einmal in einer Spalte, das Wort None durchgestrichen und null unterstrichen im Eintrag signedBy, eine Zeile darüber erklärt die Markierung, unten Verwerfen, Neu versuchen und Anwenden.">

<sub>Bewusst eine Spalte, damit es auf ein Handy passt; geschrieben wird erst nach <em>Anwenden</em>.</sub>

Hat sich der Codeblock (in der Datei-Ansicht: die Datei) geändert, bevor du *Anwenden* drückst, oder ist seine Stelle in der Notiz nicht mehr sicher, wird nichts geschrieben und das Modal sagt es.

**Endpunkt.** Unter *Einstellungen → JSON Editor → Verbindung*. Ist das Plugin *LLM Endpoint Manager* installiert, kommen Endpunkt, API-Schlüssel und Modell von dort; ohne es trägst du eigene OpenAI-kompatible Endpunkte ein (LM Studio, Ollama, ein gehosteter Anbieter). Mit dem Manager geht auch Claude (native Messages-API) als Endpunkt; das Plugin schickt den Block dann an Anthropic, er verlässt also deinen Rechner. Ist der dort gewählte Endpunkt abgeschaltet, gelöscht oder ohne Schlüssel, geht nichts hinaus, und das Reparatur-Fenster nennt den Grund; nur *automatisch* nimmt den ersten erreichbaren. Auch solange der Manager eingeschaltet ist, seine eigene Einstellungsdatei aber nicht lesen kann, geht nichts hinaus. Der Abschnitt *Anfrage* zeigt die erkannte Modellfamilie und das Backend, die Werte der letzten Anfrage und Abweichungen der Antwort; jeder Wert lässt sich je Modellfamilie überschreiben. Die Reparatur nutzt das Profil *Strukturiert* (niedrige Temperatur, Denken aus); Claude bekommt keine Temperatur, und „aus“ heißt dort die niedrigste Denkstufe. Die Anfrage wartet bis zu 15 Minuten auf die Antwort; eine Zeitlimit-Einstellung gibt es nicht. Geheimnisse in bekannter Form (etwa gängige API-Schlüssel-Formate, `Bearer`-Token, Private-Key-Blöcke sowie Werte in Feldern, die wie Kennwort, Token, Secret oder API-Schlüssel heißen) werden vor dem Senden durch Platzhalter ersetzt und im Vorschlag, den du siehst, wieder eingesetzt. Alles andere geht so hinaus, wie es dasteht; sieh den Block also vorher durch, wenn der Endpunkt nicht dein eigener Rechner ist.

Notiz- oder Dateiinhalt wird erst gesendet, wenn du *Reparieren* drückst oder `json-editor:repair-file` auf der Befehlszeile aufrufst — im Hintergrund wird nie etwas hochgeladen. Vorher gehen nur die Modelllisten-Anfragen an deine eingerichteten Endpunkte hinaus, beim Start von Obsidian und im Einstellungs-Tab.

---

## Funktionsweise

**Zwei Schichten.** Der Code liegt als App in [obsidian-kit](https://git.jkaindl.de/jkaindl/obsidian-kit) (`src/apps/json-editor/`, hier vendort): Die Render- und Bearbeitungslogik ist reines TypeScript ohne Obsidian-Importe (`core/`); ein dünner Adapter (`obsidian/`) bindet sie an die Obsidian-API. Diese Grenze ist der Grund, warum der Kern isoliert testbar ist — und warum derselbe Baum-Renderer sowohl die Dateiansicht als auch die Codeblöcke in deinen Notizen bedient.

**Beim Öffnen einer Datei** wird der Text zu einem gewöhnlichen JavaScript-Wert geparst und als DOM-Baum gerendert — kein virtuelles DOM, kein Framework. Davor laufen zwei Schutzmechanismen: ein Render-Budget (sehr große Dateien öffnen im Quelltext-Modus mit einem Banner *Baum trotzdem laden*) und eine Prüfung auf verlustbehaftete Zahlen (eine Datei mit Ganzzahlen jenseits von 2^53 öffnet schreibgeschützt, damit eine Änderung keine 64-Bit-IDs stillschweigend beschädigen kann).

**Beim Bearbeiten** ist jede strukturelle Operation — Wert ändern, hinzufügen, löschen, umbenennen, Typ wechseln, umsortieren — eine pure, unveränderliche Funktion auf dem geparsten Wert. Welchen Weg das Ergebnis zurück auf die Platte nimmt, hängt vom Dateityp ab:

- **`.json`** — der geänderte Wert wird mit deiner Einrückungs-Einstellung neu serialisiert. Sauber und vollständig, schreibt aber das ganze Dokument neu (siehe die Einschränkung zur Schlüsselreihenfolge weiter unten).
- **`.jsonc`** — neu zu serialisieren würde deine Kommentare wegwerfen, also wird nichts neu serialisiert. Die Änderung wird über [`jsonc-parser`](https://github.com/microsoft/node-jsonc-parser) in eine **gezielte Textänderung am Quelltext** übersetzt und lässt jedes Byte in Ruhe, das du nicht angefasst hast. Kommentare und Formatierung überleben; Öffnen und Speichern ohne Änderung ist byte-identisch.

**Rückgängig.** Beide Modi legen den *Text* vor der Änderung auf einen gemeinsamen, 100 Schritte tiefen Stapel. Rückgängig funktioniert dadurch über einen Moduswechsel hinweg: im Baum bearbeiten, in den Quelltext wechseln, und `Cmd/Strg+Z` geht weiterhin durch das zurück, was du getan hast.

**Die Schema-Validierung** (standardmäßig aus) sucht eine `data.schema.json` neben `data.json` und prüft mit dem eval-freien `@cfworker/json-schema` — einem baum-durchlaufenden Validierer ohne `new Function` und ohne `eval`. Sie ist zuschaltbar, weil das automatische Laden einer Schema-Datei aus einem geteilten Vault eine Vertrauensentscheidung ist und ein bösartiger regulärer Ausdruck darin die Oberfläche lahmlegen kann; Muster- und Größenprüfungen decken den Rest ab.

---

## Bekannte Konflikte / Kompatibilität

Das Plugin registriert sich als Editor für die Dateiendung `.json`. Obsidian erlaubt pro Endung nur **ein** Plugin, deshalb kommt es zum Konflikt, wenn parallel ein weiteres Plugin `.json` beansprucht. Bekannte Beispiele: **JSON Viewer** (reiner Betrachter), **JSON Collapsible** und **Data Files Editor**.

**Was im Konfliktfall passiert (seit 1.5.0):** Das Plugin, das als zweites lädt, kann die Endung nicht beanspruchen. Statt abzustürzen fängt JSON Editor den Fehler ab und zeigt einen Hinweis: *„JSON-Editor: Ein anderes Plugin bearbeitet bereits .json — Dateiansicht deaktiviert, Codeblock-Darstellung bleibt aktiv.“* Die eigene `.json`-**Dateiansicht ist dann deaktiviert**, alles andere arbeitet weiter: Einstellungen, die Befehle für Umschalten/Rückgängig/Wiederholen/Suchen und das **Rendern von** `` ```json ``**-Codeblöcken in Markdown-Notizen**.

**Um JSON Editor als `.json`-Editor zu nutzen:** das andere `.json`-Plugin deaktivieren und Obsidian neu laden. Die Ladereihenfolge ist nicht steuerbar, deshalb sind zwei gleichzeitig aktive `.json`-Editoren bewusst nicht unterstützt.

**Grenze der Baum-Bearbeitung — Reihenfolge von Objekt-Schlüsseln:** Eine Änderung im Baum serialisiert das ganze Dokument neu, und JavaScript sortiert ganzzahlartige Objekt-Schlüssel um (z. B. `"10"` vor `"2"`). Ein Objekt, dessen Schlüssel numerische Zeichenketten sind, kann beim Speichern also umsortiert werden. Dateien mit **großen Ganzzahlen** (> 2^53) sind bereits geschützt — sie öffnen schreibgeschützt. Wenn bei numerischen *Schlüsseln* die Reihenfolge zählt, nutze den Quelltext-Modus.

---

## Entwicklung

```bash
npm install                                # bei Bedarf --legacy-peer-deps; .npmrc regelt das
npm test                                   # Tests der Hülle (Verdrahtung, Stylesheet, Smoke-Doku)
npm run styles                             # styles.css nach dem Neu-Vendoring erzeugen
npm run dev                                # esbuild im Watch-Modus
npm run build                              # Produktions-Build (tsc-Prüfung + esbuild)
npm run lint                               # eslint inkl. eslint-plugin-obsidianmd (Spiegel des Store-Scanners)
npm run lint:biome                         # Biome (Format + allgemeines Lint)
npm run gate                               # Typprüfung + Tests + beide Linter + Build
npx vitest                                 # Watch-Modus
```

Die Codebasis folgt striktem TDD — jede Änderung an der App wird zuerst durch einen fehlschlagenden Test abgesichert, in obsidian-kit. Der Arbeitsablauf steht in [`CONTRIBUTING.md`](https://github.com/johannes-kaindl/json-editor/blob/main/CONTRIBUTING.md).

---

## Projektaufbau

Der Aufbau des Projekts (Verzeichnisbaum, die drei tsconfigs) ist in der englischen [`README.md`](https://github.com/johannes-kaindl/json-editor/blob/main/README.md#project-layout) beschrieben und dort gepflegt.

---

## Dokumentation

Die Anleitungen sind auf Englisch.

- [Dokumentations-Index](https://github.com/johannes-kaindl/json-editor/blob/main/docs/README.md) — die Anleitungen, nach Diátaxis gegliedert.
- [Getting started](https://github.com/johannes-kaindl/json-editor/blob/main/docs/getting-started.md) — von der Installation bis zur ersten bearbeiteten Datei.
- [Troubleshooting](https://github.com/johannes-kaindl/json-editor/blob/main/docs/troubleshooting.md) — die genaue Meldung, ihre Ursache und was zu tun ist.
- [`CHANGELOG.md`](https://github.com/johannes-kaindl/json-editor/blob/main/CHANGELOG.md) — Release-Notizen (Keep-A-Changelog-Format).
- [`CONTRIBUTING.md`](https://github.com/johannes-kaindl/json-editor/blob/main/CONTRIBUTING.md) — Fehlerberichte, Pull Requests, Commit-Konventionen, TDD-Ablauf.
- [`SECURITY.md`](https://github.com/johannes-kaindl/json-editor/blob/main/SECURITY.md) — wie man ein Sicherheitsproblem meldet.

---

## Hosting

Das Projekt liegt gespiegelt auf zwei Forges:

| Remote | URL | Rolle |
|---|---|---|
| Forgejo | <https://git.jkaindl.de/jkaindl/json-editor> | **Primär** — Entwicklung |
| GitHub | <https://github.com/johannes-kaindl/json-editor> | Releases für das Community-Verzeichnis, Issues und Pull Requests, Spiegel des veröffentlichten Stands |

Fehler und Fragen bitte auf [GitHub](https://github.com/johannes-kaindl/json-editor/issues) melden. Veröffentlicht wird aus dem Forgejo-Repository auf beide.

---

## Mitwirken

Fehlerberichte und Pull Requests sind auf [GitHub](https://github.com/johannes-kaindl/json-editor/issues) willkommen. Bei größeren Änderungen bitte zuerst ein Issue eröffnen, um das Vorgehen abzustimmen. Der vollständige Ablauf — Commit-Konventionen, Branch-Benennung, TDD-Anforderungen und Review-Hinweise — steht in [`CONTRIBUTING.md`](https://github.com/johannes-kaindl/json-editor/blob/main/CONTRIBUTING.md).

---

## Projektstatus

Aktiv gepflegt von einem einzelnen Maintainer ([@jkaindl](https://git.jkaindl.de/jkaindl) / [@johannes-kaindl](https://github.com/johannes-kaindl)). Für den Eigenbedarf gebaut, veröffentlicht, weil es anderen nützen könnte.

**Seit dem 12. Juli 2026 im Community-Plugin-Verzeichnis** (im September 2026 war der Eintrag unterbrochen, er ist wieder da), mit bestandener automatischer Prüfung. Wie das Verzeichnis bei jedem solchen Eintrag vermerkt, ist das die automatische Prüfung — eine manuelle Durchsicht durch Obsidian-Mitarbeiter hat nicht stattgefunden.

**Ausgeliefert** (siehe [`CHANGELOG.md`](https://github.com/johannes-kaindl/json-editor/blob/main/CHANGELOG.md)): strukturelles Bearbeiten im Baum samt Rückgängig/Wiederholen (1.0.0), Umsortieren per Drag-and-Drop und Typwechsel (1.1.0), modusübergreifendes Rückgängig (1.2.0), JSON-Schema-Validierung (1.3.0, zuschaltbar seit 1.5.0), Härtung von Datenintegrität und Absturzverhalten (1.5.0), Richtlinien-Angleichung, Großdatei-Schutz und Quelltext-Suche (1.6.0), Vorbereitung der Einreichung samt Umbenennung auf `json-editor` (1.7.0), Bedienmodell für Mobilgeräte (1.8.0), Korrektheit in abgedockten Fenstern (1.8.1–1.8.2), eval-freie Schema-Validierung mit rund 52 % kleinerem Bundle (1.9.0), `.jsonc`-Unterstützung mit kommentar-erhaltendem Bearbeiten (1.10.0–1.10.1), Feinschliff am Baum-Rendering (1.10.2), Storefront-Beschreibung (1.10.3), Navigation und Komfort im Baum — alles zu-/aufklappen, gemerkter Klappzustand, Sprung von Treffer zu Treffer, Pfadsprung, gekürzte lange Werte (1.11.0), Store-Review-Hygiene: null Reviewer-Warnungen, deklarative Einstellungen (1.11.1).

**Fahrplan (grob, 2.x-Idee):** Schema-gestützte Autovervollständigung mit Vorschlägen für Schlüssel und Enum-Werte, wenn ein Schema geladen ist.

---

## Lizenz

- **Open Source (Standard):** GNU Affero General Public License v3.0 oder später (AGPL-3.0-or-later) — siehe [LICENSE](https://github.com/johannes-kaindl/json-editor/blob/main/LICENSE). Das gilt standardmäßig für alle.
- **Kommerzielle Lizenz (auf Anfrage):** Wenn das Copyleft der AGPL nicht zu deinem Anwendungsfall passt — etwa bei einem **proprietären Produkt oder einem Apple-App-Store-Build** (die App-Store-Bedingungen sind mit der AGPL unvereinbar) — gibt es eine separate kommerzielle Lizenz. Siehe [`LICENSING.md`](https://github.com/johannes-kaindl/json-editor/blob/main/LICENSING.md).
- **Mitwirken:** Externe Beiträge werden unter dem [Contributor License Agreement](https://github.com/johannes-kaindl/json-editor/blob/main/CLA.md) angenommen, das das Dual-Lizenz-Modell möglich hält.
- **Dokumentation/Texte:** Creative Commons Namensnennung – Weitergabe unter gleichen Bedingungen 4.0 (CC BY-SA 4.0) — siehe [`LICENSE-DOCS`](https://github.com/johannes-kaindl/json-editor/blob/main/LICENSE-DOCS).

**Lizenzen der Abhängigkeiten (in `main.js` eingebunden):** Dieses Plugin bindet [@cfworker/json-schema](https://github.com/cfworker/cfworker) (MIT) für die JSON-Schema-Validierung und [jsonc-parser](https://github.com/microsoft/node-jsonc-parser) (MIT) für das kommentar-erhaltende `.jsonc`-Bearbeiten statisch ein, dazu die JSON-Grammatik des Quelltext-Modus [@codemirror/lang-json](https://github.com/codemirror/lang-json) (MIT) und [@lezer/json](https://github.com/lezer-parser/json) (MIT). Alle sind AGPL-3.0-kompatibel. Vollständige Lizenztexte und Copyright-Vermerke stehen in [`THIRD-PARTY-NOTICES.md`](https://github.com/johannes-kaindl/json-editor/blob/main/THIRD-PARTY-NOTICES.md). Die übrigen `@codemirror/*`- und `@lezer/{common,highlight,lr}`-Pakete sowie die Obsidian-Plugin-API sind **nicht eingebunden** — sie stellt Obsidian zur Laufzeit bereit (in `esbuild.config.mjs` als `external` markiert).

---

Copyright © 2026 Johannes Kaindl. Code: AGPL-3.0-or-later · Dokumentation: CC BY-SA 4.0.
