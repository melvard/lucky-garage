"""Cuts Sparky's rig parts out of the source images (packages/art/rive/sparky/).

    python3 packages/art/tools/cut-sparky.py

Input: source/*.jpg, drawn by the project owner with Gemini (Nano Banana)
from their own concept sheet, each on a flat magenta (#FF00FF) background.
Output, in parts/:

    <part>.png      transparent PNG, all at one scale ("export scale" = 1.5x
                    the full-body reference: the character is ~1700 px tall)
    parts.json      size of every part and the rest pose (where each part's
                    centre sits on the reference, in export-scale pixels)
    sheet.png       review sheet: every part on a neutral background
    rest-pose.png   the reference next to the parts assembled in the rest pose
                    (limbs are placeholder lines; Rive draws them as strokes)

Not used at runtime. Needs Python 3 with NumPy and Pillow.
"""

import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent / "rive" / "sparky"
SOURCE = ROOT / "source"
OUT = ROOT / "parts"

MAGENTA = np.array([255, 0, 255], np.float32)
INK = np.array([22, 14, 18], np.float32)
PAD = 16  # transparent margin around each cut part, source pixels
EXPORT = 1.5  # export scale relative to the full-body reference

# Size of each source image relative to the reference (reference.jpg), from
# matching head, collar, glove, shoe, bandana and mouth widths.
SCALE = {
    "head-cap": 0.64,
    "body": 0.6,
    "bandana": 0.42,
    "face": 0.4,
    "gloves": 0.66,
    "shoes-fx": 0.66,
    "reference": 1.0,
}

# part: (source image, cell x0, y0, x1, y1). The part is the opaque area in the cell.
CELLS = {
    "head": ("head-cap", 0, 0, 700, 896),
    "cap": ("head-cap", 700, 0, 1200, 896),
    "bandana-band": ("bandana", 0, 0, 700, 896),
    "bandana-knot": ("bandana", 700, 0, 1200, 896),
    "body": ("body", 0, 0, 1024, 1024),
    "eye-white": ("face", 0, 0, 420, 330),
    "pupil": ("face", 420, 0, 820, 330),
    "brow": ("face", 820, 0, 1200, 330),
    "mouth-smile": ("face", 0, 330, 420, 620),
    "mouth-smug": ("face", 420, 330, 820, 620),
    "mouth-laugh": ("face", 820, 330, 1200, 620),
    "mouth-o": ("face", 0, 620, 420, 896),
    "mouth-sheepish": ("face", 420, 620, 820, 896),
    "mouth-determined": ("face", 820, 620, 1200, 896),
    "glove-open": ("gloves", 0, 0, 450, 450),
    "glove-fist": ("gloves", 450, 0, 800, 450),
    "glove-point": ("gloves", 800, 0, 1200, 450),
    "glove-thumbs-up": ("gloves", 0, 450, 640, 896),
    "glove-relaxed": ("gloves", 640, 450, 1200, 896),
    "bolt": ("shoes-fx", 0, 0, 400, 500),
    "dust": ("shoes-fx", 400, 0, 740, 500),
    "spark-burst": ("shoes-fx", 740, 0, 1200, 500),
    "shoe-l": ("shoes-fx", 0, 500, 600, 896),
    "shoe-r": ("shoes-fx", 600, 500, 1200, 896),
    "reference": ("reference", 0, 0, 896, 1200),
}

# Corrections after cutting, measured against the reference:
# (width factor, height factor). The face image draws its features small.
ADJUST = {
    "brow": (0.75, 0.75),
    **{name: (1.32, 1.32) for name in CELLS if name.startswith("mouth-")},
}

# Rest pose: centre of each part on the reference (reference pixels), back to front.
REST = [
    ("shoe-l", 150, 1065, False),
    ("shoe-r", 440, 1065, False),
    ("body", 294, 610, False),
    ("glove-relaxed", 100, 770, False),
    ("glove-relaxed", 490, 770, True),
    ("cap", 294, 72, False),
    ("head", 294, 290, False),
    ("eye", 268, 302, False),
    ("eye", 332, 302, False),
    ("brow", 262, 240, True),
    ("brow", 340, 240, False),
    ("mouth-smile", 300, 385, False),
    ("bandana-band", 296, 468, False),
    ("bandana-knot", 104, 452, False),
]
# Placeholder limbs for the preview: (from, to), reference pixels.
LIMBS = [((180, 600), (95, 730)), ((410, 600), (495, 730)), ((255, 760), (235, 960)), ((335, 760), (355, 960))]


def key(path: Path) -> np.ndarray:
    """Removes the magenta background. Returns RGBA."""
    c = np.asarray(Image.open(path).convert("RGB")).astype(np.float32)
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    strength = np.minimum(r, b) - g  # ~255 on the background, <= ~10 inside parts
    alpha = 1 - np.clip((strength - 90) / (200 - 90), 0, 1)
    # Edge pixels lie on the black outline: give them the ink colour, so no
    # coloured halo remains (unmixing the JPEG's noise leaves a teal fringe).
    colour = np.where((alpha < 1)[..., None], INK, c)
    # Despill: opaque pixels still tinted magenta get red and blue pulled down to green.
    spill = np.clip(np.minimum(colour[..., 0], colour[..., 2]) - colour[..., 1], 0, None)
    colour[..., 0] -= spill
    colour[..., 2] -= spill
    return np.dstack([colour, alpha * 255]).astype(np.uint8)


def cut(rgba: np.ndarray, x0: int, y0: int, x1: int, y1: int) -> Image.Image:
    im = rgba[y0:y1, x0:x1].copy()
    core = im[..., 3] > 128
    near = core.copy()
    for _ in range(3):  # grow by 3 px: keeps the soft edge, drops JPEG speckle
        grown = near.copy()
        grown[1:] |= near[:-1]
        grown[:-1] |= near[1:]
        grown[:, 1:] |= near[:, :-1]
        grown[:, :-1] |= near[:, 1:]
        near = grown
    im[..., 3] = np.where(near, im[..., 3], 0)
    ys, xs = np.nonzero(core)
    bx0, by0 = max(xs.min() - 3, 0), max(ys.min() - 3, 0)
    bx1, by1 = min(xs.max() + 4, im.shape[1]), min(ys.max() + 4, im.shape[0])
    out = np.zeros((by1 - by0 + 2 * PAD, bx1 - bx0 + 2 * PAD, 4), np.uint8)
    out[PAD:-PAD, PAD:-PAD] = im[by0:by1, bx0:bx1]
    return Image.fromarray(out, "RGBA")


def resized(im: Image.Image, fx: float, fy: float) -> Image.Image:
    return im.resize((round(im.width * fx), round(im.height * fy)), Image.LANCZOS)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    keyed = {name: key(SOURCE / f"{name}.jpg") for name in SCALE}
    parts: dict[str, Image.Image] = {}
    for name, (src, *cell) in CELLS.items():
        im = cut(keyed[src], *cell)
        if name != "reference":
            f = SCALE[src] * EXPORT
            fx, fy = ADJUST.get(name, (1.0, 1.0))
            im = resized(im, f * fx, f * fy)
        parts[name] = im
    # "eye": the reference draws solid black pie-cut eyes, tall and narrow.
    # Derived from the pupil, narrowed to that shape and sized to the reference.
    parts["eye"] = resized(parts["pupil"], 0.62 * 1.45, 110 / 115 * 1.45)

    reference = parts.pop("reference")
    for name, im in parts.items():
        im.save(OUT / f"{name}.png", optimize=True)

    meta = {
        "scale": f"{EXPORT}x the full-body reference (source/reference.jpg)",
        "parts": {name: {"file": f"{name}.png", "width": im.width, "height": im.height} for name, im in parts.items()},
        "rest": [
            {"part": p, "centre": [round(x * EXPORT), round(y * EXPORT)], "flipX": flip}
            for p, x, y, flip in REST
        ],
        "limbs": [[[round(v * EXPORT) for v in a], [round(v * EXPORT) for v in b]] for a, b in LIMBS],
    }
    (OUT / "parts.json").write_text(json.dumps(meta, indent=2) + "\n")

    write_sheet(parts)
    write_rest_pose(parts, reference)
    print(f"{len(parts)} parts → {OUT}")


def write_sheet(parts: dict[str, Image.Image]) -> None:
    cell, gap, cols = 220, 12, 7
    rows = -(-len(parts) // cols)
    sheet = Image.new("RGBA", (cols * (cell + gap) + gap, rows * (cell + gap) + gap), (138, 170, 187, 255))
    for i, im in enumerate(parts.values()):
        thumb = im.copy()
        thumb.thumbnail((cell, cell), Image.LANCZOS)
        x = gap + (i % cols) * (cell + gap) + (cell - thumb.width) // 2
        y = gap + (i // cols) * (cell + gap) + (cell - thumb.height) // 2
        sheet.alpha_composite(thumb, (x, y))
    sheet.convert("RGB").save(OUT / "sheet.png", optimize=True)


def write_rest_pose(parts: dict[str, Image.Image], reference: Image.Image) -> None:
    bg = (138, 170, 187, 255)
    w, h = reference.size
    pose = Image.new("RGBA", (w, h), bg)
    draw = ImageDraw.Draw(pose)
    for a, b in LIMBS:
        draw.line([a, b], fill=(22, 14, 18, 255), width=30)
        draw.line([a, b], fill=(40, 36, 34, 255), width=20)
    for name, cx, cy, flip in REST:
        im = resized(parts[name], 1 / EXPORT, 1 / EXPORT)
        if flip:
            im = im.transpose(Image.FLIP_LEFT_RIGHT)
        pose.alpha_composite(im, (round(cx - im.width / 2), round(cy - im.height / 2)))
    out = Image.new("RGBA", (w * 2 + 20, h), (217, 204, 176, 255))
    out.paste(Image.alpha_composite(Image.new("RGBA", (w, h), bg), reference), (0, 0))
    out.paste(pose, (w + 20, 0))
    out.convert("RGB").save(OUT / "rest-pose.png", optimize=True)


if __name__ == "__main__":
    main()
