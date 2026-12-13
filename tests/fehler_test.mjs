// Typische Schülerfehler: echtes Pyodide -> labor.py -> fehler.js
// Aufruf: npm run test:fehler
import { loadPyodide } from 'pyodide';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { fehlerAufbereiten } from '../src/fehler.js';

const P = new URL('../python/', import.meta.url);
const py = await loadPyodide();
py.setStdin({ error: true });
for (const f of ['bildlib', 'filtererkennung', 'labor']) {
  py.FS.writeFile(`/home/pyodide/${f}.py`, readFileSync(new URL(`${f}.py`, P), 'utf8'));
}
const labor = py.pyimport('labor');
const px = new Uint8Array(4 * 3 * 2);

function lauf(code, filter = 'f') {
  const p = labor.ausfuehren(code, filter, 3, 2, px);
  const r = p.toJs({ dict_converter: Object.fromEntries });
  p.destroy();
  assert.ok(r.fehler, `kein Fehler bei:\n${code}`);
  return fehlerAufbereiten(r.fehler, code);
}

const FAELLE = [
  {
    name: 'IndexError aus pixel()',
    code: 'def f(bild):\n    p = bild.pixel(3, 0)\n',
    zeile: 2, hinweis: /im_bild/, text: [/Zeile 2, in f:\n {4}p = bild\.pixel\(3, 0\)/, /außerhalb des Bildes/],
    nicht: [/bildlib/, /labor/, /Traceback/],
  },
  {
    name: 'Fehler in Hilfsfunktion: ganze Aufrufkette',
    code: 'def hilfe(b, x):\n    return b.pixel(x, 9)\n\ndef f(bild):\n    hilfe(bild, 0)\n',
    zeile: 2, text: [/Zeile 5, in f:[\s\S]*Zeile 2, in hilfe:/],
  },
  {
    name: 'NameError',
    code: 'def f(bild):\n    for p in bild.alle_pixel():\n        p.rot = wert\n',
    zeile: 3, hinweis: /‚wert‘ ist unbekannt/,
  },
  {
    name: 'AttributeError bei Pixel',
    code: 'def f(bild):\n    bild.pixel(0, 0).green = 3\n',
    zeile: 2, hinweis: /rot, gruen, blau/,
  },
  {
    name: 'x nur lesen',
    code: 'def f(bild):\n    bild.pixel(0, 0).x = 3\n',
    zeile: 2, hinweis: /nur lesen/,
  },
  {
    name: 'AttributeError bei Bild',
    code: 'def f(bild):\n    print(bild.width)\n',
    zeile: 2, hinweis: /breite, hoehe/,
  },
  {
    name: 'range mit float',
    code: 'def f(bild):\n    for x in range(bild.breite / 2):\n        pass\n',
    zeile: 2, hinweis: /\/\/ statt \//,
  },
  {
    name: 'Koordinate float',
    code: 'def f(bild):\n    bild.pixel(bild.breite / 2, 0)\n',
    zeile: 2, text: [/ganze Zahlen/],
  },
  {
    name: 'SyntaxError: fehlender Doppelpunkt',
    code: 'def f(bild):\n    for p in bild.alle_pixel()\n        p.rot = 0\n',
    zeile: 2, hinweis: /Doppelpunkt/, text: [/Zeile 2:\n {4} {4}for p in bild\.alle_pixel\(\)\n {4} +\^/],
  },
  {
    name: 'IndentationError',
    code: 'def f(bild):\n    a = 1\n      b = 2\n',
    zeile: 3, hinweis: /Einrückung/,
  },
  {
    name: 'Fehler außerhalb einer Funktion',
    code: 'x = 1 / 0\n\ndef f(bild):\n    pass\n',
    zeile: 1, hinweis: /durch 0/, text: [/außerhalb einer Funktion/],
  },
  {
    name: 'Falsche Rückgabe zeigt auf def',
    code: '# Kommentar\n\ndef f(bild):\n    return 3\n',
    zeile: 3, text: [/Im Filter ab Zeile 3/, /hat int zurückgegeben/],
  },
  {
    name: 'input()',
    code: 'def f(bild):\n    input("Wert?")\n',
    zeile: 2, text: [/RuntimeError: input\(\) gibt es/],
  },
  {
    name: 'Rekursion',
    code: 'def f(bild):\n    f(bild)\n',
    zeile: 2, hinweis: /Abbruchbedingung/,
  },
  {
    name: 'Filter verschwunden',
    code: 'def g(bild):\n    pass\n',
    zeile: null, text: [/gibt es im Code nicht mehr/],
  },
];

let fehlgeschlagen = 0;
for (const fall of FAELLE) {
  try {
    const e = lauf(fall.code);
    assert.equal(e.zeile, fall.zeile, 'Zeile');
    if (fall.hinweis) assert.match(e.hinweis ?? '', fall.hinweis, 'Hinweis');
    for (const t of fall.text ?? []) assert.match(e.text, t, 'Text');
    for (const t of fall.nicht ?? []) assert.doesNotMatch(e.text, t, 'Text');
    console.log(`  ✓ ${fall.name}`);
  } catch (err) {
    fehlgeschlagen += 1;
    console.log(`  ✗ ${fall.name}: ${err.message}`);
  }
}
if (fehlgeschlagen) {
  console.log(`fehler_test: ${fehlgeschlagen} von ${FAELLE.length} fehlgeschlagen`);
  process.exit(1);
}
console.log(`fehler_test: alle ${FAELLE.length} Fälle bestanden`);
