// Van Gogh Vivo — visor a pantalla completa (WebGL2, 60 fps).
import { initQuad, program, blit, bindTex } from './gl';
import { Fluid, type FluidParams } from './fluid';
import { COMPOSITE_FS } from './composite';
import { MAX_PEOPLE } from './glsl';
import { Paintings } from './paintings';
import { People, type TrackMsg } from './people';
import { Landscape } from './landscape';
import { positionStars } from './stars';
import { Inset } from './inset';
import { hexToOklab } from './color';

interface Config {
  obra_inicial?: string | number;
  cambio_automatico_min?: number;
  recuadro_ancho?: number;
  intensidad?: number;
  disipacion?: number;
  velocidad?: number;
  espejo?: boolean;
  modo_inicial?: 'obra' | 'arcoiris';
  resolucion_render?: number;
}

const publico = import.meta.env.MODE === 'publico';
const params = new URLSearchParams(location.search);
const canvas = document.getElementById('gl') as HTMLCanvasElement;
const diag = document.getElementById('diag') as HTMLDivElement;
const msg = document.getElementById('msg') as HTMLDivElement;
const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: params.has('captura') })!;

function fatal(text: string) {
  msg.textContent = text;
  msg.style.display = 'block';
  console.error(text);
}

async function main() {
  if (!gl) return fatal('Este navegador no tiene WebGL2. Usa Chrome, Edge o Safari actualizados.');
  const cfg: Config = await fetch('/config.json', { cache: 'no-store' }).then(r => r.json()).catch(() => ({}));
  initQuad(gl);
  const fluid = publico ? null : new Fluid(gl, 128, 512);
  const comp = program(gl, COMPOSITE_FS);
  const paintings = new Paintings(gl);
  try {
    await paintings.init(params.get('obra') ?? cfg.obra_inicial);
  } catch (e) {
    return fatal(String((e as Error).message || e));
  }
  const people = new People();
  const inset = new Inset(document.body);
  inset.widthFrac = cfg.recuadro_ancho ?? 0.24;

  const state = {
    mode: !publico && (params.get('modo') ?? cfg.modo_inicial ?? 'obra') === 'arcoiris' ? 1 : 0,
    showField: params.has('campo'),
    modeMix: 1,
    mirror: cfg.espejo ?? true,
    intensity: cfg.intensidad ?? 1,
    speed: cfg.velocidad ?? 0.4,
    dissipation: cfg.disipacion ?? 1,
    flowT: 0,
    diag: params.has('diag'),
  };
  people.mirror = inset.mirror = state.mirror;
  inset.visible = !params.has('sinrecuadro');

  // ---------- WebSocket (solo 127.0.0.1), reconexión automática ----------
  const net = { connected: false, visionFps: 0, inferMs: 0, latency: 0, camera: '—', device: '—', msgs: 0, msgRate: 0, people: 0 };
  let msgCount = 0;
  let socket: WebSocket;
  function connect() {
    const ws = new WebSocket(`ws://${location.host}/ws`);
    socket = ws;
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => { net.connected = true; };
    ws.onclose = () => {
      net.connected = false; net.people = 0;
      inset.clear(); people.ingest([], performance.now() / 1000);
      setTimeout(connect, 1000);
    };
    ws.onerror = () => ws.close();
    ws.onmessage = ev => {
      const now = performance.now() / 1000;
      if (typeof ev.data !== 'string') { inset.receive(ev.data as ArrayBuffer); return; }
      const m = JSON.parse(ev.data);
      if (m.type === 'tracks') {
        people.ingest(m.people as TrackMsg[], now);
        net.people = m.people.length;
        if (typeof m.t === 'number') net.latency = Date.now() / 1000 - m.t;
        msgCount++;
      } else if (m.type === 'status') {
        net.visionFps = m.vision_fps ?? 0; net.inferMs = m.infer_ms ?? 0;
        net.camera = m.camera ?? '—'; net.device = m.device ?? '—';
        if (m.camera !== 'ok') inset.clear();
      } else if (m.type === 'reset') {
        people.reset(); fluid?.clearDye();
      }
    };
  }
  if (publico) {
    const { iniciar } = await import('./publico');
    iniciar(canvas, paintings, inset, paintings.current!.meta.paleta ?? ['#FFE096'], list => {
      people.ingest(list, performance.now()/1000);
      net.people = list.length;
      msgCount++;
    });
  } else connect();

  // ---------- teclado ----------
  window.addEventListener('keydown', e => {
    if (e.repeat || publico) return;
    switch (e.key.toLowerCase()) {
      case 'arrowright': case 'n': void paintings.go(1); break;
      case 'arrowleft': void paintings.go(-1); break;
      case 'v': state.mode = 1 - state.mode; state.modeMix = 0; fluid?.clearDye(); break;
      case 'p': state.showField = !state.showField; break;
      case 'f': document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {}); break;
      case 'c': inset.visible = !inset.visible; break;
      case 'd': state.diag = !state.diag; break;
      case 'r':
        people.reset(); fluid?.clearDye();
        if (socket?.readyState === WebSocket.OPEN) socket.send('{"type":"reset"}');
        break;
      case 'm': state.mirror = !state.mirror; people.mirror = inset.mirror = state.mirror; people.reset(); fluid?.clearDye(); break;
      default: return;
    }
    e.preventDefault();
  });
  // ---------- tamaño ----------
  const maxScale = Number(params.get('escala') || cfg.resolucion_render || 1);
  function resize() {
    const cap = publico ? Math.sqrt(1550000 / (innerWidth * innerHeight)) : 2;
    const dpr = Math.min(window.devicePixelRatio || 1, 2, cap) * maxScale;
    const w = Math.max(2, Math.round(canvas.clientWidth * dpr)), h = Math.max(2, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w; canvas.height = h;
      fluid?.resize(w, h);
    }
  }
  resize();
  window.addEventListener('resize', resize);

  // ---------- bucle ----------
  const landscape = new Landscape();
  const stars = new Float32Array(MAX_PEOPLE * 4);
  const P = new Float32Array(MAX_PEOPLE * 4), INK = new Float32Array(MAX_PEOPLE * 4);
  const fp: FluidParams = { curl: 18, pressure: 0.8, pressureIterations: 20, velocityDissipation: 1.6, densityDissipation: 1 };
  let last = performance.now(), fpsN = 0, fpsT = last, fps = 0, frameMs = 0;
  const t0 = performance.now();
  const palCache = new Map<string, { pal: Float32Array; n: number }>();
  function paletteOf(pt: { meta: { clave: string; paleta?: string[] } }) {
    let e = palCache.get(pt.meta.clave);
    if (!e) {
      const hs = (pt.meta.paleta ?? []).slice(0, 12);
      const pal = new Float32Array(36);
      hs.forEach((h, i) => pal.set(hexToOklab(h), i * 3));
      e = { pal, n: hs.length };
      palCache.set(pt.meta.clave, e);
    }
    return e;
  }

  function frame(nowMs: number) {
    requestAnimationFrame(frame);
    const dt = Math.max(0, Math.min(0.05, (nowMs - last) / 1000)); last = nowMs;
    const now = nowMs / 1000, time = (nowMs - t0) / 1000;
    resize();
    state.flowT += dt * state.speed;
    state.modeMix = Math.min(1, state.modeMix + dt / 0.8);
    paintings.update(dt);
    if (now - people.lastMsg > 0.75 && net.people) {
      people.ingest([], now); net.people = 0; inset.clear();
    }
    const visible = people.update(dt, now);
    const list = visible.length <= MAX_PEOPLE ? visible :
      visible.filter(p => p.present).concat(visible.filter(p => !p.present)).slice(0, MAX_PEOPLE);

    const palNow = paletteOf(paintings.next ?? paintings.current!);

    // uniformes de personas (uv GL: y hacia arriba)
    list.forEach((p, i) => {
      P.set([p.x, 1 - p.y, p.radius, p.alpha], i * 4);
      INK.set([p.lab[0], p.lab[1], p.lab[2], p.C], i * 4);
    });

    // tinta y empuje de cada persona
    const I = state.intensity;
    // El orden de alta se conserva aunque los visitantes se crucen.
    const ground = visible.slice(1);
    landscape.update(ground, dt, time, I);
    if (fluid && state.mode === 1) for (const p of list) {
      const x = p.x, y = 1 - p.y;
      fluid.splatInk(x, y, p.lab, p.C, p.alpha * 4.0 * dt * (p.present ? 1 : 0.4), p.radius * 0.55, 1.3);
      if (!p.jumped) {
        const k = 128 * 2.2 * I * p.alpha;
        fluid.splatVelocity(x, y, p.vx * k * dt * 6, -p.vy * k * dt * 6, p.radius * 0.6);
      }
    }
    people.clearJumps();
    if (fluid && state.mode === 1) fluid.relax(1 - Math.exp(-dt * 0.6), P, INK, list.length, time, palNow.pal, palNow.n);
    fp.densityDissipation = state.mode === 1 ? 0.05 : state.dissipation;
    if (state.mode === 1 || state.modeMix < 1) fluid?.step(dt, fp);

    // composición final
    const cur = paintings.current!, nxt = paintings.next;
    gl.useProgram(comp.p);
    const u = comp.u;
    bindTex(gl, 0, cur.img, u.uImg0); bindTex(gl, 1, cur.field, u.uField0);
    bindTex(gl, 2, (nxt ?? cur).img, u.uImg1); bindTex(gl, 3, (nxt ?? cur).field, u.uField1);
    bindTex(gl, 5, fluid?.dyeA.read.tex ?? cur.img, u.uDyeA); bindTex(gl, 6, fluid?.dyeC.read.tex ?? cur.img, u.uDyeC);
    bindTex(gl, 7, cur.stars ?? cur.img, u.uStars0);
    bindTex(gl, 8, nxt?.stars ?? cur.stars ?? cur.img, u.uStars1);
    const sky = (key: string) => key === 'noche-estrellada' ? 1 : key === 'el-bosco' ? 2 : 3;
    gl.uniform2i(u.uSky, sky(cur.meta.clave), sky((nxt ?? cur).meta.clave));
    let reserved = 0;
    if (inset.visible && inset.lastFrame) {
      const area = canvas.getBoundingClientRect(), preview = inset.canvas.getBoundingClientRect();
      if (preview.bottom > area.top && preview.left < area.right) {
        reserved = Math.min(0.45, (area.right - preview.left)/area.width + 0.01);
      }
    }
    positionStars(list, canvas.width / canvas.height, stars, Math.min(0.82, 1-reserved));
    gl.uniform4fv(u.uStars, stars);
    gl.uniform3fv(u.uWind, landscape.field);
    gl.uniform2f(u.uTex0, cur.size[0], cur.size[1]); gl.uniform2f(u.uFocus0, ...cur.meta.encuadre);
    gl.uniform2f(u.uTex1, ...(nxt ?? cur).size); gl.uniform2f(u.uFocus1, ...(nxt ?? cur).meta.encuadre);
    gl.uniform1f(u.uMix, nxt ? paintings.mix : 0);
    gl.uniform2f(u.uView, canvas.width, canvas.height);
    gl.uniform1f(u.uFlowT, state.flowT); gl.uniform2f(u.uLen, cur.stars ? 64 : 5,
      (nxt ?? cur).stars ? 64 : 5); gl.uniform1f(u.uDir, 1);
    gl.uniform1f(u.uComp, 0.85);
    gl.uniform3fv(u.uPal, palNow.pal); gl.uniform1i(u.uPalN, palNow.n);
    gl.uniform4fv(u.uPeople, P); gl.uniform4fv(u.uInk, INK);
    gl.uniform1i(u.uCount, list.length); gl.uniform1f(u.uAspect, canvas.width / canvas.height);
    gl.uniform1f(u.uTime, time);
    gl.uniform1i(u.uMode, state.showField ? 2 : state.mode); gl.uniform1f(u.uModeMix, state.modeMix);
    blit(gl, null);

    if (!publico) inset.draw();

    // diagnóstico
    frameMs += (performance.now() - nowMs - frameMs) * 0.05;
    fpsN++;
    if (nowMs - fpsT > 1000) {
      fps = fpsN * 1000 / (nowMs - fpsT); fpsN = 0; fpsT = nowMs;
      net.msgRate = msgCount; msgCount = 0;
    }
    diag.style.display = state.diag ? 'block' : 'none';
    if (state.diag) {
      const m = cur.meta;
      diag.textContent =
        `fondo ${fps.toFixed(0)} fps · ${canvas.width}×${canvas.height} · cpu ${frameMs.toFixed(1)} ms\n` +
        `visión ${net.visionFps.toFixed(1)} fps · inferencia ${net.inferMs.toFixed(0)} ms · ${net.device}\n` +
        `latencia captura→navegador ${(net.latency * 1000).toFixed(0)} ms · tracks ${net.msgRate}/s\n` +
        `cámara ${net.camera} · ws ${net.connected ? 'conectado' : 'desconectado'} · recuadro ${inset.frames} img\n` +
        `personas ${list.filter(p => p.present).length}: ${list.map(p => p.hex + (p.present ? '' : '·')).join(' ')}\n` +
        `obra: ${m.titulo} (${m.anio}) · ${m.museo}\n` +
        `modo ${state.showField ? 'campo' : state.mode ? 'arcoíris' : 'obra'} · espejo ${state.mirror ? 'sí' : 'no'}`;
    }
    (window as any).__vg = { fps, net, people: list.length, landscape: ground.length, painting: cur.meta.clave, mix: paintings.mix };
  }
  requestAnimationFrame(frame);
}

main().catch(e => fatal(String(e?.message || e)));
