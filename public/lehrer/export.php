<?php
// Lehrkraft: Export eines Kurses als ZIP (neueste Version je Codewort als .py) oder CSV (alle Versionen)
declare(strict_types=1);
require __DIR__ . '/gemeinsam.php';

anmeldung_erforderlich();

$kurs = kurs_param();
$format = $_GET['format'] ?? '';
if ($kurs === null || !in_array($format, ['zip', 'csv'], true)) {
    weiterleiten('index.php', 'Export nicht möglich: unbekannter Kurs oder Format.');
}
$datum = date('Y-m-d');
$dateiname_kurs = preg_replace('/[^a-z0-9_-]/', '_', $kurs);

if ($format === 'zip') {
    $st = db()->prepare(
        'SELECT v.codewort, v.code, v.erstellt FROM versionen v
         WHERE v.kurs = ? AND v.id = (SELECT MAX(id) FROM versionen WHERE kurs = v.kurs AND codewort = v.codewort)
         ORDER BY v.codewort'
    );
    $st->execute([$kurs]);
    $zip = new EinfachesZip();
    foreach ($st as $z) {
        $kopf = "# Codewort: {$z['codewort']} · Kurs: {$kurs} · Stand: " . ortszeit($z['erstellt']) . "\n";
        $zip->datei("{$dateiname_kurs}/{$z['codewort']}.py", $kopf . $z['code'], strtotime($z['erstellt'] . ' UTC'));
    }
    $daten = $zip->fertig();
    header('Content-Type: application/zip');
    header("Content-Disposition: attachment; filename=\"bildlabor_{$dateiname_kurs}_{$datum}.zip\"");
    header('Content-Length: ' . strlen($daten));
    echo $daten;
    exit;
}

// CSV: Semikolon und UTF-8 mit BOM, damit Excel es direkt richtig öffnet
header('Content-Type: text/csv; charset=utf-8');
header("Content-Disposition: attachment; filename=\"bildlabor_{$dateiname_kurs}_{$datum}.csv\"");
$aus = fopen('php://output', 'w');
fwrite($aus, "\xEF\xBB\xBF");
fputcsv($aus, ['id', 'kurs', 'codewort', 'zeit', 'anlass', 'filter', 'notiz', 'zeilen', 'code'], ';', '"', '');
$st = db()->prepare('SELECT id, codewort, erstellt, anlass, filter, notiz, code FROM versionen WHERE kurs = ? ORDER BY codewort, id');
$st->execute([$kurs]);
foreach ($st as $z) {
    fputcsv($aus, array_map('csv_sicher', [
        $z['id'], $kurs, $z['codewort'], ortszeit($z['erstellt'], 'Y-m-d H:i:s'), $z['anlass'],
        $z['filter'] ?? '', $z['notiz'] ?? '', substr_count($z['code'], "\n") + 1, $z['code'],
    ]), ';', '"', '');
}
fclose($aus);

/** Schutz vor Formel-Injection in Tabellenprogrammen (Zellen, die mit = + - @ beginnen). */
function csv_sicher(mixed $wert): string
{
    $wert = (string)$wert;
    return preg_match('/^[=+\-@\t\r]/', $wert) ? "'" . $wert : $wert;
}

/** Minimaler ZIP-Schreiber (Deflate, falls zlib vorhanden) – ohne die zip-Erweiterung. */
final class EinfachesZip
{
    private string $daten = '';
    private string $verzeichnis = '';
    private int $anzahl = 0;

    public function datei(string $name, string $inhalt, int $zeit): void
    {
        $crc = crc32($inhalt);
        $gepackt = function_exists('gzdeflate') ? gzdeflate($inhalt, 6) : false;
        [$methode, $nutzdaten] = $gepackt !== false ? [8, $gepackt] : [0, $inhalt];
        [$dos_zeit, $dos_datum] = self::dos_zeit($zeit);
        $flags = 0x0800; // Dateinamen in UTF-8

        $kopf = pack('vvvvvVVVvv', 20, $flags, $methode, $dos_zeit, $dos_datum, $crc,
            strlen($nutzdaten), strlen($inhalt), strlen($name), 0);
        $versatz = strlen($this->daten);
        $this->daten .= "PK\x03\x04" . $kopf . $name . $nutzdaten;
        $this->verzeichnis .= "PK\x01\x02" . pack('v', 20) . $kopf . pack('vvvVV', 0, 0, 0, 0, $versatz) . $name;
        $this->anzahl++;
    }

    public function fertig(): string
    {
        return $this->daten . $this->verzeichnis . "PK\x05\x06"
            . pack('vvvvVVv', 0, 0, $this->anzahl, $this->anzahl, strlen($this->verzeichnis), strlen($this->daten), 0);
    }

    private static function dos_zeit(int $zeit): array
    {
        $t = getdate($zeit);
        return [
            ($t['hours'] << 11) | ($t['minutes'] << 5) | intdiv($t['seconds'], 2),
            (max(0, $t['year'] - 1980) << 9) | ($t['mon'] << 5) | $t['mday'],
        ];
    }
}
