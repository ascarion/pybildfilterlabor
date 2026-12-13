<?php
// POST kurs -> {ok, codewort}: erzeugt ein neues, im Kurs eindeutiges Codewort.
declare(strict_types=1);
require __DIR__ . '/db.php';

nur_methode('POST');
$eingabe = eingabe();
$kurs = kurs_pruefen(text_feld($eingabe, 'kurs'));

$st = db()->prepare('INSERT OR IGNORE INTO teilnehmende (kurs, codewort) VALUES (?, ?)');
for ($versuch = 0; $versuch < 50; $versuch++) {
    $codewort = codewort_erzeugen();
    $st->execute([$kurs, $codewort]);
    if ($st->rowCount() === 1) {
        json_antwort(['ok' => true, 'codewort' => $codewort]);
    }
}
fehler(503, 'Es konnte kein freies Codewort gefunden werden. Bitte noch einmal versuchen.');
