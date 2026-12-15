from vangogh.vision import asociar, normalizar
from vangogh.identidad import Identidades
from vangogh.filtros import OneEuro
from vangogh.camara import elegir


def test_solapamiento_una_sola_cara_y_un_cuerpo_de_espaldas():
    cara = (0.25, 0.1, 0.1, 0.1)
    assert asociar([(0, 0, 0.6, 1), (0.2, 0, 0.6, 1)], [cara]) == {0: cara}
    assert asociar([(0, 0, 0.2, 1)], [cara]) == {}


def test_cajas_acotadas():
    assert normalizar([[-1, -3, 1082, 1921]], 1080, 1920) == [(0, 0, 1, 1)]


def test_camara_no_sustituye_dji_por_la_interna(monkeypatch):
    cfg = {"nombre_contiene": "osmo"}
    monkeypatch.setattr("vangogh.camara.listar_camaras", lambda: [(0, "Interna"), (2, "OsmoPocket3")])
    assert elegir(cfg) == 2
    monkeypatch.setattr("vangogh.camara.listar_camaras", lambda: [(0, "Interna")])
    assert elegir(cfg) is None


def test_reenlace_sin_fotograma_intermedio_y_caducidad():
    ids = Identidades()
    a = ((0.3, 0.5), (0.2, 0.2, 0.2, 0.6))
    original = ids.actualizar(0, [(1, *a)])[0]
    assert ids.actualizar(0.1, [(8, *a)])[0].pid == original.pid
    assert ids.actualizar(2.1, [(8, *a)])[0].pid != original.pid


def test_velocidad_en_pantallas_por_segundo():
    filtro = OneEuro()
    for i in range(60):
        _, v = filtro(0.2*i/30, i/30)
    assert abs(v - 0.2) < 0.001
