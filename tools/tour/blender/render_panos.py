"""Разходка в Шумен. Cycles, сферични панорами в равноправоъгълна проекция 360° × 180°.

Използва Python 3.13 с bpy==5.3.1 и ImageMagick (convert и identify с WebP).
Например от tools/tour/blender:
    export TOUR_WORK=/path/to/cache
    python render_panos.py --preview lobby_entry a3_living a4_living
    python render_panos.py
    python render_panos.py --furnished
Без имена се генерира целият маршрут по БДС или само апартаментите с мебели. --preview пише само за проверка
в TOUR_WORK/preview. Панорамните файлове за сайта се записват при пълен рендер.
За бързи проверки TOUR_PROXY_TREES=1 заменя само близките корони с опростени
мешове. Финалните кадри използват действителните CC0 модели на Poly Haven.
"""
import argparse
import json
import math
import os
from pathlib import Path
import subprocess
import time

import bpy

import common as C
import build_structure as structure
import build_core as core
import build_apt3 as apt_a
import build_apt4 as apt_b
import build_site as grounds


OUT = Path(__file__).resolve().parents[3] / "mobile" / "tour" / "shumen" / "pano"
NODES = {
    "ext_street": (-6.5, -9.10, 2.50),
    "ext_front": (7.10, -11.75, 2.40),
    "ext_side": (16.4, -1.20, 2.05),
    "ext_entry": grounds.EXT_ENTRY,
    "ext_yard": (16.4, 13.30, 1.77),
    "ext_rear": (-2.72, 13.30, 1.71),
    "ext_shop": (-3.50, 9.70, 1.71),
    "ext_cafe": (-6.00, -.50, 2.05),
    **core.pano_nodes(),
    **{key: (*xy, apt_a.EYE) for key, xy in apt_a.NODES.items()},
    **{key: (*xy, apt_b.EYE) for key, xy in apt_b.NODES.items()},
}


def write_positions(filename):
    """За прегледа в браузър използваме същите координати като в модела."""
    doors = {
        "entrance": (14.03, 6.90),
        "elevator": (10.12, 8.00),
        "a3_entry": (9.325, 7.20),
        "a4_entry": (10.40, 6.175),
    }
    for specs in (apt_a.door_specs(), apt_b.door_specs(), structure.door_specs()):
        doors.update({key: spec["center"] for key, spec in specs.items() if key.startswith(("a3_", "a4_"))})
    def rounded(data):
        return {key: [round(v, 5) for v in loc] for key, loc in data.items()}
    path = Path(filename)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"nodes": rounded(NODES), "doors": rounded(doors)}, indent=2) + "\n", encoding="utf-8")


def exposure(node):
    if node.startswith("ext_"):
        return .445
    if node.endswith("_balcony"):
        return 0.10
    if node.endswith("_loggia"):
        return .71
    if node.startswith(("a3_bed", "a3_liv", "a3_din", "a3_kitch", "a4_liv", "a4_kit", "a4_bed")):
        return .71
    if node in core.pano_nodes() or node in ("f3_hall", "stair_l3"):
        return 0.28
    return .57


def build(bds=True, cabin=True, site=True):
    C.clear_scene()
    structure.build(bds=bds)
    core.build(cabin=cabin)
    apt_a.build(bds=bds)
    apt_b.build(bds=bds)
    core.set_entry(1)
    core.set_unit(3, 1)
    core.set_unit(4, 1)
    grounds.build(bds=bds, site=site)
    apt_b.fill_lights(bds=bds)
    grounds.balance_lights()
    bpy.context.view_layer.update()


def background_floors(focus=2):
    """И при поглед през прозорците на другите нива се виждат съответните стаи.

    В интерактивната версия типът жилище се повтаря директно в клиента, така че
    извикваме това само за неподвижните кадри и пазим износа без дубликати.
    """
    active = f"F{focus}"
    for level in ("F1", "F2", "F3"):
        if level == active:
            continue
        col = C.coll("PANO_" + level)
        for group in ("APT3_ARCH", "APT4_ARCH"):
            for obj in bpy.data.collections[group].objects:
                if obj.get("kind") not in ("floor", "wall") or obj.parent:
                    continue
                other = obj.copy()
                other.name = "PANO_" + obj.name.replace("_F2_", "_" + level + "_")
                other.location.z += C.LEVEL[level] - C.LEVEL["F2"]
                other["level"] = level
                col.objects.link(other)
    if focus != 2:
        # Move the two complete apartments, including the furniture visible
        # behind the balcony doors. The facade, neighbours, ground, shared
        # walls, lifts and sky stay in their original world coordinates.
        rise = C.LEVEL[active] - C.LEVEL["F2"]
        roots = {obj for name in ("APT3", "APT4") for obj in bpy.data.collections[name].all_objects
                 if not obj.parent}
        for obj in roots:
            obj.location.z += rise
        openings = {"SITE_DAY_" + op["id"] for op in structure.opening_records() if op["apt3"]}
        for obj in bpy.data.collections[grounds.DAYLIGHT].all_objects:
            if obj.name in openings or (obj.name.startswith("SITE_bounce") and obj.location.x < 9.3):
                obj.location.z += rise
        for key, spec in structure.door_specs().items():
            structure.set_balcony(key, float(spec["node"].startswith(f"STR_{active}_")))
        core.set_unit(3, 0)
        core.set_unit(4, 0)
    bpy.context.view_layer.update()


def prepare_view(node, focus=2):
    # При поглед от площадката двете входни врати са отворени. Отвътре
    # ги затваряме след влизане: отвореното крило на А закрива склада.
    core.set_unit(focus * 2 - 1, 0 if node.startswith("a3_") else 1)
    core.set_unit(focus * 2, 0 if node.startswith("a4_") else 1)


def camera(width, samples, threads, preview):
    scene = C.setup_cycles(
        samples, (width, width // 2), threads=threads, adaptive=.10 if preview else .045,
        bounces={"total": 4 if preview else 5, "diffuse": 2 if preview else 3, "glossy": 2,
                 "transmission": 3, "transparent": 10, "clamp": 4.0},
    )
    scene.render.use_persistent_data = True
    # Един кадър за филтъра за шум, без граница по средата на сферата на 2048 px.
    scene.cycles.use_auto_tile = False
    scene.cycles.pixel_filter_type = "GAUSSIAN"
    scene.cycles.filter_width = 1.0
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.compression = 12
    scene.cycles.denoising_prefilter = "ACCURATE"
    scene.cycles.denoising_quality = "HIGH"
    scene.cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    scene.cycles.use_light_tree = True
    scene.cycles.use_guiding = False
    scene.cycles.adaptive_min_samples = min(samples, 4 if preview else 6)
    return C.pano_camera()


def render_sphere(source, cam, width, pad=32):
    """Допълнителен ъгъл за филтъра за шум при шева ±180°, изход точно 360×180°."""
    # Без това OIDN обработва двата края без съседни пиксели и при поглед на юг
    # остава тънка линия. Разширяваме едновременно ъгъла и броя пиксели без
    # промяна на центъра, резолюцията на градус или вертикалния ъгъл.
    overscan = width + 2*pad
    bpy.context.scene.render.resolution_x = overscan
    extent = math.pi * overscan / width
    cam.data.longitude_min, cam.data.longitude_max = -extent, extent
    if not pad:
        C.render_to(str(source), cam)
        return
    full = source.with_name(".wide-" + source.name)
    C.render_to(str(full), cam)
    # От готовия рендер записваме само полезната част на кадъра. Без
    # преоразмеряване или второ филтриране на цветовете.
    subprocess.run(["convert", str(full), "-crop", f"{width}x{width//2}+{pad}+0", "+repage",
                    "-define", "png:compression-level=1", "png24:" + str(source)], check=True)
    full.unlink(missing_ok=True)



def encode(source, target, quality, width=None):
    """Еднократно кодиране от оригиналния PNG, после атомична замяна."""
    target.parent.mkdir(exist_ok=True, parents=True)
    tmp = target.with_name("." + target.name)
    args = ["convert", str(source), "-strip"]
    args += ["-define", "webp:method=5", "-quality", str(quality), str(tmp)]
    try:
        subprocess.run(args, check=True)
        if width and not completed(tmp, width):
            raise RuntimeError(f"Грешка при проверката на {target}")
        os.replace(tmp, target)
    finally:
        tmp.unlink(missing_ok=True)


def completed(path, width):
    """Пропускаме само четими панорами с желаната или по-висока разделителна способност."""
    if not path.is_file():
        return False
    result = subprocess.run(["identify", "-quiet", "-format", "%m %w %h", str(path)],
                            capture_output=True, text=True)
    parts = result.stdout.split()
    if result.returncode or len(parts) != 3 or parts[0] != "WEBP":
        return False
    w, h = map(int, parts[1:])
    return w >= width and w == 2*h


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--threads", type=int, default=2)
    parser.add_argument("--samples", type=int)
    parser.add_argument("--terrace-level", type=int, choices=(1, 2, 3), default=2,
                        help="собствен изглед от балконите и лоджията на съответния етаж")
    parser.add_argument("--width", type=int)
    parser.add_argument("--preview", action="store_true")
    parser.add_argument("--furnished", action="store_true", help="с примерно обзавеждане вместо по БДС")
    parser.add_argument("--cabin", action=argparse.BooleanOptionalAction, default=True)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--positions", type=Path, help="само координати на камерите и вратите (JSON)")
    parser.add_argument("--resume", action="store_true", help="пропуска завършените точки")
    parser.add_argument("nodes", nargs="*")
    args = parser.parse_args()
    if args.positions:
        write_positions(args.positions)
        return
    width = args.width or (1536 if args.preview else 4096)
    samples = args.samples or (7 if args.preview else 12)
    if width % 2 or width < 128 or samples < 1 or args.threads < 1:
        parser.error("Нужни са четна ширина ≥128 и поне по една нишка и семпъл.")
    level = args.terrace_level
    terraces = ("a3_balcony", "a3_loggia", "a4_balcony")
    default = [k for k in NODES if not args.furnished or k.startswith(("a3_", "a4_"))]
    nodes = args.nodes or (terraces if level != 2 else default)
    if level != 2 and not set(nodes).issubset(terraces):
        parser.error("С --terrace-level се рендерират само балкони и лоджии.")

    def filename(key):
        if level == 2:
            return key
        number = 2 * level - int(key.startswith("a3_"))
        return f"a{number}" + key[2:]

    unknown = set(nodes) - NODES.keys()
    if unknown:
        parser.error("Непознати точки: " + ", ".join(sorted(unknown)))
    mode = "furnished" if args.furnished else "bds"
    target = OUT.with_name("pano-furnished") if args.furnished else OUT
    out = args.out or (Path(C.WORK) / "preview" / mode if args.preview else target)
    suffix = "-sm.webp" if args.preview else ".webp"
    cache = Path(C.WORK) / "renders" / mode / f"{width}-{samples}"
    if args.resume:
        nodes = [node for node in nodes if not completed(out / (filename(node) + suffix), width)]
    if not nodes:
        return
    print(f"Cycles, {width}×{width//2}, {samples} spp, {args.threads} threads. {len(nodes)} views.", flush=True)
    build(bds=not args.furnished, cabin=args.cabin)
    background_floors(level)
    cam = camera(width, samples, args.threads, args.preview)
    for index, key in enumerate(nodes):
        start = time.perf_counter()
        prepare_view(key, level)
        x, y, z = NODES[key]
        cam.location = (x, y, z + C.LEVEL[f"F{level}"] - C.LEVEL["F2"])
        bpy.context.scene.view_settings.exposure = exposure(key)
        view = filename(key)
        source = cache / f"{view}.png"
        print(f"START {index+1}/{len(nodes)} {view} {tuple(cam.location)}", flush=True)
        render_sphere(source, cam, width, pad=0 if args.preview else min(32, width//16))
        destination = out / (view + suffix)
        encode(source, destination, 86 if args.preview else 94, width)
        print(f"READY {index+1}/{len(nodes)} {view} {time.perf_counter()-start:.1f} s, "
              f"{destination.stat().st_size/1024:.1f} KiB", flush=True)


if __name__ == "__main__":
    main()
