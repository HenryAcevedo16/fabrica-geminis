"""La Fábrica de YouTube (el panel de la fábrica de shorts): lo común a todo el panel (rutas, ajustes, procesos y ficheros).

El panel no hace vídeos: los hace `fabrica.py` (el agente de Codex con su skill, el motor y las herramientas). El panel los
encarga, los sigue, enseña lo que cuestan y guarda las cuentas. Todo lo suyo vive en `panel/datos/` (o NOCTURNO_DATOS), fuera
de la fábrica, y no toca nada de lo que leen los agentes.
"""
from __future__ import annotations

import json
import os
import re
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

MARCA = "Fábrica de YouTube"           # se llamó Nocturno hasta el 20-11-2026
LEMA = "Shorts con IA mientras duermes"
VERSION = "0.1.0"

PANEL = Path(__file__).resolve().parent
RAIZ = PANEL.parent                                   # la fábrica (fabrica-shorts/)
VIDEOS = RAIZ / "videos"
HERRAMIENTAS = RAIZ / "herramientas"
WEB = PANEL / "web"
FUENTES = RAIZ / "motor" / "fuentes"
DATOS = Path(os.environ.get("NOCTURNO_DATOS") or PANEL / "datos")
WINDOWS = os.name == "nt"
PYTHON = sys.executable
PC_DUENO = False

if str(HERRAMIENTAS) not in sys.path:
    sys.path.insert(0, str(HERRAMIENTAS))

DATOS.mkdir(parents=True, exist_ok=True)
for _d in ("miniaturas", "papelera", "registros"):
    (DATOS / _d).mkdir(exist_ok=True)

# ------------------------------------------------------------------------------------------------ catálogos

import sesion_codex

MODELO_DEFECTO = "gemini-medium"
MODELOS = {
    "gemini-medium": {
        "nombre": "Gemini 4 (Medium)",
        "cupo": "semanal",
        "lema": "Equilibrio entre velocidad y calidad",
        "detalle": "Usa Gemini en Antigravity con modo Medium.",
    },
    "gemini-high": {
        "nombre": "Gemini 4 (High)",
        "cupo": "fable",
        "lema": "Máximo razonamiento para guiones y escenas complejas",
        "detalle": "Usa Gemini en Antigravity con modo High.",
    },
    "gemini-low": {
        "nombre": "Gemini 4 (Low)",
        "cupo": "semanal",
        "lema": "Más rápido para pruebas y borradores",
        "detalle": "Usa Gemini en Antigravity con modo Low.",
    },
}
# todos los idiomas y acentos: los de herramientas/idiomas.py (el panel enseña su bandera y su nombre)
sys.path.insert(0, str(HERRAMIENTAS))
import idiomas as _idiomas  # noqa: E402
IDIOMAS = {k: {"nombre": i["nombre"], "corto": i["corto"], "idioma": i["idioma"], "nativo": i["nativo"], "acento": i["acento"],
               "bandera": i["bandera"], "guion": i["guion"]} for k, i in _idiomas.IDIOMAS.items()}
PLANES_CODEX = {"otro": {"nombre": "Gemini (Antigravity)", "precio": 0.0}}
# Cartesia: 1 crédito por carácter con Sonic. Las cifras de su web (noviembre de 2026); editables en Ajustes.
PLANES_CARTESIA = {
    "pro": {"nombre": "Pro", "precio": 5.0, "creditos": 100_000},
    "startup": {"nombre": "Startup", "precio": 49.0, "creditos": 1_250_000},
    "scale": {"nombre": "Scale", "precio": 299.0, "creditos": 8_000_000},
}

AJUSTES_DEFECTO = {
    "codex": {"cuenta": "", "plan": "auto", "precio_mes": None, "semanas_mes": 4},
    # el plan de Cartesia: por defecto el de 5 $ (la API no dice cuál es); su uso se cuenta en los últimos 30 días
    "cartesia": {"plan": "pro"},
    "vast": {"aviso_saldo": 1.0},
    "produccion": {"paralelo": 3, "tope_cupo": 92, "modelo": MODELO_DEFECTO, "idioma": "es-ES", "voces": {}, "revisar": False,
                   "reanudar_solo": True, "max_min": 300},
    "onboarding": {"hecho": False},
}

# ------------------------------------------------------------------------------------------------ ficheros

_CERROJO_FICHEROS = threading.Lock()


def lee_json(ruta: Path, defecto=None):
    try:
        return json.loads(Path(ruta).read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        return defecto


def escribe_json(ruta: Path, dato, privado: bool = False) -> None:
    """Escritura atómica: nunca queda un fichero a medias si el proceso muere escribiendo."""
    ruta = Path(ruta)
    tmp = ruta.with_name(ruta.name + f".{os.getpid()}.tmp")
    with _CERROJO_FICHEROS:
        tmp.write_text(json.dumps(dato, ensure_ascii=False, indent=1), encoding="utf-8")
        if privado and not WINDOWS:
            os.chmod(tmp, 0o600)
        os.replace(tmp, ruta)


def apunta_linea(ruta: Path, dato: dict) -> None:
    with _CERROJO_FICHEROS, Path(ruta).open("a", encoding="utf-8") as f:
        f.write(json.dumps(dato, ensure_ascii=False) + "\n")


def lineas_json(ruta: Path) -> list[dict]:
    salida = []
    try:
        for linea in Path(ruta).read_text(encoding="utf-8", errors="replace").splitlines():
            try:
                salida.append(json.loads(linea))
            except ValueError:
                pass
    except OSError:
        pass
    return salida


def cola(ruta: Path, n: int = 32768) -> str:
    """El final de un fichero de texto (los registros crecen a decenas de MB: nunca se leen enteros)."""
    try:
        with Path(ruta).open("rb") as f:
            f.seek(0, 2)
            tam = f.tell()
            f.seek(max(0, tam - n))
            texto = f.read().decode("utf-8", errors="replace")
        if tam > n:
            texto = texto.split("\n", 1)[-1]
        return texto
    except OSError:
        return ""


def mtime(ruta: Path) -> float:
    try:
        return Path(ruta).stat().st_mtime
    except OSError:
        return 0.0


# ------------------------------------------------------------------------------------------------ ajustes

class Ajustes:
    def __init__(self):
        self.ruta = DATOS / "ajustes.json"
        self._cerrojo = threading.Lock()
        self.d = self._mezcla(AJUSTES_DEFECTO, lee_json(self.ruta, {}) or {})
        if self.d["produccion"].get("modelo") not in MODELOS:
            self.d["produccion"]["modelo"] = MODELO_DEFECTO
        self.d.pop("claude", None)

    @staticmethod
    def _mezcla(base: dict, encima: dict) -> dict:
        salida = json.loads(json.dumps(base))
        for k, v in (encima or {}).items():
            if isinstance(v, dict) and isinstance(salida.get(k), dict):
                salida[k] = Ajustes._mezcla(salida[k], v)
            else:
                salida[k] = v
        return salida

    def get(self, seccion: str, clave: str | None = None, defecto=None):
        s = self.d.get(seccion) or {}
        return s if clave is None else s.get(clave, defecto)

    def cambia(self, cambios: dict) -> dict:
        with self._cerrojo:
            self.d = self._mezcla(self.d, cambios)
            escribe_json(self.ruta, self.d)
            return self.d


AJUSTES = Ajustes()

# ------------------------------------------------------------------------------------------------ procesos

if WINDOWS:
    import ctypes

    def vivo(pid) -> bool:
        try:
            pid = int(pid)
        except (TypeError, ValueError):
            return False
        if pid <= 0:
            return False
        k32 = ctypes.windll.kernel32
        h = k32.OpenProcess(0x1000, False, pid)            # PROCESS_QUERY_LIMITED_INFORMATION
        if not h:
            return False
        codigo = ctypes.c_ulong()
        ok = k32.GetExitCodeProcess(h, ctypes.byref(codigo))
        k32.CloseHandle(h)
        return bool(ok) and codigo.value == 259             # STILL_ACTIVE
else:
    def vivo(pid) -> bool:
        try:
            pid = int(pid)
            os.kill(pid, 0)
        except (TypeError, ValueError, OSError):
            return False
        try:                                                # un zombi no es un proceso vivo
            with open(f"/proc/{pid}/stat") as f:
                return f.read().split(") ", 1)[1][:1] != "Z"
        except OSError:
            return True


def mata_arbol(pid) -> bool:
    """El proceso y todo lo que lanzó (el orquestador, el CLI de Codex, sus subagentes y sus órdenes)."""
    try:
        pid = int(pid)
    except (TypeError, ValueError):
        return False
    if not vivo(pid):
        return False
    if WINDOWS:
        subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True)
    else:
        try:
            os.killpg(os.getpgid(pid), signal.SIGTERM)
            for _ in range(20):
                if not vivo(pid):
                    break
                time.sleep(0.25)
            if vivo(pid):
                os.killpg(os.getpgid(pid), signal.SIGKILL)
        except OSError:
            try:
                os.kill(pid, signal.SIGKILL)
            except OSError:
                pass
    return True


SIN_VENTANA: dict = {"creationflags": 0x08000000} if WINDOWS else {}


def corre(args: list, timeout: float = 120, entorno: dict | None = None, cwd: Path | None = None) -> subprocess.CompletedProcess:
    env = {**os.environ, "PYTHONUTF8": "1", **(entorno or {})}
    return subprocess.run([str(a) for a in args], capture_output=True, text=True, encoding="utf-8", errors="replace",
                          timeout=timeout, cwd=str(cwd or RAIZ), env=env, **SIN_VENTANA)


def slug(texto: str, n: int = 5) -> str:
    import unicodedata
    t = unicodedata.normalize("NFKD", texto or "").encode("ascii", "ignore").decode().lower()
    t = re.sub(r"https?://(www\.)?", "", t)
    vacias = {"de", "la", "el", "los", "las", "un", "una", "y", "en", "a", "que", "del", "por", "con", "the", "of", "and", "an",
              "to", "in", "on", "for", "com", "es", "org", "html", "www", "wiki"}
    palabras = [p for p in re.split(r"[^a-z0-9]+", t) if p and p not in vacias][:n]
    return "-".join(palabras)[:48].strip("-") or "video"
