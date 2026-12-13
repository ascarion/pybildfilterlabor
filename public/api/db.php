<?php
// Gemeinsame Funktionen für API und Lehrkraft-Bereich:
// Konfiguration, Datenbank, JSON-Antworten, Eingabeprüfung.
declare(strict_types=1);

// Nie PHP-Fehlerseiten (mit Dateipfaden) ausgeben – immer JSON
ini_set('display_errors', '0');
set_exception_handler(static function (Throwable $e): void {
    error_log('Bildlabor: ' . $e::class . ': ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    $meldung = $e instanceof PDOException
        ? 'Die Datenbank ist gerade nicht beschreibbar. Bitte später noch einmal versuchen.'
        : 'Interner Fehler auf dem Server.';
    if (!headers_sent()) {
        http_response_code(500);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
    }
    echo json_encode(['ok' => false, 'fehler' => $meldung], JSON_UNESCAPED_UNICODE);
});

const ANLAESSE =['auto', 'filter', 'manuell', 'wiederhergestellt'];
const CODEWORT_MUSTER = '/^[A-Z]{2,12}-[A-Z]{2,12}-[1-9][0-9]$/';
const KURS_MUSTER = '/^[a-z0-9_-]{1,20}$/';
const FILTERNAME_MUSTER = '/^[A-Za-z_][A-Za-z0-9_]{0,79}$/';
const MAX_NOTIZ_ZEICHEN = 200;

/**
 * Findet config.php. Ist BILDLABOR_CONFIG gesetzt, gilt nur diese Datei (kein stiller Rückfall).
 * Sonst: außerhalb des Webroots (empfohlen), dann im Webroot (per .htaccess gesperrt).
 * Automatisch gefundene Dateien werden nur geladen, wenn sie zum Bildlabor gehören –
 * nie z. B. die config.php einer anderen Anwendung im Ordner über dem Webroot.
 */
function konfig_datei(): ?string
{
    $env = getenv('BILDLABOR_CONFIG');
    if ($env !== false && $env !== '') {
        return is_file($env) ? $env : null;
    }
    foreach ([dirname(__DIR__, 2) . '/config.php', dirname(__DIR__) . '/config.php'] as $pfad) {
        if (is_file($pfad) && str_contains((string)file_get_contents($pfad), 'lehrer_passwort_hash')) {
            return $pfad;
        }
    }
    return null;
}

function konfig(): array
{
    static $konfig = null;
    if ($konfig !== null) {
        return $konfig;
    }
    $pfad = konfig_datei();
    if ($pfad !== null) {
        $geladen = require $pfad;
        if (is_array($geladen)) {
            $konfig = $geladen + [
                'lehrer_passwort_hash' => '',
                'kurse'                => [],
                'db_pfad'              => dirname($pfad) . '/data/bildlabor.sqlite',
                'max_code_bytes'       => 50000,
                'max_versionen'        => 200,
                'drossel_sekunden'     => 5,
                'zeitzone'             => 'Europe/Berlin',
            ];
            $konfig['kurse'] = array_map(
                static fn($k) => strtolower(trim((string)$k)),
                $konfig['kurse']
            );
            return $konfig;
        }
    }
    error_log('Bildlabor: keine gültige config.php gefunden (siehe README, Abschnitt 2.2)');
    fehler(500, 'Das Bildlabor ist noch nicht eingerichtet (config.php fehlt).');
}

function db(): PDO
{
    static $pdo = null;
    if ($pdo !== null) {
        return $pdo;
    }
    $pfad = konfig()['db_pfad'];
    try {
        $pdo = new PDO('sqlite:' . $pfad, null, null, [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_TIMEOUT            => 3, // Sekunden, zusätzlich zu busy_timeout
        ]);
        $pdo->exec('PRAGMA busy_timeout = 3000');
        $pdo->exec('PRAGMA journal_mode = WAL');
        $pdo->exec('PRAGMA foreign_keys = ON');
        schema_anlegen($pdo);
    } catch (PDOException $e) {
        error_log('Bildlabor: Datenbankfehler: ' . $e->getMessage());
        fehler(500, 'Die Datenbank ist nicht erreichbar. Ist der Ordner data/ für PHP beschreibbar?');
    }
    return $pdo;
}

function schema_anlegen(PDO $pdo): void
{
    $pdo->exec(<<<SQL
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
          hash       TEXT NOT NULL,
          anlass     TEXT NOT NULL,
          filter     TEXT,
          notiz      TEXT,
          erstellt   TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (kurs, codewort) REFERENCES teilnehmende(kurs, codewort) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_versionen ON versionen(kurs, codewort, erstellt);
        SQL);
}

// --- Antworten ---------------------------------------------------------------

function json_antwort(array $daten, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($daten, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function fehler(int $status, string $meldung): never
{
    json_antwort(['ok' => false, 'fehler' => $meldung], $status);
}

/** SQLite-Zeit (UTC, "JJJJ-MM-TT HH:MM:SS") als ISO 8601 für JavaScript. */
function zeit_iso(string $sqlite_zeit): string
{
    return str_replace(' ', 'T', $sqlite_zeit) . 'Z';
}

// --- Eingaben ----------------------------------------------------------------

function nur_methode(string $methode): void
{
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== $methode) {
        header('Allow: ' . $methode);
        fehler(405, "Nur $methode ist erlaubt.");
    }
}

/** Eingabe aus JSON-Body oder Formular (POST) bzw. Query (GET). */
function eingabe(): array
{
    if (($_SERVER['REQUEST_METHOD'] ?? '') === 'GET') {
        return $_GET;
    }
    $typ = $_SERVER['CONTENT_TYPE'] ?? '';
    if (str_starts_with($typ, 'application/json')) {
        $roh = file_get_contents('php://input', false, null, 0, 1_000_000);
        $daten = json_decode((string)$roh, true);
        if (!is_array($daten)) {
            fehler(400, 'Die Anfrage enthält kein gültiges JSON.');
        }
        return $daten;
    }
    return $_POST;
}

function text_feld(array $eingabe, string $name): string
{
    $wert = $eingabe[$name] ?? '';
    if (!is_string($wert)) {
        fehler(400, "Das Feld „{$name}“ muss Text sein.");
    }
    return $wert;
}

/** Prüft den Kurs gegen config.php und gibt ihn normalisiert zurück. */
function kurs_pruefen(string $kurs): string
{
    $kurs = strtolower(trim($kurs));
    if (!preg_match(KURS_MUSTER, $kurs) || !in_array($kurs, konfig()['kurse'], true)) {
        fehler(403, 'Diesen Kurs gibt es nicht. Bitte den Kurscode bei der Lehrkraft erfragen.');
    }
    return $kurs;
}

/** Großschreibung, Leerzeichen entfernen, Format prüfen. Gibt null bei ungültigem Format. */
function codewort_normalisieren(string $codewort): ?string
{
    $codewort = strtoupper(preg_replace('/\s+/u', '', $codewort) ?? '');
    return preg_match(CODEWORT_MUSTER, $codewort) ? $codewort : null;
}

function codewort_pruefen(string $kurs, string $roh): string
{
    $codewort = codewort_normalisieren($roh);
    if ($codewort === null) {
        fehler(400, 'Das Codewort hat nicht das richtige Format (z. B. TIGER-BLAU-42).');
    }
    $st = db()->prepare('SELECT 1 FROM teilnehmende WHERE kurs = ? AND codewort = ?');
    $st->execute([$kurs, $codewort]);
    if ($st->fetchColumn() === false) {
        fehler(404, 'Dieses Codewort gibt es in diesem Kurs nicht. Tippfehler?');
    }
    return $codewort;
}

// --- Codewörter --------------------------------------------------------------

const WOERTER_TIERE_DINGE = [
    'ADLER', 'AMEISE', 'ANKER', 'APFEL', 'BAUM', 'BERG', 'BIBER', 'BIENE', 'BIRNE', 'BLITZ',
    'BLUME', 'BOOT', 'BURG', 'DACHS', 'DELFIN', 'DRACHE', 'EICHE', 'ELCH', 'EULE', 'FALKE',
    'FEDER', 'FELSEN', 'FISCH', 'FLAMINGO', 'FROSCH', 'FUCHS', 'GECKO', 'GIRAFFE', 'HAFEN', 'HAI',
    'HASE', 'HIRSCH', 'HUMMEL', 'IGEL', 'INSEL', 'JAGUAR', 'KAKTUS', 'KASTANIE', 'KATZE', 'KIWI',
    'KOALA', 'KOLIBRI', 'KOMET', 'KOMPASS', 'KRABBE', 'KRAKE', 'LACHS', 'LAMA', 'LATERNE', 'LIBELLE',
    'LIMETTE', 'LUCHS', 'MANGO', 'MAUS', 'MOND', 'MOOS', 'MUSCHEL', 'NASHORN', 'NUSS', 'OTTER',
    'OZEAN', 'PANDA', 'PAPAGEI', 'PFAU', 'PILZ', 'PINGUIN', 'PLANET', 'QUELLE', 'RABE', 'RAKETE',
    'REGEN', 'ROBBE', 'ROBOTER', 'SCHIFF', 'SCHNECKE', 'SEGEL', 'SONNE', 'STERN', 'STORCH', 'TANNE',
    'TAUBE', 'TIGER', 'TUKAN', 'TULPE', 'VULKAN', 'WAL', 'WALROSS', 'WELLE', 'WIND', 'WOLF',
    'WOLKE', 'ZEBRA', 'KRISTALL', 'GLETSCHER', 'PIRAT', 'LEUCHTTURM', 'BALLON', 'FLOSS', 'TROMMEL', 'GITARRE',
];

const WOERTER_FARBEN_EIGENSCHAFTEN = [
    'BLAU', 'ROT', 'GELB', 'LILA', 'ROSA', 'BRAUN', 'GRAU', 'SILBER', 'GOLD', 'BUNT',
    'MINT', 'ORANGE', 'FLINK', 'MUTIG', 'KLUG', 'LEISE', 'FROH', 'STARK', 'SCHNELL', 'RUHIG',
    'HELL', 'SANFT', 'TAPFER', 'WACH', 'LUSTIG', 'HEITER', 'SONNIG', 'FIX', 'KECK', 'ZART',
    'WEISE', 'FREI', 'KESS', 'MUNTER', 'EMSIG', 'SCHLAU', 'WARM', 'NETT', 'TREU', 'KLAR',
];

function codewort_erzeugen(): string
{
    $a = WOERTER_TIERE_DINGE[random_int(0, count(WOERTER_TIERE_DINGE) - 1)];
    $b = WOERTER_FARBEN_EIGENSCHAFTEN[random_int(0, count(WOERTER_FARBEN_EIGENSCHAFTEN) - 1)];
    return $a . '-' . $b . '-' . random_int(10, 99);
}
