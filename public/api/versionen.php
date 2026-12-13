<?php
// GET kurs, codewort          -> {ok, versionen: [{id, anlass, filter, notiz, erstellt, zeilen}]} (neueste zuerst)
// GET kurs, codewort, id      -> {ok, id, code, anlass, erstellt}
// GET kurs, codewort, id=neueste -> neueste Version oder {ok, code: null}
declare(strict_types=1);
require __DIR__ . '/db.php';

nur_methode('GET');
$eingabe = eingabe();
$kurs = kurs_pruefen(text_feld($eingabe, 'kurs'));
$codewort = codewort_pruefen($kurs, text_feld($eingabe, 'codewort'));
$pdo = db();

if (!isset($eingabe['id'])) {
    $st = $pdo->prepare(
        "SELECT id, anlass, filter, notiz, erstellt,
                length(code) - length(replace(code, char(10), '')) + 1 AS zeilen
         FROM versionen WHERE kurs = ? AND codewort = ? ORDER BY id DESC"
    );
    $st->execute([$kurs, $codewort]);
    $versionen = array_map(static fn(array $v) => [
        'id'       => (int)$v['id'],
        'anlass'   => $v['anlass'],
        'filter'   => $v['filter'],
        'notiz'    => $v['notiz'],
        'erstellt' => zeit_iso($v['erstellt']),
        'zeilen'   => (int)$v['zeilen'],
    ], $st->fetchAll());
    json_antwort(['ok' => true, 'versionen' => $versionen]);
}

$id = text_feld($eingabe, 'id');
if ($id === 'neueste') {
    $st = $pdo->prepare(
        'SELECT id, code, anlass, erstellt FROM versionen WHERE kurs = ? AND codewort = ? ORDER BY id DESC LIMIT 1'
    );
    $st->execute([$kurs, $codewort]);
} elseif (ctype_digit($id)) {
    $st = $pdo->prepare(
        'SELECT id, code, anlass, erstellt FROM versionen WHERE kurs = ? AND codewort = ? AND id = ?'
    );
    $st->execute([$kurs, $codewort, (int)$id]);
} else {
    fehler(400, 'Ungültige Versions-ID.');
}

$version = $st->fetch();
if (!$version) {
    if ($id === 'neueste') {
        json_antwort(['ok' => true, 'id' => null, 'code' => null, 'erstellt' => null]);
    }
    fehler(404, 'Diese Version gibt es nicht.');
}
json_antwort([
    'ok'       => true,
    'id'       => (int)$version['id'],
    'code'     => $version['code'],
    'anlass'   => $version['anlass'],
    'erstellt' => zeit_iso($version['erstellt']),
]);
