"""Orthographic floor selection images from the same spatial model as the walk.

Looking straight down. The projection bounds are shared with the position pin
in panels.js and the selectable apartments on the listing. There is deliberately
no perspective correction, stretching or floor-by-floor adjustment.
"""
import argparse
import math
import re
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector
import common as C
import render_panos as R

F=C.LEVEL['F2']
CUT=F+1.273
CENTER=(7.10,4.85)
EXTENT=(15.26,14.96)


def bounds(ob):
    corners=[(ob.matrix_world@Vector(p)).z for p in ob.bound_box]
    return min(corners),max(corners)


def section(ob,wall,cap):
    # Apply modifiers before cutting. Keep the scene graph intact for hinges.
    deps=bpy.context.evaluated_depsgraph_get()
    mesh=bpy.data.meshes.new_from_object(ob.evaluated_get(deps),depsgraph=deps)
    ob.modifiers.clear()
    ob.data=mesh
    if not mesh.polygons:
        return
    mat=cap if wall else (mesh.materials[0] if mesh.materials else cap)
    if mat:
        mesh.materials.append(mat)
    index=len(mesh.materials)-1
    bm=bmesh.new()
    bm.from_mesh(mesh)
    bm.transform(ob.matrix_world)
    result=bmesh.ops.bisect_plane(bm,geom=bm.verts[:]+bm.edges[:]+bm.faces[:],
        dist=.00003,plane_co=(0,0,CUT),plane_no=(0,0,1),clear_outer=True)
    cut=[e for e in result.get('geom_cut',[]) if isinstance(e,bmesh.types.BMEdge) and e.is_valid and e.is_boundary]
    if cut:
        fill=bmesh.ops.holes_fill(bm,edges=cut,sides=0)
        bm.normal_update()
        for face in fill.get('faces',()):
            if index>=0: face.material_index=index
            if face.normal.z<0:face.normal_flip()
    bm.transform(ob.matrix_world.inverted_safe())
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def reveal(bds):
    R.build(bds=bds,cabin=True,site=False)
    R.core.set_unit(3,.8)
    R.core.set_unit(4,.8)
    R.core.set_elevator(2,.0,display=2)
    if not bds:
        for unit in (R.apt_a,R.apt_b):
            for code in unit.door_specs():
                unit.set_door(code,.87)
    for code in R.structure.door_specs():
        R.structure.set_balcony(code,0)
    bpy.context.view_layer.update()
    cap=C.pbr('ND_section_stone','#473b3c',rough=.78)
    scene=bpy.context.scene
    cut=[]
    for ob in list(scene.objects):
        if ob.type=='LIGHT':
            ob.hide_render=True
            continue
        if ob.hide_render or ob.type not in ('MESH','FONT','CURVE'):
            continue
        if any(c.name.startswith('_LIB') for c in ob.users_collection):
            continue
        name=ob.name
        base,high=bounds(ob)
        wall=bool(re.search('partitions|_skin_|_inner_|corewalls|_returns|_shaft_wall',name))
        core=bool(re.search('flight|landing|rail|_stair|_tread',name))
        if high<(F-2.85 if core else F-.24) or base>CUT or name.startswith(('STR_G_', 'STR_F1_','STR_ROOF_')) or 'balcony_spot' in name:
            ob.hide_render=True
            continue
        if high<=CUT or ob.type!='MESH':continue
        if name.startswith(('APT3_','APT4_')) and not wall and not re.search(
            'frame|_leaf|threshold|leaves|_wall|_box|_panels?|_blinds?|curtain|door|glass|_shell|_partition',name):
            # Keep full-height wardrobes and furniture tops visible. Remove
            # pendant lighting and equipment suspended above the cut.
            if re.search('pendant|_light|shade|downlight|_cable|_blind|_curtain|_emitter',name):
                ob.hide_render=True
            continue
        cut.append((ob,wall))
    for ob,wall in cut:
        section(ob,wall,cap)
    print(f'{len(cut)} sections',flush=True)
    world=bpy.data.worlds.new('ND daylight')
    world.use_nodes=True
    world.node_tree.nodes.get('Background').inputs[0].default_value=(.82,.87,1.,1.)
    world.node_tree.nodes.get('Background').inputs[1].default_value=.79
    scene.world=world
    C.light('ND_softbox','AREA',(5.8,2.1,14.4),(0,0,0),energy=1030,temp=5490,size=9.6)
    C.light('ND_sun','SUN',(0,0,18),(-32,-17,-5),energy=2.16,temp=5600,shadow_soft=7)
    camera_data=bpy.data.cameras.new('ND_orthographic')
    camera_data.type='ORTHO'
    camera_data.ortho_scale=EXTENT[0]
    camera=bpy.data.objects.new('ND_camera',camera_data)
    scene.collection.objects.link(camera)
    camera.location=(*CENTER,23.)
    camera.rotation_euler=(0,0,0)
    return camera


def render(args):
    cam=reveal(not args.furnished)
    resolution=tuple(int(round(n*args.scale)) for n in EXTENT)
    sc=C.setup_cycles(args.samples,resolution,threads=args.threads,adaptive=.032,
            bounces={'total':5,'diffuse':3,'glossy':2,'transmission':4,'transparent':10,'clamp':4})
    sc.cycles.use_auto_tile=False
    sc.render.film_transparent=True
    sc.render.image_settings.file_format='PNG'
    sc.render.image_settings.color_mode='RGBA'
    sc.render.image_settings.compression=8
    sc.render.filter_size=1.10
    sc.view_settings.exposure=-.08
    name='plan-'+('furnished' if args.furnished else 'bds')
    temp=Path(C.WORK)/'plans'/(name+'.png')
    temp.parent.mkdir(exist_ok=True,parents=True)
    C.render_to(str(temp),cam)
    R.encode(temp,args.out/(name+'.webp'),95)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--furnished',action='store_true')
    p.add_argument('--samples',type=int,default=32)
    p.add_argument('--scale',type=int,default=125)
    p.add_argument('--threads',type=int,default=2)
    p.add_argument('--out',type=Path,default=R.OUT.parent)
    render(p.parse_args())
