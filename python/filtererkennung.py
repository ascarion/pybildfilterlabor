"""Findet Filterfunktionen im Schülercode, ohne ihn auszuführen.

Ein Filter ist jede Funktion auf oberster Ebene, die genau einen Parameter
namens 'bild' hat und nicht mit '_' beginnt.
"""

import ast


def _ist_filter(knoten):
    if not isinstance(knoten, ast.FunctionDef) or knoten.name.startswith("_"):
        return False
    a = knoten.args
    return (
        not a.posonlyargs
        and not a.kwonlyargs
        and a.vararg is None
        and a.kwarg is None
        and len(a.args) == 1
        and a.args[0].arg == "bild"
    )


def filter_finden(code):
    """Liste von {'name', 'doc'} in Reihenfolge des Codes.

    Wirft SyntaxError, wenn der Code nicht parsbar ist.
    """
    baum = ast.parse(code, filename="<dein Code>")
    return [
        {"name": k.name, "doc": ast.get_docstring(k) or ""}
        for k in baum.body
        if _ist_filter(k)
    ]
