"""Visión local. YuNet localiza caras sin identificarlas. RF-DETR detecta personas."""
from __future__ import annotations

import os
import time
import threading
import traceback

import cv2
import numpy as np

from . import MODELOS
from .camara import Captura
from .motor import Motor

YUNET = MODELOS / "face_detection_yunet_2023mar.onnx"
NANO = MODELOS / "rf-detr-nano.pth"


def asociar(cuerpos, caras):
    """Una cara por cuerpo. En un cruce, prima la proximidad al centro superior."""
    candidatos = []
    for i, (x, y, w, h) in enumerate(cuerpos):
        for j, (u, v, a, b) in enumerate(caras):
            cx, cy = u + a/2, v + b/2
            if x <= cx <= x+w and y <= cy <= y+h and w > 0 and h > 0:
                coste = ((cx-x)/w - 0.5)**2 + ((cy-y)/h - 0.17)**2
                candidatos.append((coste, i, j))
    ocupadas, pares = set(), {}
    for _, i, j in sorted(candidatos):
        if i not in pares and j not in ocupadas:
            pares[i] = caras[j]
            ocupadas.add(j)
    return pares


def normalizar(cajas, w, h):
    rects = []
    for x1, y1, x2, y2 in np.asarray(cajas, dtype=float).reshape(-1, 4):
        x1, x2 = np.clip([x1/w, x2/w], 0, 1)
        y1, y2 = np.clip([y1/h, y2/h], 0, 1)
        rects.append((x1, y1, x2-x1, y2-y1))
    return rects


def seguidor(nombre):
    from trackers import ByteTrackTracker, BoTSORTTracker
    ajustes = dict(lost_track_buffer=60, track_activation_threshold=0.46, high_conf_det_threshold=0.4)
    if nombre == "botsort":
        return BoTSORTTracker(enable_cmc=False, **ajustes)
    return ByteTrackTracker(**ajustes)


class MotorVision(Motor):
    def __init__(self, cfg, video=None):
        super().__init__(cfg)
        os.environ.update(HF_HUB_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1", TRANSFORMERS_OFFLINE="1",
                          PYTORCH_ENABLE_MPS_FALLBACK="1")
        if not YUNET.is_file():
            raise FileNotFoundError("Falta YuNet. Ejecuta ./arrancar.sh preparar-modelos")
        self.yunet = cv2.FaceDetectorYN.create(str(YUNET), "", (320, 320), 0.72)
        self.captura = Captura(cfg["camara"], video, self.parar)
        self.detector = None
        self.tracker = seguidor(cfg["seguidor"])
        self.dispositivo = "CPU"
        self.estado["device"] = "YuNet · CPU"
        self._ultimo_t = 0.0
        self._cuerpos = False

    def _cargar(self):
        # La primera carga y el calentamiento no deben congelar la cámara.
        while not NANO.is_file():
            if self.parar.wait(2):
                return
        import torch
        from rfdetr import RFDETRNano
        gpu = "cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() else None
        for dispositivo in ([gpu, "cpu"] if gpu else ["cpu"]):
            try:
                modelo = RFDETRNano(pretrain_weights=str(NANO), device=dispositivo)
                tam = 320 if dispositivo == "cpu" else 384
                modelo.predict(np.zeros((tam, tam, 3), np.uint8), shape=(tam, tam))
                self.dispositivo = dispositivo.upper()
                self.tam = tam
                self.detector = modelo
                return
            except Exception:
                traceback.print_exc()
        print("RF-DETR no disponible. Continúa la detección de caras.", flush=True)

    def run(self):
        self.captura.start()
        threading.Thread(target=self._cargar, name="modelo", daemon=True).start()
        try:
            super().run()
        finally:
            self.parar.set()
            self.captura.join(timeout=2)

    def iterar(self):
        listo = self.captura.nuevo.wait(0.35)
        self.captura.nuevo.clear()
        dato = self.captura.ultimo
        if not listo or dato is None:
            self.estado.update(camera=self.captura.estado if dato is None else "sin señal", infer_ms=0)
            self.ids.actualizar(time.monotonic(), [])
            self.publicar(time.time(), [], None)
            return
        ts, t, frame = dato
        if t <= self._ultimo_t:
            return
        self._ultimo_t = t
        self.estado["camera"] = "ok"
        inicio = time.monotonic()
        h, w = frame.shape[:2]
        escala = min(1., self.cfg["resolucion_analisis"]/max(w, h))
        w, h = round(w*escala), round(h*escala)
        img = cv2.resize(frame, (w, h))
        self.yunet.setInputSize((w, h))
        _, faces = self.yunet.detect(img)
        rects = np.empty((0, 4), np.float32) if faces is None else faces[:, :4].copy()
        rects[:, 2:] += rects[:, :2]
        caras = normalizar(rects, w, h)
        if self.detector is not None:
            if not self._cuerpos:
                self.tracker = seguidor(self.cfg["seguidor"])
                self._cuerpos = True
                self.estado["device"] = f"RF-DETR Nano · {self.dispositivo} + YuNet"
            det = self.detector.predict(cv2.cvtColor(img, cv2.COLOR_BGR2RGB), threshold=0.24,
                                        shape=(self.tam, self.tam))
            det = det[det.class_id == 1]  # COCO original, persona
        else:
            import supervision as sv
            det = sv.Detections(xyxy=rects, confidence=faces[:, -1] if faces is not None else np.empty(0))
        resultado = self.tracker.update(det, timestamp=t)
        cajas = normalizar(resultado.xyxy, w, h)
        tracks, asignadas = [], {}
        pares = asociar(cajas, caras)
        for i, (tid, caja) in enumerate(zip(resultado.tracker_id, cajas)):
            if tid < 0:
                continue
            x, y, a, b = caja
            tid = int(tid)
            tracks.append((tid, (x+a/2, y+b/2), caja))
            asignadas[tid] = pares.get(i)
        personas = self.ids.actualizar(t, tracks)
        for p in personas:
            p.cara = asignadas.get(p.track_id)
        self.estado["infer_ms"] = (time.monotonic() - inicio)*1000
        self.publicar(ts, personas, frame)
