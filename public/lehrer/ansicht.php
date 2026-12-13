<?php
// Lehrkraft: Code eines Codeworts mit Versionsverlauf und Diff
declare(strict_types=1);
require __DIR__ . '/gemeinsam.php';

anmeldung_erforderlich();

$kurs = kurs_param();
$codewort = codewort_normalisieren((string)($_GET['codewort'] ?? ''));
if ($kurs === null || $codewort === null) {
    weiterleiten('index.php', 'Unbekannter Kurs oder ungültiges Codewort.');
}

$st = db()->prepare('SELECT id, code, anlass, filter, notiz, erstellt FROM versionen WHERE kurs = ? AND codewort = ? ORDER BY id DESC');
$st->execute([$kurs, $codewort]);
$versionen = array_map(static fn(array $v) => [
    'id'      => (int)$v['id'],
    'code'    => $v['code'],
    'anlass'  => $v['anlass'],
    'filter'  => $v['filter'],
    'notiz'   => $v['notiz'],
    'zeit'    => ortszeit($v['erstellt'], 'd.m.Y H:i:s'),
], $st->fetchAll());

seite_kopf($codewort);

$zurueck = 'index.php?kurs=' . h(urlencode($kurs));
echo '<div class="werkzeuge">'
    . '<a class="knopf" href="' . $zurueck . '">← Kurs ' . h($kurs) . '</a>'
    . '<h1><span class="codewort">' . h($codewort) . '</span></h1>'
    . '<span class="hinweis">' . count($versionen) . ' Versionen</span>'
    . '<span class="abstand"></span>';
if ($versionen) {
    echo '<button type="button" id="im-labor" class="haupt" data-titel="' . h($codewort) . '">Im Labor öffnen</button>';
}
echo '<a class="knopf gefahr" href="index.php?kurs=' . h(urlencode($kurs)) . '&amp;loeschen=' . h(urlencode($codewort)) . '">Löschen …</a>'
    . '</div>';

if (!$versionen) {
    echo '<p>Zu diesem Codewort gibt es noch keine gespeicherten Versionen.</p>';
    seite_fuss();
    exit;
}

// Versionsdaten für lehrer.js. JSON_HEX_* verhindert, dass Schülercode das <script> beendet.
echo '<script type="application/json" id="versionsdaten">'
    . json_encode($versionen, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE)
    . '</script>';

echo '<div class="ansicht">'
    . '<aside><h2>Versionen</h2><ol id="versionsliste" class="versionsliste"></ol></aside>'
    . '<section>'
    . '<div class="reiter" role="tablist">'
    . '<button type="button" role="tab" data-reiter="code" aria-selected="true">Code</button>'
    . '<button type="button" role="tab" data-reiter="diff" aria-selected="false">Änderungen zur vorherigen Version</button>'
    . '<span id="versionstitel" class="hinweis"></span>'
    . '</div>'
    . '<div id="codeansicht" class="codeansicht"></div>'
    . '<div id="diffansicht" class="diffansicht" hidden></div>'
    . '<noscript><pre>' . h($versionen[0]['code']) . '</pre></noscript>'
    . '</section></div>';

seite_fuss();
