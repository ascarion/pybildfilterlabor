<?php
// Gemeinsame Hilfen für api_test.php und lehrer_test.php
declare(strict_types=1);

const WEBROOT = __DIR__ . '/../public';

$fehlgeschlagen = 0;
$bestanden = 0;

function pruefe(bool $bedingung, string $name, mixed $info = null): void
{
    global $fehlgeschlagen, $bestanden;
    if ($bedingung) {
        $bestanden++;
        echo "  ✓ $name\n";
    } else {
        $fehlgeschlagen++;
        echo "  ✗ $name" . ($info !== null ? ': ' . json_encode($info, JSON_UNESCAPED_UNICODE) : '') . "\n";
    }
}

/** Startet php -S mit eigener Konfiguration und gibt [Basis-URL, Prozess, Temp-Ordner] zurück. */
function server_starten(array $konfig): array
{
    $tmp = sys_get_temp_dir() . '/bildlabor_test_' . bin2hex(random_bytes(4));
    mkdir($tmp . '/data', 0777, true);
    $konfig['db_pfad'] = $tmp . '/data/test.sqlite';
    file_put_contents($tmp . '/config.php', '<?php return ' . var_export($konfig, true) . ';');

    $port = 0;
    $sock = stream_socket_server('tcp://127.0.0.1:0');
    $port = (int)substr(strrchr(stream_socket_get_name($sock, false), ':'), 1);
    fclose($sock);

    $env = getenv() + ['BILDLABOR_CONFIG' => $tmp . '/config.php'];
    $env['BILDLABOR_CONFIG'] = $tmp . '/config.php';
    $proc = proc_open(
        [PHP_BINARY, '-S', "127.0.0.1:$port", '-t', WEBROOT],
        [1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']],
        $pipes,
        null,
        $env
    );
    $url = "http://127.0.0.1:$port";
    for ($i = 0; $i < 50; $i++) {
        if (@fsockopen('127.0.0.1', $port)) {
            break;
        }
        usleep(100_000);
    }
    return [$url, $proc, $tmp];
}

function server_stoppen(array $server): void
{
    [, $proc, $tmp] = $server;
    proc_terminate($proc);
    proc_close($proc);
    array_map('unlink', glob($tmp . '/data/*') ?: []);
    rmdir($tmp . '/data');
    unlink($tmp . '/config.php');
    rmdir($tmp);
}

/** HTTP-Anfrage; gibt [Status, JSON-Daten] zurück. */
function anfrage(string $basis, string $methode, string $pfad, array $daten = [], bool $json = true): array
{
    $optionen = ['method' => $methode, 'ignore_errors' => true, 'header' => ''];
    if ($methode === 'GET') {
        $pfad .= '?' . http_build_query($daten);
    } elseif ($json) {
        $optionen['header'] = "Content-Type: application/json\r\n";
        $optionen['content'] = json_encode($daten);
    } else {
        $optionen['header'] = "Content-Type: application/x-www-form-urlencoded\r\n";
        $optionen['content'] = http_build_query($daten);
    }
    $antwort = file_get_contents($basis . $pfad, false, stream_context_create(['http' => $optionen]));
    $header = antwort_header();
    preg_match('#HTTP/\S+ (\d+)#', $header[0] ?? '', $m);
    $kopf = implode("\n", $header);
    return [(int)($m[1] ?? 0), json_decode((string)$antwort, true), $kopf];
}


/** Header der letzten HTTP-Antwort (PHP 8.4+: http_get_last_response_headers). */
function antwort_header(): array
{
    return http_get_last_response_headers() ?? [];
}
