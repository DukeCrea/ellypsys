"""Lectura de config.json con valores por defecto (ver README para cada opción)."""
from __future__ import annotations

import json
from pathlib import Path

from . import CONFIG
from .identidad import PALETA

POR_DEFECTO = {
    "obra_inicial": 436535,
    "cambio_automatico_min": 0,
    "fuerza_tinte": 0.85,
    "camara": {"indice": None, "nombre_contiene": "", "ancho": 1280, "alto": 720, "fps": 30},
    "resolucion_analisis": 640,
    "modelo": "nano",
    "seguidor": "bytetrack",
    "paleta": PALETA,
    "recuadro_ancho": 0.24,
    "intensidad": 1.0,
    "disipacion": 1.0,
    "velocidad": 0.4,
    "max_personas": 12,
    "espejo": True,
    "modo_inicial": "obra",
    "puerto": 8766,
}


def cargar(ruta: Path = CONFIG) -> dict:
    cfg = json.loads(json.dumps(POR_DEFECTO))
    if ruta.exists():
        datos = json.loads(ruta.read_text(encoding="utf-8"))
        for k, v in datos.items():
            if isinstance(v, dict) and isinstance(cfg.get(k), dict):
                cfg[k].update(v)
            else:
                cfg[k] = v
    return cfg
