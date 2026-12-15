#!/usr/bin/env python3
"""Шумен, конструкция и дограми по sheet-0…3 и sheet-section от mobile/nc-shumen.

Начало на X е западната фасада. На Y=0 е южната стена на спалните на тип Б.
Конзолите и гаражите са при отрицателно Y. Мерките са в метри.
build(bds=True) задава материалите за шпакловка и замазка в жилищата.
Координатите на всички отвори се изнасят в TOUR_WORK/out/openings.json.
"""
import sys, os, math, json

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import bpy, bmesh
from mathutils import Vector
import common as C

COLL = "STRUCTURE"
PCOLL = "PORTALS"
W, D = C.W, C.D
EW = C.EXT_WALL
SK = .15
FIN = .02
LV = C.LEVEL
FLOORS = C.FLOORS
LOGGIA = (8.53, 11.00, 10.30)
ROOF_Z = 12.35
SHAFT = (9.45, 11.10, 8.10, 9.95)
STAIR_HOLES = {
    "F1": [(11.35, 12.55, 8.57, 11.45), (12.55, 13.85, 8.01, 11.45)],
    "F2": [(11.35, 13.85, 8.57, 11.45)],
    "F3": [(11.35, 13.85, 8.57, 11.45)],
}
TRAV = "STR_travertine"
OUT_DIR = os.path.join(C.WORK, "out")
OPENINGS_JSON = os.path.join(OUT_DIR, "openings.json")


def ceil_z(level):
    return 3.40 if level == "G" else round(LV[level] + C.CLEAR, 4)


def slab_zone(level):
    return round(LV[level] - C.SLAB, 4), round(LV[level] - (0 if level == "ROOF" else FIN), 4)


def landing_z(level):
    return {"G": 1.59, "F1": 4.79, "F2": 7.69}[level]


def str_glass(name, tint="#ffffff", refl=1.0, rough=0.0, base=0.0):
    """Като C.thin_glass, но без „черното стъкло“: Fresnel-ът в common.thin_glass на задно лице ползва
    1/IOR и при ъгъл > ~41° дава пълно вътрешно отражение (стъклото става черно/огледално).
    Тук за задни лица се ползва IOR 1/1.52, т.е. същото отражение от двете страни; base = мин. отражение."""
    m = bpy.data.materials.get(name)
    if m is not None:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    tr.inputs["Color"].default_value = C.hexcol(tint)
    gl = nt.nodes.new("ShaderNodeBsdfGlossy")
    gl.inputs["Roughness"].default_value = rough
    f1 = nt.nodes.new("ShaderNodeFresnel"); f1.inputs["IOR"].default_value = 1.52
    f2 = nt.nodes.new("ShaderNodeFresnel"); f2.inputs["IOR"].default_value = 1.0 / 1.52
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    fm = nt.nodes.new("ShaderNodeMix"); fm.data_type = "FLOAT"
    nt.links.new(geo.outputs["Backfacing"], fm.inputs["Factor"])
    nt.links.new(f1.outputs[0], fm.inputs["A"]); nt.links.new(f2.outputs[0], fm.inputs["B"])
    mul = nt.nodes.new("ShaderNodeMath"); mul.operation = "MULTIPLY_ADD"
    nt.links.new(fm.outputs["Result"], mul.inputs[0])
    mul.inputs[1].default_value = refl * (1.0 - base)
    mul.inputs[2].default_value = base
    lp = nt.nodes.new("ShaderNodeLightPath")
    sub = nt.nodes.new("ShaderNodeMath"); sub.operation = "SUBTRACT"; sub.use_clamp = True
    nt.links.new(mul.outputs[0], sub.inputs[0]); nt.links.new(lp.outputs["Is Shadow Ray"], sub.inputs[1])
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(sub.outputs[0], mix.inputs[0])
    nt.links.new(tr.outputs[0], mix.inputs[1]); nt.links.new(gl.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs[0])
    return m


MLIB = {
    "STR_glass":      lambda n: str_glass(n, "#f4f7f6", 1.0, 0.0, base=0.08),
    "STR_glass_rail": lambda n: str_glass(n, "#f1f5f3", 1.0, 0.0, base=0.03),
    "STR_glass_frost": lambda n: str_glass(n, "#f4f4f4", 0.6, 0.25, base=0.05),
    "STR_balc_tile":  lambda n: C.tiles(n, (0.60, 0.60), "#a9a49c", "#7d7871", 0.004, rough=0.55, var=0.05,
                                        tex="concrete_floor_02", tex_tile=2.0, nor=0.2),
    "STR_shop_floor": lambda n: C.tiles(n, (0.60, 0.60), "#e9e7e2", "#c9c6c0", 0.003, rough=0.25, var=0.02,
                                        tex="concrete_floor_02", tex_tile=2.4, nor=0.08, tex_mix=0.1),
    "STR_inner_sill": lambda n: C.pbr(n, "#eeebe5", rough=0.22, coat=0.2),
    "STR_panel_led":  lambda n: C.emission(n, "#fff6ea", 7.0),
    "STR_garage_seal": lambda n: C.pbr(n, "#151515", rough=0.8),
    # облицовка тип травертин (плочи 0.60 × 0.30 на разминаване, порьозна повърхност) – по IMG_9518/9521
    "STR_travertine": lambda n: C.tiles(n, (0.60, 0.30), "#dbc6a3", "#ab9a7f", 0.005, rough=0.62, var=0.08,
                                        stagger=0.5, tex="beige_wall_002", tex_tile=1.2, nor=0.9, tex_mix=0.6),
    "STR_roof":       lambda n: C.tiles(n, (0.60, 0.60), "#6f6b66", "#3f3c39", 0.008, rough=0.85, var=0.10,
                                        tex="concrete_floor_02", tex_tile=1.5, nor=0.4, tex_mix=0.45),
}


def M(name):
    m = bpy.data.materials.get(name)
    if m is not None:
        return m
    if name in MLIB:
        return MLIB[name](name)
    return C.mat(name)


# ====================================================================== геометрия
_BOX_FACES = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]


def _bm_box(bm, b):
    x0, x1, y0, y1, z0, z1 = b
    x0, x1 = min(x0, x1), max(x0, x1)
    y0, y1 = min(y0, y1), max(y0, y1)
    z0, z1 = min(z0, z1), max(z0, z1)
    if x1 - x0 < 1e-5 or y1 - y0 < 1e-5 or z1 - z0 < 1e-5:
        return []
    vs = [bm.verts.new(v) for v in [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
                                     (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]]
    return [bm.faces.new([vs[i] for i in f]) for f in _BOX_FACES]


def _finish(name, bm, mats, c, uv=True):
    bm.normal_update()
    if uv:
        C._uv_box_bm(bm)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    cc = C.coll(c) if isinstance(c, str) else c
    cc.objects.link(ob)
    for m in mats:
        me.materials.append(M(m) if isinstance(m, str) else m)
    return ob


def mk(name, boxes, mats, c, fmat=None):
    """Обект от кутии; mats – списък материали; fmat(normal, center, box_index) → индекс на материала."""
    bm = bmesh.new()
    for i, b in enumerate(boxes):
        for f in _bm_box(bm, b):
            if fmat is not None:
                f.normal_update()
                f.material_index = fmat(f.normal, f.calc_center_median(), i)
    if len(bm.faces) == 0:
        bm.free()
        return None
    return _finish(name, bm, mats if isinstance(mats, (list, tuple)) else [mats], c)


def f_topbotside(n, cen, i):
    return 0 if n.z > 0.5 else (1 if n.z < -0.5 else 2)


def f_top_other(n, cen, i):
    return 0 if n.z > 0.5 else 1


def rect_minus(a0, a1, z0, z1, holes):
    """Правоъгълник минус дупки → списък правоъгълници (a0, a1, z0, z1) (решетка + сливане)."""
    hs = []
    for h in holes:
        h0, h1, g0, g1 = max(a0, h[0]), min(a1, h[1]), max(z0, h[2]), min(z1, h[3])
        if h1 - h0 > 1e-4 and g1 - g0 > 1e-4:
            hs.append((h0, h1, g0, g1))
    xs = sorted(set([round(v, 5) for v in [a0, a1] + [h[0] for h in hs] + [h[1] for h in hs]]))
    zs = sorted(set([round(v, 5) for v in [z0, z1] + [h[2] for h in hs] + [h[3] for h in hs]]))
    rects, open_ = [], {}
    for j in range(len(zs) - 1):
        zc = (zs[j] + zs[j + 1]) / 2
        runs, cur = [], None
        for i in range(len(xs) - 1):
            xc = (xs[i] + xs[i + 1]) / 2
            inside = any(h[0] < xc < h[1] and h[2] < zc < h[3] for h in hs)
            if not inside:
                cur = [xs[i], xs[i + 1]] if cur is None else [cur[0], xs[i + 1]]
            elif cur is not None:
                runs.append(tuple(cur)); cur = None
        if cur is not None:
            runs.append(tuple(cur))
        new_open = {}
        for r in runs:
            if r in open_ and abs(rects[open_[r]][3] - zs[j]) < 1e-6:
                k = open_[r]
                rects[k] = (r[0], r[1], rects[k][2], zs[j + 1])
            else:
                rects.append((r[0], r[1], zs[j], zs[j + 1]))
                k = len(rects) - 1
            new_open[r] = k
        open_ = new_open
    return rects


def rects2d_minus(x0, x1, y0, y1, holes):
    return rect_minus(x0, x1, y0, y1, holes)


# ---------------------------------------------------------------- страни на фасадата (локални координати)
# u – по стената, d – дълбочина от външното лице навътре, z – височина
SIDES = {
    "S": dict(axis="x", face=0.0, sign=+1, inward=(0, 1, 0)),
    "SA": dict(axis="x", face=-.50, sign=+1, inward=(0, 1, 0)),
    "SB": dict(axis="x", face=-1.65, sign=+1, inward=(0, 1, 0)),
    "SG": dict(axis="x", face=-2.10, sign=+1, inward=(0, 1, 0)),
    "N": dict(axis="x", face=D, sign=-1, inward=(0, -1, 0)),
    "NL": dict(axis="x", face=10.30, sign=-1, inward=(0, -1, 0)),
    "W": dict(axis="y", face=0.0, sign=+1, inward=(1, 0, 0)),
    "E": dict(axis="y", face=W, sign=-1, inward=(-1, 0, 0)),
    "BE": dict(axis="y", face=7.75, sign=-1, inward=(-1, 0, 0)),
    "BW": dict(axis="y", face=3.65, sign=+1, inward=(1, 0, 0)),
    "GE": dict(axis="y", face=4.10, sign=-1, inward=(-1, 0, 0)),
    "GE3": dict(axis="y", face=10.98, sign=-1, inward=(-1, 0, 0)),
    "LG": dict(axis="y", face=LOGGIA[0], sign=-1, inward=(-1, 0, 0)),
    "LGW": dict(axis="y", face=LOGGIA[1], sign=+1, inward=(1, 0, 0)),
}


def P(side, u, d, z):
    s = SIDES[side]
    if s["axis"] == "x":
        return (u, s["face"] + s["sign"] * d, z)
    return (s["face"] + s["sign"] * d, u, z)


def lbox(side, u0, u1, d0, d1, z0, z1):
    a = P(side, u0, d0, z0)
    b = P(side, u1, d1, z1)
    return (min(a[0], b[0]), max(a[0], b[0]), min(a[1], b[1]), max(a[1], b[1]), min(z0, z1), max(z0, z1))


# ====================================================================== отвори
OPS = []


def op(id, level, side, u0, u1, z0, z1, kind, layout=None, **kw):
    d = dict(id=id, level=level, side=side, u0=round(u0, 4), u1=round(u1, 4), z0=round(z0, 4), z1=round(z1, 4),
             kind=kind, layout=layout, sill=False, board=False, portal=False, glass="STR_glass",
             apt3=False, core=False, room=None)
    d.update(kw)
    OPS.append(d)
    return d


def define_openings():
    OPS.clear()
    # Партер. Гаражите имат три различни отстъпа спрямо уличната фасада.
    for i, (side, x0, x1) in enumerate([("SG", .55, 3.55), ("SB", 4.15, 7.15),
                                        ("SB", 7.63, 10.63), ("S", 11.03, 13.85)]):
        op(f"G_garage{i+1}", "G", side, x0, x1, C.GARAGE_Z, C.GARAGE_Z + 2.25, "garage")
    op("G_entrance", "G", "E", 6.40, 7.90, C.LOBBY_Z, C.LOBBY_Z + 3.15,
       "entrance", portal=True, core=True)
    op("G_garage4_window", "G", "E", 4.20, 4.80, 2.45, 3.05, "window", "w06", sill=True)
    op("G_wc", "G", "N", 10.10, 10.70, 1.65, 2.25, "window", "w06", sill=True, glass="STR_glass_frost")
    op("G_shopdoor", "G", "W", 10.05, 11.05, 0, 3.15, "door", "shopdoor")
    # Sheet 0, west elevation. From the north: .75 + 2.10 + .82,
    # then 2.70 of shop glazing. Keep the display clear of garage 1.
    op("G_shopwin_w", "G", "W", 5.43, 8.13, .25, 3.15, "window", "shop_w", sill=True)
    op("G_shopwin_side", "G", "W", 8.95, 10.05, .25, 3.15, "window", "shop_n", sill=True)
    for i in range(3):
        x = .75 + i * 2.80
        op(f"G_shopwin_n{i+1}", "G", "N", x, x + 2.8, .25, 3.15, "window", "shop", sill=True)
    for level in FLOORS:
        f = LV[level]

        def window(suffix, side, u0, u1, layout, room, low=.25, high=2.45, frost=False):
            focused = level == "F2" and room.startswith("a3_")
            op(f"{level}_{suffix}", level, side, u0, u1, f + low, f + high, "window", layout,
               sill=True, board=True, portal=focused or room == "hall", apt3=focused,
               room=room, core=room == "hall", glass="STR_glass_frost" if frost else "STR_glass")

        def door(suffix, side, u0, u1, room, hinge, angle):
            focused = level == "F2" and room.startswith("a3_")
            op(f"{level}_{suffix}", level, side, u0, u1, f, f + 2.50, "balcony_door", "ldoor",
               portal=focused, apt3=focused, room=room, hinge=hinge, angle=angle)

        # Прозорците до френските врати имат собствен зид до кота +0.25.
        window("A", "SA", .55, 2.65, "w20", "a3_living", high=2.50)
        door("A_door", "SA", 2.65, 3.45, "a3_living", 1, -90)
        window("B", "SB", 4.35, 7.05, "bayB", "a4_living", high=2.50)
        door("B_door", "BE", -1.15, -.35, "a4_living", -1, 94)
        door("C_door", "S", 8.02, 8.82, "a4_bed1", -1, 106)
        window("C", "S", 8.82, 10.12, "w12", "a4_bed1", high=2.50)
        window("D", "S", 11.60, 13.60, "w20", "a4_bed2")
        window("W_living", "W", 2.68, 3.68, "w12", "a3_living")
        window("W_bath", "W", 7.53, 8.13, "w06", "a3_bath", 1.65, 2.25, True)
        window("W_bed5", "W", 8.90, 10.90, "w20", "a3_bed5")
        window("N_bed4", "N", 5.29, 7.29, "w20", "a3_bed4")
        door("LG_door", "LG", 10.55, 11.35, "a3_bed4", 1, -90)
        window("N_util", "NL", 8.53, 9.13, "w06", "a3_util", 1.65, 2.25, True)
        op(f"{level}_N_loggia", level, "N", LOGGIA[0], LOGGIA[1], f, ceil_z(level), "loggia",
           apt3=level == "F2", room="a3_loggia")
        window("E_bath", "E", 4.20, 4.80, "w06", "a4_bath", 1.65, 2.25, True)
        window("E_hall", "E", 6.45, 7.95, "w20", "hall")


def rough(o):
    """Груб отвор в стената (u0, u1, z0, z1): с място за подпрозоречната лайсна отдолу."""
    # The full-width garage threshold replaces both layers below the door.
    # A second skin or masonry cap here would shadow the exposed top twice.
    if o["kind"] == "garage":
        return (o["u0"], o["u1"], -.30, o["z1"])
    z0 = o["z0"] - (0.03 if o["sill"] else 0.0)
    return (o["u0"], o["u1"], z0, o["z1"])


# ---------------------------------------------------------------- подредби на прозорците
# cols – ширини на колоните; rows – височини на редовете отдолу нагоре за всяка колона;
# oper – отваряеми полета (колона, ред); door – колони, които са врати (нисък праг)
def layout(name, w, h):
    if name == "bayB":
        c = w / 3.0
        r = [0.50, h - 0.95, 0.45]
        return dict(cols=[c, c, c], rows=[r, r, r], oper=[(0, 1), (2, 1)], door=[])
    if name == "w12":
        return dict(cols=[w], rows=[[0.50, h - 0.50]], oper=[(0, 1)], door=[])
    if name == "w20":
        return dict(cols=[w / 2, w / 2], rows=[[0.50, h - 0.50], [0.50, h - 0.50]], oper=[(0, 1)], door=[])
    if name in ("w06", "w05"):
        return dict(cols=[w], rows=[[h]], oper=[(0, 0)], door=[])
    if name == "ldoor":
        return dict(cols=[w], rows=[[h]], oper=[(0, 0)], door=[0])
    if name == "shop":
        return dict(cols=[w / 2, w / 2], rows=[[h - 0.60, 0.60], [h - 0.60, 0.60]], oper=[], door=[])
    if name == "shop_n":
        return dict(cols=[w], rows=[[h - 0.60, 0.60]], oper=[], door=[])
    if name == "shop_w":
        return dict(cols=[w / 2, w / 2], rows=[[h], [h]], oper=[], door=[])
    if name == "shopdoor":
        return dict(cols=[w], rows=[[h - 0.55, 0.55]], oper=[(0, 0)], door=[0], shopdoor=True)
    return dict(cols=[w], rows=[[h]], oper=[], door=[])


FW = 0.065       # външна каса
MW = 0.085       # вертикален делител
TW = 0.075       # хоризонтален делител (транспарант)
SW = 0.050       # крило
FDEP = 0.070     # дълбочина на профила


def door_specs():
    """Панти, дръжки и свободни отвори. Позициите са в затворено положение."""
    if not OPS:
        define_openings()
    result = {}
    floors = {"F1": (1, 2), "F2": (3, 4), "F3": (5, 6)}
    for o in OPS:
        if o["kind"] != "balcony_door":
            continue
        a, b = floors[o["level"]]
        suffix = o["id"].split("_")[1]
        key = {"A": f"a{a}_balcony", "LG": f"a{a}_loggia", "C": f"a{b}_balcony",
               "B": f"a{b}_living_balcony"}[suffix]
        side = o["side"]
        inward = SIDES[side]["inward"]
        a0, a1 = o["u0"], o["u1"]
        hinge = a1 - FW if o["hinge"] == 1 else a0 + FW
        hu = a0 + FW + .035 if o["hinge"] == 1 else a1 - FW - .035
        origin = "STR_" + o["id"]

        def position(u, d, z):
            return [round(v, 4) for v in P(side, u, d, z)]

        result[key] = {
            "node": origin + "_leaf",
            "pivot": position(hinge, SK + FDEP + .014, o["z0"]),
            "axis": [0, 0, 1],
            "degrees": o["angle"],
            "center": position((a0 + a1) / 2, SK + FDEP / 2, o["z0"])[:2],
            "width": round(a1 - a0, 4),
            "handle": {
                "node": origin + "_lever",
                "pivot": position(hu, SK + FDEP + .026, o["z0"] + 1.05),
                "axis": list(inward),
                "degrees": -45 * o["hinge"],
            },
        }
    return result


def set_balcony(key, progress=1.0):
    """Отваряне около истинската панта, от 0 (затворено) до 1 (отворено)."""
    node = door_specs()[key]["node"] if key.startswith("a") else "STR_" + key + "_leaf"
    leaf = bpy.data.objects[node]
    leaf.rotation_euler.z = math.radians(leaf["angle"] * min(1.0, max(0.0, progress)))
    return leaf


def build_window(o, c, bds=False):
    side = o["side"]
    s = SIDES[side]
    fd0 = s.get("fd0", SK)
    u0, u1, z0, z1 = o["u0"], o["u1"], o["z0"], o["z1"]
    w, h = u1 - u0, z1 - z0
    lay = layout(o["layout"], w, h)
    frame, sash, glass, hw = [], [], [], []
    d0, d1 = fd0, fd0 + FDEP
    dg = fd0 + FDEP * 0.5
    ds0, ds1 = fd0 + 0.012, fd0 + FDEP + 0.014          # крилата са леко навътре
    # каса
    bot = 0.035 if lay["door"] and len(lay["door"]) == len(lay["cols"]) else FW
    frame += [lbox(side, u0, u0 + FW, d0, d1, z0, z1), lbox(side, u1 - FW, u1, d0, d1, z0, z1),
              lbox(side, u0, u1, d0, d1, z1 - FW, z1)]
    # праг/долна каса по колони
    xs = [u0]
    for cw in lay["cols"]:
        xs.append(xs[-1] + cw)
    xs[-1] = u1
    for ci in range(len(lay["cols"])):
        bh = 0.035 if ci in lay["door"] else FW
        frame.append(lbox(side, xs[ci], xs[ci + 1], d0, d1, z0, z0 + bh))
    # вертикални делители
    for ci in range(1, len(lay["cols"])):
        frame.append(lbox(side, xs[ci] - MW / 2, xs[ci] + MW / 2, d0, d1, z0, z1))
    # полета
    for ci in range(len(lay["cols"])):
        ca = xs[ci] + (FW if ci == 0 else MW / 2)
        cb = xs[ci + 1] - (FW if ci == len(lay["cols"]) - 1 else MW / 2)
        rows = lay["rows"][ci]
        zs = [z0]
        for rh in rows:
            zs.append(zs[-1] + rh)
        zs[-1] = z1
        for ri in range(1, len(rows)):
            frame.append(lbox(side, ca, cb, d0, d1, zs[ri] - TW / 2, zs[ri] + TW / 2))
        for ri in range(len(rows)):
            za = zs[ri] + ((0.035 if ci in lay["door"] else FW) if ri == 0 else TW / 2)
            zb = zs[ri + 1] - (FW if ri == len(rows) - 1 else TW / 2)
            if zb - za < 0.05 or cb - ca < 0.05:
                frame.append(lbox(side, ca, cb, d0, d1, za, zb))
                continue
            ga, gb, gza, gzb = ca, cb, za, zb
            if (ci, ri) in lay["oper"]:
                sw = SW + (0.02 if ci in lay["door"] else 0.0)
                sash += [lbox(side, ca, ca + sw, ds0, ds1, za, zb), lbox(side, cb - sw, cb, ds0, ds1, za, zb),
                         lbox(side, ca, cb, ds0, ds1, za, za + sw + (0.04 if ci in lay["door"] else 0)),
                         lbox(side, ca, cb, ds0, ds1, zb - sw, zb)]
                ga, gb, gza, gzb = ca + sw, cb - sw, za + sw + (0.04 if ci in lay["door"] else 0), zb - sw
                # дръжка от вътрешната страна (на страната без панти)
                left_hinge = o.get("hinge", -1 if ci % 2 == 0 else 1) == -1
                hu = (cb - sw * 0.5) if left_hinge else (ca + sw * 0.5)
                if lay.get("shopdoor"):
                    hz0 = z0 + 0.55
                    hw += [lbox(side, hu - 0.012, hu + 0.012, ds1 + 0.035, ds1 + 0.06, hz0, hz0 + 1.10),
                           lbox(side, hu - 0.008, hu + 0.008, ds1, ds1 + 0.035, hz0 + 0.15, hz0 + 0.18),
                           lbox(side, hu - 0.008, hu + 0.008, ds1, ds1 + 0.035, hz0 + 0.92, hz0 + 0.95),
                           lbox(side, hu - 0.012, hu + 0.012, fd0 - 0.06, fd0 - 0.035, hz0, hz0 + 1.10),
                           lbox(side, hu - 0.008, hu + 0.008, fd0 - 0.035, fd0, hz0 + 0.15, hz0 + 0.18),
                           lbox(side, hu - 0.008, hu + 0.008, fd0 - 0.035, fd0, hz0 + 0.92, hz0 + 0.95)]
                else:
                    hz = min(max(z0 + 1.05, za + 0.25), zb - 0.20) if ci in lay["door"] else (za + zb) / 2
                    if (zb - za) < 0.9:
                        hz = za + (zb - za) * 0.5
                    hw += [lbox(side, hu - 0.016, hu + 0.016, ds1, ds1 + 0.012, hz - 0.045, hz + 0.045),
                           lbox(side, hu - 0.011, hu + 0.011, ds1 + 0.012, ds1 + 0.045, hz - 0.011, hz + 0.011),
                           lbox(side, hu - 0.010, hu + 0.010, ds1 + 0.030, ds1 + 0.050, hz - 0.13, hz + 0.011)]
            # стъклото (с 5 мм в профила)
            glass.append((ga - 0.005, gb + 0.005, gza - 0.005, gzb + 0.005))
    nm = "STR_%s_%s" % (o["level"], o["id"])
    fo = mk(nm + "_frame", frame if o["kind"] == "balcony_door" else frame + sash + hw, ["window_frame", "metal_black"], c,
            fmat=lambda n, cen, i: 1 if i >= len(frame) + len(sash) else 0)
    C.bevel(fo, 0.0025, 1, harden=False)
    # стъкло – равнини
    bm = bmesh.new()
    for (ga, gb, gza, gzb) in glass:
        vs = [bm.verts.new(P(side, a, dg, zz)) for (a, zz) in [(ga, gza), (gb, gza), (gb, gzb), (ga, gzb)]]
        bm.faces.new(vs)
    go = _finish(nm + "_glass", bm, [o["glass"]], c)
    # Черна стъклопридържаща лайсна обрамчва полетата. Движи се със стъклото.
    seals = []
    for ga, gb, gza, gzb in glass:
        x0, x1, a, b = ga + .005, gb - .005, gza + .005, gzb - .005
        width = .008
        for low, high, bottom, top in [(x0, x0+width, a, b), (x1-width, x1, a, b),
                                       (x0+width, x1-width, a, a+width),
                                       (x0+width, x1-width, b-width, b)]:
            seals.append(lbox(side, low, high, dg-.016, dg+.016, bottom, top))
    seal = mk(nm + "_glazing_bead", seals, ["STR_garage_seal"], c)
    # Вътрешното обръщане е с фина финишна шпакловка до касата.
    if o["level"] in FLOORS and not o["core"]:
        coat = .002
        reveal = [lbox(side, a, b, d1, EW, p, q) for a, b, p, q in [
            (u0, u0+coat, z0, z1), (u1-coat, u1, z0, z1),
            (u0+coat, u1-coat, z1-coat, z1)]]
        mk(nm + "_reveal", reveal, ["bds_reveal" if bds else "wall_white"], c)
    if o["kind"] == "balcony_door":
        # Профилът и стъклото са деца на обща ос. Касата остава неподвижна.
        pivot = P(side, u1 - FW if o["hinge"] == 1 else u0 + FW, ds1, z0)
        leaf = bpy.data.objects.new("STR_" + o["id"] + "_leaf", None)
        C.coll(c).objects.link(leaf)
        leaf.location = pivot
        leaf["angle"] = o["angle"]
        leaf["room"] = o["room"]
        part = mk(nm + "_sash", sash + hw[:1], ["window_frame", "metal_black"], c,
                  fmat=lambda n, p, i: int(i >= len(sash)))
        lever = mk("STR_" + o["id"] + "_lever", hw[1:], ["metal_black"], c)
        lever.parent = leaf
        origin = Vector(P(side, hu, ds1 + .012, hz))
        for vertex in lever.data.vertices:
            vertex.co -= origin
        lever.location = origin - Vector(pivot)
        C.bevel(lever, .004, 2, harden=False)
        C.bevel(part, .0025, 1, harden=False)
        for ob in (part, go, seal):
            ob.parent = leaf
            ob.location = -Vector(pivot)
        set_balcony(o["id"], float(o["level"] == "F2"))
    # подпрозоречна лайсна отвън
    extra = []
    if o["sill"]:
        extra.append(lbox(side, u0, u1, -0.045, fd0 + 0.01, z0 - 0.03, z0))
        extra.append(lbox(side, u0, u1, -0.045, -0.040, z0 - 0.055, z0 - 0.03))   # капинос
    if extra:
        mk(nm + "_sill", extra, ["window_frame"], c)
    # вътрешна подпрозоречна дъска
    if o["board"]:
        th = s.get("thick", EW)
        mk(nm + "_board", [lbox(side, u0, u1, d1, th, z0 - 0.03, z0 - 0.002),
                           lbox(side, u0 - 0.04, u1 + 0.04, th, th + 0.031, z0 - 0.0315, z0 - 0.002)],
           ["STR_inner_sill"], c)
    return fo, go


def build_walls(bds=False):
    """Фасадни пояси на 35 cm с отделна външна облицовка и вътрешна мазилка."""
    for level in ["G"] + FLOORS:
        ground = level == "G"
        bottom = -.30 if ground else LV[level] - FIN
        top = ceil_z(level)
        skin_top = LV["F1"] - FIN if ground else LV[level] + 2.90 - FIN
        if level == "F3":
            skin_top = C.PARAPET_TOP - .04
        c = "STRUCTURE_" + level
        inside = "bds_wall" if bds and not ground else "wall_white"
        shell = TRAV if ground else "stucco_beige"

        def wall(side, start, end, outer=None, inner=None):
            openings = [rough(o) for o in OPS if o["side"] == side and o["level"] == level]
            for part, d0, d1, upper, mat in (
                # Фасадният слой покрива челата на плочите. Разделянето с 0.6 mm
                # избягва съвпадащи лица в Cycles и мерцане при движението в WebGL.
                ("skin", -.0006, SK, skin_top, outer or shell),
                ("inner", SK, EW, top, inner or inside),
            ):
                specs = [lbox(side, a, b, d0, d1, z0, z1)
                         for a, b, z0, z1 in rect_minus(start, end, bottom, upper, openings)]
                if part == "skin":
                    # The return and the long face must share their exact plane
                    # and their light chart, including at grazing angles. Only
                    # continue the finish across the adjoining masonry.
                    south = {"W": -2.10 if ground else -.50, "E": 0.,
                             "BE": -1.65, "BW": -1.65, "GE": -2.10, "GE3": -1.65}
                    if side in south and (side != "E" or start == EW):
                        specs.append(lbox(side, south[side] + d0, start, d0, 0, bottom, upper))
                    if side in ("W", "E") and end == D - EW:
                        specs.append(lbox(side, end, D - d0, d0, 0, bottom, upper))
                ob = mk(f"STR_{level}_{part}_{side}", specs, [mat], c)
                if ob:
                    C.tag(ob, proxy=True, level=level, kind="wall")

        wall("E", EW, 6.05)
        wall("E", 6.05, D - EW, inner="wall_white")
        if ground:
            wall("SG", 0, 4.10)
            wall("SB", 4.10, 10.98)
            wall("S", 10.98, W)
            wall("GE", -1.75, -1.30)
            wall("GE3", -1.30, EW)
            wall("W", -1.75, D - EW)
            wall("N", 0, W)
        else:
            wall("SA", 0, 3.65)
            wall("SB", 3.65, 7.75, "stucco_taupe")
            wall("S", 7.75, W)
            wall("BW", -1.30, -.15, "stucco_taupe")
            wall("BE", -1.30, EW, "stucco_taupe")
            wall("W", -.15, D - EW)
            wall("N", 0, 8.53)
            wall("N", 11.00, W, inner="wall_white")
            wall("LG", 10.30, D - EW)
            wall("LGW", 10.30, D - EW, inner="wall_white")
            wall("NL", 8.18, 11.35)
            # Облицовката на стълбищния зид покрива челото на плочата и ъгъла
            # на лоджията, които от страната на стълбите са измазани в бяло.
            mk(f"STR_{level}_stair_finish",
               [(11.35, 11.351, 8.00, 11.45, bottom, top if level == "F3" else skin_top)], ["wall_white"], c)


def build_slabs(bds=False):
    """Плочи по трите контура. Шахтата е един свободен вертикален отвор."""
    base = [(0, 4.10, -2.10, D), (4.10, 10.98, -1.65, D), (10.98, W, 0, D)]
    g = "STRUCTURE_G"
    foundation = []
    for outline in base:
        for x0, x1, y0, y1 in rects2d_minus(*outline, [SHAFT]):
            foundation.append((x0, x1, y0, y1, -.30, 0))
    mk("STR_G_groundslab", foundation, ["concrete"], g)
    mk("STR_G_garages", [(.35, 3.75, -1.75, 4.95, 0, C.GARAGE_Z),
                         (3.87, 10.63, -1.30, 4.95, 0, C.GARAGE_Z),
                         (10.75, 13.85, .35, 6.05, 0, C.GARAGE_Z)], ["concrete"], g)
    for level in FLOORS + ["ROOF"]:
        c = "STRUCTURE_" + level
        z0, z1 = slab_zone(level)
        holes = [] if level == "ROOF" else [SHAFT] + STAIR_HOLES[level]
        pieces = []
        for outline in base:
            for x0, x1, y0, y1 in rects2d_minus(*outline, holes):
                pieces.append((x0, x1, y0, y1, z0, z1))
        ceiling = "bds_ceiling" if bds and level != "F1" else "ceiling_white"
        def face_mat(n, p, i):
            if 11.349 <= p.x <= 13.851 and 8.009 <= p.y <= 11.451 and abs(n.z) < .5:
                return 3
            if p.x >= 9.45 and p.y >= 6.30 and n.z < -.5:
                return 4
            return f_topbotside(n, p, i)

        ob = mk(f"STR_{level}_slab", pieces,
                ["concrete", ceiling, "stucco_beige", "wall_white", "ceiling_white"], c, fmat=face_mat)
        C.tag(ob, proxy=True, kind="floor", level=level)
        if level != "ROOF":
            # Облицовката на ръбовете е отвън пред плочата.
            mk(f"STR_{level}_balcony_fascia",
               [(0, 4.10, -2.110, -2.10, z0, LV[level]),
                (-.010, 0, -2.10, -.50, z0, LV[level]),
                (4.10, 4.11, -2.10, -1.65, z0, LV[level]),
                (7.75, 10.98, -1.66, -1.65, z0, LV[level]),
                (10.98, 10.99, -1.65, 0, z0, LV[level]),
                (8.53, 11.00, D, D + .01, z0, LV[level])], ["stucco_taupe"], c)


def build_core_walls(bds=False):
    """Основната конструкция е еднаква за двата варианта на завършване."""
    for level in ["G"] + FLOORS:
        ground = level == "G"
        f = C.LOBBY_Z if ground else LV[level]
        z0 = 0 if ground else f - FIN
        z1 = ceil_z(level)
        c = "STRUCTURE_" + level
        body = [(11.10, 11.35, 8.00, (D - EW if ground else 9.95), z0, z1)]
        for x0, x1, a, b in rect_minus(9.45, 11.10, z0, z1, [(9.57, 10.67, f, f + 2.15)]):
            body.append((x0, x1, 8.00, 8.10, a, b))
        if ground:
            body.extend([
                (9.20, 9.45, 5.20, 10.20, z0, z1),
                (9.45, 11.10, 9.95, 10.20, z0, z1),
                (9.20, 9.32, 10.20, 10.55, z0, z1),
                (9.20, 9.32, 11.35, 11.45, z0, z1),
                (9.20, 9.32, 10.55, 11.35, 2.10, z1),
                (.35, 10.75, 4.95, 5.20, z0, z1),
                (3.75, 3.87, -1.30, 4.95, z0, z1),
                (7.40, 7.52, -1.30, 4.95, z0, z1),
                (10.63, 10.75, .35, 6.05, z0, z1),
                (10.63, 13.85, 6.05, 6.30, z0, z1),
            ])
        else:
            for y0, y1, a, b in rect_minus(6.30, 9.95, z0, z1, [(6.70, 7.70, z0, f + 2.10)]):
                body.append((9.20, 9.45, y0, y1, a, b))
            for x0, x1, a, b in rect_minus(3.75, 13.85, z0, z1, [(9.90, 10.90, z0, f + 2.10)]):
                # The lintel spans both the flat and the landing. Split it
                # at the party wall so the room finish cannot continue onto
                # a strip of otherwise painted plaster in the common area.
                if bds and x0 < 9.20 < x1:
                    body.extend([(x0, 9.20, 6.05, 6.30, a, b), (9.20, x1, 6.05, 6.30, a, b)])
                else:
                    body.append((x0, x1, 6.05, 6.30, a, b))
            body.append((3.75, 4.00, -.15, 6.05, z0, z1))

        def face_mat(n, p, i):
            if ground or not bds:
                return 0
            return int((p.x < 9.205 and p.y <= 9.95) or p.y < 6.055)

        ob = mk(f"STR_{level}_corewalls", body, ["wall_white", "bds_wall"], c, fmat=face_mat)
        C.tag(ob, proxy=True, kind="wall", level=level)


def rail_glass(name, segs, zb, c, h=1.05, base=True, cap=True, t=0.017):
    """Безрамков стъклен парапет: segs = [((x0,y0),(x1,y1)), ...] (по осите); zb – кота на основата."""
    gl, blk = [], []
    bh = 0.055 if base else 0.0
    for (p0, p1) in segs:
        (xa, ya), (xb, yb) = p0, p1
        if abs(ya - yb) < 1e-6:      # по X
            x0, x1 = min(xa, xb), max(xa, xb)
            gl.append((x0, x1, ya - t / 2, ya + t / 2, zb + bh - 0.01, zb + h - (0.028 if cap else 0)))
            if base:
                blk.append((x0, x1, ya - 0.032, ya + 0.032, zb, zb + bh))
            if cap:
                blk.append((x0 - 0.002, x1 + 0.002, ya - 0.016, ya + 0.016, zb + h - 0.032, zb + h))
        else:
            y0, y1 = min(ya, yb), max(ya, yb)
            gl.append((xa - t / 2, xa + t / 2, y0, y1, zb + bh - 0.01, zb + h - (0.028 if cap else 0)))
            if base:
                blk.append((xa - 0.032, xa + 0.032, y0, y1, zb, zb + bh))
            if cap:
                blk.append((xa - 0.016, xa + 0.016, y0 - 0.002, y1 + 0.002, zb + h - 0.032, zb + h))
    g = mk(name + "_glass", gl, ["STR_glass_rail"], c)
    b = mk(name + "_metal", blk, ["metal_black"], c) if blk else None
    if b:
        C.bevel(b, 0.003, 1, harden=False)
    return g, b


def build_balconies():
    for level in FLOORS:
        f, c = LV[level], "STRUCTURE_" + level
        areas = [
            (0, 3.65, -2.10, -.50),
            (3.65, 4.10, -2.10, -1.65),
            (7.75, 10.98, -1.65, 0),
            (8.53, 11.00, 10.30, 11.80),
        ]
        mk(f"STR_{level}_balcony_tiles", [b + (f - FIN, f) for b in areas], ["STR_balc_tile"], c)
        paths = {
            "A": [(.05, -.50), (.05, -2.05), (4.05, -2.05), (4.05, -1.65)],
            "B": [(7.75, -1.60), (10.93, -1.60), (10.93, 0)],
            "loggia": [(8.53, 11.75), (11.00, 11.75)],
        }
        for key, path in paths.items():
            rail_glass(f"STR_{level}_{key}_rail", list(zip(path, path[1:])), f, c)
        # Каменните прагове са под самите профили и не прекъсват свободния проход.
        for door in OPS:
            if door["level"] == level and door["kind"] == "balcony_door":
                spec = lbox(door["side"], door["u0"], door["u1"], 0, EW, f - FIN, f + .002)
                mk("STR_" + door["id"] + "_threshold", [spec], ["stone_beige"], c)
        for k, point in enumerate([(1.82, -1.20), (9.30, -.82), (9.76, 11.04)]):
            downlight(f"STR_{level}_balcony_spot{k}", *point, ceil_z(level), c, energy=3.0)


def build_roof():
    c = "STRUCTURE_ROOF"
    # Плоска покривна плоча и обшивка, без допълнителен жилищен етаж.
    edges = [(0, 4.10, -2.10, -1.98), (4.10, 10.98, -1.65, -1.53),
             (10.98, W, 0, .12), (0, .12, -1.98, D - .12), (W - .12, W, .12, D - .12),
             (3.98, 4.10, -1.98, -1.53), (10.86, 10.98, -1.53, .12), (0, W, D - .12, D)]
    mk("STR_ROOF_finish", [(0, 4.10, -2.10, D, LV["ROOF"], ROOF_Z),
                            (4.10, 10.98, -1.65, D, LV["ROOF"], ROOF_Z),
                            (10.98, W, 0, D, LV["ROOF"], ROOF_Z)], ["STR_roof"], c)
    mk("STR_ROOF_parapet", [box + (ROOF_Z, C.PARAPET_TOP - .04) for box in edges], ["stucco_beige"], c)
    mk("STR_ROOF_trim", [(x0 - .018, x1 + .018, y0 - .018, y1 + .018, C.PARAPET_TOP - .04, C.PARAPET_TOP)
                         for x0, x1, y0, y1 in edges], ["metal_coping"], c)
    mk("STR_ROOF_hatch", [(9.62, 10.62, 6.66, 7.66, ROOF_Z, ROOF_Z + .09)], ["metal_coping"], c)


def build_rainwater():
    """Илюстративно външно отводняване на плоския покрив, извън светлите отвори."""
    c = "STRUCTURE_ROOF"
    pipes, cuffs, outlets = [], [], []
    for side, u, base in (("W", -.24, .33), ("E", .19, .82), ("N", 13.66, .015)):
        pipes.append(lbox(side, u-.045, u+.045, -.095, -.016, base-.025, ROOF_Z-.065))
        cuffs.extend([lbox(side, u-.051, u+.051, -.101, -.001, h, h+.033)
                      for h in (1.18, 3.04, 4.93, 6.84, 8.73, 10.64, 12.02)])
        cuffs.append(lbox(side, u-.058, u+.058, -.108, -.004, base, base+.16))
        outlets.extend([lbox(side, u-.096, u+.096, -.136, .008, ROOF_Z-.22, ROOF_Z+.04),
                        lbox(side, u-.105, u+.105, -.142, .010, ROOF_Z+.035, ROOF_Z+.064)])
    mat = C.pbr("STR_gutter", "#807b73", rough=.40, metal=.59)
    for name, pieces, radius in (("downpipes", pipes, .011), ("caps", cuffs, .005), ("collector", outlets, .009)):
        ob = mk("STR_ROOF_" + name, pieces, [mat], c)
        C.bevel(ob, radius, 2, harden=False)
    # Дренажните канали са непосредствено до външния ръб на всяка тераса.
    for level in FLOORS:
        f, c = LV[level], "STRUCTURE_" + level
        trim, lip = [], []
        for left, right, y, sign in ((.09, 4.01, -2.05, 1), (7.77, 10.89, -1.60, 1),
                                     (8.55, 10.98, 11.75, -1)):
            a, b = sorted((y+sign*.055, y+sign*.088))
            trim.append((left, right, a, b, f, f+.002))
            lip.extend([(left, right, a, a+.006, f+.002, f+.004),
                        (left, right, b-.006, b, f+.002, f+.004)])
        mk("STR_" + level + "_rain_slot", trim, ["STR_garage_seal"], c)
        mk("STR_" + level + "_rain_trim", lip, ["metal_coping"], c)


def downlight(name, x, y, z, c, energy=6.0, r=0.045):
    """Вградена LED луна: бял пръстен + светещ диск + насочена надолу светлина."""
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, radius=r, segments=24,
                            matrix=__import__("mathutils").Matrix.Translation((x, y, z - 0.0035)))
    for fc in bm.faces:
        if fc.normal.z > 0:
            fc.normal_flip()
    e = _finish(name + "_disc", bm, ["light_white"], c, uv=False)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=24, radius1=r + 0.018, radius2=r + 0.018,
                          depth=0.003, matrix=__import__("mathutils").Matrix.Translation((x, y, z - 0.0015)))
    rim = _finish(name + "_rim", bm, ["chrome"], c, uv=False)
    lt = C.light(name, "SPOT", (x, y, z - 0.01), (0, 0, 0), energy, temp=3200, size=0.03, c=c, spot_size=100)
    return e, rim, lt


# ---------------------------------------------------------------- гаражни врати
def build_garage_doors():
    cz = "STRUCTURE_G"
    for o in OPS:
        if o["kind"] != "garage":
            continue
        u0, u1, z0, z1 = o["u0"], o["u1"], o["z0"], o["z1"]
        def place(specs):
            return [lbox(o["side"], *box) for box in specs]

        mk("STR_G_%s_threshold" % o["id"], place([(u0, u1, -.0006, EW, -.30, C.GARAGE_Z)]), ["concrete"], cz)
        z0 = C.GARAGE_Z
        n = int(round((z1 - z0) / 0.10))
        pitch = (z1 - z0 - 0.05) / n
        slats = []
        for k in range(n):
            za = z0 + 0.05 + k * pitch
            slats.append((u0 + 0.045, u1 - 0.045, SK + 0.005, SK + 0.035, za + 0.004, za + pitch - 0.004))
        ob = mk("STR_G_%s_slats" % o["id"], place(slats), ["garage_door"], cz)
        C.bevel(ob, 0.012, 2, harden=False)
        C.smooth(ob, 40)
        guides = [(u0, u0 + 0.05, SK - 0.005, SK + 0.07, z0, z1), (u1 - 0.05, u1, SK - 0.005, SK + 0.07, z0, z1),
                  (u0 + 0.04, u1 - 0.04, SK + 0.0, SK + 0.04, z0, z0 + 0.05)]
        ob2 = mk("STR_G_%s_guides" % o["id"], place(guides), ["window_frame"], cz)
        C.bevel(ob2, 0.004, 1, harden=False)
        mk("STR_G_%s_seal" % o["id"], place([(u0 + .05, u1 - .05, SK + .005, SK + .035, z0, z0 + .012)]),
           ["STR_garage_seal"], cz)
        C.tag(ob, proxy=True, kind="wall", level="G")
    # Дискретни аплици между гаражните врати, по-високо от очите.
    fittings, glass = [], []
    for side, x in (("SG", .26), ("SG", 3.83), ("SB", 7.39), ("SB", 10.81), ("S", 14.025)):
        fittings.extend([lbox(side, x-.032, x+.032, -.025, -.001, 2.67, 2.85),
                         lbox(side, x-.039, x+.039, -.095, -.020, 2.655, 2.865)])
        glass.extend([lbox(side, x-.030, x+.030, -.088, -.026, z, z+.004) for z in (2.651, 2.865)])
    lights = mk("STR_G_approach_lights", fittings, ["window_frame"], cz)
    C.bevel(lights, .006, 2, harden=False)
    mk("STR_G_approach_glass", glass, ["light_white"], cz)


def build_canopy():
    cz = "STRUCTURE_G"
    x0, x1, y0, y1, zb, th, R = W, 15.60, 5.60, 8.70, 3.40, 0.18, 0.70
    poly = [(x0, y0)]
    seg = 12
    for k in range(seg + 1):
        a = -math.pi / 2 + (math.pi / 2) * k / seg
        poly.append((x1 - R + R * math.cos(a), y0 + R + R * math.sin(a)))
    for k in range(seg + 1):
        a = 0 + (math.pi / 2) * k / seg
        poly.append((x1 - R + R * math.cos(a), y1 - R + R * math.sin(a)))
    poly.append((x0, y1))
    ob = C.prism("STR_G_canopy", poly, zb, zb + th, "door_anthracite", cz)
    C.bevel(ob, 0.008, 2, harden=True)
    C.tag(ob, proxy=True, kind="wall", level="G")
    for k, yy in enumerate([6.55, 7.75]):
        downlight("STR_G_canopy_led%d" % k, 14.95, yy, zb, cz, energy=10.0, r=0.05)
    # облицовка на страниците на входа (травертин и във вътрешната половина на дебелината)
    e = [o for o in OPS if o["id"] == "G_entrance"][0]
    u0, u1, z0, z1 = e["u0"], e["u1"], e["z0"], e["z1"]
    # Continuous stone across the soffit. The top plate and jambs meet
    # edge-to-edge instead of intersecting at both upper corners.
    mk("STR_G_entrance_reveal", [
        lbox("E", u0, u0 + .012, SK, EW, z0, z1 - .012),
        lbox("E", u1 - .012, u1, SK, EW, z0, z1 - .012),
        lbox("E", u0, u1, -.0006, EW, z1 - .012, z1)], [TRAV], cz)


def build_shop():
    cz = C.coll("STRUCTURE_G_SHOP", "STRUCTURE_G")
    x0, x1, y0, y1 = EW, 9.20, 5.20, D - EW
    mk("STR_G_shop_floor", [(x0, x1, y0, y1, 0.0005, 0.02)], ["STR_shop_floor"], cz)
    ob = mk("STR_G_shop_counter", [(4.40, 5.00, 7.60, 10.20, 0.02, 0.95)], ["lacquer_white"], cz)
    C.bevel(ob, 0.006, 1, harden=False)
    mk("STR_G_shop_counter_top", [(4.37, 5.03, 7.57, 10.23, 0.95, 0.99)], ["oak"], cz)
    for k, (sx0, sx1) in enumerate([(1.0, 3.2), (5.8, 8.0)]):
        sh = [(sx0, sx1, 5.20, 5.57, 0.02, 2.20)]
        mk("STR_G_shop_shelf%d" % k, sh, ["lacquer_white"], cz)
        shelves = [(sx0 + 0.02, sx1 - 0.02, 5.57, 5.59, 0.02 + 0.45 * j, 0.04 + 0.45 * j) for j in range(1, 5)]
        mk("STR_G_shop_shelf%d_b" % k, shelves, ["oak"], cz)
    for k, (px, py) in enumerate([(2.2, 8.0), (2.2, 10.2), (6.8, 8.0), (6.8, 10.2)]):
        mk("STR_G_shop_panel%d" % k, [(px - 0.30, px + 0.30, py - 0.30, py + 0.30, 3.40 - 0.012, 3.40 - 0.001)],
           ["STR_panel_led"], cz)
    for k, (px, py) in enumerate([(2.2, 9.1), (6.8, 9.1)]):
        C.light("STR_G_shop_area%d" % k, "AREA", (px, py, 3.30), (0, 0, 0), 160.0, temp=4000, size=1.2, size_y=2.2, c=cz)


# ---------------------------------------------------------------- портали
def build_portals():
    for o in OPS:
        if not o["portal"]:
            continue
        side = o["side"]
        s = SIDES[side]
        if o["kind"] == "entrance":
            dd = EW + 0.01
        else:
            dd = 0.30
        a = P(side, o["u0"], dd, o["z0"])
        b = P(side, o["u1"], dd, o["z1"])
        C.portal("PORTAL_%s" % o["id"], a[0], b[0], a[1], b[1], o["z0"], o["z1"], inward=s["inward"], c=PCOLL)


# ---------------------------------------------------------------- openings.json
def opening_records():
    """Данните са общи за осветлението, проверките и износа."""
    out = []
    for o in OPS:
        s = SIDES[o["side"]]
        th = s.get("thick", EW)
        if s["axis"] == "x":
            xr = [o["u0"], o["u1"]]
            yr = sorted([P(o["side"], 0, 0, 0)[1], P(o["side"], 0, th, 0)[1]])
        else:
            yr = [o["u0"], o["u1"]]
            xr = sorted([P(o["side"], 0, 0, 0)[0], P(o["side"], 0, th, 0)[0]])
        fd0 = s.get("fd0", SK)
        frame_plane = P(o["side"], 0, fd0 + FDEP / 2, 0)
        e = dict(id=o["id"], level=o["level"], wall=o["side"], kind=o["kind"], layout=o["layout"],
                 x=[round(v, 3) for v in xr], y=[round(v, 3) for v in yr], z=[o["z0"], o["z1"]],
                 floor_z=LV[o["level"]] if o["level"] in LV else 0.0,
                 inward=list(s["inward"]),
                 glass_plane=round(frame_plane[0] if s["axis"] == "y" else frame_plane[1], 4),
                 inner_face=round(P(o["side"], 0, th, 0)[0] if s["axis"] == "y" else P(o["side"], 0, th, 0)[1], 4),
                 portal=o["portal"], apt3=o["apt3"], core=o["core"], room=o["room"],
                 ext_sill=o["sill"], inner_board=o["board"])
        out.append(e)
    return out


def write_openings():
    out = opening_records()
    meta = dict(
        note="В метри, по оригиналните sheet-0…3 и sheet-section. X запад→изток, Y от юг към вътрешността.",
        wall_layers=dict(outer_skin=SK, inner_layer=EW - SK, total=EW, frame_depth_from_face=[SK, SK + FDEP]),
        slab_top_below_floor=FIN,
        slab_zones={L: list(slab_zone(L)) for L in FLOORS + ["ROOF"]},
        ceilings={L: ceil_z(L) for L in ["G"] + FLOORS},
        stair_holes=STAIR_HOLES,
        shaft=SHAFT,
        landings={L: landing_z(L) for L in ["G", "F1", "F2"]},
        core_doors=dict(
            apt_odd=dict(face_x=9.45, y=[6.70, 7.70], z_rel=[0.0, 2.10], levels=FLOORS),
            apt_even=dict(face_y=6.30, x=[9.90, 10.90], z_rel=[0.0, 2.10], levels=FLOORS),
            elevator=dict(face_y=8.00, x=[9.57, 10.67], z_rel=[0.0, 2.15], levels=["G"] + FLOORS),
        ),
        balconies=dict(A=[0, 4.10, -2.10, -.50], B=[7.75, 10.98, -1.65, 0], railing_h=1.05),
        roof=dict(slab_top=LV["ROOF"], finish=ROOF_Z, parapet_top=C.PARAPET_TOP),
    )
    os.makedirs(OUT_DIR, exist_ok=True)
    path = f"{OPENINGS_JSON}.{os.getpid()}.tmp"
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(dict(meta=meta, openings=out), fh, ensure_ascii=False, indent=1)
    os.replace(path, OPENINGS_JSON)
    return OPENINGS_JSON


# ====================================================================== build
def _purge():
    """Изтрива всичко от предишно извикване (идемпотентност)."""
    for cname in [COLL, PCOLL]:
        c = bpy.data.collections.get(cname)
        if c is None:
            continue
        for ob in list(c.all_objects):
            data = ob.data
            bpy.data.objects.remove(ob, do_unlink=True)
            if data is not None and getattr(data, "users", 1) == 0:
                if isinstance(data, bpy.types.Mesh):
                    bpy.data.meshes.remove(data)
                elif isinstance(data, bpy.types.Light):
                    bpy.data.lights.remove(data)
        for ch in list(c.children_recursive):
            bpy.data.collections.remove(ch)
    _sweep_orphans()


def _sweep_orphans():
    """Маха останалите без потребители мрежи на модула (напр. резачите на булевите операции)."""
    for me in list(bpy.data.meshes):
        if me.users == 0 and me.name.startswith(("STR_", "PORTAL_")):
            bpy.data.meshes.remove(me)


def build(bds=False):
    _purge()
    C.coll(COLL)
    C.coll(PCOLL)
    for L in ["G"] + FLOORS + ["ROOF"]:
        C.coll("STRUCTURE_" + L, COLL)
    define_openings()
    build_walls(bds)
    build_slabs(bds)
    build_core_walls(bds)
    for o in OPS:
        if o["layout"]:
            build_window(o, "STRUCTURE_" + o["level"], bds)
    build_garage_doors()
    build_balconies()
    build_canopy()
    build_roof()
    build_rainwater()
    build_shop()
    build_portals()
    write_openings()
    _sweep_orphans()
    return bpy.data.collections[COLL]


# ====================================================================== тест
CAMS = {
    # име: (позиция, точка, обектив, (ширина, височина), shift_y)
    "c9518_front_right": ((23.8, -13.9, 2.00), (10.6, 0.3, 7.3), 27, (480, 640), 0.0),
    "c9513_front":       ((7.1, -27.0, 1.60), (7.1, 0.0, 1.60), 30, (480, 640), 0.24),
    "c9517_drone_front": ((7.2, -22.9, 23.9), (7.0, -6.8, 12.0), 37, (480, 640), 0.0),
    "c9514_drone_corner": ((28.0, -3.8, 24.5), (13.0, 3.0, 7.0), 24, (480, 640), 0.0),
    "c9515_east":        ((36.0, -12.0, 2.50), (20.5, -2.0, 6.2), 40, (480, 640), 0.0),
    "int_a3_living":     ((3.15, 5.6, 8.10), (1.6, -1.0, 7.75), 14, (960, 640), 0.0),
    # детайли за самопроверка
    "d_frame":           ((9.5, -7.0, 2.2), (5.5, -0.5, 5.6), 22, (960, 640), 0.0),
    "d_entrance":        ((19.5, 9.5, 1.7), (14.2, 6.8, 2.3), 24, (960, 640), 0.0),
    "d_roof":            ((22.0, 18.0, 24.0), (9.0, 6.0, 15.5), 26, (960, 640), 0.0),
    "d_back":            ((7.0, 21.0, 1.70), (7.0, 11.8, 6.5), 22, (960, 640), 0.0),
}


def _test_ground():
    if bpy.data.objects.get("TEST_GROUND"):
        return
    gm = C.pbr("TEST_ground_mat", "#8f8b85", rough=0.85, tex="interlocking_concrete_pavers", tile=1.6, nor=0.6)
    ob = C.box("TEST_GROUND", -80, 95, -90, 90, -0.30, -0.005, gm)
    gr = C.pbr("TEST_grass_mat", "#5e7a3a", rough=0.95, tex="leafy_grass", tile=2.0, nor=0.8)
    C.box("TEST_GRASS_W", -60, -3.0, -40, 60, -0.30, 0.02, gr)
    C.box("TEST_GRASS_E", 18.5, 80, -40, 60, -0.30, 0.02, gr)


HDRI = "kloofendal_48d_partly_cloudy_puresky"
HDRI_SUN_U, HDRI_SUN_ELEV = .59497, 47.86  # Най-ярката точка в HDRI (измерено).
SUN_BEARING, SUN_ELEVATION = 222.0, 29.05
SKY_STRENGTH = .96


def _test_world(strength=SKY_STRENGTH, sun_bearing=SUN_BEARING):
    """Дневно небе от Poly Haven с посока на слънцето югозапад."""
    sc = bpy.context.scene
    w = bpy.data.worlds.get("STR_TEST_WORLD") or bpy.data.worlds.new("STR_TEST_WORLD")
    sc.world = w
    try:
        w.use_nodes = True
    except Exception:
        pass
    nt = w.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    env.image = bpy.data.images.load(C.ph_hdri(HDRI, "4k"), check_existing=True)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    # посока на слънцето в HDRI: atan2(y, x) = pi - 2*pi*u ; желана: 90° - азимут (от север по часовника)
    a0 = math.pi - 2 * math.pi * HDRI_SUN_U
    a1 = math.radians(90.0 - sun_bearing)
    mp.inputs["Rotation"].default_value = (0, 0, -(a1 - a0))
    # Подравняваме слънчевия диск с аналитичната светлина, без да местим хоризонта.
    mp.inputs["Scale"].default_value[2] = (math.tan(math.radians(HDRI_SUN_ELEV)) /
                                          math.tan(math.radians(SUN_ELEVATION)))
    nt.links.new(tc.outputs["Generated"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], env.inputs["Vector"])
    # Дискът в EXR/HDR достига 73 899 при средна яркост 0.7. Отделният SUN осветява
    # директно и така не разчитаме на случайно попадение в едва няколкото му пиксела.
    limit = nt.nodes.new("ShaderNodeVectorMath")
    limit.operation = "MINIMUM"
    limit.inputs[1].default_value = (12., 12., 12.)
    nt.links.new(env.outputs["Color"], limit.inputs[0])
    nt.links.new(limit.outputs[0], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = strength
    nt.links.new(bg.outputs[0], out.inputs[0])
    return w


def run_test(args):
    import time
    C.clear_scene()
    t0 = time.time()
    others = []
    for mod in ["build_site", "build_core", "build_apt3"]:
        if os.path.exists(os.path.join(HERE, mod + ".py")):
            others.append(mod)
    build()
    print("structure built in %.1fs, objects: %d" % (time.time() - t0, len(bpy.data.collections[COLL].all_objects)))
    for mod in others:
        if mod in args.get("skip", []):
            continue
        try:
            m = __import__(mod)
            m.build()
            print("built", mod)
        except Exception as e:
            print("!! %s failed: %r" % (mod, e))
    if "build_site" not in others or "build_site" in args.get("skip", []):
        if args.get("quick"):
            C.quick_world()
        else:
            _test_world(args.get("sky", 1.0))
        _test_ground()
    spp = args.get("spp", 24)
    outdir = os.path.join(C.CHECKS, "structure")
    os.makedirs(outdir, exist_ok=True)
    names = args.get("cams") or [k for k in CAMS if not k.startswith("d_")]
    sc = args.get("scale", 1.0)
    for nmc in names:
        loc, look, lens, res, shy = CAMS[nmc]
        res = (int(res[0] * sc), int(res[1] * sc))
        C.setup_cycles(spp, res, threads=args.get("threads", 2))
        cam = C.persp_camera("CAM_" + nmc, loc, look, lens)
        cam.data.sensor_fit = "AUTO"
        cam.data.shift_y = shy
        # празната черупка няма осветление – за проверката вътре се вдига експозицията
        bpy.context.scene.view_settings.exposure = 1.3 if nmc.startswith("int_") else 0.0
        t1 = time.time()
        C.render_to(os.path.join(outdir, nmc + ".jpg"), cam)
        print("rendered %s in %.1fs" % (nmc, time.time() - t1))
    if args.get("save"):
        C.save(os.path.join(OUT_DIR, "structure_test.blend"))


def _parse(argv):
    a = dict(cams=[], spp=24, scale=1.0, skip=[], threads=2)
    i = 0
    while i < len(argv):
        x = argv[i]
        if x == "--spp":
            a["spp"] = int(argv[i + 1]); i += 2; continue
        if x == "--scale":
            a["scale"] = float(argv[i + 1]); i += 2; continue
        if x == "--threads":
            a["threads"] = int(argv[i + 1]); i += 2; continue
        if x == "--skip":
            a["skip"].append(argv[i + 1]); i += 2; continue
        if x == "--sky":
            a["sky"] = float(argv[i + 1]); i += 2; continue
        if x == "--quick":
            a["quick"] = True; i += 1; continue
        if x == "--save":
            a["save"] = True; i += 1; continue
        if x == "--cam":        # --cam NAME x,y,z lx,ly,lz lens [w,h]  (временна камера за калибриране)
            nm, loc, look, lens = argv[i + 1], argv[i + 2], argv[i + 3], argv[i + 4]
            res = (480, 640)
            i += 5
            if i < len(argv) and "," in argv[i] and not argv[i].startswith("-"):
                res = tuple(int(v) for v in argv[i].split(",")); i += 1
            CAMS[nm] = (tuple(float(v) for v in loc.split(",")), tuple(float(v) for v in look.split(",")),
                        float(lens), res, 0.0)
            a["cams"].append(nm)
            continue
        if x in CAMS:
            a["cams"].append(x)
        i += 1
    return a


if __name__ == "__main__":
    argv = sys.argv[1:]
    if "--test" in argv:
        run_test(_parse([x for x in argv if x != "--test"]))
    elif "--build" in argv:
        C.clear_scene()
        build()
        print("openings:", OPENINGS_JSON)
