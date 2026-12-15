"""Filtro One Euro (Casiez et al., 2012) para posición y velocidad: quieto no tiembla, rápido no se retrasa."""
from __future__ import annotations

import math


def _alfa(cutoff: float, dt: float) -> float:
    tau = 1.0 / (2 * math.pi * cutoff)
    return 1.0 / (1.0 + tau / dt)


class OneEuro:
    def __init__(self, min_cutoff: float = 1.2, beta: float = 3.0, d_cutoff: float = 1.5):
        self.min_cutoff, self.beta, self.d_cutoff = min_cutoff, beta, d_cutoff
        self.reiniciar()

    def reiniciar(self) -> None:
        self.x: float | None = None
        self.anterior: float | None = None
        self.dx = 0.0
        self.t: float | None = None

    def __call__(self, x: float, t: float) -> tuple[float, float]:
        if self.x is None or self.t is None or t <= self.t:
            if self.x is None:
                self.x, self.anterior, self.t = x, x, t
            return self.x, self.dx
        dt = max(1e-3, t - self.t)
        # La velocidad se mide entre muestras reales, sin sumar el retraso del filtro.
        dx = (x - self.anterior) / dt
        self.anterior = x
        self.dx += _alfa(self.d_cutoff, dt) * (dx - self.dx)
        cutoff = self.min_cutoff + self.beta * abs(self.dx)
        self.x += _alfa(cutoff, dt) * (x - self.x)
        self.t = t
        return self.x, self.dx


class OneEuro2D:
    def __init__(self, **kw):
        self.fx, self.fy = OneEuro(**kw), OneEuro(**kw)

    def reiniciar(self) -> None:
        self.fx.reiniciar()
        self.fy.reiniciar()

    def __call__(self, c: tuple[float, float], t: float) -> tuple[tuple[float, float], tuple[float, float]]:
        x, vx = self.fx(c[0], t)
        y, vy = self.fy(c[1], t)
        return (x, y), (vx, vy)
