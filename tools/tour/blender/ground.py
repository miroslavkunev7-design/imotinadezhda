"""Supplementary soft shadows for the large district surfaces.

Build the receiver geometry from the actual street grades. Reuse the two
species and the transforms exported for WebGL. All coordinates in metres.
The file contains numerical irradiance, not an aerial photograph.
"""
import argparse
import gzip
import json
import math
import os
from pathlib import Path
import struct
import subprocess
import numpy as np


def prototype(folder, index):
    with gzip.open(folder / ('tree-%d.bin' % index), 'rb') as f:
        layers=[]
        for foliage in (False,True):
            nv,ni=struct.unpack('<II', f.read(8))
            verts=np.frombuffer(f.read(nv*6),'<i2').reshape(nv,3).astype('f4')/6000
            if foliage:
                f.read(nv*4)
            ids=np.frombuffer(f.read(ni*2),'<u2').reshape(-1,3)
            faces=verts[ids][:,:,[0,2,1]]
            faces[:,:,1]*=-1
            if foliage:
                # The actual alpha-cut leaves occupy only part of each card.
                origin=faces.mean(axis=1,keepdims=True)
                faces=origin+.73*(faces-origin)
            layers.append(faces)
        return np.concatenate(layers)


def write_receivers(folder, out):
    meta=json.loads((folder/'scene.json').read_text())
    ground={'grass','SITE_bitumen','SITE_street_stone','SITE_court','SITE_front_pavers',
            'SITE_path_pavers','curb','pavers_grey','asphalt','SITE_aggregate','soil'}
    mask=np.array([m['name'] in ground for m in meta['materials']])[np.fromfile(folder/'mat.bin','i4')]
    pos=np.fromfile(folder/'pos.bin','f4').reshape(-1,3,3)
    face=np.fromfile(folder/'face.bin','f4').reshape(-1,3)
    pos[mask & (face[:,2]>.5) & (pos[:,:,2].max(1)<1.5)].tofile(folder/'receivers.bin')
    models=[prototype(out,i) for i in range(2)]
    with (folder/'canopy.bin').open('wb') as stream:
        for i,(tree,x,y,z,h,key,angle,sx,sy,sz) in enumerate(meta['garden']):
            if not tree or max(abs(x-3),abs(y))>44:
                continue
            idx=int(key=='island_tree_01') if key else int(i%3==0)
            if not key:
                sx=sy=sz=h/(5.026 if idx else 4.556)
            c,s=math.cos(angle),math.sin(angle)
            mat=np.array([[sx*c,-sy*s,0],[sx*s,sy*c,0],[0,0,sz]],dtype='f4')
            coords=models[idx]@mat.T+np.array([x,y,z],dtype='f4')
            coords.tofile(stream)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("site",type=Path)
    parser.add_argument("--threads",type=int,default=2)
    args=parser.parse_args()
    tool=Path(os.environ['TOUR_WORK'])/'web/contact'
    output=Path(__file__).resolve().parents[3]/'mobile/tour/shumen/models'
    write_receivers(args.site,output)
    subprocess.run([tool,'ground',args.site,output/'ground.webp',str(args.threads)],check=True)
