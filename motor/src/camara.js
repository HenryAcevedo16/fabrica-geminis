// Cámara: claves con posición, hacia dónde mira, focal y balanceo; o encuadres automáticos sobre un sujeto.
// Los movimientos son ráfagas (lo más rápido al empezar, frena en 8-10 fotogramas), toda parada lleva su empuje lento,
// y los impactos sacuden. Todo es función pura del tiempo.
import * as THREE from './tres.js';
import { curva, limita, mezcla, rad, ruido1 } from './util.js';

/** Encuadres por nombre: alto visible (m) a la distancia del sujeto y a qué altura del sujeto se apunta (0 pies, 1 coronilla). */
export const PLANOS = {
  detalle: { alto: 0.7, apunta: 0.82 },
  primer: { alto: 1.3, apunta: 0.74 },
  medio: { alto: 2.1, apunta: 0.64 },
  americano: { alto: 2.9, apunta: 0.52 },
  entero: { alto: 3.8, apunta: 0.42 },
  conjunto: { alto: 5.6, apunta: 0.3 },
  general: { alto: 9, apunta: 0.24 },
  gran_general: { alto: 18, apunta: 0.18 },
};

/** Focal en mm (formato vertical, lado largo de 36 mm) a campo de visión vertical en grados. */
export const focalAGrados = (mm) => (2 * Math.atan(18 / mm) * 180) / Math.PI;

const _a = new THREE.Vector3(), _b = new THREE.Vector3();

/**
 * Convierte una clave de cámara en una pose { pos, mira, fov, balanceo }.
 * `sujeto(nombre, t)` devuelve { pos:[x,y,z], altura } de un actor, una pieza o una marca en el instante t.
 */
function poseDe(clave, t, sujeto, aspecto) {
  const fov = clave.fov ?? focalAGrados(clave.focal ?? 35);
  if (clave.pos && clave.mira) {
    const mira = typeof clave.mira === 'string' ? (() => { const s = sujeto(clave.mira, t); return [s.pos[0], s.pos[1] + s.altura * 0.75, s.pos[2]]; })() : clave.mira;
    return { pos: clave.pos.slice(), mira: mira.slice(), fov, balanceo: clave.balanceo || 0 };
  }
  // encuadre automático
  const nombres = Array.isArray(clave.a) && typeof clave.a[0] === 'string' ? clave.a : [clave.a];
  const suj = nombres.map((n) => (Array.isArray(n) ? { pos: n, altura: 0 } : sujeto(n, t)));
  const pl = PLANOS[clave.plano || 'medio'];
  if (!pl) throw new Error(`plano de cámara desconocido: «${clave.plano}». Los que hay: ${Object.keys(PLANOS).join(', ')}`);
  let cx = 0, cy = 0, cz = 0, altura = 0;
  for (const s of suj) { cx += s.pos[0]; cy += s.pos[1]; cz += s.pos[2]; altura = Math.max(altura, s.altura); }
  cx /= suj.length; cy /= suj.length; cz /= suj.length;
  let alto = clave.alto ?? pl.alto * (altura ? altura / 1.7 : 1);
  if (suj.length === 1 && suj[0].ancho && clave.alto === undefined) alto = Math.max(alto, (suj[0].ancho * 1.15) / aspecto);   // una pieza ancha entra entera
  if (suj.length > 1) { // que quepan todos a lo ancho
    let ancho = 0; for (const s of suj) ancho = Math.max(ancho, Math.hypot(s.pos[0] - cx, s.pos[2] - cz) * 2);
    alto = Math.max(alto, (ancho + 1.1) / aspecto);
  }
  const apunta = clave.apunta ?? pl.apunta;
  const d = (alto / 2) / Math.tan(rad(fov) / 2);
  const lado = rad(clave.lado || 0), alz = rad(clave.altura ?? 4);
  const desp = clave.desplaza || [0, 0];
  const mira = [cx, cy + (altura || 1.7) * apunta, cz];
  if (suj.length === 1 && suj[0].rotZ) { // un actor caído: se apunta a donde ha quedado la cabeza
    const h = (altura || 1.7) * apunta, rz = suj[0].rotZ;
    mira[0] = cx - Math.sin(rz) * h * Math.cos(lado); mira[2] = cz + Math.sin(rz) * h * Math.sin(lado); mira[1] = cy + Math.max(0.25, Math.cos(rz) * h);
  }
  const dir = [Math.sin(lado) * Math.cos(alz), Math.sin(alz), Math.cos(lado) * Math.cos(alz)];
  // desplazar el sujeto en el cuadro: mover la mira en el plano de la imagen
  const dx = -desp[0] * alto * aspecto, dy = -desp[1] * alto;
  const derecha = [Math.cos(lado), 0, -Math.sin(lado)];
  mira[0] += derecha[0] * dx; mira[2] += derecha[2] * dx; mira[1] += dy;
  const pos = [mira[0] + dir[0] * d, mira[1] + dir[1] * d, mira[2] + dir[2] * d];
  if (pos[1] < 0.12) pos[1] = 0.12;
  return { pos, mira, fov, balanceo: clave.balanceo || 0 };
}

function empuja(p, clave, dt) {
  const e = clave.empuje ?? 0.045;
  if (!e || dt <= 0) return p;
  const k = Math.exp(-e * dt);
  return { ...p, pos: [p.mira[0] + (p.pos[0] - p.mira[0]) * k, p.mira[1] + (p.pos[1] - p.mira[1]) * k, p.mira[2] + (p.pos[2] - p.mira[2]) * k] };
}

/**
 * Prepara la cámara de un plano. `claves`: una clave o una lista; cada una con `t` (cuándo EMPIEZA a moverse hacia
 * ella; la primera es la pose inicial), `dur` (lo que tarda en llegar; 0,3 s) y `mov` ('rafaga' | 'suave' | 'lineal' | 'corte').
 */
export function prepararCamara(claves, T, t0) {
  const lista = (Array.isArray(claves) ? claves : [claves || { a: [0, 1, 0], plano: 'general' }]).map((c, i) => ({ ...c, t: i === 0 ? t0 : T(c.t ?? t0) }));
  lista.sort((a, b) => a.t - b.t);
  return lista;
}

/** Evalúa la cámara en t. Devuelve { pos, mira, fov, balanceo }. */
export function evaluarCamara(claves, t, sujeto, aspecto) {
  let i = 0;
  while (i + 1 < claves.length && claves[i + 1].t <= t) i++;
  const c = claves[i];
  const tRef = c.sigue ? t : c.t;
  let p = empuja(poseDe(c, tRef, sujeto, aspecto), c, t - c.t);
  p.i = i; p.e = 1;
  if (i > 0) {
    const dur = c.mov === 'corte' ? 0 : c.dur ?? 0.3;
    const k = dur > 0 ? limita((t - c.t) / dur) : 1;
    if (k < 1) {
      const a = claves[i - 1];
      const q = empuja(poseDe(a, a.sigue ? c.t : a.t, sujeto, aspecto), a, c.t - a.t);
      const e = curva(c.mov || 'rafaga', k);
      p = {
        pos: [mezcla(q.pos[0], p.pos[0], e), mezcla(q.pos[1], p.pos[1], e), mezcla(q.pos[2], p.pos[2], e)],
        mira: [mezcla(q.mira[0], p.mira[0], e), mezcla(q.mira[1], p.mira[1], e), mezcla(q.mira[2], p.mira[2], e)],
        fov: mezcla(q.fov, p.fov, e), balanceo: mezcla(q.balanceo, p.balanceo, e), i, e,
      };
    }
  }
  return p;
}

/** Aplica una pose a una PerspectiveCamera, con las sacudidas activas: [{ t, fuerza }]. */
export function aplicarCamara(camara, p, t, sacudidas, fps) {
  let sx = 0, sy = 0, sr = 0;
  for (const s of sacudidas || []) {
    const f = Math.floor((t - s.t) * fps + 1e-6);
    if (f < 0 || f >= 8) continue;
    const amp = (s.fuerza ?? 1) * (1 - f / 8), signo = f % 2 ? -1 : 1;
    sx += signo * amp * 0.05 * (0.6 + ruido1(f, 3)); sy += -signo * amp * 0.07 * (0.6 + ruido1(f, 9)); sr += signo * amp * 0.5;
  }
  camara.fov = p.fov; camara.updateProjectionMatrix();
  camara.position.set(p.pos[0], p.pos[1], p.pos[2]);
  camara.up.set(0, 1, 0);
  camara.lookAt(_a.set(p.mira[0], p.mira[1], p.mira[2]));
  if (sx || sy) { camara.translateX(sx * (camara.position.distanceTo(_a) / 4)); camara.translateY(sy * (camara.position.distanceTo(_a) / 4)); }
  const bal = rad(p.balanceo + sr);
  if (bal) camara.rotateZ(bal);
  camara.updateMatrixWorld(true);
  return _b.copy(_a);
}
