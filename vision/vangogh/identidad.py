"""Identidad ANÓNIMA durante la sesión: persona → ID temporal → HEX.

- Sin reconocimiento facial, sin nombres, sin guardar nada: todo vive en memoria.
- Un HEX no cambia mientras la persona siga en escena.
- Si se pierde menos de 2 s (se cruza, se tapa) conserva su color: si el seguidor la
  recupera con el mismo ID, o aparece un ID nuevo muy cerca de donde se perdió, se
  vuelve a enlazar con la misma persona.
- Dos personas activas (en escena o en su periodo de gracia) nunca comparten HEX.
- Paleta fija de 12; a partir de la 13, se generan tonos lejos de los que están en uso.
"""
from __future__ import annotations

import colorsys
import math
from dataclasses import dataclass, field

from .filtros import OneEuro2D

PALETA = [  # tonos OKLab ≈ 18°, 230°, 95°, 50°, 150°, 291°, 128°, 268°, 178°, 321°, 204°, 356°
    "#FF2D55", "#00C2FF", "#FFD60A", "#FF7A00", "#2EE36B", "#8B5CFF",
    "#A6E81C", "#3A5BFF", "#00E5C7", "#E040FB", "#00D8E8", "#FF4FA0",
]
GRACIA_S = 2.0
RADIO_REENLACE = 0.18  # distancia normalizada máxima para reenlazar un ID nuevo a alguien perdido


# ---------- color ----------
def _lin(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _gam(c: float) -> float:
    c = min(1.0, max(0.0, c))
    return c * 12.92 if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055


def hex_a_oklab(h: str) -> tuple[float, float, float]:
    n = int(h.lstrip("#"), 16)
    r, g, b = (_lin(((n >> s) & 255) / 255) for s in (16, 8, 0))
    l_ = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) ** (1 / 3)
    m_ = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b) ** (1 / 3)
    s_ = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b) ** (1 / 3)
    return (0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_,
            1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_,
            0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_)


def tono(h: str) -> float:
    _, a, b = hex_a_oklab(h)
    return math.degrees(math.atan2(b, a)) % 360


def _oklch_a_hex(L: float, C: float, H: float) -> str:
    """OKLCh → HEX, reduciendo croma hasta caber en sRGB."""
    for _ in range(40):
        a, b = C * math.cos(math.radians(H)), C * math.sin(math.radians(H))
        l_ = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
        m_ = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
        s_ = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3
        rgb = (4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
               -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
               -0.0041960863 * l_ - 0.7034186147 * m_ + 1.7076147010 * s_)
        if all(-1e-4 <= c <= 1 + 1e-4 for c in rgb):
            break
        C *= 0.93
    return "#" + "".join(f"{round(_gam(c) * 255):02X}" for c in rgb)


def diferencia_tono(h1: float, h2: float) -> float:
    d = abs(h1 - h2) % 360
    return min(d, 360 - d)


def generar_color(en_uso: list[str]) -> str:
    """Tono nuevo en el centro del mayor hueco de tonos en uso (persona 13 en adelante)."""
    hs = sorted(tono(h) for h in en_uso)
    if not hs:
        return _oklch_a_hex(0.75, 0.17, 20)
    mejor, centro = -1.0, 0.0
    for i, h in enumerate(hs):
        sig = hs[(i + 1) % len(hs)] + (360 if i == len(hs) - 1 else 0)
        if sig - h > mejor:
            mejor, centro = sig - h, (h + (sig - h) / 2) % 360
    # alterna luminosidad para separar aún más cuando los huecos son pequeños
    L = 0.80 if len(hs) % 2 else 0.68
    hx = _oklch_a_hex(L, 0.19, centro)
    while hx in en_uso:  # extremadamente improbable, pero nunca repetir
        centro = (centro + 7) % 360
        hx = _oklch_a_hex(L, 0.19, centro)
    return hx


# ---------- personas ----------
@dataclass
class Persona:
    pid: int
    hex: str
    track_id: int
    centro: tuple[float, float]
    visto: float
    caja: tuple[float, float, float, float] = (0, 0, 0, 0)
    cara: tuple[float, float, float, float] | None = None
    filtro: OneEuro2D = field(default_factory=OneEuro2D)
    centro_f: tuple[float, float] = (0.0, 0.0)
    velocidad: tuple[float, float] = (0.0, 0.0)
    presente: bool = True
    puesto: int = 0      # posición en la paleta de la obra (se conserva al cambiar de obra)


class Identidades:
    def __init__(self, paleta: list[str] | None = None, gracia: float = GRACIA_S, max_personas: int = 30):
        self.paleta = [h.upper() for h in (paleta or PALETA)]
        self.gracia = gracia
        self.max_personas = max_personas
        self.personas: dict[int, Persona] = {}   # pid → Persona (en escena o en gracia)
        self.por_track: dict[int, int] = {}      # track_id → pid
        self._sig_pid = 1

    def _hex_libre(self) -> tuple[int, str]:
        """Primer puesto libre de la paleta de la obra → (puesto, HEX)."""
        ocupados = {p.puesto for p in self.personas.values()}
        en_uso = [p.hex for p in self.personas.values()]
        puesto = next(i for i in range(len(self.personas) + 1) if i not in ocupados)
        return puesto, self._hex_de_puesto(puesto, en_uso)

    def _hex_de_puesto(self, puesto: int, en_uso: list[str]) -> str:
        if puesto < len(self.paleta) and self.paleta[puesto] not in en_uso:
            return self.paleta[puesto]
        libres = [h for h in self.paleta if h not in en_uso]
        # más personas que colores en la paleta de la obra: tono nuevo lejos de los usados
        return libres[0] if libres else generar_color(en_uso)

    def cambiar_paleta(self, paleta: list[str]) -> None:
        """Nueva obra: cada persona toma el color de su mismo puesto en la paleta nueva."""
        nueva = [h.upper() for h in paleta if h]
        if not nueva or nueva == self.paleta:
            return
        self.paleta = nueva
        en_uso: list[str] = []
        for p in sorted(self.personas.values(), key=lambda q: q.puesto):
            p.hex = self._hex_de_puesto(p.puesto, en_uso)
            en_uso.append(p.hex)

    def actualizar(self, t: float, tracks: list[tuple[int, tuple[float, float], tuple[float, float, float, float]]]
                   ) -> list[Persona]:
        """tracks: [(track_id, (cx, cy), (x, y, w, h))] normalizados y SIN espejo."""
        vistos: set[int] = set()
        nuevos = []
        for p in list(self.personas.values()):
            if t - p.visto >= self.gracia:
                del self.personas[p.pid]
                self.por_track.pop(p.track_id, None)
        for tid, c, caja in tracks:
            pid = self.por_track.get(tid)
            if pid is not None and pid in self.personas:
                self._refrescar(self.personas[pid], tid, c, caja, t)
                vistos.add(pid)
            else:
                nuevos.append((tid, c, caja))
        # Un cambio de ID puede ocurrir de un fotograma al siguiente sin cajas vacías.
        for p in self.personas.values():
            if p.pid not in vistos:
                p.presente = False
        # IDs nuevos: ¿son alguien que se perdió hace < 2 s y estaba cerca?
        for tid, c, caja in nuevos:
            if len(vistos) >= self.max_personas:
                break
            perdidas = [p for p in self.personas.values() if p.pid not in vistos and not p.presente
                        and t - p.visto < self.gracia]
            cand = min(perdidas, key=lambda p: math.dist(p.centro, c), default=None)
            if cand is not None and math.dist(cand.centro, c) < RADIO_REENLACE + 0.25 * (t - cand.visto):
                self.por_track.pop(cand.track_id, None)
                self._refrescar(cand, tid, c, caja, t)
                vistos.add(cand.pid)
                continue
            puesto, hx = self._hex_libre()
            p = Persona(pid=self._sig_pid, hex=hx, puesto=puesto, track_id=tid, centro=c, visto=t, caja=caja)
            self._sig_pid += 1
            self.personas[p.pid] = p
            self._refrescar(p, tid, c, caja, t)
            vistos.add(p.pid)
        return [p for p in self.personas.values() if p.presente]

    def _refrescar(self, p: Persona, tid: int, c, caja, t: float) -> None:
        p.track_id = tid
        self.por_track[tid] = p.pid
        if math.dist(p.centro, c) > 0.2:
            p.filtro.reiniciar()  # salto grande: recolocar sin arrastrar el filtro
        p.centro, p.caja, p.visto, p.presente = c, caja, t, True
        p.centro_f, p.velocidad = p.filtro(c, t)

    def reiniciar(self) -> None:
        self.personas.clear()
        self.por_track.clear()
