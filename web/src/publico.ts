import './publico.css';
import { Visitors, type Box } from './visitors';
import type { TrackMsg } from './people';

export function iniciar(canvas: HTMLCanvasElement, colors: string[], publish: (list: TrackMsg[]) => void) {
  document.body.classList.add('publico');
  const panel = document.createElement('section');
  panel.innerHTML = `
    <div class="entrada">
      <small>Vincent van Gogh &nbsp; · &nbsp; 1889</small>
      <h1>La noche estrellada</h1>
      <p>Cada rostro enciende una estrella.<br>Desde el segundo, también se mueve el paisaje.</p>
      <div class="acciones">
        <button id="activar"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="2" y="6" width="14" height="12" rx="3"/><path d="M16 10l6-3v10l-6-3Z"/></svg>Activar cámara</button>
        <button id="prueba">Probar sin cámara</button>
      </div>
      <p id="aviso" role="status">La imagen se procesa en tu dispositivo y no se guarda.</p>
    </div>
    <div class="sesion" hidden><span role="status"></span><button id="salir">Salir</button></div>`;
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
  function stop(message = 'La imagen se procesa en tu dispositivo y no se guarda.') {
    generation++;
    cancelAnimationFrame(raf);
    stream?.getTracks().forEach(t => t.stop());
    stream = video.srcObject = null;
    detector?.close();
    detector = null;
    publish([]);
    demo = false; point = null;
    entry.hidden = false; live.hidden = true;
    activate.disabled = false;
    notice.textContent = message;
  }
  function start(label:string) {
    entry.hidden = true; live.hidden = false;
    count.textContent = label;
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
      notice.textContent = 'Preparando el cielo…';
      await video.play();
      const { FaceDetector, FilesetResolver } = await import('@mediapipe/tasks-vision');
      const files = await FilesetResolver.forVisionTasks('/wasm');
      const model = await FaceDetector.createFromOptions(files, {
        baseOptions: { modelAssetPath: '/rostros.tflite' }, runningMode: 'VIDEO', minDetectionConfidence: 0.55
      });
      if (id !== generation) { model.close(); return; }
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
            publish(list);
            const n = list.length;
            const label = n ? n === 1 ? '1 estrella' : n+' estrellas' : 'Mira a la cámara';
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
    if (demo) point = [1-e.clientX/innerWidth, e.clientY/innerHeight];
  }
  canvas.addEventListener('pointerdown', move);
  canvas.addEventListener('pointermove', e => { if (e.buttons) move(e); });
  el('#prueba').onclick = () => {
    stop();
    demo = true;
    start('Demo · Arrastra para mover la segunda estrella');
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
