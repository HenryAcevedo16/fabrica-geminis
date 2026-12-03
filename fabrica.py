"""Fábrica de shorts animados con Codex CLI.

    python fabrica.py nuevo NOMBRE --idioma es-ES --idea "IDEA" [--modelo ID] [--voz ID]
    python fabrica.py producir NOMBRE [--hasta 8] [--max-min 300] [--tope-cupo 92]
    python fabrica.py lanzar NOMBRE [opciones de producir]
    python fabrica.py estado
    python fabrica.py seguir NOMBRE

Opciones adicionales de producción: --cuenta CARPETA (CODEX_HOME), --esfuerzo,
--retomar ID, --max-sesiones y --cambio FICHERO. FABRICA_CUENTAS acepta una lista
de perfiles separados por punto y coma. La sesión predeterminada es la del CLI.
Cada vídeo guarda su progreso en videos/NOMBRE. Si llega a un límite de uso,
espera el reinicio de la ventana o vuelve a intentar con espera progresiva.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
from contextlib import suppress
from datetime import datetime
from pathlib import Path

RAIZ = Path(__file__).resolve().parent
sys.path.insert(0, str(RAIZ / "herramientas"))
import cupo  # noqa: E402
import sesion_gemini  # noqa: E402
VIDEOS = RAIZ / "videos"
MOTOR = RAIZ / "motor"
MODELO = sesion_gemini.MODELO
import idiomas  # noqa: E402
IDIOMAS = {k: i["guion"] for k, i in idiomas.IDIOMAS.items()}     # todos los acentos (herramientas/idiomas.py)
# lo que desviaría al CLI fuera de la cuenta elegida (lo que hereda de la app de escritorio o de otra sesión)
# Mensajes del CLI sobre uso y saturación.
SIN_CUPO = re.compile(r"out of (extra )?usage|usage credit|usage limit|reached your .{0,24}limit|hit your .{0,24}limit|"
                      r"(hour|session|weekly|opus|sonnet|fable|haiku) limit reached|limit will reset|rate limit|quota|overloaded",
                      re.I)
ESPERA = "espera.json"                 # el vídeo, en espera de que vuelva el uso de Codex: {desde, hasta, tipo, motivo, …}
MARGEN_ESPERA = float(os.environ.get("FABRICA_ESPERA_MARGEN", "90"))     # segundos de más tras la hora de reinicio
PASO_ESPERA = float(os.environ.get("FABRICA_ESPERA_PASO", "30"))         # cada cuánto se mira si hay que seguir
MAX_ESPERAS = 60                       # por vídeo: de sobra para una semana entera de ventanas de 5 horas
MAX_SIN_HORA = 6                       # esperas seguidas sin saber cuándo vuelve (10, 20, 30 min…) antes de rendirse


def _arg(nombre: str, defecto: str | None = None) -> str | None:
    return sys.argv[sys.argv.index(nombre) + 1] if nombre in sys.argv else defecto


def _slug(texto: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", texto.lower()).strip("-")[:48]


# --- nuevo ---

def nuevo() -> int:
    nombre = _slug(sys.argv[2])
    idioma = _arg("--idioma")
    if idioma not in IDIOMAS:
        sys.exit("falta --idioma: uno de los de `python herramientas/idiomas.py` (es-ES, es-MX, en, de-DE…)")
    video = VIDEOS / nombre
    if (video / "encargo.json").exists():
        sys.exit(f"{video} ya existe")
    fuente = _arg("--fuente")
    texto_fuente = None
    if fuente and not re.match(r"https?://", fuente):
        ruta = Path(fuente)
        if not ruta.is_file():
            sys.exit(f"--fuente no es una dirección ni un fichero que exista: {fuente}")
        video.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ruta, video / f"fuente{ruta.suffix or '.txt'}")
        texto_fuente = f"fuente{ruta.suffix or '.txt'}"
    encargo = {"nombre": nombre, "idioma": idioma, "idioma_nombre": IDIOMAS[idioma], "nicho": _arg("--nicho") or "",
               "idea": _arg("--idea") or "", "fuente_url": fuente if fuente and not texto_fuente else "",
               "fuente_fichero": texto_fuente or "", "duracion_objetivo": int(_arg("--duracion", "58") or 58),
               # el tope: ningún vídeo llega a 60 s (el dueño, 19-11-2026), para poder publicarse en todas las plataformas.
               # Lo hacen cumplir voz.py (acelera un poco o manda recortar), mezcla.py y el control de calidad. 0: sin tope.
               "duracion_max": float(_arg("--duracion-max", "59.5") or 59.5),
               "voz": _arg("--voz") or "", "modelo": _arg("--modelo", MODELO) or MODELO,
               "creado": datetime.now().strftime("%Y-%m-%d %H:%M")}
    encargo["modelo"] = sesion_gemini.modelo_actual(encargo["modelo"])
    video.mkdir(parents=True, exist_ok=True)
    (video / "encargo.json").write_text(json.dumps(encargo, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    if not _monta_escena(video):
        print("  (el motor no tiene plantilla todavía: la escena se montará al producir)")
    print(f"{video}\n  lo siguiente: python fabrica.py producir {nombre}")
    return 0


def _monta_escena(video: Path) -> bool:
    """La escena del vídeo: la plantilla del motor y una copia del motor dentro (lo que viaja a la máquina alquilada). El
    motor se copia, no se enlaza: el vídeo se puede volver a renderizar aunque el motor cambie después."""
    escena = video / "escena"
    plantilla = MOTOR / "plantilla"
    if not (plantilla / "index.html").is_file():
        return False
    shutil.copytree(plantilla, escena, dirs_exist_ok=True)
    manifiesto = MOTOR / "COPIAR.txt"            # qué carpetas del motor viajan con cada vídeo, una por línea
    carpetas = [x.strip() for x in manifiesto.read_text(encoding="utf-8").splitlines() if x.strip() and not x.startswith("#")] \
        if manifiesto.exists() else ["src", "kit", "vendor", "fuentes"]
    for c in carpetas:
        if (MOTOR / c).is_dir():
            shutil.copytree(MOTOR / c, escena / "motor" / c, dirs_exist_ok=True)
    if (video / "voz" / "palabras.json").is_file():
        shutil.copyfile(video / "voz" / "palabras.json", escena / "palabras.json")
    return True


# --- producir ---

def _hito(video: Path, puerta: int) -> bool:
    """Si lo que deja esa puerta de la skill está en la carpeta del vídeo."""
    n = video.name
    que = {1: ["investigacion.md"], 2: ["guion.txt", "guion.md"], 3: ["voz/voz.wav", "voz/palabras.json"], 4: ["planos.md"],
           5: ["escena/historia.js", "escena/reparto.js"], 6: ["sonido.json", "audio/mezcla.wav"], 7: ["renders/previa.mp4"],
           8: [f"renders/{n}.mp4", "INFORME.md"]}[puerta]
    if puerta == 5 and not list((video / "escena" / "actos").glob("*.js")):
        return False
    if puerta == 7 and not list(video.glob("critica*.json")):
        return False
    return all((video / f).is_file() for f in que)


def _cuentas() -> list[Path | None]:
    if _arg("--cuenta"):
        return [sesion_gemini.carpeta(_arg("--cuenta"))]
    perfiles = [sesion_gemini.carpeta(c.strip()) for c in os.environ.get("FABRICA_CUENTAS", "").split(";") if c.strip()]
    return list(dict.fromkeys(perfiles)) or [None]


def _carta(video: Path, continuar: bool, hasta: int = 8) -> str:
    e = json.loads((video / "encargo.json").read_text(encoding="utf-8"))
    rel = video.relative_to(RAIZ).as_posix()
    lineas = [
        "Eres la fábrica de shorts animados. Nadie va a contestarte: decides tú, con lo que dicen tu skill y la biblia del formato.",
        "",
        f"Tu encargo es el vídeo `{rel}/` (su `encargo.json`): un short de unos {e['duracion_objetivo']} s en {e['idioma_nombre']}"
        f" (`{e['idioma']}`), del nicho «{e['nicho'] or 'libre'}»."
        + (f" **Nunca pasa de {e['duracion_max']:g} s**: se escribe para que quepa (unas {int((e['duracion_max'] - 2) * 3.7)} "
           "palabras como mucho), y `voz.py` lo comprueba." if e.get("duracion_max") else "")
        + (f" La idea: «{e['idea']}»." if e["idea"] else " No hay idea dada: la historia la eliges tú dentro del nicho.")
        + (f" La fuente de partida: {e['fuente_url']}." if e["fuente_url"] else "")
        + (f" La fuente de partida está en `{rel}/{e['fuente_fichero']}`." if e["fuente_fichero"] else ""),
        "",
        "Carga la skill `short-animado` (`.agents/skills/short-animado/SKILL.md`), léela entera y síguela de principio a fin: "
        "investigar, guion, voz, plan de planos, platós, historia, fotos, sonido, previa, crítica, render final, mezcla y control "
        f"de calidad, hasta dejar el máster en `{rel}/renders/{e['nombre']}.mp4` y tu `{rel}/INFORME.md`.",
        "",
        "Trabaja en la carpeta del vídeo e investiga en la web. Usa el proveedor de voz configurado "
        "y apunta lo gastado. En modo local renderiza en este equipo.",
        "",
        "Delega tareas independientes a subagentes de Codex cuando estén disponibles y espera sus resultados. "
        "Si falta delegación, realiza tú el trabajo. Espera a que finalicen los comandos largos y verifica sus archivos.",
    ]
    if hasta < 8:
        lineas[4] = ("Carga la skill `short-animado` (`.agents/skills/short-animado/SKILL.md`), léela entera y síguela "
                     f"**solo hasta la puerta {hasta} incluida**. Ahí paras: deja `{rel}/ESTADO.md` al día (lo hecho, lo decidido y que "
                     f"lo siguiente es la puerta {hasta + 1}) y termina. Otra sesión seguirá desde ahí."
                     + ("" if hasta >= 5 or (MOTOR / "API.md").is_file() else
                        " `motor/API.md` todavía no existe (el motor se está terminando): para saber qué podrá hacer, lee "
                        "`motor/ENCARGO.md` (§ «Lo que tiene que saber hacer»: platós, kit de piezas, personajes, cámara, "
                        "efectos, subtítulos) y la cabecera de `motor/src/personaje.js` (expresiones, poses, sombreros y objetos "
                        "de los personajes, por su nombre)."))
    if continuar:
        lineas += ["", f"Este vídeo ya estaba empezado: lee `{rel}/ESTADO.md` y lo que hay en su carpeta, comprueba qué está hecho "
                       "de verdad y sigue por donde iba. No rehagas lo que ya está bien."]
    return "\n".join(lineas)


def _carta_cambio(video: Path, cambio: str) -> str:
    """La carta de una sesión que aplica a un vídeo ya terminado un cambio que pide quien lo encargó (el panel, «Feedback»).
    Lo que manda: tocar lo mínimo y reutilizar todo lo demás, para que salga rápido y barato."""
    e = json.loads((video / "encargo.json").read_text(encoding="utf-8"))
    rel = video.relative_to(RAIZ).as_posix()
    return "\n".join([
        "Eres la fábrica de shorts animados. Nadie va a contestarte: decides tú.",
        "",
        f"El vídeo `{rel}/` ya está TERMINADO (su máster es `{rel}/renders/{e['nombre']}.mp4`). Quien lo encargó lo ha visto y pide "
        "este cambio:",
        "",
        "<cambio>",
        cambio.strip(),
        "</cambio>",
        "",
        "Tu trabajo es aplicar ese cambio, y solo ese, tocando lo mínimo y aprovechando todo lo que ya está hecho. Carga la skill "
        f"`short-animado` (para saber cómo se toca cada cosa), lee `{rel}/ESTADO.md`, `{rel}/INFORME.md` y `{rel}/planos.md`, y elige "
        "el arreglo más pequeño que lo cumple:",
        "",
        "- **De imagen** (un plano, un personaje, un cartel, un color, la cámara): toca solo el acto, el plató o la pieza que "
        "cambia; compruébalo con una tanda de fotos de ese tramo (`herramientas/fotos.py`); pasa la puerta (`--comprobar`) y "
        "renderiza el vídeo final (`herramientas/manos.py render`). Sin previa y sin críticos.",
        "- **De sonido** (la música, un efecto, los volúmenes): toca `sonido.json` y vuelve a mezclar (`herramientas/mezcla.py`). "
        "Si la imagen no cambia no hay que renderizar: la mezcla se hace sobre el `renders/render.mp4` que ya existe.",
        "- **De guion o de voz**: cambia del guion lo justo, vuelve a locutar (`herramientas/voz.py`) y ajusta solo los planos "
        "cuyas palabras se hayan movido; después, render y mezcla.",
        "- Si pide algo que obliga a rehacer una parte grande, hazlo, pero reutiliza todo lo que siga valiendo (platós, reparto, "
        "sonido, planos que no cambian).",
        "",
        "No rehagas nada que no haga falta: ni la investigación, ni los platós que no cambian, ni previas, ni las tres críticas. "
        f"Lo que el vídeo afirma tiene que seguir siendo verdad (`{rel}/investigacion.md`), y el vídeo sigue sin llegar a "
        f"{e.get('duracion_max') or 59.5:g} s. Si el cambio que piden no se puede hacer o estropearía el vídeo, haz lo más "
        "parecido que sí funcione y dilo en el informe.",
        "",
        f"Al acabar: el control de calidad (`herramientas/hoja.py qa`) sobre el máster nuevo, que queda en el mismo sitio "
        f"(`{rel}/renders/{e['nombre']}.mp4`); `renders/descripcion.txt` al día si el cambio lo pide; en `{rel}/INFORME.md`, una "
        "sección «Cambio pedido» con lo que se pidió y lo que has tocado; y `python herramientas/manos.py limpiar`.",
        "",
        "Espera los resultados de los agentes y de los comandos antes de terminar el turno. "
        "Comprueba el máster actualizado.",
    ])


def _mata(p: subprocess.Popen) -> None:
    """El CLI y todo lo que tenga lanzado (en Windows, kill() solo mata al padre y sus órdenes se quedan vivas)."""
    if os.name == "nt":
        subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True)
    else:
        p.kill()


def _corta(texto: str, n: int) -> str:
    """Corta por una palabra entera y lo marca con «…», para que no se lea como una frase acabada."""
    if len(texto) <= n:
        return texto
    return texto[:n].rsplit(" ", 1)[0].rstrip(" ,;:·-") + "…"


def _resume(evento: dict) -> str | None:
    """Una línea legible de un evento del CLI, para progreso.log."""
    t = evento.get("type")
    if t == "assistant":
        trozos = []
        for c in (evento.get("message") or {}).get("content") or []:
            if c.get("type") == "text" and c.get("text", "").strip():
                trozos.append(_corta(c["text"].strip().replace("\n", " "), 260))
            elif c.get("type") == "tool_use":
                i = c.get("input") or {}
                detalle = i.get("command") or i.get("file_path") or i.get("description") or i.get("query") or i.get("url") or i.get("skill") or ""
                trozos.append(f"[{c.get('name')}] {str(detalle).replace(chr(10), ' ')[:200]}")
        quien = "  └ " if evento.get("parent_tool_use_id") else ""
        return quien + " · ".join(trozos) if trozos else None
    if t == "result":
        return (f"== fin: {evento.get('subtype')} · {evento.get('num_turns')} turnos · {round((evento.get('duration_ms') or 0) / 60000, 1)} min "
                "==")
    return None


def _nombre_limite(tipo: str) -> str:
    return {"session": "una ventana de uso de Codex", "weekly_all": "el límite semanal de Codex",
            "tope": "tu tope de cupo"}.get(tipo, "un límite de uso de Codex")


def _ha_llegado(tipo: str) -> str:
    que = _nombre_limite(tipo)
    return "La cuenta ha llegado " + ("al " + que[3:] if que.startswith("el ") else "a " + que)


def _corte(resultado: str, con_error: bool, cuenta: Path | None, modelo: str, tope: float) -> dict | None:
    if not con_error or not (SIN_CUPO.search(resultado) or "tope de cupo" in resultado):
        return None
    lectura = cupo.leer(cuenta)
    bloqueo = cupo.bloqueo(lectura, modelo, tope)
    if bloqueo:
        tipo = "tope" if bloqueo["por"] == "tope" else bloqueo["tipo"]
        return {"tipo": tipo, "hasta": bloqueo.get("reinicio"), "motivo": _ha_llegado(tipo)}
    return {"tipo": "", "hasta": None, "motivo": f"Codex pidió esperar ({_corta(resultado.strip(), 90)})"}


def _apunta_progreso(video: Path, linea: str) -> None:
    print(f"[{datetime.now():%H:%M:%S}] {video.name}: {linea}", flush=True)
    try:
        with (video / "progreso.log").open("a", encoding="utf-8") as f:
            f.write(f"{datetime.now():%H:%M:%S} {linea}\n")
    except OSError:
        pass


def _apaga_maquinas(nombre: str) -> None:
    """Ninguna máquina alquilada se queda viva detrás de una sesión: la de guardia de este vídeo (la que pinta sus fotos) y
    las guardadas."""
    if os.environ.get("FABRICA_SIN_MAQUINAS") == "1":            # las pruebas: nada que apagar, y no se toca la cuenta
        return
    subprocess.run([sys.executable, str(RAIZ / "herramientas" / "manos.py"), "guardia-fin", nombre], cwd=RAIZ)
    subprocess.run([sys.executable, str(RAIZ / "herramientas" / "manos.py"), "limpiar"], cwd=RAIZ)


def _espera(video: Path, corte: dict, cuenta: Path | None, modelo: str, tope: float, conversacion: str | None,
            sin_hora: int) -> None:
    """El vídeo, en espera hasta que vuelva el uso de Codex. Antes apaga sus máquinas alquiladas (no se paga una tarjeta
    para esperar horas); deja `espera.json` en su carpeta (lo lee el panel: por qué y hasta cuándo) y duerme. Sigue antes
    de hora si alguien borra ese fichero («Reintentar ahora», en el panel) o si el uso de la cuenta ya se ha reiniciado.
    Sin hora sabida (el servicio saturado, la red caída) prueba a los 10 minutos, luego a los 20, y así hasta 30."""
    _apaga_maquinas(video.name)
    ahora = time.time()
    hasta = corte.get("hasta")
    sabida = bool(isinstance(hasta, (int, float)) and hasta > ahora - 300)
    hasta = (max(float(hasta), ahora) + MARGEN_ESPERA) if sabida else ahora + min(1800.0, float(os.environ.get("FABRICA_ESPERA_SIN_HORA", "600")) * max(1, sin_hora))
    ficha = {"desde": ahora, "hasta": hasta, "tipo": corte.get("tipo") or "", "motivo": corte.get("motivo") or "",
             "hora_sabida": sabida, "conversacion": conversacion, "modelo": modelo, "pid": os.getpid()}
    f = video / ESPERA
    f.write_text(json.dumps(ficha, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    cuando = datetime.fromtimestamp(hasta).strftime("%H:%M" if hasta - ahora < 20 * 3600 else "%d-%m a las %H:%M")
    _apunta_progreso(video, f"⏸ en espera: {ficha['motivo']}. Sigue solo a las {cuando}"
                            + ("" if sabida else " (no se sabe cuándo vuelve: entonces se prueba otra vez)"))
    mirado = ahora
    while time.time() < hasta:
        time.sleep(max(0.2, min(PASO_ESPERA, hasta - time.time())))
        if not f.exists():                               # lo ha borrado el panel: «Reintentar ahora»
            break
        if sabida and time.time() - mirado > 900:        # cada cuarto de hora: ¿ha vuelto ya el uso? (otro plan, un reinicio)
            mirado = time.time()
            d = cupo.leer(cuenta)
            if d.get("disponible") and not cupo.bloqueo(d, modelo, tope, lleno=90):
                break
    f.unlink(missing_ok=True)
    _apunta_progreso(video, "▶ vuelve de la espera")


def _sesion_codex(registro: Path, hilo: str) -> bool:
    try:
        with registro.open(encoding="utf-8") as f:
            inicio = json.loads(f.readline())
    except (OSError, ValueError):
        return False
    return isinstance(inicio, dict) and inicio.get("proveedor") == "codex" and inicio.get("session_id") == hilo


def producir() -> int:
    nombre = _slug(sys.argv[2])
    video = VIDEOS / nombre
    if not (video / "encargo.json").exists():
        sys.exit(f"no existe {video}: antes, `python fabrica.py nuevo {nombre} ...`")
    e_modelo = json.loads((video / "encargo.json").read_text(encoding="utf-8")).get("modelo")
    modelo = sesion_gemini.modelo_actual(_arg("--modelo", e_modelo or MODELO))
    exe = sesion_gemini.binario()
    if not exe:
        sys.exit("No encuentro el CLI de Gemini en el PATH (npm install -g @google/gemini-cli)")
    if e_modelo and modelo != e_modelo:
        print(f"    ojo: el encargo es de {e_modelo} y esta sesión va con {modelo}", flush=True)
    esfuerzo = _arg("--esfuerzo", "high")
    max_s = int(float(_arg("--max-min", "300") or 300) * 60)
    hasta = int(_arg("--hasta", "8") or 8)
    if hasta >= 5 and not (video / "escena" / "index.html").is_file() and not _monta_escena(video):
        sys.exit(f"falta la plantilla del motor ({MOTOR / 'plantilla'}): sin ella solo se puede producir --hasta 4")
    master = video / "renders" / f"{nombre}.mp4"
    libro = video / "sesiones.jsonl"
    rc = 1
    cuentas = _cuentas()
    # --cambio <fichero>: aplicar a un vídeo terminado el cambio que pide el dueño (una sola sesión, con su carta)
    cambio = ""
    if _arg("--cambio"):
        try:
            cambio = Path(_arg("--cambio") or "").read_text(encoding="utf-8").strip()
        except OSError:
            cambio = ""
    master_anterior = master.stat().st_mtime_ns if cambio and master.exists() else None
    i_cuenta, retomar, intento = 0, _arg("--retomar"), 0
    if retomar and not any(_sesion_codex(registro, retomar) for registro in video.glob("sesion-*.jsonl")):
        retomar = None
    cortada_fuera = bool(retomar)
    max_sesiones = int(_arg("--max-sesiones", "5") or 5)
    tope = float(_arg("--tope-cupo", _arg("--tope-fable", "0")) or 0)
    # Las cuentas que han llegado a un límite: qué límite, cuándo vuelve y la conversación que dejó a medias. Cuando no queda
    # ninguna con la que seguir, el vídeo no se da por fallado: espera a la que vuelve antes y sigue con ella.
    paradas: dict[int, dict] = {}
    esperas = sin_hora = 0
    tras_espera = False
    (video / ESPERA).unlink(missing_ok=True)             # una espera vieja (quien esperaba murió): ya estamos aquí
    while intento < max_sesiones:
        if i_cuenta >= len(cuentas):
            if not paradas or esperas >= MAX_ESPERAS or sin_hora >= MAX_SIN_HORA:
                break
            i_cuenta = min(paradas, key=lambda i: paradas[i]["corte"].get("hasta") or 0)
            parada = paradas[i_cuenta]
            paradas.clear()
            esperas += 1
            sin_hora = 0 if parada["corte"].get("hasta") else sin_hora + 1
            _espera(video, parada["corte"], cuentas[i_cuenta], modelo, tope, parada["conversacion"], sin_hora)
            retomar, tras_espera = parada["conversacion"], True
            continue
        cuenta = cuentas[i_cuenta]
        if False and not tras_espera:
            lectura = cupo.leer(cuenta)
            b = cupo.bloqueo(lectura, modelo, tope) if lectura.get("disponible") else None
            if b:
                quien = cuenta.name if cuenta else "del CLI"
                tipo = "tope" if b["por"] == "tope" else str(b.get("tipo") or "")
                que = _nombre_limite(tipo)
                if tipo == "tope":
                    print(f"    la cuenta {quien} va por el {b['pct']:g} % de su cupo y el tope es {tope:g} %: no se lanza con ella",
                          flush=True)
                else:
                    print(f"    la cuenta {quien} tiene lleno {que} de Codex: no se lanza con ella", flush=True)
                paradas[i_cuenta] = {"conversacion": retomar, "corte": {
                    "tipo": tipo, "hasta": b.get("reinicio"), "motivo": _ha_llegado(tipo)}}
                i_cuenta, retomar = i_cuenta + 1, None
                continue
        intento += 1
        continuar = bool(list(video.glob("sesion-*.jsonl"))) or (video / "ESTADO.md").exists()
        n = len(list(video.glob("sesion-*.jsonl"))) + 1
        registro = video / f"sesion-{n}.jsonl"
        if retomar and tras_espera:
            prompt_sesion = ("Tu sesión se paró por un límite de uso y ya ha vuelto. Lo que "
                             "estuviera en marcha en ese momento (una orden, un subagente, un render) se perdió sin terminar. "
                             "Mira en la carpeta del vídeo qué quedó hecho de verdad, pon `ESTADO.md` al día y sigue hasta pasar la puerta "
                             f"{hasta}, todo en primer plano. No rehagas lo que ya está bien.")
        elif retomar and cortada_fuera:
            cortada_fuera = False
            prompt_sesion = (f"Tu sesión se cortó desde fuera a mitad de lo que hacías: lo que "
                             "estuviera en marcha (una orden, un subagente, un render) se perdió sin terminar. Lo primero, "
                             "`python herramientas/manos.py limpiar`. "
                             "Luego mira en la carpeta del vídeo qué quedó hecho de verdad, pon `ESTADO.md` al día y sigue hasta pasar la puerta "
                             f"{hasta}, todo en primer plano. No rehagas lo que ya está bien.")
        elif retomar:
            prompt_sesion = (f"No has terminado: la puerta {hasta} de tu encargo no está pasada (falta lo que deja en la carpeta del "
                             "vídeo). Lo que tuvieras en segundo plano se perdió al cerrar tu turno. Sigue desde donde lo dejaste, todo "
                             "en primer plano, y no termines hasta pasarla.")
        elif cambio:
            prompt_sesion = _carta_cambio(video, cambio)
        else:
            prompt_sesion = _carta(video, continuar, hasta)
        cmd = sesion_gemini.orden(exe, modelo, conversacion=retomar, esfuerzo=esfuerzo, prompt=prompt_sesion)
        print(f"[{datetime.now():%H:%M:%S}] {nombre}: sesión {n} con {modelo}"
              f" · cuenta {cuenta.name if cuenta else 'Antigravity CLI'}{' · retoma la anterior' if retomar else ' · continúa' if continuar else ''}", flush=True)
        t0 = time.time()
        antes = {}
        final: dict = {}
        with registro.open("w", encoding="utf-8") as crudo, (video / "progreso.log").open("a", encoding="utf-8") as progreso:
            progreso.write(f"\n===== sesión {n} · {datetime.now():%Y-%m-%d %H:%M:%S} · {modelo} =====\n")
            p = subprocess.Popen(cmd, cwd=RAIZ, env=sesion_gemini.entorno(cuenta), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                 stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace")
            assert p.stdout
            conversacion_cli = sesion_gemini.Registro(modelo)
            ultimo_error = ""
            tras_espera = False
            sesion_id = None
            callado = [False]

            def vigila_el_plazo(p=p, callado=callado):
                try:
                    p.wait(timeout=max(0, max_s - (time.time() - t0)))
                except subprocess.TimeoutExpired:
                    callado[0] = True
                    _mata(p)

            vigilante = threading.Thread(target=vigila_el_plazo, daemon=True)
            vigilante.start()

            def guarda_evento(ev):
                crudo.write(json.dumps(sesion_gemini.con_fecha(ev), ensure_ascii=False) + "\n")
                crudo.flush()
                r = _resume(ev)
                if r:
                    progreso.write(f"{datetime.now():%H:%M:%S} {r}\n")
                    progreso.flush()

            mirado = ultima_buena = time.time()
            for linea in p.stdout:
                try:
                    ev = json.loads(linea)
                except ValueError:
                    if re.match(r"(?i)^\s*(error|fatal)[: ]", linea):
                        ultimo_error = linea.strip()
                    continue
                if not isinstance(ev, dict):
                    continue
                for normalizado in conversacion_cli.evento(ev):
                    guarda_evento(normalizado)
                    if normalizado["type"] == "system":
                        sesion_id = normalizado.get("session_id")
                # cada 5 min (con varios vídeos a la vez, cada 2 min el endpoint de uso contestaba 429); una lectura que
                # falla no corta nada, pero si se pasa 20 min sin ninguna buena se apunta, porque el tope está ciego
                if tope and time.time() - mirado > 300:
                    mirado = time.time()
                    va, _, cual = cupo.del_modelo(cupo.leer(cuenta), modelo)
                    if isinstance(va, (int, float)):
                        ultima_buena = time.time()
                        if va >= tope:
                            _mata(p)
                            final = {"subtype": "cortado", "is_error": True,
                                     "result": f"cortado por el tope de cupo: la cuenta llegó al {va:g} % de su cupo ({cual}; tope {tope:g} %)"}
                            break
                    elif time.time() - ultima_buena > 1200:
                        progreso.write(f"{datetime.now():%H:%M:%S} ⚠ el tope de cupo no puede leer la cuenta desde hace "
                                       f"{(time.time() - ultima_buena) / 60:.0f} min\n")
                        progreso.flush()
            p.stdout.close()
            codigo = p.wait()
            vigilante.join()
            fallo = str(final.get("result") or "")
            if callado[0]:
                fallo = f"cortado a los {max_s / 60:g} min"
            if ultimo_error and codigo and not conversacion_cli.error:
                conversacion_cli.error = ultimo_error
            for ev in conversacion_cli.cerrar(codigo, time.time() - t0, fallo):
                guarda_evento(ev)
                if ev["type"] == "result":
                    final = ev
        despues = cupo.apunta(cuenta, f"{nombre} · sesión {n} · acaba")
        c_antes, _, cual = cupo.del_modelo(antes, modelo)
        c_despues = cupo.del_modelo(despues, modelo)[0]
        fila = {"sesion": n, "cuenta": (cuenta.resolve().name if cuenta else cupo._carpeta(None).resolve().name), "modelo": modelo,
                "esfuerzo": esfuerzo, "minutos": round((time.time() - t0) / 60, 1), "cupo": cual, "cupo_antes": c_antes,
                "cupo_despues": c_despues, "fable_antes": antes.get("fable"), "fable_despues": despues.get("fable"),
                "turnos": final.get("num_turns"), "proveedor": "codex", "tokens": conversacion_cli.uso,
                "conversacion": sesion_id, "fin": final.get("subtype"),
                "error": bool(final.get("is_error")), "resultado": str(final.get("result") or "")[:400]}
        with libro.open("a", encoding="utf-8") as f:
            f.write(json.dumps(fila, ensure_ascii=False) + "\n")
        print(f"[{datetime.now():%H:%M:%S}] {nombre}: sesión {n} acabó ({fila['fin']}) en {fila['minutos']} min, {fila['turnos']} turnos"
              f" · máster {'sí' if master.exists() else 'NO'}", flush=True)
        actualizado = not cambio or (not fila["error"] and master.exists() and master.stat().st_mtime_ns != master_anterior)
        if _hito(video, hasta) and actualizado:
            rc = 0
            break
        corte = _corte(str(final.get("result") or ""), bool(final.get("is_error")), cuenta, modelo, tope)
        if corte:
            # (la siguiente cuenta, si la hay, es otra carpeta de la rotación; con --cuenta no hay siguiente: el vídeo espera)
            print(f"    esta cuenta no puede seguir ({corte['motivo']}): "
                  + ("pruebo la siguiente" if i_cuenta + 1 < len(cuentas) else "el vídeo se queda en espera"), flush=True)
            paradas[i_cuenta] = {"corte": corte, "conversacion": sesion_id}
            i_cuenta, retomar = i_cuenta + 1, None
            intento -= 1                                 # parar por un límite no gasta un intento: no ha fallado el vídeo
            continue
        # acabó su turno sin pasar la puerta (casi siempre, «a la espera» de algo): se le dice y sigue en la misma conversación
        print(f"    acabó sin pasar la puerta {hasta}: «{fila['resultado'][:140]}». Se retoma", flush=True)
        retomar = sesion_id if not fila["error"] else None
    (video / ESPERA).unlink(missing_ok=True)
    _apaga_maquinas(nombre)
    return rc


# --- estado y seguir ---

def estado() -> int:
    if not VIDEOS.is_dir():
        print("no hay vídeos todavía")
        return 0
    costes = cupo.coste()
    for video in sorted(p for p in VIDEOS.iterdir() if (p / "encargo.json").exists()):
        e = json.loads((video / "encargo.json").read_text(encoding="utf-8"))
        hitos = [("investigación", "investigacion.md"), ("guion", "guion.txt"), ("voz", "voz/voz.wav"), ("planos", "planos.md"),
                 ("escena", "escena/reparto.js"), ("sonido", "audio/mezcla.wav"), ("previa", "renders/previa.mp4"),
                 ("render", "renders/render.mp4"),
                 ("máster", f"renders/{video.name}.mp4"), ("informe", "INFORME.md")]
        hechos = [n for n, f in hitos if (video / f).exists()]
        minutos = 0.0
        if (video / "sesiones.jsonl").exists():
            for linea in (video / "sesiones.jsonl").read_text(encoding="utf-8").splitlines():
                minutos += float(json.loads(linea).get("minutos") or 0)
        c = costes["videos"].get(video.name)
        print(f"{video.name:34} {e['idioma']:6} {(e.get('modelo') or MODELO):9} "
              f"{e['nicho'][:18]:18} llega a: {hechos[-1] if hechos else 'nada':13} "
              f"· {minutos:.0f} min de agente"
              + (f" · {cupo.texto_puntos(c)} = {c['usd']:.2f} $" if c else " · cupo sin medir"))
    return 0


def seguir() -> int:
    f = VIDEOS / _slug(sys.argv[2]) / "progreso.log"
    if not f.exists():
        sys.exit(f"no hay {f}")
    print("\n".join(f.read_text(encoding="utf-8", errors="replace").splitlines()[-int(_arg("-n", "40") or 40):]))
    return 0


def lanzar() -> int:
    nombre = _slug(sys.argv[2])
    video = VIDEOS / nombre
    if not (video / "encargo.json").exists():
        sys.exit(f"no existe {video}")
    log = video / "orquestador.log"
    args = [sys.executable, str(RAIZ / "fabrica.py"), "producir", nombre, *sys.argv[3:]]
    opciones = ({"creationflags": subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP}
                if os.name == "nt" else {"start_new_session": True})
    with log.open("a", encoding="utf-8") as salida:
        pid = subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=salida, stderr=subprocess.STDOUT, cwd=RAIZ,
                               env={**os.environ, "PYTHONUTF8": "1"}, **opciones).pid
    print(f"{nombre}: lanzado suelto (proceso {pid}); su salida, en {log}")
    return 0


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    ordenes = {"nuevo": nuevo, "producir": producir, "estado": estado, "seguir": seguir, "lanzar": lanzar}
    if len(sys.argv) < 2 or sys.argv[1] not in ordenes or (sys.argv[1] in ("nuevo", "producir", "seguir", "lanzar") and len(sys.argv) < 3):
        print(__doc__)
        return 2
    return ordenes[sys.argv[1]]()


if __name__ == "__main__":
    sys.exit(main())
