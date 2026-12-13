// Test des zeilenbasierten Diffs für den Lehrkraft-Bereich. Aufruf: node tests/diff_test.mjs
import assert from 'node:assert/strict';
import { zeilenDiff } from '../src/diff.js';

const kurz = (alt, neu) => zeilenDiff(alt, neu).map((s) => `${{ gleich: ' ', weg: '-', neu: '+' }[s.art]}${s.text}`);

// identisch
assert.deepEqual(kurz(['a', 'b'], ['a', 'b']), [' a', ' b']);
// Zeile geändert: erst weg, dann neu
assert.deepEqual(kurz(['a', 'b', 'c'], ['a', 'X', 'c']), [' a', '-b', '+X', ' c']);
// eingefügt und gelöscht
assert.deepEqual(kurz(['a', 'c'], ['a', 'b', 'c']), [' a', '+b', ' c']);
assert.deepEqual(kurz(['a', 'b', 'c'], ['a', 'c']), [' a', '-b', ' c']);
// leer
assert.deepEqual(kurz([], ['x']), ['+x']);
assert.deepEqual(kurz(['x'], []), ['-x']);
// Zeilennummern
const d = zeilenDiff(['a', 'b', 'c', 'd'], ['a', 'c', 'd', 'e']);
assert.deepEqual(d.map((s) => [s.art, s.alt, s.neu]), [
  ['gleich', 1, 1], ['weg', 2, undefined], ['gleich', 3, 2], ['gleich', 4, 3], ['neu', undefined, 4],
]);
// Eigenschaft: alt aus gleich+weg, neu aus gleich+neu rekonstruierbar (Zufallstests)
for (let t = 0; t < 300; t++) {
  const zufall = () => Array.from({ length: Math.floor(Math.random() * 12) }, () => 'abcd'[Math.floor(Math.random() * 4)]);
  const alt = zufall();
  const neu = zufall();
  const s = zeilenDiff(alt, neu);
  assert.deepEqual(s.filter((x) => x.art !== 'neu').map((x) => x.text), alt);
  assert.deepEqual(s.filter((x) => x.art !== 'weg').map((x) => x.text), neu);
}
// Größe: 1000 Zeilen mit Änderungen in der Mitte bleiben schnell
const gross = Array.from({ length: 1000 }, (_, i) => `zeile ${i}`);
const geaendert = [...gross];
geaendert.splice(500, 10, 'neu 1', 'neu 2');
const start = performance.now();
const r = zeilenDiff(gross, geaendert);
assert.equal(r.filter((x) => x.art === 'weg').length, 10);
assert.ok(performance.now() - start < 200);
console.log('diff_test: alle Prüfungen bestanden');
