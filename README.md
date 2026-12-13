# Bildfilter-Labor

Eine Web-Anwendung für den Informatikunterricht (Klasse 10). Die Schüler\*innen schreiben in Python eigene Bildfilter und probieren sie an beliebigen Bildern aus. Python läuft vollständig **im Browser**. Der Server liefert nur Dateien aus und speichert den Code der Schüler\*innen **anonym** unter einem Codewort.

- Jede Funktion mit dem Parameter `bild` wird automatisch zu einem Filter-Button.
- Die Bilder verlassen den Rechner nie. Hochgeladen wird nur der Python-Code.
- Die Lehrkraft sieht im Lehrkraft-Bereich den Code aller Codewörter mit Verlauf und Änderungen.

---

## 1. Voraussetzungen

| | |
|---|---|
| Webserver | **Apache** mit `.htaccess` (`AllowOverride All`) **oder nginx** (siehe unten) |
| PHP | **8.1 oder neuer** mit der Erweiterung **`pdo_sqlite`** (bei fast allen Hostern vorhanden) |
| Apache-Module | `mod_headers` (wichtig), `mod_deflate` (empfohlen) |
| HTTPS | dringend empfohlen (Passwort des Lehrkraft-Bereichs) |
| Speicherplatz | ca. 15 MB für die Dateien, dazu wenige MB für die Datenbank |
| Browser | aktuelle Versionen von Firefox, Chrome, Edge oder Safari |

Composer, Node.js und eine Datenbank wie MySQL sind auf dem Server **nicht** nötig.

## 2. Installation

### 2.1 Dateien bauen (einmalig, auf einem eigenen Rechner)

Für diesen Schritt braucht man Node.js 20.19 oder 22.12 (oder neuer):

```bash
npm install
npm run build
```

Danach liegt im Ordner `dist/` alles, was auf den Server gehört.

### 2.2 Auf den Server kopieren

**Empfohlen:** `config.php` und `data/` liegen **außerhalb** des Webroots:

```
bildlabor/            ← nicht öffentlich erreichbar
├─ config.php         ← Kopie von config.example.php, angepasst
├─ data/              ← für PHP beschreibbar; hier entsteht bildlabor.sqlite
└─ html/              ← Webroot: der Inhalt von dist/
   ├─ index.html
   ├─ .htaccess       ← versteckte Datei, beim Kopieren nicht vergessen!
   ├─ api/  lehrer/  assets/  pyodide/
   └─ …
```

Das Labor sucht `config.php` in dieser Reihenfolge:

1. Ist die Umgebungsvariable `BILDLABOR_CONFIG` gesetzt, gilt **nur** dieser Pfad.
2. Sonst **ein Ordner über dem Webroot** (wie oben),
3. dann im Webroot selbst, neben `index.html`.

An den Orten 2 und 3 wird nur eine Datei geladen, die erkennbar zum Bildlabor gehört (sie enthält `lehrer_passwort_hash`).

**Wenn es nicht anders geht** (z. B. beim Hoster nur ein öffentlicher Ordner): Lege `config.php` und `data/` in den Webroot neben `index.html`. Die `.htaccess` sperrt beide für Zugriffe aus dem Netz. Prüfe das nach der Installation (siehe 2.5).

> **Installation in einem Unterordner** (z. B. `https://schule.de/bildlabor/`): Hier ist „ein Ordner über dem Webroot“ meist der öffentliche Ordner der ganzen Website. Lege `config.php` dann **in den Bildlabor-Ordner** (neben `index.html`, geschützt durch die `.htaccess`) oder setze `BILDLABOR_CONFIG`.

### 2.3 `config.php` anpassen

```php
return [
    'lehrer_passwort_hash' => '$2y$10$…',          // siehe unten
    'kurse'                => ['10a', '10b'],       // Kurscodes für die Schüler*innen
    'db_pfad'              => __DIR__ . '/data/bildlabor.sqlite',
    'max_code_bytes'       => 50000,
    'max_versionen'        => 200,
    'drossel_sekunden'     => 5,
    'zeitzone'             => 'Europe/Berlin',
];
```

**Passwort setzen:** Den Hash erzeugt man in einer Kommandozeile mit PHP:

```bash
php -r "echo password_hash('mein-geheimes-passwort', PASSWORD_DEFAULT), PHP_EOL;"
```

Die Ausgabe (beginnt mit `$2y$`) wird bei `lehrer_passwort_hash` eingetragen, in **einfachen** Anführungszeichen. Steht dort nichts, ist der Lehrkraft-Bereich gesperrt.

Ohne Kommandozeile geht es so: Lege kurz eine Datei `hash.php` mit `<?php echo password_hash('mein-geheimes-passwort', PASSWORD_DEFAULT);` an, rufe sie im Browser auf und **lösche sie sofort wieder**.

### 2.4 Schreibrechte

PHP muss im Ordner `data/` Dateien anlegen dürfen (für die Datenbank und deren Hilfsdateien `-wal` und `-shm`). Beim Hoster heißt das meist „Schreibrechte 775 bzw. 777 für data/“.

> **Wichtig:** Die Datenbank nie gleichzeitig unter einem anderen Benutzerkonto öffnen, etwa mit dem `sqlite3`-Programm auf der Kommandozeile. Sonst können Hilfsdateien entstehen, die PHP nicht beschreiben darf. Danach schlägt das Speichern mit „Die Datenbank ist gerade nicht beschreibbar“ fehl. Abhilfe: die Dateien `bildlabor.sqlite-wal` und `bildlabor.sqlite-shm` löschen, solange niemand das Labor benutzt.

### 2.5 Prüfen

| Aufruf | erwartet |
|---|---|
| `https://…/` | Das Labor lädt; „Python wird geladen …“ verschwindet nach wenigen Sekunden |
| `https://…/config.php` | **403 Forbidden** (oder 404, falls die Datei außerhalb liegt) |
| `https://…/data/bildlabor.sqlite` | **403 Forbidden** oder 404 |
| `https://…/lehrer/` | Anmeldeseite |

Im Browser in den Entwicklerwerkzeugen (F12 → Konsole) sollte `crossOriginIsolated` den Wert `true` ergeben. Ist der Wert `false`, fehlen die Header aus der `.htaccess` (meist ist `mod_headers` nicht aktiv). Das Labor funktioniert dann trotzdem, aber „Abbrechen“ startet Python jedes Mal neu, was einige Sekunden dauert.

## 3. Im Unterricht

### Kurse anlegen

Kurse werden in `config.php` bei `kurse` eingetragen (Kleinbuchstaben, Ziffern, `-`, `_`). Die Schüler\*innen geben beim ersten Aufruf den Kurscode ein. Bequemer ist ein Link, der den Kurs schon enthält:

```
https://bildlabor.example.de/?kurs=10b
```

Unbekannte Kurscodes werden abgewiesen. Das schützt vor Spam.

### Codewörter

Beim ersten Start wählen die Schüler\*innen **„Neu starten“** und bekommen ein Codewort wie `TIGER-BLAU-42`. Damit holen sie ihren Code an jedem Rechner zurück („Mit Codewort weiter“).

- Die Zuordnung Codewort ↔ Person ist **nicht** Teil des Systems. Wer sie braucht, führt sie auf Papier.
- Vergessene Codewörter lassen sich nicht wiederherstellen. Hilfreich ist es, wenn sich alle das Codewort in die Mappe schreiben.
- Für Partnerarbeit oder einen Rechnerwechsel gibt es „Anderes Codewort“.

### Lehrkraft-Bereich (`/lehrer/`)

- **Übersicht** je Kurs: Codewörter, Anzahl der Versionen, letzte Aktivität und vorhandene Filter. Die Tabelle ist sortierbar. Mit „alle 30 s aktualisieren“ entsteht ein Live-Überblick während der Stunde; grün markiert ist, wer in den letzten 5 Minuten aktiv war.
- **Ansicht** eines Codeworts: alle Versionen mit Zeitpunkt und Anlass, der Code mit Syntax-Hervorhebung und die Änderungen zur jeweils vorherigen Version.
- **Im Labor öffnen**: zeigt den Code in der Schüleroberfläche, z. B. für den Beamer. Diese Kopie wird **nicht** unter dem Codewort gespeichert.
- **Export**: ZIP mit einer `.py`-Datei je Codewort (neueste Version) oder CSV mit allen Versionen (öffnet direkt in Excel/LibreOffice).
- **Löschen**: einzelne Codewörter oder ganze Kurse, jeweils mit Bestätigung.

Nach 5 falschen Passworteingaben ist die Anmeldung 60 s gesperrt. Die Sperre gilt für alle, weil keine IP-Adressen gespeichert werden.

## 4. Datenschutz

- Gespeichert werden **nur**: Kurscode, Codewort, Code-Text, Anlass (automatisch / vor Filter / gesichert / wiederhergestellt), Filtername, optionale Notiz und Zeitpunkt.
- **Keine** Namen, Logins, E-Mail-Adressen oder IP-Adressen in der Datenbank. **Bilder werden nie hochgeladen**, sie bleiben im Browser.
- Es gibt keine externen Anfragen: kein CDN, keine Webfonts, kein Tracking. Auch Python (Pyodide) wird vom eigenen Server geladen.
- Im Browser der Schüler\*innen (`localStorage`) liegen Kurs, Codewort und eine Sicherungskopie des Codes. An gemeinsam genutzten Rechnern meldet man sich mit „Anderes Codewort“ ab.

**IP-Adressen im Webserver-Protokoll:** Webserver protokollieren standardmäßig jeden Zugriff mit IP-Adresse. Für `/api/` sollte das abgeschaltet werden:

- **Apache** (in der VirtualHost-Konfiguration, nicht in der `.htaccess` möglich):
  ```apache
  SetEnvIf Request_URI "/api/" bildlabor_kein_log
  CustomLog ${APACHE_LOG_DIR}/access.log combined env=!bildlabor_kein_log
  ```
  Beim Hoster: in der Verwaltungsoberfläche IP-Anonymisierung der Logs aktivieren (bieten viele an).
- **nginx**: in `deploy/nginx.conf` bereits enthalten (`access_log off` für `/api/`).

### Löschen am Schuljahresende

1. Im Lehrkraft-Bereich den Kurs exportieren (ZIP und/oder CSV), falls gewünscht.
2. „Kurs löschen …“ und zur Bestätigung den Kursnamen eingeben. Die Daten werden endgültig gelöscht und die Datenbankdatei wird bereinigt.
3. Den Kurs aus `kurse` in `config.php` entfernen, damit sich niemand mehr anmelden kann.

Alternativ: die Datei `data/bildlabor.sqlite` (samt `-wal` und `-shm`) löschen. Sie wird beim nächsten Aufruf leer neu angelegt.

## 5. Bekannte Grenzen

- **Laufzeit:** Python im Browser ist langsamer als auf dem Rechner. Der 3×3-Weichzeichner der Vorlage braucht bei 400 × 300 Pixeln etwa 1,5 s. Bei 800 Pixeln (viermal so viele Pixel) sind es etwa 6 s, bei einem 5×5-Weichzeichner fast das Dreifache. Deshalb gibt es die Auswahl „Max. Größe“ (Standard 400 px).
- **Erster Aufruf:** Python (Pyodide) ist etwa 10 MB groß. Beim ersten Aufruf dauert das Laden je nach Netz einige Sekunden; danach kommt es aus dem Browser-Cache. Bei vielen Rechnern im selben Schulnetz lohnt es sich, das Labor vor der Stunde einmal auf jedem Rechner zu öffnen.
- **Nur Python-Standardbibliothek:** numpy und Pillow sind bewusst nicht enthalten.
- **`input()`** gibt es im Labor nicht. Werte werden direkt im Code festgelegt.
- **Gleichzeitige Nutzung:** Getestet sind 25 Schüler\*innen, die gleichzeitig speichern (`tests/lasttest.sh`). Automatische Speicherungen sind auf eine je 5 Sekunden pro Codewort begrenzt.
- **Ein Codewort an zwei Rechnern gleichzeitig:** Es gewinnt die zuletzt gespeicherte Fassung. Die andere bleibt in den Versionen erhalten.

## 6. Andere Webserver

### nginx

Eine getestete Konfiguration liegt in [`deploy/nginx.conf`](deploy/nginx.conf). Die Header-Datei kommt dazu nach [`deploy/nginx-bildlabor-header.conf`](deploy/nginx-bildlabor-header.conf). Anzupassen sind `server_name`, `root`, der PHP-FPM-Socket und HTTPS. Wichtig:

- Die Sperren für `config.php`, `data/` und `*.sqlite` müssen vor dem allgemeinen `location ~ \.php$` stehen.
- nginx vererbt `add_header` nicht an `location`-Blöcke mit eigenem `add_header`. Deshalb wird die Header-Datei dort erneut eingebunden.

### Caddy (Beispiel; Syntax mit Caddy 2.11 geprüft, im Betrieb nicht getestet)

```caddy
bildlabor.example.de {
    root * /var/www/bildlabor/html
    header {
        Cross-Origin-Opener-Policy same-origin
        Cross-Origin-Embedder-Policy require-corp
        X-Content-Type-Options nosniff
    }
    @gesperrt path /config.php /config.example.php /data/* *.sqlite* /api/db.php /lehrer/gemeinsam.php
    respond @gesperrt 403
    @dauerhaft path /pyodide/* /assets/*
    header @dauerhaft Cache-Control "public, max-age=31536000, immutable"
    log_skip /api/*
    php_fastcgi unix//run/php-fpm/php-fpm.sock
    file_server
}
```

## 7. Fehlersuche

| Problem | Ursache / Lösung |
|---|---|
| „Python wird geladen …“ bleibt stehen | Die `.wasm`-Datei kommt nicht mit `application/wasm` an oder `pyodide/` fehlt. Prüfen, ob `.htaccess` mitkopiert wurde und `AllowOverride` erlaubt ist. |
| „Das Bildlabor ist noch nicht eingerichtet (config.php fehlt)“ | `config.php` liegt nicht an einem der Orte aus 2.2 oder enthält kein `lehrer_passwort_hash`. |
| „Die Datenbank ist nicht erreichbar …“ | `data/` existiert nicht oder ist für PHP nicht beschreibbar (siehe 2.4). |
| „Diesen Kurs gibt es nicht“ | Kurscode fehlt in `kurse` in `config.php` (Schreibweise beachten). |
| „Abbrechen“ dauert einige Sekunden | `crossOriginIsolated` ist `false`, die COOP/COEP-Header fehlen (`mod_headers` aktivieren). |
| Lehrkraft-Login: „Die Sitzung ist abgelaufen“ | Seite neu laden. Cookies für die Seite müssen erlaubt sein. |
| Fehlermeldungen allgemein | Details stehen im PHP-Fehlerprotokoll des Servers (Einträge beginnen mit „Bildlabor:“). |

---

## Für Entwickler\*innen

```bash
npm install
npm run dev                         # Schüleroberfläche mit Proxy auf :8080
php -S localhost:8080 -t public     # API in der Entwicklung
npm run build                       # erzeugt dist/
npm test                            # alle Tests (pytest muss im PATH liegen)
tests/lasttest.sh <URL> <Kurs>      # 25 gleichzeitige Clients
```

- Für die Entwicklung liegt `config.php` im Projektordner (eine Ebene über `public/` und `dist/`). Beide Ordner `config.php` und `data/` stehen in `.gitignore`.
- Der Lehrkraft-Bereich bindet `assets/lehrer.js` aus dem Build ein. Ihn testet man deshalb mit dem gebauten `dist/` (z. B. `php -S localhost:8081 -t dist`), nicht über den Vite-Dev-Server.
- Pyodide liegt versioniert unter `pyodide/<version>/` und darf deshalb dauerhaft gecacht werden. Nach einem Update des npm-Pakets entsteht automatisch ein neuer Pfad.
- Die PHP-Tests (`tests/*.php`) brauchen PHP 8.4 oder neuer; der Server selbst läuft ab PHP 8.1.

| Test | prüft |
|---|---|
| `tests/test_bildlib.py`, `test_filtererkennung.py` | Klassen `Bild`/`Pixel`, Vorlage, Filtererkennung (pytest, CPython) |
| `tests/worker_test.mjs` | Python-Teil des Workers mit echtem Pyodide |
| `tests/fehler_test.mjs` | typische Schülerfehler → deutsche Hinweise und Fehlerzeile |
| `tests/speicher_test.mjs` | Autosave, Offline, Drosselung, Abgleich beim Start (gegen `php -S`) |
| `tests/api_test.php` | API-Endpunkte inkl. Ausdünnen und SQL-Injection |
| `tests/lehrer_test.php` | Login, Sperre, CSRF, Escaping, Export, Löschen |
| `tests/diff_test.mjs` | zeilenbasierter Diff |
