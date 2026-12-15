"""Horizontal cuts for the draggable model. Use actual wall boxes and openings."""
import bpy
import json
import re
from mathutils import Vector
import render_panos as R
import export_walk as E

cut=1.273
walls=re.compile('^STR_.*(?:_skin_|_inner_|corewalls|returns|_corner)|^APT[34]_F2_partitions|^CORE_.*(?:_wall|_liner)')

def section(z):
    caps=[]
    for o in bpy.context.scene.objects:
        if o.type!='MESH' or not walls.match(o.name):
            continue
        coords=[o.matrix_world@v.co for v in o.data.vertices]
        if len(coords)%8:continue
        for i in range(0,len(coords),8):
            box=coords[i:i+8]
            if not min(p.z for p in box)<z<max(p.z for p in box):continue
            a,b,c,d=min(p.x for p in box),max(p.x for p in box),min(p.y for p in box),max(p.y for p in box)
            if min(b-a,d-c)<.003:continue
            if any(not (p.x in (a,b) and p.y in (c,d)) for p in box): continue
            caps.append([round(x,4) for x in (a,b,c,d)])
    return caps

if __name__=='__main__':
    R.build(bds=True,cabin=True,site=False)
    levels=E.motion()['levels']
    caps={'z':cut,'ground':section(levels[0]+cut),'residential':section(levels[2]+cut)}
    assert len(caps['ground'])>15 and len(caps['residential'])>24
    print({k:len(v) for k,v in caps.items() if isinstance(v,list)})
    (R.OUT.parent/'sections.json').write_text(json.dumps(caps,ensure_ascii=False,separators=(',',':'))+'\n')
