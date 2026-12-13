# CLAUDE.md – Bildfilter-Labor (Informatik Klasse 10)

## Projektziel

Eine **Web-Anwendung auf einem PHP-Webserver**, in der Schüler*innen der Klasse 10 in Python eigene Bildfilter schreiben und an beliebigen Bildern ausprobieren. Python läuft per **Pyodide im Browser**. Der Server liefert nur statische Dateien aus und **speichert den Code der Schüler*innen anonym**. Die Lehrkraft kann die Eingaben einsehen.

Zielgruppe: Schüler*innen mit Python-Grundkenntnissen (Schleifen, Funktionen, Listen). Alle für Schüler*innen sichtbaren Texte, Bezeichner der Python-API und Fehlerhinweise sind **auf Deutsch**.

## Anforderungen (verbindlich)

1. Schüler*innen schreiben Python in einem Editor mit **Syntax-Highlighting**.
2. Es gibt die Klassen **`Bild`** und **`Pixel`**, mit denen sie arbeiten.
3. Ein einfacher **Weichzeichner** ist als Beispielfunktion vorgegeben.
4. Weitere Filter werden einfach als **Funktion mit einem Parameter `bild`** ergänzt und erscheinen automatisch als Button.
5. Beliebige Bilder lassen sich über die Oberfläche laden (Dateidialog und Drag & Drop). Filter werden darauf ausgeführt, das Ergebnis kann als PNG gespeichert werden.
6. Die Eingaben der Schüler*innen werden **anonym auf dem Server gespeichert**, sind für die **Lehrkraft einsehbar** und für Schüler*innen **wiederherstellbar**.
7. Bilder verlassen den Browser nie. Hochgeladen wird **nur der Code**.

## Technik-Stack

| Baustein | Technik | Hinweise |
|---|---|---|
| Editor | **CodeMirror 6** (`@codemirror/lang-python`, `basicSetup`) | Zeilennummern, Auto-Einrückung mit 4 Leerzeichen, Fehlerzeile hervorheben |
| Python | **Pyodide** (aktuelle stabile Version) | läuft in einem **Web Worker** |
| Bild | `<canvas>` + `ImageData` | zwei Canvas: Original / Ergebnis |
| Frontend-Build | **Vite** | `npm run build` erzeugt `dist/` mit statischen Dateien |
| Backend | **PHP ≥ 8.1** mit **PDO/SQLite** | kein Framework, keine Composer-Abhängigkeiten nötig |
| Sprache Frontend | Vanilla JS (ES-Module), kein Framework | |

- Pyodide wird **selbst gehostet** (npm-Paket `pyodide`, Dateien beim Build nach `dist/pyodide/` kopieren), damit es kein CDN und keine externen Requests gibt. Das ist datenschutzfreundlich für den Schulbetrieb.
- Nur die Kernpakete von Pyodide werden gebraucht, also **kein numpy und kein Pillow**.
- Der Server muss `.wasm` mit dem MIME-Typ `application/wasm` ausliefern. In der `.htaccess` mit `AddType application/wasm .wasm` absichern.
- Lange Cache-Zeiten für `pyodide/` setzen (ca. 10 MB, die Dateien sind versioniert).

## Dateistruktur

```
bildlabor/
├─ CLAUDE.md
├─ README.md               # Installation für Lehrkräfte
├─ package.json
├─ vite.config.js          # base: './', Pyodide nach dist/pyodide kopieren, public/ (PHP) mitkopieren
├─ index.html
├─ src/
│  ├─ main.js              # UI-Logik, Bild laden/speichern, Filter-Buttons
│  ├─ editor.js            # CodeMirror-Setup
│  ├─ worker.js            # Pyodide laden, Code ausführen, Filter anwenden
│  ├─ speicher.js          # Server-API + localStorage-Fallback, Export/Import .py
│  ├─ fehler.js            # Traceback kürzen + deutsche Hinweise
│  └─ style.css
├─ python/
│  ├─ bildlib.py           # Klassen Bild und Pixel
│  └─ vorlage.py           # Startcode für Schüler*innen
├─ public/                 # wird unverändert nach dist/ kopiert
│  ├─ .htaccess            # MIME wasm, Caching, Zugriffsschutz data/ und config
│  ├─ api/
│  │  ├─ db.php            # PDO-Verbindung, Schema-Anlage, Hilfsfunktionen
│  │  ├─ neu.php
│  │  ├─ speichern.php
│  │  └─ versionen.php
│  ├─ lehrer/
│  │  ├─ index.php         # Login + Übersicht
│  │  ├─ ansicht.php       # Code eines Codeworts mit Verlauf
│  │  └─ export.php        # ZIP/CSV-Export
│  ├─ config.example.php   # Lehrkraft-Passwort-Hash, Kurse, Limits
│  └─ data/                # SQLite-Datei, per .htaccess gesperrt
└─ tests/
   ├─ test_bildlib.py      # pytest, läuft mit normalem CPython
   └─ api_test.php         # einfacher Test der Endpunkte (CLI)
```

**Deployment:** Den Inhalt von `dist/` auf den Webserver kopieren, `config.example.php` zu `config.php` kopieren und anpassen, `data/` für PHP beschreibbar machen. Wenn möglich, `data/` und `config.php` **außerhalb des Webroots** ablegen (Pfad in `db.php` konfigurierbar). Zusätzlich sperrt `.htaccess` sie. Für nginx ein entsprechendes Snippet in der README angeben.

Für die Entwicklung: `npm run dev` für das Frontend und `php -S localhost:8080 -t public` für die API. Vite proxied `/api` und `/lehrer` auf Port 8080.

## Oberfläche (Schüler*innen)

```
┌──────────────────────────────┬───────────────────────────────┐
│  Editor (CodeMirror)         │  [Bild laden] [Max. Größe ▾]  │
│                              │  ┌──────────┐  ┌──────────┐   │
│                              │  │ Original │  │ Ergebnis │   │
│                              │  └──────────┘  └──────────┘   │
│                              │  Filter: [invertieren]        │
│                              │          [weichzeichnen] ...  │
│                              │  [↶ Zurück] [⟲ Original]      │
│                              │  [Als PNG speichern]          │
├──────────────────────────────┴───────────────────────────────┤
│ Konsole: print-Ausgaben, Fehler, Laufzeit   [■ Abbrechen]    │
│ Kurs: 10b · Codewort: TIGER-BLAU-42  ✓ gespeichert 13:21     │
│ [Versionen ▾] [Anderes Codewort] [Export .py] [Import .py]   │
└──────────────────────────────────────────────────────────────┘
```

- **Erster Aufruf:** Ein Dialog fragt nach dem **Kurscode** (von der Lehrkraft genannt, z. B. `10b`, oder per URL `?kurs=10b` vorausgefüllt) und bietet zwei Wege an: „Neu starten“ (der Server erzeugt ein Codewort) oder „Ich habe schon ein Codewort“. Kurs und Codewort werden im `localStorage` gemerkt.
- Das Codewort ist immer **gut sichtbar**, mit dem Hinweis „Notiere dir dein Codewort – damit bekommst du deinen Code an jedem Rechner zurück.“
- **Bild laden:** Dateidialog (`accept="image/*"`) und Drag & Drop. Das Bild wird so skaliert, dass die längere Kante höchstens der gewählten **Maximalgröße** entspricht (200 / 300 / **400** / 600 / 800 px, Standard 400). Der Hinweis „Größere Bilder = längere Laufzeit“ steht daneben.
- Ohne geladenes Bild wird ein mitgeliefertes **Beispielbild** angezeigt (selbst erzeugt, z. B. ein Farbverlauf mit Formen, keine fremden Fotos).
- **Filter-Buttons** werden nach Code-Änderungen neu ermittelt (Debounce ca. 800 ms, nur bei fehlerfrei parsbarem Code). Der Docstring dient als Tooltip.
- **Filter verketten:** Jeder Klick wendet den Filter auf das aktuelle *Ergebnis* an. Undo-Stapel mit höchstens 20 Schritten. „Original“ setzt das Ergebnis zurück.
- **Als PNG speichern:** `canvas.toBlob` + Download, Dateiname `<filtername>_<datum>.png`.
- Während ein Filter läuft: Buttons gesperrt, Laufanzeige. **Abbrechen** beendet den Worker und startet ihn neu.
- Die Konsole zeigt `print`-Ausgaben, Fehler und „Filter ‚weichzeichnen‘ dauerte 1,4 s“.
- Speicherstatus: „✓ gespeichert 13:21“ / „● ungespeichert“ / „⚠ offline – lokal gesichert“.
- Layout ab 1280 px Breite nebeneinander, darunter gestapelt. Hoher Kontrast, gut lesbar am Beamer (Editor-Schrift mindestens 15 px).

## Python-API (`python/bildlib.py`)

Interne Datenhaltung: ein flacher `bytearray` im RGBA-Format direkt aus `ImageData`. `Pixel` ist eine **leichte Sicht** auf eine Position und kopiert keine Daten. Beim Schreiben werden Werte auf `0–255` **begrenzt** und zu `int` gerundet. Floats sind also erlaubt.

```python
class Pixel:
    x: int            # nur lesen
    y: int            # nur lesen
    rot: int          # lesen/schreiben
    gruen: int        # lesen/schreiben
    blau: int         # lesen/schreiben
    farbe: tuple      # (r, g, b) lesen/schreiben
    def __repr__(self): ...   # "Pixel(x=3, y=5, rot=120, gruen=80, blau=40)"

class Bild:
    breite: int
    hoehe: int
    def pixel(self, x, y) -> Pixel        # IndexError mit deutscher Meldung bei ungültigen Koordinaten
    def alle_pixel(self)                  # Generator, zeilenweise
    def kopie(self) -> "Bild"             # unabhängige Kopie
    def im_bild(self, x, y) -> bool
    @staticmethod
    def neu(breite, hoehe, farbe=(0, 0, 0)) -> "Bild"
    def __repr__(self): ...               # "Bild(400 x 300)"
```

- Der Alphakanal wird nicht offengelegt und bleibt immer 255.
- Ein Filter **verändert das übergebene Bild direkt**. Gibt er stattdessen ein neues `Bild` zurück, wird dieses als Ergebnis übernommen (für Drehen um 90°, Zuschneiden usw.).
- Die Bezeichner bleiben bewusst ohne Umlaute (`gruen`, `hoehe`).
- Auf Performance achten: `__slots__` verwenden, direkter Indexzugriff `4*(y*breite+x)`, keine unnötigen Objekte. Richtwert: Der 3×3-Weichzeichner soll bei 400×300 px in Chrome unter ca. 3 s bleiben.
- `bildlib` wird im Worker per `pyodide.FS.writeFile` als Modul abgelegt. Den Schülercode in einem Namespace ausführen, in dem `Bild` und `Pixel` bereits vorhanden sind, **ohne Zeilen voranzustellen**, damit die Zeilennummern in Fehlermeldungen stimmen.

## Filter-Erkennung

Ein Filter ist jede Funktion auf oberster Ebene, die

- genau einen Parameter namens **`bild`** hat und
- nicht mit `_` beginnt.

Ermittlung im Worker per `ast`, ohne den Code auszuführen. Hilfsfunktionen mit anderen Parametern erscheinen nicht als Button, können aber aufgerufen werden.

## Worker-Protokoll (`src/worker.js`)

| Richtung | typ | Inhalt |
|---|---|---|
| main → worker | `init` | – (Pyodide + bildlib laden) |
| worker → main | `bereit` | – |
| main → worker | `analysieren` | `code` → antwortet mit `filter` (Liste `{name, doc}`) oder `syntaxfehler` |
| main → worker | `ausfuehren` | `code`, `filtername`, `breite`, `hoehe`, `pixel` (ArrayBuffer, **transferiert**) |
| worker → main | `ausgabe` | `text` (stdout/stderr, gepuffert) |
| worker → main | `ergebnis` | `breite`, `hoehe`, `pixel` (transferiert), `dauer_ms` |
| worker → main | `fehler` | `meldung`, `zeile`, `hinweis` |

- Bei jedem `ausfuehren` wird der Code in einem **frischen Namespace** neu ausgeführt.
- **Abbruch:** Bevorzugt `pyodide.setInterruptBuffer` mit `SharedArrayBuffer`. Dafür muss der Server `Cross-Origin-Opener-Policy: same-origin` und `Cross-Origin-Embedder-Policy: require-corp` senden (in `.htaccess` setzen, sie stören nicht, da alles selbst gehostet ist). Fehlt `crossOriginIsolated`, dient `worker.terminate()` mit anschließendem Neustart als Fallback.
- Nach 30 s Laufzeit den Hinweis „Läuft noch … Abbrechen?“ anzeigen, nicht automatisch abbrechen.

## Fehlerbehandlung (`src/fehler.js`)

- Den Traceback auf die Zeilen des **Schülercodes** kürzen (Interna von Pyodide und `bildlib` ausblenden, außer der letzten Meldung aus `bildlib`).
- Die betroffene Zeile im Editor rot markieren.
- Deutsche Zusatzhinweise:

| Fehler | Hinweis |
|---|---|
| `IndentationError` | „Prüfe die Einrückung: Alles innerhalb einer Funktion/Schleife muss gleich weit eingerückt sein (4 Leerzeichen).“ |
| `NameError` | „Der Name ‚…‘ ist unbekannt. Tippfehler? Variable vorher festgelegt?“ |
| `IndexError` aus `pixel()` | „Die Koordinate liegt außerhalb des Bildes. Tipp: `bild.im_bild(x, y)` prüft das vorher.“ |
| `AttributeError` bei Pixel | „Pixel haben die Eigenschaften rot, gruen, blau, farbe, x, y.“ |
| `TypeError` mit `range` | „range() braucht ganze Zahlen – nutze `//` statt `/`.“ |
| `SyntaxError` | „Python versteht diese Zeile nicht. Häufig: fehlender Doppelpunkt nach `for`/`if`/`def` oder fehlende Klammer.“ |

## Speicherung

### Anonymität und Datenschutz

- Es werden **keine Namen, Logins, E-Mails oder IP-Adressen** gespeichert und keine Server-Logs der API ausgewertet. Die README weist darauf hin, IP-Logging im Webserver für `/api` nach Möglichkeit zu deaktivieren.
- Schüler*innen werden nur über ein **zufälliges Codewort** identifiziert (Format `WORT-WORT-ZAHL`, z. B. `TIGER-BLAU-42`; Wortlisten mit ca. 100 kindgerechten deutschen Wörtern ohne Umlaute, Zahl 10–99). Das Codewort wird mit `random_int` erzeugt und pro Kurs auf Eindeutigkeit geprüft.
- Eine Zuordnung Codewort ↔ Person ist **nicht Teil des Systems**. Wer sie braucht, führt sie auf Papier.
- Gespeichert werden nur der Kurscode, das Codewort, der Code-Text, der Anlass und der Zeitstempel. **Bilder werden nie hochgeladen.**
- Die Lehrkraft kann Kurse mit allen Daten löschen (z. B. am Schuljahresende).

### Datenbank (SQLite, `data/bildlabor.sqlite`)

```sql
CREATE TABLE IF NOT EXISTS teilnehmende (
  kurs       TEXT NOT NULL,
  codewort   TEXT NOT NULL,
  erstellt   TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (kurs, codewort)
);

CREATE TABLE IF NOT EXISTS versionen (
  id         INTEGER PRIMARY KEY,
  kurs       TEXT NOT NULL,
  codewort   TEXT NOT NULL,
  code       TEXT NOT NULL,
  hash       TEXT NOT NULL,                 -- sha1(code), um Duplikate zu vermeiden
  anlass     TEXT NOT NULL,                 -- 'auto' | 'filter' | 'manuell' | 'wiederhergestellt'
  filter     TEXT,                          -- Name des ausgeführten Filters, falls anlass='filter'
  erstellt   TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (kurs, codewort) REFERENCES teilnehmende(kurs, codewort)
);
CREATE INDEX IF NOT EXISTS idx_versionen ON versionen(kurs, codewort, erstellt);
```

- `PRAGMA journal_mode=WAL` und `busy_timeout` von 3000 ms setzen, weil ein ganzer Kurs gleichzeitig speichert.
- Das Schema legt `db.php` beim ersten Zugriff selbst an. Es gibt kein separates Setup-Skript.

### API (JSON, alle Endpunkte unter `api/`)

| Endpunkt | Methode | Eingabe | Ausgabe |
|---|---|---|---|
| `neu.php` | POST | `kurs` | `{codewort}` |
| `speichern.php` | POST | `kurs`, `codewort`, `code`, `anlass`, `filter?` | `{ok, id, erstellt}` oder `{ok, unveraendert: true}` |
| `versionen.php` | GET | `kurs`, `codewort` | Liste `{id, anlass, filter, erstellt, zeilen}` (ohne Code) |
| `versionen.php` | GET | `kurs`, `codewort`, `id` | `{code, erstellt}` |

Regeln:
- Den `kurs` gegen die Liste in `config.php` prüfen. Unbekannte Kurse werden abgelehnt (HTTP 403, deutsche Meldung). Das schützt gegen Spam.
- Codewort-Format per Regex prüfen und normalisieren (Großschreibung, Leerzeichen entfernen).
- `code` höchstens 50 KB (konfigurierbar).
- Nicht speichern, wenn der `hash` der letzten Version gleich ist.
- **Ausdünnen:** Pro Codewort höchstens 200 Versionen behalten. Ältere `auto`-Versionen zuerst löschen, `manuell`-Versionen bleiben erhalten.
- Einfaches Rate-Limit pro Codewort (z. B. höchstens 1 Speicherung pro 5 s, Überzählige werden ignoriert und mit `{ok, gedrosselt: true}` beantwortet).
- Immer Prepared Statements verwenden, JSON mit `Content-Type: application/json; charset=utf-8` ausliefern, Fehler als `{ok:false, fehler:"..."}` mit passendem HTTP-Status zurückgeben.
- Kein CORS nötig, weil alles same-origin läuft.

### Frontend (`src/speicher.js`)

- **Autosave**: 5 s nach der letzten Tippaktion (`anlass='auto'`) und vor jeder Filterausführung (`anlass='filter'`, mit Filtername).
- Button **„Version sichern“** (`anlass='manuell'`), optional mit kurzer Notiz. Dafür ggf. eine Spalte `notiz` ergänzen.
- **Versionen-Dropdown:** Liste vom Server mit Zeitpunkt, Anlass und Filtername. Beim Auswählen erscheint eine Vorschau und eine Rückfrage, dann wird die Version geladen und als `wiederhergestellt` neu gespeichert.
- **Beim Laden der Seite** mit bekanntem Codewort den neuesten Server-Stand holen. Ist der lokale Stand neuer (Zeitstempel im `localStorage`), den lokalen Stand behalten und speichern.
- **Offline-Fallback:** Schlägt der Request fehl, landet der Code im `localStorage` und wird beim nächsten erfolgreichen Request nachgeschoben. Der Status wird angezeigt.
- **„Anderes Codewort“:** Abmelden und Eingabe eines anderen Codeworts, z. B. bei Rechnerwechsel oder Partnerarbeit.
- Export/Import als `.py`-Datei bleibt zusätzlich erhalten.
- Keine `alert()`/`confirm()`/`prompt()`, sondern eigene Dialoge.

## Lehrkraft-Bereich (`lehrer/`)

- **Login** mit einem Passwort aus `config.php` (`password_hash`/`password_verify`), Session-Cookie mit `HttpOnly`, `SameSite=Strict` und `Secure` bei HTTPS. Brute-Force-Bremse: nach 5 Fehlversuchen 60 s sperren (in SQLite speichern).
- **CSRF-Token** für alle POST-Aktionen.
- **Übersicht pro Kurs:** Tabelle aller Codewörter mit Anzahl der Versionen, letzter Aktivität, Anzahl der definierten Filter (per Regex `^def \w+\(bild\)` ausgewertet) und Namen der Filter. Sortierbar, Auto-Refresh alle 30 s optional (für den Live-Überblick im Unterricht).
- **Ansicht eines Codeworts:** neuester Code mit Syntax-Highlighting (CodeMirror schreibgeschützt oder highlight.js) und Versionsliste mit **Diff** zur vorherigen Version (einfacher zeilenbasierter Diff in JS).
- Button **„Im Labor öffnen“**: öffnet die Schüleroberfläche mit diesem Code im Lesemodus bzw. als lokale Kopie, die nicht unter dem Codewort gespeichert wird. So kann die Lehrkraft den Code am Beamer vorführen.
- **Export:** ZIP mit einer `.py`-Datei pro Codewort (jeweils neueste Version) sowie CSV mit allen Versionen.
- **Verwaltung:** Kurse werden in `config.php` angelegt. Im Lehrkraft-Bereich lassen sich einzelne Codewörter oder ganze Kurse löschen (mit Bestätigung).
- Ausgaben immer mit `htmlspecialchars` escapen, denn Schülercode ist nicht vertrauenswürdig.

### `config.example.php`

```php
<?php
return [
    'lehrer_passwort_hash' => '',          // mit: php -r "echo password_hash('geheim', PASSWORD_DEFAULT);"
    'kurse'                => ['10a', '10b'],
    'db_pfad'              => __DIR__ . '/data/bildlabor.sqlite',
    'max_code_bytes'       => 50000,
    'max_versionen'        => 200,
];
```

## Startcode (`python/vorlage.py`)

Der Startcode enthält, gut kommentiert und auf Deutsch:

1. Kurze Kommentarzeilen zur Bedienung („Jede Funktion mit dem Parameter `bild` wird zu einem Filter-Button.“) und zu den Pixel-Eigenschaften.
2. `invertieren(bild)` mit einer Schleife über `alle_pixel()`.
3. `aufhellen(bild)` (+60 je Kanal, zeigt das Clamping) und `graustufen(bild)` (Mittelwert). Ihr Docstring ist `"""???"""`: Die Schüler*innen sollen selbst beschreiben, was der Filter tut.
4. Unter der Überschrift `# ---------- Zusatz für Schnelle ----------` der `weichzeichnen(bild)`:

```python
def weichzeichnen(bild):
    """3x3-Mittelwertfilter: Jeder Pixel wird zum Durchschnitt seiner Nachbarn."""
    vorlage = bild.kopie()          # aus der Kopie lesen, ins Original schreiben
    for y in range(bild.hoehe):
        for x in range(bild.breite):
            summe_r = summe_g = summe_b = anzahl = 0
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    if vorlage.im_bild(x + dx, y + dy):
                        n = vorlage.pixel(x + dx, y + dy)
                        summe_r += n.rot
                        summe_g += n.gruen
                        summe_b += n.blau
                        anzahl += 1
            p = bild.pixel(x, y)
            p.farbe = (summe_r // anzahl, summe_g // anzahl, summe_b // anzahl)
```

5. Eine auskommentierte Vorlage für einen eigenen Filter.

Keine weiteren Lösungen in die Vorlage aufnehmen (gewichtete Graustufen, Schwellwert, Spiegeln usw. bleiben Aufgaben).

## Tests

- `tests/test_bildlib.py` (pytest, CPython):
  - Pixel lesen/schreiben, Clamping (−5 → 0, 300 → 255, 12.7 → 13)
  - `kopie()` ist unabhängig
  - `im_bild()` an den Rändern, `IndexError` mit deutscher Meldung
  - Filter, die ein neues `Bild` zurückgeben
  - `invertieren` zweimal angewendet ergibt das Original
  - `weichzeichnen` auf einfarbigem Bild ändert nichts
  - Benchmark für den Weichzeichner (informativ)
- Die Filter-Erkennung per `ast` separat testen.
- `tests/api_test.php`: gegen `php -S` laufen lassen. Geprüft werden Codewort-Erzeugung, Speichern, Duplikat-Erkennung, Größenlimit, unbekannter Kurs, Versionsabruf, Ausdünnen und SQL-Injection-Versuche im Codewort.
- Manuell im Browser prüfen: Bild laden (PNG, JPG, transparentes PNG), Filter verketten, Undo, Abbrechen bei Endlosschleife, Neuladen (Code bleibt erhalten), Codewort an einem zweiten Browser eingeben (Code ist wieder da), Offline-Simulation in den DevTools, Lehrkraft-Login, Diff, Export, 25 gleichzeitige Clients (kurzes Skript).

## Befehle

```bash
npm install
npm run dev                         # Frontend mit Proxy auf :8080
php -S localhost:8080 -t public     # API + Lehrkraft-Bereich in der Entwicklung
npm run build                       # erzeugt dist/ (Frontend + Pyodide + PHP)
python -m pytest tests/
php tests/api_test.php
```

## Konventionen

- JS: ES-Module, `const`/`let`, kleine Funktionen, keine globalen Variablen außer im Einstiegspunkt.
- PHP: `declare(strict_types=1);`, keine Frameworks, gemeinsame Funktionen in `api/db.php`, keine Ausgabe vor Headern.
- Kommentare im Code auf Deutsch.
- Keine externen Requests zur Laufzeit (kein CDN, keine Webfonts von Drittanbietern, kein Tracking).
- README.md für Lehrkräfte: Hosting-Voraussetzungen (PHP 8.1+, `pdo_sqlite`, Apache mit `.htaccess` oder nginx-Snippet, HTTPS empfohlen), Deployment, Passwort setzen, Kurse anlegen, Datenschutzhinweise, Löschen am Schuljahresende, bekannte Grenzen (Bildgröße/Laufzeit).

## Didaktischer Kontext (für sinnvolle Entscheidungen)

Mögliche Aufgabenfolge im Unterricht, die die API gut unterstützen soll: Invertieren → Graustufen (Mittelwert vs. gewichtet 0,299/0,587/0,114) → Schwarz-Weiß mit Schwellwert → Spiegeln → Sepia → größerer Weichzeichner (5×5) → Kantenerkennung (Sobel) → Verpixeln → Drehen um 90° (neues Bild) → Transfer Steganographie (niederwertigstes Bit sichtbar machen).

Typische Fehler, die bewusst **nicht** von der API verhindert werden sollen, weil sie lehrreich sind:
- Lesen und Schreiben im selben Bild beim Weichzeichner (Verschmieren ohne `kopie()`)
- lange Laufzeiten bei großen Bildern
- Randbehandlung bei Nachbarschaftsfiltern
