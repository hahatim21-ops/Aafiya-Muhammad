"""
Asset preprocessing for the Aafiya & Muhammad invite.

Run once (from the project root, inside the venv that has the requirements):
    python scripts/preprocess.py

Reads   ./assets/*.jpg|png
Writes  ./public/img/*.webp   (plates, cutouts, sway masks, full + 720w)
        ./src/generated/meta.json  (every coordinate the frontend needs, in stage px)
        ./.work/*                  (debug previews + cache)

Steps (see PROMPT.md):
  1. cut out moving elements (car, hanging lanterns, wax seal, invitation card)
  2. inpaint clean plates with LaMa (simple-lama-inpainting)
  3. build a feathered grayscale "sway mask" per scene
  4. export WebP q85 full size + 720 px wide
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
OUT = ROOT / "public" / "img"
GEN = ROOT / "src" / "generated"
WORK = ROOT / ".work"
for d in (OUT, GEN, WORK):
    d.mkdir(parents=True, exist_ok=True)

Q = 85

# --------------------------------------------------------------------------- helpers

def load(name: str) -> np.ndarray:
    return np.array(Image.open(ASSETS / name).convert("RGB"))


def save_webp(arr: np.ndarray, name: str, widths=(None, 720), lossless_alpha=False):
    """Save full size (None) and/or scaled-to-width variants. Returns list of file names."""
    im = Image.fromarray(arr)
    names = []
    for w in widths:
        out = im
        suffix = ""
        if w is not None and im.width > w:
            h = round(im.height * w / im.width)
            out = im.resize((w, h), Image.LANCZOS)
            suffix = f"-{w}"
        elif w is not None:
            continue
        fn = f"{name}{suffix}.webp"
        kw = dict(quality=Q, method=6)
        if out.mode == "RGBA":
            kw["exact"] = True
            kw["alpha_quality"] = 100
        out.save(OUT / fn, "WEBP", **kw)
        names.append(fn)
    return names


_lama = None


def lama(img: np.ndarray, mask: np.ndarray, dilate=10, pad=96, scale=1.0) -> np.ndarray:
    """Inpaint `mask` (uint8 0/255) with LaMa on a padded crop around the mask; composite back."""
    global _lama
    if _lama is None:
        from simple_lama_inpainting import SimpleLama
        _lama = SimpleLama()
    m = mask.copy()
    if dilate:
        k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * dilate + 1, 2 * dilate + 1))
        m = cv2.dilate(m, k)
    ys, xs = np.nonzero(m)
    H, W = m.shape
    x0, x1 = max(0, xs.min() - pad), min(W, xs.max() + pad)
    y0, y1 = max(0, ys.min() - pad), min(H, ys.max() + pad)
    crop = img[y0:y1, x0:x1]
    mcrop = m[y0:y1, x0:x1]
    if scale != 1.0:
        cw, ch = round(crop.shape[1] * scale), round(crop.shape[0] * scale)
        c_s = cv2.resize(crop, (cw, ch), interpolation=cv2.INTER_AREA)
        m_s = cv2.resize(mcrop, (cw, ch), interpolation=cv2.INTER_NEAREST)
    else:
        c_s, m_s = crop, mcrop
    res = np.array(_lama(Image.fromarray(c_s), Image.fromarray(m_s).convert("L")))[: c_s.shape[0], : c_s.shape[1]]
    if scale != 1.0:
        res = cv2.resize(res, (crop.shape[1], crop.shape[0]), interpolation=cv2.INTER_CUBIC)
    # soft composite (only inside the dilated mask, feathered 3px)
    a = cv2.GaussianBlur(mcrop.astype(np.float32) / 255.0, (0, 0), 2.0)[..., None]
    a = np.clip(a * 1.6, 0, 1)
    out = img.copy()
    out[y0:y1, x0:x1] = (res * a + crop * (1 - a)).astype(np.uint8)
    return out


_rembg = {}


def rembg_alpha(crop: np.ndarray, model="isnet-general-use") -> np.ndarray:
    from rembg import new_session, remove
    if model not in _rembg:
        _rembg[model] = new_session(model)
    out = remove(Image.fromarray(crop), session=_rembg[model], post_process_mask=True)
    return np.array(out)[..., 3]


def grabcut_alpha(img: np.ndarray, rect, fg=(), bg=(), iters=8) -> np.ndarray:
    """rect/fg/bg in image coords (x0,y0,x1,y1). Returns uint8 0/255 mask (full image size)."""
    mask = np.zeros(img.shape[:2], np.uint8)  # GC_BGD
    x0, y0, x1, y1 = rect
    mask[y0:y1, x0:x1] = cv2.GC_PR_FGD
    for (a, b, c, d) in bg:
        mask[b:d, a:c] = cv2.GC_BGD
    for (a, b, c, d) in fg:
        mask[b:d, a:c] = cv2.GC_FGD
    bgm = np.zeros((1, 65), np.float64)
    fgm = np.zeros((1, 65), np.float64)
    cv2.grabCut(cv2.cvtColor(img, cv2.COLOR_RGB2BGR), mask, None, bgm, fgm, iters, cv2.GC_INIT_WITH_MASK)
    return np.where((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)


def clean_mask(m: np.ndarray, thresh=128, close=3, open_=1, keep_largest=True, fill=True) -> np.ndarray:
    b = (m >= thresh).astype(np.uint8) * 255
    if open_:
        b = cv2.morphologyEx(b, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * open_ + 1,) * 2))
    if close:
        b = cv2.morphologyEx(b, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * close + 1,) * 2))
    if keep_largest:
        n, lab, st, _ = cv2.connectedComponentsWithStats(b)
        if n > 1:
            big = 1 + np.argmax(st[1:, cv2.CC_STAT_AREA])
            # keep components that are at least 4% of the largest (chains, drops)
            keep = [i for i in range(1, n) if st[i, cv2.CC_STAT_AREA] >= 0.04 * st[big, cv2.CC_STAT_AREA]]
            b = np.isin(lab, keep).astype(np.uint8) * 255
    if fill:
        inv = cv2.bitwise_not(b)
        n, lab, st, _ = cv2.connectedComponentsWithStats(inv)
        H, W = b.shape
        for i in range(1, n):
            x, y, w, h, a = st[i]
            if x > 0 and y > 0 and x + w < W and y + h < H:
                b[lab == i] = 255
    return b


def feather(m: np.ndarray, px=1.5) -> np.ndarray:
    f = cv2.GaussianBlur(m.astype(np.float32), (0, 0), px)
    # keep the solid core solid, only soften the boundary
    return np.clip(f * 1.15, 0, 255).astype(np.uint8)


def rgba(img: np.ndarray, alpha: np.ndarray, box):
    x0, y0, x1, y1 = box
    out = np.dstack([img[y0:y1, x0:x1], alpha[y0:y1, x0:x1]])
    return out


def bbox(m: np.ndarray, pad=2):
    ys, xs = np.nonzero(m > 8)
    H, W = m.shape
    return (max(0, xs.min() - pad), max(0, ys.min() - pad), min(W, xs.max() + 1 + pad), min(H, ys.max() + 1 + pad))


def preview(arr_rgba: np.ndarray, name: str, bg=(40, 160, 90)):
    a = arr_rgba[..., 3:4].astype(np.float32) / 255
    base = np.zeros_like(arr_rgba[..., :3]); base[:] = bg
    Image.fromarray((arr_rgba[..., :3] * a + base * (1 - a)).astype(np.uint8)).save(WORK / f"pv-{name}.png")


def sway_mask(img: np.ndarray, zones, blacks, sat_min=0.16, out_w=360, blur=14, soft_zones=()) -> np.ndarray:
    """White where floral (pink / green) inside `zones`; black in `blacks`. Heavy feather."""
    hsv = cv2.cvtColor(img, cv2.COLOR_RGB2HSV_FULL).astype(np.float32)
    h, s, v = hsv[..., 0] * 360 / 255, hsv[..., 1] / 255, hsv[..., 2] / 255
    pink = ((h > 300) | (h < 18)) & (s > sat_min) & (v > 0.45)
    green = (h > 40) & (h < 150) & (s > 0.18) & (v > 0.2)
    floral = (pink | green).astype(np.float32)
    zone = np.zeros(img.shape[:2], np.float32)
    for (x0, y0, x1, y1, w) in zones:
        zone[y0:y1, x0:x1] = np.maximum(zone[y0:y1, x0:x1], w)
    m = floral * zone
    for (x0, y0, x1, y1, w) in soft_zones:  # areas that move regardless of colour (drapes)
        m[y0:y1, x0:x1] = np.maximum(m[y0:y1, x0:x1], w)
    # density -> smooth field
    m = cv2.GaussianBlur(m, (0, 0), blur)
    m = np.clip(m * 1.8, 0, 1)
    for (x0, y0, x1, y1) in blacks:
        m[y0:y1, x0:x1] = 0
    m = cv2.GaussianBlur(m, (0, 0), blur * 0.6)
    for (x0, y0, x1, y1) in blacks:  # hard zero again after feather so text never moves
        m[y0:y1, x0:x1] = 0
    H, W = m.shape
    small = cv2.resize(m, (out_w, round(H * out_w / W)), interpolation=cv2.INTER_AREA)
    return (small * 255).astype(np.uint8)


def save_mask(m: np.ndarray, name: str):
    Image.fromarray(m, "L").save(OUT / f"{name}.png", optimize=True)
    return f"{name}.png"


def cached(name, fn):
    p = WORK / f"cache-{name}.png"
    if p.exists() and "--fresh" not in sys.argv:
        im = Image.open(p)
        return np.array(im)
    arr = fn()
    Image.fromarray(arr).save(p)
    return arr


meta: dict = {"scenes": {}}

# =========================================================================== SCENE 1
print("scene 1 …")
s1 = load("01-envelope-road.jpg")
H1, W1 = s1.shape[:2]

# --- postcard quad: measured by hand on 5x zoom crops of each corner/edge (the paper
# edge is soft and the sky/clouds are nearly as bright, so automatic detection is unreliable)
quad = np.array([(14, 429), (941, 230), (1070, 751), (117, 957)], np.float32)  # TL, TR, BR, BL
print("  postcard quad", quad.round(1).tolist())

# --- car cutout (rembg on a tight crop, then cleaned)
CAR_BOX = (330, 1440, 790, 1770)


def _car():
    x0, y0, x1, y1 = CAR_BOX
    a = rembg_alpha(s1[y0:y1, x0:x1])
    full = np.zeros((H1, W1), np.uint8); full[y0:y1, x0:x1] = a
    return full


car_raw = cached("car-alpha", _car)
car_m = clean_mask(car_raw, thresh=110, close=2, open_=1)
# the left ribbon hanging off the bouquet is missed by rembg: add its pink pixels
_h = cv2.cvtColor(s1, cv2.COLOR_RGB2HSV_FULL).astype(np.float32)
_rib = (((_h[..., 0] * 360 / 255 > 320) | (_h[..., 0] * 360 / 255 < 15)) & (_h[..., 1] / 255 > 0.2)).astype(np.uint8) * 255
_z = np.zeros_like(car_m); _z[1560:1665, 340:405] = _rib[1560:1665, 340:405]
car_m = clean_mask(np.maximum(car_m, cv2.dilate(_z, np.ones((3, 3), np.uint8))), thresh=128, close=3, open_=0)
car_a = feather(car_m, 1.2)
car_box = bbox(car_a, 3)
car_rgba = rgba(s1, car_a, car_box)
preview(car_rgba, "car")

# --- scene 1 hanging lanterns: they hang in front of a peach drape of the same hue and
# have see-through glass and crystal drops, so neither rembg nor GrabCut gives a clean matte.
# A dirty matte would leave a ghost when swinging, so they stay painted and only get glow.
LANT1_GLOWS = [(112, 235, 52), (174, 118, 44)]  # cx, cy, r


def lantern_cut(img, rect, name, extra_bg=()):
    x0, y0, x1, y1 = rect

    def _do():
        a = rembg_alpha(img[y0:y1, x0:x1])
        full = np.zeros(img.shape[:2], np.uint8); full[y0:y1, x0:x1] = a
        return full

    raw = cached(name + "-alpha", _do)
    m = clean_mask(raw, thresh=100, close=2, open_=0)
    for (a, b_, c_, d) in extra_bg:
        m[b_:d, a:c_] = 0
    a = feather(m, 1.0)
    return a


# --- clean plate: car + lanterns + postcard removed
plate_mask = np.zeros((H1, W1), np.uint8)
plate_mask = np.maximum(plate_mask, car_m)


def hull_mask(m, dilate=15, drop=0):
    cnts, _ = cv2.findContours((m > 60).astype(np.uint8) * 255, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    out = np.zeros_like(m)
    cv2.fillConvexPoly(out, cv2.convexHull(np.vstack(cnts)), 255)
    out = cv2.dilate(out, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * dilate + 1,) * 2))
    if drop:  # include the cast shadow below the object
        out = np.maximum(out, np.roll(out, drop, axis=0))
    return out


def lama_scaled(img, mask, scale):
    """LaMa on the whole image at `scale` (big holes need its training resolution), composited back."""
    global _lama
    if _lama is None:
        from simple_lama_inpainting import SimpleLama
        _lama = SimpleLama()
    H, W = mask.shape
    w, h = int(W * scale) // 8 * 8, int(H * scale) // 8 * 8
    im = cv2.resize(img, (w, h), interpolation=cv2.INTER_AREA)
    mm = cv2.resize(mask, (w, h), interpolation=cv2.INTER_NEAREST)
    r = np.array(_lama(Image.fromarray(im), Image.fromarray(mm)))[:h, :w]
    r = cv2.resize(r, (W, H), interpolation=cv2.INTER_CUBIC)
    a = cv2.GaussianBlur(mask.astype(np.float32) / 255.0, (0, 0), 3.0)[..., None]
    a = np.clip(a * 1.5, 0, 1)
    return (r * a + img * (1 - a)).astype(np.uint8)


def _plate1():
    # car (+ ribbon + road shadow) at full res: LaMa handles a hole this size well
    p = lama_scaled(s1, hull_mask(plate_mask, 15, 45), 1.0)
    pm = np.zeros((H1, W1), np.uint8)
    cv2.fillConvexPoly(pm, quad.astype(np.int32), 255)
    pm = cv2.dilate(pm, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (29, 29)))
    pm = np.maximum(pm, np.roll(pm, 18, axis=0))  # the postcard's drop shadow
    return lama_scaled(p, pm, 0.35)


plate1 = cached("plate1", _plate1)

# postcard shadow sprite (blurred quad, transparent PNG)
pad = 70
qb = (int(quad[:, 0].min()) - pad, int(quad[:, 1].min()) - pad, int(quad[:, 0].max()) + pad, int(quad[:, 1].max()) + pad)
sh = np.zeros((qb[3] - qb[1], qb[2] - qb[0]), np.uint8)
cv2.fillConvexPoly(sh, (quad - [qb[0], qb[1]]).astype(np.int32), 255)
sh = cv2.GaussianBlur(sh.astype(np.float32), (0, 0), 22)
sh_rgba = np.zeros(sh.shape + (4,), np.uint8)
sh_rgba[..., :3] = (70, 30, 45)
sh_rgba[..., 3] = np.clip(sh * 0.55, 0, 255).astype(np.uint8)

meta["scenes"]["s1"] = {
    "W": W1, "H": H1,
    "image": save_webp(s1, "s1-full"),
    "plate": save_webp(plate1, "s1-plate"),
    "postcardQuad": quad.round(1).tolist(),
    "postcardShadow": {"file": save_webp(sh_rgba, "s1-postcard-shadow", widths=(None,))[0], "box": qb},
    "car": {"file": save_webp(car_rgba, "s1-car", widths=(None,))[0], "box": car_box},
    "lanternGlows": LANT1_GLOWS,
}

m1 = sway_mask(
    s1,
    zones=[(0, 0, 700, 270, 1.0), (0, 1180, 330, 1920, 0.9), (600, 1230, 1080, 1700, 0.9), (400, 860, 900, 1000, 0.35), (780, 790, 1080, 960, 0.6)],
    soft_zones=[(0, 0, 150, 470, 0.45)],
    blacks=[(330, 1420, 800, 1780), (320, 1260, 760, 1920), (560, 970, 1080, 1260)],
)
meta["scenes"]["s1"]["sway"] = save_mask(m1, "s1-sway")

# =========================================================================== SCENE 2
print("scene 2 …")
s2_full = load("02-invitation-card.jpg")
W2, H2 = 1449, 2576  # stage size (prompt coordinate space)
s2 = cv2.resize(s2_full, (W2, H2), interpolation=cv2.INTER_AREA)


def _card():
    # grabcut on the 1449 stage image: rect around the stamp-edged card, sure-FG core
    return grabcut_alpha(
        s2, (140, 275, 1305, 2372),
        fg=[(230, 350, 1215, 2300)],
        iters=10,
    )


card_raw = cached("card-alpha", _card)
card_m = clean_mask(card_raw, thresh=128, close=2, open_=2)
card_a = feather(card_m, 1.2)
cbx = bbox(card_a, 2)
print("  card bbox", cbx)

# wax seal (on the right edge of the card next to the stamp)
SEAL_BOX = (1098, 548, 1252, 722)


def _seal():
    x0, y0, x1, y1 = SEAL_BOX
    a = rembg_alpha(s2[y0:y1, x0:x1])
    full = np.zeros((H2, W2), np.uint8); full[y0:y1, x0:x1] = a
    return full


seal_raw = cached("seal-alpha", _seal)
seal_m = clean_mask(seal_raw, thresh=120, close=2, open_=1)
seal_a = feather(seal_m, 1.0)
sbx = bbox(seal_a, 3)
seal_rgba = rgba(s2, seal_a, sbx)
preview(seal_rgba, "seal")

# The seal is tucked under the stamp's corner, so the card keeps its painted seal and the
# cutout sits exactly on top (no ghost at rest). The press animates *down* from a lifted
# scale onto 1.0 and is clipped so it never covers the stamp.
card_img = s2
sh_pad = 60
cb = (max(0, cbx[0] - sh_pad), max(0, cbx[1] - sh_pad), min(W2, cbx[2] + sh_pad), min(H2, cbx[3] + sh_pad))
shadow = cv2.GaussianBlur(np.roll(card_m, 12, axis=0).astype(np.float32), (0, 0), 16) / 255.0
ca = card_a.astype(np.float32) / 255.0
sa = shadow * 0.32 * (1 - ca)
out_a = ca + sa
col = (card_img.astype(np.float32) * ca[..., None] + np.array([96, 50, 60], np.float32) * sa[..., None]) / np.maximum(out_a, 1e-4)[..., None]
card_rgba = np.dstack([np.clip(col, 0, 255).astype(np.uint8), np.clip(out_a * 255, 0, 255).astype(np.uint8)])[cb[1]:cb[3], cb[0]:cb[2]]
preview(card_rgba, "card")
# card alpha only (for the sheen mask)
card_alpha_png = card_m[cb[1]:cb[3], cb[0]:cb[2]]


def _plate2():
    # remove card + its painted shadow. The hole is ~65% of the frame, far beyond LaMa's
    # comfort zone at full res; at 0.14x it paints a believable soft sky / floor. This plate is
    # only glimpsed for a moment while the card flies in, so softness is fine.
    m = cv2.dilate(card_m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (51, 51)))
    m = np.maximum(m, np.roll(m, 20, axis=0))
    out = lama_scaled(s2, m, 0.14)
    return out


plate2 = cached("plate2", _plate2)
m2 = sway_mask(
    s2,
    zones=[(0, 0, 840, 300, 1.0), (0, 280, 175, 2100, 0.9), (1290, 1500, W2, 2300, 0.9), (1290, 900, W2, 1400, 0.5)],
    soft_zones=[(0, 120, 120, 560, 0.4)],
    blacks=[(cb[0] + 20, cb[1] + 20, cb[2] - 20, cb[3] - 20)],
)
meta["scenes"]["s2"] = {
    "W": W2, "H": H2,
    "plate": save_webp(plate2, "s2-plate"),
    "card": {"file": save_webp(card_rgba, "s2-card")[0], "file720": None, "box": cb, "cardBox": cbx},
    "cardMask": save_mask(cv2.resize(card_alpha_png, (card_alpha_png.shape[1] // 2, card_alpha_png.shape[0] // 2)), "s2-card-mask"),
    "seal": {"file": save_webp(seal_rgba, "s2-seal", widths=(None,))[0], "box": sbx, "stampCorner": (1193, 663)},
    "sway": save_mask(m2, "s2-sway"),
}
c720 = [f for f in os.listdir(OUT) if f.startswith("s2-card-720")]
meta["scenes"]["s2"]["card"]["file720"] = c720[0] if c720 else None

# =========================================================================== SCENE 3
print("scene 3 …")
s3 = load("03-tree-garden.png")
H3, W3 = s3.shape[:2]
band = s3[740:1000].astype(int)
mx = band.max(2); mn = band.min(2)
bright = ((mx > 225) & (mx - mn < 40)).astype(np.uint8)
n, lab, st, _ = cv2.connectedComponentsWithStats(bright)
frames = []
for i in range(1, n):
    x, y, w, h, a = st[i]
    if a > 120 and 0.55 < w / h < 1.0 and 18 <= w <= 30 and 24 <= h <= 34:
        # outer frame = inner photo area + gold border
        frames.append([int(x - 3), int(y + 740 - 3), int(w + 6), int(h + 6)])
frames.sort(key=lambda f: f[0])
print("  frames", len(frames), frames)

up = None
upscaled = ROOT / ".work" / "s3-x2.png"
if upscaled.exists():
    up = np.array(Image.open(upscaled).convert("RGB"))
s3_export = up if up is not None else s3

m3 = sway_mask(
    s3,
    zones=[(0, 0, 640, 250, 1.0), (0, 270, W3, 770, 0.85), (0, 990, W3, H3, 0.8)],
    soft_zones=[(0, 60, 230, 420, 0.4)],
    blacks=[(f[0] - 6, f[1] - 6, f[0] + f[2] + 6, f[1] + f[3] + 6) for f in frames]
    + [(470, 1400, 840, H3)],
)
meta["scenes"]["s3"] = {
    "W": W3, "H": H3,
    "image": save_webp(s3_export, "s3-full", widths=(None, 720)),
    "frames": frames,
    "sway": save_mask(m3, "s3-sway"),
}

# =========================================================================== SCENE 4
print("scene 4 …")
s4 = load("04-date-venue.jpg")
H4, W4 = s4.shape[:2]
LANT4 = [
    ("s4-lantern-a", (48, 140, 172, 525), (108, 150)),
    ("s4-lantern-b", (150, 128, 252, 410), (201, 136)),
]
# rembg gets the lantern bodies; the chains are added from a strict gold threshold in a thin
# column so the whole lantern (chain included) swings from where the chain meets the flowers.
_h4 = cv2.cvtColor(s4, cv2.COLOR_RGB2HSV_FULL).astype(np.float32)
_hh, _ss, _vv = _h4[..., 0] * 360 / 255, _h4[..., 1] / 255, _h4[..., 2] / 255
_gold4 = ((_hh > 14) & (_hh < 48) & (_ss > 0.5) & (_vv > 0.3) & (_vv < 0.9)).astype(np.uint8) * 255
CHAIN4 = {"s4-lantern-a": (101, 119, 158, 300, (330, 432)), "s4-lantern-b": (193, 210, 140, 212, None)}
LANT4 = [
    ("s4-lantern-a", (48, 140, 172, 525), (110, 160)),
    ("s4-lantern-b", (150, 128, 252, 410), (201, 142)),
]
lan4 = {}
for name, rect_, piv in LANT4:
    x0_, y0_, x1_, y1_ = rect_

    def _do(x0_=x0_, y0_=y0_, x1_=x1_, y1_=y1_):
        a = rembg_alpha(s4[y0_:y1_, x0_:x1_])
        full = np.zeros(s4.shape[:2], np.uint8); full[y0_:y1_, x0_:x1_] = a
        return full

    a = ((cached(name + "-alpha", _do) > 100) * 255).astype(np.uint8)
    cx0, cx1, cy0, cy1, body = CHAIN4[name]
    a[:cy0] = 0
    a[cy0:cy1] = 0
    a[cy0:cy1, cx0:cx1] = _gold4[cy0:cy1, cx0:cx1]
    if body:  # fill rembg's notch in the glass body (convex box)
        b0, b1 = body
        sl = np.zeros_like(a); sl[b0:b1] = a[b0:b1]
        cn, _ = cv2.findContours(sl, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        cv2.fillConvexPoly(a, cv2.convexHull(np.vstack(cn)), 255)
    a = cv2.morphologyEx(a, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11)))
    inv = 255 - a
    n_, lab_, st_, _ = cv2.connectedComponentsWithStats(inv)
    for i in range(1, n_):
        if st_[i, 4] < 4000:
            a[lab_ == i] = 255
    n_, lab_, st_, _ = cv2.connectedComponentsWithStats(a)
    a = np.isin(lab_, [i for i in range(1, n_) if st_[i, 4] >= 40]).astype(np.uint8) * 255
    lan4[name] = (feather(a, 1.0), piv)

# plate: generous mask (each lantern's hull + 12px) so no painted pixel can peek out mid-swing
pm4 = np.zeros((H4, W4), np.uint8)
for k in lan4:
    pm4 = np.maximum(pm4, hull_mask(lan4[k][0], 12))
plate4 = cached("plate4", lambda: lama_scaled(s4, pm4, 0.6))

DATE = (215, 730, 840, 985)
TIME = (300, 1050, 760, 1095)
VENUE = (220, 1140, 835, 1225)
m4 = sway_mask(
    s4,
    zones=[(0, 0, 840, 380, 1.0), (0, 380, 270, H4, 0.9), (850, 480, W4, H4, 0.9), (0, 1500, W4, H4, 0.9)],
    soft_zones=[(0, 120, 260, 800, 0.35), (0, 1760, W4, H4, 0.4)],
    blacks=[(190, 500, 880, 1260), (340, 1600, 720, 1690)],
)
meta["scenes"]["s4"] = {
    "W": W4, "H": H4,
    "plate": save_webp(plate4, "s4-plate"),
    "date": DATE, "time": TIME, "venue": VENUE,
    "lanterns": [],
    "sway": save_mask(m4, "s4-sway"),
}
for k, (a, piv) in lan4.items():
    bx = bbox(a, 3)
    cut = rgba(s4, a, bx)
    preview(cut, k)
    meta["scenes"]["s4"]["lanterns"].append({"file": save_webp(cut, k, widths=(None,))[0], "box": bx, "pivot": piv})

# =========================================================================== SCENE 5
print("scene 5 …")
s5 = load("05-family-welcome.jpg")
H5, W5 = s5.shape[:2]
NAMES = (150, 540, 940, 1420)
# text pixels: noticeably darker than the locally-blurred background
x0, y0, x1, y1 = NAMES
reg = s5[y0:y1, x0:x1].astype(np.float32)
lum = reg.mean(2)
bgl = cv2.GaussianBlur(cv2.medianBlur(lum.astype(np.uint8), 21).astype(np.float32), (0, 0), 6)
txt = ((bgl - lum) > 14).astype(np.uint8) * 255
txt = cv2.dilate(txt, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
tm = np.zeros((H5, W5), np.uint8); tm[y0:y1, x0:x1] = txt
plate5 = cached("plate5", lambda: lama(s5, tm, dilate=6, pad=80))
names_crop = s5[y0:y1, x0:x1]
m5 = sway_mask(
    s5,
    zones=[(0, 0, W5, 480, 1.0), (0, 380, 160, H5, 0.9), (930, 380, W5, H5, 0.9), (0, 1420, W5, H5, 0.9)],
    soft_zones=[(0, 120, W5, 470, 0.5)],
    blacks=[(140, 530, 950, 1430), (360, 1600, 740, 1690)],
)
LANT5 = [(25, 1470, 150, 1720), (875, 1600, 1002, 1835), (1005, 1630, 1080, 1835)]
meta["scenes"]["s5"] = {
    "W": W5, "H": H5,
    "plate": save_webp(plate5, "s5-plate"),
    "names": {"file": save_webp(names_crop, "s5-names", widths=(None,))[0], "box": NAMES},
    "lanternGlows": LANT5,
    "sway": save_mask(m5, "s5-sway"),
}

# =========================================================================== SCENE 6
print("scene 6 …")
s6 = load("06-regards.jpg")
H6, W6 = s6.shape[:2]
_h6 = cv2.cvtColor(s6, cv2.COLOR_RGB2HSV_FULL).astype(np.float32)
_hh6, _ss6, _vv6 = _h6[..., 0] * 360 / 255, _h6[..., 1] / 255, _h6[..., 2] / 255
_gold6 = ((_hh6 > 14) & (_hh6 < 48) & (_ss6 > 0.45) & (_vv6 > 0.3) & (_vv6 < 0.92)).astype(np.uint8) * 255
# name, rembg crop, pivot (where the chain meets the flowers), chain column (x0, x1, y0, y1)
LANT6 = [
    ("s6-lantern-a", (30, 40, 185, 490), (108, 72), (100, 120, 64, 206)),
    ("s6-lantern-b", (140, 55, 255, 335), (197, 80), (189, 206, 72, 116)),
]
lan6 = {}
for name, (x0_, y0_, x1_, y1_), piv, (cx0, cx1, cy0, cy1) in LANT6:
    def _do6(x0_=x0_, y0_=y0_, x1_=x1_, y1_=y1_):
        a = rembg_alpha(s6[y0_:y1_, x0_:x1_])
        full = np.zeros(s6.shape[:2], np.uint8); full[y0_:y1_, x0_:x1_] = a
        return full
    soft = cached(name + "-alpha", _do6).copy()
    soft[:cy0] = 0
    # chain: only a thin column, from rembg + a strict gold threshold
    col = np.zeros_like(soft); col[cy0:cy1, cx0:cx1] = 1
    soft[cy0:cy1] = soft[cy0:cy1] * col[cy0:cy1]
    soft[cy0:cy1, cx0:cx1] = np.maximum(soft[cy0:cy1, cx0:cx1], _gold6[cy0:cy1, cx0:cx1])
    # body: the glass is see-through in rembg's matte; fill everything the gold frame encloses
    hard = ((soft > 70) * 255).astype(np.uint8)
    hard = cv2.morphologyEx(hard, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
    inv = 255 - hard
    n_, lab_, st_, _ = cv2.connectedComponentsWithStats(inv)
    for i in range(1, n_):
        if st_[i, 4] < 6000:
            hard[lab_ == i] = 255
    n_, lab_, st_, _ = cv2.connectedComponentsWithStats(hard)
    hard = np.isin(lab_, [i for i in range(1, n_) if st_[i, 4] >= 40]).astype(np.uint8) * 255
    lan6[name] = (np.maximum(feather(hard, 1.0), (soft > 20) * soft), piv)

pm6 = np.zeros((H6, W6), np.uint8)
for k in lan6:
    pm6 = np.maximum(pm6, hull_mask(lan6[k][0], 12))
# "Regards, PATKA'S & GANI'S": removed from the plate, revealed as an overlay
REGARDS = (130, 715, 955, 1040)
x0, y0, x1, y1 = REGARDS
reg6 = s6[y0:y1, x0:x1].astype(np.float32)
lum6 = reg6.mean(2)
bgl6 = cv2.GaussianBlur(cv2.medianBlur(lum6.astype(np.uint8), 31).astype(np.float32), (0, 0), 8)
txt6 = ((bgl6 - lum6) > 12).astype(np.uint8) * 255
txt6 = cv2.dilate(txt6, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
tm6 = np.zeros((H6, W6), np.uint8); tm6[y0:y1, x0:x1] = txt6
plate6 = cached("plate6", lambda: lama(lama_scaled(s6, pm6, 0.6), tm6, dilate=6, pad=80))
regards_crop = s6[y0:y1, x0:x1]
m6 = sway_mask(
    s6,
    zones=[(0, 0, 780, 340, 1.0), (0, 500, 150, 760, 0.9), (0, 1420, 280, H6, 0.9), (660, 1150, W6, H6, 0.9)],
    soft_zones=[(0, 150, 260, 720, 0.35), (0, 1760, W6, H6, 0.4)],
    blacks=[(120, 705, 965, 1050), (200, 1575, 590, 1645)],
)
meta["scenes"]["s6"] = {
    "W": W6, "H": H6,
    "plate": save_webp(plate6, "s6-plate"),
    "regards": {"file": save_webp(regards_crop, "s6-regards", widths=(None,))[0], "box": REGARDS},
    "lanterns": [],
    "sway": save_mask(m6, "s6-sway"),
}
for k, (a, piv) in lan6.items():
    bx = bbox(a, 3)
    cut = rgba(s6, a, bx)
    preview(cut, k)
    meta["scenes"]["s6"]["lanterns"].append({"file": save_webp(cut, k, widths=(None,))[0], "box": bx, "pivot": piv})

# =========================================================================== A&M logo (intro)
# white-on-black calligraphy -> alpha from luminance, tinted with the invite's rose pink
print("logo …")
lg = np.array(Image.open(ASSETS / "am-logo.jpg").convert("L")).astype(np.float32)
la = np.clip((lg - 75) / (195 - 75), 0, 1)
la[cv2.GaussianBlur(la, (0, 0), 3) < 0.02] = 0  # paper-texture specks
M_ = 40; la[:M_] = 0; la[-M_:] = 0; la[:, :M_] = 0; la[:, -M_:] = 0  # the scan has a light border
ys, xs = np.nonzero(la > 0.05)
pad = 12
lx0, ly0, lx1, ly1 = xs.min() - pad, ys.min() - pad, xs.max() + pad, ys.max() + pad
la = la[ly0:ly1, lx0:lx1]
hL, wL = la.shape
gy, gx = np.mgrid[0:hL, 0:wL].astype(np.float32)
t = np.clip((gx / wL) * 0.5 + (gy / hL) * 0.5, 0, 1)[..., None]
c0, c1 = np.array([214, 150, 152], np.float32), np.array([160, 88, 98], np.float32)  # light rose -> deep rose
col = c0 * (1 - t) + c1 * t
logo = np.dstack([col, la * 255]).round().astype(np.uint8)
lim = Image.fromarray(logo, "RGBA")
s_ = 640 / lim.width
lim = lim.resize((640, round(lim.height * s_)), Image.LANCZOS)
lim.save(OUT / "am-logo.webp", "WEBP", quality=90, method=6, alpha_quality=100)
meta["logo"] = {"file": "am-logo.webp", "W": lim.width, "H": lim.height}

# =========================================================================== OG image + theme colour
og = Image.fromarray(s1).crop((0, 180, 1080, 1180 - 433)).resize((1200, 630), Image.LANCZOS) if False else None
ogi = Image.fromarray(s1).crop((0, 200, 1080, 767)).resize((1200, 630), Image.LANCZOS)
ogi.save(ROOT / "public" / "og.jpg", "JPEG", quality=86)
sky = s1[40:140, 850:1060].reshape(-1, 3).mean(0).round().astype(int).tolist()
meta["themeColor"] = "#%02x%02x%02x" % tuple(sky)

(GEN / "meta.json").write_text(json.dumps(meta, indent=1, default=lambda o: o.item() if hasattr(o, "item") else str(o)))
total = sum(f.stat().st_size for f in OUT.iterdir())
print("done; public/img total %.2f MB" % (total / 1e6))
