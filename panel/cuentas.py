"""Acceso al panel y cuentas de Codex y los servicios de producción."""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from nucleo import AJUSTES, DATOS, PC_DUENO, RAIZ, SIN_VENTANA, WINDOWS, escribe_json, lee_json

ACCESO = DATOS / "acceso.json"
CLAVES_ENV = RAIZ / "claves.env"
DURACION_SESION = 30 * 86400

SERVICIOS = {
    "GEMINI_API_KEY": {"nombre": "Gemini API", "para": "Para el botón «Generar idea» del panel (opcional; con Antigravity no hace falta)", "obligatoria": False, "donde": "https://aistudio.google.com/apikey"},
    "CARTESIA_API_KEY": {"nombre": "Cartesia", "para": "La voz (o ElevenLabs)", "obligatoria": False, "donde": "https://play.cartesia.ai/keys"},
    "FISH_API_KEY": {"nombre": "Fish Audio", "para": "La voz (o Cartesia / ElevenLabs)", "obligatoria": False, "donde": "https://fish.audio/app/api-keys/"},
    "ELEVENLABS_API_KEY": {"nombre": "ElevenLabs", "para": "La voz (o Cartesia)", "obligatoria": False, "donde": "https://elevenlabs.io/app/settings/api-keys"},
    "VAST_API_KEY": {"nombre": "Vast.ai", "para": "El render en GPU (opcional: sin clave se renderiza en este ordenador)", "obligatoria": False, "donde": "https://cloud.vast.ai/manage-keys/"},
    "CARTESIA_ADMIN_KEY": {"nombre": "Cartesia (admin)", "para": "El uso de toda la cuenta", "obligatoria": False,
                           "donde": "https://play.cartesia.ai/keys/admin"},
}


# ------------------------------------------------------------------------------------------------ la contraseña

class Acceso:
    def __init__(self):
        self.d = lee_json(ACCESO, {}) or {}
        if not self.d.get("secreto"):
            self.d["secreto"] = secrets.token_hex(32)
            escribe_json(ACCESO, self.d, privado=True)
        self._fallos: dict[str, list[float]] = {}
        self._cerrojo = threading.Lock()

    @property
    def configurado(self) -> bool:
        return bool(self.d.get("hash"))

    def token_alta(self) -> str:
        """El permiso para crear la contraseña la primera vez en un servidor abierto (lo imprime el instalador)."""
        self.d = lee_json(ACCESO, self.d) or self.d          # lo puede haber creado `fabrica enlace` desde la consola
        if not self.d.get("alta"):
            self.d["alta"] = secrets.token_urlsafe(18)
            escribe_json(ACCESO, self.d, privado=True)
        return self.d["alta"]

    @staticmethod
    def _hash(clave: str, sal: bytes, n: int = 310_000) -> str:
        return base64.b64encode(hashlib.pbkdf2_hmac("sha256", clave.encode("utf-8"), sal, n)).decode()

    def crea(self, clave: str) -> None:
        sal = secrets.token_bytes(16)
        self.d.update({"hash": self._hash(clave, sal), "sal": base64.b64encode(sal).decode(), "n": 310_000,
                       "creado": time.time(), "alta": None, "version": self.d.get("version", 0) + 1})
        escribe_json(ACCESO, self.d, privado=True)

    def olvida(self) -> None:
        """Borra la contraseña y deja sin valor las sesiones abiertas: quien entre después crea una nueva. Es la orden de
        consola `fabrica clave` (solo quien manda en el servidor): para una contraseña olvidada, o si otro llegó antes a un
        panel recién instalado. El panel en marcha tiene la vieja en memoria: la orden lo reinicia después."""
        self.d = lee_json(ACCESO, self.d) or self.d
        self.d.update({"hash": None, "sal": None, "alta": None, "version": self.d.get("version", 0) + 1})
        escribe_json(ACCESO, self.d, privado=True)

    def comprueba(self, clave: str, ip: str) -> bool:
        with self._cerrojo:
            ahora = time.time()
            f = [t for t in self._fallos.get(ip, []) if ahora - t < 300]
            if len(f) >= 8:
                time.sleep(1.5)
                return False
            ok = bool(self.d.get("hash")) and hmac.compare_digest(
                self._hash(clave, base64.b64decode(self.d["sal"]), int(self.d.get("n", 310_000))), self.d["hash"])
            if not ok:
                self._fallos[ip] = f + [ahora]
                time.sleep(0.6)
            return ok

    def galleta(self) -> str:
        datos = f"{int(time.time()) + DURACION_SESION}.{self.d.get('version', 0)}"
        firma = hmac.new(self.d["secreto"].encode(), datos.encode(), hashlib.sha256).hexdigest()[:40]
        return f"{datos}.{firma}"

    def valida(self, galleta: str | None) -> bool:
        if not galleta or not self.configurado:
            return False
        try:
            caduca, version, firma = galleta.split(".")
        except ValueError:
            return False
        bien = hmac.new(self.d["secreto"].encode(), f"{caduca}.{version}".encode(), hashlib.sha256).hexdigest()[:40]
        return hmac.compare_digest(bien, firma) and int(caduca) > time.time() and int(version) == self.d.get("version", 0)


# ------------------------------------------------------------------------------------------------ las claves

def _lee_env(ruta: Path) -> dict:
    salida = {}
    try:
        for linea in ruta.read_text(encoding="utf-8-sig").splitlines():
            m = re.match(r"^\s*([A-Z_0-9]+)\s*=\s*(.*)$", linea)
            if m:
                salida[m.group(1)] = m.group(2).strip().strip("\"'")
    except OSError:
        pass
    return salida


def valor_clave(nombre: str) -> tuple[str | None, str]:
    """(valor, de dónde sale). El valor no sale del servidor."""
    try:
        import claves
        v = claves.clave(nombre, obligatoria=False)
    except Exception:
        v = None
    if not v:
        v = os.environ.get(nombre) or _lee_env(CLAVES_ENV).get(nombre)
    if not v:
        return None, ""
    if os.environ.get(nombre):
        return v, "variable de entorno"
    if _lee_env(CLAVES_ENV).get(nombre):
        return v, "panel"
    return v, "este ordenador"


def estado_claves() -> dict:
    salida = {}
    for nombre, s in SERVICIOS.items():
        v, origen = valor_clave(nombre)
        salida[nombre] = {**s, "puesta": bool(v), "final": ("…" + v[-4:]) if v and len(v) > 8 else ("…" if v else ""),
                          "origen": origen}
    return salida


def guarda_clave(nombre: str, valor: str) -> None:
    if nombre not in SERVICIOS:
        raise ValueError("servicio desconocido")
    lineas, puesta = [], False
    if CLAVES_ENV.is_file():
        for linea in CLAVES_ENV.read_text(encoding="utf-8-sig").splitlines():
            if re.match(rf"^\s*{nombre}\s*=", linea):
                if valor:
                    lineas.append(f"{nombre}={valor}")
                puesta = True
            else:
                lineas.append(linea)
    if not puesta and valor:
        lineas.append(f"{nombre}={valor}")
    destino = CLAVES_ENV.resolve()                     # en la VPS es un enlace a datos/claves.env: se escribe en el destino
    tmp = destino.with_name(destino.name + ".tmp")
    tmp.write_text("\n".join(lineas) + "\n", encoding="utf-8")
    if not WINDOWS:
        os.chmod(tmp, 0o600)
    os.replace(tmp, destino)
    os.environ.pop(nombre, None) if not valor else None


def _pide(url: str, cabeceras: dict, timeout: int = 15) -> tuple[int, dict | list | None]:
    req = urllib.request.Request(url, headers={"User-Agent": "nocturno-panel", **cabeceras})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read().decode("utf-8") or "null")
    except urllib.error.HTTPError as e:
        return e.code, None
    except (urllib.error.URLError, OSError, ValueError):
        return 0, None


def prueba_clave(nombre: str, valor: str) -> tuple[bool, str]:
    """Si la clave funciona, con una llamada que no gasta nada."""
    valor = (valor or "").strip()
    if len(valor) < 8:
        return False, "Esa clave es demasiado corta"
    if nombre == "GEMINI_API_KEY":
        c, _ = _pide(f"https://generativelanguage.googleapis.com/v1beta/models?key={urllib.parse.quote(valor)}", {})
        return (True, "Funciona") if c == 200 else (False, "Gemini no acepta esta clave" if c in (400, 401, 403) else f"Gemini no contesta ({c})")
    if nombre == "CARTESIA_API_KEY":
        c, _ = _pide("https://api.cartesia.ai/voices?limit=1", {"X-Api-Key": valor, "Cartesia-Version": "2026-08-14"})
        return (True, "Funciona") if c == 200 else (False, "Cartesia no acepta esta clave" if c in (401, 403) else f"Cartesia no contesta ({c})")
    if nombre == "FISH_API_KEY":
        c, _ = _pide("https://api.fish.audio/wallet/self/api-credit", {"Authorization": f"Bearer {valor}"})
        return (False, "Fish Audio no acepta esta clave") if c in (401, 403) else (True, "Guardada")
    if nombre == "ELEVENLABS_API_KEY":
        c, _ = _pide("https://api.elevenlabs.io/v1/models", {"xi-api-key": valor})
        return (True, "Funciona") if c == 200 else (False, "ElevenLabs no acepta esta clave" if c in (401, 403) else f"ElevenLabs no contesta ({c})")
    if nombre == "VAST_API_KEY":
        c, d = _pide("https://console.vast.ai/api/v0/users/current/", {"Authorization": f"Bearer {valor}"})
        if c == 200 and isinstance(d, dict):
            return True, f"Funciona. Saldo: {float(d.get('credit') or 0):.2f} $"
        return False, "vast.ai no acepta esta clave" if c in (401, 403) else f"vast.ai no contesta ({c})"
    if nombre == "CARTESIA_ADMIN_KEY":
        if not valor.startswith("sk_car_admin"):
            return False, "Una clave de administración de Cartesia empieza por sk_car_admin (se crea en play.cartesia.ai/keys/admin)"
        c, d = _pide("https://api.cartesia.ai/usage/credits", {"Authorization": f"Bearer {valor}", "Cartesia-Version": "2026-08-14"})
        if c == 200 and isinstance(d, dict):
            total = sum(int(x.get("credits") or 0) for x in d.get("data") or [] if isinstance(x, dict))
            return True, f"Funciona: la cuenta lleva {total:,} créditos hoy".replace(",", ".")
        return False, ("Cartesia no acepta esta clave de administración" if c in (401, 403) else f"Cartesia no contesta ({c})")
    return False, "servicio desconocido"


def registra_llave_vast() -> tuple[bool, str]:
    """La llave SSH con la que manos.py entra en las máquinas alquiladas, dada de alta en la cuenta de vast.ai del usuario
    (vast.ai la pone en cada máquina nueva). En la VPS la crea el instalador; aquí solo se registra si no estaba ya.
    Probado contra la API el 20-11-2026 con una llave de usar y tirar (alta, no duplica, y se borró)."""
    llave = Path(os.environ.get("MANOS_SSH_KEY") or Path.home() / ".ssh" / "vast_ed25519")
    pub = llave.with_name(llave.name + ".pub")
    if not pub.is_file():
        return False, "No hay llave SSH para vast.ai en este servidor (la crea el instalador)"
    valor, _ = valor_clave("VAST_API_KEY")
    if not valor:
        return False, "Falta la clave de vast.ai"
    texto = pub.read_text(encoding="utf-8").strip()
    cab = {"Authorization": f"Bearer {valor}", "Content-Type": "application/json"}
    c, d = _pide("https://console.vast.ai/api/v0/ssh/", cab)
    if c == 200:
        lista = d if isinstance(d, list) else (d or {}).get("ssh_keys") or (d or {}).get("keys") or []
        if any(texto.split()[1] in str(x) for x in lista if isinstance(x, (dict, str))):
            return True, "La llave SSH ya estaba dada de alta en vast.ai"
    # vast.ai deja una petición por segundo (medido el 20-11-2026: el borrado seguido dio 429): pausa y, si hace falta, otra vez
    for intento in range(4):
        time.sleep(1.5 if intento == 0 else 3)
        req = urllib.request.Request("https://console.vast.ai/api/v0/ssh/", data=json.dumps({"ssh_key": texto}).encode(),
                                     headers={"User-Agent": "nocturno-panel", **cab}, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                return (200 <= r.status < 300), "Llave SSH dada de alta en vast.ai"
        except urllib.error.HTTPError as e:
            if e.code == 429:
                continue
            return False, f"vast.ai no aceptó la llave SSH (HTTP {e.code})"
        except (urllib.error.URLError, OSError) as e:
            return False, f"No se pudo dar de alta la llave SSH: {e}"
    return False, "vast.ai pide esperar: vuelve a guardar la clave en un minuto"


# ------------------------------------------------------------------------------------------------ sesión local de Codex

from sesion_codex import binario as _codex_bin, carpeta as _carpeta_codex, entorno as _entorno_cli


class Cuentas:
    def __init__(self):
        self.acceso = Acceso()
        self._estados = {}
        self._cerrojo = threading.Lock()

    def _conectada(self, carpeta: Path, forzar=False) -> bool:
        exe = _codex_bin()
        if not exe:
            return False
        with self._cerrojo:
            hasta, conectada = self._estados.get(carpeta, (0, False))
            if not forzar and time.monotonic() < hasta:
                return conectada
            try:
                r = subprocess.run([exe, "login", "status"], env=_entorno_cli(carpeta), capture_output=True,
                                   timeout=8, **SIN_VENTANA)
                conectada = r.returncode == 0
            except (OSError, subprocess.TimeoutExpired):
                conectada = False
            self._estados[carpeta] = (time.monotonic() + 15, conectada)
            return conectada

    def carpeta_codex(self, forzar=False) -> Path | None:
        import sesion_gemini
        return sesion_gemini.carpeta() if sesion_gemini.binario() else None

    def cuentas_locales(self) -> list[dict]:
        c = self.carpeta_codex()
        return [{"carpeta": str(c), "nombre": "Antigravity CLI (agy)", "activa_escritorio": True}] if c else []

    def estado_codex(self, forzar=False) -> dict:
        c = self.carpeta_codex(forzar)
        return {"conectada": c is not None, "carpeta": str(c) if c else "", "nombre": "Antigravity CLI (agy)" if c else ""}

    def usa_carpeta(self, carpeta: str) -> dict:
        candidatas = {c["carpeta"] for c in self.cuentas_locales()}
        if carpeta not in candidatas:
            return {"ok": False, "error": "Elige un perfil de Codex con sesión iniciada."}
        AJUSTES.cambia({"codex": {"cuenta": carpeta}})
        return {"ok": True}
