"""La voz de un short: del guion a `voz.wav` y `palabras.json`, con Cartesia.

    python voz.py <carpeta del vídeo> --idioma <acento> [--voz nombre|id] [--pps 3.7] [--pausa-max 0.18] [--rehacer]
                                     (los acentos: python idiomas.py; los de fuera de la casa usan su `locale` de Cartesia)
                                      [--duracion-max 59.5]   el tope del vídeo; por defecto, el de su encargo.json (0: sin tope)
    python voz.py <carpeta del vídeo> --pps 3.8              solo volver a apretar (no gasta crédito)
    python voz.py voces [--idioma es-ES]                    las voces de la casa para cada idioma
    python voz.py voces-api es-ES                            las voces de tu cuenta de ElevenLabs/Fish (con su clave)
    python voz.py catalogo es-MX [palabra]                  buscar otra en el catálogo de Cartesia (masculinas de ese acento)

Lee `<carpeta>/guion.txt` (lo que se dice, tal cual; las cifras, mejor en letra) y escribe en `<carpeta>/voz/`:
  voz-cartesia.wav, palabras-cartesia.json   lo que devolvió Cartesia, sin tocar (apretar otra vez no la vuelve a llamar)
  voz.wav, palabras.json                     la voz final (44,1 kHz mono) y la marca de cada palabra: [{i, texto, ini, fin}]
  voz.json                                   qué voz, qué ritmo, cuánto dura
y, si el vídeo ya tiene su `escena/`, una copia de palabras.json dentro (el motor la lee de ahí).

El ritmo se aprieta con `atempo` de ffmpeg (conserva el tono), nunca con el `speed` de Cartesia, que sonic-3.6 casi ignora
(medido en la fábrica de Reels el 22-09-2026). Y las pausas largas se recortan por el centro hasta `--pausa-max`: en un short
cada pausa es un hueco por el que se va el pulgar. Las pausas se miden en el propio audio (no entre las marcas de las
palabras, que Cartesia alarga). El formato de referencia va a 3,7 palabras por segundo, sin pausas de más de un cuarto de
segundo, y ese es el objetivo en los tres idiomas: las voces de la casa dan de 3,1 a 3,5 al natural en un guion entero, y
con las pausas recortadas y un atempo de menos de x1,1 llegan.

**El tope de duración** (el dueño, 19-11-2026: un vídeo nunca llega a 60 s, para poder publicarse en todas partes). Si el
vídeo tiene tope (`duracion_max` en su encargo.json, o `--duracion-max`) y la voz, al ritmo de la casa, se pasa por poco, se
acelera lo justo para caber, hasta un 12 % más (de 3,7 a 4,1 palabras por segundo, lo más rápido de la referencia), con
el mismo `atempo`: estira el tiempo sin tocar el tono, y en una sola pasada desde la voz de Cartesia, no sobre la ya
apretada. Si ni así cabe, **no escribe voz.wav ni palabras.json** y sale con 3 diciendo cuántas palabras sobran: se recorta
el guion y se vuelve a lanzar. La duración del vídeo es la de la voz más 0,35 s de cola (lo mismo que cuenta mezcla.py).
"""
from __future__ import annotations

import array
import base64
import io
import json
import os
import re
import subprocess
import time
import sys
import urllib.error
import urllib.request
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from claves import clave  # noqa: E402

API = "https://api.cartesia.ai"
VERSION = "2026-08-14"
MODELO = "sonic-3.6"
ATEMPO_MAX = 1.3        # hasta dónde se aprieta para llegar al ritmo de la casa
ACELERA_MAX = 1.12      # y cuánto más, encima, para que un vídeo que se pasa por poco quepa en su tope (un vídeo de 66 s)
ATEMPO_TOPE = 1.46      # ATEMPO_MAX x ACELERA_MAX: de ahí no pasa nunca
COLA = 0.35             # lo que dura el vídeo después de la última palabra (el mismo de mezcla.py)
import idiomas  # noqa: E402
# el ritmo de la casa, en los tres idiomas medidos; en los demás la voz va a su ritmo natural (con las pausas recortadas) y solo
# se acelera para caber en el tope
PPS = {k: i["pps"] for k, i in idiomas.IDIOMAS.items()}

# Las voces de la casa: narradores masculinos, de las que mejor ritmo dan sin apretar. La primera de cada idioma es la de por
# defecto. Se eligieron por su ficha y por lo medido (python voz.py medir); otra cualquiera vale con --voz <id>.
VOCES = {
    "es-ES": {"diego": "399002e9-7f7d-42d4-a6a8-9b91bd809b9d", "alvaro": "ca526927-b7c8-4a64-95d7-235d30b7771f",
              "octavio": "9aea78cb-ba89-4a82-aa15-31b55a89b75d", "manuel": "948196a7-fe02-417b-9b6d-c45ee0803565"},
    # santiago delante desde el 19-11-2026: en un guion entero matias lee a 2,6 pal/s y pedía un atempo de x1,3; santiago, 2,85
    "es-MX": {"santiago": "bef24f4f-adc9-4cef-acbf-cc1ceb98224b", "mateo": "2fc4f1ec-bfd0-46f1-8e6d-d4279eaaf838",
              "alonso": "4853bafa-52cc-48c8-86a1-1edf8c76e429", "matias": "60756a43-e015-4c84-927b-6a02ed32d0b4"},
    "en": {"daniel": "47c38ca4-5f35-497b-b1a3-415245fb35e1", "ronald": "5ee9feff-1265-424a-9d7f-8e4d431a12c7",
           "kiefer": "228fca29-3a0a-435c-8728-5cb483251068", "finn": "15070120-82ab-48e5-87e5-c4bf28fa4bf9"},
}


# --- ElevenLabs (alternativa a Cartesia: ELEVENLABS_API_KEY; VOZ_PROVEEDOR=elevenlabs|cartesia lo fuerza) ---
EL_API = "https://api.elevenlabs.io/v1"
EL_MODELO = os.environ.get("ELEVENLABS_MODELO", "eleven_multilingual_v2")     # habla cualquier idioma con cualquier voz
# narradores masculinos premade (valen en todos los planes); otra voz cualquiera vale con --voz <voice_id>
VOCES_EL = {"adam": "pNInz6obpgDQGcFmaJgB", "daniel": "onwK4e9ZLuTAKqWW03F9", "josh": "TxGEqnHWrfWFTfGW9XjX",
            "antoni": "ErXwobaYiN019PkySvjV"}


def proveedor() -> str:
    """cartesia | elevenlabs | fish: VOZ_PROVEEDOR lo fuerza; si no, el primero de ese orden que tenga clave."""
    p = os.environ.get("VOZ_PROVEEDOR", "").strip().lower()
    if p in ("elevenlabs", "cartesia", "fish"):
        return p
    for nombre, k in (("cartesia", "CARTESIA_API_KEY"), ("elevenlabs", "ELEVENLABS_API_KEY"), ("fish", "FISH_API_KEY")):
        if clave(k, obligatoria=False):
            return nombre
    return "cartesia"


# --- Fish Audio (FISH_API_KEY) ---
FISH_API = "https://api.fish.audio/v1"
FISH_MODELO = os.environ.get("FISH_MODELO", "s2.1-pro")
FISH_VOCES = {"defecto": os.environ.get("FISH_VOZ", "")}        # reference_id de la voz (de fish.audio); vacío: la de por defecto


# --- Las voces de la cuenta, por API (ElevenLabs y Fish): las que hablan el idioma primero ---
def _http_json(url: str, cabeceras: dict, limite: int = 30):
    req = urllib.request.Request(url, headers={"User-Agent": "fabrica-shorts/0.1", **cabeceras})
    with urllib.request.urlopen(req, timeout=limite) as r:
        return json.loads(r.read())


def _unico(salida: dict, nombre: str, voz_id: str) -> None:
    n = re.sub(r"\s+", " ", str(nombre or "").strip().lower())[:40] or voz_id[:8]
    if n in salida and salida[n] != voz_id:
        n = f"{n} ({voz_id[:4]})"
    salida.setdefault(n, voz_id)


def voces_api(prov: str, idioma: str) -> dict[str, str]:
    """{nombre: id} de las voces de la cuenta que hablan ese idioma (es-DO, es-MX... valen: se mira el idioma base). Guardadas
    una hora en el temporal; sin clave o sin red devuelve {} y se usan las de la casa."""
    base = idioma.split("-")[0].lower()
    ruta = Path(os.environ.get("TEMP") or os.environ.get("TMPDIR") or "/tmp") / f"fabrica-voces-{prov}-{base}.json"
    try:
        if ruta.is_file() and time.time() - ruta.stat().st_mtime < 3600:
            return json.loads(ruta.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        pass
    salida: dict[str, str] = {}
    try:
        if prov == "elevenlabs":
            d = _http_json(f"{EL_API}/voices", {"xi-api-key": clave("ELEVENLABS_API_KEY")})
            propias, otras = [], []
            for v in d.get("voices") or []:
                etq = v.get("labels") or {}
                hablan = {str(x.get("language") or "").lower() for x in v.get("verified_languages") or []}
                nativa = (base in hablan or str(etq.get("language") or "").lower() == base
                          or any(str(x.get("locale") or "").lower().startswith(base) for x in v.get("verified_languages") or []))
                (propias if nativa else otras).append(v)
            # con eleven_multilingual_v2 cualquier voz habla cualquier idioma: las nativas van primero, y después el resto
            for v in propias + otras:
                _unico(salida, v.get("name"), v.get("voice_id"))
        elif prov == "fish":
            cab = {"Authorization": "Bearer " + clave("FISH_API_KEY")}
            for q in ("self=true&page_size=50", f"language={base}&sort_by=score&page_size=30"):
                try:
                    d = _http_json(f"{FISH_API.rsplit('/v1', 1)[0]}/model?{q}", cab)
                except (urllib.error.URLError, ValueError, OSError):
                    continue
                for m in d.get("items") or []:
                    _unico(salida, m.get("title"), m.get("_id"))
    except Exception:           # sin clave, sin red o la API cambió: la lista de la casa
        return {}
    if salida:
        try:
            ruta.write_text(json.dumps(salida, ensure_ascii=False), encoding="utf-8")
        except OSError:
            pass
    return salida


def _pcm(audio: bytes) -> bytes:
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", "pipe:0", "-f", "s16le", "-ar", "44100", "-ac", "1", "pipe:1"],
                       input=audio, capture_output=True)
    if r.returncode or not r.stdout:
        sys.exit(f"ffmpeg (audio de Fish Audio): {r.stderr[-400:].decode('utf-8', 'replace')}")
    return r.stdout


def _multipart(campos: dict, nombre: str, datos: bytes) -> tuple[bytes, str]:
    b = "----fabrica" + os.urandom(8).hex()
    cuerpo = b"".join(f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in campos.items())
    cuerpo += (f'--{b}\r\nContent-Disposition: form-data; name="{nombre}"; filename="voz.wav"\r\nContent-Type: audio/wav\r\n\r\n'.encode()
               + datos + f"\r\n--{b}--\r\n".encode())
    return cuerpo, f"multipart/form-data; boundary={b}"


def _a_palabras(guion: list[str], asr: list[dict]) -> list[dict]:
    """Pone a cada palabra del guion un tiempo, a partir de las marcas del reconocimiento (que pueden normalizar el texto: «35»
    por «3,5»). Se reparten por la posición de sus letras a lo largo de las marcas, así que da igual que no coincidan una a una."""
    peso = lambda t: max(1, len(re.sub(r"\W", "", t)))
    total_a = sum(peso(a["text"]) for a in asr) or 1
    nudos, acc = [], 0.0                     # (fracción de letras, segundo): al principio y al final de cada marca
    for a in asr:
        nudos.append((acc / total_a, float(a["start"])))
        acc += peso(a["text"])
        nudos.append((acc / total_a, float(a["end"])))
    def tiempo(f: float) -> float:
        for (f0, t0), (f1, t1) in zip(nudos, nudos[1:]):
            if f <= f1:
                return t0 if f1 <= f0 else t0 + (t1 - t0) * (f - f0) / (f1 - f0)
        return nudos[-1][1]
    total_g, acc, fuera = sum(peso(w) for w in guion) or 1, 0.0, []
    for w in guion:
        a, acc = acc, acc + peso(w)
        fuera.append({"texto": w, "ini": tiempo(a / total_g), "fin": tiempo(acc / total_g)})
    return fuera


def locuta_fish(texto: str, voz_id: str, idioma: str) -> tuple[bytes, list[dict]]:
    """Como `locuta`, con Fish Audio: /v1/tts da el audio y /v1/asr, con timestamps, las marcas de las palabras."""
    llave = clave("FISH_API_KEY")
    cuerpo = {"text": texto, "format": "wav", "sample_rate": 44100, "language": idioma, **({"reference_id": voz_id} if voz_id else {})}
    cab = {"Authorization": f"Bearer {llave}", "Content-Type": "application/json", "model": FISH_MODELO, "User-Agent": "fabrica-shorts/0.1"}
    try:
        with urllib.request.urlopen(urllib.request.Request(FISH_API + "/tts", data=json.dumps(cuerpo).encode(), headers=cab), timeout=300) as r:
            audio = r.read()
        pcm = _pcm(audio)
        wav = io.BytesIO()
        with wave.open(wav, "wb") as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(44100); w.writeframes(pcm)
        cuerpo_asr, tipo = _multipart({"language": idioma.split("-")[0], "ignore_timestamps": "false"}, "audio", wav.getvalue())
        cab_asr = {"Authorization": f"Bearer {llave}", "Content-Type": tipo, "model": "transcribe-2-pro", "User-Agent": "fabrica-shorts/0.1"}
        with urllib.request.urlopen(urllib.request.Request(FISH_API + "/asr", data=cuerpo_asr, headers=cab_asr), timeout=300) as r:
            segmentos = [s for s in (json.loads(r.read()).get("segments") or []) if str(s.get("text", "")).strip()]
    except urllib.error.HTTPError as e:
        sys.exit(f"Fish Audio {e.code}: {e.read()[:300].decode('utf-8', 'replace')}")
    if not pcm or not segmentos:
        sys.exit("Fish Audio no devolvió audio o no devolvió las marcas de las palabras")
    return pcm, _a_palabras(texto.split(), segmentos)


def locuta_elevenlabs(texto: str, voz_id: str) -> tuple[bytes, list[dict]]:
    """Como `locuta`, con ElevenLabs: pide mp3 (vale en todos los planes), lo pasa a PCM 44,1 kHz mono y saca las palabras de
    las marcas por carácter que devuelve `with-timestamps`."""
    cuerpo = {"text": texto, "model_id": EL_MODELO}
    req = urllib.request.Request(f"{EL_API}/text-to-speech/{voz_id}/with-timestamps?output_format=mp3_44100_128",
                                 data=json.dumps(cuerpo).encode(), method="POST",
                                 headers={"xi-api-key": clave("ELEVENLABS_API_KEY"), "Content-Type": "application/json",
                                          "User-Agent": "fabrica-shorts/0.1"})
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            d = json.loads(r.read())
    except urllib.error.HTTPError as e:
        sys.exit(f"ElevenLabs {e.code}: {e.read()[:300].decode('utf-8', 'replace')}")
    al = d.get("alignment") or d.get("normalized_alignment") or {}
    letras, ini, fin = al.get("characters") or [], al.get("character_start_times_seconds") or [], al.get("character_end_times_seconds") or []
    if not d.get("audio_base64") or not letras:
        sys.exit("ElevenLabs no devolvió audio o no devolvió las marcas de las palabras")
    palabras, w, a = [], "", 0.0
    for c, t0, t1 in zip(letras, ini, fin):
        if c.isspace():
            if w:
                palabras.append({"texto": w, "ini": a, "fin": b})
                w = ""
            continue
        if not w:
            a = t0
        w, b = w + c, t1
    if w:
        palabras.append({"texto": w, "ini": a, "fin": b})
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", "pipe:0", "-f", "s16le", "-ar", "44100", "-ac", "1", "pipe:1"],
                       input=base64.b64decode(d["audio_base64"]), capture_output=True)
    if r.returncode or not r.stdout:
        sys.exit(f"ffmpeg (mp3 de ElevenLabs): {r.stderr[-400:].decode('utf-8', 'replace')}")
    return r.stdout, palabras


def _cabeceras() -> dict:
    return {"X-Api-Key": clave("CARTESIA_API_KEY"), "Cartesia-Version": VERSION, "Content-Type": "application/json",
            "User-Agent": "fabrica-shorts/0.1"}


def locuta(texto: str, voz_id: str, idioma: str) -> tuple[bytes, list[dict]]:
    """El audio (PCM de 16 bits, 44,1 kHz, mono) y las palabras con su tiempo, de una sola llamada."""
    if proveedor() == "elevenlabs":
        return locuta_elevenlabs(texto, voz_id)
    if proveedor() == "fish":
        return locuta_fish(texto, voz_id, idioma)
    # los tres idiomas de la casa, como siempre (el idioma y el acento de su voz); los demás, con su `locale` si Cartesia lo
    # admite (si no, el idioma base, y el acento lo pone la voz, que es nativa de él)
    loc = (idiomas.IDIOMAS.get(idioma) or {}).get("locale") if idioma not in VOCES else None
    cuerpo = {"model_id": MODELO, "transcript": texto, "voice": {"mode": "id", "id": voz_id},
              **({"locale": loc} if loc else {"language": idioma.split("-")[0]}), "add_timestamps": True,
              "output_format": {"container": "raw", "encoding": "pcm_s16le", "sample_rate": 44100}}
    req = urllib.request.Request(API + "/tts/sse", data=json.dumps(cuerpo).encode(), headers=_cabeceras())
    trozos, palabras = [], []
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            for cruda in r:
                linea = cruda.decode("utf-8", "replace").strip()
                if not linea.startswith("data:"):
                    continue
                dato = linea[5:].strip()
                if not dato or dato == "[DONE]":
                    continue
                try:
                    ev = json.loads(dato)
                except ValueError:
                    continue
                if ev.get("type") == "chunk" and ev.get("data"):
                    trozos.append(base64.b64decode(ev["data"]))
                elif ev.get("type") == "timestamps" and ev.get("word_timestamps"):
                    wt = ev["word_timestamps"]
                    palabras += [{"texto": w, "ini": a, "fin": b} for w, a, b in zip(wt["words"], wt["start"], wt["end"])]
                elif ev.get("type") == "error":
                    sys.exit(f"Cartesia: {ev.get('message') or ev.get('error') or dato[:300]}")
    except urllib.error.HTTPError as e:
        sys.exit(f"Cartesia {e.code}: {e.read()[:300].decode('utf-8', 'replace')}")
    if not trozos or not palabras:
        sys.exit("Cartesia no devolvió audio o no devolvió las marcas de las palabras")
    return b"".join(trozos), palabras


def _wav(ruta: Path, pcm: bytes, sr: int = 44100) -> None:
    with wave.open(str(ruta), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(pcm)


def _ffmpeg(*args: object) -> None:
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", *[str(a) for a in args]], capture_output=True, text=True)
    if r.returncode:
        sys.exit(f"ffmpeg: {r.stderr[-600:]}")


def aprieta(cruda: Path, palabras: list[dict], salida: Path, factor: float, pausa_max: float | None) -> list[dict]:
    """La voz a `factor` de velocidad y con las pausas recortadas; devuelve las palabras con sus tiempos nuevos."""
    _ffmpeg("-i", cruda, "-af", f"atempo={factor:.4f}", "-ar", 44100, "-ac", 1, "-c:a", "pcm_s16le", salida)
    pal = [{**p, "ini": p["ini"] / factor, "fin": p["fin"] / factor} for p in palabras]
    if pausa_max is not None:
        with wave.open(str(salida), "rb") as w:
            sr = w.getframerate()
            muestras = array.array("h", w.readframes(w.getnframes()))
        # Los silencios se miden EN EL AUDIO, no entre las marcas de las palabras: el «fin» que da Cartesia se alarga más allá
        # del sonido, y con las marcas las pausas reales quedaban más largas que lo pedido (lo midió con silencedetect el
        # agente del primer vídeo en español, 19-11-2026). Silencio: por debajo de -34 dB del pico, en tramos de 10 ms.
        paso = max(1, sr // 100)
        niveles = []
        for k in range(0, len(muestras), paso):
            tramo = muestras[k:k + paso]
            niveles.append(max(max(tramo), -min(tramo)) if len(tramo) else 0)
        umbral = (max(niveles) or 1) * 0.025            # -32 dB bajo el pico: silencio y respiración floja
        cortes = []                                     # (desde_s, cuanto_s), en el tiempo de antes del recorte
        k, n = 0, len(niveles)
        while k < n:
            if niveles[k] >= umbral:
                k += 1
                continue
            j = k
            while j < n and niveles[j] < umbral:
                j += 1
            a, b = k * paso / sr, j * paso / sr
            if k == 0:                                  # antes de la primera palabra: la voz empieza en el fotograma 1
                if b > 0.05:
                    cortes.append((0.0, b - 0.03))
            elif j >= n:                                # después de la última: el vídeo acaba en su última palabra
                if b - a > 0.2:
                    cortes.append((a + 0.15, b - a - 0.15))
            elif b - a > pausa_max + 0.02:              # del centro: la respiración de los dos lados se queda
                cortes.append((a + pausa_max / 2, b - a - pausa_max))
            k = j
        fuera, previo = array.array("h"), 0
        rampa = int(sr * 0.004)                         # 4 ms de fundido a cada lado de un corte: sin chasquido
        for desde, quita in cortes:
            i0, i1 = int(desde * sr), int((desde + quita) * sr)
            trozo = muestras[previo:i0]
            for r in range(min(rampa, len(trozo))):
                trozo[-1 - r] = int(trozo[-1 - r] * r / rampa)
            fuera.extend(trozo)
            for r in range(min(rampa, len(muestras) - i1)):
                muestras[i1 + r] = int(muestras[i1 + r] * r / rampa)
            previo = i1
        fuera.extend(muestras[previo:])
        _wav(salida, fuera.tobytes(), sr)

        def nuevo(x: float) -> float:                   # un instante, sin lo cortado antes de él (y al borde, si cae dentro)
            t = x
            for d, q in cortes:
                if x >= d + q:
                    t -= q
                elif x > d:
                    t -= x - d
            return max(0.0, t)
        for p in pal:
            p["ini"], p["fin"] = nuevo(p["ini"]), nuevo(p["fin"])
            p["fin"] = max(p["fin"], p["ini"])
    _reparte(pal)
    return [{"i": i, "texto": p["texto"], "ini": round(p["ini"], 3), "fin": round(p["fin"], 3)} for i, p in enumerate(pal)]


def _reparte(pal: list[dict]) -> None:
    """Cartesia devuelve muchas palabras cortas («the», «a», «en») con duración cero, pegadas al arranque de la siguiente
    («the» 2,454-2,454; «whole» 2,454-2,680). Aquí cada grupo así se reparte su tramo según las letras de cada palabra, para
    que todas tengan su hueco: un subtítulo de duración cero no se vería nunca."""
    i = 0
    while i < len(pal):
        j = i
        while j + 1 < len(pal) and pal[j]["fin"] - pal[j]["ini"] < 0.005 and abs(pal[j + 1]["ini"] - pal[j]["ini"]) < 0.005:
            j += 1
        if j > i:
            ini, fin = pal[i]["ini"], pal[j]["fin"]
            pesos = [len(re.sub(r"\W", "", p["texto"])) + 1.5 for p in pal[i:j + 1]]
            t = ini
            for p, w in zip(pal[i:j + 1], pesos):
                p["ini"] = t
                t += (fin - ini) * w / sum(pesos)
                p["fin"] = t
        i = j + 1


def _pps(palabras: list[dict]) -> float:
    return len(palabras) / max(0.1, palabras[-1]["fin"] - palabras[0]["ini"])


def _arg(nombre: str, defecto: str | None = None) -> str | None:
    return sys.argv[sys.argv.index(nombre) + 1] if nombre in sys.argv else defecto


def _tope(video: Path) -> float | None:
    """El tope de duración del vídeo, en segundos: --duracion-max o el `duracion_max` de su encargo.json. Sin él (o con 0),
    no hay tope: los vídeos anteriores a la regla siguen saliendo como salían."""
    dado = _arg("--duracion-max")
    if dado is None and (video / "encargo.json").is_file():
        dado = json.loads((video / "encargo.json").read_text(encoding="utf-8")).get("duracion_max")
    return float(dado) if dado and float(dado) > 0 else None


def _voz_de(idioma: str, pedida: str | None) -> tuple[str, str]:
    if proveedor() in ("elevenlabs", "fish"):
        casa = voces_api(proveedor(), idioma) or (VOCES_EL if proveedor() == "elevenlabs" else {})
        if proveedor() == "fish":
            if pedida in (None, "", "defecto") and FISH_VOCES["defecto"]:
                return "defecto", FISH_VOCES["defecto"]
            if not casa:
                casa = FISH_VOCES                   # sin lista ni FISH_VOZ: la de por defecto de Fish (id vacío)
    else:
        casa = VOCES.get(idioma) or idiomas.voces_de(idioma) or VOCES["en"]
    if not pedida:
        nombre = next(iter(casa))
        return nombre, casa[nombre]
    if pedida.lower() in casa:
        return pedida.lower(), casa[pedida.lower()]
    for nombre, voz_id in casa.items():      # el id de una voz de la casa (lo que guarda voz.json): su nombre
        if voz_id == pedida:
            return nombre, voz_id
    return pedida, pedida               # un id del catálogo


def catalogo(idioma: str, palabra: str = "") -> None:
    cab = {k: v for k, v in _cabeceras().items() if k != "Content-Type"}
    todas, cursor = [], None
    for _ in range(30):
        url = f"{API}/voices?limit=100" + (f"&starting_after={cursor}" if cursor else "")
        with urllib.request.urlopen(urllib.request.Request(url, headers=cab), timeout=40) as r:
            d = json.loads(r.read())
        lote = d.get("data") if isinstance(d, dict) else d
        todas += lote or []
        if not isinstance(d, dict) or not d.get("has_more") or not lote:
            break
        cursor = lote[-1]["id"]
    for v in todas:
        acentos = [a.get("locale") for a in (v.get("accents") or [])]
        if v.get("gender") != "masculine" or v.get("language") != idioma.split("-")[0]:
            continue
        if idioma != "en" and idioma not in acentos:
            continue
        if idioma == "en" and (v.get("country") or "US").upper() != "US":
            continue
        texto = f"{v.get('name')} {v.get('description') or ''}"
        if palabra.lower() in texto.lower():
            print(f"{v['id']}  {v.get('name')}: {(v.get('description') or '')[:130]}")


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    if "--help" in sys.argv or "-h" in sys.argv:      # pedir ayuda no graba (ni gasta) una voz
        print(__doc__)
        return
    if sys.argv[1] == "voces":
        for idi, casa in VOCES.items():
            if _arg("--idioma") in (None, idi):
                print(f"{idi}: " + ", ".join(f"{n}{' (por defecto)' if i == 0 else ''}" for i, n in enumerate(casa)))
        return
    if sys.argv[1] == "voces-api":         # las voces de tu cuenta (ElevenLabs o Fish) que hablan el idioma
        idi = sys.argv[2] if len(sys.argv) > 2 else "es-ES"
        v = voces_api(proveedor(), idi)
        print(f"{proveedor()} · {idi}: {len(v)} voces" if v else f"{proveedor()}: sin voces (¿falta la clave o la red?)")
        for n, i in v.items():
            print(f"  {n}  {i}")
        return
    if sys.argv[1] == "catalogo":
        catalogo(sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else "")
        return
    video = Path(sys.argv[1]).resolve()
    guion = video / "guion.txt"
    if not guion.is_file():
        sys.exit(f"no hay {guion}")
    dvoz = video / "voz"
    dvoz.mkdir(exist_ok=True)
    ficha_ruta = dvoz / "voz.json"
    ficha = json.loads(ficha_ruta.read_text(encoding="utf-8")) if ficha_ruta.exists() else {}
    idioma = _arg("--idioma", ficha.get("idioma"))
    if idioma not in idiomas.IDIOMAS:
        sys.exit("falta --idioma: uno de los de `python herramientas/idiomas.py`")
    nombre, voz_id = _voz_de(idioma, _arg("--voz", ficha.get("voz_id")))
    texto = " ".join(linea.strip() for linea in guion.read_text(encoding="utf-8").splitlines() if linea.strip())
    cruda, crudas = dvoz / "voz-cartesia.wav", dvoz / "palabras-cartesia.json"
    pedir = ("--rehacer" in sys.argv or not cruda.exists() or not crudas.exists() or ficha.get("voz_id") != voz_id
             or ficha.get("texto") != texto)
    if pedir:
        pcm, palabras = locuta(texto, voz_id, idioma)
        _wav(cruda, pcm)
        crudas.write_text(json.dumps(palabras, ensure_ascii=False, indent=1), encoding="utf-8")
    palabras = json.loads(crudas.read_text(encoding="utf-8"))
    natural = _pps(palabras)
    objetivo = float(_arg("--pps", str(ficha.get("pps_objetivo") or PPS.get(idioma) or 0)))
    pausa = float(_arg("--pausa-max", str(ficha.get("pausa_max") if ficha.get("pausa_max") is not None else 0.18)))
    # primero las pausas (suben solas el ritmo) y después el atempo que falte, hasta ATEMPO_MAX
    salida = dvoz / "voz.wav"
    sin_pausas = aprieta(cruda, palabras, salida, 1.0, pausa)
    factor = round(min(ATEMPO_MAX, max(1.0, objetivo / _pps(sin_pausas))), 3)
    final = aprieta(cruda, palabras, salida, factor, pausa)
    # El tope del vídeo. Las pausas ya recortadas no encogen con el atempo, así que la cuenta no es exacta a la primera: se
    # prueba, se mide y se corrige, apuntando 0,1 s por debajo.
    tope = _tope(video)
    casa, dura_casa, cabe = factor, final[-1]["fin"], True
    if tope and dura_casa + COLA > tope:
        for _ in range(6):
            factor = round(factor * final[-1]["fin"] / (tope - COLA - 0.1) + 0.0005, 3)
            if factor > casa * ACELERA_MAX + 0.0005 or factor > ATEMPO_TOPE:
                cabe = False
                break
            final = aprieta(cruda, palabras, salida, factor, pausa)
            if final[-1]["fin"] + COLA <= tope:
                break
        else:
            cabe = False
    ficha = {"idioma": idioma, "voz": nombre, "voz_id": voz_id, "modelo": {"elevenlabs": EL_MODELO, "fish": FISH_MODELO}.get(proveedor(), MODELO), "proveedor": proveedor(), "texto": texto, "palabras": len(final),
             "pps_natural": round(natural, 2), "pps_objetivo": objetivo, "atempo": factor, "pausa_max": pausa,
             "pps": round(_pps(final), 2), "duracion": final[-1]["fin"], "caracteres": len(texto)}
    if tope:
        ficha |= {"tope": tope, "atempo_casa": casa, "acelerada": round(factor / casa, 3), "cabe": cabe}
    if not cabe:
        # No cabe ni acelerada: la voz larga se queda para oírla, pero sin voz.wav ni palabras.json no se pasa la puerta 3.
        larga = aprieta(cruda, palabras, dvoz / "voz-larga.wav", casa, pausa)
        (dvoz / "palabras-larga.json").write_text(json.dumps(larga, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        salida.unlink(missing_ok=True)
        (dvoz / "palabras.json").unlink(missing_ok=True)
        ficha |= {"atempo": casa, "acelerada": 1.0, "pps": round(_pps(larga), 2), "duracion": larga[-1]["fin"]}
        ficha_ruta.write_text(json.dumps(ficha, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        quedan = int(len(larga) * (tope - COLA - 0.5) / dura_casa)
        print(f"✗ {video.name}: con {len(larga)} palabras el vídeo dura {dura_casa + COLA:.1f} s al ritmo de la casa y su tope es "
              f"{tope:g} s. Acelerar la voz más de un {round((ACELERA_MAX - 1) * 100)} % se nota, así que no se hace: quita unas "
              f"{len(larga) - quedan} palabras del guion (que quede en unas {quedan}) y vuelve a lanzar. No se han escrito "
              f"voz.wav ni palabras.json; la voz larga está en voz/voz-larga.wav.")
        sys.exit(3)
    (dvoz / "palabras.json").write_text(json.dumps(final, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    if (video / "escena").is_dir():         # la escena lleva su copia: el motor la lee de su propia carpeta
        (video / "escena" / "palabras.json").write_text(json.dumps(final, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    ficha_ruta.write_text(json.dumps(ficha, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    for resto in ("voz-larga.wav", "palabras-larga.json"):
        (dvoz / resto).unlink(missing_ok=True)
    aviso = "" if ficha["pps"] >= objetivo - 0.15 else f"  ⚠ no llega a {objetivo} ni a x{ATEMPO_MAX}: acorta frases o cambia de voz"
    if factor > casa:
        aviso += (f"\n  la voz se pasaba ({dura_casa + COLA:.1f} s de vídeo, tope {tope:g}): acelerada un "
                  f"{(factor / casa - 1) * 100:.1f} % más, sin cambiar el tono. Con unas "
                  f"{len(final) - int(len(final) * (tope - COLA - 0.5) / dura_casa)} palabras menos no haría falta.")
    en_video = f" (el vídeo, {ficha['duracion'] + COLA:.2f} s)" if tope else ""
    print(f"{video.name}: voz {nombre}{' (pedida a ' + {'elevenlabs': 'ElevenLabs', 'fish': 'Fish Audio'}.get(proveedor(), 'Cartesia') + ')' if pedir else ''} · {len(final)} palabras · "
          f"{natural:.2f} pal/s natural → x{factor} → {ficha['pps']} pal/s · dura {ficha['duracion']:.2f} s{en_video}{aviso}")


if __name__ == "__main__":
    main()
