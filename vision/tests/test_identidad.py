import itertools

from vangogh.identidad import PALETA, Identidades, diferencia_tono, generar_color, tono
from vangogh.mensajes import espejo_x

CAJA = (0.4, 0.2, 0.1, 0.6)


def test_paleta_12_colores_distintos_y_separados():
    assert len(PALETA) == 12 and len(set(PALETA)) == 12
    # bien separados: ningún par a menos de 20° de tono OKLab
    for a, b in itertools.combinations(PALETA, 2):
        assert diferencia_tono(tono(a), tono(b)) >= 20, (a, b)


def test_primeras_tres_personas_son_los_colores_de_la_escena():
    ids = Identidades()
    ps = ids.actualizar(0.0, [(1, (0.2, 0.5), CAJA), (2, (0.5, 0.5), CAJA), (3, (0.8, 0.5), CAJA)])
    assert [p.hex for p in sorted(ps, key=lambda p: p.pid)] == ["#FF2D55", "#00C2FF", "#FFD60A"]


def test_hex_estable_mientras_sigue_en_escena():
    ids = Identidades()
    h = ids.actualizar(0.0, [(7, (0.5, 0.5), CAJA)])[0].hex
    for k in range(1, 300):
        ps = ids.actualizar(k / 30, [(7, (0.5 + 0.001 * k, 0.5), CAJA)])
        assert ps[0].hex == h


def test_nunca_comparten_hex_activos_ni_con_mas_de_12():
    ids = Identidades(max_personas=40)
    tracks = [(i, (i / 40, 0.5), CAJA) for i in range(30)]
    ps = ids.actualizar(0.0, tracks)
    hexes = [p.hex for p in ps]
    assert len(ps) == 30 and len(set(hexes)) == 30
    assert hexes[:12] == PALETA
    # los generados están lejos de los que están en uso
    usados = PALETA[:]
    nuevo = generar_color(usados)
    assert min(diferencia_tono(tono(nuevo), tono(h)) for h in usados) >= 8


def test_gracia_menos_de_2s_conserva_color_mismo_track():
    ids = Identidades()
    h = ids.actualizar(0.0, [(1, (0.5, 0.5), CAJA)])[0].hex
    assert ids.actualizar(1.0, []) == []          # tapada 1 s
    assert ids.actualizar(1.9, [(1, (0.52, 0.5), CAJA)])[0].hex == h


def test_gracia_track_nuevo_cerca_conserva_color():
    ids = Identidades()
    ids.actualizar(0.0, [(1, (0.3, 0.5), CAJA), (2, (0.7, 0.5), CAJA)])
    h1 = ids.personas[1].hex
    ids.actualizar(0.5, [(2, (0.7, 0.5), CAJA)])                    # la 1 se tapa
    ps = ids.actualizar(1.4, [(2, (0.7, 0.5), CAJA), (99, (0.33, 0.5), CAJA)])  # el seguidor le da otro ID
    assert {p.hex for p in ps} == {h1, ids.personas[2].hex}
    assert ids.personas[1].track_id == 99


def test_gracia_mas_de_2s_libera_el_color():
    ids = Identidades()
    ids.actualizar(0.0, [(1, (0.5, 0.5), CAJA)])
    ids.actualizar(0.1, [])
    ids.actualizar(2.2, [])
    assert ids.personas == {}
    # otra persona puede recibir ahora ese color, pero como persona nueva
    p = ids.actualizar(2.3, [(5, (0.1, 0.1), CAJA)])[0]
    assert p.pid == 2


def test_durante_la_gracia_el_color_no_se_reparte():
    ids = Identidades()
    h = ids.actualizar(0.0, [(1, (0.1, 0.5), CAJA)])[0].hex
    ids.actualizar(0.5, [])
    nueva = ids.actualizar(1.0, [(2, (0.9, 0.5), CAJA)])[0]   # lejos: no es la misma persona
    assert nueva.hex != h


def test_espejo():
    # sin espejo en el mensaje; el navegador aplica 1 - x una sola vez
    assert espejo_x(0.2) == 0.8
    assert espejo_x(espejo_x(0.37)) == 0.37


PALETA_OBRA = ["#9C7D24", "#2C5779", "#EADA9C", "#A13E21", "#2E5928", "#81A5C6"]
PALETA_OTRA = ["#978D26", "#34557A", "#AEDDBC", "#3B5217", "#3E8F80", "#D2BD38"]


def test_solo_colores_de_la_paleta_de_la_obra():
    ids = Identidades(paleta=PALETA_OBRA)
    ps = ids.actualizar(0.0, [(i, (i / 6, 0.5), CAJA) for i in range(6)])
    assert sorted(p.hex for p in ps) == sorted(PALETA_OBRA)


def test_cambiar_de_obra_conserva_el_puesto_y_no_repite():
    ids = Identidades(paleta=PALETA_OBRA)
    ids.actualizar(0.0, [(1, (0.2, 0.5), CAJA), (2, (0.8, 0.5), CAJA)])
    ids.cambiar_paleta(PALETA_OTRA)
    hex_por_pid = {p.pid: p.hex for p in ids.personas.values()}
    assert hex_por_pid == {1: PALETA_OTRA[0], 2: PALETA_OTRA[1]}
    # el HEX sigue estable mientras no cambie la obra
    ps = ids.actualizar(0.1, [(1, (0.21, 0.5), CAJA), (2, (0.79, 0.5), CAJA)])
    assert {p.pid: p.hex for p in ps} == hex_por_pid


def test_puesto_liberado_se_reutiliza_sin_compartir():
    ids = Identidades(paleta=PALETA_OBRA)
    ids.actualizar(0.0, [(1, (0.2, 0.5), CAJA), (2, (0.5, 0.5), CAJA)])
    ids.actualizar(0.1, [(2, (0.5, 0.5), CAJA)])
    ids.actualizar(2.5, [(2, (0.5, 0.5), CAJA)])       # la 1 caduca
    ps = ids.actualizar(2.6, [(2, (0.5, 0.5), CAJA), (3, (0.9, 0.5), CAJA)])
    hexes = [p.hex for p in ps]
    assert len(set(hexes)) == 2 and set(hexes) <= set(PALETA_OBRA)
