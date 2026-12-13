"""Verbindung zwischen Worker (JavaScript) und Schülercode.

Wird nur vom Worker benutzt. Liefert immer einfache dicts zurück,
damit JavaScript nichts über Python-Ausnahmen wissen muss.
"""

import builtins
import traceback

from bildlib import Bild, Pixel, _filter_anwenden
from filtererkennung import filter_finden

DATEINAME = "<dein Code>"


def _kein_input(*_args, **_kwargs):
    raise RuntimeError(
        "input() gibt es im Bildfilter-Labor nicht. Lege Werte direkt im Code fest."
    )


def analysieren(code):
    try:
        return {"filter": filter_finden(code)}
    except SyntaxError as e:
        return {"syntaxfehler": _fehler_info(e)}


def ausfuehren(code, filtername, breite, hoehe, pixel):
    """pixel: Uint8Array (JsProxy) mit RGBA-Daten."""
    funktion = None
    try:
        bild = Bild(breite, hoehe, pixel.to_bytes())
        # Frischer Namespace bei jedem Lauf, Bild und Pixel sind schon da.
        # Keine Zeilen voranstellen, damit Zeilennummern stimmen.
        ns = {
            "__name__": "__main__",
            "__builtins__": builtins,
            "Bild": Bild,
            "Pixel": Pixel,
            "input": _kein_input,
        }
        exec(compile(code, DATEINAME, "exec"), ns)
        funktion = ns.get(filtername)
        if not callable(funktion):
            raise NameError(f"Den Filter '{filtername}' gibt es im Code nicht mehr.")
        ergebnis = _filter_anwenden(funktion, bild)
        return {
            "breite": ergebnis.breite,
            "hoehe": ergebnis.hoehe,
            "pixel": ergebnis._daten,
        }
    except KeyboardInterrupt:
        return {"abgebrochen": True}
    except BaseException as e:  # auch SystemExit, RecursionError …
        # Kein Rahmen im Schülercode (z. B. falsche Rückgabe): auf das def zeigen
        ersatz = getattr(getattr(funktion, "__code__", None), "co_firstlineno", None)
        return {"fehler": _fehler_info(e, ersatz)}


def _datei(dateiname):
    if dateiname == DATEINAME:
        return "code"
    if dateiname.endswith("bildlib.py"):
        return "bildlib"
    return "intern"


def _fehler_info(e, ersatzzeile=None):
    """Rohdaten zum Fehler; gekürzt und übersetzt wird in fehler.js."""
    rahmen = [
        {"datei": _datei(r.filename), "zeile": r.lineno, "funktion": r.name}
        for r in traceback.extract_tb(e.__traceback__)
    ]
    info = {
        "fehlertyp": type(e).__name__,
        "meldung": str(e),
        "traceback": "".join(traceback.format_exception(e)),
        "rahmen": rahmen,
        "zeile": None,
    }
    if isinstance(e, SyntaxError) and e.filename == DATEINAME:
        info["meldung"] = e.msg
        info["zeile"] = e.lineno
        info["spalte"] = e.offset
        info["text"] = e.text
    else:
        im_code = [r["zeile"] for r in rahmen if r["datei"] == "code"]
        # letzte Stelle im Schülercode zählt
        info["zeile"] = im_code[-1] if im_code else ersatzzeile
    return info
