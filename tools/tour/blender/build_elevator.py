"""Шумен • асансьорът по плановете на партера и трите етажа.

Тясната шахта е 1,65 × 1,85 м. Затова, както на чертежа, двете крила
се прибират телескопично на изток. Кабината, вътрешните крила, осветлението
и панелът имат общ родител. Всички размери и премествания са в метри.
"""

import math

import bmesh
import bpy
import common as C

LEVELS = ("G", "F1", "F2", "F3")
HEIGHTS = [C.LOBBY_Z] + [C.LEVEL[L] for L in LEVELS[1:]]
CAR = "CORE_CABIN_car"
CAR_BODY = "CORE_CABIN"
X0, X1 = 9.565, 10.665
Y0, Y1 = 8.36, 9.84
DOOR_X0, DOOR_X1 = 9.67, 10.57
DOOR_Y = 8.00
# Втората двойка е монтирана на самата кабина, със собствен праг.
LAND_TRACKS = (8.108, 8.153)
CABIN_TRACKS = (8.235, 8.280)
# При отворено положение двете крила застават едно зад друго в рамките
# на шахтата. Широчината на прохода остава 90 см.
LEAVES = ((9.660, 10.118, .924), (10.121, 10.582, .462))
LEVEL_PREFIXES = ["CORE_%s_elev" % L for L in LEVELS]
DISPLAYS = LEVEL_PREFIXES + [CAR_BODY]
SCREEN = "CORE_lift_screen"
LED = "CORE_lift_led"
WALNUT = "CORE_lift_walnut"
SATIN = "CORE_lift_satin"
KEY = "CORE_lift_key"


def _doors(prefix):
    return [dict(node="%s_slide%d" % (prefix, i), axis=[1, 0, 0], distance=d)
            for i, (_, _, d) in enumerate(LEAVES)]


def motion_spec():
    """Подвижните групи са описани в покой, със затворена кабина на партера."""
    return dict(node=CAR, axis=[0, 0, 1], heights=HEIGHTS,
                center=[10.115, 9.11], door=[10.12, DOOR_Y],
                bounds=[X0, X1, Y0, Y1], threshold=[DOOR_X0, DOOR_X1, DOOR_Y, Y0],
                cabin=_doors(CAR_BODY), landings=[_doors(p) for p in LEVEL_PREFIXES],
                displays=[["%s_display%d" % (p, i) for i in range(4)] for p in DISPLAYS],
                arrows=[[p + "_up", p + "_down"] for p in DISPLAYS],
                calls=[p + "_call" for p in LEVEL_PREFIXES],
                buttons=[CAR_BODY + "_button%d" % n for n in range(4)])


def _index(level):
    value = LEVELS.index(level) if level in LEVELS else float(level)
    if not 0 <= value <= 3:
        raise ValueError("Асансьорът обслужва нива G, F1, F2 и F3")
    return value


def _integer(level):
    value = _index(level)
    if int(value) != value:
        raise ValueError("Посочете цяло число за етаж")
    return int(value)


def height(level):
    """Дробното ниво задава линейно положение между две точни коти."""
    p = _index(level)
    low, high = math.floor(p), math.ceil(p)
    return HEIGHTS[low] + (p - low) * (HEIGHTS[high] - HEIGHTS[low])


def _slide(prefix, u):
    for obj in _doors(prefix):
        bpy.data.objects[obj["node"]].location.x = obj["distance"] * u


def position(level, progress, display=None, target=None):
    """level = 0…3 или G/F1/F2/F3. Кабината се движи между спирки само
    при затворени врати. display управлява цифрата, target свети на таблото.
    """
    t, level = float(progress), _index(level)
    if not math.isfinite(t):
        raise ValueError("Невалидна позиция на вратите")
    t = min(1., max(0., t))
    if t and level != int(level):
        raise ValueError("Вратите могат да се отварят само на етаж")
    digit = _integer(display) if display is not None else math.floor(level + .5)
    destination = _integer(target) if target is not None else None
    car = bpy.data.objects.get(CAR)
    if car is None and t:
        raise ValueError("За отваряне е нужна кабина. Използвайте build(cabin=True).")
    u = t * t * (3 - 2 * t)
    for i, prefix in enumerate(LEVEL_PREFIXES):
        _slide(prefix, u if level == i else 0.)
    if car is not None:
        car.location.z = height(level)
        _slide(CAR_BODY, u)
        for i in range(4):
            button = bpy.data.objects[CAR_BODY + "_button%d" % i]
            button.data.materials[1] = bpy.data.materials["CORE_btn_ring" if i == destination else SATIN]
            button.location.x = X1 - .022 + (.002 if i == destination else 0.)
    for prefix in DISPLAYS if car is not None else LEVEL_PREFIXES:
        for i in range(4):
            bpy.data.objects[prefix + "_display%d" % i].hide_render = i != digit
        bpy.data.objects[prefix + "_up"].hide_render = destination is None or level >= destination
        bpy.data.objects[prefix + "_down"].hide_render = destination is None or level <= destination
    return car


def _materials():
    C.pbr(SCREEN, "#151b20", rough=.21, coat=.25)
    C.pbr(SATIN, "#898b89", rough=.32, metal=.75)
    C.pbr(KEY, "#e9e9e5", rough=.45, metal=.30)
    C.pbr(WALNUT, "#956e4e", rough=.39, tex="natural_walnut_veneer",
          tile=1.45, nor=.18, tex_mix=.81, coat=.08)
    C.emission(LED, "#bdeaff", 3.8)


class _Assembly:
    """Работа в равнината на етажа или в локалната система на кабината."""

    def __init__(self, core, level, parent=None):
        self.core = core
        self.level = level
        self.parent = parent
        self.c = core.lc(level)
        self.z = 0. if parent is not None else core.FLOOR_Z[level]
        self.pre = CAR_BODY if parent is not None else "CORE_%s_elev" % level

    def add(self, obj):
        if self.parent is not None:
            obj.parent = self.parent
        return obj

    def mesh(self, name, boxes, mats, bevel=.0):
        obj = self.core.mk(self.pre + "_" + name, boxes, mats, self.c)
        if bevel:
            C.bevel(obj, bevel, 1, harden=False)
        return self.add(obj)

    def sliders(self, tracks):
        """Плътни подвижни панели с черни уплътнения към допиращите се ръбове."""
        z = self.z
        cab = self.parent is not None
        for i, ((x0, x1, distance), y) in enumerate(zip(LEAVES, tracks)):
            edge = (x1 - .002, x1) if i == 0 else (x0, x0 + .002)
            plane = (y + .033, y + .034) if cab else (y - .001, y)
            panels = [((x0, x1, y, y + .033, z + .006, z + 2.118), 0),
                      ((*edge, *plane, z + .007, z + 2.115), 1)]
            if i == 0:
                # Застъпване зад видимата фуга на телескопичните панели.
                # Уплътнението остава пред задната релса и при отваряне.
                panels.append(((x1 - .003, x1 + .011, y + .030, y + .043,
                                z + .006, z + 2.118), 1))
            obj = self.mesh("slide%d" % i, panels, ["CORE_steel", "CORE_handle_black"], .0009)
            self.core.tag(obj, "wall", self.level)
            C.tag(obj, motion="elevator_slide", distance=distance)

    def sill(self, y0, y1, tracks):
        z = self.z
        x0, x1 = DOOR_X0 - .014, DOOR_X1 + .014
        threshold = self.mesh("sill", [(x0, x1, y0, y1, z - .026, z + .002)],
                              "CORE_sill_alu", .001)
        self.core.tag(threshold, "floor", self.level)
        self.mesh("grooves", [(x0, x1, y + .01, y + .021, z + .002, z + .0026)
                              for y in tracks], "CORE_handle_black")

    def button(self, name, loc, digit=None, level=None):
        """Точните центрове на бутоните са и цели за интеракция в модела."""
        inside = digit is not None
        scale = .036 if inside else .035
        bm = bmesh.new()
        self.core.cyl(bm, (0, 0, 0), (0, -.006, 0), scale, 24)
        self.core.cyl(bm, (0, -.006, 0), (0, -.007, 0), scale - .002, 24, mi=1)
        self.core.cyl(bm, (0, -.007, 0), (0, -.011, 0), scale - .005, 24, mi=2)
        if inside:
            # Тактилни точки с цифрата отстрани на бутона.
            masks = [(2, 4, 5), (1,), (1, 2), (1, 4)]
            for dot in masks[digit]:
                x = .046 + .004 * ((dot - 1) // 3)
                z = .004 - .004 * ((dot - 1) % 3)
                self.core.cyl(bm, (x, .0005, z), (x, -.0015, z), .0012, 6, mi=2)
        else:
            directions = (1,) if level == 0 else (-1,) if level == 3 else (1, -1)
            for sign in directions:
                z = .006 * sign if len(directions) == 2 else -.003 * sign
                for d in (-1, 1):
                    self.core.cyl(bm, (d * .010, -.0115, z),
                                  (0., -.0115, z + sign * .009), .0017, 6)
        obj = self.add(self.core._finish(self.pre + "_" + name, bm,
                       ["CORE_handle_black", "CORE_btn_ring", KEY], self.c, uv=False))
        C.smooth(obj, 42)
        obj.location = loc
        if inside:
            obj.rotation_euler.z = -math.pi / 2
            C.tag(obj, motion="floor_button", destination=digit)
            glyph = self.core._number(obj.name + "_label", digit, .032, (0., -.0125, 0.),
                                      0, self.c, "CORE_text_black")
            glyph.parent = obj
        else:
            C.tag(obj, motion="call_button", destination=level)
        return obj

    def display(self, loc, angle=0):
        """Седемсегментна индикация и две стрелки. Всички цифри пазят
        една и съща локална позиция независимо от видимостта при рендер."""
        segments = [(-.017, .017, .029, .034), (.014, .019, .002, .028),
                    (.014, .019, -.028, -.002), (-.017, .017, -.034, -.029),
                    (-.019, -.014, -.028, -.002), (-.019, -.014, .002, .028),
                    (-.016, .016, -.0025, .0025)]
        for number, bars in enumerate(("012345", "12", "01643", "01623")):
            boxes = []
            for ch in bars:
                x0, x1, z0, z1 = segments[int(ch)]
                shift = .009 if number == 1 else .025
                boxes.append((x0 + shift, x1 + shift, -.0015, 0., z0, z1))
            obj = self.mesh("display%d" % number, boxes, LED)
            obj.location = loc
            obj.rotation_euler.z = math.radians(angle)
            C.tag(obj, motion="display", digit=number)
        for name, sign in (("up", 1), ("down", -1)):
            bm = bmesh.new()
            for s in (-1, 1):
                self.core._box_between(bm, (-.037 + s * .016, -.001, -sign * .005),
                                       (-.037, -.001, sign * .011), .001, .005)
            arrow = self.add(self.core._finish(self.pre + "_" + name, bm, [LED], self.c))
            arrow.location = loc
            arrow.rotation_euler.z = math.radians(angle)
            C.tag(arrow, motion="direction", direction=sign)

    def landing(self, index):
        """Облицовка и каса към коридора. Зад касата мястото е проходимо."""
        x0, x1, z = DOOR_X0, DOOR_X1, self.z
        frame = [(9.518, x0, 7.977, 8., z, z + 2.10),
                 (x1, 10.722, 7.977, 8., z, z + 2.10),
                 (9.518, 10.722, 7.977, 8., z + 2.10, z + 2.305),
                 (9.57, x0, 8., 8.102, z, z + 2.10),
                 (x1, 10.67, 8., 8.102, z, z + 2.10),
                 (9.57, 10.67, 8., 8.102, z + 2.10, z + 2.15)]
        ob = self.mesh("frame", frame, "CORE_steel", .002)
        self.core.tag(ob, "wall", self.level)
        self.mesh("trim", [(x0 - .022, x0, 8.103, 8.106, z + .004, z + 2.10),
                           (x1, x1 + .025, 8.103, 8.106, z + .004, z + 2.10),
                           (x1, x1 + .036, 8.192, 8.206, z + .004, z + 2.10),
                           (x0 - .025, x0, 8.192, 8.206, z + .004, z + 2.10)],
                  "CORE_handle_black")
        self.sliders(LAND_TRACKS)
        self.sill(7.976, 8.207, LAND_TRACKS)
        self.mesh("screen", [(10.003, 10.237, 7.966, 7.977, z + 2.145, z + 2.257)], SCREEN, .002)
        self.display((10.12, 7.9655, z + 2.201))
        self.mesh("call_plate", [((10.855, 10.967, 7.983, 8., z + .967, z + 1.191), 0),
                                 ((10.861, 10.961, 7.979, 7.983, z + .975, z + 1.183), 1)],
                  ["CORE_steel", SCREEN], .002)
        self.button("call", (10.911, 7.979, z + 1.079), level=index)
        self.core._number(self.pre + "_floor", index, .145, (11.081, 7.993, z + 1.552),
                          0, self.c, "CORE_door_frame")

    def cabin(self):
        # Под с периферна вложка, неръждаеми прагове и гарнитура.
        floor = self.mesh("floor", [((X0 - .050, X1 + .050, Y0, Y1 + .05, -.099, -.014), 0),
                                   ((X0, X1, Y0, Y1, -.014, -.0015), 1),
                                   ((X0 + .052, X1 - .052, Y0 + .066, Y1 - .051, -.0015, 0.), 2)],
                          [SATIN, "CORE_handle_black", "stone_beige"], .0006)
        self.core.tag(floor, "floor", self.level)
        self.sill(8.224, Y0, CABIN_TRACKS)
        self.sliders(CABIN_TRACKS)
        # Вътрешното лице, обратната страна на крилата и осветен праг.
        x0, x1 = DOOR_X0, DOOR_X1
        self.mesh("jamb", [(X0 - .012, x0, 8.320, Y0, 0., 2.10),
                           (x1, X1 + .012, 8.320, Y0, 0., 2.10),
                           (X0 - .012, X1 + .012, 8.320, Y0, 2.10, 2.30)],
                  "CORE_steel", .0018)
        self.mesh("gasket", [(x0 - .012, x0, 8.317, 8.320, 0., 2.10),
                             (x1, x1 + .012, 8.317, 8.320, 0., 2.10),
                             (x1, x1 + .025, 8.224, 8.230, 0., 2.10),
                             (x0 - .025, x0, 8.224, 8.230, 0., 2.10)],
                  "CORE_handle_black")
        # Цялостна метална кутия с разфугована ламперия и матови цокли.
        shell = [(X0 - .048, X0 - .008, Y0 - .005, Y1 + .008, -.014, 2.30),
                 (X1 + .008, X1 + .048, Y0 - .005, Y1 + .008, -.014, 2.30),
                 (X0 - .048, X1 + .048, Y1 + .008, Y1 + .052, -.014, 2.30),
                 (X0 - .048, X1 + .048, Y0, Y1 + .052, 2.30, 2.35)]
        casing = self.mesh("shell", shell, "CORE_steel")
        self.core.tag(casing, "wall", self.level)
        trim, veneer = [], []
        for xa, xb in [(X0 - .008, X0), (X1, X1 + .008)]:
            trim += [(xa, xb, Y0, Y1, -.0015, .091),
                     (xa, xb, Y0, Y1, 2.19, 2.30)]
            for a, b in ((Y0 + .038, 8.813), (8.825, 9.289), (9.301, Y1 - .038)):
                veneer.append((xa, xb, a, b, .10, 2.18))
        trim += [(X0, X1, Y1, Y1 + .008, -.0015, .091),
                 (X0, X1, Y1, Y1 + .008, 2.19, 2.30)]
        veneer += [(a, b, Y1, Y1 + .008, .10, 2.18)
                   for a, b in [(X0 + .034, 9.931), (9.943, 10.287), (10.299, X1 - .034)]]
        self.mesh("trim", trim, "CORE_steel", .001)
        panels = self.mesh("walnut", veneer, WALNUT, .0013)
        self.core._swap_uv(panels, 0)
        # Огледало, заподлицо с рамката, и фини светлинни линии.
        self.mesh("mirror", [((9.67, 10.56, Y1 - .016, Y1, 1.029, 2.121), 0),
                             ((9.676, 10.554, Y1 - .021, Y1 - .016, 1.035, 2.115), 1)],
                  [SATIN, "mirror"], .001)
        self.mesh("accent", [(x, x + .008, Y1 - .004, Y1, .264, 2.12)
                             for x in (9.622, 10.600)], "led_warm")
        self.rails()
        self.controls()
        self.ceiling()

    def rails(self):
        bm = bmesh.new()
        self.core.cyl(bm, (9.672, 9.766, .91), (10.558, 9.766, .91), .018, 20)
        self.core.cyl(bm, (9.64, 8.51, .91), (9.64, 9.727, .91), .018, 20)
        for x in (9.746, 10.484):
            self.core.cyl(bm, (x, 9.766, .91), (x, Y1, .91), .012, 14)
            self.core.cyl(bm, (x, Y1 - .008, .91), (x, Y1, .91), .023, 16, mi=1)
        for y in (8.589, 9.646):
            self.core.cyl(bm, (X0, y, .91), (9.64, y, .91), .012, 14)
            self.core.cyl(bm, (X0, y, .91), (X0 + .008, y, .91), .023, 16, mi=1)
        rail = self.add(self.core._finish(CAR_BODY + "_rail", bm,
                        ["steel_brushed", "CORE_handle_black"], self.c))
        C.smooth(rail, 40)

    def controls(self):
        # Дясно табло при влизане. Локално −Y гледа към центъра на кабината.
        yc, x = 8.815, X1 - .022
        self.mesh("control",
                  [((x + .004, X1, yc - .152, yc + .152, .717, 1.689), 0),
                   ((x, x + .004, yc - .146, yc + .146, .723, 1.683), 1),
                   ((x - .004, x, yc - .119, yc + .119, 1.434, 1.624), 2)],
                  ["CORE_handle_black", "CORE_steel", SCREEN], .002)
        self.display((x - .0045, yc, 1.529), -90)
        for i in range(4):
            y = yc + (.066 if i % 2 == 0 else -.066)
            self.button("button%d" % i, (x, y, 1.005 + i // 2 * .132), digit=i)
        # Високоговорител и две хоризонтални линии в панела.
        slots = [(x - .0009, x, yc - .055, yc + .055, h, h + .003)
                 for h in (1.284, 1.295, 1.306, 1.317, 1.328)]
        slots += [(x - .001, x, yc - .113, yc + .113, h, h + .001)
                  for h in (.832, 1.216)]
        self.mesh("speaker", slots, "CORE_handle_black")
        self.mesh("reader", [(x - .003, x, yc - .049, yc + .049, .854, .910)],
                  SCREEN, .002)
        self.mesh("status", [(x - .0037, x - .003, yc - .016, yc + .016, .882, .884)], LED)

    def ceiling(self):
        xm, ym = (X0 + X1) / 2, (Y0 + Y1) / 2
        # Разсеян светлинен панел и две тесни светлини при вратите.
        self.mesh("soffit",
                  [((X0 + .010, X1 - .010, Y0 + .010, Y1 - .010, 2.274, 2.30), 0),
                   ((xm - .356, xm + .356, ym - .539, ym + .539, 2.262, 2.274), 1)],
                  ["CORE_steel", "CORE_handle_black"], .002)
        self.mesh("diffuser", [(xm - .342, xm + .342, ym - .525, ym + .525, 2.258, 2.262)],
                  "light_white", .001)
        slots = [(x, x + .011, y, y + .091, 2.273, 2.274)
                 for x in (X0 + .093, X1 - .104) for y in (Y0 + .085, Y1 - .176)]
        self.mesh("spots", slots, "CORE_led")
        self.add(C.light("CORE_CABIN_light", "AREA", (xm, ym, 2.248),
                         energy=39, temp=4750, size=.67, size_y=1.03, c=self.c))


def build(core, cabin=True):
    """Монтира всички неподвижни устройства и една обща движеща се кабина."""
    _materials()
    for i, level in enumerate(LEVELS):
        _Assembly(core, level).landing(i)
    if cabin:
        car = bpy.data.objects.new(CAR, None)
        core.lc("CABIN").objects.link(car)
        car.empty_display_type = "PLAIN_AXES"
        car.empty_display_size = .15
        C.tag(car, motion="elevator_car", level="CABIN")
        _Assembly(core, "CABIN", car).cabin()
    position(0, 0)
