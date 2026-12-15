import { describe, it, expect } from 'vitest';
import { Visitors, type Box } from './visitors';

const left: Box = [0.1,0.2,0.18,0.2], right: Box = [0.7,0.2,0.18,0.2];

describe('rostros de la versión web', () => {
  it('conserva cada estrella si cambia el orden de detección', () => {
    const v = new Visitors(['#fffaaa','#fffbbb']);
    const first = v.update([left,right],1);
    const next = v.update([right,left],1.08);
    expect(next.map(t => t.id)).toEqual([first[1].id,first[0].id]);
    expect(next[1].hex).toBe(first[0].hex);
  });
  it('no envía ausentes y recupera una detección breve', () => {
    const v = new Visitors(['#fffaaa']);
    const p = v.update([left],1)[0];
    expect(v.update([],1.1)).toEqual([]);
    expect(v.update([left],1.25)[0].id).toBe(p.id);
    expect(v.update([left],2.5)[0].id).not.toBe(p.id);
  });
});
