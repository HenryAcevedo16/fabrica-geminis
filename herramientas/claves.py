"""Las claves de la fábrica: de dónde sale cada una, sin enseñarla nunca.

Por este orden: la variable de entorno; `claves.env` en la raíz de la fábrica (lo que rellenará el panel en la VPS; fuera del
control de versiones); y, en el PC del dueño, `C:\\IA\\secrets\\.env` (Cartesia) y
`~/.config/vastai/vast_api_key` (vast.ai).

    from claves import clave
    clave("CARTESIA_API_KEY")        # la devuelve o lanza FaltaClave con dónde ponerla
    python claves.py                 # qué claves hay (sin su valor)
"""
from __future__ import annotations

import os
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
FICHEROS = [RAIZ / "claves.env"] + ([Path(r"C:\IA\secrets\.env")] if os.name == "nt" else [])  # el segundo, solo en el PC del dueño
VAST = Path.home() / ".config" / "vastai" / "vast_api_key"
TODAS = ("CARTESIA_API_KEY", "ELEVENLABS_API_KEY", "FISH_API_KEY", "VAST_API_KEY")


class FaltaClave(RuntimeError):
    pass


def _de_fichero(nombre: str) -> str | None:
    for f in FICHEROS:
        if not f.is_file():
            continue
        for linea in f.read_text(encoding="utf-8-sig").splitlines():
            m = re.match(r"^\s*([A-Z_0-9]+)\s*=\s*(.*)$", linea)
            if m and m.group(1) == nombre and m.group(2).strip():
                return m.group(2).strip().strip("\"'")
    return None


def clave(nombre: str, obligatoria: bool = True) -> str | None:
    v = (os.environ.get(nombre) or "").strip() or _de_fichero(nombre)
    if not v and nombre == "VAST_API_KEY" and VAST.is_file():
        v = VAST.read_text(encoding="utf-8").strip()
    if not v and obligatoria:
        raise FaltaClave(f"falta {nombre}: ponla en el entorno o en {RAIZ / 'claves.env'} (una línea {nombre}=...)")
    return v or None


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    for n in TODAS:
        v = clave(n, obligatoria=False)
        print(f"{n:22} {'puesta (…' + v[-4:] + ')' if v else 'FALTA'}")
