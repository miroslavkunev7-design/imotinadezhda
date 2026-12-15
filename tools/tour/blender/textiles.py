"""Independent fabric lightmap for upholstered furniture and rugs.

The sewing pattern on bedding already lives in the main lightmap. Other
textiles require charts that can wrap around a rolled edge or a curved seat.
Authoring here uses xatlas 0.0.11. The browser only needs an extra pair of
coordinates in place of each corner's unused UVs and one image when furnished.
"""
from pathlib import Path
import json
import numpy as np
from smooth_walk import SOFT


def charts(pos, objects, obj, materials, mat, size, gap):
    import xatlas
    fabrics = np.array([m['cat'] == 'solid' and bool(SOFT.search(m['name']))
                        for m in materials])
    stitched = np.array([bool(o.get('cloth')) for o in objects])
    selected = fabrics[mat] & ~stitched[obj]
    for i, m in enumerate(materials):
        if 'rug_' in m['name']:
            # The underside rests on the finished floor. Assign the texture
            # budget to the upper side and the slightly rounded selvedge.
            tri = pos[mat == i]
            up = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])[:, 2]
            selected[mat == i] &= up >= -1.e-7
    indices = np.flatnonzero(selected)
    flat = pos[indices].reshape(-1, 3)
    tags = np.column_stack((obj[indices].repeat(3), np.rint(flat*100_000.))).astype('i4')
    _, vertex, inverse = np.unique(tags, axis=0, return_index=True, return_inverse=True)
    faces = inverse.reshape(-1, 3).astype('u4')
    good = np.all(faces != np.roll(faces, 1, axis=1), axis=1)
    indices = indices[good]
    faces = faces[good]
    atlas = xatlas.Atlas()
    atlas.add_mesh(np.ascontiguousarray(flat[vertex], dtype='f4'), faces)
    options = xatlas.ChartOptions()
    options.max_iterations = 2
    pack = xatlas.PackOptions()
    pack.resolution = size
    pack.padding = gap + 3
    pack.bilinear = True
    pack.rotate_charts = True
    atlas.generate(chart_options=options, pack_options=pack)
    remap, elements, tex = atlas[0]
    if atlas.atlas_count != 1 or not np.array_equal(remap[elements], faces):
        raise ValueError('Unexpected textile atlas topology')
    # Leave space for the gutter of the final mip level at every outer edge.
    coords = np.full((len(pos), 3, 2), -1., 'f4')
    coords[indices] = tex[elements] * (1.-2.*gap/size) + gap/size
    print(f'Textile charts: {len(indices)} faces, {atlas.chart_count} islands, '
          f'{atlas.width} x {atlas.height}, {atlas.utilization:.1%} coverage', flush=True)
    return coords


def attach(baked, target):
    """Match the lightmap to the exact visible triangles of the main export."""
    baked, target = Path(baked), Path(target)

    def geometry(folder):
        return np.fromfile(folder/'pos.bin', 'f4').reshape(-1, 3, 3)

    a, b = geometry(baked), geometry(target)
    coords = np.fromfile(baked/'uv2.bin', 'f4').reshape(-1, 3, 2)
    mask = coords[:, 0, 0] >= 0
    if len(coords) != len(b) or len(coords) != len(a) or not np.any(mask):
        raise ValueError('Run the textile pass for this interior')
    if not np.allclose(a[mask], b[mask], atol=.00002, rtol=0.):
        raise ValueError('Upholstery geometry changed after the bake')
    base = np.fromfile(target/'uv2.bin', 'f4').reshape(-1, 3, 2)
    if np.any(base[mask, 0, 0] >= 0):
        raise ValueError('Fabric overlaps a main lightmap chart')
    coords.tofile(target/'textiles.bin')
    print(f'Attached {mask.sum()} faces of upholstery to {target.name}.')


if __name__ == '__main__':
    import sys
    if len(sys.argv) == 3:
        attach(*sys.argv[1:])
    else:
        folder = Path(sys.argv[1])
        data = json.loads((folder/'scene.json').read_text())
        def read(name, dtype='f4'):
            return np.fromfile(folder/(name+'.bin'), dtype)
        charts(read('pos').reshape(-1, 3, 3), data['objects'], read('obj', 'i4'),
               data['materials'], read('mat', 'i4'), 2048, 6)
