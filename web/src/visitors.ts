import type { TrackMsg } from './people';

export type Box = [number, number, number, number];
type Sample = TrackMsg & { seen: number };

// Correspondencia corta por posición y velocidad. No hay reconocimiento de identidad.
export class Visitors {
  private last: Sample[] = [];
  private next = 0;
  constructor(private colors: string[]) {}

  update(boxes: Box[], now: number): TrackMsg[] {
    const pool = this.last.filter(p => now - p.seen < 0.65);
    const points = boxes.slice(0, 16).map(([x,y,w,h]) => [x+w/2,y+h/2] as [number,number]);
    const pairs = points.flatMap(([x,y], i) => pool.map(p => {
      const dt = Math.min(now - p.seen, 0.14);
      const distance = Math.hypot(x-p.center[0]-dt*p.velocity[0], y-p.center[1]-dt*p.velocity[1]);
      return { p, i, distance };
    })).sort((a,b) => a.distance - b.distance);
    const matched = new Map<number,Sample>();
    const used = new Set<number>();
    for (const { p, i, distance } of pairs) {
      if (distance > 0.23 || used.has(p.id) || matched.has(i)) continue;
      matched.set(i, p);
      used.add(p.id);
    }
    const current = points.map((center, i): Sample => {
      const prev = matched.get(i);
      const id = prev?.id ?? ++this.next;
      const speed = (axis: number) => {
        if (!prev || now-prev.seen > 0.25) return 0;
        const v = (center[axis]-prev.center[axis])/Math.max(0.03,now-prev.seen);
        return 0.62*prev.velocity[axis]+0.38*Math.max(-1, Math.min(1,v));
      };
      const [x,y,w,h] = boxes[i];
      return { id, hex: this.colors[(id-1)%this.colors.length], center, velocity: [speed(0),speed(1)],
        body: [x,y,w,Math.min(1,h*3)], face: boxes[i], seen: now };
    });
    this.last = current.concat(pool.filter(p => !used.has(p.id)));
    return current;
  }
}
