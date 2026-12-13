<?php
// Lehrkraft: Login, Kursübersicht, Löschen
declare(strict_types=1);
require __DIR__ . '/gemeinsam.php';

sitzung_starten();
header('Cache-Control: no-store');

// --- POST-Aktionen (alle mit CSRF-Schutz) ---------------------------------------
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
    csrf_pruefen();
    $aktion = $_POST['aktion'] ?? '';

    if ($aktion === 'anmelden') {
        $fehler = login_pruefen((string)($_POST['passwort'] ?? ''));
        if ($fehler === null) {
            session_regenerate_id(true);
            $_SESSION['angemeldet'] = true;
            $_SESSION['csrf'] = bin2hex(random_bytes(32));
            weiterleiten('index.php');
        }
        $_SESSION['login_fehler'] = $fehler;
        weiterleiten('index.php');
    }

    if (!angemeldet()) {
        weiterleiten('index.php');
    }

    if ($aktion === 'abmelden') {
        $_SESSION = [];
        session_regenerate_id(true);
        weiterleiten('index.php');
    }

    if ($aktion === 'codewort_loeschen') {
        $kurs = kurs_param();
        $codewort = codewort_normalisieren((string)($_POST['codewort'] ?? ''));
        if ($kurs !== null && $codewort !== null) {
            $st = db()->prepare('DELETE FROM teilnehmende WHERE kurs = ? AND codewort = ?');
            $st->execute([$kurs, $codewort]); // Versionen per ON DELETE CASCADE
            db()->prepare('DELETE FROM versionen WHERE kurs = ? AND codewort = ?')->execute([$kurs, $codewort]);
            weiterleiten('index.php?kurs=' . urlencode($kurs), "Codewort {$codewort} mit allen Versionen gelöscht.");
        }
        weiterleiten('index.php', 'Nichts gelöscht: ungültige Angaben.');
    }

    if ($aktion === 'kurs_loeschen') {
        $kurs = kurs_param();
        if ($kurs === null || ($_POST['bestaetigung'] ?? '') !== $kurs) {
            weiterleiten('index.php?kurs_loeschen=' . urlencode((string)($_POST['kurs'] ?? '')),
                'Nichts gelöscht: Der eingegebene Kursname stimmt nicht.');
        }
        $pdo = db();
        $pdo->exec('BEGIN IMMEDIATE');
        $pdo->prepare('DELETE FROM versionen WHERE kurs = ?')->execute([$kurs]);
        $pdo->prepare('DELETE FROM teilnehmende WHERE kurs = ?')->execute([$kurs]);
        $pdo->exec('COMMIT');
        $pdo->exec('VACUUM'); // gelöschte Daten auch physisch aus der Datei entfernen
        weiterleiten('index.php', "Kurs {$kurs} mit allen Daten gelöscht.");
    }
    weiterleiten('index.php');
}

// --- Login ------------------------------------------------------------------------
if (!angemeldet()) {
    seite_kopf('Anmeldung', false);
    echo '<section class="login"><h1>Anmeldung für Lehrkräfte</h1>';
    if (!empty($_SESSION['login_fehler'])) {
        echo '<p class="fehler" role="alert">' . h($_SESSION['login_fehler']) . '</p>';
        unset($_SESSION['login_fehler']);
    }
    echo '<form method="post">' . csrf_feld()
        . '<input type="hidden" name="aktion" value="anmelden">'
        . '<label>Passwort <input type="password" name="passwort" autocomplete="current-password" autofocus required></label>'
        . '<button class="haupt">Anmelden</button></form></section>';
    seite_fuss();
    exit;
}

// --- Bestätigungsseiten ---------------------------------------------------------------
if (isset($_GET['loeschen'])) {
    $kurs = kurs_param();
    $codewort = codewort_normalisieren((string)$_GET['loeschen']);
    seite_kopf('Codewort löschen');
    if ($kurs === null || $codewort === null) {
        echo '<p>Ungültige Angaben.</p>';
    } else {
        echo '<section class="warnkasten"><h1>Codewort löschen?</h1>'
            . '<p>Das Codewort <strong class="codewort">' . h($codewort) . '</strong> im Kurs <strong>' . h($kurs)
            . '</strong> wird mit <strong>allen Versionen</strong> endgültig gelöscht.</p>'
            . '<form method="post">' . csrf_feld()
            . '<input type="hidden" name="aktion" value="codewort_loeschen">'
            . '<input type="hidden" name="kurs" value="' . h($kurs) . '">'
            . '<input type="hidden" name="codewort" value="' . h($codewort) . '">'
            . '<a class="knopf" href="index.php?kurs=' . h(urlencode($kurs)) . '">Abbrechen</a> '
            . '<button class="gefahr">Endgültig löschen</button></form></section>';
    }
    seite_fuss();
    exit;
}

if (isset($_GET['kurs_loeschen'])) {
    $kurs = kurs_param('kurs_loeschen');
    seite_kopf('Kurs löschen');
    if ($kurs === null) {
        echo '<p>Diesen Kurs gibt es nicht.</p>';
    } else {
        $st = db()->prepare('SELECT (SELECT COUNT(*) FROM teilnehmende WHERE kurs = :k), (SELECT COUNT(*) FROM versionen WHERE kurs = :k)');
        $st->execute(['k' => $kurs]);
        [$n_cw, $n_v] = $st->fetch(PDO::FETCH_NUM);
        echo '<section class="warnkasten"><h1>Kurs „' . h($kurs) . '“ löschen?</h1>'
            . '<p>Gelöscht werden <strong>' . (int)$n_cw . ' Codewörter</strong> mit <strong>' . (int)$n_v
            . ' Versionen</strong>. Das lässt sich nicht rückgängig machen. Tipp: vorher exportieren.</p>'
            . '<p>Damit sich Schüler*innen nicht erneut anmelden können, den Kurs zusätzlich aus config.php entfernen.</p>'
            . '<form method="post">' . csrf_feld()
            . '<input type="hidden" name="aktion" value="kurs_loeschen">'
            . '<input type="hidden" name="kurs" value="' . h($kurs) . '">'
            . '<label>Zur Bestätigung den Kursnamen eingeben: <input name="bestaetigung" autocomplete="off" required></label> '
            . '<a class="knopf" href="index.php?kurs=' . h(urlencode($kurs)) . '">Abbrechen</a> '
            . '<button class="gefahr">Kurs endgültig löschen</button></form></section>';
    }
    seite_fuss();
    exit;
}

// --- Übersicht ----------------------------------------------------------------------
$kurse = alle_kurse();
$kurs = kurs_param() ?? ($kurse[0] ?? null);

seite_kopf('Übersicht');

if ($kurs === null) {
    echo '<p>Es sind noch keine Kurse angelegt. Kurse werden in config.php eingetragen.</p>';
    seite_fuss();
    exit;
}

// Anzahl Codewörter je Kurs für die Reiter
$anzahl = [];
foreach (db()->query('SELECT kurs, COUNT(*) AS n FROM teilnehmende GROUP BY kurs') as $z) {
    $anzahl[$z['kurs']] = (int)$z['n'];
}
echo '<nav class="reiter" aria-label="Kurse">';
foreach ($kurse as $k) {
    $nicht_konfiguriert = !in_array($k, konfig()['kurse'], true) ? ' title="nicht mehr in config.php"' : '';
    echo '<a href="?kurs=' . h(urlencode($k)) . '"' . ($k === $kurs ? ' aria-current="page"' : '') . $nicht_konfiguriert . '>'
        . h($k) . ' <span class="zahl">' . ($anzahl[$k] ?? 0) . '</span></a>';
}
echo '</nav>';

$st = db()->prepare(
    'SELECT t.codewort, t.erstellt AS angelegt,
            COUNT(v.id) AS versionen, MAX(v.erstellt) AS letzte,
            (SELECT code FROM versionen v2 WHERE v2.kurs = t.kurs AND v2.codewort = t.codewort ORDER BY v2.id DESC LIMIT 1) AS code
     FROM teilnehmende t LEFT JOIN versionen v ON v.kurs = t.kurs AND v.codewort = t.codewort
     WHERE t.kurs = ? GROUP BY t.codewort ORDER BY letzte DESC'
);
$st->execute([$kurs]);
$zeilen = $st->fetchAll();

$link_kurs = h(urlencode($kurs));
echo '<div class="werkzeuge">'
    . '<h1>Kurs ' . h($kurs) . '</h1>'
    . '<span class="hinweis">Schüler*innen-Link: <code>…/?kurs=' . h($kurs) . '</code></span>'
    . '<span class="abstand"></span>'
    . '<label class="umschalter"><input type="checkbox" id="autorefresh"> alle 30 s aktualisieren</label>'
    . '<a class="knopf" href="export.php?kurs=' . $link_kurs . '&amp;format=zip">Export ZIP (.py)</a>'
    . '<a class="knopf" href="export.php?kurs=' . $link_kurs . '&amp;format=csv">Export CSV (alle Versionen)</a>'
    . '<a class="knopf gefahr" href="?kurs_loeschen=' . $link_kurs . '">Kurs löschen …</a>'
    . '</div>';

if (!$zeilen) {
    echo '<p>In diesem Kurs hat sich noch niemand angemeldet.</p>';
    seite_fuss();
    exit;
}

echo '<table class="uebersicht sortierbar"><thead><tr>'
    . '<th data-typ="text">Codewort</th>'
    . '<th data-typ="zahl">Versionen</th>'
    . '<th data-typ="text" aria-sort="descending">Letzte Aktivität</th>'
    . '<th data-typ="zahl">Filter</th>'
    . '<th data-typ="text">Filternamen</th>'
    . '<th>Aktionen</th></tr></thead><tbody>';
foreach ($zeilen as $z) {
    $filter = filter_im_code($z['code']);
    $aktiv = $z['letzte'] !== null && time() - strtotime($z['letzte'] . ' UTC') < 300;
    $cw = h(urlencode($z['codewort']));
    echo '<tr' . ($aktiv ? ' class="aktiv"' : '') . '>'
        . '<td><a class="codewort" href="ansicht.php?kurs=' . $link_kurs . '&amp;codewort=' . $cw . '">' . h($z['codewort']) . '</a></td>'
        . '<td data-wert="' . (int)$z['versionen'] . '">' . (int)$z['versionen'] . '</td>'
        . '<td data-wert="' . h($z['letzte'] ?? '') . '">' . h(ortszeit($z['letzte'])) . ' <span class="hinweis">' . h(vor_wie_lange($z['letzte'])) . '</span></td>'
        . '<td data-wert="' . count($filter) . '">' . count($filter) . '</td>'
        . '<td class="filternamen">' . h(implode(', ', $filter)) . '</td>'
        . '<td class="aktionen"><a href="ansicht.php?kurs=' . $link_kurs . '&amp;codewort=' . $cw . '">Ansehen</a> · '
        . '<a class="gefahr" href="?kurs=' . $link_kurs . '&amp;loeschen=' . $cw . '">Löschen</a></td>'
        . '</tr>';
}
echo '</tbody></table>';
echo '<p class="hinweis">Grün markiert: in den letzten 5 Minuten aktiv. Zeiten in Ortszeit.</p>';
seite_fuss();
