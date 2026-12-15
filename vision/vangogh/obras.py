"""`preparar-obras`: descarga las pinturas UNA sola vez y calcula su campo de pinceladas.

Salida en `obras/`:
    obras/indice.json                 orden de las obras (← →)
    obras/<clave>/imagen.jpg          ≤ 2560 px de lado largo
    obras/<clave>/campo.png           campo de pinceladas (RGBA, ver campo.py)
    obras/<clave>/meta.json           título, año, museo, enlace, licencia, encuadre

Durante el uso NO se llama a ninguna API: el visor solo lee estos archivos.
"""
from __future__ import annotations

import io
import json
import time
from pathlib import Path

import numpy as np
import requests
from PIL import Image

from . import OBRA
from .campo import calcular_campo, nitidez_pincelada
from .paleta import N_PALETA, extraer_paleta

MET_BUSQUEDA = ("https://collectionapi.metmuseum.org/public/collection/v1.1/search"
                "?q=Vincent%20van%20Gogh&artistOrCulture=true&hasImages=true")
MET_FICHA = "https://collectionapi.metmuseum.org/public/collection/v1/objects/{}"
WIKI_API = "https://commons.wikimedia.org/w/api.php"
UA = {"User-Agent": "VanGoghVivo/0.1 (instalacion artistica local)"}
LADO_MAX = 2560

INICIALES = [436535, 437980]  # Wheat Field with Cypresses, Cypresses
EXTRAS_MET = 5                # otras pinturas de la búsqueda, por pincelada más marcada
WIKIMEDIA = [
    dict(clave="noche-estrellada", archivo="Van Gogh - Starry Night - Google Art Project.jpg",
         titulo="The Starry Night", titulo_es="La noche estrellada", anio="1889",
         museo="The Museum of Modern Art, Nueva York",
         enlace="https://commons.wikimedia.org/wiki/File:Van_Gogh_-_Starry_Night_-_Google_Art_Project.jpg"),
    dict(clave="noche-estrellada-rodano", archivo="Starry Night Over the Rhone.jpg",
         titulo="Starry Night Over the Rhône", titulo_es="Noche estrellada sobre el Ródano", anio="1888",
         museo="Musée d'Orsay, París",
         enlace="https://commons.wikimedia.org/wiki/File:Starry_Night_Over_the_Rhone.jpg"),
]
# Punto de encuadre (cover) por obra: [x, y] de 0 a 1 dentro del cuadro.
ENCUADRE = {"met-436535": [0.5, 0.42], "met-437980": [0.5, 0.35], "noche-estrellada": [0.5, 0.45]}

_ultima = 0.0


def _get(url: str, **kw) -> requests.Response:
    """GET con reintentos y límite amable (muy por debajo de 80 peticiones/s)."""
    global _ultima
    for intento in range(4):
        espera = 0.06 - (time.monotonic() - _ultima)
        if espera > 0:
            time.sleep(espera)
        _ultima = time.monotonic()
        try:
            r = requests.get(url, headers=UA, timeout=60, **kw)
            if r.status_code == 200:
                return r
            if r.status_code in (403, 429, 500, 502, 503):
                time.sleep(1.5 * (intento + 1))
                continue
            r.raise_for_status()
        except requests.RequestException:
            if intento == 3:
                raise
            time.sleep(1.5 * (intento + 1))
    raise RuntimeError(f"No se pudo descargar {url}")


def es_valida(f: dict) -> bool:
    """Regla de aceptación del Met."""
    return (f.get("isPublicDomain") is True
            and f.get("artistDisplayName") == "Vincent van Gogh"
            and bool(f.get("primaryImage"))
            and f.get("classification") == "Paintings")


def _reducir(img: Image.Image, lado: int = LADO_MAX) -> Image.Image:
    img = img.convert("RGB")
    s = min(1.0, lado / max(img.size))
    if s < 1.0:
        img = img.resize((round(img.width * s), round(img.height * s)), Image.LANCZOS)
    return img


def recortar_bordes(img: Image.Image, margen: float = 0.012) -> Image.Image:
    """Quita el fondo oscuro de la fotografía y el canto de la tela que rodean la pintura."""
    a = np.asarray(img.convert("L"), dtype=np.float32)
    h, w = a.shape
    claro = a > 24
    cols = np.where(claro.mean(0) > 0.6)[0]
    filas = np.where(claro.mean(1) > 0.6)[0]
    if len(cols) < w * 0.5 or len(filas) < h * 0.5:
        return img
    x0, x1, y0, y1 = cols[0], cols[-1] + 1, filas[0], filas[-1] + 1
    if x0 == 0 and y0 == 0 and x1 == w and y1 == h:
        return img  # sin marco: no se recorta nada
    mx, my = round((x1 - x0) * margen), round((y1 - y0) * margen)
    return img.crop((x0 + mx, y0 + my, x1 - mx, y1 - my))


def _guardar(dest: Path, img: Image.Image, meta: dict) -> None:
    dest.mkdir(parents=True, exist_ok=True)
    img = _reducir(recortar_bordes(img.convert("RGB")))
    t0 = time.perf_counter()
    campo = calcular_campo(np.asarray(img))
    colores = extraer_paleta(np.asarray(img))
    meta = {**meta, "ancho": img.width, "alto": img.height,
            "paleta": colores[:N_PALETA], "paleta_reserva": colores[N_PALETA:],
            "campo": {"ancho": campo.shape[1], "alto": campo.shape[0]},
            "encuadre": meta.get("encuadre") or ENCUADRE.get(dest.name, [0.5, 0.5]), "recortado": True}
    img.save(dest / "imagen.jpg", quality=92)
    Image.fromarray(campo, "RGBA").save(dest / "campo.png")
    (dest / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2))
    print(f"  ✓ {meta['titulo']} ({img.width}×{img.height}, campo {campo.shape[1]}×{campo.shape[0]}, "
          f"{time.perf_counter() - t0:.1f} s)")


def _actualizar_local(dest: Path) -> None:
    """Obras descargadas con una versión anterior: recorta y recalcula sin volver a descargar."""
    m = dest / "meta.json"
    if (dest / "campo.png").exists() and m.exists():
        meta = json.loads(m.read_text())
        if not meta.get("recortado"):
            print(f"→ Recortando bordes de {meta['titulo']}")
            meta.pop("encuadre", None)
            _guardar(dest, Image.open(dest / "imagen.jpg"), meta)
        elif not meta.get("paleta"):
            asegurar_paleta(dest)


def asegurar_paleta(dest: Path) -> list[str]:
    """Paleta de la obra (12 + reserva). Se calcula sin red si falta en meta.json."""
    m = dest / "meta.json"
    meta = json.loads(m.read_text())
    if not meta.get("paleta"):
        colores = extraer_paleta(np.asarray(Image.open(dest / "imagen.jpg").convert("RGB")))
        meta["paleta"], meta["paleta_reserva"] = colores[:N_PALETA], colores[N_PALETA:]
        m.write_text(json.dumps(meta, ensure_ascii=False, indent=2))
    return meta["paleta"] + meta.get("paleta_reserva", [])


def _obra_met(f: dict, raiz: Path) -> str:
    clave = f"met-{f['objectID']}"
    dest = raiz / clave
    _actualizar_local(dest)
    if not (dest / "campo.png").exists():
        print(f"→ Met {f['objectID']}: {f['title']}")
        img = Image.open(io.BytesIO(_get(f["primaryImage"]).content))
        _guardar(dest, img, dict(
            clave=clave, fuente="met", objectID=f["objectID"], titulo=f["title"], anio=f["objectDate"],
            artista=f["artistDisplayName"], museo="The Metropolitan Museum of Art, Nueva York",
            enlace=f["objectURL"], licencia="Dominio público (Met Open Access, CC0)"))
    return clave


def _obra_wikimedia(o: dict, raiz: Path) -> str:
    dest = raiz / o["clave"]
    _actualizar_local(dest)
    if not all((dest / f).is_file() for f in ("campo.png", "meta.json", "imagen.jpg")):
        print(f"→ Wikimedia: {o['titulo']}")
        q = _get(WIKI_API, params=dict(action="query", titles="File:" + o["archivo"], prop="imageinfo",
                                       iiprop="url|extmetadata", iiurlwidth=LADO_MAX, format="json")).json()
        info = next(iter(q["query"]["pages"].values()))["imageinfo"][0]
        lic = info.get("extmetadata", {}).get("LicenseShortName", {}).get("value", "")
        if "public domain" not in lic.lower():
            raise RuntimeError(f"{o['archivo']} no figura como dominio público ({lic})")
        try:
            img = Image.open(io.BytesIO(_get(info.get("thumburl") or info["url"]).content))
        except requests.HTTPError:
            # Algunos originales (p. ej. La noche estrellada, 44 567 px) son demasiado grandes para que
            # Wikimedia genere miniaturas: se descarga el original una vez y se reduce en local.
            img = _descargar_y_reducir(info["url"], raiz)
        meta = {k: v for k, v in o.items() if k != "archivo"}
        _guardar(dest, img, dict(meta, fuente="wikimedia", archivo=o["archivo"], artista="Vincent van Gogh",
                                 licencia="Dominio público (Wikimedia Commons)"))
    return o["clave"]


def _descargar_y_reducir(url: str, raiz: Path) -> Image.Image:
    """Descarga reanudable (si se corta, continúa donde se quedó) y reducción local."""
    tmp = raiz / ".descarga.tmp"
    print("  (original muy grande: descargándolo una sola vez, puede tardar unos minutos)")
    url = url.split("?")[0]
    total = 0
    for intento in range(8):
        hecho = tmp.stat().st_size if tmp.exists() else 0
        cab = dict(UA, Range=f"bytes={hecho}-") if hecho else UA
        try:
            with requests.get(url, headers=cab, stream=True, timeout=120) as r:
                if r.status_code == 416:  # ya estaba completo
                    break
                r.raise_for_status()
                if hecho and r.status_code != 206:  # el servidor no reanuda: empezar de cero
                    hecho = 0
                    tmp.unlink(missing_ok=True)
                total = hecho + int(r.headers.get("content-length", 0))
                with open(tmp, "ab") as f:
                    sig = hecho + (50 << 20)
                    for trozo in r.iter_content(1 << 20):
                        f.write(trozo)
                        hecho += len(trozo)
                        if hecho >= sig:
                            print(f"    {hecho / total:4.0%}", flush=True)
                            sig += 50 << 20
            if not total or tmp.stat().st_size >= total:
                break
        except requests.RequestException as e:
            print(f"    conexión cortada ({type(e).__name__}), reanudando…", flush=True)
            time.sleep(2 * (intento + 1))
    else:
        raise RuntimeError("No se pudo completar la descarga; vuelve a ejecutar preparar-obras para reanudarla")
    try:
        limite = Image.MAX_IMAGE_PIXELS
        Image.MAX_IMAGE_PIXELS = None  # imagen gigante de confianza (Wikimedia), se decodifica a escala
        with Image.open(tmp) as im:
            im.draft("RGB", (im.width // 8, im.height // 8))
            img = _reducir(im)
    finally:
        Image.MAX_IMAGE_PIXELS = limite
    tmp.unlink(missing_ok=True)
    return img


def preparar_obras(raiz: Path) -> None:
    """Instalación de una sola obra. No recorre el resto de la biblioteca de disco."""
    raiz.mkdir(parents=True, exist_ok=True)
    ficha = next(o for o in WIKIMEDIA if o["clave"] == OBRA)
    _obra_wikimedia(ficha, raiz)
    (raiz / "indice.json").write_text(json.dumps({"obras": [OBRA]}, indent=2))
    print("Lista La noche estrellada (1889)")
