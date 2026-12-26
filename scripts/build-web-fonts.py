"""Makes the three small web fonts in apps/web/src/fonts from fonts that are already in the project.

    python scripts/build-web-fonts.py

Needs fontTools. WOFF2 needs Brotli, which Node already has, so nothing else is installed.
The rupee sign gets a file of its own: with the full Noto Sans it would load 168 KB more.
"""
import subprocess
import sys
import types
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def through_node(name):
    code = (
        "const z=require('node:zlib'),c=[];process.stdin.on('data',d=>c.push(d)).on('end',()=>"
        f"process.stdout.write(z.{name}(Buffer.concat(c))))"
    )

    def run(data, **_):
        return subprocess.run(["node", "-e", code], input=bytes(data), capture_output=True, check=True).stdout

    return run


brotli = types.ModuleType("brotli")
brotli.MODE_FONT = 2
brotli.compress = through_node("brotliCompressSync")
brotli.decompress = through_node("brotliDecompressSync")
sys.modules["brotli"] = brotli

from fontTools import subset  # noqa: E402
from fontTools.ttLib import TTFont  # noqa: E402

LATIN = [*range(0x20, 0x7F), *range(0xA0, 0x100), 0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2026]
JOBS = [
    ("packages/pdf/assets/fonts/NotoSerif-SemiBold.ttf", "noto-serif-latin-600.woff2", LATIN),
    (
        "node_modules/@fontsource-variable/noto-sans/files/noto-sans-latin-ext-wght-normal.woff2",
        "noto-sans-rupee.woff2",
        [0x20B9],
    ),
    # The link to the Hindi pages. Without this file one word would load the whole Hindi font.
    (
        "node_modules/@fontsource-variable/noto-sans/files/noto-sans-devanagari-wght-normal.woff2",
        "noto-sans-hindi-word.woff2",
        sorted(map(ord, set("हिन्दी"))),
    ),
]
for source, name, letters in JOBS:
    font = TTFont(ROOT / source)
    options = subset.Options()
    options.flavor = "woff2"
    options.hinting = False
    options.layout_features = ["*"] if "hindi" in name else ["kern", "liga", "mark", "ccmp"]
    tool = subset.Subsetter(options)
    tool.populate(unicodes=letters)
    tool.subset(font)
    target = ROOT / "apps/web/src/fonts" / name
    font.flavor = "woff2"
    font.save(target)
    print(name, target.stat().st_size, "bytes", sorted(font.getBestCmap())[:1])
