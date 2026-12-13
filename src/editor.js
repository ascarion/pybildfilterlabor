// CodeMirror-Editor für den Schülercode
import { basicSetup } from 'codemirror';
import { EditorView, Decoration, keymap } from '@codemirror/view';
import { EditorState, StateEffect, StateField, Compartment } from '@codemirror/state';
import { indentUnit, HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { indentWithTab } from '@codemirror/commands';
import { python } from '@codemirror/lang-python';

// Gemeinsame Einstellungen für helles und dunkles Thema
const grundthema = EditorView.theme({
  '&': { height: '100%', fontSize: '16px' },
  '.cm-scroller': { fontFamily: 'ui-monospace, "DejaVu Sans Mono", Consolas, monospace', lineHeight: '1.5' },
});

const hellesThema = EditorView.theme({
  '&': { backgroundColor: '#fff' },
  '.cm-gutters': { backgroundColor: '#f2f2f2', color: '#555', borderRight: '1px solid #ccc' },
  '.cm-activeLine': { backgroundColor: '#f5f8ff' },
  '.cm-fehlerzeile': { backgroundColor: '#ffd6d6', boxShadow: 'inset 4px 0 0 #c00000' },
  '.cm-fehlerzeile.cm-activeLine': { backgroundColor: '#ffc4c4' },
});

// Dunkles Thema angelehnt an „Dark+“ aus VS Code
const dunklesThema = EditorView.theme({
  '&': { backgroundColor: '#1e1e1e', color: '#d4d4d4' },
  '.cm-content': { caretColor: '#aeafad' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: '#aeafad', borderLeftWidth: '2px' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': { backgroundColor: '#264f78' },
  '.cm-gutters': { backgroundColor: '#1e1e1e', color: '#858585', borderRight: '1px solid #333' },
  '.cm-activeLineGutter': { backgroundColor: '#2a2a2a', color: '#c6c6c6' },
  '.cm-activeLine': { backgroundColor: '#2a2d2e' },
  '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': { backgroundColor: '#0e4a5c', outline: '1px solid #888' },
  '.cm-selectionMatch': { backgroundColor: '#3a3d41' },
  '.cm-searchMatch': { backgroundColor: '#623315' },
  '.cm-panels': { backgroundColor: '#252526', color: '#d4d4d4' },
  '.cm-tooltip': { backgroundColor: '#252526', color: '#d4d4d4', border: '1px solid #454545' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: '#04395e', color: '#fff' },
  '.cm-foldPlaceholder': { backgroundColor: '#333', color: '#ccc', border: 'none' },
  '.cm-fehlerzeile': { backgroundColor: '#5a1d1d', boxShadow: 'inset 4px 0 0 #f14c4c' },
  '.cm-fehlerzeile.cm-activeLine': { backgroundColor: '#6e2323' },
}, { dark: true });

const dunkleFarben = HighlightStyle.define([
  { tag: [t.keyword, t.bool, t.null, t.self], color: '#569cd6' },
  { tag: [t.controlKeyword, t.moduleKeyword], color: '#c586c0' },
  { tag: [t.string, t.special(t.string)], color: '#ce9178' },
  { tag: t.comment, color: '#6a9955' },
  { tag: t.number, color: '#b5cea8' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName))], color: '#dcdcaa' },
  { tag: [t.definition(t.variableName), t.variableName, t.propertyName], color: '#9cdcfe' },
  { tag: [t.className, t.definition(t.className)], color: '#4ec9b0' },
  { tag: [t.operator, t.punctuation, t.bracket], color: '#d4d4d4' },
  { tag: t.invalid, color: '#f44747' },
]);

const themaFach = new Compartment();
const themaErweiterung = (dunkel) => dunkel
  ? [dunklesThema, syntaxHighlighting(dunkleFarben)]
  : [hellesThema];

// --- Fehlerzeile rot markieren -------------------------------------------
const fehlerSetzen = StateEffect.define(); // Wert: Zeilennummer oder null
const fehlerDeko = Decoration.line({ class: 'cm-fehlerzeile' });

const fehlerFeld = StateField.define({
  create: () => Decoration.none,
  update(deko, tr) {
    deko = deko.map(tr.changes);
    // Wird die markierte Zeile bearbeitet, verschwindet die Markierung
    if (tr.docChanged && deko.size > 0) {
      const zeile = tr.state.doc.lineAt(deko.iter().from);
      tr.changes.iterChangedRanges((_a, _b, von, bis) => {
        if (von <= zeile.to && bis >= zeile.from) deko = Decoration.none;
      });
    }
    for (const effekt of tr.effects) {
      if (!effekt.is(fehlerSetzen)) continue;
      const nr = effekt.value;
      deko = nr && nr >= 1 && nr <= tr.state.doc.lines
        ? Decoration.set([fehlerDeko.range(tr.state.doc.line(nr).from)])
        : Decoration.none;
    }
    return deko;
  },
  provide: (feld) => EditorView.decorations.from(feld),
});

/**
 * Erzeugt den Editor.
 * @param {HTMLElement} eltern
 * @param {string} code Startinhalt
 * @param {(code: string) => void} beiAenderung
 * @param {boolean} dunkel dunkles Farbschema verwenden
 */
export function editorErstellen(eltern, code, beiAenderung, dunkel = false) {
  const view = new EditorView({
    parent: eltern,
    state: EditorState.create({
      doc: code,
      extensions: [
        basicSetup,
        python(),
        indentUnit.of('    '),
        EditorState.tabSize.of(4),
        keymap.of([indentWithTab]),
        grundthema,
        themaFach.of(themaErweiterung(dunkel)),
        fehlerFeld,
        EditorView.updateListener.of((u) => {
          if (u.docChanged) beiAenderung(u.state.doc.toString());
        }),
      ],
    }),
  });

  return {
    holen: () => view.state.doc.toString(),
    setzen: (neu) => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: neu } }),
    fokus: () => view.focus(),
    /** Markiert eine Zeile (1-basiert) als fehlerhaft und scrollt dorthin. */
    fehlerMarkieren(nr) {
      if (!nr || nr > view.state.doc.lines) return;
      const pos = view.state.doc.line(nr).from;
      view.dispatch({
        effects: [fehlerSetzen.of(nr), EditorView.scrollIntoView(pos, { y: 'center' })],
      });
    },
    /** Wechselt zwischen hellem und dunklem Farbschema. */
    themaSetzen: (d) => view.dispatch({ effects: themaFach.reconfigure(themaErweiterung(d)) }),
    fehlerEntfernen: () => view.dispatch({ effects: fehlerSetzen.of(null) }),
  };
}
