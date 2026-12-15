"""Servidor local (solo 127.0.0.1): sirve el visor, las obras y el WebSocket de datos."""
from __future__ import annotations

import asyncio
import json
import time

from aiohttp import WSMsgType, web

from . import OBRA, OBRAS, WEB_DIST, mensajes
from .motor import Motor

HOST = "127.0.0.1"
GALERIA = WEB_DIST.parent / "share" / "obras"


class Servidor:
    def __init__(self, motor: Motor, cfg: dict):
        self.motor, self.cfg = motor, cfg
        self.clientes: dict[web.WebSocketResponse, dict] = {}
        self.app = web.Application()
        self.app.router.add_get("/ws", self.ws)
        self.app.router.add_get("/config.json", self.config)
        self.app.router.add_get("/", self.indice)
        self.app.router.add_get("/obras/indice.json", self.obra)
        self.app.router.add_get("/obras/{clave}/{archivo}", self.obra)
        if (WEB_DIST / "assets").exists():
            self.app.router.add_static("/assets/", WEB_DIST / "assets")
        self.app.on_startup.append(self._arrancar)
        self.app.on_shutdown.append(self._cerrar)

    async def indice(self, _r: web.Request) -> web.StreamResponse:
        f = WEB_DIST / "index.html"
        if not f.exists():
            return web.Response(status=500, text="Falta compilar el visor: cd web && npm run build")
        return web.FileResponse(f, headers={"Cache-Control": "no-store", "X-Frame-Options": "DENY"})

    async def obra(self, r: web.Request) -> web.StreamResponse:
        # No publicar los originales de propias/, archivos temporales ni otros ficheros locales.
        raiz = GALERIA
        ruta = raiz / "indice.json"
        if "clave" in r.match_info:
            clave, archivo = r.match_info["clave"], r.match_info["archivo"]
            if clave not in {OBRA, "el-bosco", "seurat"} or archivo not in {"imagen.jpg", "campo.png", "meta.json"}:
                raise web.HTTPNotFound()
            if clave == OBRA and (OBRAS / clave / archivo).is_file():
                raiz = OBRAS
            ruta = raiz / clave / archivo
        if not ruta.is_file() or not ruta.resolve().is_relative_to(raiz.resolve()):
            raise web.HTTPNotFound()
        return web.FileResponse(ruta)

    async def config(self, _r: web.Request) -> web.Response:
        return web.json_response(self.cfg, headers={"Cache-Control": "no-store"})

    async def ws(self, r: web.Request) -> web.WebSocketResponse:
        # Otra pestaña abierta en Internet no debe poder suscribirse a la cámara local.
        if r.url.host not in {HOST, "localhost"} or r.headers.get("Origin") not in (None, f"http://{r.host}"):
            raise web.HTTPForbidden()
        ws = web.WebSocketResponse(heartbeat=10, max_msg_size=1 << 20)
        await ws.prepare(r)
        self.clientes[ws] = {"ocupado": False}
        await ws.send_str(mensajes.estado(**self.motor.estado))
        try:
            async for m in ws:
                if m.type == WSMsgType.TEXT:
                    try:
                        d = json.loads(m.data)
                    except ValueError:
                        continue
                    if isinstance(d, dict) and d.get("type") == "reset":
                        self.motor.pedir_reinicio.set()
                        for cliente in list(self.clientes):
                            await self._enviar(cliente, '{"type":"reset"}')
        finally:
            self.clientes.pop(ws, None)
        return ws

    async def _enviar(self, ws: web.WebSocketResponse, dato: str | bytes) -> None:
        st = self.clientes.get(ws)
        if st is None or st["ocupado"]:
            return  # cliente lento: se descarta (nunca se acumula cola)
        st["ocupado"] = True
        try:
            if isinstance(dato, bytes):
                await ws.send_bytes(dato)
            else:
                await ws.send_str(dato)
        except (ConnectionError, RuntimeError):
            pass
        finally:
            st["ocupado"] = False

    async def _difundir(self) -> None:
        sec_t = sec_r = 0
        t_estado = 0.0
        t_ultimo_tracks = 0.0
        while True:
            await asyncio.sleep(1 / 120)
            with self.motor.lock:
                (st, txt), (sr, img) = self.motor.ultimo_tracks, self.motor.ultimo_recuadro
            ahora = time.monotonic()
            if st != sec_t and ahora - t_ultimo_tracks >= 1 / 30:
                sec_t, t_ultimo_tracks = st, ahora
                for ws in list(self.clientes):
                    asyncio.create_task(self._enviar(ws, txt))
            if sr != sec_r:
                sec_r = sr
                for ws in list(self.clientes):
                    asyncio.create_task(self._enviar(ws, img))
            if ahora - t_estado > 1.0:
                t_estado = ahora
                e = mensajes.estado(**self.motor.estado)
                for ws in list(self.clientes):
                    asyncio.create_task(self._enviar(ws, e))

    async def _arrancar(self, _app) -> None:
        self._tarea = asyncio.create_task(self._difundir())

    async def _cerrar(self, _app) -> None:
        self._tarea.cancel()
        for ws in list(self.clientes):
            await ws.close()


def servir(motor: Motor, cfg: dict, al_arrancar=None) -> None:
    srv = Servidor(motor, cfg)
    puerto = int(cfg.get("puerto", 8765))
    if al_arrancar:
        async def abrir(_app):
            asyncio.get_running_loop().call_later(0.5, al_arrancar, f"http://{HOST}:{puerto}/")
        srv.app.on_startup.append(abrir)
    print(f"Van Gogh Vivo en http://{HOST}:{puerto}/  (Ctrl+C para salir)")
    motor.start()
    try:
        web.run_app(srv.app, host=HOST, port=puerto, print=None, access_log=None)
    finally:
        motor.parar.set()
        motor.join(timeout=3)
