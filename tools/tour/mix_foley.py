"""Optional CC0 footsteps and doors. See credits.txt for the four source packs.

Run python mix_foley.py /path/to/recordings. Inside that folder put the six
OGGs from Footsteps in steps/, wood01–03.ogg in wood/, Fantozzi-Stone*.flac
in stone/ and qubodup-Door*.flac in doors/. Requires NumPy, SciPy and FFmpeg.
"""
import subprocess
import sys
from pathlib import Path
import numpy as np
from scipy import signal

root = Path(sys.argv[1])
target = Path(__file__).resolve().parents[2] / "mobile/tour/shumen/foley.mp3"
rate = 32000


def read(name):
    cmd = ["ffmpeg", "-nostdin", "-v", "error", "-i", str(root / name),
           "-ar", str(rate), "-ac", "1", "-f", "f32le", "-"]
    return np.frombuffer(subprocess.check_output(cmd), dtype="<f4")


def read_set(pattern):
    return [read(f) for f in sorted(root.resolve().glob(pattern))]


def cut(x, lo=0, hi=.43):
    return x[round(lo * rate):round(hi * rate)]


def fade(x, start=.003, end=.042):
    u, v = round(rate * start), round(rate * end)
    x[:u] *= np.linspace(0, 1, u) ** .7
    x[-v:] *= np.linspace(1, 0, v) ** 1.4
    return x


def layer(data, gain, offset, speed, low, high):
    wave = signal.resample_poly(data, 100, round(speed * 100))
    bands = signal.butter(3, [low, high], fs=rate, btype="bandpass", output="sos")
    y = fade(signal.sosfilt(bands, wave))
    y *= gain / np.max(abs(y))
    return np.pad(y, (round(offset * rate), rate // 2))[:round(.44 * rate)]


def slot(data, db):
    # Half-second cells include a quiet guard region on both sides, even
    # with MP3 encoder priming. Match the energy of steps, not their peaks.
    x = fade(data, .002, .036)
    x *= 10 ** (db / 20) / np.sqrt(np.mean(x*x))
    return np.pad(np.tanh(x / .98) * .90, (round(.04 * rate), round(.02 * rate)))


def door(number, lo, hi, gain, offset, speed, low=66, high=8100):
    key = ("Open" if number > 0 else "Close") + "%02d" % abs(number)
    sample = read("doors/qubodup-Door" + key + ".flac")
    return layer(cut(sample, lo, hi), gain, offset, speed, low, high)


foot = [cut(x, a, b) for x, a, b in zip(read_set("steps/0*-footstep*.ogg"),
        [.047, .074, .040, 0, .058, .01], [.147, .165, .255, .312, .208, .214])]
timber = [cut(x, .012) for x in read_set("wood/wood*.ogg")]
pebble = read_set("stone/Fantozzi-Stone*.flac")
assert len(foot) == 6 and len(timber) == 3 and len(pebble) == 6
cells = []
surfaces = [("tile", -21, .79, .023), ("wood", -22, .49, .009),
            ("paving", -22.5, .56, .044), ("cement", -22, .77, .029)]
for surface, (floor, level, tread, scuff) in enumerate(surfaces):
    for i, k in enumerate([0, 3, 2, 5]):
        j = (i + surface) % 4
        step = layer(foot[k], tread, 0, [1.02, .95, .97, 1.04][j], 72, 3400 if floor == "tile" else 2500)
        step += layer(timber[[0, 2, 1, 2][j]], .72 if floor == "wood" else .245,
                      .007, [.86, .89, .90, .84][i], 82, 1700)
        step += layer(foot[[3, 0, 5, 2][j]], .21, .107 + i * .006, .87 + .031 * j, 88, 1060)
        step += layer(pebble[[2, 5, 1, 3][i]], scuff, .018 + .009 * j, .74 + .04 * i, 355, 5300)
        step += layer(pebble[[1, 0, 4, 3][j]], .019 if floor == "paving" else .010, .112 + .004 * i, .77, 405, 4700)
        step += layer(foot[[2, 2, 0, 0][i]], .18 if i < 2 else .46, .005 + .002 * j, .96 - .03 * i, 216, 4900)
        cells.append(slot(step, level + [.2, -.36, .14, -.3][i]))

# Latch, matching contact on closing (security door, glazing, inside),
# and the softer return of the handle.
cells.extend([
    slot(door(1, .025, .413, .86, 0, .92) + door(-4, 0, .119, .24, .081, .83), -19.3),
    slot(door(2, 0, .367, .58, 0, .91, 80) + door(1, .095, .391, .62, .114, 1.12, 72, 5300), -20.3),
    slot(door(1, .028, .409, .89, 0, 1.05) + door(2, 0, .222, .16, .032, 1.03), -20.2),
    slot(door(-1, .158, .54, .89, 0, .845) + door(-4, 0, .16, .69, .023, .87), -18.7),
    slot(door(-2, .012, .42, .82, 0, 1.13) + door(-4, 0, .166, .29, .01, 1.), -19.3),
    slot(door(-1, .156, .556, .93, 0, 1.04), -19.2),
    slot(door(2, 0, .299, .74, 0, .76, 232, 5200), -26),
])
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(rate), "-ac", "1", "-i", "-",
                "-ar", "24000", "-b:a", "80k", "-codec:a", "libmp3lame", "-map_metadata", "-1", str(target)],
               check=True, input=np.concatenate(cells).astype("<f4").tobytes())
