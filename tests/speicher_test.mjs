// Testet src/speicher.js unter Node gegen echte PHP-Server (php -S).
// Aufruf: npm run test:speicher   (dauert ca. 15 s wegen Drosselung)
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import assert from 'node:assert/strict';
import {
  einrichten, api, speicherErstellen, startstandErmitteln, standLesen, ApiFehler,
} from '../src/speicher.js';

const WEBROOT = new URL('../public', import.meta.url).pathname;
const warten = (ms) => new Promise((r) => setTimeout(r, ms));

// localStorage-Ersatz
const speicher = new Map();
einrichten({
  lokalerSpeicher: {
    getItem: (k) => (speicher.has(k) ? speicher.get(k) : null),
    setItem: (k, v) => speicher.set(k, String(v)),
    removeItem: (k) => speicher.delete(k),
  },
});

async function freierPort() {
  return new Promise((ok) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => ok(port));
    });
  });
}

async function serverStarten(drossel) {
  const ordner = mkdtempSync(join(tmpdir(), 'bildlabor_speicher_'));
  mkdirSync(join(ordner, 'data'));
  writeFileSync(join(ordner, 'config.php'), `<?php return ['kurse' => ['10a'], 'db_pfad' => '${ordner}/data/t.sqlite',
    'max_versionen' => 200, 'max_code_bytes' => 50000, 'drossel_sekunden' => ${drossel}];`);
  const port = await freierPort();
  const proc = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', WEBROOT], {
    env: { ...process.env, BILDLABOR_CONFIG: join(ordner, 'config.php') },
    stdio: 'ignore',
  });
  const basis = `http://127.0.0.1:${port}/api/`;
  for (let i = 0; i < 50; i++) {
    try { await fetch(basis + 'neu.php'); break; } catch { await warten(100); }
  }
  return { basis, stoppen: () => { proc.kill(); rmSync(ordner, { recursive: true, force: true }); } };
}

let fehlgeschlagen = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
  } catch (e) {
    fehlgeschlagen += 1;
    console.log(`  ✗ ${name}: ${e.message}`);
  }
}

async function versionen(kurs, cw) {
  return (await api.liste(kurs, cw)).versionen;
}

console.log('speicher_test (ohne Drosselung)');
let server = await serverStarten(0);
einrichten({ basis: server.basis });
try {
  const { codewort: cw } = await api.neu('10a');

  await test('neues Codewort hat noch keinen Stand', async () => {
    const s = await startstandErmitteln('10a', cw);
    assert.deepEqual(s, { code: null, serverCode: null, hochladen: false, offline: false });
  });

  await test('speichern + Status', async () => {
    const status = [];
    const sp = speicherErstellen({ kurs: '10a', codewort: cw, beiStatus: (s) => status.push(s.art) });
    const r = await sp.speichern('a = 1', 'auto');
    assert.ok(r.id);
    assert.deepEqual(status, ['speichert', 'gespeichert']);
    assert.equal(standLesen('10a', cw).ausstehend, false);
    assert.equal(sp.ausstehend, false);
    // gleicher Code wird gar nicht erst geschickt
    assert.equal((await sp.speichern('a = 1', 'filter', { filter: 'f' })).unveraendert, true);
    await sp.beenden();
  });

  await test('geaendert merkt lokal und meldet „ungespeichert“', async () => {
    const status = [];
    const sp = speicherErstellen({ kurs: '10a', codewort: cw, serverCode: 'a = 1', beiStatus: (s) => status.push(s.art) });
    sp.geaendert('a = 2');
    assert.deepEqual(status, ['ungespeichert']);
    assert.equal(standLesen('10a', cw).code, 'a = 2');
    assert.equal(standLesen('10a', cw).ausstehend, true);
    sp.geaendert('a = 1'); // zurück auf Serverstand
    assert.deepEqual(status, ['ungespeichert', 'gespeichert']);
    await sp.beenden();
  });

  await test('schnelle Speicherungen werden zusammengefasst', async () => {
    const sp = speicherErstellen({ kurs: '10a', codewort: cw, serverCode: 'a = 1' });
    const vorher = (await versionen('10a', cw)).length;
    await Promise.all([
      sp.speichern('b = 1', 'auto'),
      sp.speichern('b = 2', 'filter', { filter: 'grau' }),
      sp.speichern('b = 3', 'auto'),
    ]);
    const v = await versionen('10a', cw);
    assert.equal(v.length, vorher + 2, 'erste sofort, Rest zusammengefasst');
    assert.equal(v[0].anlass, 'filter');
    assert.equal(v[0].filter, 'grau');
    assert.equal((await api.version('10a', cw, v[0].id)).code, 'b = 3');
    await sp.beenden();
  });

  await test('manuell mit gleichem Code stuft hoch', async () => {
    const sp = speicherErstellen({ kurs: '10a', codewort: cw, serverCode: 'b = 3' });
    const r = await sp.speichern('b = 3', 'manuell', { notiz: 'fertig' });
    assert.equal(r.unveraendert, true);
    const v = await versionen('10a', cw);
    assert.equal(v[0].anlass, 'manuell');
    assert.equal(v[0].notiz, 'fertig');
    await sp.beenden();
  });

  await test('offline: lokal gesichert, später nachgeschoben', async () => {
    const status = [];
    const sp = speicherErstellen({ kurs: '10a', codewort: cw, serverCode: 'b = 3', beiStatus: (s) => status.push(s.art) });
    einrichten({ basis: 'http://127.0.0.1:9/api/' }); // nicht erreichbar
    const r = await sp.speichern('c = 1', 'auto');
    assert.equal(r.offline, true);
    assert.equal(status.at(-1), 'offline');
    assert.equal(standLesen('10a', cw).ausstehend, true);
    assert.equal(sp.ausstehend, true);
    sp.geaendert('c = 2'); // weiter tippen während offline
    einrichten({ basis: server.basis });
    sp.jetztVersuchen();
    for (let i = 0; i < 30 && status.at(-1) !== 'gespeichert'; i++) await warten(100);
    assert.equal(status.at(-1), 'gespeichert');
    assert.equal((await api.neueste('10a', cw)).code, 'c = 2');
    assert.equal(standLesen('10a', cw).ausstehend, false);
    await sp.beenden();
  });

  await test('Start: neuerer lokaler Stand gewinnt', async () => {
    speicher.set(`bildlabor.stand.10a.${cw}`, JSON.stringify({ code: 'lokal neu', geaendert: Date.now() + 60000, ausstehend: true }));
    const s = await startstandErmitteln('10a', cw);
    assert.equal(s.code, 'lokal neu');
    assert.equal(s.hochladen, true);
    assert.equal(s.serverCode, 'c = 2');
  });

  await test('Start: älterer lokaler Stand verliert', async () => {
    speicher.set(`bildlabor.stand.10a.${cw}`, JSON.stringify({ code: 'lokal alt', geaendert: Date.now() - 3600000, ausstehend: true }));
    const s = await startstandErmitteln('10a', cw);
    assert.equal(s.code, 'c = 2');
    assert.equal(s.hochladen, false);
  });

  await test('Start offline: lokaler Stand', async () => {
    einrichten({ basis: 'http://127.0.0.1:9/api/' });
    const s = await startstandErmitteln('10a', cw);
    einrichten({ basis: server.basis });
    assert.equal(s.offline, true);
    assert.equal(s.code, 'lokal alt');
  });

  await test('unbekanntes Codewort → ApiFehler 404 (kein Offline)', async () => {
    await assert.rejects(startstandErmitteln('10a', 'TIGER-BLAU-11'), (e) => e instanceof ApiFehler && e.status === 404);
    const status = [];
    const sp = speicherErstellen({ kurs: '10a', codewort: 'TIGER-BLAU-11', beiStatus: (s) => status.push(s.art) });
    await assert.rejects(sp.speichern('x', 'auto'), (e) => e.status === 404);
    assert.equal(status.at(-1), 'fehler');
  });

  await test('unbekannter Kurs → 403 mit deutscher Meldung', async () => {
    await assert.rejects(api.neu('9z'), (e) => e.status === 403 && /Kurs/.test(e.message));
  });
} finally {
  server.stoppen();
}

console.log('speicher_test (Drosselung 2 s)');
server = await serverStarten(2);
einrichten({ basis: server.basis });
try {
  const { codewort: cw } = await api.neu('10a');
  await test('gedrosselt → automatisch später gespeichert', async () => {
    const status = [];
    const sp = speicherErstellen({ kurs: '10a', codewort: cw, beiStatus: (s) => status.push(s.art) });
    await sp.speichern('d = 1', 'auto');
    const zweite = sp.speichern('d = 2', 'auto'); // wird gedrosselt und nach ~5 s wiederholt
    await warten(300);
    assert.equal(status.at(-1), 'ungespeichert');
    const r = await zweite;
    assert.ok(r.id);
    assert.equal((await api.neueste('10a', cw)).code, 'd = 2');
    await sp.beenden();
  });
  await test('wiederhergestellt wird nach ~1 s nachgeholt', async () => {
    const sp = speicherErstellen({ kurs: '10a', codewort: cw, serverCode: 'd = 2' });
    await warten(2100);
    await sp.speichern('e = 1', 'auto');
    const start = Date.now();
    const r = await sp.speichern('e = 2', 'wiederhergestellt');
    assert.ok(r.id);
    assert.ok(Date.now() - start < 3000, `dauerte ${Date.now() - start} ms`);
    await sp.beenden();
  });
} finally {
  server.stoppen();
}

if (fehlgeschlagen) {
  console.log(`speicher_test: ${fehlgeschlagen} fehlgeschlagen`);
  process.exit(1);
}
console.log('speicher_test: alle Prüfungen bestanden');
