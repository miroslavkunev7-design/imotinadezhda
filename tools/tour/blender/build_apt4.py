"""
Апартамент 4, тип Б, F2 на +6,50 м.

Разпределение от mobile/nc-shumen/sheet-2.png (типовите етажи са еднакви).
Оста Y започва от южната фасада на спалните. Дневната излиза с 1,65 м
напред. Двата отвора към балкона са част от build_structure, а входната
врата е в build_core. Мерките на отворите са проектни, преди обличане.

Ред за сглобяване: build_structure, build_core, build_apt3, build_apt4.
build(bds=True) оставя преградите, замазката и изводите за инсталациите.
В стандартния режим модулите споделят геометрия с тип А. След общото
осветление извикай fill_lights(bds=...) в същия режим. Контактите и
точните височини на изводите са илюстративни без инсталационен проект.
"""
import math
import bpy
from mathutils import Vector

import common as C
import build_apt3 as A
from bds import Outlets

P = "APT4_F2_"
F = C.LEVEL["F2"]
ZS, ZC = F - 0.02, F + C.CLEAR
EYE = F + C.EYE_IN
NODES = {
    "a4_entry": (10.49, 4.93),
    "a4_hall": (8.18, 5.03),
    "a4_kitchen": (5.42, 3.86),
    "a4_living": (6.38, 0.56),
    "a4_bed1": (8.61, 3.37),
    "a4_balcony": (8.72, -0.83),
    "a4_bed2": (11.41, 2.85),
    "a4_bath": (12.57, 5.31),
    "a4_utility": (5.12, 5.55),
}

# Чисти размери в метри. Всяко помещение има един или два неприпокриващи
# се правоъгълника (X0, X1, Y0, Y1). Праговете не участват в светлите площи.
ROOMS = {
    "hall": [(6.30, 11.85, 4.55, 6.05)],
    "utility": [(4.00, 6.18, 5.15, 6.05)],
    "living": [(4.00, 7.40, -1.30, 4.43), (4.00, 6.18, 4.43, 5.03)],
    "balcony": [(7.75, 10.88, -1.55, 0.00)],
    "bed1": [(7.52, 10.63, 0.35, 4.43)],
    "bed2": [(10.75, 13.85, 0.35, 4.08), (10.75, 11.85, 4.08, 4.43)],
    "bath": [(11.97, 13.85, 4.20, 6.05)],
}

# Ос на стената, средно лице, център на прохода по оста, ширина на отвора,
# посока на пантата по оста, отваряне напречно.
DOORS = {
    "living": ("x", 4.49, 6.85, 0.90, +1, -1),
    "bed1": ("x", 4.49, 8.55, 0.90, -1, -1),
    "bed2": ("x", 4.49, 11.30, 0.90, -1, -1),
    "bath": ("y", 11.91, 5.55, 0.80, +1, +1),
    "utility": ("y", 6.24, 5.60, 0.80, +1, -1),
}

# Ос на преградата, начало, край, близко лице, далечно лице, отвори.
PARTITIONS = [
    ("x", 4.00, 6.18, 5.03, 5.15, []),
    ("y", 4.43, 6.05, 6.18, 6.30, ["utility"]),
    ("x", 6.30, 11.85, 4.43, 4.55, ["living", "bed1", "bed2"]),
    ("y", 0.35, 4.43, 7.40, 7.52, []),
    ("y", 0.35, 4.43, 10.63, 10.75, []),
    ("x", 11.97, 13.85, 4.08, 4.20, []),
    ("y", 4.08, 6.05, 11.85, 11.97, ["bath"]),
]


def plan_areas():
    """Проверка спрямо таблицата в лист 2. Размерите са в цели сантиметри."""
    result = {}
    for key, rects in ROOMS.items():
        area = sum(round((x1 - x0) * 100) * round((y1 - y0) * 100) for x0, x1, y0, y1 in rects)
        result[key] = ((area + 50) // 100) / 100
    return result


SOFA_L = (4.03, 4.93, -1.16, 1.40)
SOFA_R = (4.03, 6.00, -1.16, -0.40)
DINING = (6.04, 2.49)
TWIN_Y = (2.13, 3.60)


def _chairs():
    x, y = DINING
    for angle in (45, 135, 225, 315):
        a = math.radians(angle)
        yield x + 0.56 * math.cos(a), y + 0.56 * math.sin(a), angle + 90


def furniture_specs():
    """Хоризонтални контури за движение. Вратите имат отделни подвижни оси."""
    items = {
        "hall_cupboard": (7.52, 9.60, 5.62, 6.05),
        "hall_hook": (6.67, 6.73, 5.95, 6.05),
        "bed1_curt_l": (7.57, 7.8, .50, .62), "bed1_curt_r": (10.39, 10.61, .50, .62),
        "bed2_curt_l": (11.32, 11.54, .50, .62), "bed2_curt_r": (13.55, 13.77, .50, .62),
        "living_sheer": (6.71, 7.35, -1.28, -1.18), "bath_rail": (11.97, 12.05, 4.44, 4.96),
        "utility_washer": (4.00, 4.67, 5.18, 6.02),
        "kitchen_west": (4.00, 4.64, 2.61, 4.41),
        "kitchen_north": (4.00, 6.18, 4.41, 5.03),
        "sofa_long": SOFA_L,
        "sofa_return": SOFA_R,
        "coffee": (5.32, 5.92, 0.03, 0.93),
        "console": (7.01, 7.40, -0.20, 1.40),
        "bed1_double": (8.60, 10.63, 1.14, 2.98),
        "bed1_table_south": (10.22, 10.63, 0.65, 1.07),
        "bed1_table_north": (10.22, 10.63, 3.05, 3.47),
        "bed1_wardrobe": (9.13, 10.63, 3.80, 4.43),
        "bed1_cupboard": (7.52, 7.95, 3.05, 4.43),
        "bed1_console": (7.52, 7.92, 1.05, 3.05),
        "bed2_nightstand": (13.49, 13.84, 1.10, 1.63),
        "bed2_wardrobe": (10.75, 11.28, 0.35, 2.35),
        "bed2_desk": (11.85, 13.35, 0.36, 0.85),
        "bath_vanity": (12.02, 12.84, 4.20, 4.70),
        "bath_wc": (13.19, 13.85, 5.35, 5.75),
    }
    for i, y in enumerate(TWIN_Y):
        items["bed2_twin%d" % i] = (11.82, 13.85, round(y - 0.47, 2), round(y + 0.47, 2))
    specs = [{"name": "a4_" + name, "rect": list(rect)} for name, rect in items.items()]
    x, y = DINING
    r = round(0.45 * math.sqrt(2), 3)
    specs.append({"name": "a4_dining", "poly": [[round(x - r, 3), y], [x, round(y - r, 3)],
                                                [round(x + r, 3), y], [x, round(y + r, 3)]]})
    for i, (x, y, _) in enumerate(_chairs()):
        specs.append({"name": "a4_chair%d" % i, "circle": [round(x, 3), round(y, 3), 0.32]})
    specs.append({"name": "a4_bed2_chair", "circle": [12.60, 1.02, 0.32]})
    specs.append({"name": "a4_bath_shower", "poly": [[12.95, 4.20], [13.85, 4.20],
                                                       [13.85, 5.10], [13.40, 5.10], [12.95, 4.65]]})
    return specs


def _col(name):
    return C.coll("APT4_" + name, "APT4")


def _reset():
    root = C.coll("APT4")
    for ob in list(root.all_objects):
        data = ob.data
        bpy.data.objects.remove(ob, do_unlink=True)
        if data and not data.users:
            if isinstance(data, bpy.types.Mesh):
                bpy.data.meshes.remove(data)
            elif isinstance(data, bpy.types.Light):
                bpy.data.lights.remove(data)


def _materials():
    C.pbr("APT4_sage", "#9aa28a", rough=0.92, tex="rough_linen", tile=0.18,
          nor=0.78, sheen=0.6, tex_mix=0.45)
    C.pbr("APT4_clay", "#b48775", rough=0.89, tex="rough_linen", tile=0.20,
          nor=0.7, sheen=0.5, tex_mix=0.4)
    C.pbr("APT4_linen", "#d9cdb5", rough=0.87, tex="rough_linen", tile=0.30,
          nor=0.55, sheen=0.35, tex_mix=0.4)
    C.pbr("APT4_walnut", "#a77853", rough=0.47, tex="natural_walnut_veneer",
          tile=1.5, nor=0.30, rough_mul=0.85)
    C.pbr("APT4_claypaint", "#d1b4a1", rough=0.9, tex="white_stucco", tile=2,
          nor=0.14, tex_mix=0.25)
    C.pbr("APT4_mist", "#b9c3bc", rough=0.92, tex="white_stucco", tile=1.8,
          nor=0.15, tex_mix=0.25)
    C.tiles("APT4_tile", (1.20, 0.60), "#dfd6c6", "#bdb3a3", 0.002, rough=0.42,
            var=0.035, tex="concrete_floor_02", tex_tile=2.2, nor=0.12, tex_mix=0.24)
    C.tiles("APT4_stone", (1.20, 0.60), "#ddd8d1", "#c8c0b7", 0.002, rough=0.35,
            var=0.02, tex="marble_01", tex_tile=1.85, nor=0.12, tex_mix=0.35)
    A._art("APT4_print")
    A._art("APT4_print_blue")


def _linked_set(source, dest, label, offset, scale=(1, 1, 1), include=None):
    """Мащабът се прилага на ниво група, за да запази локалните оси на мебелите."""
    source = bpy.data.collections[source]
    group = A.group(P + label, [], offset, c=dest)
    group.scale = scale
    copies = {}
    for ob in source.objects:
        if include and not include(ob.name):
            continue
        linked = ob.copy()
        linked.name = ob.name.replace(A.P, P, 1)
        dest.objects.link(linked)
        copies[ob] = linked
    for original, linked in copies.items():
        linked.parent = copies.get(original.parent, group)
    return group


def _local(c, name, x, y, angle, make):
    """Локална система за мебел, която в библиотеката се изгражда по ос Y."""
    previous = set(c.objects)
    make()
    objects = [ob for ob in c.objects if ob not in previous and ob.parent is None]
    return A.group(P + name, objects, (x, y, 0), angle, c)


def door_specs():
    """Панти и оси на дръжките в световни координати при затворено крило."""
    return {"a4_" + name: A.interior_door_spec(P, name, params) for name, params in DOORS.items()}


def set_door(name, fraction):
    """Отваряне от 0 до 1. При БДС липсва крило."""
    key = name if name.startswith("a4_") else "a4_" + name
    spec = door_specs()[key]
    leaf = bpy.data.objects.get(spec["node"])
    if leaf is not None:
        leaf.rotation_euler.z = math.radians(spec["degrees"]) * max(0, min(1, fraction))


def _shell(bds):
    c = _col("ARCH")
    blocks, skirt, passages = [], [], {}
    for axis, lo, hi, a, b, doors in PARTITIONS:
        openings = []
        for dn in doors:
            door_axis, center, u, w, *_ = DOORS[dn]
            left, right = u - w / 2, u + w / 2
            assert door_axis == axis and abs(center - (a + b) / 2) < 1e-5 and lo <= left < right <= hi
            openings.append((left, right, ZS, F + 2.10))
            passages[dn] = (left, right, a, b) if axis == "x" else (a, b, left, right)
        for x0, x1, z0, z1 in C._wall_pieces(lo, hi, ZS, ZC, openings):
            blocks.append((x0, x1, a, b, z0, z1) if axis == "x" else (a, b, x0, x1, z0, z1))
            if z0 == ZS and not bds:
                skirt.append((axis, a, x0, x1, -1))
                if b not in (4.20, 11.97):  # Без перваз по вътрешните стени на банята.
                    skirt.append((axis, b, x0, x1, 1))
    walls = A.boxes(P + "partitions", blocks, ["bds_wall" if bds else "wall_white"], c)
    C.tag(walls, proxy=True, level="F2", kind="wall")
    # Настилка на балкона и външни прагове в build_structure и build_core.
    floors = {}
    for room, rects in ROOMS.items():
        if room == "balcony":
            continue
        if bds:
            material = "bds_floor"
        elif room == "bath":
            material = "APT3_tile_bath_floor"
        elif room.startswith("bed"):
            material = "laminate_oak"
        else:
            material = "APT4_tile"
        floors.setdefault(material, []).extend(rects)
        if room in passages:
            floors[material].append(passages[room])
    for material, rectangles in floors.items():
        floor = A.boxes(P + "floor_" + material, [(*rect, ZS, F) for rect in rectangles], [material], c)
        C.tag(floor, proxy=True, level="F2", kind="floor")
    if bds:
        return
    for door in DOORS:
        A.make_interior_door(P, door, DOORS[door], c)
    skirt += [("x", -1.30, 4.00, 7.40, 1),
              ("y", 7.40, -1.30, -1.15, -1), ("y", 7.40, -0.35, 0.35, -1),
              ("x", 0.35, 7.52, 8.02, 1), ("x", 0.35, 8.82, 10.63, 1),
              ("x", 0.35, 10.75, 13.85, 1),
              ("x", 6.05, 4.00, 9.90, -1), ("x", 6.05, 10.90, 11.85, -1),
              ("y", 4.00, -1.30, 6.05, 1), ("y", 13.85, 0.35, 4.08, -1)]
    A.boxes(P + "skirting", A._skirt_segs(skirt, None), ["APT3_skirt_white"], c, bev=0.002)
    thresholds = []
    for key in ("bed1", "bed2", "bath"):
        x0, x1, y0, y1 = passages[key]
        if key == "bath":
            x0, x1 = x0 + 0.02, x0 + 0.05
        else:
            y0, y1 = y1 - 0.05, y1 - 0.02
        thresholds.append((x0, x1, y0, y1, F, F + 0.003))
    A.boxes(P + "thresholds", thresholds, ["APT3_alu"], c, bev=0.001)


def _outlets():
    b = Outlets(P, _col("BDS"), F)
    # ВиК на уредите от чертежа. Бойлер и пералня са на западната стена.
    b.plumbing(5.08, 5.03, "S", "sink")
    b.plumbing(4.00, 5.60, "E", "washer")
    b.plumbing(4.00, 5.90, "E", "boiler")
    b.plumbing(12.43, 4.20, "N", "sink")
    b.plumbing(13.40, 4.20, "N", "shower")
    b.plumbing(13.85, 5.60, "W", "wc")
    b.drain(13.50, 4.55)
    b.drain(4.68, 5.60)
    # По една група за включване на всеки вход и изводите на тавана.
    for x, y, face in [(9.72, 6.05, "S"), (6.30, 4.96, "E"), (7.50, 4.55, "N"),
                       (9.17, 4.55, "N"), (10.63, 4.55, "N"), (11.85, 4.98, "W")]:
        b.switch(x, y, face)
    for x, y in [(6.94, 5.26), (8.86, 5.26), (10.94, 5.26), (5.03, 5.60),
                 (5.12, 4.12), (6.04, 2.49), (5.62, 0.48), (9.14, 2.04),
                 (12.33, 2.57), (12.89, 5.12)]:
        b.light(x, y)
    for x, y, face in [(9.72, 6.05, "S"), (4.00, 1.65, "E"), (7.40, 0.52, "W"),
                       (7.52, 2.06, "E"), (10.63, 0.86, "W"), (10.63, 3.26, "W"),
                       (13.85, 1.37, "W"), (13.85, 2.88, "W"), (11.45, 0.35, "N")]:
        b.socket(x, y, face)
    b.socket(4.00, 2.94, "E", h=1.10)
    b.socket(4.00, 4.10, "E", h=1.10)
    b.socket(4.00, 3.50, "E", count=1)
    b.socket(5.88, 5.03, "S", count=1)
    b.socket(4.00, 5.30, "E", h=1.08, count=1)
    b.socket(4.00, 5.30, "E", h=2.06, count=1)


def _print(name, x, y, angle, height, width, top, material, c):
    # Рамка, паспарту и платно с различно отместване на процедурния принт.
    half = width / 2
    pieces = [
        A.box(name + "_edge", -half, half, -0.035, 0, top - height, top,
              "APT4_walnut", c, bev=0.003),
        A.box(name + "_border", 0.012 - half, half - 0.012, -0.036, -0.034,
              top - height + 0.012, top - 0.012, "APT3_paper", c),
        A.box(name + "_canvas", 0.043 - half, half - 0.043, -0.037, -0.035,
              top - height + 0.043, top - 0.043, material, c),
    ]
    A.group(name, pieces, (x, y, F), angle, c)


def _curtains(name, x0, x1, c, seed, width=0.45):
    # Пердетата са дръпнати само в краищата, без да закриват прохода на терасата.
    A.curtain_track(name + "_track", "x", 0.44, x0, x1, c)
    for i, (start, end) in enumerate([(x0, x0 + width), (x1 - width, x1)]):
        A.curtain(name + "_sheer", "x", 0.44, start, end, F + 0.012, ZC - 0.022,
                  c=c, lam=0.078, amp=0.030, seed=seed + i)
        a, b = (start, start + 0.22) if i == 0 else (end - 0.22, end)
        A.curtain(name + "_linen", "x", 0.555, a, b, F + 0.012, ZC - 0.004,
                  m="APT4_linen", c=c, lam=0.096, amp=0.041, seed=seed + 2 + i)


def _wardrobe(name, x0, x1, y, depth, h, panels, mat, c):
    _local(c, name, x1, y, 180,
           lambda: A.wardrobe(P + name, 0, x1 - x0, 0, depth, F + h, panels, mat,
                              c, handle="bar", hand_mat="brass"))


def _entry():
    c = _col("HALL")
    # Шкаф от 2.08 м с дълбочина 40 см по северната стена.
    _wardrobe("hall_cupboard", 7.52, 9.60, 6.05, 0.40, 2.69, 4, "APT3_oak", c)
    A.box(P + "hall_wall", 6.50, 7.52, 6.039, 6.05, F, ZC, "APT4_mist", c)
    A.tall_mirror(P + "hall_mirror", 6.865, 7.47, F + 0.24, F + 2.14, 6.038, c, r=0.28)
    for z in (1.72, 1.36):
        A.tube(P + "coat_hook", [(6.70, 6.039, F + z), (6.70, 5.972, F + z),
                                 (6.70, 5.968, F + z + 0.03)], 0.011, "brass", c)
    A.box(P + "runner", 6.81, 10.77, 4.78, 5.56, F, F + 0.009, "APT3_rug_wool", c, bev=0.004)
    A.boxes(P + "runner_stripes",
            [(x, x + width, 4.79, 5.55, F + 0.009, F + 0.0093)
             for x, width in [(6.87, 0.017), (6.91, 0.008), (6.95, 0.005),
                              (10.62, 0.005), (10.65, 0.008), (10.69, 0.017)]],
            ["APT3_pillow_taupe"], c)
    _print(P + "hall_art", 9.77, 4.55, 180, 0.81, 0.62, 1.97, "APT4_print", c)
    # Домофон до входната врата.
    A.box(P + "entry_panel", 11.14, 11.33, 6.015, 6.05, F + 1.39, F + 1.54,
          "door_white", c, bev=0.006)
    A.box(P + "entry_screen", 11.16, 11.31, 6.013, 6.015, F + 1.43, F + 1.52,
          "APT3_glass_dark", c, bev=0.0007)
    for i, x in enumerate((7.50, 9.17, 10.63)):
        A.box(P + "switch%d" % i, x - 0.042, x + 0.042, 4.55, 4.562,
              F + 1.025, F + 1.11, "door_white", c, bev=0.003)
        A.box(P + "rocker%d" % i, x - 0.029, x + 0.029, 4.562, 4.568,
              F + 1.038, F + 1.097, "lacquer_white", c, bev=0.002)
    for i, x in enumerate([6.94, 8.86, 10.94]):
        A.flush_light(P + "hall_light%d" % i, x, 5.26, energy=12.0, d=0.29, c=c)


def _utility():
    c = _col("UTILITY")
    A.washer(P + "washer", (4.32, 5.60, F), 90, c)
    A.box(P + "laundry_top", 4.00, 4.67, 5.18, 6.02, F + 0.852, F + 0.885,
          "APT3_oak", c, bev=0.004)
    for i, z in enumerate([1.37, 1.82]):
        A.box(P + "laundry_shelf%d" % i, 4.00, 4.345, 5.18, 6.02,
              F + z - 0.025, F + z, "APT3_oak", c, bev=0.003)
    A.ph("wicker_basket_02", (4.20, 5.75, F + 1.37), -70, 0.85, c, name=P + "laundry_basket")
    for i in range(3):
        A.soft(P + "laundry_towel%d" % i,
               [(4.02, 4.343, 5.20, 5.49, F + 1.82 + i * 0.056, F + 1.876 + i * 0.056)],
               ["APT3_towel", "APT4_sage", "APT3_towel"][i], c, r=0.024, seg=3, sub=False)
    for i in range(2):
        A.dispenser(P + "soap%d" % i, 4.20, 5.31 + i * 0.12, F + 1.37, c,
                    h=0.25 - i * 0.04, r=0.046, m=["APT3_ceramic", "APT3_detergent"][i])
    # Хоризонтален бойлер над етажерката. Късите връзки са до задната стена.
    tank = A.cyl(P + "boiler", 0, 0, 0, 0.79, 0.223, "APT3_washer", c, seg=56, smooth=False)
    A.bevel(tank, 0.038, 4)
    tank.rotation_euler.x = -math.pi / 2
    tank.location = (4.248, 5.205, F + 2.295)
    A.boxes(P + "boiler_mounts",
            [(4.00, 4.12, y, y + 0.052, F + 2.16, F + 2.41) for y in [5.35, 5.80]],
            ["APT3_alu"], c, bev=0.003)
    A.box(P + "boiler_panel", 4.463, 4.477, 5.523, 5.677, F + 2.25, F + 2.34,
          "APT3_glass_dark", c, bev=0.006)
    A.box(P + "boiler_indicator", 4.477, 4.478, 5.577, 5.623, F + 2.28, F + 2.31,
          "APT3_display", c)
    for i, y in enumerate((5.86, 5.932)):
        A.tube(P + "boiler_pipe%d" % i,
               [(4.15, y, F + 2.11), (4.15, y, F + 1.94), (4.136, y, F + 1.923),
                (4.00, y, F + 1.923)], 0.010, "chrome", c)
    A.flush_light(P + "laundry_light", 5.03, 5.60, energy=13, d=0.25, temp=4600, c=c)


def _bath():
    c = _col("BATH")
    # Плочки 120×60 до тавана. Източната стена пази малкия прозорец от фасадата.
    tiles = [(11.97, 13.85, 4.20, 4.209, F, ZC),
             (11.97, 13.85, 6.041, 6.05, F, ZC)]
    _, _, u, w, *_ = DOORS["bath"]
    opening = (u - w / 2, u + w / 2, F, F + 2.10)
    for y0, y1, z0, z1 in C._wall_pieces(4.209, 6.041, F, ZC, [opening]):
        tiles.append((11.97, 11.979, y0, y1, z0, z1))
    window = (4.20, 4.80, F + 1.65, F + 2.25)
    for y0, y1, z0, z1 in C._wall_pieces(4.209, 6.041, F, ZC, [window]):
        tiles.append((13.841, 13.85, y0, y1, z0, z1))
    A.boxes(P + "bath_tile", tiles, ["APT4_stone"], c)
    # Отделни завъртания на комплектите запазват квадратна душ кабина,
    # кръгло огледало и реалната дълбочина на санитарните прибори.
    ax0, ax1, ay0, ay1 = A.BATH
    for group, ox, oy, pieces in [
        ("shower", 13.85 + ax0, 4.20 + ay1, ("shower_",)),
        ("toilet", 13.85 + ax0, 6.05 + ay0, ("wc",)),
        ("vanity", 12.43 + 1.92, 4.20 + ay1, ("vanity_", "mirror_", "bath_soap", "bath_plant")),
        ("rail", 11.97 + ax1, 4.20 + ay1, ("towel",)),
    ]:
        prefixes = tuple(A.P + part for part in pieces)
        _linked_set("APT3_BATH", c, group + "_set", (ox, oy, 0), (-1, -1, 1),
                    include=lambda name: name.startswith(prefixes))
    A.flush_light(P + "bath_light", 12.89, 5.12, energy=28, d=0.32, temp=4450, c=c)
    A.box(P + "mirror_light", 12.12, 12.74, 4.21, 4.26, F + 1.97, F + 1.99, "brass", c, bev=0.003)
    A.box(P + "mirror_diffuser", 12.14, 12.72, 4.23, 4.253, F + 1.966, F + 1.97, "led_warm", c)
    A.LT(P + "mirror_strip", "AREA", (12.43, 4.245, F + 1.96), (12, 0, 0), 2.4,
         size=0.56, size_y=0.012, temp=3700, c=c)


def _kitchen():
    c = _col("KITCHEN")
    # Рамена 2.40 и 2.18 м. Отделни корпуси запазват реалните размери на
    # индукционния плот и фурната. Колоната за хладилника е до преградата.
    def part(label, boxes, material, edge=0.0015):
        body = A.boxes(P + "kit_" + label,
                       [(*xy, F + low, F + high) for *xy, low, high in boxes],
                       [material], c, bev=edge)
        return C.tag(body, proxy=True, level="F2", kind="furn")

    part("plinth", [(4.01, 4.55, 2.68, 5.02, 0, 0.10),
                    (4.55, 6.17, 4.48, 5.02, 0, 0.10)], "APT3_alu")
    part("body", [(4.01, 4.58, 2.63, 5.02, 0.10, 0.87),
                  (4.58, 5.58, 4.45, 5.02, 0.10, 0.64),
                  (4.58, 4.81, 4.45, 5.02, 0.64, 0.87),
                  (5.35, 5.58, 4.45, 5.02, 0.64, 0.87),
                  (5.58, 6.18, 4.45, 5.03, 0.10, 2.696)], "APT3_oak")
    fronts = [(4.58, 4.60, 3.20, 3.80, 0.104, 0.193),
              (4.58, 4.60, 3.20, 3.80, 0.797, 0.838),
              (4.58, 4.60, 3.804, 4.43, 0.104, 0.838),
              (4.602, 4.777, 4.43, 4.45, 0.104, 0.838),
              (4.781, 5.378, 4.43, 4.45, 0.104, 0.838),
              (5.382, 5.578, 4.43, 4.45, 0.104, 0.838),
              (5.582, 6.178, 4.43, 4.45, 0.104, 2.097),
              (5.582, 6.178, 4.43, 4.45, 2.101, 2.696)]
    for low, high in [(0.104, 0.357), (0.361, 0.597), (0.601, 0.838)]:
        fronts.append((4.58, 4.60, 2.632, 3.196, low, high))
    part("fronts", fronts, "APT3_oak", 0.002)
    part("reveal", [(4.58, 4.585, 2.631, 4.445, 0.838, 0.87),
                    (4.585, 5.58, 4.445, 4.45, 0.838, 0.87)], "APT3_alu_dark")
    # Плот със свободен отвор 50 × 40 см за вградена мивка от неръждаема стомана.
    part("worktop", [(4.00, 4.62, 2.61, 4.41, 0.87, 0.90),
                     (4.00, 4.83, 4.41, 5.03, 0.87, 0.90),
                     (4.83, 5.33, 4.41, 4.50, 0.87, 0.90),
                     (4.83, 5.33, 4.90, 5.03, 0.87, 0.90),
                     (5.33, 5.58, 4.41, 5.03, 0.87, 0.90)], "APT3_stone", 0.0007)
    part("backsplash", [(4.00, 4.012, 2.63, 5.018, 0.90, 1.45),
                        (4.00, 5.58, 5.018, 5.03, 0.90, 1.45)], "APT3_stone")
    part("uppers", [(4.00, 5.58, 4.698, 5.03, 1.45, 2.696)], "APT3_oak")
    w = 1.58 / 3
    part("upper_fronts", [(4.002 + i * w, 3.998 + (i + 1) * w, 4.68, 4.698, 1.45, 2.696)
                          for i in range(3)], "APT3_oak", 0.002)
    part("strip", [(4.025, 5.56, 4.718, 4.732, 1.444, 1.450)], "APT3_led", 0.0005)
    for group, dx, dy, pieces in [
        ("tap", 5.08 - 1.35, 4.43 - A.K_YF, ("sink", "tap")),
        ("hob", 4.60 - A.K_XF, 3.20 - A.K_RC[1], ("oven", "hob")),
        ("olive", 3.65, 2.70 - A.KIT_YS, ("olive",)),
        ("display", 3.65, 4.43 - A.K_YF, ("bowl", "board", "plant", "soap")),
    ]:
        prefixes = tuple(A.P + "kit_" + part for part in pieces)
        _linked_set("APT3_KITCHEN", c, group + "_set", (dx, dy, 0),
                    include=lambda name: name.startswith(prefixes))
    A.LT(P + "kit_led", "AREA", (4.79, 4.725, F + 1.442), energy=6.0,
         temp=3250, size=1.53, size_y=0.02, c=c)
    A.flush_light(P + "kit_light", 5.12, 4.12, energy=12, d=0.24, c=c)
    # Трапезария. Масата е под 45° както на плана, с четири леки стола.
    x, y = DINING
    A.cyl(P + "dining_foot", x, y, F, F + 0.03, 0.26, "APT4_walnut", c)
    A.cyl(P + "dining_leg", x, y, F + 0.03, F + 0.71, 0.13, "APT4_walnut", c)
    top = A.prism(P + "dining_top", A.rr_poly(0, 0, 0.90, 0.90, 0.050),
                  F + 0.71, F + 0.75, "APT3_oak", c, bev=0.007)
    A.place(top, (x, y, 0), 45)
    for i, (cx, cy, angle) in enumerate(_chairs()):
        A.chair(P + "dining_chair%d" % i, (cx, cy, F), angle, c, fab="fabric_boucle")
    A.tray(P + "dining_tray", x, y, F + 0.75, 0.15, c)
    A.vase_with_branches(P + "dining_vase", x, y, F + 0.758, c,
                         vase="ceramic_vase_02", s=0.44, h=0.25, n=6, seed=18)
    A.pendant_drum(P + "pendant", x, y, F + 1.61, c=c, d=0.44, h=0.21, energy=16.0)


def _living():
    c = _col("LIVING")
    # Прозорецът е на изнесената фасада. Платът е зад отвореното крило
    # на терасата, за да остане целият проход свободен и в двете посоки.
    A.curtain_track(P + "living_track", "x", -1.23, 4.03, 7.35, c)
    for i, (x0, x1) in enumerate([(4.03, 4.69), (6.71, 7.35)]):
        A.curtain(P + "living_sheer%d" % i, "x", -1.23, x0, x1,
                  F + 0.012, ZC - 0.022, c=c, lam=0.078, amp=0.030, seed=90 + i)
    A.build_sofa(c=c, P=P, SOFA_L=SOFA_L, SOFA_R=SOFA_R)
    for ob in c.objects:
        if ob.name.startswith(P + "sofa"):
            for slot in ob.material_slots:
                if slot.material and slot.material.name == "APT3_sofa":
                    slot.material = A.M("APT4_sage")
                elif slot.material and slot.material.name == "APT3_pillow_taupe":
                    slot.material = A.M("APT4_clay")
    A.box(P + "living_rug", 4.31, 6.63, -0.75, 1.39, F, F + 0.011,
          "APT3_rug_wool", c, bev=0.005)
    for i, y in enumerate([-0.16, 0.62]):
        _print(P + "living_art%d" % i, 4.00, y, 90, 0.83, 0.60, 2.04,
               ["APT3_art2", "APT4_print"][i], c)
    # Ниска маса 60 × 90 см с каменен плот и два орехови крака.
    for i, y in enumerate([0.24, 0.72]):
        A.prism(P + "coffee_foot%d" % i, A.rr_poly(5.62, y, 0.40, 0.105, 0.05),
                F + 0.011, F + 0.345, "APT4_walnut", c, bev=0.004)
    A.prism(P + "coffee_top", A.rr_poly(5.62, 0.48, 0.60, 0.90, 0.06),
            F + 0.345, F + 0.38, "APT3_stone", c, bev=0.006)
    A.book_stack(P + "coffee_books", 5.57, 0.50, F + 0.38,
                 [(0.28, 0.24, 0.028, "APT3_book_d"), (0.24, 0.20, 0.021, "APT3_book_a")],
                 rz=-12, c=c)
    A.vase_with_branches(P + "coffee_olive", 5.65, 0.76, F + 0.38, c,
                         vase="ceramic_vase_04", s=0.46, h=0.35, n=5, seed=16)
    A.tray(P + "coffee_tray", 5.70, 0.23, F + 0.38, 0.12, c)
    A.candle(P + "coffee_candle", 5.70, 0.23, F + 0.388, c)
    # Телевизор, облицовка от вертикални ламели и плаващ шкаф.
    A.box(P + "tv_bg", 7.391, 7.40, -0.20, 1.40, F + 0.07, ZC, "APT4_walnut", c)
    A.boxes(P + "tv_ribs",
            [(7.354, 7.391, -0.20 + i * 0.05, -0.166 + i * 0.05, F + 0.07, ZC)
             for i in range(32)], ["APT3_oak"], c, bev=0.002)
    A.box(P + "tv_case", 7.279, 7.354, -0.04, 1.24, F + 0.85, F + 1.57,
          "metal_black", c, bev=0.006)
    A.box(P + "tv_screen", 7.277, 7.281, -0.028, 1.228, F + 0.862, F + 1.558,
          "tv_screen", c, bev=0.001)
    A.box(P + "console", 7.028, 7.354, -0.20, 1.40, F + 0.17, F + 0.49,
          "APT3_oak", c, bev=0.004)
    A.boxes(P + "console_panels",
            [(7.01, 7.028, -0.198 + i * 0.40, 0.198 + i * 0.40, F + 0.172, F + 0.488)
             for i in range(4)], ["lacquer_white"], c, bev=0.002)
    A.box(P + "console_led", 7.073, 7.085, -0.18, 1.38, F + 0.163, F + 0.17, "led_warm", c)
    A.LT(P + "console_wash", "AREA", (7.08, 0.60, F + 0.16), energy=1.5, temp=3100,
         size=0.015, size_y=1.55, c=c)
    A.book_stack(P + "tv_books", 7.18, 0.85, F + 0.49,
                 [(0.26, 0.20, 0.03, "APT3_book_b"), (0.24, 0.18, 0.023, "APT3_book_f")],
                 rz=87, c=c)
    A.ph("potted_plant_04", (7.16, 1.20, F + 0.49), 70, 1.2, c, name=P + "tv_plant")
    A.table_lamp(P + "tv_lamp", 7.19, -0.04, F + 0.49, c, style="globe", energy=3.0, s=0.76)
    A.flush_light(P + "living_light", 5.62, 0.48, lit=False, d=0.39, c=c)


def _master():
    c = _col("BED1")
    _curtains(P + "bed1_window", 7.57, 10.61, c, seed=46, width=0.36)
    A.box(P + "bed1_accent", 10.623, 10.63, 0.35, 4.43, F + 0.07, ZC,
          "APT4_claypaint", c)
    A.box(P + "bed1_rug", 8.19, 10.20, 0.91, 3.28, F, F + 0.009,
          "APT3_rug_wool", c, bev=0.004)
    pillows = [
        (-0.37, "APT3_bedding", 0.68, 0.44, 0.15, 66, 2, 0.15, 0.17),
        (+0.37, "APT3_bedding", 0.68, 0.44, 0.15, 66, -2, 0.15, 0.17),
        (-0.30, "APT3_pillow_cream", 0.47, 0.45, 0.15, 23, 6, 0.39, 0.22),
        (+0.30, "APT3_pillow_sand", 0.47, 0.45, 0.15, 23, -5, 0.39, 0.22),
        (0.0, "APT4_clay", 0.48, 0.27, 0.14, 17, 0, 0.51, 0.15),
    ]
    _local(c, "bed1_set", 10.62, 2.06, -90,
           lambda: A.bed(P + "bed1", 0, -2.00, 0, 1.80, c,
                         throw="APT3_throw_knit", pillows=pillows, seed=44))
    for i, y in enumerate((0.86, 3.26)):
        A.box(P + "bed1_table%d" % i, 10.225, 10.62, y - 0.203, y + 0.203,
              F + 0.13, F + 0.46, "APT3_oak", c, bev=0.008)
        A.box(P + "bed1_gap%d" % i, 10.224, 10.226, y - 0.201, y + 0.201,
              F + 0.288, F + 0.294, "APT4_walnut", c)
        A.table_lamp(P + "bed1_lamp%d" % i, 10.418, y, F + 0.46, c, energy=3.5, s=0.89)
    _print(P + "bed1_print", 10.622, 2.06, -90, 0.76, 1.23, 2.13, "APT3_art", c)
    _wardrobe("bed1_wardrobe", 9.13, 10.62, 4.43, 0.60, 2.69, 3, "APT3_oak", c)
    # По западната стена има висок шкаф и нисък ТВ модул срещу леглото.
    _local(c, "bed1_cupboard", 7.52, 4.43, -90,
           lambda: A.wardrobe(P + "bed1_cupboard", 0, 1.38, 0, 0.40,
                              F + 2.69, 3, "lacquer_white", c, hand_mat="brass"))
    A.box(P + "bed1_console", 7.52, 7.90, 1.05, 3.05, F + 0.14, F + 0.49,
          "APT3_oak", c, bev=0.004)
    A.boxes(P + "bed1_console_doors",
            [(7.90, 7.918, 1.052 + i * 0.50, 1.548 + i * 0.50, F + 0.142, F + 0.488)
             for i in range(4)], ["lacquer_white"], c, bev=0.002)
    A.box(P + "bed1_tv_case", 7.52, 7.62, 1.46, 2.66, F + 0.91, F + 1.585,
          "metal_black", c, bev=0.005)
    A.box(P + "bed1_tv_screen", 7.618, 7.622, 1.472, 2.648, F + 0.922, F + 1.573,
          "tv_screen", c, bev=0.001)
    A.ph("potted_plant_04", (7.74, 1.29, F + 0.49), -50, 0.86, c, name=P + "bed1_plant")
    A.book_stack(P + "bed1_books", 7.72, 2.77, F + 0.49,
                 [(0.26, 0.20, 0.03, "APT3_book_b"), (0.24, 0.18, 0.023, "APT3_book_f")],
                 rz=87, c=c)
    A.flush_light(P + "bed1_light", 9.14, 2.04, lit=False, d=0.38, c=c)


def _twins():
    c = _col("BED2")
    _curtains(P + "bed2_window", 11.32, 13.77, c, seed=53, width=0.36)
    A.box(P + "bed2_accent", 13.843, 13.85, 0.35, 4.08, F + 0.07, ZC, "APT4_mist", c)
    A.box(P + "bed2_rug", 11.34, 13.40, 1.60, 4.01, F, F + 0.009,
          "APT3_rug_wool", c, bev=0.004)
    for i, y in enumerate(TWIN_Y):
        pillows = [
            (0, "APT3_bedding", 0.68, 0.42, 0.15, 64, 2, 0.15, 0.17),
            (0, ["APT3_pillow_sage", "APT3_pillow_taupe"][i], 0.42, 0.40, 0.14,
             20, -8, 0.40, 0.17),
        ]
        bed_name = "twin%d" % i
        _local(c, bed_name + "_set", 13.84, y, -90,
               lambda: A.bed(P + bed_name, 0, -2.00, 0, 0.90, c, style="oak",
                             throw=["APT4_sage", "APT4_linen"][i], pillows=pillows, seed=70 + i))
    A.box(P + "twin_nightstand", 13.49, 13.84, 1.10, 1.63, F, F + 0.44,
          "APT3_oak", c, bev=0.005)
    A.table_lamp(P + "twin_lamp", 13.66, 1.365, F + 0.44, c, style="globe", energy=3.5, s=0.91)
    _local(c, "twin_wardrobe", 10.75, 2.35, -90,
           lambda: A.wardrobe(P + "twin_wardrobe", 0, 2.00, 0, 0.50,
                              F + 2.69, 4, "lacquer_white", c, hand_mat="brass"))
    _local(c, "twin_mirror", 10.75, 2.98, 90,
           lambda: A.tall_mirror(P + "twin_mirror", -0.293, 0.293, F + 0.26,
                                 F + 2.05, 0, c, r=0.26, fw=0.016))
    # Работен кът до прозореца.
    A.box(P + "twin_desk", 11.85, 13.35, 0.36, 0.85, F + 0.718, F + 0.75,
          "APT3_oak", c, bev=0.005)
    A.boxes(P + "twin_desk_supports",
            [(x, x + 0.034, 0.37, 0.84, F, F + 0.718) for x in (11.88, 13.29)],
            ["APT3_oak"], c, bev=0.003)
    A.chair(P + "desk_chair", (12.60, 1.02, F), 192, c, fab="APT4_clay")
    A.book_stack(P + "desk_books", 13.06, 0.60, F + 0.75,
                 [(0.26, 0.19, 0.034, "APT3_book_a"), (0.22, 0.18, 0.024, "APT3_book_f")],
                 rz=9, c=c)
    A.ph("potted_plant_04", (12.04, 0.60, F + 0.75), 190, 1.04, c, name=P + "desk_plant")
    A.box(P + "computer", 12.43, 12.77, 0.52, 0.76, F + 0.75, F + 0.763,
          "APT3_alu", c, bev=0.003)
    A.box(P + "keys", 12.445, 12.755, 0.54, 0.65, F + 0.763, F + 0.765,
          "APT3_alu_dark", c)
    A.box(P + "lid", 12.43, 12.77, 0.51, 0.518, F + 0.759, F + 0.954,
          "APT3_alu", c, bev=0.003)
    A.box(P + "computer_screen", 12.44, 12.76, 0.518, 0.519, F + 0.77, F + 0.946,
          "APT3_glass_dark", c)
    _print(P + "twin_print", 12.75, 4.08, 0, 0.68, 0.98, 1.98, "APT4_print_blue", c)
    A.flush_light(P + "twin_light", 12.33, 2.57, lit=False, d=0.35, c=c)


def fill_lights(bds=False):
    """Панели в равнината на прозорците и дифузно отражение от тавана."""
    c = _col("DAYLIGHT")
    for ob in list(c.objects):
        data = ob.data
        bpy.data.objects.remove(ob, do_unlink=True)
        if not data.users:
            bpy.data.lights.remove(data)
    for key, x, y, z, w, h, direction in [
        ("living", 5.70, -1.275, 1.375, 2.62, 2.17, (0, 1, 0)),
        ("living_side", 7.375, -0.75, 1.25, 0.70, 2.40, (-1, 0, 0)),
        ("bed1", 9.07, 0.375, 1.375, 2.02, 2.17, (0, 1, 0)),
        ("bed2", 12.60, 0.375, 1.35, 1.92, 2.12, (0, 1, 0)),
        ("bath", 13.825, 4.50, 1.90, 0.52, 0.52, (-1, 0, 0)),
    ]:
        ob = A.LT(P + "day_" + key, "AREA", (x, y, F + z), energy=8.2 * w * h,
                  size=w, size_y=h, temp=6150, c=c)
        ob.rotation_euler = (-Vector(direction)).to_track_quat("Z", "Y").to_euler()
        ob.visible_glossy = ob.visible_transmission = False
    panels = [(5.43, 0.72, 14, 1.45), (9.04, 2.19, 14, 1.48),
              (12.21, 2.29, 13, 1.44), (8.29, 5.20, 5.5, 0.92)]
    if bds:
        # Изравняване на експозицията в отдалечените от прозорците помещения.
        panels.extend([(5.55, 3.79, 10, 1.35), (6.94, 5.21, 6, 0.90),
                       (10.62, 5.21, 9.5, 0.90), (5.03, 5.60, 7, 0.65),
                       (12.89, 5.12, 9, 1.12)])
    for i, (x, y, watts, width) in enumerate(panels):
        if bds or y > 4.55:
            # В тесния коридор и при голи стени запълващата светлина оставя
            # видими и ниските изводи без изкуствен хоризонтален контур.
            ob = A.LT(P + "bounce%d" % i, "POINT", (x, y, F + 1.95),
                      energy=watts, temp=5550, shadow_soft=width * 0.46, c=c)
        else:
            ob = A.LT(P + "bounce%d" % i, "AREA", (x, y, F + 1.32), (180, 0, 0),
                      energy=watts, temp=5550, size=width, c=c)
        ob.visible_glossy = ob.visible_transmission = False


def build(bds=False):
    if not bds and not bpy.data.objects.get(A.P + "kit_hob"):
        A.build()
    _reset()
    if not bds:
        _materials()
    _shell(bds)
    if bds:
        _outlets()
    else:
        _entry()
        _utility()
        _bath()
        _kitchen()
        _living()
        _master()
        _twins()
    for ob in bpy.data.collections["APT4"].all_objects:
        ob["level"] = "F2"
    bpy.context.view_layer.update()
    return bpy.data.collections["APT4"]
