"""Mensajes hacia el navegador. Coordenadas normalizadas 0–1 SIN espejo (el espejo se aplica
una sola vez, en el navegador)."""
from __future__ import annotations

import json
import struct
import time

from .identidad import Persona


def espejo_x(x: float) -> float:
    """Referencia de la transformación que aplica el navegador (no se usa al enviar)."""
    return round(1.0 - x, 10)


def _r(v: float) -> float:
    return round(float(v), 4)


def caja_cara_o_cuerpo(p: Persona) -> tuple[tuple[float, float, float, float], str]:
    """Marco del recuadro: la cara si se ve; si no, la parte alta del cuerpo."""
    if p.cara is not None:
        return p.cara, "cara"
    x, y, w, h = p.caja
    ancho = w * 0.62
    return (x + (w - ancho) / 2, y, ancho, min(h, ancho * 1.25)), "cuerpo"


def tracks(personas: list[Persona], t_captura: float) -> str:
    """t_captura: instante de captura del fotograma, en segundos de época (time.time())."""
    return json.dumps({
        "type": "tracks",
        "t": round(t_captura, 3),
        "people": [{
            "id": p.pid,
            "hex": p.hex,
            "center": [_r(p.centro_f[0]), _r(p.centro_f[1])],
            "velocity": [_r(p.velocidad[0]), _r(p.velocidad[1])],
            "body": [_r(v) for v in p.caja],
            "face": [_r(v) for v in p.cara] if p.cara is not None else None,
        } for p in personas],
    }, separators=(",", ":"))


def recuadro(jpeg: bytes, personas: list[Persona], ancho: int, alto: int, t_captura: float) -> bytes:
    """Mensaje binario: [uint32 n][cabecera JSON][JPEG]. Imagen y marcos siempre alineados."""
    cajas = []
    for p in personas:
        caja, tipo = caja_cara_o_cuerpo(p)
        cajas.append({"id": p.pid, "hex": p.hex, "box": [_r(v) for v in caja], "kind": tipo})
    cab = json.dumps({"t": round(t_captura, 3), "w": ancho, "h": alto, "boxes": cajas}).encode()
    return struct.pack("<I", len(cab)) + cab + jpeg


def estado(**kw) -> str:
    return json.dumps({"type": "status", "t": round(time.time(), 3), **kw})
