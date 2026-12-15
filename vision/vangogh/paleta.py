"""Paleta de cada obra: los colores de las personas salen SOLO del propio cuadro.

1. Se pasan los píxeles a OKLab y se descartan los casi negros, casi blancos y grises
   (no servirían para reconocer a nadie).
2. k-means en OKLab agrupa los colores del cuadro.
3. De cada grupo se toma un color REAL de la pintura: la mediana de sus píxeles más cromáticos.
4. Selección voraz: cada color nuevo es el más alejado de los ya elegidos (con peso extra al
   tono), así las primeras personas reciben los colores más distinguibles entre sí.
"""
from __future__ import annotations

import numpy as np

N_PALETA = 12
N_RESERVA = 12


def _srgb_a_oklab(rgb: np.ndarray) -> np.ndarray:
    c = rgb.astype(np.float64) / 255.0
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929],
                   [0.2119034982, 0.6806995451, 0.1073969566],
                   [0.0883024619, 0.2817188376, 0.6299787005]])
    M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468],
                   [1.9779984951, -2.4285922050, 0.4505937099],
                   [0.0259040371, 0.7827717662, -0.8086757660]])
    return np.cbrt(c @ M1.T) @ M2.T


def _distancia(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """Distancia OKLab con más peso en a/b (tono y croma) que en L."""
    d = a - b
    return np.sqrt(0.5 * d[..., 0] ** 2 + 1.6 * (d[..., 1] ** 2 + d[..., 2] ** 2))


def extraer_paleta(rgb: np.ndarray, n: int = N_PALETA + N_RESERVA, semilla: int = 0) -> list[str]:
    """rgb: uint8 (h, w, 3). Devuelve hasta `n` HEX reales del cuadro, ordenados por distinguibilidad."""
    h, w = rgb.shape[:2]
    paso = max(1, int(np.sqrt(h * w / 160_000)))
    px = rgb[::paso, ::paso].reshape(-1, 3)
    lab = _srgb_a_oklab(px)
    C = np.hypot(lab[:, 1], lab[:, 2])
    utiles = (lab[:, 0] > 0.38) & (lab[:, 0] < 0.93) & (C > max(0.035, np.percentile(C, 35)))
    if utiles.sum() < 500:  # cuadro casi monocromo: relajar
        utiles = (lab[:, 0] > 0.25) & (lab[:, 0] < 0.96)
    lab, px, C = lab[utiles], px[utiles], C[utiles]

    # k-means en OKLab (espacio ponderado)
    rng = np.random.default_rng(semilla)
    k = min(32, len(lab))
    X = lab * np.array([0.7, 1.26, 1.26])
    cent = X[rng.choice(len(X), k, replace=False)]
    for _ in range(25):
        etiq = np.argmin(((X[:, None, :] - cent[None]) ** 2).sum(-1), axis=1)
        nuevo = np.array([X[etiq == j].mean(0) if np.any(etiq == j) else cent[j] for j in range(k)])
        if np.allclose(nuevo, cent, atol=1e-5):
            break
        cent = nuevo

    # representante real de cada grupo: mediana de su decil más cromático
    cands, pesos = [], []
    for j in range(k):
        sel = etiq == j
        if sel.sum() < max(20, len(X) * 0.002):
            continue
        cj = C[sel]
        top = cj >= np.percentile(cj, 80)
        rep = np.median(px[sel][top], axis=0).round().astype(np.uint8)
        cands.append(rep)
        pesos.append(sel.sum())
    cands = np.array(cands)
    cl = _srgb_a_oklab(cands)
    cc = np.hypot(cl[:, 1], cl[:, 2])
    pesos = np.array(pesos, dtype=float)

    # selección voraz: primero el más cromático y abundante, luego siempre el más lejano
    orden = [int(np.argmax(cc ** 1.5 * np.sqrt(pesos / pesos.max())))]
    while len(orden) < min(n, len(cands)):
        dmin = np.min(np.stack([_distancia(cl, cl[i]) for i in orden]), axis=0)
        # el croma pesa mucho: un color apagado apenas se distingue al teñir
        puntuacion = dmin * (0.25 + cc / cc.max()) ** 1.5 * (0.7 + 0.3 * np.sqrt(pesos / pesos.max()))
        puntuacion[orden] = -1
        orden.append(int(np.argmax(puntuacion)))
    hexes = []
    for i in orden:
        hx = "#%02X%02X%02X" % tuple(int(v) for v in cands[i])
        if hx not in hexes:
            hexes.append(hx)
    return hexes
