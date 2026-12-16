// 主人角色精灵：把 pixel_chars 产出的 1×N 像素条加载成 PixelCanvas，供房间引擎 1:1 贴图
import { PixelCanvas } from './pixel';
import type { OwnerLookId } from '../core/types';
import orangeStand from '../assets/owner/orange_stand.png';
import orangeIdle from '../assets/owner/orange_idle.png';
import orangeWalk from '../assets/owner/orange_walk.png';
import creamStand from '../assets/owner/cream_stand.png';
import creamIdle from '../assets/owner/cream_idle.png';
import creamWalk from '../assets/owner/cream_walk.png';
import apronStand from '../assets/owner/apron_stand.png';
import apronIdle from '../assets/owner/apron_idle.png';
import apronWalk from '../assets/owner/apron_walk.png';

export const OWNER_CELL_W = 48;
export const OWNER_CELL_H = 64;
/** 脚底所在行（角色锚点：脚底中心） */
export const OWNER_FOOT_Y = 60;

export interface OwnerSpriteSet {
  stand: PixelCanvas;
  idle: PixelCanvas[];
  walk: PixelCanvas[];
}
export type OwnerSpriteMap = Record<OwnerLookId, OwnerSpriteSet>;

/** 外观选择卡里用的预览图（定妆帧） */
export const OWNER_PREVIEW_URL: Record<OwnerLookId, string> = {
  orange: orangeStand,
  cream: creamStand,
  apron: apronStand,
};

const FILES: Record<OwnerLookId, { stand: string; idle: string; walk: string }> = {
  orange: { stand: orangeStand, idle: orangeIdle, walk: orangeWalk },
  cream: { stand: creamStand, idle: creamIdle, walk: creamWalk },
  apron: { stand: apronStand, idle: apronIdle, walk: apronWalk },
};

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`加载角色精灵失败: ${url}`));
    img.src = url;
  });
}

async function toCanvas(url: string): Promise<PixelCanvas> {
  const img = await loadImage(url);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingEnabled = false;
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, w, h);
  const pc = new PixelCanvas(w, h);
  pc.data.set(d.data);
  return pc;
}

function sliceCells(pc: PixelCanvas, n: number): PixelCanvas[] {
  const out: PixelCanvas[] = [];
  for (let i = 0; i < n; i++) {
    const cell = new PixelCanvas(OWNER_CELL_W, OWNER_CELL_H);
    for (let y = 0; y < OWNER_CELL_H; y++) {
      for (let x = 0; x < OWNER_CELL_W; x++) {
        const sx = i * OWNER_CELL_W + x;
        if (sx >= pc.w) continue;
        const si = (y * pc.w + sx) * 4;
        const di = (y * OWNER_CELL_W + x) * 4;
        cell.data[di] = pc.data[si];
        cell.data[di + 1] = pc.data[si + 1];
        cell.data[di + 2] = pc.data[si + 2];
        cell.data[di + 3] = pc.data[si + 3];
      }
    }
    out.push(cell);
  }
  return out;
}

export async function loadOwnerSprites(): Promise<OwnerSpriteMap> {
  const looks = Object.keys(FILES) as OwnerLookId[];
  const entries = await Promise.all(
    looks.map(async (look) => {
      const [s, i, w] = await Promise.all([toCanvas(FILES[look].stand), toCanvas(FILES[look].idle), toCanvas(FILES[look].walk)]);
      const set: OwnerSpriteSet = { stand: sliceCells(s, 1)[0], idle: sliceCells(i, 4), walk: sliceCells(w, 4) };
      return [look, set] as const;
    }),
  );
  return Object.fromEntries(entries) as OwnerSpriteMap;
}
