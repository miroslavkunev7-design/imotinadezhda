"""Шумен • експортиране на същата Blender геометрия за непрекъснатото 3D ходене.

TOUR_WORK=/path/to/cache python export_walk.py --part bds --size 3072 --samples 16
Изходът от Cycles е временен, във $TOUR_WORK/web/<part>. След него се изпълнява
pack-walk.cjs. Само последната компресирана геометрия и WebP стигат до браузъра.
"""
import argparse
import json
import math
import os
import re
import time
from pathlib import Path
from collections import defaultdict

import bpy
import numpy as np
from mathutils import Matrix

import common as C
import render_panos as R
import web_atlas as A
import clean_shell
import plane_charts
from smooth_walk import SOFT, FOLIAGE


def arr(data, key, count=1, dtype='f4'):
    p = np.empty(len(data)*count, dtype=dtype)
    data.foreach_get(key, p)
    return p.reshape(-1,count) if count>1 else p


def motion():
    spec = R.core.motion_spec()
    spec['interior'] = {**R.apt_a.door_specs(), **R.apt_b.door_specs()}
    spec['balconies'] = R.structure.door_specs()
    # All residential levels have the same openings. Keep their physical
    # widths, sill heights and setbacks for conservative street visibility.
    spec['apertures'] = []
    for op in R.structure.OPS:
        if op['level']!='F2':
            continue
        surface=R.structure.SIDES[op['side']]
        spec['apertures'].append([
            int(surface['axis']=='x'), surface['sign'], surface['face'],
            op['u0'], op['u1'], round(op['z0']-R.structure.LV['F2'],4),
            round(op['z1']-R.structure.LV['F2'],4)])

    spec['furniture'] = [*R.apt_a.furniture_specs(), *R.apt_b.furniture_specs()]
    return spec


def moving_nodes(spec):
    nodes = set()
    def read(o):
        if isinstance(o,dict):
            for k,v in o.items():
                if k=='node':
                    nodes.add(v)
                read(v)
        if isinstance(o,(list,tuple)):
            for v in o:
                read(v)
    read(spec)
    lift = spec['elevator']
    nodes.update(lift['calls']+lift['buttons'])
    for keys in lift['displays']+lift['arrows']:
        nodes.update(keys)
    return nodes


def filter_materials():
    # Mortar and grooved door faces would alias badly at atlas resolution.
    # Their exact metric patterns are evaluated per fragment in surfaces.js.
    for material in bpy.data.materials:
        if not material.node_tree:
            continue
        tree = material.node_tree
        if material.name == 'CORE_door_panel':
            for n in tree.nodes:
                if n.type == 'BSDF_PRINCIPLED':
                    for key in ('Base Color', 'Normal'):
                        for link in list(n.inputs[key].links):
                            tree.links.remove(link)
                    n.inputs['Base Color'].default_value = C.hexcol('#545357')
        elif material.name in ('STR_travertine', 'STR_shop_floor') or 'tile' in material.name.lower():
            for n in tree.nodes:
                if n.type == 'TEX_BRICK':
                    n.inputs['Mortar Size'].default_value = 0


def plant_beds():
    """Keep the soil continuous beneath individual stones at the mobile LOD.

    The scans contain several hundred separate pebbles. The small ones
    disappear on simplification, exposing the hollow interior of the urn.
    Distances are local to the two scanned assets before instancing.
    """
    for plant, radius, height in [('01', .213, .492), ('02', .198, .313)]:
        key = 'potted_plant_' + plant
        collection = bpy.data.collections.get('_LIB_' + key)
        if not collection:
            continue
        rng = np.random.default_rng(108 + int(plant))
        points, faces = [(0., 0., height)], []
        count = 36
        for row in range(1, 5):
            r = radius * row/4
            base = len(points)
            for i in range(count):
                a = math.tau*(i + .4*(row % 2))/count
                points.append((r*math.cos(a),r*math.sin(a),
                               height + rng.uniform(-.002, .004)))
                p, q = base+i, base+(i+1)%count
                if row == 1:
                    faces.append((0,p,q))
                else:
                    faces.extend([(p-count,p,q),(p-count,q,q-count)])
        mesh = bpy.data.meshes.new(key + '_earth')
        mesh.from_pydata(points,[],faces)
        mesh.update()
        mesh.materials.append(C.pbr('APT3_pot_earth', '#493426', rough=.94))
        collection.objects.link(bpy.data.objects.new(mesh.name, mesh))


def build_scene(args):
    R.build(bds=args.part!='interior', cabin=True, site=args.site)
    filter_materials()
    data = motion()
    R.core.set_entry(0)
    for i in range(1,7):
        R.core.set_unit(i,0)
    R.core.set_elevator(0,0,display=0)
    for apt in (R.apt_a,R.apt_b):
        for k in apt.door_specs():
            apt.set_door(k,0)
    for k in data['balconies']:
        R.structure.set_balcony(k,0)
    # Уеб моделът запазва силуетите. Малките фаски на ел. контактите
    # и винтовете са под един пиксел от нормално разстояние за гледане.
    for o in bpy.context.scene.objects:
        if o.type != 'MESH':
            continue
        for mod in o.modifiers:
            if mod.type=='BEVEL' and ('_bds_' in o.name or mod.width < .0012 or (args.part=='interior' and mod.width < .0036)):
                mod.show_viewport = False
            elif mod.type=='BEVEL':
                mod.segments = min(2,mod.segments)
            elif mod.type=='SUBSURF':
                mod.levels = min(1,mod.levels)
    if args.part == 'interior':
        plant_beds()
        deps = bpy.context.evaluated_depsgraph_get()
        limits = []
        for o in bpy.context.scene.objects:
            if o.type != 'MESH' or (not o.name.startswith('APT') and not any(g.name.startswith('_LIB_') for g in o.users_collection)):
                continue
            mesh = o.evaluated_get(deps).data
            count = len(mesh.loop_triangles)
            if count < 450:
                continue
            size = max(o.dimensions)
            limit = min(1700, max(280, round(685*size)))
            if re.search('pot|plant|vase|chair|throw|fold|leaf|duvet|towel|glass',o.name):
                limit = min(limit,830)
            if o.get('walk_cloth') == 'pillow':
                limit = 690
            elif o.get('walk_cloth') == 'drape':
                limit = 3850 if '_duvet' in o.name else (1360 if '_throw' in o.name else 720)
            elif 'chair' in o.name and size > .33:
                limit = 650
            if re.search('pebbles|dirt',o.name):
                limit = 105
            # At the balcony a visitor can see the plant at arm's length.
            # Keep each twig connected and the leaf silhouettes intact.
            if o.name.startswith('potted_plant_01_'):
                limit = 8250 if 'leaves' in o.name else (2240 if 'stem' in o.name else 1640)
            elif o.name.startswith('potted_plant_02_'):
                limit = 2580 if 'leaves' in o.name else 1200
            elif o.name.startswith('potted_plant_04_'):
                # Keep the thin open lip of the ceramic planter intact on
                # small shelves and the tabletop at the balcony railing.
                limit = (1930 if '_plant_04_plant' in o.name else
                         1380 if '_plant_04_pot' in o.name else 490)
            if count>limit*1.25:
                limits.append((o,limit/count))
        for o,ratio in limits:
            mod = o.modifiers.new('Web detail','DECIMATE')
            mod.ratio = ratio
    if args.part == 'site':
        for ob in bpy.context.scene.objects:
            if ob.type != 'MESH':
                continue
            if 'street_lamp' in ob.name or ob.name.startswith(('SITE_flowers','SITE_leaf_crown','SITE_leaves')):
                mod = ob.modifiers.new('Foliage LOD','DECIMATE')
                mod.ratio = min(1., (300 if 'SITE_leaves' in ob.name else 3700 if 'SITE_flowers' in ob.name else 1450) / max(1,len(ob.data.loop_triangles)))
    bpy.context.view_layer.update()
    return data


def package(name, group):
    if group.startswith('APT') or name.startswith(('APT3_','APT4_')):
        return 'apt'
    if group.startswith('CORE') or name.startswith('CORE'):
        return 'core'
    if group.startswith('STRUCTURE'):
        if re.search(r'^STR_F[123]_(?:inner|corewalls)', name):
            return 'apt' if name.startswith('STR_F2_') else None
        if name == 'STR_F3_slab':
            return 'apt'
        if name.startswith(('STR_G_corewalls','STR_G_inner')) or group=='STRUCTURE_G_SHOP':
            return 'core'
        return 'shell'
    if group.startswith('SITE'):
        return 'site'
    return None


def material_info(m):
    name = m.name
    label = name.lower()
    nt = m.node_tree
    def prop(node,key,default):
        return node.inputs[key].default_value if node and key in node.inputs else default
    bs = next((x for x in nt.nodes if x.type=='BSDF_PRINCIPLED'),None) if nt else None
    emit = next((x for x in nt.nodes if x.type=='EMISSION'),None) if nt else None
    tint = prop(bs,'Base Color',(.55,.53,.49,1))
    rough = prop(bs,'Roughness',.65)
    metal = prop(bs,'Metallic',0.)
    trans = prop(bs,'Transmission Weight',0.)
    alpha = prop(bs,'Alpha',1.)
    gain = prop(emit,'Strength',prop(bs,'Emission Strength',0))
    if gain>0:
        tint = prop(emit,'Color',prop(bs,'Emission Color',tint))
    cat = 'solid'
    if 'mirror' in label:
        cat='mirror'
    elif trans>.65 or ('glass' in label and 'dark' not in label):
        cat='frost' if 'frost' in label else 'glass'
    elif 'sheer' in label or 'voile' in label or alpha < .65:
        cat='veil'
    elif gain>0:
        cat='lamp'
    elif metal > .68:
        cat='metal'
    return {'name':name, 'rgb':list(tint)[:3], 'rough':rough, 'metal':metal,
            'cat':cat, 'emission':gain, 'opacity':alpha}


class Batch:
    def __init__(self, spec, part):
        self.furnished = part == 'interior'
        self.target = 'apt' if part in ('bds','interior') else part
        self.objects, self.materials, self.arrays = [], [], defaultdict(list)
        self.mat_ids = {}
        self.dynamic = moving_nodes(spec)
        self.garden = []

    def node(self, ob):
        while ob:
            if ob.name in self.dynamic:
                return ob.name
            ob = ob.parent
        return ''

    def mat(self, m):
        if not m:
            m = bpy.data.materials.get('wall_white') or C.mat('wall_white')
        if m.name not in self.mat_ids:
            self.mat_ids[m.name] = len(self.materials)
            self.materials.append(m)
        return self.mat_ids[m.name]

    def read(self, ob, mesh_ob, group, world, deps):
        evaluated = mesh_ob.evaluated_get(deps)
        m = evaluated.to_mesh()
        if not m or not m.polygons:
            evaluated.to_mesh_clear()
            return
        names = [s.material for s in evaluated.material_slots] or [None]
        mid = np.array([self.mat(t) for t in names], 'i4')
        tri = m.loop_triangles
        pos = arr(m.vertices,'co',3)[arr(tri,'vertices',3,'i4')]
        ind = arr(tri,'loops',3,'i4')
        smooth = arr(m.corner_normals,'vector',3)[ind]
        uv = arr(m.uv_layers[0].data,'uv',2)[ind] if m.uv_layers else np.zeros((len(tri),3,2),'f4')
        mat = mid[arr(tri,'material_index',dtype='i4').clip(0,len(mid)-1)]
        transform = np.array(world, 'f4')
        pos = pos @ transform[:3,:3].T + transform[:3,3]
        smooth = smooth @ np.linalg.inv(transform[:3,:3])
        smooth /= np.maximum(1e-8,np.linalg.norm(smooth,axis=-1,keepdims=True))
        if np.linalg.det(transform[:3,:3])<0:
            pos, smooth, uv = pos[:,::-1], smooth[:,::-1], uv[:,::-1]
        vectors = np.cross(pos[:,1]-pos[:,0], pos[:,2]-pos[:,0])
        area = np.linalg.norm(vectors,axis=1)*.5
        flat = vectors/np.maximum(1e-10,2*area[:,None])
        keep = (area>1e-9) & np.all(np.isfinite(smooth),axis=(1,2))
        if self.target=='site':
            if ob.name.startswith(('SITE_terrain','SITE_street','SITE_garden','SITE_grass','SITE_west_grass')):
                pos[:,:,:2] = np.clip(pos[:,:,:2], -205,205)
            keep &= (np.max(abs(pos),axis=(1,2))<208.)
            # Small details entirely facing away from the property cannot become visible.
            if ob.name.startswith('SITE_fronts_'):
                c = pos.mean(1)
                direction = np.array([7.1,4.8,5.75]) - c
                keep &= np.sum(direction*flat,axis=1)>-14
        obj = np.full(len(tri), len(self.objects), 'i4')
        self.objects.append({'name':ob.name, 'node':self.node(ob), 'group':group})
        if mesh_ob.name.startswith('potted_plant_'):
            self.objects[-1]['plantPart'] = mesh_ob.name.split('.')[0].split('_')[-1]
        if ob.get('walk_cloth'):
            self.objects[-1]['cloth'] = ob['walk_cloth']
        for key,data in dict(obj=obj,pos=pos,norm=smooth,uv=uv,mat=mat,face=flat,area=area).items():
            self.arrays[key].append(data[keep].copy())
        evaluated.to_mesh_clear()

    def gather(self):
        deps = bpy.context.evaluated_depsgraph_get()
        hidden = []
        for ob in list(bpy.context.scene.objects):
            if ob.hide_render and ob.get('motion') not in ('display','direction'):
                continue
            group = ob.users_collection[0].name if ob.users_collection else ''
            # The furnished terrace needs its own sunlight and contact shadows
            # from chair legs, pots and the table. The bare tiles are in shell.
            terrace = self.furnished and ob.name == 'STR_F2_balcony_tiles'
            if group.startswith('_LIB') or (not terrace and package(ob.name,group)!=self.target):
                continue
            if self.target=='site' and ob.name.startswith(('SITE_tree','SITE_hedge')):
                pos = ob.matrix_world.translation
                height = ob.dimensions.z
                if max(abs(a) for a in pos)<172:
                    self.garden.append([1 if 'tree' in ob.name else 0,*[round(x,3) for x in pos],round(height,2),
                                        ob.get('species',''),round(ob.rotation_euler.z,4),
                                        *[round(k,4) for k in ob.scale]])
                # Leave Blender's original trees in the render for physically correct shadows.
                continue
            if ob.instance_type=='COLLECTION' and ob.instance_collection:
                for o in ob.instance_collection.all_objects:
                    if o.type=='MESH':
                        self.read(ob, o, group, ob.matrix_world @ o.matrix_world, deps)
            elif ob.type in ('MESH','CURVE','FONT'):
                self.read(ob,ob,group,ob.matrix_world,deps)
            else:
                continue
            hidden.append(ob)
        for ob in hidden:
            ob.hide_render = True
        self.material = [material_info(m) for m in self.materials]
        for k,a in self.arrays.items():
            setattr(self,k,np.concatenate(a))
        self.arrays.clear()
        print(f'{len(self.objects)} meshes | {len(self.mat)} triangles | {len(self.material)} materials',flush=True)

    def filter(self):
        """Texel priorities follow actual room scale and visibility."""
        n = len(self.mat)
        solid = np.array([m['cat']=='solid' for m in self.material])[self.mat]
        inside = self.target=='apt'
        density = np.ones(n,'f4')
        floor = self.face[:,2] > .99
        ceil = self.face[:,2] < -.99
        pos = self.pos.mean(1)
        if inside:
            density[ceil] = .64
            slab = np.array([o['name']=='STR_F3_slab' for o in self.objects])[self.obj]
            density[slab & ~ceil] = 0
            density[floor] = 1.15
            density[(pos[:,2] < 6.488) & ceil] = 0
            isouter = np.array(['inner_' in o['name'] for o in self.objects])[self.obj]
            # No atlas area is spent on faces buried inside the facade.
            density[isouter & ((pos[:,0]<.16) | (pos[:,0]>14.04)
                | (pos[:,1]>11.64) | ((abs(pos[:,1]+1.5)<.004) & (self.face[:,1]<0)))] = 0
        if self.target=='core':
            density[(pos[:,0]<9.15) | (pos[:,1]<6.04)] = .45
            density[ceil] *= .68
            density[floor] *= 1.16
            priority = np.array([1.54 if 'CABIN' in o['group'] else
                1.36 if 'tread' in o['name'] or '_door' in o['name'] else
                .8 if 'skirt' in o['name'] else 1. for o in self.objects])
            density *= priority[self.obj]
            density[(pos[:,0]<9.15) | (pos[:,1]<6.04)] *= .52
        if self.target=='shell':
            density[ceil] *= .7
            density[(pos[:,2]<.0)|(pos[:,2]>12.20)] *= .25
            density[floor & (pos[:,2]>2)] *= .25
            # Put the finite atlas budget into the sunlit plaster and balcony
            # floors. The rear of each skin is inside solid masonry. The tiny
            # rubber beads and metal bands use the per-vertex pass instead.
            normals = np.zeros((len(self.objects), 3), 'f4')
            priority = np.ones(len(self.objects), 'f4')
            for j, ob in enumerate(self.objects):
                key = ob['name']
                if '_skin_' not in key:
                    continue
                side = key.split('_skin_')[1].split('.')[0]
                normals[j] = R.structure.SIDES[side]['inward']
                priority[j] = {'BW': 2.85, 'BE': 2.85, 'SA': 1.8, 'S': 1.4,
                               'LG': 1.5, 'LGW': 1.5, 'NL': 1.5,
                               'GE': 1.65, 'GE3': 1.65}.get(side, 1.23)
            facing = np.einsum('ij,ij->i', self.face, normals[self.obj])
            front = facing < -.999
            density[front] *= priority[self.obj[front]]
            density[facing > .999] = 0
            tiles = np.array([o['name'].endswith('_balcony_tiles') for o in self.objects])
            density[tiles[self.obj] & floor] = 1.85
            # The dark garage seals and entry canopy cast short contact
            # shadows. Preserve the boundary on the adjacent visible stone.
            sills = np.array([o['name'].endswith('_threshold') or o['name'] in
                              ('STR_G_entrance_reveal', 'STR_G_canopy') for o in self.objects])
            density[sills[self.obj] & (floor | ceil)] = 1.67
            tiny = np.array([o['name'].endswith(('_glazing_bead', '_caps', '_collector'))
                             for o in self.objects])
            density[tiny[self.obj]] = 0
        if self.target=='site':
            density[:] = 0
            near = np.maximum(abs(pos[:,0]-6),abs(pos[:,1]-2))
            length = np.max(np.ptp(self.pos,axis=1),axis=1)
            ground = np.array([o['name'].startswith(('SITE_driveway','SITE_lane','SITE_road',
                'SITE_walk','SITE_verge','SITE_entry','SITE_apron','SITE_bed','SITE_edge','SITE_trim',
                'SITE_soil','SITE_curb')) for o in self.objects])[self.obj]
            density[(near<36)&(length<34)&(self.area>.08)] = .35
            density[(near<22)&(length<24)&(self.area>.018)] = .6
            density[ground & (near<36)&(length<42)&(self.face[:,2]>.5)] = 1.15
            density[ceil & (pos[:,2]<.50)] = 0
        density[~solid] = 0
        density[self.area < .003] = 0
        if self.target!='site':
            plane_charts.extend(self.pos,self.face,self.obj,self.mat,density)
        # Bake soft surfaces consistently at the vertices. A single cloth or
        # plant otherwise alternates between two light fields at each seam.
        cloth=np.array([bool(SOFT.search(m['name']) or FOLIAGE.search(m['name'])) for m in self.material])
        density[cloth[self.mat]]=0
        # The 3D surface detail of small pots is sampled at vertices.
        pots=np.array([m['name'].startswith(('potted_plant_','APT3_pot_earth')) for m in self.material])
        density[pots[self.mat]]=0
        return density

    def cloth_charts(self, density):
        """Unroll the visible side of a duvet and both panels of a cushion.

        The original sewing pattern survives mesh simplification. Using these
        coordinates for the light atlas keeps the little ridges, contact
        shadows and the transition from sunlight to shade continuous.
        """
        charts = []
        for i, item in enumerate(self.objects):
            kind = item.get('cloth')
            if not kind:
                continue
            ids = np.flatnonzero(self.obj == i)
            density[ids] = 0
            uv = self.uv[ids]
            a, b = uv[:,1]-uv[:,0], uv[:,2]-uv[:,0]
            orient = a[:,0]*b[:,1]-a[:,1]*b[:,0]
            for sign in ((1, -1) if kind == 'pillow' else (1,)):
                keep = ids[orient*sign > 1e-8]
                if not len(keep):
                    continue
                flat = self.uv[keep].copy()
                flat -= flat.reshape(-1,2).min(axis=0)
                ext = flat.reshape(-1,2).max(axis=0)
                if min(ext) < .001:
                    continue
                if ext[0] < ext[1]:
                    flat, ext = flat[...,::-1], ext[::-1]
                weight = 1.65 if kind == 'pillow' else 1.48
                charts.append((float(ext[0]*weight), float(ext[1]*weight), keep, flat/ext))
        return charts

    def aggregate(self, mask, name):
        return A.mesh(name, self.pos[mask], self.norm[mask], self.uv[mask], self.mat[mask], self.materials)

    def write(self, args, folder):
        mask = self.uv2[:,0,0] >= 0
        print(f'{mask.sum()} faces in lightmap',flush=True)
        self.color = np.zeros_like(self.pos)
        info = {'objects':self.objects, 'materials':self.material, 'size':args.size}
        if self.garden:
            info['garden'] = self.garden
        (folder/'scene.json').write_text(json.dumps(info,ensure_ascii=False),encoding='utf8')
        for field in ('obj','pos','norm','uv','uv2','mat','face'):
            getattr(self,field).tofile(str(folder/(field+'.bin')))
        if args.dry:
            return
        use_vertex = np.array([m['cat']=='solid' for m in self.material])[self.mat] & ~mask
        if not args.corners:
            use_vertex[:] = False
        mapped = self.aggregate(mask,'Atlas')
        small = self.aggregate(use_vertex,'Details')
        self.aggregate(~(mask|use_vertex),'Surround')
        if mapped:
            A.bake_uv(mapped,self.uv2[mask],args.size,args.samples,args.gap,folder)
        if small:
            self.color[use_vertex]=A.bake_corners(small,args.corners)
        self.color.tofile(str(folder/'color.bin'))


def run(args):
    start = time.monotonic()
    folder = Path(args.out) / args.part
    if args.textiles and (folder/'lit.bin').exists():
        raise ValueError('Use a separate output directory for the textile pass')
    folder.mkdir(exist_ok=True,parents=True)
    spec = build_scene(args)
    (folder/'motion.json').write_text(json.dumps(spec,indent=2,ensure_ascii=False),encoding='utf8')
    sc = C.setup_cycles(args.samples,(args.size,args.size),threads=args.threads,denoise=False,
            bounces={'total':5, 'diffuse':3,'glossy':2,'transmission':3,'transparent':10,'clamp':4})
    sc.cycles.use_light_tree = True
    sc.cycles.use_auto_tile = False
    sc.render.use_persistent_data = True
    sc.cycles.use_guiding = False
    group = Batch(spec,args.part)
    group.gather()
    if args.part!='site':
        clean_shell.join(group)
    if args.textiles:
        if args.part != 'interior':
            raise ValueError('The upholstery pass only applies to an interior')
        import textiles
        group.uv2 = textiles.charts(group.pos, group.objects, group.obj, group.material,
                                    group.mat, args.size, args.gap)
        args.corners = 0
    else:
        density = group.filter()
        cloth = group.cloth_charts(density)
        group.uv2 = A.pack_islands(group.pos,group.face,group.obj,group.mat,args.size,density,args.gap,cloth)
    group.write(args,folder)
    print(f'{args.part} {time.monotonic()-start:.1f} s',flush=True)


if __name__=='__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out',default=os.path.join(C.WORK,'web'))
    p.add_argument('--part', choices=['shell','core','bds','interior','site'], required=True)
    p.add_argument('--size',type=int,default=2048)
    p.add_argument('--site',action='store_true')
    p.add_argument('--samples',type=int,default=16)
    p.add_argument('--corners',type=int,default=6)
    p.add_argument('--threads',type=int,default=3)
    p.add_argument('--gap',type=int,default=5)
    p.add_argument('--textiles',action='store_true',
                   help='Bake extra fabric charts. Use a separate output directory.')
    p.add_argument('--dry',action='store_true')
    run(p.parse_args())
