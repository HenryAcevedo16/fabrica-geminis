"""Deja la fábrica lista para instalarse con un comando desde una página web: en la carpeta que se le diga pone

    instalar.sh                 el instalador (panel/instalar.sh tal como está commiteado)
    fabrica-de-youtube.tar.gz   el código commiteado (git archive de HEAD), con un VERSION dentro: «<commit> · <fecha>»

y el instalador baja el paquete de esa misma carpeta (NOCTURNO_ORIGEN; por defecto, la de su landing en recursos.skilio.com).
Solo va lo commiteado: si hay cambios sin commitear en ficheros del repositorio, avisa de que no entran.

    python panel/empaquetar.py <carpeta-de-la-landing>

Después se publica la carpeta (con la landing) y en cada servidor ya instalado basta `fabrica actualizar`.
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
PAQUETE = "fabrica-de-youtube.tar.gz"


def git(*args: str) -> str:
    return subprocess.run(["git", "-C", str(RAIZ), *args], check=True, capture_output=True, text=True, encoding="utf-8").stdout


def main() -> int:
    if len(sys.argv) != 2:
        print((__doc__ or "").strip())
        return 2
    destino = Path(sys.argv[1]).resolve()
    if not (destino / "index.html").is_file():
        print(f"{destino} no parece la carpeta de una landing (no tiene index.html)")
        return 1
    # lo sin commitear no entra (puede ser trabajo a medias de otra sesión): se avisa, para que nadie lo dé por subido
    sucio = git("status", "--porcelain", "--untracked-files=no").strip()
    if sucio:
        print("Ojo: esto está cambiado y sin commitear, y NO va en el paquete:\n" + sucio + "\n")

    commit = git("rev-parse", "--short", "HEAD").strip()
    fecha = git("log", "-1", "--format=%cd", "--date=format:%d-%m-%Y").strip()
    version = f"{commit} · {fecha}"
    (destino / PAQUETE).unlink(missing_ok=True)
    git("archive", "--format=tar.gz", f"--add-virtual-file=VERSION:{version}\n", "-o", str(destino / PAQUETE), "HEAD")
    # el instalador, con sus finales de línea de Linux, tal como está en el commit
    (destino / "instalar.sh").write_bytes(subprocess.run(["git", "-C", str(RAIZ), "show", "HEAD:panel/instalar.sh"],
                                                         check=True, capture_output=True).stdout)
    for nombre in (PAQUETE, "instalar.sh"):
        print(f"{nombre:28} {(destino / nombre).stat().st_size / 1024:8.0f} KB")
    print(f"Versión {version} en {destino}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
