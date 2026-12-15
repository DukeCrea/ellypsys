"""Instalación explícita de pesos públicos. No se importa al usar la cámara."""
import hashlib
import time

import requests

from . import MODELOS

PESOS = {
    "face_detection_yunet_2023mar.onnx": (
        "https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx",
        "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4"),
    "rf-detr-nano.pth": (
        "https://repo.roboflow.com/rfdetr/nano_coco/checkpoint_best_regular.pth",
        "d8d6b9ee57d4d0ed2b1f305163624712a0532cb7bce0c747317984fc5457440d"),
}


def verificar(ruta, esperado):
    digest = hashlib.sha256()
    with ruta.open("rb") as f:
        for bloque in iter(lambda: f.read(1 << 20), b""):
            digest.update(bloque)
    return digest.hexdigest() == esperado


def preparar_modelos():
    MODELOS.mkdir(exist_ok=True)
    for nombre, (url, esperado) in PESOS.items():
        destino = MODELOS / nombre
        if destino.is_file() and verificar(destino, esperado):
            print(f"Verificado {nombre}")
            continue
        tmp = destino.with_suffix(".part")
        for intento in range(6):
            inicio = tmp.stat().st_size if tmp.exists() else 0
            print(f"Descargando {nombre} desde {inicio // (1 << 20)} MiB…", flush=True)
            try:
                with requests.get(url, headers={"Range": f"bytes={inicio}-"}, stream=True, timeout=90) as r:
                    if r.status_code == 416:
                        tmp.unlink(missing_ok=True)
                        continue
                    r.raise_for_status()
                    if r.status_code == 206 and not r.headers.get("Content-Range", "").startswith(f"bytes {inicio}-"):
                        raise RuntimeError("Respuesta de descarga incompleta")
                    with tmp.open("ab" if r.status_code == 206 else "wb") as f:
                        for bloque in r.iter_content(1 << 20):
                            f.write(bloque)
                if not verificar(tmp, esperado):
                    tmp.unlink()
                    raise RuntimeError(f"No coincide la suma SHA-256 de {nombre}")
                tmp.replace(destino)
                break
            except requests.RequestException as e:
                if intento == 5:
                    raise
                print(e)
                time.sleep(2 * (intento + 1))
