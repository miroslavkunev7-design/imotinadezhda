"""Populate the common Poly Haven cache with just the CC0 street assets."""
from pathlib import Path
import common as C

MODELS = (
    "tree_small_02", "island_tree_01", "jacaranda_tree", "shrub_02",
    "grass_bermuda_01", "grass_medium_01", "shrub_sorrel_01",
    "grass_medium_02", "flower_gazania", "potted_plant_01",
)
ALBEDO = (
    "marble_01", "concrete_pavers_02", "concrete_tiles_02",
    "concrete_pavement_02", "asphalt_02", "asphalt_04",
    "grass_ground", "white_plaster_02", "grass_path_2",
    "bark_brown_02", "jolcham_oak_bark_01", "bark_willow_02",
)
LIGHT = (
    "hotel_room", "kiara_interior", "small_empty_room_3", "lythwood_lounge",
    "relax_inn_seaview_suite", "wooden_lounge", "comfy_cafe", "witsand_woolshop",
)


if __name__ == "__main__":
    for key in MODELS:
        C.ph_model(key, "1k")
    for key in ALBEDO:
        files = C._ph_files(key)
        diffuse = files.get("Diffuse") or files["diff"]
        dest = Path(C.ASSETS) / "tex" / key / (key + "_diff_2k.jpg")
        C._download(diffuse["2k"]["jpg"]["url"], str(dest))
    for key in LIGHT:
        C.ph_hdri(key, "2k")
