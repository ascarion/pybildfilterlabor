# Bildfilter-Labor
# Jede Funktion mit dem Parameter `bild` wird zu einem Filter-Button.
# Ein Pixel p hat p.rot, p.gruen, p.blau (je 0 bis 255) und p.farbe = (r, g, b).


def invertieren(bild):
    """Kehrt alle Farben um."""
    for p in bild.alle_pixel():
        p.rot = 255 - p.rot
        p.gruen = 255 - p.gruen
        p.blau = 255 - p.blau


def aufhellen(bild):
    """???"""
    for p in bild.alle_pixel():
        p.rot = p.rot + 60
        p.gruen = p.gruen + 60
        p.blau = p.blau + 60


def graustufen(bild):
    """???"""
    for p in bild.alle_pixel():
        grau = (p.rot + p.gruen + p.blau) // 3
        p.farbe = (grau, grau, grau)


# ---------- Zusatz für Schnelle ----------

def weichzeichnen(bild):
    """3x3-Mittelwertfilter: Jeder Pixel wird zum Durchschnitt seiner Nachbarn."""
    vorlage = bild.kopie()          # aus der Kopie lesen, ins Original schreiben
    for y in range(bild.hoehe):
        for x in range(bild.breite):
            summe_r = summe_g = summe_b = anzahl = 0
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    if vorlage.im_bild(x + dx, y + dy):
                        n = vorlage.pixel(x + dx, y + dy)
                        summe_r += n.rot
                        summe_g += n.gruen
                        summe_b += n.blau
                        anzahl += 1
            p = bild.pixel(x, y)
            p.farbe = (summe_r // anzahl, summe_g // anzahl, summe_b // anzahl)


# Dein eigener Filter – entferne die # am Zeilenanfang:
#
# def mein_filter(bild):
#     """Diese Beschreibung erscheint als Tooltip am Button."""
#     for p in bild.alle_pixel():
#         ...
