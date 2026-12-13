// Anmeldung mit Kurs und Codewort, Speicherstatus, Versionen, Export/Import
import { dialogZeigen, bestaetigen, mitteilen, element } from './dialog.js';
import {
  api, codewortNormalisieren, codewortGueltig, sitzungLesen, sitzungSetzen, sitzungBeenden,
  startstandErmitteln, speicherErstellen,
} from './speicher.js';
import vorlage from '../python/vorlage.py?raw';

const MAX_IMPORT_BYTES = 50000;
const ANLASS_TEXT = {
  auto: 'automatisch',
  filter: 'vor Filter',
  manuell: 'gesichert',
  wiederhergestellt: 'wiederhergestellt',
};

const uhrzeit = (d) => d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const zeitpunkt = (d) =>
  d.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const datum = () => new Date().toLocaleDateString('sv-SE'); // JJJJ-MM-TT

/**
 * Richtet Anmeldung und Speicherung ein.
 * @param {{holen: () => string, setzen: (code: string) => void}} editor
 * @param {(text: string, art?: string) => void} konsole
 */
export function sitzungEinrichten(editor, konsole) {
  const ui = {
    kurs: document.getElementById('kurs'),
    codewort: document.getElementById('codewort'),
    status: document.getElementById('speicherstatus'),
    versionen: document.getElementById('versionen'),
    sichern: document.getElementById('sichern'),
    abmelden: document.getElementById('abmelden'),
    exportieren: document.getElementById('exportieren'),
    importieren: document.getElementById('importieren'),
  };
  let sitzung = null; // {kurs, codewort, speicher}
  let letzteZeit = null;

  // --- Status --------------------------------------------------------------
  function statusZeigen({ art, zeit, meldung, fehler }) {
    if (zeit) letzteZeit = zeit;
    const texte = {
      gespeichert: letzteZeit ? `✓ gespeichert ${uhrzeit(letzteZeit)}` : '✓ gespeichert',
      ungespeichert: '● ungespeichert',
      speichert: '… speichert',
      offline: '⚠ offline – lokal gesichert',
      fehler: `⚠ ${meldung}`,
    };
    if (art === 'speichert' && ui.status.dataset.art === 'offline') return; // nicht flackern
    ui.status.textContent = texte[art];
    ui.status.dataset.art = art;
    if (art === 'fehler' && fehler?.status === 404) codewortUngueltig();
  }

  async function codewortUngueltig() {
    await mitteilen(
      'Codewort nicht mehr vorhanden',
      'Dein Codewort gibt es auf dem Server nicht mehr (vielleicht hat die Lehrkraft den Kurs gelöscht). '
        + 'Exportiere deinen Code als .py-Datei, wenn du ihn behalten möchtest, und melde dich neu an.',
    );
  }

  // --- Anmeldung -----------------------------------------------------------
  async function anmeldedialog() {
    const parameter = new URLSearchParams(location.search);
    const kursFeld = feld('Kurscode (von deiner Lehrkraft)', parameter.get('kurs') ?? sitzungLesen().kurs ?? '', 'z. B. 10b');
    const codewortFeld = feld('Dein Codewort', '', 'z. B. TIGER-BLAU-42');
    codewortFeld.eingabe.dataset.enter = 'weiter';
    codewortFeld.eingabe.autocapitalize = 'characters';
    kursFeld.eingabe.dataset.enter = 'neu';

    let ergebnis = null;
    const inhalt = [
      kursFeld.label,
      element('h3', '', 'Zum ersten Mal hier?'),
      element('p', 'hinweis', '„Neu starten“ gibt dir ein Codewort. Damit bekommst du deinen Code an jedem Rechner zurück.'),
      element('h3', '', 'Ich habe schon ein Codewort'),
      codewortFeld.label,
    ];

    await dialogZeigen({
      titel: 'Willkommen im Bildfilter-Labor',
      inhalt,
      abbrechbar: false,
      klasse: 'anmeldung',
      knoepfe: [
        { text: 'Mit Codewort weiter', wert: 'weiter' },
        { text: 'Neu starten', wert: 'neu', art: 'haupt' },
      ],
      async pruefen(wert) {
        const kurs = kursFeld.eingabe.value.trim().toLowerCase();
        if (!kurs) return 'Bitte den Kurscode eingeben.';
        try {
          if (wert === 'neu') {
            const { codewort } = await api.neu(kurs);
            ergebnis = { kurs, codewort, neu: true };
            return null;
          }
          const codewort = codewortNormalisieren(codewortFeld.eingabe.value);
          if (!codewort) return 'Bitte dein Codewort eingeben – oder „Neu starten“ wählen.';
          if (!codewortGueltig(codewort)) return 'Ein Codewort sieht so aus: TIGER-BLAU-42.';
          await api.neueste(kurs, codewort); // prüft, ob es das Codewort gibt
          ergebnis = { kurs, codewort, neu: false };
          return null;
        } catch (e) {
          return e.message;
        }
      },
    });

    if (ergebnis.neu) {
      const anzeige = element('p', 'codewort-gross', ergebnis.codewort);
      await mitteilen('Dein Codewort', [
        anzeige,
        element('p', '', 'Notiere dir dein Codewort – damit bekommst du deinen Code an jedem Rechner zurück.'),
      ], 'Ich habe es notiert');
    }
    return ergebnis;
  }

  function feld(beschriftung, wert, platzhalter) {
    const label = element('label', 'feld');
    const eingabe = element('input');
    eingabe.value = wert;
    eingabe.placeholder = platzhalter;
    eingabe.autocomplete = 'off';
    eingabe.spellcheck = false;
    label.append(element('span', '', beschriftung), eingabe);
    return { label, eingabe };
  }

  /**
   * Vorführmodus („Im Labor öffnen“ aus dem Lehrkraft-Bereich):
   * Code als lokale Kopie, keine Anmeldung, nichts wird gespeichert.
   */
  function vorfuehrungStarten() {
    if (!new URLSearchParams(location.search).has('vorfuehrung')) return false;
    let daten;
    try {
      daten = JSON.parse(localStorage.getItem('bildlabor.vorfuehrung'));
    } catch {
      daten = null;
    }
    if (!daten?.code) return false;
    editor.setzen(daten.code);
    document.body.classList.add('vorfuehrung');
    ui.kurs.textContent = 'Vorführung';
    ui.codewort.textContent = daten.titel ?? '';
    ui.status.textContent = '⚠ Vorführung – Änderungen werden nicht gespeichert';
    ui.status.dataset.art = 'fehler';
    for (const knopf of [ui.versionen, ui.sichern, ui.abmelden]) knopf.hidden = true;
    ui.importieren.closest('label').hidden = true;
    konsole('Vorführmodus: Dieser Code ist eine lokale Kopie und wird nicht gespeichert.', 'info');
    return true;
  }

  /** Meldet an (gemerkte Sitzung oder Dialog) und lädt den passenden Code. */
  async function anmelden() {
    if (vorfuehrungStarten()) return;
    let { kurs, codewort } = sitzungLesen();
    let neu = false;
    let stand = null;
    while (!stand) {
      if (!codewort) {
        ({ kurs, codewort, neu } = await anmeldedialog());
      }
      try {
        stand = neu
          ? { code: null, serverCode: null, hochladen: false, offline: false }
          : await startstandErmitteln(kurs, codewort);
      } catch (e) {
        // Codewort oder Kurs gibt es nicht mehr: neu anmelden
        konsole(`Anmeldung nicht möglich: ${e.message}`, 'fehler');
        codewort = null;
      }
    }

    sitzungSetzen(kurs, codewort);
    ui.kurs.textContent = kurs;
    ui.codewort.textContent = codewort;
    letzteZeit = null;

    const code = stand.code ?? vorlage;
    editor.setzen(code);
    const speicher = speicherErstellen({ kurs, codewort, serverCode: stand.serverCode, beiStatus: statusZeigen });
    sitzung = { kurs, codewort, speicher };

    if (stand.offline) {
      statusZeigen({ art: 'offline' });
    } else if (stand.hochladen || stand.serverCode === null) {
      speicher.speichern(code, 'auto');
      if (stand.hochladen) konsole('Dein lokaler Stand war neuer als der auf dem Server und wurde übernommen.', 'info');
    } else {
      statusZeigen({ art: 'gespeichert' });
    }
    if (!neu && stand.code !== null) konsole(`Willkommen zurück, ${codewort}! Dein Code wurde geladen.`, 'info');
  }

  // --- Aktionen ------------------------------------------------------------
  async function versionSichern() {
    if (!sitzung) return;
    const notiz = feld('Notiz (freiwillig)', '', 'z. B. Graustufen fertig');
    notiz.eingabe.maxLength = 200;
    const wert = await dialogZeigen({
      titel: 'Version sichern',
      inhalt: [element('p', '', 'Gesicherte Versionen werden nie automatisch gelöscht.'), notiz.label],
      knoepfe: [{ text: 'Abbrechen', wert: 'nein' }, { text: 'Sichern', wert: 'ja', art: 'haupt' }],
    });
    if (wert !== 'ja') return;
    try {
      const antwort = await sitzung.speicher.speichern(editor.holen(), 'manuell', { notiz: notiz.eingabe.value.trim() || null });
      konsole(antwort.offline ? 'Offline – die Version wird gesichert, sobald der Server erreichbar ist.' : 'Version gesichert.', 'info');
    } catch (e) {
      konsole(`Sichern fehlgeschlagen: ${e.message}`, 'fehler');
    }
  }

  async function versionenZeigen() {
    if (!sitzung) return;
    const { kurs, codewort, speicher } = sitzung;
    let liste;
    try {
      liste = (await api.liste(kurs, codewort)).versionen;
    } catch (e) {
      konsole(`Versionen konnten nicht geladen werden: ${e.message}`, 'fehler');
      return;
    }

    const auswahl = element('ul', 'versionsliste');
    const vorschau = element('pre', 'vorschau', 'Wähle links eine Version aus.');
    let gewaehlt = null;

    for (const v of liste) {
      const knopf = element('button', 'version');
      knopf.type = 'button';
      const art = v.anlass === 'filter' && v.filter ? `vor Filter ‚${v.filter}‘` : ANLASS_TEXT[v.anlass];
      knopf.append(
        element('strong', '', zeitpunkt(new Date(v.erstellt))),
        element('span', '', ` · ${art} · ${v.zeilen} Zeilen`),
      );
      if (v.notiz) knopf.append(element('span', 'notiz', v.notiz));
      knopf.addEventListener('click', async () => {
        auswahl.querySelectorAll('.gewaehlt').forEach((k) => k.classList.remove('gewaehlt'));
        knopf.classList.add('gewaehlt');
        vorschau.textContent = 'Lädt …';
        try {
          const version = await api.version(kurs, codewort, v.id);
          gewaehlt = { ...v, code: version.code };
          vorschau.textContent = version.code;
        } catch (e) {
          gewaehlt = null;
          vorschau.textContent = e.message;
        }
      });
      const eintrag = element('li');
      eintrag.append(knopf);
      auswahl.append(eintrag);
    }
    if (liste.length === 0) auswahl.append(element('li', 'hinweis', 'Noch keine Versionen gespeichert.'));

    const rahmen = element('div', 'versionen-rahmen');
    rahmen.append(auswahl, vorschau);
    await dialogZeigen({
      titel: 'Frühere Versionen',
      inhalt: rahmen,
      klasse: 'versionen-dialog',
      knoepfe: [{ text: 'Schließen', wert: 'nein' }, { text: 'Diese Version laden', wert: 'laden', art: 'haupt' }],
      pruefen: async (wert) => {
        if (wert !== 'laden') return null;
        if (!gewaehlt) return 'Bitte zuerst eine Version auswählen.';
        // Aktuellen Stand vorher sichern, damit nichts verloren geht
        await speicher.speichern(editor.holen(), 'auto').catch(() => {});
        editor.setzen(gewaehlt.code);
        speicher.speichern(gewaehlt.code, 'wiederhergestellt').catch(() => {});
        konsole(`Version vom ${zeitpunkt(new Date(gewaehlt.erstellt))} geladen. Dein vorheriger Stand ist in der Versionsliste.`, 'info');
        return null;
      },
    });
  }

  async function abmelden() {
    if (!sitzung) return;
    const ok = await bestaetigen(
      'Anderes Codewort',
      `Dein Code ist unter ${sitzung.codewort} gespeichert. Mit einem anderen Codewort weiterarbeiten?`,
      'Abmelden',
    );
    if (!ok) return;
    const { speicher } = sitzung;
    sitzung = null;
    await speicher.beenden();
    if (speicher.ausstehend) konsole('Hinweis: Der letzte Stand liegt nur lokal und wird beim nächsten Anmelden nachgeholt.', 'info');
    sitzungBeenden();
    ui.codewort.textContent = '–';
    ui.status.textContent = '';
    editor.setzen(vorlage);
    await anmelden();
  }

  function exportieren() {
    const name = `bildlabor_${sitzung?.codewort ?? 'code'}_${datum()}.py`;
    const a = element('a');
    a.href = URL.createObjectURL(new Blob([editor.holen()], { type: 'text/x-python;charset=utf-8' }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function importieren() {
    const datei = ui.importieren.files[0];
    ui.importieren.value = '';
    if (!datei) return;
    if (datei.size > MAX_IMPORT_BYTES) {
      await mitteilen('Datei zu groß', `„${datei.name}“ ist größer als 50 KB.`);
      return;
    }
    const code = (await datei.text()).replace(/\r\n/g, '\n');
    const ok = await bestaetigen(
      'Code importieren',
      `Deinen aktuellen Code durch „${datei.name}“ ersetzen? Der aktuelle Stand bleibt in den Versionen erhalten.`,
      'Ersetzen',
    );
    if (!ok) return;
    if (sitzung) await sitzung.speicher.speichern(editor.holen(), 'auto').catch(() => {});
    editor.setzen(code);
    if (sitzung) sitzung.speicher.speichern(code, 'manuell', { notiz: `Import ${datei.name}` }).catch(() => {});
    konsole(`„${datei.name}“ importiert.`, 'info');
  }

  // --- Ereignisse ----------------------------------------------------------
  ui.sichern.addEventListener('click', versionSichern);
  ui.versionen.addEventListener('click', versionenZeigen);
  ui.abmelden.addEventListener('click', abmelden);
  ui.exportieren.addEventListener('click', exportieren);
  ui.importieren.addEventListener('change', importieren);
  window.addEventListener('online', () => sitzung?.speicher.jetztVersuchen());
  window.addEventListener('pagehide', () => {
    const beacon = sitzung?.speicher.beaconDaten();
    if (beacon) {
      navigator.sendBeacon(beacon.url, new Blob([JSON.stringify(beacon.daten)], { type: 'application/json' }));
    }
  });

  return {
    anmelden,
    /** Bei jeder Code-Änderung aufrufen. */
    geaendert: (code) => sitzung?.speicher.geaendert(code),
    /** Vor jeder Filterausführung aufrufen (speichert im Hintergrund). */
    vorFilter: (code, filtername) => {
      sitzung?.speicher.speichern(code, 'filter', { filter: filtername }).catch(() => {});
    },
  };
}
