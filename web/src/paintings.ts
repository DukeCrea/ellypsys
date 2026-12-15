// Obras locales (obras/indice.json): carga, texturas y fundido entre una y otra.

import { splitSky } from './stars';
import { imageTexture } from './gl';

export interface Meta {
  clave: string;
  titulo: string;
  titulo_es?: string;
  artista: string;
  anio: string;
  museo: string;
  enlace: string;
  ancho: number;
  alto: number;
  encuadre: [number, number];
  paleta?: string[];
}

export interface Painting {
  meta: Meta;
  img: WebGLTexture;
  field: WebGLTexture;
  stars: WebGLTexture | null;
  size: [number, number];
}

const FADE_S = 0.75;

export class Paintings {
  keys: string[] = [];
  index = 0;
  current: Painting | null = null;
  next: Painting | null = null;
  mix = 0;
  private cache = new Map<string, Promise<Painting>>();

  constructor(private gl: WebGL2RenderingContext) {}

  async init(initial: string | number | undefined) {
    const r = await fetch('/obras/indice.json', { cache: 'no-store' });
    if (!r.ok) throw new Error('No hay obras preparadas. Ejecuta primero: preparar-obras');
    this.keys = (await r.json()).obras;
    if (!this.keys.length) throw new Error('obras/indice.json está vacío');
    let i = 0;
    if (initial !== undefined) {
      const want = String(initial);
      const j = this.keys.findIndex(k => k === want || k === 'met-' + want);
      if (j >= 0) i = j;
    }
    this.index = i;
    this.current = await this.load(this.keys[i]);
    this.preload(i + 1);
  }

  private load(key: string): Promise<Painting> {
    let p = this.cache.get(key);
    if (!p) {
      p = (async () => {
        const base = `/obras/${encodeURIComponent(key)}/`;
        const meta: Meta = await (await fetch(base + 'meta.json')).json();
        const opts: ImageBitmapOptions = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
        const [img, field] = await Promise.all([
          fetch(base + 'imagen.jpg').then(r => r.blob()).then(b => createImageBitmap(b, opts)),
          fetch(base + 'campo.png').then(r => r.blob()).then(b => createImageBitmap(b, opts)),
        ]);
        const gl = this.gl;
        const layers = splitSky(key, img);
        const painting: Painting = {
          stars: layers ? imageTexture(gl, layers.atlas) : null,
          meta, img: imageTexture(gl, layers?.sky ?? img), field: imageTexture(gl, field), size: [img.width, img.height],
        };
        img.close(); field.close();
        return painting;
      })();
      this.cache.set(key, p);
      p.catch(() => this.cache.delete(key));
    }
    return p;
  }

  private preload(i: number) {
    const k = this.keys[((i % this.keys.length) + this.keys.length) % this.keys.length];
    this.load(k).catch(() => {});
  }

  async select(key: string) {
    const i = this.keys.indexOf(key);
    if (i < 0 || this.index === i) return;
    await this.go(i - this.index);
  }

  /** Cambia de obra con fundido. */
  async go(dir: number) {
    if (this.keys.length < 2) return;
    const i = ((this.index + dir) % this.keys.length + this.keys.length) % this.keys.length;
    this.index = i;
    if (this.current?.meta.clave === this.keys[i]) {
      if (this.next) {
        [this.current, this.next] = [this.next, this.current];
        this.mix = 1 - this.mix;
      }
      return;
    }
    const target = await this.load(this.keys[i]).catch(error => {
      if (this.index === i) this.index = this.keys.indexOf((this.next ?? this.current)!.meta.clave);
      throw error;
    });
    if (this.index !== i) return; // se pulsó otra vez mientras cargaba
    if (this.next) this.finish();
    this.next = target;
    this.mix = 0;
    this.preload(i + Math.sign(dir));
  }

  private finish() {
    if (this.next) this.current = this.next;
    this.next = null;
    this.mix = 0;
  }

  update(dt: number) {
    if (!this.next) return;
    this.mix += dt / FADE_S;
    if (this.mix >= 1) this.finish();
  }
}
