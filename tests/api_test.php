<?php
// Test der API-Endpunkte gegen einen eigens gestarteten PHP-Server.
// Aufruf: php tests/api_test.php
// Nutzt eine temporäre config.php und Datenbank; echte Daten bleiben unberührt.
declare(strict_types=1);

require __DIR__ . '/hilfen.php';

$konfig = [
    'lehrer_passwort_hash' => '',
    'kurse'                => ['10a', '10b'],
    'max_code_bytes'       => 1000,
    'max_versionen'        => 10,
    'drossel_sekunden'     => 0,
];

echo "API-Test (Server ohne Drosselung)\n";
$server = server_starten($konfig);
$B = $server[0];
try {
    // --- Codewort erzeugen ---------------------------------------------------
    [$s, $d, $kopf] = anfrage($B, 'POST', '/api/neu.php', ['kurs' => '10a']);
    pruefe($s === 200 && preg_match('/^[A-Z]+-[A-Z]+-[1-9]\d$/', $d['codewort'] ?? ''), 'neu.php erzeugt Codewort', $d);
    pruefe(str_contains(strtolower($kopf), 'content-type: application/json; charset=utf-8'), 'JSON-Content-Type');
    $cw = $d['codewort'];

    [$s, $d] = anfrage($B, 'POST', '/api/neu.php', ['kurs' => ' 10B ']);
    pruefe($s === 200, 'Kurs wird normalisiert (" 10B " → 10b)', $d);

    [$s, $d] = anfrage($B, 'POST', '/api/neu.php', ['kurs' => '9z']);
    pruefe($s === 403 && $d['ok'] === false && str_contains($d['fehler'], 'Kurs'), 'unbekannter Kurs → 403', $d);

    [$s] = anfrage($B, 'GET', '/api/neu.php', ['kurs' => '10a']);
    pruefe($s === 405, 'neu.php nur per POST');

    $woerter = [];
    for ($i = 0; $i < 40; $i++) {
        $woerter[] = anfrage($B, 'POST', '/api/neu.php', ['kurs' => '10b'])[1]['codewort'];
    }
    pruefe(count(array_unique($woerter)) === 40, '40 Codewörter sind eindeutig');

    // --- Speichern -----------------------------------------------------------
    $basis = ['kurs' => '10a', 'codewort' => $cw];
    [$s, $d] = anfrage($B, 'POST', '/api/speichern.php', $basis + ['code' => "a = 1\n", 'anlass' => 'auto']);
    pruefe($s === 200 && $d['ok'] && is_int($d['id']) && str_ends_with($d['erstellt'], 'Z'), 'speichern', $d);
    $id1 = $d['id'];

    [$s, $d] = anfrage($B, 'POST', '/api/speichern.php', $basis + ['code' => "a = 1\n", 'anlass' => 'auto']);
    pruefe($s === 200 && ($d['unveraendert'] ?? false) === true, 'Duplikat wird erkannt', $d);

    [$s, $d] = anfrage($B, 'POST', '/api/speichern.php', $basis + ['code' => "a = 1\n", 'anlass' => 'manuell', 'notiz' => 'erster Stand']);
    pruefe(($d['unveraendert'] ?? false) && $d['id'] === $id1, '„Version sichern“ ohne Änderung …', $d);
    [, $d] = anfrage($B, 'GET', '/api/versionen.php', $basis);
    pruefe($d['versionen'][0]['anlass'] === 'manuell' && $d['versionen'][0]['notiz'] === 'erster Stand', '… stuft letzte Version zu manuell hoch', $d);

    [$s, $d] = anfrage($B, 'POST', '/api/speichern.php', $basis + ['code' => "def f(bild):\n    pass\n", 'anlass' => 'filter', 'filter' => 'f'], false);
    pruefe($s === 200 && isset($d['id']), 'speichern als Formular (anlass=filter)', $d);
    $id2 = $d['id'];

    $klein = ['kurs' => '10A', 'codewort' => '  ' . strtolower(str_replace('-', ' - ', $cw)) . ' '];
    [$s, $d] = anfrage($B, 'POST', '/api/speichern.php', $klein + ['code' => "b = 2\n", 'anlass' => 'auto']);
    pruefe($s === 200 && isset($d['id']), 'Codewort wird normalisiert (klein, Leerzeichen)', $d);

    [$s, $d] = anfrage($B, 'POST', '/api/speichern.php', $basis + ['code' => str_repeat('x', 1001), 'anlass' => 'auto']);
    pruefe($s === 413 && $d['ok'] === false, 'Größenlimit → 413', $d);

    [$s, $d] = anfrage($B, 'POST', '/api/speichern.php', $basis + ['code' => str_repeat('ä', 500), 'anlass' => 'auto']);
    pruefe($s === 200, 'Limit zählt Bytes, 1000 Bytes Umlaute sind erlaubt', $d);

    [$s] = anfrage($B, 'POST', '/api/speichern.php', $basis + ['code' => "x\xff", 'anlass' => 'auto'], false);
    pruefe($s === 400, 'ungültiges UTF-8 → 400');

    [$s] = anfrage($B, 'POST', '/api/speichern.php', $basis + ['code' => 'x', 'anlass' => 'hack']);
    pruefe($s === 400, 'unbekannter Anlass → 400');

    [$s] = anfrage($B, 'POST', '/api/speichern.php', $basis + ['code' => ['x'], 'anlass' => 'auto']);
    pruefe($s === 400, 'code als Liste → 400');

    [$s, $d] = anfrage($B, 'POST', '/api/speichern.php', ['kurs' => '10a', 'codewort' => 'TIGER-BLAU-11', 'code' => 'x', 'anlass' => 'auto']);
    pruefe($s === 404 && str_contains($d['fehler'], 'Codewort'), 'unbekanntes Codewort → 404', $d);

    [$s] = anfrage($B, 'POST', '/api/speichern.php', ['kurs' => '10b', 'codewort' => $cw, 'code' => 'x', 'anlass' => 'auto']);
    pruefe($s === 404, 'Codewort aus anderem Kurs → 404');

    [$s] = anfrage($B, 'POST', '/api/speichern.php', $basis + ['code' => 'x']);
    pruefe($s === 400, 'fehlender Anlass → 400');

    [$s] = anfrage($B, 'POST', '/api/speichern.php', ['code' => 'x']);
    pruefe($s === 403, 'fehlender Kurs → 403');

    // --- SQL-Injection -------------------------------------------------------
    foreach (["X' OR '1'='1", "TIGER-BLAU-42'; DROP TABLE versionen;--", "TIGER-BLAU-42\" OR 1=1 --"] as $boese) {
        [$s] = anfrage($B, 'GET', '/api/versionen.php', ['kurs' => '10a', 'codewort' => $boese]);
        pruefe($s === 400, 'SQL-Injection im Codewort abgewiesen: ' . $boese);
    }
    [$s] = anfrage($B, 'POST', '/api/neu.php', ['kurs' => "10a' OR '1'='1"]);
    pruefe($s === 403, 'SQL-Injection im Kurs abgewiesen');
    [$s] = anfrage($B, 'POST', '/api/speichern.php', $basis + ['code' => 'y', 'anlass' => 'filter', 'filter' => "f'); DROP TABLE versionen;--"]);
    pruefe($s === 400, 'SQL-Injection im Filternamen abgewiesen');
    [$s] = anfrage($B, 'GET', '/api/versionen.php', $basis + ['id' => '1 OR 1=1']);
    pruefe($s === 400, 'SQL-Injection in der ID abgewiesen');
    $sql_code = "x = \"'); DROP TABLE versionen; --\"\n";
    [, $d] = anfrage($B, 'POST', '/api/speichern.php', $basis + ['code' => $sql_code, 'anlass' => 'auto']);
    [, $d] = anfrage($B, 'GET', '/api/versionen.php', $basis + ['id' => (string)$d['id']]);
    pruefe(($d['code'] ?? null) === $sql_code, 'Code mit SQL wird unverändert gespeichert');

    // --- Versionen abrufen ---------------------------------------------------
    [$s, $d] = anfrage($B, 'GET', '/api/versionen.php', $basis);
    $liste = $d['versionen'] ?? [];
    pruefe($s === 200 && count($liste) === 5, 'Versionsliste', $d);
    pruefe($liste[0]['id'] > $liste[1]['id'], 'neueste zuerst');
    pruefe(!array_key_exists('code', $liste[0]), 'Liste enthält keinen Code');
    $v2 = array_values(array_filter($liste, fn($v) => $v['id'] === $id2))[0];
    pruefe($v2['zeilen'] === 3 && $v2['filter'] === 'f' && $v2['anlass'] === 'filter', 'zeilen, filter, anlass', $v2);

    [$s, $d] = anfrage($B, 'GET', '/api/versionen.php', $basis + ['id' => (string)$id2]);
    pruefe($s === 200 && $d['code'] === "def f(bild):\n    pass\n", 'Version per ID abrufen', $d);

    [, $d] = anfrage($B, 'GET', '/api/versionen.php', $basis + ['id' => 'neueste']);
    pruefe($d['code'] === $sql_code, 'id=neueste');

    $cw2 = anfrage($B, 'POST', '/api/neu.php', ['kurs' => '10a'])[1]['codewort'];
    [, $d] = anfrage($B, 'GET', '/api/versionen.php', ['kurs' => '10a', 'codewort' => $cw2, 'id' => 'neueste']);
    pruefe($d['ok'] === true && $d['code'] === null, 'id=neueste ohne Versionen → code null', $d);
    [$s] = anfrage($B, 'GET', '/api/versionen.php', ['kurs' => '10a', 'codewort' => $cw2, 'id' => (string)$id2]);
    pruefe($s === 404, 'fremde Version → 404');

    // --- Ausdünnen (max_versionen = 10) --------------------------------------
    $b2 = ['kurs' => '10a', 'codewort' => $cw2];
    for ($i = 1; $i <= 3; $i++) {
        anfrage($B, 'POST', '/api/speichern.php', $b2 + ['code' => "manuell $i", 'anlass' => 'manuell']);
    }
    anfrage($B, 'POST', '/api/speichern.php', $b2 + ['code' => 'filter 1', 'anlass' => 'filter', 'filter' => 'f']);
    for ($i = 1; $i <= 15; $i++) {
        anfrage($B, 'POST', '/api/speichern.php', $b2 + ['code' => "auto $i", 'anlass' => 'auto']);
    }
    [, $d] = anfrage($B, 'GET', '/api/versionen.php', $b2);
    $anlaesse = array_count_values(array_column($d['versionen'], 'anlass'));
    pruefe(count($d['versionen']) === 10, 'Ausdünnen auf 10 Versionen', $anlaesse);
    pruefe(($anlaesse['manuell'] ?? 0) === 3 && ($anlaesse['filter'] ?? 0) === 1, 'manuell und filter bleiben, auto wird zuerst gelöscht', $anlaesse);
    [, $d] = anfrage($B, 'GET', '/api/versionen.php', $b2 + ['id' => 'neueste']);
    pruefe($d['code'] === 'auto 15', 'neueste Version bleibt erhalten');

    for ($i = 16; $i <= 30; $i++) {
        anfrage($B, 'POST', '/api/speichern.php', $b2 + ['code' => "w $i", 'anlass' => 'wiederhergestellt']);
    }
    [, $d] = anfrage($B, 'GET', '/api/versionen.php', $b2);
    $anlaesse = array_count_values(array_column($d['versionen'], 'anlass'));
    pruefe(count($d['versionen']) === 10 && ($anlaesse['manuell'] ?? 0) === 3, 'ohne auto werden andere gelöscht, manuell nie', $anlaesse);
} finally {
    server_stoppen($server);
}

echo "API-Test (Server mit Drosselung 2 s)\n";
$server = server_starten(['drossel_sekunden' => 2] + $konfig);
$B = $server[0];
try {
    $cw = anfrage($B, 'POST', '/api/neu.php', ['kurs' => '10a'])[1]['codewort'];
    $basis = ['kurs' => '10a', 'codewort' => $cw];
    [, $d] = anfrage($B, 'POST', '/api/speichern.php', $basis + ['code' => 'a', 'anlass' => 'auto']);
    pruefe(isset($d['id']), 'erste Speicherung');
    [, $d] = anfrage($B, 'POST', '/api/speichern.php', $basis + ['code' => 'b', 'anlass' => 'auto']);
    pruefe(($d['gedrosselt'] ?? false) === true, 'zweite sofort → gedrosselt', $d);
    sleep(1);
    usleep(200_000);
    [, $d] = anfrage($B, 'POST', '/api/speichern.php', $basis + ['code' => 'c', 'anlass' => 'manuell']);
    pruefe(isset($d['id']), 'manuell nach 1 s wieder erlaubt', $d);
    [, $d] = anfrage($B, 'GET', '/api/versionen.php', $basis);
    pruefe(count($d['versionen']) === 2, 'gedrosselte Speicherung wurde nicht abgelegt');
} finally {
    server_stoppen($server);
}

echo "\n$bestanden bestanden, $fehlgeschlagen fehlgeschlagen\n";
exit($fehlgeschlagen > 0 ? 1 : 0);
