"""Punto de entrada: `python -m vangogh <orden>`.

    preparar-obras                    descarga las obras una vez y calcula sus campos
    iniciar [--simulate N | --video archivo.mp4 | --camara I | --sin-camara] [--sin-navegador]
    camaras                           lista las cámaras disponibles
"""
from __future__ import annotations

import argparse
import platform
import shutil
import subprocess
import sys
import webbrowser

from . import OBRA, OBRAS, RAIZ


def abrir_navegador(url: str) -> None:
    """Abre el visor a pantalla completa en una ventana propia de Chrome (si existe)."""
    perfil = RAIZ / ".perfil-navegador"
    banderas = [f"--user-data-dir={perfil}", "--kiosk", "--no-first-run", "--no-default-browser-check",
                "--disable-session-crashed-bubble", "--autoplay-policy=no-user-gesture-required", url]
    so = platform.system()
    candidatos = []
    if so == "Darwin":
        candidatos = ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
                      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
                      "/Applications/Chromium.app/Contents/MacOS/Chromium"]
    elif so == "Windows":
        candidatos = [r"C:\Program Files\Google\Chrome\Application\chrome.exe",
                      r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"]
    else:
        candidatos = [shutil.which(n) or "" for n in ("google-chrome", "chromium", "chromium-browser")]
    from pathlib import Path
    for c in candidatos:
        if c and Path(c).exists():
            subprocess.Popen([c, *banderas], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return
    webbrowser.open(url)


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="vangogh", description="Van Gogh Vivo")
    sub = ap.add_subparsers(dest="orden", required=True)
    sub.add_parser("preparar-obras", help="Descarga las obras (una vez) y calcula su campo de pinceladas")
    sub.add_parser("preparar-modelos", help="Descarga y verifica RF-DETR Nano y YuNet")
    sub.add_parser("camaras", help="Lista las cámaras disponibles")
    i = sub.add_parser("iniciar", help="Arranca visión + visor")
    g = i.add_mutually_exclusive_group()
    g.add_argument("--simulate", type=int, metavar="N", help="N personas ficticias (sin cámara)")
    g.add_argument("--video", metavar="ARCHIVO", help="usa un vídeo en lugar de la cámara")
    g.add_argument("--sin-camara", action="store_true", help="solo el cuadro, sin personas")
    g.add_argument("--camara", type=int, metavar="I", help="índice de cámara (ver: camaras)")
    i.add_argument("--sin-navegador", action="store_true", help="no abrir el navegador")
    a = ap.parse_args(argv)

    if a.orden == "preparar-obras":
        from .obras import preparar_obras
        preparar_obras(OBRAS)
        return
    if a.orden == "preparar-modelos":
        from .modelos import preparar_modelos
        preparar_modelos()
        return
    if a.orden == "camaras":
        from .camara import listar_camaras
        for idx, nombre in listar_camaras():
            print(f"  [{idx}] {nombre}")
        return

    from .config import cargar
    from .obras import asegurar_paleta
    cfg = cargar()
    if a.simulate is not None and not 0 <= a.simulate <= int(cfg["max_personas"]):
        ap.error(f"--simulate debe estar entre 0 y {cfg['max_personas']}")
    if a.video is not None:
        from pathlib import Path
        if not Path(a.video).is_file():
            ap.error(f"No existe el vídeo local {a.video}")
    if not (OBRAS / "indice.json").exists():
        sys.exit("No hay obras preparadas. Ejecuta primero:  ./arrancar.sh preparar-obras")
    cfg["paleta"] = asegurar_paleta(OBRAS / OBRA)

    if a.simulate:
        from .motor import MotorSimulado
        motor = MotorSimulado(cfg, a.simulate)
    elif a.sin_camara or a.simulate == 0:
        from .motor import MotorVacio
        motor = MotorVacio(cfg)
    else:
        from .vision import MotorVision
        if a.camara is not None:
            cfg["camara"]["indice"] = a.camara
        motor = MotorVision(cfg, video=a.video)
    from .servidor import servir
    servir(motor, cfg, None if a.sin_navegador else abrir_navegador)


if __name__ == "__main__":
    main(sys.argv[1:])
