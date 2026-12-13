import time

import pytest

from bildlib import Bild, Pixel, _filter_anwenden


# --- Pixel ---------------------------------------------------------------

def test_pixel_lesen_schreiben():
    b = Bild.neu(3, 2, (10, 20, 30))
    p = b.pixel(2, 1)
    assert (p.x, p.y) == (2, 1)
    assert (p.rot, p.gruen, p.blau) == (10, 20, 30)
    p.rot, p.gruen, p.blau = 100, 110, 120
    assert b.pixel(2, 1).farbe == (100, 110, 120)
    assert b.pixel(0, 0).farbe == (10, 20, 30)


def test_farbe_setzen():
    b = Bild.neu(2, 2)
    b.pixel(1, 1).farbe = (1, 2, 3)
    assert b.pixel(1, 1).farbe == (1, 2, 3)
    b.pixel(0, 0).farbe = [4, 5, 6]  # Listen gehen auch
    assert b.pixel(0, 0).farbe == (4, 5, 6)


@pytest.mark.parametrize("ein, aus", [(-5, 0), (300, 255), (12.7, 13), (12.4, 12), (0.5, 1), (254.6, 255), (True, 1)])
def test_clamping(ein, aus):
    p = Bild.neu(1, 1).pixel(0, 0)
    p.rot = ein
    p.gruen = ein
    p.blau = ein
    assert p.farbe == (aus, aus, aus)
    p.farbe = (ein, ein, ein)
    assert p.farbe == (aus, aus, aus)


def test_farbwert_falscher_typ():
    p = Bild.neu(1, 1).pixel(0, 0)
    with pytest.raises(TypeError, match="Zahlen"):
        p.rot = "hell"
    with pytest.raises(ValueError, match="drei Werte"):
        p.farbe = (1, 2)


def test_x_y_nur_lesen():
    p = Bild.neu(1, 1).pixel(0, 0)
    with pytest.raises(AttributeError):
        p.x = 5


def test_unbekannte_eigenschaft():
    p = Bild.neu(1, 1).pixel(0, 0)
    with pytest.raises(AttributeError):
        p.gelb = 5
    with pytest.raises(AttributeError):
        p.green


def test_pixel_repr():
    b = Bild.neu(5, 6, (120, 80, 40))
    assert repr(b.pixel(3, 5)) == "Pixel(x=3, y=5, rot=120, gruen=80, blau=40)"


def test_alpha_bleibt_255():
    b = Bild(2, 1, bytes([1, 2, 3, 0, 4, 5, 6, 128]))
    assert b._daten[3] == 255 and b._daten[7] == 255
    b.pixel(0, 0).farbe = (0, 0, 0)
    assert b._daten[3] == 255


# --- Bild ----------------------------------------------------------------

def test_bild_repr_und_groesse():
    b = Bild.neu(400, 300)
    assert repr(b) == "Bild(400 x 300)"
    assert (b.breite, b.hoehe) == (400, 300)


def test_neu_mit_farbe():
    b = Bild.neu(3, 3, (300, -1, 7.6))
    assert all(p.farbe == (255, 0, 8) for p in b.alle_pixel())


@pytest.mark.parametrize("b, h", [(0, 5), (5, -1)])
def test_neu_ungueltige_groesse(b, h):
    with pytest.raises(ValueError, match="mindestens"):
        Bild.neu(b, h)


def test_neu_float_groesse():
    with pytest.raises(TypeError, match="ganze Zahlen"):
        Bild.neu(2.5, 3)


def test_daten_falsche_laenge():
    with pytest.raises(ValueError, match="Bytes"):
        Bild(2, 2, bytes(15))


def test_alle_pixel_zeilenweise():
    b = Bild.neu(3, 2)
    assert [(p.x, p.y) for p in b.alle_pixel()] == [
        (0, 0), (1, 0), (2, 0), (0, 1), (1, 1), (2, 1)
    ]


def test_kopie_ist_unabhaengig(bunt):
    k = bunt.kopie()
    assert k._daten == bunt._daten and k is not bunt
    k.pixel(0, 0).farbe = (1, 2, 3)
    assert bunt.pixel(0, 0).farbe != (1, 2, 3)
    bunt.pixel(1, 1).rot = 99
    assert k.pixel(1, 1).rot != 99


def test_im_bild_raender():
    b = Bild.neu(4, 3)
    for x, y in [(0, 0), (3, 0), (0, 2), (3, 2)]:
        assert b.im_bild(x, y)
    for x, y in [(-1, 0), (4, 0), (0, -1), (0, 3), (4, 3), (-1, -1)]:
        assert not b.im_bild(x, y)


@pytest.mark.parametrize("x, y", [(-1, 0), (4, 0), (0, 3), (0, -1)])
def test_pixel_ausserhalb(x, y):
    b = Bild.neu(4, 3)
    with pytest.raises(IndexError, match="außerhalb des Bildes"):
        b.pixel(x, y)


def test_pixel_float_koordinate():
    with pytest.raises(TypeError, match="ganze Zahlen"):
        Bild.neu(4, 4).pixel(1.0, 2)


# --- Filter anwenden -----------------------------------------------------

def test_filter_veraendert_direkt(bunt):
    def schwarz(bild):
        for p in bild.alle_pixel():
            p.farbe = (0, 0, 0)

    erg = _filter_anwenden(schwarz, bunt)
    assert erg is bunt
    assert all(p.farbe == (0, 0, 0) for p in erg.alle_pixel())


def test_filter_gibt_neues_bild_zurueck(bunt):
    def drehen(bild):
        neu = Bild.neu(bild.hoehe, bild.breite)
        for p in bild.alle_pixel():
            neu.pixel(bild.hoehe - 1 - p.y, p.x).farbe = p.farbe
        return neu

    erg = _filter_anwenden(drehen, bunt)
    assert (erg.breite, erg.hoehe) == (5, 7)
    assert erg.pixel(4, 0).farbe == bunt.pixel(0, 0).farbe
    # viermal drehen ergibt das Original
    for _ in range(3):
        erg = _filter_anwenden(drehen, erg)
    assert erg._daten == bunt._daten


def test_filter_falsche_rueckgabe(bunt):
    def kaputt(bild):
        return 42

    with pytest.raises(TypeError, match="kaputt"):
        _filter_anwenden(kaputt, bunt)


# --- Vorlage -------------------------------------------------------------

def test_invertieren_zweimal_ist_original(vorlage, bunt):
    original = bunt.kopie()
    vorlage["invertieren"](bunt)
    assert bunt._daten != original._daten
    assert bunt.pixel(0, 0).farbe == (255, 255, 255 - original.pixel(0, 0).blau)
    vorlage["invertieren"](bunt)
    assert bunt._daten == original._daten


def test_weichzeichnen_einfarbig_unveraendert(vorlage):
    b = Bild.neu(6, 4, (90, 150, 210))
    vorlage["weichzeichnen"](b)
    assert all(p.farbe == (90, 150, 210) for p in b.alle_pixel())


def test_weichzeichnen_mittelwert(vorlage):
    b = Bild.neu(3, 3)
    b.pixel(1, 1).farbe = (90, 90, 90)
    vorlage["weichzeichnen"](b)
    assert b.pixel(1, 1).rot == 10     # 90 / 9
    assert b.pixel(0, 0).rot == 22     # 90 / 4 (Ecke)
    assert b.pixel(1, 0).rot == 15     # 90 / 6 (Rand)


def test_benchmark_weichzeichnen(vorlage):
    """Informativ: Pyodide ist etwa 1,5–3x langsamer als CPython."""
    b = Bild.neu(400, 300, (100, 150, 200))
    start = time.perf_counter()
    vorlage["weichzeichnen"](b)
    dauer = time.perf_counter() - start
    print(f"\nWeichzeichner 400x300 (CPython): {dauer:.2f} s")
