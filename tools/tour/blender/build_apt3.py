#!/usr/bin/env python3
"""
build_apt3.py – Апартамент 3 на F2 (SPEC §5), колекция APT3.

Собственост: вътрешните прегради (бели, 0.12) с отворите за вратите, вътрешните врати (бели, отворени),
подовите настилки (сив гранитогрес в дневната/кухнята/коридора/помощното/балкона, по-тъмен в банята,
ламиниран паркет в спалните), первазите, облицовката на банята до тавана, цялото обзавеждане и декор,
пердетата, осветлението на апартамента (пендел, LED лента, нощни лампи, плафониери с месингов ръб).
Външните стени, прозорците, балконските парапети и порталите са от build_structure.py.

Разпределение (вътрешни лица, по чертежа sheet-2.png):
  дневен тракт  X 0.35–3.75, Y 0.35–6.30   (кухня Г: по x=0.35 от Y 4.70 и по y=6.30 до x 2.00 + колона 2.00–2.60)
  баня          X 0.35–2.53, Y 6.42–8.30
  коридор       X 2.65–9.15, Y 6.42–7.92   (проход към кухнята X 2.65–3.75 в стената y 6.30–6.42)
  спалня 5      X 0.35–4.23, Y 8.42–11.45 (+ X 2.65–4.23, Y 8.04–8.42)
  спалня 4      X 4.35–8.20, Y 8.04–11.45
  помощно       X 8.32–9.15, Y 8.04–10.30
  балкон        X 0.07–3.58, Y −1.58–0     лоджия X 8.32–10.79, Y 10.40–11.73 (подът ѝ е от структурата)

  python build_apt3.py --test [node_id|cam ...] [--spp N] [--scale S] [--nopano] [--noparts] [--save]
"""
import sys, os, math, random, time

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import bpy, bmesh
from mathutils import Vector, Matrix
import common as C

COLL = "APT3"
F = C.LEVEL["F2"]            # 6.50 готов под
FIN = 0.02                   # настилка (горе на плочата = F − FIN)
ZS = F - FIN                 # 6.48
ZC = F + C.CLEAR             # 9.20 таван
T = C.PART                   # 0.12
P = "APT3_F2_"
DOOR_H = 2.10

# ----------------------------------------------------------------------------- точки на разходката (SPEC §7)
NODES = {
    "a3_entry": (8.55, 7.17), "a3_corridor": (4.4, 7.17), "a3_kitchen": (2.1, 5.3), "a3_dining": (2.3, 3.5),
    "a3_living": (2.4, 1.35), "a3_balcony": (1.8, -0.85), "a3_bath": (1.45, 7.35), "a3_bed5": (2.6, 9.0),
    "a3_bed5b": (1.1, 10.7), "a3_bed4": (6.2, 9.0), "a3_bed4b": (7.3, 10.6), "a3_loggia": (9.1, 11.1),
}
EYE = F + C.EYE_IN           # 8.10


# ============================================================================= материали на модула
def _sheer(name, col="#f7f5f0", opacity=0.62):
    """Тънко бяло перде: пропуска светлина (полупрозрачно), светлото се разсейва в плата."""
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
    sh = nt.nodes.new("ShaderNodeBsdfSheen") if hasattr(bpy.types, "ShaderNodeBsdfSheen") else None
    m1 = nt.nodes.new("ShaderNodeMixShader")
    m1.inputs[0].default_value = 0.5
    nt.links.new(df.outputs[0], m1.inputs[1])
    nt.links.new(tl.outputs[0], m1.inputs[2])
    # фина тъкан: шумът мени плътността ±
    tc = nt.nodes.new("ShaderNodeTexCoord")
    wv = nt.nodes.new("ShaderNodeTexNoise")
    wv.inputs["Scale"].default_value = 60.0
    nt.links.new(tc.outputs["UV"], wv.inputs["Vector"])
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["To Min"].default_value = opacity - 0.06
    mr.inputs["To Max"].default_value = opacity + 0.06
    nt.links.new(wv.outputs["Fac"], mr.inputs["Value"])
    m2 = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(mr.outputs["Result"], m2.inputs[0])
    nt.links.new(tr.outputs[0], m2.inputs[1])
    nt.links.new(m1.outputs[0], m2.inputs[2])
    nt.links.new(m2.outputs[0], out.inputs[0])
    try:
        m.surface_render_method = "BLENDED"
    except Exception:
        pass
    return m


def _shade(name, col="#f0e4cf", glow=0.0, trans=0.55):
    """Абажур от лен: дифузно + транслуцентно (светлината от крушката минава през плата)."""
    m, new = C._new_mat(name)
    if not new:
        return m
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1 / 0.25,) * 3
    nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])
    it = nt.nodes.new("ShaderNodeTexImage")
    try:
        it.image = bpy.data.images.load(C.ph_tex("rough_linen")["diff"], check_existing=True)
        nt.links.new(mp.outputs["Vector"], it.inputs["Vector"])
        colsock = C._tinted(nt, it, C.hexcol(col), 0.35)
    except Exception:
        colsock = None
    df = nt.nodes.new("ShaderNodeBsdfDiffuse")
    tl = nt.nodes.new("ShaderNodeBsdfTranslucent")
    if colsock is not None:
        nt.links.new(colsock, df.inputs["Color"])
        nt.links.new(colsock, tl.inputs["Color"])
    else:
        df.inputs["Color"].default_value = C.hexcol(col)
        tl.inputs["Color"].default_value = C.hexcol(col)
    mx = nt.nodes.new("ShaderNodeMixShader")
    mx.inputs[0].default_value = trans
    nt.links.new(df.outputs[0], mx.inputs[1])
    nt.links.new(tl.outputs[0], mx.inputs[2])
    last = mx
    if glow > 0:
        em = nt.nodes.new("ShaderNodeEmission")
        em.inputs["Color"].default_value = C.hexcol("#ffd7a0")
        em.inputs["Strength"].default_value = glow
        ad = nt.nodes.new("ShaderNodeAddShader")
        nt.links.new(mx.outputs[0], ad.inputs[0])
        nt.links.new(em.outputs[0], ad.inputs[1])
        last = ad
    nt.links.new(last.outputs[0], out.inputs[0])
    return m


def _glass(name, tint="#f3f7f6", refl=1.0, rough=0.0, base=0.04):
    """Тънко стъкло без „черните“ задни лица (Fresnel с 1/IOR отзад) – като str_glass в build_structure."""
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


def _leaf(name, col="#5f7048", trans=0.35, rough=0.45):
    m, new = C._new_mat(name)
    if not new:
        return m
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    pb = nt.nodes.new("ShaderNodeBsdfPrincipled")
    pb.inputs["Base Color"].default_value = C.hexcol(col)
    pb.inputs["Roughness"].default_value = rough
    tl = nt.nodes.new("ShaderNodeBsdfTranslucent")
    tl.inputs["Color"].default_value = C.hexcol(col)
    mx = nt.nodes.new("ShaderNodeMixShader")
    mx.inputs[0].default_value = trans
    nt.links.new(pb.outputs[0], mx.inputs[1])
    nt.links.new(tl.outputs[0], mx.inputs[2])
    nt.links.new(mx.outputs[0], out.inputs[0])
    return m


def _rug_rings(name, col="#c4a982", ring=0.035):
    """Плетен кръгъл килим от юта: концентрични плитки (вълнова текстура в радиален режим) + рядко зърно."""
    m = C.pbr(name, col, rough=0.95, tex="rough_linen", tile=0.10, nor=0.9, sheen=0.25, tex_mix=0.45)
    nt = m.node_tree
    b = C._bsdf(m)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    wv = nt.nodes.new("ShaderNodeTexWave")
    wv.wave_type = "RINGS"
    try:
        wv.rings_direction = "SPHERICAL"
    except Exception:
        pass
    wv.inputs["Scale"].default_value = 1.0 / (ring * 2.0 * math.pi) * 2.0 * math.pi / 1.0
    wv.inputs["Distortion"].default_value = 0.6
    wv.inputs["Detail"].default_value = 1.0
    nt.links.new(tc.outputs["Object"], wv.inputs["Vector"])
    # цвят: ивиците леко по-тъмни
    src = b.inputs["Base Color"].links[0].from_socket if b.inputs["Base Color"].links else None
    mx = nt.nodes.new("ShaderNodeMix"); mx.data_type = "RGBA"; mx.blend_type = "MULTIPLY"
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["To Min"].default_value = 0.78
    mr.inputs["To Max"].default_value = 1.0
    nt.links.new(wv.outputs["Fac"], mr.inputs["Value"])
    mx.inputs["Factor"].default_value = 1.0
    if src is not None:
        nt.links.new(src, mx.inputs[6])
    else:
        mx.inputs[6].default_value = C.hexcol(col)
    nt.links.new(mr.outputs["Result"], mx.inputs[7])
    nt.links.new(mx.outputs[2], b.inputs["Base Color"])
    # релеф на плитките
    bp = nt.nodes.new("ShaderNodeBump")
    bp.inputs["Strength"].default_value = 0.55
    bp.inputs["Distance"].default_value = 0.004
    nt.links.new(wv.outputs["Fac"], bp.inputs["Height"])
    if b.inputs["Normal"].links:
        nt.links.new(b.inputs["Normal"].links[0].from_socket, bp.inputs["Normal"])
    nt.links.new(bp.outputs["Normal"], b.inputs["Normal"])
    return m


def _art(name, a="#e3d6c3", b="#b88e6c", c="#6f7a68"):
    """Абстрактна картина в топли земни тонове (процедурна)."""
    m, new = C._new_mat(name)
    if not new:
        return m
    nt = m.node_tree
    bs = C._bsdf(m)
    bs.inputs["Roughness"].default_value = 0.8
    tc = nt.nodes.new("ShaderNodeTexCoord")
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 2.2
    nz.inputs["Detail"].default_value = 1.5
    nz.inputs["Distortion"].default_value = 0.8
    nt.links.new(tc.outputs["UV"], nz.inputs["Vector"])
    cr = nt.nodes.new("ShaderNodeValToRGB")
    els = cr.color_ramp.elements
    els[0].position = 0.40; els[0].color = C.hexcol(a)
    els[1].position = 0.62; els[1].color = C.hexcol(b)
    e3 = els.new(0.70); e3.color = C.hexcol(c)
    e4 = els.new(0.76); e4.color = C.hexcol(a)
    cr.color_ramp.interpolation = "CONSTANT"
    nt.links.new(nz.outputs["Fac"], cr.inputs["Fac"])
    nt.links.new(cr.outputs["Color"], bs.inputs["Base Color"])
    return m


def _stone(name, col="#d6cbbb", dark="#b9aa95", light="#e6ddd0"):
    """Бежов камък (кварц/варовик): фини петна и жилки, леко гланцов – без видими повторения."""
    m, new = C._new_mat(name)
    if not new:
        return m
    nt = m.node_tree
    b = C._bsdf(m)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    n1 = nt.nodes.new("ShaderNodeTexNoise")
    n1.inputs["Scale"].default_value = 3.0
    n1.inputs["Detail"].default_value = 6.0
    n1.inputs["Roughness"].default_value = 0.6
    n2 = nt.nodes.new("ShaderNodeTexNoise")
    n2.inputs["Scale"].default_value = 180.0
    n2.inputs["Detail"].default_value = 2.0
    nt.links.new(tc.outputs["Object"], n1.inputs["Vector"])
    nt.links.new(tc.outputs["Object"], n2.inputs["Vector"])
    r1 = nt.nodes.new("ShaderNodeValToRGB")
    r1.color_ramp.elements[0].position = 0.35
    r1.color_ramp.elements[0].color = C.hexcol(light)
    r1.color_ramp.elements[1].position = 0.70
    r1.color_ramp.elements[1].color = C.hexcol(col)
    nt.links.new(n1.outputs["Fac"], r1.inputs["Fac"])
    r2 = nt.nodes.new("ShaderNodeValToRGB")
    r2.color_ramp.elements[0].position = 0.62
    r2.color_ramp.elements[0].color = (1, 1, 1, 1)
    r2.color_ramp.elements[1].position = 0.72
    r2.color_ramp.elements[1].color = C.hexcol(dark)
    nt.links.new(n2.outputs["Fac"], r2.inputs["Fac"])
    mx = nt.nodes.new("ShaderNodeMix")
    mx.data_type = "RGBA"
    mx.blend_type = "MULTIPLY"
    mx.inputs["Factor"].default_value = 1.0
    nt.links.new(r1.outputs["Color"], mx.inputs[6])
    nt.links.new(r2.outputs["Color"], mx.inputs[7])
    nt.links.new(mx.outputs[2], b.inputs["Base Color"])
    C._set(b, "Roughness", 0.32)
    bp = nt.nodes.new("ShaderNodeBump")
    bp.inputs["Strength"].default_value = 0.04
    nt.links.new(n2.outputs["Fac"], bp.inputs["Height"])
    nt.links.new(bp.outputs["Normal"], b.inputs["Normal"])
    return m


def _emit_soft(name, col="#fff2e0", strength=4.0, base="#f4f2ee"):
    """Опално стъкло (плафониера/нощна лампа): светещо + малко отражение."""
    m, new = C._new_mat(name)
    if not new:
        return m
    b = C._bsdf(m)
    C._set(b, "Base Color", C.hexcol(base))
    C._set(b, "Roughness", 0.25)
    C._set(b, "Emission Color", C.hexcol(col))
    C._set(b, "Emission Strength", strength)
    return m


MLIB = {
    "APT3_tile_bath_wall": lambda n: C.tiles(n, (1.20, 0.60), "#d8d5cf", "#c4c0b9", 0.0022, rough=0.36, var=0.025,
                                             tex="concrete_floor_02", tex_tile=1.6, nor=0.10, tex_mix=0.12),
    "APT3_tile_bath_floor": lambda n: C.tiles(n, (1.20, 0.60), "#8f8c88", "#706d69", 0.0028, rough=0.40, var=0.04,
                                              tex="concrete_floor_02", tex_tile=2.0, nor=0.14, tex_mix=0.30),
    "APT3_tile_floor": lambda n: C.tiles(n, (1.20, 0.60), "#bdb8b1", "#9a958f", 0.0022, rough=0.30, var=0.035,
                                         tex="concrete_floor_02", tex_tile=2.4, nor=0.12, tex_mix=0.28),
    "APT3_skirt_grey": lambda n: C.pbr(n, "#b2ada6", rough=0.38),
    "APT3_oak": lambda n: C.pbr(n, "#cdae88", rough=0.42, tex="oak_veneer_01", tile=1.2, nor=0.3, rough_mul=0.75),
    "APT3_blind": lambda n: C.pbr(n, "#efebe4", rough=0.9, tex="rough_linen", tile=0.25, nor=0.3, sss=0.25, tex_mix=0.15),
    "APT3_skirt_white": lambda n: C.pbr(n, "#efede8", rough=0.35, coat=0.1),
    "APT3_sheer": lambda n: _sheer(n),
    "APT3_linen_curtain": lambda n: C.pbr(n, "#e6ddcf", rough=0.92, tex="rough_linen", tile=0.35, nor=0.5, sheen=0.5, sss=0.15),
    "APT3_shade": lambda n: _shade(n, "#e2d2b8", glow=0.0),
    "APT3_stone": lambda n: _stone(n),
    "APT3_shade_lit": lambda n: _shade(n, "#c4a47c", glow=0.2, trans=0.32),
    "APT3_opal_lit": lambda n: _emit_soft(n, "#ffd9a6", 3.0, "#f5efe4"),
    "APT3_flush_lit": lambda n: _emit_soft(n, "#fff3e2", 5.0, "#f6f5f2"),
    "APT3_flush_off": lambda n: C.pbr(n, "#f2f1ee", rough=0.3, sss=0.2),
    "APT3_led": lambda n: C.emission(n, "#ffd8a8", 18.0),
    "APT3_glass": lambda n: _glass(n, "#f3f7f6", 1.0, 0.0, 0.04),
    "APT3_glass_dark": lambda n: C.pbr(n, "#0c0c0d", rough=0.04, coat=1.0, spec=0.6),
    "APT3_glass_amber": lambda n: _glass(n, "#e6be86", 1.0, 0.0, 0.06),
    "APT3_alu": lambda n: C.pbr(n, "#c3c1bd", rough=0.32, metal=0.85),
    "APT3_alu_dark": lambda n: C.pbr(n, "#4a4a4c", rough=0.4, metal=0.6),
    "APT3_hob_mark": lambda n: C.pbr(n, "#4a4a4a", rough=0.25),
    "APT3_display": lambda n: C.emission(n, "#f0f0f0", 1.5),
    "APT3_bedding": lambda n: C.pbr(n, "#f3f1ec", rough=0.88, tex="rough_linen", tile=0.30, nor=0.35, sheen=0.5, tex_mix=0.18),
    "APT3_bedding_grey": lambda n: C.pbr(n, "#d9d6d0", rough=0.9, tex="rough_linen", tile=0.30, nor=0.4, sheen=0.5, tex_mix=0.2),
    "APT3_pillow_taupe": lambda n: C.pbr(n, "#a99a89", rough=0.95, tex="rough_linen", tile=0.18, nor=0.8, sheen=0.5),
    "APT3_pillow_sand": lambda n: C.pbr(n, "#d6c9b4", rough=0.95, tex="rough_linen", tile=0.18, nor=0.8, sheen=0.5),
    "APT3_pillow_brown": lambda n: C.pbr(n, "#7a6c5f", rough=0.95, tex="rough_linen", tile=0.18, nor=0.8, sheen=0.5),
    "APT3_pillow_cream": lambda n: C.pbr(n, "#ebe5d9", rough=0.95, tex="rough_linen", tile=0.18, nor=0.8, sheen=0.5),
    "APT3_pillow_sage": lambda n: C.pbr(n, "#9aa08c", rough=0.95, tex="rough_linen", tile=0.18, nor=0.8, sheen=0.5),
    "APT3_throw_knit": lambda n: C.pbr(n, "#e6ddcd", rough=0.97, tex="rough_linen", tile=0.07, nor=1.0, sheen=0.6, tex_mix=0.5),
    "APT3_throw_rust": lambda n: C.pbr(n, "#b98a68", rough=0.97, tex="rough_linen", tile=0.07, nor=1.0, sheen=0.6, tex_mix=0.5),
    "APT3_sofa": lambda n: C.pbr(n, "#cdc3b6", rough=0.93, tex="rough_linen", tile=0.22, nor=0.75, sheen=0.55, tex_mix=0.35),
    "APT3_headboard": lambda n: C.pbr(n, "#bcae9c", rough=0.93, tex="rough_linen", tile=0.22, nor=0.75, sheen=0.5, tex_mix=0.35),
    "APT3_chair_fabric": lambda n: C.pbr(n, "#ab9f90", rough=0.97, tex="rough_linen", tile=0.08, nor=1.2, sheen=0.7, tex_mix=0.5),
    "APT3_mattress": lambda n: C.pbr(n, "#efede8", rough=0.9),
    "APT3_rug_jute": lambda n: _rug_rings(n),
    "APT3_rug_wool": lambda n: C.pbr(n, "#ddd5c8", rough=1.0, tex="rough_linen", tile=0.06, nor=1.0, sheen=0.5, tex_mix=0.3),
    "APT3_ceramic": lambda n: C.pbr(n, "#ece6dc", rough=0.5, coat=0.2),
    "APT3_ceramic_sand": lambda n: C.pbr(n, "#d8c7ae", rough=0.55, coat=0.1),
    "APT3_leaf_olive": lambda n: _leaf(n, "#6c7a55", 0.3, 0.5),
    "APT3_leaf_green": lambda n: _leaf(n, "#4f6a3a", 0.3, 0.45),
    "APT3_stem": lambda n: C.pbr(n, "#5d4c39", rough=0.8),
    "APT3_wax": lambda n: C.pbr(n, "#f4ede1", rough=0.5, sss=0.35),
    "APT3_flame": lambda n: C.emission(n, "#ffb057", 12.0),
    "APT3_paper": lambda n: C.pbr(n, "#f1ece2", rough=0.9),
    "APT3_book_a": lambda n: C.pbr(n, "#e7e0d2", rough=0.6),
    "APT3_book_b": lambda n: C.pbr(n, "#c3b6a2", rough=0.6),
    "APT3_book_c": lambda n: C.pbr(n, "#8b7e6e", rough=0.6),
    "APT3_book_d": lambda n: C.pbr(n, "#3e4a53", rough=0.55),
    "APT3_book_e": lambda n: C.pbr(n, "#a45d43", rough=0.6),
    "APT3_book_f": lambda n: C.pbr(n, "#6f7b67", rough=0.6),
    "APT3_tray": lambda n: C.pbr(n, "#a8865d", rough=0.85, tex="rough_linen", tile=0.04, nor=1.0),
    "APT3_art": lambda n: _art(n),
    "APT3_art2": lambda n: _art(n, "#ece4d6", "#9aa38e", "#c49a7a"),
    "APT3_washer": lambda n: C.pbr(n, "#f3f3f1", rough=0.22, coat=0.3),
    "APT3_rubber": lambda n: C.pbr(n, "#2a2a2a", rough=0.7),
    "APT3_towel": lambda n: C.pbr(n, "#e8ddcc", rough=1.0, tex="rough_linen", tile=0.04, nor=1.0, sheen=0.7, tex_mix=0.4),
    "APT3_solid_white": lambda n: C.pbr(n, "#f5f4f1", rough=0.18, coat=0.3),
    "APT3_soil": lambda n: C.pbr(n, "#3d3027", rough=1.0),
    "APT3_print_frame": lambda n: C.pbr(n, "#1d1d1d", rough=0.5),
    "APT3_canvas": lambda n: C.pbr(n, "#f2efe8", rough=0.9),
    "APT3_lemon": lambda n: C.pbr(n, "#e6b414", rough=0.42, coat=0.25),
    "APT3_sink_steel": lambda n: C.pbr(n, "#9a9894", rough=0.38, metal=0.9, aniso=0.4),
    "APT3_bottle": lambda n: C.pbr(n, "#e8e2d7", rough=0.3, coat=0.3),
    "APT3_detergent": lambda n: C.pbr(n, "#6d8fae", rough=0.35),
    "APT3_cushion_out": lambda n: C.pbr(n, "#b9b3aa", rough=0.95, tex="rough_linen", tile=0.15, nor=0.8, sheen=0.4),
}


def M(name):
    m = bpy.data.materials.get(name)
    if m is not None:
        return m
    if name in MLIB:
        return MLIB[name](name)
    return C.mat(name)


# ============================================================================= геометрия
def _coll(c):
    if c is None:
        c = "APT3_ARCH"
    if isinstance(c, str):
        return C.coll(c, COLL) if c != COLL else C.coll(COLL)
    return c


def _bm_box(bm, x0, x1, y0, y1, z0, z1, mi=0):
    x0, x1 = min(x0, x1), max(x0, x1)
    y0, y1 = min(y0, y1), max(y0, y1)
    z0, z1 = min(z0, z1), max(z0, z1)
    if x1 - x0 < 1e-5 or y1 - y0 < 1e-5 or z1 - z0 < 1e-5:
        return []
    vs = [bm.verts.new(v) for v in [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
                                     (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]]
    fs = []
    for f in [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]:
        fc = bm.faces.new([vs[i] for i in f])
        fc.material_index = mi
        fs.append(fc)
    return fs


def _obj(name, bm, mats, c=None, uv=True, smooth=False, uvscale=1.0):
    bm.normal_update()
    if uv:
        C._uv_box_bm(bm, uvscale)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    _coll(c).objects.link(ob)
    for m in (mats if isinstance(mats, (list, tuple)) else [mats]):
        me.materials.append(M(m) if isinstance(m, str) else m)
    if smooth:
        try:
            me.shade_smooth()
        except Exception:
            for p in me.polygons:
                p.use_smooth = True
    return ob


def bevel(ob, w=0.004, seg=2, angle=40):
    """Заобляне на ръбовете: гладко засенчване + Bevel с harden normals (плоските стени остават плоски)."""
    me = ob.data
    try:
        me.shade_smooth()
    except Exception:
        for p in me.polygons:
            p.use_smooth = True
    md = ob.modifiers.new("Bevel", "BEVEL")
    md.width = w
    md.segments = seg
    md.limit_method = "ANGLE"
    md.angle_limit = math.radians(angle)
    md.harden_normals = True
    md.miter_outer = "MITER_ARC"
    return ob


def box(name, x0, x1, y0, y1, z0, z1, m, c=None, bev=0.0, seg=2):
    bm = bmesh.new()
    _bm_box(bm, x0, x1, y0, y1, z0, z1)
    ob = _obj(name, bm, [m], c)
    if bev > 0:
        bevel(ob, bev, seg)
    return ob


def boxes(name, specs, mats, c=None, bev=0.0, seg=2):
    """specs = [(x0,x1,y0,y1,z0,z1[,mi]), ...] в един обект."""
    bm = bmesh.new()
    for s in specs:
        _bm_box(bm, *s[:6], mi=(s[6] if len(s) > 6 else 0))
    if len(bm.faces) == 0:
        bm.free()
        return None
    ob = _obj(name, bm, mats, c)
    if bev > 0:
        bevel(ob, bev, seg)
    return ob


def rr_poly(cx, cy, w, d, r, seg=6, corners=(1, 1, 1, 1)):
    """Правоъгълник w×d със заоблени ъгли (r), обратно на часовника. corners: (ЮЗ, ЮИ, СИ, СЗ) 1/0."""
    r = min(r, w / 2 - 1e-4, d / 2 - 1e-4)
    pts = []
    cs = [(cx - w / 2, cy - d / 2, 180), (cx + w / 2, cy - d / 2, 270), (cx + w / 2, cy + d / 2, 0),
          (cx - w / 2, cy + d / 2, 90)]
    for k, (px, py, a0) in enumerate(cs):
        if not corners[k] or r <= 1e-4:
            pts.append((px, py))
            continue
        ox = px + (r if px < cx else -r)
        oy = py + (r if py < cy else -r)
        for i in range(seg + 1):
            a = math.radians(a0 + 90.0 * i / seg)
            pts.append((ox + r * math.cos(a), oy + r * math.sin(a)))
    return pts


def _bm_prism(bm, poly, z0, z1, mi=0, cap=True):
    bot = [bm.verts.new((x, y, z0)) for (x, y) in poly]
    top = [bm.verts.new((x, y, z1)) for (x, y) in poly]
    fs = []
    if cap:
        f = bm.faces.new(list(reversed(bot))); f.material_index = mi; fs.append(f)
        f = bm.faces.new(top); f.material_index = mi; fs.append(f)
    n = len(poly)
    for i in range(n):
        j = (i + 1) % n
        f = bm.faces.new([bot[i], bot[j], top[j], top[i]]); f.material_index = mi; fs.append(f)
    return fs


def prism(name, poly, z0, z1, m, c=None, bev=0.0, seg=2, smooth_sides=False):
    bm = bmesh.new()
    _bm_prism(bm, poly, z0, z1)
    ob = _obj(name, bm, [m], c)
    if bev > 0:
        bevel(ob, bev, seg, angle=50)
    return ob


def _bm_lathe(bm, prof, seg=32, mi=0, cap_bot=True, cap_top=False, cx=0.0, cy=0.0):
    """Ротационно тяло: prof = [(r, z), ...] отдолу нагоре."""
    rings = []
    for (r, z) in prof:
        if r < 1e-5:
            rings.append([bm.verts.new((cx, cy, z))])
            continue
        rings.append([bm.verts.new((cx + r * math.cos(2 * math.pi * i / seg), cy + r * math.sin(2 * math.pi * i / seg), z))
                      for i in range(seg)])
    for a, b in zip(rings[:-1], rings[1:]):
        if len(a) == 1 and len(b) == 1:
            continue
        if len(a) == 1:
            for i in range(seg):
                f = bm.faces.new([a[0], b[i], b[(i + 1) % seg]]); f.material_index = mi
        elif len(b) == 1:
            for i in range(seg):
                f = bm.faces.new([a[i], a[(i + 1) % seg], b[0]]); f.material_index = mi
        else:
            for i in range(seg):
                f = bm.faces.new([a[i], a[(i + 1) % seg], b[(i + 1) % seg], b[i]]); f.material_index = mi
    if cap_bot and len(rings[0]) > 1:
        f = bm.faces.new(list(reversed(rings[0]))); f.material_index = mi
    if cap_top and len(rings[-1]) > 1:
        f = bm.faces.new(rings[-1]); f.material_index = mi


def lathe(name, prof, m, c=None, seg=32, cap_bot=True, cap_top=False, loc=(0, 0, 0), smooth=True):
    bm = bmesh.new()
    _bm_lathe(bm, prof, seg, 0, cap_bot, cap_top)
    ob = _obj(name, bm, [m], c, smooth=smooth)
    ob.location = loc
    return ob


def cyl(name, cx, cy, z0, z1, r, m, c=None, seg=32, smooth=True):
    return lathe(name, [(r, z0), (r, z1)], m, c, seg, True, True, (cx, cy, 0), smooth)


def _frames(pts):
    """Паралелен пренос на рамки по полилиния."""
    tans = []
    n = len(pts)
    for i in range(n):
        a = Vector(pts[max(0, i - 1)]); b = Vector(pts[min(n - 1, i + 1)])
        t = (b - a)
        tans.append(t.normalized() if t.length > 1e-9 else Vector((0, 0, 1)))
    up = Vector((0, 0, 1)) if abs(tans[0].z) < 0.9 else Vector((1, 0, 0))
    nrm = tans[0].cross(up).normalized()
    out = []
    for i in range(n):
        if i > 0:
            axis = tans[i - 1].cross(tans[i])
            if axis.length > 1e-8:
                ang = tans[i - 1].angle(tans[i])
                nrm = (Matrix.Rotation(ang, 3, axis.normalized()) @ nrm)
        bnm = tans[i].cross(nrm).normalized()
        out.append((tans[i], nrm.normalized(), bnm))
    return out


def _bm_tube(bm, pts, r, seg=12, mi=0, caps=True, rads=None):
    fr = _frames(pts)
    rings = []
    for i, p in enumerate(pts):
        t, nrm, bnm = fr[i]
        rr = rads[i] if rads else r
        rings.append([bm.verts.new(Vector(p) + rr * (math.cos(2 * math.pi * k / seg) * nrm + math.sin(2 * math.pi * k / seg) * bnm))
                      for k in range(seg)])
    for a, b in zip(rings[:-1], rings[1:]):
        for k in range(seg):
            f = bm.faces.new([a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]]); f.material_index = mi
    if caps:
        f = bm.faces.new(list(reversed(rings[0]))); f.material_index = mi
        f = bm.faces.new(rings[-1]); f.material_index = mi


def tube(name, pts, r, m, c=None, seg=12, rads=None, caps=True):
    bm = bmesh.new()
    _bm_tube(bm, pts, r, seg, 0, caps, rads)
    return _obj(name, bm, [m], c, smooth=True)


def arc_pts(cx, cy, cz, r, a0, a1, n, plane="xz", axis_dir=(1, 0, 0)):
    """Точки по дъга в равнина (plane 'xz'/'yz'/'xy'), ъглите в градуси."""
    out = []
    for i in range(n + 1):
        a = math.radians(a0 + (a1 - a0) * i / n)
        u, v = r * math.cos(a), r * math.sin(a)
        if plane == "xz":
            out.append((cx + u, cy, cz + v))
        elif plane == "yz":
            out.append((cx, cy + u, cz + v))
        else:
            out.append((cx + u, cy + v, cz))
    return out


def subsurf(ob, lv=2):
    md = ob.modifiers.new("Sub", "SUBSURF")
    md.levels = lv
    md.render_levels = lv
    return ob


def LT(*a, c=None, **k):
    """C.light, но колекцията се подава като обект (иначе C.coll я свързва и към сцената)."""
    return C.light(*a, c=_coll(c), **k)


def place(ob, loc=(0, 0, 0), rz=0.0, parent=None):
    ob.location = loc
    ob.rotation_euler = (0, 0, math.radians(rz))
    if parent is not None:
        ob.parent = parent
    return ob


def group(name, objs, loc, rz=0.0, c=None):
    """Празен родител (Empty) за мебел, моделирана в локални координати."""
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = 0.2
    _coll(c).objects.link(e)
    e.location = loc
    e.rotation_euler = (0, 0, math.radians(rz))
    for o in objs:
        if o is not None:
            o.parent = e
    return e


def uv_shift(ob, du=0.0, dv=0.0):
    me = ob.data
    if not me.uv_layers:
        return ob
    uvl = me.uv_layers.active.data
    for l in uvl:
        l.uv = (l.uv[0] + du, l.uv[1] + dv)
    return ob


# ----------------------------------------------------------------------------- Poly Haven модели
def ph(asset, loc, rz=0.0, s=1.0, c=None, name=None):
    try:
        return C.import_model(asset, c=_coll(c), loc=loc, rot_z=rz, scale=s, name=name or (P + asset))
    except Exception as e:
        print("!! APT3: model %s failed: %r" % (asset, e))
        return None


def ph_part(asset, part, loc, rz=0.0, s=1.0, c=None, name=None, center=True):
    """Отделна част от модел (напр. само единия стол от комплект): нов обект със същата мрежа.
    center=True – частта се центрира по X/Y (долу на Z = 0) около loc."""
    try:
        C.import_model(asset)  # гарантира, че е внесен в _LIB
    except Exception as e:
        print("!! APT3: model %s failed: %r" % (asset, e))
        return None
    src = C._MODEL_CACHE[asset]
    so = None
    for o in src.all_objects:
        if o.type == "MESH" and o.name.startswith(asset + "_" + part):
            so = o
            break
    if so is None:
        return None
    ob = bpy.data.objects.new(name or (P + asset + "_" + part), so.data)
    _coll(c).objects.link(ob)
    mw = so.matrix_world.copy()
    bb = [mw @ Vector(v) for v in so.bound_box]
    cx = (min(v.x for v in bb) + max(v.x for v in bb)) / 2
    cy = (min(v.y for v in bb) + max(v.y for v in bb)) / 2
    z0 = min(v.z for v in bb)
    off = Matrix.Translation((-cx, -cy, -z0)) if center else Matrix.Identity(4)
    ob.matrix_world = Matrix.Translation(loc) @ Matrix.Rotation(math.radians(rz), 4, "Z") @ \
        Matrix.Scale(s, 4) @ off @ mw
    return ob


# ============================================================================= архитектура
# прегради (x0, x1, y0, y1) и отвори в тях
WALLS = {
    "liv_hall":  (0.35, 3.75, 6.30, 6.42),     # дневна | баня/коридор, проход X 2.65–3.75
    "bath_e":    (2.53, 2.65, 6.42, 8.42),     # баня | коридор, врата
    "bath_n":    (0.35, 2.53, 8.30, 8.42),     # баня | спалня 5
    "hall_n":    (2.65, 9.15, 7.92, 8.04),     # коридор | спални/помощно
    "bed5_bed4": (4.23, 4.35, 8.04, 11.45),
    "bed4_util": (8.20, 8.32, 8.04, 10.40),
}
PASS = (2.65, 3.75, 2.20)                      # проходът към кухнята (X0, X1, височина)
# врати: стена, център по стената, ширина на крилото, страна на пантата (−1/+1 по стената), посока на отваряне
DOORS = {
    "bath": dict(wall="bath_e", c=7.00, w=0.80, hinge=-1, open=-1, ang=84),
    "bed5": dict(wall="hall_n", c=3.68, w=0.90, hinge=+1, open=+1, ang=86),
    "bed4": dict(wall="hall_n", c=7.20, w=0.90, hinge=-1, open=+1, ang=86),
    "util": dict(wall="hall_n", c=8.735, w=0.70, hinge=-1, open=+1, ang=88),
}
JAMB = 0.035                                   # каса: отворът в стената = крило + 2×JAMB


def _wall_axis(wname):
    x0, x1, y0, y1 = WALLS[wname]
    return "x" if (x1 - x0) > (y1 - y0) else "y"


def door_hole(dname):
    d = DOORS[dname]
    a0, a1 = d["c"] - d["w"] / 2 - JAMB, d["c"] + d["w"] / 2 + JAMB
    return a0, a1, F, F + DOOR_H + 0.03


def build_partitions():
    c = "APT3_ARCH"
    specs = []
    for wn, (x0, x1, y0, y1) in WALLS.items():
        holes = [door_hole(dn) for dn, d in DOORS.items() if d["wall"] == wn]
        if wn == "liv_hall":
            holes.append((PASS[0], PASS[1], ZS, F + PASS[2]))
        ax = _wall_axis(wn)
        a0, a1 = (x0, x1) if ax == "x" else (y0, y1)
        for (b0, b1, z0, z1) in C._wall_pieces(a0, a1, ZS, ZC, [(h[0], h[1], ZS, h[3]) for h in holes]):
            if ax == "x":
                specs.append((b0, b1, y0, y1, z0, z1))
            else:
                specs.append((x0, x1, b0, b1, z0, z1))
    ob = boxes(P + "partitions", specs, ["wall_white"], c)
    C.tag(ob, proxy=True, kind="wall", level="F2")
    return ob


# ----------------------------------------------------------------------------- подове
def build_floors():
    c = "APT3_ARCH"
    z0, z1 = ZS, F
    tile = [
        (0.35, 3.75, 0.35, 6.30),          # дневен тракт
        (0.45, 3.45, 0.22, 0.35),          # прагът на балконската врата/прозореца (до профила)
        (PASS[0], PASS[1], 6.30, 6.42),    # проходът
        (2.65, 9.15, 6.42, 7.92),          # коридор
        (8.32, 9.15, 8.04, 10.30),         # помощно
    ]
    a0, a1, _, _ = door_hole("util")
    tile.append((a0, a1, 7.92, 8.04))
    ob = boxes(P + "floor_tile", [t + (z0, z1) for t in tile], ["APT3_tile_floor"], c)
    uv_shift(ob, -0.35, -0.35)
    C.tag(ob, proxy=True, kind="floor", level="F2")
    # баня – по-тъмен гранитогрес; прагът на вратата е с плочката на банята
    b0, b1, _, _ = door_hole("bath")
    ob = boxes(P + "floor_bath", [(0.35, 2.53, 6.42, 8.30, z0, z1), (2.53, 2.65, b0, b1, z0, z1)],
               ["APT3_tile_bath_floor"], c)
    uv_shift(ob, -0.35, -0.42)
    C.tag(ob, proxy=True, kind="floor", level="F2")
    # спални – ламинат (дъските по дългата страна на стаята)
    lam = [(0.35, 4.23, 8.42, 11.45), (2.65, 4.23, 8.04, 8.42), (4.35, 8.20, 8.04, 11.45)]
    for dn in ("bed5", "bed4"):
        h0, h1, _, _ = door_hole(dn)
        lam.append((h0, h1, 7.92, 8.04))
    lam.append((8.20, 8.32, 10.55, 11.35))        # прагът към лоджията (в стената x 8.20–8.32)
    ob = boxes(P + "floor_laminate", [t + (z0, z1) for t in lam], ["laminate_oak"], c)
    C.tag(ob, proxy=True, kind="floor", level="F2")
    # балкон – плочки като вътре (до металната основа на парапета)
    ob = boxes(P + "floor_balcony", [(0.105, 3.545, -1.545, 0.148, z0, z1)], ["APT3_tile_floor"], c)
    uv_shift(ob, -0.105, 0.0)
    C.tag(ob, proxy=True, kind="floor", level="F2", room="a3_balcony")
    # прагове между настилките (тънка алуминиева лайсна)
    th = []
    for dn in ("bed5", "bed4"):
        h0, h1, _, _ = door_hole(dn)
        th.append((h0 + 0.01, h1 - 0.01, 7.975, 8.005, F, F + 0.004))
    ob = boxes(P + "thresholds", th, ["APT3_alu"], c, bev=0.0015, seg=1)
    return ob


# ----------------------------------------------------------------------------- первази
SK_H, SK_T = 0.07, 0.012


def _skirt_segs(segs, side_m):
    """segs = [(ос 'x'|'y', позиция на стената, a0, a1, посока навътре ±1)]."""
    sp = []
    for (ax, w, a0, a1, s) in segs:
        if a1 - a0 < 0.03:
            continue
        if ax == "x":          # стена с лице по X (нормала ±Y)
            y0, y1 = (w, w + s * SK_T) if s > 0 else (w + s * SK_T, w)
            sp.append((a0, a1, y0, y1, F, F + SK_H))
        else:
            x0, x1 = (w, w + s * SK_T) if s > 0 else (w + s * SK_T, w)
            sp.append((x0, x1, a0, a1, F, F + SK_H))
    return sp


def build_skirting():
    c = "APT3_ARCH"
    b5 = door_hole("bed5"); b4 = door_hole("bed4"); bt = door_hole("bath")
    grey = [
        # дневна
        ("y", 0.35, 0.35, KIT_YS, +1),                 # западна стена до кухнята
        ("x", 0.35, 0.35, 0.45, +1), ("x", 0.35, 3.45, 3.75, +1),
        ("y", 3.75, 0.35, 6.42, -1),                   # източна (продължава в отвора)
        # коридор
        ("x", 6.42, 3.75, WARD[0], +1), ("x", 6.42, WARD[1], 9.15, +1),
        ("x", 7.92, 2.65, b5[0], -1), ("x", 7.92, b5[1], b4[0], -1), ("x", 7.92, b4[1], door_hole("util")[0], -1),
        ("y", 2.65, 6.42, bt[0], +1), ("y", 2.65, bt[1], 7.92, +1),
        ("y", 9.15, 6.42, 6.64, -1), ("y", 9.15, 7.76, 7.92, -1),
        # помощно
        ("y", 8.32, 8.04, 10.30, +1), ("y", 9.15, 8.04, 10.30, -1), ("x", 10.30, 8.32, 9.15, -1),
    ]
    white = [
        # спалня 5
        ("y", 0.35, 8.42, 11.45, +1), ("x", 11.45, 0.35, 4.23, -1), ("y", 4.23, 8.04, 11.45, -1),
        ("x", 8.04, 2.65, b5[0], +1), ("x", 8.42, 0.35, B5_WARD[0], +1), ("x", 8.42, B5_WARD[1], 2.65, +1),
        ("y", 2.65, 8.04, 8.42, +1),
        # спалня 4
        ("y", 4.35, 8.04, 11.45, +1), ("x", 11.45, 4.35, 8.20, -1),
        ("y", 8.20, 8.04, 10.55, -1), ("y", 8.20, 11.35, 11.45, -1),
        ("x", 8.04, B4_WARD[1], b4[0], +1), ("x", 8.04, b4[1], 8.20, +1),
    ]
    o1 = boxes(P + "skirting_tile", _skirt_segs(grey, None), ["APT3_skirt_grey"], c, bev=0.002, seg=1)
    o2 = boxes(P + "skirting_wood", _skirt_segs(white, None), ["APT3_skirt_white"], c, bev=0.002, seg=1)
    return o1, o2


# ----------------------------------------------------------------------------- вътрешни врати
def build_door(dn, c="APT3_ARCH"):
    d = DOORS[dn]
    x0, x1, y0, y1 = WALLS[d["wall"]]
    ax = _wall_axis(d["wall"])
    a0, a1, z0, z1 = door_hole(dn)
    if ax == "x":
        w0, w1 = y0, y1
    else:
        w0, w1 = x0, x1
    wc = (w0 + w1) / 2
    th = w1 - w0
    tiled = 0.009 if dn == "bath" else 0.0          # плочките откъм банята (по −X)

    def B(u0, u1, v0, v1, zz0, zz1):
        """(по стената u, напречно v) → кутия в света."""
        if ax == "x":
            return (u0, u1, v0, v1, zz0, zz1)
        return (v0, v1, u0, u1, zz0, zz1)

    fr = []
    # облицовка на отвора (каса) – 0.02 в отвора, по цялата дебелина + 1 см навън
    jt = 0.022
    vlo, vhi = w0 - 0.008 - tiled, w1 + 0.008
    fr.append(B(a0, a0 + jt, vlo, vhi, F, z1))
    fr.append(B(a1 - jt, a1, vlo, vhi, F, z1))
    fr.append(B(a0, a1, vlo, vhi, z1 - jt, z1))
    # первази (архитрави) 0.06 от двете страни
    aw, at = 0.065, 0.012
    for (v0, v1) in ((vlo - at, vlo), (vhi, vhi + at)):
        fr.append(B(a0 - aw + jt, a0 + jt, v0, v1, F, z1 + aw - jt))
        fr.append(B(a1 - jt, a1 + aw - jt, v0, v1, F, z1 + aw - jt))
        fr.append(B(a0 - aw + jt, a1 + aw - jt, v0, v1, z1 - jt, z1 + aw - jt))
    # спирачка (уплътнение) – тънка лайсна в средата на касата
    ob = boxes(P + "door_%s_frame" % dn, fr, ["door_white"], c, bev=0.0025, seg=2)
    # крило (в локални координати: X по ширината от пантата, Y – дебелината, Z – височина)
    lw, lt, lh = d["w"], 0.040, DOOR_H - 0.012
    bm = bmesh.new()
    _bm_box(bm, 0.0, lw, -lt, 0.0, 0.0, lh, 0)
    # дръжка (черна) от двете страни: розетка + лост към пантата
    hx, hz = lw - 0.065, 1.05
    for side in (+1, -1):
        yb = 0.0 if side > 0 else -lt
        sgn = side
        _bm_lathe_y(bm, hx, yb, hz, 0.027, 0.009 * sgn, 1)
        _bm_box(bm, hx - 0.009, hx + 0.009, yb + sgn * 0.009, yb + sgn * 0.058, hz - 0.009, hz + 0.009, 1)
        _bm_box(bm, hx - 0.135, hx + 0.009, yb + sgn * 0.046, yb + sgn * 0.062, hz - 0.010, hz + 0.010, 1)
        # ключалка (кръгла розетка отдолу)
        _bm_lathe_y(bm, hx, yb, hz - 0.17, 0.022, 0.007 * sgn, 1)
    # панти
    for zz in (0.22, lh - 0.25):
        _bm_box(bm, -0.004, 0.008, -lt - 0.004, 0.004, zz, zz + 0.10, 1)
    leaf = _obj(P + "door_%s_leaf" % dn, bm, ["door_white", "metal_black"], c)
    bevel(leaf, 0.0025, 2)
    # положение: пантата в ъгъла на отвора откъм страната на отваряне
    hinge_u = (a0 + jt) if d["hinge"] < 0 else (a1 - jt)
    side_v = (vhi + at + 0.003) if d["open"] > 0 else (vlo - at - 0.003)
    piv = (hinge_u, side_v) if ax == "x" else (side_v, hinge_u)
    t = Vector((1, 0)) if ax == "x" else Vector((0, 1))
    n = Vector((0, 1)) if ax == "x" else Vector((1, 0))
    dvec = t * (-d["hinge"])                         # от пантата към бравата
    beta = math.atan2(dvec.y, dvec.x)
    cross_tn = t.x * n.y - t.y * n.x
    phi = math.radians(d["ang"]) * (-d["hinge"]) * d["open"] * cross_tn
    # локалната −Y (дебелината) трябва да сочи към стената, когато е затворено: перпендикуляр на dvec (+90°)
    perp = Vector((-dvec.y, dvec.x))
    into_wall = -n * d["open"]
    if perp.dot(into_wall) > 0:       # локалната +Y сочи към стената → обръщаме
        leaf.scale = (1, -1, 1)
    leaf.location = (piv[0], piv[1], F + 0.006)
    leaf.rotation_euler = (0, 0, beta + phi)
    C.tag(leaf, proxy=False)
    return ob, leaf


def _bm_lathe_y(bm, x, y, z, r, depth, mi, seg=20):
    """Малък цилиндър с ос по Y (розетка) от y до y+depth."""
    y0, y1 = (y, y + depth) if depth > 0 else (y + depth, y)
    v0 = [bm.verts.new((x + r * math.cos(2 * math.pi * k / seg), y0, z + r * math.sin(2 * math.pi * k / seg))) for k in range(seg)]
    v1 = [bm.verts.new((x + r * math.cos(2 * math.pi * k / seg), y1, z + r * math.sin(2 * math.pi * k / seg))) for k in range(seg)]
    for k in range(seg):
        f = bm.faces.new([v0[k], v0[(k + 1) % seg], v1[(k + 1) % seg], v1[k]]); f.material_index = mi
    f = bm.faces.new(v0); f.material_index = mi
    f = bm.faces.new(list(reversed(v1))); f.material_index = mi


# ----------------------------------------------------------------------------- баня: облицовка до тавана
BATH = (0.35, 2.53, 6.42, 8.30)
BWIN = (7.30, 7.90, F + 1.60, F + 2.20)          # прозорецът на банята (лява фасада)


def build_bath_tiles():
    c = "APT3_BATH"
    tt = 0.009
    x0, x1, y0, y1 = BATH
    bt = door_hole("bath")
    objs = []
    # западна стена (с прозореца) – лице x = 0.35
    sp = []
    for (a0, a1, z0, z1) in C._wall_pieces(y0, y1, F, ZC, [(BWIN[0], BWIN[1], BWIN[2] - 0.03, BWIN[3])]):
        sp.append((x0, x0 + tt, a0, a1, z0, z1))
    o = boxes(P + "bath_tile_w", sp, ["APT3_tile_bath_wall"], c)
    uv_shift(o, -(y0), -F)
    objs.append(o)
    # откоси на прозореца (от профила x 0.22 до 0.35)
    rv = [(0.225, x0 + tt, BWIN[0], BWIN[0] + tt, BWIN[2] - 0.03, BWIN[3]),
          (0.225, x0 + tt, BWIN[1] - tt, BWIN[1], BWIN[2] - 0.03, BWIN[3]),
          (0.225, x0 + tt, BWIN[0], BWIN[1], BWIN[3] - tt, BWIN[3]),
          (0.225, x0 + 0.03, BWIN[0] - 0.01, BWIN[1] + 0.01, BWIN[2] - 0.03, BWIN[2] - 0.03 + 0.012)]
    o = boxes(P + "bath_tile_reveal", rv, ["APT3_tile_bath_wall"], c, bev=0.001, seg=1)
    objs.append(o)
    # северна (y = 8.30)
    o = boxes(P + "bath_tile_n", [(x0 + tt, x1 - tt, y1 - tt, y1, F, ZC)], ["APT3_tile_bath_wall"], c)
    uv_shift(o, (x1 - tt), -F)
    objs.append(o)
    # източна (x = 2.53) с вратата
    sp = []
    for (a0, a1, z0, z1) in C._wall_pieces(y0, y1, F, ZC, [(bt[0], bt[1], bt[2], bt[3])]):
        sp.append((x1 - tt, x1, a0, a1, z0, z1))
    o = boxes(P + "bath_tile_e", sp, ["APT3_tile_bath_wall"], c)
    uv_shift(o, y0, -F)
    objs.append(o)
    # южна (y = 6.42)
    o = boxes(P + "bath_tile_s", [(x0 + tt, x1 - tt, y0, y0 + tt, F, ZC)], ["APT3_tile_bath_wall"], c)
    uv_shift(o, -(x0 + tt), -F)
    objs.append(o)
    for o in objs:
        C.tag(o, proxy=False)
    return objs


# ----------------------------------------------------------------------------- точки в план (използват се и в други функции)
KIT_YS = 4.70            # южен край на кухнята по западната стена
WARD = (4.75, 8.05)      # дъбовият гардероб в коридора (X)
B5_WARD = (0.78, 1.88)   # гардероб в спалня 5 (X, по стената y 8.42)
B4_WARD = (4.35, 6.25)   # гардероб в спалня 4 (X, по стената y 8.04)


# ============================================================================= меки неща: възглавници, завивки, пердета
def _bm_pillow(bm, w, h, t, mi=0, n=10, pinch=0.08, seam=0.006):
    """Възглавница в локални координати: ширина по X, височина по Z, дебелина по Y (центрирана)."""
    grid = {}

    def V(i, j, side):
        edge = i in (0, n) or j in (0, n)
        key = (i, j, 0 if edge else side)
        if key in grid:
            return grid[key]
        u = -1 + 2.0 * i / n
        v = -1 + 2.0 * j / n
        fu = max(0.0, 1 - abs(u) ** 2.6)
        fv = max(0.0, 1 - abs(v) ** 2.6)
        f = (fu * fv) ** 0.42
        x = u * w / 2 * (1 - pinch * (1 - v * v))
        z = v * h / 2 * (1 - pinch * (1 - u * u))
        y = 0.0 if edge else side * (seam + (t / 2 - seam) * f)
        vv = bm.verts.new((x, y, z))
        grid[key] = vv
        return vv

    faces = []
    for side in (+1, -1):
        for i in range(n):
            for j in range(n):
                q = [V(i, j, side), V(i + 1, j, side), V(i + 1, j + 1, side), V(i, j + 1, side)]
                if side > 0:
                    q = q[::-1]
                f = bm.faces.new(q)
                f.material_index = mi
                faces.append(f)
    return faces


def pillow(name, m, w, h, t, loc, rz=0.0, tilt=0.0, c=None, roll=0.0):
    bm = bmesh.new()
    _bm_pillow(bm, w, h, t)
    ob = _obj(name, bm, [m], c, uv=True, smooth=True, uvscale=1.0)
    subsurf(ob, 1)
    ob.location = loc
    ob.rotation_euler = (math.radians(tilt), math.radians(roll), math.radians(rz))
    return ob


def _drape_point(gx, gy, x0, x1, y0, y1, ztop, r, hang):
    """Точка от плат върху правоъгълна „маса“ (x0..x1 × y0..y1, горе ztop): извън ръба платът пада."""
    cxp = min(max(gx, x0), x1)
    cyp = min(max(gy, y0), y1)
    ox, oy = gx - cxp, gy - cyp
    s = math.hypot(ox, oy)
    if s < 1e-9:
        return Vector((gx, gy, ztop)), 0.0
    dx, dy = ox / s, oy / s
    q = r * math.pi / 2
    if s <= q:
        th = s / r
        hz = r * math.sin(th)
        dz = r * (1 - math.cos(th))
    else:
        hz = r
        dz = r + (s - q)
    dz = min(dz, hang + r)
    return Vector((cxp + dx * hz, cyp + dy * hz, ztop - dz)), dz


def drape(name, m, x0, x1, y0, y1, ztop, hang, ext=(1, 1, 1, 0), c=None, n=(28, 34), r=0.045,
          wav=0.010, seed=1, puff=0.018, thick=0.025, solid=True):
    """Завивка/одеяло: горна повърхност над x0..x1 × y0..y1, пада с „hang“ по страните ext=(−X, +X, −Y, +Y)."""
    rnd = random.Random(seed)
    ex0 = x0 - (hang + r) * ext[0]
    ex1 = x1 + (hang + r) * ext[1]
    ey0 = y0 - (hang + r) * ext[2]
    ey1 = y1 + (hang + r) * ext[3]
    nx, ny = n
    bm = bmesh.new()
    ph1, ph2 = rnd.uniform(0, 6), rnd.uniform(0, 6)
    vv = []
    W = max(x1 - x0, 1e-3); L = max(y1 - y0, 1e-3)
    for j in range(ny + 1):
        row = []
        for i in range(nx + 1):
            gx = ex0 + (ex1 - ex0) * i / nx
            gy = ey0 + (ey1 - ey0) * j / ny
            p, dz = _drape_point(gx, gy, x0, x1, y0, y1, ztop, r, hang)
            # пухкавост на горната част
            u = (min(max(gx, x0), x1) - x0) / W * 2 - 1
            v = (min(max(gy, y0), y1) - y0) / L * 2 - 1
            p.z += puff * max(0.0, (1 - abs(u) ** 4)) * max(0.0, (1 - abs(v) ** 6))
            # гънки: отгоре слаби, по висящата част – вертикални
            p.z += wav * 0.4 * math.sin(gx * 9.0 + ph1) * math.sin(gy * 7.0 + ph2)
            if dz > r:
                k = min(1.0, (dz - r) / 0.12)
                along = gy if abs(p.x - x0) < abs(p.y - y0) or abs(p.x - x1) < abs(p.y - y0) else gx
                a = wav * 1.8 * k * math.sin(along * 23.0 + ph1 + 0.7 * math.sin(along * 7.0))
                cxp = min(max(gx, x0), x1); cyp = min(max(gy, y0), y1)
                dv = Vector((gx - cxp, gy - cyp, 0))
                if dv.length > 1e-6:
                    p += dv.normalized() * a
            row.append(bm.verts.new(p))
        vv.append(row)
    for j in range(ny):
        for i in range(nx):
            bm.faces.new([vv[j][i], vv[j][i + 1], vv[j + 1][i + 1], vv[j + 1][i]])
    ob = _obj(name, bm, [m], c, smooth=True)
    if solid:
        md = ob.modifiers.new("Sol", "SOLIDIFY")
        md.thickness = thick
        md.offset = -1.0
    subsurf(ob, 1)
    return ob


def curtain(name, axis, wpos, a0, a1, z0, z1, m="APT3_sheer", c=None, lam=0.11, amp=0.032, seed=0,
            flare=0.25, sway=0.0):
    """Перде по стена: axis 'x' → платът е по X при y = wpos (гънките по Y); 'y' → по Y при x = wpos."""
    rnd = random.Random(seed)
    nu = max(8, int((a1 - a0) / 0.010))
    nz = 26
    bm = bmesh.new()
    phs = [rnd.uniform(0, 2 * math.pi) for _ in range(4)]
    rows = []
    for j in range(nz + 1):
        tz = j / nz                                    # 0 долу, 1 горе
        z = z0 + (z1 - z0) * tz
        row = []
        for i in range(nu + 1):
            ta = i / nu
            a = a0 + (a1 - a0) * ta
            k = 1.0 + flare * (1 - tz) ** 2
            d = amp * k * math.sin(2 * math.pi * (a - a0) / lam + phs[0] + 0.6 * math.sin(a * 13 + phs[1]) * (1 - tz))
            d += amp * 0.25 * math.sin(2 * math.pi * (a - a0) / (lam * 0.47) + phs[2])
            d += sway * (1 - tz) ** 2 * math.sin(phs[3])
            aa = a + sway * 0.5 * (1 - tz) ** 2
            if axis == "x":
                row.append(bm.verts.new((aa, wpos + d, z)))
            else:
                row.append(bm.verts.new((wpos + d, aa, z)))
        rows.append(row)
    for j in range(nz):
        for i in range(nu):
            bm.faces.new([rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]])
    ob = _obj(name, bm, [m], c, smooth=True)
    return ob


def curtain_track(name, axis, wpos, a0, a1, c=None):
    if axis == "x":
        return box(name, a0, a1, wpos - 0.014, wpos + 0.014, ZC - 0.022, ZC, "APT3_alu", c, bev=0.002, seg=1)
    return box(name, wpos - 0.014, wpos + 0.014, a0, a1, ZC - 0.022, ZC, "APT3_alu", c, bev=0.002, seg=1)


# ============================================================================= осветление
def flush_light(name, x, y, lit=True, energy=14.0, d=0.32, temp=4300, c="APT3_LIGHTS"):
    """Плоска кръгла плафониера с месингов ръб (IMG_9523): месингов пръстен + опален дифузер + светлина."""
    r = d / 2
    ring = lathe(name + "_ring", [(r - 0.004, ZC - 0.036), (r, ZC - 0.034), (r, ZC - 0.004), (r - 0.012, ZC)],
                 "brass", c, seg=48, cap_bot=False, cap_top=False, loc=(x, y, 0))
    dif = lathe(name + "_diffuser", [(0.0, ZC - 0.040), (r * 0.6, ZC - 0.0385), (r - 0.010, ZC - 0.034),
                                      (r - 0.010, ZC - 0.010)],
                "APT3_flush_lit" if lit else "APT3_flush_off", c, seg=48, cap_bot=False, loc=(x, y, 0))
    lt = None
    if lit:
        lt = LT(name, "AREA", (x, y, ZC - 0.045), (0, 0, 0), energy, temp=temp, size=d - 0.04, c=c)
        lt.data.shape = "DISK"
    return ring, dif, lt


def pendant_drum(name, x, y, zb, c="APT3_LIGHTS", d=0.50, h=0.24, energy=38.0):
    """Ленен барабан Ø0.50 на месингов прът (IMG_8960)."""
    r = d / 2
    objs = []
    objs.append(lathe(name + "_canopy", [(0.065, ZC - 0.028), (0.065, ZC)], "brass", c, seg=32, cap_bot=True,
                      cap_top=False, loc=(x, y, 0)))
    objs.append(cyl(name + "_rod", x, y, zb + h - 0.01, ZC - 0.028, 0.0065, "brass", c, seg=12))
    # абажур с дебелина 3 мм (отворен отгоре и отдолу)
    objs.append(lathe(name + "_shade", [(r, zb), (r, zb + h), (r - 0.003, zb + h), (r - 0.003, zb), (r, zb)],
                      "APT3_shade_lit", c, seg=64, cap_bot=False, cap_top=False, loc=(x, y, 0)))
    # месингови обръчи и кръст горе
    objs.append(lathe(name + "_rim_t", [(r - 0.004, zb + h - 0.006), (r + 0.001, zb + h - 0.006),
                                        (r + 0.001, zb + h + 0.002), (r - 0.004, zb + h + 0.002)],
                      "brass", c, seg=64, cap_bot=False, loc=(x, y, 0)))
    bm = bmesh.new()
    for a in (0, 90):
        ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
        _bm_tube(bm, [(x - ca * (r - 0.004), y - sa * (r - 0.004), zb + h - 0.004),
                      (x + ca * (r - 0.004), y + sa * (r - 0.004), zb + h - 0.004)], 0.003, 8)
    _bm_lathe(bm, [(0.022, zb + h - 0.06), (0.022, zb + h - 0.004)], 16, 0, True, True, x, y)
    objs.append(_obj(name + "_spider", bm, ["brass"], c, smooth=True))
    # дифузер отдолу (бял акрил), леко светещ
    objs.append(lathe(name + "_diff", [(0.0, zb + 0.02), (r - 0.004, zb + 0.02)], "APT3_opal_lit", c, seg=64,
                      cap_bot=False, loc=(x, y, 0)))
    lt = LT(name, "POINT", (x, y, zb + h * 0.55), (0, 0, 0), energy, temp=2800, size=0.06, c=c)
    return objs, lt


def table_lamp(name, x, y, z, c, style="drum", lit=True, energy=6.0, s=1.0):
    """Нощна лампа: керамична основа + ленен абажур (drum) или опална „гъба“ (mushroom)."""
    objs = []
    if style == "drum":
        prof = [(0.0, 0), (0.06, 0), (0.075, 0.03), (0.085, 0.12), (0.07, 0.22), (0.03, 0.27), (0.012, 0.29),
                (0.0, 0.29)]
        objs.append(lathe(name + "_base", [(r * s, z + zz * s) for (r, zz) in prof], "APT3_ceramic_sand", c, seg=36,
                          cap_bot=False, loc=(x, y, 0)))
        objs.append(cyl(name + "_stem", x, y, z + 0.28 * s, z + 0.36 * s, 0.006, "brass", c, seg=10))
        rb, rt, h0, h1 = 0.155 * s, 0.135 * s, z + 0.27 * s, z + 0.48 * s
        objs.append(lathe(name + "_shade", [(rb, h0), (rt, h1), (rt - 0.003, h1), (rb - 0.003, h0), (rb, h0)],
                          "APT3_shade_lit" if lit else "APT3_shade", c, seg=48, cap_bot=False, loc=(x, y, 0)))
        lz = z + 0.36 * s
    else:
        prof = [(0.0, 0), (0.065, 0), (0.07, 0.012), (0.03, 0.03), (0.022, 0.20), (0.0, 0.20)]
        objs.append(lathe(name + "_base", [(r * s, z + zz * s) for (r, zz) in prof], "APT3_ceramic", c, seg=36,
                          cap_bot=False, loc=(x, y, 0)))
        dome = [(0.0, 0.33), (0.05, 0.325), (0.095, 0.30), (0.12, 0.26), (0.128, 0.22), (0.115, 0.205),
                (0.02, 0.20)]
        objs.append(lathe(name + "_dome", [(r * s, z + zz * s) for (r, zz) in dome],
                          "APT3_opal_lit" if lit else "APT3_ceramic", c, seg=48, cap_bot=False, loc=(x, y, 0)))
        lz = z + 0.17 * s
    lt = None
    if lit:
        lt = LT(name, "POINT", (x, y, lz), (0, 0, 0), energy, temp=2700, size=0.025, c=c)
    return objs, lt


# ============================================================================= дребен декор
def book_stack(name, x, y, z, books, rz=0.0, c=None):
    """books = [(ширина, дълбочина, дебелина, материал на корицата)] отдолу нагоре."""
    bm = bmesh.new()
    mats = ["APT3_paper"]
    zz = z
    rnd = random.Random(hash(name) & 0xffff)
    for (w, d, t, mcov) in books:
        if mcov not in mats:
            mats.append(mcov)
        mi = mats.index(mcov)
        off = rnd.uniform(-0.012, 0.012)
        x0, x1 = -w / 2 + off, w / 2 + off
        y0, y1 = -d / 2, d / 2
        ct = 0.0025
        _bm_box(bm, x0, x1, y0, y1, zz, zz + ct, mi)                  # долна корица
        _bm_box(bm, x0, x1, y0, y1, zz + t - ct, zz + t, mi)          # горна корица
        _bm_box(bm, x0, x0 + 0.004, y0, y1, zz + ct, zz + t - ct, mi)  # гръб
        _bm_box(bm, x0 + 0.004, x1 - 0.003, y0 + 0.003, y1 - 0.003, zz + ct, zz + t - ct, 0)
        zz += t
    ob = _obj(name, bm, mats, c)
    bevel(ob, 0.0012, 1)
    ob.location = (x, y, 0)
    ob.rotation_euler = (0, 0, math.radians(rz))
    # обектът е в локални координати около (0,0) → преместваме
    return ob


def candle(name, x, y, z, c=None, h=0.085, r=0.038, lit=True):
    objs = []
    objs.append(lathe(name + "_glass", [(r * 0.85, z), (r, z + 0.004), (r, z + h), (r - 0.003, z + h), (r - 0.003, z + 0.006),
                                        (0.0, z + 0.006)], "APT3_glass_amber", c, seg=32, cap_bot=True, loc=(x, y, 0)))
    objs.append(cyl(name + "_wax", x, y, z + 0.006, z + h * 0.72, r - 0.006, "APT3_wax", c, seg=28))
    objs.append(cyl(name + "_wick", x, y, z + h * 0.72, z + h * 0.72 + 0.008, 0.0012, "plastic_black", c, seg=6))
    if lit:
        fl = lathe(name + "_flame", [(0.0, z + h * 0.72 + 0.006), (0.0035, z + h * 0.72 + 0.011), (0.0025, z + h * 0.72 + 0.02),
                                     (0.0, z + h * 0.72 + 0.03)], "APT3_flame", c, seg=10, loc=(x, y, 0))
        objs.append(fl)
    return objs


def tray(name, x, y, z, rad=0.17, c=None):
    return lathe(name, [(0.0, z), (rad - 0.01, z), (rad, z + 0.005), (rad + 0.006, z + 0.03), (rad, z + 0.03),
                        (rad - 0.006, z + 0.008), (0.0, z + 0.008)], "APT3_tray", c, seg=48, loc=(x, y, 0))


def olive_branches(name, x, y, z, h=0.50, n=7, seed=3, c=None, spread=0.35, leaf=(0.055, 0.011), m="APT3_leaf_olive"):
    """Маслинови/евкалиптови клонки във ваза (тънки стъбла + удължени листа)."""
    rnd = random.Random(seed)
    bm = bmesh.new()
    for b in range(n):
        az = rnd.uniform(0, 2 * math.pi)
        tilt = rnd.uniform(0.15, spread)
        L = h * rnd.uniform(0.75, 1.08)
        d = Vector((math.sin(tilt) * math.cos(az), math.sin(tilt) * math.sin(az), math.cos(tilt)))
        out = Vector((math.cos(az), math.sin(az), 0))
        base = Vector((x + rnd.uniform(-0.01, 0.01), y + rnd.uniform(-0.01, 0.01), z))
        pts = []
        for k in range(9):
            t = k / 8
            pts.append(base + d * L * t + out * (t * t) * L * 0.18 - Vector((0, 0, 1)) * (t ** 3) * L * 0.10)
        _bm_tube(bm, [tuple(p) for p in pts], 0.0022, 6, 0, False, [0.0028 - 0.0016 * (k / 8) for k in range(9)])
        # листа
        nl = int(L / 0.028)
        for k in range(nl):
            t = 0.30 + 0.70 * k / max(1, nl - 1)
            seg_i = min(7, int(t * 8))
            p = pts[seg_i].lerp(pts[seg_i + 1], t * 8 - seg_i)
            tg = (pts[seg_i + 1] - pts[seg_i]).normalized()
            for sgn in (-1, 1):
                rv = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.3, 0.3)))
                side = tg.cross(rv)
                if side.length < 1e-4:
                    continue
                side.normalize()
                ld = (tg * 0.55 + side * sgn * 0.85 + Vector((0, 0, -0.15))).normalized()
                ll = leaf[0] * rnd.uniform(0.75, 1.15)
                lw = leaf[1] * rnd.uniform(0.8, 1.2)
                wd = ld.cross(Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 1))).normalized() * lw * 0.5
                p0 = p
                p1 = p + ld * ll * 0.45 + wd
                p2 = p + ld * ll
                p3 = p + ld * ll * 0.45 - wd
                f = bm.faces.new([bm.verts.new(p0), bm.verts.new(p1), bm.verts.new(p2), bm.verts.new(p3)])
                f.material_index = 1
    ob = _obj(name, bm, ["APT3_stem", m], c, smooth=True, uv=False)
    return ob


def vase_with_branches(name, x, y, z, c=None, vase="ceramic_vase_04", s=0.75, h=0.48, n=7, seed=1):
    v = ph(vase, (x, y, z), rz=random.Random(seed).uniform(0, 360), s=s, c=c, name=name + "_vase")
    top = z + {"ceramic_vase_01": 0.40, "ceramic_vase_02": 0.31, "ceramic_vase_04": 0.34}.get(vase, 0.3) * s
    br = olive_branches(name + "_branches", x, y, top - 0.05, h=h, n=n, seed=seed, c=c)
    return v, br


def fruit_bowl(name, x, y, z, c=None, r=0.12, n=5, seed=2):
    objs = [lathe(name + "_bowl", [(0.0, z), (r * 0.45, z), (r * 0.55, z + 0.012), (r * 0.9, z + 0.045), (r, z + 0.07),
                                   (r - 0.005, z + 0.07), (r * 0.86, z + 0.045), (r * 0.5, z + 0.016), (0.0, z + 0.016)],
                  "APT3_ceramic", c, seg=48, loc=(x, y, 0))]
    rnd = random.Random(seed)
    bm = bmesh.new()
    pos = [(0, 0, 0.045)] + [(0.05 * math.cos(a), 0.05 * math.sin(a), 0.035) for a in
                             [rnd.uniform(0, 6.28) + k * 6.28 / (n - 1) for k in range(n - 1)]]
    for (px, py, pz) in pos[:n]:
        bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=0.034,
                                  matrix=Matrix.Translation((x + px, y + py, z + pz + 0.0)) @
                                  Matrix.Rotation(rnd.uniform(0, 3), 4, "X") @ Matrix.Scale(1.18, 4, (0, 0, 1)))
    objs.append(_obj(name + "_lemons", bm, ["APT3_lemon"], c, smooth=True))
    return objs


def dispenser(name, x, y, z, c=None, h=0.17, r=0.033, m="APT3_bottle"):
    objs = [lathe(name + "_body", [(0.0, z), (r, z), (r, z + h * 0.82), (r * 0.55, z + h * 0.92), (r * 0.4, z + h * 0.95),
                                   (0.0, z + h * 0.95)], m, c, seg=32, loc=(x, y, 0))]
    bm = bmesh.new()
    _bm_lathe(bm, [(0.012, z + h * 0.95), (0.012, z + h * 1.02), (0.009, z + h * 1.05), (0.009, z + h * 1.12)], 16, 0, False, True, x, y)
    _bm_tube(bm, [(x, y, z + h * 1.10), (x, y - 0.035, z + h * 1.10), (x, y - 0.045, z + h * 1.07)], 0.004, 8)
    objs.append(_obj(name + "_pump", bm, ["chrome"], c, smooth=True))
    return objs


# ============================================================================= КУХНЯ (IMG_8964/8965)
K_XF = 0.95          # лицето на вратите по западната стена
K_YF = 5.70          # лицето на вратите по задната стена
K_COL = (2.00, 2.60) # висока колона (хладилник/шкафове) до тавана
K_RC = (0.65, KIT_YS + 0.30)   # център на заобления край
FT = 0.018           # дебелина на вратите
GAP = 0.0015         # половин фуга между вратите


def _arc_ring_bm(bm, cx, cy, r0, r1, a0, a1, z0, z1, n=16, mi=0):
    """Извита врата/панел: пръстен между радиуси r0..r1, ъгли a0..a1 (градуси), z0..z1."""
    poly = [(cx + r1 * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + r1 * math.sin(math.radians(a0 + (a1 - a0) * i / n)))
            for i in range(n + 1)]
    poly += [(cx + r0 * math.cos(math.radians(a1 - (a1 - a0) * i / n)), cy + r0 * math.sin(math.radians(a1 - (a1 - a0) * i / n)))
             for i in range(n + 1)]
    return _bm_prism(bm, poly, z0, z1, mi)


def _west_leg_poly(front_x, end_y, rad):
    """План на западното рамо със заоблен ъгъл около K_RC (обратно на часовника)."""
    cx, cy = K_RC
    pts = [(0.36, end_y), (cx, end_y)]
    for i in range(1, 12):
        a = math.radians(270 + 90 * i / 12)
        pts.append((cx + rad * math.cos(a), cy + rad * math.sin(a)))
    pts += [(front_x, cy), (front_x, 6.29), (0.36, 6.29)]
    return pts


def build_kitchen():
    c = "APT3_KITCHEN"
    zp = F + 0.10            # горе на цокъла
    zft = F + 0.838          # горе на вратите (отдолу е „гола“ каналът)
    zct = F + 0.87           # долу на плота
    zT = F + 0.90            # горе на плота
    zub = F + 1.45           # долу на горните шкафове
    rad = K_XF - K_RC[0]     # 0.30
    objs = []
    # --- корпуси (бял лак, видими само в краищата)
    bm = bmesh.new()
    _bm_prism(bm, _west_leg_poly(K_XF - FT, KIT_YS + FT, rad - FT), zp, zct)   # зад страничния панел (без съвпадащи стени)
    _bm_box(bm, K_XF - FT, K_COL[0], K_YF + FT, 6.29, zp, zct)
    _bm_box(bm, K_COL[0], K_COL[1] - 0.018, K_YF + FT, 6.30, zp, ZC - 0.004)
    _bm_box(bm, K_COL[1] - 0.018, K_COL[1], K_YF, 6.30, F, ZC - 0.004)          # страничен панел до пода
    ob = _obj(P + "kit_carcass", bm, ["lacquer_white"], c)
    bevel(ob, 0.0015, 1)
    C.tag(ob, proxy=True, kind="furn")
    objs.append(ob)
    # --- цокъл (алуминий, вдлъбнат 5 см)
    bm = bmesh.new()
    pl = _west_leg_poly(K_XF - 0.05, KIT_YS + 0.05, rad - 0.05)
    pl = pl[:-2] + [(K_XF - 0.05, K_YF + 0.05), (K_COL[1] - 0.018, K_YF + 0.05), (K_COL[1] - 0.018, 6.29), (0.36, 6.29)]
    _bm_prism(bm, pl, F, zp)
    objs.append(_obj(P + "kit_plinth", bm, ["APT3_alu"], c))
    # --- „гола“ канал под плота (тъмен алуминий, вдлъбнат)
    bm = bmesh.new()
    _arc_ring_bm(bm, K_RC[0], K_RC[1], rad - 0.04, rad - 0.035, 270, 360, zft, zct, 12)
    _bm_box(bm, K_XF - 0.04, K_XF - 0.035, K_RC[1], K_YF + 0.04, zft, zct)
    _bm_box(bm, K_XF - 0.04, K_COL[0], K_YF + 0.035, K_YF + 0.04, zft, zct)
    objs.append(_obj(P + "kit_gola", bm, ["APT3_alu"], c))
    # --- врати (бял лак без дръжки)
    fr = []
    bm = bmesh.new()
    _arc_ring_bm(bm, K_RC[0], K_RC[1], rad - FT, rad, 270.6, 359.4, zp + 0.003, zft, 14)   # извитата врата
    _bm_box(bm, 0.36, K_RC[0] - 0.001, KIT_YS, KIT_YS + FT, zp + 0.003, zft)           # страничен панел
    # западно рамо: чекмедже под фурната, панел над нея, пълнеж до ъгъла
    yo0, yo1 = K_RC[1] + 0.005, K_RC[1] + 0.595
    _bm_box(bm, K_XF - FT, K_XF, yo0 + GAP, yo1 - GAP, zp + 0.003, F + 0.192)
    _bm_box(bm, K_XF - FT, K_XF, yo0 + GAP, yo1 - GAP, F + 0.797, zft)
    _bm_box(bm, K_XF - FT, K_XF, yo1 + GAP, K_YF - 0.0, zp + 0.003, zft)
    # задно рамо: пълнеж, врата под мивката, 3 чекмеджета
    xs = [K_XF, 1.05, 1.65, K_COL[0]]
    _bm_box(bm, xs[0] + GAP, xs[1] - GAP, K_YF, K_YF + FT, zp + 0.003, zft)
    _bm_box(bm, xs[1] + GAP, xs[2] - GAP, K_YF, K_YF + FT, zp + 0.003, zft)
    zz = [zp + 0.003, F + 0.36, F + 0.60, zft]
    for i in range(3):
        _bm_box(bm, xs[2] + GAP, xs[3] - GAP, K_YF, K_YF + FT, zz[i] + (GAP if i else 0), zz[i + 1] - GAP)
    # колона: голяма врата + горна
    _bm_box(bm, K_COL[0] + GAP, K_COL[1] - 0.018 - GAP, K_YF, K_YF + FT, zp + 0.003, F + 2.10 - GAP)
    _bm_box(bm, K_COL[0] + GAP, K_COL[1] - 0.018 - GAP, K_YF, K_YF + FT, F + 2.10 + GAP, ZC - 0.004)
    # горни шкафове (до тавана) – 3 врати
    ux = [0.35, 0.90, 1.45, K_COL[0]]
    for i in range(3):
        _bm_box(bm, ux[i] + (GAP if i else 0.002), ux[i + 1] - GAP, 5.95, 5.95 + FT, zub, ZC - 0.004)
    ob = _obj(P + "kit_fronts", bm, ["lacquer_white"], c)
    bevel(ob, 0.0018, 2)
    objs.append(ob)
    # горни шкафове – корпус и дъно с LED профил
    ob = box(P + "kit_upper_carcass", 0.35, K_COL[0], 5.95 + FT, 6.30, zub, ZC - 0.004, "lacquer_white", c, bev=0.001, seg=1)
    C.tag(ob, proxy=True, kind="furn")
    box(P + "kit_led_profile", 0.37, K_COL[0] - 0.02, 5.985, 6.005, zub - 0.006, zub, "APT3_alu", c)
    box(P + "kit_led_strip", 0.375, K_COL[0] - 0.025, 5.988, 6.002, zub - 0.0065, zub - 0.0058, "APT3_led", c)
    lt = LT(P + "kit_led", "AREA", ((0.37 + K_COL[0]) / 2, 5.995, zub - 0.008), (0, 0, 0), 9.0, temp=3000,
                 size=K_COL[0] - 0.42, size_y=0.02, c="APT3_LIGHTS")
    # --- плот (бежов камък) със заоблен край и отвор за мивката
    poly = [(0.35, KIT_YS - 0.02), (K_RC[0], KIT_YS - 0.02)]
    for i in range(1, 14):
        a = math.radians(270 + 90 * i / 14)
        poly.append((K_RC[0] + (rad + 0.02) * math.cos(a), K_RC[1] + (rad + 0.02) * math.sin(a)))
    poly += [(K_XF + 0.02, K_RC[1]), (K_XF + 0.02, K_YF - 0.02), (K_COL[0], K_YF - 0.02), (K_COL[0], 6.30), (0.35, 6.30)]
    top = prism(P + "kit_worktop", poly, zct, zT, "APT3_stone", c)
    cut = C.box(P + "kit_cut", 1.10, 1.60, 5.77, 6.17, zct - 0.05, zT + 0.05, None, _coll(c))
    md = top.modifiers.new("cut", "BOOLEAN"); md.operation = "DIFFERENCE"; md.solver = "EXACT"; md.object = cut
    bpy.context.view_layer.update()
    C.apply_mods(top)
    bpy.data.objects.remove(cut, do_unlink=True)
    C.uv_box(top)
    bevel(top, 0.0025, 2, angle=50)
    C.tag(top, proxy=True, kind="furn")
    # --- гръб (същият камък) между плота и горните шкафове, и по западната стена
    boxes(P + "kit_backsplash", [(0.35, K_COL[0], 6.288, 6.30, zT, zub), (0.35, 0.362, KIT_YS, 6.288, zT, zub)],
          ["APT3_stone"], c, bev=0.001, seg=1)
    # --- мивка (иноксова, под плота) и смесител
    bm = bmesh.new()
    x0, x1, y0, y1, zb = 1.10, 1.60, 5.77, 6.17, zct - 0.19
    fs = _bm_box(bm, x0, x1, y0, y1, zb, zct)
    for f in fs:
        if f.normal.z > 0.5 if False else False:
            pass
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z > zct - 1e-4], context="FACES")
    bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    _bm_lathe(bm, [(0.0, zb + 0.001), (0.035, zb + 0.001)], 24, 0, False, False, (x0 + x1) / 2, y1 - 0.12)
    sk = _obj(P + "kit_sink", bm, ["APT3_sink_steel"], c)
    bevel(sk, 0.02, 3, angle=50)
    bm = bmesh.new()
    tx, ty = 1.35, 6.215
    _bm_lathe(bm, [(0.0, zT), (0.026, zT), (0.026, zT + 0.04), (0.016, zT + 0.05), (0.0, zT + 0.05)], 24, 0, False, False, tx, ty)
    pts = [(tx, ty, zT + 0.04), (tx, ty, zT + 0.26)] + arc_pts(tx, ty - 0.095, zT + 0.26, 0.095, 0, 180, 14, "yz")[1:]
    pts += [(tx, ty - 0.19, zT + 0.20)]
    _bm_tube(bm, pts, 0.0125, 14)
    _bm_tube(bm, [(tx + 0.02, ty + 0.0, zT + 0.12), (tx + 0.06, ty + 0.01, zT + 0.15)], 0.0055, 10)
    _bm_lathe(bm, [(0.0, zT + 0.105), (0.018, zT + 0.105), (0.018, zT + 0.135), (0.0, zT + 0.135)], 16, 0, False, False, tx + 0.018, ty)
    objs.append(_obj(P + "kit_tap", bm, ["steel_brushed"], c, smooth=True))
    # --- индукционен плот (черно стъкло) с маркировка на зоните
    hx0, hx1, hy0, hy1 = 0.385, 0.905, K_RC[1] + 0.01, K_RC[1] + 0.59
    hob = box(P + "kit_hob", hx0, hx1, hy0, hy1, zT, zT + 0.005, "tv_screen", c, bev=0.0018, seg=2)
    bm = bmesh.new()
    for (cx, cy, rr) in [(0.53, hy0 + 0.15, 0.095), (0.53, hy1 - 0.15, 0.08), (0.77, hy0 + 0.15, 0.075), (0.76, hy1 - 0.16, 0.10)]:
        _bm_lathe(bm, [(rr - 0.003, zT + 0.0052), (rr, zT + 0.0052)], 40, 0, False, False, cx, cy)
    _bm_box(bm, 0.86, 0.89, (hy0 + hy1) / 2 - 0.10, (hy0 + hy1) / 2 + 0.10, zT + 0.005, zT + 0.0053)
    objs.append(_obj(P + "kit_hob_marks", bm, ["APT3_hob_mark"], c, uv=False))
    # --- фурна (инокс + черно стъкло, под плота)
    yo0, yo1 = K_RC[1] + 0.008, K_RC[1] + 0.592
    zo0, zo1 = F + 0.198, F + 0.792
    bm = bmesh.new()
    _bm_box(bm, K_XF - 0.004, K_XF + 0.006, yo0, yo1, zo0, zo1, 0)                     # рамка (инокс)
    _bm_box(bm, K_XF + 0.006, K_XF + 0.012, yo0 + 0.012, yo1 - 0.012, zo0 + 0.012, zo1 - 0.085, 1)   # стъкло на вратата
    _bm_box(bm, K_XF + 0.006, K_XF + 0.010, yo0 + 0.012, yo1 - 0.012, zo1 - 0.075, zo1 - 0.012, 1)   # панел
    _bm_box(bm, K_XF + 0.010, K_XF + 0.0105, (yo0 + yo1) / 2 - 0.035, (yo0 + yo1) / 2 + 0.035, zo1 - 0.055, zo1 - 0.030, 2)
    ov = _obj(P + "kit_oven", bm, ["steel_brushed", "APT3_glass_dark", "APT3_display"], c)
    bevel(ov, 0.0015, 1)
    bm = bmesh.new()
    hz = zo1 - 0.115
    _bm_tube(bm, [(K_XF + 0.040, yo0 + 0.06, hz), (K_XF + 0.040, yo1 - 0.06, hz)], 0.008, 14)
    for yy in (yo0 + 0.07, yo1 - 0.07):
        _bm_tube(bm, [(K_XF + 0.012, yy, hz), (K_XF + 0.040, yy, hz)], 0.0055, 10)
    for yy in (yo0 + 0.08, yo1 - 0.08):
        _bm_tube(bm, [(K_XF + 0.010, yy, zo1 - 0.043), (K_XF + 0.032, yy, zo1 - 0.043)], 0.016, 20)
    objs.append(_obj(P + "kit_oven_handles", bm, ["steel_brushed"], c, smooth=True))
    # --- декор: ваза с клонки на заобления край, купа с лимони, дъски, растение, дозатори
    vase_with_branches(P + "kit_olive", 0.60, KIT_YS + 0.17, zT, c, vase="ceramic_vase_04", s=0.70, h=0.50, n=8, seed=4)
    fruit_bowl(P + "kit_bowl", 1.83, 5.93, zT, c)
    b1 = ph("wooden_cutting_board", (0.42, 5.98, zT + 0.002), 0, 1.0, c, name=P + "kit_board1")
    if b1:
        b1.rotation_euler = (math.radians(0), math.radians(-78), math.radians(90))
        b1.location = (0.385, 5.98, zT + 0.225)
    b2 = ph("wooden_cutting_board", (0.42, 6.10, zT), 0, 0.82, c, name=P + "kit_board2")
    if b2:
        b2.rotation_euler = (0, math.radians(-80), math.radians(90))
        b2.location = (0.405, 6.12, zT + 0.185)
    ph("potted_plant_02", (0.78, 6.13, zT), 40, 0.42, c, name=P + "kit_plant")
    dispenser(P + "kit_soap1", 1.76, 6.22, zT, c, h=0.17)
    dispenser(P + "kit_soap2", 1.86, 6.235, zT, c, h=0.15, m="APT3_ceramic_sand")
    return objs


# ============================================================================= ДНЕВНА (IMG_8960/8962/8968)
SOFA_L = (0.40, 1.30, 0.55, 2.95)   # дългата част по западната стена (X0, X1, Y0, Y1)
SOFA_R = (0.40, 2.03, 0.55, 1.45)   # връщането пред прозореца
TABLE = (1.34, 4.10)                # трапезна маса (център)


def _cushion_bm(bm, x0, x1, y0, y1, z0, z1, lean=(0.0, 0.0), mi=0):
    """Кутия, чийто горен край е изместен с lean (облегалки, наклонени назад)."""
    vs = [bm.verts.new(v) for v in [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
                                     (x0 + lean[0], y0 + lean[1], z1), (x1 + lean[0], y0 + lean[1], z1),
                                     (x1 + lean[0], y1 + lean[1], z1), (x0 + lean[0], y1 + lean[1], z1)]]
    for f in [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]:
        fc = bm.faces.new([vs[i] for i in f]); fc.material_index = mi


def soft(name, specs, m, c, r=0.04, seg=4, sub=True):
    """Тапицирани части: кутии с меко заобляне (Bevel + Subsurf)."""
    bm = bmesh.new()
    for s in specs:
        _cushion_bm(bm, *s)
    ob = _obj(name, bm, [m], c)
    bevel(ob, r, seg, angle=30)
    if sub:
        subsurf(ob, 1)
    return ob


def build_sofa():
    c = "APT3_LIVING"
    m = "APT3_sofa"
    lx0, lx1, ly0, ly1 = SOFA_L
    rx0, rx1, ry0, ry1 = SOFA_R
    zb0, zb1 = F + 0.07, F + 0.27
    # основа (Г)
    poly = [(lx0, ly0), (rx1, ry0), (rx1, ry1), (lx1, ry1), (lx1, ly1), (lx0, ly1)]
    base = prism(P + "sofa_base", poly, zb0, zb1, m, c)
    bevel(base, 0.035, 4, angle=30)
    C.tag(base, proxy=True, kind="furn")
    # крачета (тъмни, почти скрити)
    feet = []
    for (fx, fy) in [(lx0 + 0.06, ly0 + 0.06), (rx1 - 0.06, ry0 + 0.06), (rx1 - 0.06, ry1 - 0.06), (lx1 - 0.06, ly1 - 0.06),
                     (lx0 + 0.06, ly1 - 0.06), (lx1 - 0.06, ry1 + 0.05)]:
        feet.append((fx - 0.02, fx + 0.02, fy - 0.02, fy + 0.02, F, zb0 + 0.01))
    boxes(P + "sofa_feet", feet, ["plastic_black"], c)
    # облегалка (рамка) – Г по стените
    bk = 0.20
    soft(P + "sofa_back", [(lx0, lx0 + bk, ly0, ly1, zb1 - 0.02, F + 0.66), (lx0 + bk, rx1, ry0, ry0 + bk, zb1 - 0.02, F + 0.66)],
         m, c, r=0.07, seg=4)
    # подлакътници
    soft(P + "sofa_arms", [(lx0 + bk - 0.01, lx1, ly1 - 0.21, ly1, zb0 + 0.02, F + 0.60),
                           (rx1 - 0.21, rx1, ry0 + bk - 0.01, ry1, zb0 + 0.02, F + 0.60)], m, c, r=0.075, seg=4)
    # седалки
    g = 0.006
    sx0 = lx0 + bk
    sy0 = ry0 + bk
    zs0, zs1 = zb1 - 0.01, F + 0.445
    seats = [(sx0 + g, lx1 - g, sy0 + g, ry1 - g, zs0, zs1),                       # ъгъл
             (sx0 + g, lx1 - g, ry1 + g, ry1 + (ly1 - 0.21 - ry1) / 2 - g, zs0, zs1),
             (sx0 + g, lx1 - g, ry1 + (ly1 - 0.21 - ry1) / 2 + g, ly1 - 0.21 - g, zs0, zs1),
             (lx1 + g, rx1 - 0.21 - g, sy0 + g, ry1 - g, zs0, zs1)]
    soft(P + "sofa_seats", seats, m, c, r=0.05, seg=4)
    # облегалки (възглавници), наклонени назад
    zc0, zc1 = zs1 - 0.02, F + 0.86
    backs = [(sx0 + g, sx0 + 0.21, sy0 + 0.20 + g, ry1 + 0.45 - g, zc0, zc1, (-0.06, 0.0)),
             (sx0 + g, sx0 + 0.21, ry1 + 0.45 + g, ly1 - 0.21 - g, zc0, zc1, (-0.06, 0.0)),
             (sx0 + g, sx0 + 0.60, sy0 + g, sy0 + 0.21, zc0, zc1, (0.0, -0.06)),
             (sx0 + 0.60 + g, rx1 - 0.21 - g, sy0 + g, sy0 + 0.21, zc0, zc1, (0.0, -0.06))]
    soft(P + "sofa_backcush", [b[:6] + (b[6],) for b in backs], m, c, r=0.065, seg=4)
    # декоративни възглавници
    zp = zs1 + 0.22
    pillow(P + "sofa_p1", "APT3_pillow_taupe", 0.48, 0.46, 0.16, (sx0 + 0.27, 2.40, zp), rz=-90, tilt=16, c=c)
    pillow(P + "sofa_p2", "APT3_pillow_sand", 0.46, 0.44, 0.16, (sx0 + 0.27, 1.88, zp - 0.01), rz=-94, tilt=14, c=c)
    pillow(P + "sofa_p3", "APT3_pillow_brown", 0.46, 0.44, 0.15, (0.98, sy0 + 0.30, zp), rz=-45, tilt=18, c=c)
    pillow(P + "sofa_p4", "APT3_pillow_cream", 0.45, 0.43, 0.15, (1.48, sy0 + 0.27, zp - 0.01), rz=4, tilt=16, c=c)
    pillow(P + "sofa_p5", "APT3_pillow_sand", 0.50, 0.30, 0.14, (sx0 + 0.25, 1.38, zp - 0.07), rz=-80, tilt=12, c=c)
    # одеяло, преметнато през подлакътника (IMG_8962)
    build_throw_over_arm(P + "sofa_throw", c)


def build_throw_over_arm(name, c):
    """Плетено одеяло: лежи на седалката, минава през подлакътника и пада отвън (сечение y–z, по X)."""
    lx0, lx1, ly0, ly1 = SOFA_L
    xa, xb = 0.78, 1.24
    prof = [(ly1 - 0.55, F + 0.452), (ly1 - 0.34, F + 0.455), (ly1 - 0.24, F + 0.50), (ly1 - 0.20, F + 0.585),
            (ly1 - 0.15, F + 0.612), (ly1 - 0.07, F + 0.616), (ly1 - 0.012, F + 0.59), (ly1 + 0.008, F + 0.54),
            (ly1 + 0.014, F + 0.40), (ly1 + 0.016, F + 0.22), (ly1 + 0.02, F + 0.12)]
    nx = 24
    bm = bmesh.new()
    rows = []
    rnd = random.Random(7)
    ph1 = rnd.uniform(0, 6)
    for i in range(nx + 1):
        x = xa + (xb - xa) * i / nx
        row = []
        for k, (y, z) in enumerate(prof):
            hang = max(0.0, (F + 0.54 - z)) / 0.40
            dy = 0.010 * hang * math.sin(x * 40 + ph1) + 0.004 * math.sin(x * 90)
            dz = 0.004 * math.sin(x * 30 + k)
            row.append(bm.verts.new((x + 0.012 * hang * math.sin(z * 20), y + dy, z + dz)))
        rows.append(row)
    for i in range(nx):
        for k in range(len(prof) - 1):
            bm.faces.new([rows[i][k], rows[i + 1][k], rows[i + 1][k + 1], rows[i][k + 1]])
    ob = _obj(name, bm, ["APT3_throw_knit"], c, smooth=True)
    md = ob.modifiers.new("Sol", "SOLIDIFY"); md.thickness = 0.014; md.offset = 1.0
    subsurf(ob, 1)
    # ресни
    bm = bmesh.new()
    for i in range(46):
        x = xa + 0.01 + (xb - xa - 0.02) * i / 45
        _bm_tube(bm, [(x, ly1 + 0.022, F + 0.125), (x + 0.002, ly1 + 0.024, F + 0.075)], 0.0022, 5, 0, False)
    _obj(name + "_fringe", bm, ["APT3_throw_knit"], c, smooth=True, uv=False)
    return ob


def build_living():
    c = "APT3_LIVING"
    build_sofa()
    # кръгъл килим от юта
    rug = lathe(P + "rug", [(0.0, F + 0.0005), (0.99, F + 0.0005), (1.0, F + 0.004), (1.0, F + 0.009), (0.99, F + 0.011),
                             (0.0, F + 0.011)], "APT3_rug_jute", c, seg=128, cap_bot=False, loc=(1.95, 2.02, 0), smooth=False)
    C.uv_box(rug)
    rug.data.shade_smooth() if hasattr(rug.data, "shade_smooth") else None
    # масичка от дъб (масивен блок, IMG_8962)
    ct = (1.62, 2.17, 1.70, 2.45)
    box(P + "coffee_top", ct[0], ct[1], ct[2], ct[3], F + 0.315, F + 0.36, "APT3_oak", c, bev=0.008, seg=3)
    ob = box(P + "coffee_base", ct[0] + 0.035, ct[1] - 0.035, ct[2] + 0.035, ct[3] - 0.035, F + 0.011, F + 0.315, "APT3_oak", c,
             bev=0.006, seg=2)
    C.tag(ob, proxy=True, kind="furn")
    tray(P + "coffee_tray", 1.90, 2.22, F + 0.36, 0.16, c)
    vase_with_branches(P + "coffee_olive", 1.92, 2.24, F + 0.368, c, vase="ceramic_vase_02", s=0.55, h=0.36, n=6, seed=9)
    candle(P + "coffee_candle", 1.80, 2.12, F + 0.368, c)
    book_stack(P + "coffee_books", 1.84, 1.86, F + 0.36, [(0.30, 0.23, 0.028, "APT3_book_a"), (0.26, 0.20, 0.022, "APT3_book_b")], rz=-84, c=c)
    # ТВ шкаф от дъб с вертикални летви + ТВ на стената
    tv0, tv1 = 0.85, 2.65
    zt0, zt1 = F + 0.06, F + 0.46
    rc = 0.18                                     # заоблени предни ъгли (IMG_8960)
    ob = prism(P + "tv_console", rr_poly((3.355 + 3.75) / 2, (tv0 + tv1) / 2, 0.395, tv1 - tv0, rc, 10, (1, 0, 0, 1)),
               zt0, zt1, "APT3_oak", c, bev=0.004, seg=2)
    C.tag(ob, proxy=True, kind="furn")
    box(P + "tv_console_plinth", 3.42, 3.74, tv0 + 0.10, tv1 - 0.10, F, zt0, "plastic_black", c)
    prism(P + "tv_console_top", rr_poly((3.335 + 3.75) / 2, (tv0 + tv1) / 2, 0.415, tv1 - tv0 + 0.02, rc + 0.01, 10, (1, 0, 0, 1)),
          zt1, zt1 + 0.025, "APT3_oak", c, bev=0.004, seg=2)
    sl = []
    s0, s1 = tv0 + rc, tv1 - rc
    n = int((s1 - s0) / 0.030)
    w = (s1 - s0) / n
    for i in range(n):
        y0 = s0 + i * w
        sl.append((3.338, 3.356, y0 + 0.003, y0 + w - 0.003, zt0 + 0.015, zt1 - 0.012))
    boxes(P + "tv_console_slats", sl, ["APT3_oak"], c, bev=0.0035, seg=2)
    tvz0, tvz1 = F + 0.95, F + 1.66
    tvy0, tvy1 = 1.75 - 0.615, 1.75 + 0.615
    box(P + "tv_body", 3.715, 3.745, tvy0, tvy1, tvz0, tvz1, "plastic_black", c, bev=0.003, seg=2)
    box(P + "tv_screen", 3.712, 3.716, tvy0 + 0.006, tvy1 - 0.006, tvz0 + 0.006, tvz1 - 0.006, "tv_screen", c)
    # декор на шкафа
    table_lamp(P + "tv_lamp", 3.55, 2.40, zt1 + 0.025, c, style="mushroom", lit=True, energy=4.0, s=1.0)
    book_stack(P + "tv_books", 3.56, 1.38, zt1 + 0.025, [(0.28, 0.22, 0.03, "APT3_book_a"), (0.25, 0.19, 0.025, "APT3_book_c"),
                                                         (0.22, 0.17, 0.02, "APT3_book_b")], rz=90, c=c)
    ph("ceramic_vase_01", (3.55, 1.39, zt1 + 0.025 + 0.075), 20, 0.42, c, name=P + "tv_vase")
    ph("potted_plant_02", (3.52, 1.02, zt1 + 0.025), 200, 0.52, c, name=P + "tv_plant")
    # голямо растение в ъгъла до балконската врата
    ph("potted_plant_01", (3.47, 0.62, F), 30, 0.86, c, name=P + "plant_corner")
    # пердета (тънки бели) на релса на тавана пред прозореца/вратата към балкона и на западния прозорец
    curtain_track(P + "curt_s_track", "x", 0.445, 0.38, 3.72, c)
    curtain(P + "curt_s_w", "x", 0.445, 0.39, 0.95, F + 0.012, ZC - 0.024, c=c, lam=0.085, amp=0.03, seed=1)
    curtain(P + "curt_s_e", "x", 0.445, 3.42, 3.715, F + 0.012, ZC - 0.024, c=c, lam=0.075, amp=0.028, seed=2)
    curtain_track(P + "curt_w_track", "y", 0.445, 3.10, 4.64, c)
    curtain(P + "curt_w_s", "y", 0.445, 3.11, 3.52, F + 0.012, ZC - 0.024, c=c, lam=0.08, amp=0.028, seed=3)
    curtain(P + "curt_w_n", "y", 0.445, 4.36, 4.63, F + 0.012, ZC - 0.024, c=c, lam=0.075, amp=0.026, seed=4)


# ----------------------------------------------------------------------------- трапезария
def chair(name, loc, rz, c, fab="APT3_chair_fabric"):
    """Тапициран стол „букле“ с дъбови крака (IMG_8960). Локално: седалката е центрирана, предът е към +Y."""
    objs = []
    bm = bmesh.new()
    zs0, zs1 = 0.43, 0.495
    # седалка
    _cushion_bm(bm, -0.225, 0.225, -0.20, 0.22, zs0, zs1)
    seat = _obj(name + "_seat", bm, [fab], c)
    bevel(seat, 0.03, 3, angle=30)
    subsurf(seat, 1)
    objs.append(seat)
    # облегалка – извита черупка (дъга в план), наклонена назад
    bm = bmesh.new()
    n = 14
    cy = 0.02
    ri, ro = 0.215, 0.265
    a0, a1 = 205, 335
    zb, zt = 0.47, 0.83
    lean = -0.07
    rings = []
    for (r, z, dy) in [(ro, zb, 0.0), (ro, zt, lean), (ri, zt, lean), (ri, zb, 0.0)]:
        rr = []
        for i in range(n + 1):
            a = math.radians(a0 + (a1 - a0) * i / n)
            # горният ръб леко се снишава към краищата
            zz = z - (0.07 * (abs(i - n / 2) / (n / 2)) ** 2 if z > 0.6 else 0.0)
            rr.append(bm.verts.new((r * math.cos(a) * 1.08, cy + r * math.sin(a) + dy, zz)))
        rings.append(rr)
    for k in range(4):
        A, B = rings[k], rings[(k + 1) % 4]
        for i in range(n):
            bm.faces.new([A[i], A[i + 1], B[i + 1], B[i]])
    for i in (0, n):
        f = bm.faces.new([rings[0][i], rings[1][i], rings[2][i], rings[3][i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    back = _obj(name + "_back", bm, [fab], c, smooth=True)
    bevel(back, 0.012, 2, angle=30)
    subsurf(back, 2)
    objs.append(back)
    # крака
    bm = bmesh.new()
    for (tx, ty, bx, by) in [(0.17, 0.15, 0.215, 0.205), (-0.17, 0.15, -0.215, 0.205),
                             (0.16, -0.14, 0.20, -0.215), (-0.16, -0.14, -0.20, -0.215)]:
        _bm_tube(bm, [(tx, ty, zs0 + 0.005), (bx, by, 0.0)], 0.015, 12, 0, True, [0.0155, 0.010])
    legs = _obj(name + "_legs", bm, ["APT3_oak"], c, smooth=True)
    objs.append(legs)
    g = group(name, objs, loc, rz, c)
    return g


def build_dining():
    c = "APT3_LIVING"
    tx, ty = TABLE
    top = prism(P + "dining_top", rr_poly(tx, ty, 0.90, 0.90, 0.02, 4), F + 0.712, F + 0.75, "APT3_oak", c)
    bevel(top, 0.006, 2, angle=50)
    C.tag(top, proxy=True, kind="furn")
    box(P + "dining_column", tx - 0.15, tx + 0.15, ty - 0.15, ty + 0.15, F + 0.02, F + 0.712, "APT3_oak", c, bev=0.004, seg=2)
    box(P + "dining_foot", tx - 0.23, tx + 0.23, ty - 0.23, ty + 0.23, F, F + 0.022, "APT3_oak", c, bev=0.004, seg=2)
    for nm, (dx, dy, rz) in {"n": (0.02, 0.575, 182), "s": (-0.015, -0.575, -3), "w": (-0.565, 0.02, -88), "e": (0.565, -0.02, 93)}.items():
        chair(P + "chair_" + nm, (tx + dx, ty + dy, F), rz, c)
    tray(P + "dining_tray", tx, ty, F + 0.75, 0.15, c)
    vase_with_branches(P + "dining_flowers", tx + 0.03, ty + 0.02, F + 0.758, c, vase="ceramic_vase_02", s=0.45, h=0.26, n=7, seed=21)
    candle(P + "dining_candle", tx - 0.075, ty - 0.06, F + 0.758, c, h=0.07, r=0.033)
    pendant_drum(P + "pendant", tx, ty, F + 1.47)
    # източната стена: нисък дъбов скрин с летви, картина над него, ваза и книги
    sb = (3.37, 3.75, 3.70, 5.10)
    zs1 = F + 0.56
    ob = box(P + "sideboard", sb[0], sb[1], sb[2], sb[3], F + 0.10, zs1, "APT3_oak", c, bev=0.004, seg=2)
    C.tag(ob, proxy=True, kind="furn")
    boxes(P + "sideboard_legs", [(sb[0] + 0.04, sb[0] + 0.07, sb[2] + 0.05, sb[2] + 0.08, F, F + 0.10),
                                 (sb[0] + 0.04, sb[0] + 0.07, sb[3] - 0.08, sb[3] - 0.05, F, F + 0.10),
                                 (sb[1] - 0.07, sb[1] - 0.04, sb[2] + 0.05, sb[2] + 0.08, F, F + 0.10),
                                 (sb[1] - 0.07, sb[1] - 0.04, sb[3] - 0.08, sb[3] - 0.05, F, F + 0.10)], ["metal_black"], c)
    sl = []
    n = int((sb[3] - sb[2] - 0.02) / 0.03)
    w = (sb[3] - sb[2] - 0.02) / n
    for i in range(n):
        y0 = sb[2] + 0.01 + i * w
        sl.append((sb[0] - 0.016, sb[0], y0 + 0.003, y0 + w - 0.003, F + 0.115, zs1 - 0.015))
    boxes(P + "sideboard_slats", sl, ["APT3_oak"], c, bev=0.0035, seg=2)
    box(P + "art_e_frame", 3.718, 3.75, 3.95, 4.85, F + 0.95, F + 2.10, "APT3_oak", c, bev=0.002, seg=1)
    box(P + "art_e", 3.713, 3.72, 3.985, 4.815, F + 0.985, F + 2.065, "APT3_art2", c)
    ph("ceramic_vase_04", (3.56, 3.95, zs1), 0, 0.9, c, name=P + "sideboard_vase")
    olive_branches(P + "sideboard_branches", 3.56, 3.95, zs1 + 0.28, h=0.45, n=6, seed=21, c=c)
    book_stack(P + "sideboard_books", 3.56, 4.70, zs1, [(0.30, 0.22, 0.035, "APT3_book_b"), (0.27, 0.20, 0.025, "APT3_book_a")], rz=90, c=c)
    candle(P + "sideboard_candle", 3.56, 4.70, zs1 + 0.06, c)


# ============================================================================= БАНЯ (IMG_9523/9524)
def _superellipse(cx, cy, a, b, n=4.0, N=40, a0=0.0):
    pts = []
    for i in range(N):
        t = 2 * math.pi * i / N + a0
        ct, st = math.cos(t), math.sin(t)
        pts.append((cx + a * math.copysign(abs(ct) ** (2 / n), ct), cy + b * math.copysign(abs(st) ** (2 / n), st)))
    return pts


def _bm_loft(bm, secs, mi=0, cap_bot=True, cap_top=True):
    rings = [[bm.verts.new((x, y, z)) for (x, y) in pts] for (pts, z) in secs]
    N = len(rings[0])
    for a, b in zip(rings[:-1], rings[1:]):
        for i in range(N):
            f = bm.faces.new([a[i], a[(i + 1) % N], b[(i + 1) % N], b[i]]); f.material_index = mi
    if cap_bot:
        f = bm.faces.new(list(reversed(rings[0]))); f.material_index = mi
    if cap_top:
        f = bm.faces.new(rings[-1]); f.material_index = mi


def _bm_vessel(bm, outer, inner, z0, z1, zin, mi=0):
    """Кухо тяло (мивка-купа, корито): външен контур z0..z1, вътрешен z1..zin (дъно)."""
    N = len(outer)
    ob0 = [bm.verts.new((x, y, z0)) for (x, y) in outer]
    ob1 = [bm.verts.new((x, y, z1)) for (x, y) in outer]
    ib1 = [bm.verts.new((x, y, z1)) for (x, y) in inner]
    ib0 = [bm.verts.new((x, y, zin)) for (x, y) in inner]
    for i in range(N):
        j = (i + 1) % N
        for (A, B) in ((ob0, ob1), (ob1, ib1), (ib1, ib0)):
            f = bm.faces.new([A[i], A[j], B[j], B[i]]); f.material_index = mi
    f = bm.faces.new(list(reversed(ob0))); f.material_index = mi
    f = bm.faces.new(ib0); f.material_index = mi
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])


def toilet(name, loc, rz, c):
    """Тоалетна „моноблок“ (IMG_9524): стената е при локално y = 0, тоалетната е към +Y; казанче, затворен капак."""
    oy = 0.12
    bm = bmesh.new()
    secs = [(_superellipse(0, oy + 0.215, 0.135, 0.205, 3.2), 0.0),
            (_superellipse(0, oy + 0.235, 0.150, 0.225, 3.2), 0.10),
            (_superellipse(0, oy + 0.255, 0.168, 0.245, 3.4), 0.25),
            (_superellipse(0, oy + 0.268, 0.178, 0.262, 3.6), 0.355),
            (_superellipse(0, oy + 0.270, 0.176, 0.262, 3.6), 0.375)]
    _bm_loft(bm, secs)
    ped = _obj(name + "_bowl", bm, ["ceramic_white"], c, smooth=True)
    subsurf(ped, 1)
    back = soft(name + "_back", [(-0.13, 0.13, 0.004, oy + 0.03, 0.0, 0.43)], "ceramic_white", c, r=0.03, seg=3, sub=False)
    cis = soft(name + "_cistern", [(-0.185, 0.185, 0.004, 0.172, 0.43, 0.80)], "ceramic_white", c, r=0.035, seg=4, sub=False)
    bm = bmesh.new()
    _bm_loft(bm, [(_superellipse(0, oy + 0.285, 0.177, 0.262, 3.4), 0.378), (_superellipse(0, oy + 0.285, 0.177, 0.262, 3.4), 0.396)])
    _bm_loft(bm, [(_superellipse(0, oy + 0.29, 0.174, 0.258, 3.4), 0.398), (_superellipse(0, oy + 0.29, 0.172, 0.256, 3.4), 0.414),
                  (_superellipse(0, oy + 0.292, 0.165, 0.248, 3.4), 0.420)])
    lid = _obj(name + "_lid", bm, ["APT3_solid_white"], c, smooth=True)
    bevel(lid, 0.004, 2, angle=35)
    bm = bmesh.new()
    _bm_lathe(bm, [(0.0, 0.80), (0.026, 0.80), (0.026, 0.806), (0.022, 0.809), (0.0, 0.809)], 32, 0, False, False, 0.0, 0.088)
    btn = _obj(name + "_button", bm, ["chrome"], c, smooth=True)
    return group(name, [ped, back, cis, lid, btn], loc, rz, c)


def build_bath():
    c = "APT3_BATH"
    tt = 0.009
    x0, x1, y0, y1 = BATH
    xw, yn, xe, ys = x0 + tt, y1 - tt, x1 - tt, y0 + tt
    # --- душ кабина 0.90 × 0.90 със скосена врата (IMG_9523)
    A, B, Cc, D, E = (xw, 7.40), (0.80, 7.40), (1.25, 7.85), (1.25, yn), (xw, yn)
    tray_poly = [A, B, Cc, D, E]
    bm = bmesh.new()
    inner = [(xw + 0.04, 7.44), (0.785, 7.44), (1.21, 7.865), (1.21, yn - 0.04), (xw + 0.04, yn - 0.04)]
    _bm_vessel(bm, tray_poly, inner, F, F + 0.035, F + 0.022)
    tr = _obj(P + "shower_tray", bm, ["ceramic_white"], c)
    bevel(tr, 0.004, 2, angle=35)
    C.tag(tr, proxy=True, kind="furn")
    cyl(P + "shower_drain", 0.70, 7.95, F + 0.022, F + 0.0235, 0.045, "chrome", c, seg=24)
    zg0, zg1 = F + 0.035, F + 1.985
    gl = []
    bm = bmesh.new()
    for (p, q) in ((A, B), (B, Cc), (Cc, D)):
        d = Vector((q[0] - p[0], q[1] - p[1], 0))
        nrm = Vector((-d.y, d.x, 0)).normalized() * 0.004
        pa, pb = Vector((p[0], p[1], 0)), Vector((q[0], q[1], 0))
        vs = [bm.verts.new(v) for v in [(pa - nrm).to_tuple(), (pb - nrm).to_tuple(), (pb + nrm).to_tuple(), (pa + nrm).to_tuple()]]
        for v in vs:
            v.co.z = zg0
        vt = [bm.verts.new((v.co.x, v.co.y, zg1)) for v in vs]
        for k in range(4):
            bm.faces.new([vs[k], vs[(k + 1) % 4], vt[(k + 1) % 4], vt[k]])
        bm.faces.new(list(reversed(vs))); bm.faces.new(vt)
    _obj(P + "shower_glass", bm, ["APT3_glass"], c)
    # хромирани профили: стойки в ъглите, стенни профили, горна релса, дръжка
    bm = bmesh.new()
    for (px, py) in (B, Cc):
        _bm_box(bm, px - 0.011, px + 0.011, py - 0.011, py + 0.011, F + 0.035, zg1 + 0.005)
    _bm_box(bm, xw, xw + 0.018, 7.39, 7.41, F + 0.035, zg1)
    _bm_box(bm, 1.24, 1.26, yn - 0.018, yn, F + 0.035, zg1)
    for (p, q) in ((A, B), (B, Cc), (Cc, D)):
        _bm_tube(bm, [(p[0], p[1], zg1 + 0.006), (q[0], q[1], zg1 + 0.006)], 0.010, 8)
    hp = Vector(B).lerp(Vector(Cc), 0.78)
    off = Vector((0.7071, -0.7071)) * 0.035
    _bm_tube(bm, [(hp.x + off.x, hp.y + off.y, F + 0.92), (hp.x + off.x, hp.y + off.y, F + 1.26)], 0.008, 12)
    for zz in (F + 0.96, F + 1.22):
        _bm_tube(bm, [(hp.x, hp.y, zz), (hp.x + off.x, hp.y + off.y, zz)], 0.005, 8)
    for zz in (F + 0.30, F + 1.70):                       # панти на вратата
        _bm_box(bm, Cc[0] - 0.03, Cc[0] - 0.01, Cc[1] - 0.03, Cc[1] - 0.01, zz, zz + 0.07)
    _obj(P + "shower_profiles", bm, ["chrome"], c, smooth=False)
    # душ колона на северната стена: смесител, тръба, рамо, глава-пита, ръчен душ с маркуч
    sx, sy = 0.80, yn - 0.05
    bm = bmesh.new()
    _bm_tube(bm, [(sx, sy, F + 1.06), (sx, sy, F + 2.07)], 0.011, 14)
    _bm_tube(bm, [(sx, sy, F + 2.07), (sx, sy - 0.02, F + 2.08), (sx, sy - 0.32, F + 2.08)], 0.009, 12)
    for zz in (F + 1.06, F + 1.95):
        _bm_tube(bm, [(sx, yn, zz), (sx, sy, zz)], 0.012, 12)
    _bm_tube(bm, [(sx - 0.16, sy, F + 1.04), (sx + 0.16, sy, F + 1.04)], 0.028, 24)
    for xx in (sx - 0.165, sx + 0.165):
        _bm_tube(bm, [(xx, sy, F + 1.04), (xx + (0.03 if xx > sx else -0.03), sy, F + 1.04)], 0.032, 24)
    _bm_lathe(bm, [(0.0, F + 2.045), (0.11, F + 2.050), (0.112, F + 2.058), (0.02, F + 2.068), (0.0, F + 2.068)], 40, 0, False, False, sx, sy - 0.30)
    # ръчен душ на държача
    _bm_tube(bm, [(sx + 0.03, sy - 0.01, F + 1.36), (sx + 0.03, sy - 0.03, F + 1.55)], 0.014, 12)
    _bm_lathe(bm, [(0.0, F + 1.55), (0.045, F + 1.552), (0.047, F + 1.575), (0.0, F + 1.58)], 24, 0, False, False, sx + 0.03, sy - 0.035)
    _bm_tube(bm, [(sx + 0.01, sy, F + 1.47), (sx + 0.03, sy - 0.01, F + 1.47)], 0.008, 10)
    hose = [(sx + 0.05, sy, F + 1.01), (sx + 0.07, sy - 0.01, F + 0.86), (sx + 0.07, sy - 0.02, F + 0.78),
            (sx + 0.05, sy - 0.03, F + 0.86), (sx + 0.035, sy - 0.03, F + 1.10), (sx + 0.03, sy - 0.01, F + 1.35)]
    _bm_tube(bm, hose, 0.0075, 10)
    _obj(P + "shower_column", bm, ["chrome"], c, smooth=True)
    # --- тоалетна (на западната стена, вдясно от душа)
    toilet(P + "wc", (xw, 6.92, F), -90, c)
    bm = bmesh.new()
    _bm_tube(bm, [(0.80, ys, F + 0.72), (0.80, ys + 0.045, F + 0.72), (0.91, ys + 0.045, F + 0.72)], 0.006, 10)
    _bm_lathe_y(bm, 0.80, ys, F + 0.72, 0.024, 0.008, 0, 24)
    tp = _obj(P + "wc_paper_holder", bm, ["chrome"], c, smooth=True)
    roll = lathe(P + "wc_roll", [(0.02, 0.0), (0.055, 0.0), (0.055, 0.10), (0.02, 0.10)], "APT3_paper", c, seg=32,
                 cap_bot=False, loc=(0.0, 0, 0))
    roll.rotation_euler = (0, math.radians(90), 0)
    roll.location = (0.805, ys + 0.045, F + 0.72 - 0.0)
    # --- шкаф за мивка от дъб с 2 заоблени чекмеджета, бял плот, мивка-купа, смесител (IMG_9523)
    vx0, vx1 = 1.52, 2.32
    vyb = yn
    dep = 0.44
    bulge = 0.035

    def vplan(inset=0.0, extra=0.0):
        pts = [(vx0 + inset, vyb), (vx0 + inset, vyb - dep - extra)]
        for i in range(1, 16):
            t = i / 16
            xx = vx0 + inset + (vx1 - vx0 - 2 * inset) * t
            pts.append((xx, vyb - dep - extra - bulge * math.sin(math.pi * t)))
        pts += [(vx1 - inset, vyb - dep - extra), (vx1 - inset, vyb)]
        return list(reversed(pts))

    bm = bmesh.new()
    _bm_prism(bm, vplan(0.005, -0.02), F + 0.33, F + 0.815)
    cab = _obj(P + "vanity_body", bm, ["APT3_oak"], c)
    C.tag(cab, proxy=True, kind="furn")
    bm = bmesh.new()
    _bm_prism(bm, vplan(0.0, 0.0), F + 0.33, F + 0.568)
    _bm_prism(bm, vplan(0.0, 0.0), F + 0.574, F + 0.812)
    dr = _obj(P + "vanity_drawers", bm, ["APT3_oak"], c)
    bevel(dr, 0.005, 2, angle=50)
    bm = bmesh.new()
    _bm_prism(bm, vplan(-0.005, 0.012), F + 0.815, F + 0.835)
    vt = _obj(P + "vanity_top", bm, ["APT3_solid_white"], c)
    bevel(vt, 0.004, 2, angle=50)
    bxc, byc = (vx0 + vx1) / 2, vyb - 0.235
    outer = rr_poly(bxc, byc, 0.46, 0.33, 0.06, 6)
    inner = rr_poly(bxc, byc, 0.43, 0.30, 0.05, 6)
    bm = bmesh.new()
    _bm_vessel(bm, outer, inner, F + 0.835, F + 0.965, F + 0.855)
    bs = _obj(P + "vanity_basin", bm, ["ceramic_white"], c)
    bevel(bs, 0.004, 2, angle=35)
    cyl(P + "vanity_drain", bxc, byc, F + 0.855, F + 0.857, 0.022, "chrome", c, seg=20)
    bm = bmesh.new()
    tx, ty = bxc, vyb - 0.045
    _bm_lathe(bm, [(0.0, F + 0.835), (0.026, F + 0.835), (0.022, F + 0.85), (0.02, F + 1.10), (0.0, F + 1.10)], 24, 0, False, False, tx, ty)
    _bm_tube(bm, [(tx, ty, F + 1.085), (tx, ty - 0.13, F + 1.085), (tx, ty - 0.145, F + 1.07)], 0.011, 14)
    _bm_tube(bm, [(tx, ty, F + 1.10), (tx, ty + 0.01, F + 1.115), (tx, ty + 0.08, F + 1.125)], 0.006, 10)
    _obj(P + "vanity_tap", bm, ["chrome"], c, smooth=True)
    # кръгло огледало с тънка хромирана рамка
    mir_r = lathe(P + "mirror_ring", [(0.288, 0.0), (0.300, 0.0), (0.300, 0.022), (0.288, 0.022), (0.288, 0.0)], "chrome", c,
                  seg=96, cap_bot=False)
    mir = lathe(P + "mirror_glass", [(0.0, 0.010), (0.289, 0.010)], "mirror", c, seg=96, cap_bot=False, smooth=False)
    for o in (mir_r, mir):
        o.rotation_euler = (math.radians(90), 0, 0)
        o.location = (bxc, yn, F + 1.56)
    # лира за кърпи (хром) на източната стена + кърпа
    rx = xe
    bm = bmesh.new()
    ry0, ry1 = 7.56, 8.04
    for yy in (ry0, ry1):
        _bm_tube(bm, [(rx - 0.055, yy, F + 0.92), (rx - 0.055, yy, F + 1.72)], 0.0115, 12)
        for zz in (F + 1.0, F + 1.65):
            _bm_tube(bm, [(rx, yy, zz), (rx - 0.055, yy, zz)], 0.008, 8)
    for k in range(9):
        zz = F + 0.97 + k * 0.088
        _bm_tube(bm, [(rx - 0.055, ry0, zz), (rx - 0.055, ry1, zz)], 0.007, 8)
    _obj(P + "towel_rail", bm, ["chrome"], c, smooth=True)
    # кърпа, сгъната през горната пречка
    zt = F + 0.97 + 8 * 0.088 + 0.008
    bm = bmesh.new()
    prof = [(rx - 0.040, F + 1.25), (rx - 0.041, zt - 0.05), (rx - 0.046, zt + 0.004), (rx - 0.055, zt + 0.012),
            (rx - 0.064, zt + 0.004), (rx - 0.070, zt - 0.05), (rx - 0.072, F + 1.18)]
    rows = []
    n = 16
    for i in range(n + 1):
        yy = ry0 + 0.06 + (ry1 - ry0 - 0.12) * i / n
        rows.append([bm.verts.new((px + 0.002 * math.sin(yy * 50 + pz * 9), yy, pz)) for (px, pz) in prof])
    for i in range(n):
        for k in range(len(prof) - 1):
            bm.faces.new([rows[i][k], rows[i + 1][k], rows[i + 1][k + 1], rows[i][k + 1]])
    tw = _obj(P + "towel", bm, ["APT3_towel"], c, smooth=True)
    md = tw.modifiers.new("Sol", "SOLIDIFY"); md.thickness = 0.006; md.offset = 0.0
    subsurf(tw, 1)
    # декор на плота: дозатор и растение
    dispenser(P + "bath_soap", vx1 - 0.08, vyb - 0.07, F + 0.835, c, h=0.16, m="APT3_ceramic")
    ph("potted_plant_04", (vx0 + 0.085, vyb - 0.09, F + 0.835), 30, 0.85, c, name=P + "bath_plant")
    flush_light(P + "bath_light", (x0 + x1) / 2, (y0 + y1) / 2 - 0.02, lit=True, energy=45.0, temp=4400)


# ============================================================================= КОРИДОР, ПОМОЩНО
def wardrobe(name, x0, x1, yb, depth, ztop, n, mat, c, handle="bar", hand_mat="metal_black"):
    """Гардероб с лице към +Y: корпус, цокъл, n плоски врати, дръжки (bar – черни летви, groove – канал)."""
    yf = yb + depth
    ob = box(name + "_carcass", x0, x1, yb + 0.004, yf - FT, F + 0.06, ztop, mat, c, bev=0.002, seg=1)
    C.tag(ob, proxy=True, kind="furn")
    box(name + "_plinth", x0 + 0.02, x1 - 0.02, yb + 0.01, yf - 0.05, F, F + 0.06, "APT3_alu_dark", c)
    w = (x1 - x0) / n
    dz0 = F + 0.062
    dr = [(x0 + i * w + GAP, x0 + (i + 1) * w - GAP, yf - FT, yf, dz0, ztop - 0.002) for i in range(n)]
    boxes(name + "_doors", dr, [mat], c, bev=0.0018, seg=2)
    hd = []
    for i in range(n):
        left = (i % 2 == 1) if n > 1 else False
        hx = (x0 + i * w + 0.045) if left else (x0 + (i + 1) * w - 0.045)
        if n % 2 == 1 and i == n - 1 and n > 1:
            hx = x0 + i * w + 0.045
        if handle == "bar":
            hz0, hz1 = F + 0.88, F + 1.22
            hd.append((hx - 0.006, hx + 0.006, yf + 0.022, yf + 0.032, hz0, hz1))
            hd.append((hx - 0.005, hx + 0.005, yf, yf + 0.022, hz0 + 0.03, hz0 + 0.04))
            hd.append((hx - 0.005, hx + 0.005, yf, yf + 0.022, hz1 - 0.04, hz1 - 0.03))
        elif handle == "groove":
            hz0, hz1 = F + 0.80, F + 1.30
            hd.append((hx - 0.008, hx + 0.008, yf, yf + 0.004, hz0, hz1))
    if hd:
        boxes(name + "_handles", hd, [hand_mat], c, bev=0.002, seg=1)


def tall_mirror(name, x0, x1, z0, z1, yw, c, r=0.15, fw=0.018, dep=0.025):
    """Високо огледало със заоблени ъгли и месингова рамка на стена с лице yw (огледалото е към −Y)."""
    cx, w, h = (x0 + x1) / 2, x1 - x0, z1 - z0
    cz = (z0 + z1) / 2
    po = rr_poly(cx, cz, w, h, r, 8)
    pi_ = rr_poly(cx, cz, w - 2 * fw, h - 2 * fw, r - fw, 8)
    bm = bmesh.new()
    # рамка (пръстен) в равнината x–z
    N = len(po)
    fo = [bm.verts.new((x, yw, z)) for (x, z) in po]
    fi = [bm.verts.new((x, yw, z)) for (x, z) in pi_]
    bo = [bm.verts.new((x, yw - dep, z)) for (x, z) in po]
    bi = [bm.verts.new((x, yw - dep, z)) for (x, z) in pi_]
    for i in range(N):
        j = (i + 1) % N
        bm.faces.new([bo[i], bo[j], bi[j], bi[i]])
        bm.faces.new([fo[i], bo[i], bo[j], fo[j]][::-1])
        bm.faces.new([fi[i], fi[j], bi[j], bi[i]][::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    fr = _obj(name + "_frame", bm, ["brass"], c, smooth=False)
    bm = bmesh.new()
    vs = [bm.verts.new((x, yw - dep * 0.4, z)) for (x, z) in pi_]
    bm.faces.new(vs)
    gl = _obj(name + "_glass", bm, ["mirror"], c, uv=False)
    return fr, gl


def build_hall():
    c = "APT3_HALL"
    # вграден дъбов гардероб до тавана по южната стена (IMG_9523/9524)
    wardrobe(P + "hall_wardrobe", WARD[0], WARD[1], 6.42, 0.60, ZC - 0.004, 6, "APT3_oak", c, handle="groove",
             hand_mat="APT3_alu_dark")
    # високо огледало с месингова рамка на северната стена
    tall_mirror(P + "hall_mirror", 5.10, 5.70, F + 0.25, F + 2.05, 7.92, c)
    for k, x in enumerate((3.25, 5.85, 8.30)):
        flush_light(P + "hall_light%d" % k, x, 7.17, lit=True, energy=13.0)


def washer(name, loc, rz, c):
    objs = []
    body = box(name + "_body", -0.298, 0.298, -0.29, 0.29, 0.0, 0.85, "APT3_washer", c, bev=0.012, seg=3)
    C.tag(body, proxy=True, kind="furn")
    objs.append(body)
    bm = bmesh.new()
    _bm_box(bm, -0.278, -0.10, -0.296, -0.29, 0.735, 0.825, 0)          # чекмедже за препарат
    _bm_box(bm, -0.085, 0.27, -0.2935, -0.29, 0.742, 0.818, 1)           # панел
    _bm_box(bm, 0.105, 0.185, -0.2945, -0.2935, 0.765, 0.795, 2)         # дисплей
    _bm_box(bm, -0.298, 0.298, -0.2915, -0.29, 0.722, 0.726, 1)          # фуга под панела
    ob = _obj(name + "_panel", bm, ["APT3_washer", "APT3_alu", "APT3_glass_dark"], c)
    bevel(ob, 0.002, 1)
    objs.append(ob)
    knob = lathe(name + "_knob", [(0.0, 0.0), (0.028, 0.0), (0.03, 0.006), (0.028, 0.025), (0.0, 0.026)], "APT3_alu", c, seg=32)
    knob.rotation_euler = (math.radians(90), 0, 0)
    knob.location = (0.0, -0.293, 0.78)
    objs.append(knob)
    ring = lathe(name + "_door_ring", [(0.150, 0.0), (0.205, 0.0), (0.21, 0.012), (0.195, 0.045), (0.16, 0.05),
                                      (0.15, 0.04), (0.15, 0.0)], "APT3_alu", c, seg=64, cap_bot=False)
    bowl = lathe(name + "_door_glass", [(0.152, 0.042), (0.12, 0.02), (0.06, -0.01), (0.0, -0.02)], "APT3_glass_dark", c,
                 seg=48, cap_bot=False)
    drum = lathe(name + "_drum", [(0.17, -0.25), (0.17, -0.02), (0.0, -0.25)], "steel_brushed", c, seg=48, cap_bot=False)
    for o in (ring, bowl, drum):
        o.rotation_euler = (math.radians(90), 0, 0)
        o.location = (0.0, -0.29, 0.40)
        objs.append(o)
    return group(name, objs, loc, rz, c)


def build_util():
    c = "APT3_UTIL"
    washer(P + "washer", (8.735, 10.30 - 0.30, F), 0, c)
    box(P + "util_shelf", 8.36, 9.11, 10.04, 10.30, F + 1.31, F + 1.33, "lacquer_white", c, bev=0.002, seg=1)
    br = []
    for x in (8.47, 9.00):
        br.append((x - 0.01, x + 0.01, 10.285, 10.30, F + 1.13, F + 1.31))
        br.append((x - 0.01, x + 0.01, 10.07, 10.30, F + 1.295, F + 1.31))
    boxes(P + "util_brackets", br, ["lacquer_white"], c)
    bm = bmesh.new()
    for x in (8.47, 9.00):
        _bm_tube(bm, [(x, 10.285, F + 1.15), (x, 10.10, F + 1.298)], 0.006, 6)
    _obj(P + "util_brace", bm, ["lacquer_white"], c, smooth=True)
    ph("wicker_basket_02", (8.58, 10.17, F + 1.33), 10, 0.85, c, name=P + "util_basket")
    lathe(P + "util_bottle1", [(0.0, F + 1.33), (0.045, F + 1.33), (0.05, F + 1.36), (0.05, F + 1.52), (0.03, F + 1.56),
                               (0.018, F + 1.58), (0.0, F + 1.58)], "APT3_detergent", c, seg=24, loc=(8.93, 10.16, 0))
    lathe(P + "util_bottle2", [(0.0, F + 1.33), (0.04, F + 1.33), (0.04, F + 1.48), (0.02, F + 1.51), (0.0, F + 1.51)],
          "APT3_bottle", c, seg=24, loc=(9.03, 10.20, 0))
    flush_light(P + "util_light", 8.735, 9.20, lit=True, energy=10.0, d=0.28)


# ============================================================================= СПАЛНИ
def bed(name, cx, yfoot, yhead, w, c, style="uph", duvet="APT3_bedding", throw="APT3_throw_rust", pillows=None, seed=1):
    """Легло с табла към +Y (стена при yhead)."""
    hb = 0.08 if style == "uph" else 0.03
    x0, x1 = cx - w / 2, cx + w / 2
    yh = yhead - hb
    objs = []
    if style == "uph":
        ob = soft(name + "_base", [(x0, x1, yfoot, yh, F + 0.07, F + 0.33)], "APT3_headboard", c, r=0.025, seg=3, sub=False)
        objs.append(ob)
        hbx = soft(name + "_headboard", [(x0 - 0.06, x1 + 0.06, yh, yhead - 0.005, F + 0.06, F + 1.14)], "APT3_headboard", c,
                   r=0.04, seg=4)
        boxes(name + "_feet", [(x0 + 0.05, x0 + 0.09, yfoot + 0.05, yfoot + 0.09, F, F + 0.075),
                               (x1 - 0.09, x1 - 0.05, yfoot + 0.05, yfoot + 0.09, F, F + 0.075)], ["APT3_oak"], c)
        zm0 = F + 0.33
    else:
        sp = [(x0, x0 + 0.035, yfoot, yh, F + 0.14, F + 0.30), (x1 - 0.035, x1, yfoot, yh, F + 0.14, F + 0.30),
              (x0, x1, yfoot, yfoot + 0.035, F + 0.14, F + 0.30)]
        for (lx, ly) in [(x0, yfoot), (x1 - 0.05, yfoot), (x0, yh - 0.05), (x1 - 0.05, yh - 0.05)]:
            sp.append((lx, lx + 0.05, ly, ly + 0.05, F, F + 0.31))
        ob = boxes(name + "_frame", sp, ["APT3_oak"], c, bev=0.004, seg=2)
        objs.append(ob)
        box(name + "_headboard", x0 - 0.01, x1 + 0.01, yh, yhead - 0.003, F + 0.12, F + 0.455, "APT3_oak", c, bev=0.006, seg=2)
        zm0 = F + 0.28
    C.tag(ob, proxy=True, kind="furn")
    mx0, mx1, my0, my1 = x0 + 0.02, x1 - 0.02, yfoot + 0.02, yh - 0.01
    zm1 = zm0 + 0.22
    soft(name + "_mattress", [(mx0, mx1, my0, my1, zm0, zm1)], "APT3_mattress", c, r=0.035, seg=3, sub=False)
    # завивка: от долния край до ~0.55 под таблата, пада по страните и в края
    dy1 = my1 - 0.52
    hang = (zm1 - F) - 0.20
    drape(name + "_duvet", duvet, mx0, mx1, my0, dy1, zm1 + 0.004, hang, ext=(1, 1, 1, 0), c=c,
          n=(int(w / 0.05) + 10, 34), r=0.05, wav=0.010, seed=seed, puff=0.035, thick=0.035)
    # подгънатият край (обърнат чаршаф) при главата
    drape(name + "_fold", duvet, mx0 + 0.005, mx1 - 0.005, dy1 - 0.02, dy1 + 0.17, zm1 + 0.040, 0.0, ext=(0, 0, 0, 1),
          c=c, n=(int(w / 0.05) + 6, 6), r=0.03, wav=0.006, seed=seed + 1, puff=0.008, thick=0.02)
    # одеяло през краката
    if throw:
        drape(name + "_throw", throw, mx0 - 0.005, mx1 + 0.005, my0 + 0.12, my0 + 0.52, zm1 + 0.045, hang * 0.75,
              ext=(1, 1, 0, 0), c=c, n=(int(w / 0.04) + 12, 10), r=0.05, wav=0.012, seed=seed + 2, puff=0.01, thick=0.02)
    # възглавници
    if pillows is None:
        pillows = []
    for k, (px, pm, pw, ph_, pt, tilt, rzz, dy, dz) in enumerate(pillows):
        pillow(name + "_pillow%d" % k, pm, pw, ph_, pt, (cx + px, yh - dy, zm1 + dz), rz=180 + rzz, tilt=tilt, c=c)
    return objs


def nightstand(name, x0, x1, y0, y1, h, c, mat="APT3_oak"):
    ob = box(name, x0, x1, y0, y1, F + 0.0, F + h, mat, c, bev=0.006, seg=2)
    C.tag(ob, proxy=True, kind="furn")
    box(name + "_gap", x0 + 0.02, x1 - 0.02, y0 - 0.001, y0 + 0.002, F + h - 0.15, F + h - 0.145, "APT3_alu_dark", c)
    return ob


def build_bed5():
    c = "APT3_BED5"
    cx = 2.70
    pl = [(-0.37, "APT3_bedding", 0.66, 0.44, 0.15, 68, 2, 0.15, 0.17), (0.37, "APT3_bedding", 0.66, 0.44, 0.15, 68, -2, 0.15, 0.17),
          (-0.30, "APT3_pillow_taupe", 0.46, 0.45, 0.15, 24, 6, 0.40, 0.22), (0.30, "APT3_pillow_sand", 0.46, 0.45, 0.15, 24, -5, 0.40, 0.22),
          (0.0, "APT3_pillow_brown", 0.52, 0.30, 0.14, 18, 0, 0.50, 0.15)]
    bed(P + "bed5", cx, 9.41, 11.45, 1.60, c, style="uph", throw="APT3_throw_rust", pillows=pl, seed=11)
    nightstand(P + "bed5_ns_w", 1.38, 1.83, 11.06, 11.44, 0.48, c)
    nightstand(P + "bed5_ns_e", 3.57, 4.02, 11.06, 11.44, 0.48, c)
    table_lamp(P + "bed5_lamp_w", 1.60, 11.26, F + 0.48, c, style="drum", lit=True, energy=6.0, s=1.0)
    table_lamp(P + "bed5_lamp_e", 3.79, 11.26, F + 0.48, c, style="drum", lit=True, energy=6.0, s=1.0)
    book_stack(P + "bed5_books", 3.72, 11.18, F + 0.48, [(0.22, 0.16, 0.03, "APT3_book_d"), (0.20, 0.15, 0.022, "APT3_book_a")], rz=8, c=c)
    wardrobe(P + "bed5_wardrobe", B5_WARD[0], B5_WARD[1], 8.42, 0.60, F + 2.40, 2, "lacquer_white", c, handle="bar")
    rug = box(P + "bed5_rug", 1.70, 3.70, 9.06, 11.02, F, F + 0.010, "APT3_rug_wool", c, bev=0.004, seg=2)
    # картина над таблата
    box(P + "bed5_art_frame", cx - 0.52, cx + 0.52, 11.418, 11.45, F + 1.33, F + 2.03, "APT3_print_frame", c, bev=0.002, seg=1)
    box(P + "bed5_art", cx - 0.50, cx + 0.50, 11.415, 11.42, F + 1.35, F + 2.01, "APT3_art", c)
    ph("potted_plant_02", (0.66, 11.18, F), 120, 0.70, c, name=P + "bed5_plant")
    curtain_track(P + "bed5_curt_track", "y", 0.445, 8.47, 10.93, c)
    curtain(P + "bed5_curt_s", "y", 0.445, 8.48, 8.98, F + 0.012, ZC - 0.024, c=c, lam=0.085, amp=0.03, seed=7)
    curtain(P + "bed5_curt_n", "y", 0.445, 10.36, 10.92, F + 0.012, ZC - 0.024, c=c, lam=0.085, amp=0.03, seed=8)
    flush_light(P + "bed5_light", 2.55, 9.95, lit=False)


def build_bed4():
    c = "APT3_BED4"
    for k, cx in enumerate((4.885, 6.425)):
        pl = [(0.0, "APT3_bedding", 0.66, 0.42, 0.15, 66, 0, 0.12, 0.16),
              (0.05 * (1 if k else -1), "APT3_pillow_sage" if k else "APT3_pillow_sand", 0.44, 0.42, 0.14, 26, 8 * (1 if k else -1), 0.36, 0.20)]
        bed(P + "bed4_%d" % k, cx, 9.40, 11.43, 0.95, c, style="APT3_oak", duvet="APT3_bedding_grey" if k else "APT3_bedding",
            throw="APT3_throw_knit" if k else "APT3_throw_rust", pillows=pl, seed=20 + k)
    ns = ph("side_table_01", (5.655, 11.22, F), 0, 0.80, c, name=P + "bed4_nightstand")
    table_lamp(P + "bed4_lamp", 5.655, 11.24, F + 0.44, c, style="mushroom", lit=True, energy=4.0, s=0.9)
    wardrobe(P + "bed4_wardrobe", B4_WARD[0], B4_WARD[1], 8.04, 0.58, ZC - 0.004, 3, "APT3_oak", c, handle="bar")
    # бюро със стол и рафтове (на източната стена)
    dx0, dx1, dy0, dy1 = 7.65, 8.20, 8.80, 10.10
    ob = box(P + "desk_top", dx0, dx1, dy0, dy1, F + 0.725, F + 0.75, "APT3_oak", c, bev=0.003, seg=2)
    C.tag(ob, proxy=True, kind="furn")
    boxes(P + "desk_sides", [(dx0 + 0.01, dx1 - 0.005, dy0, dy0 + 0.02, F, F + 0.725), (dx0 + 0.01, dx1 - 0.005, dy1 - 0.02, dy1, F, F + 0.725),
                             (dx1 - 0.03, dx1 - 0.012, dy0 + 0.02, dy1 - 0.02, F + 0.35, F + 0.725)], ["lacquer_white"], c, bev=0.002, seg=1)
    boxes(P + "desk_shelves", [(7.98, 8.20, 8.95, 9.95, F + 1.25, F + 1.272), (7.98, 8.20, 9.05, 9.95, F + 1.60, F + 1.622)],
          ["APT3_oak"], c, bev=0.002, seg=1)
    chair(P + "desk_chair", (7.33, 9.42, F), -96, c, fab="APT3_pillow_sage")
    book_stack(P + "desk_books1", 8.09, 9.10, F + 1.272, [(0.17, 0.22, 0.03, "APT3_book_d"), (0.16, 0.21, 0.025, "APT3_book_e"),
                                                         (0.15, 0.20, 0.02, "APT3_book_a")], rz=90, c=c)
    bm = bmesh.new()
    rnd = random.Random(5)
    mats = ["APT3_book_a", "APT3_book_b", "APT3_book_c", "APT3_book_d", "APT3_book_e", "APT3_book_f"]
    yy = 9.45
    for k in range(14):
        t = rnd.uniform(0.018, 0.035)
        hh = rnd.uniform(0.17, 0.24)
        dd = rnd.uniform(0.13, 0.17)
        _bm_box(bm, 8.20 - 0.005 - dd, 8.195, yy, yy + t, F + 1.622, F + 1.622 + hh, rnd.randrange(6))
        yy += t + 0.002
    ob = _obj(P + "desk_books_row", bm, mats, c)
    bevel(ob, 0.0015, 1)
    ph("potted_plant_04", (8.08, 9.75, F + 1.272), 0, 0.85, c, name=P + "desk_plant")
    ph("standing_picture_frame_01", (8.12, 9.25, F + 1.622), 180, 0.9, c, name=P + "desk_frame")
    # настолна лампа (черна) и лаптоп
    bm = bmesh.new()
    lx, ly = 8.06, 9.95
    _bm_lathe(bm, [(0.0, F + 0.75), (0.07, F + 0.75), (0.07, F + 0.765), (0.0, F + 0.77)], 24, 0, False, False, lx, ly)
    _bm_tube(bm, [(lx, ly, F + 0.765), (lx - 0.02, ly - 0.03, F + 1.10), (lx - 0.14, ly - 0.10, F + 1.18)], 0.007, 10)
    _bm_lathe(bm, [(0.0, 0.0), (0.055, 0.0), (0.04, 0.09), (0.012, 0.11), (0.0, 0.11)], 24, 0, False, False, 0, 0)
    lamp = _obj(P + "desk_lamp", bm, ["metal_black"], c, smooth=True)
    box(P + "desk_laptop", 7.80, 8.12, 9.02, 9.33, F + 0.75, F + 0.768, "APT3_alu", c, bev=0.003, seg=2)
    box(P + "desk_notebook", 7.78, 8.00, 9.50, 9.80, F + 0.75, F + 0.762, "APT3_book_e", c, bev=0.002, seg=1)
    # щора на прозореца (в отвора) + перде на вратата към лоджията
    box(P + "bed4_blind_box", 5.30, 7.30, 11.455, 11.53, ZC - 0.07, ZC - 0.002, "lacquer_white", c, bev=0.003, seg=1)
    box(P + "bed4_blind", 5.32, 7.28, 11.488, 11.492, F + 1.98, ZC - 0.07, "APT3_blind", c)
    box(P + "bed4_blind_bar", 5.32, 7.28, 11.482, 11.50, F + 1.965, F + 1.985, "APT3_alu", c, bev=0.003, seg=1)
    curtain_track(P + "bed4_curt_track", "y", 8.11, 10.42, 11.42, c)
    curtain(P + "bed4_curt", "y", 8.11, 10.98, 11.41, F + 0.012, ZC - 0.024, c=c, lam=0.08, amp=0.03, seed=12)
    box(P + "bed4_rug", 4.75, 6.75, 8.70, 9.33, F, F + 0.010, "APT3_rug_wool", c, bev=0.004, seg=2)
    flush_light(P + "bed4_light", 6.27, 9.75, lit=True, energy=12.0)


# ============================================================================= БАЛКОН, ЛОДЖИЯ
def build_outdoor():
    c = "APT3_OUT"
    zf = F
    # масичка и 2 сгъваеми стола (Poly Haven outdoor_table_chair_set_01)
    t = ph_part("outdoor_table_chair_set_01", "table", (0.80, -0.86, zf), 90, 1.0, c, name=P + "balc_table")
    ca = ph_part("outdoor_table_chair_set_01", "chair_01", (0.80, -0.30, zf), 0, 1.0, c, name=P + "balc_chair1")
    cb = ph_part("outdoor_table_chair_set_01", "chair_02", (0.80, -1.33, zf), 0, 1.0, c, name=P + "balc_chair2")
    _face_part(ca, "outdoor_table_chair_set_01", "chair_01", (0.80, -0.30), (0.80, -0.86))
    _face_part(cb, "outdoor_table_chair_set_01", "chair_02", (0.80, -1.33), (0.80, -0.86))
    ph("potted_plant_01", (3.20, -1.20, zf), 210, 0.92, c, name=P + "balc_plant1")
    ph("potted_plant_02", (2.30, -1.27, zf), 60, 0.70, c, name=P + "balc_plant2")
    ph("potted_plant_04", (0.86, -0.88, zf + 0.72), 0, 0.9, c, name=P + "balc_succulent")
    # лоджия
    ph("potted_plant_02", (10.42, 10.76, ZS), 300, 0.75, c, name=P + "loggia_plant")     # подът на лоджията е 6.48
    ph("potted_plant_01", (10.50, 11.42, ZS), 140, 0.80, c, name=P + "loggia_plant2")


def _face_part(ob, asset, part, at, toward):
    """Завърта отделната част (стол) така, че да гледа от at към toward (по посоката си в комплекта)."""
    if ob is None:
        return
    src = C._MODEL_CACHE.get(asset)
    if src is None:
        return
    cen = {}
    for o in src.all_objects:
        if o.type != "MESH":
            continue
        bb = [o.matrix_world @ Vector(v) for v in o.bound_box]
        cen[o.name] = Vector(((min(v.x for v in bb) + max(v.x for v in bb)) / 2, (min(v.y for v in bb) + max(v.y for v in bb)) / 2))
    me = [k for k in cen if k.startswith(asset + "_" + part)]
    tb = [k for k in cen if k.startswith(asset + "_table")]
    if not me or not tb:
        return
    d0 = cen[tb[0]] - cen[me[0]]
    a0 = math.atan2(d0.y, d0.x)
    a1 = math.atan2(toward[1] - at[1], toward[0] - at[0])
    rot = Matrix.Translation((at[0], at[1], 0)) @ Matrix.Rotation(a1 - a0, 4, "Z") @ Matrix.Translation((-at[0], -at[1], 0))
    ob.matrix_world = rot @ ob.matrix_world


# ============================================================================= build
SUBS = ["APT3_ARCH", "APT3_KITCHEN", "APT3_LIVING", "APT3_BATH", "APT3_HALL", "APT3_UTIL", "APT3_BED5", "APT3_BED4",
        "APT3_OUT", "APT3_LIGHTS"]


def _purge():
    c = bpy.data.collections.get(COLL)
    if c is not None:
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
        if me.users == 0 and me.name.startswith("APT3_"):
            bpy.data.meshes.remove(me)


def build():
    t0 = time.time()
    _purge()
    C.coll(COLL)
    for s in SUBS:
        C.coll(s, COLL)
    build_partitions()
    build_floors()
    build_skirting()
    for dn in DOORS:
        build_door(dn)
    build_bath_tiles()
    steps = [build_kitchen, build_living, build_dining, build_bath, build_hall, build_util, build_bed5, build_bed4, build_outdoor]
    for fn in steps:
        try:
            fn()
        except Exception as e:
            import traceback
            traceback.print_exc()
            print("!! APT3: %s failed: %r" % (fn.__name__, e))
    for ob in bpy.data.collections[COLL].all_objects:
        if "level" not in ob.keys():
            ob["level"] = "F2"
    print("APT3 built in %.1fs, objects: %d" % (time.time() - t0, len(bpy.data.collections[COLL].all_objects)))
    return bpy.data.collections[COLL]


# ============================================================================= проверки (--test)
CHK = os.path.join(C.CHECKS, "apt3")
# перспективни кадри: (камера, цел, фокусно, резолюция)
CAMS = {
    "p_living":  ((3.45, 5.60, F + 1.45), (1.00, 1.00, F + 0.85), 18, (960, 640)),   # като IMG_8960 (дневна/балкон)
    "p_kitchen": ((3.05, 2.70, F + 1.50), (0.90, 5.70, F + 1.00), 20, (960, 640)),   # като IMG_8964/8965
    "p_window":  ((2.90, 2.90, F + 1.40), (0.40, 3.90, F + 1.30), 22, (960, 640)),   # перде до прозореца (IMG_8987)
    "p_bath":    ((2.42, 6.78, F + 1.60), (0.60, 7.55, F + 1.00), 14, (960, 640)),   # IMG_9523
    "p_bath2":   ((0.75, 7.10, F + 1.55), (2.30, 8.00, F + 1.00), 14, (960, 640)),   # IMG_9524 (мивка, лира)
    "p_hall":    ((2.95, 7.17, F + 1.60), (9.00, 7.17, F + 1.15), 20, (960, 640)),   # IMG_9523/24 коридор
    "p_util":    ((8.73, 8.12, F + 1.60), (8.75, 10.20, F + 0.95), 15, (640, 800)),  # IMG_9519
    "p_bed5":    ((3.95, 8.55, F + 1.55), (1.60, 11.10, F + 0.75), 18, (960, 640)),
    "p_bed4":    ((7.85, 8.45, F + 1.55), (5.20, 11.10, F + 0.75), 18, (960, 640)),
    "p_balcony": ((3.10, 0.90, F + 1.50), (1.00, -1.00, F + 0.55), 18, (960, 640)),
}


def _scene_bvh(bounds=(-0.6, 11.2, -2.0, 12.2, F - 0.05, ZC + 0.05)):
    """Една BVH от всички видими триъгълници (вкл. колекционни инстанции) в рамките на апартамента."""
    from mathutils.bvhtree import BVHTree
    dg = bpy.context.evaluated_depsgraph_get()
    verts, polys = [], []
    x0, x1, y0, y1, z0, z1 = bounds
    for inst in dg.object_instances:
        ob = inst.object
        if ob.type != "MESH":
            continue
        mw = inst.matrix_world.copy()
        try:
            me = ob.to_mesh()
        except Exception:
            continue
        if me is None:
            continue
        bb = [mw @ Vector(v) for v in ob.bound_box]
        if (max(v.x for v in bb) < x0 or min(v.x for v in bb) > x1 or max(v.y for v in bb) < y0 or
                min(v.y for v in bb) > y1 or max(v.z for v in bb) < z0 or min(v.z for v in bb) > z1):
            ob.to_mesh_clear()
            continue
        me.calc_loop_triangles()
        base = len(verts)
        verts.extend([(mw @ v.co).to_tuple() for v in me.vertices])
        polys.extend([tuple(base + i for i in t.vertices) for t in me.loop_triangles])
        ob.to_mesh_clear()
    return BVHTree.FromPolygons(verts, polys, all_triangles=True)


def clearance(names=None, verbose=True):
    """Минимален хоризонтален просвет около всяка точка (вертикален отсек от пода до очите + 0.3)."""
    bvh = _scene_bvh()
    res = {}
    for nid, (x, y) in NODES.items():
        if names and nid not in names:
            continue
        f0 = F if nid not in ("a3_balcony",) else F - 0.02
        best, where = 9.0, None
        z = f0 + 0.03
        while z <= EYE + 0.30 + 1e-6:
            p = Vector((x, y, z))
            for k in range(48):
                a = 2 * math.pi * k / 48
                d = Vector((math.cos(a), math.sin(a), 0.0))
                hit = bvh.ray_cast(p, d, 1.0)
                if hit[0] is not None and hit[3] < best:
                    best, where = hit[3], (round(hit[0].x, 3), round(hit[0].y, 3), round(hit[0].z - F, 3))
            if z > f0 + 0.40:
                loc, nrm, idx, dist = bvh.find_nearest(p, 0.6)
                if loc is not None and F + 0.025 < loc.z < ZC - 0.01 and dist < best:
                    best, where = dist, (round(loc.x, 3), round(loc.y, 3), round(loc.z - F, 3))
            z += 0.05
        res[nid] = (best, where)
        if verbose:
            print("CLEAR %-12s %.3f %s %s" % (nid, best, "OK " if best >= 0.35 else "!!!", where))
    return res


def _render_setup(spp, res, threads, exposure):
    C.setup_cycles(spp, res, threads=threads)
    sc = bpy.context.scene
    sc.view_settings.exposure = exposure
    sc.cycles.light_sampling_threshold = 0.01
    return sc


def run_test(args):
    C.clear_scene()
    t0 = time.time()
    import importlib
    built = []
    for mod in ["build_structure", "build_site", "build_core"]:
        if mod in args["skip"] or not os.path.exists(os.path.join(HERE, mod + ".py")):
            continue
        try:
            m = importlib.import_module(mod)
            m.build()
            built.append(mod)
            print("built %s (%.1fs)" % (mod, time.time() - t0))
        except Exception as e:
            import traceback
            traceback.print_exc()
            print("!! %s failed: %r" % (mod, e))
    build()
    if "build_site" not in built:
        if args.get("hdri") and "build_structure" in built:
            sys.modules["build_structure"]._test_world(args.get("sky", 1.0))
        else:
            C.quick_world(args.get("sky", 1.0))
        if "build_structure" in built:
            try:
                sys.modules["build_structure"]._test_ground()
            except Exception as e:
                print("!! ground failed: %r" % (e,))
    print("scene ready in %.1fs" % (time.time() - t0))
    if args.get("save"):
        C.save(os.path.join(C.WORK, "out", "apt3_test.blend"))
    os.makedirs(CHK, exist_ok=True)
    if not args.get("noclear"):
        t1 = time.time()
        clearance()
        print("clearance in %.1fs" % (time.time() - t1))
    names = args["names"]
    if not names:
        names = ([] if args.get("nopano") else list(NODES)) + ([] if args.get("nopersp") else list(CAMS))
    sc = args["scale"]
    for nm in names:
        t1 = time.time()
        if nm in NODES:
            x, y = NODES[nm]
            z = EYE if nm != "a3_balcony" else F + C.EYE_IN
            res = (int(1024 * sc), int(512 * sc))
            _render_setup(min(args["spp"], 24), res, args["threads"], args["exp"])
            cam = C.pano_camera("PANO_" + nm, (x, y, z))
            out = os.path.join(CHK, "pano_%s%s.jpg" % (nm, args["tag"]))
        elif nm in CAMS:
            loc, look, lens, res = CAMS[nm]
            res = (int(res[0] * sc), int(res[1] * sc))
            _render_setup(min(args["spp"], 32), res, args["threads"], args["exp"])
            cam = C.persp_camera("CAM_" + nm, loc, look, lens)
            cam.data.sensor_fit = "AUTO"
            out = os.path.join(CHK, "%s%s.jpg" % (nm, args["tag"]))
        else:
            print("?? unknown view", nm)
            continue
        C.render_to(out, cam)
        print("rendered %s in %.1fs -> %s" % (nm, time.time() - t1, out), flush=True)
    print("TOTAL %.1fs" % (time.time() - t0))


def _parse(argv):
    a = dict(names=[], spp=24, scale=1.0, threads=2, exp=0.0, skip=[], tag="")
    i = 0
    while i < len(argv):
        x = argv[i]
        if x in ("--spp", "--scale", "--threads", "--exp", "--sky"):
            key = {"--spp": "spp", "--scale": "scale", "--threads": "threads", "--exp": "exp", "--sky": "sky"}[x]
            a[key] = (int if key in ("spp", "threads") else float)(argv[i + 1])
            i += 2
            continue
        if x == "--skip":
            a["skip"].append(argv[i + 1]); i += 2; continue
        if x == "--tag":
            a["tag"] = argv[i + 1]; i += 2; continue
        if x == "--cam":        # --cam NAME x,y,z lx,ly,lz lens [w,h]  (временна камера)
            nm, loc, look, lens = argv[i + 1], argv[i + 2], argv[i + 3], argv[i + 4]
            i += 5
            res = (480, 320)
            if i < len(argv) and "," in argv[i] and not argv[i].startswith("-"):
                res = tuple(int(v) for v in argv[i].split(",")); i += 1
            CAMS[nm] = (tuple(float(v) for v in loc.split(",")), tuple(float(v) for v in look.split(",")), float(lens), res)
            a["names"].append(nm)
            continue
        if x.startswith("--"):
            a[x[2:]] = True; i += 1; continue
        a["names"].extend([n for n in x.split(",") if n])
        i += 1
    return a


if __name__ == "__main__":
    argv = sys.argv[1:]
    if "--test" in argv:
        run_test(_parse([x for x in argv if x != "--test"]))
    elif "--build" in argv:
        C.clear_scene()
        build()
