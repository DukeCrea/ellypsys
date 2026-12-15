import { describe, it, expect } from 'vitest';
import { hexToOklab, hexToRgb, chroma, mirrorX } from './color';

describe('color', () => {
  it('lee HEX exactamente', () => {
    expect(hexToRgb('#00C2FF')).toEqual([0, 194, 255]);
    expect(hexToRgb('#ff2d55')).toEqual([255, 45, 85]);
  });
  it('OKLab de referencia', () => {
    const w = hexToOklab('#FFFFFF');
    expect(w[0]).toBeCloseTo(1, 3);
    expect(Math.abs(w[1]) + Math.abs(w[2])).toBeLessThan(1e-3);
    expect(chroma(hexToOklab('#FF2D55'))).toBeGreaterThan(0.2);
  });
  it('espejo: mi derecha → derecha de la pantalla', () => {
    // En la imagen de la cámara (sin espejo) mi derecha aparece a la izquierda (x pequeña).
    expect(mirrorX(0.2, true)).toBeCloseTo(0.8);
    expect(mirrorX(0.2, false)).toBeCloseTo(0.2);
    expect(mirrorX(mirrorX(0.37, true), true)).toBeCloseTo(0.37);
  });
});
