// Schüleroberfläche: Editor, Bilder, Filter-Buttons, Konsole
import './style.css';
import { editorErstellen } from './editor.js';
import { fehlerAufbereiten } from './fehler.js';
import { sitzungEinrichten } from './sitzung.js';
import vorlage from '../python/vorlage.py?raw';

const ANALYSE_VERZOEGERUNG_MS = 800;
const MAX_UNDO = 20;
const HINWEIS_NACH_MS = 30000;
const ABBRUCH_FALLBACK_MS = 2000;

const $ = (id) => document.getElementById(id);

const ui = {
  datei: $('datei'),
  maxgroesse: $('maxgroesse'),
  ablage: $('ablage'),
  original: $('original'),
  ergebnis: $('ergebnis'),
  filterknoepfe: $('filterknoepfe'),
  zurueck: $('zurueck'),
  zuruecksetzen: $('zuruecksetzen'),
  speichern: $('speichern'),
  abbrechen: $('abbrechen'),
  leeren: $('leeren'),
  laufstatus: $('laufstatus'),
  syntaxhinweis: $('syntaxhinweis'),
  konsole: $('konsole'),
};

const zustand = {
  worker: null,
  bereit: false,
  interrupt: null,        // Uint8Array auf SharedArrayBuffer oder null
  laufend: null,          // { filtername, vorher } während ein Filter läuft
  laufTimer: null,
  abbruchTimer: null,
  analyseNr: 0,
  analyseTimer: null,
  quelle: null,           // ImageBitmap oder Canvas des geladenen Bildes
  undo: [],
  letzterFilter: null,
};

// --- Konsole ---------------------------------------------------------------
function konsole(text, art = 'ausgabe') {
  const zeile = document.createElement('span');
  zeile.className = `k-${art}`;
  zeile.textContent = text.endsWith('\n') ? text : text + '\n';
  ui.konsole.append(zeile);
  while (ui.konsole.childNodes.length > 500) ui.konsole.firstChild.remove();
  ui.konsole.scrollTop = ui.konsole.scrollHeight;
}

function sekunden(ms) {
  return (ms / 1000).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

// --- Worker ----------------------------------------------------------------
function workerStarten() {
  zustand.bereit = false;
  zustand.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  zustand.worker.onmessage = (e) => workerNachricht(e.data);
  zustand.worker.onerror = (e) => konsole(`Python konnte nicht gestartet werden: ${e.message}`, 'fehler');
  zustand.interrupt = self.crossOriginIsolated ? new Uint8Array(new SharedArrayBuffer(1)) : null;
  zustand.worker.postMessage({ typ: 'init', interrupt: zustand.interrupt });
  ui.laufstatus.textContent = '⏳ Python wird geladen …';
  knoepfeSperren(true);
}

function workerNeustarten() {
  zustand.worker.terminate();
  workerStarten();
}

const NACHRICHTEN = {
  bereit() {
    zustand.bereit = true;
    ui.laufstatus.textContent = '';
    knoepfeSperren(false);
    analyseStarten();
  },
  filter({ nr, filter }) {
    if (nr !== zustand.analyseNr) return;
    ui.syntaxhinweis.textContent = '';
    filterKnoepfeZeigen(filter);
  },
  syntaxfehler({ nr, zeile }) {
    // Bei nicht parsbarem Code die bisherigen Buttons behalten, nur Hinweis zeigen
    if (nr === zustand.analyseNr) ui.syntaxhinweis.textContent = `⚠ Zeile ${zeile} ist noch nicht fertig – Filterliste nicht aktualisiert`;
  },
  ausgabe({ text }) {
    konsole(text);
  },
  ergebnis({ breite, hoehe, pixel, dauer_ms }) {
    const { filtername, vorher } = zustand.laufend;
    zustand.undo.push(vorher);
    if (zustand.undo.length > MAX_UNDO) zustand.undo.shift();
    zeichnen(ui.ergebnis, new ImageData(new Uint8ClampedArray(pixel), breite, hoehe));
    zustand.letzterFilter = filtername;
    laufBeenden();
    konsole(`Filter ‚${filtername}‘ dauerte ${sekunden(dauer_ms)} s`, 'info');
  },
  fehler(info) {
    const { code, filtername } = zustand.laufend;
    laufBeenden();
    const { text, zeile, hinweis } = fehlerAufbereiten(info, code);
    konsole(`Fehler im Filter ‚${filtername}‘:\n${text}`, 'fehler');
    if (hinweis) konsole(`💡 ${hinweis}`, 'hinweis');
    console.debug(info.traceback); // vollständiger Traceback für die Lehrkraft (DevTools)
    editor.fehlerMarkieren(zeile);
  },
  abgebrochen() {
    laufBeenden();
    konsole('Abgebrochen.', 'info');
  },
  interner_fehler({ aktion, meldung }) {
    if (zustand.laufend) laufBeenden();
    konsole(`Interner Fehler (${aktion}): ${meldung}`, 'fehler');
  },
};

function workerNachricht(daten) {
  const verarbeiten = NACHRICHTEN[daten.typ];
  if (verarbeiten) {
    verarbeiten(daten);
  } else {
    // Darf nie passieren – aber nicht still hängen bleiben
    if (zustand.laufend) laufBeenden();
    konsole(`Interner Fehler: unbekannte Nachricht „${daten.typ}“ vom Worker.`, 'fehler');
  }
}

// --- Filter erkennen -------------------------------------------------------
function codeGeaendert(code) {
  sitzung.geaendert(code);
  clearTimeout(zustand.analyseTimer);
  zustand.analyseTimer = setTimeout(analyseStarten, ANALYSE_VERZOEGERUNG_MS);
}

function analyseStarten() {
  if (!zustand.bereit) return;
  zustand.analyseNr += 1;
  zustand.worker.postMessage({ typ: 'analysieren', code: editor.holen(), nr: zustand.analyseNr });
}

function filterKnoepfeZeigen(filter) {
  ui.filterknoepfe.replaceChildren(
    ...filter.map(({ name, doc }) => {
      const knopf = document.createElement('button');
      knopf.type = 'button';
      knopf.className = 'filter';
      knopf.textContent = name;
      if (doc) knopf.title = doc;
      knopf.addEventListener('click', () => filterAusfuehren(name));
      return knopf;
    }),
  );
  if (filter.length === 0) {
    ui.filterknoepfe.textContent = 'Noch keine Filter – schreibe eine Funktion mit dem Parameter bild.';
  }
  knoepfeSperren(!zustand.bereit || zustand.laufend !== null);
}

// --- Filter ausführen ------------------------------------------------------
function filterAusfuehren(filtername) {
  if (!zustand.bereit || zustand.laufend) return;
  const ctx = ui.ergebnis.getContext('2d');
  const vorher = ctx.getImageData(0, 0, ui.ergebnis.width, ui.ergebnis.height);
  const pixel = vorher.data.slice().buffer;
  const code = editor.holen();
  sitzung.vorFilter(code, filtername);
  zustand.laufend = { filtername, vorher, code };
  editor.fehlerEntfernen();
  knoepfeSperren(true);
  ui.abbrechen.disabled = false;
  ui.laufstatus.textContent = `⏳ ‚${filtername}‘ läuft …`;
  zustand.laufTimer = setTimeout(() => {
    ui.laufstatus.textContent = `⏳ ‚${filtername}‘ läuft noch … Abbrechen?`;
    ui.laufstatus.classList.add('warnung');
  }, HINWEIS_NACH_MS);

  zustand.worker.postMessage(
    { typ: 'ausfuehren', code, filtername, breite: vorher.width, hoehe: vorher.height, pixel },
    [pixel],
  );
}

function laufBeenden() {
  clearTimeout(zustand.laufTimer);
  clearTimeout(zustand.abbruchTimer);
  zustand.laufend = null;
  ui.laufstatus.textContent = '';
  ui.laufstatus.classList.remove('warnung');
  ui.abbrechen.disabled = true;
  knoepfeSperren(false);
}

function abbrechen() {
  if (!zustand.laufend) return;
  ui.abbrechen.disabled = true;
  if (zustand.interrupt) {
    zustand.interrupt[0] = 2; // SIGINT -> KeyboardInterrupt in Python
    // Falls Python nicht reagiert (z. B. in langer C-Funktion): hart beenden
    zustand.abbruchTimer = setTimeout(hartAbbrechen, ABBRUCH_FALLBACK_MS);
  } else {
    hartAbbrechen();
  }
}

function hartAbbrechen() {
  laufBeenden();
  konsole('Abgebrochen. Python wird neu gestartet …', 'info');
  workerNeustarten();
}

function knoepfeSperren(gesperrt) {
  for (const knopf of ui.filterknoepfe.querySelectorAll('button')) knopf.disabled = gesperrt;
  ui.zurueck.disabled = gesperrt || zustand.undo.length === 0;
  ui.zuruecksetzen.disabled = gesperrt;
  ui.datei.disabled = gesperrt;
  ui.maxgroesse.disabled = gesperrt;
}

// --- Bilder ----------------------------------------------------------------
function zeichnen(canvas, bilddaten) {
  canvas.width = bilddaten.width;
  canvas.height = bilddaten.height;
  canvas.getContext('2d').putImageData(bilddaten, 0, 0);
}

/** Zeichnet die Quelle skaliert ins Original und setzt das Ergebnis zurück. */
function bildAnzeigen() {
  const max = Number(ui.maxgroesse.value);
  const { width: b, height: h } = zustand.quelle;
  const faktor = Math.min(1, max / Math.max(b, h));
  const breite = Math.max(1, Math.round(b * faktor));
  const hoehe = Math.max(1, Math.round(h * faktor));

  ui.original.width = breite;
  ui.original.height = hoehe;
  const ctx = ui.original.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; // transparente Bereiche werden weiß
  ctx.fillRect(0, 0, breite, hoehe);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(zustand.quelle, 0, 0, breite, hoehe);

  zeichnen(ui.ergebnis, ctx.getImageData(0, 0, breite, hoehe));
  zustand.undo = [];
  zustand.letzterFilter = null;
  knoepfeSperren(!zustand.bereit);
}

async function dateiLaden(datei) {
  if (!datei) return;
  if (zustand.laufend) return;
  if (!datei.type.startsWith('image/')) {
    konsole(`„${datei.name}“ ist kein Bild.`, 'fehler');
    return;
  }
  try {
    zustand.quelle = await createImageBitmap(datei);
    bildAnzeigen();
    konsole(`Bild „${datei.name}“ geladen (${ui.original.width} × ${ui.original.height} px).`, 'info');
  } catch {
    konsole(`Das Bild „${datei.name}“ konnte nicht gelesen werden.`, 'fehler');
  }
}

/** Selbst erzeugtes Beispielbild: Farbverlauf mit einfachen Formen. */
function beispielbild() {
  const c = document.createElement('canvas');
  c.width = 800;
  c.height = 600;
  const ctx = c.getContext('2d');
  const verlauf = ctx.createLinearGradient(0, 0, 800, 600);
  verlauf.addColorStop(0, '#1e3c72');
  verlauf.addColorStop(0.5, '#e96443');
  verlauf.addColorStop(1, '#ffd200');
  ctx.fillStyle = verlauf;
  ctx.fillRect(0, 0, 800, 600);

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(220, 230, 120, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#2a9d4b';
  ctx.fillRect(430, 120, 260, 180);

  ctx.fillStyle = '#111111';
  ctx.beginPath();
  ctx.moveTo(400, 560);
  ctx.lineTo(560, 340);
  ctx.lineTo(720, 560);
  ctx.closePath();
  ctx.fill();

  // Feine Streifen, an denen man Weichzeichnen und Kanten gut sieht
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 8; i++) ctx.fillRect(60 + i * 30, 440, 12, 120);
  return c;
}

function pngSpeichern() {
  const datum = new Date().toLocaleDateString('sv-SE'); // JJJJ-MM-TT
  const name = `${zustand.letzterFilter ?? 'bild'}_${datum}.png`;
  ui.ergebnis.toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, 'image/png');
}

// --- Ereignisse ------------------------------------------------------------
function ereignisseVerbinden() {
  ui.datei.addEventListener('change', () => {
    dateiLaden(ui.datei.files[0]);
    ui.datei.value = '';
  });
  ui.maxgroesse.addEventListener('change', bildAnzeigen);

  ui.ablage.addEventListener('dragover', (e) => {
    e.preventDefault();
    ui.ablage.classList.add('ziehen');
  });
  ui.ablage.addEventListener('dragleave', (e) => {
    if (!ui.ablage.contains(e.relatedTarget)) ui.ablage.classList.remove('ziehen');
  });
  ui.ablage.addEventListener('drop', (e) => {
    e.preventDefault();
    ui.ablage.classList.remove('ziehen');
    dateiLaden(e.dataTransfer.files[0]);
  });

  ui.zurueck.addEventListener('click', () => {
    const vorher = zustand.undo.pop();
    if (vorher) zeichnen(ui.ergebnis, vorher);
    knoepfeSperren(false);
  });
  ui.zuruecksetzen.addEventListener('click', () => {
    const ctx = ui.original.getContext('2d');
    const aktuell = ui.ergebnis.getContext('2d').getImageData(0, 0, ui.ergebnis.width, ui.ergebnis.height);
    zustand.undo.push(aktuell); // auch „Original“ lässt sich rückgängig machen
    if (zustand.undo.length > MAX_UNDO) zustand.undo.shift();
    zeichnen(ui.ergebnis, ctx.getImageData(0, 0, ui.original.width, ui.original.height));
    zustand.letzterFilter = null;
    knoepfeSperren(false);
  });
  ui.speichern.addEventListener('click', pngSpeichern);
  ui.abbrechen.addEventListener('click', abbrechen);
  ui.leeren.addEventListener('click', () => ui.konsole.replaceChildren());
}

// --- Start -----------------------------------------------------------------
const editor = editorErstellen($('editor'), vorlage, codeGeaendert, document.documentElement.dataset.thema === 'dunkel');

// --- Farbschema hell/dunkel umschalten -----------------------------------
function themaAnzeigen() {
  const dunkel = document.documentElement.dataset.thema === 'dunkel';
  $('thema').textContent = dunkel ? '☀ Hell' : '☾ Dunkel';
  editor.themaSetzen(dunkel);
}
$('thema').addEventListener('click', () => {
  const neu = document.documentElement.dataset.thema === 'dunkel' ? 'hell' : 'dunkel';
  document.documentElement.dataset.thema = neu;
  localStorage.setItem('bildlabor.thema', neu);
  themaAnzeigen();
});
themaAnzeigen();
const sitzung = sitzungEinrichten(editor, konsole);
ereignisseVerbinden();
zustand.quelle = beispielbild();
bildAnzeigen();
workerStarten();
sitzung.anmelden();
if (!self.crossOriginIsolated) {
  console.info('Kein crossOriginIsolated: Abbrechen startet Python neu (COOP/COEP-Header fehlen).');
}
