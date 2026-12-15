"""Campo de pinceladas de una pintura.

Port a NumPy/Python de `analyzeImage` + `orientField` de
https://github.com/Ch3225/flowing-starry-night (MIT, ver THIRD_PARTY_NOTICES.md),
sin flechas guía:

1. Sobel sobre la luminosidad → tensor de estructura suavizado → tangente de la
   pincelada (vector propio menor) y su claridad (coherencia).
2. La tangente es axial (+t y −t son la misma línea). Un clustering aglomerativo
   con signo une parches vecinos por la evidencia acumulada en su frontera, de
   modo que un remolino entero gire hacia el mismo lado.
3. Suavizado ligero del campo ya dirigido y codificación RGBA:
   R,G = dirección (x, y en coordenadas de imagen, y hacia abajo) · B = velocidad.
"""
from __future__ import annotations

import heapq

import numpy as np

CBLUR, CSIG, ALP = 1, 0.002, 4.0
CELDA = 4  # píxeles por celda del campo


def _box_blur(a: np.ndarray, r: int) -> np.ndarray:
    """Desenfoque de caja separable con borde replicado (igual que el original)."""
    k = 2 * r + 1
    p = np.pad(a, ((0, 0), (r, r)), mode="edge")
    c = np.cumsum(np.pad(p, ((0, 0), (1, 0))), axis=1)
    a = (c[:, k:] - c[:, :-k]) / k
    p = np.pad(a, ((r, r), (0, 0)), mode="edge")
    c = np.cumsum(np.pad(p, ((1, 0), (0, 0))), axis=0)
    return (c[k:, :] - c[:-k, :]) / k


def analizar(rgb: np.ndarray) -> dict:
    """rgb: uint8 (h, w, 3). Devuelve tangentes, confianza y color regional por celda."""
    h, w = rgb.shape[:2]
    px = rgb.astype(np.float32) / 255.0
    L = 0.299 * px[..., 0] + 0.587 * px[..., 1] + 0.114 * px[..., 2]
    P = np.pad(L, 1, mode="edge")
    gx = (P[:-2, 2:] + 2 * P[1:-1, 2:] + P[2:, 2:]) - (P[:-2, :-2] + 2 * P[1:-1, :-2] + P[2:, :-2])
    gy = (P[2:, :-2] + 2 * P[2:, 1:-1] + P[2:, 2:]) - (P[:-2, :-2] + 2 * P[:-2, 1:-1] + P[:-2, 2:])
    Jxx, Jyy, Jxy = gx * gx, gy * gy, gx * gy
    r = max(2, round(min(w, h) * 0.006))
    for _ in range(3):
        Jxx, Jyy, Jxy = _box_blur(Jxx, r), _box_blur(Jyy, r), _box_blur(Jxy, r)
    e_mean = float((Jxx + Jyy).ravel()[::7].mean()) + 1e-6

    F = CELDA
    ys = np.minimum(np.arange(0, h, F), h - 1)
    xs = np.minimum(np.arange(0, w, F), w - 1)
    H, W = len(ys), len(xs)
    a, b, c = Jxx[np.ix_(ys, xs)], Jyy[np.ix_(ys, xs)], Jxy[np.ix_(ys, xs)]
    diff = np.sqrt((a - b) ** 2 + 4 * c * c)
    s = a + b
    phi = 0.5 * np.arctan2(2 * c, a - b)
    tx, ty = -np.sin(phi), np.cos(phi)
    conf = (diff / (s + 1e-6)) * np.sqrt(np.minimum(1.0, s / (e_mean * 2.5)))
    col = px[np.ix_(ys, xs)]
    cr, cg, cb = col[..., 0], col[..., 1], col[..., 2]
    for _ in range(2):
        cr, cg, cb = _box_blur(cr, CBLUR), _box_blur(cg, CBLUR), _box_blur(cb, CBLUR)
    return dict(W=W, H=H, tx=tx.ravel(), ty=ty.ravel(), conf=conf.ravel(),
                cr=cr.ravel(), cg=cg.ravel(), cb=cb.ravel())


def orientar(base: dict) -> tuple[np.ndarray, float]:
    """Convierte el campo axial en un campo dirigido. Devuelve (RGBA uint8 H×W×4, nitidez media)."""
    W, H = base["W"], base["H"]
    M = W * H
    tx, ty, conf = base["tx"].copy(), base["ty"].copy(), base["conf"]
    cr, cg, cb = base["cr"], base["cg"], base["cb"]

    # aristas vectorizadas: vecindad 4 + anillo más lejano (como NBR=2)
    idx = np.arange(M).reshape(H, W)
    ea, eb, ef = [], [], []
    for ox, oy, f in [(1, 0, 1.0), (0, 1, 1.0), (1, 1, .7), (-1, 1, .7), (2, 0, .5), (0, 2, .5)]:
        x0, x1 = max(0, -ox), W - max(0, ox)
        A = idx[0:H - oy, x0:x1].ravel()
        B = idx[oy:H, x0 + ox:x1 + ox].ravel()
        ea.append(A); eb.append(B); ef.append(np.full(A.shape, f))
    A, B, f = np.concatenate(ea), np.concatenate(eb), np.concatenate(ef)
    d = tx[A] * tx[B] + ty[A] * ty[B]
    dc = (cr[A] - cr[B]) ** 2 + (cg[A] - cg[B]) ** 2 + (cb[A] - cb[B]) ** 2
    e = f * (0.02 + np.minimum(conf[A], conf[B])) * np.sign(d) * np.abs(d) ** ALP * np.exp(-dc / CSIG)

    adj: list[dict | None] = [dict() for _ in range(M)]
    for a_, b_, v in zip(A.tolist(), B.tolist(), e.tolist()):
        adj[a_][b_] = v
        adj[b_][a_] = v
    root = list(range(M))
    sgn = np.ones(M, dtype=np.int8)
    members: list[list[int] | None] = [[k] for k in range(M)]
    heap = [(-abs(v), a_, b_) for a_, b_, v in zip(A.tolist(), B.tolist(), e.tolist())]
    heapq.heapify(heap)
    while heap:
        pr, a0, b0 = heapq.heappop(heap)
        if root[a0] != a0 or root[b0] != b0:
            continue
        ev = adj[a0].get(b0)
        if ev is None or -abs(ev) != pr:
            continue
        Aa, Bb = (a0, b0) if len(members[a0]) <= len(members[b0]) else (b0, a0)
        s = -1 if ev < 0 else 1
        mA = members[Aa]
        if s < 0:
            sgn[mA] *= -1
        for c_ in mA:
            root[c_] = Bb
        members[Bb].extend(mA)
        members[Aa] = None
        adjB = adj[Bb]
        adjB.pop(Aa, None)
        for C, eAC in adj[Aa].items():
            if C == Bb:
                continue
            v = adjB.get(C, 0.0) + s * eAC
            adjB[C] = v
            adjC = adj[C]
            adjC.pop(Aa, None)
            adjC[Bb] = v
            heapq.heappush(heap, (-abs(v), Bb, C) if Bb < C else (-abs(v), C, Bb))
        adj[Aa] = None

    flip = sgn < 0
    tx[flip] *= -1
    ty[flip] *= -1
    b0 = 0.2 + conf
    vx = (tx * b0).reshape(H, W)
    vy = (ty * b0).reshape(H, W)
    for _ in range(2):
        vx, vy = _box_blur(vx, 1), _box_blur(vy, 1)
    # sin flechas: la mitad superior (el cielo) deriva de izquierda a derecha
    flip_all = -1.0 if vx[: H // 2].sum() < 0 else 1.0
    m = np.hypot(vx, vy) + 1e-6
    ux, uy = flip_all * vx / m, flip_all * vy / m
    ref = (0.2 + conf).reshape(H, W)
    speed = np.minimum(1.0, 0.15 + 0.85 * conf.reshape(H, W)) * np.minimum(1.0, 1.25 * m / ref)
    out = np.empty((H, W, 4), dtype=np.uint8)
    out[..., 0] = np.clip(ux * 127.5 + 127.5, 0, 255)
    out[..., 1] = np.clip(uy * 127.5 + 127.5, 0, 255)
    out[..., 2] = np.clip(speed * 255, 0, 255)
    out[..., 3] = 255
    return out, float(np.mean(conf))


def nitidez_pincelada(rgb: np.ndarray) -> float:
    """Puntuación rápida de lo marcada que está la pincelada (para elegir obras)."""
    return float(np.mean(analizar(rgb)["conf"]))


def calcular_campo(rgb: np.ndarray, lado_max: int = 1280) -> np.ndarray:
    """Analiza a ≤1280 px (como el original) y devuelve el campo RGBA por celdas."""
    from PIL import Image

    h, w = rgb.shape[:2]
    s = min(1.0, lado_max / max(w, h))
    if s < 1.0:
        rgb = np.asarray(Image.fromarray(rgb).resize((max(8, round(w * s)), max(8, round(h * s))), Image.LANCZOS))
    campo, _ = orientar(analizar(rgb))
    return campo
