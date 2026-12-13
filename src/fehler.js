// Fehlermeldungen für Schüler*innen aufbereiten:
// Traceback auf den eigenen Code kürzen und deutsche Hinweise ergänzen.

const SYNTAXFEHLER = new Set(['SyntaxError', 'IndentationError', 'TabError']);

/**
 * Hinweise in Prüfreihenfolge: der erste passende gewinnt.
 * passt(info) -> bool, text(info) -> string
 */
const HINWEISE = [
  {
    passt: (f) => f.fehlertyp === 'IndentationError' || f.fehlertyp === 'TabError',
    text: () =>
      'Prüfe die Einrückung: Alles innerhalb einer Funktion/Schleife muss gleich weit eingerückt sein (4 Leerzeichen).',
  },
  {
    passt: (f) => f.fehlertyp === 'SyntaxError',
    text: () =>
      'Python versteht diese Zeile nicht. Häufig: fehlender Doppelpunkt nach for/if/def oder fehlende Klammer.',
  },
  {
    passt: (f) => f.fehlertyp === 'NameError',
    text: (f) => {
      const name = /name '(\w+)' is not defined/.exec(f.meldung)?.[1];
      return name
        ? `Der Name ‚${name}‘ ist unbekannt. Tippfehler? Variable vorher festgelegt?`
        : 'Ein Name ist unbekannt. Tippfehler? Variable vorher festgelegt?';
    },
  },
  {
    passt: (f) => f.fehlertyp === 'IndexError' && f.meldung.includes('außerhalb des Bildes'),
    text: () => 'Die Koordinate liegt außerhalb des Bildes. Tipp: bild.im_bild(x, y) prüft das vorher.',
  },
  {
    passt: (f) => f.fehlertyp === 'IndexError',
    text: () => 'Der Index ist zu groß oder zu klein. Prüfe die Länge der Liste.',
  },
  {
    passt: (f) => f.fehlertyp === 'AttributeError' && /property '(x|y)' of 'Pixel'/.test(f.meldung),
    text: () => 'x und y eines Pixels kann man nur lesen. Ändere stattdessen rot, gruen, blau oder farbe.',
  },
  {
    passt: (f) => f.fehlertyp === 'AttributeError' && f.meldung.includes("'Pixel'"),
    text: () => 'Pixel haben die Eigenschaften rot, gruen, blau, farbe, x, y.',
  },
  {
    passt: (f) => f.fehlertyp === 'AttributeError' && f.meldung.includes("'Bild'"),
    text: () => 'Ein Bild hat breite, hoehe, pixel(x, y), alle_pixel(), kopie(), im_bild(x, y) und Bild.neu(…).',
  },
  {
    passt: (f) => f.fehlertyp === 'TypeError' && /cannot be interpreted as an integer|range/.test(f.meldung),
    text: () => 'range() braucht ganze Zahlen – nutze // statt /.',
  },
  {
    passt: (f) => f.fehlertyp === 'TypeError' && /missing 1 required positional argument: 'bild'/.test(f.meldung),
    text: () => 'Beim Aufruf fehlt das Bild, z. B. invertieren(bild) statt invertieren().',
  },
  {
    passt: (f) => f.fehlertyp === 'ZeroDivisionError',
    text: () => 'Hier wird durch 0 geteilt. Prüfe den Wert hinter / oder //.',
  },
  {
    passt: (f) => f.fehlertyp === 'RecursionError',
    text: () => 'Eine Funktion ruft sich immer wieder selbst auf. Fehlt eine Abbruchbedingung?',
  },
];

function hinweisFinden(info) {
  return HINWEISE.find((h) => h.passt(info))?.text(info) ?? null;
}

function ortBeschreiben(funktion) {
  return funktion === '<module>' ? 'außerhalb einer Funktion' : `in ${funktion}`;
}

function syntaxfehlerText(info, codezeilen) {
  const quelle = (info.text ?? codezeilen[info.zeile - 1] ?? '').replace(/\n$/, '');
  const zeilen = [`Zeile ${info.zeile}:`, `    ${quelle}`];
  if (info.spalte > 0) zeilen.push(`    ${' '.repeat(info.spalte - 1)}^`);
  zeilen.push(`${info.fehlertyp}: ${info.meldung}`);
  return zeilen.join('\n');
}

function laufzeitfehlerText(info, codezeilen) {
  const eigene = (info.rahmen ?? []).filter((r) => r.datei === 'code');
  const zeilen = [];
  for (const r of eigene) {
    zeilen.push(`Zeile ${r.zeile}, ${ortBeschreiben(r.funktion)}:`);
    zeilen.push(`    ${(codezeilen[r.zeile - 1] ?? '').trim()}`);
  }
  if (eigene.length === 0 && info.zeile) {
    zeilen.push(`Im Filter ab Zeile ${info.zeile}:`);
  }
  zeilen.push(`${info.fehlertyp}: ${info.meldung}`);
  return zeilen.join('\n');
}

/**
 * @param {object} info Fehlerdaten aus labor.py (fehlertyp, meldung, rahmen, zeile, …)
 * @param {string} code der ausgeführte Code (für die Quelltextzeilen)
 * @returns {{text: string, zeile: number|null, hinweis: string|null}}
 */
export function fehlerAufbereiten(info, code) {
  const codezeilen = code.split('\n');
  const text = SYNTAXFEHLER.has(info.fehlertyp)
    ? syntaxfehlerText(info, codezeilen)
    : laufzeitfehlerText(info, codezeilen);
  return { text, zeile: info.zeile ?? null, hinweis: hinweisFinden(info) };
}
