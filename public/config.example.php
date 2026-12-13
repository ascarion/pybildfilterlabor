<?php
// Vorlage: nach config.php kopieren und anpassen.
// Empfohlen: config.php und data/ AUSSERHALB des Webroots ablegen,
// also in den Ordner über dem Ordner mit index.html.
return [
    // Passwort-Hash erzeugen mit:  php -r "echo password_hash('geheim', PASSWORD_DEFAULT);"
    'lehrer_passwort_hash' => '',

    // Kurscodes, die Schüler*innen eingeben (Kleinbuchstaben, Ziffern, - und _)
    'kurse'                => ['10a', '10b'],

    // SQLite-Datei; der Ordner muss für PHP beschreibbar sein
    'db_pfad'              => __DIR__ . '/data/bildlabor.sqlite',

    'max_code_bytes'       => 50000,  // größter Code pro Speicherung
    'max_versionen'        => 200,    // Versionen pro Codewort (ältere werden ausgedünnt)
    'drossel_sekunden'     => 5,      // höchstens eine automatische Speicherung in diesem Abstand
    'zeitzone'             => 'Europe/Berlin', // für Zeitangaben im Lehrkraft-Bereich
];
