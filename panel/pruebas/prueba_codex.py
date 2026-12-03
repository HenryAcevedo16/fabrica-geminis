"""Regresión del adaptador de Codex. Se ejecuta sin autenticación ni red."""
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from subprocess import CompletedProcess
from unittest.mock import patch

RAIZ = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(RAIZ), str(RAIZ / "panel"), str(RAIZ / "herramientas")]

import fabrica
import sesion_codex


class CodexTests(unittest.TestCase):
    def test_productor_espera_y_retoma_el_hilo(self):
        fuente = """
import json, pathlib, sys
prompt = sys.stdin.read()
def emite(**evento):
    print(json.dumps(evento), flush=True)
emite(type="thread.started", thread_id="0199a213-81c0-7800-8aa1-bbab2a035a53")
if len(sys.argv) == 2:
    emite(type="turn.failed", error={"message": "Codex usage limit reached"})
    raise SystemExit(1)
v = pathlib.Path(sys.argv[1]) / "prueba"
(v / "guion.txt").write_text("Casi parece magia.", encoding="utf-8")
(v / "guion.md").write_text("Gancho.", encoding="utf-8")
assert "límite de uso de Codex" in prompt
emite(type="item.completed", item={"id": "item_0", "type": "agent_message", "text": "Guion listo."})
emite(type="turn.completed", usage={"input_tokens": 101, "cached_input_tokens": 90, "output_tokens": 23})
"""
        with tempfile.TemporaryDirectory() as temp:
            videos = Path(temp)
            prueba = videos / "prueba"
            prueba.mkdir()
            (prueba / "encargo.json").write_text(json.dumps({
                "nombre": "prueba", "idioma": "es-ES", "idioma_nombre": "español",
                "duracion_objetivo": 55, "nicho": "", "idea": "prueba", "fuente_url": "", "fuente_fichero": "",
                "modelo": "claude-opus-5-5",
            }), encoding="utf-8")
            cli = videos / "codex_falso.py"
            cli.write_text(fuente, encoding="utf-8")
            sin_cupo = {"disponible": False}
            limite = {"disponible": True, "ventanas": [
                {"tipo": "session", "pct": 100, "modo": "", "reinicio": time.time() + 300},
            ]}

            def orden(exe, modelo, *, conversacion, esfuerzo):
                self.assertEqual(modelo, "default")
                cmd = [exe, str(cli), str(videos)]
                return cmd + ([conversacion] if conversacion else [])

            with (patch.object(fabrica, "VIDEOS", videos), patch.object(fabrica, "RAIZ", videos),
                  patch.object(fabrica.cupo, "leer", side_effect=[sin_cupo, limite]),
                  patch.object(fabrica.cupo, "apunta", return_value=sin_cupo),
                  patch.object(fabrica.sesion_codex, "binario", return_value=sys.executable),
                  patch.object(fabrica.sesion_codex, "orden", side_effect=orden),
                  patch.object(fabrica, "_espera") as espera,
                  patch.dict(os.environ, {"FABRICA_SIN_MAQUINAS": "1", "FABRICA_CUENTAS": ""}),
                  patch.object(sys, "argv", ["fabrica.py", "producir", "prueba", "--hasta", "2"])):
                self.assertEqual(fabrica.producir(), 0)
            espera.assert_called_once()
            self.assertEqual(espera.call_args.args[1]["tipo"], "session")
            filas = [json.loads(linea) for linea in (prueba / "sesiones.jsonl").read_text(encoding="utf-8").splitlines()]
            self.assertEqual([f["error"] for f in filas], [True, False])
            self.assertEqual(filas[0]["conversacion"], filas[1]["conversacion"])
            self.assertEqual(filas[1]["tokens"]["output_tokens"], 23)
            self.assertNotIn("coste_api_usd", filas[1])
            from videos import LectorSesion
            lector = LectorSesion(prueba / "sesion-2.jsonl")
            lector.actualiza()
            self.assertEqual(lector.tokens["default"], {"in": 11, "out": 23, "cr": 90, "cw": 0})
            self.assertEqual(lector.resultado["result"], "Guion listo.")
            self.assertEqual(lector.coste_api({}), 0)

    def test_orden_codex(self):
        with patch.dict(os.environ, {"FABRICA_CODEX_MODELO": ""}):
            orden = sesion_codex.orden("codex", "default", conversacion="hilo", esfuerzo="high")
            self.assertEqual(orden[:3], ["codex", "exec", "resume"])
            self.assertEqual(orden[-2:], ["hilo", "-"])
            self.assertIn('sandbox_mode="workspace-write"', orden)
            ideas = sesion_codex.orden("codex", "default", ideas=True)
            self.assertIn("--ephemeral", ideas)
            self.assertIn('sandbox_mode="read-only"', ideas)
            self.assertNotIn("--model", ideas)

    def test_ideas_extrae_el_mensaje_final(self):
        from ideas import _llama

        eventos = [
            {"type": "item.completed", "item": {"type": "agent_message", "text": "Preparando"}},
            {"type": "item.completed", "item": {"type": "agent_message", "text": "IDEA: El mapa perdido"}},
            {"type": "turn.completed", "usage": {"input_tokens": 10, "output_tokens": 5}},
        ]
        salida = "\n".join(json.dumps(e) for e in eventos)
        with patch("ideas.subprocess.run", return_value=CompletedProcess("codex", 0, salida, "")) as cli:
            idea, fin = _llama("codex", "default", {}, "Dame una idea")
        self.assertIn("--ephemeral", cli.call_args.args[0])
        self.assertEqual(idea, "IDEA: El mapa perdido")
        self.assertNotIn("total_cost_usd", fin)


if __name__ == "__main__":
    unittest.main()
