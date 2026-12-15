import { describe, it, expect } from 'vitest';
import { Landscape } from './landscape';

const walker = { id: 2, x: 0.25, vx: 0.5, vy: 0, jumped: false, alpha: 1 };

function run(visitors: typeof walker[], fps = 60) {
  const land = new Landscape();
  for (let i = 0; i < fps; i++) land.update(visitors, 1/fps, i/fps, 1);
  return land;
}

describe('movimiento del paisaje', () => {
  it('responde en la zona del visitante y sigue la dirección de sus pasos', () => {
    const right = run([walker]).field;
    const left = run([{ ...walker, vx: -0.5 }]).field;
    const near = 3 * Math.round((right.length/3 - 1) * walker.x);
    expect(right[near]).toBeGreaterThan(0.25);
    expect(left[near]).toBeLessThan(-0.25);
    expect(right[near+2]).toBeGreaterThan(0.7);
    expect(right[right.length-1]).toBeLessThan(0.01);
  });

  it('un salto del seguimiento no produce una ráfaga', () => {
    expect(run([{ ...walker, jumped: true }]).field).toEqual(run([{ ...walker, vx: 0 }]).field);
  });

  it('se calma al salir los visitantes incluso con varias personas juntas', () => {
    const group = Array.from({ length: 15 }, (_, id) => ({ ...walker, id, x: id/14 }));
    for (const fps of [20, 60, 120]) {
      const land = run(group, fps);
      expect(Math.max(...land.field.map(Math.abs))).toBeLessThan(1.1);
      for (let i = 0; i < 2*fps; i++) land.update([], 1/fps, 1+i/fps, 1);
      expect(Math.max(...land.field.map(Math.abs))).toBeLessThan(0.001);
    }
  });
});
