import sys
from pathlib import Path

import pytest

PYTHON_ORDNER = Path(__file__).resolve().parent.parent / "python"
sys.path.insert(0, str(PYTHON_ORDNER))

from bildlib import Bild, Pixel  # noqa: E402


@pytest.fixture
def vorlage():
    """Führt vorlage.py so aus wie der Worker: Bild und Pixel sind schon da."""
    code = (PYTHON_ORDNER / "vorlage.py").read_text(encoding="utf-8")
    ns = {"Bild": Bild, "Pixel": Pixel, "__name__": "__schuelercode__"}
    exec(compile(code, "<dein Code>", "exec"), ns)
    return ns


@pytest.fixture
def bunt():
    """Kleines Testbild mit unterschiedlichen Farben."""
    b = Bild.neu(7, 5)
    for p in b.alle_pixel():
        p.farbe = (p.x * 30, p.y * 50, (p.x * p.y * 17) % 256)
    return b
