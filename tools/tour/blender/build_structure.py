#!/usr/bin/env python3
"""
build_structure.py – обвивката на сградата: колекции STRUCTURE (+ STRUCTURE_<ниво>) и PORTALS.

Собственост (SPEC §2–3): външни стени на два слоя (външна мазилка/травертин + вътрешен бял слой),
плочи (долната страна = бял таван), стени на ядрото (стълбищна клетка, асансьорна шахта,
междуапартаментни стени, стени на коридора) с отворите за вратите, всички външни прозорци и
балконски врати (антрацитни профили, делители, стъкло, подпрозоречни лайсни, ръбове),
4-те „рамки“ (заливи A и C на F1 и F4) със страничните отвори и LED луните в таваните им,
конзолните балкони F2/F3 със стъклените парапети, гаражните врати и травертиновите пиластри,
козирката на входа, задните лоджии, покривът с атиката, обшивката, надстройката, комините и
климатиците, фалшивите интериори зад неразгледаните прозорци и магазинът.
Порталите (C.portal) са на всички отвори на ап. 3 (F2), прозорците на коридорите/стълбището и входа.
Пише /home/user/tour-work/out/openings.json (списък на всички отвори) за другите модули.

  python build_structure.py --test [cam ...] [--spp N] [--scale 1.0]
"""
import sys, os, math, json, random

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import bpy, bmesh
from mathutils import Vector
import common as C

COLL = "STRUCTURE"
PCOLL = "PORTALS"
W, D = C.W, C.D                 # 14.20 × 11.80
EW = C.EXT_WALL                 # 0.35 външна стена
SK = 0.15                       # външен слой (мазилка/травертин) = дълбочина на външния ръб до профила
FIN = 0.02                      # горе на конструктивната плоча = кота на пода − FIN (настилката е на другите модули)
TRAV_TOP = 3.30                 # горе на травертина на партера
FR_T = 0.30                     # стени на рамките
LV = C.LEVEL
FLOORS = ["F1", "F2", "F3", "F4"]
NEXT = {"G": "F1", "F1": "F2", "F2": "F3", "F3": "F4", "F4": "ROOF"}
BAY_A = (0.00, 3.65)
BAY_C = (7.65, 11.25)
STAIR_HOLE = (11.35, 13.85, 8.40, 11.65)    # отвор в плочите F1–F4 над стълбището (X0, X1, Y0, Y1)
LOGGIA = (8.32, 10.79, 10.40)               # задна лоджия: X0, X1, задна стена Y
ROOF_Z = 15.30                              # горе на покривната настилка
PH = (9.20, 12.00, 7.90, 10.70, 17.45)      # надстройка над шахтата: X0, X1, Y0, Y1, горе (не се вижда от терена)
OUT_DIR = os.path.join(C.WORK, "out")
OPENINGS_JSON = os.path.join(OUT_DIR, "openings.json")


def ceil_z(L):
    return 3.35 if L == "G" else LV[NEXT[L]] - 0.20


def slab_zone(L):
    """(долу, горе) на плочата под нивото L (F1..F4, ROOF)."""
    if L == "F1":
        return 3.35, LV["F1"] - FIN
    if L == "ROOF":
        return 15.00, 15.20
    return LV[L] - 0.20, LV[L] - FIN


def landing_z(L):
    """Междинна площадка на рамото над нивото L (по SPEC §4/§7)."""
    return 1.875 if L == "G" else LV[L] + 9 * (2.90 / 17.0)


# ====================================================================== материали на модула
def _mat_sheer(name, col="#f3f0ea", opacity=0.55):
    m, new = C._new_mat(name)
    if not new:
        return m
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    df = nt.nodes.new("ShaderNodeBsdfDiffuse")
    df.inputs["Color"].default_value = C.hexcol(col)
    tl = nt.nodes.new("ShaderNodeBsdfTranslucent")
    tl.inputs["Color"].default_value = C.hexcol(col)
    m1 = nt.nodes.new("ShaderNodeMixShader")
    m1.inputs[0].default_value = 0.45
    nt.links.new(df.outputs[0], m1.inputs[1])
    nt.links.new(tl.outputs[0], m1.inputs[2])
    m2 = nt.nodes.new("ShaderNodeMixShader")
    m2.inputs[0].default_value = opacity
    nt.links.new(tr.outputs[0], m2.inputs[1])
    nt.links.new(m1.outputs[0], m2.inputs[2])
    nt.links.new(m2.outputs[0], out.inputs[0])
    return m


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
    "STR_dummy_wall": lambda n: C.pbr(n, "#e6e0d6", rough=0.9),
    "STR_sheer":      lambda n: _mat_sheer(n),
    "STR_sheer_warm": lambda n: _mat_sheer(n, "#efe6d6", 0.6),
    "STR_blind":      lambda n: C.pbr(n, "#e4ded3", rough=0.85, sss=0.2, tex="rough_linen", tile=0.4, nor=0.3),
    "STR_inner_sill": lambda n: C.pbr(n, "#eeebe5", rough=0.22, coat=0.2),
    "STR_dark":       lambda n: C.pbr(n, "#141414", rough=0.9),
    "STR_ac":         lambda n: C.pbr(n, "#d6d6d2", rough=0.38, metal=0.15),
    "STR_ac_grille":  lambda n: C.pbr(n, "#2b2c2e", rough=0.5, metal=0.4),
    "STR_rubber":     lambda n: C.pbr(n, "#1c1c1c", rough=0.7),
    "STR_fabric_grey": lambda n: C.pbr(n, "#7d7a76", rough=0.92, tex="rough_linen", tile=0.4, nor=0.6, sheen=0.4),
    "STR_fabric_blue": lambda n: C.pbr(n, "#3c4a5c", rough=0.92, tex="rough_linen", tile=0.4, nor=0.6, sheen=0.4),
    "STR_linen_white": lambda n: C.pbr(n, "#f0ede8", rough=0.9, tex="rough_linen", tile=0.6, nor=0.4, sheen=0.3),
    "STR_lamp_warm":  lambda n: C.emission(n, "#ffcf96", 5.0),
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
    "N": dict(axis="x", face=D, sign=-1, inward=(0, -1, 0)),
    "W": dict(axis="y", face=0.0, sign=+1, inward=(1, 0, 0)),
    "E": dict(axis="y", face=W, sign=-1, inward=(-1, 0, 0)),
    # стената x 8.20–8.32 между спалня 4 и лоджията (външното лице е към лоджията, x = 8.32)
    "LG": dict(axis="y", face=LOGGIA[0], sign=-1, inward=(-1, 0, 0), thick=0.12, fd0=0.025),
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
             kind=kind, layout=layout, sill=False, board=False, portal=False, dummy=None, glass="STR_glass",
             apt3=False, core=False, room=None)
    d.update(kw)
    OPS.append(d)
    return d


def define_openings():
    OPS.clear()
    # ---------------- партер
    for i, (x0, x1) in enumerate([(0.55, 3.25), (4.00, 6.90), (7.70, 10.60), (11.40, 13.80)]):
        op("G_garage%d" % (i + 1), "G", "S", x0, x1, 0.0, C.GARAGE_Z + 2.25, "garage")
    op("G_entrance", "G", "E", 6.40, 7.90, C.LOBBY_Z, 3.10, "entrance", portal=True, core=True)
    op("G_wc", "G", "E", 5.10, 5.60, 1.70, 2.20, "window", "w05", sill=True, glass="STR_glass_frost")
    op("G_shopdoor", "G", "W", 9.10, 10.10, 0.0, 2.90, "door", "shopdoor", dummy="shop")
    op("G_shopwin_w", "G", "W", 6.85, 8.55, 0.40, 2.90, "window", "shop_w", sill=True, dummy="shop")
    for i, (x0, x1) in enumerate([(0.80, 3.60), (4.10, 6.90), (7.40, 8.30)]):
        op("G_shopwin_n%d" % (i + 1), "G", "N", x0, x1, 0.15, 3.05, "window",
           "shop" if x1 - x0 > 2 else "shop_n", sill=True, dummy="shop")
    # ---------------- прозорци на стълбището (по един на рамо, на задната стена, около площадката)
    for L in ["G", "F1", "F2", "F3"]:
        zl = landing_z(L)
        op(L + "_stair", L, "N", 12.10, 13.40, zl + 0.45, zl + 1.95, "window", "stair",
           sill=True, board=True, portal=True, core=True, room="stair")
    # ---------------- етажи
    for L in FLOORS:
        f = LV[L]
        a3 = (L == "F2")
        # предна фасада
        if L in ("F1", "F4"):
            op(L + "_A", L, "S", 0.50, 3.20, f - FIN, f + 2.50, "balcony_door", "balcA_fr", dummy="odd_living")
        else:
            op(L + "_A", L, "S", 0.45, 3.45, f - FIN, f + 2.50, "balcony_door", "balcA",
               portal=a3, apt3=a3, room="a3_living" if a3 else None, dummy=None if a3 else "odd_living")
        op(L + "_B", L, "S", 4.20, 7.10, f - FIN, f + 2.40, "window", "bayB", sill=True, dummy="even_living")
        op(L + "_C", L, "S", 8.10, 10.80, f - FIN, f + 2.50, "balcony_door", "balcC", dummy="even_bed5")
        op(L + "_D1", L, "S", 11.60, 12.20, f + 0.40, f + 2.60, "window", "bayD", sill=True, board=True, dummy="even_bed6")
        op(L + "_D2", L, "S", 12.65, 13.65, f + 0.40, f + 2.60, "window", "bayD", sill=True, board=True, dummy="even_bed6")
        # лява фасада (запад) – нечетният апартамент
        op(L + "_W_living", L, "W", 3.40, 4.60, f + 0.50, f + 2.70, "window", "w12", sill=True, board=True,
           portal=a3, apt3=a3, room="a3_living" if a3 else None, dummy=None if a3 else "odd_living")
        op(L + "_W_bath", L, "W", 7.30, 7.90, f + 1.60, f + 2.20, "window", "w06", sill=True, glass="STR_glass_frost",
           portal=a3, apt3=a3, room="a3_bath" if a3 else None, dummy=None if a3 else "odd_bath")
        op(L + "_W_bed5", L, "W", 8.60, 10.60, f + 0.50, f + 2.70, "window", "w20", sill=True, board=True,
           portal=a3, apt3=a3, room="a3_bed5" if a3 else None, dummy=None if a3 else "odd_bed5")
        # задна фасада (север)
        op(L + "_N_bed4", L, "N", 5.30, 7.30, f + 0.50, f + 2.70, "window", "w20", sill=True, board=True,
           portal=a3, apt3=a3, room="a3_bed4" if a3 else None, dummy=None if a3 else "odd_bed4")
        op(L + "_N_loggia", L, "N", LOGGIA[0], LOGGIA[1], f - FIN, ceil_z(L), "loggia",
           apt3=a3, room="a3_loggia" if a3 else None)
        op(L + "_LG_door", L, "LG", 10.55, 11.35, f - FIN, f + 2.50, "balcony_door", "ldoor",
           portal=a3, apt3=a3, room="a3_bed4" if a3 else None, dummy=None if a3 else "odd_bed4")
        # дясна фасада (изток) – четният апартамент и коридорът
        op(L + "_E_bed6", L, "E", 1.20, 3.20, f + 0.50, f + 2.70, "window", "w20", sill=True, board=True, dummy="even_bed6")
        op(L + "_E_narrow", L, "E", 3.80, 4.40, f + 0.50, f + 2.70, "window", "bayD", sill=True, board=True,
           dummy="even_bed6")
        op(L + "_E_bath", L, "E", 5.10, 5.70, f + 1.60, f + 2.20, "window", "w06", sill=True, glass="STR_glass_frost",
           dummy="even_bath")
        op(L + "_E_false", L, "E", 9.25, 10.85, f + 0.40, f + 2.60, "false_window", "hall", sill=True)
        op(L + "_E_hall", L, "E", 6.65, 8.15, f + 0.40, f + 2.60, "window", "hall", sill=True, board=True,
           portal=True, core=True, room=L.lower() + "_hall")


def rough(o):
    """Груб отвор в стената (u0, u1, z0, z1): с място за подпрозоречната лайсна отдолу."""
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
    if name == "balcA":           # прозорец 2.00 + врата 0.90 (обща рамка с делител), вратата вдясно
        return dict(cols=[1.0, 1.0, w - 2.0], rows=[[0.45, h - 0.45], [0.45, h - 0.45], [h]],
                    oper=[(0, 1), (2, 0)], door=[2])
    if name == "balcA_fr":
        c = w / 3.0
        return dict(cols=[c, c, c], rows=[[0.45, h - 0.45], [0.45, h - 0.45], [h]], oper=[(2, 0)], door=[2])
    if name == "balcC":           # вратата вляво
        c = w / 3.0
        return dict(cols=[c, c, c], rows=[[h], [0.45, h - 0.45], [0.45, h - 0.45]], oper=[(0, 0), (2, 1)], door=[0])
    if name == "bayD":
        return dict(cols=[w], rows=[[0.55, h - 0.55]], oper=[(0, 1)], door=[])
    if name == "hall":
        return dict(cols=[w / 2, w / 2], rows=[[h], [h]], oper=[(1, 0)], door=[])
    if name == "w12":
        return dict(cols=[w], rows=[[0.50, h - 0.50]], oper=[(0, 1)], door=[])
    if name == "w20":
        return dict(cols=[w / 2, w / 2], rows=[[0.50, h - 0.50], [0.50, h - 0.50]], oper=[(0, 1)], door=[])
    if name in ("w06", "w05"):
        return dict(cols=[w], rows=[[h]], oper=[(0, 0)], door=[])
    if name == "stair":
        return dict(cols=[w / 2, w / 2], rows=[[h], [h]], oper=[(0, 0)], door=[])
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


def build_window(o, c):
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
                left_hinge = (ci % 2 == 0)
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
    fo = mk(nm + "_frame", frame + sash + hw, ["window_frame", "metal_black"], c,
            fmat=lambda n, cen, i: 1 if i >= len(frame) + len(sash) else 0)
    C.bevel(fo, 0.0025, 1, harden=False)
    # стъкло – равнини
    bm = bmesh.new()
    for (ga, gb, gza, gzb) in glass:
        vs = [bm.verts.new(P(side, a, dg, zz)) for (a, zz) in [(ga, gza), (gb, gza), (gb, gzb), (ga, gzb)]]
        bm.faces.new(vs)
    go = _finish(nm + "_glass", bm, [o["glass"]], c)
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
                           lbox(side, u0 - 0.04, u1 + 0.04, th, th + 0.03, z0 - 0.03, z0 - 0.002)],
           ["STR_inner_sill"], c)
    return fo, go


# ---------------------------------------------------------------- стени
def facade_extent(side):
    if side in ("S", "N"):
        return 0.0, W
    return SK, D - SK


def inner_extent(side):
    if side in ("S", "N"):
        return SK, W - SK
    return EW, D - EW


TRAV = "STR_travertine"
SKIN_BANDS = [("G", -0.30, TRAV_TOP, TRAV), ("F1", TRAV_TOP, 6.30, "stucco_beige"),
              ("F2", 6.30, 9.20, "stucco_beige"), ("F3", 9.20, 12.10, "stucco_beige"),
              ("F4", 12.10, 15.00, "stucco_beige"), ("ROOF", 15.00, 15.75, "stucco_beige")]
GROOVE = (5.98, 6.02)   # вертикален фуга-канал на източната фасада


def skin_holes(side):
    hs = [rough(o) for o in OPS if o["side"] == side and o["kind"] != "loggia"]
    if side == "N":
        for o in OPS:
            if o["kind"] == "loggia":
                hs.append((LOGGIA[0], LOGGIA[1], o["z0"], o["z1"]))
    if side == "E":
        hs.append((GROOVE[0], GROOVE[1], TRAV_TOP + 0.06, 15.75))
    return hs


FALSE_D = 0.30        # дълбочина на „фалшивия“ прозорец (до тук е изрязан и вътрешният слой)


def inner_holes(side):
    hs = [rough(o) for o in OPS if o["side"] == side and o["kind"] != "loggia"]
    a0, a1 = inner_extent(side)
    for L in ["F1", "F2", "F3", "F4", "ROOF"]:
        sb, st = slab_zone(L)
        if side == "N" and L != "ROOF":
            # над стълбището плочата липсва – там вътрешният слой е непрекъснат
            hs.append((a0, STAIR_HOLE[0], sb, st))
            hs.append((STAIR_HOLE[1], a1, sb, st))
        else:
            hs.append((a0, a1, sb, st))
    if side == "N":
        for o in OPS:
            if o["kind"] == "loggia":
                hs.append((8.20, 11.35, o["z0"], o["z1"]))
    return hs


def build_walls():
    for side in ["S", "N", "W", "E"]:
        a0, a1 = facade_extent(side)
        sh = skin_holes(side)
        for (L, z0, z1, mname) in SKIN_BANDS:
            rs = rect_minus(a0, a1, z0, z1, sh)
            boxes = [lbox(side, r[0], r[1], 0.0, SK, r[2], r[3]) for r in rs]
            ob = mk("STR_%s_skin_%s" % (L, side), boxes, [mname], "STRUCTURE_" + L)
            if ob:
                C.tag(ob, proxy=True, kind="wall", level=L)
        # вътрешен слой – бял, от партера до тавана на F4, с дупки за плочите и отворите
        b0, b1 = inner_extent(side)
        ih = inner_holes(side)
        rs = rect_minus(b0, b1, 0.0, 15.00, ih)
        per = {}
        for r in rs:
            zc = (r[2] + r[3]) / 2
            L = "G" if zc < 3.35 else ("F1" if zc < 6.40 else ("F2" if zc < 9.30 else ("F3" if zc < 12.20 else "F4")))
            per.setdefault(L, []).append(lbox(side, r[0], r[1], SK, EW, r[2], r[3]))
        # гърбът на фалшивите прозорци (отвътре стената остава плътна)
        for o in OPS:
            if o["side"] == side and o["kind"] == "false_window":
                r = rough(o)
                per.setdefault(o["level"], []).append(lbox(side, r[0], r[1], FALSE_D, EW, r[2], r[3]))
                mk("STR_%s_%s_back" % (o["level"], o["id"]), [lbox(side, r[0], r[1], FALSE_D - 0.002, FALSE_D, r[2], r[3])],
                   ["STR_blind"], "STRUCTURE_" + o["level"])
        for L, boxes in per.items():
            mname = TRAV if (side == "S" and L == "G") else "wall_white"
            ob = mk("STR_%s_inner_%s" % (L, side), boxes, [mname], "STRUCTURE_" + L)
            C.tag(ob, proxy=True, kind="wall", level=L)
        # атика – вътрешно лице (мазилка)
        rs = rect_minus(b0, b1, 15.20, 15.75, [])
        ob = mk("STR_ROOF_parapet_%s" % side, [lbox(side, r[0], r[1], SK, EW, r[2], r[3]) for r in rs],
                ["stucco_beige"], "STRUCTURE_ROOF")
        C.tag(ob, proxy=True, kind="wall", level="ROOF")
    # дъно на фуга-канала на източната фасада
    mk("STR_F1_groove_E", [lbox("E", GROOVE[0], GROOVE[1], 0.022, SK, TRAV_TOP + 0.06, 15.75)],
       ["stucco_beige"], "STRUCTURE_F1")
    # травертинов корниз на прехода партер/мазилка (прекъснат под рамките, при козирката и прозореца на стълбището)
    zb0, zb1, pr = TRAV_TOP - 0.03, TRAV_TOP + 0.06, 0.035
    bands = [(BAY_A[1], BAY_C[0], -pr, 0.0, zb0, zb1), (BAY_C[1], W + pr, -pr, 0.0, zb0, zb1),
             (W, W + pr, 0.0, 5.60, zb0, zb1), (W, W + pr, 8.70, D + pr, zb0, zb1),
             (-pr, 12.10, D, D + pr, zb0, zb1), (13.40, W, D, D + pr, zb0, zb1),
             (-pr, 0.0, 0.0, D, zb0, zb1)]
    ob = mk("STR_G_capband", bands, [TRAV], "STRUCTURE_G")
    C.bevel(ob, 0.006, 1, harden=False)


def build_slabs():
    # подземна плоча
    ob = mk("STR_G_groundslab", [(0.0, W, 0.0, D, -0.30, 0.0)], ["concrete", "concrete", TRAV],
            "STRUCTURE_G", fmat=f_topbotside)
    C.tag(ob, proxy=True, kind="floor", level="G")
    sx0, sx1, sy0, sy1 = SK, W - SK, SK, D - SK
    lg = (LOGGIA[0], LOGGIA[1], LOGGIA[2], sy1)
    for L in ["F1", "F2", "F3", "F4", "ROOF"]:
        sb, st = slab_zone(L)
        holes = [] if L == "ROOF" else [STAIR_HOLE, lg]
        rs = rects2d_minus(sx0, sx1, sy0, sy1, holes)
        zm = (sb + st) / 2
        top_m = "roof_membrane" if L == "ROOF" else "concrete"
        o1 = mk("STR_%s_slab_floor" % L, [(r[0], r[1], r[2], r[3], zm, st) for r in rs],
                [top_m, "ceiling_white", "wall_white"], "STRUCTURE_" + L, fmat=f_topbotside)
        C.tag(o1, proxy=True, kind="floor", level=L)
        o2 = mk("STR_%s_slab_ceil" % L, [(r[0], r[1], r[2], r[3], sb, zm) for r in rs],
                [top_m, "ceiling_white", "wall_white"], "STRUCTURE_" + L, fmat=f_topbotside)
        C.tag(o2, proxy=True, kind="ceil", level=L)
        if L != "ROOF":
            ob = mk("STR_%s_loggia_slab" % L, [(lg[0], lg[1], lg[2], lg[3], sb, st)],
                    ["STR_balc_tile", "ceiling_white", "stucco_beige"], "STRUCTURE_" + L, fmat=f_topbotside)
            C.tag(ob, proxy=True, kind="floor", level=L)


def build_core_walls():
    """Стени на ядрото, междуапартаментни стени и стени на коридорите (SPEC §2)."""
    for L in ["G"] + FLOORS:
        f = LV[L]
        z0 = 0.0 if L == "G" else f - FIN
        z1 = ceil_z(L)
        cz = "STRUCTURE_" + L
        dz = C.LOBBY_Z if L == "G" else f
        boxes = []
        # стълбищна клетка – лява стена x 11.10–11.35
        y_end = LOGGIA[2] if L != "G" else D - EW
        boxes.append((11.10, 11.35, 8.20, y_end, z0, z1))
        # асансьорна шахта X 9.45–11.10, Y 8.20–10.20, стени 0.20; вратата X 9.85–10.75 (0.90 × 2.10)
        for r in rect_minus(9.45, 11.10, z0, z1, [(9.85, 10.75, dz, dz + 2.10)]):
            boxes.append((r[0], r[1], 8.20, 8.40, r[2], r[3]))
        boxes.append((10.90, 11.10, 8.40, 10.00, z0, z1))
        boxes.append((9.65, 11.10, 10.00, 10.20, z0, z1))
        # стена x 9.15–9.40 към коридора (врата на „нечетния“ ап. Y 6.70–7.70; на партера – сивата врата Y 7.0–7.9)
        dh = [(7.00, 7.90, C.LOBBY_Z, C.LOBBY_Z + 2.10)] if L == "G" else [(6.70, 7.70, f, f + 2.10)]
        for r in rect_minus(6.42, 8.20, z0, z1, dh):
            boxes.append((9.15, 9.40, r[0], r[1], r[2], r[3]))
        y_end2 = LOGGIA[2] - 0.04 if L != "G" else D - EW
        boxes.append((9.15, 9.45, 8.20, y_end2, z0, z1))
        boxes.append((9.45, 9.65, 8.40, 10.20, z0, z1))
        # стена y 6.20–6.42 (на етажите – врата на „четния“ ап. X 9.65–10.65)
        xs0 = SK + 0.20 if L == "G" else 3.75
        dh = [] if L == "G" else [(9.65, 10.65, f, f + 2.10)]
        for r in rect_minus(xs0, W - EW, z0, z1, dh):
            boxes.append((r[0], r[1], 6.20, 6.42, r[2], r[3]))
        # x 3.75–4.00 (на партера – между гараж 1 и 2)
        boxes.append((3.75, 4.00, EW, 6.20, z0, z1))
        if L == "G":
            boxes.append((7.20, 7.45, EW, 6.20, z0, z1))      # гараж 2 / 3
            boxes.append((10.90, 11.15, EW, 6.20, z0, z1))    # гараж 3 / 4
            # затворено помещение зад шахтата (X 9.65–11.10, Y 10.20–11.45) – стени вече има
        ob = mk("STR_%s_corewalls" % L, boxes, ["wall_white"], cz)
        C.tag(ob, proxy=True, kind="wall", level=L)
        if L != "G":
            build_loggia(L)
    # тъмно вътре в шахтата (зад асансьорните врати)
    mk("STR_G_shaft_dark", [(9.66, 10.89, 8.41, 8.42, 0.0, 15.0)], ["STR_dark"], "STRUCTURE_G")


def build_loggia(L):
    """Задна лоджия X 8.32–10.79, Y 10.40–11.80: странични стени, задна стена, парапет."""
    f = LV[L]
    z0, z1 = f - FIN, ceil_z(L)
    cz = "STRUCTURE_" + L
    x0, x1, yb = LOGGIA
    yf = D - SK
    door = [o for o in OPS if o["id"] == L + "_LG_door"][0]
    dh = [rough(door)]
    white, stucco = [], []
    # лява стена x 8.20–8.32 (с вратата от спалня 4)
    for r in rect_minus(yb, yf, z0, z1, dh):
        white.append((8.20, 8.29, r[0], r[1], r[2], r[3]))
        stucco.append((8.29, 8.32, r[0], r[1], r[2], r[3]))
    # дясна стена x 10.79–11.35
    stucco.append((10.79, 10.83, yb, yf, z0, z1))
    white.append((10.83, 11.35, yb, yf, z0, z1))
    # задна стена
    white.append((8.32, 9.15, 10.30, yb - 0.04, z0, z1))
    white.append((9.45, x1, 10.20, yb - 0.04, z0, z1))
    stucco.append((8.32, x1, yb - 0.04, yb, z0, z1))
    ob = mk("STR_%s_loggia_walls" % L, white + stucco, ["wall_white", "stucco_beige"], cz,
            fmat=lambda n, c, i: 0 if i < len(white) else 1)
    C.tag(ob, proxy=True, kind="wall", level=L)
    rail_glass("STR_%s_loggia_rail" % L, [((x0, D - 0.07), (x1, D - 0.07))], z0, cz)


# ---------------------------------------------------------------- стъклени парапети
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


# ---------------------------------------------------------------- рамки и балкони
def ring_mesh(name, x0, x1, zb, zt, tb, tt, y0, y1, t, c, mats, top_floor=False):
    """„Рамка“: правоъгълен пръстен (външен x0..x1 × zb..zt, вътрешен с дебелини t/tb/tt), изтеглен по Y."""
    bm = bmesh.new()
    O = [(x0, zb), (x1, zb), (x1, zt), (x0, zt)]
    I = [(x0 + t, zb + tb), (x1 - t, zb + tb), (x1 - t, zt - tt), (x0 + t, zt - tt)]
    of = [bm.verts.new((x, y0, z)) for (x, z) in O]
    ifr = [bm.verts.new((x, y0, z)) for (x, z) in I]
    ob = [bm.verts.new((x, y1, z)) for (x, z) in O]
    ib = [bm.verts.new((x, y1, z)) for (x, z) in I]
    for k in range(4):
        j = (k + 1) % 4
        bm.faces.new([of[k], of[j], ifr[j], ifr[k]])          # предно лице
        bm.faces.new([ob[j], ob[k], ib[k], ib[j]])            # задно лице
        bm.faces.new([of[j], of[k], ob[k], ob[j]])            # външни страни
        bm.faces.new([ifr[k], ifr[j], ib[j], ib[k]])          # вътрешни страни
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for fc in bm.faces:
        cen = fc.calc_center_median()
        fc.material_index = 0
        if fc.normal.z > 0.5 and abs(cen.z - (zb + tb)) < 1e-4:
            fc.material_index = 1       # подът на лоджията
        if top_floor and fc.normal.z > 0.5 and abs(cen.z - zt) < 1e-4:
            fc.material_index = 1       # горе – подът на балкона над рамката
    return _finish(name, bm, mats, c)


def build_frames_balconies():
    for L in ["F1", "F4"]:
        f = LV[L]
        cz = "STRUCTURE_" + L
        if L == "F1":
            zb, zt, tb, tt = 3.00, LV["F2"] - FIN, (f - FIN) - 3.00, (LV["F2"] - FIN) - 6.10
        else:
            zb, zt, tb, tt = f - FIN - 0.38, 15.75, 0.38, 15.75 - 15.00
        for bay, (x0, x1) in (("A", BAY_A), ("C", BAY_C)):
            nm = "STR_%s_frame_%s" % (L, bay)
            ob = ring_mesh(nm, x0, x1, zb, zt, tb, tt, -C.PROJ, 0.0, FR_T, cz,
                           ["stucco_taupe", "STR_balc_tile"], top_floor=(L == "F1"))
            fl = zb + tb
            # страничните отвори (без стъкло) в двете странични стени: 0.9 × 1.6
            cut = C.box(nm + "_cut", x0 - 0.2, x1 + 0.2, -1.30, -0.40, fl + 0.15, fl + 1.75, None, cz)
            md = ob.modifiers.new("cut", "BOOLEAN")
            md.operation = "DIFFERENCE"
            md.solver = "EXACT"
            md.object = cut
            C.bevel(ob, 0.02, 3, harden=True)
            bpy.context.view_layer.update()
            C.apply_mods(ob)
            bpy.data.objects.remove(cut, do_unlink=True)
            C.uv_box(ob)
            # горната плоча на рамката на F1 е подът на балкона на F2 (точка a3_balcony) – по нея се ходи
            C.tag(ob, proxy=True, kind="wall", level=L)
            if L == "F1":
                C.tag(ob, floor=True, floor_z=zt, room="a3_balcony" if bay == "A" else "ap4_balcony")
            # стъклен парапет отпред (вътре в рамката) и в страничните отвори
            rail_glass(nm + "_rail", [((x0 + FR_T, -1.47), (x1 - FR_T, -1.47))], fl, cz)
            for xs in (x0 + FR_T / 2, x1 - FR_T / 2):
                rail_glass(nm + "_siderail_%d" % int(xs * 100), [((xs, -1.30), (xs, -0.40))], fl + 0.15, cz,
                           h=0.90, base=True, cap=True)
            # LED луни в тавана на рамката
            soff = zt - tt
            for k, xx in enumerate([x0 + (x1 - x0) * 0.32, x0 + (x1 - x0) * 0.68]):
                downlight(nm + "_led%d" % k, xx, -0.80, soff, cz, energy=6.0)
            # обшивка на рамката на F4 (горе е на нивото на атиката)
            if L == "F4":
                mk(nm + "_coping", [(x0 - 0.03, x1 + 0.03, -C.PROJ - 0.03, EW + 0.03, 15.75, 15.80),
                                    (x0 - 0.03, x1 + 0.03, -C.PROJ - 0.03, -C.PROJ - 0.02, 15.71, 15.75)],
                   ["metal_coping"], cz)
            # парапет на балкона на F2 над рамката на F1
            if L == "F1":
                czb = "STRUCTURE_F2"
                zz = LV["F2"] - FIN
                rail_glass("STR_F2_balc_%s_rail" % bay,
                           [((x0 + 0.07, -C.PROJ + 0.07), (x1 - 0.07, -C.PROJ + 0.07)),
                            ((x0 + 0.07, -C.PROJ + 0.07), (x0 + 0.07, -0.005)),
                            ((x1 - 0.07, -C.PROJ + 0.07), (x1 - 0.07, -0.005))], zz, czb)
    # конзолни балкони на F3 (на F2 балконът е горната плоча на рамката на F1)
    L = "F3"
    zz = LV[L] - FIN
    for bay, (x0, x1) in (("A", BAY_A), ("C", BAY_C)):
        nm = "STR_F3_balc_%s" % bay
        ob = mk(nm, [(x0, x1, -C.PROJ, 0.0, zz - 0.38, zz)], ["STR_balc_tile", "stucco_taupe"],
                "STRUCTURE_F3", fmat=f_top_other)
        C.bevel(ob, 0.015, 2, harden=True)
        C.tag(ob, proxy=True, kind="floor", level=L)
        rail_glass(nm + "_rail", [((x0 + 0.07, -C.PROJ + 0.07), (x1 - 0.07, -C.PROJ + 0.07)),
                                  ((x0 + 0.07, -C.PROJ + 0.07), (x0 + 0.07, -0.005)),
                                  ((x1 - 0.07, -C.PROJ + 0.07), (x1 - 0.07, -0.005))], zz, "STRUCTURE_F3")
        downlight(nm + "_led", (x0 + x1) / 2, -0.80, zz - 0.38, "STRUCTURE_F3", energy=4.0)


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
        mk("STR_G_%s_threshold" % o["id"], [(u0, u1, 0.0, EW, -0.30, C.GARAGE_Z)], ["concrete"], cz)
        z0 = C.GARAGE_Z
        n = int(round((z1 - z0) / 0.10))
        pitch = (z1 - z0 - 0.05) / n
        slats = []
        for k in range(n):
            za = z0 + 0.05 + k * pitch
            slats.append((u0 + 0.045, u1 - 0.045, SK + 0.005, SK + 0.035, za + 0.004, za + pitch - 0.004))
        ob = mk("STR_G_%s_slats" % o["id"], slats, ["garage_door"], cz)
        C.bevel(ob, 0.012, 2, harden=False)
        C.smooth(ob, 40)
        guides = [(u0, u0 + 0.05, SK - 0.005, SK + 0.07, z0, z1), (u1 - 0.05, u1, SK - 0.005, SK + 0.07, z0, z1),
                  (u0 + 0.04, u1 - 0.04, SK + 0.0, SK + 0.04, z0, z0 + 0.05)]
        ob2 = mk("STR_G_%s_guides" % o["id"], guides, ["window_frame"], cz)
        C.bevel(ob2, 0.004, 1, harden=False)
        mk("STR_G_%s_seal" % o["id"], [(u0 + 0.05, u1 - 0.05, SK + 0.005, SK + 0.035, z0, z0 + 0.012)],
           ["STR_garage_seal"], cz)
        C.tag(ob, proxy=True, kind="wall", level="G")


# ---------------------------------------------------------------- козирка на входа
def build_canopy():
    cz = "STRUCTURE_G"
    x0, x1, y0, y1, zb, th, R = W, 15.60, 5.60, 8.70, 3.25, 0.22, 0.70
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
    mk("STR_G_entrance_reveal", [lbox("E", u0, u0 + 0.012, SK, EW, z0, z1), lbox("E", u1 - 0.012, u1, SK, EW, z0, z1),
                                 lbox("E", u0, u1, SK, EW, z1 - 0.012, z1)], [TRAV], cz)


# ---------------------------------------------------------------- покрив
def cyl(name, x, y, z0, z1, r, m, c, seg=20):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r, depth=z1 - z0,
                          matrix=__import__("mathutils").Matrix.Translation((x, y, (z0 + z1) / 2)))
    ob = _finish(name, bm, [m], c)
    C.smooth(ob, 40)
    return ob


def build_roof():
    cz = "STRUCTURE_ROOF"
    ob = mk("STR_ROOF_buildup", [(EW, W - EW, EW, D - EW, 15.20, ROOF_Z)], ["STR_roof"], cz)
    C.tag(ob, proxy=True, kind="floor", level="ROOF")
    t = 0.012
    up = [(EW, W - EW, EW, EW + t, ROOF_Z, ROOF_Z + 0.25), (EW, W - EW, D - EW - t, D - EW, ROOF_Z, ROOF_Z + 0.25),
          (EW, EW + t, EW + t, D - EW - t, ROOF_Z, ROOF_Z + 0.25), (W - EW - t, W - EW, EW + t, D - EW - t, ROOF_Z, ROOF_Z + 0.25)]
    mk("STR_ROOF_upstand", up, ["roof_membrane"], cz)
    # ламаринена обшивка на атиката (без участъците над рамките на F4)
    o, i, z0, z1 = 0.03, EW + 0.03, 15.75, 15.80
    cop = []
    for (xa, xb) in [(BAY_A[1] + 0.03, BAY_C[0] - 0.03), (BAY_C[1] + 0.03, W + o)]:
        cop += [(xa, xb, -o, i, z0, z1), (xa, xb, -o, -o + 0.01, z0 - 0.04, z0)]
    cop += [(-o, W + o, D - i, D + o, z0, z1), (-o, W + o, D + o - 0.01, D + o, z0 - 0.04, z0)]
    cop += [(-o, i, i, D - i, z0, z1), (-o, -o + 0.01, i, D - i, z0 - 0.04, z0)]
    cop += [(W - i, W + o, i, D - i, z0, z1), (W + o - 0.01, W + o, i, D - i, z0 - 0.04, z0)]
    ob = mk("STR_ROOF_coping", cop, ["metal_coping"], cz)
    C.bevel(ob, 0.002, 1, harden=False)
    # надстройка над ядрото (изход/машинно), 2.6 м
    px0, px1, py0, py1, ph = PH[0], PH[1], PH[2], PH[3], PH[4]
    ob = mk("STR_ROOF_penthouse", [(px0, px1, py0, py1, ROOF_Z, ph)], ["stucco_taupe"], cz)
    C.bevel(ob, 0.01, 1, harden=True)
    C.tag(ob, proxy=True, kind="wall", level="ROOF")
    mk("STR_ROOF_penthouse_cap", [(px0 - 0.03, px1 + 0.03, py0 - 0.03, py1 + 0.03, ph, ph + 0.05),
                                  (px0 - 0.03, px1 + 0.03, py0 - 0.03, py0 - 0.02, ph - 0.04, ph)],
       ["metal_coping"], cz)
    # врата (сива стоманена) на западната страна и решетка
    dy0, dy1, dz = 8.80, 9.70, ph - ROOF_Z - 0.25
    zu = ROOF_Z + 0.20
    mk("STR_ROOF_penthouse_upst", [(px0 - t, px1 + t, py0 - t, py0, ROOF_Z, zu), (px0 - t, px1 + t, py1, py1 + t, ROOF_Z, zu),
                                   (px1, px1 + t, py0, py1, ROOF_Z, zu),
                                   (px0 - t, px0, py0, dy0 - 0.15, ROOF_Z, zu), (px0 - t, px0, dy1 + 0.15, py1, ROOF_Z, zu)],
       ["roof_membrane"], cz)
    mk("STR_ROOF_ph_door", [(px0 - 0.035, px0 - 0.005, dy0, dy1, ROOF_Z + 0.15, ROOF_Z + dz)], ["door_grey"], cz)
    mk("STR_ROOF_ph_doorframe", [(px0 - 0.045, px0, dy0 - 0.05, dy0, ROOF_Z + 0.15, ROOF_Z + dz + 0.05),
                                 (px0 - 0.045, px0, dy1, dy1 + 0.05, ROOF_Z + 0.15, ROOF_Z + dz + 0.05),
                                 (px0 - 0.045, px0, dy0 - 0.05, dy1 + 0.05, ROOF_Z + dz, ROOF_Z + dz + 0.05),
                                 (px0 - 0.30, px0, dy0 - 0.15, dy1 + 0.15, ROOF_Z, ROOF_Z + 0.15)],
       ["window_frame", "concrete"], cz, fmat=lambda n, c, i: 1 if i == 3 else 0)
    mk("STR_ROOF_ph_handle", [(px0 - 0.07, px0 - 0.035, dy1 - 0.15, dy1 - 0.12, ROOF_Z + 1.05, ROOF_Z + 1.08),
                              (px0 - 0.075, px0 - 0.06, dy1 - 0.25, dy1 - 0.12, ROOF_Z + 1.05, ROOF_Z + 1.075)],
       ["metal_black"], cz)
    lv = [(px1 + 0.0, px1 + 0.03, 8.9, 9.7, ROOF_Z + 1.1, ROOF_Z + 1.7)]
    for k in range(7):
        zz = ROOF_Z + 1.13 + k * 0.08
        lv.append((px1 + 0.02, px1 + 0.06, 8.92, 9.68, zz, zz + 0.03))
    mk("STR_ROOF_ph_louvre", lv, ["metal_coping"], cz)
    # комини / вентилационни шахти
    for k, (x, y) in enumerate([(2.20, 9.40), (6.10, 10.40), (4.70, 2.80)]):
        mk("STR_ROOF_chimney%d" % k, [(x - 0.25, x + 0.25, y - 0.25, y + 0.25, ROOF_Z, ROOF_Z + 1.15)], ["stucco_beige"], cz)
        legs = [(x + sx * 0.22 - 0.015, x + sx * 0.22 + 0.015, y + sy * 0.22 - 0.015, y + sy * 0.22 + 0.015,
                 ROOF_Z + 1.15, ROOF_Z + 1.30) for sx in (-1, 1) for sy in (-1, 1)]
        mk("STR_ROOF_chimney%d_cap" % k, legs + [(x - 0.33, x + 0.33, y - 0.33, y + 0.33, ROOF_Z + 1.30, ROOF_Z + 1.33),
                                                 (x - 0.27, x + 0.27, y - 0.27, y + 0.27, ROOF_Z + 1.15, ROOF_Z + 1.17)],
           ["metal_coping"], cz)
        mk("STR_ROOF_chimney%d_upst" % k, [(x - 0.25 - t, x + 0.25 + t, y - 0.25 - t, y + 0.25 + t, ROOF_Z, ROOF_Z + 0.18)],
           ["roof_membrane"], cz)
    # климатични тела (външни модули)
    for k, (x, y, rot) in enumerate([(8.45, 8.75, 0), (8.45, 9.95, 0), (12.70, 7.10, 1), (3.40, 10.75, 2)]):
        ac_unit("STR_ROOF_ac%d" % k, x, y, rot, cz)
    # гъбовидни вентилационни отдушници
    for k, (x, y) in enumerate([(1.4, 3.0), (3.2, 6.9), (6.9, 6.6), (7.8, 2.2), (12.2, 2.6), (13.0, 5.4)]):
        cyl("STR_ROOF_vent%d" % k, x, y, ROOF_Z, ROOF_Z + 0.42, 0.055, "metal_coping", cz)
        cyl("STR_ROOF_vent%d_cap" % k, x, y, ROOF_Z + 0.42, ROOF_Z + 0.50, 0.11, "metal_coping", cz)
        cyl("STR_ROOF_vent%d_base" % k, x, y, ROOF_Z, ROOF_Z + 0.04, 0.16, "roof_membrane", cz)
    # кабелен канал от климатиците към надстройката
    mk("STR_ROOF_tray", [(7.78, 7.93, 8.55, 10.45, ROOF_Z + 0.05, ROOF_Z + 0.12),
                         (7.93, px0 - 0.013, 10.30, 10.45, ROOF_Z + 0.05, ROOF_Z + 0.12)], ["metal_coping"], cz)
    # опори (бетонни блокчета) под кабелния канал
    sup = [(7.74, 7.97, yy - 0.06, yy + 0.06, ROOF_Z, ROOF_Z + 0.05) for yy in (8.70, 9.50, 10.25)]
    sup += [(xx - 0.06, xx + 0.06, 10.26, 10.49, ROOF_Z, ROOF_Z + 0.05) for xx in (8.50, 9.05)]
    mk("STR_ROOF_tray_sup", sup, ["concrete"], cz)
    for yy in (8.75, 9.95):      # къси отклонения към климатиците (под тях, без допир до стойките)
        mk("STR_ROOF_tray_br%d" % int(yy * 10), [(7.81, 7.90, yy - 0.04, yy + 0.04, ROOF_Z + 0.12, ROOF_Z + 0.26),
                                                  (7.90, 8.02, yy - 0.04, yy + 0.04, ROOF_Z + 0.20, ROOF_Z + 0.26)],
           ["metal_coping"], cz)
    # роговидни водоотводи (казанчета) на атиката отзад
    for k, x in enumerate([2.0, 12.0]):
        mk("STR_ROOF_scupper%d" % k, [(x - 0.10, x + 0.10, D - 0.02, D + 0.18, 15.32, 15.40)], ["metal_coping"], cz)


def ac_unit(name, x, y, rot, c):
    w, d, h = 0.86, 0.32, 0.62
    if rot % 2 == 0:
        bx = (x - w / 2, x + w / 2, y - d / 2, y + d / 2)
    else:
        bx = (x - d / 2, x + d / 2, y - w / 2, y + w / 2)
    z0 = ROOF_Z + 0.10
    ob = mk(name, [(bx[0], bx[1], bx[2], bx[3], z0, z0 + h)], ["STR_ac"], c)
    C.bevel(ob, 0.012, 2, harden=True)
    rails = []
    if rot % 2 == 0:
        for xx in (bx[0] + 0.08, bx[1] - 0.12):
            rails.append((xx, xx + 0.04, bx[2] - 0.08, bx[3] + 0.08, ROOF_Z, z0))
    else:
        for yy in (bx[2] + 0.08, bx[3] - 0.12):
            rails.append((bx[0] - 0.08, bx[1] + 0.08, yy, yy + 0.04, ROOF_Z, z0))
    mk(name + "_feet", rails, ["STR_rubber"], c)
    # вентилатор на лицевата страна
    import mathutils
    bm = bmesh.new()
    if rot == 0:
        cx, cy, nrm = x - 0.12, bx[2] - 0.004, (0, -1, 0)
    elif rot == 2:
        cx, cy, nrm = x + 0.12, bx[3] + 0.004, (0, 1, 0)
    else:
        cx, cy, nrm = bx[1] + 0.004, y - 0.12, (1, 0, 0)
    mtx = mathutils.Matrix.Translation((cx, cy, z0 + h / 2)) @ Vector(nrm).to_track_quat("Z", "Y").to_matrix().to_4x4()
    bmesh.ops.create_circle(bm, cap_ends=True, radius=0.235, segments=32, matrix=mtx)
    _finish(name + "_fan", bm, ["STR_ac_grille"], c)


# ---------------------------------------------------------------- фалшиви интериори
def fbox(cx, cy, rot, lx0, lx1, ly0, ly1, z0, z1):
    """Кутия в локални координати на мебел (rot ∈ 0/90/180/270, по часовника гледано отгоре), → световна."""
    pts = [(lx0, ly0), (lx1, ly1)]
    out = []
    for (lx, ly) in pts:
        if rot == 0:
            out.append((cx + lx, cy + ly))
        elif rot == 90:
            out.append((cx + ly, cy - lx))
        elif rot == 180:
            out.append((cx - lx, cy - ly))
        else:
            out.append((cx - ly, cy + lx))
    (xa, ya), (xb, yb) = out
    return (min(xa, xb), max(xa, xb), min(ya, yb), max(ya, yb), z0, z1)


def furn_sofa(nm, cx, cy, rot, f, c, w=2.10, mat="STR_fabric_grey"):
    """Диван с гръб към локалното +Y."""
    b = [fbox(cx, cy, rot, -w / 2, w / 2, -0.45, 0.45, f + 0.08, f + 0.42),
         fbox(cx, cy, rot, -w / 2, w / 2, 0.22, 0.45, f + 0.42, f + 0.82),
         fbox(cx, cy, rot, -w / 2, -w / 2 + 0.18, -0.45, 0.45, f + 0.42, f + 0.62),
         fbox(cx, cy, rot, w / 2 - 0.18, w / 2, -0.45, 0.45, f + 0.42, f + 0.62)]
    ob = mk(nm, b, [mat], c)
    C.bevel(ob, 0.03, 2, harden=False)
    mk(nm + "_legs", [fbox(cx, cy, rot, sx * (w / 2 - 0.08) - 0.02, sx * (w / 2 - 0.08) + 0.02,
                           sy * 0.37 - 0.02, sy * 0.37 + 0.02, f, f + 0.08) for sx in (-1, 1) for sy in (-1, 1)],
       ["metal_black"], c)
    pil = [fbox(cx, cy, rot, -0.75, -0.30, 0.10, 0.24, f + 0.42, f + 0.80),
           fbox(cx, cy, rot, 0.30, 0.75, 0.10, 0.24, f + 0.42, f + 0.80)]
    ob = mk(nm + "_pillows", pil, ["fabric_linen"], c)
    C.bevel(ob, 0.04, 2, harden=False)


def furn_bed(nm, cx, cy, rot, f, c, w=1.60, l=2.05):
    """Легло с табла към локалното +Y."""
    b = [fbox(cx, cy, rot, -w / 2 - 0.04, w / 2 + 0.04, -l / 2, l / 2, f + 0.06, f + 0.32)]
    ob = mk(nm + "_frame", b, ["fabric_linen"], c)
    C.bevel(ob, 0.02, 2, harden=False)
    ob = mk(nm + "_mattress", [fbox(cx, cy, rot, -w / 2, w / 2, -l / 2 + 0.02, l / 2 - 0.02, f + 0.32, f + 0.55)],
            ["STR_linen_white"], c)
    C.bevel(ob, 0.05, 3, harden=False)
    ob = mk(nm + "_duvet", [fbox(cx, cy, rot, -w / 2 - 0.05, w / 2 + 0.05, -l / 2 - 0.03, l / 2 - 0.55, f + 0.40, f + 0.60)],
            ["STR_linen_white"], c)
    C.bevel(ob, 0.05, 3, harden=False)
    ob = mk(nm + "_head", [fbox(cx, cy, rot, -w / 2 - 0.08, w / 2 + 0.08, l / 2, l / 2 + 0.09, f + 0.06, f + 1.15)],
            ["fabric_linen"], c)
    C.bevel(ob, 0.03, 2, harden=False)
    pil = [fbox(cx, cy, rot, -w / 2 + 0.08, -0.04, l / 2 - 0.45, l / 2 - 0.08, f + 0.55, f + 0.70),
           fbox(cx, cy, rot, 0.04, w / 2 - 0.08, l / 2 - 0.45, l / 2 - 0.08, f + 0.55, f + 0.70)]
    ob = mk(nm + "_pillows", pil, ["STR_linen_white"], c)
    C.bevel(ob, 0.05, 3, harden=False)
    for sx in (-1, 1):
        x0 = sx * (w / 2 + 0.12)
        ob = mk(nm + "_ns%d" % (sx + 1), [fbox(cx, cy, rot, min(x0, x0 + sx * 0.45), max(x0, x0 + sx * 0.45),
                                                l / 2 - 0.40, l / 2 - 0.02, f, f + 0.50)], ["oak"], c)
        C.bevel(ob, 0.01, 1, harden=False)


def furn_table(nm, cx, cy, f, c, w=1.40, d=0.85):
    mk(nm, [(cx - w / 2, cx + w / 2, cy - d / 2, cy + d / 2, f + 0.72, f + 0.76)], ["oak"], c)
    mk(nm + "_legs", [(cx + sx * (w / 2 - 0.06) - 0.025, cx + sx * (w / 2 - 0.06) + 0.025,
                       cy + sy * (d / 2 - 0.06) - 0.025, cy + sy * (d / 2 - 0.06) + 0.025, f, f + 0.72)
                      for sx in (-1, 1) for sy in (-1, 1)], ["metal_black"], c)
    ch = []
    for (dx, dy) in [(-0.35, -d / 2 - 0.25), (0.35, -d / 2 - 0.25), (-0.35, d / 2 + 0.25), (0.35, d / 2 + 0.25)]:
        x, y = cx + dx, cy + dy
        ch += [(x - 0.22, x + 0.22, y - 0.22, y + 0.22, f + 0.43, f + 0.48)]
        sy = 1 if dy > 0 else -1
        ch += [(x - 0.22, x + 0.22, y + sy * 0.18, y + sy * 0.22, f + 0.48, f + 0.88)]
        ch += [(x + ax * 0.19 - 0.015, x + ax * 0.19 + 0.015, y + ay * 0.19 - 0.015, y + ay * 0.19 + 0.015, f, f + 0.43)
               for ax in (-1, 1) for ay in (-1, 1)]
    ob = mk(nm + "_chairs", ch, ["fabric_boucle"], c)
    C.bevel(ob, 0.01, 1, harden=False)


def furn_wardrobe(nm, x0, x1, y0, y1, f, c):
    ob = mk(nm, [(x0, x1, y0, y1, f, f + 2.30)], ["lacquer_white"], c)
    C.bevel(ob, 0.004, 1, harden=False)


def furn_lamp(nm, x, y, f, c, lit=False):
    cyl(nm + "_base", x, y, f, f + 0.02, 0.14, "metal_black", c)
    cyl(nm + "_pole", x, y, f + 0.02, f + 1.40, 0.012, "metal_black", c, seg=8)
    cyl(nm + "_shade", x, y, f + 1.40, f + 1.68, 0.21, "lampshade_linen", c)
    if lit:
        C.light(nm + "_light", "POINT", (x, y, f + 1.52), (0, 0, 0), 25.0, temp=2700, size=0.08, c=c)


DUMMY = {
    # нечетен апартамент (F1, F3, F4)
    "odd_living": dict(rect=(EW, 3.75, EW, 6.30), floor="tile_grey_floor"),
    "odd_bath":   dict(rect=(EW, 2.53, 6.42, 8.30), floor="tile_grey_floor"),
    "odd_bed5":   dict(rect=(EW, 4.23, 8.42, D - EW), floor="laminate_oak"),
    "odd_bed4":   dict(rect=(4.35, 8.20, 8.04, D - EW), floor="laminate_oak"),
    # четен апартамент (F1–F4)
    "even_living": dict(rect=(4.00, 7.45, EW, 6.20), floor="tile_grey_floor"),
    "even_bed5":   dict(rect=(7.57, 10.95, EW, 4.80), floor="laminate_oak"),
    "even_bed6":   dict(rect=(11.07, W - EW, EW, 4.60), floor="laminate_oak"),
    "even_bath":   dict(rect=(11.07, W - EW, 4.72, 6.20), floor="tile_grey_floor"),
}
ODD_PARTS = [(EW, 3.75, 6.30, 6.42), (2.53, 2.65, 6.42, 8.42), (EW, 2.65, 8.30, 8.42), (2.65, 9.15, 7.92, 8.04),
             (4.23, 4.35, 8.04, D - EW), (8.20, 8.32, 8.04, LOGGIA[2])]
EVEN_PARTS = [(7.45, 7.57, EW, 6.20), (10.95, 11.07, EW, 6.20), (7.57, 10.95, 4.80, 4.92), (11.07, W - EW, 4.60, 4.72)]
LIT_ROOMS = {("F1", "even_living"), ("F3", "odd_living"), ("F4", "odd_bed4"), ("F2", "even_bed6")}


def build_dummy_interiors():
    rnd = random.Random(366)
    for L in FLOORS:
        f = LV[L]
        cz = C.coll("STRUCTURE_%s_DUMMY" % L, "STRUCTURE_" + L)
        z0, z1 = f - FIN, ceil_z(L)
        parts = list(EVEN_PARTS) + ([] if L == "F2" else list(ODD_PARTS))
        mk("STR_%s_dummy_parts" % L, [(p[0], p[1], p[2], p[3], z0, z1) for p in parts], ["wall_white"], cz)
        rooms = [k for k in DUMMY if (L != "F2" or k.startswith("even"))]
        for rk in rooms:
            r = DUMMY[rk]["rect"]
            mk("STR_%s_dummy_%s_floor" % (L, rk), [(r[0] + 0.001, r[1] - 0.001, r[2] + 0.001, r[3] - 0.001, z0 + 0.001, f)],
               [DUMMY[rk]["floor"]], cz)
            nm = "STR_%s_dm_%s" % (L, rk)
            cx, cy = (r[0] + r[1]) / 2, (r[2] + r[3]) / 2
            if rk == "odd_living":
                furn_sofa(nm + "_sofa", 3.75 - 0.50, 1.90, 90, f, cz, w=2.2,
                          mat=rnd.choice(["STR_fabric_grey", "fabric_linen", "STR_fabric_blue"]))
                mk(nm + "_ctable", [(1.6, 2.4, 1.4, 2.4, f + 0.30, f + 0.36)], ["oak"], cz)
                furn_table(nm + "_dtable", 1.90, 4.40, f, cz, w=0.90, d=0.90)
                mk(nm + "_kitchen", [(EW, EW + 0.62, 4.90, 6.30 - 0.0, f, f + 0.90),
                                     (EW, EW + 0.36, 4.90, 6.30, f + 1.45, f + 2.20)], ["lacquer_white"], cz)
                mk(nm + "_tv", [(EW + 0.005, EW + 0.04, 1.30, 2.55, f + 1.00, f + 1.72)], ["tv_screen"], cz)
                furn_lamp(nm + "_lamp", 3.45, 0.70, f, cz, lit=(L, rk) in LIT_ROOMS)
            elif rk == "even_living":
                furn_sofa(nm + "_sofa", 5.70, 4.90, 0, f, cz, w=2.3,
                          mat=rnd.choice(["STR_fabric_grey", "fabric_linen", "STR_fabric_blue"]))
                mk(nm + "_ctable", [(5.2, 6.2, 3.6, 4.2, f + 0.30, f + 0.36)], ["oak"], cz)
                furn_table(nm + "_dtable", 5.70, 1.70, f, cz)
                furn_lamp(nm + "_lamp", 4.40, 5.70, f, cz, lit=(L, rk) in LIT_ROOMS)
                mk(nm + "_shelf", [(7.45 - 0.40, 7.45 - 0.005, 2.6, 4.4, f, f + 1.9)], ["oak"], cz)
            elif rk in ("odd_bed5",):
                furn_bed(nm + "_bed", 3.10, 10.0, 90, f, cz)
                furn_wardrobe(nm + "_wr", 0.9, 3.2, 8.43, 9.03, f, cz)
            elif rk in ("odd_bed4",):
                furn_bed(nm + "_bed", 5.45, 10.20, 0, f, cz, w=0.90)
                furn_bed(nm + "_bed2", 7.05, 9.30, 90, f, cz, w=0.90)
                furn_wardrobe(nm + "_wr", 4.36, 4.90, 8.05, 9.10, f, cz)
            elif rk == "even_bed5":
                furn_bed(nm + "_bed", 9.30, 3.60, 0, f, cz)
                furn_wardrobe(nm + "_wr", 7.58, 8.18, 1.6, 4.0, f, cz)
            elif rk == "even_bed6":
                furn_bed(nm + "_bed", 12.50, 3.45, 0, f, cz, w=1.40)
                mk(nm + "_desk", [(13.05, 13.85, 0.6, 1.9, f + 0.72, f + 0.76)], ["oak"], cz)
            # мека дневна светлина в стаята (иначе отвън изглеждат черни)
            if "bath" not in rk:
                C.light(nm + "_fill", "AREA", (cx, cy, z1 - 0.05), (0, 0, 0), 7.0 * (r[1] - r[0]) * (r[3] - r[2]) / 10.0,
                        temp=5200, size=(r[1] - r[0]) * 0.7, size_y=(r[3] - r[2]) * 0.7, c=cz)
            if (L, rk) in LIT_ROOMS:
                zc = z1
                bm = bmesh.new()
                import mathutils
                bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=32, radius1=0.20, radius2=0.24,
                                      depth=0.10, matrix=mathutils.Matrix.Translation((cx, cy, zc - 0.05)))
                _finish(nm + "_ceilamp", bm, ["STR_lamp_warm"], cz)
                C.light(nm + "_light", "POINT", (cx, cy, zc - 0.35), (0, 0, 0), 35.0, temp=2800, size=0.15, c=cz)
    # пердета / щори на всички „фалшиви“ прозорци
    for o in OPS:
        if not o["dummy"] or o["dummy"] == "shop" or o["kind"] == "loggia":
            continue
        if "bath" in o["dummy"]:
            continue
        L = o["level"]
        cz = C.coll("STRUCTURE_%s_DUMMY" % L, "STRUCTURE_" + L)
        style = rnd.choices(["sides", "closed", "blind", "none", "sides"], [3, 2, 2, 1, 2])[0]
        if o["side"] == "LG":
            style = rnd.choice(["sides", "none"])
        if o["id"].endswith("_E_narrow") and style in ("sides", "closed"):
            style = "blind"          # до леглото в спалнята няма място за перде
        add_curtain(o, style, cz, rnd)


def add_curtain(o, style, c, rnd):
    side = o["side"]
    s = SIDES[side]
    th = s.get("thick", EW)
    L = o["level"]
    f = LV[L]
    ztop = ceil_z(L) - 0.025          # релсата е закрепена за тавана
    u0, u1 = o["u0"], o["u1"]
    w = u1 - u0
    nm = "STR_%s_%s_curt" % (L, o["id"])
    mat = rnd.choice(["STR_sheer", "STR_sheer", "STR_sheer_warm"])
    if style == "none":
        return
    if style == "blind":
        frac = rnd.uniform(0.25, 0.75)
        zt = o["z1"] - 0.02
        zb = zt - (o["z1"] - o["z0"]) * frac
        dd = s.get("fd0", SK) + FDEP + 0.075
        mk(nm + "_blind", [lbox(side, u0 + 0.07, u1 - 0.07, dd, dd + 0.004, zb, zt)], ["STR_blind"], c)
        mk(nm + "_bar", [lbox(side, u0 + 0.07, u1 - 0.07, dd - 0.006, dd + 0.010, zb - 0.02, zb)], ["metal_coping"], c)
        return
    dc = th + 0.10
    zb = f + 0.015
    # колко може да излезе встрани: до съседния отвор / до ъгъла на стаята
    el, er = 0.25, 0.25
    for q in OPS:
        if q is o or q["side"] != side or q["level"] != L or q["kind"] == "loggia":
            continue
        if q["u1"] <= u0:
            el = min(el, (u0 - q["u1"]) / 2 - 0.02)
        elif q["u0"] >= u1:
            er = min(er, (q["u0"] - u1) / 2 - 0.02)
    rr = DUMMY.get(o["dummy"], {}).get("rect")
    if rr and side != "LG":
        lo, hi = (rr[0], rr[1]) if SIDES[side]["axis"] == "x" else (rr[2], rr[3])
        el = min(el, u0 - lo - 0.03)
        er = min(er, hi - u1 - 0.03)
    if side == "LG":
        er = min(er, D - EW - u1 - 0.03)
    el, er = max(el, 0.0), max(er, 0.0)
    if style == "closed":
        panels = [(u0 - el, u1 + er, 1.6)]
    else:
        pw = min(0.55, max(0.30, w * 0.22))
        panels = [(u0 - el, u0 - el + pw + 0.20, 2.6), (u1 + er - pw - 0.20, u1 + er, 2.6)]
    bm = bmesh.new()
    for (a0, a1, gather) in panels:
        n = max(6, int((a1 - a0) / 0.035))
        rows = []
        for zz in (zb, ztop):
            row = []
            for k in range(n + 1):
                a = a0 + (a1 - a0) * k / n
                amp = 0.035 if gather > 2 else 0.022
                dd = dc + amp * math.sin(2 * math.pi * (a - a0) / (0.14 if gather > 2 else 0.18))
                row.append(bm.verts.new(P(side, a, dd, zz)))
            rows.append(row)
        for k in range(n):
            bm.faces.new([rows[0][k], rows[0][k + 1], rows[1][k + 1], rows[1][k]])
    ob = _finish(nm, bm, [mat], c)
    C.smooth(ob, 80)
    # релса
    mk(nm + "_rail", [lbox(side, u0 - el, u1 + er, dc - 0.02, dc + 0.02, ztop, ztop + 0.025)],
       ["metal_coping"], c)


def build_shop():
    cz = C.coll("STRUCTURE_G_SHOP", "STRUCTURE_G")
    x0, x1, y0, y1 = EW, 9.15, 6.42, D - EW
    mk("STR_G_shop_floor", [(x0, x1, y0, y1, 0.0005, 0.02)], ["STR_shop_floor"], cz)
    ob = mk("STR_G_shop_counter", [(4.40, 5.00, 7.60, 10.20, 0.02, 0.95)], ["lacquer_white"], cz)
    C.bevel(ob, 0.006, 1, harden=False)
    mk("STR_G_shop_counter_top", [(4.37, 5.03, 7.57, 10.23, 0.95, 0.99)], ["oak"], cz)
    for k, (sx0, sx1) in enumerate([(1.0, 3.2), (5.8, 8.0)]):
        sh = [(sx0, sx1, 6.43, 6.80, 0.02, 2.20)]
        mk("STR_G_shop_shelf%d" % k, sh, ["lacquer_white"], cz)
        shelves = [(sx0 + 0.02, sx1 - 0.02, 6.80, 6.82, 0.02 + 0.45 * j, 0.04 + 0.45 * j) for j in range(1, 5)]
        mk("STR_G_shop_shelf%d_b" % k, shelves, ["oak"], cz)
    for k, (px, py) in enumerate([(2.2, 8.0), (2.2, 10.2), (6.8, 8.0), (6.8, 10.2)]):
        mk("STR_G_shop_panel%d" % k, [(px - 0.30, px + 0.30, py - 0.30, py + 0.30, 3.35 - 0.012, 3.35 - 0.001)],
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
        elif side == "LG":
            dd = s["thick"] + 0.012
        else:
            dd = 0.30
        a = P(side, o["u0"], dd, o["z0"])
        b = P(side, o["u1"], dd, o["z1"])
        C.portal("PORTAL_%s" % o["id"], a[0], b[0], a[1], b[1], o["z0"], o["z1"], inward=s["inward"], c=PCOLL)


# ---------------------------------------------------------------- openings.json
def write_openings():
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
                 dummy_room=o["dummy"], ext_sill=o["sill"], inner_board=o["board"])
        out.append(e)
    meta = dict(
        note="Всички размери в метри (Blender). x/y – обхват на отвора в плана (за стени по X: x = ширината, "
             "y = дебелината на стената). z – светлият отвор; профилите са вътре в него. glass_plane – координатата "
             "на стъклото по оста на дебелината; inner_face – вътрешното лице на стената. inward – посока навътре.",
        wall_layers=dict(outer_skin=SK, inner_layer=EW - SK, total=EW, frame_depth_from_face=[SK, SK + FDEP]),
        slab_top_below_floor=FIN,
        slab_zones={L: list(slab_zone(L)) for L in ["F1", "F2", "F3", "F4", "ROOF"]},
        ceilings={L: ceil_z(L) for L in ["G"] + FLOORS},
        stair_hole=dict(x=[STAIR_HOLE[0], STAIR_HOLE[1]], y=[STAIR_HOLE[2], 11.45], levels=FLOORS),
        landings={L: round(landing_z(L), 4) for L in ["G", "F1", "F2", "F3"]},
        core_doors=dict(
            apt_odd=dict(wall="x 9.15–9.40", face_x=9.40, y=[6.70, 7.70], z_rel=[0.0, 2.10], levels=FLOORS),
            apt_even=dict(wall="y 6.20–6.42", face_y=6.42, x=[9.65, 10.65], z_rel=[0.0, 2.10], levels=FLOORS),
            elevator=dict(wall="y 8.20–8.40", face_y=8.20, x=[9.85, 10.75], z_rel=[0.0, 2.10],
                          levels=["G"] + FLOORS, g_floor=C.LOBBY_Z),
            utility_g=dict(wall="x 9.15–9.40", face_x=9.40, y=[7.00, 7.90], z=[C.LOBBY_Z, C.LOBBY_Z + 2.10])),
        frames=dict(F1=dict(z=[3.00, LV["F2"] - FIN], inner_floor=LV["F1"] - FIN, soffit=6.10),
                    F4=dict(z=[LV["F4"] - FIN - 0.38, 15.75], inner_floor=LV["F4"] - FIN, soffit=15.00),
                    bays=dict(A=list(BAY_A), C=list(BAY_C)), y=[-C.PROJ, 0.0], wall=FR_T,
                    side_opening=dict(y=[-1.30, -0.40], z_rel=[0.15, 1.75])),
        balconies=dict(F2="горната плоча на рамката на F1, горе Z %.2f" % (LV["F2"] - FIN),
                       F3="конзола Z %.2f–%.2f" % (LV["F3"] - FIN - 0.38, LV["F3"] - FIN),
                       railing_inset=0.07, railing_h=1.05),
        canopy=dict(x=[W, 15.60], y=[5.60, 8.70], z=[3.25, 3.47], r=0.70),
        roof=dict(slab_top=15.20, finish=ROOF_Z, parapet_top=15.75, coping_top=15.80,
                  penthouse=dict(x=[9.30, 13.40], y=[7.90, 11.00], z=[ROOF_Z, 17.80])),
    )
    os.makedirs(OUT_DIR, exist_ok=True)
    with open(OPENINGS_JSON, "w") as fh:
        json.dump(dict(meta=meta, openings=out), fh, ensure_ascii=False, indent=1)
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


def build():
    _purge()
    C.coll(COLL)
    C.coll(PCOLL)
    for L in ["G"] + FLOORS + ["ROOF"]:
        C.coll("STRUCTURE_" + L, COLL)
    define_openings()
    build_walls()
    build_slabs()
    build_core_walls()
    for o in OPS:
        if o["layout"]:
            build_window(o, "STRUCTURE_" + o["level"])
    build_garage_doors()
    build_frames_balconies()
    build_canopy()
    build_roof()
    build_dummy_interiors()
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
HDRI_SUN_U, HDRI_SUN_ELEV = 0.595, 47.8      # най-ярката точка в HDRI (измерено)


def _test_world(strength=1.0, sun_bearing=200.0):
    """Тестово небе: HDRI от Poly Haven, завъртяно така, че слънцето да е на юг-югозапад (SPEC §6)."""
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
    nt.links.new(tc.outputs["Generated"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], env.inputs["Vector"])
    nt.links.new(env.outputs["Color"], bg.inputs["Color"])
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
