#!/usr/bin/env python3
"""Шумен • общи части по листове 0–3 и разрез А-А.

Координатите са в метри. +Y е навътре в парцела, +Z е нагоре.
След build() всички врати са затворени, кабината е на партера.
set_entry(t), set_unit(1…6, t) и set_elevator(0…3, t) позиционират
готовите обекти без повторно моделиране. motion_spec() описва същите
движения и проходи за браузъра при износ в световни координати.

  python build_core.py --test [--cams a,b,...] [--spp N] [--scale S] [--exposure E] [--hdri] [--save]
"""
import sys, os, math, json

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import bpy, bmesh
from mathutils import Vector, Matrix
import common as C
import build_elevator as lift

COLL = "CORE"
LV = C.LEVEL
LEVELS = list(lift.LEVELS)
FLOORS = LEVELS[1:]
NEXT = dict(zip(LEVELS, FLOORS + ["ROOF"]))
FLOOR_Z = dict(zip(LEVELS, lift.HEIGHTS))
CEIL_Z = {level: LV[NEXT[level]] - C.SLAB for level in LEVELS}
FIN = 0.02
DOOR_NUM = {"F1": (1, 2), "F2": (3, 4), "F3": (5, 6)}

LANE_W = (11.35, 12.55)  # първо рамо по +Y
LANE_E = (12.65, 13.85)  # второ рамо по −Y
WALL_E, WALL_W, WALL_N = LANE_E[1], LANE_W[0], 11.45
LAND_Y0 = 10.25
HOLE_Y0 = 8.57
LAND_T = 0.30
TREAD_T = 0.028
NOSE = 0.006
RAIL_H = 0.90
ENTRY_DOOR_Y = (6.40, 7.90)
ENTRY_PIVOT = (14.060, 6.463, C.LOBBY_Z)
ENTRY_SILL_TOP = C.LOBBY_Z + 0.012
ENTRY_PASS = (14.03, 6.90)
OUT_DIR = os.path.join(C.WORK, "out")
LEVELS_JSON = os.path.join(OUT_DIR, "core_levels.json")


def stair_plan():
    """Двете рамена са широки 1,20 м, с 10 см отвор между тях.

    При Y=10,25 започва площадката, разделена на четири триъгълника.
    Първият е на котата от разреза. Между тях има три забежни стъпала.
    Височините по разреза са закръглени до сантиметър. Разликата от 4 мм
    на типичния етаж е разпределена равномерно, за да съвпаднат котите.
    """
    plan = []
    for L, zl in zip(LEVELS[:-1], (1.59, 4.79, 7.69)):
        f0, f1 = FLOOR_Z[L], FLOOR_Z[NEXT[L]]
        n1, n2 = (8, 9) if L == "G" else (7, 7)
        r1, r2 = (zl - f0) / n1, (f1 - zl) / (n2 + 3)
        fwd = dict(lane=LANE_W, dir=1, y0=round(LAND_Y0 - (n1 - 1) * .28, 2),
                   n=n1, r=r1, t=.28, z0=f0, z1=zl)
        back = dict(lane=LANE_E, dir=-1, y0=LAND_Y0,
                    n=n2, r=r2, t=.28, z0=zl + 3 * r2, z1=f1)
        plan.append(dict(level=L, f0=f0, f1=f1, landing=zl,
                         winders=[round(zl + i * r2, 6) for i in range(4)],
                         flights=[fwd, back]))
    return plan


def _arrival(L):
    return 8.01 if L == "F1" else HOLE_Y0


def _hall(L):
    """Свободен контур на фоайето, включително двата ръба пред стълбите."""
    west_y = 8.29 if L == "G" else HOLE_Y0
    east_y = 8.29 if L == "G" else _arrival(L)
    return [[9.45, WALL_E, 6.30, 8.00],
            [WALL_W, LANE_W[1], 8.00, west_y],
            [LANE_W[1], WALL_E, 8.00, east_y]]


def pano_nodes():
    nodes = {
        "lobby_entry": (13.05, 7.05, C.LOBBY_Z + C.EYE_IN),
        "lobby_mid": (11.0, 7.25, C.LOBBY_Z + C.EYE_IN),
        "stair_g": (11.95, 7.86, C.LOBBY_Z + C.EYE_IN),
    }
    for i, st in enumerate(stair_plan(), 1):
        nodes["f%d_hall" % i] = (11.38, 7.25, st["f1"] + C.EYE_IN)
        # Вътрешността на първия триъгълник. Центърът на целия завой е ръб.
        nodes["stair_l%d" % i] = (11.71, 10.60, st["landing"] + C.EYE_IN)
    return nodes


# ====================================================================== материали на модула
def _glass(name, tint="#f4f7f6", refl=1.0, rough=0.0, base=0.06):
    """Тънко архитектурно стъкло с отражения от двете страни."""
    m, new = C._new_mat(name)
    if not new:
        return m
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
    # Стойност за PBR износа. В Cycles шумът от четката управлява входа.
    C._set(b, "Roughness", .25)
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


def _door_panel(name, color="#545357", width=0.904, strip=0.14, zc=0.95, ang=53.5, pitch=0.068, groove=0.008):
    """Антрацитено крило с шевронни канали по локалните UV.
    Двете лица запазват |u| = разстояние от пантата и v = височина и
    след обединяване на мешовете в световни координати за WebGL.
    Каналите са успоредни линии  |x| + |z − zc| / tg(ang) = k · s  (връх към дървената ивица)."""
    m, new = C._new_mat(name)
    if not new:
        return m
    nt = m.node_tree
    b = C._bsdf(m)
    C._set(b, "Base Color", C.hexcol(color))
    C._set(b, "Metallic", 0.25)
    C._set(b, "Coat Weight", 0.1)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["UV"], sep.inputs["Vector"])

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
    dz = mn("ABSOLUTE", mn("SUBTRACT", sep.outputs["Y"], zc))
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
    m3 = mn("GREATER_THAN", sep.outputs["Y"], 0.02)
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
    nt.links.new(tc.outputs["UV"], nz.inputs["Vector"])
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
    "CORE_door_frame": lambda n: C.pbr(n, "#423b39", rough=0.46, metal=0.12,
                                           tex="natural_walnut_veneer", tile=.85, tex_mix=.14, nor=.12),
    "CORE_door_wood":  lambda n: C.pbr(n, "#8b6650", rough=0.45, tex="natural_walnut_veneer", tile=0.9, nor=0.25,
                                       tex_mix=0.68, coat=0.15),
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
    "CORE_number":     lambda n: C.pbr(n, "#ede2ca", rough=.32, metal=.48),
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
        C.tag(ob, proxy=True, kind=kind, level=L, floor=(kind == "floor"))
    return ob


def lc(L):
    return C.coll("CORE_" + L, COLL)


# ====================================================================== осветление
HALL_DL_X = (10.00, 11.17, 12.34, 13.45)   # луни през ~1.2 m по оста на коридора
DL_W = 80.0                                # W на луна (тестовете: експозиция +1.3, както интериорите на build_structure)
DL_TEMP = 5050                             # ≈ бял баланс на снимка с 3500 K LED (виж бележката в отчета)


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
    for L, f in FLOOR_Z.items():
        c = lc(L)
        z0 = 0.0 if L == "G" else f - FIN
        rects = _hall(L)
        if L == "G":
            rects = [rects[0], [WALL_W, WALL_E, 8.00, WALL_N]]
        boxes = [(*r, z0, f) for r in rects]
        tile = mk("CORE_%s_floor" % L, boxes, "CORE_tile_floor", c,
                  uv_off=tile_uv_off(WALL_E, 6.30))
        tag(tile, "floor", L)
        if L == "G":
            continue
        thresholds = [(9.20, 9.45, 6.70, 7.70, z0, f),
                      (9.90, 10.90, 6.05, 6.30, z0, f)]
        ob = mk("CORE_%s_thresholds" % L, thresholds, "CORE_stone", c)
        tag(ob, "floor", L)
        lips = [(9.198, 9.22, 6.75, 7.65, f, f + .003),
                (9.95, 10.85, 6.048, 6.07, f, f + .003)]
        C.bevel(mk("CORE_%s_sill_trim" % L, lips, "CORE_sill_alu", c), .001, 1, harden=False)


def build_entry_sill():
    c, f = lc("G"), FLOOR_Z["G"]
    y0, y1 = ENTRY_DOOR_Y
    ob = mk("CORE_G_entry_threshold", [(WALL_E - .01, 14.218, y0, y1, f, ENTRY_SILL_TOP)],
            "CORE_granite", c)
    C.bevel(ob, .003, 2, harden=False)
    tag(ob, "floor", "G")
    st = mk("CORE_G_entry_step", [(14.20, 14.55, y0 - .20, y1 + .20, .09, f)],
            "CORE_granite", c)
    C.bevel(st, .005, 2, harden=False)
    tag(st, "floor", "G")
    mk("CORE_G_grip", [(x, x + .004, y0 - .12, y1 + .12, f, f + .0008)
                       for x in (14.47, 14.49, 14.51)], "CORE_door_frame", c)


SK_H, SK_T = .08, .01


def _skirt_runs(L):
    east_y = _arrival(L) if L != "G" else WALL_N - SK_T
    west_y = HOLE_Y0 if L != "G" else 8.29
    runs = [("y", 8.00, 9.45, 9.518, -1), ("y", 8.00, 10.722, WALL_W, -1),
            ("x", WALL_W, 8.00, west_y, +1)]
    if L == "G":
        return runs + [("y", 6.30, 10.63, WALL_E, +1),
                       ("x", 9.45, 6.34, 8.00 - SK_T, +1),
                       ("x", WALL_E, 6.30 + SK_T, 6.40, -1),
                       ("x", WALL_E, 7.90, east_y, -1),
                       ("x", WALL_W, LAND_Y0, WALL_N - SK_T, +1),
                       ("y", WALL_N, WALL_W, WALL_E, -1)]
    return runs + [("y", 6.30, 9.45, 9.887, +1), ("y", 6.30, 10.913, WALL_E, +1),
                   ("x", 9.45, 6.30 + SK_T, 6.687, +1), ("x", 9.45, 7.713, 8.00 - SK_T, +1),
                   ("x", WALL_E, 6.30 + SK_T, east_y, -1)]


def build_skirting():
    for L in LEVELS:
        f, boxes = FLOOR_Z[L], []
        for ax, k, a0, a1, side in _skirt_runs(L):
            b0, b1 = sorted((k, k + side * SK_T))
            rect = (a0, a1, b0, b1) if ax == "y" else (b0, b1, a0, a1)
            boxes.append((*rect, f, f + SK_H))
        ob = mk("CORE_%s_skirting" % L, boxes, "CORE_skirting", lc(L))
        C.bevel(ob, .0015, 1, harden=False)


# ============================================================== стълбище
def _wedge_plan():
    edges = [(WALL_W, LAND_Y0), (WALL_W, WALL_N), (12.60, WALL_N),
             (WALL_E, WALL_N), (WALL_E, LAND_Y0)]
    return [[(12.60, LAND_Y0), b, a] for a, b in zip(edges, edges[1:])]


def build_flight(name, fl, c, L):
    """Монолитно рамо с гладка наклонена долна страна като в разрез А-А."""
    x0, x1 = fl["lane"]
    d, y0, n, r, t = (fl[k] for k in ("dir", "y0", "n", "r", "t"))
    z0, z1 = fl["z0"], fl["z1"]
    run = (n - 1) * t
    foot = z0 - (C.SLAB if d > 0 else LAND_T)
    # Долният край на първото рамо стъпва върху пода на партера.
    bottom = [(0., foot)]
    if d > 0 and L == "G":
        bottom = [(0., z0), (.32, z0)]
    top, treads, skirts = [], [], []
    for k in range(n - 1):
        z = z0 + (k + 1) * r
        a, b = k * t, (k + 1) * t
        top += [(a, z - TREAD_T), (b, z - TREAD_T)]
        yy = sorted([y0 + d * (a - NOSE), y0 + d * b])
        xx = (x0, x1 + .003) if d > 0 else (x0 - .003, x1)
        treads.append((*xx, *yy, z - TREAD_T, z))
        sx = (x0, x0 + SK_T) if d > 0 else (x1 - SK_T, x1)
        sy = sorted([y0 + d * a, y0 + d * b])
        skirts += [(*sx, *sy, z, z + SK_H)]
        edge = sorted([y0 + d * (b - SK_T), y0 + d * b])
        skirts += [(*sx, *edge, z + SK_H, z + r)]
    bottom.append((run, z1 - (LAND_T if d > 0 else C.SLAB)))
    poly = top + list(reversed(bottom))
    bm = bmesh.new()
    faces = prism_x(bm, [(y0 + d * s, z) for s, z in poly], x0, x1)
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    bm.normal_update()
    for fc in faces:
        if fc.normal.z < -.5:
            fc.material_index = 1
    body = _finish(name + "_body", bm, ["CORE_stone", "ceiling_white"], c)
    tag(body, "stair", L)
    treads_obj = mk(name + "_treads", treads, "CORE_stone", c)
    C.bevel(treads_obj, .0025, 1, harden=False)
    tag(treads_obj, "floor", L)
    mk(name + "_skirts", skirts, "CORE_skirting", c)


def build_landing(name, st, c, L):
    """Коти на площадката за 3 забежни стъпала около общия център."""
    heights = st["winders"]
    for i, (poly, z) in enumerate(zip(_wedge_plan(), heights)):
        # Долната страна е обща, за да няма процепи под завоя.
        body = C.prism(name + "_wedge%d" % i, poly, st["landing"] - LAND_T,
                       z - TREAD_T, M("CORE_stone"), c)
        body.data.materials.append(M("ceiling_white"))
        for face in body.data.polygons:
            if face.normal.z < -.5:
                face.material_index = 1
        tag(body, "stair", L)
        tread = C.prism(name + "_tread%d" % i, poly, z - TREAD_T, z,
                        M("CORE_stone"), c)
        C.bevel(tread, .002, 1, harden=False)
        tag(tread, "floor", L)
    rects = [(WALL_W, WALL_W + SK_T, LAND_Y0, WALL_N),
             (WALL_W + SK_T, 12.60, WALL_N - SK_T, WALL_N),
             (12.60, WALL_E - SK_T, WALL_N - SK_T, WALL_N),
             (WALL_E - SK_T, WALL_E, LAND_Y0, WALL_N)]
    sk = mk(name + "_skirting", [(*rect, z, z + SK_H) for rect, z in zip(rects, heights)],
            "CORE_skirting", c)
    C.bevel(sk, .002, 1, harden=False)


def build_floor_edge(L, c):
    z, y0 = FLOOR_Z[L], _arrival(L)
    x0, x1 = LANE_E
    rise = stair_plan()[LEVELS.index(L) - 1]["flights"][1]["r"]
    riser = mk("CORE_%s_stair_toprise" % L,
               [(x0, x1, y0, y0 + .008, z - rise, z - FIN),
                (x0, x1, y0, y0 + NOSE, z - FIN, z)], "CORE_stone", c)
    C.bevel(riser, .0015, 1, harden=False)


def build_stairs():
    for st in stair_plan():
        L = st["level"]
        c = lc(L)
        for i, fl in enumerate(st["flights"], 1):
            build_flight("CORE_%s_stair%d" % (L, i), fl, c, L)
        build_landing("CORE_%s_landing" % L, st, c, L)
        build_railing(L, st, c)
    for L in FLOORS:
        build_floor_edge(L, lc(L))
    build_top_guard()


# ============================================================== парапети
BAL = .015
HR_W, HR_H = .040, .040
PLATE = .043


def _rail_x(fl):
    return fl["lane"][0] + .045 if fl["dir"] < 0 else fl["lane"][1] - .045


def _post(bal, plates, x, y, z, top, w=BAL):
    bal.append((x - w / 2, x + w / 2, y - w / 2, y + w / 2, z, top - HR_H * .65))
    p = max(w / 2 + .005, PLATE / 2)
    plates.append((x - p, x + p, y - p, y + p, z, z + .006))


def build_railing(L, st, c):
    """Фини квадратни вертикали, с продължение при разминаването на рамената на +3.60."""
    bal, plates, hand = [], [], bmesh.new()
    ends = []
    for fl in st["flights"]:
        x = _rail_x(fl)
        d, y0, n, r, t, z0 = (fl[k] for k in ("dir", "y0", "n", "r", "t", "z0"))

        def height(s):
            return z0 + r * (1 + s / t) + RAIL_H

        for k in range(n - 1):
            for frac in (.16, .50, .84):
                s = (k + frac) * t
                _post(bal, plates, x, y0 + d * s, z0 + (k + 1) * r, height(s),
                      .032 if d > 0 and k == 0 and frac == .16 else BAL)
        a = .16 * t - .018 if d > 0 else -.035
        b = (n - 1) * t + (.035 if d > 0 else .06)
        ya, yb, za, zb = y0 + d * a, y0 + d * b, height(a), height(b)
        poly = [(ya, za - HR_H), (yb, zb - HR_H), (yb, zb), (ya, za)]
        prism_x(hand, poly, x - HR_W / 2, x + HR_W / 2)
        ymid, zmid = (yb, zb) if d > 0 else (ya, za)
        mid_floor = fl["z1"] if d > 0 else z0
        _post(bal, plates, x, ymid, mid_floor, zmid, .034)
        ends.append((x, ymid, zmid - HR_H / 2))
        if d < 0:
            _post(bal, plates, x, yb, st["f1"], zb, .034)
    # Къс наклонен захват свързва рамената над триъгълните участъци.
    # Минава през центъра на забежните стъпала.
    _box_between(hand, ends[0], ends[1], HR_W, HR_H)
    if L == "F1":
        x, y0, y1 = LANE_W[1] - .035, _arrival(L) + .038, HOLE_Y0 - .01
        z = FLOOR_Z[L]
        for j in range(6):
            _post(bal, plates, x, y0 + j * (y1 - y0) / 5, z, z + RAIL_H)
        _bm_box(hand, (x - .02, x + .02, y0 - .02, y1 + .02,
                       z + RAIL_H - HR_H, z + RAIL_H))
    mk("CORE_%s_rail_bal" % L, bal, "CORE_powder_black", c)
    mk("CORE_%s_rail_plates" % L, plates, "CORE_powder_black", c)
    top = finish_bm("CORE_%s_rail_hand" % L, hand, ["CORE_powder_black"], c)
    C.bevel(top, .002, 1, harden=False)


def build_top_guard():
    """На F3 над западното рамо площадката завършва с парапет."""
    L = FLOORS[-1]
    c, z, y = lc(L), FLOOR_Z[L], HOLE_Y0 - .06
    x0, x1 = WALL_W, _rail_x(stair_plan()[-1]["flights"][1])
    top = z + RAIL_H + .06 * stair_plan()[-1]["flights"][1]["r"] / .28
    bal, plates = [], []
    for j in range(1, 13):
        _post(bal, plates, x0 + j * (x1 - x0) / 13, y, z, top)
    bal.append((x0, x1 + HR_W / 2, y - HR_W / 2, y + HR_W / 2, top - HR_H, top))
    mk("CORE_%s_guard" % L, bal + plates, "CORE_powder_black", c)


# ============================================================== врати
def _door_xform(kind, L):
    """От площадката локално +X е надясно, +Y е към жилището."""
    if kind == "odd":
        return Vector((9.45, 6.70, FLOOR_Z[L])), 90.0
    if kind == "even":
        return Vector((10.90, 6.30, FLOOR_Z[L])), 180.0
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


def _number(name, text, size, loc, degrees, c, material):
    """Центрирана цифра в равнината на панела."""
    obj = _num_mesh(name, str(text), size, c, material)
    bbox = [Vector(v) for v in obj.bound_box]
    obj.data.transform(Matrix.Translation(-sum(bbox, Vector()) / len(bbox)))
    obj.location = loc
    obj.rotation_euler.z = math.radians(degrees)
    return obj


PANEL_T, PANEL_W = .066, .904
HANDLE_H = 1.05
HANDLE_X = PANEL_W - .07
HINGE_DEPTH = .253


def _unit_info(number):
    if number not in range(1, 7):
        raise ValueError("Номерът на апартамента трябва да бъде между 1 и 6")
    L = "F%d" % ((number + 1) // 2)
    kind = "odd" if number % 2 else "even"
    name = "CORE_%s_door%d" % (L, number)
    origin, phi = _door_xform(kind, L)
    # От страната на площадката нечетните врати са с десни панти,
    # а четните с леви панти. И двете се отварят към апартамента.
    sgn = -1 if kind == "odd" else 1
    hx = .952 if sgn < 0 else .048
    return L, name, origin, phi, sgn, hx


def _unit_motion(number):
    L, name, _, _, sgn, _ = _unit_info(number)
    z = FLOOR_Z[L]
    if sgn < 0:
        pivot, center, axis = [9.45 - HINGE_DEPTH, 7.652, z], [9.325, 7.20], [-1, 0, 0]
        handle = [pivot[0], pivot[1] - HANDLE_X, z + HANDLE_H]
    else:
        pivot, center, axis = [10.852, 6.30 - HINGE_DEPTH, z], [10.4, 6.175], [0, -1, 0]
        handle = [pivot[0] - HANDLE_X, pivot[1], z + HANDLE_H]
    return dict(node=name + "_leaf", pivot=pivot, axis=[0, 0, 1], degrees=90 * sgn,
                center=center, width=PANEL_W, level=L,
                handle=dict(node=name + "_handle", pivot=handle, axis=axis, degrees=-28 * sgn))


def build_apt_door(number):
    """Антрацит, фрезована шарка и орехова вложка. Всичко подвижно е дете
    на крилото. Розетките остават върху него при натискане на дръжките.
    """
    L, pre, origin, phi, sgn, hx = _unit_info(number)
    c = lc(L)
    W, H = 1., 2.10
    # Две облицовки и фалц по цялата дебелина на зида.
    strips = []
    for y0, y1 in [(-.014, 0.), (.25, .264)]:
        strips += [(-.012, .044, y0, y1, 0., H - .044),
                   (.956, 1.012, y0, y1, 0., H - .044),
                   (-.012, 1.012, y0, y1, H - .044, H + .012)]
    strips += [(0., .040, 0., .25, 0., H - .04),
               (.960, W, 0., .25, 0., H - .04),
               (0., W, 0., .25, H - .04, H)]
    frame = mk(pre + "_frame", strips, "CORE_door_frame", c)
    C.bevel(frame, .0017, 1, harden=False)
    tag(_place(frame, origin, phi), "wall", L)
    frame_stop = mk(pre + "_stop",
                    [(.040, .059, .171, .187, 0., 2.04),
                     (.941, .960, .171, .187, 0., 2.04),
                     (.040, .960, .171, .187, 2.04, 2.06)], "CORE_powder_black", c)
    _place(frame_stop, origin, phi)
    y0, y1 = -PANEL_T, 0.
    inset = .14
    w = PANEL_W
    face = sorted([0., sgn * (w - inset)])
    wood = sorted([sgn * (w - inset), sgn * w])
    # 12 мм долен луфт над прага и пътеката в обзаведеното антре.
    leaf = mk(pre + "_leaf", [((*face, y0, y1, .012, 2.049), 0),
                              ((*wood, y0, y1, .012, 2.049), 1)],
              ["CORE_door_panel", "CORE_door_wood"], c)
    _swap_uv(leaf, 1)
    C.bevel(leaf, .0015, 1, harden=False)
    _place(leaf, origin, phi, local=(hx, HINGE_DEPTH, 0))
    tag(leaf, "wall", L)
    C.tag(leaf, motion="unit", number=number, degrees=90 * sgn)

    # Цилиндър, защитни розетки, брава и оптичен визьор.
    hw, lever = bmesh.new(), bmesh.new()
    x = sgn * HANDLE_X
    for y, outward in ((y0, -1), (y1, 1)):
        for z, rad in [(HANDLE_H, .027), (.925, .024)]:
            cyl(hw, (x, y, z), (x, y + outward * .010, z), rad, 20)
        cyl(hw, (x, y + outward * .010, .925),
            (x, y + outward * .012, .925), .009, 14, mi=1)
        for f in _bm_box(hw, (x - .001, x + .001, y + outward * .012, y + outward * .013,
                             .920, .930)):
            f.material_index = 2
        # Шийките и двете ръкохватки са на общ реален шпиндел по Y.
        root_y = y + outward * .010
        grip_y = y + outward * .055
        cyl(lever, (0, root_y, 0), (0, grip_y, 0), .010, 16)
        _box_between(lever, (0, grip_y, 0), (-sgn * .132, grip_y + outward * .003, .002),
                     .020, .014)
    for z in (.22, 1.02, 1.86):
        cyl(hw, (0., .006, z), (0., .006, z + .10), .009, 12)
    peephole = sgn * (w - inset) / 2
    cyl(hw, (peephole, y0 - .004, 1.556), (peephole, .004, 1.556), .011, 16, mi=1)
    cyl(hw, (peephole, y0 - .005, 1.556), (peephole, y0 - .004, 1.556), .006, 14, mi=2)
    hardware = _finish(pre + "_hardware", hw,
                       ["CORE_steel", "steel_brushed", "CORE_dark"], c, uv=False)
    C.smooth(hardware, 45)
    hardware.parent = leaf
    handle = _finish(pre + "_handle", lever, ["CORE_steel"], c, uv=False)
    C.smooth(handle, 40)
    C.bevel(handle, .0015, 2, harden=False)
    handle.parent = leaf
    handle.location = (x, 0., HANDLE_H)
    C.tag(handle, motion="handle", number=number, degrees=-28 * sgn)
    num = _number(pre + "_num", number, .15,
                  (face[1] - .14, y0 - .0025, 1.795), 0, c, "CORE_number")
    num.parent = leaf
    # Звънец от страната на бравата.
    px = -.116 if sgn < 0 else 1.116
    bell = mk(pre + "_bell", [(px - .034, px + .034, -.019, 0., 1.254, 1.36)],
              "CORE_sill_alu", c)
    C.bevel(bell, .003, 2, harden=False)
    _place(bell, origin, phi)
    bm = bmesh.new()
    cyl(bm, (px, -.019, 1.303), (px, -.022, 1.303), .019, 20, mi=1)
    cyl(bm, (px, -.022, 1.303), (px, -.026, 1.303), .016, 20)
    button = _finish(pre + "_bell_button", bm, ["CORE_handle_black", "CORE_btn_ring"], c, uv=False)
    _place(button, origin, phi)
    return leaf


def _progress(value):
    t = float(value)
    if not math.isfinite(t):
        raise ValueError("Невалидна позиция")
    return min(1., max(0., t))


def _smooth(t, start=0., stop=1.):
    p = _progress((t - start) / (stop - start))
    return p * p * (3 - 2 * p)


def set_unit(number, progress):
    """Задвижва дръжката, после крилото. При t=0 и t=1 дръжката е отпусната."""
    _, pre, _, phi, sgn, _ = _unit_info(number)
    t = _progress(progress)
    grip = _smooth(t, 0., .16) * (1. - _smooth(t, .28, .53))
    leaf = bpy.data.objects[pre + "_leaf"]
    handle = bpy.data.objects[pre + "_handle"]
    handle.rotation_euler.y = math.radians(-28 * sgn * grip)
    leaf.rotation_euler.z = math.radians(phi + 90 * sgn * _smooth(t, .12, 1.))
    return leaf


def build_utility_door():
    """Двукрил ревизионен шкаф на помощното помещение №6 по лист 0."""
    c, f = lc("G"), FLOOR_Z["G"]
    lintel = mk("CORE_G_utility_wall",
                [(9.45, 10.63, 6.24, 6.30, f + 2.10, CEIL_Z["G"]),
                 (9.45, 10.63, 6.24, 6.30, 0., f)], "wall_white", c)
    tag(lintel, "wall", "G")
    frame = [(9.45, 9.49, 6.246, 6.322, f, f + 2.10),
             (10.59, 10.63, 6.246, 6.322, f, f + 2.10),
             (9.49, 10.59, 6.246, 6.322, f + 2.06, f + 2.10),
             (9.49, 10.59, 6.246, 6.322, f, f + .044)]
    bg = mk("CORE_G_utility_frame", frame, "CORE_grey_frame", c)
    C.bevel(bg, .002, 1, harden=False)
    doors = [(9.493, 10.038, 6.25, 6.314, f + .047, f + 2.057),
             (10.042, 10.587, 6.25, 6.314, f + .047, f + 2.057)]
    ob = mk("CORE_G_utility_leaf", doors, "CORE_grey_door", c)
    C.bevel(ob, .002, 1, harden=False)
    tag(ob, "wall", "G")
    # Шест тесни прореза за вентилация.
    slots = [(x, x + .24, 6.314, 6.315, f + z, f + z + .004)
             for x in (9.645, 10.195) for z in (.164, .182, .200)]
    mk("CORE_G_utility_vents", slots, "CORE_door_frame", c)
    bm = bmesh.new()
    for x in (9.99, 10.09):
        cyl(bm, (x, 6.314, f + 1.06), (x, 6.32, f + 1.06), .017, 16)
        _bm_box(bm, (x - .0025, x + .0025, 6.32, 6.321, f + 1.05, f + 1.07))
    _finish("CORE_G_utility_lock", bm, ["CORE_steel"], c, uv=False)


def _glazing(name, panes, c):
    bm = bmesh.new()
    for x, y0, y1, z0, z1 in panes:
        bm.faces.new([bm.verts.new((x, y, z))
                      for y, z in ((y0, z0), (y1, z0), (y1, z1), (y0, z1))])
    return _finish(name, bm, ["CORE_glass"], c)


def build_entrance_door():
    """Южното крило е отваряемо навън. Северната 50-сантиметрова част и
    надсветъкът са неподвижни. Коти от разрез А-А, посока по лист 0.
    """
    c = lc("G")
    x, y, z = ENTRY_PIVOT
    x0, x1 = x - .070, x
    z0, z1 = ENTRY_SILL_TOP, z + 3.15 - .008
    lintel = z + 2.60
    frame = [(x0, x1, 6.410, y - .004, z0, z1),
             (x0, x1, 7.837, 7.890, z0, z1),
             (x0, x1, y - .004, 7.837, z1 - .055, z1),
             (x0, x1, y - .004, 7.837, lintel, lintel + .069),
             (x0, x1, 7.374, 7.426, z0, lintel),
             (x0, x1, 7.426, 7.837, z0, z0 + .067)]
    fo = mk("CORE_G_entry_frame", frame, "CORE_alu_black", c)
    C.bevel(fo, .002, 1, harden=False)
    tag(fo, "wall", "G")
    _glazing("CORE_G_entry_glass", [(x - .035, 7.425, 7.838, z0 + .066, lintel + .001),
                                    (x - .035, y - .005, 7.838, lintel + .068, z1 - .054)], c)
    seals = [(x0 + .013, x1 - .013, 7.369, 7.374, z0, lintel),
             (x0 + .013, x1 - .013, y - .004, y, z0, lintel)]
    mk("CORE_G_entry_seal", seals, "CORE_dark", c)

    # Въртенето е около +Z в реалната ос на пантите. Няма деформация
    # на стъклото или самостоятелно преместване на ръкохватките.
    w, b, t = .906, .024, 2.596
    bars = [(-.068, 0., 0., .064, b, t), (-.068, 0., w - .064, w, b, t),
            (-.068, 0., .064, w - .064, b, b + .123),
            (-.068, 0., .064, w - .064, t - .075, t)]
    leaf = mk("CORE_G_entry_leaf", bars, "CORE_alu_black", c)
    C.bevel(leaf, .002, 2, harden=False)
    leaf.location = ENTRY_PIVOT
    tag(leaf, "wall", "G")
    C.tag(leaf, motion="entry", degrees=-90.)
    glass = _glazing("CORE_G_entry_leaf_glass",
                     [(-.034, .062, w - .062, b + .122, t - .074)], c)
    glass.parent = leaf
    beads = [(-.050, -.017, a, a + .010, b + .123, t - .075)
             for a in (.064, w - .074)]
    beads += [(-.050, -.017, .074, w - .074, a, a + .01)
              for a in (b + .123, t - .085)]
    mk("CORE_G_entry_beads", beads, "CORE_handle_black", c).parent = leaf
    hardware = bmesh.new()
    for s in (-1, 1):
        cx, cy = -.034 + s * .092, w - .145
        cyl(hardware, (cx, cy, .57), (cx, cy, 1.97), .016, 20)
        for h in (.69, 1.85):
            cyl(hardware, (-.034 + s * .006, cy, h), (cx, cy, h), .011, 14)
            cyl(hardware, (-.034, cy, h), (-.034 + s * .010, cy, h), .020, 16)
            cyl(hardware, (cx, cy, h - .007), (cx, cy, h + .007), .0165, 20, mi=1)
    for h in (.22, 1.16, 2.30):
        cyl(hardware, (0., 0., h), (0., 0., h + .115), .012, 16)
    cyl(hardware, (-.071, w - .032, 1.04), (.003, w - .032, 1.04), .015, 16, mi=1)
    handles = _finish("CORE_G_entry_handles", hardware,
                      ["CORE_handle_black", "steel_brushed"], c, uv=False)
    C.smooth(handles, 40)
    handles.parent = leaf
    return leaf


def set_entry(progress):
    leaf = bpy.data.objects["CORE_G_entry_leaf"]
    leaf.rotation_euler.z = math.radians(-90 * _smooth(progress))
    return leaf


def build_details():
    c, z = lc("G"), C.LOBBY_Z
    # Външен домофон с шест бутона и камера.
    panel = mk("CORE_G_intercom",
               [((14.200, 14.234, 6.091, 6.280, z + 1.06, z + 1.465), 0),
                ((14.234, 14.238, 6.110, 6.261, z + 1.291, z + 1.439), 1)],
               ["CORE_steel", "CORE_handle_black"], c)
    C.bevel(panel, .003, 2, harden=False)
    bm = bmesh.new()
    cyl(bm, (14.238, 6.185, z + 1.397), (14.245, 6.185, z + 1.397), .021, 16)
    cyl(bm, (14.245, 6.185, z + 1.397), (14.246, 6.185, z + 1.397), .015, 16, mi=1)
    for y in (6.14, 6.23):
        for h in (1.105, 1.17, 1.235):
            cyl(bm, (14.234, y, z + h), (14.242, y, z + h), .019, 16)
    _finish("CORE_G_intercom_buttons", bm, ["steel_brushed", "tv_screen"], c)
    mk("CORE_G_intercom_speaker",
       [(14.238, 14.239, 6.142, 6.23, z + h, z + h + .003)
        for h in (1.316, 1.327, 1.338)], "CORE_grey_frame", c)
    # Вътрешен бутон и ключове.
    mk("CORE_G_exit",
       [((13.823, 13.85, 7.978, 8.087, z + 1.16, z + 1.322), 0),
        ((13.818, 13.823, 7.996, 8.069, z + 1.234, z + 1.294), 1)],
       ["lacquer_white", "tv_screen"], c)
    for L, f in FLOOR_Z.items():
        switches = []
        for x in (11.4, 13.36):
            switches.extend([(x, x + .085, 6.30, 6.316, f + 1.03, f + 1.115),
                             (x + .011, x + .074, 6.316, 6.321, f + 1.042, f + 1.103)])
        ob = mk("CORE_%s_switch" % L, switches, "lacquer_white", lc(L))
        C.bevel(ob, .002, 1, harden=False)
    # Лист 3 показва затворен люк за достъп до покрива 100×100 см.
    z = CEIL_Z["F3"]
    mk("CORE_F3_hatch",
       [((10.10, 11.10, 6.70, 7.70, z - .007, z), 0),
        ((10.124, 11.076, 6.724, 7.676, z - .009, z - .007), 1),
        ((10.55, 10.65, 6.775, 6.795, z - .019, z - .009), 0)],
       ["CORE_grey_frame", "ceiling_white"], lc("F3"))


def build_lights():
    for L in LEVELS:
        for i, x in enumerate(HALL_DL_X):
            downlight("CORE_%s_dl%d" % (L, i), x, 7.15, CEIL_Z[L], lc(L))
    # Разрезът не предвижда прозорци към север. Вградени луни осветяват завоя.
    for st in stair_plan()[1:]:
        L = st["level"]
        for side, x in enumerate((12.03, 13.17)):
            downlight("CORE_%s_landing_dl%d" % (L, side), x, 10.88,
                      st["landing"] - LAND_T, lc(L), energy=DL_W * .56)
    for i, xy in enumerate([(12.60, 10.88), (12., 9.24), (13.20, 9.24)]):
        downlight("CORE_F3_well_dl%d" % i, *xy, CEIL_Z["F3"], lc("F3"))


def set_elevator(level, progress, display=None, target=None):
    """Отваря на дадено ниво или движи кабината при затворени врати."""
    return lift.position(level, progress, display, target)


def motion_spec():
    """Данни за WebGL в световни координати при покой в G."""
    stairs = stair_plan()
    for st in stairs:
        st["triangles"] = _wedge_plan()
    return dict(levels=list(FLOOR_Z.values()),
                entry=dict(node="CORE_G_entry_leaf", pivot=list(ENTRY_PIVOT),
                           axis=[0, 0, 1], degrees=-90, center=list(ENTRY_PASS), width=.906),
                units={str(n): _unit_motion(n) for n in range(1, 7)},
                elevator=lift.motion_spec(), stairs=stairs,
                walk=dict(halls={L: _hall(L) for L in LEVELS},
                          entry=[13.85, 14.55, 6.53, 7.369],
                          step=[14.20, 14.55, 6.20, 8.10, C.LOBBY_Z],
                          thresholds=[[9.20, 9.45, 6.759, 7.586],
                                      [9.959, 10.786, 6.05, 6.30]]))


def write_levels():
    data = motion_spec()
    data.update(floors=FLOOR_Z,
                landings={st["level"]: st["landing"] for st in data["stairs"]},
                nodes={k: dict(pos=v, floorZ=round(v[2] - C.EYE_IN, 4))
                       for k, v in pano_nodes().items()})
    os.makedirs(OUT_DIR, exist_ok=True)
    with open(LEVELS_JSON, "w", encoding="utf-8") as fh:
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


def build(cabin=True):
    """При cabin=False се изграждат само етажните врати на асансьора."""
    _purge()
    C.coll(COLL)
    build_floors()
    build_entry_sill()
    build_skirting()
    build_stairs()
    build_utility_door()
    build_entrance_door()
    for L in FLOORS:
        for number in DOOR_NUM[L]:
            build_apt_door(number)
    build_details()
    build_lights()
    lift.build(sys.modules[__name__], cabin=cabin)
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


def check_motion():
    """Проверява реалните отвори и матриците за износ, после затваря вратите."""
    scene = bpy.context.scene
    depsgraph = bpy.context.evaluated_depsgraph_get()
    objects = bpy.data.objects
    spec = motion_spec()

    def passage(name, start, end, opened):
        direction = Vector(end) - Vector(start)
        sideways = direction.normalized().cross(Vector((0, 0, 1)))
        probes = [(-.26, .33), (.26, 1.05), (0., 1.80)] if opened else [(0., 1.4)]
        for offset, h in probes:
            p = Vector(start) + offset * sideways + Vector((0, 0, h))
            hit, loc, _, _, obj, _ = scene.ray_cast(depsgraph, p, direction.normalized(),
                                                    distance=direction.length)
            if hit and opened:
                raise RuntimeError(f"{name}: {obj.name} при {tuple(loc)} пречи на преминаването")
            if not hit and not opened:
                raise RuntimeError(f"{name}: свободен проход при затворена врата")

    def verify_pivot(data):
        node = objects[data["node"]]
        if (node.matrix_world.translation - Vector(data["pivot"])).length > .0001:
            raise RuntimeError("Разминаване в оста на " + node.name)

    try:
        for opened in (False, True):
            set_entry(opened)
            for n in range(1, 7):
                set_unit(n, opened)
            bpy.context.view_layer.update()
            verify_pivot(spec["entry"])
            passage("Вход", (15.15, 6.90, C.LOBBY_Z), (13.55, 6.90, C.LOBBY_Z), opened)
            for key, door in spec["units"].items():
                verify_pivot(door)
                if not opened:
                    verify_pivot(door["handle"])
                z = door["pivot"][2]
                if int(key) % 2:
                    passage(key, (9.83, 7.19, z), (8.50, 7.19, z), opened)
                else:
                    passage(key, (10.39, 6.80, z), (10.39, 5.34, z), opened)
        elevator = spec["elevator"]
        for index, z in enumerate(spec["levels"]):
            car = set_elevator(index, 1., display=index)
            bpy.context.view_layer.update()
            if abs(car.matrix_world.translation.z - z) > .0001:
                raise RuntimeError("Кабината не е на нивото на площадката")
            for n, other in enumerate(spec["levels"]):
                passage(LEVELS[n], (10.12, 7.49, other), (10.12, 9.11, other), n == index)
            for panel in elevator["displays"]:
                if [n for n, name in enumerate(panel) if not objects[name].hide_render] != [index]:
                    raise RuntimeError("Невярно показание на етажния индикатор")
        car = set_elevator(.5, 0., display=0, target=1)
        if abs(car.location.z - (FLOOR_Z["G"] + FLOOR_Z["F1"]) / 2) > .0001:
            raise RuntimeError("Невярна междинна позиция на кабината")
    finally:
        set_elevator(0, 0)
        set_entry(0)
        for n in range(1, 7):
            set_unit(n, 0)
        bpy.context.view_layer.update()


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
    "d_door2":        ((10.40, 7.90, 5.10), (10.40, 6.05, 4.70), 20, (640, 640)),
    "d_door1":        ((11.70, 7.25, 5.10), (9.40, 7.20, 4.70), 22, (640, 640)),
    "d_elev":         ((10.18, 6.42, 1.66), (10.17, 8.05, 1.42), 16, (640, 640)),
    "d_elev_open":    ((10.19, 6.53, 1.72), (10.10, 8.17, 1.34), 14, (640, 640)),
    "d_cabin":        ((10.06, 8.08, 1.79), (10.18, 9.78, 1.40), 14, (640, 640)),
    "d_controls":     ((9.74, 9.37, 1.65), (10.53, 8.74, 1.42), 15, (640, 640)),
    "d_rail":         ((11.95, 9.55, 2.75), (12.60, 10.45, 2.05), 18, (640, 640)),
    "d_newel":        ((12.25, 7.45, 1.25), (12.70, 8.20, 0.55), 20, (640, 640)),
    "d_num":          ((10.45, 7.25, 5.35), (9.40, 7.40, 5.20), 24, (640, 640)),
}
PANO_ORDER = ["lobby_entry", "lobby_mid", "stair_g", "stair_l1", "f1_hall", "stair_l2", "f2_hall", "stair_l3", "f3_hall"]


def run_test(args):
    import time
    C.clear_scene()
    t0 = time.time()
    others = [m for m in ["build_structure", "build_site", "build_apt3"]
              if os.path.exists(os.path.join(HERE, m + ".py")) and m not in args.get("skip", [])]
    if args.get("norender"):
        others = [name for name in others if name == "build_structure"]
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
    check_motion()
    print("Вход, 6 апартаментни врати и 4 спирки на асансьора: OK")
    for mod in ["build_site", "build_apt3"]:
        if mod in mods:
            try:
                mods[mod].build()
                print("built", mod)
            except Exception as e:
                print("!! %s failed: %r" % (mod, e))
    if "build_site" not in mods and not args.get("norender"):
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
    if any(rep.values()):
        raise RuntimeError("Блокирана камера в общите части")
    if args.get("norender"):
        return
    outdir = os.path.join(C.CHECKS, "core")
    os.makedirs(outdir, exist_ok=True)
    names = args.get("cams") or (PANO_ORDER + [k for k in PERSP if not k.startswith("d_")])
    sc_ = args.get("scale", 1.0)
    spp = args.get("spp", 24)
    bpy.context.scene.view_settings.exposure = args.get("exposure", 0.0)
    for nm in names:
        t1 = time.time()
        set_elevator(0, nm in ("d_cabin", "d_elev_open"),
                     target=3 if nm == "d_controls" else None)
        if nm in nodes:
            res = (int(1024 * sc_), int(512 * sc_))
            C.setup_cycles(spp, res, threads=args.get("threads", 1))
            bpy.context.scene.view_settings.exposure = args.get("exposure", 0.0)
            cam = C.pano_camera("PANO_" + nm, nodes[nm])
            C.render_to(os.path.join(outdir, "pano_" + nm + ".jpg"), cam)
        elif nm in PERSP:
            loc, look, lens, res = PERSP[nm]
            res = (int(res[0] * sc_), int(res[1] * sc_))
            C.setup_cycles(min(spp + 8, 32), res, threads=args.get("threads", 1))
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
    a = dict(cams=[], spp=24, scale=1.0, skip=[], threads=1, exposure=.28)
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
            a["norender"] = True; i += 1; continue
        i += 1
    return a


if __name__ == "__main__":
    argv = sys.argv[1:]
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    if "--test" in argv:
        run_test(_parse(argv))
        print("DONE")
