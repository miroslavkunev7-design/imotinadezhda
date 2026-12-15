"""
Имоти Надежда · 3D разходка · общ модул за Blender (bpy 5.3, Cycles).
Всички модули (build_*.py) внасят този файл. Тук са: мерните единици и котите, помощни функции
за геометрия с UV в метри, библиотеката от материали (PBR текстури от Poly Haven, CC0),
сваляне на текстури/модели/HDRI, светлини и колекции.

Координати (Blender, метри, Z нагоре):
  X – по предната фасада, от магазина на запад (0) до алеята на изток (14.20).
  Y – навътре в сградата: 0 = външното лице на предната стена на основното тяло, 11.80 = задната фасада.
      Гараж №1 и балконът на А излизат до Y = -2.10, дневната и балконът на Б до Y = -1.65.
  Z – 0.00 = ±0.00 (терен/партер). Нивата са в LEVEL.
За размерите приоритет имат оригиналните архитектурни листове на обекта в Шумен.
"""
import bpy, bmesh, os, json, math, urllib.request, tempfile, shutil, time
from mathutils import Vector, Matrix

WORK = os.environ.get("TOUR_WORK", "/home/user/tour-work")
ASSETS = os.path.join(WORK, "assets")
CHECKS = os.path.join(WORK, "checks")
os.makedirs(ASSETS, exist_ok=True)
os.makedirs(CHECKS, exist_ok=True)

# ---------------------------------------------------------------- размери
W = 14.20            # ширина по фасадата (X)
D = 11.80            # дълбочина на основното тяло (Y)
# Котите и стъпките на фасадата са от sheet-0…3 и sheet-section.
PROJ = 1.65          # балкон на Б, дневна на Б, гаражи 2 и 3
PROJ_A = 2.10        # балкон на А, гараж 1
SLAB = 0.20          # между готовия под и тавана отдолу
CLEAR = 2.70
EXT_WALL = 0.35
CORE_WALL = 0.25
PART = 0.12
LEVEL = {"G": 0.00, "F1": 3.60, "F2": 6.50, "F3": 9.40,
         "ROOF": 12.30}
PARAPET_TOP = 12.60
FLOORS = ["F1", "F2", "F3"]
LOBBY_Z = 0.25
GARAGE_Z = 0.80
STREET_Z = 0.70
EYE_IN = 1.60        # височина на очите вътре (над готовия под)
EYE_OUT = 1.70       # височина на очите отвън (над терена)


def lvl(name):
    return LEVEL[name]


# ---------------------------------------------------------------- сцена и колекции
def clear_scene():
    _MODEL_CACHE.clear()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)


def coll(name, parent=None):
    """Връща (създава) колекция; parent – име или обект на колекция; по подразбиране – сцената."""
    c = bpy.data.collections.get(name)
    if c is None:
        c = bpy.data.collections.new(name)
    par = bpy.context.scene.collection if parent is None else (
        bpy.data.collections.get(parent) if isinstance(parent, str) else parent)
    if par is not None and c.name not in [x.name for x in par.children]:
        try:
            par.children.link(c)
        except RuntimeError:
            pass
    return c


def link(obj, c):
    if isinstance(c, str):
        c = coll(c)
    for uc in list(obj.users_collection):
        uc.objects.unlink(obj)
    c.objects.link(obj)
    return obj


def tag(obj, **props):
    """Свойства за износа към сайта: proxy=True (влиза в опростената геометрия за прехода),
    floor=True (по него може да се докосва за ходене), level='F2', room='a3_living' и т.н."""
    for k, v in props.items():
        obj[k] = v
    return obj


# ---------------------------------------------------------------- геометрия
def _uv_box_bm(bm, scale=1.0):
    """UV в метри с кубична проекция (по преобладаващата нормала на всяка стена)."""
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for lp in f.loops:
            co = lp.vert.co
            if ax == 0:
                u, v = (co.y if n.x > 0 else -co.y), co.z
            elif ax == 1:
                u, v = (-co.x if n.y > 0 else co.x), co.z
            else:
                u, v = co.x, (co.y if n.z > 0 else -co.y)
            lp[uv].uv = (u / scale, v / scale)


def uv_box(obj, scale=1.0):
    """Кубична проекция на UV (в метри, локални координати) за готов обект – за мебели и др."""
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.normal_update()
    _uv_box_bm(bm, scale)
    bm.to_mesh(me)
    bm.free()
    return obj


def obj_from_bm(name, bm, c=None, m=None, uv=True):
    if uv:
        bm.normal_update()
        _uv_box_bm(bm)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    (coll(c) if isinstance(c, str) else (c or bpy.context.scene.collection)).objects.link(ob)
    if m is not None:
        ob.data.materials.append(mat(m) if isinstance(m, str) else m)
    return ob


def box(name, x0, x1, y0, y1, z0, z1, m=None, c=None):
    """Кутия в световни координати (без ротация), UV в метри. Връща обекта."""
    x0, x1 = min(x0, x1), max(x0, x1)
    y0, y1 = min(y0, y1), max(y0, y1)
    z0, z1 = min(z0, z1), max(z0, z1)
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
                                     (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]]
    for f in [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]:
        bm.faces.new([vs[i] for i in f])
    return obj_from_bm(name, bm, c, m)


def boxes_merge(name, specs, m=None, c=None):
    """Много кутии в един обект: specs = [(x0,x1,y0,y1,z0,z1), ...]."""
    bm = bmesh.new()
    for (x0, x1, y0, y1, z0, z1) in specs:
        x0, x1 = min(x0, x1), max(x0, x1)
        y0, y1 = min(y0, y1), max(y0, y1)
        z0, z1 = min(z0, z1), max(z0, z1)
        if x1 - x0 < 1e-5 or y1 - y0 < 1e-5 or z1 - z0 < 1e-5:
            continue
        vs = [bm.verts.new(v) for v in [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
                                         (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]]
        for f in [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]:
            bm.faces.new([vs[i] for i in f])
    return obj_from_bm(name, bm, c, m)


def _wall_pieces(a0, a1, z0, z1, openings):
    """Разделя правоъгълна стена (по оста a, височина z) на парчета около отворите.
    openings = [(oa0, oa1, oz0, oz1), ...] в същите координати. Връща [(a0,a1,z0,z1)]."""
    ops = sorted([(max(a0, o[0]), min(a1, o[1]), max(z0, o[2]), min(z1, o[3])) for o in openings
                  if o[1] > a0 and o[0] < a1], key=lambda o: o[0])
    pieces = []
    cur = a0
    for (oa0, oa1, oz0, oz1) in ops:
        if oa0 > cur:
            pieces.append((cur, oa0, z0, z1))
        if oz0 > z0:
            pieces.append((oa0, oa1, z0, oz0))
        if oz1 < z1:
            pieces.append((oa0, oa1, oz1, z1))
        cur = max(cur, oa1)
    if cur < a1:
        pieces.append((cur, a1, z0, z1))
    return pieces


def wall_x(name, x0, x1, y0, y1, z0, z1, openings=(), m=None, c=None):
    """Стена по оста X (дебелина по Y = y0..y1). openings = [(ox0, ox1, oz0, oz1)] – отвори."""
    specs = [(a0, a1, y0, y1, b0, b1) for (a0, a1, b0, b1) in _wall_pieces(x0, x1, z0, z1, openings)]
    return boxes_merge(name, specs, m, c)


def wall_y(name, x0, x1, y0, y1, z0, z1, openings=(), m=None, c=None):
    """Стена по оста Y (дебелина по X = x0..x1). openings = [(oy0, oy1, oz0, oz1)]."""
    specs = [(x0, x1, a0, a1, b0, b1) for (a0, a1, b0, b1) in _wall_pieces(y0, y1, z0, z1, openings)]
    return boxes_merge(name, specs, m, c)


def prism(name, poly, z0, z1, m=None, c=None):
    """Изтеглен многоъгълник (poly = [(x,y), ...] обратно на часовника) от z0 до z1."""
    bm = bmesh.new()
    bot = [bm.verts.new((x, y, z0)) for (x, y) in poly]
    top = [bm.verts.new((x, y, z1)) for (x, y) in poly]
    bm.faces.new(list(reversed(bot)))
    bm.faces.new(top)
    n = len(poly)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([bot[i], bot[j], top[j], top[i]])
    return obj_from_bm(name, bm, c, m)


def plane(name, verts, m=None, c=None):
    """Една плоска стена от 3+ върха (световни координати)."""
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in verts]
    bm.faces.new(vs)
    return obj_from_bm(name, bm, c, m)


def bevel(obj, width=0.01, segments=2, harden=True):
    md = obj.modifiers.new("Bevel", "BEVEL")
    md.width = width
    md.segments = segments
    md.limit_method = "ANGLE"
    md.harden_normals = harden
    return obj


def smooth(obj, angle_deg=35):
    """Гладко засенчване с остри ръбове над angle_deg (Blender 4.1+: set_sharp_from_angle)."""
    me = obj.data
    try:
        me.shade_smooth()
    except Exception:
        for p in me.polygons:
            p.use_smooth = True
    try:
        me.set_sharp_from_angle(angle=math.radians(angle_deg))
    except Exception:
        pass
    return obj


def apply_mods(obj):
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev)
    old = obj.data
    obj.modifiers.clear()
    obj.data = me
    if old.users == 0:
        bpy.data.meshes.remove(old)
    return obj


def join(objs, name=None):
    objs = [o for o in objs if o is not None]
    if not objs:
        return None
    if len(objs) == 1:
        if name:
            objs[0].name = name
        return objs[0]
    ctx = bpy.context.copy()
    with bpy.context.temp_override(active_object=objs[0], selected_editable_objects=objs, selected_objects=objs):
        bpy.ops.object.join()
    if name:
        objs[0].name = name
    return objs[0]


# ---------------------------------------------------------------- сваляне (Poly Haven, CC0)
def _download(url, dest):
    if os.path.exists(dest) and os.path.getsize(dest) > 0:
        return dest
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    tmp = dest + ".part%d" % os.getpid()
    last = None
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "tour-builder/1.0"})
            with urllib.request.urlopen(req, timeout=120) as r, open(tmp, "wb") as f:
                shutil.copyfileobj(r, f)
            os.replace(tmp, dest)
            return dest
        except Exception as e:
            last = e
            time.sleep(2 + attempt * 3)
    raise RuntimeError("download failed %s: %s" % (url, last))


def _ph_files(asset):
    p = os.path.join(ASSETS, "ph-json", asset + ".json")
    if not os.path.exists(p):
        _download("https://api.polyhaven.com/files/" + asset, p)
    with open(p) as f:
        return json.load(f)


def ph_tex(asset, res="2k"):
    """PBR текстура от Poly Haven → {'diff':path, 'nor':path, 'rough':path} (каквото има)."""
    fj = _ph_files(asset)
    out = {}
    keys = {"diff": ["Diffuse", "diff"], "nor": ["nor_gl", "Normal"], "rough": ["Rough", "rough"],
            "ao": ["AO"], "disp": ["Displacement"]}
    for k, cands in keys.items():
        for cand in cands:
            if cand in fj:
                rr = fj[cand].get(res) or fj[cand].get("2k") or fj[cand].get("1k")
                if not rr:
                    continue
                ent = rr.get("jpg") or rr.get("png")
                if not ent:
                    continue
                url = ent["url"]
                out[k] = _download(url, os.path.join(ASSETS, "tex", asset, os.path.basename(url)))
                break
    return out


def ph_hdri(asset, res="4k"):
    fj = _ph_files(asset)
    url = fj["hdri"][res]["hdr"]["url"]
    return _download(url, os.path.join(ASSETS, "hdri", os.path.basename(url)))


def ph_model(asset, res="1k"):
    """Модел от Poly Haven (glTF с текстурите) → път до .gltf."""
    fj = _ph_files(asset)
    g = fj["gltf"].get(res) or fj["gltf"].get("1k") or list(fj["gltf"].values())[0]
    g = g["gltf"]
    base = os.path.join(ASSETS, "models", asset)
    main = _download(g["url"], os.path.join(base, os.path.basename(g["url"])))
    for rel, ent in (g.get("include") or {}).items():
        _download(ent["url"], os.path.join(base, rel))
    return main


_MODEL_CACHE = {}


def import_model(asset, res="1k", c=None, loc=(0, 0, 0), rot_z=0.0, scale=1.0, name=None):
    """Внася модел от Poly Haven веднъж (скрит източник в колекция _LIB) и връща ново копие
    (Empty-родител с подобектите като свързани дубликати). rot_z – в градуси."""
    lib = coll("_LIB")
    lib.hide_render = True
    lib.hide_viewport = True
    if asset not in _MODEL_CACHE:
        path = ph_model(asset, res)
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=path)
        new = [o for o in bpy.data.objects if o not in before]
        src = coll("_LIB_" + asset, lib)
        for o in new:
            link(o, src)
        _MODEL_CACHE[asset] = src
    src = _MODEL_CACHE[asset]
    inst = bpy.data.objects.new(name or asset, None)
    inst.instance_type = "COLLECTION"
    inst.instance_collection = src
    inst.location = loc
    inst.rotation_euler = (0, 0, math.radians(rot_z))
    inst.scale = (scale, scale, scale)
    (coll(c) if isinstance(c, str) else (c or bpy.context.scene.collection)).objects.link(inst)
    return inst


def model_bounds(asset):
    """Размери (min, max) на модел от _LIB (в собствените му координати) – за мащабиране."""
    src = _MODEL_CACHE.get(asset)
    if src is None:
        return None
    mn = Vector((1e9, 1e9, 1e9)); mx = Vector((-1e9, -1e9, -1e9))
    for o in src.all_objects:
        if o.type != "MESH":
            continue
        for v in o.bound_box:
            w = o.matrix_world @ Vector(v)
            mn = Vector(map(min, mn, w)); mx = Vector(map(max, mx, w))
    return mn, mx


# ---------------------------------------------------------------- материали
def kelvin(k):
    """Приблизителен цвят на черно тяло (K → линеен RGB)."""
    t = k / 100.0
    if t <= 66:
        r = 255; g = 99.4708025861 * math.log(t) - 161.1195681661
        b = 0 if t <= 19 else 138.5177312231 * math.log(t - 10) - 305.0447927307
    else:
        r = 329.698727446 * ((t - 60) ** -0.1332047592); g = 288.1221695283 * ((t - 60) ** -0.0755148492); b = 255
    c = [max(0, min(255, x)) / 255.0 for x in (r, g, b)]
    return tuple((x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c)


def hexcol(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return tuple((x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c) + (1.0,)


def _new_mat(name):
    m = bpy.data.materials.get(name)
    if m:
        return m, False
    m = bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    return m, True


def _bsdf(m):
    nt = m.node_tree
    b = nt.nodes.get("Principled BSDF")
    if b is None:
        for n in list(nt.nodes):
            nt.nodes.remove(n)
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        b = nt.nodes.new("ShaderNodeBsdfPrincipled")
        nt.links.new(b.outputs[0], out.inputs[0])
    return b


def _set(b, key, val):
    if key in b.inputs:
        b.inputs[key].default_value = val


def pbr(name, color="#ffffff", rough=0.5, metal=0.0, tex=None, tile=1.0, tint=True, nor=1.0,
        rough_mul=None, coat=0.0, sheen=0.0, spec=0.5, aniso=0.0, emit=None, emit_strength=0.0,
        transmission=0.0, alpha=1.0, bump_noise=0.0, sss=0.0, tex_mix=0.6):
    """Общ PBR материал. tex = id на текстура от Poly Haven (с UV в метри; tile = метри на едно повторение).
    tint=True → дифузната карта се умножава по color (за точния цвят от снимките)."""
    m, new = _new_mat(name)
    if not new:
        return m
    nt = m.node_tree
    b = _bsdf(m)
    col = hexcol(color) if isinstance(color, str) else color
    _set(b, "Base Color", col)
    _set(b, "Roughness", rough)
    _set(b, "Metallic", metal)
    _set(b, "Specular IOR Level", spec)
    _set(b, "Coat Weight", coat)
    _set(b, "Sheen Weight", sheen)
    _set(b, "Anisotropic", aniso)
    _set(b, "Transmission Weight", transmission)
    _set(b, "Alpha", alpha)
    _set(b, "Subsurface Weight", sss)
    if emit is not None:
        _set(b, "Emission Color", hexcol(emit) if isinstance(emit, str) else emit)
        _set(b, "Emission Strength", emit_strength)
    vec = None
    if tex or bump_noise:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (1.0 / tile, 1.0 / tile, 1.0 / tile)
        nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])
        vec = mp.outputs["Vector"]
    if tex:
        maps = ph_tex(tex)
        if "diff" in maps:
            it = nt.nodes.new("ShaderNodeTexImage")
            it.image = bpy.data.images.load(maps["diff"], check_existing=True)
            nt.links.new(vec, it.inputs["Vector"])
            if tint:
                b_col = _tinted(nt, it, col, tex_mix)
                nt.links.new(b_col, b.inputs["Base Color"])
            else:
                nt.links.new(it.outputs["Color"], b.inputs["Base Color"])
        if "rough" in maps:
            ir = nt.nodes.new("ShaderNodeTexImage")
            ir.image = bpy.data.images.load(maps["rough"], check_existing=True)
            ir.image.colorspace_settings.name = "Non-Color"
            nt.links.new(vec, ir.inputs["Vector"])
            mr = nt.nodes.new("ShaderNodeMath"); mr.operation = "MULTIPLY"
            mr.inputs[1].default_value = rough_mul if rough_mul is not None else 1.0
            mr.use_clamp = True
            nt.links.new(ir.outputs["Color"], mr.inputs[0])
            if rough_mul is not None:
                nt.links.new(mr.outputs[0], b.inputs["Roughness"])
        if "nor" in maps and nor > 0:
            iN = nt.nodes.new("ShaderNodeTexImage")
            iN.image = bpy.data.images.load(maps["nor"], check_existing=True)
            iN.image.colorspace_settings.name = "Non-Color"
            nt.links.new(vec, iN.inputs["Vector"])
            nm = nt.nodes.new("ShaderNodeNormalMap")
            nm.inputs["Strength"].default_value = nor
            nt.links.new(iN.outputs["Color"], nm.inputs["Color"])
            nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    elif bump_noise:
        nz = nt.nodes.new("ShaderNodeTexNoise")
        nz.inputs["Scale"].default_value = 40.0
        nz.inputs["Detail"].default_value = 8.0
        nt.links.new(vec, nz.inputs["Vector"])
        bp = nt.nodes.new("ShaderNodeBump")
        bp.inputs["Strength"].default_value = bump_noise
        bp.inputs["Distance"].default_value = 0.002
        nt.links.new(nz.outputs["Fac"], bp.inputs["Height"])
        nt.links.new(bp.outputs["Normal"], b.inputs["Normal"])
    return m


def _tinted(nt, img_node, col, strength=0.6):
    """Цветът от снимките × яркостта на текстурата (нормализирана към 1). strength 0 → плосък цвят."""
    bw = nt.nodes.new("ShaderNodeRGBToBW")
    nt.links.new(img_node.outputs["Color"], bw.inputs["Color"])
    avg = _img_lum(img_node.image)
    m1 = nt.nodes.new("ShaderNodeMath"); m1.operation = "MULTIPLY"; m1.inputs[1].default_value = 1.0 / max(avg, 0.03)
    nt.links.new(bw.outputs[0], m1.inputs[0])
    # 1 + (norm - 1) * strength
    m2 = nt.nodes.new("ShaderNodeMath"); m2.operation = "MULTIPLY_ADD"
    m2.inputs[1].default_value = strength; m2.inputs[2].default_value = 1.0 - strength
    nt.links.new(m1.outputs[0], m2.inputs[0])
    mx = nt.nodes.new("ShaderNodeMix"); mx.data_type = "RGBA"; mx.blend_type = "MULTIPLY"
    mx.inputs["Factor"].default_value = 1.0
    mx.inputs[6].default_value = (col[0], col[1], col[2], 1)
    nt.links.new(m2.outputs[0], mx.inputs[7])
    return mx.outputs[2]


def _img_lum(img):
    try:
        import numpy as np
        w, h = img.size
        px = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        px = px.reshape(-1, 4)[::53, :3]
        return float((px * np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)).sum(axis=1).mean())
    except Exception:
        return 0.5


def _img_mean(img):
    try:
        import numpy as np
        w, h = img.size
        px = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        px = px.reshape(-1, 4)[::97, :3]
        return float(px.mean())
    except Exception:
        return 0.5


def tiles(name, size=(1.20, 0.60), color="#b8b3ac", grout="#8f8a84", grout_w=0.003, rough=0.35,
          var=0.06, stagger=0.0, tex=None, tex_tile=2.0, nor=0.25, tex_mix=0.25):
    """Плочки (гранитогрес/фаянс) – процедурни фуги в метри (UV в метри) + лек шум/текстура от Poly Haven."""
    m, new = _new_mat(name)
    if not new:
        return m
    nt = m.node_tree
    b = _bsdf(m)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    br = nt.nodes.new("ShaderNodeTexBrick")
    br.offset = stagger
    br.offset_frequency = 2
    br.squash = 1.0
    br.inputs["Scale"].default_value = 1.0
    br.inputs["Brick Width"].default_value = size[0]
    br.inputs["Row Height"].default_value = size[1]
    br.inputs["Mortar Size"].default_value = grout_w
    br.inputs["Mortar Smooth"].default_value = 0.2
    c = hexcol(color)
    c1 = tuple(min(1, x * (1 + var)) for x in c[:3]) + (1,)
    c2 = tuple(x * (1 - var) for x in c[:3]) + (1,)
    br.inputs["Color1"].default_value = c1
    br.inputs["Color2"].default_value = c2
    br.inputs["Mortar"].default_value = hexcol(grout)
    nt.links.new(tc.outputs["UV"], br.inputs["Vector"])
    base = br.outputs["Color"]
    if tex:
        maps = ph_tex(tex)
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (1 / tex_tile,) * 3
        nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])
        if "diff" in maps:
            it = nt.nodes.new("ShaderNodeTexImage")
            it.image = bpy.data.images.load(maps["diff"], check_existing=True)
            nt.links.new(mp.outputs["Vector"], it.inputs["Vector"])
            lum = _tinted(nt, it, (1, 1, 1), tex_mix)
            mx = nt.nodes.new("ShaderNodeMix"); mx.data_type = "RGBA"; mx.blend_type = "MULTIPLY"
            mx.inputs["Factor"].default_value = 1.0
            nt.links.new(base, mx.inputs[6])
            nt.links.new(lum, mx.inputs[7])
            base = mx.outputs[2]
        if "nor" in maps and nor > 0:
            iN = nt.nodes.new("ShaderNodeTexImage")
            iN.image = bpy.data.images.load(maps["nor"], check_existing=True)
            iN.image.colorspace_settings.name = "Non-Color"
            nt.links.new(mp.outputs["Vector"], iN.inputs["Vector"])
            nm = nt.nodes.new("ShaderNodeNormalMap"); nm.inputs["Strength"].default_value = nor
            nt.links.new(iN.outputs["Color"], nm.inputs["Color"])
            bp = nt.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = 0.6
            bp.inputs["Distance"].default_value = 0.002; bp.invert = True
            nt.links.new(br.outputs["Fac"], bp.inputs["Height"])
            nt.links.new(nm.outputs["Normal"], bp.inputs["Normal"])
            nt.links.new(bp.outputs["Normal"], b.inputs["Normal"])
    else:
        bp = nt.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = 0.6
        bp.inputs["Distance"].default_value = 0.002; bp.invert = True
        nt.links.new(br.outputs["Fac"], bp.inputs["Height"])
        nt.links.new(bp.outputs["Normal"], b.inputs["Normal"])
    nt.links.new(base, b.inputs["Base Color"])
    # фугите – по-грапави
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["To Min"].default_value = 0.85
    mr.inputs["To Max"].default_value = rough
    nt.links.new(br.outputs["Fac"], mr.inputs["Value"])
    inv = nt.nodes.new("ShaderNodeMath"); inv.operation = "SUBTRACT"; inv.inputs[0].default_value = 1.0
    nt.links.new(br.outputs["Fac"], inv.inputs[1])
    nt.links.new(inv.outputs[0], mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], b.inputs["Roughness"])
    return m


def thin_glass(name, tint="#ffffff", refl=1.0, rough=0.0):
    """Архитектурно стъкло: пропуска светлината (и сенчестите лъчи), с отражения по Френел.
    Бързо и без черни стаи – за всички прозорци, врати и парапети."""
    m, new = _new_mat(name)
    if not new:
        return m
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    tr.inputs["Color"].default_value = hexcol(tint)
    gl = nt.nodes.new("ShaderNodeBsdfGlossy")
    gl.inputs["Roughness"].default_value = rough
    fr = nt.nodes.new("ShaderNodeFresnel")
    fr.inputs["IOR"].default_value = 1.52
    mul = nt.nodes.new("ShaderNodeMath"); mul.operation = "MULTIPLY"; mul.inputs[1].default_value = refl
    nt.links.new(fr.outputs[0], mul.inputs[0])
    lp = nt.nodes.new("ShaderNodeLightPath")
    # сенчестите лъчи минават свободно
    mx2 = nt.nodes.new("ShaderNodeMath"); mx2.operation = "SUBTRACT"
    nt.links.new(mul.outputs[0], mx2.inputs[0]); nt.links.new(lp.outputs["Is Shadow Ray"], mx2.inputs[1])
    mx2.use_clamp = True
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(mx2.outputs[0], mix.inputs[0])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(gl.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs[0])
    m.blend_method = "BLEND" if hasattr(m, "blend_method") else None
    return m


def emission(name, color="#fff3dd", strength=10.0):
    m, new = _new_mat(name)
    if not new:
        return m
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    e = nt.nodes.new("ShaderNodeEmission")
    e.inputs["Color"].default_value = hexcol(color) if isinstance(color, str) else color
    e.inputs["Strength"].default_value = strength
    nt.links.new(e.outputs[0], out.inputs[0])
    return m


def mineral_finish(name, color, texture, tile, grain, normal, variation):
    """Минерална повърхност с фина структура и меки разлики в оттенъка при съхнене."""
    mat = pbr(name, color, .94, tex=texture, tile=tile, nor=normal, tex_mix=grain)
    tree = mat.node_tree
    color_input = _bsdf(mat).inputs["Base Color"]
    if not color_input.links or tree.nodes.get("Mineral variation"):
        return mat
    source = color_input.links[0].from_socket
    geometry = tree.nodes.new("ShaderNodeNewGeometry")
    noise = tree.nodes.new("ShaderNodeTexNoise")
    noise.name = "Mineral variation"
    noise.inputs["Scale"].default_value = 1.18
    noise.inputs["Detail"].default_value = 5.2
    noise.inputs["Roughness"].default_value = .66
    noise.inputs["Distortion"].default_value = .34
    tree.links.new(geometry.outputs["Position"], noise.inputs["Vector"])
    tone = tree.nodes.new("ShaderNodeMath")
    tone.operation = "MULTIPLY_ADD"
    tone.inputs[1].default_value = variation
    tone.inputs[2].default_value = 1 - variation / 2
    tree.links.new(noise.outputs["Fac"], tone.inputs[0])
    mix = tree.nodes.new("ShaderNodeVectorMath")
    mix.operation = "SCALE"
    tree.links.new(source, mix.inputs[0])
    tree.links.new(tone.outputs[0], mix.inputs["Scale"])
    tree.links.new(mix.outputs[0], color_input)
    return mat


# Библиотека: име → функция, която създава материала. Всички модули ползват САМО тези имена
# (новите материали се добавят тук с префикс на модула, напр. 'apt_...', ако са специфични).
LIB = {
    # --- шпакловка и замазка, отделно от настилките и латекса
    "bds_wall":         lambda n: mineral_finish(n, "#ddd9d2", "plastered_wall", 2.45, .68, .47, .24),
    "bds_ceiling":      lambda n: mineral_finish(n, "#e1ded7", "plastered_wall", 2.90, .28, .26, .12),
    "bds_floor":        lambda n: mineral_finish(n, "#a9a7a3", "brushed_concrete", 3.10, .78, .68, .31),
    "bds_reveal":       lambda n: mineral_finish(n, "#eeeae3", "plastered_wall", 1.75, .41, .32, .14),
    # --- интериор
    "wall_white":       lambda n: pbr(n, "#ece8e2", rough=0.88, bump_noise=0.04),
    "ceiling_white":    lambda n: pbr(n, "#f1efeb", rough=0.92),
    "tile_grey_floor":  lambda n: tiles(n, (1.20, 0.60), "#bdb8b1", "#8e8983", 0.004, rough=0.32, var=0.05, tex="concrete_floor_02", tex_tile=2.4, nor=0.15),
    "tile_beige_floor": lambda n: tiles(n, (1.20, 0.60), "#dacfbf", "#ab9f8e", 0.004, rough=0.30, var=0.05, tex="concrete_floor_02", tex_tile=2.4, nor=0.12),
    "tile_bath_wall":   lambda n: tiles(n, (0.60, 0.30), "#e6ded2", "#cfc5b6", 0.002, rough=0.18, var=0.03),
    "laminate_oak":     lambda n: pbr(n, "#b38d64", rough=0.45, tex="laminate_floor_02", tile=2.0, nor=0.4, rough_mul=0.8),
    "oak":              lambda n: pbr(n, "#b98d5c", rough=0.42, tex="oak_veneer_01", tile=1.2, nor=0.3, rough_mul=0.75),
    "lacquer_white":    lambda n: pbr(n, "#f2f0eb", rough=0.32, coat=0.15),
    "stone_beige":      lambda n: pbr(n, "#d9c8b0", rough=0.28, tex="marble_01", tile=1.5, nor=0.1),
    "fabric_linen":     lambda n: pbr(n, "#cbbfae", rough=0.9, tex="rough_linen", tile=0.5, nor=0.6, sheen=0.4),
    "fabric_boucle":    lambda n: pbr(n, "#e0d9cc", rough=0.95, tex="rough_linen", tile=0.25, nor=0.9, sheen=0.6),
    "rug_jute":         lambda n: pbr(n, "#c6a982", rough=0.95, tex="rough_linen", tile=0.12, nor=1.0, sheen=0.2),
    "door_anthracite":  lambda n: pbr(n, "#38393c", rough=0.5, metal=0.1),
    "door_grey":        lambda n: pbr(n, "#8d8e8e", rough=0.45),
    "door_white":       lambda n: pbr(n, "#f0eee9", rough=0.35, coat=0.1),
    "steel_brushed":    lambda n: pbr(n, "#c4c6c8", rough=0.28, metal=1.0, aniso=0.6),
    "chrome":           lambda n: pbr(n, "#e8e8e8", rough=0.05, metal=1.0),
    "metal_black":      lambda n: pbr(n, "#121212", rough=0.45, metal=0.6),
    "brass":            lambda n: pbr(n, "#c9a86a", rough=0.3, metal=1.0),
    "ceramic_white":    lambda n: pbr(n, "#f4f4f2", rough=0.08, coat=0.5),
    "mirror":           lambda n: pbr(n, "#ffffff", rough=0.0, metal=1.0),
    "tv_screen":        lambda n: pbr(n, "#050505", rough=0.06, coat=1.0),
    "plastic_black":    lambda n: pbr(n, "#151515", rough=0.4),
    "lampshade_linen":  lambda n: pbr(n, "#e9dcc5", rough=0.9, tex="rough_linen", tile=0.3, transmission=0.0, sss=0.3),
    "led_warm":         lambda n: emission(n, "#ffd9a8", 6.0),
    "light_white":      lambda n: emission(n, "#fff1df", 12.0),
    "glass":            lambda n: thin_glass(n),
    "glass_railing":    lambda n: thin_glass(n, "#eef6f3", 1.0),
    "glass_frosted":    lambda n: thin_glass(n, "#f4f4f4", 0.6, 0.25),
    # --- фасада и конструкция
    "stucco_beige":     lambda n: pbr(n, "#d4b493", rough=0.9, tex="white_stucco", tile=2.0, nor=0.35),
    "stucco_taupe":     lambda n: pbr(n, "#8a6a53", rough=0.88, tex="white_stucco", tile=2.0, nor=0.35),
    "stucco_white":     lambda n: pbr(n, "#e9e6e0", rough=0.9, tex="white_stucco", tile=2.0, nor=0.35),
    "travertine":       lambda n: pbr(n, "#d2c3a8", rough=0.6, tex="large_sandstone_blocks", tile=2.4, nor=0.5),
    "window_frame":     lambda n: pbr(n, "#292d31", rough=.32, metal=.44, coat=.20),
    "garage_door":      lambda n: pbr(n, "#2c2e31", rough=0.42, metal=0.45),
    "metal_coping":     lambda n: pbr(n, "#6b6d70", rough=0.4, metal=0.7),
    "concrete":         lambda n: pbr(n, "#a9a59f", rough=0.85, tex="concrete_floor_02", tile=3.0, nor=0.4),
    "roof_membrane":    lambda n: pbr(n, "#5a5b5d", rough=0.8, tex="concrete_floor_02", tile=4.0, nor=0.3),
    # --- терен
    "asphalt":          lambda n: pbr(n, "#4b4c4e", rough=0.85, tex="asphalt_02", tile=4.0, nor=0.6),
    "pavers_grey":      lambda n: pbr(n, "#9c9893", rough=0.8, tex="interlocking_concrete_pavers", tile=1.6, nor=0.8),
    "curb":             lambda n: pbr(n, "#b8b4ad", rough=0.8, tex="concrete_floor_02", tile=1.5, nor=0.5),
    "grass":            lambda n: pbr(n, "#5e7a3a", rough=0.95, tex="leafy_grass", tile=2.0, nor=0.8),
    "soil":             lambda n: pbr(n, "#5a4634", rough=0.95, tex="forrest_sand_01", tile=2.0, nor=0.6),
}


def mat(name):
    """Материал от библиотеката LIB (създава се веднъж). Непознато име → грешка (без тихи заместители)."""
    m = bpy.data.materials.get(name)
    if m is not None:
        return m
    if name not in LIB:
        raise KeyError("Няма материал '%s' в common.LIB" % name)
    return LIB[name](name)


def assign(obj, m):
    obj.data.materials.clear()
    obj.data.materials.append(mat(m) if isinstance(m, str) else m)
    return obj


# ---------------------------------------------------------------- светлини
def light(name, kind="AREA", loc=(0, 0, 0), rot=(0, 0, 0), energy=100.0, color=None, size=0.5,
          size_y=None, c=None, portal=False, spot_size=None, temp=None, shadow_soft=None):
    ld = bpy.data.lights.new(name, kind)
    ld.energy = energy
    if temp:
        ld.color = kelvin(temp)[:3]
    elif color:
        ld.color = (hexcol(color) if isinstance(color, str) else color)[:3]
    if kind == "AREA":
        ld.shape = "RECTANGLE" if size_y else "SQUARE"
        ld.size = size
        if size_y:
            ld.size_y = size_y
        if portal:
            try:
                ld.cycles.is_portal = True
            except Exception:
                pass
    elif kind in ("POINT", "SPOT"):
        ld.shadow_soft_size = shadow_soft if shadow_soft is not None else size
        if kind == "SPOT" and spot_size:
            ld.spot_size = math.radians(spot_size)
            ld.spot_blend = 0.6
    elif kind == "SUN":
        ld.angle = math.radians(shadow_soft if shadow_soft is not None else 0.6)
    ob = bpy.data.objects.new(name, ld)
    ob.location = loc
    ob.rotation_euler = tuple(math.radians(a) for a in rot)
    (coll(c) if isinstance(c, str) else (c or bpy.context.scene.collection)).objects.link(ob)
    return ob


def portal(name, x0, x1, y0, y1, z0, z1, inward=(0, 1, 0), c="PORTALS"):
    """Портал (Cycles) в отвор на прозорец – насочва светлината на небето навътре.
    Подава се правоъгълникът на отвора (едната от осите x/y е с нулева дебелина) и посоката навътре."""
    cx, cy, cz = (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2
    w = max(abs(x1 - x0), abs(y1 - y0)); h = abs(z1 - z0)
    ob = light(name, "AREA", (cx, cy, cz), (0, 0, 0), 1.0, size=w, size_y=h, c=c, portal=True)
    d = Vector(inward).normalized()
    # светлината на AREA гледа по -Z на обекта → обръщаме -Z към вътрешността
    ob.rotation_euler = (-d).to_track_quat("Z", "Y").to_euler()
    return ob


# ---------------------------------------------------------------- рендер
def setup_cycles(samples=64, res=(2048, 1024), threads=None, denoise=True, adaptive=0.02, bounces=None):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    c = sc.cycles
    c.device = "CPU"
    c.samples = samples
    c.use_adaptive_sampling = True
    c.adaptive_threshold = adaptive
    c.use_denoising = denoise
    try:
        c.denoiser = "OPENIMAGEDENOISE"
    except Exception:
        pass
    b = bounces or {}
    c.max_bounces = b.get("total", 10)
    c.diffuse_bounces = b.get("diffuse", 5)
    c.glossy_bounces = b.get("glossy", 4)
    c.transmission_bounces = b.get("transmission", 8)
    c.transparent_max_bounces = b.get("transparent", 16)
    c.sample_clamp_indirect = b.get("clamp", 8.0)
    c.caustics_reflective = False
    c.caustics_refractive = False
    c.blur_glossy = 1.0
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    if threads:
        sc.render.threads_mode = "FIXED"
        sc.render.threads = threads
    else:
        sc.render.threads_mode = "AUTO"
    sc.view_settings.view_transform = "AgX"
    try:
        sc.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        pass
    sc.render.image_settings.file_format = "JPEG"
    sc.render.image_settings.quality = 90
    return sc


def pano_camera(name="PANO", loc=(0, 0, 1.6)):
    """Равноправоъгълна 360° камера. ВСИЧКИ панорами са с една и съща ориентация:
    rotation = (90°, 0, 0) → центърът на картината гледа към +Y (навътре в сградата / на север)."""
    cd = bpy.data.cameras.new(name)
    cd.type = "PANO"
    try:
        cd.panorama_type = "EQUIRECTANGULAR"
    except Exception:
        cd.cycles.panorama_type = "EQUIRECTANGULAR"
    cd.clip_start = 0.05
    cd.clip_end = 2000
    ob = bpy.data.objects.new(name, cd)
    ob.location = loc
    ob.rotation_euler = (math.pi / 2, 0, 0)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.scene.camera = ob
    return ob


def persp_camera(name="CAM", loc=(0, -10, 1.6), look_at=(0, 0, 1.6), lens=24):
    cd = bpy.data.cameras.new(name)
    cd.lens = lens
    cd.clip_start = 0.05
    cd.clip_end = 2000
    ob = bpy.data.objects.new(name, cd)
    ob.location = loc
    d = Vector(look_at) - Vector(loc)
    ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(ob)
    return ob


def render_to(path, camera=None):
    sc = bpy.context.scene
    if camera is not None:
        sc.camera = camera
    os.makedirs(os.path.dirname(path), exist_ok=True)
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return path


def quick_world(strength=1.0):
    """Временно небе за тестове на отделен модул (истинското е в build_site.py)."""
    sc = bpy.context.scene
    w = bpy.data.worlds.get("TEST_WORLD") or bpy.data.worlds.new("TEST_WORLD")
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
    sky = nt.nodes.new("ShaderNodeTexSky")
    try:
        sky.sky_type = "MULTIPLE_SCATTERING"
    except Exception:
        pass
    try:
        sky.sun_elevation = math.radians(38)
        sky.sun_rotation = math.radians(200)  # приблизително; истинското небе е в build_site.py
    except Exception:
        pass
    bg.inputs["Strength"].default_value = strength
    nt.links.new(sky.outputs[0], bg.inputs[0])
    nt.links.new(bg.outputs[0], out.inputs[0])
    if not bpy.data.objects.get("TEST_SUN"):
        light("TEST_SUN", "SUN", (0, 0, 30), (50, 0, -20), 3.5, temp=5600, shadow_soft=0.8)  # слънце от юг-югозапад, кота 40°
    return w


def save(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=path, compress=True)
