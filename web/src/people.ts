// Personas en el navegador: recibe `tracks` (≤30/s), aplica el espejo una sola vez, interpola a
// 60 fps y gestiona aparición/salida. Inspirado en cómo body_pointers.js (MoCat, MIT) suaviza,
// interpola y descarta saltos: si la posición salta de golpe, se recoloca sin pintar una raya.

import { hexToOklab, chroma, mirrorX, type Lab } from './color';

export interface TrackMsg {
  id: number;
  hex: string;
  center: [number, number];
  velocity: [number, number];
  body: [number, number, number, number];
  face: [number, number, number, number] | null;
}

export interface Person {
  id: number;
  hex: string;
  lab: Lab;
  C: number;
  x: number; y: number;        // pantalla, 0–1, y hacia abajo, ya en espejo
  vx: number; vy: number;      // pantallas por segundo, ya en espejo
  tx: number; ty: number;      // último objetivo recibido
  tRecv: number;
  radius: number;              // fracción de la altura de pantalla
  alpha: number;               // presencia 0–1
  present: boolean;
  lastSeen: number;
  jumped: boolean;             // en este fotograma se recolocó (no empujar el fluido)
  body: TrackMsg['body'];
  face: TrackMsg['face'];
}

const GRACE_S = 2.0;      // el navegador recuerda a la persona 2 s (igual que el HEX en visión)
const JUMP = 0.22;        // salto mayor que esto entre mensajes = recolocar
const FADE_IN_S = 0.45;
const FADE_OUT_S = 0.9;

/** Todas las marcas de tiempo `now` van en SEGUNDOS. */
export class People {
  map = new Map<number, Person>();
  mirror = true;
  lastMsg = 0;

  ingest(list: TrackMsg[], now: number) {
    this.lastMsg = now;
    const seen = new Set<number>();
    for (const m of list) {
      seen.add(m.id);
      const x = mirrorX(m.center[0], this.mirror), y = m.center[1];
      const vx = this.mirror ? -m.velocity[0] : m.velocity[0], vy = m.velocity[1];
      let p = this.map.get(m.id);
      const radius = Math.min(0.24, Math.max(0.09, m.body[3] * 0.32));
      if (!p || p.hex !== m.hex) {
        const lab = hexToOklab(m.hex);
        p = { id: m.id, hex: m.hex, lab, C: chroma(lab), x, y, vx, vy, tx: x, ty: y, tRecv: now, radius,
              alpha: p?.alpha ?? 0, present: true, lastSeen: now, jumped: true, body: m.body, face: m.face };
        this.map.set(m.id, p);
      } else {
        if (Math.hypot(x - p.tx, y - p.ty) > JUMP || !p.present && now - p.lastSeen > 0.5) {
          p.x = x; p.y = y; p.jumped = true;
        }
        p.tx = x; p.ty = y; p.vx = vx; p.vy = vy; p.tRecv = now;
        p.radius += (radius - p.radius) * 0.2;
        p.present = true; p.lastSeen = now; p.body = m.body; p.face = m.face;
      }
    }
    for (const p of this.map.values()) if (!seen.has(p.id)) p.present = false;
  }

  /** Avanza la interpolación. Devuelve las personas visibles (alpha > 0). */
  update(dt: number, now: number): Person[] {
    const out: Person[] = [];
    for (const p of this.map.values()) {
      if (!p.present && now - p.lastSeen > GRACE_S) { this.map.delete(p.id); continue; }
      if (p.present) {
        // pequeña extrapolación con la velocidad para compensar la cadencia de visión (≤ 80 ms)
        const ahead = Math.min(0.08, Math.max(0, now - p.tRecv));
        const gx = p.tx + p.vx * ahead, gy = p.ty + p.vy * ahead;
        const k = 1 - Math.exp(-dt / 0.05);
        p.x += (gx - p.x) * k; p.y += (gy - p.y) * k;
        p.alpha = Math.min(1, p.alpha + dt / FADE_IN_S);
      } else {
        p.alpha = Math.max(0, p.alpha - dt / FADE_OUT_S);
        p.vx *= Math.exp(-dt * 4); p.vy *= Math.exp(-dt * 4);
      }
      if (p.alpha > 0) out.push(p);
    }
    return out;
  }

  clearJumps() { for (const p of this.map.values()) p.jumped = false; }
  reset() { this.map.clear(); }
}
