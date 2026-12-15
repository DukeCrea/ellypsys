"""`--simulate N`: personas ficticias que caminan, se cruzan, se paran y salen.

Generan las mismas cajas que daría el detector (coordenadas de cámara, sin espejo) y una
imagen sintética para el recuadro (siluetas, nunca una cámara real).
"""
from __future__ import annotations

import math
import random
from dataclasses import dataclass

import cv2
import numpy as np


@dataclass
class Caminante:
    tid: int
    x: float
    y: float
    tx: float
    ty: float
    vel: float
    altura: float
    estado: str = "camina"        # camina | parada | sale | fuera
    hasta: float = 0.0
    de_espaldas: bool = False
    vx: float = 0.0
    vy: float = 0.0


class Simulacion:
    def __init__(self, n: int, semilla: int = 7, ancho: int = 640, alto: int = 360):
        self.rng = random.Random(semilla)
        self.ancho, self.alto = ancho, alto
        self.sig_tid = 1
        self.gente = [self._nuevo(i, n, entrando=False) for i in range(n)]
        self.t = 0.0

    def _nuevo(self, i: int, n: int, entrando: bool) -> Caminante:
        r = self.rng
        x = (i + 0.5) / max(1, n) if not entrando else r.choice([-0.08, 1.08])
        y = r.uniform(0.55, 0.72)
        c = Caminante(tid=self.sig_tid, x=x, y=y, tx=r.uniform(0.1, 0.9), ty=r.uniform(0.5, 0.75),
                      vel=r.uniform(0.10, 0.28), altura=r.uniform(0.55, 0.75), de_espaldas=r.random() < 0.25)
        self.sig_tid += 1
        return c

    def _objetivo(self, c: Caminante) -> None:
        r = self.rng
        otros = [o for o in self.gente if o is not c and o.estado != "fuera"]
        if otros and r.random() < 0.45:
            # cruzarse: ir hacia el otro lado de alguien
            o = r.choice(otros)
            c.tx = min(0.92, max(0.08, o.x + (0.35 if c.x < o.x else -0.35)))
        else:
            c.tx = r.uniform(0.08, 0.92)
        c.ty = r.uniform(0.5, 0.75)

    def paso(self, dt: float) -> list[tuple[int, tuple[float, float], tuple[float, float, float, float], tuple | None]]:
        self.t += dt
        r = self.rng
        n = len(self.gente)
        for i, c in enumerate(self.gente):
            if c.estado == "fuera":
                if self.t >= c.hasta:
                    self.gente[i] = nuevo = self._nuevo(i, n, entrando=True)
                    self._objetivo(nuevo)
                continue
            if c.estado == "parada":
                c.vx = c.vy = 0.0
                if self.t >= c.hasta:
                    c.estado = "camina"
                    self._objetivo(c)
                continue
            dx, dy = c.tx - c.x, c.ty - c.y
            d = math.hypot(dx, dy)
            if d < 0.02:
                if c.estado == "sale":
                    c.estado, c.hasta = "fuera", self.t + r.uniform(2.0, 5.0)
                    continue
                u = r.random()
                if u < 0.4:
                    c.estado, c.hasta = "parada", self.t + r.uniform(2.0, 5.0)
                elif u < 0.55:
                    c.estado, c.tx = "sale", r.choice([-0.12, 1.12])
                else:
                    self._objetivo(c)
                continue
            # paso suave con algo de vaivén
            v = c.vel * (1 + 0.15 * math.sin(self.t * 5 + c.tid))
            c.vx, c.vy = dx / d * v, dy / d * v
            c.x += c.vx * dt
            c.y += c.vy * dt
        salida = []
        for c in self.gente:
            if c.estado == "fuera" or not (-0.05 < c.x < 1.05):
                continue
            h = c.altura
            w = h * 0.32 * self.alto / self.ancho
            caja = (c.x - w / 2, c.y - h * 0.62, w, h)
            cara = None
            if not c.de_espaldas:
                fw = w * 0.42
                cara = (c.x - fw / 2, caja[1] + h * 0.03, fw, fw * self.ancho / self.alto * 1.15)
            salida.append((c.tid, (c.x, caja[1] + h / 2), caja, cara))
        return salida

    def imagen(self, cajas) -> np.ndarray:
        """Imagen sintética del recuadro (siluetas grises sobre una sala oscura)."""
        W, H = self.ancho, self.alto
        img = np.zeros((H, W, 3), np.uint8)
        img[:] = (38, 34, 30)
        cv2.rectangle(img, (0, int(H * 0.72)), (W, H), (58, 52, 46), -1)
        for _tid, _c, (x, y, w, h), cara in cajas:
            cx = int((x + w / 2) * W)
            top = int(y * H)
            hw = int(w * W / 2)
            cuerpo = (95, 92, 88) if cara is not None else (75, 72, 70)
            cv2.ellipse(img, (cx, top + int(h * H * 0.55)), (hw, int(h * H * 0.42)), 0, 0, 360, cuerpo, -1, cv2.LINE_AA)
            cv2.circle(img, (cx, top + int(h * H * 0.09)), max(3, int(hw * 0.5)), (150, 160, 175) if cara else (60, 55, 50), -1, cv2.LINE_AA)
        return img
