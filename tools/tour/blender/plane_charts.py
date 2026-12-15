"""Keep a continuous wall on one lightmap chart, even by tiny reveals.

Blender triangulates the strip over each stair and window into slivers. The
cutoff used for curved props must never switch a sliver to vertex lighting
between two faces of a wall. Group by object, material and *signed* plane.
"""
from collections import defaultdict
import numpy as np


def planes(pos, faces, objects, mats):
    # Only flush architectural planes. Bevels, curved surfaces and the backs
    # of walls are distinct, even when they share an edge with a lit wall.
    axis = np.argmax(abs(faces),axis=1)
    flat = np.abs(faces).max(1) > .999999
    layers = defaultdict(list)
    for i in np.flatnonzero(flat):
        k=axis[i]
        h=round(float(pos[i,0,k])*100000)
        layers[objects[i],mats[i],k,faces[i,k]>0,h].append(i)
    for (_,_,k,_,_), rows in layers.items():
        if len(rows)>1:
            yield k, np.array(rows)


def extend(pos, faces, objects, mats, weight):
    # Keep the original bounds/density for hidden and far-away surfaces.
    # Only reclaim the little triangle fans left within a packed chart.
    for k, ids in planes(pos,faces,objects,mats):
        marked = weight[ids]>.001
        if not marked.any() or marked.all():
            continue
        base = pos[ids[marked]].reshape(-1,3)
        low, high = base.min(0)-.00002, base.max(0)+.00002
        missed = ids[~marked]
        inside = ((pos[missed]>=low)&(pos[missed]<=high)).all((1,2))
        weight[missed[inside]] = weight[ids[marked]].mean()


def reconnect(root, meta, pos, objects, mats, tex):
    # During incremental updates do the same for any existing baked charts.
    # The Blender EXTEND margin already contains the edge irradiance there.
    faces=np.fromfile(root/'face.bin','f4').reshape(-1,3)
    count=0
    for k, ids in planes(pos, faces, objects, mats):
        marked = tex[ids,0,0]>=0.
        if not marked.any() or marked.all():
            continue
        axes=[(k+1)%3,(k+2)%3]
        source=pos[ids[marked]].reshape(-1,3)[:,axes].astype('f8')
        dest=tex[ids[marked]].reshape(-1,2)
        origin=source.mean(0)
        transform,_,rank,_=np.linalg.lstsq(source-origin,dest-dest.mean(0),rcond=None)
        if rank!=2:
            continue
        ref=dest.mean(0)
        if abs((source-origin)@transform+ref-dest).max()>1e-5:
            continue
        missing=ids[~marked]
        coords=(pos[missing][:,:,axes]-origin)@transform+ref
        inside=((coords>=dest.min(0)-1e-6)&(coords<=dest.max(0)+1e-6)).all((1,2))
        # Never stretch a chart across a real opening or an unbaked surface.
        u,v,w=coords.transpose(1,0,2)
        area=abs((v[:,0]-u[:,0])*(w[:,1]-u[:,1])-(v[:,1]-u[:,1])*(w[:,0]-u[:,0]))
        span=np.ptp(coords,axis=1).max(1)
        thin=area*meta['size']<=np.maximum(.00001,span)*4
        ok=inside&thin
        tex[missing[ok]]=coords[ok]
        count+=int(ok.sum())
    print(root.name,count,'rejoined triangles')
