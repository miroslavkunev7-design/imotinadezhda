"""Trace contact shadows between the static meshes exported by export_walk.

One target flag per triangle, one XYZ per unindexed corner. The baked atlas
and the per-corner values are scalar linear occlusion (0 for full visibility).
Keep the apartment variants separate. A movable door should not leave a
dark ghost on the floor when someone opens it.
"""

import argparse
import json
import os
from pathlib import Path
import subprocess

import numpy as np


def write_geometry(folder, output, target=False):
    meta = json.loads((folder / "scene.json").read_text())
    obj = np.fromfile(folder / "obj.bin", "i4")
    mat = np.fromfile(folder / "mat.bin", "i4")
    categories = [m["cat"] for m in meta["materials"]]
    solid = np.array([c == "solid" for c in categories])[mat]
    fixed = np.array([not x["node"] for x in meta["objects"]])[obj]
    opaque = np.array([c in ("solid", "metal", "mirror") for c in categories])[mat]
    xyz = np.fromfile(folder / "pos.bin", "f4").reshape(-1, 3, 3)
    if target:
        (solid & fixed).astype("u1").tofile(folder / "contact-target.u8")
    xyz[fixed & opaque].tofile(output)
    print(folder.name, np.count_nonzero(fixed & opaque), "occluding faces", flush=True)
    return meta["size"]


def bake(args):
    tool = Path(os.environ["TOUR_WORK"]) / "web/contact"
    folders = [args.path, *args.layers]
    if {"interior", "bds"} <= {x.name for x in folders}:
        raise ValueError("Both finishes in one bake would cause overlapping floors")
    with (args.path / "occluders.bin").open("wb") as stream:
        size = write_geometry(args.path, stream, True)
        for folder in args.layers:
            write_geometry(folder, stream)
    subprocess.run([tool, args.path, str(size), str(args.samples), str(args.radius),
                    str(args.stride), str(args.threads)], check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("path", type=Path)
    parser.add_argument("--with", dest="layers", type=Path, nargs="*", default=[])
    parser.add_argument("--samples", type=int, default=48)
    parser.add_argument("--radius", type=float, default=1.10)
    parser.add_argument("--stride", type=int, default=2)
    parser.add_argument("--threads", type=int, default=2)
    bake(parser.parse_args())
