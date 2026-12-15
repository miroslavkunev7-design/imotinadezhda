"""Шумен · илюстративно озеленяване, съседни сгради и дневна светлина.

Контурите и етажността са по © OpenStreetMap contributors и АГКК (area-osm.md).
Теренът, отстоянията и фасадите са илюстративни. HDRI, лампите, храстите и текстурите са CC0 от Poly Haven.
"""
import json
import math
import os
import random

import bpy
from mathutils import Vector

import common as C
import build_structure as structure
import build_apt3 as shapes


NAME = "SITE"
DAYLIGHT = "SITE_LIGHTS"
EAST_DOOR = (14.2, 7.15)
EXT_ENTRY = (16.2, 7.15, 1.85)
PALETTE = {
    "cap": ("#707274", 0.6),
    "stone": ("#494b4e", 0.68),
    "pot": ("#353433", 0.45),
    "paint": ("#e0dbca", 0.74),
    "fence": ("#36423c", 0.46),
    "ceramic": ("#a05541", 0.61),
    "awning": ("#ad3c32", 0.69),
    "pane": ("#374e59", 0.21),
    "light_pane": ("#63757d", 0.28),
    "shade": ("#aeaba1", 0.65),
    "facade": ("#d5c9b8", 0.84),
    "white": ("#dfddd4", 0.88),
    "oat": ("#c1ae95", .8),
    "patina": ("#637774", .6),
    "blue": ("#3c6271", .68),
    "lintel": ("#8b8178", 0.74),
    "bark": ("#554130", 0.95),
    "leaves1": ("#567127", 0.81),
    "leaves2": ("#9ba947", 0.83),
    "leaves3": ("#3c5a26", 0.86),
    "leaves4": ("#718d38", 0.80),
    "shade1": ("#405e30", 0.85),
    "shade2": ("#758946", 0.87),
    "shade3": ("#334d2d", 0.86),
    "shade4": ("#537242", 0.83),
    "earth": ("#594738", .95),
    "joints": ("#5f5e56", .86),
    "anthracite": ("#313334", .57),
    "green": ("#566966", .51),
    "slate": ("#536577", .56),
    "brick": ("#875d50", .57),
    "ecru": ("#b1aa94", .62),
    "mesh": ("#626361", .54),
    "leaf_brown": ("#97663a", .89),
    "leaf_gold": ("#c89e46", .90),
    "leaf_olive": ("#79713b", .88),
    "market": ("#dd2327", .48),
    "red_tile": ("#bc2a24", .49),
    "grass_band": ("#318241", .57),
    "shop_wall": ("#747376", .82),
    "poster_ochre": ("#ce8734", .43),
    "poster_fern": ("#5f7656", .43),
    "clay_render": ("#c69777", .83),
    "mint_render": ("#9faea6", .84),
}


# Цветовете на настилките са от проекта, а релефът е CC0 от Poly Haven.
SURFACES = {
    "street_stone": ("concrete_pavement_02", "#97978e", 2.45, .90, .77),
    "front_pavers": ("concrete_pavers_02", "#a09b91", 2.50, .79, .84),
    "path_pavers": ("concrete_tiles_02", "#92918a", 1.80, .80, .78),
    "court": ("asphalt_04", "#75736b", 6.05, .86, .51),
    "bitumen": ("asphalt_02", "#565558", 6.26, .95, .75),
    "aggregate": ("leaf_scattered_gravel", "#756552", 2.20, .84, .80),
    "verge_grass": ("grass_concrete_pavement", "#8d8a74", 2.72, .92, .66),
    "grey_render": ("plastered_wall", "#ada393", 2.50, .68, .68),
    "faded_render": ("white_plaster_02", "#d0c3ab", 3.80, .42, .53),
}


def material(key):
    if key == "shop_light":
        return C.pbr("SITE_shop_light", "#fce9c7", .34,
                     emit="#ffe8be", emit_strength=1.5)
    if key in SURFACES:
        source, color, size, mix, normal = SURFACES[key]
        return C.pbr("SITE_" + key, color, rough=.82, tex=source, tile=size,
                     tex_mix=mix, nor=normal, rough_mul=1.08)
    if key not in PALETTE:
        return C.mat(key)
    name = "SITE_" + key
    m = bpy.data.materials.get(name)
    if m is None:
        color, rough = PALETTE[key]
        m = C.pbr(name, color, rough, metal=.28 if "pane" in key else .25 if key == "mesh" else 0,
                  coat=.36 if "pane" in key else .0, bump_noise=.10 if key == "bark" else .0)
    return m


def slab(name, x0, x1, y0, y1, z0, z1, mat, radius=0):
    ob = C.box("SITE_" + name, x0, x1, y0, y1, z0, z1, material(mat), NAME)
    if radius > 0:
        C.bevel(ob, radius, 2, harden=False)
    return ob


def rows(name, specs, mat, radius=0):
    ob = C.boxes_merge("SITE_" + name, specs, material(mat), NAME)
    if radius > 0:
        C.bevel(ob, radius, 2, harden=False)
    return ob


def asset(key, x, y, z, size, angle):
    return C.import_model(key, c=NAME, loc=(x, y, z), rot_z=angle, scale=size, name="SITE_" + key)


def local_xy(point):
    """От площта на area-osm.json към локалните оси на проекта (виж area-osm.md)."""
    x, y = point[0] - 23.06, point[1] - 28.04
    return (.9894 * x - .145 * y - .87, .145 * x + .9894 * y)


def osm_features():
    with open(os.path.join(os.path.dirname(__file__), "area-osm.json"), encoding="utf-8") as file:
        data = json.load(file)
    for key, feature in data.items():
        points = [local_xy(point) for point in feature["points"]]
        yield key, feature["type"], points, feature["tags"]


def grade(y):
    """Съединява котите от разрез А–А: тротоар, магазин и улица."""
    anchors = ((-8.5, .80), (-.50, .35), (4.5, .135), (9.1, .01))
    if y <= anchors[0][0]:
        return anchors[0][1]
    for (a, h0), (b, h1) in zip(anchors, anchors[1:]):
        if y <= b:
            return h0 + (y - a) * (h1 - h0) / (b - a)
    return anchors[-1][1]


def ramp(name, x0, x1, y0, y1, z0, z1, mat, *, left=None, right=None):
    ob = slab(name, x0, x1, y0, y1, -.33, max(z0, z1), mat)
    for v in ob.data.vertices:
        if v.co.z > -.32:
            section = left if v.co.x < (x0 + x1) / 2 else right
            pair = section or (z0, z1)
            v.co.z = pair[0 if v.co.y < (y0 + y1) / 2 else 1]
    ob.data.update()
    return ob


def ground():
    slab("terrain", -260, 260, -260, 260, -.65, -.335, "grass")
    # „Дедеагач“ върви покрай западната фасада, от страната на магазина.
    levels = [-145, -36.1, -25, -13.1, -8.5, -.5, 4.5, 9.1, 21, 32, 54]
    for y0, y1 in zip(levels, levels[1:]):
        a, b = grade(y0), grade(y1)
        ramp("road", -14.05, -7.05, y0, y1, a - .10, b - .10, "bitumen")
        plaza = -28.35 if -36.1 <= y0 < 9.1 else -15.62
        ramp("verge", plaza, -14.05, y0, y1, a, b, "street_stone")
        ramp("west_grass", -240, plaza, y0, y1, a - .03, b - .03, "grass")
        if -13.1 <= y0 < -8.5:
            # Плавно сваляне на бордюра при входа към гаражите.
            for lo, hi, drop0, drop1 in ((y0, y0+.6, 0, -.10),
                                          (y0+.6, y1-.6, -.10, -.10),
                                          (y1-.6, y1, -.10, 0)):
                ramp("verge_e", -7.05, -5.66, lo, hi, a, b, "court",
                     left=(a+drop0, b+drop1))
            ramp("verge_e", -5.66, -4.4, y0, y1, a, b, "court")
        else:
            ramp("verge_e", -7.05, -4.4, y0, y1, a, b, "street_stone")
        for x in (-14.12, -7.08):
            if x > -10 and -13.1 <= y0 < -8.5:
                continue
            ramp("curb", x, x + .14, y0, y1, a + .012, b + .012, "curb")
    for y in range(-65, 50, 7):
        anchors = [y] + [v for v in levels if y < v < y + 2.8] + [y + 2.8]
        for a, b in zip(anchors, anchors[1:]):
            ramp("lane_mark", -10.60, -10.49, a, b, grade(a) - .095, grade(b) - .095, "paint")
    # Площадката следва чупките на гаражите. Достъпът е отляво по продължението ѝ.
    for x0, x1, stop in [(0, 4.10, -2.10), (4.10, 10.98, -1.65), (10.98, 14.20, 0)]:
        ramp("driveway", x0, x1, -9.60, stop, .797, .792, "front_pavers")
    slab("apron", -4.4, 18.9, -13.10, -9.60, -.33, .795, "court")
    slab("street_edge", -4.4, 18.9, -145, -13.1, -.33, .76, "grass")
    slab("lane_south", -1.32, 18.9, -16.68, -13.10, -.23, .793, "court")
    slab("lane_south", -.50, 16.51, -32.85, -28.85, -.23, .79, "court")
    slab("grass_left", -7.05, -4.4, -138, -13.1, -.33, .765, "grass")
    # Пешеходна алея към витрината, стълбовете и входа на магазина.
    def west(y):
        return .797 - .005 * (y + 9.60) / 7.50 if y <= -2.1 else .348
    for y0, y1 in [(-9.60, -8.50), (-8.50, -2.10), (-2.10, -.50)]:
        ramp("walk_shop", -4.4, 0, y0, y1, west(y0), west(y1),
             "front_pavers", left=(grade(y0), grade(y1)))
    for y0, y1 in [(-.5, 4.5), (4.5, 9.1), (9.1, 14.35)]:
        ramp("walk_shop", -4.4, 0, y0, y1, grade(y0) - .002, grade(y1) - .002, "path_pavers")
    # Запазва се зелената ограда срещу улицата и достъпът покрай фасадата.
    for x0, y0, y1 in [(-4.37, -.42, 4.12), (18.9, -8.0, 15.30), (-4.37, 14.35, 25.00)]:
        spans = int(math.ceil((y1-y0)/.12))
        fence = rows("grille", [(x0, x0 + .018, y0 + j*.12, y0 + j*.12 + .014, -.25, 1.26)
                                for j in range(spans)]
                     + [(x0 - .010, x0 + .032, y0, y1, z, z + .03) for z in (.18, 1.12)]
                     + [(x0 - .014, x0 + .046, y0 + j*1.94, y0 + j*1.94 + .067, 0, 1.36)
                        for j in range(int((y1 - y0)/1.94) + 1)], "fence")
        for v in fence.data.vertices:
            v.co.z += grade(v.co.y) if x0 < 0 else east_grade(v.co.y)
        z = grade if x0 < 0 else east_grade
        edges = [y0] + [v for v in (-1.20, 4.40, 10.00, 13.30) if y0 < v < y1] + [y1]
        for a, b in zip(edges, edges[1:]):
            ramp("edge", x0 - .075, x0 + .10, a, b, z(a) + .17, z(b) + .17, "stone")
    # Уличната площадка слиза до входа на жилищната част.
    def drive_edge(y):
        return .797 - .005 * (y + 9.60) / 9.60 if y <= 0 else east_grade(y)
    for y0, y1 in [(-9.60, -1.2), (-1.20, 0), (0, 1.65), (1.65, 4.40), (4.4, 10.0),
                   (10.0, 13.30), (13.30, 14.35)]:
        if y0 < 1.65:
            # При югоизточния гараж котата е по-висока от алеята. Плавен напречен наклон,
            # така че при обиколка покрай сградата да няма ръб между двете настилки.
            ramp("lane", 14.20, 16.35, y0, y1, east_grade(y0), east_grade(y1),
                 "path_pavers", left=(drive_edge(y0), drive_edge(y1)))
        ramp("lane", 16.35 if y0 < 1.65 else 14.20, 18.9, y0, y1,
             east_grade(y0), east_grade(y1), "path_pavers")
    ramp("walk_rear", 0, 11.8, 11.8, 14.35, .010, .012, "pavers_grey")
    for a, b in [(11.8, 13.30), (13.30, 14.35)]:
        ramp("walk_rear", 11.8, 14.2, a, b, .010, .012,
             "pavers_grey", right=(east_grade(a), east_grade(b)))
    slab("grass_rear", -7.05, 18.9, 14.35, 200, -.33, -.005, "grass")
    for y0, y1 in [(-145, -9.60), (-9.60, -1.2), (-1.20, 4.4), (4.4, 10.0), (10, 13.30), (13.30, 200)]:
        ramp("garden", 18.9, 175, y0, y1, east_grade(y0) - .04, east_grade(y1) - .04, "grass")
    # Полукръгла площадка пред входа.
    a, b = EAST_DOOR
    arc = [(a + 2.59 * math.cos(j * math.pi / 48), b + 2.59 * math.sin(j * math.pi / 48))
           for j in range(-24, 25)]
    C.prism("SITE_entry", arc, .11, .15, "pavers_grey", NAME)
    for p, q in zip(arc, arc[1:]):
        r, s = [(a + (u - a) * 1.05, b + (v - b) * 1.05) for u, v in (p, q)]
        ob = C.prism("SITE_trim", [p, r, s, q], .11, .153, "curb", NAME)
        C.bevel(ob, .0025, 1, harden=False)
    for y0, y1 in [(.20, 4.38), (9.94, 11.58)]:
        h = .848 if y0 < 1 else east_grade(y0) + .16
        slab("bed", 14.23, 15.06, y0, y1, -.04, h, "stone", .012)
        slab("soil", 14.24, 14.95, y0 + .06, y1 - .06, h, h + .004, "soil")
    for y in (.22, 2.37, 4.30, 10.02, 11.46):
        x, h = 15.14, .50 if y < 1 else east_grade(y)
        slab("bollard", x - .042, x + .042, y - .042, y + .042, h-.025, h+.515, "door_anthracite", .005)
        slab("diffuser", x - .038, x + .038, y - .038, y + .038, h+.515, h+.612, "led_warm", .003)
        slab("cover", x - .047, x + .047, y - .047, y + .047, h+.612, h+.631, "metal_black", .003)
    slab("entry_wall", 20.25, 20.51, 2.72, 12.35, -.14, 1.65, "stucco_white", .01)
    slab("entry_top", 20.22, 20.54, 2.66, 12.39, 1.65, 1.74, "paint", .01)
    rows("bench_legs", [(x, x + .1, 14.66, 15.21, 0, .41) for x in (11.64, 13.13)], "metal_black")
    rows("bench_oak", [(11.48, 13.36, 14.65 + i*.112, 14.75 + i*.112, .41, .445)
                       for i in range(5)], "oak", .004)


def drainage():
    """Линейни решетки при гаражите, фуги, бордюри и водосборни шахти към улицата."""
    cross, lips = [], []
    for x0, x1, y in ((.22, 3.92, -2.35), (4.11, 10.77, -1.92), (11.01, 14.14, -.27)):
        slab("drain", x0, x1, y-.064, y+.064, .783, .795, "anthracite")
        for a in (y-.067, y+.052, y-.004):
            lips.append((x0, x1, a, a+.012, .794, .80))
        n = math.ceil((x1-x0)/.058)
        for k in range(n):
            x = x0 + k*(x1-x0)/n
            cross.append((x, x+.020, y-.055, y+.055, .795, .799))
    rows("drain_lips", lips, "mesh")
    rows("drain_caps", cross, "mesh")
    # Напречни фуги на прага между паркинга и павираната площадка.
    rows("driveway_curb", [(i*.50, i*.50+.495, -9.60, -9.465, .785, .801)
                           for i in range(-8, 29)], "curb", .003)
    rows("driveway_curb", [(i*.50, i*.50+.495, -13.145, -13.045, .78, .799)
                           for i in range(-2, 37)], "joints")
    # Контрастна ивица при тротоара и къси напречни фуги през метър.
    g = []
    for x in (-14.12, -7.08):
        for k in range(-34, 28):
            if x > -10 and -13 <= k <= -9:
                continue
            g.append((x-.002, x+.142, k, k+.014, 0, .0135))
    ob = rows("curb_seam", g, "joints")
    for v in ob.data.vertices:
        v.co.z += grade(v.co.y)
    # Отводнителни решетки до двете страни на улицата.
    for x, y in [(-7.38, -7.33), (-7.38, 6.93), (-13.72, -3.2), (-13.72, -25.8)]:
        grate = [(x-.224, x-.19, y-.31, y+.31, -.11, -.09),
                 (x+.19, x+.224, y-.31, y+.31, -.11, -.09),
                 (x-.012, x+.012, y-.31, y+.31, -.11, -.091)]
        grate += [(x-.19, x+.19, y-.31+.049*k, y-.286+.049*k, -.11, -.091)
                  for k in range(13)]
        cover = rows("road_grate", grate, "anthracite")
        for v in cover.data.vertices:
            v.co.z += grade(v.co.y)
        ramp("road_inlet", x-.22, x+.22, y-.31, y+.31,
             grade(y-.31)-.097, grade(y+.31)-.097, "stone")
    # Отвор в тротоарната настилка около стволовете с каменна рамка.
    for x, y, radius in [(-4.83, 1.36, .409), (-5.35, -16.12, .55), (-5.1, 15.75, .5),
                         (-14.86, -25.20, .68), (-14.80, 9.40, .532)]:
        ramp("pit", x-radius, x+radius, y-.66, y+.66, grade(y-.66)+.008, grade(y+.66)+.008,
             "aggregate")
        frame = rows("pit_rim", [(x+u-.026, x+u+.026, y-.68, y+.68, 0, .028)
                                 for u in (-radius, radius)]
                     + [(x-radius, x+radius, y+v-.027, y+v+.027, 0, .028)
                        for v in (-.66, .66)], "curb")
        for vertex in frame.data.vertices:
            vertex.co.z += grade(vertex.co.y)


def leaf_litter():
    """Малки сгънати листа до бордюра. Не участват в колизиите."""
    rng = random.Random(2481)
    vertices, faces, palette = [], [], []
    for patch, count in (("court", 36), ("street", 82), ("curb", 206), ("lane", 38)):
        for _ in range(count):
            if patch == "court":
                x = rng.uniform(-.42, 14.02)
                y = rng.uniform(-10.57, -9.72)
                z = .799
            elif patch == "street":
                x = rng.uniform(-6.87, -5.83)
                y = rng.uniform(-17, 15)
                if -13.2 < y < -8.45:
                    continue
                z = grade(y) + .005
            elif patch == "lane":
                x = rng.uniform(17.92, 18.69)
                y = rng.uniform(-8.40, 13.1)
                z = east_grade(y) + .006
            else:
                x = rng.choice((-7.12, -13.95))
                x += (1 if x < -10 else -1) * (rng.random()**2*.36+.05)
                y = rng.uniform(-26.0, 17)
                z = grade(y) - .095
            angle = rng.random()*math.tau
            length = rng.uniform(.033, .079)
            u = Vector((math.cos(angle)*length, math.sin(angle)*length, 0))
            v = Vector((-u.y*.44, u.x*.44, rng.uniform(-.003, .003)))
            center = Vector((x,y,z))
            stem = center - u + Vector((0,0,.002))
            tip = center + u + Vector((0,0,.008))
            fold = center + Vector((0,0,.006))
            start = len(vertices)
            vertices.extend([stem, center-v, tip, center+v, fold])
            faces += [(start+i, start+(i+1)%4, start+4) for i in range(4)]
            palette.extend([rng.choice((0,0,1,2,2))]*4)
    mesh = bpy.data.meshes.new("SITE_leaf_litter")
    mesh.from_pydata(vertices, [], faces)
    for name in ("leaf_brown","leaf_gold","leaf_olive"):
        mesh.materials.append(material(name))
    mesh.polygons.foreach_set("material_index", palette)
    mesh.update()
    obj = bpy.data.objects.new(mesh.name, mesh)
    C.coll(NAME).objects.link(obj)


def garage_row():
    """ПИ 83510.668.88, две срещуположни редици по пет гаража (.11…20).

    Двата реда по данни на АГКК съответстват на общия нисък контур 555639302 от OSM.
    Размерите и посоките са измерени по общите им външни лица.
    """
    base = .79
    block = slab("garages_88", -.47, 16.45, -28.95, -16.67, .70, 3.56, "grey_render")
    block["osm"] = "555639302"
    block["agkk"] = "83510.668.88.11–20"
    slab("garages_roof", -.60, 16.58, -29.09, -16.53, 3.56, 3.635, "mesh")
    slab("garages_roof_lip", -.62, 16.60, -29.12, -16.50, 3.58, 3.625, "anthracite")
    for side, edge in ((1, -16.67), (-1, -28.95)):
        for i, finish in enumerate(("green","ecru","slate","mesh","brick")):
            x = -.47 + (i+.5)*3.384
            def door(x0, x1, v0, v1, z0, z1):
                a, b = sorted((edge+v0*side, edge+v1*side))
                return (x+x0, x+x1, a, b, base+z0, base+z1)
            rows("garage_frame", [door(-1.478,1.478,0,.044,.008,2.38)],"anthracite")
            panels = [door(a,b,.044,.058,.035,2.32) for a,b in [(-1.426,-.008),(.008,1.426)]]
            if side > 0:
                panels.extend(door(-1.37 + j*.16, -1.337 + j*.16, .058,.069,.056,2.30)
                              for j in range(18))
            rows("garage_panels", panels, finish)
            if side > 0:
                details = [door(-.10,.10,.060,.094,1.02,1.086),
                           door(1.50,1.612,.0,.040,1.36,1.47),
                           door(-1.58,1.58,.0,.115,2.421,2.446)]
                details += [door(xa, xa+.035,.062,.088,h,h+.125)
                            for xa in (-1.432,1.398) for h in (.18,2.05)]
                rows("garage_hinges", details, "anthracite")


def east_grade(y):
    if y <= -1.20:
        return min(.795, .35 + .445 * ((-1.20 - y)/8.40))
    if y <= 4.40:
        return .35 - .215 * (y + 1.20)/5.60
    return .135 - min(.065, max(0, .065*(y-10)/3.3))


def polygon_ccw(vertices):
    points = []
    for p in vertices:
        if not points or math.dist(points[-1], p) > .005:
            points.append(p)
    if len(points) > 2 and math.dist(points[0], points[-1]) < .02:
        points.pop()
    area = sum(a[0]*b[1] - b[0]*a[1] for a, b in zip(points, points[1:] + points[:1]))
    return points if area > 0 else points[::-1]


def street_label(label, corner, angle, u, v, h, size):
    """Спокойна табела за ориентация, без копиране на търговски знаци."""
    filename = "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf"
    if not os.path.isfile(filename):
        return
    curve = bpy.data.curves.new("SITE_shop_sign", "FONT")
    curve.font = bpy.data.fonts.load(filename, check_existing=True)
    curve.body = label
    curve.size = size
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    curve.extrude = .008
    curve.resolution_u = 4
    obj = bpy.data.objects.new("SITE_shop_sign_" + label, curve)
    obj.rotation_euler = (math.pi / 2, 0, angle)
    obj.location = (corner[0] + u*math.cos(angle) - v*math.sin(angle),
                    corner[1] + u*math.sin(angle) + v*math.cos(angle), h)
    curve.materials.append(material("paint"))
    C.coll(NAME).objects.link(obj)



# Идентификатори на сградите в area-osm.json и слоеве BU.Building на АГКК.
# За най-близките обекти ползвай опростените външни габарити в проектни метри.
# Навесите, рамките на прозорците и балконите на съседите са илюстративни.
SURVEY = {
    "555639300": ("83510.668.78.1", 1, [(-22.95,-2.89),(-19.43,-1.71),(-22.35,6.33),
                  (-25.63,5.28),(-23.34,-2.07),(-36.07,-7.56),(-37.43,-4.39),
                  (-46.54,-8.2),(-41.93,-18.76),(-38.81,-17.61),(-31.1,-35.97),
                  (-21.42,-31.98),(-29.03,-13.51),(-19.96,-9.66)]),
    "303646983": ("83510.668.88.1", 5, [(4.85,-36.13),(4.95,-79.74),(17.29,-79.81),(17.30,-36.27)]),
    "304684933": ("83510.668.86.2", 15, [(21.07,55.66),(13.36,74.42),(-5.34,66.66),
                  (-3.2,61.5),(-2.76,61.69),(.98,52.84),(.45,52.65),(2.6,47.78)]),
    "304684931": ("83510.668.76.1", 8, None),
    "555639299": ("83510.668.79.1", 8, None),
    "304684932": ("83510.668.74.1", 8, None),
    "304684934": ("83510.668.86.1", 15, None),
    "304700762": ("83510.668.69.11", 8, [(-183.80,-70.17),(-173.28,-70.53),(-173.14,2.13),
                  (-172.89,20.43),(-183.40,20.42),(-183.74,-34.07)]),
    "304700763": ("83510.668.69.12", 8, [(-173.45,-86.75),(-183.77,-86.66),
                  (-184.44,-177.37),(-173.93,-177.30)]),
    "304684935": ("83510.665.83.6", 2, [(35,103.02),(38.32,72.76),(51.73,74.10),(48.23,104.41)]),
    "304684936": ("83510.665.83.1", 4, [(31.26,117.64),(89.89,141.53),(85.74,151.22),
                  (39.81,131.94),(37.61,137.53),(25.17,132.24)]),
    "303006534": ("83510.665.83.5", 4, [(131.70,64.53),(145.14,70.29),(120.99,125.91),(107.60,119.89)]),
    "far_east": ("83510.665.84.6", 6, [(223.62,97.79),(208.32,128.63),(195.68,122.34),(210.88,91.37)]),
}


def market_front(contour, edge, angle, width, base, top, mats, entry):
    """Фасада на северното крило, по снимката към адреса на магазин №8.

    Елементите са моделирани самостоятелно. Снимката не е текстура. Детайлите,
    витрините извън видимия ъгъл и стълбите остават илюстративни.
    """
    a = contour[edge]
    red, band, coat, tiles = range(len(mats), len(mats)+4)
    mats.extend(material(k) for k in ("market", "grass_band", "shop_wall", "red_tile"))
    w = width
    boxes = [(0,w,-.033,-.006,-.03,top-.10,coat),
             (0,w,-.048,-.033,-.06,base+.61,tiles)]
    # Offset both sides of each turn by exactly the same distance. The
    # projecting canopy then returns around the corner without a gap.
    def offset(i, depth):
        n = len(contour)
        x, y = contour[i % n]
        prev, after = contour[(i-1)%n], contour[(i+1)%n]
        a, b = math.dist(prev,(x,y)), math.dist(after,(x,y))
        u, v = (y-prev[1])/a,(prev[0]-x)/a
        q, r = (after[1]-y)/b,(x-after[0])/b
        scale=depth / max(.3,1+u*q+v*r)
        return x+(u+q)*scale, y+(v+r)*scale
    for inner, outer, low, high, paint in (
        (.0,.88,base+2.67,top-.076,red),(.877,.903,base+2.67,base+2.793,band),
        (.879,.906,base+2.794,base+2.812,4),(.868,.922,top-.078,top-.049,4),
        (.03,.88,base+2.623,base+2.672,8)):
        pts=[offset(edge,inner),offset(edge,outer),offset(edge+1,outer),offset(edge+1,inner)]
        C.prism("SITE_market_trim", polygon_ccw(pts), low, high, mats[paint], NAME)
    cx, cy = offset(edge,.891)
    slab("market_joint",cx-.023,cx+.023,cy-.023,cy+.023,base+2.67,top-.074,"paint")
    joints = max(1, round(w/3.62))
    for j in range(1,joints):
        u = j*w/joints
        boxes.append((u-.011,u+.011,-.903,-.88,base+2.671,top-.078,4))
    # Square red ceramic tiles around the plinth.
    for j in range(1, int(w/.304)+1):
        u = j*.304
        boxes.append((u-.004,u+.004,-.055,-.046,-.06,base+.608,9))
    for z in (base,base+.303,base+.60):
        boxes.append((0,w,-.054,-.048,z,z+.010,9))
    for j in range(max(1, round(w/2.5))):
        u=(j+.5)*w/max(1,round(w/2.5))
        boxes.append((u-.25,u+.25,-.60,-.48,base+2.604,base+2.624,13))
    if entry:
        # The pin in the store's own virtual tour is close to this end of
        # the eastern frontage. Keep the entrance slightly recessed.
        center=w-1.42
        lo,hi=center-1.098,center+1.098
        boxes.extend([(lo,hi,-.106,-.025,base+.083,base+2.52,red),
                     (lo+.058,hi-.058,-.126,-.099,base+2.13,base+2.455,2),
                     (lo+.104,hi-.101,-.135,-.125,base+2.251,base+2.421,band)])
        for k in (-1,1):
            u=center+k*.532
            boxes.extend([(u-.482,u+.482,-.126,-.095,base+.17,base+2.062,2),
                          (u-.48,u+.48,-.132,-.125,base+1.039,base+1.082,red),
                          (u-.45*k-.026,u-.45*k+.026,-.197,-.112,base+.83,base+1.37,8),
                          (u-.467,u+.467,-.128,-.126,base+1.79,base+1.82,13)])
        for i in range(5):
            boxes.append((-.064,w+.062,-1.018-i*.323,-.032,-.04,base+.095-i*.152,5))
            boxes.append((-.064,w+.062,-1.041-i*.323,-.923-i*.323,base+.079-i*.152,base+.107-i*.152,6))
    available=w-2.94 if entry else w
    count=max(1,round(available/2.75))
    span=available/count
    for i in range(count):
        u=i*span+span*.49
        r=min(.97,span*.331)
        if r<.28: continue
        boxes.extend([(u-r,u+r,-.092,-.03,base+.66,base+2.49,8),
                      (u-r+.046,u+r-.046,-.115,-.09,base+.70,base+2.45,3),
                      (u-r+.055,u+r-.055,-.132,-.107,base+2.18,base+2.417,band),
                      (u-r+.055,u+r-.055,-.133,-.107,base+.72,base+.819,band),
                      (u-r-.04,u+r+.04,-.178,-.036,base+.625,base+.68,5)])
        if i%3!=1:
            # Printed panels are abstract blocks of colour with no prices
            # or replicated advertising artwork.
            boxes.extend([(u-r+.066,u+r-.066,-.125,-.108,base+.90,base+2.11,4),
                          (u-r+.092,u+.04,-.139,-.125,base+1.852,base+1.975,red),
                          (u-r+.092,u-.068,-.139,-.125,base+1.721,base+1.763,red),
                          (u+.069,u+r-.086,-.14,-.125,base+1.088,base+1.86,14 if i%2 else 15)])
    if max(a[0],a[0]+math.cos(angle)*w)>-23 and w>=3.0:
        repeats=2 if w>=6.8 else 1
        for i in range(repeats):
            street_label("БУЛМАГ",a,angle,(i+.5)*w/repeats,-.905,top-.51,
                         min(.68,w/(repeats*5.91)))
    return boxes


def service_roof(contour, roof):
    """Илюстративни обшивки, климатизация и вентилация за ниския обем."""
    c = C.coll(NAME)
    mats = [material(m) for m in ("cap", "mesh", "paint", "anthracite", "stone", "white")]

    def at(x, y, angle, parts):
        ob = shapes.boxes("SITE_rooftop", parts, mats, c)
        ob.location = (x, y, roof)
        ob.rotation_euler.z = angle

    for a, b in zip(contour, contour[1:]+contour[:1]):
        width = math.dist(a, b)
        angle = math.atan2(b[1]-a[1], b[0]-a[0])
        boxes = [(-.03,width+.03,-.069,.117,-.049,.239,4),
                 (-.048,width+.048,-.095,.141,.231,.267,0)]
        for i in range(1, math.ceil(width/2.75)):
            x = i*2.75
            boxes.append((x-.017,x+.017,-.103,.144,.224,.279,1))
        at(*a, angle, boxes)
    angle = math.radians(22.7)

    # A pair of small heat exchangers fixed on galvanized sleepers.
    for x, y, wide in [(-27.9,-8.60,True),(-29.27,-5.70,False),(-34.10,-19.95,True),
                       (-25.14,-26.73,False)]:
        length = 2.45 if wide else 1.14
        h = .95 if wide else .72
        shapes_list = [(-.48,.48,-length/2,length/2,.137,h,5),
                       (-.506,.506,-length/2-.022,length/2+.022,h,h+.047,2)]
        for side in (-1,1):
            t = side*(length/2-.168)
            shapes_list.append((-.583,.583,t-.061,t+.061,.0,.139,1))
        for d in ((-.617,.617) if wide else (0.,)):
            shapes_list.append((.478,.50,d-.43,d+.43,.20,h-.076,3))
            for i in range(9):
                z = .21+i*(h-.32)/8
                shapes_list.append((.49,.517,d-.419,d+.419,z,z+.016,0))
            px, py = x-d*math.sin(angle), y+d*math.cos(angle)
            shapes.cyl("SITE_fan", px, py, roof+h+.046, roof+h+.065, .378, mats[3], c, seg=18)
            shapes.cyl("SITE_fan", px, py, roof+h+.065, roof+h+.095, .087, mats[0], c, seg=12)
            for i in range(-4, 5):
                r = math.sqrt(.378**2-(i*.072)**2)
                shapes_list.append((-r,r,d+i*.072-.009,d+i*.072+.009,h+.064,h+.082,1))
        at(x, y, angle, shapes_list)
    at(-27.88, -8.61, angle, [(-.82,-.466,-.11,.19,.175,.42,0),
                               (-.83,-.56,.19,3.54,.18,.412,1),
                               (-.58,-.32,2.966,3.33,.18,.41,0),
                               (-.83,-.56,3.30,3.54,.0,.406,0)])
    for x, y, h in ((-31.84,-9.6,.68),(-32.68,-9.93,.79),(-36.27,-13.94,.39),
                    (-31.6,-21.6,.80),(-31.25,-22.42,.65),(-29.5,-28.0,.62),(-23.11,2.82,.38)):
        shapes.cyl("SITE_flue",x,y,roof-.008,roof+.05,.284,mats[1],c,seg=12)
        shapes.cyl("SITE_flue",x,y,roof+.04,roof+h,.157,mats[0],c,seg=14)
        shapes.cyl("SITE_flue",x,y,roof+h,roof+h+.108,.129,mats[3],c,seg=12)
        shapes.cyl("SITE_flue",x,y,roof+h+.106,roof+h+.142,.217,mats[2],c,seg=14)


def neighbor(key, coords, tags, rng):
    """Върху обемите от OSM/АГКК добавя локални детайли по видимите фасади."""
    cadastre, levels, footprint = SURVEY.get(key, (None, None, None))
    coords = footprint or coords
    near = min(math.hypot(x - 7, y - 5) for x, y in coords)
    if near > 155:
        # От тераса A през просвета между №6 и №8 се вижда и следващото каре
        # зад ул. „Беломорска“. Останалата околност запазва своя генератор.
        if key not in SURVEY:
            return
        if key != "far_east":
            rng = random.Random("far-" + key)
    contour = polygon_ccw(coords)
    if len(contour) < 3:
        return
    retail = key == "555639300"
    apartment = tags.get("building") == "apartments"
    kind = "school" if key == "303006534" else tags.get("building")
    floors = int(tags.get("building:levels", 5 if apartment else 3 if kind == "school" else 1))
    height = float(tags.get("height", 3.75 if retail else 3.55 if floors == 1 else floors * 3.05))
    if levels and levels != floors:
        height = 3.55 * levels if kind == "school" else round(height*levels/floors, 2)
        floors = levels
    base = max(grade(y) for x, y in contour)
    step = height / floors
    top = base + height
    finish = rng.choice(["facade", "white", "white", "oat"])
    if near < 30:
        finish = "faded_render"
    obj = C.prism(f"SITE_neighbors_{key}", contour, -.40, top, material(finish), NAME)
    if key != "far_east":
        obj["osm"] = key
    if cadastre:
        obj["agkk"] = cadastre
    C.prism("SITE_flatroof", contour, top, top + .17, material("stone"), NAME)
    mats = [material(m) for m in ("facade", "white", "pane", "light_pane", "paint", "shade",
                                   "lintel", "awning", "stone", "ceramic", "patina", "blue", "oak",
                                   "shop_light","poster_ochre","poster_fern","clay_render","mint_render")]
    if retail:
        service_roof(contour, top+.17)
    decor = random.Random("front-" + key)
    for j, (a, b) in enumerate(zip(contour, contour[1:] + contour[:1])):
        x, y = a
        w = math.dist(a, b)
        if w < .42:
            continue
        angle = math.atan2(b[1] - y, b[0] - x)
        # Отвън е −Y в локалното пространство на този ръб.
        nx, ny = math.sin(angle), -math.cos(angle)
        facing = (7 - x)*nx + (5 - y)*ny
        if facing < -12 and not retail:
            continue
        boxes = [(0, w, -.085, .01, top - .095, top + .16, 8),
                 (0, w, -.055, .002, -.16, base + .37, 6)]
        local_mats=mats
        if retail and min(y,b[1])> -10 and max(x,b[0])> -26:
            # Keep the seed stream for the rest of the block identical.
            for _ in range(max(1,round(w/1.76))):
                rng.choice([2,2,3])
            local_mats=mats.copy()
            boxes=market_front(contour,j,angle,w,base,top,local_mats,nx>.70 and w>8 and y>-5)
        elif retail:
            # Приземни витрини и тента към тротоара.
            n = max(1, round(w/1.76))
            span = w/n
            walkway = -.89 if nx > .3 else -.30
            boxes.extend([(0, w, -.13, -.01, base + 2.67, top - .20, 7),
                          (0, w, walkway, -.02, base + 2.60, base + 2.68, 7)])
            for i in range(n):
                u0, u1 = i*span + .055, (i+1)*span - .055
                if u1 <= u0:
                    continue
                z0 = base + .10 if i in (0, n // 2) else base + .43
                boxes.extend([(u0, u1, -.076, .01, z0, base + 2.52, rng.choice([2, 2, 3])),
                              (u0 - .033, u0, -.09, -.076, z0, base + 2.52, 4),
                              (u0, u1, -.09, -.076, base + 2.01, base + 2.05, 4),
                              (u1, u1 + .033, -.09, -.076, z0, base + 2.52, 4),
                              (u0, u1, -.10, -.076, z0, z0 + .072, 8),
                              (u0, u1, -.093, -.076, base + .96, base + 1.01, 7)])
                if nx > .25 or ny < -.82:
                    boxes.extend([(u0+.04, u1-.04, -.11, -.072, base+2.32, base+2.35, 13),
                                  (u0+.02, u1-.02, walkway+.065, walkway+.11, base+2.571, base+2.598, 13)])
                    if z0 > base+.25 and u1-u0 > .72 and decor.random() < .59:
                        # Опростени цветни рекламни карета зад витрината.
                        mid = (u0+u1)/2
                        color = decor.choice([14, 15, 7])
                        boxes.extend([(mid-.32,mid+.32,-.094,-.078,base+1.12,base+1.94,4),
                                      (mid-.29,mid+.29,-.10,-.094,base+1.17,base+1.91,color),
                                      (mid-.23,mid+.23,-.111,-.10,base+1.72,base+1.80,4),
                                      (mid-.23,mid+.08,-.111,-.10,base+1.62,base+1.66,4),
                                      (mid-.18,mid+.18,-.111,-.10,base+1.25,base+1.50,5)])
                if z0 < base + .25:
                    mid = (u0 + u1) / 2
                    boxes.extend([(mid-.028, mid+.028, -.095, -.076, z0, base+2.01, 4),
                                  (mid-.11, mid-.09, -.17, -.094, base+.87, base+1.35, 8),
                                  (mid+.09, mid+.11, -.17, -.094, base+.87, base+1.35, 8)])
                else:
                    boxes.extend([(u0-.05, u1+.05, -.68, -.59, base+2.55, base+2.59, 8),
                                  (u0+.04, u1-.04, -.082, -.076, base+2.08, base+2.48, 5)])
            if nx > .70 and min(y, b[1]) < -31 and w > 3:
                street_label("ХАВАНА", a, angle, min(2.40,w/2), -.145, top - .60, min(.74, w/6.1))
        elif w > 2.25:
            n = max(1, round(w / (3.4 if apartment else 3.1)))
            span = w/n
            if apartment and near <= 70:
                for seam in range(1, n):
                    u = span*seam
                    boxes.append((u-.021,u+.021,-.025,.01,base,top,6))
            for floor in range(floors):
                bottom = base + step*floor
                if apartment and near > 155 and key != "far_east":
                    # От това разстояние стигат отвори с различни щори и балкони.
                    for i in range(n):
                        u0, u1 = span*(i+.16), span*(i+.84)
                        pane = decor.choice([2, 2, 3, 3, 5])
                        boxes.append((u0, u1, -.09, .01, bottom+step*.26, bottom+step*.8, pane))
                        if i % 4 == 2:
                            boxes.append((u0-.31, u1+.31, -.72, .01, bottom, bottom+1.02, 5))
                    continue
                if near > 105:
                    boxes.append((.25, w-.25, -.07, .01, bottom+step*.26, bottom+step*.8, 3))
                    boxes.extend((i*span-.18, i*span+.18, -.09,-.07, bottom+step*.26,
                                  bottom+step*.8, 1) for i in range(1,n))
                    continue
                if apartment:
                    boxes.append((0, w, -.048, .01, bottom + step - .08, bottom + step, 6))
                for i in range(n):
                    if apartment and w < 13 and (floor + i) % 4:
                        continue
                    u0 = span*(i+.16)
                    u1 = span*(i+.84)
                    z0 = bottom + step * .26
                    z1 = bottom + step * .83
                    if floors == 1 and (i == n//2 or (key == "555639302" and i == n-1)):
                        z0 = bottom + .12
                    trim = decor.choice([1, 4, 4, 4, 5, 6, 8]) if apartment else 4
                    if apartment and near < 68:
                        # Отделно санирани полета и прозорци с различна дограма.
                        if decor.random() < .16:
                            panel = decor.choice([0,1,16,17])
                            boxes.append((i*span+.028, (i+1)*span-.028, -.018, 0,
                                          bottom+.03,bottom+step-.085,panel))
                        if decor.random() < .42:
                            boxes.append((u0+.04,u1-.04,-.136,-.12,z1-.44,z1-.406,trim))
                        boxes.append((u0-.04,u1+.04,-.174,-.09,z0-.045,z0+.018,trim))
                    boxes.append((u0, u1, -.096, .01, z0, z1, trim))
                    panes = 3 if near < 58 else 1
                    pw = (u1-u0-.068)/panes
                    for p in range(panes):
                        ux = u0 + .034 + p*pw
                        boxes.append((ux + .024, ux + pw - .025, -.12, -.095,
                                      z0 + .043, z1 - .043, rng.choice([2, 2, 3, 5])))
                    if apartment and near < 70 and rng.random() < .23:
                        shade = bottom + step * rng.uniform(.47,.67)
                        boxes.extend([(u0+.03,u1-.03,-.15,-.12,shade,z1-.035,rng.choice([4,5,6])),
                                      (u0+.03,u1-.03,-.167,-.15,shade,shade+.031,8)])
                        boxes.extend((u0+.045,u1-.045,-.154,-.150,shade+.119*q,shade+.119*q+.007,6)
                                     for q in range(1, int((z1-shade-.07)/.119)))
                    if apartment and i % 4 in [1, 2]:
                        boxes.extend([
                            (u0 - .25, u1 + .25, -.91, 0, bottom + .05, bottom + .19, 4),
                            (u0 - .25, u1 + .25, -.91, -.81, bottom + .19, bottom + 1.01, 5 if i%2 else 10),
                            (u0 - .26, u1 + .26, -.92, -.80, bottom + 1.17, bottom + 1.21, 8),
                            (u0 - .24, u0 - .17, -.81, 0, bottom + .19, bottom + 1.10, 5),
                        ])
                        if near < 65 and decor.random() < .35:
                            # На част от балконите има допълнително остъкляване.
                            width = (u1-u0+.46)/4
                            boxes.append((u0-.23,u1+.23,-.89,-.82,bottom+step-.082,bottom+step,trim))
                            for k in range(4):
                                left = u0-.23+k*width
                                boxes.extend([(left,left+.043,-.89,-.82,bottom+1.21,bottom+step-.082,trim),
                                              (left+.043,left+width,-.865,-.84,bottom+1.21,bottom+step-.082,
                                               decor.choice([2,3,3,5]))])
                    if apartment and near < 55 and rng.random() < .18:
                        boxes.append((u0, u0 + .68, -.42, -.055, z0 - .58, z0 - .08, 4))
                        boxes.append((u0+.035, u0+.49, -.43, -.42, z0-.55, z0-.105, 6))
                        boxes.extend((u0+.035, u0+.49, -.438, -.43, z0-.52+.062*h,
                                      z0-.51+.062*h, 4) for h in range(7))
                    if floors == 1:
                        boxes.append((u0 - .06, u1 + .06, -.22, -.04, z1, z1 + .045, 8))
        wall = shapes.boxes(f"SITE_fronts_{key}_{j}", boxes, local_mats, C.coll(NAME))
        wall.location = (x, y, 0)
        wall.rotation_euler.z = angle


def surroundings(rng):
    for key, kind, points, tags in osm_features():
        if kind == "building":
            if key == "555639302":
                garage_row()
            else:
                neighbor(key, points, tags, rng)
        elif kind == "highway":
            width = 6.9 if tags.get("highway") == "residential" else 3.45
            for a, b in zip(points, points[1:]):
                if key == "157323898" and -80 < a[1] < 55:
                    continue
                length = math.dist(a, b)
                if length < 1 or min(math.hypot(*p) for p in [a, b]) > 120:
                    continue
                angle = math.atan2(b[1] - a[1], b[0] - a[0])
                center = grade((a[1] + b[1])/2) + .008
                way = slab("street", -.36, length + .36, -width/2, width/2, -.30, center, "asphalt")
                way.location = (*a, 0)
                way.rotation_euler.z = angle
    neighbor("far_east", [], {"building":"apartments", "building:levels":"6"},rng)
    for u, v in [(-6.7, -25.3), (-14.65, -13.1), (-6.72, 4.65), (-14.8, 21.3), (-6.61, 28.5)]:
        asset("street_lamp_01", u, v, grade(v), 1, 0)


def tree_mesh(rng, index, distant=False):
    """Споделени мешове с клони и отделни листа, с по-малък детайл в далечината."""
    vertices, faces, materials = [], [], []

    def facet(coords, color):
        start = len(vertices)
        vertices.extend(coords)
        faces.append(tuple(range(start, start + len(coords))))
        materials.append(color)

    def branch(a, b, near, far, steps=6):
        axis = (b - a).normalized()
        u = axis.orthogonal().normalized()
        v = axis.cross(u)
        ring = [u * math.cos(j * 2 * math.pi / steps) + v * math.sin(j * 2 * math.pi / steps)
                for j in range(steps)]
        for p, q in zip(ring, ring[1:] + ring[:1]):
            facet([a + p * near, a + q * near, b + q * far, b + p * far], 0)

    def crown(origin, direction):
        # Асиметрична корона. Различни зелени тонове и експозиция на двете страни.
        tone = rng.choice([1, 3, 4])
        for i in range(32 if distant else 145):
            offset = Vector([rng.gauss(0, v) for v in (0.50, 0.43, 0.42)])
            if offset.length > 1.12:
                offset = offset.normalized() * 1.12
            center = origin + offset + direction * rng.random() * 0.42
            angle = rng.random() * 2 * math.pi
            length = rng.uniform(.066, .148) * (2.15 if distant else 1)
            u = Vector((math.cos(angle), math.sin(angle), rng.uniform(-.75, .85))) * length
            v = Vector((-math.sin(angle), math.cos(angle), rng.uniform(-.68, .68))) * length * .50
            facet([center - u, center - v, center + u, center + v], rng.choice([1, 2, 3, 4, tone, tone]))

    a = Vector((0, 0, -.12))
    b = Vector((.11, -.05, 2.45))
    branch(a, b, .214, .165, 12)
    for i in range(9):
        angle = i * 2.399 + rng.uniform(-.23, .23)
        radius = rng.uniform(.9, 1.8) * (1 - i * .06)
        end = Vector((radius * math.cos(angle), radius * math.sin(angle), 3.68 + i * .41))
        pivot = b.lerp(end, .45) + Vector((-.20, .14, .04))
        branch(b, pivot, .120 - i * .005, .068)
        branch(pivot, end, .068, .034)
        for j in range(5):
            phi = angle + rng.uniform(-1.5, 1.5)
            fork = Vector((math.cos(phi), math.sin(phi), rng.uniform(.10, 1.2))) * rng.uniform(.74, 1.3)
            tip = end + fork
            branch(end, tip, .031, .012)
            crown(tip, fork.normalized())
            for k in (-1, 1):
                bud = Vector((-.48 * k * fork.y, .48 * k * fork.x, .56)) + fork * rng.uniform(.08, .68)
                branch(tip, tip + bud, .012, .006, 4)
                crown(tip + bud, bud.normalized())
    mesh = bpy.data.meshes.new("SITE_canopy%d" % index)
    mesh.from_pydata(vertices, [], faces)
    palette = "shade" if distant else "leaves"
    for m in ["bark"] + [palette + str(i) for i in range(1, 5)]:
        mesh.materials.append(material(m))
    mesh.polygons.foreach_set("material_index", materials)
    mesh.update()
    return mesh


def hydrangea(x, y, rng, dz=0.0):
    """Цветни глави с малки отделни листенца в саксиите на входа."""
    verts, petals, colors = [], [], []
    for i in range(7):
        a = i * 2.4
        reach = .205 if i else .015
        head = Vector((x + math.cos(a) * reach, y + math.sin(a) * reach, 1.10 + dz + rng.uniform(-.06, .06)))
        if not i:
            head.z += .14
        shapes.tube("SITE_stem", [(x, y, .653 + dz), (x, y, .89 + dz), head], .004, material("leaves1"), C.coll(NAME))
        radius = rng.uniform(.097, .121)
        for j in range(71):
            z = 1 - 1.72 * (j + .5) / 71
            r = math.sqrt(1 - z * z)
            normal = Vector((math.cos(j * 2.3999) * r, math.sin(j * 2.3999) * r, z))
            origin = head + normal * (radius * rng.uniform(.91, 1.03))
            tangent = normal.orthogonal().normalized()
            radial = tangent.cross(normal)
            for k in range(4):
                angle = k * math.pi / 2 + j
                u = math.cos(angle) * tangent + math.sin(angle) * radial
                v = u.cross(normal)
                far = origin + u * .020 + normal * .005
                base = len(verts)
                verts.extend([origin, far + v * .011, far + u * .009 + normal * .002, far - v * .011])
                petals.append((base, base + 1, base + 2, base + 3))
                colors.append(rng.choice((0, 0, 1, 2)))
    mesh = bpy.data.meshes.new("SITE_blooms")
    mesh.from_pydata(verts, [], petals)
    for name in ("wall_white", "white", "paint"):
        mesh.materials.append(material(name))
    mesh.polygons.foreach_set("material_index", colors)
    mesh.update()
    C.coll(NAME).objects.link(bpy.data.objects.new("SITE_flowers", mesh))


def vehicle(name, color, location, yaw, *, wagon=False, slope=0):
    """Собствен схематичен автомобил със заоблени арки, отделни врати и стъкла."""
    materials = [
        C.pbr("SITE_auto_" + name, color, .245, metal=.53, coat=.65),
        C.pbr("SITE_auto_window", "#23323c", .125, metal=.24, coat=.52),
        C.pbr("SITE_auto_black", "#171b20", .42),
        C.pbr("SITE_auto_rim", "#adb4b5", .23, metal=.78),
        C.pbr("SITE_auto_lens", "#e7ecec", .18, metal=.47),
        C.pbr("SITE_auto_red", "#b21f19", .20, metal=.24, coat=.53),
        C.pbr("SITE_auto_rubber", "#24262a", .71),
        C.pbr("SITE_auto_plate", "#e7e5df", .4),
    ]
    verts, faces, mats, smooth = [], [], [], []
    indices = {}

    def facet(points, mat, normal, blend=False):
        points = [Vector(p) for p in points]
        if (points[1] - points[0]).cross(points[2] - points[1]).dot(Vector(normal)) < 0:
            points.reverse()
        face = []
        for v in points:
            key = (*v, mat, blend)
            if key not in indices:
                indices[key] = len(verts)
                verts.append(tuple(v))
            face.append(indices[key])
        faces.append(face)
        mats.append(mat)
        smooth.append(blend)

    def block(x, y, z, w, d, h, m):
        center, width = Vector((x, y, z)), Vector((w, d, h)) / 2
        for axis in range(3):
            u, v = (axis+1)%3, (axis+2)%3
            for sign in (-1, 1):
                normal = Vector((0, 0, 0))
                normal[axis] = sign
                corners = []
                for a, b in ((-1,-1), (1,-1), (1,1), (-1,1)):
                    corner = center + normal * width[axis]
                    corner[u] += a * width[u]
                    corner[v] += b * width[v]
                    corners.append(corner)
                facet(corners, m, normal)

    # Сечения на каросерията с изрязване около всяко от четирите колела.
    axles = (-1.36, 1.31)
    stations = [-2.10, -2.05, -1.94, -1.84, -.83, -.23, 0, .51, .87, 1.75, 1.91, 2.04, 2.1]
    for axle in axles:
        stations.extend(axle + .367 * math.cos(j*math.pi/12) for j in range(13))
        stations.extend([axle - .381, axle + .381])
    stations.sort()
    for s in (-1, 1):
        previous = None
        for x in stations:
            delta = min(abs(x-a) for a in axles)
            base = .315 + math.sqrt(max(0, .367**2 - delta**2)) if delta < .368 else .19
            taper = max(0, (abs(x)-1.75)/.35)**2
            y = .889 - .155*taper
            z = .956 - .13*max(0, (x-.88)/1.22)**1.4 - .072*taper
            row = [(x, s*.55, base), (x, s*(y-.039), base), (x, s*y, base+.042),
                   (x, s*(y+.012), max(base+.064, z-.20)), (x, s*(y-.008), z-.089),
                   (x, s*(y-.055), z-.018), (x, s*(y-.113), z), (x, 0, z+.028)]
            if previous:
                for i in range(len(row)-1):
                    norm = (0,s,0) if 0 < i < 5 else (0,0,-1 if i == 0 else 1)
                    facet((row[i], row[i+1], previous[i+1], previous[i]),
                          2 if not i else 0, norm, True)
            if x == stations[0] or x == stations[-1]:
                facet([*row, (x, 0, .19)], 0, (x,0,0))
            previous = row
        block(0, s*.855, .215, 1.90, .044, .079, 2)
        for x in (-.211, .882, -.908):
            block(x, s*.89, .573, .008, .016, .62, 2)

    # Профили през покрива. Плавният наклон на челното стъкло продължава в
    # покрива и задния капак; самите стъкла са изпъкнали и имат гумена рамка.
    high = 1.53 if wagon else 1.475
    rear = -1.53 if wagon else -1.18
    spans = [
        (-1.84 if wagon else -1.74, .721, .968, -1.87 if wagon else -1.75, .911),
        (rear, .627, high-.096, -1.515 if wagon else -1.34, .921),
        (-.92, .605, high-.016, -1.03, .898),
        (-.19, .611, high, -.20, .881),
        (.35, .613, high-.075, .41, .883),
        (1.24, .731, .947, 1.26, .889),
    ]

    def section(t):
        k = min(4, int(t))
        a, b, d, e = (spans[max(0,min(i,5))] for i in [k-1, k, k+1, k+2])
        t -= k
        return tuple(v + .5*t*((w-u) + t*((2*u-5*v+4*w-j) + t*(-u+3*v-3*w+j)))
                     for u,v,w,j in zip(a,b,d,e))

    def roof(t, q):
        x, y, z, _, _ = section(t)
        bias = max(0, t-4) - max(0, 1-t)
        return (x + .047*bias*(1-q*q), q*y, z+.032*(1-q*q))

    def sidewall(t, s, q):
        x, y, z, u, v = section(t)
        return (x*(1-q) + u*q, s*(y*(1-q) + .851*q + .028*math.sin(math.pi*q)), z*(1-q) + v*q)

    def pin(a, b, radius, mat, seg=6):
        a,b = Vector(a),Vector(b)
        axis = (b-a).normalized()
        v = axis.orthogonal().normalized()
        u = axis.cross(v)
        ring = [(u * math.cos(j*2*math.pi/seg) + v * math.sin(j*2*math.pi/seg))*radius
                for j in range(seg)]
        for d,e in zip(ring, ring[1:]+ring[:1]):
            facet([a+d, b+d, b+e, a+e], mat, d+e, True)

    def oval(x, y, z, rx, ry, rz, mat, n=10):
        def point(a,p):
            return (x + rx*math.cos(a)*math.cos(p), y + ry*math.sin(a)*math.cos(p), z + rz*math.sin(p))
        for j in range(n):
            a,b = j*math.tau/n, (j+1)*math.tau/n
            for k in range(5):
                p,q = (k/5-.5)*math.pi, ((k+1)/5-.5)*math.pi
                parts = [point(a,p),point(b,p),point(b,q),point(a,q)]
                if k==0:
                    parts.pop(1)
                if k==4:
                    parts.pop(2)
                normal = Vector(point((a+b)/2,(p+q)/2))-Vector((x,y,z))
                facet(parts, mat, normal, True)

    steps = [0,.045,.23,.417,.49,.69,.91,.956,1,1.33,1.71,1.76,2,2.4,2.89,2.95,3,
             3.08,3.15,3.5,3.84,4,4.06,4.25,4.49,4.66,4.76,4.81,4.94,5]
    for s in (-1, 1):
        for t, t1 in zip(steps, steps[1:]):
            middle = (t+t1)/2
            windshield = .045 < middle < .956 or 4.06 < middle < 4.94
            for q, q1 in ((0,.45),(.45,.81),(.81,.928),(.928,.958),(.958,1)):
                mat = 1 if windshield and q < .92 else 2 if windshield and q < .95 else 0
                facet([roof(t,s*q),roof(t,s*q1),roof(t1,s*q1),roof(t1,s*q)], mat,(0,s*.14,1),True)
            pillar = (.417 < middle < .49 or 2.89 < middle < 3.15 or 4.76 < middle < 4.81
                      or (wagon and 1.71 < middle < 1.76))
            for q, q1 in ((0,.055),(.055,.107),(.107,.50),(.50,.936),(.936,1)):
                mat = 0
                if .417 < middle < 4.81 and q > 0:
                    mat = 2 if q < .107 or pillar else 3 if q >= .936 else 1
                facet([sidewall(t,s,q),sidewall(t,s,q1),sidewall(t1,s,q1),sidewall(t1,s,q)],
                      mat,(0,s,.28),True)
            if wagon and 1.0 <= t < 4.06:
                a = Vector(roof(t,s*.8))
                b = Vector(roof(t1,s*.8))
                a.z += .044 if t > 1.0 else .006
                b.z += .044 if t1 < 4.06 else .006
                pin(a, b, .020, 3)
                if t in (1.33,2.4,3.84):
                    pin(a, a - Vector((0,0,.051)), .026, 2)
        # Стойка и черупка на огледалото, отражател, дръжки и странична лайстна.
        pin((.69,s*.81,.981),(.67,s*.983,1.043),.038,2,8)
        oval(.676,s*.989,1.055,.097,.128,.077,0)
        oval(.625,s*.997,1.050,.063,.117,.067,2)
        oval(.582,s*.991,1.052,.025,.095,.052,3)
        pin((.725,s*1.092,1.051),(.752,s*.98,1.066),.009,4)
        for x in (-1.12,-.04):
            oval(x,s*.89,.81,.104,.013,.028,2,8)
            oval(x,s*.904,.811,.095,.019,.016,3,8)
        pin((-.88,s*.895,.296),(.884,s*.895,.296),.011,3)
        pin((-.93,s*.883,.72),(.934,s*.883,.72),.007,2)
        # Фаровете следват заоблянето на калниците.
        for end in (-1, 1):
            mat = 4 if end > 0 else 5
            facet([(end*2.117,s*.302,.682),(end*2.113,s*.74,.706),
                   (end*1.939,s*.838,.812),(end*2.109,s*.359,.772)], mat,(end,s,0))
            facet([(end*2.113,s*.74,.706),(end*1.939,s*.838,.812),
                   (end*1.736,s*.894,.787),(end*1.84,s*.89,.695)], mat,(end,s,0))
            pin((end*2.119,s*.334,.708),(end*2.119,s*.727,.734),.011,5 if end<0 else 7)
            block(end*2.11,s*.643,.382,.022,.16,.046,4 if end==1 else 5)
    # Две чистачки спрямо кривината на стъклото.
    for u,v in ((-.86,-.057),(.01,.84)):
        ts = [u + (v-u)*j/4 for j in range(5)]
        edge = [Vector(roof(4.795+.029*j,q)) + Vector((.012,0,.009)) for j,q in enumerate(ts)]
        for a,b in zip(edge, edge[1:]):
            pin(a,b,.012,2)
        pin(Vector(roof(4.99,v-.10))+Vector((.008,0,.007)),edge[2],.013,2)
    if wagon:
        pin((-1.819,.57,1.071),(-1.819,-.27,1.071),.012,2)
        pin((-1.859,.066,.991),(-1.819,.131,1.071),.015,2)

    block(2.115, 0, .608, .038, .86, .136, 2)
    block(2.113, 0, .339, .035, .866, .132, 2)
    for k in range(5):
        block(2.138, 0, .56 + k*.025, .014, .77, .007, 3)
    for k in range(4):
        block(2.135, 0, .29 + k*.036, .01, .81, .009, 6)
    block(-2.111, 0, .678, .027, 1.174, .024, 3)
    block(-2.111, 0, .249, .032, 1.335, .118, 2)
    for end in (-1, 1):
        block(end*2.136, 0, .478, .032, .48, .114, 7)
        block(end*2.157, 0, .478, .014, .40, .037, 3)
    # Гуми и алуминиеви джанти.
    for axle in axles:
        for s in (-1, 1):
            def wheel(r, y, angle):
                return (axle + r*math.cos(angle), s*y, .316 + r*math.sin(angle))
            profile = [(.027, .665), (.295, .665), (.316, .69), (.316, .832),
                       (.29, .865), (.218, .876), (.20, .881), (.183, .865), (.0, .865)]
            for j in range(22):
                a, b = [v*math.pi/11 for v in (j, j+1)]
                for k, ((r,y), (u,v)) in enumerate(zip(profile,profile[1:])):
                    strip = [wheel(r,y,a), wheel(r,y,b), wheel(u,v,b)]
                    if u:
                        strip.append(wheel(u,v,a))
                    normal = (math.cos(a), 0, math.sin(a)) if 0 < k < 4 else (0, -s if not k else s, 0)
                    facet(strip, 6 if k < 5 else (3 if k < 7 else 2), normal, True)
                if j % 2:
                    facet([wheel(.037,.886,a), wheel(.198,.886,a),
                           wheel(.198,.886,a+.13), wheel(.037,.886,b)], 3, (0,s,0))
    mesh = bpy.data.meshes.new("SITE_car_" + name)
    mesh.from_pydata(verts, [], faces)
    for mat in materials:
        mesh.materials.append(mat)
    mesh.polygons.foreach_set("material_index", mats)
    mesh.polygons.foreach_set("use_smooth", smooth)
    mesh.update()
    obj = bpy.data.objects.new(mesh.name, mesh)
    obj.location = location
    obj.rotation_euler = (0, -math.atan(slope), math.radians(yaw))
    obj.scale.x = 1.066 if wagon else 1
    C.coll(NAME).objects.link(obj)


def cafe_terrace():
    """Илюстративни маси до витрините на кафето от отсрещната страна."""
    c = C.coll(NAME)
    for i, (x, y) in enumerate(((-20.40,-29.85),(-21.72,-26.44),(-23.11,-23.14))):
        base = grade(y)
        shapes.cyl("SITE_cafe_foot", x, y, base, base+.033, .235, material("anthracite"), c, seg=16)
        shapes.cyl("SITE_cafe_leg", x, y, base+.02, base+.71, .044, material("mesh"), c, seg=10)
        shapes.cyl("SITE_cafe_top", x, y, base+.70, base+.755, .416, material("ecru"), c, seg=24)
        if i != 1:
            shapes.cyl("SITE_cafe_shaft", x, y, base+.755, base+2.67, .022, material("mesh"), c, seg=8)
            shapes.lathe("SITE_cafe_parasol", [(1.31,2.035), (1.31,2.169), (.14,2.63), (.02,2.66)],
                         material("paint"), c, seg=8, loc=(x,y,base), cap_bot=False, smooth=False)
        for turn in (0, 1, 2, 3):
            angle = .34 + turn*math.pi/2
            xx = x + math.cos(angle)*.585
            yy = y + math.sin(angle)*.585
            dims = [(-.218,.218,-.223,.223,.431,.466),(.18,.218,-.22,.22,.565,.796)]
            chair = rows("cafe_chair", dims, "green")
            legs = rows("cafe_legs", [(a,a+.022,b,b+.022,0,.72 if a>0 else .44)
                                      for a in (-.20,.188) for b in (-.206,.184)],"mesh")
            for part in (chair, legs):
                part.location = (xx, yy, base)
                part.rotation_euler.z = angle
    # Малки цветарници разделят местата за сядане от широкия тротоар.
    rng = random.Random(2081)
    for x, y in ((-18.65,-29.82),(-20.31,-25.1),(-21.91,-21.01),
                 (-22.24,-10.07),(-19.48,-9.29),(-21.16,-3.04)):
        z = grade(y)
        shapes.lathe("SITE_cafe_pot", [(.255,0),(.295,.044),(.372,.64),(.372,.68),(.342,.68),
                                       (.331,.58),(0,.57)], material("pot"), c,
                     seg=16, loc=(x, y, z))
        shapes.ph_part("potted_plant_02", "leaves", (x, y, z+.47), rng.randrange(360),
                       rng.uniform(1.0,1.33), c, "SITE_hedge_cafe")


def parking():
    # Извън пешеходната обиколка. Локалният наклон на улицата се пренася и върху колата.
    with open(os.path.join(os.path.dirname(__file__), "vehicles.json"), encoding="utf-8") as file:
        for car in json.load(file):
            vehicle(**car)


def schoolyard():
    """Периметър от OSM 986877011 и илюстративно озеленяване към училищния двор."""
    p = Vector(local_xy((33.65, -144.02)))
    q = Vector(local_xy((65.65, 123.46)))
    direction = (q - p).normalized()
    for y0, y1 in [(-75, -9.60), (-9.60, -1.20), (-1.20, 4.40), (4.40, 10.00),
                   (10.00, 13.30), (13.30, 25.60), (34.20, 72.0)]:
        start = p + direction * ((y0 - p.y) / direction.y)
        length = (y1 - y0) / direction.y
        n = math.ceil(length/2.5)
        bars = [(i*length/n, i*length/n+.066, -.043, .043, -.1, 1.56)
                for i in range(n + 1)]
        bars += [(0, length, -.028, .028, z, z+.046) for z in (.17, .79, 1.39)]
        fence = rows("school_rail", bars, "fence")
        for v in fence.data.vertices:
            v.co.z += east_grade(start.y + direction.y * v.co.x) - .04
        fence.location = (*start, 0)
        fence.rotation_euler.z = math.atan2(direction.y, direction.x)
    # Центърът на двора остава свободен. Двата реда по периферията скриват
    # хоризонта зад отсрещния път. Не разполагаме дървета в уличното платно.
    rng = random.Random(1122)
    meshes = [tree_mesh(rng, i, distant=True) for i in (2, 3)]
    sites = []
    for i in range(29):
        y = -63 + i * 4.86
        for base_x, low, high in ((34.5, 3.5, 6.35), (43, 5.85, 10.95)):
            x = base_x + rng.uniform(-2.2, 2.2)
            v = y + rng.uniform(-2.3, 2.3)
            if abs(v - (27.0 - (x - 36.5)*.705)) > 5.3:
                sites.append((x, v, rng.uniform(low, high)))
    for i in range(12):
        sites.append((rng.uniform(51, 65), 8.6 + i*5.7, rng.uniform(6.7, 11.6)))
    for x, y, height in sites:
        tree = bpy.data.objects.new("SITE_tree_back", rng.choice(meshes))
        tree.scale = (height*rng.uniform(.13, .205), height*rng.uniform(.12, .185), height*.113)
        tree.location = (x, y, east_grade(y) - .06)
        tree.rotation_euler.z = rng.random()*2*math.pi
        C.coll(NAME).objects.link(tree)


    # Ниски пояси на 33–80 м, с проход за пътя зад училищния двор.
    # Не засаждаме върху игрището, а оставяме ивица пред втория ред.
    for j in range(94):
        x = rng.uniform(33.5, 37.5) if j < 42 else rng.uniform(63, 81)
        y = (-58 + j*2.50 if j < 42 else -68 + (j-42)*2.65) + rng.uniform(-.72, .72)
        if abs(y - (27.0 - (x - 36.5)*.705)) < 4.5:
            continue
        tree = bpy.data.objects.new("SITE_hedge_park", rng.choice(meshes))
        h = rng.uniform(2.0, 4.2)
        tree.scale = (rng.uniform(.65, 1.16), rng.uniform(.72, 1.35), h*.166)
        tree.rotation_euler.z = rng.random()*2*math.pi
        tree.location = (x, y, east_grade(y) - h*.55)
        C.coll(NAME).objects.link(tree)


def street_trees(sites):
    """Два споделени CC0 меша за най-близките корони, без повторно внасяне на листата."""
    rng = random.Random(5632)
    # При паралелните UV bake задачи избягваме второ зареждане на 3.66 млн.
    # триъгълника. Геометрията за сянката запазва размерите на изходния меш.
    proxy = os.getenv("TOUR_PROXY_TREES") == "1"
    species = [("tree_small_02", 4.532637, (2.916700, 4.292477, 4.556741)),
               ("island_tree_01", 5.007119, (4.755150, 4.817679, 5.027447))]
    meshes = {}
    for i, (key, _, sizes) in enumerate(species):
        if proxy:
            obj = tree_mesh(random.Random(480+i), i+4, distant=True)
            for axis, target in enumerate(sizes):
                positions = [v.co[axis] for v in obj.vertices]
                factor = target / (max(positions)-min(positions))
                for v in obj.vertices:
                    v.co[axis] *= factor
            obj.update()
            meshes[key] = obj
        else:
            inst = C.import_model(key, c=NAME)
            src = next(o for o in inst.instance_collection.objects if o.type == "MESH")
            meshes[key] = src.data
            bpy.data.objects.remove(inst, do_unlink=True)
    for x, y, height, kind in sites:
        key, original, _ = species[kind]
        tree = bpy.data.objects.new("SITE_tree_" + key, meshes[key])
        tree["species"] = key
        k = height / original
        tree.scale = (k*rng.uniform(.85, 1.07), k*rng.uniform(.85, 1.03), k)
        tree.rotation_euler.z = rng.random()*2*math.pi
        z = (east_grade(y) if x > 18.9 else grade(y)) - .027
        tree.location = (x, y, z)
        C.coll(NAME).objects.link(tree)


def garden(rng):
    street_trees([
        (-5.35, -16.12, 7.8, 0), (-4.83, 1.36, 7.35, 0), (-5.1, 15.75, 7.25, 0),
        (-14.86, -25.20, 6.45, 1), (-14.8, 9.40, 7.36, 0), (-2.05, 18.52, 5.48, 1),
        (16.15, 18.10, 7.35, 0), (22.52, 10.02, 8.60, 0), (21.9, -.88, 6.70, 1),
        (20.88, -7.87, 8.4, 0), (20.48, -14.1, 6.95, 1), (-2.80, -19.25, 5.6, 0),
        (1.38, -32.28, 8.6, 0), (19.58, -30.18, 8.7, 0), (15.74, 25.72, 7.95, 1),
        (25.3, -19.72, 6.8, 0), (27, 4.55, 5.6, 1), (23.86, 15.88, 6.4, 1),
    ])
    trees = [tree_mesh(rng, i, distant=True) for i in (0, 1)]
    sites = []
    for j in range(10):
        sites += [(j * 6 - 52, rng.uniform(-39, -33), rng.uniform(9.7, 15)),
                  (j * 6 - 34, rng.uniform(26, 29), rng.uniform(8.7, 14)),
                  (rng.uniform(25, 33), j*6 - 32, rng.uniform(8.2, 13)),
                  (-5.2, -22 - 6*j, rng.uniform(7.5, 11)),
                  (-2.2, 22 + 6*j, rng.uniform(8, 11.6))]
    for x, y, height in sites:
        # Двата напречни реда прекъсват на тротоарите, без стволове в платното.
        if -14.45 < x < -6.65 and -145 < y < 54:
            x = -16.45
        tree = bpy.data.objects.new("SITE_tree", rng.choice(trees))
        tree.scale = (height*rng.uniform(.095, .137), height*rng.uniform(.095, .137), height*.113)
        tree.location = (x, y, (east_grade(y) if x > 18.9 else grade(y)) - .03)
        tree.rotation_euler.z = rng.random()*2*math.pi
        C.coll(NAME).objects.link(tree)

    for y in (5.92, 8.38):
        x = 14.76
        c = C.coll(NAME)
        shapes.lathe("SITE_planter", [(.181, 0), (.195, .012), (.292, .695), (.286, .707), (.265, .707),
                                       (.256, .68), (.255, .589), (0, .588)], material("pot"), c,
                     seg=48, loc=(x, y, .151))
        shapes.cyl("SITE_compost", x, y, .737, .800, .246, "soil", c)
        leaves = shapes.ph_part("potted_plant_02", "leaves", (x, y, .659 if y < 7 else .671),
                                146 if y < 7 else 252, .98 if y < 7 else .91, c, "SITE_leaf_crown")
        if leaves is not None:
            # Keep the stems in the soil. Bend the low, drooping leaves over
            # the ceramic lip, allowing only the outer tips to hang below it.
            leaves.data = leaves.data.copy()
            world = leaves.matrix_world.copy()
            local = world.inverted()
            for v in leaves.data.vertices:
                p = world @ v.co
                radius = math.hypot(p.x-x, p.y-y)
                u = max(0., min(1., (radius-.127)/.116))
                lip = .757 + .135*u*u*(3.-2.*u) - .92*max(0., radius-.313)
                # A smooth maximum avoids a hard crease in the leaf.
                p.z = .5*(p.z+lip + math.hypot(p.z-lip, .027))
                v.co = local @ p
            leaves.data.update()
        hydrangea(x, y, rng, .135)
    for i in range(26):
        y = .62 + i*.19 if i < 19 else 10.22 + (i - 19)*.17
        h = .688 if i < 19 else east_grade(9.94)
        shapes.ph_part("potted_plant_02", "leaves", (14.63 + rng.uniform(-.08, .08), y, h + .10),
                       rng.randrange(360), rng.uniform(.73, 1.02), C.coll(NAME), "SITE_leaves")
        if i in (2, 12, 21):
            hydrangea(14.63, y, rng, h - .61)
    for x, a, b in [(-4.73, .24, 1.97), (-4.96, 15.10, 28.1), (19.62, -7.6, 13.86), (18.28, 17.12, 22.30)]:
        for i in range(int((b-a)*2.1)):
            y = a + i/2.1
            base = grade(y) if x < 0 else east_grade(y)
            shapes.ph_part("shrub_02", rng.choice("abcd"),
                           (x + rng.uniform(-.1, .1), y, base - .13),
                           rng.randrange(360), rng.uniform(.52, .72), C.coll(NAME), "SITE_hedge")


def natural_belt():
    """Повторно използване на двете мрежи за кадрите над парковите ивици."""
    proxy = os.getenv("TOUR_PROXY_TREES") == "1"
    c = C.coll(NAME)
    rng = random.Random(4607)
    species = {o["species"]: o.data for o in c.objects if o.get("species")}
    for tree in list(c.objects):
        name = tree.name.split(".")[0]
        if name == "SITE_hedge_park":
            x, y = tree.location.xy
            h = tree.scale.z / .166
            if x > 60:
                # Нисък заден пояс зад терена на училището.
                tree.scale.x *= 1.24
                tree.scale.y *= 1.34
                tree.scale.z *= 1.21
                continue
            if proxy:
                continue
            for i in range(2):
                loc = (x + rng.uniform(-.72,.72), y + (i-.5)*1.1, east_grade(y) - .31)
                shapes.ph_part("shrub_02", rng.choice("abcd"), loc, rng.uniform(0,360),
                               h*rng.uniform(.42,.58), c, "SITE_hedge_park_shrub")
            bpy.data.objects.remove(tree, do_unlink=True)
        elif not proxy and name in ("SITE_tree", "SITE_tree_back"):
            sx, sy, sz = tree.scale
            if rng.random() < .66:
                tree.data = species["tree_small_02"]
                tree.scale = (sx*1.73, sy*1.33, sz*1.95)
            else:
                tree.data = species["island_tree_01"]
                tree.scale = (sx*1.21, sy*1.22, sz*1.76)

    # Отвъд откритата поляна, преди сградите в съседното каре.
    rng = random.Random(1470)
    for i in range(39):
        x = rng.uniform(147.0,164.0)
        y = -113.0 + i*4.38 + rng.uniform(-1.3,1.3)
        if abs(y - (27.0-(x-36.5)*.705)) < 5:
            continue
        tree = bpy.data.objects.new("SITE_tree_back", species[rng.choice(("tree_small_02","island_tree_01"))])
        scale = rng.uniform(2.1,3.8)
        tree.scale = (scale*1.17, scale*1.22, scale)
        tree.rotation_euler.z = rng.random()*2*math.pi
        tree.location = (x,y,east_grade(y)-.08)
        c.objects.link(tree)

    # Отвъд двата завоя на „Дедеагач“ платното продължава на запад.
    for x0,y0,n in ((-12.,-182.,17),(-25.,147.,14)):
        for i in range(n):
            x = x0 + i*3.1
            y = rng.uniform(y0, y0+14)
            tree = bpy.data.objects.new("SITE_tree_back", species[rng.choice(("tree_small_02","island_tree_01"))])
            scale = rng.uniform(2.15,3.55)
            tree.scale = (scale*1.35,scale,scale)
            tree.rotation_euler.z = rng.random()*2*math.pi
            tree.location = (x,y,-.55)
            c.objects.link(tree)

    # Плътна ниска растителност пред бялата стена срещу входа.
    for i in range(35):
        y = 2.4 + (i+.5)*.30
        x = 19.55 + rng.uniform(-.13,.13)
        z = east_grade(y)
        shapes.ph_part("potted_plant_02", "leaves", (x, y, z-.12), rng.randrange(360),
                       rng.uniform(1.33, 1.90), c, "SITE_hedge_broad")
        if not proxy and i in (0, 7, 9, 20, 33):
            hydrangea(x-.16, y, random.Random(i), z-.13)

    # Двете тревни ивици край обслужващото платно (OSM 303006533) между
    # №6 и №8 и по-далечните корони отвъд ул. „Беломорска“.
    rng = random.Random(9762)
    west = [(-153,-72,17), (-155,-82,14), (-159,-72,16), (-164,-63,12),
            (-146,-60,11), (-162,-92,14), (-160,-101,12), (-130,-57,13)]
    for i in range(9):
        x = -54 - 6.7*i + rng.uniform(-1.7,1.7)
        west.append((x, .445*x + rng.uniform(-4.2,-1.7), rng.uniform(8.7,13.4)))
        x += rng.uniform(-2.2,2.2)
        west.append((x, .445*x + rng.uniform(14.5,19.5), rng.uniform(7.7,14.4)))
    for x, y, height in west:
        key = rng.choice(("tree_small_02","island_tree_01"))
        tree = bpy.data.objects.new("SITE_tree_back", species[key])
        tree["species"] = key
        scale = height / (4.532637 if key == "tree_small_02" else 5.007119)
        tree.scale = (scale*rng.uniform(.91,1.15),scale*rng.uniform(.93,1.14),scale)
        tree.rotation_euler.z = rng.random()*2*math.pi
        tree.location = (x,y,grade(y)-.08)
        c.objects.link(tree)


def meadow():
    """Промяна в тона на тревата върху площи по-големи от единичната PBR текстура."""
    m = C.mat("grass")
    nt = m.node_tree
    if not nt.nodes.get("SITE_meadow"):
        tex = nt.nodes.new("ShaderNodeTexCoord")
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.name = "SITE_meadow"
        noise.inputs["Scale"].default_value = .37
        noise.inputs["Detail"].default_value = 4.5
        noise.inputs["Roughness"].default_value = .71
        nt.links.new(tex.outputs["UV"], noise.inputs["Vector"])
        colors = nt.nodes.new("ShaderNodeValToRGB")
        a, b = colors.color_ramp.elements
        a.position, a.color = .305, (.33, .54, .52, 1)
        b.position, b.color = .74, (1.95, 1.64, 1.25, 1)
        mid = colors.color_ramp.elements.new(.50)
        mid.color = (.96, 1.04, .91, 1)
        nt.links.new(noise.outputs["Fac"], colors.inputs["Fac"])
        color = C._bsdf(m).inputs["Base Color"]
        blend = nt.nodes.new("ShaderNodeMix")
        blend.data_type = "RGBA"
        blend.blend_type = "MULTIPLY"
        blend.inputs["Factor"].default_value = 1.0
        nt.links.new(color.links[0].from_socket, blend.inputs[6])
        nt.links.new(colors.outputs["Color"], blend.inputs[7])
        nt.links.new(blend.outputs[2], color)
    if os.getenv("TOUR_PROXY_TREES") == "1":
        return
    rng = random.Random(349)
    for x, start, end in ((19.04,-8,14.4), (20.1,-13.1,-9.6), (19.15,15.2,21.8)):
        for i in range(math.ceil((end-start)/.18)):
            px = x+rng.uniform(.07, .37)
            py = start + i*.18+rng.uniform(-.11,.11)
            shapes.ph_part("grass_medium_02", rng.choice("abc"), (px,py,east_grade(py)-.066),
                           rng.randrange(360), rng.uniform(.86, 1.57), C.coll(NAME), "SITE_hedge_grass")


def lights(bds=False):
    """Дневна светлина и отразено осветление, като при интериорна фотография."""
    # Леките панели следват размера на прозорците и посоката на техните портали.
    for ob in bpy.data.objects:
        if ob.type != "LIGHT" or ob.data.type == "SUN":
            continue
        if ob.name.startswith("PORTAL_") or ob.location.z > 12.2:
            ob.hide_render = True
    for point, size, offset, watts in [((18.0, 5.2, 4.5), 10.0, (0, 78, 0), 660),
                                       ((9.5, 12.30, 8.3), 2.4, (-90, 0, 0), 44)]:
        ob = C.light("SITE_outdoor_fill", "AREA", point, offset, energy=watts, temp=6150, size=size, c=DAYLIGHT)
        ob.visible_glossy = False
        ob.visible_transmission = False
    for op in structure.opening_records():
        if not op["portal"]:
            continue
        ix, iy, iz = op["inward"]
        at = op["inner_face"]
        x, y, z = op["x"], op["y"], op["z"]
        pos = (at + ix * .025 if ix else sum(x) / 2, at + iy * .025 if iy else sum(y) / 2, sum(z) / 2)
        w, h = (y[1] - y[0] if ix else x[1] - x[0]) - .08, z[1] - z[0] - .08
        watts = 8.2 if op["apt3"] else 5.1
        ob = C.light("SITE_DAY_" + op["id"], "AREA", pos, energy=watts * w * h, temp=6150,
                     size=w, size_y=h, c=DAYLIGHT)
        ob.rotation_euler = (-Vector(op["inward"])).to_track_quat("Z", "Y").to_euler()
        ob.visible_glossy = False
        ob.visible_transmission = False
    # Задната стена на стълбището по проекта е плътна.
    bounce = [(12.55, 10.20, z, 17) for z in (2.78, 6.12, 9.0, 11.46)]
    if bds:
        bounce += [(1.48, 7.26, 7.78, 22), (8.76, 8.95, 7.85, 10), (3.4, 7.02, 7.89, 15),
                   (1.90, 5.3, 7.85, 17), (7.2, 7.1, 7.8, 12)]
    for px, py, pz, watts in bounce + [(2, 3.8, 7.95, 14), (2.1, 10.05, 7.9, 15), (6.1, 10.05, 7.9, 12),
                              (11.95, 7.4, 1.9, 8), (11.95, 7.4, 5.15, 7),
                              (11.95, 7.4, 8.05, 7), (11.95, 7.4, 10.95, 7), (7.02, 7.20, 7.85, 7)]:
        if bds or py > 9:
            ob = C.light("SITE_bounce", "POINT", (px, py, pz + .34), energy=watts, temp=5550,
                         shadow_soft=.48 if px > 8 else .63, c=DAYLIGHT)
        else:
            ob = C.light("SITE_bounce", "AREA", (px, py, pz), (180, 0, 0), energy=watts, temp=5550,
                         size=1.48, c=DAYLIGHT)
        ob.visible_glossy = False
        ob.visible_transmission = False


def balance_lights():
    """По-малко запълване до прозорците и запазена видимост на изводите в дълбочина."""
    for ob in bpy.context.scene.objects:
        if ob.type != "LIGHT":
            continue
        if ob.name.startswith(("SITE_DAY_", "APT4_F2_day_")):
            ob.data.energy *= .53
            ob.data.color = C.kelvin(7050)[:3]
        elif ob.name.startswith(("SITE_bounce", "APT4_F2_bounce")):
            x, y = ob.location.xy
            if y < 4.55 or (x < 8.18 and y > 8.3):
                ob.data.energy *= .18
        elif ob.name.startswith("SITE_outdoor_fill"):
            ob.data.energy *= .63


def build(bds=False, site=True):
    for name in (NAME, DAYLIGHT):
        group = C.coll(name)
        for ob in list(group.all_objects):
            bpy.data.objects.remove(ob, do_unlink=True)
    rng = random.Random(366)
    if site:
        ground()
        drainage()
        leaf_litter()
        surroundings(rng)
        garden(rng)
        schoolyard()
        parking()
        cafe_terrace()
        natural_belt()
        meadow()
    structure._test_world()
    angles = (90 - structure.SUN_ELEVATION, 0, 180 - structure.SUN_BEARING)
    C.light("SITE_sun", "SUN", (0, 0, 20), angles, 7.50, temp=6020,
            shadow_soft=.65, c=DAYLIGHT)
    lights(bds=bds)
    return C.coll(NAME)
