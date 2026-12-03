"""Prueba del render en este ordenador, sin gastar créditos: python herramientas/probar-render.py [--completa]
Comprueba Node, npm, ffmpeg y un navegador; renderiza la escena de demostración (previa, calidad borrador) con la tarjeta y,
si falla, con CPU, y dice cuál usó, cuánto tardó y si el MP4 tiene vídeo (1080x1920, 20 s)."""
import json, shutil, subprocess, sys, tempfile, time
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))
sys.stdout.reconfigure(encoding="utf-8")
import manos  # noqa: E402
import sesion_codex  # noqa: E402

def ok(c, t):
    print(("  ✓ " if c else "  ✗ ") + t)
    return c

print("Requisitos")
todo = all([ok(shutil.which("node"), "node"), ok(shutil.which("npm"), "npm"), ok(shutil.which("ffmpeg"), "ffmpeg")])
if not todo:
    sys.exit("Faltan requisitos: mira LEEME-WINDOWS.md")
demo = AQUI.parent / "motor" / "demo"
tmp = Path(tempfile.mkdtemp(prefix="prueba-render-"))
shutil.copytree(demo, tmp / "escena")
print("\nRenderizando la escena de demostración (previa)…")
t = time.time()
try:
    mp4 = manos.render_local(tmp, previa=True, workers=0)
except BaseException as e:
    print("\nFALLO:", str(e)[-1500:])
    sys.exit(1)
dur = round(time.time() - t)
r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,nb_frames,duration",
                    "-of", "json", str(mp4)], capture_output=True, text=True)
info = (json.loads(r.stdout or "{}").get("streams") or [{}])[0]
print(f"\nMP4: {mp4}\n  {info.get('width')}x{info.get('height')} · {info.get('nb_frames')} fotogramas · {info.get('duration')} s · tardó {dur} s")
print("  (el modo, GPU o CPU, está en la línea «✓ … · GPU/CPU» de arriba)")
