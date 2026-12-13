import pytest

from filtererkennung import filter_finden


def namen(code):
    return [f["name"] for f in filter_finden(code)]


def test_vorlage(vorlage):
    from conftest import PYTHON_ORDNER
    code = (PYTHON_ORDNER / "vorlage.py").read_text(encoding="utf-8")
    assert namen(code) == ["invertieren", "weichzeichnen"]


def test_docstring():
    f = filter_finden('def grau(bild):\n    """Macht grau."""\n    pass\n')
    assert f == [{"name": "grau", "doc": "Macht grau."}]
    assert filter_finden("def grau(bild):\n    pass\n")[0]["doc"] == ""


def test_keine_filter():
    code = """
def _privat(bild): pass
def hilfe(bild, faktor): pass
def anders(b): pass
def ohne(): pass
def stern(*bild): pass
def nur_kw(*, bild): pass
def mit_kw(bild, **extra): pass
def pos(bild, /): pass
lam = lambda bild: None
class K:
    def methode(bild): pass
def aussen(x):
    def innen(bild): pass
async def asyn(bild): pass
"""
    assert namen(code) == []


def test_reihenfolge_und_default():
    code = "def b(bild): pass\ndef a(bild=None): pass\n"
    assert namen(code) == ["b", "a"]


def test_syntaxfehler_mit_zeile():
    with pytest.raises(SyntaxError) as info:
        filter_finden("def ok(bild):\n    pass\n\nfor x in range(3)\n    print(x)\n")
    assert info.value.lineno == 4


def test_code_wird_nicht_ausgefuehrt():
    # Endlosschleife und Fehler auf oberster Ebene stören die Erkennung nicht
    assert namen("while True: pass\n1/0\ndef f(bild): pass\n") == ["f"]
