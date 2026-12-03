"""Uso de Codex por cuenta y costes registrados de voz y render.
Los datos anteriores de producción conservan sus importes históricos."""
from __future__ import annotations

import json
import os
import re
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

from nucleo import (AJUSTES, DATOS, MODELOS, PLANES_CARTESIA, RAIZ, VIDEOS, apunta_linea, lee_json,
                    lineas_json, mtime)

import cupo
import sesion_codex
URL_CARTESIA_USO = "https://api.cartesia.ai/usage/credits"
LECTURAS = DATOS / "lecturas-codex.jsonl"
# Relación medida (puntos de cupo por dólar de «precio de API» del CLI), por si aún no hay datos propios:
# 19-11-2026, cuenta que solo usó la fábrica: 100 puntos de Fable por 469 $ de API.
RELACION_DEFECTO = {"fable": 100 / 469, "semanal": 0.030}
# Dólares de suscripción por dólar de «precio de API» (medido el 19 y 20-11-2026). Fable: 0,0533 y 0,0538 en dos cuentas.
# Opus: unos 0,035 (la prueba del 20-11-2026: el semanal subió 6 puntos con unos 85 $ de API, sesiones cortadas incluidas).
USD_POR_API_DEFECTO = {"fable": 0.0533, "semanal": 0.035}
VAST_REAL = 1.55        # el libro de manos.py solo cuenta la tarjeta; vast.ai cobra además red y disco (medido: x1,5 a x1,7)


def _iso(ts) -> float | None:
    if not ts:
        return None
    try:
        return datetime.fromisoformat(str(ts).replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


# ------------------------------------------------------------------------------------------------ la cuenta de Codex

def carpeta_de_cuenta(nombre: str | None) -> Path | None:
    perfiles = [sesion_codex.carpeta(AJUSTES.get("codex", "cuenta")), sesion_codex.carpeta()]
    perfiles += [sesion_codex.carpeta(c.strip()) for c in os.environ.get("FABRICA_CUENTAS", "").split(";") if c.strip()]
    return next((p for p in perfiles if p.name == nombre), None)


def plan_actual(carpeta: Path | None, propia: bool = True) -> dict:
    return {"clave": "otro", "nombre": "Gemini (Antigravity)", "precio": 0.0, "usd_punto": 0.0}


def lee_uso(carpeta: Path) -> dict:
    return {"ok": True, "ts": time.time(), "limites": [], "error": None, "plan": "antigravity"}


# ------------------------------------------------------------------------------------------------ vast.ai

def _manos():
    import manos                                  # herramientas/manos.py: su clave, su libro y su API
    return manos


# ------------------------------------------------------------------------------------------------ todo junto

class Costes:
    def __init__(self, cuentas):
        self.cuentas = cuentas                    # cuentas.Cuentas: qué carpeta de Codex se usa
        self.uso: dict = {"ok": True, "ts": time.time(), "limites": [], "error": None, "plan": "antigravity"}
        self.vast: dict = lee_json(DATOS / "vast.json", {}) or {}
        self.facturas: dict = {}                  # instancia -> $ cobrados
        self.cartesia_admin: dict = {}
        self._t = {"uso": 0.0, "saldo": 0.0, "facturas": 0.0, "cupo": 0.0, "cartesia": 0.0}
        self._cupo_cache: dict = {}
        self._cerrojo = threading.RLock()
        self._espera_uso = 0.0
        fact = lee_json(DATOS / "vast-facturas.json", {}) or {}
        self.facturas = {int(k): v for k, v in (fact.get("por_maquina") or {}).items()}
        self._fact_detalle = fact

    # -- refrescos --
    def arranca(self) -> None:
        threading.Thread(target=self._bucle, name="costes", daemon=True).start()

    def _bucle(self) -> None:
        while True:
            try:
                self.refresca()
            except Exception as e:                # el panel sigue aunque un servicio falle
                print("costes:", e)
            time.sleep(20)

    def refresca(self, forzar: bool = False) -> None:
        ahora = time.time()
        if forzar or ahora - self._t["uso"] > 300:
            if ahora >= self._espera_uso or forzar:
                self._lee_codex()
            self._t["uso"] = ahora
        if forzar or ahora - self._t["saldo"] > 600:
            self._lee_saldo()
            self._t["saldo"] = ahora
        if forzar or ahora - self._t["facturas"] > 1800:
            self._lee_facturas()
            self._t["facturas"] = ahora
        if forzar or ahora - self._t["cartesia"] > 1800:
            self._lee_cartesia()
            self._t["cartesia"] = ahora

    def _lee_cartesia(self) -> None:
        """Lo que ha gastado la cuenta de Cartesia entera en este ciclo (también fuera de la fábrica), si hay clave de
        administración (sk_car_admin_…): GET /usage/credits, sumando los `credits` de cada tramo."""
        from cuentas import valor_clave
        clave, _ = valor_clave("CARTESIA_ADMIN_KEY")
        if not clave:
            self.cartesia_admin = {}
            return
        # los últimos 30 días, en días UTC como los cuenta Cartesia (su API no da el ciclo del plan)
        dia = (datetime.now(timezone.utc) - timedelta(days=30)).date()
        inicio = datetime(dia.year, dia.month, dia.day, tzinfo=timezone.utc)
        fin = datetime.now(timezone.utc)
        url = (URL_CARTESIA_USO + f"?start_ts={inicio.strftime('%Y-%m-%dT%H:%M:%SZ')}&end_ts={fin.strftime('%Y-%m-%dT%H:%M:%SZ')}")
        req = urllib.request.Request(url, headers={"Authorization": f"Bearer {clave}", "Cartesia-Version": "2026-08-14",
                                                   "User-Agent": "nocturno-panel"})
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                d = json.loads(r.read().decode("utf-8") or "{}")
            total = sum(int(x.get("credits") or 0) for x in d.get("data") or [] if isinstance(x, dict))
            self.cartesia_admin = {"ok": True, "total": total, "ts": time.time()}
        except urllib.error.HTTPError as e:
            self.cartesia_admin = {"ok": False, "error": "Cartesia no acepta la clave de administración" if e.code in (401, 403)
                                   else f"Cartesia contestó HTTP {e.code}"}
        except (urllib.error.URLError, OSError, ValueError) as e:
            self.cartesia_admin = {"ok": False, "error": f"No se pudo leer el uso de Cartesia: {str(getattr(e, 'reason', e))[:80]}"}

    def _lee_codex(self) -> None:
        carpeta = self.cuentas.carpeta_codex()
        if not carpeta:
            self.uso = {"ok": False, "error": "No hay ninguna cuenta de Codex conectada", "sin_cuenta": True}
            return
        r = lee_uso(carpeta)
        if not r.get("ok"):
            if r.get("codigo") == 429:
                self._espera_uso = time.time() + 600
            viejo = self.uso if self.uso.get("limites") else {}
            self.uso = {**viejo, "ok": bool(viejo), "error": r.get("error"), "error_ts": time.time()} if viejo else r
            return
        r["cuenta"] = Path(carpeta).resolve().name
        self.uso = r
        from nucleo import escribe_json
        escribe_json(DATOS / "ultima-lectura.json", r)
        apunta_linea(LECTURAS, {"ts": r["ts"], "cuenta": r["cuenta"],
                                "limites": [{k: x.get(k) for k in ("tipo", "pct", "modelo", "reinicio")} for x in r["limites"]]})

    def _lee_saldo(self) -> None:
        try:
            m = _manos()
            u = m._api("GET", "/v0/users/current/", timeout=25)
            self.vast = {"ok": True, "saldo": round(float(u.get("credit") or 0) - float(u.get("balance") or 0), 2), "ts": time.time()}
        except Exception as e:
            texto = str(e)
            self.vast = {**{k: v for k, v in self.vast.items() if k == "saldo"}, "ok": False,
                         "error": "Falta la clave de vast.ai" if "VAST" in texto or "clave" in texto.lower() else texto[:120]}
        from nucleo import escribe_json
        escribe_json(DATOS / "vast.json", self.vast)

    def _lee_facturas(self) -> None:
        try:
            filas = _manos()._api("GET", "/v0/users/me/invoices/?owner=me&inc_charges=true", timeout=60).get("invoices") or []
        except Exception:
            return
        por, dias = {}, {}
        for f in filas:
            if f.get("type") != "charge":
                continue
            try:
                a = float(f.get("amount") or 0)
                iid = int(f.get("instance_id") or 0)
            except (TypeError, ValueError):
                continue
            por[iid] = por.get(iid, 0.0) + a
            dias.setdefault(iid, f.get("timestamp"))
        self.facturas = por
        self._fact_detalle = {"ts": time.time(), "por_maquina": {str(k): round(v, 4) for k, v in por.items()},
                              "cuando": {str(k): v for k, v in dias.items()}}
        from nucleo import escribe_json
        escribe_json(DATOS / "vast-facturas.json", self._fact_detalle)

    # -- las piezas --
    def _cupo(self) -> dict:
        """El reparto que hace la fábrica (herramientas/cupo.py): puntos por vídeo y la relación medida por cupo."""
        if time.time() - self._t["cupo"] < 60 and self._cupo_cache:
            return self._cupo_cache
        try:
            import cupo
            d = cupo.coste()
            for clave, x in (d.get("cuentas") or {}).items():
                x["_cuenta"] = clave.split(" · ")[0]
        except Exception:
            d = {"cuentas": {}, "videos": {}}
        rel = dict(RELACION_DEFECTO)
        mejor = {}
        for x in (d.get("cuentas") or {}).values():
            api, pts = x.get("api_equivalente") or 0, x.get("puntos") or 0
            if api > 20 and pts > 0 and api > mejor.get(x["cupo"], 0):
                mejor[x["cupo"]] = api
                rel[x["cupo"]] = pts / api
        d["relacion"] = rel
        self._cupo_cache = d
        self._t["cupo"] = time.time()
        return d

    def usd_punto(self, cupo: str, cuenta: str | None = None) -> float:
        propia = self.cuentas.carpeta_codex()
        otra = carpeta_de_cuenta(cuenta) if cuenta else None
        es_propia = otra is None or (propia is not None and otra.resolve() == propia.resolve())
        plan = plan_actual(propia if es_propia else otra, propia=es_propia)
        if not plan["precio"] and not es_propia:
            plan = plan_actual(propia)
        if cupo == "semanal":
            return plan["usd_punto"]
        parte = next((x.get("parte") for x in self.uso.get("limites") or []
                      if x.get("tipo") == "weekly_scoped" and x.get("modelo", "").lower() == cupo), None)
        return plan["usd_punto"] * (parte if isinstance(parte, (int, float)) else 50) / 100

    def _vast_videos(self) -> dict:
        if time.time() - getattr(self, "_vv_t", 0) < 10:
            return self._vv
        self._vv_t, self._vv = time.time(), self._vast_videos_lee()
        return self._vv

    def _vast_videos_lee(self) -> dict:
        try:
            m = _manos()
            filas = lineas_json(m.LIBRO)
        except Exception:
            filas = []
        por: dict[str, dict] = {}
        for f in filas:
            t = str(f.get("trabajo") or "")
            mm = re.match(r"^(render|previa|fotos)-(.+)$", t)
            if not mm:
                continue
            v = por.setdefault(mm.group(2), {"libro": 0.0, "maquinas": set(), "ultima": 0.0})
            v["libro"] += float(f.get("coste") or 0)
            if f.get("instancia"):
                v["maquinas"].add(int(f["instancia"]))
            v["ultima"] = max(v["ultima"], _iso(f.get("fecha")) or 0)
        return por

    def vivas(self) -> dict:
        """Las máquinas que un vídeo tiene cogidas ahora mismo (en-uso.json de manos.py)."""
        try:
            m = _manos()
            uso = lee_json(m.EN_USO, []) or []
        except Exception:
            return {}
        from nucleo import vivo
        salida = {}
        for x in uso:
            t = str(x.get("trabajo") or "")
            mm = re.match(r"^(render|previa|fotos)-(.+)$", t)
            if mm and vivo(x.get("pid")):
                dph = self._dph().get(int(x.get("iid") or 0))
                desde = float(x.get("desde") or time.time())
                salida[mm.group(2)] = {"desde": desde, "tipo": mm.group(1), "dph": dph,
                                       "usd": round((time.time() - desde) / 3600 * dph, 4) if dph else None}
        return salida

    def _dph(self) -> dict:
        """{máquina: $/h} de las máquinas de la fábrica vivas en vast.ai. Solo se pregunta si hay alguna cogida, y como
        mucho una vez por minuto."""
        if time.time() - getattr(self, "_dph_t", 0) < 60:
            return getattr(self, "_dph_c", {})
        self._dph_t = time.time()
        try:
            filas = _manos()._api("GET", "/v1/instances/", timeout=20).get("instances") or []
            self._dph_c = {int(m["id"]): float(m.get("dph_total") or 0) for m in filas
                           if str(m.get("label") or "").startswith("fabrica-shorts")}
        except Exception:
            self._dph_c = getattr(self, "_dph_c", {})
        return self._dph_c

    def usd_por_api(self) -> dict:
        """Dólares de suscripción por cada dólar de «precio de API» que dice el CLI, por cupo. No depende del plan (un plan
        con el doble de cupo cuesta el doble). Se mide en cada cuenta: lo que subió su cupo (herramientas/cupo.py) entre todo
        lo que consumieron sus sesiones, también las que se cortaron sin cerrar. Si aún no hay bastante, lo de defecto."""
        if time.time() - getattr(self, "_rel_t", 0) < 120 and getattr(self, "_rel", None):
            return self._rel
        d = self._cupo()
        api = self.estados.api_por_cuenta() if getattr(self, "estados", None) else {}
        salida, mejor = dict(USD_POR_API_DEFECTO), {}
        for x in (d.get("cuentas") or {}).values():
            total = sum(v for (c, k), v in api.items() if k == x["cupo"] and c and c == x.get("_cuenta"))
            if total >= 20 and x.get("usd") and total > mejor.get(x["cupo"], 0):
                medido, defecto = x["usd"] / total, USD_POR_API_DEFECTO[x["cupo"]]
                # Solo vale lo medido en una cuenta que usa nada más que la fábrica. Si la cuenta se usa también en otra
                # parte, lo que sube su cupo no es de los vídeos y la medida sale disparatada (20-11-2026, en la VPS: una
                # sesión de escritorio con Fable en la misma cuenta dejó el dólar de API de Opus en 0,010 $, un tercio de lo
                # real, y un vídeo de 1,7 $ salía a 0,51 $). Lo medido en cuentas limpias no se ha movido de 0,034-0,035
                # (Opus) y 0,053-0,054 (Fable): lo que se aparta mucho de eso no es una medida, es otro uso de la cuenta.
                if 0.7 * defecto <= medido <= 1.4 * defecto:
                    mejor[x["cupo"]], salida[x["cupo"]] = total, medido
        self._rel, self._rel_t = salida, time.time()
        return salida

    def de_video(self, n: str, encargo: dict, ses: dict, carpeta: Path) -> dict:
        """Lo que lleva gastado un vídeo. Codex: lo que consumió cada sesión (lo que dice el CLI al cerrarla; las que no
        llegaron a cerrar, por sus tokens) por los dólares de suscripción que vale cada dólar de API. Así cuenta las sesiones
        cortadas, no se cuenta nada dos veces y lo que haga la cuenta aparte no se le carga al vídeo."""
        modelo = encargo.get("modelo") or "claude-fable-5-2"
        cupo_v = (MODELOS.get(modelo) or {}).get("cupo", "semanal")
        rel = self.usd_por_api()
        api = {"fable": 0.0, "semanal": 0.0}
        for f in ses.get("filas") or []:
            k = "fable" if "fable" in str(f.get("modelo") or modelo).lower() else "semanal"
            api[k] += float(f.get("coste_api_usd") or 0)
        api[cupo_v] += ses.get("api_viva", 0.0) if str(modelo).startswith("claude-") else 0.0
        cuentas = [f.get("cuenta") for f in ses.get("filas") or [] if f.get("cuenta")]
        cuenta = max(set(cuentas), key=cuentas.count) if cuentas else self._cuenta_de_marcas(n)
        usd = {k: a * rel.get(k, USD_POR_API_DEFECTO[k]) for k, a in api.items() if a > 0}
        pts = {}
        for k, u in usd.items():
            por_punto = self.usd_punto(k, cuenta)
            if por_punto > 0:
                pts[k] = u / por_punto
        # ni un punto más de lo que ha subido la cuenta de verdad desde que el vídeo empezó
        techo = self._subida_real(n)
        for k in list(pts):
            if k in techo and pts[k] > techo[k]:
                usd[k] *= techo[k] / pts[k]
                pts[k] = techo[k]
        codex = sum(usd.values())
        vv = self._vast_videos().get(n) or {}
        real = sum(self.facturas.get(i, 0.0) for i in vv.get("maquinas", ()))
        vast = real if real > 0 else vv.get("libro", 0.0) * VAST_REAL
        viva = self.vivas().get(n) if ses.get("abierta") is not None else None
        if viva and viva.get("usd"):
            vast += viva["usd"]                       # la máquina que está renderizando ahora: sube mientras trabaja
        voz = lee_json(carpeta / "voz" / "voz.json", {}) or {}
        tomas = ses.get("tomas_voz", 0) + int((lee_json(DATOS / "voz-tomas.json", {}) or {}).get(n, 0))
        if not tomas and (carpeta / "voz" / "voz-cartesia.wav").exists():
            tomas = 1
        caracteres = int(voz.get("caracteres") or 0) * tomas
        voz_usd = caracteres * self.usd_credito()
        return {"codex": round(codex, 2), "codex_medido": codex > 0, "puntos": {k: round(p, 2) for k, p in pts.items()}, "en_vivo": ses.get("abierta") is not None,
                "vast": round(vast, 3), "vast_real": real > 0, "vast_viva": bool(viva), "voz": round(voz_usd, 3), "caracteres": caracteres,
                "tomas": tomas, "total": round(codex + vast + voz_usd, 2), "cuenta": cuenta,
                "_usd_cupo": {k: round(u, 4) for k, u in usd.items()}, "_inicios": ses.get("inicios") or {}}

    def _subida_real(self, n: str) -> dict:
        """Lo que ha subido de verdad cada cupo de la cuenta desde que este vídeo empezó a trabajar: el techo de lo que se
        le puede cargar. Lo que gasta un vídeo se cuenta por sus propias sesiones (sus tokens), así que lo que hagas con la
        misma cuenta en otra parte nunca se le suma; pero esa cuenta es una estimación, y si da más de lo que ha subido la
        cuenta entera, manda la cuenta (20-11-2026: un vídeo decía 3,5 puntos del semanal con la cuenta en 3). Solo si
        todo el trabajo del vídeo cae en la semana en curso de la cuenta conectada y la lectura es reciente; con medio
        punto de margen, porque Codex da el uso en puntos enteros."""
        try:
            import cupo
            marcas = [m for m in lineas_json(cupo.LIBRO) if str(m.get("nota") or "").startswith(f"{n} · sesión")]
        except Exception:
            return {}
        u = self.uso or {}
        if not marcas or not u.get("ok") or marcas[0].get("cuenta") != u.get("cuenta") or time.time() - (u.get("ts") or 0) > 1800:
            return {}
        ahora = {}
        for x in u.get("limites") or []:
            if x.get("tipo") == "weekly_all":
                ahora["semanal"] = (float(x.get("pct") or 0), x.get("reinicio"))
            elif x.get("tipo") == "weekly_scoped" and (x.get("modelo") or "").lower() == "fable":
                ahora["fable"] = (float(x.get("pct") or 0), x.get("reinicio"))
        inicio = _iso(marcas[0].get("ts")) or 0
        techo = {}
        for k, (pct, reinicio) in ahora.items():
            antes = marcas[0].get(k)
            if isinstance(antes, (int, float)) and reinicio and inicio >= reinicio - 7 * 86400:
                techo[k] = max(0.0, pct - float(antes)) + 0.5
        return techo

    def _cuenta_de_marcas(self, n: str) -> str | None:
        """La cuenta de una sesión abierta (aún sin fila en sesiones.jsonl): la de su marca de cupo al empezar."""
        try:
            import cupo
            ultima = None
            for m in lineas_json(cupo.LIBRO):
                if str(m.get("nota") or "").startswith(f"{n} · sesión"):
                    ultima = m.get("cuenta")
            return ultima
        except Exception:
            return None

    def usd_credito(self) -> float:
        p = plan_cartesia()
        return p["precio"] / p["creditos"] if p["creditos"] else 0.0

    # -- estimaciones --
    def gasto_tipico(self, videos: list[dict]) -> dict:
        """Lo que cuesta un vídeo entero (y su guion) con cada modelo: en dólares, la mediana de los terminados (o lo de
        defecto), y en puntos del cupo que usa ese modelo con el plan de la cuenta conectada (con Pro, 10 veces más)."""
        # Codex informa el uso de la cuenta sin asignar costes a cada vídeo.
        return {}

    # -- el resumen para la pantalla --
    def resumen(self, videos: list[dict]) -> dict:
        carpeta = self.cuentas.carpeta_codex()
        plan = plan_actual(carpeta)
        codex = {"ok": bool(self.uso.get("ok")), "error": self.uso.get("error"), "ts": self.uso.get("ts"),
                  "caducado": self.uso.get("caducado"), "sin_cuenta": not carpeta, "plan": plan, "barras": [], "extra": self.uso.get("extra")}
        cuenta = Path(carpeta).resolve().name if carpeta else None
        ahora = time.time()
        for x in self.uso.get("limites") or []:
            tipo, mod = x.get("tipo"), x.get("modelo") or ""
            pct, reinicio = float(x.get("pct") or 0), x.get("reinicio")
            # Una lectura de antes de que esa ventana volviera a cero (22-11-2026: sin vídeos en marcha el acceso caduca, el
            # panel se queda con la última lectura y enseñaba «Fable al 91 % · vuelve hoy a las 03:00» pasadas las 03:00).
            # Ya está a cero; la semanal vuelve a reiniciarse a los 7 días y la de 5 horas empieza con el próximo uso.
            if reinicio and reinicio < ahora:
                pct = 0.0
                if tipo in ("weekly_all", "weekly_scoped"):
                    while reinicio < ahora:
                        reinicio += 7 * 86400
                else:
                    reinicio = None
            if tipo == "session":
                nombre, clave, usd = f"Ventana de {x.get('minutos') or 300:g} min", "sesion", None
            elif tipo == "weekly_all":
                nombre, clave, usd = "Uso semanal (todos los modelos)", "semanal", plan["usd_punto"]
            elif tipo == "weekly_scoped":
                nombre, clave = f"Uso semanal de {mod}", mod.lower() or "modelo"
                usd = plan["usd_punto"] * (x.get("parte") if isinstance(x.get("parte"), (int, float)) else 50) / 100
            else:
                nombre, clave, usd = mod or "Límite", mod or "otro", None
            fab = None
            codex["barras"].append({"clave": clave, "nombre": nombre, "pct": pct, "reinicio": reinicio,
                                     "fabrica": round(fab, 1) if fab is not None else None,
                                     "otros": round(max(0.0, pct - fab), 1) if fab is not None else None,
                                     "usd_punto": usd, "usd_usado": round(pct * usd, 2) if usd else None,
                                     "gravedad": x.get("gravedad"), "activo": x.get("activo")})
        tipico = self.gasto_tipico(videos)
        capacidad = {}
        for modelo, t in tipico.items():
            barra = next((b for b in codex["barras"] if b["clave"] == t["cupo"]), None)
            semanal = next((b for b in codex["barras"] if b["clave"] == "semanal"), None)
            if barra is None and t["cupo"] == "fable":
                capacidad[modelo] = None
                continue
            if not t.get("video"):
                capacidad[modelo] = None
                continue
            libre = 100 - (barra or semanal or {"pct": 0})["pct"]
            if t["cupo"] == "fable" and semanal:          # Fable también sube el semanal, a la mitad
                libre = min(libre, (100 - semanal["pct"]) * 2)
            capacidad[modelo] = max(0, int(libre // max(0.1, t["video"])))
        codex["capacidad"] = capacidad
        semanal = next((b for b in codex["barras"] if b["clave"] == "semanal"), None)
        codex["total_usd"] = None

        # vast.ai
        vivas = self.vivas()
        vast = {**self.vast, "aviso": (self.vast.get("saldo") is not None and self.vast["saldo"] < float(AJUSTES.get("vast", "aviso_saldo", 1.0))),
                "maquinas": [{"video": k, **x} for k, x in vivas.items()], "real": bool(self.facturas)}

        # Cartesia
        c = plan_cartesia()
        inicio = time.time() - 30 * 86400
        usados = 0
        for v in videos:
            car = (v.get("coste") or {}).get("caracteres") or 0
            if car and mtime(VIDEOS / v["nombre"] / "voz" / "voz-cartesia.wav") >= inicio:
                usados += car
        cred = int(c["creditos"] or 0)
        adm = self.cartesia_admin or {}
        total = adm.get("total") if adm.get("ok") else None
        gastado = max(usados, total) if total is not None else usados
        cartesia = {"plan": c["clave"], "nombre": c["nombre"],
                    "creditos": cred, "usados": usados, "total_cuenta": total,
                    "otros": max(0, total - usados) if total is not None else None,
                    "pct": round(100 * gastado / cred, 1) if cred else None,
                    "pct_fabrica": round(100 * usados / cred, 1) if cred else None,
                    "admin_error": adm.get("error"), "precio": c["precio"],
                    "videos_restantes": int((cred - gastado) // 1400) if cred else None}

        # el total de los últimos 30 días (por la última actividad de cada vídeo): es el único que se enseña
        ahora = time.time()
        periodos = {"mes": ahora - 30 * 86400}
        totales = {}
        for k, desde in periodos.items():
            sel = [v for v in videos if (v.get("actividad") or v.get("creado") or 0) >= desde and v.get("coste")]
            t = {"codex": sum(v["coste"]["codex"] for v in sel), "vast": sum(v["coste"]["vast"] for v in sel),
                 "voz": sum(v["coste"]["voz"] for v in sel), "videos": len(sel),
                 "terminados": sum(1 for v in sel if v.get("estado") == "terminado")}
            t["total"] = t["codex"] + t["vast"] + t["voz"]
            totales[k] = {kk: (round(vv, 2) if isinstance(vv, float) else vv) for kk, vv in t.items()}
        return {"codex": codex, "vast": vast, "cartesia": cartesia, "totales": totales, "tipico": tipico,
                "ts": time.time()}

    def _fabrica_semana(self, cuenta: str | None, videos: list[dict]) -> dict:
        """Los puntos que puso la fábrica esta semana en cada cupo de esta cuenta: lo de cada vídeo que trabajó con ella
        desde que empezó la semana del cupo (por su última sesión). El resto de lo que subió el cupo es de otros usos."""
        if not cuenta:
            return {}
        fin = next((x.get("reinicio") for x in self.uso.get("limites") or [] if x.get("tipo") == "weekly_all"), None)
        desde = (fin - 7 * 86400) if fin else time.time() - 7 * 86400
        usd = {"fable": 0.0, "semanal": 0.0}
        for v in videos:
            co = v.get("coste") or {}
            if co.get("cuenta") != cuenta or (v.get("actividad") or 0) < desde:
                continue
            for k, u in (co.get("_usd_cupo") or {}).items():
                usd[k] += u
        parte = next((x.get("parte") for x in self.uso.get("limites") or [] if x.get("tipo") == "weekly_scoped"), None)
        parte = (parte if isinstance(parte, (int, float)) else 50) / 100
        fable = usd["fable"] / max(1e-9, self.usd_punto("fable", cuenta))
        semanal = usd["semanal"] / max(1e-9, self.usd_punto("semanal", cuenta))
        return {"fable": fable, "semanal": semanal + fable * parte}


def plan_cartesia() -> dict:
    """El plan de Cartesia que se cuenta: el elegido en Gasto o, si no, el de 5 $ (Pro)."""
    clave = AJUSTES.get("cartesia", "plan") or "pro"
    p = PLANES_CARTESIA.get(clave) or PLANES_CARTESIA["pro"]
    return {"clave": clave if clave in PLANES_CARTESIA else "pro", **p}


def _inicio_ciclo(dia: int) -> float:
    hoy = datetime.now()
    dia = max(1, min(28, dia))
    inicio = hoy.replace(day=dia, hour=0, minute=0, second=0, microsecond=0)
    if inicio > hoy:
        mes = inicio.month - 1 or 12
        inicio = inicio.replace(year=inicio.year - (1 if mes == 12 else 0), month=mes)
    return inicio.timestamp()


def _siguiente_ciclo(dia: int) -> float:
    ini = datetime.fromtimestamp(_inicio_ciclo(dia))
    mes = ini.month % 12 + 1
    return ini.replace(year=ini.year + (1 if mes == 1 else 0), month=mes).timestamp()
