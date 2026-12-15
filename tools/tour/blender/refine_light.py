"""Reduce Monte Carlo noise in indirect light on planar interior surfaces.

Averaging lighting across a packed texture can leak through the other side
of a wall. Reconstruct the individual chart bounds and estimate the diffuse
incident field on each plane before material colour and contact are applied.
The units of the filter are metres in the building. A smooth white wall can
accept a wider kernel than a cabinet or a sharp patch of direct sunlight.
"""
import argparse
import json
from pathlib import Path
import numpy as np
from scipy.ndimage import gaussian_filter
from plane_charts import planes


def range_for(name):
    if name in ('bds_wall', 'bds_ceiling', 'wall_white', 'ceiling_white',
                'APT4_mist', 'APT4_claypaint'):
        return .075
    if name in ('APT3_tile_bath_wall', 'APT4_stone', 'APT3_tile_bath_floor'):
        return .055
    if name in ('bds_floor', 'bds_reveal', 'STR_inner_sill'):
        return .039
    if name in ('lacquer_white', 'door_white', 'CORE_grey_door',
                'CORE_grey_frame', 'APT3_skirt_grey', 'APT3_skirt_white'):
        return .044
    return 0.


def estimate(src, contact, sigma):
    # The static light already includes occlusion. Separate its rapidly
    # varying component to protect narrow shadows at corners and at jambs.
    visibility = np.clip(1.-1.06*contact, .064, 1.)
    beam = np.max(src, axis=-1)
    confidence = visibility * np.clip(beam*120., .004, 1.)
    # Suppress the influence of a shaft of sunlight on adjacent diffuse
    # surfaces. Restore direct highlights at full resolution below.
    daylight = 1. / (1. + np.minimum(9., beam/1.125)**5)
    weight = daylight * confidence

    def blur(a):
        return gaussian_filter(a, sigma=sigma, mode='reflect', truncate=2.8,
                               axes=(0, 1))

    w = blur(weight)
    field = blur(src * (weight / visibility)[..., None])
    field *= (visibility / np.maximum(w, .001))[..., None]
    diff = np.abs(beam - np.max(field, axis=-1))
    # Preserve sharp cast shadows and warm pools around fittings. Work on
    # irradiance only. No material pattern or normal-map detail gets blurred.
    keep = np.clip((diff-.49) / .64, 0., 1.)
    strength = .93 * (1.-keep) * daylight * np.clip(w*32., 0., 1.)
    return src + (field - src) * strength[..., None]


def refine(root, out):
    with open(root/'scene.json', encoding='utf8') as stream:
        meta = json.load(stream)
    n = meta['size']
    def floats(name, shape):
        return np.fromfile(root / (name+'.bin'), 'f4').reshape(shape)
    xyz = floats('pos', (-1, 3, 3))
    normals = floats('face', (-1, 3))
    obj = np.fromfile(root/'obj.bin', 'i4')
    mat = np.fromfile(root/'mat.bin', 'i4')
    uv = floats('uv2', (-1, 3, 2)) * n
    radii = [range_for(m['name']) for m in meta['materials']]
    a = root/'denoised.f32'
    if a.resolve() == out.resolve():
        raise ValueError('Retain the original denoised lighting pass')
    src = np.memmap(a, 'f4', mode='r', shape=(n, n, 4))
    shadow = np.memmap(root/'contact.u8', 'u1', mode='r', shape=(n, n))
    result = np.memmap(out, 'f4', mode='w+', shape=src.shape)
    result[:] = src
    count, samples = 0, 0
    for axis, ids in planes(xyz, normals, obj, mat):
        radius = radii[mat[ids[0]]]
        if radius == 0:
            continue
        ids = ids[np.all(uv[ids] >= 0., axis=(1, 2))]
        if not len(ids):
            continue
        points = uv[ids].reshape(-1, 2)
        lo = np.rint(points.min(0)).astype(int)
        hi = np.rint(points.max(0)).astype(int)
        dims = hi - lo
        if dims.min() < 2 or dims.max() < 7:
            continue
        # The long axis of a chart may be rotated by the atlas packer.
        metres = np.ptp(xyz[ids].reshape(-1, 3), axis=0).max()
        sigma = float(np.clip(radius * dims.max() / max(.002, metres), .72, 10.))
        x0, y0 = lo
        x1, y1 = hi
        rect = np.s_[y0:y1, x0:x1]
        occlusion = shadow[rect].astype('f4') * (1./255)
        light = estimate(src[rect][..., :3], occlusion, sigma)
        # Match the filtering of the nearest edge over the first two
        # padding texels for bilinear reads and the phone's reduced atlas.
        border = min(2, x0, y0, n-x1, n-y1)
        result[y0-border:y1+border, x0-border:x1+border, :3] = np.pad(
            light, ((border, border), (border, border), (0, 0)), mode='edge')
        count += 1
        samples += int(np.prod(dims))
    if count == 0 or not np.isfinite(result).all():
        raise ValueError('Invalid incident field')
    result.flush()
    print(f'{root.name}: refined {count} planes, {samples} samples')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    refine(args.folder, args.destination)
