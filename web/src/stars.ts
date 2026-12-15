// Cada cielo conserva la pincelada auténtica, tanto en el fondo como en las estrellas.
// Coordenadas medidas sobre reproducciones de 740 px de ancho. La luna se queda en su sitio.
import type { Person } from './people';

type Patch = [number, number, number, number, number]; // centro, radio, muestra de cielo
const night: Patch[] = [
  [79,26,43,78,99], [171,20,23,214,44], [255,24,34,258,64],
  [304,39,26,347,44], [451,51,48,441,124], [176,103,37,202,56],
  [522,138,48,507,218], [242,192,27,269,166], [33,265,27,42,209],
  [98,282,33,51,192], [261,311,65,387,255],
];
export function splitSky(key: string, img: ImageBitmap) {
  const patches = key === 'noche-estrellada' ? night : null;
  if (!patches) return null;
  const scale = img.width / 740;
  const sky = document.createElement('canvas'), stamp = document.createElement('canvas');
  sky.width = img.width; sky.height = img.height;
  const g = sky.getContext('2d')!;
  g.drawImage(img, 0, 0);
  // Rellenar los huecos con trazos vecinos de la misma tela. Borde suave y sin modificar el original.
  for (const [x, y, radius, sx, sy] of patches) {
    const r = Math.ceil(radius * scale);
    stamp.width = stamp.height = 2*r;
    const c = stamp.getContext('2d')!;
    const src = r * (x === 176 ? 0.60 : 0.79);
    c.drawImage(img, sx*scale-src, sy*scale-src, src*2, src*2, 0, 0, r*2, r*2);
    const mask = c.createRadialGradient(r, r, r*0.76, r, r, r);
    mask.addColorStop(0, '#fff'); mask.addColorStop(1, 'transparent');
    c.globalCompositeOperation = 'destination-in';
    c.fillStyle = mask; c.fillRect(0, 0, r*2, r*2);
    g.drawImage(stamp, Math.round(x*scale)-r, Math.round(y*scale)-r);
  }
  // Cuatro motivos distintos, con su halo de impasto original.
  const atlas = document.createElement('canvas');
  atlas.width = 4*256; atlas.height = 256;
  const a = atlas.getContext('2d')!;
  const samples = [10, 5, 6, 4];
  samples.forEach((index, i) => {
    const [x, y, r] = patches[index];
    a.drawImage(img, (x-r)*scale, (y-r)*scale, 2*r*scale, 2*r*scale, i*256, 0, 256, 256);
  });
  return { sky, atlas };
}

// Conserva el orden horizontal y separa los centros cuando dos personas se cruzan.
export function positionStars(people: Person[], aspect: number, out: Float32Array, right: number) {
  const count = people.length;
  const radius = Math.max(0.048, Math.min(0.128, 0.25 * Math.sqrt(aspect / Math.max(1, count))));
  for (let i = 0; i < count; i++) {
    const p = people[i], offset = i*4;
    const size = radius * Math.min(1.05, 0.77 + p.radius*1.35);
    const margin = size/aspect;
    out[offset] = margin + Math.min(1, Math.max(0, p.x)) * (right-2*margin);
    out[offset+1] = Math.max(0, Math.min(1, (p.y-0.18)*1.6));
    out[offset+2] = size;
    out[offset+3] = p.id;
  }
  for (let pass = 0; pass < 5; pass++) {
    for (let i = 0; i < count*4; i+=4) {
      for (let j = 0; j < i; j+=4) {
        const dx = (out[i]-out[j])*aspect, dy = (out[i+1]-out[j+1])*0.22;
        const dist = Math.hypot(dx, dy), gap = (out[i+2]+out[j+2])*0.62 - dist;
        if (gap <= 0) continue;
        const shift = (dist < 0.001 ? 1 : dx/dist) * gap * 0.5 / aspect;
        const lift = (dist < 0.001 ? 0 : dy/dist) * gap * 0.5 / 0.22;
        out[i] += shift; out[j] -= shift;
        out[i+1] += lift; out[j+1] -= lift;
      }
    }
    for (let i = 0; i < count*4; i+=4) {
      const m = out[i+2]*0.8/aspect;
      out[i] = Math.max(m, Math.min(right-m, out[i]));
      out[i+1] = Math.max(0, Math.min(1, out[i+1]));
    }
  }
}
