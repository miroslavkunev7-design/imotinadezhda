"""Общи детайли за визуализациите на апартаментите по БДС.

Точките за вода и канал следват символите за уреди от архитектурния план.
Височините и ел. точките са илюстративни, тъй като няма инсталационен проект.
Координатите сочат лицето на стената. Страната задава накъде гледа изводът:
N към +Y, S към −Y, E към +X, W към −X. Височините са над пода в метри.
"""

import math
import bmesh

import common as C
import build_core as geom


# Локално −Y е лицето на детайла, а +X е надясно при поглед към него.
ROTATION = {"S": 0, "E": 90, "N": 180, "W": 270}


def _block(mesh, index, x0, x1, d0, d1, z0, z1):
    for face in geom._bm_box(mesh, (x0, x1, -d1, -d0, z0, z1)):
        face.material_index = index


def _round(mesh, index, x, z, d0, d1, radius, sides=24):
    geom.cyl(mesh, (x, -d0, z), (x, -d1, z), radius, seg=sides, mi=index)


class Outlets:
    """Всеки модул се създава в собствената колекция на съответния апартамент."""

    def __init__(self, prefix, collection, floor):
        self.prefix = prefix + "bds_"
        self.collection = collection
        self.floor = floor
        self.ivory = C.pbr("bds_ceramic", "#f7f6f3", rough=0.36, coat=0.16)
        self.shade = C.pbr("bds_shadow", "#373737", rough=0.72)
        self.pearl = C.pbr("bds_pearl", "#dad9d7", rough=0.42)
        self.cool = C.pbr("bds_blue", "#245393", rough=0.5)
        self.warm = C.pbr("bds_red", "#bd4535", rough=0.5)
        self.grey = C.pbr("bds_pvc", "#989899", rough=0.53)

    def _place(self, mesh, materials, kind, x, y, h, face="S", edge=0.0007):
        name = self.prefix + kind
        ob = geom._finish(name, mesh, materials, self.collection, uv=False)
        ob.location = (x, y, self.floor + h)
        ob.rotation_euler.z = math.radians(ROTATION[face])
        if edge:
            C.bevel(ob, edge, 2)
        return C.tag(ob, fixture=kind, wall_face=face)

    def socket(self, x, y, face, h=0.30, count=2):
        """Единичен или ред контакти в обща рамка."""
        if not isinstance(count, int) or count < 1:
            raise ValueError("Невалиден брой контакти")
        bm = bmesh.new()
        pitch = 0.071
        half = (count - 1) * pitch / 2 + 0.042
        _block(bm, 1, -half + .004, half - .004, 0, .0025, -.038, .038)
        _block(bm, 0, -half, half, .0025, .012, -.042, .042)
        for i in range(count):
            u = (i - (count - 1) / 2) * pitch
            _block(bm, 1, u - .028, u + .028, .012, .0126, -.028, .028)
            _block(bm, 0, u - .027, u + .027, .0126, .015, -.027, .027)
            _round(bm, 1, u, 0, .015, .0157, .021, 32)
            _round(bm, 2, u, 0, .0157, .0167, .0196, 32)
            for sign in (-1, 1):
                _round(bm, 1, u + sign * .0095, 0, .0167, .0174, .0027, 12)
                v = sign * .0185
                _block(bm, 3, u - .0028, u + .0028, .0165, .0182, v - .002, v + .002)
        return self._place(bm, [self.ivory, self.shade, self.pearl, "steel_brushed"],
                           "socket", x, y, h, face)

    def switch(self, x, y, face, h=1.10):
        bm = bmesh.new()
        _block(bm, 1, -.038, .038, 0, .0025, -.038, .038)
        _block(bm, 0, -.042, .042, .0025, .010, -.042, .042)
        _block(bm, 1, -.029, .029, .010, .0107, -.029, .029)
        _block(bm, 0, -.0275, .0275, .0107, .016, -.0275, .0275)
        return self._place(bm, [self.ivory, self.shade], "switch", x, y, h, face)

    def light(self, x, y):
        """Къс свободен кабел с бяла клема, без монтирано осветително тяло."""
        bm = bmesh.new()
        drop = .195 + .022 * math.sin(3.2*x + 7.6*y)
        geom.cyl(bm, (0, 0, -.003), (0, 0, 0), .024, seg=18, mi=0)
        geom.cyl(bm, (0, 0, -.010), (0, 0, -.002), .011, seg=12, mi=1)
        path = [(0, 0, -.007), (.003, 0, -.040), (.012, .006, -.078),
                (.027, .011, -.112), (.034, .013, -.146), (.033, .010, -drop)]
        for a, b in zip(path, path[1:]):
            geom.cyl(bm, a, b, .0057, seg=8, mi=1)
        for i, index in enumerate((3, 0, 4)):
            mid = .033 + (i-1) * .012
            points = [(.033 + (i-1)*.003, .010, -drop + .002),
                      (mid, .007 + (i-1)*.001, -drop - .019),
                      (mid, .004, -drop - .041)]
            for a, b in zip(points, points[1:]):
                geom.cyl(bm, a, b, .0022, seg=6, mi=index)
            _block(bm, 2, mid-.0058, mid+.0058, -.011, .004, -drop-.060, -drop-.039)
            _round(bm, 0, mid, -drop-.050, .004, .0045, .0022, 8)
        earth = C.pbr("bds_insulation", "#7b8952", rough=.53)
        sheath = C.pbr("bds_sleeve", "#62676d", rough=.61)
        ob = self._place(bm, [self.shade, sheath, self.ivory, self.cool, earth],
                         "light", x, y, C.CLEAR, edge=0)
        ob.rotation_euler.z = x * 2.1 + y * 1.6
        return ob

    def plumbing(self, x, y, face, kind):
        """Глухи тапи на водните изводи и затворено гнездо за канализация."""
        # Височина, междуосие (0 – само студена), височина и диаметър на отвода.
        z, width, waste_z, diameter = {
            "sink": (.58, .15, .48, .05),
            "shower": (1.10, .15, None, None),
            "wc": (.36, 0, .19, .11),
            "washer": (.69, 0, .54, .05),
            "boiler": (1.92, .14, None, None),
        }[kind]
        bm = bmesh.new()
        for u, color in ([(-width / 2, 1), (width / 2, 2)] if width else [(0.0, 2)]):
            if kind == "wc":
                u -= .17
            _round(bm, 0, u, z, 0, .006, .023)
            _round(bm, 4, u, z, .006, .022, .012)
            _round(bm, color, u, z, .021, .04, .0155, 6)
        if waste_z is not None:
            r = diameter / 2
            _round(bm, 0, 0, waste_z, 0, .008, r + .011)
            _round(bm, 3, 0, waste_z, .008, .041, r + .005)
            _round(bm, 0, 0, waste_z, .041, .043, r)
            _round(bm, 3, 0, waste_z, .043, .048, r - .002)
        return self._place(bm, [self.shade, self.warm, self.cool, self.grey, "brass"],
                           kind, x, y, 0, face, edge=.001)

    def drain(self, x, y):
        bm = bmesh.new()
        _block(bm, 0, -.055, .055, -.055, .055, 0, .003)
        _block(bm, 1, -.05, .05, -.05, .05, .003, .0035)
        for i in range(9):
            u = (i - 4) * .011
            _block(bm, 0, u - .003, u + .003, -.049, .049, .0035, .005)
        return self._place(bm, ["steel_brushed", self.shade], "drain", x, y, 0, edge=.0003)
