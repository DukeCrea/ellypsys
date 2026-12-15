// Recuadro de cámara (arriba a la derecha): imagen en espejo, un marco por persona con su HEX.
// La imagen y sus marcos llegan JUNTOS en un mensaje binario, así siempre van alineados:
//   [uint32 longitud cabecera][cabecera JSON {t, w, h, boxes:[{id, hex, box, kind}]}][JPEG]
// La imagen nunca se guarda: solo vive en memoria hasta el siguiente fotograma.

export interface InsetBox {
  id: number;
  hex: string;
  box: [number, number, number, number]; // x, y, ancho, alto (0–1, SIN espejo)
  kind: 'cara' | 'cuerpo';
}

export class Inset {
  canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private frame: ImageBitmap | null = null;
  private boxes: InsetBox[] = [];
  private decoding = false;
  visible = true;
  mirror = true;
  widthFrac = 0.24;
  lastFrame = 0;
  frames = 0;

  constructor(parent: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'inset';
    parent.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
  }

  async receive(buf: ArrayBuffer) {
    if (this.decoding) return; // si llega otro mientras decodificamos, se descarta (nunca hay cola)
    this.decoding = true;
    try {
      const n = new DataView(buf).getUint32(0, true);
      const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
      const bmp = await createImageBitmap(new Blob([new Uint8Array(buf, 4 + n)], { type: 'image/jpeg' }));
      this.frame?.close();
      this.frame = bmp;
      this.boxes = head.boxes || [];
      this.lastFrame = performance.now() / 1000;
      this.frames++;
    } catch (e) {
      console.warn('recuadro', e);
    } finally {
      this.decoding = false;
    }
  }

  clear() {
    this.frame?.close();
    this.frame = null;
    this.boxes = [];
  }

  draw() {
    const c = this.canvas, dpr = Math.min(window.devicePixelRatio || 1, 2);
    const show = this.visible && this.frame;
    c.style.display = show ? 'block' : 'none';
    if (!show || !this.frame) return;
    const W = Math.min(window.innerWidth * this.widthFrac, window.innerHeight * 0.5 * this.frame.width / this.frame.height);
    const H = W * this.frame.height / this.frame.width;
    const pw = Math.round(W * dpr), ph = Math.round(H * dpr);
    if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; c.style.width = W + 'px'; c.style.height = H + 'px'; }
    const g = this.ctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const R = Math.min(14, W * 0.04);
    g.save();
    g.beginPath(); g.roundRect(0.5, 0.5, W - 1, H - 1, R); g.clip();
    // imagen en espejo
    g.save();
    if (this.mirror) { g.translate(W, 0); g.scale(-1, 1); }
    g.drawImage(this.frame, 0, 0, W, H);
    g.restore();
    // marcos (posición en espejo, texto SIEMPRE derecho)
    const fs = Math.max(10, Math.round(W * 0.034));
    g.font = `600 ${fs}px ui-monospace, "SF Mono", Menlo, monospace`;
    g.textBaseline = 'middle';
    const placed: [number, number, number, number][] = [];
    for (const b of this.boxes) {
      let [x, y, w, h] = b.box;
      if (this.mirror) x = 1 - x - w;
      const X = x * W, Y = y * H, BW = w * W, BH = h * H;
      g.strokeStyle = b.hex; g.lineWidth = 2;
      g.beginPath(); g.roundRect(X, Y, BW, BH, Math.min(8, BW * 0.15)); g.stroke();
      const label = b.hex.toUpperCase();
      const tw = g.measureText(label).width + fs * 0.8, th = fs * 1.5;
      const lx = Math.min(Math.max(0, X), W - tw);
      // que las etiquetas no se pisen: primer hueco libre encima de la caja, si no debajo
      const base = Y - th - 3;
      const cands: number[] = [];
      for (let k = 0; k < 8; k++) cands.push(base - k * (th + 2));
      for (let k = 0; k < 8; k++) cands.push(Y + BH + 3 + k * (th + 2));
      const free = (y: number) => y >= 0 && y + th <= H &&
        !placed.some(r => lx < r[0] + r[2] && lx + tw > r[0] && y < r[1] + r[3] && y + th > r[1]);
      const ly = cands.find(free) ?? Math.max(0, Math.min(H - th, base));
      placed.push([lx, ly, tw, th]);
      g.fillStyle = b.hex;
      g.beginPath(); g.roundRect(lx, ly, tw, th, th * 0.3); g.fill();
      g.fillStyle = textOn(b.hex);
      g.fillText(label, lx + fs * 0.4, ly + th / 2 + 0.5);
    }
    g.restore();
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 1;
    g.beginPath(); g.roundRect(0.5, 0.5, W - 1, H - 1, R); g.stroke();
  }
}

function textOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#000' : '#fff';
}
