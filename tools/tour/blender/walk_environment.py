"""Projection of the neighbouring district for real-time glass reflections.
The light probe is taken through the centre of the building with only the site
visible. Keep the same world direction as all of the panoramic views."""
from pathlib import Path
import subprocess
import math
import argparse
import bpy
import common as C
import render_panos as R

def smaller(source, size, target, quality, width=None):
    """Use the original Cycles pixels for both tiers of the same view."""
    small=source.with_name(target.stem+'.png')
    subprocess.run(['convert',str(source),'-filter','Lanczos','-resize',size,str(small)],check=True)
    R.encode(small,target,quality,width)


def environment(threads):
    C.clear_scene()
    R.grounds.build(bds=True,site=True)
    for obj in bpy.context.scene.objects:
        if obj.type=='LIGHT' and obj.data.type!='SUN':obj.hide_render=True
    # Window glass on desktop can fill the field of view. Derive a second
    # lower memory texture for mobile from the same uncompressed source.
    size=4096
    cam=R.camera(size,10,threads,True)
    cam.location=(7.10,4.85,5.75)
    sc=bpy.context.scene
    sc.view_settings.exposure=R.exposure('ext_street')
    sc.cycles.use_denoising=True
    sc.cycles.denoising_prefilter='NONE'
    sc.cycles.denoising_quality='BALANCED'
    source=Path(C.WORK)/'web'/'reflection.png'
    source.parent.mkdir(parents=True,exist_ok=True)
    R.render_sphere(source,cam,size,16)
    R.encode(source,R.OUT.parent/'models'/'reflection.webp',88,size)
    smaller(source,'2048x1024',R.OUT.parent/'models'/'reflection-2k.webp',87,2048)


def cover(threads, landing_only=False):
    R.build(bds=True,cabin=True,site=True)
    R.background_floors()
    R.prepare_view('ext_street')
    width=1800
    R.camera(width,28,threads,False)
    sc=bpy.context.scene
    sc.cycles.use_denoising=True
    sc.view_settings.look='AgX - Medium High Contrast'

    def still(name, p, yaw, pitch, fov, height, exposure):
        sc.render.resolution_y=height
        sc.view_settings.exposure=exposure
        yaw,pitch,fov=map(math.radians,(yaw,pitch,fov))
        direction=(math.cos(pitch)*math.sin(yaw),math.cos(pitch)*math.cos(yaw),math.sin(pitch))
        cam=C.persp_camera('ND_'+name,p,tuple(x+y for x,y in zip(p,direction)),18/math.tan(fov/2))
        source=Path(C.WORK)/'web'/(name+'.png')
        source.parent.mkdir(parents=True,exist_ok=True)
        C.render_to(str(source),cam)
        return source

    if not landing_only:
        source=still('cover',R.NODES['ext_street'],52,17,96,1215,R.exposure('ext_street')+.035)
        R.encode(source,R.OUT.parent/'cover.webp',89)
        smaller(source,'1200x810',R.OUT.parent/'cover-mobile.webp',86)

    # A separate rectilinear shot keeps the metal, wood and fine door details
    # sharp. Use the same pose and closed doors as a visitor leaving the stairs.
    R.core.set_unit(3,0)
    R.core.set_unit(4,0)
    bpy.context.view_layer.update()
    sc.cycles.samples=40
    sc.cycles.adaptive_threshold=.03
    sc.cycles.adaptive_min_samples=8
    still('landing',(12.25,7.18,8.1),-110,-7,100.5,1350,.73)

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--threads',type=int,default=2)
    parser.add_argument('--cover',action='store_true')
    parser.add_argument('--landing',action='store_true')
    args=parser.parse_args()
    if args.cover or args.landing:
        cover(args.threads,landing_only=args.landing)
    else:
        environment(args.threads)
