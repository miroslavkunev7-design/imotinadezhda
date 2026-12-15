"""The same open sky, rotation, horizon and exposure as the exterior renders."""
from pathlib import Path
import bpy
import common as C
import render_panos as R

C.clear_scene()
world = R.structure._test_world()
env = next(node for node in world.node_tree.nodes if node.type == 'TEX_ENVIRONMENT')
env.image = bpy.data.images.load(C.ph_hdri(R.structure.HDRI, '8k'), check_existing=True)
camera = R.camera(4096, 5, 3, True)
sc = bpy.context.scene
# The terrain covers the lower half. Render just the sky to improve angular
# resolution without increasing graphics memory or sampling the ground.
sc.render.use_border = sc.render.use_crop_to_border = True
sc.render.border_min_y = .5
sc.render.border_max_y = 1.0
sc.cycles.use_denoising = False
sc.view_settings.exposure = R.exposure("ext_street")
source = Path(C.WORK) / 'web' / 'background.png'
source.parent.mkdir(parents=True,exist_ok=True)
C.render_to(str(source),camera)
R.encode(source,R.OUT.parent/'models'/'day.webp',93)
