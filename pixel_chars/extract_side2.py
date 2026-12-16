"""side2 (side_chibi_64) 角色精灵抽取与归一化脚本。

针对 NB3 生成的 16:9 1x4 卡（walk / idle）与 1:1 定妆图（ref1）：
  1. 拟合原始图的虚拟像素间距与相位（NB3 出图不一定是整数格）；
  2. 按块中心采样得到干净的原生像素网格；
  3. 洋红底抠图（容差 + 边界泛洪 + 边缘去溢色）；
  4. 四帧切分、去孤立杂点、按「脚底对齐地面线 + 头部水平居中」放进统一格子；
  5. 把三张图的身高统一缩放到同一像素身高（默认 56），保证 ref1 与动画条站在一起一样高。

用法:
  uv run --with pillow --with numpy python pixel_chars/extract_side2.py [owner_orange owner_cream owner_apron]
"""
from __future__ import annotations

import json
import os
import sys
from collections import deque

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHARS_ROOT = os.path.join(ROOT, "pixel_chars")

TARGET_H = 56       # 统一后的角色身高（逻辑像素 / 块）
CELL_W = 48         # 输出格子宽
CELL_H = 64         # 输出格子高
FOOT_Y = 60         # 脚底所在行（从 0 起）


# ---------------------------------------------------------------- 基础工具

def load_rgb(path: str) -> np.ndarray:
    return np.array(Image.open(path).convert("RGB")).astype(np.float32)


def magenta_mask(a: np.ndarray) -> np.ndarray:
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    return (r > 140) & (b > 140) & (g < np.minimum(r, b) - 32) & (np.abs(r - b) < 85)


def fit_grid(arr: np.ndarray, p_lo: float = 12.6, p_hi: float = 16.4):
    """搜索使「块中心与其四周 0.3p 处」色差最小的间距与相位。"""
    H, W, _ = arr.shape
    best = (1e18, None, None, None)
    for p in np.arange(p_lo, p_hi, 0.02):
        nx = int((W - 2) // p)
        ny = int((H - 2) // p)
        dx = int(round(p * 0.3))
        for fx in range(10):
            ox = fx / 10.0 * p
            xs = np.round(ox + np.arange(nx) * p + p * 0.5).astype(int)
            xs = xs[(xs - dx >= 0) & (xs + dx < W)]
            for fy in range(10):
                oy = fy / 10.0 * p
                ys = np.round(oy + np.arange(ny) * p + p * 0.5).astype(int)
                ys = ys[(ys - dx >= 0) & (ys + dx < H)]
                a = arr[np.ix_(ys, xs)]
                b = arr[np.ix_(ys, xs + dx)]
                c = arr[np.ix_(ys, xs - dx)]
                d = arr[np.ix_(ys + dx, xs)]
                e = arr[np.ix_(ys - dx, xs)]
                diff = float((np.abs(a - b) + np.abs(a - c) + np.abs(a - d) + np.abs(a - e)).mean())
                if diff < best[0]:
                    best = (diff, float(p), float(ox), float(oy))
    return best


def sample_grid(arr: np.ndarray, p: float, ox: float, oy: float):
    """按块中心取 5 点中位数，得到干净的原生虚拟像素网格。"""
    H, W, _ = arr.shape
    nx = int((W - ox - 0.5) // p)
    ny = int((H - oy - 0.5) // p)
    xs0 = ox + (np.arange(nx) + 0.5) * p
    ys0 = oy + (np.arange(ny) + 0.5) * p
    offs = (-0.18, 0.0, 0.18)
    samples = []
    for fy in offs:
        ys = np.clip(np.round(ys0 + fy * p).astype(int), 0, H - 1)
        for fx in offs:
            xs = np.clip(np.round(xs0 + fx * p).astype(int), 0, W - 1)
            samples.append(arr[np.ix_(ys, xs)])
    grid = np.median(np.stack(samples, axis=0), axis=0)
    return grid.astype(np.uint8)


def chroma_key(grid: np.ndarray) -> np.ndarray:
    """洋红底抠图 → RGBA（四边泛洪 + 封闭孔洞清理 + 边缘泛洋红去溢色）。"""
    gh, gw, _ = grid.shape
    a = grid.astype(np.float32)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    strong = magenta_mask(a)
    # 边缘一圈颜色偏洋红的也算背景
    soft = (r > 120) & (b > 120) & (g < np.minimum(r, b) - 22) & (np.abs(r - b) < 95)
    bg = np.zeros((gh, gw), dtype=bool)
    q: deque[tuple[int, int]] = deque()
    for x in range(gw):
        for y in (0, gh - 1):
            if (strong[y, x] or soft[y, x]) and not bg[y, x]:
                bg[y, x] = True
                q.append((y, x))
    for y in range(gh):
        for x in (0, gw - 1):
            if (strong[y, x] or soft[y, x]) and not bg[y, x]:
                bg[y, x] = True
                q.append((y, x))
    while q:
        cy, cx = q.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = cy + dy, cx + dx
            if 0 <= ny < gh and 0 <= nx < gw and not bg[ny, nx] and (strong[ny, nx] or soft[ny, nx]):
                bg[ny, nx] = True
                q.append((ny, nx))
    # 封闭的洋红孔洞（比如手臂和身体之间的空隙）
    hole = strong & ~bg
    bg |= hole
    # 与透明区相邻的洋红残留
    dil = np.roll(bg, 1, 0) | np.roll(bg, -1, 0) | np.roll(bg, 1, 1) | np.roll(bg, -1, 1)
    fringe = (~bg) & dil & (r > 105) & (b > 105) & (g < np.minimum(r, b) - 24) & (np.abs(r - b) < 80)
    bg |= fringe

    out = np.zeros((gh, gw, 4), dtype=np.uint8)
    out[..., :3] = grid
    out[..., 3] = np.where(bg, 0, 255)
    # 边缘半洋红溢色 → 压暗成描边色，避免粉边
    dil2 = np.roll(bg, 1, 0) | np.roll(bg, -1, 0) | np.roll(bg, 1, 1) | np.roll(bg, -1, 1)
    spill = (~bg) & dil2 & (r > g + 28) & (b > g + 28) & (r < 215)
    out[..., 0][spill] = 44
    out[..., 1][spill] = 33
    out[..., 2][spill] = 28
    return out


def keep_main_components(rgba: np.ndarray, min_ratio: float = 0.08) -> np.ndarray:
    """只保留最大的连通块（以及尺寸达到它 8% 以上的块），去掉游离杂点。"""
    gh, gw = rgba.shape[:2]
    fg = rgba[..., 3] > 0
    seen = np.zeros((gh, gw), dtype=bool)
    comps: list[list[tuple[int, int]]] = []
    for y in range(gh):
        for x in range(gw):
            if fg[y, x] and not seen[y, x]:
                comp = []
                q = deque([(y, x)])
                seen[y, x] = True
                while q:
                    cy, cx = q.popleft()
                    comp.append((cy, cx))
                    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        ny, nx = cy + dy, cx + dx
                        if 0 <= ny < gh and 0 <= nx < gw and fg[ny, nx] and not seen[ny, nx]:
                            seen[ny, nx] = True
                            q.append((ny, nx))
                comps.append(comp)
    if not comps:
        return rgba
    biggest = max(len(c) for c in comps)
    keep = np.zeros((gh, gw), dtype=bool)
    for c in comps:
        if len(c) >= max(4, biggest * min_ratio):
            for y, x in c:
                keep[y, x] = True
    out = rgba.copy()
    out[~keep] = 0
    return out


def slice_frames(rgba: np.ndarray, n: int):
    """按等宽槽位切出 n 帧，返回每帧裁剪后的 RGBA 与统计。"""
    gh, gw = rgba.shape[:2]
    slot = gw // n
    frames = []
    for i in range(n):
        sub = rgba[:, i * slot:(i + 1) * slot].copy()
        # 右下角水印区域直接抹掉
        if i == n - 1 and n > 1:
            sub[gh - 14:, int(slot * 0.72):] = 0
        sub = keep_main_components(sub)
        ys, xs = np.where(sub[..., 3] > 0)
        if len(ys) == 0:
            frames.append(None)
            continue
        crop = sub[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
        frames.append(crop)
    return frames


def scale_nearest(crop: np.ndarray, s: float) -> np.ndarray:
    """像素画等比缩放（最近邻，按目标像素中心取样）。"""
    h, w = crop.shape[:2]
    nw, nh = max(1, int(round(w * s))), max(1, int(round(h * s)))
    ys = np.clip(((np.arange(nh) + 0.5) / s).astype(int), 0, h - 1)
    xs = np.clip(((np.arange(nw) + 0.5) / s).astype(int), 0, w - 1)
    return crop[np.ix_(ys, xs)]


def place_in_cell(crop: np.ndarray, dx_center: bool = True) -> np.ndarray:
    """放进统一格子：脚底对齐 FOOT_Y，头部水平居中到 CELL_W/2。"""
    h, w = crop.shape[:2]
    cell = np.zeros((CELL_H, CELL_W, 4), dtype=np.uint8)
    if dx_center:
        band = max(2, int(h * 0.35))
        _, hxs = np.where(crop[:band, :, 3] > 0)
        head_cx = float(hxs.mean()) if len(hxs) else w / 2.0
        tx = int(round(CELL_W / 2.0 - head_cx))
    else:
        tx = int(round((CELL_W - w) / 2.0))
    ty = FOOT_Y - (h - 1)
    for y in range(h):
        yy = ty + y
        if not (0 <= yy < CELL_H):
            continue
        for x in range(w):
            xx = tx + x
            if 0 <= xx < CELL_W and crop[y, x, 3] > 0:
                cell[yy, xx] = crop[y, x]
    return cell


def extract_strip(raw_path: str, n_frames: int, scale: float | None, target_h: float = TARGET_H):
    arr = load_rgb(raw_path)
    mad, p, ox, oy = fit_grid(arr)
    grid = sample_grid(arr, p, ox, oy)
    rgba = chroma_key(grid)
    frames = slice_frames(rgba, n_frames)
    heights = [f.shape[0] for f in frames if f is not None]
    med_h = float(np.median(heights))
    s = scale if scale is not None else target_h / med_h
    cells = []
    for f in frames:
        if f is None:
            cells.append(np.zeros((CELL_H, CELL_W, 4), dtype=np.uint8))
            continue
        cells.append(place_in_cell(scale_nearest(f, s)))
    strip = np.concatenate(cells, axis=1)
    meta = {
        "raw": os.path.basename(raw_path),
        "fit_mad": round(mad, 2),
        "pitch": round(p, 3),
        "phase": [round(ox, 2), round(oy, 2)],
        "frame_h": heights,
        "scale": round(s, 4),
    }
    return strip, meta, [c.shape for c in cells]


# ---------------------------------------------------------------- 后处理（决策 3b）

OUTLINE = np.array([44, 33, 28], dtype=np.uint8)   # #2c211c 与宠物一致的暖深棕描边
HIGHLIGHT = np.array([255, 250, 244], dtype=np.uint8)
PALETTE_K = 26


def outline_pixels(rgba: np.ndarray) -> np.ndarray:
    """紧贴透明区且颜色很深的像素 = 外描边。"""
    al = rgba[..., 3] > 0
    tr = ~al
    dil = np.roll(tr, 1, 0) | np.roll(tr, -1, 0) | np.roll(tr, 1, 1) | np.roll(tr, -1, 1)
    luma = rgba[..., :3].astype(np.float32).mean(axis=-1)
    return al & dil & (luma < 95)


def fix_outline(strips: dict[str, np.ndarray]) -> None:
    for k, a in strips.items():
        m = outline_pixels(a)
        a[m, :3] = OUTLINE


def despill_purple(rgba: np.ndarray) -> None:
    """清理洋红底色残留：偏紫/偏灰（b 明显高于 g）的像素用相邻暖色替换，找不到就透明。"""
    gh, gw = rgba.shape[:2]
    a = rgba.astype(np.int16)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    luma = (r + g + b) / 3.0
    bad = (rgba[..., 3] > 0) & (r - g > 24) & (b - g > 16) & (luma < 215)
    if not bad.any():
        return
    src = rgba.copy()
    ys, xs = np.where(bad)
    for y, x in zip(ys, xs):
        cand = []
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < gh and 0 <= nx < gw and src[ny, nx, 3] > 0 and not bad[ny, nx]:
                cand.append(src[ny, nx, :3])
        if cand:
            rgba[y, x, :3] = np.median(np.array(cand), axis=0).astype(np.uint8)
        else:
            rgba[y, x] = 0


def build_palette(strips: dict[str, np.ndarray], k: int = PALETTE_K) -> np.ndarray:
    """贪心半径聚类：按出现次数从高到低归并颜色，保护高频色与白色高光。"""
    from collections import Counter

    cnt: Counter[tuple[int, int, int]] = Counter()
    for a in strips.values():
        px = a[a[..., 3] > 0][:, :3]
        cnt.update(map(tuple, px.tolist()))
    colors = sorted(cnt.items(), key=lambda kv: -kv[1])

    clusters: list[list] = []   # [centroid(np.array), weight, [members...]]
    for col, n in colors:
        c = np.array(col, dtype=np.float32)
        # 白色高光单独成簇
        if min(col) > 225:
            target = HIGHLIGHT.astype(np.float32)
            dist = float(np.abs(c - target).sum())
            if dist <= 45:
                clusters.append([target, n, [col]])
                continue
        # 找最近的已有簇
        best_i, best_d = -1, 1e9
        for i, (ct, w, mem) in enumerate(clusters):
            d = float(np.linalg.norm(c - ct))
            if d < best_d:
                best_i, best_d = i, d
        # 阈值随簇数动态收紧，让总数落在 k 附近
        radius = 34.0 if len(clusters) < k else 16.0
        if best_i >= 0 and best_d <= radius:
            ct, w, mem = clusters[best_i]
            new_w = w + n
            clusters[best_i][0] = (ct * w + c * n) / new_w
            clusters[best_i][1] = new_w
            mem.append(col)
        else:
            clusters.append([c, n, [col]])

    # 超过 k 个簇时，继续合并最近的簇对
    while len(clusters) > k:
        best = (1e9, 0, 1)
        for i in range(len(clusters)):
            for j in range(i + 1, len(clusters)):
                d = float(np.linalg.norm(clusters[i][0] - clusters[j][0]))
                if d < best[0]:
                    best = (d, i, j)
        _, i, j = best
        ci, wi, mi = clusters[i]
        cj, wj, mj = clusters[j]
        clusters[i] = [(ci * wi + cj * wj) / (wi + wj), wi + wj, mi + mj]
        clusters.pop(j)

    pal = np.array([np.clip(np.round(c[0]), 0, 255) for c in clusters], dtype=np.uint8)
    return pal


def apply_palette(a: np.ndarray, pal: np.ndarray) -> None:
    m = a[..., 3] > 0
    px = a[m][:, :3].astype(np.int16)
    # 分块最近色
    out = np.empty_like(px)
    for i in range(0, len(px), 4096):
        chunk = px[i:i + 4096]
        d = np.abs(chunk[:, None, :] - pal[None, :, :].astype(np.int16)).sum(axis=2)
        out[i:i + 4096] = pal[np.argmin(d, axis=1)]
    a[m, :3] = out.astype(np.uint8)
    # 描边像素锁定为 #2c211c
    om = outline_pixels(a)
    a[om, :3] = OUTLINE


CHARS_CFG = {
    "owner_orange": {"desc": "暖橘卫衣 + 深棕短发（三套外观之一）", "playback_ms": {"walk": 180, "idle": 260}},
    "owner_cream": {"desc": "米白开衫 + 深栗低马尾（三套外观之二）", "playback_ms": {"walk": 180, "idle": 260}},
    "owner_apron": {"desc": "灰蓝衬衫 + 米色围裙 + 丸子头（三套外观之三）", "playback_ms": {"walk": 180, "idle": 260}},
}


def main(names: list[str]):
    for name in names or list(CHARS_CFG):
        char_dir = os.path.join(CHARS_ROOT, name)
        out_dir = os.path.join(char_dir, "strips")
        out_preview = os.path.join(char_dir, "out")
        os.makedirs(out_dir, exist_ok=True)
        os.makedirs(out_preview, exist_ok=True)

        metas = {}
        strips = {}
        for part, raw_name, n in (
            ("walk", f"{name}_walk_raw.png", 4),
            ("idle", f"{name}_idle_raw.png", 4),
        ):
            strip, meta, _ = extract_strip(os.path.join(char_dir, "raw", raw_name), n, None)
            strips[part] = strip
            metas[part] = meta

        # ref1：复用抽好的 64 网格定妆图，裁掉透明边后缩放到同一身高
        ref1 = np.array(Image.open(os.path.join(out_dir, f"{name}_ref1_64.png")).convert("RGBA"))
        ys, xs = np.where(ref1[..., 3] > 0)
        crop = ref1[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
        s_ref = TARGET_H / crop.shape[0]
        ref_cell = place_in_cell(scale_nearest(crop, s_ref), dx_center=False)
        strips["stand"] = ref_cell
        metas["stand"] = {"raw": f"{name}_ref1.png", "frame_h": [crop.shape[0]], "scale": round(s_ref, 4)}

        # 后处理统一：去洋红残留 → 描边 → #2c211c，三张图共用一套量化调色板
        for a in strips.values():
            despill_purple(a)
        fix_outline(strips)
        pal = build_palette(strips)
        for a in strips.values():
            apply_palette(a, pal)
        for part, a in strips.items():
            if part == "stand":
                Image.fromarray(a, "RGBA").save(os.path.join(out_dir, f"{name}_stand_R.png"))
            else:
                Image.fromarray(a, "RGBA").save(os.path.join(out_dir, f"{name}_{part}_R_1x4.png"))
        metas["palette"] = ["#%02x%02x%02x" % tuple(int(v) for v in c) for c in pal]

        info = CHARS_CFG.get(name, {})
        meta_out = {
            "character": name,
            "desc": info.get("desc", ""),
            "source": "nb3-pixel-character-craft / side_chibi_64 / side2 视角",
            "generator": "hy-image-3.5（ImageGen 工具），ref1 1:1 1K，walk/idle 1×4 16:9 2K",
            "locked_ref1": f"raw/{name}_ref1.png",
            "grid": {"cell_w": CELL_W, "cell_h": CELL_H, "foot_y": FOOT_Y, "target_height": TARGET_H, "direction": "right（左向由引擎水平镜像）"},
            "frames": {"stand": 1, "idle": 4, "walk": 4},
            "playback_ms": info.get("playback_ms", {"walk": 180, "idle": 260}),
            "palette": "26 色共用调色板，外描边 #2c211c（与宠物精灵一致）",
            "files": {
                "stand": f"strips/{name}_stand_R.png",
                "idle": f"strips/{name}_idle_R_1x4.png",
                "walk": f"strips/{name}_walk_R_1x4.png",
            },
            "extract_script": "pixel_chars/extract_side2.py",
            "extract_meta": {k: metas[k] for k in ("walk", "idle", "stand")},
            "palette_colors": metas["palette"],
        }
        with open(os.path.join(char_dir, "meta.json"), "w", encoding="utf-8") as f:
            json.dump(meta_out, f, ensure_ascii=False, indent=2)

        # 预览：三张图排在一起，x6 放大，深棕底
        z = 6
        total_w = max(strips["walk"].shape[1], strips["idle"].shape[1]) + 8 + CELL_W
        canvas = Image.new("RGBA", (total_w * z, (CELL_H * 3 + 24) * z), (58, 42, 34, 255))
        for row, key in enumerate(("stand", "idle", "walk")):
            im = Image.fromarray(strips[key], "RGBA")
            big = im.resize((im.width * z, im.height * z), Image.NEAREST)
            canvas.alpha_composite(big, (4 * z, (row * (CELL_H + 8) + 6) * z))
        canvas.save(os.path.join(out_preview, f"{name}_sheet_preview.png"))
        print(name, {k: metas[k] for k in ("walk", "idle", "stand")})


if __name__ == "__main__":
    main(sys.argv[1:])
