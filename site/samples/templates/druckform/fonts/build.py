"""Makes the fixed font files in this folder from the variable fonts in google/fonts.

LaTeX can't pick a weight or width from a variable font, so each one needs its own file.
Needs Python 3 and fontTools 4.69.1 (pip install fonttools==4.69.1). Run: python build.py
"""

import io
import urllib.parse
import urllib.request
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

COMMIT = "d50d12f162efc7bde4ce60f64b03949c56c9f317"
SOURCE = f"https://raw.githubusercontent.com/google/fonts/{COMMIT}/ofl/"
FOLDER = Path(__file__).resolve().parent

ARCHIVO = "archivo/Archivo[wdth,wght].ttf"
ARCHIVO_ITALIC = "archivo/Archivo-Italic[wdth,wght].ttf"
MARTIAN_MONO = "martianmono/MartianMono[wdth,wght].ttf"

# file name, source, width in percent, weight
FONTS = [
    ("Archivo-Regular", ARCHIVO, 100, 400),
    ("Archivo-Italic", ARCHIVO_ITALIC, 100, 400),
    ("Archivo-SemiBold", ARCHIVO, 100, 600),
    ("Archivo-Bold", ARCHIVO, 100, 700),
    ("Archivo-Title", ARCHIVO, 112, 800),
    ("MartianMono-Regular", MARTIAN_MONO, 100, 400),
    ("MartianMono-Bold", MARTIAN_MONO, 100, 700),
]
LICENSES = {
    "OFL-Archivo.txt": "archivo/OFL.txt",
    "OFL-MartianMono.txt": "martianmono/OFL.txt",
}


def download(path: str) -> bytes:
    with urllib.request.urlopen(SOURCE + urllib.parse.quote(path)) as response:
        return response.read()


def rename(font: TTFont, name: str) -> None:
    """Name the font after its file, so that each one has a name of its own in the PDF."""
    family, style = name.split("-")
    names = font["name"]
    for name_id in (16, 17, 21, 22, 25):
        names.removeNames(nameID=name_id)
    for name_id, text in {1: f"{family} {style}", 2: "Regular", 3: name, 4: name, 6: name}.items():
        names.removeNames(nameID=name_id)
        names.setName(text, name_id, 3, 1, 0x409)


def main() -> None:
    sources = {path: download(path) for path in {source for _, source, _, _ in FONTS}}
    for name, source, width, weight in FONTS:
        # Without recalcTimestamp=False every run would write different files.
        variable = TTFont(io.BytesIO(sources[source]), recalcTimestamp=False)
        font = instancer.instantiateVariableFont(variable, {"wdth": width, "wght": weight})
        rename(font, name)
        font.save(FOLDER / f"{name}.ttf")
    for file, path in LICENSES.items():
        (FOLDER / file).write_bytes(download(path))


if __name__ == "__main__":
    main()
