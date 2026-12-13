<?php
// Test des Lehrkraft-Bereichs: Login, Sperre, CSRF, Übersicht, Escaping, Export, Löschen.
// Aufruf: php tests/lehrer_test.php
declare(strict_types=1);
require __DIR__ . '/hilfen.php';

$fehlgeschlagen = 0;
$bestanden = 0;

/** Einfacher Browser mit Cookie-Speicher, folgt keinen Weiterleitungen. */
final class Browser
{
    private array $cookies = [];
    public string $ersterCookie = '';

    public function __construct(private string $basis) {}

    /** @return array{0:int,1:string,2:array<string,string>} Status, Inhalt, Header (klein) */
    public function los(string $methode, string $pfad, array $daten = []): array
    {
        $kopf = '';
        if ($this->cookies) {
            $kopf .= 'Cookie: ' . implode('; ', array_map(fn($k, $v) => "$k=$v", array_keys($this->cookies), $this->cookies)) . "\r\n";
        }
        $optionen = ['method' => $methode, 'ignore_errors' => true, 'follow_location' => 0];
        if ($methode === 'POST') {
            $kopf .= "Content-Type: application/x-www-form-urlencoded\r\n";
            $optionen['content'] = http_build_query($daten);
        }
        $optionen['header'] = $kopf;
        $inhalt = (string)file_get_contents($this->basis . $pfad, false, stream_context_create(['http' => $optionen]));
        $header = [];
        $status = 0;
        foreach (antwort_header() as $zeile) {
            if (preg_match('#^HTTP/\S+ (\d+)#', $zeile, $m)) {
                $status = (int)$m[1];
            } elseif (str_contains($zeile, ':')) {
                [$name, $wert] = explode(':', $zeile, 2);
                $name = strtolower(trim($name));
                $header[$name] = trim($wert);
                if ($name === 'set-cookie' && $this->ersterCookie === '') {
                    $this->ersterCookie = trim($wert);
                }
                if ($name === 'set-cookie' && preg_match('/^([^=]+)=([^;]*)/', trim($wert), $c)) {
                    $this->cookies[$c[1]] = $c[2];
                }
            }
        }
        return [$status, $inhalt, $header];
    }

    public function csrf(string $pfad = '/lehrer/index.php'): string
    {
        [, $html] = $this->los('GET', $pfad);
        preg_match('/name="csrf" value="([0-9a-f]+)"/', $html, $m);
        return $m[1] ?? '';
    }
}

$konfig = [
    'lehrer_passwort_hash' => password_hash('geheim', PASSWORD_DEFAULT),
    'kurse'                => ['10a', '10b'],
    'max_code_bytes'       => 50000,
    'max_versionen'        => 200,
    'drossel_sekunden'     => 0,
];

echo "Lehrkraft-Test\n";
$server = server_starten($konfig);
$B = $server[0];
try {
    // Testdaten über die API anlegen
    $cw = anfrage($B, 'POST', '/api/neu.php', ['kurs' => '10a'])[1]['codewort'];
    $cw2 = anfrage($B, 'POST', '/api/neu.php', ['kurs' => '10a'])[1]['codewort'];
    $boese = "def grau(bild):\n    \"\"\"</script><script>alert(1)</script>\"\"\"\n    pass\n\ndef _hilfe(bild):\n    pass\n\ndef kanten(bild):\n    pass\n";
    anfrage($B, 'POST', '/api/speichern.php', ['kurs' => '10a', 'codewort' => $cw, 'code' => "def grau(bild):\n    pass\n", 'anlass' => 'auto']);
    anfrage($B, 'POST', '/api/speichern.php', ['kurs' => '10a', 'codewort' => $cw, 'code' => $boese, 'anlass' => 'manuell', 'notiz' => '<img src=x onerror=alert(2)>']);
    anfrage($B, 'POST', '/api/speichern.php', ['kurs' => '10a', 'codewort' => $cw2, 'code' => "x = '=SUMME(A1)'\n", 'anlass' => 'auto']);

    $b = new Browser($B);

    // --- Zugriffsschutz ---------------------------------------------------------
    foreach (['/lehrer/ansicht.php?kurs=10a&codewort=' . $cw, '/lehrer/export.php?kurs=10a&format=csv'] as $pfad) {
        [$s, $html, $h] = $b->los('GET', $pfad);
        pruefe($s === 302 && ($h['location'] ?? '') === 'index.php' && !str_contains($html, 'grau'), "ohne Login gesperrt: $pfad", [$s, $h['location'] ?? null]);
    }
    [$s, $html] = $b->los('GET', '/lehrer/index.php');
    pruefe($s === 200 && str_contains($html, 'type="password"') && !str_contains($html, $cw), 'Login-Seite ohne Daten');
    $cookie = $b->ersterCookie;
    pruefe(stripos($cookie, 'httponly') !== false && stripos($cookie, 'samesite=strict') !== false, 'Cookie HttpOnly + SameSite=Strict', $cookie);

    // --- CSRF ---------------------------------------------------------------------
    [$s] = $b->los('POST', '/lehrer/index.php', ['aktion' => 'anmelden', 'passwort' => 'geheim']);
    pruefe($s === 400, 'Login ohne CSRF-Token abgewiesen');

    // --- Brute-Force-Bremse ------------------------------------------------------
    for ($i = 1; $i <= 5; $i++) {
        $b->los('POST', '/lehrer/index.php', ['aktion' => 'anmelden', 'passwort' => "falsch$i", 'csrf' => $b->csrf()]);
    }
    [, $html] = $b->los('GET', '/lehrer/index.php');
    pruefe(str_contains($html, 'gesperrt') || str_contains($html, 'Fehlversuche'), 'nach 5 Fehlversuchen gesperrt');
    $b->los('POST', '/lehrer/index.php', ['aktion' => 'anmelden', 'passwort' => 'geheim', 'csrf' => $b->csrf()]);
    [, $html] = $b->los('GET', '/lehrer/index.php');
    pruefe(str_contains($html, 'Zu viele Fehlversuche') && !str_contains($html, $cw), 'auch richtiges Passwort während der Sperre abgewiesen');

    // Sperre in der Datenbank zurücksetzen, statt 60 s zu warten
    $db = new PDO('sqlite:' . $server[2] . '/data/test.sqlite');
    $db->exec('UPDATE login_sperre SET gesperrt_bis = 0');
    $db = null;

    [$s, , $h] = $b->los('POST', '/lehrer/index.php', ['aktion' => 'anmelden', 'passwort' => 'geheim', 'csrf' => $b->csrf()]);
    pruefe($s === 303, 'Login mit richtigem Passwort', $s);

    // --- Übersicht ----------------------------------------------------------------
    [$s, $html] = $b->los('GET', '/lehrer/index.php?kurs=10a');
    pruefe($s === 200 && str_contains($html, $cw) && str_contains($html, $cw2), 'Übersicht zeigt Codewörter');
    pruefe(str_contains($html, 'grau, kanten') && !str_contains($html, '_hilfe'), 'Filternamen aus neuestem Code (ohne _hilfe)');
    pruefe(preg_match('#<td data-wert="2">2</td>#', $html) === 1, 'Anzahl Versionen/Filter');
    [, $html] = $b->los('GET', '/lehrer/index.php?kurs=10b');
    pruefe(!str_contains($html, $cw), 'anderer Kurs zeigt andere Daten');

    // --- Ansicht und Escaping -----------------------------------------------------
    [$s, $html] = $b->los('GET', '/lehrer/ansicht.php?kurs=10a&codewort=' . strtolower($cw));
    pruefe($s === 200 && str_contains($html, 'id="versionsdaten"'), 'Ansicht (Codewort klein geschrieben)');
    pruefe(!str_contains($html, '<script>alert(1)') && !str_contains($html, '</script><script>'), 'kein Script-Ausbruch aus dem Schülercode');
    pruefe(!str_contains($html, '<img src=x'), 'Notiz wird escaped');
    preg_match('#<script type="application/json" id="versionsdaten">(.*?)</script>#s', $html, $m);
    $daten = json_decode($m[1] ?? '', true);
    pruefe(is_array($daten) && count($daten) === 2 && $daten[0]['code'] === $boese, 'Versionsdaten vollständig und unverändert');

    [$s, , $h] = $b->los('GET', '/lehrer/ansicht.php?kurs=10a&codewort=' . urlencode("X' OR 1=1"));
    pruefe($s === 303, 'ungültiges Codewort → zurück zur Übersicht');

    // --- Export -------------------------------------------------------------------
    [$s, $zip, $h] = $b->los('GET', '/lehrer/export.php?kurs=10a&format=zip');
    pruefe($s === 200 && ($h['content-type'] ?? '') === 'application/zip', 'ZIP-Export');
    $zipdatei = $server[2] . '/data/export.zip';
    file_put_contents($zipdatei, $zip);
    if (class_exists(ZipArchive::class)) {
        $za = new ZipArchive();
        $offen = $za->open($zipdatei, ZipArchive::CHECKCONS);
        pruefe($offen === true && $za->numFiles === 2, 'ZIP ist gültig und enthält 2 Dateien', $offen);
        $inhalt = $offen === true ? $za->getFromName("10a/$cw.py") : false;
        pruefe($inhalt !== false && str_ends_with($inhalt, $boese) && str_starts_with($inhalt, "# Codewort: $cw"), 'ZIP: neueste Version mit Kopfzeile');
        if ($offen === true) {
            $za->close();
        }
    }
    unlink($zipdatei);

    [$s, $csv, $h] = $b->los('GET', '/lehrer/export.php?kurs=10a&format=csv');
    pruefe($s === 200 && str_starts_with($csv, "\xEF\xBB\xBFid;kurs;codewort"), 'CSV-Export mit BOM und Kopfzeile');
    $f = fopen('php://memory', 'r+');
    fwrite($f, substr($csv, 3));
    rewind($f);
    $zeilen = [];
    while (($z = fgetcsv($f, null, ';', '"', '')) !== false) {
        $zeilen[] = $z;
    }
    pruefe(count($zeilen) === 4, 'CSV: Kopf + 3 Versionen', count($zeilen));
    $code_spalte = array_column(array_slice($zeilen, 1), 8);
    pruefe(in_array($boese, $code_spalte, true), 'CSV: mehrzeiliger Code bleibt erhalten');

    [$s] = $b->los('GET', '/lehrer/export.php?kurs=9z&format=zip');
    pruefe($s === 303, 'Export für unbekannten Kurs abgewiesen');

    // --- Löschen ------------------------------------------------------------------
    [$s] = $b->los('POST', '/lehrer/index.php', ['aktion' => 'codewort_loeschen', 'kurs' => '10a', 'codewort' => $cw2]);
    pruefe($s === 400, 'Löschen ohne CSRF abgewiesen');
    [$s] = $b->los('POST', '/lehrer/index.php', ['aktion' => 'codewort_loeschen', 'kurs' => '10a', 'codewort' => $cw2, 'csrf' => $b->csrf()]);
    [, $html] = $b->los('GET', '/lehrer/index.php?kurs=10a');
    pruefe($s === 303 && str_contains($html, 'gelöscht') && !str_contains($html, "codewort=$cw2"), 'Codewort gelöscht');
    [$s] = anfrage($B, 'GET', '/api/versionen.php', ['kurs' => '10a', 'codewort' => $cw2]);
    pruefe($s === 404, 'gelöschtes Codewort ist auch für die API weg');

    $b->los('POST', '/lehrer/index.php', ['aktion' => 'kurs_loeschen', 'kurs' => '10a', 'bestaetigung' => '10b', 'csrf' => $b->csrf()]);
    [$s, $d] = anfrage($B, 'GET', '/api/versionen.php', ['kurs' => '10a', 'codewort' => $cw]);
    pruefe($s === 200 && count($d['versionen']) === 2, 'Kurs löschen mit falscher Bestätigung: nichts gelöscht');
    $b->los('POST', '/lehrer/index.php', ['aktion' => 'kurs_loeschen', 'kurs' => '10a', 'bestaetigung' => '10a', 'csrf' => $b->csrf()]);
    [$s] = anfrage($B, 'GET', '/api/versionen.php', ['kurs' => '10a', 'codewort' => $cw]);
    pruefe($s === 404, 'Kurs mit allen Daten gelöscht');

    // --- Abmelden -----------------------------------------------------------------
    $b->los('POST', '/lehrer/index.php', ['aktion' => 'abmelden', 'csrf' => $b->csrf()]);
    [$s] = $b->los('GET', '/lehrer/export.php?kurs=10b&format=csv');
    pruefe($s === 302, 'nach Abmelden wieder gesperrt');
} finally {
    server_stoppen($server);
}

echo "\n$bestanden bestanden, $fehlgeschlagen fehlgeschlagen\n";
exit($fehlgeschlagen > 0 ? 1 : 0);
