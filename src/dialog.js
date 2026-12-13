// Eigene Dialoge (statt alert/confirm/prompt) auf Basis von <dialog>

/**
 * Zeigt einen modalen Dialog.
 * @param {object} o
 * @param {string} o.titel
 * @param {string|Node|Node[]} [o.inhalt] Text oder DOM-Knoten
 * @param {{text: string, wert: string, art?: 'haupt'|'gefahr'}[]} o.knoepfe
 * @param {boolean} [o.abbrechbar=true] Escape schließt mit null
 * @param {(wert: string) => Promise<string|null>|string|null} [o.pruefen]
 *        Vor dem Schließen; gibt eine Fehlermeldung zurück, um offen zu bleiben.
 * @param {string} [o.klasse] zusätzliche CSS-Klasse
 * @returns {Promise<string|null>} Wert des gedrückten Knopfes oder null
 */
export function dialogZeigen({ titel, inhalt = [], knoepfe, abbrechbar = true, pruefen, klasse = '' }) {
  return new Promise((fertig) => {
    const d = element('dialog', `dialog ${klasse}`);
    const kopf = element('h2', '', titel);
    const koerper = element('div', 'dialog-inhalt');
    koerper.append(...(Array.isArray(inhalt) ? inhalt : [typeof inhalt === 'string' ? element('p', '', inhalt) : inhalt]));
    const fehler = element('p', 'dialog-fehler');
    fehler.setAttribute('role', 'alert');
    const leiste = element('div', 'dialog-knoepfe');

    for (const k of knoepfe) {
      const knopf = element('button', k.art ?? '', k.text);
      knopf.type = 'button';
      knopf.addEventListener('click', () => schliessen(k.wert));
      leiste.append(knopf);
    }
    d.append(kopf, koerper, fehler, leiste);

    // Enter in einem Eingabefeld löst den Haupt-Knopf aus
    d.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
        e.preventDefault();
        const haupt = e.target.dataset.enter ?? knoepfe.find((k) => k.art === 'haupt')?.wert;
        if (haupt) schliessen(haupt);
      }
    });
    d.addEventListener('cancel', (e) => {
      e.preventDefault();
      if (abbrechbar) beenden(null);
    });

    let beschaeftigt = false;
    async function schliessen(wert) {
      if (beschaeftigt) return;
      if (pruefen) {
        beschaeftigt = true;
        leiste.querySelectorAll('button').forEach((b) => { b.disabled = true; });
        fehler.textContent = '';
        try {
          const meldung = await pruefen(wert);
          if (meldung) {
            fehler.textContent = meldung;
            return;
          }
        } finally {
          beschaeftigt = false;
          leiste.querySelectorAll('button').forEach((b) => { b.disabled = false; });
        }
      }
      beenden(wert);
    }

    function beenden(wert) {
      d.close();
      d.remove();
      fertig(wert);
    }

    document.body.append(d);
    d.showModal();
  });
}

/** Ja/Nein-Rückfrage. Gibt true zurück, wenn bestätigt. */
export async function bestaetigen(titel, text, ja = 'Ja', nein = 'Abbrechen', art = 'haupt') {
  const wert = await dialogZeigen({
    titel,
    inhalt: text,
    knoepfe: [{ text: nein, wert: 'nein' }, { text: ja, wert: 'ja', art }],
  });
  return wert === 'ja';
}

/** Kurze Mitteilung mit OK-Knopf. */
export async function mitteilen(titel, inhalt, ok = 'OK') {
  await dialogZeigen({ titel, inhalt, knoepfe: [{ text: ok, wert: 'ok', art: 'haupt' }] });
}

/** Kleiner Helfer zum Erzeugen von Elementen. */
export function element(tag, klasse = '', text = '') {
  const el = document.createElement(tag);
  if (klasse) el.className = klasse;
  if (text) el.textContent = text;
  return el;
}
