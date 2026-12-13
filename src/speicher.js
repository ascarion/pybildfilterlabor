// Speicherung: Server-API, lokale Sicherung (localStorage) und Autosave-Warteschlange.
// Enthält bewusst kein DOM, damit es sich unter Node testen lässt.

const AUTOSAVE_MS = 5000;
const OFFLINE_WIEDERHOLEN_MS = 30000;
const VERSUCHE = 3;
// Rangfolge beim Zusammenfassen mehrerer wartender Speicherungen
const RANG = { auto: 0, filter: 1, wiederhergestellt: 2, manuell: 3 };

let apiBasis = 'api/';
let speicher = globalThis.localStorage;

/** Für Tests: andere Server-Adresse bzw. anderen Speicher verwenden. */
export function einrichten({ basis, lokalerSpeicher } = {}) {
  if (basis) apiBasis = basis;
  if (lokalerSpeicher) speicher = lokalerSpeicher;
}

// --- Server-API ----------------------------------------------------------------

export class ApiFehler extends Error {
  /** status 0 = keine Verbindung */
  constructor(meldung, status) {
    super(meldung);
    this.status = status;
  }

  /** Lohnt sich ein späterer neuer Versuch? (Netz weg, Server überlastet) */
  get voruebergehend() {
    return this.status === 0 || this.status >= 500;
  }
}

const warten = (ms) => new Promise((r) => setTimeout(r, ms));

async function anfrage(pfad, daten, methode = 'GET') {
  const url = methode === 'GET' ? `${apiBasis}${pfad}?${new URLSearchParams(daten)}` : `${apiBasis}${pfad}`;
  const optionen = methode === 'GET'
    ? { cache: 'no-store' }
    : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(daten) };

  let letzterFehler;
  for (let versuch = 0; versuch < VERSUCHE; versuch++) {
    if (versuch > 0) await warten(300 * versuch);
    try {
      const antwort = await fetch(url, optionen);
      let json = null;
      try {
        json = await antwort.json();
      } catch {
        // z. B. Fehlerseite eines Proxys
      }
      if (antwort.ok && json?.ok) return json;
      letzterFehler = new ApiFehler(json?.fehler ?? `Der Server antwortet mit Fehler ${antwort.status}.`, antwort.status);
    } catch {
      letzterFehler = new ApiFehler('Keine Verbindung zum Server.', 0);
    }
    if (!letzterFehler.voruebergehend) break;
  }
  throw letzterFehler;
}

export const api = {
  neu: (kurs) => anfrage('neu.php', { kurs }, 'POST'),
  neueste: (kurs, codewort) => anfrage('versionen.php', { kurs, codewort, id: 'neueste' }),
  liste: (kurs, codewort) => anfrage('versionen.php', { kurs, codewort }),
  version: (kurs, codewort, id) => anfrage('versionen.php', { kurs, codewort, id: String(id) }),
  speichern: (daten) => anfrage('speichern.php', daten, 'POST'),
};

/** Wie auf dem Server: Großbuchstaben, ohne Leerzeichen. */
export function codewortNormalisieren(text) {
  return text.replace(/\s+/g, '').toUpperCase();
}

export function codewortGueltig(codewort) {
  return /^[A-Z]{2,12}-[A-Z]{2,12}-[1-9][0-9]$/.test(codewort);
}

// --- Lokale Sitzung ----------------------------------------------------------------

const S_KURS = 'bildlabor.kurs';
const S_CODEWORT = 'bildlabor.codewort';
const standSchluessel = (kurs, codewort) => `bildlabor.stand.${kurs}.${codewort}`;

export function sitzungLesen() {
  const kurs = speicher.getItem(S_KURS);
  const codewort = speicher.getItem(S_CODEWORT);
  return { kurs, codewort: kurs && codewort ? codewort : null };
}

export function sitzungSetzen(kurs, codewort) {
  speicher.setItem(S_KURS, kurs);
  speicher.setItem(S_CODEWORT, codewort);
}

/** Abmelden: Kurs bleibt gemerkt, Codewort nicht. */
export function sitzungBeenden() {
  speicher.removeItem(S_CODEWORT);
}

/** Lokale Sicherung: {code, geaendert (ms), ausstehend (noch nicht auf dem Server)} */
export function standLesen(kurs, codewort) {
  try {
    return JSON.parse(speicher.getItem(standSchluessel(kurs, codewort)));
  } catch {
    return null;
  }
}

function standSchreiben(kurs, codewort, stand) {
  try {
    speicher.setItem(standSchluessel(kurs, codewort), JSON.stringify(stand));
  } catch {
    // Speicher voll oder gesperrt: dann eben nur auf dem Server
  }
}

/**
 * Ermittelt beim Start den Code: Server-Stand, außer der lokale ist neuer.
 * @returns {Promise<{code: string|null, serverCode: string|null, hochladen: boolean, offline: boolean}>}
 */
export async function startstandErmitteln(kurs, codewort) {
  const lokal = standLesen(kurs, codewort);
  let server;
  try {
    server = await api.neueste(kurs, codewort);
  } catch (e) {
    if (!e.voruebergehend) throw e; // z. B. Codewort gelöscht
    return { code: lokal?.code ?? null, serverCode: null, hochladen: Boolean(lokal?.ausstehend), offline: true };
  }
  if (server.code === null) {
    return { code: lokal?.code ?? null, serverCode: null, hochladen: Boolean(lokal), offline: false };
  }
  const lokalNeuer = lokal && lokal.code !== server.code && lokal.geaendert > Date.parse(server.erstellt);
  if (lokalNeuer) {
    return { code: lokal.code, serverCode: server.code, hochladen: true, offline: false };
  }
  return { code: server.code, serverCode: server.code, hochladen: false, offline: false };
}

// --- Speichern mit Warteschlange ----------------------------------------------------

/**
 * Speichert den Code eines Codeworts: Autosave, Zusammenfassen, Drosselung, Offline.
 * @param {object} o
 * @param {string} o.kurs
 * @param {string} o.codewort
 * @param {string|null} o.serverCode zuletzt bekannter Stand auf dem Server
 * @param {(status: {art: string, zeit?: Date, meldung?: string, fehler?: ApiFehler}) => void} o.beiStatus
 *        art: 'gespeichert' | 'ungespeichert' | 'speichert' | 'offline' | 'fehler'
 */
export function speicherErstellen({ kurs, codewort, serverCode = null, beiStatus = () => {} }) {
  let gespeichert = serverCode; // Code, der sicher auf dem Server liegt
  let aktuell = serverCode;     // zuletzt bekannter Code im Editor
  let wartend = null;           // {code, anlass, filter, notiz, zusagen: []}
  let laeuft = false;
  let autosaveTimer = null;
  let wiederholTimer = null;
  let beendet = false;

  function lokalSichern() {
    if (aktuell === null) return;
    standSchreiben(kurs, codewort, { code: aktuell, geaendert: Date.now(), ausstehend: aktuell !== gespeichert });
  }

  function zusammenfassen(alt, neu) {
    if (!alt) return neu;
    const wichtiger = RANG[neu.anlass] >= RANG[alt.anlass] ? neu : alt;
    return {
      code: neu.code, // der neuere Code gewinnt immer
      anlass: wichtiger.anlass,
      filter: wichtiger.filter,
      notiz: neu.notiz ?? alt.notiz,
      zusagen: [...alt.zusagen, ...neu.zusagen],
    };
  }

  function planen(ms) {
    clearTimeout(wiederholTimer);
    wiederholTimer = setTimeout(() => {
      wiederholTimer = null;
      abarbeiten();
    }, ms);
  }

  async function abarbeiten() {
    if (laeuft || !wartend || beendet) return;
    clearTimeout(wiederholTimer);
    wiederholTimer = null;
    laeuft = true;
    const auftrag = wartend;
    wartend = null;
    beiStatus({ art: 'speichert' });
    try {
      const antwort = await api.speichern({
        kurs, codewort, code: auftrag.code, anlass: auftrag.anlass,
        ...(auftrag.filter ? { filter: auftrag.filter } : {}),
        ...(auftrag.notiz ? { notiz: auftrag.notiz } : {}),
      });
      if (antwort.gedrosselt) {
        wartend = zusammenfassen(auftrag, wartend ?? { ...auftrag, zusagen: [] });
        planen(RANG[wartend.anlass] >= RANG.wiederhergestellt ? 1100 : AUTOSAVE_MS + 100);
        beiStatus({ art: 'ungespeichert' });
      } else {
        gespeichert = auftrag.code;
        lokalSichern();
        beiStatus(aktuell === gespeichert || aktuell === null
          ? { art: 'gespeichert', zeit: antwort.erstellt ? new Date(antwort.erstellt) : new Date() }
          : { art: 'ungespeichert' });
        auftrag.zusagen.forEach((z) => z.ok(antwort));
      }
    } catch (e) {
      if (e.voruebergehend) {
        // Später erneut versuchen; Aufrufer nicht warten lassen
        wartend = zusammenfassen({ ...auftrag, zusagen: [] }, wartend ?? { ...auftrag, zusagen: [] });
        planen(OFFLINE_WIEDERHOLEN_MS);
        beiStatus({ art: 'offline' });
        auftrag.zusagen.forEach((z) => z.ok({ ok: true, offline: true }));
      } else {
        beiStatus({ art: 'fehler', meldung: e.message, fehler: e });
        auftrag.zusagen.forEach((z) => z.fehler(e));
      }
    } finally {
      laeuft = false;
      if (wartend && !wiederholTimer) abarbeiten();
    }
  }

  /** Code sofort speichern (wird ggf. mit wartenden Speicherungen zusammengefasst). */
  function speichern(code, anlass = 'auto', { filter = null, notiz = null } = {}) {
    if (beendet) return Promise.resolve({ ok: false });
    aktuell = code;
    lokalSichern();
    clearTimeout(autosaveTimer);
    autosaveTimer = null;
    // Unveränderten Code nicht erneut schicken – außer bewusst gesichert
    if (code === gespeichert && anlass !== 'manuell' && !wartend) {
      return Promise.resolve({ ok: true, unveraendert: true });
    }
    return new Promise((ok, fehler) => {
      wartend = zusammenfassen(wartend, { code, anlass, filter, notiz, zusagen: [{ ok, fehler }] });
      abarbeiten();
    });
  }

  /** Bei jeder Änderung im Editor aufrufen: lokal sichern, Autosave planen. */
  function geaendert(code) {
    if (beendet || code === aktuell) return;
    aktuell = code;
    lokalSichern();
    if (code === gespeichert) {
      clearTimeout(autosaveTimer);
      beiStatus({ art: 'gespeichert' });
      return;
    }
    beiStatus({ art: 'ungespeichert' });
    // Wartet schon eine Speicherung (offline/gedrosselt), nimmt sie den neuesten Code mit
    if (wartend) wartend.code = code;
    clearTimeout(autosaveTimer);
    // Fehler meldet beiStatus; hier nichts weiter zu tun
    autosaveTimer = setTimeout(() => speichern(aktuell, 'auto').catch(() => {}), AUTOSAVE_MS);
  }

  /** Bei Netz-Rückkehr: Wartendes sofort nachschieben. */
  function jetztVersuchen() {
    if (wartend && !laeuft) abarbeiten();
  }

  /** Vor dem Abmelden: Ausstehendes speichern, dann alle Timer beenden. */
  async function beenden() {
    if (aktuell !== null && aktuell !== gespeichert) {
      await speichern(aktuell, 'auto').catch(() => {});
    }
    beendet = true;
    clearTimeout(autosaveTimer);
    clearTimeout(wiederholTimer);
  }

  /** Daten für navigator.sendBeacon beim Schließen der Seite (oder null). */
  function beaconDaten() {
    if (beendet || aktuell === null || aktuell === gespeichert) return null;
    return { url: `${apiBasis}speichern.php`, daten: { kurs, codewort, code: aktuell, anlass: 'auto' } };
  }

  return {
    speichern,
    geaendert,
    jetztVersuchen,
    beenden,
    beaconDaten,
    get ausstehend() {
      return aktuell !== null && aktuell !== gespeichert;
    },
  };
}
