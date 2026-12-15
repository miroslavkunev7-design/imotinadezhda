"""The same open sky, rotation, horizon and exposure as the exterior renders."""
from pathlib import Path
import bpy
import common as C
import render_panos as R

C.clear_scene()
R.structure._test_world()
camera = R.camera(3072, 2, 1, True)
sc = bpy.context.scene
sc.cycles.use_denoising = False
sc.view_settings.exposure = R.exposure("ext_street")
source = Path(C.WORK) / 'web' / 'background.png'
source.parent.mkdir(parents=True,exist_ok=True)
C.render_to(str(source),camera)
R.encode(source,R.OUT.parent/'models'/'day.webp',90)
