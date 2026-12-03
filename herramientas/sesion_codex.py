"""Entrada al CLI de Codex y adaptación de su JSONL al registro de producción."""
from __future__ import annotations

import json
import os
import queue
import shutil
import subprocess
import sys
import threading
from datetime import datetime, timezone
from pathlib import Path

MODELO = "default"
RAIZ = Path(__file__).resolve().parents[1]
SIN_VENTANA = {"creationflags": subprocess.CREATE_NO_WINDOW} if os.name == "nt" else {}


def binario() -> str | None:
    return None


def carpeta(cuenta=None) -> Path:
    return Path(cuenta or os.environ.get("CODEX_HOME") or Path.home() / ".codex").expanduser().resolve()


def entorno(cuenta=None) -> dict:
    env = dict(os.environ)
    if carpeta(cuenta) != carpeta():
        for clave in ("OPENAI_API_KEY", "CODEX_API_KEY", "CODEX_ACCESS_TOKEN"):
            env.pop(clave, None)
    env.update(CODEX_HOME=str(carpeta(cuenta)), PYTHONUTF8="1", PYTHONIOENCODING="utf-8", FABRICA_RAIZ=str(RAIZ))
    if os.name == "nt":
        env["PATH"] = str(Path(sys.executable).parent) + os.pathsep + env.get("PATH", "")
    return env


def modelo_actual(modelo: str | None) -> str:
    if not modelo or modelo.startswith("claude-"):
        return MODELO
    return modelo


def orden(exe: str, modelo: str, *, conversacion=None, esfuerzo=None, ideas=False) -> list[str]:
    cmd = [exe, "exec"]
    if conversacion:
        cmd += ["resume"]
    cmd += ["--json", "--skip-git-repo-check", "-c", 'approval_policy="never"']
    if ideas:
        cmd += ["--ephemeral", "--ignore-user-config", "-c", 'sandbox_mode="read-only"',
                "-c", 'web_search="disabled"', "-c", "features.multi_agent=false",
                "-c", 'shell_environment_policy.inherit="none"']
    else:
        cmd += ["-c", 'sandbox_mode="workspace-write"', "-c", "sandbox_workspace_write.network_access=true",
                "-c", 'web_search="live"']
    modelo = modelo_actual(modelo)
    if modelo == MODELO:
        modelo = os.environ.get("FABRICA_CODEX_MODELO", "")
    if modelo:
        cmd += ["--model", modelo]
    if esfuerzo:
        cmd += ["-c", f"model_reasoning_effort={json.dumps(esfuerzo)}"]
    if conversacion:
        cmd.append(conversacion)
    return cmd + ["-"]


def solicitud(metodo: str, cuenta=None, params=None, timeout: float = 12) -> dict:
    """Una llamada JSON-RPC por stdio. El CLI administra la sesión de ChatGPT."""
    exe = binario()
    if not exe:
        raise RuntimeError("No encuentro el CLI de Codex")
    respuestas = queue.Queue()
    with subprocess.Popen([exe, "app-server", "--listen", "stdio://"], cwd=RAIZ, env=entorno(cuenta),
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                          text=True, encoding="utf-8", errors="replace", **SIN_VENTANA) as p:
        def recibe():
            try:
                for linea in p.stdout:
                    try:
                        evento = json.loads(linea)
                    except ValueError:
                        continue
                    if isinstance(evento, dict) and evento.get("id") in (1, 2):
                        respuestas.put(evento)
            finally:
                respuestas.put(None)

        lector = threading.Thread(target=recibe, daemon=True)
        lector.start()

        def envia(evento):
            p.stdin.write(json.dumps(evento) + "\n")
            p.stdin.flush()

        def respuesta():
            evento = respuestas.get(timeout=timeout)
            if evento is None:
                raise RuntimeError("Codex cerró la conexión")
            if evento.get("error"):
                raise RuntimeError(str(evento["error"].get("message") or "Codex no pudo responder")[:180])
            return evento.get("result") or {}

        try:
            envia({"id": 1, "method": "initialize", "params": {
                "clientInfo": {"name": "fabrica-local", "version": "1.0"}}})
            respuesta()
            envia({"method": "initialized"})
            mensaje = {"id": 2, "method": metodo}
            if params is not None:
                mensaje["params"] = params
            envia(mensaje)
            return respuesta()
        except (OSError, queue.Empty) as e:
            raise RuntimeError("No se pudo consultar el CLI de Codex") from e
        finally:
            if p.poll() is None:
                p.kill()
            lector.join(timeout=2)


class Registro:
    """Conserva el contrato del panel y los registros históricos de la fábrica."""

    def __init__(self, modelo: str):
        self.modelo = modelo
        self.texto = ""
        self.error = ""
        self.terminal = None
        self.uso = {}
        self.turnos = 0
        self.ayudantes = set()

    def evento(self, e: dict) -> list[dict]:
        tipo = e.get("type")
        if tipo == "thread.started":
            return [{"type": "system", "subtype": "init", "session_id": e.get("thread_id"),
                     "model": self.modelo, "proveedor": "codex"}]
        if tipo in ("error", "turn.failed"):
            error = e.get("error")
            mensaje = error.get("message") if isinstance(error, dict) else error
            self.error = str(mensaje or e.get("message") or self.error)
            if tipo == "turn.failed":
                self.terminal = False
            return []
        if tipo == "turn.completed":
            self.terminal = True
            self.turnos += 1
            self.uso = e.get("usage") or {}
            return []
        if tipo not in ("item.started", "item.updated", "item.completed"):
            return []
        i = e.get("item") or {}
        k, ident = i.get("type"), i.get("id")
        if k == "agent_message" and tipo == "item.completed":
            self.texto = i.get("text") or ""
            return [self._asistente({"type": "text", "text": self.texto}, ident)]
        if k == "command_execution":
            if tipo == "item.started":
                return [self._asistente({"type": "tool_use", "name": "Bash", "id": ident,
                                         "input": {"command": i.get("command") or ""}}, ident)]
            if tipo == "item.completed":
                salida = i.get("aggregated_output") or ""
                return [self._resultado(ident, "pedida a Cartesia\n" * salida.count("pedida a Cartesia"))]
        if k == "web_search" and tipo == "item.completed":
            return [self._asistente({"type": "tool_use", "name": "WebSearch", "id": ident,
                                     "input": {"query": i.get("query") or ""}}, ident)]
        if k == "collab_tool_call":
            eventos = []
            for hilo, estado in (i.get("agents_states") or {}).items():
                estado = estado.get("status") if isinstance(estado, dict) else estado
                if hilo not in self.ayudantes:
                    self.ayudantes.add(hilo)
                    eventos.append(self._asistente({"type": "tool_use", "name": "Agent", "id": hilo,
                                                    "input": {"description": "Subagente de Codex"}}, str(hilo)))
                if str(estado).lower() in ("completed", "errored", "shutdown", "not_found"):
                    eventos.append(self._resultado(hilo, ""))
            return eventos
        return []

    def _asistente(self, bloque: dict, ident: str, uso=None) -> dict:
        return {"type": "assistant", "message": {"id": ident, "model": self.modelo, "usage": uso or {},
                                                "content": [bloque] if bloque else []}}

    @staticmethod
    def _resultado(ident: str, texto: str) -> dict:
        return {"type": "user", "message": {"content": [{"type": "tool_result", "tool_use_id": ident, "content": texto}]}}

    def cerrar(self, codigo: int, duracion: float = 0, fallo: str = "") -> list[dict]:
        error = bool(fallo) or codigo != 0 or self.terminal is not True
        cached = self.uso.get("cached_input_tokens") or 0
        uso = {"input_tokens": max(0, (self.uso.get("input_tokens") or 0) - cached),
               "output_tokens": self.uso.get("output_tokens") or 0, "cache_read_input_tokens": cached}
        return [self._asistente({}, "codex-uso", uso),
                {"type": "result", "subtype": "error" if error else "success", "is_error": error,
                 "result": (fallo or self.error or "El CLI terminó sin completar el turno") if error else self.texto,
                 "num_turns": self.turnos, "duration_ms": round(duracion * 1000), "proveedor": "codex"}]


def con_fecha(e: dict) -> dict:
    return {"timestamp": datetime.now(timezone.utc).isoformat(), **e}
