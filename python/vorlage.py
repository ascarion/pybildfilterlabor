# Bildfilter-Labor
# Jede Funktion mit dem Parameter `bild` wird zu einem Filter-Button.
# Bild und Pixel sind schon vorhanden: bild.pixel(x, y), bild.alle_pixel(),
# bild.breite, bild.hoehe, pixel.rot, pixel.gruen, pixel.blau, pixel.farbe


def invertieren(bild):
    """Kehrt alle Farben um: Hell wird dunkel, Rot wird Türkis."""
    for p in bild.alle_pixel():
        p.rot = 255 - p.rot
        p.gruen = 255 - p.gruen
        p.blau = 255 - p.blau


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


# Dein eigener Filter – entferne die # am Zeilenanfang und probiere es aus:
#
# def mein_filter(bild):
#     """Diese Beschreibung erscheint als Tooltip am Button."""
#     for p in bild.alle_pixel():
#         ...
