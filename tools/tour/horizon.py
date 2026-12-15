"""Шумен • далечен релеф и контури на квартала, с резолюция на GLO-30.

Usage: python3 tools/tour/horizon.py "$TOUR_WORK/dem"
Requires GDAL and NumPy. Only the derived, compact mesh is used by the viewer.
Sources, accuracy and acknowledgements are recorded in blender/area-osm.md.
"""
import json
import math
from pathlib import Path
import struct
import sys
import urllib.request

from osgeo import gdal
import numpy as np

HERE = Path(__file__).resolve().parents[2] / "mobile/tour/shumen/models"
LAT, LON = 43.2768169, 26.9590175
N = 1024
RINGS = (235, 510, 1200, 3300, 10500, 25600)
BBOX = "26.9455,43.2666,26.9724,43.2870"
BU = ("https://inspire.cadastre.bg/arcgis/rest/services/Building/MapServer/0/query?"
      f"geometry={BBOX}&geometryType=esriGeometryEnvelope&inSR=4326"
      "&spatialRel=esriSpatialRelIntersects&outFields=numberoffloorsaboveground"
      "&where=numberoffloorsaboveground%3E%3D3&maxAllowableOffset=0.00003"
      "&returnGeometry=true&outSR=4326&f=geojson")


def obtain(file, url):
    if not file.exists():
        urllib.request.urlretrieve(url, file)
    return file


def elevations(root):
    """The two adjacent one-degree rasters are sampled at arcsecond centres."""
    gdal.UseExceptions()
    grids = []
    for n in (26, 27):
        key = f"Copernicus_DSM_COG_10_N43_00_E0{n}_00_DEM"
        path = obtain(root / f"E{n}.tif", f"https://copernicus-dem-30m.s3.amazonaws.com/{key}/{key}.tif")
        reader = gdal.Open(str(path))
        assert reader.RasterXSize == reader.RasterYSize == 3600
        grids.append(reader.ReadAsArray())
    a = np.hstack(grids)

    def query(x, y):
        # Rotate the plan axes back to projected east and north.
        x, y = .9894*x + .145*y, -.145*x + .9894*y
        fx, fy = (LON + x/81190 - 26)*3600, (44 - LAT - y/111125)*3600
        i, j = np.floor(fx).astype(int), np.floor(fy).astype(int)
        dx, dy = fx-i, fy-j
        return (((1-dx)*a[j, i] + dx*a[j, i+1])*(1-dy)
                + ((1-dx)*a[j+1, i] + dx*a[j+1, i+1])*dy)

    return query


def relief(out, elevation, base):
    theta = np.arange(N)[:, None]*(2*math.pi/N)
    for near, far in zip(RINGS, RINGS[1:]):
        # A DSM includes tree crowns and roofs. At short distances keep the
        # lower envelope, since nearby buildings are modelled individually.
        ds = np.arange(near, far, 22)[None, :]
        z = elevation(ds*np.sin(theta), ds*np.cos(theta)) - base
        z -= np.square(ds)/13500000.
        if near < 1200:
            z -= 4.
        indices = np.argmax((z - 5.5)/ds, axis=1)
        height = np.take_along_axis(z, indices[:, None], 1).ravel()
        strips = np.stack((ds.ravel()[indices], np.rint(height*10.)), axis=1)
        out.write(strips.astype("<i2").tobytes())


def blocks(out, root, elevation, base):
    geo = json.loads(obtain(root / "blocks.geojson", BU).read_text())
    count = 0
    for feature in geo["features"]:
        levels = int(feature["properties"]["numberoffloorsaboveground"])
        poly = feature["geometry"]
        if not poly or levels < 3 or levels > 35:
            continue
        parts = poly["coordinates"] if poly["type"] == "MultiPolygon" else [poly["coordinates"]]
        for part in parts:
            points = np.array(part[0][:-1])
            east, north = (points[:, 0]-LON)*81190, (points[:, 1]-LAT)*111125
            x, y = east*.9894 - north*.145, east*.145 + north*.9894
            d = np.hypot(x, y)
            if min(d) < 225 or min(d) > 1120 or len(x) < 3:
                continue
            # Estimate the base independently of the roof signal in the DSM.
            sample = np.arange(-3, 4)*25
            heights = elevation(x.mean()+sample, y.mean()+sample[:, None])
            low = float(np.percentile(heights, 22))-base
            out.write(struct.pack("<hhh", len(x), round(low*10), levels))
            out.write(np.rint(10*np.stack((x, y), axis=1)).astype("<i2").tobytes())
            count += 1
    return count


def main():
    root = Path(sys.argv[1])
    root.mkdir(exist_ok=True, parents=True)
    elevation = elevations(root)
    base = elevation(0., 0.)
    with (HERE / "horizon.bin").open("wb") as stream:
        stream.write(struct.pack("<hh", N, len(RINGS)-1))
        relief(stream, elevation, base)
        count = blocks(stream, root, elevation, base)
    print(f"{N} bearings, {len(RINGS)-1} belts, {count} building outlines")


if __name__ == "__main__":
    main()
