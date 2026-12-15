import { describe, it, expect } from 'vitest';
import { People, type TrackMsg } from './people';
import { positionStars } from './stars';

function visitor(id: number, x: number): TrackMsg {
  return { id, hex: '#C2AA26', center: [x, 0.5], body: [x-0.1, 0.25, 0.2, 0.5], velocity: [0,0], face: null };
}

describe('cielo de visitantes', () => {
  it('no queda ninguna estrella tras la salida del último visitante', () => {
    const people = new People();
    expect(people.update(0.05, 0)).toHaveLength(0);
    people.ingest([visitor(4, 0.6)], 0);
    for (let i=0; i<10; i++) people.update(0.05, i/20);
    expect(people.update(0.05, 0.5)).toHaveLength(1);
    people.ingest([], 0.51);
    for (let i=0; i<20; i++) people.update(0.05, 0.51+i/20);
    expect(people.update(0.05, 1.6)).toHaveLength(0);
  });
  it('separa dos estrellas coincidentes y conserva los identificadores', () => {
    const people = new People();
    people.ingest([visitor(3, 0.4), visitor(7, 0.4)], 0);
    const stars = new Float32Array(8);
    positionStars(people.update(0.05, 0.05), 16/9, stars, 0.75);
    expect(stars[0]).not.toBe(stars[4]);
    expect([stars[3], stars[7]]).toEqual([3, 7]);
    expect(Math.max(stars[0],stars[4])).toBeLessThan(0.75);
  });
});
