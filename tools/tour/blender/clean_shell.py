"""Remove internal faces of contiguous masonry boxes before rasterization.

The CAD openings split e.g. a 12 m wall into strips. Paired faces buried
between strips would be baked black. On a browser's multisampled depth buffer
even a fraction of a pixel along the joint can leak into the final image.
Only axis-aligned, static, architectural quads are modified here; the metric
outer faces and their original UV mappings stay exactly where they are.
"""
from collections import defaultdict
import re
import numpy as np


WALL = re.compile(r'^STR_.*(?:_inner_|_skin_|corewalls|slab|_returns|_garages|balcony_fascia|_corner)|^APT[34]_F2_(?:partitions|floor_|skirting|thresholds)|^CORE_.*(?:_floor|_skirt|_wall|_tread|_stair|_landing|_riser)')


def subtract(rect, hole):
    a,b,c,d=rect
    x,y,z,t=hole
    u0,u1,v0,v1=max(x,a),min(y,b),max(c,z),min(d,t)
    if u0>=u1 or v0>=v1:
        return [rect]
    return [r for r in [(a,u0,c,d),(u1,b,c,d),(u0,u1,c,v0),(u0,u1,v1,d)]
            if r[0]<r[1] and r[2]<r[3]]


def join(batch):
    tag=np.array([not o['node'] and bool(WALL.match(o['name'])) for o in batch.objects])
    candidates=np.flatnonzero(tag[batch.obj] & (abs(batch.face).max(1)>.999999))
    if not len(candidates):
        return
    size=len(batch.mat)
    keep=np.ones(size,dtype=bool)
    # Work in 0.01 mm, well below float precision at the scale of this building.
    scale=100000
    source={}
    planes=defaultdict(list)
    for i in candidates:
        if not keep[i] or i+1==size or batch.obj[i]!=batch.obj[i+1] or batch.mat[i]!=batch.mat[i+1]:
            continue
        if np.max(abs(batch.face[i]-batch.face[i+1]))>1e-5:
            continue
        if np.max(abs(batch.norm[i:i+2]-batch.face[i]))>1e-4:
            continue
        points=np.rint(batch.pos[i:i+2].reshape(6,3)*scale).astype('i8')
        axis=int(np.argmax(abs(batch.face[i])))
        u,v=(axis+1)%3,(axis+2)%3
        low,high=points.min(0),points.max(0)
        if low[axis]!=high[axis] or low[u]==high[u] or low[v]==high[v]:
            continue
        if len(set(map(tuple,points)))!=4 or not np.all((points==low)|(points==high)):
            continue
        area=(high[u]-low[u])*(high[v]-low[v])/scale**2
        if abs(area-batch.area[i:i+2].sum())>max(area*.0004,1e-6):
            continue
        sign=1 if batch.face[i,axis]>0 else -1
        height=low[axis]
        rect=(low[u],high[u],low[v],high[v])
        source[i]=(axis,height,sign,rect)
        planes[axis,height,sign].append(rect)
        keep[i:i+2]=False

    # Cancel opposing coplanar areas. Keep partial faces like a window reveal.
    rects=[]
    edges=defaultdict(set)
    def line(p,q):
        axis=next(k for k in range(3) if p[k]!=q[k])
        key=(axis,p[(axis+1)%3],p[(axis+2)%3])
        return axis,edges[key]

    for idx,(axis,h,sign,full) in source.items():
        parts=[full]
        for other in planes[axis,h,-sign]:
            parts=[piece for a in parts for piece in subtract(a,other)]
            if not parts:
                break
        for a,b,c,d in parts:
            vertices=[]
            for x,y in [(a,c),(b,c),(b,d),(a,d)]:
                p=[0,0,0]
                p[axis],p[(axis+1)%3],p[(axis+2)%3]=h,x,y
                vertices.append(p)
            if sign<0:
                vertices.reverse()
            rects.append((idx,axis,vertices))
            for p,q in zip(vertices,vertices[1:]+vertices[:1]):
                k,values=line(p,q)
                values.update([p[k],q[k]])

    # Resolve T-junctions by giving adjacent polygons the same edge vertices.
    tri=[]
    source_tri=[]
    for idx,axis,vertices in rects:
        boundary=[]
        for p,q in zip(vertices,vertices[1:]+vertices[:1]):
            k,values=line(p,q)
            lo,hi=sorted([p[k],q[k]])
            boundary.append(p)
            for x in sorted((x for x in values if lo<x<hi),reverse=p[k]>q[k]):
                r=p.copy()
                r[k]=x
                boundary.append(r)
        if len(boundary)==4:
            tri.extend([[boundary[k] for k in group] for group in [(0,1,2),(0,2,3)]])
            source_tri.extend([idx,idx])
        else:
            mid=np.mean(vertices,0).tolist()
            for a,b in zip(boundary,boundary[1:]+boundary[:1]):
                tri.append((a,b,mid))
                source_tri.append(idx)
    if not tri:
        return
    ids=np.asarray(source_tri)
    pos=(np.array(tri)/scale).astype('f4')
    a=batch.pos[ids,0:1].astype('f8')
    e1=batch.pos[ids,1:2]-a
    e2=batch.pos[ids,2:3]-a
    delta=pos-a
    cross=np.cross(e1,e2)
    denominator=np.sum(cross**2,axis=2,keepdims=True)
    s=np.sum(np.cross(delta,e2)*cross,axis=2,keepdims=True)/denominator
    t=np.sum(np.cross(e1,delta)*cross,axis=2,keepdims=True)/denominator
    for field in ('uv','uv2','color'):
        if not hasattr(batch,field):
            continue
        data=getattr(batch,field)
        values=data[ids]
        mapped=values[:,0:1]*(1.-s-t)+values[:,1:2]*s+values[:,2:3]*t
        setattr(batch,field,np.concatenate([data[keep],mapped.astype(data.dtype)]))
    area=np.linalg.norm(np.cross(pos[:,1]-pos[:,0],pos[:,2]-pos[:,0]),axis=1)*.5
    batch.area=np.concatenate([batch.area[keep],area])
    batch.pos=np.concatenate([batch.pos[keep],pos])
    for key in ('obj','mat','face','norm'):
        data=getattr(batch,key)
        setattr(batch,key,np.concatenate([data[keep],data[ids]]))
    print(f'{len(source)} static rectangles | {len(rects)} exposed | {len(ids)} triangles after welding')
