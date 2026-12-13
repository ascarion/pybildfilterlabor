<?php
// POST kurs, codewort, code, anlass, filter?, notiz?
// -> {ok, id, erstellt} | {ok, unveraendert: true} | {ok, gedrosselt: true}
declare(strict_types=1);
require __DIR__ . '/db.php';

nur_methode('POST');
$eingabe = eingabe();
$konfig = konfig();
$kurs = kurs_pruefen(text_feld($eingabe, 'kurs'));
$codewort = codewort_pruefen($kurs, text_feld($eingabe, 'codewort'));

$code = text_feld($eingabe, 'code');
if (strlen($code) > $konfig['max_code_bytes']) {
    fehler(413, 'Der Code ist zu lang (höchstens ' . intdiv($konfig['max_code_bytes'], 1000) . ' KB).');
}
if (!preg_match('//u', $code)) {
    fehler(400, 'Der Code enthält ungültige Zeichen.');
}

$anlass = text_feld($eingabe, 'anlass');
if (!in_array($anlass, ANLAESSE, true)) {
    fehler(400, 'Unbekannter Anlass.');
}

$filter = null;
if ($anlass === 'filter') {
    $filter = text_feld($eingabe, 'filter');
    if (!preg_match(FILTERNAME_MUSTER, $filter)) {
        fehler(400, 'Ungültiger Filtername.');
    }
}

$notiz = null;
if ($anlass === 'manuell' && isset($eingabe['notiz'])) {
    $notiz = trim(text_feld($eingabe, 'notiz'));
    if (!preg_match('//u', $notiz)) {
        fehler(400, 'Die Notiz enthält ungültige Zeichen.');
    }
    $notiz = $notiz === '' ? null : mb_substr_sicher($notiz, MAX_NOTIZ_ZEICHEN);
}

$hash = sha1($code);
$bewusst = in_array($anlass, ['manuell', 'wiederhergestellt'], true);
$drossel = $bewusst ? min(1, $konfig['drossel_sekunden']) : $konfig['drossel_sekunden'];

$pdo = db();
// IMMEDIATE: Schreibsperre sofort holen, damit Hash-Vergleich und Ausdünnen konsistent sind
$pdo->exec('BEGIN IMMEDIATE');
try {
    $st = $pdo->prepare(
        "SELECT id, hash, anlass, (julianday('now') - julianday(erstellt)) * 86400 AS alter_s
         FROM versionen WHERE kurs = ? AND codewort = ? ORDER BY id DESC LIMIT 1"
    );
    $st->execute([$kurs, $codewort]);
    $letzte = $st->fetch();

    if ($letzte && $letzte['hash'] === $hash) {
        // Gleicher Code: nicht neu speichern, aber „Version sichern“ schützt die letzte Version
        if ($anlass === 'manuell' && ($letzte['anlass'] !== 'manuell' || $notiz !== null)) {
            $pdo->prepare("UPDATE versionen SET anlass = 'manuell', notiz = COALESCE(?, notiz) WHERE id = ?")
                ->execute([$notiz, $letzte['id']]);
        }
        $pdo->exec('COMMIT');
        json_antwort(['ok' => true, 'unveraendert' => true, 'id' => (int)$letzte['id']]);
    }

    if ($letzte && $letzte['alter_s'] < $drossel) {
        $pdo->exec('COMMIT');
        json_antwort(['ok' => true, 'gedrosselt' => true]);
    }

    $pdo->prepare(
        'INSERT INTO versionen (kurs, codewort, code, hash, anlass, filter, notiz) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )->execute([$kurs, $codewort, $code, $hash, $anlass, $filter, $notiz]);
    $id = (int)$pdo->lastInsertId();

    ausduennen($pdo, $kurs, $codewort, $id, (int)$konfig['max_versionen']);

    $st = $pdo->prepare('SELECT erstellt FROM versionen WHERE id = ?');
    $st->execute([$id]);
    $erstellt = (string)$st->fetchColumn();
    $pdo->exec('COMMIT');
} catch (Throwable $e) {
    $pdo->exec('ROLLBACK');
    error_log('Bildlabor: Speichern fehlgeschlagen: ' . $e->getMessage());
    fehler(500, 'Speichern auf dem Server fehlgeschlagen.');
}

json_antwort(['ok' => true, 'id' => $id, 'erstellt' => zeit_iso($erstellt)]);

/**
 * Höchstens $max Versionen behalten: zuerst alte 'auto'-Versionen löschen,
 * dann andere alte – außer 'manuell' und der neuesten Version.
 */
function ausduennen(PDO $pdo, string $kurs, string $codewort, int $neueste, int $max): void
{
    $zaehlen = $pdo->prepare('SELECT COUNT(*) FROM versionen WHERE kurs = ? AND codewort = ?');
    $zaehlen->execute([$kurs, $codewort]);
    $zuviel = (int)$zaehlen->fetchColumn() - $max;

    foreach (["anlass = 'auto'", "anlass <> 'manuell'"] as $bedingung) {
        if ($zuviel <= 0) {
            return;
        }
        $st = $pdo->prepare(
            "DELETE FROM versionen WHERE id IN (
               SELECT id FROM versionen
               WHERE kurs = ? AND codewort = ? AND id <> ? AND $bedingung
               ORDER BY id LIMIT ?)"
        );
        $st->execute([$kurs, $codewort, $neueste, $zuviel]);
        $zuviel -= $st->rowCount();
    }
}

/** Kürzt auf höchstens $n Zeichen, auch ohne mbstring-Erweiterung. */
function mb_substr_sicher(string $text, int $n): string
{
    preg_match('/^.{0,' . $n . '}/us', $text, $treffer);
    return $treffer[0];
}
