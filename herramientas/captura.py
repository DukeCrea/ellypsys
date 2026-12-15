"""Capturas del visor para revisar cada fase (usa el Chrome instalado, en modo headless).

uv run --project vision python herramientas/captura.py URL salida.png [--espera S] [--teclas "v,ArrowRight"] [--serie N --cada S]
"""
import argparse
import asyncio
import json

from playwright.async_api import async_playwright


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("url")
    ap.add_argument("salida")
    ap.add_argument("--espera", type=float, default=4)
    ap.add_argument("--ancho", type=int, default=1920)
    ap.add_argument("--alto", type=int, default=1080)
    ap.add_argument("--teclas", default="")
    ap.add_argument("--serie", type=int, default=1)
    ap.add_argument("--cada", type=float, default=1)
    a = ap.parse_args()
    async with async_playwright() as p:
        b = await p.chromium.launch(channel="chrome", headless=True,
                                    args=["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist",
                                          "--enable-unsafe-swiftshader"])
        pg = await b.new_page(viewport={"width": a.ancho, "height": a.alto}, device_scale_factor=1)
        pg.on("console", lambda m: print("[consola]", m.text) if m.type in ("error", "warning") else None)
        pg.on("pageerror", lambda e: print("[error]", e))
        await pg.goto(a.url)
        await asyncio.sleep(a.espera)
        for k in [k for k in a.teclas.split(",") if k]:
            if k.startswith("espera:"):
                await asyncio.sleep(float(k[7:]))
            else:
                await pg.keyboard.press(k)
        for i in range(a.serie):
            out = a.salida if a.serie == 1 else a.salida.replace(".png", f"_{i}.png")
            await pg.screenshot(path=out)
            if i < a.serie - 1:
                await asyncio.sleep(a.cada)
        info = await pg.evaluate("JSON.stringify(window.__vg || {})")
        gpu = await pg.evaluate("""(() => { const g = document.createElement('canvas').getContext('webgl2');
            const e = g && g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'n/d'; })()""")
        print(json.dumps({"vg": json.loads(info), "gpu": gpu}))
        await b.close()

asyncio.run(main())
