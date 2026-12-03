"use strict";
/* La Fábrica de YouTube — el panel de la fábrica de shorts. Sin dependencias ni compilación: lo que se escribe es lo que se sirve. */

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ico = (n, c = "") => `<svg class="i ${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
let MARCA = "Fábrica de YouTube";          // la manda el servidor (nucleo.MARCA)
const logo = () => `<svg viewBox="0 0 32 32" aria-hidden="true"><use href="#i-logo"/></svg>`;

const S = {
  ini: null, videos: [], costes: null, vista: null, filtro: "todos", abierto: null, detalle: null, pestana: "progreso",
  pestanaPedida: null, detTimer: null, es: null, conectado: true, paso: 0, guionSucio: false, cuentasLocales: null, login: null,
  borrador: { ideas: [""], nichos: ["sorpresa"], ids: [1], idioma: null, modelo: null, voz: "", seguido: true },
  ideaSeq: 1, pensando: {}, relojIdeas: null,
  ideasHechas: [], indic: {}, lateralPrimera: true, dir: null,
};
const EJEMPLOS = ["Una historia curiosa de la Segunda Guerra Mundial", "El chaval que se coló en la red de la NASA",
  "El atraco más absurdo de la historia", "Un error de imprenta que hizo millonario a alguien",
  "La jugada que parecía trampa y ganó un mundial", "El invento que nació de una apuesta de bar"];
const CORRIENDO = ["trabajando", "atascado", "voz"];
const bandera = (b, c = "") => (b ? `<img class="bandera ${c}" src="/banderas/${b}.svg" alt="" decoding="async">` : "");
const chipIdioma = (v) => `<span class="chip lang" title="${esc(S.ini?.idiomas?.[v.idioma]?.nombre || "")}">${bandera(v.bandera, "mini")}${esc(v.idioma_txt)}</span>`;
const PARADA = ["detenido", "en_pausa", "interrumpido", "sin_cupo", "atascado", "borrador", "en_cola"];
const NICHO_DEF = { clave: "sorpresa", nombre: "Sorpréndeme", emoji: "🎲" };
const nicho = (k) => (S.ini?.nichos || []).find((n) => n.clave === k) || NICHO_DEF;

/* las herramientas de cada paso, con su logo (panel/web/marcas): nombre, fondo de la baldosa, fichero y si el logo la llena */
const MARCAS = {
  cartesia: ["Cartesia", "#309d4b", "svg", 1], threedotjs: ["three.js", "#111", "svg"],
  hyperframes: ["HyperFrames", "#0c1a1e", "svg"],
  vastai: ["Vast.ai", "#000", "png", 1], hostinger: ["Hostinger", "#673de6", "svg"], youtubeshorts: ["Shorts", "#fff", "svg"],
  tiktok: ["TikTok", "#000", "svg"], instagram: ["Reels", "linear-gradient(45deg,#f9ce34,#ee2a7b 55%,#6228d7)", "svg"],
};
function marca(k, conNombre = true) {
  if (k === "tu") return `<span class="marca-t"><span class="baldosa tu">${ico("usuario")}</span>${conNombre ? "<span>Tú</span>" : ""}</span>`;
  // la biblioteca de sonido viene con la fábrica (sonidos/): no es un servicio de nadie, lleva su propio icono
  if (k === "biblio") return `<span class="marca-t" title="La biblioteca de sonido de la fábrica"><span class="baldosa tu">${ico("musica")}</span>${conNombre ? "<span>Biblioteca</span>" : ""}</span>`;
  if (k === "codex") return `<span class="marca-t" title="Gemini (Antigravity)"><span class="baldosa tu">${ico("chispa")}</span>${conNombre ? "<span>Gemini</span>" : ""}</span>`;
  const [n, fondo, ext, llena] = MARCAS[k];
  return `<span class="marca-t" title="${n}"><span class="baldosa ${llena ? "llena" : ""}" style="background:${fondo}"><img src="/marcas/${k}.${ext}" alt="${conNombre ? "" : n}" decoding="async"></span>${conNombre ? `<span>${n}</span>` : ""}</span>`;
}

/* ------------------------------------------------------------------ movimiento */
const QUIETO = matchMedia("(prefers-reduced-motion: reduce)");
// la onda al pulsar
document.addEventListener("pointerdown", (e) => {
  const b = e.target.closest(".btn, .modelo, .segm button, .filtros button, .cuenta-op, .nicho-op, .nicho-btn, .genera-idea, .nav a, .pestanas button, .ejemplos button");
  if (!b || b.disabled || QUIETO.matches) return;
  const r = b.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2.2;
  const o = document.createElement("span");
  o.className = "onda";
  o.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
  b.append(o);
  setTimeout(() => o.remove(), 700);
}, { passive: true });
// la luz que sigue al ratón por las tarjetas
let _luz = 0;
document.addEventListener("pointermove", (e) => {
  if (e.pointerType !== "mouse" || _luz) return;
  const el = e.target.closest(".luz"); if (!el) return;
  _luz = requestAnimationFrame(() => {
    _luz = 0;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${e.clientX - r.left}px`); el.style.setProperty("--my", `${e.clientY - r.top}px`);
  });
}, { passive: true });
// la píldora que se desliza hasta la opción elegida (menú, idiomas, filtros, pestañas)
function indicador(cont, sel, clave) {
  if (!cont) return;
  const act = cont.querySelector(sel);
  let ind = cont.querySelector(":scope > .indic");
  const antes = S.indic[clave];
  if (!ind) {
    ind = document.createElement("span"); ind.className = "indic"; cont.prepend(ind);
    if (antes) { ind.style.transition = "none"; Object.assign(ind.style, antes); void ind.offsetWidth; ind.style.transition = ""; }
  }
  if (!act) { ind.style.opacity = "0"; return; }
  const raya = cont.classList.contains("pestanas");
  const pos = { transform: `translate(${act.offsetLeft}px, ${raya ? act.offsetTop + act.offsetHeight - 2 : act.offsetTop}px)`,
    width: act.offsetWidth + "px", height: (raya ? 2 : act.offsetHeight) + "px", opacity: "1" };
  Object.assign(ind.style, pos);
  S.indic[clave] = pos;
}
function indicadores() {
  indicador($(".nav"), "a.activo", "nav");
  indicador($("#filtros"), "button.si", "filtros"); indicador($(".pestanas"), "button.si", "pestanas");
}
// las barras por tramos (las fases de un vídeo, los pasos de la bienvenida) llevan un solo degradado, de punta a punta:
// cada tramo pinta la parte que le toca (su sitio en la barra, en --x, sobre el ancho de toda la barra, --bw)
function continuo(raiz = document) {
  $$(".fasebar, .asistente .pasos", raiz).forEach((bar) => {
    const tramos = [...bar.children].filter((x) => x.tagName === "I");
    if (!tramos.length) return;
    const ini = tramos[0].offsetLeft, fin = tramos[tramos.length - 1].offsetLeft + tramos[tramos.length - 1].offsetWidth;
    if (fin <= ini) return;
    bar.style.setProperty("--bw", `${fin - ini}px`);
    tramos.forEach((t) => t.style.setProperty("--x", `${t.offsetLeft - ini}px`));
  });
}
window.addEventListener("resize", () => requestAnimationFrame(() => { indicadores(); continuo(); mideCabecera(); ajustaLateral(); }));
// las cifras que cambian cuentan hasta su valor
const _nums = new Map();
function animaNumeros(raiz) {
  $$("[data-num]", raiz).forEach((el) => {
    const k = el.dataset.num, v = +el.dataset.v, f = el.dataset.f || "usd";
    const antes = _nums.has(k) ? _nums.get(k) : 0;
    _nums.set(k, v);
    if (QUIETO.matches || antes === v || !isFinite(v)) return;
    const fmt = (x) => (f === "pct" ? pct(x, +el.dataset.d || 0) : f === "int" ? entero(x) : usd(x, el.dataset.d != null ? +el.dataset.d : undefined));
    const t0 = performance.now(), D = 800;
    const paso = (t) => { const p = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - p, 3); el.textContent = fmt(antes + (v - antes) * e); if (p < 1 && el.isConnected) requestAnimationFrame(paso); };
    requestAnimationFrame(paso);
  });
}
const num = (k, v, f = "usd", d) => `data-num="${k}" data-v="${v ?? ""}" data-f="${f}"${d != null ? ` data-d="${d}"` : ""}`;
// chispas: cuando sale algo bien
function chispas(el, n = 16) {
  if (QUIETO.matches || !el?.isConnected) return;
  const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const colores = ["#ff3355", "#ff2d78", "#a855f7", "#6366f1", "#ffffff"];
  for (let i = 0; i < n; i++) {
    const s = document.createElement("i");
    s.className = "chispa";
    const a = (Math.PI * 2 * i) / n + Math.random() * 0.4, d = 38 + Math.random() * 46;
    Object.assign(s.style, { left: cx + "px", top: cy + "px", background: colores[i % colores.length] });
    document.body.append(s);
    s.animate([{ transform: "translate(-50%,-50%) scale(1)", opacity: 1 },
      { transform: `translate(calc(-50% + ${Math.cos(a) * d}px), calc(-50% + ${Math.sin(a) * d}px)) scale(.15)`, opacity: 0 }],
    { duration: 620 + Math.random() * 260, easing: "cubic-bezier(.2,.8,.2,1)" }).finished.then(() => s.remove());
  }
}
const ajustaAlto = (ta) => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight + 2, 440) + "px"; };
// el texto que llega, como si se escribiera
async function escribe(ta, texto) {
  if (QUIETO.matches) { ta.value = texto; ajustaAlto(ta); return; }
  const trozos = texto.split(/(\s+)/), paso = Math.max(1, Math.ceil(trozos.length / 50));
  ta.value = "";
  for (let i = 0; i < trozos.length; i += paso) {
    ta.value += trozos.slice(i, i + paso).join("");
    ajustaAlto(ta);
    await new Promise((r) => setTimeout(r, 16));
  }
}

/* ------------------------------------------------------------------ API */
class ErrorApi extends Error {}
async function api(ruta, cuerpo) {
  const op = { credentials: "same-origin", headers: {} };
  if (cuerpo !== undefined) {
    op.method = "POST";
    op.headers = { "Content-Type": "application/json", "X-Nocturno": "1" };
    op.body = JSON.stringify(cuerpo);
  }
  let r;
  try { r = await fetch(ruta, op); } catch { throw new ErrorApi("No hay conexión con el panel. ¿Sigue encendido?"); }
  if (r.status === 401 && !/\/api\/(entrar|contrasena)/.test(ruta)) { pintaEntrada(); throw new ErrorApi("Hace falta entrar"); }
  let d = {};
  try { d = await r.json(); } catch { /* sin cuerpo */ }
  if (!r.ok || d.ok === false) { const e = new ErrorApi(d.error || `Error ${r.status}`); e.datos = d; throw e; }
  return d;
}

/* ------------------------------------------------------------------ formatos */
const usd = (n, dec) => {
  if (n == null || isNaN(n)) return "—";
  const d = dec ?? (Math.abs(n) >= 100 ? 0 : Math.abs(n) >= 10 ? 1 : 2);
  return n.toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d }) + " $";
};
const pct = (n, d = 0) => (n == null || isNaN(n) ? "—" : n.toLocaleString("es-ES", { maximumFractionDigits: d }) + " %");
const entero = (n) => Math.round(n ?? 0).toLocaleString("es-ES");
const dec = (n, d = 1) => (+n || 0).toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d });
function dur(min) {
  if (min == null) return "—";
  min = Math.round(min);
  if (min < 1) return "menos de 1 min";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
function hace(ts) {
  if (!ts) return "";
  const s = Date.now() / 1000 - ts;
  if (s < 45) return "ahora mismo";
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
  const d = Math.round(s / 86400);
  return d === 1 ? "ayer" : `hace ${d} días`;
}
const haceSeg = (s) => (s == null ? "" : s < 60 ? `hace ${Math.max(1, Math.round(s))} s` : s < 3600 ? `hace ${Math.round(s / 60)} min` : `hace ${Math.round(s / 3600)} h`);
function cuando(ts) {
  if (!ts) return "—";
  const d = new Date(Math.round(ts / 60) * 60000), hoy = new Date();
  const hm = d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  const mismo = (a, b) => a.toDateString() === b.toDateString();
  if (mismo(d, hoy)) return `hoy a las ${hm}`;
  const man = new Date(hoy); man.setDate(hoy.getDate() + 1);
  if (mismo(d, man)) return `mañana a las ${hm}`;
  return `${d.toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short" })}, ${hm}`;
}
function falta(ts) {
  let s = ts - Date.now() / 1000;
  if (s <= 0) return "ya";
  const d = Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600), m = Math.floor((s - h * 3600) / 60);
  return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${Math.max(1, m)} min`;
}
const durCorta = (min) => (min == null ? "" : min < 1 ? "<1 min" : dur(min));
// las horas, siempre en el reloj de quien mira (el servidor manda instantes, no horas ya escritas en su huso)
const hora = (ts) => (ts ? new Date(ts * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "");
const horaFin = (min) => new Date(Date.now() + min * 60000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/* ------------------------------------------------------------------ arranque y puerta */
document.addEventListener("DOMContentLoaded", arranca);
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if ($(".menu-nichos")) return cierraNichos();
  if ($(".menu-idiomas")) return cierraIdiomas();
  if ($(".lupa")) return $(".lupa").remove();
  if ($(".pregunta")) return $(".pregunta").click();
  if (S.abierto) cierraDetalle();
});

async function arranca() {
  // un enlace de alta de antes (?alta=…) sigue abriendo: se quita de la barra, ya no hace falta
  if (new URLSearchParams(location.search).has("alta")) history.replaceState(null, "", location.pathname + location.hash);
  let s;
  try {
    s = await (await fetch("/api/sesion", { credentials: "same-origin" })).json();
  } catch {
    return puerta(`<div class="aviso rojo">${ico("alerta")}<div>El panel no contesta. Comprueba que el servidor está encendido y recarga.</div></div>`);
  }
  if (s.marca) { MARCA = s.marca; document.title = MARCA; }
  if (!s.configurado) return pintaAlta();
  if (!s.dentro) return pintaEntrada();
  await entra();
}

function puerta(contenido) {
  if (S.es) { S.es.close(); S.es = null; }
  clearInterval(S.detTimer);
  $("#raiz").innerHTML = `<div class="puerta"><div class="caja tarjeta"><div class="logo-grande">${logo()}</div>
    <h1>${esc(MARCA)}</h1><p>Shorts con IA mientras duermes</p>${contenido}</div></div>`;
}

// La primera vez (aún no hay contraseña): entrar por la dirección de siempre lleva aquí, a crearla
function pintaAlta() {
  puerta(`<form id="f" autocomplete="on">
    <div class="campo"><label for="a">Crea tu contraseña</label><input class="entrada" id="a" type="password" minlength="8" autocomplete="new-password" required placeholder="8 caracteres o más"></div>
    <div class="campo"><label for="b">Repítela</label><input class="entrada" id="b" type="password" autocomplete="new-password" required></div>
    <button class="btn prim">Crear y entrar ${ico("flecha")}</button><div class="err" id="e" role="alert"></div></form>`);
  $("#a").focus();
  $("#f").onsubmit = async (ev) => {
    ev.preventDefault();
    if ($("#a").value !== $("#b").value) return ($("#e").textContent = "Las dos contraseñas no coinciden");
    try { await api("/api/alta", { clave: $("#a").value }); await entra(); }
    catch (e) { if (e.message === "La contraseña ya está creada") return arranca(); $("#e").textContent = e.message; }
  };
}

function pintaEntrada() {
  puerta(`<form id="f"><div class="campo"><label for="a">Contraseña</label><input class="entrada" id="a" type="password" autocomplete="current-password" required></div>
    <button class="btn prim">Entrar ${ico("flecha")}</button><div class="err" id="e" role="alert"></div></form>`);
  $("#a").focus();
  $("#f").onsubmit = async (ev) => {
    ev.preventDefault();
    const b = $("#f button"); b.disabled = true;
    try { await api("/api/entrar", { clave: $("#a").value }); await entra(); } catch (e) { $("#e").textContent = e.message; b.disabled = false; }
  };
}

async function entra() {
  S.ini = await api("/api/inicio");
  S.codigo = S.ini.codigo;
  if (S.ini.marca) MARCA = S.ini.marca;
  S.videos = S.ini.videos; S.costes = S.ini.costes;
  const p = S.ini.ajustes.produccion;
  // lo último que se eligió se queda (idioma, su voz, modelo y si se revisa el guion)
  S.borrador.idioma = S.borrador.idioma || p.idioma;
  S.borrador.modelo = S.ini.modelos[S.borrador.modelo] ? S.borrador.modelo : p.modelo;
  S.borrador.voz = S.borrador.voz || (p.voces || {})[S.borrador.idioma] || "";
  S.borrador.seguido = !p.revisar;
  if (location.search) history.replaceState(null, "", "/" + location.hash);
  pintaApp();
  conecta();
  S.vista = null;
  ruta();
  window.onhashchange = ruta;
  if (!S.ini.onboarding.hecho) abreBienvenida(0);
  sincronizaEmpuje();
}

async function refresca() {
  try {
    const d = await api("/api/inicio");
    if (d.codigo && S.codigo && d.codigo !== S.codigo) nuevaVersion();
    Object.assign(S.ini, d);
    S.videos = d.videos; S.costes = d.costes;
    alVideos(); alCostes();
  } catch { /* lo intentarán los eventos */ }
}
// El servidor se ha actualizado (fabrica actualizar: el panel se reinicia y los eventos se reconectan) y esta pestaña, o la
// app instalada, sigue con el código de antes. Se recarga sola cuando no molesta: al cambiar de pantalla o con la pestaña
// escondida; nunca a mitad de escribir una idea.
function nuevaVersion() {
  if (S.recargar) return;
  S.recargar = true;
  if (document.hidden) return location.reload();
  document.addEventListener("visibilitychange", () => { if (document.hidden) location.reload(); });
}

/* ------------------------------------------------------------------ esqueleto y rutas */
function pintaApp() {
  const enlaces = [["", "inicio", "Estudio"], ["videos", "film", "Tus vídeos"], ["gasto", "grafica", "Gasto"], ["ajustes", "ajustes", "Ajustes"]];
  $("#raiz").innerHTML = `
    <header class="top">
      <a class="marca" href="#/"><span class="logo">${logo()}</span><span><b>${esc(MARCA)}</b><small>${esc(S.ini.lema)}</small></span></a>
      <nav class="nav">${enlaces.map(([r, i, t]) => `<a href="#/${r}" data-r="${r}">${ico(i)}${t}</a>`).join("")}</nav>
      <div class="der"><span class="pulso" id="pulso"></span><span class="mini-cupo" id="miniCupo" title="Tu uso de Gemini"></span></div>
    </header>
    <main id="vista"></main>
    <nav class="nav-movil">${enlaces.map(([r, i, t]) => `<a href="#/${r}" data-r="${r}">${ico(i)}${t}</a>`).join("")}</nav>
    <div id="capaDetalle"></div><div id="capaBienvenida"></div>`;
  $("#miniCupo").onclick = () => (location.hash = "#/gasto");
  pintaTop();
  mideCabecera();
}
// lo que mide la cabecera, a una variable de CSS: las vistas que llenan la ventana (el Estudio, Gasto) descuentan justo eso
function mideCabecera() {
  const t = $(".top"); if (!t) return;
  document.documentElement.style.setProperty("--alto-top", Math.ceil(t.getBoundingClientRect().height) + "px");
}

function ruta() {
  if (S.recargar) return location.reload();          // hay código nuevo: la pantalla a la que se va ya sale con él
  const [r, arg] = location.hash.replace(/^#\/?/, "").split("/");
  // la ficha de un vídeo se abre encima de la pestaña en la que se estuviera (y al cerrarla se vuelve a ella)
  const vista = r === "gasto" ? "gasto" : r === "ajustes" ? "ajustes" : r === "videos" ? "videos" : r === "v" ? (S.vista || "estudio") : "estudio";
  $$(".nav a, .nav-movil a").forEach((a) => a.classList.toggle("activo", a.dataset.r === (vista === "estudio" ? "" : vista)));
  indicador($(".nav"), "a.activo", "nav");
  if (S.vista !== vista) {
    const antes = S.vista;
    S.vista = vista;
    const pinta = () => {
      if (S.vista !== vista) return;
      if (vista === "estudio") vistaEstudio(); else if (vista === "videos") vistaVideos(); else if (vista === "gasto") vistaGasto(); else vistaAjustes();
      window.scrollTo({ top: 0 });
    };
    if (antes && document.startViewTransition && !QUIETO.matches) document.startViewTransition(pinta); else pinta();
  }
  if (r === "v" && arg) abreDetalle(decodeURIComponent(arg)); else if (S.abierto) cierraDetalle(false);
}

function pintaTop() {
  const p = $("#pulso"); if (!p) return;
  const corr = S.videos.filter((v) => CORRIENDO.includes(v.estado)).length;
  const rev = S.videos.filter((v) => v.estado === "revision").length;
  const cola = S.videos.filter((v) => v.estado === "en_cola").length;
  p.innerHTML = !S.conectado ? `<span class="punto rojo"></span>Sin conexión con el panel`
    : corr ? `<span class="punto vivo"></span>${corr} ${corr === 1 ? "vídeo trabajando" : "vídeos trabajando"}${cola ? ` · ${cola} en cola` : ""}`
    : rev ? `<span class="punto amar"></span>${rev} para revisar` : `<span class="punto"></span>Todo en calma`;
  const c = S.costes?.codex;
  const m = $("#miniCupo");
  const mv = modeloVisto(), bm = (c?.barras || []).find((b) => b.clave === S.ini.modelos[mv]?.cupo);
  const tMes = S.costes?.totales?.mes;
  m.innerHTML = bm ? `<span>${esc(S.ini.modelos[mv].nombre)}</span><span class="mb"><i style="width:${Math.min(100, bm.pct)}%"></i></span><b class="num">${pct(bm.pct)}</b><span class="faint">esta semana</span>`
    : `${ico("chispa")}<span>Gemini${tMes?.videos ? ` · ${tMes.videos} ${tMes.videos === 1 ? "vídeo" : "vídeos"}` : " · Antigravity"}</span>`;
  m.title = bm ? `Tu uso semanal de Gemini con ${S.ini.modelos[mv].nombre}` : "Tu uso de Gemini en Antigravity";
  const n = corr + rev;
  document.title = n ? `(${n}) ${MARCA}` : MARCA;
}

/* ------------------------------------------------------------------ eventos en vivo */
function conecta() {
  if (S.es) S.es.close();
  const es = new EventSource("/api/eventos");
  S.es = es;
  es.addEventListener("videos", (e) => { S.videos = JSON.parse(e.data); alVideos(); });
  es.addEventListener("costes", (e) => { S.costes = JSON.parse(e.data); alCostes(); });
  es.addEventListener("aviso", (e) => {
    const a = JSON.parse(e.data);
    const v = S.videos.find((x) => x.nombre === a.video);
    tostada(`<b>${esc(v ? recorta(v.titulo, 60) : a.video)}</b><br>${esc(a.texto)}`, a.tono, () => (location.hash = "#/v/" + a.video));
    notifica(v ? v.titulo : MARCA, a.texto, a.tono);
  });
  es.onopen = () => { if (!S.conectado) { S.conectado = true; pintaTop(); refresca(); } };
  es.onerror = () => { S.conectado = false; pintaTop(); };
}
function alVideos() {
  pintaTop();
  if (S.vista === "estudio" || S.vista === "videos") { pintaLista(); pintaFiltros(); pintaAvisos(); }
  if (S.vista === "gasto") pintaTablaGasto();
}
function alCostes() {
  pintaTop();
  if (S.vista === "estudio") { pintaLateral(); pintaAvisos(); actualizaModelos(); }
  if (S.vista === "gasto") vistaGasto(true);
}
// el modelo cuyo uso se enseña arriba y en «Te da para»: el elegido para el próximo vídeo (o el que se mire un momento)
const modeloVisto = () => (S.modeloVisto && S.ini.modelos[S.modeloVisto] ? S.modeloVisto : (S.ini.modelos[S.borrador.modelo] ? S.borrador.modelo : Object.keys(S.ini.modelos)[0]));
const recorta = (t, n) => (t && t.length > n ? t.slice(0, n - 1) + "…" : t || "");

/* ------------------------------------------------------------------ estudio */
function vistaEstudio() {
  $("#vista").className = "app estudio";
  $("#vista").innerHTML = `<section>
      <div class="avisos" id="avisos"></div>
      <div class="tarjeta compositor entra" id="comp"></div>
      <a class="te-da-movil" id="teDaMovil" href="#/gasto"></a>
      <div class="barra-lista" id="barraMarcha" hidden><h2>En marcha</h2><span class="n-marcha num" id="nMarcha"></span><a class="ver-todos" id="verTodos" href="#/videos"></a></div>
      <div class="lista" id="lista"></div>
    </section>
    <aside class="lateral" id="lateral"></aside>`;
  S.lateralPrimera = true; S.listaPrimera = true;
  pintaCompositor(); pintaAvisos(); pintaLista(); pintaLateral();
  S.listaPrimera = false;
  document.fonts?.ready.then(() => { mideCabecera(); ajustaLateral(); });      // con la letra ya cargada, las medidas buenas
  if (S.enfocaIdea) { S.enfocaIdea = false; setTimeout(() => $("textarea[data-i='0']")?.focus(), 80); }   // se viene de «Nuevo vídeo»
}
// todos los vídeos, en cuadrícula: los hechos y los que se están haciendo
function vistaVideos() {
  $("#vista").className = "app ancho videos";
  $("#vista").innerHTML = `<section>
      <div class="barra-lista"><h1 class="grande">Tus vídeos</h1><div class="filtros" id="filtros" role="tablist"></div><a class="btn prim peq nuevo-video" href="#/">${ico("mas")}Nuevo vídeo</a></div>
      <div class="lista" id="lista"></div>
    </section>`;
  S.listaPrimera = true;
  pintaFiltros(); pintaLista();
  S.listaPrimera = false;
  $(".nuevo-video").onclick = () => { S.enfocaIdea = true; };          // al Estudio, con el cursor ya en la caja de la idea
}

function faltan() {
  const o = S.ini.onboarding;
  return [!o.codex && "Gemini", !o.cartesia && "Voz", !o.vast && "Vast.ai"].filter(Boolean);
}

function pintaCompositor() {
  const b = S.borrador, I = S.ini;
  // cada idea lleva un número propio que no cambia aunque se añadan o se quiten otras: por él se sabe cuál está pensando
  if (!b.ids || b.ids.length !== b.ideas.length) b.ids = b.ideas.map(() => ++S.ideaSeq);
  $("#comp").innerHTML = `
    <h2>¿Qué vídeo hacemos hoy?</h2>
    <div class="ideas" id="ideas">${b.ideas.map(htmlIdea).join("")}</div>
    <div class="comp-barra">
      <div class="sel-idioma" id="selIdioma"><button type="button" class="idioma-btn" id="idiomaBtn" aria-haspopup="listbox" aria-expanded="false" title="Idioma del vídeo">${htmlIdiomaBtn(b.idioma)}</button></div>
      <button type="button" class="mas-btn" id="masBtn" aria-expanded="${S.masAbierto ? "true" : "false"}" aria-controls="masCont" title="Modelo, voz y revisión del guion">${ico("ajustes")}<span id="resumenMas"></span>${ico("abajo")}</button>
      <button class="btn fant peq" id="otraIdea">${ico("mas")}Otra idea</button>
      <span class="estim" id="estim"></span>
      <button class="btn prim" id="generar">${ico("chispa")}<span id="txtGenerar">Generar vídeo</span></button>
    </div>
    <div class="mas-cont" id="masCont" ${S.masAbierto ? "" : "hidden"}>
      <div class="rejilla">
        <div class="campo"><label for="voz">Voz</label><select class="entrada" id="voz">${opcionesVoz(b.idioma, b.voz)}</select></div>
        <label class="ajuste-rev"><span class="interruptor"><input type="checkbox" id="revisar" ${b.seguido ? "" : "checked"}><span></span></span>
          <span class="txt"><b>Revisar el guion antes del vídeo</b><small>Para leerlo y cambiarlo antes</small></span></label>
      </div>
      <div class="modelos" id="modelos">${Object.entries(I.modelos).map(([k, m]) => htmlModelo(k, m)).join("")}</div>
    </div>
    <div class="err" id="errComp" role="alert"></div>`;
  const comp = $("#comp");
  const repinta = () => { $("#ideas").innerHTML = b.ideas.map(htmlIdea).join(""); $$("#ideas textarea").forEach(ajustaAlto); actualizaEstimacion(); };
  comp.oninput = (e) => {
    const t = e.target;
    if (t.matches("textarea[data-i]")) { b.ideas[+t.dataset.i] = t.value; ajustaAlto(t); $("#pista" + t.dataset.i).innerHTML = pistaIdea(t.value); actualizaEstimacion(); }
  };
  comp.onchange = (e) => {
    if (e.target.id === "voz") { b.voz = e.target.value; recuerda({ voces: { [b.idioma]: b.voz } }); resumenMas(); }
    if (e.target.id === "revisar") { b.seguido = !e.target.checked; recuerda({ revisar: e.target.checked }); actualizaEstimacion(); resumenMas(); }
  };
  comp.onclick = (e) => {
    const t = e.target.closest("button"); if (!t) return;
    if (t.dataset.nicho != null) { $(".menu-nichos", t.closest(".campo-idea")) ? cierraNichos() : abreNichos(+t.dataset.nicho, t); }
    else if (t.dataset.nop) eligeNicho(+t.dataset.ni, t.dataset.nop);
    else if (t.dataset.genidea != null) generaIdea(+t.dataset.genidea);
    else if (t.id === "otraIdea") { b.ideas.push(""); b.nichos.push("sorpresa"); b.ids.push(++S.ideaSeq); repinta(); $(`textarea[data-i="${b.ideas.length - 1}"]`).focus(); }
    else if (t.dataset.q) { const q = +t.dataset.q; delete S.pensando[b.ids[q]]; b.ideas.splice(q, 1); b.nichos.splice(q, 1); b.ids.splice(q, 1); repinta(); }
    else if (t.id === "idiomaBtn") { $(".menu-idiomas") ? cierraIdiomas() : abreIdiomas(); }
    else if (t.id === "masBtn") { S.masAbierto = !S.masAbierto; $("#masCont").hidden = !S.masAbierto; t.setAttribute("aria-expanded", S.masAbierto); }
    else if (t.dataset.idi) eligeIdioma(t.dataset.idi);
    else if (t.dataset.m) { b.modelo = t.dataset.m; $$("#modelos .modelo").forEach((x) => x.classList.toggle("si", x === t)); recuerda({ modelo: b.modelo }); actualizaEstimacion(); resumenMas();
      S.modeloVisto = null; pintaLateral(); pintaTop(); }
    else if (t.id === "generar") generar();
  };
  $$("#ideas textarea").forEach(ajustaAlto);
  actualizaEstimacion(); resumenMas();
}
// lo elegido, en una línea junto a «Más opciones», para verlo sin abrirlo
function resumenMas() {
  const b = S.borrador, el = $("#resumenMas"); if (!el) return;
  const voz = b.voz || (S.ini.voces?.[b.idioma] || [])[0] || "";
  el.textContent = `${S.ini.modelos[b.modelo]?.nombre || ""}${voz ? " · " + nombreVoz(voz) : ""} · ${b.seguido ? "directo" : "con revisión"}`;
}
// se guarda lo que se elige, para la próxima vez
let _recuerda = null, _pendiente = {};
function recuerda(cambios) {
  const p = S.ini.ajustes.produccion;
  Object.entries(cambios).forEach(([k, v]) => { if (v && typeof v === "object") { p[k] = { ...(p[k] || {}), ...v }; _pendiente[k] = { ...(_pendiente[k] || {}), ...v }; } else { p[k] = v; _pendiente[k] = v; } });
  clearTimeout(_recuerda);
  _recuerda = setTimeout(async () => { const c = _pendiente; _pendiente = {}; try { const r = await api("/api/ajustes", { cambios: { produccion: c } }); S.ini.ajustes = r.ajustes; } catch { /* la próxima vez */ } }, 500);
}

function htmlIdea(t, i) {
  const ph = i === 0 ? `Ej.: ${EJEMPLOS[Math.floor(Date.now() / 86400000) % EJEMPLOS.length]}` : "Otra idea o enlace…";
  const n = nicho(S.borrador.nichos[i] || "sorpresa");
  const id = S.borrador.ids?.[i], p = S.pensando[id];           // si esta idea se está pensando, se pinta pensando
  return `<div class="idea" data-idx="${i}" data-id="${id}"><div class="campo-idea ${p ? "pensando" : ""}">
      <textarea class="entrada" data-i="${i}" rows="3" aria-label="Idea ${i + 1}" placeholder="${esc(ph)}" ${p ? "readonly" : ""}>${esc(t)}</textarea>
      <div class="velo-idea" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      <div class="barra-idea">
        <button type="button" class="nicho-btn" data-nicho="${i}" aria-haspopup="listbox" aria-expanded="false" title="Nicho"><span class="em">${n.emoji}</span><span class="nom">${esc(n.nombre)}</span>${ico("abajo")}</button>
        <button type="button" class="genera-idea" data-genidea="${i}" ${p ? "disabled" : ""}>${p ? htmlPensando(p) : `${ico("chispa")}<span>Generar idea</span>`}</button>
      </div></div>
    ${S.borrador.ideas.length > 1 ? `<button class="btn fant peq quita" data-q="${i}" aria-label="Quitar esta idea">${ico("x")}</button>` : ""}
    <div class="pista" id="pista${i}">${pistaIdea(t)}</div></div>`;
}

/* el idioma: todos los acentos, con su bandera y un buscador */
function htmlIdiomaBtn(k) {
  const i = S.ini.idiomas[k] || {};
  return `${bandera(i.bandera)}<span class="nom"><b>${esc(i.idioma || k)}</b><small>${esc(i.acento || "")}</small></span>${ico("abajo")}`;
}
const sinTildes = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function abreIdiomas() {
  cierraNichos();
  const cont = $("#selIdioma"); if (!cont) return;
  const m = document.createElement("div");
  m.className = "menu-idiomas";
  m.innerHTML = `<div class="busca">${ico("lupa")}<input id="buscaIdioma" type="search" placeholder="Busca un idioma o un país" autocomplete="off" spellcheck="false" aria-label="Buscar idioma"></div>
    <div class="lista-idiomas" id="listaIdiomas" role="listbox"></div>`;
  cont.append(m);
  $("#idiomaBtn").setAttribute("aria-expanded", "true");
  pintaIdiomas("");
  const inp = $("#buscaIdioma");
  inp.oninput = () => pintaIdiomas(inp.value);
  inp.onkeydown = (e) => {
    const ops = $$(".idioma-op", m);
    if (e.key === "Enter") { e.preventDefault(); (ops.find((o) => o.classList.contains("foco")) || ops[0])?.click(); }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const i = ops.findIndex((o) => o.classList.contains("foco")), j = Math.max(0, Math.min(ops.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)));
      ops.forEach((o, k) => o.classList.toggle("foco", k === j)); ops[j]?.scrollIntoView({ block: "nearest" });
    }
  };
  if (matchMedia("(pointer: fine)").matches) inp.focus();
  $(".idioma-op.si", m)?.scrollIntoView({ block: "center" });
}
function pintaIdiomas(q) {
  const b = S.borrador, f = sinTildes(q).trim(), grupos = new Map();
  Object.entries(S.ini.idiomas).forEach(([k, i]) => {
    if (f && ![i.idioma, i.nativo, i.acento, k].some((x) => sinTildes(x).includes(f))) return;
    if (!grupos.has(i.idioma)) grupos.set(i.idioma, { nativo: i.nativo, acentos: [] });
    grupos.get(i.idioma).acentos.push([k, i]);
  });
  let n = 0;
  $("#listaIdiomas").innerHTML = [...grupos].map(([idioma, g]) => `<div class="grupo-idioma"><div class="cab-idioma"><b>${esc(idioma)}</b>${g.nativo !== idioma ? `<span>${esc(g.nativo)}</span>` : ""}</div>
    ${g.acentos.map(([k, i]) => `<button type="button" class="idioma-op ${b.idioma === k ? "si" : ""}" data-idi="${k}" role="option" aria-selected="${b.idioma === k}" style="--k:${Math.min(n++, 14)}">
      ${bandera(i.bandera)}<span>${esc(i.acento)}</span>${b.idioma === k ? ico("check") : ""}</button>`).join("")}</div>`).join("")
    || `<p class="faint" style="padding:14px;margin:0;font-size:13px">Ningún idioma con «${esc(q)}».</p>`;
}
function cierraIdiomas() { $$(".menu-idiomas").forEach((m) => m.remove()); $("#idiomaBtn")?.setAttribute("aria-expanded", "false"); }
document.addEventListener("click", (e) => { if (!e.target.closest(".menu-idiomas, #idiomaBtn")) cierraIdiomas(); });
function eligeIdioma(k) {
  const b = S.borrador;
  b.idioma = k; b.voz = (S.ini.ajustes.produccion.voces || {})[k] || "";
  recuerda({ idioma: k });
  cierraIdiomas();
  const bt = $("#idiomaBtn"); if (!bt) return;
  bt.innerHTML = htmlIdiomaBtn(k);
  bt.animate([{ transform: "scale(.94)" }, { transform: "scale(1.04)" }, { transform: "none" }], { duration: 340, easing: "cubic-bezier(.3,1.4,.5,1)" });
  $("#voz").innerHTML = opcionesVoz(k, b.voz);
  resumenMas();
}

/* el nicho y el generador de ideas */
function abreNichos(i, btn) {
  cierraNichos();
  const sel = S.borrador.nichos[i] || "sorpresa";
  const m = document.createElement("div");
  m.className = "menu-nichos"; m.setAttribute("role", "listbox");
  m.innerHTML = [NICHO_DEF, ...(S.ini.nichos || [])].map((n, k) => `<button type="button" class="nicho-op ${n.clave === sel ? "si" : ""}" data-nop="${n.clave}" data-ni="${i}"
    role="option" aria-selected="${n.clave === sel}" style="--k:${k}"><span class="em">${n.emoji}</span>${esc(n.nombre)}</button>`).join("");
  btn.closest(".campo-idea").append(m);
  btn.setAttribute("aria-expanded", "true");
}
function cierraNichos() {
  $$(".menu-nichos").forEach((m) => { $(".nicho-btn", m.closest(".campo-idea"))?.setAttribute("aria-expanded", "false"); m.remove(); });
}
document.addEventListener("click", (e) => { if (!e.target.closest(".menu-nichos, .nicho-btn")) cierraNichos(); });
function eligeNicho(i, clave) {
  S.borrador.nichos[i] = clave;
  cierraNichos();
  const b = $(`[data-nicho="${i}"]`), n = nicho(clave); if (!b) return;
  $(".em", b).textContent = n.emoji; $(".nom", b).textContent = n.nombre;
  b.animate([{ transform: "scale(.9)" }, { transform: "scale(1.06)" }, { transform: "none" }], { duration: 320, easing: "cubic-bezier(.3,1.4,.5,1)" });
  $(`[data-genidea="${i}"]`)?.focus();
}
// Generar una idea. El estado («pensando») va con la idea y no con lo que hay pintado: se pueden pedir varias a la vez, y
// añadir o quitar otras ideas mientras tanto no corta ninguna ni la deja a medias.
const htmlPensando = (p) => { const s = Math.round((Date.now() - p.t0) / 1000); return `<span class="giro"></span><span>Pensando…${s >= 1 ? ` ${s} s` : ""}</span>`; };
function pintaPensando(id) {
  const campo = $(`.idea[data-id="${id}"] .campo-idea`); if (!campo) return;
  const p = S.pensando[id], btn = $("[data-genidea]", campo);
  campo.classList.toggle("pensando", !!p);
  $("textarea", campo).readOnly = !!p;
  btn.disabled = !!p;
  btn.innerHTML = p ? htmlPensando(p) : `${ico("chispa")}<span>Generar idea</span>`;
}
function relojIdeas() {
  if (S.relojIdeas) return;
  S.relojIdeas = setInterval(() => {
    const ids = Object.keys(S.pensando);
    if (!ids.length) { clearInterval(S.relojIdeas); S.relojIdeas = null; return; }
    ids.forEach(pintaPensando);
  }, 1000);
}
async function generaIdea(i) {
  const b = S.borrador, id = b.ids[i];
  if (id == null || S.pensando[id]) return;
  if (faltan().includes("Gemini")) return tostada("Conecta Gemini primero", "warn", () => abreBienvenida(1));
  cierraNichos();
  const antes = b.ideas[i] || "";
  S.pensando[id] = { t0: Date.now() };
  pintaPensando(id);
  relojIdeas();
  try {
    // que no repita ni las de antes ni las que ya hay escritas en las otras cajas
    const evitar = [...S.ideasHechas, ...b.ideas.filter((x, k) => k !== i && x.trim()).map((x) => x.slice(0, 140))];
    const r = await api("/api/idea", { nicho: b.nichos[i] || "sorpresa", idioma: b.idioma, modelo: b.modelo, evitar });
    if (!S.pensando[id]) return;                       // esa idea se quitó (o se lanzó el vídeo) mientras pensaba
    delete S.pensando[id];
    S.ideasHechas.push(r.idea.slice(0, 140));
    const k = b.ids.indexOf(id);
    if (k < 0) return;
    b.ideas[k] = r.idea;
    pintaPensando(id);
    const campo = $(`.idea[data-id="${id}"] .campo-idea`);
    if (campo) {
      await escribe($("textarea", campo), r.idea);
      const pista = $("#pista" + b.ids.indexOf(id)); if (pista) pista.innerHTML = pistaIdea(r.idea);
      chispas($("[data-genidea]", campo));
    }
    actualizaEstimacion();
    if (antes.trim() && antes.trim() !== r.idea) {
      tostada("Idea nueva · <u>deshacer</u>", "done", () => {
        const j = b.ids.indexOf(id); if (j < 0) return;
        b.ideas[j] = antes;
        const t = $(`.idea[data-id="${id}"] textarea`); if (t) { t.value = antes; ajustaAlto(t); }
        actualizaEstimacion();
      });
    }
  } catch (e) {
    if (!S.pensando[id]) return;
    delete S.pensando[id];
    pintaPensando(id);
    $(`.idea[data-id="${id}"] .campo-idea`)?.animate([{ transform: "none" }, { transform: "translateX(-7px)" }, { transform: "translateX(6px)" }, { transform: "translateX(-3px)" }, { transform: "none" }], { duration: 420 });
    tostada(esc(e.message), "err");
  }
}
function pistaIdea(t) {
  const u = (t.match(/https?:\/\/\S+/) || [])[0];
  if (!u) return "";
  if (/youtube\.com|youtu\.be|tiktok\.com|instagram\.com/i.test(u)) return `<span class="err">${ico("alerta")} Los vídeos no sirven de fuente: pega un artículo o la transcripción.</span>`;
  let d = "";
  try { d = new URL(u).hostname.replace("www.", ""); } catch { /* sin dominio */ }
  return `<span class="muted">${ico("enlace")} Leerá <b>${esc(d)}</b></span>`;
}
function textoGasto(k) {
  const m = S.ini.modelos[k], t = S.costes?.tipico?.[k], cap = S.costes?.codex?.capacidad?.[k];
  if (!t) return "";
  if (t.video == null) return `≈ ${usd(t.usd)} por vídeo`;
  if (t.video > 100) return `≈ ${usd(t.usd)} · no cabe en tu plan`;
  const capTxt = cap == null ? "" : cap === 0 ? " · no cabe ahora" : ` · caben ${cap}`;
  return `≈ ${usd(t.usd)} · ${pct(t.video, t.video < 10 ? 1 : 0)} ${m.cupo === "fable" ? "de Fable" : "semanal"}${capTxt}`;
}
function htmlModelo(k, m) {
  const fable = k.includes("fable") || k.includes("high") || m.cupo === "fable";
  const chip = fable ? "Máxima calidad" : k.includes("low") ? "Más rápido" : "Medium";
  return `<button type="button" class="modelo luz ${S.borrador.modelo === k ? "si" : ""}" data-m="${k}" aria-pressed="${S.borrador.modelo === k}">
    <b>${esc(m.nombre)} <span class="chip ${fable ? "fable" : "opus"}">${chip}</span></b>
    <span class="lema">${esc(m.lema)}</span><span class="gasto" data-g="${k}">${textoGasto(k)}</span></button>`;
}
function actualizaModelos() { $$("[data-g]").forEach((el) => (el.textContent = textoGasto(el.dataset.g))); actualizaEstimacion(); }
const nombreVoz = (v) => String(v || "").replace(/(^|[-\s])(\p{L})/gu, (m, a, b) => a.replace("-", " ") + b.toUpperCase());
// las voces del acento, por su nombre; la primera es la que sale si no se elige otra
function opcionesVoz(idioma, sel) {
  const vs = S.ini.voces?.[idioma] || [];
  if (!vs.length) return `<option value="">Automática</option>`;
  return vs.map((v, i) => `<option value="${i ? esc(v) : ""}" ${v === sel || (!sel && !i) ? "selected" : ""}>${esc(nombreVoz(v))}</option>`).join("");
}
function usdPunto(cupo) {
  const b = (S.costes?.codex?.barras || []).find((x) => x.clave === cupo);
  return b?.usd_punto ?? (S.costes?.codex?.plan?.usd_punto || 0) * (cupo === "fable" ? 0.5 : 1);
}
function actualizaEstimacion() {
  const b = S.borrador, el = $("#estim"); if (!el) return;
  const n = b.ideas.filter((x) => x.trim()).length, p = S.ini.ajustes.produccion;
  const t = S.costes?.tipico?.[b.modelo], cupo = S.ini.modelos[b.modelo]?.cupo;
  let txt = "";
  if (n && t) {
    const pts = (b.seguido ? t.video : t.guion) * n, dol = (b.seguido ? t.usd : t.usd_guion) * n;
    const enCupo = t.video != null ? `≈ ${usd(dol)} (${pct(pts, 1)} ${cupo === "fable" ? "del uso de Fable" : "del uso semanal"})` : `≈ ${usd(dol)}`;
    const fable = cupo === "fable";
    const min = S.ini.tiempos?.[b.modelo]?.[b.seguido ? "video" : "guion"] ?? (b.seguido ? (fable ? 160 : 60) : (fable ? 25 : 10));
    txt = `${enCupo} · ≈ ${dur(min >= 20 ? Math.round(min / 5) * 5 : min)}`;
    const vez = S.ini.a_la_vez?.[b.modelo]?.n;
    if (vez && n > vez) txt += ` · ${vez} a la vez, el resto en cola`;
    const cap = S.costes?.codex?.capacidad?.[b.modelo];
    if (t.video > 100 || cap === 0) txt += b.seguido || t.video > 100 ? " · ahora no cabe: esperará al cupo" : "";
  }
  el.textContent = txt;
  const varias = b.ideas.length > 1;                // con varias cajas el botón habla en plural, aunque aún estén vacías
  $("#txtGenerar").textContent = b.seguido ? (n > 1 ? `Generar ${n} vídeos` : varias ? "Generar vídeos" : "Generar vídeo")
    : (n > 1 ? `Generar ${n} guiones` : varias ? "Generar guiones y voces" : "Generar guion y voz");
  const f = faltan(), g = $("#generar");
  const yt = b.ideas.some((x) => /youtube\.com|youtu\.be|tiktok\.com|instagram\.com/i.test(x));
  g.disabled = !n || f.length > 0 || yt;
  g.title = f.length ? "Falta conectar: " + f.join(", ") : "";
}
async function generar() {
  const b = S.borrador;
  const ideas = b.ideas.map((t, i) => [t.trim(), b.nichos[i]]).filter(([t]) => t).map(([texto, n]) => ({ texto, idioma: b.idioma, modelo: b.modelo,
    nicho: n && n !== "sorpresa" ? nicho(n).nombre : "", voz: b.voz, modo: b.seguido ? "todo" : "guion" }));
  const g = $("#generar");
  g.disabled = true; g.innerHTML = `<span class="giro"></span>Creando…`; $("#errComp").textContent = "";
  try {
    const r = await api("/api/videos", { ideas });
    chispas(g, 22);
    b.ideas = [""]; b.nichos = ["sorpresa"]; b.ids = [++S.ideaSeq]; S.pensando = {};
    tostada(r.nombres.length === 1 ? "Vídeo creado" : `${r.nombres.length} vídeos creados`, "run");
    pintaCompositor();
    S.filtro = "todos";
    await refresca();
  } catch (e) {
    $("#errComp").textContent = e.message;
    g.innerHTML = `${ico("chispa")}<span id="txtGenerar"></span>`; actualizaEstimacion();
  }
}

/* avisos fijos (banners) */
function pintaAvisos() {
  const el = $("#avisos"); if (!el) return;
  const a = [], f = faltan(), c = S.costes?.codex, v = S.costes?.vast;
  if (f.length) a.push(["amar", "llave", `Falta conectar <b>${f.join(", ")}</b>.`, `<button class="btn peq" data-acc="conectar">Conectar</button>`]);
  if (c && !c.ok && c.error && !c.sin_cuenta) a.push(["azul", "info", `Uso de Gemini sin leer: ${esc(c.error)}.`, ""]);
  // un reinicio ya pasado es una lectura vieja: ese cupo ya volvió a cero
  const lleno = (c?.barras || []).find((b) => (b.clave === "semanal" || b.clave === "fable") && b.pct >= 90
    && (!b.reinicio || b.reinicio * 1000 > Date.now()));
  if (lleno) a.push(["amar", "alerta", `${lleno.clave === "fable" ? "Fable" : "Cupo semanal"} al <b>${pct(lleno.pct)}</b> · vuelve ${cuando(lleno.reinicio)}`, ""]);
  if (v?.aviso) a.push(["rojo", "gpu", `Poco saldo en Vast.ai: <b>${usd(v.saldo)}</b>.`, `<a class="btn peq" href="https://cloud.vast.ai/billing/" target="_blank" rel="noopener">Recargar ${ico("externo")}</a>`]);
  el.innerHTML = a.map(([t, i, txt, acc]) => `<div class="aviso ${t}">${ico(i)}<div>${txt}</div>${acc ? `<div class="acc">${acc}</div>` : ""}</div>`).join("");
  el.onclick = (e) => {
    const b = e.target.closest("[data-acc]"); if (!b) return;
    if (b.dataset.acc === "conectar") abreBienvenida(f[0] === "Gemini" ? 1 : f[0] === "Voz" ? 2 : 3);
  };
}

/* filtros y lista */
const FILTROS = [
  ["todos", "Todos", () => true],
  ["marcha", "En marcha", (v) => [...CORRIENDO, "en_cola"].includes(v.estado)],
  ["revision", "Para revisar", (v) => v.estado === "revision"],
  ["terminados", "Terminados", (v) => v.estado === "terminado"],
  ["problemas", "Con problemas", (v) => ["error", "interrumpido", "sin_cupo", "atascado"].includes(v.estado)],
];
function pintaFiltros() {
  const el = $("#filtros"); if (!el) return;
  el.innerHTML = FILTROS.map(([k, t, f]) => {
    const n = S.videos.filter(f).length;
    if (k !== "todos" && k !== S.filtro && !n) return "";
    return `<button role="tab" aria-selected="${S.filtro === k}" class="${S.filtro === k ? "si" : ""}" data-f="${k}">${t}<span class="n">${n}</span></button>`;
  }).join("");
  el.onclick = (e) => { const b = e.target.closest("[data-f]"); if (b) { S.filtro = b.dataset.f; pintaFiltros(); pintaLista(); } };
  indicador(el, "button.si", "filtros");
}

function pintaLista() {
  const el = $("#lista"); if (!el) return;
  // en el Estudio, solo lo que está vivo (haciéndose, en cola, esperando algo de ti); en «Tus vídeos», todos
  const enEstudio = S.vista === "estudio";
  const f = enEstudio ? VIVO : (FILTROS.find((x) => x[0] === S.filtro) || FILTROS[0])[2];
  const vs = S.videos.filter(f);
  if (enEstudio) {
    $("#barraMarcha").hidden = !vs.length;
    $("#nMarcha").textContent = vs.length;
    $("#verTodos").innerHTML = `<span>Ver todos<span class="largo"> tus vídeos</span></span>${ico("flecha")}`;
  }
  if (!vs.length) {
    const h = !S.videos.length ? htmlVacio() : enEstudio ? htmlCalma() : `<div class="vacio" style="grid-column:1/-1">Ningún vídeo en este grupo.</div>`;
    if (el.dataset.vacio !== h) { el.innerHTML = h; el.dataset.vacio = h; }
    el.onclick = (e) => {
      const b = e.target.closest("[data-ej]"); if (!b) return;
      S.borrador.ideas = [b.dataset.ej]; S.borrador.nichos = ["sorpresa"]; S.borrador.ids = [++S.ideaSeq]; S.pensando = {};
      if (S.vista !== "estudio") { S.enfocaIdea = true; location.hash = "#/"; return; }       // la caja de la idea está en el Estudio
      pintaCompositor(); $("textarea[data-i='0']").focus(); $("#comp").scrollIntoView({ behavior: "smooth", block: "nearest" });
    };
    return;
  }
  el.onclick = null;
  delete el.dataset.vacio;
  $$(".vacio, .calma", el).forEach((n) => n.remove());
  const hay = new Map($$(".video", el).map((n) => [n.dataset.n, n]));
  vs.forEach((v, i) => {
    let n = hay.get(v.nombre), nueva = false;
    if (!n) {
      n = document.createElement("article");
      n.dataset.n = v.nombre; n.tabIndex = 0; n.setAttribute("role", "button");
      // con el guion pendiente de revisar, la tarjeta abre directamente «Guion y voz» (como su botón)
      const abre = () => { if (S.videos.find((x) => x.nombre === v.nombre)?.estado === "revision") S.pestanaPedida = "guion"; location.hash = "#/v/" + v.nombre; };
      n.addEventListener("click", (e) => { if (!e.target.closest("button,a")) abre(); });
      n.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target === n) abre(); });
      nueva = true;
    }
    const firma = [v.estado, v.titulo, v.miniatura, (v.acciones || []).join(), v.paso, v.idioma, v.modelo, v.duracion, v.motivo, (v.ayudantes || []).length > 0].join("|");
    if (n.dataset.firma !== firma) {
      const cambio = !nueva && n.dataset.firma && n.dataset.firma.split("|")[0] !== v.estado;
      n.className = `tarjeta video luz ${CORRIENDO.includes(v.estado) && v.estado !== "atascado" ? "run" : v.tono === "review" ? "review" : v.tono === "err" ? "err" : ""}`;
      if (nueva) { n.classList.add("entra"); n.style.setProperty("--i", S.listaPrimera ? Math.min(i, 10) : 0); }
      if (cambio) n.classList.add("destello");
      n.innerHTML = htmlTarjeta(v);
      n.dataset.firma = firma;
      $$("[data-a]", n).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); accion(v.nombre, b.dataset.a, b); }));
    } else actualizaTarjeta(n, v);
    if (el.children[i] !== n) el.insertBefore(n, el.children[i] || null);
    hay.delete(v.nombre);
  });
  hay.forEach((n) => n.remove());
  requestAnimationFrame(() => continuo(el));
}

// vivo: todo lo que no está ni terminado ni guardado tras detenerlo
const VIVO = (v) => !["terminado", "detenido"].includes(v.estado);
function htmlCalma() {
  const t = S.videos.filter((v) => v.estado === "terminado").length, n = S.videos.length;
  const txt = t ? `${t} ${t === 1 ? "vídeo terminado" : "vídeos terminados"}${n > t ? ` · ${n - t} ${n - t === 1 ? "guardado" : "guardados"}` : ""}` : `${n} ${n === 1 ? "vídeo guardado" : "vídeos guardados"}`;
  return `<a class="calma" href="#/videos" style="grid-column:1/-1">${ico("film")}<span class="calma-txt"><b>Nada en marcha ahora mismo</b><small>${txt}</small></span><span class="btn peq">Ver tus vídeos${ico("flecha")}</span></a>`;
}
function htmlVacio() {
  return `<div class="vacio" style="grid-column:1/-1"><div class="luna">${logo()}</div><h3>Aún no hay vídeos</h3>
    <p style="margin:0">Escribe una idea o prueba una de estas.</p>
    <div class="ejemplos">${EJEMPLOS.slice(0, 4).map((e) => `<button data-ej="${esc(e)}">${esc(e)}</button>`).join("")}</div></div>`;
}
const pildora = (v) => `<span class="estado t-${v.tono}"><span class="punto"></span>${esc(v.estado_txt)}</span>`;
function textoPct(v) {
  if (v.estado === "terminado") return `<span class="vpct">Listo<small>${v.duracion ? Math.round(v.duracion) + " s" : ""}</small></span>`;
  if (v.estado === "borrador" || v.pct == null) return "";
  return `<span class="vpct num" data-c="pct">${Math.floor(v.pct)} %<small>${esc(v.paso_txt || "")}</small></span>`;
}
// una sola barra: el porcentaje del vídeo entero
function htmlBarra(v) {
  if (v.pct == null || v.estado === "borrador") return "";
  const viva = CORRIENDO.includes(v.estado) && v.estado !== "atascado";
  return `<div class="barra1 ${viva ? "viva" : "parada"} ${v.tono === "err" ? "error" : ""}" data-c="barra" aria-hidden="true"><b style="width:${Math.min(100, v.pct).toFixed(1)}%"></b></div>`;
}
function lineaAhora(v) {
  if (CORRIENDO.includes(v.estado)) {
    const eta = v.eta_min != null && v.estado !== "atascado" ? ` · faltan ≈ ${dur(v.eta_min)}` : "";
    const quieto = v.estado === "atascado" ? `<span class="warn">${haceSeg(v.hace).replace("hace ", "")} sin avances</span>`
      : v.ocupado ? `<span class="faint">lleva ${haceSeg(v.hace).replace("hace ", "")}</span>` : "";
    return `<span class="giro"></span><span>${esc(v.ahora || v.fase_desc || "Trabajando")}</span>${quieto}<span class="faint">${eta}</span>`;
  }
  if (v.estado === "en_cola") return `${ico("reloj")}<span>${esc(v.motivo || "En cola")}</span>`;
  if (v.estado === "revision") return `${ico("editar")}<span>Revisa el guion y la voz</span>`;
  if (v.estado === "terminado") return `${ico("check", "ok")}<span>Listo para publicar</span>`;
  if (v.estado === "detenido") return `${ico("check", "ok")}<span>Lo hecho está guardado</span>`;
  if (v.estado === "sin_cupo") {
    // en espera por un límite de Codex (el de 5 horas, el semanal…): la fábrica dice hasta cuándo, y sigue sola
    if (v.espera?.hasta) return `${ico("reloj")}<span>${v.espera.hora_sabida === false ? "Gemini no responde · se prueba" : "En espera de Gemini · sigue solo"} ${cuando(v.espera.hasta)}</span>`;
    const b = (S.costes?.codex?.barras || []).find((x) => x.clave === (v.modelo.includes("fable") ? "fable" : "semanal"));
    return `${ico("reloj")}<span>${b?.reinicio ? `Sigue ${cuando(b.reinicio)}` : "Esperando al cupo"}</span>`;
  }
  if (v.estado === "borrador") return `${ico("chispa")}<span>Listo para empezar</span>`;
  return "";
}
// los ayudantes, por lo que hacen: el verificador y los críticos traen su oficio (su descripción suele venir en inglés)
const nombreAyudante = (a) => (a.tipo === "verificador" ? "Verifica los datos" : a.tipo === "critico" ? `Crítico: ${a.desc}` : a.desc);
const htmlAyudantes = (v) => (v.ayudantes || []).slice(0, 6).map((a) => `<span class="ayudante" title="${esc(nombreAyudante(a))}">${esc(recorta(nombreAyudante(a), 34))}</span>`).join("")
  + ((v.ayudantes || []).length > 6 ? `<span class="ayudante">+${v.ayudantes.length - 6}</span>` : "");
const BOTON = {
  revision: ["abrir:guion", "Revisar guion", "editar", "prim"], terminado: ["abrir:desc", "Ver vídeo", "play", ""],
  borrador: ["generar_guion", "Generar guion y voz", "chispa", "prim"], error: ["reanudar", "Reanudar", "recargar", "prim"],
  interrumpido: ["reanudar", "Reanudar", "recargar", "prim"], en_pausa: ["reanudar", "Seguir", "play", "prim"],
  detenido: ["reanudar", "Reanudar", "play", ""], sin_cupo: ["reanudar", "Reintentar ahora", "recargar", ""],
  atascado: ["reanudar", "Reanudar", "recargar", ""], en_cola: ["quitar_cola", "Sacar de la cola", "x", "fant"],
};
function botonesTarjeta(v) {
  const b = BOTON[v.estado];
  if (!b) return "";
  const bajar = v.estado === "terminado" ? `<a class="btn peq" href="/api/videos/${esc(v.nombre)}/archivo/master?descargar=1" download>${ico("descargar")}Descargar</a>` : "";
  return `<div class="vbotones"><button class="btn peq ${b[3]}" data-a="${b[0]}">${ico(b[2])}${b[1]}</button>${bajar}</div>`;
}
function htmlTarjeta(v) {
  const corr = CORRIENDO.includes(v.estado);
  const mini = v.miniatura ? `<img src="${esc(v.miniatura)}" alt="" loading="lazy" decoding="async">` : `<div class="vacia">${ico(v.estado === "terminado" ? "film" : "chispa")}</div>`;
  const c = v.coste;
  return `<div class="miniatura">${mini}<div class="marco">${v.duracion ? `<span class="duracion">${Math.round(v.duracion)} s</span>` : ""}</div></div>
    <div class="vcuerpo">
      <div class="vcab"><div class="vtitulo">${esc(v.titulo)}</div>${c ? `<div class="vcoste ${c.en_vivo && corr ? "vivo" : ""}" title="Codex ${usd(c.codex_medido ? c.codex : null)} · Vast ${usd(c.vast, 3)} · Voz ${usd(c.voz, 3)}"><b class="num" data-c="coste">${usd(c.total)}</b><span>coste</span></div>` : ""}</div>
      <div class="vmeta">${chipIdioma(v)}<span class="chip ${v.modelo.includes("fable") ? "fable" : "opus"}">${esc(v.modelo_txt)}</span><span>${hace(v.creado)}</span></div>
      <div class="vestado">${pildora(v)}${textoPct(v)}</div>
      ${htmlBarra(v)}
      <div class="vahora" data-c="ahora">${lineaAhora(v)}</div>
      ${v.ayudantes?.length ? `<div class="ayudantes" data-c="ayud">${htmlAyudantes(v)}</div>` : ""}
      ${v.motivo && !corr && v.estado !== "en_cola" ? `<div class="vmotivo">${esc(v.motivo)}</div>` : ""}
      ${botonesTarjeta(v)}
    </div>`;
}
function actualizaTarjeta(n, v) {
  const p = $('[data-c="pct"]', n); if (p) { const h = `${Math.floor(v.pct)} %<small>${esc(v.paso_txt || "")}</small>`; if (p.innerHTML !== h) p.innerHTML = h; }
  const barra = $('[data-c="barra"] b', n); if (barra && v.pct != null) barra.style.width = Math.min(100, v.pct).toFixed(1) + "%";
  const a = $('[data-c="ahora"]', n); if (a) { const h = lineaAhora(v); if (a.innerHTML !== h) a.innerHTML = h; }
  const ay = $('[data-c="ayud"]', n); if (ay) { const h = htmlAyudantes(v); if (ay.innerHTML !== h) ay.innerHTML = h; }
  const c = $('[data-c="coste"]', n);
  if (c && v.coste) { const t = usd(v.coste.total); if (c.textContent !== t) { c.textContent = t; c.animate([{ color: "#fff", transform: "scale(1.08)" }, { transform: "none" }], { duration: 600 }); } }
}

/* el lateral: la cuenta, los servicios y los últimos 30 días */
// Cuando el Estudio llena la ventana, el lateral tiene que caber entero: se aprieta por escalones (menos aire, sin los pies
// de cada servicio, sin el resumen de 30 días…) hasta que cabe, sea cual sea el alto de la ventana y lo que traiga dentro.
const ESCALONES = ["aj1", "aj2", "aj3", "aj4", "aj5", "aj6"];
function ajustaLateral() {
  const el = $("#lateral"), caja = $("#vista"); if (!el || !caja) return;
  el.classList.remove(...ESCALONES);
  const cs = getComputedStyle(caja);
  if (cs.overflowY !== "hidden") return;                       // la página se desplaza (móvil, ventana muy baja): nada que apretar
  const hueco = caja.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const pide = () => { const hs = [...el.children].filter((c) => c.offsetHeight); return hs.reduce((s, c) => s + c.offsetHeight, 0) + (parseFloat(getComputedStyle(el).rowGap) || 0) * Math.max(0, hs.length - 1); };
  for (const c of ESCALONES) { if (pide() <= hueco) break; el.classList.add(c); }
}
function pintaLateral() {
  const el = $("#lateral"); if (!el) return;
  const e0 = S.lateralPrimera ? "entra" : "";
  el.classList.toggle("primera", S.lateralPrimera);
  el.innerHTML = `<div class="tarjeta pad cuenta luz ${e0}" style="--i:1">${htmlRecursos()}</div><div class="tarjeta pad luz ${e0}" style="--i:2">${htmlSemana()}</div>`;
  animaNumeros(el);
  const tira = $("#teDaMovil");
  if (tira) tira.innerHTML = S.limite ? `${ico("capas")}<span>Te da para <b class="num">${entero(S.limite.vids)}</b> ${S.limite.vids === 1 ? "vídeo más" : "vídeos más"}</span><small>Lo primero que se acaba: ${S.limite.que}</small>${ico("flecha")}` : "";
  if (S.lateralPrimera) { S.lateralPrimera = false; setTimeout(() => el.classList.remove("primera"), 1400); }
  ajustaLateral();
  if (window.ResizeObserver) {
    S.obsLateral ??= new ResizeObserver(() => ajustaLateral());
    S.obsLateral.disconnect();
    [...el.children, $("#vista")].forEach((n) => S.obsLateral.observe(n));
  }
  el.onclick = (e) => {
    const b = e.target.closest("[data-acc]"); if (!b) return;
    if (b.dataset.acc === "conectar") abreBienvenida(1);
    if (b.dataset.acc === "refrescar") refrescaCostes(b);
    if (b.dataset.acc === "modelo-vista") { const ks = Object.keys(S.ini.modelos); S.modeloVisto = ks[(ks.indexOf(modeloVisto()) + 1) % ks.length]; pintaLateral(); pintaTop(); }
  };
}
async function refrescaCostes(b) {
  if (b) { b.disabled = true; b.innerHTML = `<span class="giro"></span>`; }
  try { await api("/api/costes/actualizar", {}); setTimeout(refresca, 3500); } catch (e) { tostada(e.message, "err"); }
}
function htmlCodex(compacto, sinCapacidad) {
  const c = S.costes?.codex;
  const cab = `<div class="titulo-sec"><h3>${ico("chispa")}Gemini ${c?.plan?.nombre ? `<span class="chip">${esc(c.plan.nombre)}</span>` : ""}</h3>
    <button class="btn fant peq" data-acc="refrescar" title="Volver a leer el uso">${ico("recargar")}</button></div>`;
  if (!c || c.sin_cuenta) return cab + `<p class="muted" style="margin:0 0 12px">Conecta Gemini para empezar.</p><button class="btn prim peq" data-acc="conectar">Conectar Gemini</button>`;
  if (!c.barras.length) {
    const t = S.costes?.totales?.mes;
    return cab + `<div class="listo" style="margin-bottom:8px">${ico("check")}<span>Sesión activa con Antigravity</span></div>`
      + `<p class="muted" style="margin:0">${t ? `${t.videos} ${t.videos === 1 ? "vídeo" : "vídeos"} en los últimos 30 días (${t.terminados} terminados).` : "Listo para crear shorts contigo."}</p>`;
  }
  const barras = c.barras.map((b) => {
    const alto = b.pct >= 85;
    const pista = b.fabrica != null
      ? `<i class="fab" style="width:${Math.min(100, b.fabrica)}%"></i><i class="otr" style="width:${Math.min(100 - b.fabrica, b.otros)}%"></i>`
      : `<i class="uno" style="width:${Math.min(100, b.pct)}%"></i>`;
    return `<div class="barra-uso"><div class="cab"><b>${esc(b.nombre)}</b><span class="num" ${num("cl-" + b.clave, b.pct, "pct")}>${pct(b.pct)}</span></div>
      <div class="carril ${alto ? "alto" : ""}">${pista}</div>
      <div class="pie"><span>${b.reinicio ? `Se reinicia ${cuando(b.reinicio)}` : ""}</span><span>${b.usd_usado != null ? `≈ ${usd(b.usd_usado)} usados` : ""}</span></div></div>`;
  }).join("");
  const cap = c.capacidad || {};
  const capHtml = Object.entries(cap).filter(([, n]) => n != null).map(([k, n]) => `<div><b class="num">${n}</b>más con ${esc(S.ini.modelos[k]?.nombre || k)}</div>`).join("");
  const viejo = c.ts && Date.now() / 1000 - c.ts > 1800 ? `<p class="faint" style="font-size:12px;margin:10px 0 0">Última lectura ${hace(c.ts)}${c.error ? ` · ${esc(c.error)}` : ""}</p>` : "";
  return cab + barras
    + (capHtml && !sinCapacidad ? `<div class="capacidad">${capHtml}</div>` : "") + viejo;
}
// lo que queda de cada servicio, por grupos (Codex: el uso de la semana; la voz; el render), todo con la misma forma: su
// logo, su barra y para cuántos vídeos da; arriba, lo primero que se acaba
const VAST_POR_VIDEO = 0.15;
function htmlRecursos() {
  const c = S.costes?.codex, v = S.costes?.vast || {}, ca = S.costes?.cartesia || {};
  const grupos = [];
  const reparto = (b) => (b.fabrica != null
    ? `<i class="fab" style="width:${Math.min(100, b.fabrica)}%"></i><i class="otr" style="width:${Math.min(100 - b.fabrica, b.otros)}%"></i>`
    : `<i class="uno" style="width:${Math.min(100, b.pct)}%"></i>`);
  // Codex: una fila por modelo, con lo que lleva gastado ESTA SEMANA (y cuánto de eso es de la fábrica)
  const codex = [];
  let cuando5h = "";
  if (!c || c.sin_cuenta) {
    codex.push({ id: "codex", marca: "codex", nombre: "Gemini", sub: "Sin conectar", vids: null,
      extra: `<button class="btn prim peq" data-acc="conectar" style="margin-top:10px">Conectar Gemini</button>` });
  } else if (!c.barras.length) {
    const t = S.costes?.totales?.mes;
    codex.push({ id: "codex", marca: "codex", nombre: "Gemini (Antigravity)",
      sub: t?.videos ? `${t.videos} ${t.videos === 1 ? "vídeo" : "vídeos"} en 30 días` : "Conectado · listo para producir", vids: null });
  } else {
    c.barras.forEach((b) => {
      if (b.clave === "sesion") {
        cuando5h = `<div class="rec-nota">${ico("reloj")}<span>${esc(b.nombre)}: <b>${pct(b.pct)}</b>${b.reinicio ? ` · vuelve a cero ${cuando(b.reinicio)}` : ""}</span></div>`;
        return;
      }
      codex.push({ id: "cl-" + b.clave, marca: "codex", nombre: esc(b.nombre),
        sub: `<b>${pct(b.pct)}</b> usado`,
        vids: null, alto: b.pct >= 85, codex: true, carril: reparto(b),
        izq: b.fabrica != null ? `<span class="ley"><i class="fab"></i>Fábrica ${pct(b.fabrica, 1)}</span><span class="ley"><i class="otr"></i>Otros usos ${pct(b.otros, 1)}</span>` : "",
        der: b.usd_usado != null ? `≈ ${usd(b.usd_usado)}` : "" });
    });
  }
  const reinicio = (c?.barras || []).find((b) => b.clave === "semanal")?.reinicio;
  grupos.push({ titulo: `Gemini · uso${c?.plan?.nombre ? ` <span class="chip peq">${esc(c.plan.nombre)}</span>` : ""}`,
    nota: reinicio ? `Se reinicia ${cuando(reinicio)}` : "", filas: codex, pie: cuando5h });
  if (ca.creditos) {
    grupos.push({ titulo: "Voz · últimos 30 días", filas: [{ id: "cartesia", marca: "cartesia", nombre: "Cartesia", sub: `Plan ${esc(ca.nombre || "")}`, vids: ca.videos_restantes,
      alto: ca.pct >= 85, carril: carrilCartesia(ca),
      izq: `${pct(ca.pct, ca.pct < 10 ? 1 : 0)} · ${entero(ca.total_cuenta ?? ca.usados)} de ${entero(ca.creditos)} créditos` }] });
  }
  const maq = (v.maquinas || []).length;
  grupos.push({ titulo: "Render · saldo", filas: [{ id: "vast", marca: "vastai", nombre: "Vast.ai", sub: maq ? `${maq} ${maq === 1 ? "GPU alquilada ahora" : "GPU alquiladas ahora"}` : "GPU por minutos",
    vids: v.saldo != null ? Math.floor(v.saldo / VAST_POR_VIDEO) : null, aviso: v.aviso,
    izq: v.saldo != null ? `<span ${num("vast-saldo", v.saldo)}>${usd(v.saldo)}</span> de saldo` : esc(v.error || "Sin leer"),
    der: `≈ ${usd(VAST_POR_VIDEO)} por vídeo` }] });

  // lo que limita: de Codex cuenta el modelo que más da (se elige al lanzar); del resto, cada uno
  const filas = grupos.flatMap((g) => g.filas);
  const cl = filas.filter((f) => f.codex && f.vids != null);
  const mejorCodex = cl.length ? cl[0] : null;
  const cuentan = [mejorCodex, ...filas.filter((f) => !f.codex && f.vids != null)].filter(Boolean);
  const limite = cuentan.length ? cuentan.reduce((a, b) => (b.vids < a.vids ? b : a)) : null;
  if (limite) limite.frena = true;
  S.limite = limite ? { vids: limite.vids, que: limite.codex ? "Gemini" : limite.nombre } : null;

  const fila = (f) => `<div class="recurso ${f.frena ? "frena" : ""} ${f.vids === 0 ? "agotado" : ""} ${f.aviso ? "aviso" : ""}">
    <div class="rec-cab">${marca(f.marca, false)}<div class="rec-nom"><b>${f.nombre}</b><span>${f.sub}</span></div>
      ${f.vids === undefined ? "" : `<div class="rec-vid">${f.vids == null ? "<b>—</b>" : `<b class="num" ${num("rec-" + f.id, f.vids, "int")}>${entero(f.vids)}</b>`}<small>${f.vids === 1 ? "vídeo más" : "vídeos más"}</small></div>`}</div>
    ${f.carril ? `<div class="carril ${f.alto ? "alto" : ""}">${f.carril}</div>` : ""}
    ${f.izq || f.der ? `<div class="pie"><span class="izq">${f.izq || ""}</span><span>${f.der || ""}</span></div>` : ""}${f.extra || ""}</div>`;
  const total = limite ? `<div class="rec-total"><b class="num" ${num("rec-total", limite.vids, "int")}>${entero(limite.vids)}</b>
    <span>${limite.vids === 1 ? "vídeo más" : "vídeos más"}<small>Lo primero que se acaba: ${limite.codex ? `Gemini (${esc(S.ini.modelos[modeloVisto()]?.nombre || "")})` : limite.nombre}</small></span></div>` : "";
  const viejo = c?.ts && Date.now() / 1000 - c.ts > 1800 ? `<p class="faint" style="font-size:12px;margin:10px 0 0">Última lectura de Gemini ${hace(c.ts)}${c.error ? ` · ${esc(c.error)}` : ""}</p>` : "";
  return `<div class="titulo-sec"><h3>${ico("capas")}Te da para</h3>
      <button class="btn fant peq" data-acc="refrescar" title="Volver a leer el uso">${ico("recargar")}</button></div>
    ${total}${grupos.map((g) => `<div class="rec-grupo"><div class="rec-tit"><b>${g.titulo}</b>${g.nota ? `<span>${g.nota}</span>` : ""}</div>${g.filas.map(fila).join("")}${g.pie || ""}</div>`).join("")}${viejo}`;
}
function htmlSemana() {
  const t = S.costes?.totales?.mes; if (!t) return "";
  const total = t.total || 0;
  const parte = (x) => (total ? (100 * x) / total : 0);
  return `<div class="titulo-sec"><h3>${ico("moneda")}Últimos 30 días</h3><a href="#/gasto" class="faint" style="font-size:13px">Ver todo</a></div>
    <div class="sem-linea"><b class="num" ${num("mes-total", total)}>${usd(total)}</b><span>${t.videos} ${t.videos === 1 ? "vídeo" : "vídeos"}${t.videos ? ` · ${usd(total / t.videos)} de media` : ""}</span></div>
    <div class="reparto"><i style="width:${parte(t.codex)}%;background:var(--amber)"></i><i style="width:${parte(t.vast)}%;background:var(--blue)"></i><i style="width:${parte(t.voz)}%;background:var(--violet)"></i></div>
    <div class="leyenda"><span><i style="background:var(--amber)"></i>Gemini ${usd(t.codex || null)}</span><span><i style="background:var(--blue)"></i>Vast ${usd(t.vast)}</span><span><i style="background:var(--violet)"></i>Voz ${usd(t.voz)}</span></div>`;
}

/* ------------------------------------------------------------------ acciones */
async function accion(n, a, boton) {
  if (a.startsWith("abrir:")) { S.pestanaPedida = a.split(":")[1]; location.hash = "#/v/" + n; return; }
  if (a === "detener" && !(await pregunta("¿Detener este vídeo?", "Se para al momento y lo hecho queda guardado: al reanudar sigue donde iba.", "Detener", true))) return;
  if (a === "borrar" && !(await pregunta("¿Borrar este vídeo?", "Va a la papelera del panel.", "Borrar", true))) return;
  const antes = boton?.innerHTML;
  if (boton) { boton.disabled = true; boton.innerHTML = `<span class="giro"></span>`; }
  try {
    const r = await api(`/api/videos/${n}/accion`, { accion: a });
    const textos = { generar_guion: "En cola", generar_todo: "En cola", generar_video: "¡A por el vídeo!",
      reanudar: "Reanudando", detener: "Detenido: lo hecho está guardado", quitar_cola: "Fuera de la cola", borrar: "Movido a la papelera", duplicar: "Idea duplicada" };
    tostada(textos[a] || "Hecho", a === "detener" || a === "borrar" ? "idle" : "run");
    if (a === "borrar") cierraDetalle();
    if (a === "duplicar" && r.nuevo) location.hash = "#/v/" + r.nuevo;
    await refresca();
    if (S.abierto === n) cargaDetalle(false);
  } catch (e) {
    tostada(e.message, "err");
  } finally {
    if (boton && document.contains(boton)) { boton.disabled = false; boton.innerHTML = antes; }
  }
}

function pregunta(titulo, texto, si = "Sí", peligro = false) {
  return new Promise((res) => {
    const c = document.createElement("div");
    c.className = "bienvenida pregunta";
    c.innerHTML = `<div class="tarjeta pad" role="alertdialog" aria-modal="true" style="max-width:420px;width:100%"><h3 style="margin:0 0 8px;font:900 19px var(--display)">${esc(titulo)}</h3>
      <p class="muted" style="margin:0 0 18px">${esc(texto)}</p><div style="display:flex;gap:10px;justify-content:flex-end">
      <button class="btn fant" data-r="0">Cancelar</button><button class="btn ${peligro ? "peligro" : "prim"}" data-r="1">${esc(si)}</button></div></div>`;
    document.body.append(c);
    c.onclick = (e) => { const b = e.target.closest("[data-r]"); if (b || e.target === c) { c.remove(); res(b?.dataset.r === "1"); } };
    $('[data-r="1"]', c).focus();
  });
}

function tostada(html, tono = "info", alPulsar) {
  const t = document.createElement("div");
  const p = { run: "vivo", done: "", review: "amar", warn: "amar", err: "rojo", idle: "" }[tono] ?? "";
  const ms = tono === "err" ? 9000 : 5500;
  t.className = "tostada";
  t.innerHTML = `<span class="punto ${p}" style="${tono === "done" ? "background:var(--blue)" : tono === "review" ? "background:var(--violet)" : ""}"></span><div>${html}</div><i class="tiempo" style="animation-duration:${ms}ms"></i>`;
  const fuera = () => { if (!t.isConnected || t.dataset.sale) return; t.dataset.sale = "1";
    t.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(28px) scale(.96)" }], { duration: 260, easing: "ease-in" }).finished.then(() => t.remove()); };
  t.onclick = () => { fuera(); alPulsar?.(); };
  $("#tostadas").append(t);
  setTimeout(fuera, ms);
}
function notifica(titulo, texto, tono) {
  if (S.empuje) return;                              // con los avisos al dispositivo activados, la notificación la pone él
  if (localStorage.getItem("nocturno-avisos") !== "1" || !("Notification" in window) || Notification.permission !== "granted") return;
  if (!document.hidden || !["done", "review", "err", "warn"].includes(tono)) return;
  try { new Notification(recorta(titulo, 70), { body: texto, icon: "/logo.svg", tag: titulo }); } catch { /* sin avisos */ }
}

/* ------------------------------------------------------------------ el detalle de un vídeo */
// La ficha se monta una vez por vídeo y después cada trozo se pone solo si ha cambiado: nada parpadea ni se recarga al
// acabar un paso, al cambiar de pestaña o en cada lectura (cada 4 s). Las pestañas están todas montadas: cambiar es enseñar otra.
async function abreDetalle(n) {
  if (S.abierto !== n) { S.pestana = S.pestanaPedida || "progreso"; S.guionSucio = false; S.detHecho = null; }
  else if (S.pestanaPedida) S.pestana = S.pestanaPedida;
  S.pestanaPedida = null;
  S.abierto = n;
  if (!$("#cajon")) {
    $("#capaDetalle").innerHTML = `<div class="velo" id="velo"></div><aside class="cajon" id="cajon" role="dialog" aria-modal="true" aria-labelledby="detTitulo">
      <div class="cab"><button class="btn fant peq" id="cerrar" aria-label="Cerrar">${ico("atras")}</button><h2 id="detTitulo">…</h2><div class="cab-acc" id="detBotones"></div></div>
      <div class="cuerpo" id="detCuerpo"><div class="giro" style="color:var(--amber)"></div></div></aside>`;
    $("#velo").onclick = () => cierraDetalle();
    $("#cerrar").onclick = () => cierraDetalle();
    $("#detBotones").onclick = (e) => { const b = e.target.closest("[data-a]"); if (b && S.detalle) accion(S.detalle.nombre, b.dataset.a, b); };
    document.body.style.overflow = "hidden";
  }
  await cargaDetalle(true);
  clearInterval(S.detTimer);
  S.detTimer = setInterval(() => !document.hidden && cargaDetalle(false), 4000);
}
async function cargaDetalle(primera) {
  const n = S.abierto; if (!n) return;
  try {
    const d = await api(`/api/videos/${n}`);
    if (S.abierto !== n) return;
    S.detalle = d;
    pintaDetalle();
  } catch (e) {
    if (primera && $("#detCuerpo")) $("#detCuerpo").innerHTML = `<div class="aviso rojo" style="grid-column:1/-1">${ico("alerta")}<div>${esc(e.message)}</div></div>`;
  }
}
function cierraDetalle(navega = true) {
  if (!S.abierto) return;
  if (S.guionSucio && navega && !confirm("Tienes cambios en el guion sin guardar. ¿Salir igualmente?")) return;
  S.abierto = null; S.detalle = null; S.guionSucio = false; S.detHecho = null;
  clearInterval(S.detTimer); clearInterval(S.fotoTimer); S.fotoTimer = null;
  $("#capaDetalle").innerHTML = "";
  document.body.style.overflow = "";
  if (navega && location.hash.startsWith("#/v/")) location.hash = "#/" + (S.vista && S.vista !== "estudio" ? S.vista : "");
}
// pone un trozo solo si ha cambiado (lo que no cambia no se toca: ni parpadea, ni pierde el scroll, ni recarga una foto)
function pon(el, html) {
  if (!el || el._html === html) return false;
  el._html = html; el.innerHTML = html;
  return true;
}

function pestanas(d) {
  const p = [["progreso", "Progreso"]];
  if ((d.hitos || []).includes(2) || d.guion) p.push(["guion", "Guion y voz"]);
  if ((d.registro || []).length) p.push(["actividad", "Actividad"]);
  if (d.descripcion) p.push(["desc", "Descripción"]);
  if (d.informe) p.push(["informe", "Informe"]);
  if (d.estado === "terminado" || d.feedback?.activo || d.feedback?.historial?.length) p.push(["feedback", "Feedback"]);
  return p;
}
function pintaDetalle() {
  const d = S.detalle, cuerpo = $("#detCuerpo"); if (!d || !cuerpo) return;
  $("#detTitulo").textContent = d.titulo;
  if (S.detHecho !== d.nombre) {
    S.detHecho = d.nombre;
    clearInterval(S.fotoTimer); S.fotoTimer = null; S.fotoPrimera = null;
    $("#detBotones")._html = null;
    cuerpo.innerHTML = `<div class="reproductor" id="rep"><div id="repMedio"></div><div class="rep-extra" id="repExtra"></div></div>
      <div class="det-col">
        <div class="det-fijo">
          <div class="resumen-det"><div class="anillo" id="detAnillo"></div><div class="res-txt"><div id="detCab"></div><div id="detAhora"></div></div></div>
          <div id="detAvisos"></div>
          <div class="medidas"><div class="pasos-bar" id="detPasos"></div><div class="coste-det" id="detCoste"></div></div>
        </div>
        <div class="pestanas" id="detPest" role="tablist"></div>
        <div class="paneles" id="detPaneles"></div>
      </div>`;
    $("#detPest").onclick = (e) => { const b = e.target.closest("[data-p]"); if (b && b.dataset.p !== S.pestana) { S.pestana = b.dataset.p; pintaPestanas(); } };
  }
  pintaReproductor(d);
  pintaEstadoGrande(d);
  pintaPasos(d);
  pon($("#detCoste"), htmlCosteDet(d));
  pintaPestanas();
}

/* Los controles del vídeo de la ficha, propios. En el móvil el vídeo mide poco más de cien píxeles de ancho y los del
   navegador no caben: el de ampliar se quedaba fuera y su menú salía cortado (el dueño, 21-11-2026). Aquí siempre hay sitio
   para reproducir, silenciar y ampliar; a pantalla completa se ponen los del navegador, que ahí caben todos. */
function montaVideo(p) {
  const v = $("video", p); if (!v) return;
  const barra = $(".rep-prog", p), relleno = $(".rep-prog i", p), tiempo = $(".rep-tiempo", p), mudo = $('[data-rep="mute"]', p), centro = $(".rep-toca span", p);
  const mmss = (s) => { s = Math.max(0, Math.round(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const pinta = () => {
    const parado = v.paused || v.ended;
    if (p.classList.contains("pausado") !== parado) { p.classList.toggle("pausado", parado); centro.innerHTML = ico(parado ? "play" : "pausa"); }
    const dur = Number.isFinite(v.duration) ? v.duration : 0;
    relleno.style.width = dur ? `${Math.min(100, (v.currentTime / dur) * 100)}%` : "0%";
    tiempo.textContent = dur ? `${mmss(v.currentTime)} / ${mmss(dur)}` : mmss(v.currentTime);
  };
  const sonido = () => {
    const sin = v.muted || !v.volume;
    mudo.innerHTML = ico(sin ? "silencio" : "sonido");
    mudo.setAttribute("aria-label", sin ? "Activar el sonido" : "Silenciar");
  };
  ["play", "pause", "ended", "timeupdate", "loadedmetadata", "durationchange", "seeked"].forEach((e) => v.addEventListener(e, pinta));
  v.addEventListener("volumechange", sonido);
  const busca = (ev) => {
    const r = barra.getBoundingClientRect();
    if (Number.isFinite(v.duration) && r.width) v.currentTime = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)) * v.duration;
  };
  barra.addEventListener("pointerdown", (ev) => { try { barra.setPointerCapture(ev.pointerId); } catch { /* sin captura */ } busca(ev); barra.onpointermove = busca; });
  ["pointerup", "pointercancel"].forEach((e) => barra.addEventListener(e, () => { barra.onpointermove = null; }));
  p.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-rep]"); if (!b) return;
    if (b.dataset.rep === "play") { if (v.paused || v.ended) v.play().catch(() => {}); else v.pause(); }
    else if (b.dataset.rep === "mute") v.muted = !v.muted;
    else if (b.dataset.rep === "full") amplia(v);
  });
  pinta(); sonido();
}
function amplia(v) {
  if (document.fullscreenElement || document.webkitFullscreenElement) return (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  const pide = v.requestFullscreen || v.webkitRequestFullscreen;
  const iphone = () => { if (v.webkitEnterFullscreen) v.webkitEnterFullscreen(); };       // el iPhone solo amplía el vídeo así
  if (!pide) return iphone();
  try { const r = pide.call(v); if (r && r.catch) r.catch(iphone); } catch { iphone(); }
}
["fullscreenchange", "webkitfullscreenchange"].forEach((e) => document.addEventListener(e, () => {
  const el = document.fullscreenElement || document.webkitFullscreenElement;
  $$(".reproductor video").forEach((v) => { v.controls = v === el; });
}));

/* el vídeo o, mientras no lo hay, las últimas fotos que se han sacado de la escena: van pasando solas */
function pintaReproductor(d) {
  const rep = $("#rep"), medio = $("#repMedio"); if (!rep || !medio) return;
  const src = d.archivos.master || d.archivos.previa, fotos = d.fotos || [];
  const corr = CORRIENDO.includes(d.estado);
  const tipo = src ? "video|" + src : fotos.length ? "fotos" : ["vacio", d.estado === "revision", corr].join("|");
  rep.classList.toggle("sin-medio", !src && !fotos.length);
  if (medio.dataset.tipo !== tipo) {
    medio.dataset.tipo = tipo;
    clearInterval(S.fotoTimer); S.fotoTimer = null; S.fotoPrimera = null;
    if (src) {
      medio.innerHTML = `<div class="pantalla con-controles pausado"><video playsinline preload="metadata" ${d.miniatura ? `poster="${esc(d.miniatura)}"` : ""} src="${esc(src)}"></video>
        <button type="button" class="rep-toca" data-rep="play" aria-label="Reproducir o pausar"><span>${ico("play")}</span></button>
        <div class="rep-ctl">
          <div class="rep-prog" data-rep="prog"><i></i></div>
          <div class="rep-fila">
            <button type="button" data-rep="mute" aria-label="Silenciar">${ico("sonido")}</button>
            <span class="rep-tiempo">0:00</span>
            <button type="button" data-rep="full" aria-label="Pantalla completa" title="Pantalla completa">${ico("ampliar")}</button>
          </div>
        </div>
        ${d.archivos.master ? "" : `<span class="rep-tipo">Prueba</span>`}</div>`;
      montaVideo($(".pantalla", medio));
    } else if (fotos.length) {
      medio.innerHTML = `<div class="pantalla pase"><img class="capa" alt=""><img class="capa" alt=""><div class="puntos" aria-hidden="true"></div></div>`;
      S.fotoTimer = setInterval(() => { if (!document.hidden && S.fotos?.length > 1) { S.fotoI = (S.fotoI + 1) % S.fotos.length; muestraFoto(); } }, 3600);
    } else {
      medio.innerHTML = `<div class="pantalla"><div class="vacia"><div>${ico(d.estado === "revision" ? "mic" : "chispa")}<b>${esc(recorta(d.titulo, 90))}</b>
        <span style="font-size:13px" id="repTxt"></span></div></div></div>`;
    }
  }
  // debajo: las descargas (cuando ya hay vídeo), qué son las fotos y las fuentes de la historia
  const pie = src ? `<div class="rep-acc"><a class="btn peq" href="${esc(src)}?descargar=1">${ico("descargar")}Descargar MP4</a>
      ${d.archivos.descripcion ? `<a class="btn fant peq" href="${esc(d.archivos.descripcion)}?descargar=1" title="Títulos, descripción y créditos">${ico("libro")}Descripción</a>` : ""}</div>`
    : fotos.length ? `<span class="rep-pie">${corr ? "Las últimas fotos que ha mirado de la escena" : "La escena, en fotos"}</span>` : "";
  const fuentes = (d.fuentes || []).length ? `<div class="rep-fuentes"><b>Fuentes</b><div class="fuentes">${d.fuentes.map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer" title="${esc(x.url)}">${ico("externo")}${esc(x.sitio)}</a>`).join("")}</div></div>` : "";
  pon($("#repExtra"), pie + fuentes);
  if (src) return;
  if (!fotos.length) {
    const t = $("#repTxt"), txt = d.estado === "revision" ? "Guion y voz listos" : corr ? "Aquí irán saliendo las fotos de la escena" : "Aquí saldrá el vídeo";
    if (t && t.textContent !== txt) t.textContent = txt;
    return;
  }
  S.fotos = fotos;
  if (fotos[0] !== S.fotoPrimera) { S.fotoPrimera = fotos[0]; S.fotoI = 0; muestraFoto(); }   // una foto nueva: se enseña ya
}
function muestraFoto() {
  const rep = $("#rep"), fotos = S.fotos || []; if (!rep || !fotos.length) return;
  const capas = $$(".capa", rep); if (capas.length < 2) return;
  const i = S.fotoI % fotos.length, url = fotos[i];
  const sale = capas.find((c) => c.classList.contains("si")), entra = capas.find((c) => c !== sale);
  const puntos = $(".puntos", rep);
  if (puntos) puntos.innerHTML = fotos.length > 1 ? fotos.map((_, k) => `<i class="${k === i ? "si" : ""}"></i>`).join("") : "";
  if (sale && sale.getAttribute("src") === url) return;
  const pre = new Image();
  pre.onload = () => { if (!entra.isConnected) return; entra.src = url; entra.classList.add("si"); sale?.classList.remove("si"); };
  pre.src = url;
}

function pintaEstadoGrande(d) {
  const corr = CORRIENDO.includes(d.estado), vivo = corr && d.estado !== "atascado";
  // el anillo: el porcentaje del vídeo entero (se actualiza sin volver a montarlo, para que se mueva suave)
  const an = $("#detAnillo");
  if (an) {
    if (!an.firstChild) {
      an.innerHTML = `<svg viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="gradAnillo" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#ff0033"/><stop offset=".55" stop-color="#ff2d78"/><stop offset="1" stop-color="#a855f7"/></linearGradient></defs>
        <circle class="pista" cx="32" cy="32" r="27"/><circle class="arco" cx="32" cy="32" r="27"/></svg><b class="num"></b>`;
    }
    const p = d.estado === "terminado" ? 100 : d.estado === "borrador" || d.pct == null ? 0 : Math.max(0, Math.min(100, d.pct));
    const C = 2 * Math.PI * 27, arco = $(".arco", an);
    arco.style.strokeDasharray = C.toFixed(1); arco.style.strokeDashoffset = (C * (1 - p / 100)).toFixed(1);
    const cls = `anillo a-${d.tono}${vivo ? " vivo" : ""}`;
    if (an.className !== cls) an.className = cls;
    const txt = d.estado === "terminado" ? ico("check") : d.estado === "borrador" ? ico("chispa") : `${Math.floor(p)}<small>%</small>`;
    const b = $("b", an); if (b._h !== txt) { b._h = txt; b.innerHTML = txt; }
  }
  const lleva = d.minutos >= 1 ? `lleva ${dur(d.minutos)}` : "";
  const linea = d.estado === "terminado" ? `<b>Terminado</b>${d.duracion ? ` · ${Math.round(d.duracion)} s` : ""}${d.minutos >= 1 ? ` · hecho en ${dur(d.minutos)}` : ""}`
    : d.estado === "borrador" ? `<b>Sin empezar</b>`
    : d.estado === "revision" ? `<b>Guion y voz listos</b> · revísalos y dale a <b>Generar vídeo</b>`
    : corr ? `<b>${esc(d.paso_txt || d.estado_txt)}</b>${d.eta_min != null && vivo ? ` · faltan ≈ <b>${dur(d.eta_min)}</b> · acaba a las <b>${horaFin(d.eta_min)}</b>` : ""}${lleva ? ` <span class="faint">· ${lleva}</span>` : ""}`
    : `<b>${esc(d.estado_txt)}</b>${d.paso_txt ? ` · iba por ${esc(d.paso_txt)}` : ""}${lleva ? ` <span class="faint">· ${lleva}</span>` : ""}`;
  pon($("#detCab"), `<div class="fila">${pildora(d)}${chipIdioma(d)}<span class="chip ${d.modelo.includes("fable") ? "fable" : "opus"}">${esc(d.modelo_txt)}</span><span class="faint creado">Creado ${hace(d.creado)}</span></div>
    <div class="linea">${linea}</div>`);
  pon($("#detAhora"), (corr || d.estado === "en_cola" || d.estado === "sin_cupo" || d.estado === "detenido" ? `<div class="vahora">${lineaAhora({ ...d, eta_min: null })}</div>` : "")
    + (d.ayudantes?.length ? `<div class="ayudantes una">${htmlAyudantes(d)}</div>` : ""));
  pon($("#detAvisos"), d.motivo && !corr && d.estado !== "en_cola" ? `<div class="aviso ${d.tono === "err" ? "rojo" : "amar"}">${ico("alerta")}<div>${esc(d.motivo)}</div></div>` : "");
  pon($("#detBotones"), (d.acciones || []).map((a) => {
    const m = { generar_guion: ["Generar guion y voz", "chispa", "prim"], generar_todo: ["Todo seguido", "rayo", ""], generar_video: ["Generar vídeo", "film", "prim"],
      reanudar: [d.estado === "sin_cupo" ? "Reintentar ahora" : "Reanudar", "play", "prim"], detener: ["Detener", "stop", "peligro"], quitar_cola: ["Sacar de la cola", "x", ""],
      borrar: ["Borrar", "papelera", "fant"], duplicar: ["Duplicar", "duplicar", ""] }[a];
    return m ? `<button class="btn peq ${m[2]}" data-a="${a}" title="${m[0]}">${ico(m[1])}<span>${m[0]}</span></button>` : "";
  }).join(""));
}

/* una barra por proceso, una encima de otra: cada una se llena a su ritmo (el sonido va a la vez que la animación) */
const ICONO_PASO = { historia: "pluma", voz: "mic", animacion: "cubo", sonido: "musica", revision: "ojo" };
function pintaPasos(d) {
  const el = $("#detPasos"); if (!el) return;
  const pasos = d.pasos || [];
  const forma = pasos.map((p) => p.clave).join() + "|" + (d.revisa ? 1 : 0);
  if (el.dataset.forma !== forma) {
    el.dataset.forma = forma;
    el.innerHTML = pasos.map((p) => `<div class="paso-fila" data-paso="${p.clave}"><span class="pn">${ico(ICONO_PASO[p.clave] || "rayo")}<b>${esc(p.nombre)}</b></span>
      <span class="pb"><i></i></span><span class="pt num"></span></div>${p.clave === "voz" && d.revisa ? `<div class="paso-rev">${ico("editar")}<span>Aquí revisas el guion</span></div>` : ""}`).join("");
  }
  const vivo = CORRIENDO.includes(d.estado) && d.estado !== "atascado";
  pasos.forEach((p) => {
    const f = $(`[data-paso="${p.clave}"]`, el); if (!f) return;
    const cls = `paso-fila ${p.estado}${p.estado === "en_curso" && vivo ? " viva" : ""}`;
    if (f.className !== cls) f.className = cls;
    $(".pb i", f).style.width = (p.fraccion * 100).toFixed(1) + "%";
    const t = p.estado === "hecha" ? (p.real != null ? durCorta(p.real) : "hecho")
      : p.estado === "en_curso" ? `${Math.round(p.fraccion * 100)} % · ≈ ${dur(p.falta)}` : p.falta != null ? `≈ ${dur(p.falta)}` : "";
    const pt = $(".pt", f); if (pt.textContent !== t) pt.textContent = t;
    f.title = p.desc || "";
  });
  el.classList.toggle("en-revision", d.estado === "revision");
}
function htmlCosteDet(d) {
  const c = d.coste; if (!c) return "";
  const pts = Object.entries(c.puntos || {}).map(([k, p]) => `${pct(p, 1)} ${k === "fable" ? "de Fable" : "semanal"}`).join(" + ") || "—";
  const vast = c.vast_viva ? "GPU alquilada ahora" : c.vast_real ? "cobrado" : c.vast > 0 ? "estimado" : "aún sin usar";
  return `<div class="cifra" title="Consumo de Gemini por vídeo"><span>Gemini</span><b class="num">${usd(c.codex_medido ? c.codex : null)}</b><span>${pts}</span></div>
    <div class="cifra" title="La GPU alquilada para renderizar"><span>Vast.ai</span><b class="num">${usd(c.vast, 3)}</b><span>${vast}</span></div>
    <div class="cifra"><span>Voz</span><b class="num">${usd(c.voz, 3)}</b><span>${entero(c.caracteres)} caracteres</span></div>
    <div class="cifra suma"><span>Total</span><b class="num">${usd(c.total)}</b><span>voz y render registrados</span></div>`;
}

function pintaPestanas() {
  const d = S.detalle, barra = $("#detPest"), cont = $("#detPaneles"); if (!d || !barra) return;
  const pes = pestanas(d);
  if (!pes.some(([k]) => k === S.pestana)) S.pestana = "progreso";
  const forma = pes.map(([k]) => k).join() + (d.editable ? "|e" : "");
  if (barra.dataset.forma !== forma) {
    barra.dataset.forma = forma;
    barra.innerHTML = pes.map(([k, t]) => `<button role="tab" data-p="${k}">${t}${k === "guion" && d.editable ? " ✎" : ""}</button>`).join("");
    pes.forEach(([k]) => {
      if ($(`[data-panel="${k}"]`, cont)) return;
      const p = document.createElement("div");
      p.className = "panel"; p.dataset.panel = k; p.setAttribute("role", "tabpanel"); p.hidden = true;
      cont.append(p);
    });
    $$(".panel", cont).forEach((p) => { if (!pes.some(([k]) => k === p.dataset.panel)) p.remove(); });
  }
  $$("button", barra).forEach((b) => { const si = b.dataset.p === S.pestana; b.classList.toggle("si", si); b.setAttribute("aria-selected", si); });
  $$(".panel", cont).forEach((p) => { p.hidden = p.dataset.panel !== S.pestana; });
  indicador(barra, "button.si", "pestanas");
  pintaPanel(S.pestana);
}
function pintaPanel(k) {
  const d = S.detalle, el = $(`#detPaneles [data-panel="${k}"]`); if (!d || !el) return;
  if (k === "progreso") pon(el, htmlProgreso(d));
  else if (k === "actividad") { const arriba = el.scrollTop; if (pon(el, htmlActividad(d))) el.scrollTop = arriba; }
  else if (k === "guion") {
    const vi = d.voz_info || {};
    const firma = [d.editable, d.estado === "voz", d.archivos.voz || "", S.guionSucio ? "" : d.guion, S.guionSucio ? "" : vi.duracion || ""].join("|");
    if (el.dataset.firma !== firma && !(S.guionSucio && el.dataset.firma)) {
      el.dataset.firma = firma;
      el.innerHTML = htmlGuion(d);
      enchufaGuion(d);
    } else actualizaGuion(d);
  } else if (k === "desc") {
    if (pon(el, `<div class="sub-cab"><span class="faint">Títulos, descripción y créditos, para pegar al publicar</span><button class="btn peq" data-copiar="todo">${ico("copiar")}Copiar</button></div>
      <div class="desc llena">${esc(d.descripcion || "")}</div>`)) el.onclick = (e) => { const cp = e.target.closest("[data-copiar]"); if (cp) copia(S.detalle.descripcion, cp); };
  } else if (k === "feedback") pintaFeedback(el, d);
  else if (k === "informe") pon(el, `<div class="md">${md(d.informe)}</div>`);}
// cada paso con sus partes: lo hecho con lo que tardó, lo que hace ahora y lo que falta con lo que suele tardar
function htmlProgreso(d) {
  const vivo = CORRIENDO.includes(d.estado);
  const parte = (x) => `<li class="${x.estado}"><i class="marca-p"></i><span>${esc(x.nombre)}</span>
    <small>${x.estado === "hecha" ? (x.min != null ? durCorta(x.min) : "") : x.estado === "pendiente" ? `≈ ${durCorta(x.esperado)}` : "ahora"}</small></li>`;
  // dos columnas: a la izquierda los pasos cortos (historia, voz, sonido) y a la derecha los largos (animación, revisión)
  const tarjeta = (p) => {
    const ahora = p.estado === "en_curso" && vivo && d.ahora && !p.paralelo;
    return `<section class="paso-det ${p.estado}${p.estado === "en_curso" && vivo ? " viva" : ""}">
      <header><span class="bola">${ico(ICONO_PASO[p.clave] || "rayo")}</span><b>${esc(p.nombre)}</b>
        <span class="t">${p.estado === "hecha" ? `${ico("check")}${p.real != null ? durCorta(p.real) : "hecho"}` : p.estado === "en_curso" ? `${Math.round(p.fraccion * 100)} %` : p.falta != null ? `≈ ${durCorta(p.falta)}` : ""}</span></header>
      <ul class="partes">${p.partes.map(parte).join("")}</ul>
      ${ahora ? `<p class="ahora-p"><span class="giro"></span><span>${esc(d.ahora)}</span></p>` : ""}
      ${p.clave === "voz" && d.revisa ? `<div class="revision">${ico("editar")} Aquí revisas el guion</div>` : ""}</section>`;
  };
  const largos = ["animacion", "revision"], pasos = d.pasos || [];
  return `<div class="pasos-det"><div>${pasos.filter((p) => !largos.includes(p.clave)).map(tarjeta).join("")}</div>
    <div>${pasos.filter((p) => largos.includes(p.clave)).map(tarjeta).join("")}</div></div>`;
}
function htmlActividad(d) {
  const reg = [...(d.registro || [])].reverse();
  return reg.length ? `<ul class="registro">${reg.map((r) => `<li class="${r.tipo === "dice" ? "dice" : ""} ${r.ayudante ? "sub" : ""}"><span class="h">${hora(r.ts)}</span><span>${esc(r.texto)}</span></li>`).join("")}</ul>`
    : `<p class="muted">Todavía no ha hecho nada.</p>`;
}

const PPS = 3.7;
function medidor(texto, tope) {
  const palabras = (texto.trim().match(/\S+/g) || []).length;
  const s = palabras / PPS + 0.35;
  const cls = s > tope + 4 ? "err" : s > tope ? "warn" : "ok";
  const nota = s > tope + 4 ? `Sobran ≈ ${Math.ceil((s - tope) * PPS)} palabras` : s > tope ? "Se acelerará un poco" : "Cabe en 60 s";
  return `<span><b>${palabras}</b> palabras</span><span>≈ <b>${dec(s)} s</b> de vídeo</span><span class="${cls}">${nota}</span>`;
}
function htmlGuion(d) {
  const tope = d.encargo?.duracion_max || 59.5, vi = d.voz_info || {};
  const voces = S.ini.voces?.[d.idioma] || [];
  const ocupado = d.estado === "voz";
  const audio = d.archivos.voz ? `<audio class="audio" id="audioVoz" controls preload="none" src="${esc(d.archivos.voz)}?v=${encodeURIComponent(vi.duracion || "")}"></audio>` : "";
  if (!d.editable) return `<div class="guion-panel">${audio}<div class="desc guion-caja">${esc(d.guion)}</div></div>`;
  return `<div class="guion-panel guion-ed">${audio}
    <textarea class="entrada guion-caja" id="guionTxt" aria-label="Guion" ${ocupado ? "disabled" : ""}>${esc(d.guion)}</textarea>
    <div class="guion-pie"><div class="medidor" id="medidor">${medidor(d.guion, tope)}</div>
      <div class="vbotones">
        <select class="entrada" id="vozSel" ${ocupado ? "disabled" : ""}><option value="">Voz: ${esc(nombreVoz(vi.voz || voces[0]) || "automática")}</option>${voces.filter((v) => v !== vi.voz).map((v) => `<option value="${esc(v)}">Cambiar a ${esc(nombreVoz(v))}</option>`).join("")}</select>
        <button class="btn prim" id="grabar" ${ocupado ? "disabled" : ""} title="≈ ${usd((d.guion || "").length * (S.costes?.cartesia?.precio || 5) / Math.max(1, S.costes?.cartesia?.creditos || 100000), 3)} por toma">${ocupado ? `<span class="giro"></span>Grabando…` : `${ico("mic")}Guardar y regrabar voz`}</button>
      </div></div></div>`;
}
function enchufaGuion(d) {
  const t = $("#guionTxt"); if (!t) return;
  const tope = d.encargo?.duracion_max || 59.5;
  t.oninput = () => { S.guionSucio = t.value.trim() !== d.guion.trim(); $("#medidor").innerHTML = medidor(t.value, tope); };
  $("#grabar").onclick = async () => {
    const b = $("#grabar");
    b.disabled = true; b.innerHTML = `<span class="giro"></span>Grabando…`;
    try {
      await api(`/api/videos/${d.nombre}/guion`, { texto: t.value, voz: $("#vozSel").value || null });
      S.guionSucio = false;
      tostada("Grabando la voz", "run");
      setTimeout(() => cargaDetalle(false), 1500);
    } catch (e) { tostada(e.message, "err"); b.disabled = false; b.innerHTML = `${ico("mic")}Guardar y regrabar voz`; }
  };
}
function actualizaGuion(d) {
  const a = $("#audioVoz"), vi = d.voz_info || {};
  const nueva = `${d.archivos.voz}?v=${encodeURIComponent(vi.duracion || "")}`;
  if (a && !a.src.endsWith(nueva) && a.paused) a.src = nueva;
}
// Feedback: se cuenta qué cambiar y el vídeo se rehace con eso, aprovechando todo lo que ya está hecho
function pintaFeedback(el, d) {
  const fb = d.feedback || {}, hist = [...(fb.historial || [])].reverse();
  const firma = [fb.activo ? 1 : 0, hist.length, hist[0]?.estado || "", d.estado].join("|");
  if (el.dataset.firma === firma) return;
  el.dataset.firma = firma;
  const txt = { hecho: "aplicado", fallo: "no se pudo aplicar", aplicando: "en ello" };
  el.innerHTML = `<div class="fb-panel">
    ${fb.activo ? `<div class="fb-activo"><span class="giro"></span><div><b>Aplicando tu cambio</b><p>«${esc(recorta(fb.texto || "", 500))}»</p></div></div>`
      : `<textarea class="entrada fb-txt" id="fbTxt" maxlength="1500" aria-label="Qué cambiarías" placeholder="¿Qué cambiarías? Por ejemplo: «en el segundo plano no se ve la tele: acércala», «baja la música del final» o «cambia la última frase por…»"></textarea>
        <div class="fb-pie"><span class="faint">Se aprovecha todo lo que ya está hecho: solo se rehace lo que toca tu cambio.</span>
          <button class="btn prim" id="fbEnviar">${ico("chispa")}Aplicar cambio</button></div>`}
    ${hist.length ? `<div class="fb-hist"><b>Cambios pedidos</b><ul>${hist.map((h) => `<li class="${esc(h.estado || "")}"><span class="h">${cuando(h.ts)}</span><span>${esc(h.texto)}</span><small>${txt[h.estado] || ""}</small></li>`).join("")}</ul></div>` : ""}
  </div>`;
  const b = $("#fbEnviar", el);
  if (b) b.onclick = async () => {
    const t = $("#fbTxt", el).value.trim();
    if (t.length < 8) return tostada("Cuenta un poco más qué quieres cambiar", "warn");
    b.disabled = true; b.innerHTML = `<span class="giro"></span>Enviando…`;
    try { await api(`/api/videos/${d.nombre}/feedback`, { texto: t }); tostada("Aplicando tu cambio", "run"); await refresca(); cargaDetalle(false); }
    catch (e) { tostada(e.message, "err"); b.disabled = false; b.innerHTML = `${ico("chispa")}Aplicar cambio`; }
  };
}
function lupa(src) {
  const l = document.createElement("div");
  l.className = "lupa"; l.innerHTML = `<img src="${esc(src)}" alt="">`;
  l.onclick = () => l.remove();
  document.body.append(l);
}
async function copia(texto, b) {
  try { await navigator.clipboard.writeText(texto); const a = b.innerHTML; b.innerHTML = `${ico("check")}Copiado`; setTimeout(() => (b.innerHTML = a), 1600); }
  catch { tostada("No se pudo copiar (el navegador lo bloquea)", "err"); }
}
function md(t) {
  const lineas = esc(t || "").split(/\r?\n/);
  let html = "", lista = null, tabla = [];
  const inl = (s) => s.replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|[\s(])\*([^*\s][^*]*?)\*/g, "$1<i>$2</i>").replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  const cierra = () => {
    if (lista) { html += `</${lista}>`; lista = null; }
    if (tabla.length) {
      html += "<table>" + tabla.filter((r) => !/^\|?\s*:?-{2,}/.test(r)).map((r, i) => "<tr>" + r.replace(/^\||\|$/g, "").split("|").map((c) => (i === 0 ? `<th>${inl(c.trim())}</th>` : `<td>${inl(c.trim())}</td>`)).join("") + "</tr>").join("") + "</table>";
      tabla = [];
    }
  };
  for (const l of lineas) {
    let m;
    if (/^\s*\|/.test(l)) { if (lista) { html += `</${lista}>`; lista = null; } tabla.push(l.trim()); continue; }
    if (tabla.length) cierra();
    if ((m = l.match(/^(#{1,4})\s+(.*)/))) { cierra(); const n = Math.min(3, m[1].length); html += `<h${n}>${inl(m[2])}</h${n}>`; }
    else if ((m = l.match(/^\s*[-*]\s+(.*)/))) { if (lista !== "ul") { cierra(); html += "<ul>"; lista = "ul"; } html += `<li>${inl(m[1])}</li>`; }
    else if ((m = l.match(/^\s*\d+[.)]\s+(.*)/))) { if (lista !== "ol") { cierra(); html += "<ol>"; lista = "ol"; } html += `<li>${inl(m[1])}</li>`; }
    else if (/^\s+\S/.test(l) && lista) html = html.replace(/<\/li>$/, " " + inl(l.trim()) + "</li>");
    else if (!l.trim()) cierra();
    else { cierra(); html += `<p>${inl(l)}</p>`; }
  }
  cierra();
  return html;
}

/* ------------------------------------------------------------------ gasto */
function vistaGasto(soloRefresco) {
  if (soloRefresco && !$("#gastoTotales")) return;
  const c = S.costes; if (!c) return;
  $("#vista").className = "app ancho gasto";
  const t = c.totales.mes, tt = t.total || 0, p = (v) => (tt ? (100 * v) / tt : 0), e = soloRefresco ? "" : "entra";
  $("#vista").innerHTML = `<section>
    <h1 class="grande">Gasto</h1>
    <div class="gasto-tarjetas" id="gastoTotales">
      <div class="tarjeta pad total luz ${e}" style="--i:0"><div class="titulo-sec"><h3>${ico("moneda")}Últimos 30 días</h3></div>
        <b class="num" ${num("g30", tt)}>${usd(tt)}</b>
        <div class="reparto"><i style="width:${p(t.codex)}%;background:var(--amber)"></i><i style="width:${p(t.vast)}%;background:var(--blue)"></i><i style="width:${p(t.voz)}%;background:var(--violet)"></i></div>
        <div class="leyenda"><span><i style="background:var(--amber)"></i>Gemini ${usd(t.codex || null)}</span><span><i style="background:var(--blue)"></i>Vast ${usd(t.vast)}</span><span><i style="background:var(--violet)"></i>Voz ${usd(t.voz)}</span></div>
        <p class="faint" style="font-size:12.5px;margin:10px 0 0">${t.videos} ${t.videos === 1 ? "vídeo" : "vídeos"} · ${t.terminados} terminados${t.videos ? ` · ${usd(tt / t.videos)} de media` : ""}</p></div>
      <div class="tarjeta pad cuenta luz ${e}" style="--i:1">${htmlCodex(false, true)}</div>
      <div class="tarjeta pad luz ${e}" style="--i:2">${htmlVastGrande()}</div>
      <div class="tarjeta pad luz ${e}" style="--i:3">${htmlCartesiaGrande()}</div>
    </div>
    <div class="tarjeta pad gasto-tabla ${e}" style="--i:4"><div class="titulo-sec"><h2>Cada vídeo</h2></div><div class="envoltura-tabla" id="tablaGasto"></div></div>
  </section>`;
  animaNumeros($("#vista"));
  $("#vista").onclick = (e) => { const b = e.target.closest("[data-acc]"); if (b?.dataset.acc === "conectar") abreBienvenida(1); if (b?.dataset.acc === "refrescar") refrescaCostes(b); };
  $("#vista").onchange = async (e) => {
    if (!e.target.matches("[data-plan-car]")) return;
    try { const r = await api("/api/ajustes", { cambios: { cartesia: { plan: e.target.value } } }); S.ini.ajustes = r.ajustes; tostada("Plan de Cartesia cambiado", "idle"); await refresca(); }
    catch (er) { tostada(er.message, "err"); }
  };
  pintaTablaGasto();
}
function htmlVastGrande() {
  const v = S.costes.vast || {};
  return `<div class="titulo-sec"><h3>${ico("gpu")}Vast.ai · el render</h3><a class="btn peq" href="https://cloud.vast.ai/billing/" target="_blank" rel="noopener">Recargar ${ico("externo")}</a></div>
    <div class="cifras"><div class="cifra"><span>Saldo</span><b class="num ${v.aviso ? "err" : ""}">${v.saldo != null ? usd(v.saldo) : "—"}</b></div>
    <div class="cifra"><span>Da para</span><b class="num">${v.saldo != null ? "≈ " + entero(v.saldo / 0.15) : "—"}</b><span>vídeos</span></div></div>
    ${(v.maquinas || []).length ? `<p class="ok" style="font-size:13px;margin:12px 0 0">${ico("gpu")} Ahora mismo: ${v.maquinas.map((m) => esc(m.video)).join(", ")}</p>` : ""}
    ${v.ok === false ? `<p class="faint" style="font-size:12.5px;margin:12px 0 0">${esc(v.error || "")}</p>` : ""}
    <p class="faint" style="font-size:12.5px;margin:12px 0 0">${v.real ? "Según sus facturas." : "Estimado."}</p>`;
}
function carrilCartesia(c) {
  const fab = Math.min(100, c.pct_fabrica || 0), tot = Math.min(100, c.pct || 0);
  return `<i class="fab" style="width:${fab}%"></i><i class="otr" style="width:${Math.max(0, tot - fab)}%"></i>`;
}
function htmlCartesiaGrande() {
  const c = S.costes.cartesia || {};
  const total = c.total_cuenta != null;
  const planes = S.ini.planes_cartesia || {};
  return `<div class="titulo-sec"><h3>${ico("mic")}Cartesia · la voz</h3><select class="entrada mini" data-plan-car title="Tu plan de Cartesia">${Object.entries(planes)
      .map(([k, p]) => `<option value="${k}" ${c.plan === k ? "selected" : ""}>${esc(p.nombre)} · ${usd(p.precio, 0)}/mes</option>`).join("")}</select></div>
    ${c.creditos ? `<div class="barra-uso" style="margin-top:0"><div class="cab"><b>${entero(c.creditos)} créditos al mes</b><span class="num">${pct(c.pct, 1)}</span></div>
      <div class="carril">${carrilCartesia(c)}</div><div class="pie"><span>${entero(c.usados)} de tus vídeos${total ? ` · ${entero(c.otros)} de otros usos` : ""}</span><span>Últimos 30 días</span></div></div>
      <div class="leyenda"><span><i style="background:var(--grad)"></i>Fábrica</span>${total ? `<span><i style="background:rgba(62,166,255,.7)"></i>Otros usos</span>` : ""}</div>
      <p class="faint" style="font-size:12.5px;margin:12px 0 0">Quedan ≈ ${entero(c.videos_restantes)} voces.
      ${total ? "" : c.admin_error ? `<span class="warn">${esc(c.admin_error)}</span>` : ""}</p>`
      : `<p class="muted">Pon tu plan en <a href="#/ajustes">Ajustes</a>.</p>`}`;
}
function pintaTablaGasto() {
  const el = $("#tablaGasto"); if (!el) return;
  const desde = Date.now() / 1000 - 30 * 86400;
  const vs = [...S.videos].filter((v) => v.coste && (v.actividad || v.creado || 0) >= desde).sort((a, b) => (b.actividad || 0) - (a.actividad || 0));
  el.innerHTML = vs.length ? `<table class="tabla gasto"><thead><tr><th>Vídeo</th><th class="c-x">Estado</th><th class="der c-x">Gemini</th><th class="der c-x">Vast</th><th class="der c-x">Voz</th><th class="der">Total</th><th class="der c-x">Trabajo</th></tr></thead>
    <tbody>${vs.map((v) => `<tr data-n="${esc(v.nombre)}" style="cursor:pointer"><td class="c-video"><b>${esc(v.titulo)}</b><span class="faint" style="font-size:12px">${esc(v.modelo_txt)} · ${esc(v.idioma_txt)} · ${hace(v.creado)}</span></td>
      <td class="c-x">${pildora(v)}</td><td class="der num c-x">${usd(v.coste.codex_medido ? v.coste.codex : null)}<br><span class="faint" style="font-size:11.5px">${Object.entries(v.coste.puntos || {}).map(([k, p]) => `${pct(p, 1)} ${k === "fable" ? "Fable" : "sem."}`).join(" + ")}</span></td>
      <td class="der num c-x">${usd(v.coste.vast, 3)}</td><td class="der num c-x">${usd(v.coste.voz, 3)}</td><td class="der num"><b>${usd(v.coste.total)}</b></td><td class="der num c-x">${dur(v.minutos)}</td></tr>`).join("")}</tbody></table>`
    : `<p class="muted">Nada en los últimos 30 días.</p>`;
  el.onclick = (e) => { const r = e.target.closest("[data-n]"); if (r) location.hash = "#/v/" + r.dataset.n; };
}

/* ------------------------------------------------------------------ ajustes */
function vistaAjustes() {
  const a = S.ini.ajustes, I = S.ini, cl = I.codex || {};
  $("#vista").className = "app ancho ajustes";
  const opt = (obj, sel) => Object.entries(obj).map(([k, v]) => `<option value="${k}" ${k === sel ? "selected" : ""}>${esc(v.nombre || v)}</option>`).join("");
  $("#vista").innerHTML = `<section>
    <h1 class="grande" style="margin-bottom:22px">Ajustes</h1>
    <div class="tarjeta pad bloque entra" style="--i:0"><div class="titulo-sec"><h2>Cuentas</h2></div>
      <div class="clave-fila" title="El director de los vídeos"><span class="ico ${cl.conectada ? "si" : ""}">${ico("chispa")}</span>
        <div class="que"><div class="nombre"><b>Gemini</b>${cl.conectada && cl.plan?.nombre ? `<span class="chip peq">${esc(cl.plan.nombre)}</span>` : ""}</div>
          <div class="situ ${cl.conectada ? "ok" : "muted"}">${cl.conectada ? `${ico("check")}<span>${esc(cl.correo || cl.nombre)}</span>` : "<span>Sin conectar</span>"}</div></div>
        <button class="btn peq" id="cambiaCodex">Ver estado</button></div>
      ${Object.entries(I.claves).map(([k, c]) => `<div class="clave-fila" title="${esc(c.para)}"><span class="ico ${c.puesta ? "si" : ""}">${ico(k.includes("VAST") ? "gpu" : k.includes("CARTESIA") ? "mic" : "musica")}</span>
        <div class="que"><div class="nombre"><b>${esc(c.nombre.replace(" (admin)", " admin"))}</b>${c.obligatoria ? "" : `<span class="chip peq">Opcional</span>`}</div>
          <div class="situ ${c.puesta ? "ok" : "muted"}">${c.puesta ? `${ico("check")}<span>Puesta${finalClave(c.final)}</span>` : `<span>${k === "CARTESIA_ADMIN_KEY" ? "El uso de toda la cuenta" : "Sin poner"}</span>`}</div></div>
        <button class="btn peq" data-cambiar="${k}">${c.puesta ? "Cambiar" : "Poner"}</button>
        <div class="form oculto" id="f-${k}"><input class="entrada" type="password" id="in-${k}" autocomplete="off" spellcheck="false" placeholder="Pega aquí la clave"><button class="btn" data-guardar="${k}">Guardar</button></div>
        <div class="pista" id="msg-${k}" style="grid-column:2/4"></div></div>`).join("")}
      <div class="clave-fila" title="La biblioteca de sonido de la fábrica: de ahí elige Gemini la música y los efectos"><span class="ico ${I.sonidos ? "si" : ""}">${ico("musica")}</span>
        <div class="que"><div class="nombre"><b>Música y efectos</b><span class="chip peq">Incluida</span></div>
          <div class="situ ${I.sonidos ? "ok" : "err"}">${I.sonidos ? `${ico("check")}<span>${esc(I.sonidos)}</span>` : "<span>Falta la biblioteca: <code>fabrica actualizar</code></span>"}</div></div></div>
    </div>
    <div class="tarjeta pad bloque entra" style="--i:1"><div class="titulo-sec"><h2>Producción</h2></div>
      ${htmlALaVez()}
      <div class="ajuste"><div class="txt"><b>Seguir solo cuando vuelva el cupo</b></div>
        <div class="ctl"><label class="interruptor"><input type="checkbox" data-aj="produccion.reanudar_solo" ${a.produccion.reanudar_solo ? "checked" : ""}><span></span></label></div></div>
      <div class="ajuste"><div class="txt"><b>Modelo por defecto</b></div><div class="ctl"><select class="entrada" data-aj="produccion.modelo" style="width:auto">${opt(I.modelos, a.produccion.modelo)}</select></div></div>
      <div class="ajuste"><div class="txt"><b>Idioma por defecto</b></div><div class="ctl"><select class="entrada" data-aj="produccion.idioma" style="width:auto">${opt(I.idiomas, a.produccion.idioma)}</select></div></div>
      <div class="ajuste"><div class="txt"><b>Saldo bajo en Vast.ai</b><span>Avisa por debajo de</span></div>
        <div class="ctl"><div class="con-unidad"><input class="entrada num" data-aj="vast.aviso_saldo" type="number" min="0" step="0.5" value="${a.vast.aviso_saldo}" aria-label="Saldo mínimo"><span>$</span></div></div></div>
    </div>
    <div class="tarjeta pad bloque entra" style="--i:2"><div class="titulo-sec"><h2>Instala la aplicación</h2></div><div id="movil"></div></div>
    <div class="tarjeta pad bloque entra" style="--i:3"><div class="titulo-sec"><h2>Seguridad</h2></div>
      <form id="fClave" class="rejilla-2" style="align-items:end"><div class="campo"><label>Contraseña actual</label><input class="entrada" type="password" id="cAct" autocomplete="current-password"></div>
        <div class="campo"><label>Nueva (8 o más)</label><input class="entrada" type="password" id="cNue" autocomplete="new-password"></div>
        <div style="display:flex;gap:10px;align-items:center"><button class="btn">Cambiar contraseña</button><span id="cMsg" class="muted" style="font-size:13px"></span></div></form>
      <div style="margin-top:16px"><button class="btn peligro" id="salir">${ico("salir")}Salir</button></div>
    </div>
    <div class="tarjeta pad entra" style="--i:4"><div class="titulo-sec" style="margin:0"><h2>${esc(MARCA)} ${esc(I.version)}</h2><button class="btn peq" id="verBienvenida">Ver bienvenida</button></div></div>
  </section>`;
  // tres columnas (cuentas · producción · la app y seguridad): todo a la vista en un monitor; en el móvil, una detrás de otra
  const sec = $("#vista > section"), tj = $$(":scope > .tarjeta", sec);
  if (tj.length === 5) {
    tj[4].classList.add("aj-version");
    const cont = document.createElement("div");
    cont.className = "aj-cols";
    [[tj[0], tj[4]], [tj[1]], [tj[2], tj[3]]].forEach((grupo) => { const col = document.createElement("div"); col.className = "aj-col"; grupo.forEach((x) => col.append(x)); cont.append(col); });
    sec.append(cont);
  }
  pintaMovil();
  enchufaAjustes();
}

// por qué aguanta los que aguanta la VPS, en una línea: «Tu VPS: 2 núcleos y 8 GB · uno por núcleo»
function textoMaquina(m) {
  if (!m) return "Tu VPS";
  const base = `Tu VPS: ${m.nucleos} ${m.nucleos === 1 ? "núcleo" : "núcleos"} y ${m.gb} GB`;
  const por = { nucleos: "uno por núcleo", fotos: "fotos en el procesador: uno cada dos núcleos", memoria: "lo que cabe en la memoria", tope: "8 como mucho" }[m.por];
  return `${base}${por ? ` · ${por}` : ""}`;
}

// Vídeos a la vez: arriba, los que salen de cada modelo; debajo, sus dos límites, lo que aguanta la VPS y lo que deja el
// cupo de Codex hasta su tope, cada número bajo su modelo. Sale el menor de los dos, y ese es el que se enciende.
function celdasALaVez(k, x) {
  // con el cupo casi gastado sale 0, pero uno se lanza igual (y espera si llega al tope): se enseña 1, como arriba
  const m = x.maquina, c = x.cupo == null ? null : Math.max(1, x.cupo), col = k.includes("fable") ? "fable" : "opus";
  const pon = (v, manda, que) => `<span class="lim-n num ${col} ${manda ? "manda" : ""}" data-lim="${que}-${k}">${v == null ? "—" : v}</span>`;
  return { vps: pon(m, c == null || m <= c, "vps"), cupo: pon(c, c != null && c <= m, "cupo") };
}
function htmlALaVez() {
  const I = S.ini, a = I.ajustes, mods = Object.entries(I.a_la_vez || {});
  const celdas = mods.map(([k, x]) => celdasALaVez(k, x));
  return `<div class="a-la-vez-bloque" id="aLaVez">
      <div class="fila cab"><b>Vídeos a la vez</b>${mods.map(([k, x]) => `<span class="chip ${k.includes("fable") ? "fable" : "opus"}" data-lim="n-${k}">${esc(I.modelos[k]?.nombre || k)} · <b class="num">${x.n}</b></span>`).join("")}</div>
      <div class="fila lim" title="Lo que aguanta tu VPS"><span class="que">${textoMaquina(I.maquina)}</span>${celdas.map((c) => c.vps).join("")}</div>
      <div class="fila lim" title="Lo que deja tu cupo de Gemini hasta el tope"><span class="que"><b>Tope de uso de Gemini: <span class="sin-corte"><span id="vTope">${a.produccion.tope_cupo}</span> %</span></b>
        <input type="range" min="40" max="100" step="1" data-aj="produccion.tope_cupo" value="${a.produccion.tope_cupo}" aria-label="Tope de uso de Gemini"></span>${celdas.map((c) => c.cupo).join("")}</div>
    </div>`;
}
// al mover el tope cambia lo que deja el cupo: se rehacen los números sin volver a pintar el deslizador (no pierde el foco)
function numerosALaVez() {
  const el = $("#aLaVez"); if (!el) return;
  for (const [k, x] of Object.entries(S.ini.a_la_vez || {})) {
    const n = $(`[data-lim="n-${k}"] b`, el); if (n) n.textContent = x.n;
    const c = celdasALaVez(k, x);
    for (const que of ["vps", "cupo"]) {
      const viejo = $(`[data-lim="${que}-${k}"]`, el);
      if (viejo) viejo.outerHTML = c[que];
    }
  }
}

/* ------------------------------------------------------------------ la app instalable y los avisos al dispositivo */
// El panel se puede instalar como una app (Android, iPhone, ordenador) y avisar aunque esté cerrado: el navegador se da de
// alta en el servidor y un servicio en segundo plano (sw.js) enseña la notificación cuando el servidor le da un toque.
const EMPUJE_OK = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && window.isSecureContext;
if ("serviceWorker" in navigator && window.isSecureContext) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
  // al tocar una notificación con el panel ya abierto, el servicio dice adónde ir
  navigator.serviceWorker.addEventListener("message", (e) => { if (e.data?.ir) location.hash = e.data.ir; });
}
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); S.instalar = e; pintaMovil(); });
window.addEventListener("appinstalled", () => { S.instalar = null; S.instalada = true; pintaMovil(); tostada("App instalada", "done"); });
const aBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
const aTexto64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function estadoMovil() {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return { ios, instalada: !!S.instalada || matchMedia("(display-mode: standalone)").matches || navigator.standalone === true,
    seguro: window.isSecureContext, permiso: "Notification" in window ? Notification.permission : "no" };
}
// la suscripción de este navegador al servicio de avisos (la crea si se le pide y no la hay)
async function suscripcion(crea) {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  const clave = S.ini.empuje;
  // una hecha con otra clave (otro panel que estuvo en esta misma dirección) ya no sirve: se rehace
  if (sub && sub.options?.applicationServerKey && aTexto64(sub.options.applicationServerKey) !== clave) { await sub.unsubscribe(); sub = null; }
  if (!sub && crea) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: aBytes(clave) });
  return sub;
}
// si este dispositivo tiene los avisos encendidos, se le recuerda al servidor (cada vez que se entra)
async function sincronizaEmpuje() {
  S.empuje = false;
  if (EMPUJE_OK && S.ini?.empuje && Notification.permission === "granted" && localStorage.getItem("nocturno-avisos") === "1") {
    try {
      const sub = await suscripcion(true);
      if (sub) { await api("/api/empuje/alta", { endpoint: sub.endpoint, aparato: navigator.userAgent }); S.empuje = true; }
    } catch { /* sin servicio de avisos (navegador sin él, sin red): quedan los avisos con el panel abierto */ }
  }
  pintaMovil();
}
async function cambiaAvisos(t) {
  const m = estadoMovil();
  if (!t.checked) {
    localStorage.setItem("nocturno-avisos", "0");
    try { const sub = EMPUJE_OK && (await suscripcion(false)); if (sub) { await api("/api/empuje/baja", { endpoint: sub.endpoint }); await sub.unsubscribe(); } } catch { /* ya no estaba */ }
    S.empuje = false; pintaMovil();
    return tostada("Avisos apagados", "idle");
  }
  if (!("Notification" in window)) {
    t.checked = false;
    return tostada(m.ios && !m.instalada ? "En iPhone, instala primero la app y enciéndelos desde ella" : "Este navegador no puede avisar", "warn");
  }
  const p = await Notification.requestPermission();
  if (p !== "granted") { t.checked = false; pintaMovil(); return tostada("El navegador no ha dado permiso para avisar", "warn"); }
  localStorage.setItem("nocturno-avisos", "1");
  await sincronizaEmpuje();
  tostada(S.empuje ? "Te avisaré aunque el panel esté cerrado" : "Te avisaré mientras tengas el panel abierto", "done");
}
function pintaMovil() {
  const el = $("#movil"); if (!el) return;
  const m = estadoMovil();
  let inst, boton = "", ok = false;
  const otro = ` · <button type="button" class="enlace" id="comoInstalar">en otro dispositivo</button>`;
  if (m.instalada) { inst = `${ico("check")}<span>Instalada aquí${otro}</span>`; ok = true; }
  else if (!m.seguro) inst = "<span>Solo se puede instalar si el panel va por HTTPS</span>";
  else if (S.instalar) { inst = `<span>Con su icono, como una app más${otro}</span>`; boton = `<button class="btn prim peq" id="instalaApp">${ico("descargar")}Instalar</button>`; }
  else { inst = `<span>${m.ios ? "En Safari: Compartir y «Añadir a pantalla de inicio»" : "En Android, iPhone y ordenador"}</span>`; boton = `<button class="btn peq" id="comoInstalar">Cómo</button>`; }
  const encendidos = S.empuje || (!EMPUJE_OK && m.permiso === "granted" && localStorage.getItem("nocturno-avisos") === "1");
  const av = m.permiso === "denied" ? "Bloqueados: permítelos en los ajustes del navegador"
    : m.ios && !m.instalada ? "En iPhone, instala primero la app y enciéndelos desde ella"
    : m.permiso === "no" ? "Este navegador no puede avisar"
    : S.empuje ? "Encendidos aquí, aunque el panel esté cerrado"
    : encendidos ? "Encendidos mientras tengas el panel abierto" : "Cuando un vídeo acabe o te espere, aunque el panel esté cerrado";
  pon(el, `<div class="ajuste"><div class="txt"><b>Instalar la app</b><span class="situ-movil ${ok ? "ok" : ""}">${inst}</span></div><div class="ctl">${boton}</div></div>
    <div class="ajuste"><div class="txt"><b>Avisos en este dispositivo</b><span>${av}</span></div>
      <div class="ctl">${S.empuje ? `<button class="btn peq" id="pruebaAviso">Probar</button>` : ""}<label class="interruptor"><input type="checkbox" id="avisosNav" ${encendidos ? "checked" : ""}><span></span></label></div></div>`);
}
function comoInstalar() {
  const c = document.createElement("div");
  c.className = "bienvenida pregunta";
  const paso = (i, t, d) => `<li><span class="ico">${ico(i)}</span><div><b>${t}</b><span>${d}</span></div></li>`;
  c.innerHTML = `<div class="tarjeta pad como-instalar" role="dialog" aria-modal="true" aria-label="Cómo instalar la app"><h3>Instalar la app</h3>
    <p class="muted">Abre esta dirección en el dispositivo y sigue su paso. Después entra con tu contraseña y enciende los avisos en Ajustes.</p>
    <div class="direccion"><code>${esc(location.origin)}</code><button class="btn peq" data-copia>${ico("copiar")}Copiar</button></div>
    <ul>${paso("capas", "Android", "En Chrome: menú ⋮ y «Instalar aplicación» (o «Añadir a pantalla de inicio»).")}
      ${paso("capas", "iPhone y iPad", "En Safari: botón Compartir y «Añadir a pantalla de inicio». Los avisos se encienden desde la app ya instalada.")}
      ${paso("capas", "Ordenador", "En Chrome o Edge: el icono de instalar, a la derecha de la barra de direcciones.")}</ul>
    <div class="pie-como"><button class="btn prim" data-cierra>Entendido</button></div></div>`;
  document.body.append(c);
  c.onclick = (e) => {
    const b = e.target.closest("button");
    if (b?.dataset.copia !== undefined) return copia(location.origin, b);
    if (b?.dataset.cierra !== undefined || e.target === c) c.remove();
  };
  $("[data-cierra]", c).focus();
}
let _guardaAjustes = null;
function enchufaAjustes() {
  const v = $("#vista");
  v.oninput = (e) => {
    const t = e.target;
    if (t.dataset.aj === "produccion.tope_cupo") $("#vTope").textContent = t.value;
  };
  v.onchange = async (e) => {
    const t = e.target;
    if (t.id === "avisosNav") return cambiaAvisos(t);
    if (!t.dataset.aj) return;
    const [sec, clave] = t.dataset.aj.split(".");
    let val = t.type === "checkbox" ? t.checked : t.type === "number" || t.type === "range" ? (t.value === "" ? null : +t.value) : t.value;
    const cambios = { [sec]: { [clave]: val } };
    clearTimeout(_guardaAjustes);
    _guardaAjustes = setTimeout(async () => {
      try {
        const r = await api("/api/ajustes", { cambios });
        S.ini.ajustes = r.ajustes;
        if (r.a_la_vez) { S.ini.a_la_vez = r.a_la_vez; numerosALaVez(); }
        tostada("Guardado", "idle");
        if (sec === "codex" || sec === "cartesia") { await refresca(); vistaAjustes(); }
      } catch (er) { tostada(er.message, "err"); }
    }, 250);
  };
  v.onclick = async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.id === "cambiaCodex") return abreBienvenida(1, true);
    if (b.id === "comoInstalar") return comoInstalar();
    if (b.id === "instalaApp") {
      const pide = S.instalar; if (!pide) return;
      pide.prompt();
      const r = await pide.userChoice.catch(() => null);
      if (r?.outcome === "accepted") { S.instalar = null; S.instalada = true; }
      return pintaMovil();
    }
    if (b.id === "pruebaAviso") {
      try { const sub = await suscripcion(false); await api("/api/empuje/prueba", { endpoint: sub.endpoint }); tostada("Enviado: te llega en unos segundos", "done"); }
      catch (er) { tostada(esc(er.message || "No se pudo enviar"), "err"); }
      return;
    }
    if (b.id === "verBienvenida") return abreBienvenida(0);
    if (b.id === "salir") { await api("/api/salir", {}); return pintaEntrada(); }
    if (b.dataset.cambiar) { $("#f-" + b.dataset.cambiar).classList.toggle("oculto"); $("#in-" + b.dataset.cambiar).focus(); }
    if (b.dataset.guardar) await guardaClave(b.dataset.guardar, () => vistaAjustes());
  };
  $("#fClave").onsubmit = async (e) => {
    e.preventDefault();
    try { await api("/api/contrasena", { actual: $("#cAct").value, nueva: $("#cNue").value }); $("#cMsg").textContent = "Cambiada"; $("#cAct").value = $("#cNue").value = ""; }
    catch (er) { $("#cMsg").textContent = er.message; }
  };
}
async function guardaClave(nombre, despues) {
  const input = $("#in-" + nombre), msg = $("#msg-" + nombre);
  const valor = input.value.trim();
  if (!valor) { msg.innerHTML = `<span class="err">Pega la clave primero</span>`; return false; }
  msg.innerHTML = `<span class="giro" style="width:12px;height:12px"></span> Comprobando…`;
  try {
    const r = await api("/api/claves", { nombre, valor });
    S.ini.claves = r.claves; if (r.onboarding) S.ini.onboarding = r.onboarding;
    msg.innerHTML = `<span class="ok">${ico("check")} ${esc(r.mensaje || "Guardada")}</span>`;
    input.value = "";
    setTimeout(() => { despues?.(); refresca(); }, 900);
    return true;
  } catch (e) { msg.innerHTML = `<span class="err">${ico("alerta")} ${esc(e.message)}</span>`; return false; }
}

/* ------------------------------------------------------------------ bienvenida (primeros pasos) */
// la música y los efectos no piden nada: salen de la biblioteca de sonido que viene con la fábrica (herramientas/sonido.py)
const PASOS = ["inicio", "codex", "cartesia", "vast", "listo"];
function abreBienvenida(paso = 0, soloEse = false) { S.paso = paso; S.soloPaso = soloEse; S.dir = null; pintaBienvenida(); }
function cierraBienvenida() { $("#capaBienvenida").innerHTML = ""; }
function pintaBienvenida() {
  let cap = $("#capaBienvenida .asistente");
  if (!cap) {
    $("#capaBienvenida").innerHTML = `<div class="bienvenida" role="dialog" aria-modal="true" aria-label="Primeros pasos"><div class="tarjeta asistente">
      <div class="pasos">${PASOS.map(() => "<i></i>").join("")}</div>
      <div class="cont" id="pasoCont"></div><div class="pie" id="pasoPie"></div></div></div>`;
    cap = $("#capaBienvenida .asistente");
  }
  requestAnimationFrame(() => { continuo(cap); $$(".pasos i", cap).forEach((x, i) => x.classList.toggle("si", i <= S.paso)); });
  cap.classList.toggle("ancho", PASOS[S.paso] === "inicio");
  const c = $("#pasoCont");
  c.classList.remove("va", "vuelve"); void c.offsetWidth;
  if (S.dir) c.classList.add(S.dir);
  pintaPaso();
}
// cómo trabaja la fábrica: cada paso con las herramientas que usa
const FLUJO = [["chispa", "Idea", ["tu", "codex"]], ["pluma", "Guion", ["codex"]], ["mic", "Voz", ["cartesia"]],
  ["cubo", "Escenas 3D", ["codex", "threedotjs"]], ["musica", "Música", ["codex", "biblio"]], ["gpu", "Render", ["hyperframes", "vastai"]]];
function htmlDiagrama() {
  const nodo = (i, t, herr, k, extra = "") => `<li class="nodo ${extra}" style="--k:${k}"><span class="bola">${ico(i)}</span>
    <div class="txt"><b>${t}</b><span class="herr">${herr}</span></div></li>`;
  return `<div class="diagrama"><ol class="cadena">
      ${FLUJO.map(([i, t, ms], k) => nodo(i, t, ms.map((m) => marca(m)).join(""), k)).join("")}
      ${nodo("play", "Tu short", ["youtubeshorts", "tiktok", "instagram"].map((m) => marca(m, false)).join(""), FLUJO.length, "fin")}
    </ol>
    <div class="base">${marca("hostinger", false)}<span>Todo corre en tu servidor</span></div></div>`;
}
function pie(atras, siguiente, saltar) {
  $("#pasoPie").innerHTML = `${atras ? `<button class="btn fant atras" data-p="atras" aria-label="Atrás">${ico("atras")}<span>Atrás</span></button>` : `<button class="btn fant" data-p="cerrar">Ahora no</button>`}
    <div class="der">${saltar ? `<button class="btn fant" data-p="saltar">${esc(saltar)}</button>` : ""}${siguiente ? `<button class="btn prim" data-p="sig">${esc(siguiente)} ${ico("flecha")}</button>` : ""}</div>`;
  $("#pasoPie").onclick = async (e) => {
    const b = e.target.closest("[data-p]"); if (!b) return;
    const p = b.dataset.p;
    if (p === "cerrar") return cierraBienvenida();
    S.dir = p === "atras" ? "vuelve" : "va";
    if (p === "atras") S.paso--;
    else if (p === "sig" || p === "saltar") {
      if (S.soloPaso) return cierraBienvenida();
      if (PASOS[S.paso] === "listo") {
        await api("/api/ajustes", { cambios: { onboarding: { hecho: true } } }).catch(() => {});
        S.ini.ajustes.onboarding = { hecho: true }; S.ini.onboarding.hecho = true;
        cierraBienvenida(); location.hash = "#/";
        setTimeout(() => $("textarea[data-i='0']")?.focus(), 200);
        return;
      }
      S.paso++;
    }
    pintaBienvenida();
  };
}
const finalClave = (f) => { const cola = String(f || "").replace(/^[.…\s]+/, ""); return cola ? ` · …${esc(cola)}` : ""; };
function bloqueClave(nombre) {
  const k = S.ini.claves[nombre];
  return `<div class="campo bloque">${k.puesta ? `<div class="listo">${ico("check")}<span>Puesta${finalClave(k.final)}</span><button class="btn peq fant" data-cambiar="${nombre}" style="margin-left:auto">Cambiar</button></div>` : ""}
    <div class="${k.puesta ? "oculto" : ""}" id="f-${nombre}" style="display:flex;gap:8px"><input class="entrada" type="password" autocomplete="off" spellcheck="false" placeholder="Clave de ${esc(k.nombre)}" id="in-${nombre}"><button class="btn" data-guardar="${nombre}">Guardar</button></div>
    <div class="pista" id="msg-${nombre}"></div></div>`;
}
function enchufaClaves(el) {
  el.onclick = async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.cambiar) { $("#f-" + b.dataset.cambiar).classList.remove("oculto"); $("#in-" + b.dataset.cambiar).focus(); }
    if (b.dataset.guardar) { b.disabled = true; await guardaClave(b.dataset.guardar, pintaPaso); b.disabled = false; }
    if (b.dataset.cuenta) await usaCuenta(b.dataset.cuenta);
    if (b.id === "conectarCodex") await empiezaLogin(b);
  };
}
async function pintaPaso() {
  const el = $("#pasoCont"), p = PASOS[S.paso], I = S.ini;
  const n = (i) => `<div class="paso-num">Paso ${i} de 3</div>`;
  if (p === "inicio") {
    el.innerHTML = `<h2>Bienvenido a la ${esc(MARCA)}</h2><p class="lead">Tú pones la idea. La IA hace el short.</p>${htmlDiagrama()}`;
    pie(false, "Empezar");
  } else if (p === "codex") {
    const c = I.codex || {};
    const cuerpo = c.conectada
      ? `<div class="listo">${ico("check")}<span>Gemini conectado y listo para producir desde la app</span></div>`
      : `<p>Pega tu <b>Gemini API Key</b> (<a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Google AI Studio</a>) o inicia sesión con Google ejecutando <code>gemini</code> en PowerShell.</p>
         ${bloqueClave("GEMINI_API_KEY")}
         <button class="btn peq" id="conectarCodex" style="margin-top:8px">Comprobar sesión</button>`;
    el.innerHTML = `${n(1)}<h2>Gemini</h2>${cuerpo}`;
    enchufaClaves(el);
    pie(true, c.conectada ? "Siguiente" : null, "Luego");
  } else if (p === "cartesia") {
    const clave = I.onboarding.clave_voz;
    const opciones = clave ? [clave] : ["ELEVENLABS_API_KEY", "FISH_API_KEY", "CARTESIA_API_KEY"];
    el.innerHTML = `${n(2)}<h2>Voz</h2>${opciones.map((k) =>
      `<h3>${esc(I.claves[k].nombre)}</h3>${bloqueClave(k)}`).join("")}`;
    enchufaClaves(el);
    pie(true, I.onboarding.cartesia ? "Siguiente" : null, "Luego");
  } else if (p === "vast") {
    if (I.onboarding.render_local) {
      el.innerHTML = `${n(3)}<h2>Render local</h2><p>Los vídeos se renderizan en este equipo.</p>`;
      pie(true, "Siguiente");
      return;
    }
    const v = S.costes?.vast || {};
    el.innerHTML = `${n(3)}<h2>El render: Vast.ai</h2><p class="lead">GPU por minutos: ≈ 0,15 $ por vídeo.</p>
      <ol style="padding-left:18px;margin:0 0 16px;color:var(--muted)"><li><a href="https://cloud.vast.ai/" target="_blank" rel="noopener">vast.ai</a> → <b>Billing</b>: recarga 5 $.</li><li><b>Keys</b>: crea una clave y pégala aquí.</li></ol>
      ${bloqueClave("VAST_API_KEY")}
      ${v.saldo != null ? `<div class="cifras"><div class="cifra"><span>Tu saldo</span><b class="num">${usd(v.saldo)}</b></div><div class="cifra"><span>Da para</span><b class="num">≈ ${entero(v.saldo / 0.15)}</b><span>vídeos</span></div></div>` : ""}`;
    enchufaClaves(el);
    pie(true, I.onboarding.vast ? "Siguiente" : null, "Luego");
  } else {
    const f = faltan();
    el.innerHTML = `<div class="final"><div class="logo-grande">${logo()}</div><h2>${f.length ? "Casi listo" : "Todo listo"}</h2>
      <p class="lead">${f.length ? `Falta <b>${f.join(", ")}</b>.` : "Crea tu primer vídeo."}</p></div>`;
    if (!f.length) setTimeout(() => chispas($(".final .logo-grande"), 20), 250);
    pie(true, f.length ? "Entrar" : "Crear vídeo");
  }
}
async function usaCuenta(carpeta) {
  try {
    const r = await api("/api/codex/usar", { carpeta });
    S.ini.codex = r.codex; S.ini.onboarding = r.onboarding;
    tostada("Cuenta de Codex elegida", "done");
    setTimeout(async () => { await refresca(); if ($("#pasoCont")) pintaPaso(); }, 2500);
    pintaPaso();
  } catch (e) { tostada(e.message, "err"); }
}
async function empiezaLogin(b) {
  b.disabled = true;
  try {
    const r = await api("/api/codex/estado", {});
    S.ini.codex = r.codex;
    S.ini.onboarding = r.onboarding;
    await pintaPaso();
    tostada(r.codex.conectada ? "Sesión de Codex activa" : "Inicia sesión con codex login", r.codex.conectada ? "done" : "warn");
  } catch (e) {
    tostada(e.message, "err");
  } finally {
    b.disabled = false;
  }
}

