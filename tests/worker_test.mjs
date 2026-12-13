// Testet python/labor.py so, wie der Worker es nutzt – mit echtem Pyodide unter Node.
// Aufruf: npm run test:worker
import { loadPyodide } from 'pyodide';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const P = new URL('../python/', import.meta.url);
const lesen = (f) => readFileSync(new URL(f, P), 'utf8');

const py = await loadPyodide();
const ausgabe = [];
py.setStdout({ batched: (t) => ausgabe.push(t) });
const irq = new Uint8Array(new SharedArrayBuffer(1));
py.setInterruptBuffer(irq);
for (const f of ['bildlib', 'filtererkennung', 'labor']) py.FS.writeFile(`/home/pyodide/${f}.py`, lesen(`${f}.py`));
const labor = py.pyimport('labor');
const js = (p) => { const w = p.toJs({ dict_converter: Object.fromEntries }); p.destroy(); return w; };
const vorlage = lesen('vorlage.py');
const px = new Uint8Array([10, 20, 30, 0, 200, 100, 0, 255]);

const a = js(labor.analysieren(vorlage));
assert.deepEqual(a.filter.map((f) => f.name), ['invertieren', 'weichzeichnen']);

const s = js(labor.analysieren('def f(bild)\n    pass\n'));
assert.equal(s.syntaxfehler.fehlertyp, 'SyntaxError');
assert.equal(s.syntaxfehler.zeile, 1);

let r = js(labor.ausfuehren(vorlage + '\nprint("hallo")\n', 'invertieren', 2, 1, px));
assert.ok(r.pixel instanceof Uint8Array);
assert.deepEqual(Array.from(r.pixel), [245, 235, 225, 255, 55, 155, 255, 255]);
assert.deepEqual(ausgabe, ['hallo']);

r = js(labor.ausfuehren('def f(bild):\n    bild.pixel(5, 0)\n', 'f', 2, 1, px));
assert.equal(r.fehler.fehlertyp, 'IndexError');
assert.equal(r.fehler.zeile, 2);

r = js(labor.ausfuehren('def f(bild):\n    return Bild.neu(3, 4)\n', 'f', 2, 1, px));
assert.equal(r.breite, 3);
assert.equal(r.hoehe, 4);

r = js(labor.ausfuehren(vorlage, 'gibtsnicht', 2, 1, px));
assert.equal(r.fehler.fehlertyp, 'NameError');

irq[0] = 2; // Abbruchsignal (im Browser setzt es der Hauptthread)
r = js(labor.ausfuehren('def f(bild):\n    while True:\n        pass\n', 'f', 2, 1, px));
assert.equal(r.abgebrochen, true);

console.log('worker_test: alle Prüfungen bestanden');
