import { BREEDS } from '../core/data';
import type { BreedDef, EarStyle, Palette, SpeciesId, TailStyle } from '../core/types';
import { C, PixelCanvas, darken, mix } from './pixel';

export const SPRITE_W = 36;
export const SPRITE_H = 32;
export const GROUND_Y = 30;
export const CX = 18;

export type Pose = 'sit' | 'walk' | 'sleep';

const OUTLINE = '#2c211c';
const DARK = '#2a211c';
const EYE_DARK = '#2a211c';
const WHITE = '#ffffff';

function luma(hex: string): number {
  const c = C(hex);
  return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
}

export function breedOf(breedId: string): BreedDef {
  return BREEDS[breedId] ?? Object.values(BREEDS)[0];
}

// ============================================================
// 坐姿（正面 Q 版）
// ============================================================

function drawTailSit(pc: PixelCanvas, tail: TailStyle, pal: Palette, sway: number): void {
  const main = pal.main;
  const shade = pal.shade;
  if (tail === 'long') {
    const tip = pal.pattern === 'colorpoint' ? pal.point : shade;
    pc.curve(
      [
        [24.6, 27.4],
        [28.4 + sway * 0.6, 26.2],
        [30.8 + sway, 23.0],
        [30.4 + sway, 19.2],
        [29.4 + sway * 1.2, 16.8],
      ],
      2.7,
      main,
      0.12,
    );
    pc.circle(29.4 + sway * 1.2, 16.8, 1.5, tip);
  } else if (tail === 'curl') {
    pc.circle(28.6, 23.6, 3.9, shade);
    pc.circle(28.5, 23.4, 3.1, main);
    pc.circle(28.2, 23.2, 1.7, pal.light);
    pc.set(28.2, 23.2, shade);
  } else if (tail === 'wag') {
    pc.curve(
      [
        [24.2, 27.2],
        [28.4 + sway * 0.8, 23.8],
        [30.8 + sway * 1.2, 20.2],
      ],
      2.5,
      main,
      0.1,
    );
    pc.circle(30.8 + sway * 1.2, 20.0, 1.5, pal.light);
  } else if (tail === 'stub') {
    pc.ellipse(26.4, 27.2, 2.1, 1.8, main);
    pc.ellipse(26.4, 28.0, 1.8, 0.9, shade);
  } else if (tail === 'puff') {
    pc.circle(26.8, 27.0, 2.8, pal.pattern === 'dutch' ? pal.light : pal.light);
    pc.circle(27.3, 28.2, 1.5, mix(C(pal.light), C(shade), 0.25));
  }
}

function drawEarsSitBack(pc: PixelCanvas, ears: EarStyle, pal: Palette, isDog: boolean, frame: number): void {
  const twitch = frame === 2 ? 0 : 0; // 保留：耳朵抖动的钩子
  if (ears === 'pointed') {
    const tipY = isDog ? 2.6 : 4.2;
    // 左
    pc.triangle([9.6, 11.4], [12.2, tipY + twitch], [15.8, 9.2], pal.main);
    pc.triangle([11.3, 10.2], [12.5, tipY + 2.6 + twitch], [14.3, 9.4], pal.inner);
    // 右（镜像）
    pc.triangle([26.4, 11.4], [23.8, tipY + twitch], [20.2, 9.2], pal.main);
    pc.triangle([24.7, 10.2], [23.5, tipY + 2.6 + twitch], [21.7, 9.4], pal.inner);
  } else if (ears === 'upright') {
    pc.ellipse(13.9, 5.9, 2.5, 5.4, pal.main);
    pc.ellipse(14.0, 6.3, 1.05, 3.9, pal.inner);
    pc.ellipse(22.1, 5.9, 2.5, 5.4, pal.main);
    pc.ellipse(22.0, 6.3, 1.05, 3.9, pal.inner);
  }
}

function drawEarsSitFront(pc: PixelCanvas, ears: EarStyle, pal: Palette): void {
  if (ears === 'floppy') {
    pc.ellipse(9.6, 14.6, 2.9, 4.7, pal.main);
    pc.ellipse(9.7, 17.6, 2.3, 1.9, pal.shade);
    pc.ellipse(26.4, 14.6, 2.9, 4.7, pal.main);
    pc.ellipse(26.3, 17.6, 2.3, 1.9, pal.shade);
  } else if (ears === 'lop') {
    pc.ellipse(9.5, 16.9, 3.0, 6.3, pal.main);
    pc.ellipse(9.7, 17.8, 1.35, 4.2, pal.inner);
    pc.ellipse(26.5, 16.9, 3.0, 6.3, pal.main);
    pc.ellipse(26.3, 17.8, 1.35, 4.2, pal.inner);
  }
}

function drawFaceSit(pc: PixelCanvas, pal: Palette, species: SpeciesId, eyes: 'open' | 'blink' | 'sick' | 'sleep' | 'happy', mouthOpen = false): void {
  const darkFur = luma(pal.main) < 95;
  const eyeCol = darkFur ? pal.eye : EYE_DARK;
  const eyePos: [number, number][] = [
    [13, 13],
    [21, 13],
  ];
  for (const [ex, ey] of eyePos) {
    if (eyes === 'open' || eyes === 'sick') {
      if (eyes === 'sick') {
        // 没精神：半睁的眼睛
        pc.rect(ex, ey + 1, 2, 2, eyeCol);
        pc.rect(ex, ey + 1, 2, 1, darkFur ? pal.eye : pal.main);
        pc.set(ex, ey + 2, WHITE);
      } else {
        pc.rect(ex, ey, 2, 3, eyeCol);
        if (darkFur) {
          pc.set(ex, ey + 1, '#1a1310');
          pc.set(ex + 1, ey + 2, '#1a1310');
          pc.set(ex, ey, WHITE);
        } else {
          pc.set(ex, ey, WHITE);
        }
      }
    } else if (eyes === 'blink') {
      pc.rect(ex, ey + 2, 2, 1, EYE_DARK);
    } else if (eyes === 'happy') {
      // ^ ^
      pc.set(ex - 0, ey + 2, EYE_DARK);
      pc.set(ex + 1, ey + 1, EYE_DARK);
      pc.set(ex + 2, ey + 2, EYE_DARK);
    }
  }
  // 鼻子
  pc.rect(17, 17, 2, 1, pal.nose);
  if (species === 'dog') pc.set(18, 17, '#1c1512');
  // 嘴巴
  if (mouthOpen) {
    pc.rect(17, 18, 2, 1, '#7a3b3b');
  } else {
    pc.set(16, 18, DARK);
    pc.set(17, 18, DARK);
    pc.set(18, 18, DARK);
    pc.set(19, 18, DARK);
    pc.set(17, 19, pal.nose);
    pc.set(18, 19, pal.nose);
  }
  // 腮红
  const blush = mix(C(pal.main), C('#ff8a8a'), 0.42);
  pc.rect(10, 16, 2, 1, blush);
  pc.rect(24, 16, 2, 1, blush);
}

function drawWhiskers(pc: PixelCanvas, pal: Palette, species: SpeciesId, y = 15): void {
  if (species !== 'cat' && species !== 'rabbit') return;
  const col = species === 'cat' ? mix(C(pal.main), C('#fff7ea'), 0.72) : mix(C(pal.main), C('#fff7ea'), 0.5);
  pc.line(9.6, y + 1.6, 5.6, y + 0.4, 1, col);
  pc.line(9.6, y + 2.8, 5.8, y + 3.4, 1, col);
  pc.line(26.4, y + 1.6, 30.4, y + 0.4, 1, col);
  pc.line(26.4, y + 2.8, 30.2, y + 3.4, 1, col);
}

export function renderSit(breed: BreedDef, frame: number, opts: { sick?: boolean; mouthOpen?: boolean; asleep?: boolean } = {}): PixelCanvas {
  const pal = breed.palette;
  const pc = new PixelCanvas(SPRITE_W, SPRITE_H);
  const sway = [0, -1, 0, 1][frame % 4];
  const species = breed.species;
  const isDog = species === 'dog';
  const pattern = pal.pattern;

  // 尾巴
  drawTailSit(pc, breed.tail, pal, sway);
  // 耳朵（在头后面的类型）
  const earPal = pattern === 'colorpoint' || pattern === 'dutch' ? { ...pal, main: pal.point } : pal;
  drawEarsSitBack(pc, breed.ears, earPal, isDog, frame);

  // 身体
  pc.ellipse(CX, 24.4, 7.7, 5.9, pal.main);
  // 后脚（坐姿时露出的两只小脚）
  pc.ellipse(14.6, 29.2, 2.2, 1.3, pal.main);
  pc.ellipse(21.4, 29.2, 2.2, 1.3, pal.main);

  // 身体花纹
  if (pattern === 'tuxedo') {
    const chestRx = isDog ? 4.9 : 4.4;
    pc.ellipse(CX, 25.4, chestRx, 4.2, pal.light);
  } else if (pattern === 'stripes') {
    pc.rect(10, 22, 2, 1, pal.shade);
    pc.rect(10, 24, 3, 1, pal.shade);
    pc.rect(24, 22, 2, 1, pal.shade);
    pc.rect(23, 24, 3, 1, pal.shade);
  } else if (pattern === 'dutch') {
    pc.ellipse(11.0, 24.8, 2.6, 3.3, pal.point);
    pc.ellipse(25.0, 24.8, 2.6, 3.3, pal.point);
  } else if (pattern === 'colorpoint') {
    // 身体保持浅色，脚爪用重点色
    pc.ellipse(14.6, 29.0, 2.2, 1.2, pal.point);
    pc.ellipse(21.4, 29.0, 2.2, 1.2, pal.point);
  }
  if (pattern === 'tuxedo') {
    // 白袜子
    pc.ellipse(14.6, 29.0, 2.0, 1.1, pal.light);
    pc.ellipse(21.4, 29.0, 2.0, 1.1, pal.light);
  }
  // 蓬松品种的胸毛
  if (breed.fluff) {
    pc.ellipse(CX, 22.6, 5.2, 3.6, pal.main);
    pc.ellipse(CX, 23.0, 3.4, 2.6, pal.light);
  }

  // 头
  pc.ellipse(CX, 14.4, 8.3, 7.5, pal.main);

  // 头部花纹
  if (pattern === 'tuxedo') {
    if (isDog) {
      // 柴犬/柯基/边牧：白脸颊 + 白眉点 + 额头白线
      pc.ellipse(11.6, 16.8, 2.6, 2.2, pal.light);
      pc.ellipse(24.4, 16.8, 2.6, 2.2, pal.light);
      pc.ellipse(13.2, 11.3, 1.3, 0.8, pal.light);
      pc.ellipse(22.8, 11.3, 1.3, 0.8, pal.light);
      pc.rect(17, 8, 2, 4, pal.light);
      pc.rect(16, 11, 4, 1, pal.light);
    } else {
      // 奶牛猫：额头白线
      pc.rect(17, 7, 2, 4, pal.light);
      pc.rect(16, 10, 4, 1, pal.light);
    }
  } else if (pattern === 'stripes') {
    // 额头 M 纹 + 脸颊侧纹
    pc.rect(15, 7, 1, 3, pal.shade);
    pc.rect(17, 6, 2, 3, pal.shade);
    pc.rect(20, 7, 1, 3, pal.shade);
    pc.rect(10, 13, 1, 2, pal.shade);
    pc.rect(25, 13, 1, 2, pal.shade);
  } else if (pattern === 'colorpoint') {
    pc.ellipse(CX, 15.2, 5.6, 4.8, pal.point);
  } else if (pattern === 'dutch') {
    pc.ellipse(11.8, 14.8, 3.0, 3.6, pal.point);
    pc.ellipse(24.2, 14.8, 3.0, 3.6, pal.point);
  }

  // 口鼻浅色区
  const muzzle =
    pattern === 'colorpoint'
      ? mix(C(pal.light), C(pal.point), 0.35)
      : pattern === 'dutch'
        ? C(pal.light)
        : pal.light;
  pc.ellipse(CX, 17.7, 4.2, 2.7, muzzle);

  // 耳朵（在头前面的类型）
  drawEarsSitFront(pc, breed.ears, pal);

  // 五官
  let eyeState: 'open' | 'blink' | 'sick' | 'sleep' | 'happy' = 'open';
  if (opts.asleep) eyeState = 'sleep';
  else if (opts.sick) eyeState = 'sick';
  else if (frame === 3) eyeState = 'blink';
  drawFaceSit(pc, pal, species, eyeState, opts.mouthOpen);

  pc.outline(OUTLINE);
  drawWhiskers(pc, pal, species);
  return pc;
}

// ============================================================
// 走姿（侧面）
// ============================================================

function drawTailWalk(pc: PixelCanvas, tail: TailStyle, pal: Palette, bob: number, sway: number): void {
  const main = pal.main;
  const shade = pal.shade;
  if (tail === 'long') {
    const tip = pal.pattern === 'colorpoint' ? pal.point : shade;
    pc.curve(
      [
        [8.6, 21.6 + bob],
        [5.2, 19.8 + bob],
        [3.6, 15.8 + bob],
        [4.6 + sway * 0.8, 12.6 + bob],
      ],
      2.6,
      main,
      0.12,
    );
    pc.circle(4.6 + sway * 0.8, 12.6 + bob, 1.4, tip);
  } else if (tail === 'curl') {
    pc.circle(6.8, 19.6 + bob, 3.8, shade);
    pc.circle(6.7, 19.4 + bob, 3.0, main);
    pc.circle(6.5, 19.2 + bob, 1.6, pal.light);
    pc.set(6.5, 19.2 + bob, shade);
  } else if (tail === 'wag') {
    pc.curve(
      [
        [8.6, 21.4 + bob],
        [5.0, 18.6 + bob],
        [3.6 + sway * 0.6, 14.2 + bob],
      ],
      2.4,
      main,
      0.1,
    );
    pc.circle(3.6 + sway * 0.6, 14.0 + bob, 1.4, pal.light);
  } else if (tail === 'stub') {
    pc.ellipse(7.4, 22.0 + bob, 2.0, 1.8, main);
  } else if (tail === 'puff') {
    pc.circle(6.4, 22.0 + bob, 2.8, pal.light);
  }
}

export function renderWalk(breed: BreedDef, frame: number, opts: { sick?: boolean } = {}): PixelCanvas {
  const pal = breed.palette;
  const pc = new PixelCanvas(SPRITE_W, SPRITE_H);
  const species = breed.species;
  const isDog = species === 'dog';
  const pattern = pal.pattern;
  const bob = [0, -1, 0, -1][frame % 4];
  const step = [1, 0, -1, 0][frame % 4];
  const sway = [0, 1, 0, -1][frame % 4];

  // 尾巴（身后）
  drawTailWalk(pc, breed.tail, pal, bob, sway);

  // 腿：后腿两根、前腿两根，交替迈步
  const legCol = pal.main;
  const pawCol = pattern === 'tuxedo' ? pal.light : pattern === 'colorpoint' ? pal.point : legCol;
  const legs: [number, number, boolean][] = [
    [9.6 - step, 24, step < 0],
    [13.2 + step, 24, step > 0],
    [21.6 + step, 24, step > 0],
    [25.2 - step, 24, step < 0],
  ];
  for (const [lx, top, lifted] of legs) {
    const bottom = lifted ? 29 : 30;
    pc.rect(Math.round(lx), top + bob, 3, bottom - (top + bob), legCol);
    pc.rect(Math.round(lx), bottom - 2, 3, 2, pawCol);
  }

  // 身体
  pc.ellipse(16.2, 22.4 + bob, 9.0, 5.2, pal.main);

  // 身体花纹
  if (pattern === 'tuxedo') {
    pc.ellipse(16.2, 25.4 + bob, 5.8, 2.6, pal.light);
  } else if (pattern === 'stripes') {
    for (const sx of [11, 14, 17]) {
      pc.rect(sx, 18 + bob, 1, 3, pal.shade);
      pc.rect(sx, 19 + bob, 1, 2, pal.shade);
    }
    pc.rect(12, 21 + bob, 2, 1, pal.shade);
    pc.rect(21, 20 + bob, 2, 1, pal.shade);
  } else if (pattern === 'dutch') {
    pc.ellipse(11.8, 23.2 + bob, 3.5, 4.2, pal.point);
  } else if (pattern === 'colorpoint') {
    // 四肢重点色已在腿部处理
  }
  if (breed.fluff) {
    pc.ellipse(17.6, 21.0 + bob, 6.4, 4.4, pal.main);
    pc.ellipse(18.0, 23.6 + bob, 4.4, 2.4, pal.light);
  }

  // 耳朵（头后面的类型）
  const earPal = pattern === 'colorpoint' || pattern === 'dutch' ? { ...pal, main: pal.point } : pal;
  if (breed.ears === 'pointed') {
    const tipY = isDog ? 4.0 : 5.8;
    // 远侧的耳朵
    pc.triangle([28.6, 11.6 + bob], [31.0, tipY + 1.6 + bob], [32.6, 11.6 + bob], pal.shade);
    // 近侧的耳朵
    pc.triangle([22.2, 12.4 + bob], [24.6, tipY + bob], [28.4, 11.2 + bob], earPal.main);
    pc.triangle([23.8, 11.4 + bob], [24.7, tipY + 2.6 + bob], [27.2, 11.2 + bob], pal.inner);
  } else if (breed.ears === 'upright') {
    pc.ellipse(24.8, 5.9 + bob, 2.4, 5.4, earPal.main);
    pc.ellipse(24.9, 6.3 + bob, 1.0, 3.8, pal.inner);
    pc.ellipse(28.9, 6.4 + bob, 2.4, 5.4, earPal.main);
    pc.ellipse(29.0, 6.8 + bob, 1.0, 3.8, pal.inner);
  }

  // 头
  pc.ellipse(26.6, 16.8 + bob, 6.4, 5.9, pal.main);

  // 头部花纹
  if (pattern === 'tuxedo') {
    pc.rect(26, 11 + bob, 2, 4, pal.light);
    pc.ellipse(29.8, 19.2 + bob, 2.4, 2.0, pal.light);
    pc.ellipse(23.6, 20.6 + bob, 2.2, 1.8, pal.light);
    if (isDog) {
      pc.ellipse(27.4, 13.4 + bob, 1.2, 0.8, pal.light);
    }
  } else if (pattern === 'stripes') {
    pc.rect(24, 12 + bob, 1, 3, pal.shade);
    pc.rect(26, 11 + bob, 1, 3, pal.shade);
    pc.rect(28, 12 + bob, 1, 2, pal.shade);
    pc.rect(31, 15 + bob, 1, 2, pal.shade);
  } else if (pattern === 'colorpoint') {
    pc.ellipse(29.4, 18.4 + bob, 3.2, 4.2, pal.point);
  } else if (pattern === 'dutch') {
    pc.ellipse(27.6, 17.2 + bob, 3.0, 3.6, pal.point);
  }

  // 口鼻浅色
  const muzzle =
    pattern === 'colorpoint' ? mix(C(pal.light), C(pal.point), 0.35) : pattern === 'dutch' ? C(pal.light) : pal.light;
  pc.ellipse(30.4, 19.4 + bob, 2.6, 2.0, muzzle);

  // 耳朵（头前面的类型）
  if (breed.ears === 'floppy') {
    pc.ellipse(24.2, 17.0 + bob, 2.7, 4.9, pal.main);
    pc.ellipse(24.2, 19.8 + bob, 2.1, 1.8, pal.shade);
  } else if (breed.ears === 'lop') {
    pc.ellipse(24.4, 18.8 + bob, 2.9, 6.2, pal.main);
    pc.ellipse(24.6, 19.6 + bob, 1.3, 4.2, pal.inner);
  }

  // 眼睛
  const darkFur = luma(pal.main) < 95;
  const eyeCol = darkFur ? pal.eye : EYE_DARK;
  if (opts.sick) {
    pc.rect(29, 16.6 + bob, 2, 2, eyeCol);
    pc.rect(29, 16.2 + bob, 2, 1, pal.main);
  } else {
    pc.rect(29, 15.2 + bob, 2, 3, eyeCol);
    if (darkFur) {
      pc.set(29, 16.2 + bob, '#1a1310');
      pc.set(29, 15.2 + bob, WHITE);
    } else {
      pc.set(29, 15.2 + bob, WHITE);
    }
  }
  // 鼻子
  pc.rect(32, 18.2 + bob, 2, 1, pal.nose);
  pc.set(33, 19.2 + bob, DARK);
  // 腮红
  pc.rect(26.6, 18.6 + bob, 2, 1, mix(C(pal.main), C('#ff8a8a'), 0.42));

  pc.outline(OUTLINE);
  // 胡须
  if (species === 'cat' || species === 'rabbit') {
    const col = mix(C(pal.main), C('#fff7ea'), species === 'cat' ? 0.72 : 0.5);
    pc.line(31.2, 20.4 + bob, 34.6, 19.6 + bob, 1, col);
    pc.line(31.2, 21.4 + bob, 34.4, 22.2 + bob, 1, col);
  }
  return pc;
}

// ============================================================
// 睡姿（蜷成一团）
// ============================================================

export function renderSleep(breed: BreedDef, frame: number, opts: { sick?: boolean } = {}): PixelCanvas {
  const pal = breed.palette;
  const pc = new PixelCanvas(SPRITE_W, SPRITE_H);
  const species = breed.species;
  const isDog = species === 'dog';
  const pattern = pal.pattern;
  const breathe = frame % 2 === 1 ? 1 : 0;
  const earPal = pattern === 'colorpoint' || pattern === 'dutch' ? { ...pal, main: pal.point } : pal;

  // 尾巴（围着身体）
  if (breed.tail === 'long') {
    const tip = pattern === 'colorpoint' ? pal.point : pal.shade;
    pc.curve(
      [
        [29.4, 26.4],
        [25.0, 29.0],
        [18.0, 29.4],
        [13.6, 28.8],
      ],
      2.6,
      pal.main,
      0.1,
    );
    pc.circle(13.6, 28.8, 1.5, tip);
  } else if (breed.tail === 'curl') {
    pc.circle(30.4, 22.6, 3.5, pal.shade);
    pc.circle(30.2, 22.4, 2.7, pal.main);
    pc.circle(30.0, 22.2, 1.4, pal.light);
  } else if (breed.tail === 'wag') {
    pc.curve(
      [
        [29.6, 26.0],
        [32.0, 27.2],
        [33.2, 29.0],
      ],
      2.4,
      pal.main,
      0.1,
    );
  } else if (breed.tail === 'stub') {
    pc.ellipse(30.6, 26.6, 1.9, 1.7, pal.main);
  } else if (breed.tail === 'puff') {
    pc.circle(30.4, 26.8, 2.8, pal.light);
  }

  // 耳朵（头后面的类型）
  if (breed.ears === 'pointed') {
    const tipY = isDog ? 13.6 : 14.8;
    pc.triangle([7.0, 19.6], [9.4, tipY], [12.6, 18.2], earPal.main);
    pc.triangle([8.4, 19.0], [9.6, tipY + 2.4], [11.4, 18.4], pal.inner);
    pc.triangle([12.4, 18.6], [15.2, tipY + 1.6], [16.8, 19.8], earPal.main);
  } else if (breed.ears === 'upright') {
    pc.ellipse(9.4, 14.8, 2.3, 5.2, earPal.main);
    pc.ellipse(9.5, 15.2, 1.0, 3.6, pal.inner);
    pc.ellipse(14.0, 15.4, 2.3, 5.2, earPal.main);
    pc.ellipse(14.1, 15.8, 1.0, 3.6, pal.inner);
  }

  // 身体
  pc.ellipse(19.8, 24.0 - breathe * 0.4, 11.2, 5.9 + breathe * 0.4, pal.main);

  // 身体花纹
  if (pattern === 'tuxedo') {
    pc.ellipse(22.0, 26.4, 6.0, 2.8, pal.light);
  } else if (pattern === 'stripes') {
    for (const sx of [19, 22, 25]) {
      pc.rect(sx, 19 - breathe, 1, 3, pal.shade);
      pc.rect(sx, 20, 1, 2, pal.shade);
    }
  } else if (pattern === 'dutch') {
    pc.ellipse(22.6, 23.4, 3.8, 4.2, pal.point);
  } else if (pattern === 'colorpoint') {
    pc.ellipse(26, 27.2, 3.0, 2.4, pal.point);
  }

  // 头
  pc.ellipse(11.8, 22.8, 6.0, 5.4, pal.main);

  // 头部花纹
  if (pattern === 'tuxedo') {
    pc.rect(10, 18, 2, 3, pal.light);
    pc.ellipse(8.2, 25.2, 2.2, 1.8, pal.light);
    pc.ellipse(15.2, 25.2, 2.0, 1.8, pal.light);
  } else if (pattern === 'stripes') {
    pc.rect(10, 17, 1, 3, pal.shade);
    pc.rect(12, 17, 1, 3, pal.shade);
    pc.rect(14, 18, 1, 2, pal.shade);
  } else if (pattern === 'colorpoint') {
    pc.ellipse(11.8, 23.4, 3.7, 3.5, pal.point);
  } else if (pattern === 'dutch') {
    pc.ellipse(12.4, 22.8, 2.8, 3.2, pal.point);
  }

  // 耳朵（头前面的类型）
  if (breed.ears === 'floppy') {
    pc.ellipse(7.8, 23.8, 2.7, 5.2, pal.main);
    pc.ellipse(7.8, 26.6, 2.1, 1.9, pal.shade);
  } else if (breed.ears === 'lop') {
    pc.ellipse(7.4, 24.6, 2.9, 6.0, pal.main);
    pc.ellipse(7.6, 25.4, 1.3, 4.0, pal.inner);
  }

  // 口鼻
  if (pattern !== 'tuxedo') {
    pc.ellipse(12.4, 25.0, 3.0, 2.2, pattern === 'dutch' ? C(pal.light) : pattern === 'colorpoint' ? mix(C(pal.light), C(pal.point), 0.35) : C(pal.light));
  }

  // 闭着的眼睛（睡着的弧线）
  const eyeCol = opts.sick ? mix(C(pal.main), C(OUTLINE), 0.6) : OUTLINE;
  pc.set(8, 22, eyeCol);
  pc.set(9, 23, eyeCol);
  pc.set(10, 22, eyeCol);
  pc.set(13, 22, eyeCol);
  pc.set(14, 23, eyeCol);
  pc.set(15, 22, eyeCol);
  // 鼻子与嘴
  pc.rect(11, 24, 2, 1, pal.nose);
  // 腮红
  pc.rect(6, 24, 2, 1, mix(C(pal.main), C('#ff8a8a'), 0.45));
  pc.rect(16, 23, 2, 1, mix(C(pal.main), C('#ff8a8a'), 0.35));

  // 蓬松品种
  if (breed.fluff) {
    pc.ellipse(21, 20.4, 7.4, 4.2, pal.main);
  }

  pc.outline(OUTLINE);
  return pc;
}

export function renderPetPose(breed: BreedDef, pose: Pose, frame: number, opts: { sick?: boolean; mouthOpen?: boolean; asleep?: boolean } = {}): PixelCanvas {
  if (pose === 'walk') return renderWalk(breed, frame, opts);
  if (pose === 'sleep') return renderSleep(breed, frame, opts);
  return renderSit(breed, frame, opts);
}
