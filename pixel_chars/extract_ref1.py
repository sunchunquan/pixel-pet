"""把 1:1 定妆图（1024×1024，虚拟像素 16px）抽成 64×64 的 RGBA 精灵。

用法:
  uv run --with pillow --with numpy python pixel_chars/extract_ref1.py owner_cream [owner_apron ...]
"""
from __future__ import annotations

import os
import sys
from collections import Counter

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def extract(name: str) -> None:
    base = os.path.join(ROOT, "pixel_chars", name)
    src = os.path.join(base, "raw", f"{name}_ref1.png")
    im = Image.open(src).convert("RGB")
    a = np.array(im).astype(np.int16)
    h, w, _ = a.shape
    key = np.array(Counter(map(tuple, a[::4, ::4].reshape(-1, 3))).most_common(1)[0][0], dtype=np.int16)
    # 右下角水印区域直接用底色盖掉
    clean = a.copy()
    clean[int(h * 0.82):, int(w * 0.66):] = key
    p = 16
    n = w // p
    out = np.zeros((n, n, 4), dtype=np.uint8)
    for by in range(n):
        for bx in range(n):
            blk = clean[by * p:(by + 1) * p, bx * p:(bx + 1) * p].reshape(-1, 3)
            c = np.median(blk, axis=0)
            if np.abs(c - key).sum() < 80:
                out[by, bx] = (0, 0, 0, 0)
            else:
                out[by, bx] = (int(c[0]), int(c[1]), int(c[2]), 255)
    ys, xs = np.where(out[:, :, 3] > 0)
    os.makedirs(os.path.join(base, "strips"), exist_ok=True)
    os.makedirs(os.path.join(base, "out"), exist_ok=True)
    Image.fromarray(out, "RGBA").save(os.path.join(base, "strips", f"{name}_ref1_64.png"))
    big = Image.fromarray(out, "RGBA").resize((n * 8, n * 8), Image.NEAREST)
    bg = Image.new("RGBA", (n * 8, n * 8), (58, 42, 34, 255))
    bg.alpha_composite(big)
    bg.save(os.path.join(base, "out", "ref1_64_preview.png"))
    print(name, "key", key.tolist(), "bbox", xs.min(), xs.max(), ys.min(), ys.max(), "size", xs.max() - xs.min() + 1, "x", ys.max() - ys.min() + 1)


if __name__ == "__main__":
    for nm in sys.argv[1:]:
        extract(nm)
