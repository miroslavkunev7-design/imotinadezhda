#!/usr/bin/env python3
"""
build_core.py – ядрото на сградата: колекция CORE (+ CORE_<ниво>).  SPEC §4.

Собственост: настилките на входното фоайе (партер) и на етажните площадки F1–F4 (гранитогрес 120×60,
каменни первази), вградените LED луни, сивата врата на помощното помещение, двукрилата остъклена входна
врата с черни профили, дълги дръжки и надсветлина (в отвора на build_structure), каменният праг и
стъпалото пред входа, асансьорните врати на всички нива (четкана стомана, каса, бутонен панел),
U-образното стълбище от партера до F4 (каменни стъпала и чела, плътно първо рамо на партера, „летящи“
рамена с назъбена долна страна, площадки, черни перила от квадратни пръчки с черна ръкохватка,
предпазен парапет на F4), входните врати на апартаментите 1–8 (антрацит с шевронни канали, дървена
ивица, черна дръжка, номер). Вратата на ап. 3 (F2) е отворена навътре при OPEN_APT3_DOOR = True.

Геометрията на стълбището се изчислява тук и се записва в /home/user/tour-work/out/core_levels.json
(котите на етажите и междинните площадки, рамената, точките stair_g / stair_l1 / stair_l2).

  python build_core.py --test [--cams a,b,...] [--spp N] [--scale S] [--exposure E] [--hdri] [--save]
"""
import sys, os, math, json

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import bpy, bmesh
from mathutils import Vector, Matrix
import common as C

COLL = "CORE"
OPEN_APT3_DOOR = True          # вратата на ап. 3 на F2 е отворена навътре (към коридора на апартамента)
APT3_DOOR_ANGLE = 92.0         # градуси

LV = C.LEVEL
FLOORS = ["F1", "F2", "F3", "F4"]
LEVELS = ["G"] + FLOORS
NEXT = {"G": "F1", "F1": "F2", "F2": "F3", "F3": "F4", "F4": "ROOF"}
FLOOR_Z = {"G": C.LOBBY_Z, "F1": LV["F1"], "F2": LV["F2"], "F3": LV["F3"], "F4": LV["F4"]}
CEIL_Z = {"G": 3.35, "F1": LV["F2"] - 0.20, "F2": LV["F3"] - 0.20, "F3": LV["F4"] - 0.20, "F4": 15.00}
FIN = 0.02                     # настилка над конструктивната плоча (build_structure: горе на плочата = под − 0.02)
DOOR_NUM = {"F1": (1, 2), "F2": (3, 4), "F3": (5, 6), "F4": (7, 8)}

# ---------------------------------------------------------------- стълбище (SPEC §4)
LANE_E = (12.65, 13.85)        # първо рамо, качва се по +Y
LANE_W = (11.35, 12.55)        # второ рамо, качва се по −Y
WALL_E, WALL_W, WALL_N = 13.85, 11.35, 11.45
HOLE_Y0 = 8.40                 # ръбът на отвора в плочите F1–F4 (build_structure)
LAND_Y0 = 10.35                # предният ръб на междинните площадки (площадка Y 10.35–11.45)
LAND_T = 0.30                  # дебелина на площадката
TREAD_T = 0.03                 # каменна стъпка (настилка) върху тялото
NOSE = 0.005                   # стъпката е почти на едно лице с челото (като на IMG_8967)
PLATE_T = 0.13                 # дебелина на „летящото“ рамо под стъпалата (назъбената долна страна)
RAIL_H = 0.92                  # горе на ръкохватката над линията на ръбовете
ENTRY_DOOR_Y = (6.40, 7.90)    # отвор на входа (build_structure)

OUT_DIR = os.path.join(C.WORK, "out")
LEVELS_JSON = os.path.join(OUT_DIR, "core_levels.json")

# точки от SPEC §7 (stair_g е преместена – виж NODE_MOVES)
NODES = {
    "lobby_entry": (13.0, 7.2, 1.75),
    "lobby_mid": (11.0, 7.3, 1.75),
    "stair_g": (12.25, 8.25, 1.75),
    "f1_hall": (11.3, 7.3, 5.20),
    "f2_hall": (11.4, 7.3, 8.10),
}
NODE_MOVES = {"stair_g": ((12.6, 8.15), "първото стъпало е на Y 7.92 по лентата X 12.65–13.85; "
                                        "старата точка е върху 1–2 стъпало и до перилата")}


def stair_plan():
    """Рамената на стълбището. Връща списък по нива G..F3 с двете рамена и площадката."""
    plan = []
    for L in ["G", "F1", "F2", "F3"]:
        f0 = FLOOR_Z[L]
        f1 = FLOOR_Z[NEXT[L]]
        if L == "G":
            # партер → F1: 3.45 м. Първото рамо не бива да влиза в отвора на входа (Y до 7.90),
            # второто трябва да стъпи точно на ръба на плочата F1 (Y 8.40) → 10 + 9 чела.
            n1, n2 = 10, 9
            r1 = 0.1725
            zl = f0 + n1 * r1                      # 1.875
            r2 = (f1 - zl) / n2                    # 0.19167
            t1 = 0.27
        else:
            n1, n2 = 9, 8
            r1 = r2 = (f1 - f0) / 17.0             # 0.17059
            zl = f0 + n1 * r1
            t1 = 0.28
        t2 = (LAND_Y0 - HOLE_Y0) / (n2 - 1)
        y1 = LAND_Y0 - (n1 - 1) * t1
        fl1 = dict(lane=LANE_E, dir=+1, y0=y1, n=n1, r=r1, t=t1, z0=f0, z1=zl,
                   start=("floor" if L == "G" else "slab"), end="landing", solid=(L == "G"))
        fl2 = dict(lane=LANE_W, dir=-1, y0=LAND_Y0, n=n2, r=r2, t=t2, z0=zl, z1=f1,
                   start="landing", end="slab", solid=False)
        plan.append(dict(level=L, f0=f0, f1=f1, landing=zl, flights=[fl1, fl2]))
    return plan


# ====================================================================== материали на модула
def _glass(name, tint="#f4f7f6", refl=1.0, rough=0.0, base=0.06):
    """Тънко архитектурно стъкло (като common.thin_glass, но без черното обратно лице – виж доклада)."""
    m = bpy.data.materials.get(name)
    if m is not None:
        return m
    m = bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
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


def _steel(name, color="#bfc2c6", rough=0.12, aniso=0.8):
    """Четкана неръждаема стомана: вертикална четка (шум, разтеглен по Z), анизотропия по U (хоризонтално)."""
    m, new = C._new_mat(name)
    if not new:
        return m
    nt = m.node_tree
    b = C._bsdf(m)
    C._set(b, "Base Color", C.hexcol(color))
    C._set(b, "Metallic", 1.0)
    C._set(b, "Anisotropic", aniso)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1600.0, 1600.0, 4.0)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 1.0
    nz.inputs["Detail"].default_value = 6.0
    nt.links.new(mp.outputs["Vector"], nz.inputs["Vector"])
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = 0.3
    mr.inputs["From Max"].default_value = 0.7
    mr.inputs["To Min"].default_value = rough * 0.85
    mr.inputs["To Max"].default_value = rough * 1.15
    nt.links.new(nz.outputs["Fac"], mr.inputs["Value"])
    # широки вертикални ивици (по X) – неравномерност на листа, дава светли/тъмни ленти в отраженията
    mp2 = nt.nodes.new("ShaderNodeMapping")
    mp2.inputs["Scale"].default_value = (5.0, 5.0, 0.15)
    nt.links.new(tc.outputs["Object"], mp2.inputs["Vector"])
    nz2 = nt.nodes.new("ShaderNodeTexNoise")
    nz2.inputs["Scale"].default_value = 1.0
    nz2.inputs["Detail"].default_value = 1.0
    nt.links.new(mp2.outputs["Vector"], nz2.inputs["Vector"])
    band = nt.nodes.new("ShaderNodeMapRange")
    band.inputs["From Min"].default_value = 0.35
    band.inputs["From Max"].default_value = 0.65
    band.inputs["To Min"].default_value = 0.7
    band.inputs["To Max"].default_value = 1.6
    nt.links.new(nz2.outputs["Fac"], band.inputs["Value"])
    rmul = nt.nodes.new("ShaderNodeMath"); rmul.operation = "MULTIPLY"
    nt.links.new(mr.outputs["Result"], rmul.inputs[0])
    nt.links.new(band.outputs["Result"], rmul.inputs[1])
    nt.links.new(rmul.outputs[0], b.inputs["Roughness"])
    cmix = nt.nodes.new("ShaderNodeMix"); cmix.data_type = "RGBA"
    cmix.inputs[6].default_value = [x * 0.82 for x in C.hexcol(color)[:3]] + [1.0]
    cmix.inputs[7].default_value = C.hexcol(color)
    nt.links.new(nz2.outputs["Fac"], cmix.inputs["Factor"])
    nt.links.new(cmix.outputs[2], b.inputs["Base Color"])
    bp = nt.nodes.new("ShaderNodeBump")
    bp.inputs["Strength"].default_value = 0.03
    bp.inputs["Distance"].default_value = 0.0003
    nt.links.new(nz.outputs["Fac"], bp.inputs["Height"])
    nt.links.new(bp.outputs["Normal"], b.inputs["Normal"])
    try:
        tg = nt.nodes.new("ShaderNodeTangent")
        tg.direction_type = "UV_MAP"
        nt.links.new(tg.outputs["Tangent"], b.inputs["Tangent"])
    except Exception:
        pass
    return m


def _door_panel(name, color="#545357", width=0.894, strip=0.14, zc=0.95, ang=53.5, pitch=0.068, groove=0.008):
    """Антрацитено крило с шевронни (V) канали – процедурно по координатите на обекта.
    Обектът е с начало на пантата: |x| = разстояние от пантовия ръб, z – височина от долния ръб на крилото.
    Каналите са успоредни линии  |x| + |z − zc| / tg(ang) = k · s  (връх към дървената ивица)."""
    m, new = C._new_mat(name)
    if not new:
        return m
    nt = m.node_tree
    b = C._bsdf(m)
    C._set(b, "Metallic", 0.25)
    C._set(b, "Coat Weight", 0.1)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Object"], sep.inputs["Vector"])

    def mn(op, a=None, bb=None, clamp=False):
        n = nt.nodes.new("ShaderNodeMath"); n.operation = op; n.use_clamp = clamp
        for i, v in enumerate([a, bb]):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                n.inputs[i].default_value = v
            else:
                nt.links.new(v, n.inputs[i])
        return n.outputs[0]
    px = mn("ABSOLUTE", sep.outputs["X"])
    dz = mn("ABSOLUTE", mn("SUBTRACT", sep.outputs["Z"], zc))
    q = mn("ADD", px, mn("MULTIPLY", dz, 1.0 / math_tan(ang)))
    s = pitch / math_sin(ang)                    # стъпка по q за перпендикулярна стъпка = pitch
    g = mn("DIVIDE", q, s)
    fr = mn("FRACT", g)
    tri = mn("MINIMUM", fr, mn("SUBTRACT", 1.0, fr))          # 0 на линията, 0.5 по средата
    w = (groove / math_sin(ang)) / s / 2.0                       # половин ширина на канала в единици g
    prof = mn("DIVIDE", tri, w, clamp=True)                    # 0 в дъното на канала → 1 извън
    # маска: само в антрацитената част (без дървената ивица) и на ~1.5 см от ръбовете
    m1 = mn("LESS_THAN", px, width - strip - 0.012)
    m2 = mn("GREATER_THAN", px, 0.012)
    m3 = mn("GREATER_THAN", sep.outputs["Z"], 0.02)
    m4 = mn("LESS_THAN", q, width - strip - 0.03)               # над/под най-външния шеврон – гладко
    mask = mn("MULTIPLY", mn("MULTIPLY", mn("MULTIPLY", m1, m2), m3), m4)
    grooved = mn("MULTIPLY", mn("SUBTRACT", 1.0, prof), mask)  # 1 в канала
    height = mn("SUBTRACT", 1.0, grooved)
    mixc = nt.nodes.new("ShaderNodeMix"); mixc.data_type = "RGBA"
    mixc.inputs[6].default_value = C.hexcol(color)
    dark = [x * 0.22 for x in C.hexcol(color)[:3]] + [1.0]
    mixc.inputs[7].default_value = dark
    nt.links.new(grooved, mixc.inputs["Factor"])
    nt.links.new(mixc.outputs[2], b.inputs["Base Color"])
    # рохкавост: лека прахова боя
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 900.0
    nz.inputs["Detail"].default_value = 2.0
    nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
    rr = mn("MULTIPLY_ADD", nz.outputs["Fac"], 0.12)
    rr.node.inputs[2].default_value = 0.42
    nt.links.new(rr, b.inputs["Roughness"])
    bp = nt.nodes.new("ShaderNodeBump")
    bp.inputs["Strength"].default_value = 1.0
    bp.inputs["Distance"].default_value = 0.0025
    nt.links.new(height, bp.inputs["Height"])
    bp2 = nt.nodes.new("ShaderNodeBump")
    bp2.inputs["Strength"].default_value = 0.05
    bp2.inputs["Distance"].default_value = 0.0004
    nt.links.new(nz.outputs["Fac"], bp2.inputs["Height"])
    nt.links.new(bp2.outputs["Normal"], bp.inputs["Normal"])
    nt.links.new(bp.outputs["Normal"], b.inputs["Normal"])
    return m


def math_tan(a):
    return math.tan(math.radians(a))


def math_sin(a):
    return math.sin(math.radians(a))


MLIB = {
    # гранитогрес 120×60 на фоайето и площадките (топъл сиво-бежов, както на IMG_8974/8982/8954)
    "CORE_tile_floor": lambda n: C.tiles(n, (1.20, 0.60), "#b9aea3", "#8e857c", 0.003, rough=0.3, var=0.04,
                                         tex="concrete_floor_02", tex_tile=2.4, nor=0.10, tex_mix=0.32),
    # каменни стъпала, чела, площадки и первази (светъл бежов варовик/гранитогрес, хониран)
    "CORE_stone":      lambda n: C.pbr(n, "#c5b9ab", rough=0.36, tex="concrete_floor_02", tile=1.6, nor=0.08,
                                       tex_mix=0.18, spec=0.45),
    "CORE_skirting":   lambda n: C.tiles(n, (0.60, 100.0), "#c0b5aa", "#9a9086", 0.0015, rough=0.30, var=0.03,
                                         tex="concrete_floor_02", tex_tile=1.6, nor=0.05, tex_mix=0.15),
    "CORE_steel":      lambda n: _steel(n),
    "CORE_glass":      lambda n: _glass(n),
    "CORE_door_panel": lambda n: _door_panel(n),
    "CORE_door_frame": lambda n: C.pbr(n, "#3c3b3e", rough=0.42, metal=0.3),
    "CORE_door_wood":  lambda n: C.pbr(n, "#8b6650", rough=0.45, tex="natural_walnut_veneer", tile=0.9, nor=0.25,
                                       tex_mix=0.85, coat=0.1),
    "CORE_powder_black": lambda n: C.pbr(n, "#141414", rough=0.48, metal=0.35, bump_noise=0.03),
    "CORE_alu_black":  lambda n: C.pbr(n, "#2a2b2d", rough=0.40, metal=0.5),
    "CORE_handle_black": lambda n: C.pbr(n, "#29292b", rough=0.28, metal=0.8),
    "CORE_grey_door":  lambda n: C.pbr(n, "#a3a3a1", rough=0.42, coat=0.05),
    "CORE_grey_frame": lambda n: C.pbr(n, "#999997", rough=0.38),
    "CORE_white_rim":  lambda n: C.pbr(n, "#f3f2ef", rough=0.3),
    "CORE_led":        lambda n: C.emission(n, "#fff1df", 18.0),
    "CORE_btn_ring":   lambda n: C.emission(n, "#e9f3ff", 4.0),
    "CORE_sill_alu":   lambda n: C.pbr(n, "#a9abae", rough=0.32, metal=1.0),
    "CORE_concrete":   lambda n: C.pbr(n, "#a9a59f", rough=0.85),
    "CORE_granite":    lambda n: C.pbr(n, "#9d9a95", rough=0.55, tex="concrete_floor_02", tile=1.2, nor=0.2,
                                       tex_mix=0.35),
    "CORE_text_black": lambda n: C.pbr(n, "#0d0d0d", rough=0.35, metal=0.2),
    "CORE_dark":       lambda n: C.pbr(n, "#0e0e0e", rough=0.9),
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
    if x1 - x0 < 1e-6 or y1 - y0 < 1e-6 or z1 - z0 < 1e-6:
        return []
    vs = [bm.verts.new(v) for v in [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
                                     (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]]
    return [bm.faces.new([vs[i] for i in f]) for f in _BOX_FACES]


def _finish(name, bm, mats, c, uv=True, uv_off=(0.0, 0.0)):
    bm.normal_update()
    if uv:
        C._uv_box_bm(bm)
        if uv_off != (0.0, 0.0):
            lay = bm.loops.layers.uv.active
            for f in bm.faces:
                if f.normal.z > 0.5:
                    for lp in f.loops:
                        u, v = lp[lay].uv
                        lp[lay].uv = (u - uv_off[0], v - uv_off[1])
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    cc = C.coll(c) if isinstance(c, str) else c
    cc.objects.link(ob)
    for m in mats:
        me.materials.append(M(m) if isinstance(m, str) else m)
    return ob


def mk(name, boxes, mats, c, fmat=None, uv_off=(0.0, 0.0)):
    """Обект от кутии (x0,x1,y0,y1,z0,z1). boxes може да са (box, mat_index)."""
    bm = bmesh.new()
    for i, b in enumerate(boxes):
        mi = 0
        if len(b) == 2:
            b, mi = b
        for f in _bm_box(bm, b):
            f.material_index = mi
            if fmat is not None:
                f.normal_update()
                f.material_index = fmat(f.normal, f.calc_center_median(), i)
    if len(bm.faces) == 0:
        bm.free()
        return None
    return _finish(name, bm, mats if isinstance(mats, (list, tuple)) else [mats], c, uv_off=uv_off)


def prism_x(bm, poly, x0, x1, mi=0):
    """Многоъгълник в равнината (y, z), изтеглен по X от x0 до x1 (в един bmesh)."""
    poly = _clean_poly(poly)
    if len(poly) < 3:
        return []
    a = [bm.verts.new((x0, y, z)) for (y, z) in poly]
    b = [bm.verts.new((x1, y, z)) for (y, z) in poly]
    fs = []
    try:
        fs.append(bm.faces.new(a))
        fs.append(bm.faces.new(list(reversed(b))))
    except ValueError:
        pass
    n = len(poly)
    for i in range(n):
        j = (i + 1) % n
        fs.append(bm.faces.new([a[j], a[i], b[i], b[j]]))
    for f in fs:
        f.material_index = mi
    return fs


def prism_y(bm, poly, y0, y1, mi=0):
    """Многоъгълник в равнината (x, z), изтеглен по Y."""
    poly = _clean_poly(poly)
    a = [bm.verts.new((x, y0, z)) for (x, z) in poly]
    b = [bm.verts.new((x, y1, z)) for (x, z) in poly]
    fs = [bm.faces.new(a), bm.faces.new(list(reversed(b)))]
    n = len(poly)
    for i in range(n):
        j = (i + 1) % n
        fs.append(bm.faces.new([a[j], a[i], b[i], b[j]]))
    for f in fs:
        f.material_index = mi
    return fs


def _clean_poly(poly, eps=1e-6):
    out = []
    for p in poly:
        if out and abs(out[-1][0] - p[0]) < eps and abs(out[-1][1] - p[1]) < eps:
            continue
        out.append(p)
    if len(out) > 1 and abs(out[0][0] - out[-1][0]) < eps and abs(out[0][1] - out[-1][1]) < eps:
        out.pop()
    # колинеарни
    changed = True
    while changed and len(out) > 3:
        changed = False
        for i in range(len(out)):
            a, b, c = out[i - 1], out[i], out[(i + 1) % len(out)]
            cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
            if abs(cr) < 1e-9:
                out.pop(i)
                changed = True
                break
    return out


def finish_bm(name, bm, mats, c, smooth=False):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = _finish(name, bm, mats, c)
    return ob


def cyl(bm, p0, p1, r, seg=16, mi=0):
    """Цилиндър между две точки (в bmesh)."""
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    L = d.length
    q = d.normalized().to_track_quat("Z", "Y")
    mtx = Matrix.Translation((p0 + p1) / 2) @ q.to_matrix().to_4x4()
    res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r,
                                depth=L, matrix=mtx)
    fs = list({f for v in res["verts"] for f in v.link_faces})
    for f in fs:
        f.material_index = mi
    return fs


def tag(ob, kind, L):
    if ob is not None:
        C.tag(ob, proxy=True, kind=kind, level=L)
    return ob


def lc(L):
    return "CORE_" + L


# ====================================================================== осветление
HALL_DL_X = (10.00, 11.17, 12.34, 13.45)   # луни през ~1.2 m по оста на коридора
DL_W = 80.0                                # W на луна (тестовете: експозиция +1.3, както интериорите на build_structure)
DL_TEMP = 5800                             # ≈ бял баланс на снимка с 3500 K LED (виж бележката в отчета)


def downlight(name, x, y, z, c, energy=DL_W, r=0.045, temp=DL_TEMP):
    """Вградена LED луна в таван/долна страна на площадка: бял пръстен, светещ диск, SPOT надолу."""
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, radius=r, segments=32,
                            matrix=Matrix.Translation((x, y, z - 0.004)))
    for fc in bm.faces:
        if fc.normal.z > 0:
            fc.normal_flip()
    e = _finish(name + "_disc", bm, ["CORE_led"], c, uv=False)
    e.visible_shadow = False
    bm = bmesh.new()
    ro, ri = r + 0.017, r - 0.001
    vo = [bm.verts.new((x + ro * math.cos(2 * math.pi * k / 32), y + ro * math.sin(2 * math.pi * k / 32), z - 0.0015))
          for k in range(32)]
    vi = [bm.verts.new((x + ri * math.cos(2 * math.pi * k / 32), y + ri * math.sin(2 * math.pi * k / 32), z - 0.0045))
          for k in range(32)]
    for k in range(32):
        j = (k + 1) % 32
        bm.faces.new([vo[k], vo[j], vi[j], vi[k]])
    for fc in bm.faces:
        fc.normal_update()
        if fc.normal.z > 0:
            fc.normal_flip()
    rim = _finish(name + "_rim", bm, ["CORE_white_rim"], c, uv=False)
    lt = C.light(name, "SPOT", (x, y, z - 0.012), (0, 0, 0), energy, temp=temp, size=0.035, c=c, spot_size=125)
    lt.data.spot_blend = 1.0
    return e, rim, lt


# ====================================================================== настилки и первази
def tile_uv_off(x_ref, y_ref, w=1.20, h=0.60):
    """Отместване на UV, така че фуга да минава през (x_ref, y_ref)."""
    return (x_ref % w, y_ref % h)


def build_floors():
    uvo = tile_uv_off(WALL_E, 7.01)
    plan = stair_plan()
    for L in LEVELS:
        c = lc(L)
        f = FLOOR_Z[L]
        if L == "G":
            z0 = 0.0
            # фоайе + цялата стълбищна клетка (първото рамо стъпва върху настилката)
            boxes = [(9.40, WALL_E, 6.42, 8.20, z0, f), (WALL_W, WALL_E, 8.20, WALL_N, z0, f)]
        else:
            z0 = f - FIN
            if L != "F4":
                ye = plan[LEVELS.index(L)]["flights"][0]["y0"]          # първото чело на рамото нагоре
                boxes = [(9.40, WALL_E, 6.42, ye, z0, f), (9.40, LANE_E[0], ye, 8.20, z0, f),
                         (WALL_W, LANE_E[0], 8.20, 8.26, z0, f)]
            else:
                boxes = [(9.40, WALL_E, 6.42, 8.20, z0, f), (WALL_W, LANE_E[0], 8.20, 8.26, z0, f),
                         (LANE_E[0], WALL_E, 8.20, HOLE_Y0, z0, f)]
        ob = mk("CORE_%s_floor" % L, boxes, ["CORE_tile_floor"], c, uv_off=uvo)
        tag(ob, "floor", L)
        # прагове в отворите на вратите
        th = []
        if L == "G":
            th.append(((9.15, 9.40, 7.00, 7.90, z0, f), 0))                       # помощно помещение
            th.append(((9.85, 10.75, 8.20, 8.40, 0.0, f - 0.025), 1))            # под прага на асансьора
        else:
            th.append(((9.15, 9.40, 6.70, 7.70, z0, f), 0))                       # ап. нечетен
            th.append(((9.65, 10.65, 6.20, 6.42, z0, f), 0))                      # ап. четен
        ob = mk("CORE_%s_thresholds" % L, th, ["CORE_stone", "CORE_concrete"], c)
        tag(ob, "floor", L)


ENTRY_SILL_TOP = C.LOBBY_Z + 0.012


def build_entry_sill():
    """Каменен праг (плоча 12 мм) върху дъното на входния отвор и едно стъпало пред вратата отвън."""
    c = lc("G")
    f = FLOOR_Z["G"]
    y0, y1 = ENTRY_DOOR_Y
    ob = mk("CORE_G_entry_threshold", [(WALL_E - 0.015, 14.225, y0, y1, f, ENTRY_SILL_TOP)], ["CORE_granite"], c)
    C.bevel(ob, 0.003, 2, harden=False)
    tag(ob, "floor", "G")
    st = mk("CORE_G_entry_step", [(14.20, 14.55, y0 - 0.20, y1 + 0.20, 0.0, f)], ["CORE_granite"], c)
    C.bevel(st, 0.006, 2, harden=False)
    tag(st, "floor", "G")


SK_H, SK_T = 0.08, 0.010


def _skirt_runs(L):
    """Прави первази: (ос, координата, a0, a1, страна) – страна: посока от стената към помещението.
    Краищата при вратите спират до касите (асансьор ±0.055, врати +0.012/0.010)."""
    if L == "G":
        return [("y", 6.42, 9.40, WALL_E, +1),                                  # стената към гаражите
                ("x", 9.40, 6.42, 6.99, +1), ("x", 9.40, 7.91, 8.20, +1),          # около сивата врата
                ("y", 8.20, 9.40, 9.794, -1), ("y", 8.20, 10.806, 11.35, -1),     # около асансьора
                ("x", WALL_W, 8.20, WALL_N, +1),                                  # лявата стена на клетката
                ("y", WALL_N, WALL_W, WALL_E, -1),                                # задната стена
                ("x", WALL_E, LAND_Y0, WALL_N - SK_T, -1)]                        # под площадката, дясно
    fl1 = None if L == "F4" else stair_plan()[LEVELS.index(L)]["flights"][0]["y0"]
    return [("y", 6.42, 9.40, 9.637, +1), ("y", 6.42, 10.663, WALL_E, +1),
            ("x", 9.40, 6.42, 6.687, +1), ("x", 9.40, 7.713, 8.20, +1),
            ("y", 8.20, 9.40, 9.794, -1), ("y", 8.20, 10.806, 11.35, -1),
            ("x", WALL_W, 8.20, HOLE_Y0, +1),
            ("x", WALL_E, 6.42 + SK_T, fl1 if fl1 else HOLE_Y0, -1)]


def build_skirting():
    for L in LEVELS:
        c = lc(L)
        f = FLOOR_Z[L]
        boxes = []
        for (ax, k, a0, a1, sd) in _skirt_runs(L):
            if a1 - a0 < 0.01:
                continue
            if ax == "y":
                y0, y1 = (k, k + sd * SK_T) if sd > 0 else (k - SK_T, k)
                boxes.append((a0, a1, min(y0, y1), max(y0, y1), f, f + SK_H))
            else:
                x0, x1 = (k, k + SK_T) if sd > 0 else (k - SK_T, k)
                boxes.append((min(x0, x1), max(x0, x1), a0, a1, f, f + SK_H))
        ob = mk("CORE_%s_skirting" % L, boxes, ["CORE_skirting"], c)
        if ob:
            C.bevel(ob, 0.002, 1, harden=False)


# ====================================================================== стълбище
def _underside(fl, sup=None):
    """Хоризонтални отсечки на долната страна (назъбена) на рамото в локални (s, z)."""
    n, r, t, z0 = fl["n"], fl["r"], fl["t"], fl["z0"]
    T = PLATE_T
    segs = [(-1e3, T, z0 - T)]
    for k in range(n - 1):
        segs.append((k * t + T, (k + 1) * t + T, z0 + (k + 1) * r - TREAD_T - T))
    return segs


def flight_profile(fl, support=None):
    """Профил на тялото на рамото (s, z): горе стъпалата (без каменните стъпки), долу назъбено.
    support = (s_a, s_b, z) – участък, в който тялото е плътно до z (стъпва на плоча/под)."""
    n, r, t, z0 = fl["n"], fl["r"], fl["t"], fl["z0"]
    s_end = (n - 1) * t
    top = [(0.0, z0 + r - TREAD_T)]
    for k in range(n - 1):
        zk = z0 + (k + 1) * r - TREAD_T
        top.append((k * t, zk))
        top.append(((k + 1) * t, zk))
    # долната страна: функция на s
    segs = _underside(fl)

    def u(s):
        for (a, b, z) in segs:
            if a - 1e-9 <= s < b - 1e-9:
                return z
        return segs[-1][2]

    def bot(s):
        if support is not None and support[0] - 1e-9 <= s < support[1] - 1e-9:
            return support[2]
        return u(s)
    brk = {0.0, s_end}
    for (a, b, z) in segs:
        for v in (a, b):
            if 0.0 < v < s_end:
                brk.add(v)
    if support is not None:
        for v in support[:2]:
            if 0.0 < v < s_end:
                brk.add(v)
    brk = sorted(brk)
    bottom = []
    for i in range(len(brk) - 1):
        a, b = brk[i], brk[i + 1]
        z = bot((a + b) / 2)
        bottom.append((a, z))
        bottom.append((b, z))
    poly = [(0.0, bottom[0][1])] + top + [(s_end, top[-1][1])] + list(reversed(bottom))
    return poly


def build_flight(name, fl, c, L, support=None):
    """Тялото (камък), каменните стъпки с издаване и връща данните за перилата."""
    x0, x1 = fl["lane"]
    d = fl["dir"]
    y0 = fl["y0"]
    n, r, t, z0 = fl["n"], fl["r"], fl["t"], fl["z0"]
    prof = flight_profile(fl, support)
    poly = [(y0 + d * s, z) for (s, z) in prof]
    bm = bmesh.new()
    prism_x(bm, poly, x0, x1)
    body = finish_bm(name + "_body", bm, ["CORE_stone"], c)
    C.bevel(body, 0.004, 1, harden=False)
    tag(body, "floor", L)
    # каменни стъпки (с 2 см издаване напред и 5 мм към отвора)
    treads = []
    inner_open = x0 if fl["lane"] == LANE_E else x1
    for k in range(n - 1):
        zk = z0 + (k + 1) * r
        sa, sb = k * t - NOSE, (k + 1) * t
        ya, yb = y0 + d * sa, y0 + d * sb
        xa, xb = x0, x1
        if inner_open == x0:
            xa -= 0.005
        else:
            xb += 0.005
        treads.append((xa, xb, min(ya, yb), max(ya, yb), zk - TREAD_T, zk))
    to = mk(name + "_treads", treads, ["CORE_stone"], c)
    C.bevel(to, 0.003, 2, harden=False)
    tag(to, "floor", L)
    return body, to


def build_landing(name, zl, c, L):
    """Междинна площадка: тяло (камък), каменна настилка с издаване към първото рамо, первази."""
    body = mk(name + "_body", [(WALL_W, WALL_E, LAND_Y0, WALL_N, zl - LAND_T, zl - TREAD_T)],
              ["CORE_stone", "ceiling_white"], c, fmat=lambda n, p, i: 1 if n.z < -0.5 else 0)   # отдолу – шпакловка
    C.bevel(body, 0.004, 1, harden=False)
    tag(body, "floor", L)
    top = mk(name + "_top", [(WALL_W, WALL_E, LAND_Y0, WALL_N, zl - TREAD_T, zl),
                             (LANE_W[1], WALL_E, LAND_Y0 - NOSE, LAND_Y0, zl - TREAD_T, zl)], ["CORE_stone"], c)
    C.bevel(top, 0.003, 2, harden=False)
    tag(top, "floor", L)
    sk = mk(name + "_skirting", [(WALL_W, WALL_E, WALL_N - SK_T, WALL_N, zl, zl + SK_H),
                                 (WALL_W, WALL_W + SK_T, LAND_Y0, WALL_N - SK_T, zl, zl + SK_H),
                                 (WALL_E - SK_T, WALL_E, LAND_Y0, WALL_N - SK_T, zl, zl + SK_H)],
            ["CORE_skirting"], c)
    C.bevel(sk, 0.002, 1, harden=False)
    return body, top


def build_floor_edge(L, c):
    """На етажа: каменен ръб (стъпка) на плочата там, където пристига второто рамо, и чело под него."""
    f = FLOOR_Z[L]
    fl2 = stair_plan()[LEVELS.index(L) - 1]["flights"][1]
    r = fl2["r"]
    x0, x1 = LANE_W[0], LANE_E[0]
    nose = mk("CORE_%s_stair_nosing" % L, [(x0, x1, 8.26, HOLE_Y0 + NOSE, f - FIN, f)], ["CORE_stone"], c)
    C.bevel(nose, 0.003, 2, harden=False)
    tag(nose, "floor", L)
    riser = mk("CORE_%s_stair_toprise" % L, [(LANE_W[0], LANE_W[1], HOLE_Y0, HOLE_Y0 + 0.012, f - r, f - FIN)],
               ["CORE_stone"], c)


def build_wall_skirt_stair(name, fl, wall_x, side, c):
    """Наклонен каменен перваз по стената покрай рамото (долу следва стъпалата)."""
    n, r, t, z0, y0, d = fl["n"], fl["r"], fl["t"], fl["z0"], fl["y0"], fl["dir"]
    H = 0.085
    s_end = (n - 1) * t
    # долна линия: стъпалата
    low = [(0.0, z0)]
    for k in range(n - 1):
        zk = z0 + (k + 1) * r
        low.append((k * t, zk))
        low.append(((k + 1) * t, zk))
    low.append((s_end, z0 + n * r))
    # горна линия: линията на ръбовете + H (продължава хоризонтално до краищата)
    def nos(s):
        return z0 + r + s * r / t
    up = [(s_end, nos(s_end) + H), (0.0, nos(0.0) + H)]
    poly2 = low + up
    poly = [(y0 + d * s, z) for (s, z) in poly2]
    x0, x1 = (wall_x, wall_x + side * SK_T)
    bm = bmesh.new()
    prism_x(bm, poly, min(x0, x1), max(x0, x1))
    ob = finish_bm(name, bm, ["CORE_skirting"], c)
    return ob


def build_stairs():
    plan = stair_plan()
    rails = []
    for st in plan:
        L = st["level"]
        c = lc(L)
        fl1, fl2 = st["flights"]
        # първо рамо
        if fl1["solid"]:
            sup = (0.0, 1e3, fl1["z0"])
        else:
            sup = (0.0, HOLE_Y0 - fl1["y0"], fl1["z0"] - FIN)
        build_flight("CORE_%s_stair1" % L, fl1, c, L, sup)
        build_flight("CORE_%s_stair2" % L, fl2, c, L, None)
        build_landing("CORE_%s_landing" % L, st["landing"], c, L)
        build_wall_skirt_stair("CORE_%s_stair1_skirt" % L, fl1, WALL_E, -1, c)
        build_wall_skirt_stair("CORE_%s_stair2_skirt" % L, fl2, WALL_W, +1, c)
        build_railing(L, st, c)
        if L != "G":
            pass
    for L in FLOORS:
        build_floor_edge(L, lc(L))
    build_top_guard()


# ---------------------------------------------------------------- перила
BAL = 0.020        # квадратни пръчки 20×20
HR_W, HR_H = 0.040, 0.040
PLATE = 0.050


def _rail_x(fl):
    return (fl["lane"][0] + 0.045) if fl["lane"] == LANE_E else (fl["lane"][1] - 0.045)


def build_railing(L, st, c):
    fl1, fl2 = st["flights"]
    zl = st["landing"]
    bal, plates, rails = [], [], []
    bm_rail = bmesh.new()

    def nosing(fl, s):
        return fl["z0"] + fl["r"] + s * fl["r"] / fl["t"]

    def hand_seg(fl, sa, sb, x):
        """Наклонена ръкохватка между s=sa и s=sb (горе = линията на ръбовете + RAIL_H)."""
        d, y0 = fl["dir"], fl["y0"]
        za, zb = nosing(fl, sa) + RAIL_H, nosing(fl, sb) + RAIL_H
        ya, yb = y0 + d * sa, y0 + d * sb
        poly = [(ya, za - HR_H), (yb, zb - HR_H), (yb, zb), (ya, za)]
        prism_x(bm_rail, poly, x - HR_W / 2, x + HR_W / 2)

    for fl in (fl1, fl2):
        x = _rail_x(fl)
        n, r, t, z0, y0, d = fl["n"], fl["r"], fl["t"], fl["z0"], fl["y0"], fl["dir"]
        for k in range(n - 1):
            zk = z0 + (k + 1) * r
            for frac in (0.27, 0.73):
                s = k * t + frac * t
                yy = y0 + d * s
                ztop = nosing(fl, s) + RAIL_H - HR_H + 0.005
                w = BAL if not (k == 0 and frac < 0.5 and fl is fl1) else 0.036
                bal.append((x - w / 2, x + w / 2, yy - w / 2, yy + w / 2, zk, ztop))
                plates.append((x - PLATE / 2, x + PLATE / 2, yy - PLATE / 2, yy + PLATE / 2, zk, zk + 0.006))
        s_end = (n - 1) * t
        if fl is fl1:
            sa = 0.27 * t - 0.018
            sb = s_end + 0.04
        else:
            sa = -0.04
            sb = s_end + 0.06
        hand_seg(fl, sa, sb, x)
    # U-завой на площадката: стълбче на всяко рамо + хоризонтална връзка над отвора
    x1, x2 = _rail_x(fl1), _rail_x(fl2)
    yc = LAND_Y0 + 0.04
    z1 = nosing(fl1, (fl1["n"] - 1) * fl1["t"] + 0.04) + RAIL_H
    z2 = nosing(fl2, -0.04) + RAIL_H
    zc = max(z1, z2)
    bal.append((x1 - 0.018, x1 + 0.018, yc - 0.018, yc + 0.018, zl, zc - HR_H))
    bal.append((x2 - 0.018, x2 + 0.018, yc - 0.018, yc + 0.018, zl, zc - HR_H))
    plates.append((x1 - PLATE / 2, x1 + PLATE / 2, yc - PLATE / 2, yc + PLATE / 2, zl, zl + 0.006))
    plates.append((x2 - PLATE / 2, x2 + PLATE / 2, yc - PLATE / 2, yc + PLATE / 2, zl, zl + 0.006))
    rails.append((x2 - 0.018, x1 + 0.018, yc - HR_W / 2, yc + HR_W / 2, zc - HR_H, zc))
    # горе на второто рамо (етажът): хоризонтално продължение + стълбче
    f_up = st["f1"]
    yt = HOLE_Y0 - 0.06
    zt = nosing(fl2, (fl2["n"] - 1) * fl2["t"] + 0.06) + RAIL_H
    yp = HOLE_Y0 - 0.10
    rails.append((x2 - HR_W / 2, x2 + HR_W / 2, yp - 0.018, yt, zt - HR_H, zt))
    bal.append((x2 - 0.018, x2 + 0.018, yp - 0.018, yp + 0.018, f_up, zt - HR_H))
    plates.append((x2 - PLATE / 2, x2 + PLATE / 2, yp - PLATE / 2, yp + PLATE / 2, f_up, f_up + 0.006))
    # долу на първото рамо: по-дебело първо стълбче (вече е в списъка) – ръкохватката свършва върху него
    o1 = mk("CORE_%s_rail_bal" % L, bal + rails, ["CORE_powder_black"], c)
    C.bevel(o1, 0.0015, 1, harden=False)
    o2 = mk("CORE_%s_rail_plates" % L, plates, ["CORE_powder_black"], c)
    C.bevel(o2, 0.001, 1, harden=False)
    o3 = finish_bm("CORE_%s_rail_hand" % L, bm_rail, ["CORE_powder_black"], c)
    C.bevel(o3, 0.003, 2, harden=False)


def build_top_guard():
    """F4: предпазен парапет по ръба на отвора над първото рамо (там няма рамо нагоре)."""
    L = "F4"
    c = lc(L)
    f = FLOOR_Z[L]
    fl2 = stair_plan()[-1]["flights"][1]
    y = HOLE_Y0 - 0.04
    x_a = _rail_x(fl2)
    x_b = WALL_E - 0.004
    zt = fl2["z0"] + fl2["r"] + ((fl2["n"] - 1) * fl2["t"] + 0.06) * fl2["r"] / fl2["t"] + RAIL_H
    bal, plates = [], []
    n = int((x_b - x_a) / 0.12)
    for i in range(1, n + 1):
        x = x_a + (x_b - x_a) * i / (n + 0.5)
        bal.append((x - BAL / 2, x + BAL / 2, y - BAL / 2, y + BAL / 2, f, zt - HR_H + 0.005))
        plates.append((x - PLATE / 2, x + PLATE / 2, y - PLATE / 2, y + PLATE / 2, f, f + 0.006))
    rail = [(x_a + 0.018, x_b, y - HR_W / 2, y + HR_W / 2, zt - HR_H, zt)]
    o1 = mk("CORE_F4_guard", bal + rail, ["CORE_powder_black"], c)
    C.bevel(o1, 0.0015, 1, harden=False)
    mk("CORE_F4_guard_plates", plates, ["CORE_powder_black"], c)


# ====================================================================== асансьор
def build_elevators():
    for L in LEVELS:
        c = lc(L)
        dz = FLOOR_Z[L]
        x0, x1 = 9.85, 10.75
        y = 8.20
        fw, fp = 0.070, 0.020        # лице на касата, издаване от стената
        lin = 0.028                  # обшивка в отвора
        H = 2.10
        frame = [(x0 - fw, x0, y - fp, y, dz, dz + H),                 # без застъпване (иначе z-fighting)
                 (x1, x1 + fw, y - fp, y, dz, dz + H),
                 (x0 - fw, x1 + fw, y - fp, y, dz + H, dz + H + fw),
                 (x0, x0 + lin, y, y + 0.035, dz + 0.0012, dz + H - lin),
                 (x1 - lin, x1, y, y + 0.035, dz + 0.0012, dz + H - lin),
                 (x0, x1, y, y + 0.035, dz + H - lin, dz + H)]
        fo = mk("CORE_%s_elev_frame" % L, frame, ["CORE_steel"], c)
        C.bevel(fo, 0.002, 1, harden=False)
        xm = (x0 + x1) / 2
        panels = [(x0 + 0.010, xm - 0.0015, y + 0.038, y + 0.062, dz + 0.006, dz + H - 0.004),
                  (xm + 0.0015, x1 - 0.010, y + 0.038, y + 0.062, dz + 0.006, dz + H - 0.004)]
        po = mk("CORE_%s_elev_doors" % L, panels, ["CORE_steel"], c)
        C.bevel(po, 0.0015, 1, harden=False)
        tag(po, "wall", L)
        sill = [(x0, x1, y, y + 0.075, dz - 0.020, dz + 0.001)]
        mk("CORE_%s_elev_sill" % L, sill, ["CORE_sill_alu"], c)
        mk("CORE_%s_elev_sillgap" % L, [(x0 + 0.01, x1 - 0.01, y + 0.040, y + 0.048, dz + 0.0005, dz + 0.0012)],
           ["CORE_dark"], c)
        # бутонен панел
        px0, px1 = 10.865, 10.945
        pz0, pz1 = dz + 0.98, dz + 1.20
        po2 = mk("CORE_%s_elev_panel" % L, [(px0, px1, y - 0.006, y, pz0, pz1)], ["CORE_steel"], c)
        C.bevel(po2, 0.0015, 2, harden=False)
        bm = bmesh.new()
        cx, cz = (px0 + px1) / 2, dz + 1.08
        cyl(bm, (cx, y - 0.006, cz), (cx, y - 0.0105, cz), 0.0125, seg=24)
        b1 = _finish("CORE_%s_elev_btn" % L, bm, ["CORE_steel"], c, uv=False)
        C.smooth(b1, 40)
        bm = bmesh.new()
        ro, ri = 0.0155, 0.0128
        vo = [bm.verts.new((cx + ro * math.cos(2 * math.pi * k / 32), y - 0.0068, cz + ro * math.sin(2 * math.pi * k / 32)))
              for k in range(32)]
        vi = [bm.verts.new((cx + ri * math.cos(2 * math.pi * k / 32), y - 0.0068, cz + ri * math.sin(2 * math.pi * k / 32)))
              for k in range(32)]
        for k in range(32):
            j = (k + 1) % 32
            bm.faces.new([vo[k], vo[j], vi[j], vi[k]])
        for fc in bm.faces:
            fc.normal_update()
            if fc.normal.y > 0:
                fc.normal_flip()
        _finish("CORE_%s_elev_btnring" % L, bm, ["CORE_btn_ring"], c, uv=False)


# ====================================================================== врати
def _door_xform(kind, L=None):
    """Локална рамка на врата в стена: начало = левият ръб на отвора (гледано от площадката), на пода,
    на лицето на стената; локално +x – надясно, +y – навътре в стената, +z – нагоре. Връща (O, phi, depth)."""
    f = FLOOR_Z[L] if L else FLOOR_Z["G"]
    if kind == "odd":       # стената x 9.15–9.40, отвор Y 6.70–7.70, лице x = 9.40
        return Vector((9.40, 6.70, f)), 90.0, 0.25, 1.00
    if kind == "even":      # стената y 6.20–6.42, отвор X 9.65–10.65, лице y = 6.42
        return Vector((10.65, 6.42, f)), 180.0, 0.22, 1.00
    if kind == "utility":   # партер: x 9.15–9.40, Y 7.00–7.90
        return Vector((9.40, 7.00, C.LOBBY_Z)), 90.0, 0.25, 0.90
    raise KeyError(kind)


def _place(ob, O, phi, local=(0, 0, 0), extra_rot=0.0):
    R = Matrix.Rotation(math.radians(phi), 4, "Z")
    ob.matrix_world = Matrix.Translation(O) @ R @ Matrix.Translation(local) @ Matrix.Rotation(
        math.radians(extra_rot), 4, "Z")
    return ob


def _num_mesh(name, txt, size, c, mat):
    """Цифри (Inter Light) → мрежа, в равнината XZ (лице към −Y), основата на z = 0, ляво на x = 0."""
    cu = bpy.data.curves.new(name + "_crv", "FONT")
    cu.body = txt
    fp = "/usr/share/fonts/opentype/inter/Inter-Light.otf"
    if os.path.exists(fp):
        try:
            cu.font = bpy.data.fonts.load(fp, check_existing=True)
        except Exception:
            pass
    cu.size = size * 1.37        # височина на цифрата ≈ size
    cu.extrude = 0.0012
    cu.resolution_u = 6
    tmp = bpy.data.objects.new(name + "_tmp", cu)
    bpy.context.scene.collection.objects.link(tmp)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(dg))
    bpy.data.objects.remove(tmp, do_unlink=True)
    bpy.data.curves.remove(cu)
    # от XY към XZ (лице към −Y)
    me.transform(Matrix.Rotation(math.radians(90), 4, "X"))
    ob = bpy.data.objects.new(name, me)
    (C.coll(c) if isinstance(c, str) else c).objects.link(ob)
    me.materials.append(M(mat))
    return ob


def build_apt_door(L, kind, number, hinge_right, open_angle=0.0):
    """Входна врата на апартамент (IMG_8954): антрацитена метална каса, крило с шевронни канали,
    дървена ивица 0.14 откъм бравата, черна дръжка, патрон, шпионка, номер, видими панти."""
    c = lc(L)
    O, phi, depth, W = _door_xform(kind, L)
    pre = "CORE_%s_door%d" % (L, number)
    fw = 0.055           # лице на касата
    fp = 0.014           # издаване пред стената
    H = 2.10
    # каса (локално)
    frame = [(-0.012, fw, -fp, 0.0, 0.0, H - fw),                     # без застъпване на парчетата
             (W - fw, W + 0.012, -fp, 0.0, 0.0, H - fw),
             (-0.012, W + 0.012, -fp, 0.0, H - fw, H + 0.012),
             (0.0, fw - 0.012, 0.0, 0.11, 0.0, H - fw + 0.012),
             (W - fw + 0.012, W, 0.0, 0.11, 0.0, H - fw + 0.012),
             (0.0, W, 0.0, 0.11, H - fw + 0.012, H)]
    fo = mk(pre + "_frame", frame, ["CORE_door_frame"], c)
    C.bevel(fo, 0.0025, 1, harden=False)
    _place(fo, O, phi)
    tag(fo, "wall", L)
    # крило (локално спрямо пантата; пантата е откъм вътрешното (апартаментно) лице)
    lw = W - 2 * fw + 0.010         # 0.90
    lh = H - fw - 0.004             # 2.041
    lt = 0.066
    y_face = 0.004                  # лицето на крилото – 4 мм зад лицето на стената
    hx = (W - fw + 0.005) if hinge_right else (fw - 0.005)
    sgn = -1.0 if hinge_right else 1.0      # посока към бравата по локално x на крилото
    strip = 0.14
    # в координатите на крилото: x' = sgn * p (p = разстояние от пантата), y' ∈ [−lt, 0] (0 = вътрешното лице)
    def X(p0, p1):
        a, b = sgn * p0, sgn * p1
        return min(a, b), max(a, b)
    pa = X(0.0, lw - strip)
    pb = X(lw - strip, lw)
    leaf = mk(pre + "_leaf", [((pa[0], pa[1], -lt, 0.0, 0.006, 0.006 + lh), 0),
                              ((pb[0], pb[1], -lt, 0.0, 0.006, 0.006 + lh), 1)],
              ["CORE_door_panel", "CORE_door_wood"], c)
    _swap_uv(leaf, 1)                       # фладерът на дървената ивица – вертикален
    C.bevel(leaf, 0.0018, 1, harden=False)
    # дръжки, патрон, шпионка (двете лица)
    hw = bmesh.new()
    ph = lw - strip / 2                     # по средата на ивицата
    for face_y, out in ((-lt, -1.0), (0.0, +1.0)):
        # розетка
        cyl(hw, (sgn * ph, face_y, 1.05), (sgn * ph, face_y + out * 0.010, 1.05), 0.026, seg=28)
        # шийка + лост към пантата
        cyl(hw, (sgn * ph, face_y + out * 0.010, 1.05), (sgn * ph, face_y + out * 0.055, 1.05), 0.010, seg=16)
        lev = (sgn * ph, face_y + out * 0.055, 1.05)
        lend = (sgn * (ph - 0.135), face_y + out * 0.058, 1.052)
        _box_between(hw, lev, lend, 0.019, 0.013)
        # патрон
        cyl(hw, (sgn * ph, face_y, 0.93), (sgn * ph, face_y + out * 0.009, 0.93), 0.024, seg=28)
    hob = _finish(pre + "_handle", hw, ["CORE_powder_black"], c, uv=False)
    C.smooth(hob, 45)
    C.bevel(hob, 0.0015, 1, harden=False)
    # шпионка
    pk = bmesh.new()
    pp = (lw - strip) / 2
    cyl(pk, (sgn * pp, -lt - 0.004, 1.56), (sgn * pp, 0.004, 1.56), 0.009, seg=20)
    pko = _finish(pre + "_peep", pk, ["CORE_handle_black"], c, uv=False)
    C.smooth(pko, 45)
    # номер (горе вдясно на антрацитената част, гледано от площадката)
    num = _num_mesh(pre + "_num", str(number), 0.125, c, "CORE_text_black")
    # размери на цифрата
    bb = [Vector(v) for v in num.bound_box]
    nw = max(v.x for v in bb) - min(v.x for v in bb)
    # x' расте надясно (гледано от площадката). hinge_right: антрацитът е при x' ∈ [−(lw−strip), 0];
    # иначе при x' ∈ [0, lw−strip]. Номерът е горе вдясно на антрацитената част (както на IMG_8954).
    x_num = (-0.10 - nw) if hinge_right else ((lw - strip) - 0.10 - nw)
    num.data.transform(Matrix.Translation((x_num - min(v.x for v in bb), -lt - 0.0012, 0.006 + lh - 0.20 - 0.125)))
    # панти (видими от площадката, както на снимката)
    hg = bmesh.new()
    for zz in (0.22, 1.02, 1.86):
        cyl(hg, (0.0, -lt - 0.006, zz), (0.0, -lt - 0.006, zz + 0.11), 0.008, seg=14)
    hgo = _finish(pre + "_hinges", hg, ["CORE_door_frame"], c, uv=False)
    C.smooth(hgo, 45)
    # всичко на крилото → родител крилото; крилото – на пантата
    for ch in (hob, pko, num, hgo):
        ch.parent = leaf
    ang = 0.0
    if open_angle:
        ang = -open_angle if hinge_right else open_angle
    _place(leaf, O, phi, local=(hx, y_face + lt, 0.0), extra_rot=ang)
    if not open_angle:
        tag(leaf, "wall", L)
    return leaf


def _swap_uv(ob, mat_index):
    """Разменя u и v на стените с даден материал (завърта текстурата на 90°)."""
    me = ob.data
    uvl = me.uv_layers.active
    if uvl is None:
        return
    for poly in me.polygons:
        if poly.material_index != mat_index:
            continue
        for li in poly.loop_indices:
            u, v = uvl.data[li].uv
            uvl.data[li].uv = (v, u)


def _box_between(bm, p0, p1, w, h):
    """Правоъгълен прът (w по хоризонтала ⟂, h по вертикала) между две точки (почти хоризонтални)."""
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    L = d.length
    q = d.normalized().to_track_quat("X", "Z")
    mtx = Matrix.Translation((p0 + p1) / 2) @ q.to_matrix().to_4x4()
    res = bmesh.ops.create_cube(bm, size=1.0, matrix=mtx @ Matrix.Diagonal((L, w, h, 1.0)))
    return res


def build_utility_door():
    """Сивата врата на помощното помещение / ВиК на партера (IMG_8970/8984)."""
    L = "G"
    c = lc(L)
    O, phi, depth, W = _door_xform("utility")
    pre = "CORE_G_utility"
    fw, fp, H = 0.045, 0.012, 2.10
    frame = [(-0.010, fw, -fp, 0.0, 0.0, H - fw), (W - fw, W + 0.010, -fp, 0.0, 0.0, H - fw),
             (-0.010, W + 0.010, -fp, 0.0, H - fw, H + 0.010),
             (0.0, fw - 0.010, 0.0, 0.10, 0.0, H - fw + 0.010), (W - fw + 0.010, W, 0.0, 0.10, 0.0, H - fw + 0.010),
             (0.0, W, 0.0, 0.10, H - fw + 0.010, H)]
    fo = mk(pre + "_frame", frame, ["CORE_grey_frame"], c)
    C.bevel(fo, 0.002, 1, harden=False)
    _place(fo, O, phi)
    tag(fo, "wall", L)
    lw, lh, lt = W - 2 * fw + 0.008, H - fw - 0.004, 0.040
    leaf = mk(pre + "_leaf", [(-lw, 0.0, -lt, 0.0, 0.006, 0.006 + lh)], ["CORE_grey_door"], c)
    C.bevel(leaf, 0.0025, 2, harden=False)
    hw = bmesh.new()
    ph = lw - 0.06
    for face_y, out in ((-lt, -1.0), (0.0, +1.0)):
        cyl(hw, (-ph, face_y, 1.05), (-ph, face_y + out * 0.009, 1.05), 0.025, seg=28)
        cyl(hw, (-ph, face_y + out * 0.009, 1.05), (-ph, face_y + out * 0.05, 1.05), 0.009, seg=16)
        _box_between(hw, (-ph, face_y + out * 0.052, 1.05), (-(ph - 0.12), face_y + out * 0.055, 1.052), 0.017, 0.012)
    hob = _finish(pre + "_handle", hw, ["CORE_powder_black"], c, uv=False)
    C.bevel(hob, 0.0012, 1, harden=False)
    hob.parent = leaf
    _place(leaf, O, phi, local=(W - fw + 0.004, 0.012 + lt, 0.0))
    tag(leaf, "wall", L)


def build_entrance_door():
    """Двукрила входна врата (IMG_9521/8957): черни алуминиеви профили, надсветлина, дълги дръжки
    от двете страни. В отвора на build_structure: x 13.85–14.20, Y 6.40–7.90, Z 0.15–3.10."""
    L = "G"
    c = lc(L)
    xa, xb = 13.975, 14.050          # дълбочина на профилите (стъклото – x 14.0125)
    xg = (xa + xb) / 2
    ya, yb = 6.412, 7.888            # между облицовките на страниците
    z0, z1 = ENTRY_SILL_TOP, 3.088
    fw = 0.060                       # каса
    tz = 2.42                        # долу на хоризонталния профил на надсветлината
    tb = 0.075
    ym = (ya + yb) / 2
    sw, rail_b, rail_t = 0.075, 0.105, 0.075
    gap = 0.004
    frame = [(xa, xb, ya, ya + fw, z0, z1), (xa, xb, yb - fw, yb, z0, z1),
             (xa, xb, ya + fw, yb - fw, z1 - fw, z1), (xa, xb, ya + fw, yb - fw, tz, tz + tb),
             (xa, xb, ya + fw, yb - fw, z0, z0 + 0.012)]
    # крила (леко навътре спрямо касата)
    la, lb = xa - 0.006, xb - 0.006
    leaves = []
    glass = []
    for (q0, q1) in ((ya + fw + gap, ym - gap / 2), (ym + gap / 2, yb - fw - gap)):
        leaves += [(la, lb, q0, q0 + sw, z0 + 0.012 + gap, tz - gap),
                   (la, lb, q1 - sw, q1, z0 + 0.012 + gap, tz - gap),
                   (la, lb, q0 + sw, q1 - sw, z0 + 0.012 + gap, z0 + 0.012 + gap + rail_b),
                   (la, lb, q0 + sw, q1 - sw, tz - gap - rail_t, tz - gap)]
        glass.append((q0 + sw - 0.004, q1 - sw + 0.004, z0 + 0.012 + gap + rail_b - 0.004, tz - gap - rail_t + 0.004))
    glass.append((ya + fw - 0.004, yb - fw + 0.004, tz + tb - 0.004, z1 - fw + 0.004))
    fo = mk("CORE_G_entry_frame", frame + leaves, ["CORE_alu_black"], c)
    C.bevel(fo, 0.002, 1, harden=False)
    bm = bmesh.new()
    for (q0, q1, g0, g1) in glass:
        vs = [bm.verts.new((xg - 0.006 if g1 < tz else xg, y, z)) for (y, z) in [(q0, g0), (q1, g0), (q1, g1), (q0, g1)]]
        bm.faces.new(vs)
    _finish("CORE_G_entry_glass", bm, ["CORE_glass"], c)
    # уплътнения между крилата (тъмни)
    mk("CORE_G_entry_seal", [(la + 0.01, lb - 0.01, ym - gap / 2, ym + gap / 2, z0 + 0.02, tz - 0.01)], ["CORE_dark"], c)
    # дълги вертикални дръжки (Ø 32 мм, 1.20 м) от двете страни, на средните профили
    hw = bmesh.new()
    xgl = xg - 0.006
    for yy in (ym - gap / 2 - sw - 0.045, ym + gap / 2 + sw + 0.045):
        for out in (-1.0, +1.0):
            xh = xgl + out * 0.075
            cyl(hw, (xh, yy, 0.55), (xh, yy, 1.95), 0.016, seg=24)
            for zz in (0.70, 1.80):
                cyl(hw, (xgl, yy, zz), (xh, yy, zz), 0.011, seg=16)
                cyl(hw, (xgl + out * 0.003, yy, zz), (xgl + out * 0.009, yy, zz), 0.020, seg=20)   # розетка на стъклото
    ho = _finish("CORE_G_entry_handles", hw, ["CORE_handle_black"], c, uv=False)
    C.smooth(ho, 40)


# ====================================================================== стени – кръпки
def patch_stair_wall():
    """Ако в дясната стена (x = 13.85) на стълбищната клетка има процепи на нивата на плочите
    (build_structure изрязва вътрешния слой по цялата дължина), ги запълва с бяла стена."""
    dg = bpy.context.evaluated_depsgraph_get()
    sc = bpy.context.scene
    boxes = []
    for L in FLOORS:
        sb, st = (3.35, LV[L] - FIN) if L == "F1" else (LV[L] - 0.20, LV[L] - FIN)
        zc = (sb + st) / 2
        hit, loc, nor, idx, ob, mtx = sc.ray_cast(dg, Vector((13.0, 9.6, zc)), Vector((1, 0, 0)), distance=3.0)
        if (not hit) or loc.x > WALL_E + 0.02:
            boxes.append((WALL_E, 14.05, HOLE_Y0, WALL_N, sb, st))
    if boxes:
        ob = mk("CORE_stairwell_wallpatch", boxes, ["wall_white"], COLL)
        tag(ob, "wall", "F1")
    return len(boxes)


# ====================================================================== светлини
def build_lights():
    for L in LEVELS:
        c = lc(L)
        zc = CEIL_Z[L]
        for i, x in enumerate(HALL_DL_X):
            downlight("CORE_%s_dl%d" % (L, i), x, 7.31, zc, c, energy=DL_W)
    # под всяка площадка (осветява площадката отдолу)
    for st in stair_plan()[1:]:
        L = st["level"]
        zl = st["landing"]
        downlight("CORE_%s_landing_dl" % L, 12.60, 10.90, zl - LAND_T, lc(L), energy=DL_W * 0.75)
    # над най-горната площадка – в тавана на F4 над отвора
    downlight("CORE_F4_well_dl0", 12.60, 10.90, CEIL_Z["F4"], lc("F4"), energy=DL_W)
    downlight("CORE_F4_well_dl1", 12.60, 9.30, CEIL_Z["F4"], lc("F4"), energy=DL_W)


# ====================================================================== json
def write_levels():
    plan = stair_plan()
    data = dict(
        note="build_core: коти на етажите (готов под) и на междинните площадки на U-стълбището; рамената "
             "(лента X, посока, брой чела, чело, стъпка, Y на първото чело). Междинна площадка: X 11.35–13.85, "
             "Y %.2f–%.2f." % (LAND_Y0, WALL_N),
        floors={L: round(FLOOR_Z[L], 4) for L in LEVELS},
        landings={st["level"]: round(st["landing"], 4) for st in plan},
        landing_rect=dict(x=[WALL_W, WALL_E], y=[LAND_Y0, WALL_N]),
        flights=[dict(level=st["level"], flight=i + 1, lane=list(fl["lane"]), dir="+Y" if fl["dir"] > 0 else "-Y",
                      risers=fl["n"], riser=round(fl["r"], 5), tread=round(fl["t"], 5),
                      y_first_riser=round(fl["y0"], 4),
                      y_last_riser=round(fl["y0"] + fl["dir"] * (fl["n"] - 1) * fl["t"], 4),
                      z_from=round(fl["z0"], 4), z_to=round(fl["z1"], 4))
                 for st in plan for i, fl in enumerate(st["flights"])],
        nodes=dict(
            stair_g=dict(pos=[12.25, 8.25, round(FLOOR_Z["G"] + C.EYE_IN, 4)], floorZ=FLOOR_Z["G"],
                         moved_from=[12.6, 8.15]),
            stair_l1=dict(pos=[12.6, 10.85, round(plan[0]["landing"] + C.EYE_IN, 4)], floorZ=round(plan[0]["landing"], 4)),
            stair_l2=dict(pos=[12.6, 10.85, round(plan[1]["landing"] + C.EYE_IN, 4)], floorZ=round(plan[1]["landing"], 4)),
        ),
        apt3_door=dict(open=OPEN_APT3_DOOR, angle=APT3_DOOR_ANGLE, hinge="Y 7.70 side (x 9.33)",
                       swept_footprint_F2=dict(x=[8.41, 9.33], y=[7.56, 7.70])),
        entry_step=dict(x=[14.20, 14.55], y=[ENTRY_DOOR_Y[0] - 0.20, ENTRY_DOOR_Y[1] + 0.20], z=[0.0, C.LOBBY_Z]),
    )
    os.makedirs(OUT_DIR, exist_ok=True)
    with open(LEVELS_JSON, "w") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)
    return LEVELS_JSON


# ====================================================================== build
def _purge():
    c = bpy.data.collections.get(COLL)
    if c is None:
        return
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
    for me in list(bpy.data.meshes):
        if me.users == 0 and me.name.startswith("CORE_"):
            bpy.data.meshes.remove(me)


def build():
    _purge()
    C.coll(COLL)
    for L in LEVELS:
        C.coll(lc(L), COLL)
    build_floors()
    build_entry_sill()
    build_skirting()
    build_stairs()
    build_elevators()
    build_utility_door()
    build_entrance_door()
    for L in FLOORS:
        a, b = DOOR_NUM[L]
        op = OPEN_APT3_DOOR and L == "F2"
        build_apt_door(L, "odd", a, hinge_right=True, open_angle=APT3_DOOR_ANGLE if op else 0.0)
        build_apt_door(L, "even", b, hinge_right=False)
    build_lights()
    patch_stair_wall()
    write_levels()
    return bpy.data.collections[COLL]


# ====================================================================== проверки на точките
def check_nodes(nodes):
    """Свободен кръг 0.35 м около всяка точка от пода до очите + 0.3 (лъчи в 16 посоки на 6 височини)."""
    dg = bpy.context.evaluated_depsgraph_get()
    sc = bpy.context.scene
    rep = {}
    for nm, (x, y, z) in nodes.items():
        fz = z - C.EYE_IN if nm not in ("lobby_entry", "lobby_mid", "stair_g") else C.LOBBY_Z
        bad = []
        for hz in [fz + 0.03, fz + 0.3, fz + 0.7, fz + 1.1, z, z + 0.3]:
            for k in range(16):
                a = 2 * math.pi * k / 16
                dvec = Vector((math.cos(a), math.sin(a), 0))
                hit, loc, nor, idx, ob, mtx = sc.ray_cast(dg, Vector((x, y, hz)), dvec, distance=0.35)
                if hit:
                    bad.append("%s@%.2f" % (ob.name, hz - fz))
        # над главата
        hit, loc, nor, idx, ob, mtx = sc.ray_cast(dg, Vector((x, y, fz + 0.05)), Vector((0, 0, 1)),
                                                  distance=(z + 0.3) - (fz + 0.05))
        if hit:
            bad.append("UP:%s@%.2f" % (ob.name, loc.z))
        rep[nm] = sorted(set(bad))
    return rep


# ====================================================================== тест
def pano_nodes():
    plan = stair_plan()
    n = dict(NODES)
    n["stair_l1"] = (12.6, 10.85, plan[0]["landing"] + C.EYE_IN)
    n["stair_l2"] = (12.6, 10.85, plan[1]["landing"] + C.EYE_IN)
    return n


PERSP = {
    # име: (позиция, точка, обектив, (ш, в))
    "c8974_elevator": ((13.55, 6.62, 1.55), (10.05, 8.20, 1.45), 16, (640, 640)),
    "c8982_corridor": ((9.55, 6.75, 1.55), (14.2, 7.25, 1.55), 15, (640, 640)),
    "c8986_lobby":    ((9.62, 6.55, 1.55), (13.0, 9.6, 1.65), 12, (960, 480)),
    "c8954_hall":     ((13.6, 8.05, 8.05), (9.40, 6.65, 7.55), 14, (960, 640)),
    "c8967_stair":    ((12.20, 7.30, 1.30), (13.2, 9.8, 2.6), 16, (640, 640)),
    "d_doors":        ((12.6, 7.9, 7.55), (9.6, 6.6, 7.55), 22, (960, 640)),
    "d_entry_out":    ((17.0, 7.15, 1.6), (14.0, 7.15, 1.5), 24, (640, 640)),
    "d_landing":      ((12.25, 8.25, 8.05), (12.75, 10.6, 4.6), 14, (640, 640)),
    "d_door2":        ((10.15, 8.05, 5.10), (10.15, 6.42, 4.70), 20, (640, 640)),
    "d_door1":        ((11.70, 7.25, 5.10), (9.40, 7.20, 4.70), 22, (640, 640)),
    "d_elev":         ((10.30, 6.55, 1.60), (10.30, 8.20, 1.35), 18, (640, 640)),
    "d_rail":         ((11.95, 9.55, 2.75), (12.60, 10.45, 2.05), 18, (640, 640)),
    "d_newel":        ((12.25, 7.45, 1.25), (12.70, 8.20, 0.55), 20, (640, 640)),
    "d_num":          ((10.45, 7.25, 5.35), (9.40, 7.40, 5.20), 24, (640, 640)),
}
PANO_ORDER = ["lobby_entry", "lobby_mid", "stair_g", "stair_l1", "f1_hall", "stair_l2", "f2_hall"]


def run_test(args):
    import time
    C.clear_scene()
    t0 = time.time()
    others = [m for m in ["build_structure", "build_site", "build_apt3"]
              if os.path.exists(os.path.join(HERE, m + ".py")) and m not in args.get("skip", [])]
    mods = {}
    for mod in others:
        try:
            mods[mod] = __import__(mod)
        except Exception as e:
            print("!! import %s failed: %r" % (mod, e))
    if "build_structure" in mods:
        mods["build_structure"].build()
        print("structure built")
    build()
    print("core built in %.1fs, objects: %d" % (time.time() - t0, len(bpy.data.collections[COLL].all_objects)))
    for mod in ["build_site", "build_apt3"]:
        if mod in mods:
            try:
                mods[mod].build()
                print("built", mod)
            except Exception as e:
                print("!! %s failed: %r" % (mod, e))
    if "build_site" not in mods:
        if args.get("hdri") and "build_structure" in mods:
            mods["build_structure"]._test_world(1.0)
        else:
            C.quick_world()
        if "build_structure" in mods:
            try:
                mods["build_structure"]._test_ground()
            except Exception:
                pass
    nodes = pano_nodes()
    rep = check_nodes(nodes)
    for k, v in rep.items():
        print("node %-12s %s" % (k, "OK" if not v else "BLOCKED: " + ", ".join(v[:8])))
    outdir = os.path.join(C.CHECKS, "core")
    os.makedirs(outdir, exist_ok=True)
    names = args.get("cams") or (PANO_ORDER + [k for k in PERSP if not k.startswith("d_")])
    sc_ = args.get("scale", 1.0)
    spp = args.get("spp", 24)
    bpy.context.scene.view_settings.exposure = args.get("exposure", 0.0)
    for nm in names:
        t1 = time.time()
        if nm in nodes:
            res = (int(1024 * sc_), int(512 * sc_))
            C.setup_cycles(spp, res, threads=args.get("threads", 2))
            bpy.context.scene.view_settings.exposure = args.get("exposure", 0.0)
            cam = C.pano_camera("PANO_" + nm, nodes[nm])
            C.render_to(os.path.join(outdir, "pano_" + nm + ".jpg"), cam)
        elif nm in PERSP:
            loc, look, lens, res = PERSP[nm]
            res = (int(res[0] * sc_), int(res[1] * sc_))
            C.setup_cycles(min(spp + 8, 32), res, threads=args.get("threads", 2))
            bpy.context.scene.view_settings.exposure = args.get("exposure", 0.0)
            cam = C.persp_camera("CAM_" + nm, loc, look, lens)
            C.render_to(os.path.join(outdir, nm + ".jpg"), cam)
        else:
            print("?? unknown cam", nm)
            continue
        print("rendered %s in %.1fs" % (nm, time.time() - t1), flush=True)
    if args.get("save"):
        C.save(os.path.join(OUT_DIR, "core_test.blend"))


def _parse(argv):
    a = dict(cams=[], spp=24, scale=1.0, skip=[], threads=2, exposure=1.4)
    i = 0
    while i < len(argv):
        x = argv[i]
        if x == "--spp":
            a["spp"] = int(argv[i + 1]); i += 2; continue
        if x == "--scale":
            a["scale"] = float(argv[i + 1]); i += 2; continue
        if x == "--threads":
            a["threads"] = int(argv[i + 1]); i += 2; continue
        if x == "--exposure":
            a["exposure"] = float(argv[i + 1]); i += 2; continue
        if x == "--skip":
            a["skip"].append(argv[i + 1]); i += 2; continue
        if x == "--cams":
            a["cams"] = [s for s in argv[i + 1].split(",") if s]; i += 2; continue
        if x == "--hdri":
            a["hdri"] = True; i += 1; continue
        if x == "--save":
            a["save"] = True; i += 1; continue
        if x == "--norender":
            a["cams"] = ["__none__"]; i += 1; continue
        i += 1
    return a


if __name__ == "__main__":
    argv = sys.argv[1:]
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    if "--test" in argv:
        run_test(_parse(argv))
        print("DONE")
