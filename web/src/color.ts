// Conversión de color en CPU (misma matemática que el GLSL). El HEX que llega de visión es la
// única fuente de verdad: la etiqueta muestra ese texto y el tinte usa su conversión exacta.

export type Lab = [number, number, number];

export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error('HEX no válido: ' + hex);
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

export function hexToOklab(hex: string): Lab {
  const [r, g, b] = hexToRgb(hex).map(v => toLin(v / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function chroma(lab: Lab): number {
  return Math.hypot(lab[1], lab[2]);
}

/** Espejo horizontal, aplicado UNA sola vez y solo en el navegador. */
export function mirrorX(x: number, mirror: boolean): number {
  return mirror ? 1 - x : x;
}
