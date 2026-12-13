<?php
// Gemeinsame Funktionen des Lehrkraft-Bereichs: Sitzung, Login, CSRF, Seitenrahmen.
declare(strict_types=1);
require __DIR__ . '/../api/db.php';

const SITZUNG_LEERLAUF_S = 4 * 3600;
const MAX_FEHLVERSUCHE = 5;
const SPERRE_S = 60;

// HTML statt JSON bei unerwarteten Fehlern
set_exception_handler(static function (Throwable $e): void {
    error_log('Bildlabor (Lehrkraft): ' . $e::class . ': ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    if (!headers_sent()) {
        http_response_code(500);
        header('Content-Type: text/html; charset=utf-8');
    }
    echo '<!DOCTYPE html><meta charset="utf-8"><title>Fehler</title><p>Interner Fehler auf dem Server. Details stehen im PHP-Fehlerprotokoll.</p>';
});

function h(mixed $text): string
{
    return htmlspecialchars((string)$text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

// --- Sitzung -----------------------------------------------------------------

function sitzung_starten(): void
{
    $https = ($_SERVER['HTTPS'] ?? '') !== '' && $_SERVER['HTTPS'] !== 'off'
        || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
    session_name('bildlabor_lehrer');
    session_set_cookie_params([
        'lifetime' => 0,
        'path'     => dirname($_SERVER['SCRIPT_NAME']) . '/',
        'secure'   => $https,
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
    ini_set('session.use_strict_mode', '1');
    session_start();

    if (!empty($_SESSION['angemeldet']) && time() - ($_SESSION['zuletzt'] ?? 0) > SITZUNG_LEERLAUF_S) {
        $_SESSION = [];
        session_regenerate_id(true);
    }
    $_SESSION['zuletzt'] = time();
    if (empty($_SESSION['csrf'])) {
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
    }
}

function angemeldet(): bool
{
    return !empty($_SESSION['angemeldet']);
}

/** Für alle Seiten außer dem Login: sonst zur Anmeldung umleiten. */
function anmeldung_erforderlich(): void
{
    sitzung_starten();
    if (!angemeldet()) {
        header('Location: index.php');
        exit;
    }
    header('Cache-Control: no-store');
}

function csrf_feld(): string
{
    return '<input type="hidden" name="csrf" value="' . h($_SESSION['csrf']) . '">';
}

function csrf_pruefen(): void
{
    $token = $_POST['csrf'] ?? '';
    if (!is_string($token) || !hash_equals($_SESSION['csrf'] ?? '', $token)) {
        http_response_code(400);
        exit('Die Sitzung ist abgelaufen. Bitte die Seite neu laden.');
    }
}

function weiterleiten(string $ziel, ?string $meldung = null): never
{
    if ($meldung !== null) {
        $_SESSION['meldung'] = $meldung;
    }
    header('Location: ' . $ziel, true, 303);
    exit;
}

// --- Login mit Brute-Force-Bremse ------------------------------------------------

function login_tabelle(PDO $pdo): void
{
    $pdo->exec('CREATE TABLE IF NOT EXISTS login_sperre (
        schluessel   TEXT PRIMARY KEY,
        fehlversuche INTEGER NOT NULL,
        gesperrt_bis INTEGER NOT NULL
    )');
}

/** Gibt null bei Erfolg zurück, sonst eine Fehlermeldung. */
function login_pruefen(string $passwort): ?string
{
    $hash = (string)konfig()['lehrer_passwort_hash'];
    if ($hash === '') {
        return 'Es ist noch kein Passwort gesetzt. Bitte lehrer_passwort_hash in config.php eintragen (siehe README).';
    }
    $pdo = db();
    login_tabelle($pdo);
    $pdo->exec('BEGIN IMMEDIATE');
    try {
        $st = $pdo->prepare("SELECT fehlversuche, gesperrt_bis FROM login_sperre WHERE schluessel = 'lehrer'");
        $st->execute();
        $zeile = $st->fetch() ?: ['fehlversuche' => 0, 'gesperrt_bis' => 0];
        $jetzt = time();
        if ($zeile['gesperrt_bis'] > $jetzt) {
            $pdo->exec('COMMIT');
            return 'Zu viele Fehlversuche. Bitte in ' . ($zeile['gesperrt_bis'] - $jetzt) . ' s erneut versuchen.';
        }
        if (password_verify($passwort, $hash)) {
            $pdo->exec("DELETE FROM login_sperre WHERE schluessel = 'lehrer'");
            $pdo->exec('COMMIT');
            return null;
        }
        $versuche = (int)$zeile['fehlversuche'] + 1;
        $sperre = 0;
        if ($versuche >= MAX_FEHLVERSUCHE) {
            $sperre = $jetzt + SPERRE_S;
            $versuche = 0;
        }
        $pdo->prepare("INSERT INTO login_sperre (schluessel, fehlversuche, gesperrt_bis) VALUES ('lehrer', ?, ?)
                       ON CONFLICT(schluessel) DO UPDATE SET fehlversuche = excluded.fehlversuche, gesperrt_bis = excluded.gesperrt_bis")
            ->execute([$versuche, $sperre]);
        $pdo->exec('COMMIT');
        return $sperre
            ? 'Zu viele Fehlversuche. Der Login ist für ' . SPERRE_S . ' s gesperrt.'
            : 'Falsches Passwort.';
    } catch (Throwable $e) {
        $pdo->exec('ROLLBACK');
        throw $e;
    }
}

// --- Daten -------------------------------------------------------------------------

/** Kurse aus config.php plus Kurse, die nur noch in der Datenbank stehen. */
function alle_kurse(): array
{
    $kurse = konfig()['kurse'];
    foreach (db()->query('SELECT DISTINCT kurs FROM teilnehmende ORDER BY kurs') as $z) {
        if (!in_array($z['kurs'], $kurse, true)) {
            $kurse[] = $z['kurs'];
        }
    }
    return $kurse;
}

function kurs_param(string $name = 'kurs'): ?string
{
    $kurs = $_GET[$name] ?? $_POST[$name] ?? null;
    return is_string($kurs) && in_array($kurs, alle_kurse(), true) ? $kurs : null;
}

/** Namen der Filter im Code (wie in der Schüleroberfläche: Parameter bild, kein _ am Anfang). */
function filter_im_code(?string $code): array
{
    if ($code === null) {
        return [];
    }
    preg_match_all('/^def\s+([A-Za-z]\w*)\s*\(\s*bild\s*\)/m', $code, $treffer);
    return $treffer[1];
}

/** UTC aus SQLite in lokale Zeit. */
function ortszeit(?string $utc, string $format = 'd.m.Y H:i'): string
{
    if ($utc === null) {
        return '–';
    }
    $zeit = new DateTimeImmutable($utc, new DateTimeZone('UTC'));
    return $zeit->setTimezone(new DateTimeZone(konfig()['zeitzone'] ?? 'Europe/Berlin'))->format($format);
}

function vor_wie_lange(?string $utc): string
{
    if ($utc === null) {
        return '';
    }
    $s = time() - (new DateTimeImmutable($utc, new DateTimeZone('UTC')))->getTimestamp();
    return match (true) {
        $s < 60 => 'gerade eben',
        $s < 3600 => 'vor ' . intdiv($s, 60) . ' min',
        $s < 86400 => 'vor ' . intdiv($s, 3600) . ' h',
        default => 'vor ' . intdiv($s, 86400) . ' Tagen',
    };
}

// --- Seitenrahmen ---------------------------------------------------------------

function asset_url(string $pfad): string
{
    $datei = __DIR__ . '/../' . $pfad;
    return '../' . $pfad . (is_file($datei) ? '?v=' . filemtime($datei) : '');
}

function seite_kopf(string $titel, bool $mit_navigation = true): void
{
    header('Content-Type: text/html; charset=utf-8');
    header('X-Frame-Options: DENY');
    header('Referrer-Policy: same-origin');
    echo '<!DOCTYPE html><html lang="de"><head><meta charset="utf-8">';
    echo '<meta name="viewport" content="width=device-width, initial-scale=1">';
    echo '<meta name="robots" content="noindex">';
    echo '<title>' . h($titel) . ' – Bildfilter-Labor (Lehrkraft)</title>';
    echo '<link rel="stylesheet" href="lehrer.css?v=' . filemtime(__DIR__ . '/lehrer.css') . '">';
    echo '<script type="module" src="' . h(asset_url('assets/lehrer.js')) . '"></script>';
    echo '</head><body><header class="kopf"><strong>Bildfilter-Labor · Lehrkraft</strong>';
    if ($mit_navigation && angemeldet()) {
        echo '<nav><a href="index.php">Übersicht</a>';
        echo '<form method="post" action="index.php" class="inline">' . csrf_feld()
            . '<input type="hidden" name="aktion" value="abmelden"><button>Abmelden</button></form></nav>';
    }
    echo '</header><main>';
    if (!empty($_SESSION['meldung'])) {
        echo '<p class="meldung" role="status">' . h($_SESSION['meldung']) . '</p>';
        unset($_SESSION['meldung']);
    }
}

function seite_fuss(): void
{
    echo '</main></body></html>';
}
