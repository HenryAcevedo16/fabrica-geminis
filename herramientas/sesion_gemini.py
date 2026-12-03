"""Entrada al CLI de Antigravity (`agy.exe`) y adaptación de su stream-json al registro de producción."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

MODELO = "gemini-medium"
MODELOS_CLI = {
    "gemini-medium": "gemini-4-hydrogen-medium",
    "gemini-high": "gemini-4-hydrogen-high",
    "gemini-low": "gemini-4-hydrogen-low",
}
RAIZ = Path(__file__).resolve().parents[1]
SIN_VENTANA = {"creationflags": subprocess.CREATE_NO_WINDOW} if os.name == "nt" else {}


def binario() -> str | None:
    ruta = os.environ.get("FABRICA_AGY_BIN") or shutil.which("agy")
    if ruta:
        return ruta
    if os.name == "nt":
        candidato = Path.home() / "AppData" / "Local" / "agy" / "bin" / "agy.exe"
        if candidato.is_file():
            return str(candidato)
    return None


def carpeta(cuenta=None) -> Path:
    return Path(cuenta or os.environ.get("AGY_HOME") or Path.home() / ".gemini" / "antigravity").expanduser().resolve()


def entorno(cuenta=None) -> dict:
    env = dict(os.environ)
    env.update(PYTHONUTF8="1", PYTHONIOENCODING="utf-8", FABRICA_RAIZ=str(RAIZ))
    if os.name == "nt":
        env["PATH"] = str(Path(sys.executable).parent) + os.pathsep + env.get("PATH", "")
    return env


def modelo_actual(modelo: str | None) -> str:
    if not modelo or modelo.startswith("claude-") or modelo == "default":
        return MODELO
    return modelo


def orden(exe: str, modelo: str, *, conversacion=None, esfuerzo=None, ideas=False, prompt: str = "") -> list[str]:
    cmd = [exe, "--output-format", "stream-json", "--dangerously-skip-permissions"]
    modelo = modelo_actual(modelo)
    modelo_cli = os.environ.get("FABRICA_GEMINI_MODELO", "").strip() or MODELOS_CLI.get(modelo, "gemini-4-hydrogen-medium")
    if modelo_cli:
        cmd += ["--model", modelo_cli]
    if conversacion:
        cmd += ["--conversation", str(conversacion)]
    if ideas:
        cmd += ["--disable-slash-commands"]
    cmd += ["--print", prompt]
    return cmd


class Registro:
    """Adapta los eventos stream-json de Antigravity CLI (`agy`) al formato JSONL del panel."""

    def __init__(self, modelo: str):
        self.modelo = modelo
        self.texto = ""
        self.error = ""
        self.terminal = None
        self.uso = {}
        self.turnos = 0

    def evento(self, e: dict) -> list[dict]:
        ev = e.get("event")
        if ev == "init":
            init = e.get("init") or {}
            return [{"type": "system", "subtype": "init", "session_id": e.get("conversation_id"),
                     "model": init.get("model") or self.modelo, "proveedor": "antigravity"}]
        if ev == "step_update":
            su = e.get("step_update") or {}
            st = su.get("step_type")
            state = su.get("state")
            delta = su.get("text_delta") or ""
            if st == "agent_response" and delta:
                self.texto += delta
                if state == "DONE":
                    return [self._asistente({"type": "text", "text": self.texto}, f"step-{su.get('step_index', 0)}")]
                return []
            if st == "agent_response" and state == "DONE":
                uso = su.get("usage") or {}
                if uso:
                    self.uso = uso
                if self.texto:
                    return [self._asistente({"type": "text", "text": self.texto}, f"step-{su.get('step_index', 0)}")]
            if st and st not in ("user_input", "agent_response") and state == "ACTIVE":
                return [self._asistente({"type": "tool_use", "name": str(st), "id": f"step-{su.get('step_index', 0)}",
                                         "input": {}}, f"step-{su.get('step_index', 0)}")]
            return []
        if ev == "result":
            res = e.get("result") or {}
            status = str(res.get("status") or "").upper()
            self.terminal = status in ("SUCCESS", "OK", "")
            if not self.terminal:
                self.error = str(res.get("error") or res.get("response") or self.error)
            if res.get("response"):
                self.texto = str(res["response"])
            self.uso = res.get("usage") or self.uso
            self.turnos = max(1, int(res.get("num_turns") or 1))
            return []
        if ev == "error":
            self.error = str(e.get("message") or e.get("error") or self.error)
            self.terminal = False
            return []
        return []

    def _asistente(self, bloque: dict, ident: str, uso=None) -> dict:
        return {"type": "assistant", "message": {"id": ident, "model": self.modelo, "usage": uso or {},
                                                "content": [bloque] if bloque else []}}

    @staticmethod
    def _resultado(ident: str, texto: str) -> dict:
        return {"type": "user", "message": {"content": [{"type": "tool_result", "tool_use_id": ident, "content": texto}]}}

    def cerrar(self, codigo: int, duracion: float = 0, fallo: str = "") -> list[dict]:
        error = bool(fallo) or codigo != 0 or self.terminal is False
        cached = self.uso.get("cache_read_tokens") or 0
        uso = {"input_tokens": max(0, (self.uso.get("input_tokens") or 0) - cached),
               "output_tokens": self.uso.get("output_tokens") or 0, "cache_read_input_tokens": cached}
        return [self._asistente({}, "antigravity-uso", uso),
                {"type": "result", "subtype": "error" if error else "success", "is_error": error,
                 "result": (fallo or self.error or "El CLI de Antigravity terminó con error") if error else self.texto,
                 "num_turns": self.turnos, "duration_ms": round(duracion * 1000), "proveedor": "antigravity"}]


def con_fecha(e: dict) -> dict:
    return {"timestamp": datetime.now(timezone.utc).isoformat(), **e}
