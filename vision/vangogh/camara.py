"""Entrada UVC o vídeo local. Solo se conserva la imagen más reciente en memoria."""
from __future__ import annotations

import platform
import subprocess
import threading
import time
from pathlib import Path

import cv2


def listar_camaras() -> list[tuple[int, str]]:
    if platform.system() == "Darwin":
        # El backend AVFoundation de OpenCV ordena por uniqueID, no por el nombre.
        swift = """import AVFoundation
let ds = AVCaptureDevice.devices(for:.video) + AVCaptureDevice.devices(for:.muxed)
for d in ds.sorted(by: { $0.uniqueID < $1.uniqueID }) { print(d.localizedName) }"""
        r = subprocess.run(["swift", "-suppress-warnings", "-"], input=swift,
                           capture_output=True, text=True, timeout=20, check=True)
        return list(enumerate(r.stdout.splitlines()))
    if platform.system() == "Linux":
        return [(int(p.name[5:]), (p / "name").read_text().strip())
                for p in sorted(Path("/sys/class/video4linux").glob("video*"))]
    salida = []
    for i in range(10):
        cap = cv2.VideoCapture(i)
        if cap.isOpened():
            salida.append((i, f"Cámara {i}"))
        cap.release()
    return salida


def elegir(cfg: dict) -> int | None:
    if cfg.get("indice") is not None:
        return int(cfg["indice"])
    nombre = cfg.get("nombre_contiene", "").casefold()
    disponibles = listar_camaras()
    for i, cam in disponibles:
        if any(s in cam.casefold() for s in ([nombre] if nombre else ["osmo", "dji"])):
            return i
    return None


class Captura(threading.Thread):
    def __init__(self, cfg: dict, video: str | None, parar: threading.Event):
        super().__init__(daemon=True, name="captura")
        self.cfg, self.video, self.parar = cfg, video, parar
        self.nuevo = threading.Event()
        self.ultimo = None
        self.estado = "iniciando"

    def run(self):
        while not self.parar.is_set():
            cap = None
            try:
                origen = self.video or elegir(self.cfg)
                if origen is None:
                    self.estado = "esperando DJI"
                else:
                    cap = cv2.VideoCapture(origen)
                    if cap.isOpened():
                        self._leer(cap)
                    self.estado = "reconectando"
            except (OSError, cv2.error, subprocess.SubprocessError) as e:
                self.estado = "error de captura"
                print(e, flush=True)
            finally:
                self.ultimo = None
                if cap is not None:
                    cap.release()
            self.parar.wait(1.5)

    def _leer(self, cap):
        if not self.video:
            for clave, prop in [("ancho", cv2.CAP_PROP_FRAME_WIDTH), ("alto", cv2.CAP_PROP_FRAME_HEIGHT),
                                ("fps", cv2.CAP_PROP_FPS)]:
                cap.set(prop, self.cfg[clave])
            cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        periodo = 1 / (cap.get(cv2.CAP_PROP_FPS) or 30)
        t = time.monotonic()
        while not self.parar.is_set():
            ok, frame = cap.read()
            if not ok:
                if self.video and cap.get(cv2.CAP_PROP_POS_FRAMES) > 0 and cap.set(cv2.CAP_PROP_POS_FRAMES, 0):
                    continue
                break
            self.estado = "ok"
            self.ultimo = (time.time(), time.monotonic(), frame)
            self.nuevo.set()
            if self.video:
                t += periodo
                self.parar.wait(max(0, t - time.monotonic()))
