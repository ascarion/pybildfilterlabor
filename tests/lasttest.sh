#!/usr/bin/env bash
# Lasttest: N Schüler*innen speichern gleichzeitig (wie ein Kurs im Unterricht).
# Aufruf: tests/lasttest.sh <URL> <Kurs> [Clients=25] [Runden=4]
# Beispiel: tests/lasttest.sh https://bildlabor.example.de 10a
# Achtung: legt echte Codewörter im Kurs an – danach im Lehrkraft-Bereich löschen
# oder einen eigenen Testkurs (z. B. "test") in config.php verwenden.
set -u
URL=${1:?URL fehlt}; KURS=${2:?Kurs fehlt}; CLIENTS=${3:-25}; RUNDEN=${4:-4}
API="${URL%/}/api"
# Nur Verbindungsfehler wiederholen (wie das Frontend), keine Server-Antworten
CURL=(curl -sk --retry 3 --retry-connrefused --retry-delay 1 -H 'Content-Type: application/json')

client() {
  local nr=$1 cw ok=0 antwort
  cw=$("${CURL[@]}" -X POST -d "{\"kurs\":\"$KURS\"}" "$API/neu.php" | sed -n 's/.*"codewort":"\([^"]*\)".*/\1/p')
  if [[ -z $cw ]]; then echo "client $nr: kein Codewort"; return; fi
  for ((r = 1; r <= RUNDEN; r++)); do
    antwort=$("${CURL[@]}" -X POST \
      -d "{\"kurs\":\"$KURS\",\"codewort\":\"$cw\",\"code\":\"# Runde $r\\nx = $RANDOM\\n\",\"anlass\":\"auto\"}" \
      "$API/speichern.php")
    if [[ $antwort == *'"id"'* ]]; then ok=$((ok + 1)); else echo "client $nr Runde $r: $antwort"; fi
    # Abstand größer als die Drosselung (5 s)
    ((r < RUNDEN)) && sleep "5.$((RANDOM % 9))"
  done
  echo "client $nr: $cw $ok/$RUNDEN"
}

start=$(date +%s)
for ((i = 1; i <= CLIENTS; i++)); do client "$i" & done | tee /dev/stderr | grep -c " $RUNDEN/$RUNDEN$" | {
  read -r voll
  echo "----"
  echo "$voll von $CLIENTS Clients haben alle $RUNDEN Speicherungen geschafft ($(( $(date +%s) - start )) s)."
  [[ $voll -eq $CLIENTS ]]
}
