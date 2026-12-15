"""Lightmap UVs and Cycles rendering for the free walk.

An island covers a coplanar surface, not a room or a camera. Texture space
follows physical size. This keeps texel density stable as visitors move.
"""
import math
import time
from collections import defaultdict

import numpy as np
import bpy


def pack_islands(positions, normal, objects, mats, size, weight, gap=5, cloth=()):
    """Project the flat architecture, leaving curved/small details for vertex lighting."""
    axis = np.argmax(abs(normal), axis=1)
    offset = np.sum(positions[:, 0] * normal, axis=1)
    planes = np.concatenate((
        objects[:, None], mats[:, None], np.rint(normal * 4e3),
        np.rint(offset[:, None] * 2e3)), axis=1).astype('i4')
    charts = defaultdict(list)
    for i in np.flatnonzero(weight > .001):
        charts[planes[i].tobytes()].append(i)
    islands = list(cloth)
    uv = np.full((len(positions), 3, 2), -1., 'f4')
    for ids in charts.values():
        idx = ids[0]
        n = normal[idx]
        X = np.eye(3)[(axis[idx] + 1) % 3]
        Y = np.cross(n, X)
        Y /= max(1e-10, np.linalg.norm(Y))
        X = np.cross(Y, n)
        flat = positions[ids] @ np.stack((X, Y), axis=1)
        flat -= flat.reshape(-1, 2).min(axis=0)
        ext = flat.reshape(-1, 2).max(axis=0)
        if min(ext) < .001:
            continue
        if ext[0] < ext[1]:
            flat = flat[..., ::-1]
            ext = ext[::-1]
        # Share UV edges across adjacent walls so a long straight wall shades continuously.
        extent = weight[ids].mean() * ext
        islands.append((float(extent[0]), float(extent[1]), ids, flat / ext))
    if not islands:
        return uv
    islands.sort(key=lambda i: (-i[1], -i[0]))
    def pack(ppm, write=False):
        shelves = []
        end = 0
        for w, h, ids, local in islands:
            width, height = max(3, math.ceil(w * ppm)), max(3, math.ceil(h * ppm))
            a, b = width + 2 * gap, height + 2 * gap
            if max(a,b) > size:
                return False
            best = None
            for shelf in shelves:
                if shelf[1] >= a and shelf[2] >= b and (best is None or
                        shelf[2] + shelf[1]*.03 < best[2] + best[1]*.03):
                    best = shelf
            if best is None:
                if end + b > size:
                    return False
                best = [end, size, b]
                shelves.append(best)
                end += b
            best[1] -= a
            if write:
                uv[ids] = ((local * (width, height)) + (best[1]+gap, best[0]+gap)) / size
        return True
    lower, upper = 0., size / max(w for w,h,*_ in islands)
    for _ in range(14):
        mid = (lower+upper) / 2
        if pack(mid):
            lower = mid
        else:
            upper = mid
    if not pack(lower, True):
        raise RuntimeError(f'{len(islands)} UV islands do not fit in {size}²')
    print(f'{len(islands)} charts | {lower:.1f} texels/m | {size}²', flush=True)
    return uv


def mesh(name, pos, norm, uv, mat, materials):
    """Assemble a render mesh without merging sharp normals or source UV seams."""
    m = bpy.data.meshes.new(name)
    n = len(pos)
    if n == 0:
        return
    ob = bpy.data.objects.new(name, m)
    bpy.context.scene.collection.objects.link(ob)
    m.vertices.add(n * 3)
    m.vertices.foreach_set('co', np.ascontiguousarray(pos.ravel(), 'f4'))
    m.loops.add(n * 3)
    m.loops.foreach_set('vertex_index', np.arange(n * 3, dtype='i4'))
    m.polygons.add(n)
    m.polygons.foreach_set('loop_start', np.arange(0, n*3, 3, dtype='i4'))
    for i, material in enumerate(materials):
        m.materials.append(material)
    m.polygons.foreach_set('material_index', np.ascontiguousarray(mat, 'i4'))
    m.polygons.foreach_set('use_smooth', np.ones(n, dtype=bool))
    m.update(calc_edges=True)
    layer = m.uv_layers.new(name='UVMap', do_init=False)
    layer.data.foreach_set('uv', np.ascontiguousarray(uv.ravel(), 'f4'))
    m.normals_split_custom_set(norm.reshape(-1,3))
    return ob


def target(ob):
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.context.view_layer.update()


def bake_uv(ob, uv2, size, samples, gap, folder, denoise=True):
    """Render light and reflectance separately so denoising never blurs the actual surfaces."""
    scene = bpy.context.scene
    m = ob.data
    layer = m.uv_layers.new(name='Radiance', do_init=False)
    layer.data.foreach_set('uv', np.ascontiguousarray(uv2.ravel(), 'f4'))
    m.uv_layers.active_index = 1
    m.uv_layers[0].active_render = True
    tex = bpy.data.images.new('atlas', width=size, height=size, alpha=False, float_buffer=True)
    tex.colorspace_settings.name = 'Non-Color'
    added = []
    for material in m.materials:
        if not material.node_tree:
            continue
        nodes = material.node_tree.nodes
        temp = nodes.new('ShaderNodeTexImage')
        temp.image = tex
        temp.select = True
        nodes.active = temp
        added.append((nodes, temp))
    target(ob)
    # Denoising is performed before the RGB transfer function, in linear radiance.
    scene.cycles.use_denoising = False
    scene.cycles.use_adaptive_sampling = False
    for kind, passes, count in [('pigment', {'COLOR'}, 1), ('light', {'DIRECT','INDIRECT'}, samples)]:
        start = time.monotonic()
        scene.cycles.samples = count
        status = bpy.ops.object.bake(type='DIFFUSE', pass_filter=passes, target='IMAGE_TEXTURES',
             use_clear=True, uv_layer='Radiance', margin_type='EXTEND', margin=gap)
        if 'FINISHED' not in status:
            raise RuntimeError(status)
        pixels = np.empty(size * size * 4, 'f4')
        tex.pixels.foreach_get(pixels)
        pixels.tofile(str(folder / (kind + '.f32')))
        print(kind, f'{time.monotonic()-start:.1f}s', flush=True)
        del pixels
    for tree, item in added:
        tree.remove(item)
    bpy.data.images.remove(tex)


def bake_corners(ob, samples):
    """Radiance for bevels, fabric and small props which don't need a lightmap page."""
    scene = bpy.context.scene
    scene.cycles.use_denoising = False
    scene.cycles.samples = samples
    m = ob.data
    colors = m.color_attributes.new(name='Light', type='FLOAT_COLOR', domain='POINT')
    m.color_attributes.active_color_index = 0
    target(ob)
    start = time.monotonic()
    status = bpy.ops.object.bake(type='COMBINED', pass_filter={'COLOR','DIRECT','INDIRECT','DIFFUSE','EMIT'},
           target='VERTEX_COLORS', use_clear=True)
    if 'FINISHED' not in status:
        raise RuntimeError(status)
    p = np.empty(len(m.vertices) * 4, 'f4')
    colors.data.foreach_get('color', p)
    print(f'{len(m.vertices)} lit corners | {time.monotonic()-start:.1f}s', flush=True)
    return p.reshape(-1,3,4)[:,:,:3]
