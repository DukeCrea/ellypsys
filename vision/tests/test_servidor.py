"""Prueba el servidor con personas sintéticas, sin pedir acceso a la cámara."""
import asyncio
import json
import struct

import pytest
from aiohttp import WSServerHandshakeError, WSMsgType
from aiohttp.test_utils import TestClient, TestServer

from vangogh.motor import MotorSimulado
from vangogh.servidor import Servidor


def test_solo_recursos_publicos_y_origen_local():
    async def comprobar():
        motor = MotorSimulado({}, 3)
        async with TestClient(TestServer(Servidor(motor, {}).app)) as cliente:
            indice = await (await cliente.get("/obras/indice.json")).json()
            assert indice["obras"] == ["noche-estrellada", "el-bosco", "seurat"]
            for clave in indice["obras"]:
                meta = await (await cliente.get(f"/obras/{clave}/meta.json")).json()
                assert meta["clave"] == clave
                for archivo in ("campo.png", "imagen.jpg"):
                    async with cliente.get(f"/obras/{clave}/{archivo}") as resp:
                        assert resp.status == 200 and resp.content_type.startswith("image/")
            for ruta in ("/obras/propias/original.jpg", "/obras/.descarga.tmp", "/obras/met-436535/otro.txt"):
                assert (await cliente.get(ruta)).status == 404
            with pytest.raises(WSServerHandshakeError) as error:
                await cliente.ws_connect("/ws", origin="https://otro.example")
            assert error.value.status == 403
            async with cliente.ws_connect("/ws", origin=str(cliente.make_url("/").origin())) as ws:
                assert (await ws.receive_json())["type"] == "status"
                motor.iterar()
                colores = {}
                marcos = {}
                while not colores or not marcos:
                    m = await ws.receive(timeout=2)
                    if m.type == WSMsgType.TEXT:
                        dato = json.loads(m.data)
                        if dato["type"] == "tracks":
                            colores = {p["id"]: p["hex"] for p in dato["people"]}
                    elif m.type == WSMsgType.BINARY:
                        n, = struct.unpack_from("<I", m.data)
                        cab = json.loads(m.data[4:4+n])
                        assert cab["w"] == 480
                        assert m.data[4+n:6+n] == b"\xff\xd8"
                        marcos = {p["id"]: p["hex"] for p in cab["boxes"]}
                assert len(colores) == 3 and colores == marcos
                await ws.send_json({"type": "reset"})
                for _ in range(3):
                    tipo = (await ws.receive_json(timeout=2))["type"]
                    if tipo != "status":
                        break
                assert tipo == "reset"
                assert motor.pedir_reinicio.is_set()
    asyncio.run(comprobar())
