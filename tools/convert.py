"""Turn the Godot original (git branch `godot`) into the web game's level data and pictures.

Run from the repo root:
  uv run --with pillow --with scipy --with fonttools --with brotli python tools/convert.py

Writes game/levels.js, game/scenes, game/thumbs, game/items, game/ui and game/fonts.
"""
import io
import json
import pathlib
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor

import numpy
from fontTools import subset
from PIL import Image
from scipy import ndimage

REF = "godot-v2.2.0"
ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "game"

# The playable part of each source picture (x, y, w, h), from the AtlasTexture in NN/stage.tscn.
# `stretch` is how much wider the original drew the picture than its pixels.
LEVELS = [
    ("01", "Museum", (858, 0, 2144, 2143), 1),
    ("02", "Beach", (1, -3, 2999, 1505), 1),
    ("03", "Halloween", (957, 0, 2041, 2723), 1),
    ("04", "Laboratory", (0, 0, 3000, 2003), 1),
    ("05", "Park", (0, 0, 3000, 975), 1),
    ("06", "Under the sea", (3, 6, 2306, 1698), 1),
    ("07", "Street market", (953, 6, 2049, 2720), 1),
    ("08", "Jungle", (681, 2, 1536, 2045), 1623 / 1536),
    ("09", "Christmas tree", (1, 0, 2246, 3001), 1),
    ("10", "Race day", (1, 0, 3002, 976), 1),
]

# The source art numbers some of its list pictures. In a game the numbers look like counts, so they go.
PRINTED = {"01": (243, 110, 82), "02": (253, 184, 19), "05": (165, 171, 170)}

# Things drawn in one piece whose list pictures have large loose bits of their neighbours: keep only the thing.
ONE_PIECE = {("06", "dolphin"), ("06", "octopus")}

SCRAP = 0.2  # smaller than this share of the thing itself, a bit at the edge is a scrap

UI = {
    "strip": ("UI_Papernote_Spritesheet.png", (608, 32, 32, 96)),
    "frame": ("Spritesheet_UI_Paper.png", (31, 32, 97, 96)),
    "ribbon": ("Spritesheet_UI_Paper.png", (431, 69, 66, 22)),
    "button": ("OrangeBtn.png", (0, 0, 490, 172)),
    "home": ("HomeBtn.png", None),
    "tick": ("Tick.png", None),
}


def source(path):
    return subprocess.run(["git", "show", f"{REF}:{path}"], cwd=ROOT, check=True, capture_output=True).stdout


def picture(path):
    return Image.open(io.BytesIO(source(path)))


def on_white(image):
    """Some of the art has see-through areas, which would turn black if simply dropped."""
    image = image.convert("RGBA")
    return Image.alpha_composite(Image.new("RGBA", image.size, "white"), image).convert("RGB")


def crop(image, x, y, w, h):
    """Crop, dropping any part that hangs over the edge of the picture."""
    return image.crop((max(0, x), max(0, y), min(image.width, x + w), min(image.height, y + h)))


def without_scraps(item):
    """Wipe the bits of neighbouring things that poke in over the edge of a list picture."""
    pixels = numpy.array(item)
    ink = pixels.min(axis=2) < 235
    near = max(1, min(item.size) // 100)
    labels, count = ndimage.label(ndimage.binary_dilation(ink, iterations=near))
    if count < 2:
        return item
    sizes = ndimage.sum_labels(ink, labels, range(1, count + 1))
    edge = numpy.zeros(ink.shape, bool)
    edge[[0, 1, -2, -1], :] = edge[:, [0, 1, -2, -1]] = True
    at_edge = set(labels[edge & ink])
    scraps = [n + 1 for n, size in enumerate(sizes) if n + 1 in at_edge and size < sizes.max() * SCRAP]
    pixels[numpy.isin(labels, scraps)] = 255
    return Image.fromarray(pixels)


def only_biggest(item):
    """Wipe everything that does not touch the biggest thing in a list picture."""
    pixels = numpy.array(item)
    labels, count = ndimage.label(pixels.min(axis=2) < 235, numpy.ones((3, 3)))
    biggest = 1 + numpy.argmax(ndimage.sum_labels(labels > 0, labels, range(1, count + 1)))
    # Keep the thing's own pale rim.
    near = ndimage.binary_dilation(labels == biggest, iterations=2) & (labels == 0)
    pixels[~((labels == biggest) | near | ndimage.binary_fill_holes(labels == biggest))] = 255
    return Image.fromarray(pixels)


def without_number(item, colour):
    """Wipe a printed number: small loose marks in the one flat colour the numbers use."""
    pixels = numpy.array(item)
    labels, count = ndimage.label(pixels.min(axis=2) < 235)
    marks = [numpy.argwhere(labels == n) for n in range(1, count + 1)]
    biggest = max(map(len, marks))
    for mark in marks:
        typical = numpy.median(pixels[tuple(mark.T)], axis=0)
        if 25 <= len(mark) < biggest * 0.15 and abs(typical - colour).max() < 20:
            own = numpy.zeros(labels.shape, bool)
            own[tuple(mark.T)] = True
            # Take the pale rim too, but never another mark's ink.
            pixels[ndimage.binary_dilation(own, iterations=3) & (own | (labels == 0))] = 255
    return Image.fromarray(pixels)


def trimmed(item, margin=6):
    """Cut the empty white border, so every thing is as large as the list allows."""
    ys, xs = numpy.nonzero(numpy.array(item).min(axis=2) < 235)
    return item.crop((max(0, xs.min() - margin), max(0, ys.min() - margin),
                      min(item.width, xs.max() + margin + 1), min(item.height, ys.max() + margin + 1)))


def save(image, path, quality=84, lossless=False):
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, "WEBP", quality=quality, method=6, lossless=lossless)


def parse(text):
    number = r"(-?[\d.]+(?:e-?\d+)?)"
    legend = re.findall(rf'"name":\s*&?"([^"]+)",\s*"rect":\s*Rect2\({number},\s*{number},\s*{number},\s*{number}\)', text)
    zones = re.findall(
        rf'"name":\s*&?"([^"]+)",\s*"polygon":\s*PackedVector2Array\(([^)]*)\),\s*"pos_x":\s*{number},\s*"pos_y":\s*{number}', text)
    return ([(n, tuple(round(float(v)) for v in r)) for n, *r in legend],
            {n: ([float(v) for v in p.split(",")], float(x), float(y)) for n, p, x, y in zones})


def convert(level):
    number, title, region, stretch = level
    full = on_white(picture(f"{number}/src/img.png"))
    legend, zones = parse(source(f"{number}/src/shape_data.txt").decode())
    names = [n for n, _ in legend]
    if len(set(names)) != len(names) or set(names) != set(zones):
        raise SystemExit(f"level {number}: the list and the tap shapes do not match")

    scene = crop(full, *region)
    # The crop drops pixels left of or above the picture, so shapes move by the same amount.
    dx, dy = min(0, region[0]), min(0, region[1])
    save(scene, OUT / f"scenes/{number}.webp")
    thumb = scene.copy()
    thumb.thumbnail((1000, 1000), Image.LANCZOS)
    save(thumb, OUT / f"thumbs/{number}.webp", 80)

    objects = []
    for name, rect in legend:
        slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
        file = f"items/{number}/{slug}.webp"
        item = without_scraps(crop(full, *rect))
        if (number, slug) in ONE_PIECE:
            item = only_biggest(item)
        if number in PRINTED:
            item = without_number(item, PRINTED[number])
        item = trimmed(item)
        item.thumbnail((420, 420), Image.LANCZOS)
        save(item, OUT / file)
        points, px, py = zones[name]
        shape = [[round((px + points[i]) / stretch + dx, 1), round(py + points[i + 1] + dy, 1)]
                 for i in range(0, len(points), 2)]
        objects.append({"id": slug, "name": re.sub(r"[_-]+", " ", name).strip(), "picture": file, "shape": shape})
    if len({o["id"] for o in objects}) != len(objects):
        raise SystemExit(f"level {number}: two objects share an id")
    return {"id": number, "title": title, "image": f"scenes/{number}.webp", "thumb": f"thumbs/{number}.webp",
            "width": scene.width, "height": scene.height, "objects": objects}


def font(path, out, text, axes=None):
    options = subset.Options(flavor="woff2", layout_features=["kern", "liga"])
    loaded = subset.load_font(io.BytesIO(source(path)), options)
    if axes:
        from fontTools.varLib import instancer
        instancer.instantiateVariableFont(loaded, axes, inplace=True)
    if "SVG " in loaded:
        del loaded["SVG "]  # colour drawings of the letters, which the game does not use
    tool = subset.Subsetter(options)
    tool.populate(text=text)
    tool.subset(loaded)
    out.parent.mkdir(parents=True, exist_ok=True)
    subset.save_font(loaded, str(out), options)


def main():
    with ThreadPoolExecutor(5) as pool:
        levels = list(pool.map(convert, LEVELS))
    (OUT / "levels.js").write_text(
        "// Written by tools/convert.py from the Godot original. Do not edit by hand.\n"
        "// Shapes are in picture pixels, measured from the picture's top left corner.\n"
        "window.MM_LEVELS = [\n" + ",\n".join(json.dumps(l, separators=(",", ":")) for l in levels) + "\n];\n")
    for name, (path, rect) in UI.items():
        image = picture(f"00_art/{path}").convert("RGBA")
        save(crop(image, *rect) if rect else image, OUT / f"ui/{name}.webp", lossless=True)
    backdrop = picture("00_art/home_screen_backdrop.png").convert("RGB")
    backdrop.thumbnail((2000, 2000), Image.LANCZOS)
    # The original art is a screenshot of a level. Keep the picture, not the old buttons and list beside it.
    backdrop = backdrop.crop((110, 0, 1748, backdrop.height))
    save(backdrop, OUT / "ui/backdrop.webp", 80)
    letters = "".join(chr(c) for c in range(32, 127))
    font("00_art/Kaph-Regular.otf", OUT / "fonts/kaph.woff2", letters)
    font("00_art/PlaypenSans-VariableFont_wght.ttf", OUT / "fonts/playpen.woff2", letters + "…’·", {"wght": 700})
    print(len(levels), "levels,", sum(len(l["objects"]) for l in levels), "objects")
    for l in levels:
        print(l["id"], l["width"], l["height"], len(l["objects"]))


if __name__ == "__main__":
    main()
