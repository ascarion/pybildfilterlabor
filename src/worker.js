// Web Worker: lädt Pyodide, analysiert und führt den Schülercode aus.
import { loadPyodide } from 'pyodide';
import bildlibCode from '../python/bildlib.py?raw';
import erkennungCode from '../python/filtererkennung.py?raw';
import laborCode from '../python/labor.py?raw';

// Pyodide liegt beim Build in dist/pyodide/<version>/, im Dev-Server unter /pyodide/<version>/
// eslint-disable-next-line no-undef -- __PYODIDE_VERSION__ setzt Vite (define)
const PYODIDE_URL = new URL(/* @vite-ignore */ `../pyodide/${__PYODIDE_VERSION__}/`, import.meta.url).href;
const AUSGABE_INTERVALL_MS = 100;

let pyodide = null;
let labor = null;
let interruptPuffer = null;

// --- Ausgabe (print) gepuffert an die Hauptseite schicken ----------------
let ausgabePuffer = '';
let letzteSendung = 0;

function ausgabeSammeln(text) {
  ausgabePuffer += text + '\n';
  // Python läuft synchron: Timer feuern erst danach, also hier selbst prüfen
  if (Date.now() - letzteSendung > AUSGABE_INTERVALL_MS || ausgabePuffer.length > 20000) {
    ausgabeSenden();
  }
}

function ausgabeSenden() {
  if (ausgabePuffer) {
    postMessage({ typ: 'ausgabe', text: ausgabePuffer });
    ausgabePuffer = '';
  }
  letzteSendung = Date.now();
}

// --- Nachrichten ----------------------------------------------------------
async function init(daten) {
  // packageBaseUrl: auch nachgeladene Pakete nie von einem CDN holen (keine externen Anfragen)
  pyodide = await loadPyodide({ indexURL: PYODIDE_URL, packageBaseUrl: PYODIDE_URL });
  pyodide.setStdout({ batched: ausgabeSammeln });
  pyodide.setStderr({ batched: ausgabeSammeln });
  pyodide.setStdin({ error: true }); // input() gibt es im Labor nicht
  if (daten.interrupt) {
    interruptPuffer = daten.interrupt;
    pyodide.setInterruptBuffer(interruptPuffer);
  }
  pyodide.FS.writeFile('/home/pyodide/bildlib.py', bildlibCode);
  pyodide.FS.writeFile('/home/pyodide/filtererkennung.py', erkennungCode);
  pyodide.FS.writeFile('/home/pyodide/labor.py', laborCode);
  labor = pyodide.pyimport('labor');
  postMessage({ typ: 'bereit' });
}

function nachJs(proxy) {
  const wert = proxy.toJs({ dict_converter: Object.fromEntries });
  proxy.destroy();
  return wert;
}

function analysieren({ code, nr }) {
  const antwort = nachJs(labor.analysieren(code));
  if (antwort.syntaxfehler) {
    postMessage({ typ: 'syntaxfehler', nr, ...antwort.syntaxfehler });
  } else {
    postMessage({ typ: 'filter', nr, filter: antwort.filter });
  }
}

function ausfuehren({ code, filtername, breite, hoehe, pixel }) {
  if (interruptPuffer) interruptPuffer[0] = 0;
  const start = performance.now();
  const antwort = nachJs(labor.ausfuehren(code, filtername, breite, hoehe, new Uint8Array(pixel)));
  const dauer_ms = performance.now() - start;
  ausgabeSenden();

  if (antwort.abgebrochen) {
    postMessage({ typ: 'abgebrochen' });
  } else if (antwort.fehler) {
    postMessage({ typ: 'fehler', ...antwort.fehler });
  } else {
    const puffer = antwort.pixel.buffer;
    postMessage(
      { typ: 'ergebnis', breite: antwort.breite, hoehe: antwort.hoehe, pixel: puffer, dauer_ms },
      [puffer],
    );
  }
}

const AKTIONEN = { init, analysieren, ausfuehren };

self.onmessage = async (ereignis) => {
  const daten = ereignis.data;
  try {
    await AKTIONEN[daten.typ](daten);
  } catch (e) {
    // Interner Fehler (nicht im Schülercode)
    ausgabeSenden();
    postMessage({ typ: 'interner_fehler', aktion: daten.typ, meldung: String(e?.message ?? e) });
  }
};
