import './publico.css';
import type { Inset } from './inset';
import type { Paintings } from './paintings';
import { Visitors, type Box } from './visitors';
import type { TrackMsg } from './people';

export function iniciar(canvas: HTMLCanvasElement, paintings: Paintings, inset: Inset, colors: string[], publish: (list: TrackMsg[]) => void) {
  document.body.classList.add('publico');
  const panel = document.createElement('section');
  panel.innerHTML = `
    <div class="entrada">
      <small></small>
      <h1 aria-live="polite"></h1>
      <p id="explicacion"></p>
      <div class="acciones">
        <button id="activar"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="2" y="6" width="14" height="12" rx="3"/><path d="M16 10l6-3v10l-6-3Z"/></svg>Activar cámara</button>
        <button id="prueba">Probar sin cámara</button>
      </div>
      <p id="aviso" role="status">La imagen se procesa en tu dispositivo y no se guarda.</p>
    </div>
    <div class="sesion" hidden><span role="status"></span><button id="encuadre">Obra completa</button><button id="salir">Salir</button></div>
    <nav aria-label="Elegir obra"></nav>`;
  document.body.append(panel);
  const el = (s:string) => panel.querySelector<HTMLElement>(s)!;
  const entry = el('.entrada'), live = el('.sesion'), count = el('span'), notice = el('#aviso');
  const activate = el('#activar') as HTMLButtonElement;
  const video = document.createElement('video');
  video.playsInline = video.muted = true;
  let generation = 0, raf = 0;
  let stream: MediaStream | null = null;
  let detector: import('@mediapipe/tasks-vision').FaceDetector | null = null;
  let point: [number,number] | null = null;
  let demo = false;
  const nav = el('nav');
  const fit = el('#encuadre');
  let full = false, selection = 0;
  let active = paintings.current!;
  const descriptions: Record<string, string[]> = {
    'noche-estrellada': ['Van Gogh', 'Cada rostro enciende una estrella.\nDesde el segundo, también se mueve el paisaje.', 'estrella'],
    'el-bosco': ['El Bosco', 'Cada rostro mueve una esfera de cristal.\nAcércala a un detalle del jardín para ampliarlo.', 'esfera'],
    'seurat': ['Seurat', 'Cada rostro guía una mariposa.\nSus alas se pintan con puntos de color.', 'mariposa']
  };
  function layout() {
    const ratio = active.size[0]/active.size[1];
    const framed = full && !live.hidden;
    canvas.style.width = framed ? 'min(100vw, '+100*ratio+'vh)' : '100vw';
    canvas.style.height = framed ? 'min(100vh, '+100/ratio+'vw)' : '100vh';
    fit.textContent = framed ? 'Ampliar' : 'Obra completa';
  }
  function show() {
    const m = active.meta;
    const title = m.titulo_es ?? m.titulo;
    document.title = title+' · ELLYPSYS';
    el('small').textContent = m.artista+'  ·  '+m.anio;
    el('h1').textContent = title;
    el('h1').classList.toggle('largo', title.length > 32);
    el('#explicacion').textContent = descriptions[m.clave][1];
    for (const tab of nav.querySelectorAll('button')) {
      tab.setAttribute('aria-pressed',String(tab.dataset.key === m.clave));
    }
    if (demo) count.textContent = 'Demo · Arrastra para mover la segunda '+descriptions[m.clave][2];
    layout();
  }
  async function choose(key: string) {
    if (key === paintings.keys[paintings.index]) return;
    const id = ++selection;
    nav.setAttribute('aria-busy','true');
    try {
      await paintings.select(key);
      if (id !== selection) return;
      active = paintings.next ?? paintings.current!;
      show();
      const url = new URL(location.href);
      url.searchParams.set('obra',key);
      history.replaceState(null,'',url);
    } catch (e) {
      console.error(e);
      if (id === selection) stop('No se pudo cargar la obra. Vuelve a intentarlo.');
    } finally {
      if (id === selection) nav.removeAttribute('aria-busy');
    }
  }
  for (const key of paintings.keys) {
    const tab = document.createElement('button');
    tab.dataset.key = key;
    tab.textContent = descriptions[key][0];
    tab.onclick = () => choose(key);
    nav.append(tab);
  }
  fit.onclick = () => { full = !full; layout(); };
  document.addEventListener('keydown', e => {
    if (!['ArrowLeft','ArrowRight'].includes(e.key)) return;
    const n = paintings.keys.length;
    void choose(paintings.keys[(paintings.index+n+(e.key === 'ArrowLeft' ? -1 : 1))%n]);
  });
  show();

  function stop(message = 'La imagen se procesa en tu dispositivo y no se guarda.') {
    generation++;
    cancelAnimationFrame(raf);
    stream?.getTracks().forEach(t => t.stop());
    stream = video.srcObject = null;
    inset.clear();
    detector?.close();
    detector = null;
    publish([]);
    demo = false; point = null;
    entry.hidden = false; live.hidden = true;
    activate.disabled = false;
    notice.textContent = message;
    layout();
  }
  function start(label:string) {
    entry.hidden = true; live.hidden = false;
    count.textContent = label;
    show();
  }
  el('#salir').onclick = () => stop();
  window.addEventListener('pagehide', () => stop());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && stream) stop();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') stop(); });
  activate.onclick = async () => {
    const id = ++generation;
    activate.disabled = true;
    notice.textContent = 'Permite el acceso a tu cámara para entrar.';
    try {
      const feed = await navigator.mediaDevices.getUserMedia({ audio:false, video: {
        facingMode: 'user', width:{ideal:640}, height:{ideal:480}
      }});
      if (id !== generation || document.hidden) {
        feed.getTracks().forEach(t => t.stop());
        if (id === generation) stop();
        return;
      }
      stream = feed;
      feed.getVideoTracks()[0].onended = () => { if (id === generation) stop(); };
      video.srcObject = feed;
      notice.textContent = 'Preparando la cámara…';
      await video.play();
      if (id !== generation) return;
      // Mostrar la señal mientras se descarga el detector, también en la primera visita.
      function preview() {
        if (id !== generation) return;
        if (video.readyState >= 2) inset.drawVideo(video, []);
        raf = requestAnimationFrame(preview);
      }
      preview();
      const { FaceDetector, FilesetResolver } = await import('@mediapipe/tasks-vision');
      const files = await FilesetResolver.forVisionTasks('/wasm');
      const model = await FaceDetector.createFromOptions(files, {
        baseOptions: { modelAssetPath: '/rostros.tflite' }, runningMode: 'VIDEO', minDetectionConfidence: 0.75
      });
      if (id !== generation) { model.close(); return; }
      cancelAnimationFrame(raf);
      detector = model;
      const visitors = new Visitors(colors);
      start('Mira a la cámara');
      let last = -100, frame = -1;
      function detect(ms:number) {
        if (id !== generation) return;
        if (video.readyState >= 2 && ms-last >= 55 && video.currentTime !== frame) {
          last = ms; frame = video.currentTime;
          try {
            const boxes: Box[] = [];
            for (const {boundingBox:b} of model.detectForVideo(video,ms).detections) {
              if (b) boxes.push([b.originX/video.videoWidth,b.originY/video.videoHeight,b.width/video.videoWidth,b.height/video.videoHeight]);
            }
            const list = visitors.update(boxes, ms/1000);
            inset.drawVideo(video, list);
            publish(list);
            const n = list.length;
            const label = n ? n+' '+descriptions[active.meta.clave][2]+(n === 1 ? '' : 's') : 'Mira a la cámara';
            if (count.textContent !== label) count.textContent = label;
          } catch (e) {
            console.error(e);
            return stop('La cámara se interrumpió. Puedes volver a intentarlo.');
          }
        }
        raf = requestAnimationFrame(detect);
      }
      raf = requestAnimationFrame(detect);
    } catch (e) {
      if (id !== generation) return;
      console.warn(e);
      stop(stream ? 'No se pudo iniciar el detector. Prueba sin cámara.' :
        'Sin acceso a la cámara. Revisa los permisos o prueba sin cámara.');
    }
  };
  function move(e:PointerEvent) {
    if (!demo) return;
    const rect = canvas.getBoundingClientRect();
    point = [1-(e.clientX-rect.x)/rect.width, (e.clientY-rect.y)/rect.height];
  }
  canvas.addEventListener('pointerdown', move);
  canvas.addEventListener('pointermove', e => { if (e.buttons) move(e); });
  el('#prueba').onclick = () => {
    stop();
    demo = true;
    start('Demo');
    const t0 = performance.now();
    const visitors = new Visitors(colors);
    function animate(ms:number) {
      const s = (ms-t0)/1000;
      const [x,y] = point ?? [0.5+0.38*Math.cos(s*0.88),0.56+0.12*Math.sin(s*2.7)];
      publish(visitors.update([[0.37,0.18,0.16,0.17],[x-0.08,y-0.08,0.16,0.16]],ms/1000));
      raf = requestAnimationFrame(animate);
    }
    raf = requestAnimationFrame(animate);
  };
}
