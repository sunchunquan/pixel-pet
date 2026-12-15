import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { BREEDS } from '../src/core/data';
import { PixelCanvas, C } from '../src/art/pixel';
import { renderPetPose, SPRITE_W, SPRITE_H } from '../src/art/petSprite';

const outDir = path.resolve(process.cwd(), 'scripts/out');
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

function savePng(pc: PixelCanvas, file: string, zoom = 4, bg = '#efe2cd'): void {
  const w = pc.w * zoom;
  const h = pc.h * zoom;
  const png = new PNG({ width: w, height: h });
  const b = C(bg);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = Math.floor(x / zoom);
      const sy = Math.floor(y / zoom);
      const si = (sy * pc.w + sx) * 4;
      const di = (y * w + x) * 4;
      const a = pc.data[si + 3] / 255;
      const checker = (Math.floor(x / (zoom * 2)) + Math.floor(y / (zoom * 2))) % 2 === 0;
      const back = checker ? [b[0], b[1], b[2]] : [b[0] - 10, b[1] - 10, b[2] - 10];
      png.data[di] = Math.round(pc.data[si] * a + Math.max(0, back[0]) * (1 - a));
      png.data[di + 1] = Math.round(pc.data[si + 1] * a + Math.max(0, back[1]) * (1 - a));
      png.data[di + 2] = Math.round(pc.data[si + 2] * a + Math.max(0, back[2]) * (1 - a));
      png.data[di + 3] = 255;
    }
  }
  fs.writeFileSync(file, PNG.sync.write(png));
}

// 精灵总表：每个品种一行（坐 4 帧、走 4 帧、睡 2 帧、病 1 帧、吃 1 帧）
const cols = 12;
const breeds = Object.values(BREEDS);
const full = new PixelCanvas(SPRITE_W * cols, SPRITE_H * breeds.length);
breeds.forEach((breed, row) => {
  const y = row * SPRITE_H;
  for (let f = 0; f < 4; f++) full.blit(renderPetPose(breed, 'sit', f), f * SPRITE_W, y);
  for (let f = 0; f < 4; f++) full.blit(renderPetPose(breed, 'walk', f), (4 + f) * SPRITE_W, y);
  for (let f = 0; f < 2; f++) full.blit(renderPetPose(breed, 'sleep', f), (8 + f) * SPRITE_W, y);
  full.blit(renderPetPose(breed, 'sit', 0, { sick: true }), 10 * SPRITE_W, y);
  full.blit(renderPetPose(breed, 'sit', 0, { mouthOpen: true }), 11 * SPRITE_W, y);
});
savePng(full, path.join(outDir, 'sprites.png'), 4);
// 另外导出一张放大的样例（猫狗兔各 1 只，方便看细节）
const sel = ['cat_orange', 'cat_tuxedo', 'cat_ragdoll', 'cat_black', 'dog_shiba', 'dog_border', 'dog_golden', 'rabbit_lop', 'rabbit_dutch', 'rabbit_white'];
const sample = new PixelCanvas(SPRITE_W * 6, SPRITE_H * sel.length);
sel.forEach((id, row) => {
  const b = BREEDS[id];
  const y = row * SPRITE_H;
  sample.blit(renderPetPose(b, 'sit', 0), 0, y);
  sample.blit(renderPetPose(b, 'walk', 0), SPRITE_W, y);
  sample.blit(renderPetPose(b, 'sleep', 0), SPRITE_W * 2, y);
  sample.blit(renderPetPose(b, 'sit', 0, { sick: true }), SPRITE_W * 3, y);
  sample.blit(renderPetPose(b, 'walk', 2), SPRITE_W * 4, y);
  sample.blit(renderPetPose(b, 'sit', 2), SPRITE_W * 5, y);
});
savePng(sample, path.join(outDir, 'sprites-zoom.png'), 7, '#e9d8bd');

// ---------- 房间场景预览 ----------
import { renderRoomBase, drawRoomDynamic, drawClockHands, applyTimeOfDay, ROOM_W, ROOM_H } from '../src/art/room';
import { iconCanvas, ICONS } from '../src/art/icons';

function makeScene(hour: number, envClean: number, hasFood: boolean, withPets: boolean): PixelCanvas {
  const pc = renderRoomBase();
  drawClockHands(pc, new Date(2026, 11, 15, hour, 20).getTime());
  drawRoomDynamic(pc, { now: new Date(2026, 11, 15, hour, 20).getTime(), envClean, hasFood, frame: 1 });
  if (withPets) {
    // 阴影 + 宠物
    const put = (breedId: string, pose: 'sit' | 'walk' | 'sleep', frame: number, feetX: number, feetY: number, flip = false) => {
      pc.ellipse(feetX, feetY - 1, 9, 2.4, [60, 40, 30, 46]);
      let spr = renderPetPose(BREEDS[breedId], pose, frame);
      if (flip) spr = spr.flipX();
      pc.blit(spr, feetX - 18, feetY - 30);
    };
    put('cat_orange', 'sit', 0, 56, 218);
    put('dog_shiba', 'walk', 1, 104, 200);
    put('dog_golden', 'sit', 0, 92, 226, true);
    put('rabbit_lop', 'sleep', 0, 140, 183);
    put('cat_tuxedo', 'sleep', 0, 70, 203);
    put('cat_ragdoll', 'walk', 2, 150, 222);
    put('rabbit_dutch', 'sit', 0, 30, 200);
    put('dog_border', 'sit', 0, 160, 238, true);
  }
  return applyTimeOfDay(pc, new Date(2026, 11, 15, hour, 20).getTime());
}
savePng(makeScene(11, 85, true, true), path.join(outDir, 'room-day.png'), 4, '#2b1d16');
savePng(makeScene(22, 20, false, true), path.join(outDir, 'room-night.png'), 4, '#2b1d16');

// 图标
const iconNames = Object.keys(ICONS);
const isheet = new PixelCanvas(14 * 11, 14 * Math.ceil(iconNames.length / 11));
iconNames.forEach((name, i) => {
  const ic = iconCanvas(name);
  isheet.rect((i % 11) * 14, Math.floor(i / 11) * 14, 12, 12, '#e9d8bd');
  isheet.blit(ic, (i % 11) * 14, Math.floor(i / 11) * 14);
});
savePng(isheet, path.join(outDir, 'icons.png'), 6, '#f7efe0');
console.log('icons:', iconNames.join(','));

