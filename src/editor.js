// CodeMirror-Editor für den Schülercode
import { basicSetup } from 'codemirror';
import { EditorView, Decoration, keymap } from '@codemirror/view';
import { EditorState, StateEffect, StateField } from '@codemirror/state';
import { indentUnit } from '@codemirror/language';
import { indentWithTab } from '@codemirror/commands';
import { python } from '@codemirror/lang-python';

const thema = EditorView.theme({
  '&': { height: '100%', fontSize: '16px', backgroundColor: '#fff' },
  '.cm-scroller': { fontFamily: 'ui-monospace, "DejaVu Sans Mono", Consolas, monospace', lineHeight: '1.5' },
  '.cm-gutters': { backgroundColor: '#f2f2f2', color: '#555', borderRight: '1px solid #ccc' },
  '.cm-activeLine': { backgroundColor: '#f5f8ff' },
  '.cm-fehlerzeile': { backgroundColor: '#ffd6d6', boxShadow: 'inset 4px 0 0 #c00000' },
  '.cm-fehlerzeile.cm-activeLine': { backgroundColor: '#ffc4c4' },
});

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
 */
export function editorErstellen(eltern, code, beiAenderung) {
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
        thema,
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
    fehlerEntfernen: () => view.dispatch({ effects: fehlerSetzen.of(null) }),
  };
}
