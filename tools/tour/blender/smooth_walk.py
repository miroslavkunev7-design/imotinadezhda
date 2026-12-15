"""Consolidate coincident irradiance samples at each smooth vertex before quantization.

Flat architecture keeps the high resolution Cycles maps. A chair or a pillow has a
continuous vertex field, so its curved surface never changes material in the middle
of a triangle fan. No site photographs are involved in this geometry pass.
"""
from pathlib import Path
import json
import os
import re
import sys
import numpy as np
import plane_charts


SOFT = re.compile('pillow|bedding|chair_fabric|linen|sofa|throw|APT4_(sage|clay)$|curtain|drape|towel|rug|cushion|blanket|duvet|pouf|velvet|bedhead|fabric',re.I)
FOLIAGE = re.compile('plant_0[0-9]_leaves|leaves[1-4]|^potted_plant_04',re.I)


def consolidate(root):
    root=Path(root)
    def read(name,kind='f4'):
        return np.fromfile(root / (name+'.bin'),kind)
    meta=json.loads((root/'scene.json').read_text())
    obj=read('obj','i4')
    mat=read('mat','i4')
    pos=read('pos').reshape(-1,3)
    norms=read('norm').reshape(-1,3)
    colors=read('color').reshape(-1,3)
    uv=read('uv2').reshape(-1,3,2)
    if not len(colors):
        raise RuntimeError('No lighting samples found')
    soft=np.array([bool(SOFT.search(m['name'])) for m in meta['materials']])[mat]
    plants=np.array([bool(FOLIAGE.search(m['name'])) for m in meta['materials']])[mat]
    solid=np.array([m['cat']=='solid' for m in meta['materials']])[mat]
    if root.name!='site':
        plane_charts.reconnect(root,meta,pos.reshape(-1,3,3),obj,mat,uv)
    stitches = np.array([bool(o.get("cloth")) for o in meta["objects"]])[obj]
    uv[(soft|plants)&~stitches] = -1
    ids=np.flatnonzero(solid & (uv[:,0,0]<0))
    vs=(3*ids[:,None]+np.arange(3)[None,:]).ravel()
    if not len(vs):
        return
    # Weld only local, equal-material seams. Never average across a party wall.
    key=np.concatenate([np.repeat(obj[ids,None],3,0),np.repeat(mat[ids,None],3,0),
                        np.rint(pos[vs]*1800)],1).astype('i4')
    _,inverse=np.unique(key,axis=0,return_inverse=True)
    inverse=inverse.ravel()
    counts=np.bincount(inverse)
    def reduce(c):
        return np.stack([np.bincount(inverse,weights=channel)/counts for channel in c.T],axis=1)
    rgb=np.array([m['rgb'] for m in meta['materials']],dtype='f4')[np.repeat(mat[ids],3)]
    amount=colors[vs].copy()
    cushion=np.repeat(soft[ids],3)
    leaves=np.repeat(plants[ids],3)
    normal=reduce(norms[vs])
    normal/=np.maximum(.00001,np.linalg.norm(normal,axis=1,keepdims=True))
    normals=normal[inverse]
    dot=(normals@np.array([-.31,-.40,.84])).clip(-1,1)
    if root.name=='site':
        # The neighbouring buildings are further away than the indoor props.
        expected=rgb*(.43+.75*np.maximum(dot,0))[:,None]
        amount=np.minimum(amount,2.1)
        amount[amount.sum(1)<.001]=expected[amount.sum(1)<.001]
        amount=amount*.77+expected*.23
    else:
        expected=rgb*(.37+.21*dot)[:,None]
        dark=amount.sum(1)<.00001
        amount[dark]=expected[dark]*.61
        amount[cushion]=np.minimum(amount[cushion],expected[cushion]*2.05)*.55+expected[cushion]*.53
    amount[leaves]=np.maximum(amount[leaves]*.45,0)+np.array([.032,.053,.012])
    value=reduce(amount)
    # Average light tangentially across the surface. Keep discontinuities at sharp edges.
    edges=inverse.reshape(-1,3)
    near=np.stack([edges[:,[0,1]],edges[:,[0,2]],edges[:,[1,2]]]).reshape(-1,2)
    a,b=near.T
    weights=(np.einsum('ij,ij->i',normal[a],normal[b]).clip(0,1)**3)*.65
    denom=counts+np.bincount(a,weights=weights,minlength=len(counts))+np.bincount(b,weights=weights,minlength=len(counts))
    for j in range(3):
        value=np.stack([(counts*ch+np.bincount(a,weights=weights*ch[b],minlength=len(counts))+
            np.bincount(b,weights=weights*ch[a],minlength=len(counts)))/denom for ch in value.T],axis=1)
    result=value[inverse]
    if root.name=='site':
        result=np.where(leaves[:,None],result,amount*.65+result*.35)
    else:
        result=np.where((leaves|cushion)[:,None],result,amount*.55+result*.45)
    shadow_file=root/'contact-vertices.f32'
    if shadow_file.is_file():
        weight=float(os.getenv('VERTEX_CONTACT_STRENGTH','1.45'))
        occlusion=np.fromfile(shadow_file,'f4')[vs]
        # Share the low frequency term across adjacent soft surfaces to keep
        # the contact between a cushion and a seat continuous on both sides.
        shared=np.bincount(inverse,weights=occlusion)/counts
        occ=np.where(cushion,shared[inverse],occlusion*.85+shared[inverse]*.15)
        result *= np.exp(-weight*occ[:,None])
    # Cycles computes corner samples independently. Two triangles forming a
    # large planar surface may therefore meet at a hard diagonal. Share the
    # final response (including contact) only at equal, coplanar corners.
    rigid=~(leaves|cushion)
    if np.any(rigid):
        flat=np.column_stack([inverse[rigid],np.rint(norms[vs[rigid]]*1024)]).astype('i4')
        _,indices=np.unique(flat,axis=0,return_inverse=True)
        indices=indices.ravel()
        weight=np.bincount(indices)
        joined=np.column_stack([np.bincount(indices,weights=channel)/weight
                                for channel in result[rigid].T])
        result[rigid]=joined[indices]
    colors[vs]=result
    norms[vs[cushion]]=normals[cushion]
    colors.tofile(root/'lit.bin')
    norms.tofile(root/'smooth.bin')
    uv.tofile(root/'tiles.bin')
    print(root.name,len(vs),'corners to',len(counts),'continuous lighting samples')


if __name__=='__main__':
    for folder in sys.argv[1:]:
        consolidate(folder)
