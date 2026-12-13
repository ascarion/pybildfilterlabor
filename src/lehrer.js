// Lehrkraft-Bereich: sortierbare Übersicht, Auto-Refresh, Codeansicht mit Diff, „Im Labor öffnen“
import { basicSetup } from 'codemirror';
import { EditorView } from '@codemirror/view';
import { EditorState } from '@codemirror/state';
import { python } from '@codemirror/lang-python';
import { zeilenDiff } from './diff.js';

const AUTOREFRESH_MS = 30000;
const KONTEXT = 3; // unveränderte Zeilen um Änderungen herum
const ANLASS_TEXT = { auto: 'automatisch', filter: 'vor Filter', manuell: 'gesichert', wiederhergestellt: 'wiederhergestellt' };

// --- Übersicht: Tabelle sortieren ---------------------------------------------
function tabelleSortierbar(tabelle) {
  const koepfe = [...tabelle.tHead.rows[0].cells];
  koepfe.forEach((kopf, spalte) => {
    if (!kopf.dataset.typ) return;
    kopf.tabIndex = 0;
    kopf.classList.add('sortierbar');
    const sortieren = () => {
      const absteigend = kopf.getAttribute('aria-sort') !== 'descending';
      koepfe.forEach((k) => k.removeAttribute('aria-sort'));
      kopf.setAttribute('aria-sort', absteigend ? 'descending' : 'ascending');
      const wert = (zeile) => {
        const zelle = zeile.cells[spalte];
        const w = zelle.dataset.wert ?? zelle.textContent.trim();
        return kopf.dataset.typ === 'zahl' ? Number(w) : w;
      };
      const zeilen = [...tabelle.tBodies[0].rows].sort((a, b) => {
        const x = wert(a);
        const y = wert(b);
        const vergleich = typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'de');
        return absteigend ? -vergleich : vergleich;
      });
      tabelle.tBodies[0].append(...zeilen);
      sessionStorage.setItem('bildlabor.sortierung', JSON.stringify({ spalte, absteigend }));
    };
    kopf.addEventListener('click', sortieren);
    kopf.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        sortieren();
      }
    });
  });
  // Sortierung über Auto-Refresh hinweg behalten
  const gemerkt = JSON.parse(sessionStorage.getItem('bildlabor.sortierung') ?? 'null');
  if (gemerkt && koepfe[gemerkt.spalte]?.dataset.typ) {
    koepfe[gemerkt.spalte].setAttribute('aria-sort', gemerkt.absteigend ? 'ascending' : 'descending');
    koepfe[gemerkt.spalte].click();
  }
}

function autorefresh(schalter) {
  schalter.checked = localStorage.getItem('bildlabor.autorefresh') === '1';
  let timer = null;
  const planen = () => {
    clearTimeout(timer);
    if (schalter.checked) timer = setTimeout(() => location.reload(), AUTOREFRESH_MS);
  };
  schalter.addEventListener('change', () => {
    localStorage.setItem('bildlabor.autorefresh', schalter.checked ? '1' : '0');
    planen();
  });
  planen();
}

// --- Ansicht: Code und Diff -------------------------------------------------------
function codeAnsicht(eltern) {
  const view = new EditorView({
    parent: eltern,
    state: EditorState.create({
      doc: '',
      extensions: [basicSetup, python(), EditorState.readOnly.of(true), EditorView.editable.of(false),
        EditorView.theme({ '&': { fontSize: '16px' } })],
    }),
  });
  return (code) => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: code } });
}

function el(tag, klasse = '', text = '') {
  const e = document.createElement(tag);
  if (klasse) e.className = klasse;
  if (text) e.textContent = text;
  return e;
}

/** Diff als Tabelle mit Zeilennummern; lange unveränderte Abschnitte werden eingeklappt. */
function diffZeigen(ziel, alt, neu) {
  ziel.replaceChildren();
  if (alt === null) {
    ziel.append(el('p', 'hinweis', 'Das ist die erste gespeicherte Version.'));
    return;
  }
  const schritte = zeilenDiff(alt.split('\n'), neu.split('\n'));
  if (schritte.every((s) => s.art === 'gleich')) {
    ziel.append(el('p', 'hinweis', 'Keine Änderungen.'));
    return;
  }
  const tabelle = el('table', 'diff');
  const sichtbar = schritte.map((s, i) =>
    s.art !== 'gleich' || schritte.slice(Math.max(0, i - KONTEXT), i + KONTEXT + 1).some((t) => t.art !== 'gleich'));
  let ausgelassen = 0;
  const auslassungZeigen = () => {
    if (!ausgelassen) return;
    const zeile = tabelle.insertRow();
    const zelle = zeile.insertCell();
    zelle.colSpan = 3;
    zelle.className = 'ausgelassen';
    zelle.textContent = `⋯ ${ausgelassen} unveränderte Zeilen`;
    ausgelassen = 0;
  };
  schritte.forEach((s, i) => {
    if (!sichtbar[i]) {
      ausgelassen += 1;
      return;
    }
    auslassungZeigen();
    const zeile = tabelle.insertRow();
    zeile.className = s.art;
    zeile.insertCell().textContent = s.alt ?? '';
    zeile.insertCell().textContent = s.neu ?? '';
    const text = zeile.insertCell();
    text.textContent = `${{ gleich: ' ', weg: '−', neu: '+' }[s.art]} ${s.text}`;
  });
  auslassungZeigen();
  ziel.append(tabelle);
}

function ansichtEinrichten(daten) {
  const versionen = JSON.parse(daten.textContent); // neueste zuerst
  const liste = document.getElementById('versionsliste');
  const titel = document.getElementById('versionstitel');
  const codeZiel = document.getElementById('codeansicht');
  const diffZiel = document.getElementById('diffansicht');
  const codeSetzen = codeAnsicht(codeZiel);
  let aktuell = 0;

  const vorgaenger = (i) => (i + 1 < versionen.length ? versionen[i + 1].code : null);

  versionen.forEach((v, i) => {
    const schritte = vorgaenger(i) === null ? null : zeilenDiff(vorgaenger(i).split('\n'), v.code.split('\n'));
    const plus = schritte?.filter((s) => s.art === 'neu').length ?? v.code.split('\n').length;
    const minus = schritte?.filter((s) => s.art === 'weg').length ?? 0;
    const knopf = el('button', 'version');
    knopf.type = 'button';
    const art = v.anlass === 'filter' && v.filter ? `vor Filter ‚${v.filter}‘` : ANLASS_TEXT[v.anlass];
    knopf.append(el('strong', '', v.zeit), el('span', '', ` · ${art}`), el('span', 'plus', ` +${plus}`), el('span', 'minus', ` −${minus}`));
    if (v.notiz) knopf.append(el('span', 'notiz', v.notiz));
    knopf.addEventListener('click', () => waehlen(i));
    const eintrag = el('li');
    eintrag.append(knopf);
    liste.append(eintrag);
  });

  function waehlen(i) {
    aktuell = i;
    liste.querySelectorAll('.version').forEach((k, j) => k.classList.toggle('gewaehlt', j === i));
    const v = versionen[i];
    titel.textContent = `Version vom ${v.zeit}${i === 0 ? ' (neueste)' : ''}`;
    codeSetzen(v.code);
    diffZeigen(diffZiel, vorgaenger(i), v.code);
  }

  document.querySelectorAll('[data-reiter]').forEach((reiter) => {
    reiter.addEventListener('click', () => {
      const diff = reiter.dataset.reiter === 'diff';
      document.querySelectorAll('[data-reiter]').forEach((r) => r.setAttribute('aria-selected', String(r === reiter)));
      codeZiel.hidden = diff;
      diffZiel.hidden = !diff;
    });
  });

  // „Im Labor öffnen“: Code als lokale Kopie an die Schüleroberfläche übergeben (wird dort nicht gespeichert)
  const imLabor = document.getElementById('im-labor');
  imLabor?.addEventListener('click', () => {
    const v = versionen[aktuell];
    localStorage.setItem('bildlabor.vorfuehrung', JSON.stringify({
      code: v.code, titel: `${imLabor.dataset.titel} (${v.zeit})`,
    }));
    window.open('../?vorfuehrung=1', '_blank', 'noopener');
  });

  waehlen(0);
}

// --- Start ---------------------------------------------------------------------------
const tabelle = document.querySelector('table.sortierbar');
if (tabelle) tabelleSortierbar(tabelle);
const schalter = document.getElementById('autorefresh');
if (schalter) autorefresh(schalter);
const daten = document.getElementById('versionsdaten');
if (daten) ansichtEinrichten(daten);
