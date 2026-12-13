"""Bildfilter-Labor: die Klassen Bild und Pixel.

Interne Datenhaltung: ein flacher bytearray im RGBA-Format (wie ImageData im
Browser). Ein Pixel ist nur eine leichte Sicht auf eine Stelle darin und
kopiert keine Daten. Der Alphakanal bleibt immer 255.
"""

__all__ = ["Bild", "Pixel"]


def _begrenzen(wert):
    """Begrenzt einen Farbwert auf 0–255 und rundet zur ganzen Zahl."""
    try:
        if wert <= 0:
            return 0
        if wert >= 255:
            return 255
        return int(wert + 0.5)
    except TypeError:
        raise TypeError(
            f"Farbwerte müssen Zahlen sein, nicht {type(wert).__name__} ({wert!r})."
        ) from None


class Pixel:
    """Ein Bildpunkt. rot, gruen, blau und farbe sind les- und schreibbar."""

    __slots__ = ("_d", "_i", "_x", "_y")

    def __init__(self, daten, i, x, y):
        self._d = daten
        self._i = i
        self._x = x
        self._y = y

    @property
    def x(self):
        return self._x

    @property
    def y(self):
        return self._y

    @property
    def rot(self):
        return self._d[self._i]

    @rot.setter
    def rot(self, wert):
        self._d[self._i] = _begrenzen(wert)

    @property
    def gruen(self):
        return self._d[self._i + 1]

    @gruen.setter
    def gruen(self, wert):
        self._d[self._i + 1] = _begrenzen(wert)

    @property
    def blau(self):
        return self._d[self._i + 2]

    @blau.setter
    def blau(self, wert):
        self._d[self._i + 2] = _begrenzen(wert)

    @property
    def farbe(self):
        i = self._i
        d = self._d
        return (d[i], d[i + 1], d[i + 2])

    @farbe.setter
    def farbe(self, wert):
        try:
            r, g, b = wert
        except (TypeError, ValueError):
            raise ValueError(
                f"farbe braucht genau drei Werte (rot, gruen, blau), nicht {wert!r}."
            ) from None
        i = self._i
        d = self._d
        d[i] = _begrenzen(r)
        d[i + 1] = _begrenzen(g)
        d[i + 2] = _begrenzen(b)

    def __repr__(self):
        r, g, b = self.farbe
        return f"Pixel(x={self._x}, y={self._y}, rot={r}, gruen={g}, blau={b})"


class Bild:
    """Ein Bild aus breite x hoehe Pixeln."""

    __slots__ = ("breite", "hoehe", "_daten")

    def __init__(self, breite, hoehe, daten=None):
        if type(breite) is not int or type(hoehe) is not int:
            raise TypeError("Breite und Höhe müssen ganze Zahlen sein.")
        if breite < 1 or hoehe < 1:
            raise ValueError(
                f"Ein Bild muss mindestens 1 x 1 Pixel groß sein, nicht {breite} x {hoehe}."
            )
        groesse = 4 * breite * hoehe
        if daten is None:
            daten = bytearray(groesse)
        else:
            daten = bytearray(daten)
            if len(daten) != groesse:
                raise ValueError(
                    f"Für {breite} x {hoehe} Pixel werden {groesse} Bytes erwartet, "
                    f"nicht {len(daten)}."
                )
        daten[3::4] = b"\xff" * (breite * hoehe)  # Alphakanal immer deckend
        self.breite = breite
        self.hoehe = hoehe
        self._daten = daten

    def pixel(self, x, y):
        """Gibt den Pixel an der Stelle (x, y) zurück."""
        if type(x) is not int or type(y) is not int:
            raise TypeError(
                f"Koordinaten müssen ganze Zahlen sein, nicht ({x!r}, {y!r}). "
                "Tipp: // statt / verwenden."
            )
        b = self.breite
        if 0 <= x < b and 0 <= y < self.hoehe:
            return Pixel(self._daten, 4 * (y * b + x), x, y)
        raise IndexError(
            f"Der Pixel ({x}, {y}) liegt außerhalb des Bildes. "
            f"Erlaubt sind x von 0 bis {b - 1} und y von 0 bis {self.hoehe - 1}."
        )

    def alle_pixel(self):
        """Liefert alle Pixel nacheinander, Zeile für Zeile."""
        d = self._daten
        b = self.breite
        i = 0
        for y in range(self.hoehe):
            for x in range(b):
                yield Pixel(d, i, x, y)
                i += 4

    def kopie(self):
        """Gibt eine unabhängige Kopie des Bildes zurück."""
        neu = Bild.__new__(Bild)
        neu.breite = self.breite
        neu.hoehe = self.hoehe
        neu._daten = bytearray(self._daten)
        return neu

    def im_bild(self, x, y):
        """True, wenn (x, y) eine gültige Koordinate im Bild ist."""
        return 0 <= x < self.breite and 0 <= y < self.hoehe

    @staticmethod
    def neu(breite, hoehe, farbe=(0, 0, 0)):
        """Erzeugt ein neues, einfarbiges Bild."""
        try:
            r, g, b = farbe
        except (TypeError, ValueError):
            raise ValueError(
                f"farbe braucht genau drei Werte (rot, gruen, blau), nicht {farbe!r}."
            ) from None
        punkt = bytes((_begrenzen(r), _begrenzen(g), _begrenzen(b), 255))
        if type(breite) is not int or type(hoehe) is not int:
            raise TypeError("Breite und Höhe müssen ganze Zahlen sein.")
        if breite < 1 or hoehe < 1:
            raise ValueError(
                f"Ein Bild muss mindestens 1 x 1 Pixel groß sein, nicht {breite} x {hoehe}."
            )
        return Bild(breite, hoehe, punkt * (breite * hoehe))

    def __repr__(self):
        return f"Bild({self.breite} x {self.hoehe})"


def _filter_anwenden(funktion, bild):
    """Ruft einen Filter auf und liefert das Ergebnisbild.

    Ein Filter verändert das Bild direkt (Rückgabe None) oder gibt ein neues
    Bild zurück. Wird vom Worker benutzt, nicht von Schüler*innen.
    """
    ergebnis = funktion(bild)
    if ergebnis is None:
        return bild
    if isinstance(ergebnis, Bild):
        return ergebnis
    raise TypeError(
        f"Der Filter '{funktion.__name__}' hat {type(ergebnis).__name__} zurückgegeben. "
        "Ein Filter verändert das Bild direkt (dann ohne return) "
        "oder gibt ein neues Bild zurück."
    )
