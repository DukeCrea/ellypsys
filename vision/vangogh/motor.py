"""Motor de visión: un hilo que produce los mensajes más recientes (nunca acumula cola).

El servidor solo lee `ultimo_tracks` y `ultimo_recuadro`; si el navegador va lento, los
mensajes intermedios se pierden y siempre se envía el más reciente.
"""
from __future__ import annotations

import threading
import time

import cv2
import numpy as np

from . import mensajes
from .identidad import Identidades, Persona

JPEG_FPS = 14.0
JPEG_ANCHO = 480


class Motor(threading.Thread):
    def __init__(self, cfg: dict):
        super().__init__(daemon=True, name="vision")
        self.cfg = cfg
        self.ids = Identidades(paleta=cfg.get("paleta"), max_personas=int(cfg.get("max_personas", 12)))
        self.lock = threading.Lock()
        self.ultimo_tracks: tuple[int, str] = (0, "")
        self.ultimo_recuadro: tuple[int, bytes] = (0, b"")
        self.parar = threading.Event()
        self.estado = {"camera": "iniciando", "device": "—", "vision_fps": 0.0, "infer_ms": 0.0}
        self._t_jpeg = 0.0
        self._n, self._t_fps = 0, time.monotonic()
        self.pedir_reinicio = threading.Event()
        self.paleta_pendiente: list[str] | None = None  # paleta de la obra que se ve ahora

    # --- a implementar por cada fuente ---
    def iterar(self) -> None:  # pragma: no cover - abstracto
        raise NotImplementedError

    def run(self) -> None:
        while not self.parar.is_set():
            if self.pedir_reinicio.is_set():
                self.pedir_reinicio.clear()
                self.ids.reiniciar()
            paleta, self.paleta_pendiente = self.paleta_pendiente, None
            if paleta:
                self.ids.cambiar_paleta(paleta)
            self.iterar()

    # --- utilidades comunes ---
    def publicar(self, t_captura: float, personas: list[Persona], frame: np.ndarray | None) -> None:
        txt = mensajes.tracks(personas, t_captura)
        with self.lock:
            self.ultimo_tracks = (self.ultimo_tracks[0] + 1, txt)
        ahora = time.monotonic()
        if frame is not None and ahora >= self._t_jpeg:
            # Conservar la fracción de periodo sobrante. A 30 fps reiniciar el reloj
            # en cada envío redondeaba 14 JPEG/s a solo 10.
            self._t_jpeg = max(ahora, self._t_jpeg + 1.0 / JPEG_FPS)
            if self._t_jpeg == ahora:
                self._t_jpeg += 1.0 / JPEG_FPS
            h, w = frame.shape[:2]
            peq = cv2.resize(frame, (JPEG_ANCHO, round(h * JPEG_ANCHO / w)), interpolation=cv2.INTER_AREA)
            ok, jpg = cv2.imencode(".jpg", peq, [cv2.IMWRITE_JPEG_QUALITY, 72])
            if ok:  # solo en memoria: nunca se escribe en disco
                msg = mensajes.recuadro(jpg.tobytes(), personas, peq.shape[1], peq.shape[0], t_captura)
                with self.lock:
                    self.ultimo_recuadro = (self.ultimo_recuadro[0] + 1, msg)
        self._n += 1
        if ahora - self._t_fps >= 1.0:
            self.estado["vision_fps"] = self._n / (ahora - self._t_fps)
            self._n, self._t_fps = 0, ahora


class MotorVacio(Motor):
    """Sin cámara ni simulación: el cuadro fluye solo."""

    def iterar(self) -> None:
        self.estado["camera"] = "sin cámara"
        self.publicar(time.time(), [], None)
        time.sleep(0.5)


class MotorSimulado(Motor):
    def __init__(self, cfg: dict, n: int):
        super().__init__(cfg)
        from .simulacion import Simulacion
        self.sim = Simulacion(n)
        self.estado.update(camera="ok", device="simulación")
        self._t = time.monotonic()

    def iterar(self) -> None:
        objetivo = self._t + 1 / 30
        espera = objetivo - time.monotonic()
        if espera > 0:
            time.sleep(espera)
        ahora = time.monotonic()
        dt, self._t = ahora - self._t, ahora
        cajas = self.sim.paso(min(dt, 0.1))
        caras = {tid: cara for tid, _c, _b, cara in cajas}
        personas = self.ids.actualizar(ahora, [(tid, c, b) for tid, c, b, _ in cajas])
        for p in personas:
            p.cara = caras.get(p.track_id)
        self.publicar(time.time(), personas, self.sim.imagen(cajas))
