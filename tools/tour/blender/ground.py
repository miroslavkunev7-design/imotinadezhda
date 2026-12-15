"""Supplementary soft shadows for the large district surfaces.

Build the receiver geometry from the actual street grades. Reuse the tree
species and the transforms exported for WebGL. All coordinates in metres.
The file contains numerical irradiance, not an aerial photograph.
"""
import argparse
import json
import os
from pathlib import Path
import subprocess
import numpy as np


def write_receivers(folder, out):
    meta=json.loads((folder/'scene.json').read_text())
    ground={'grass','SITE_bitumen','SITE_street_stone','SITE_court','SITE_front_pavers',
            'SITE_path_pavers','curb','pavers_grey','asphalt','SITE_aggregate','soil'}
    mask=np.array([m['name'] in ground for m in meta['materials']])[np.fromfile(folder/'mat.bin','i4')]
    pos=np.fromfile(folder/'pos.bin','f4').reshape(-1,3,3)
    face=np.fromfile(folder/'face.bin','f4').reshape(-1,3)
    pos[mask & (face[:,2]>.5) & (pos[:,:,2].max(1)<1.5)].tofile(folder/'receivers.bin')
    # Use the same per-tree transforms for the web renderer, the diffuse
    # occlusion volume and the projected, alpha-tested daylight map.
    subprocess.run(["node", Path(__file__).with_name("bake-treetops.cjs"), folder/"canopy.bin"],
                   env={**os.environ, "TREE_OUT": str(out)}, check=True)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("site",type=Path)
    parser.add_argument("--threads",type=int,default=2)
    args=parser.parse_args()
    tool=Path(os.environ['TOUR_WORK'])/'web/contact'
    output=Path(__file__).resolve().parents[3]/'mobile/tour/shumen/models'
    write_receivers(args.site,output)
    subprocess.run([tool,'ground',args.site,output/'ground.webp',str(args.threads)],check=True)
