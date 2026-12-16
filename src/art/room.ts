import { withAlpha } from './pixel';
import { PixelCanvas, C } from './pixel';
import { sofaDirtCount } from '../core/owner';

export const ROOM_W = 180;
export const ROOM_H = 250;

/** 左下角单人沙发（全家共用）：宽 50，靠背顶 y=200，前沿底 y=246 */
export const SOFA = { x: 4, y: 200, w: 50, bottomY: 246, frontX: 29, frontFootY: 246.5 };
/** 主人坐在沙发上的脚底坐标（脚被沙发前沿挡住，看起来像坐着） */
export const SOFA_OWNER_SLOT: [number, number] = [29, 238];
/** 宠物在沙发上的两个窝位（左 / 右） */
export const SOFA_PET_SLOTS: [number, number][] = [
  [15, 233],
  [43, 233],
];
/** 食盆前宠物吃饭站的位置（餐垫已右移到中下） */
export const FOOD_SPOT = { x: 96, y: 244 };

/** 圆角矩形（像素风） */
export function roundRect(pc: PixelCanvas, x: number, y: number, w: number, h: number, r: number, color: string | [number, number, number, number]): void {
  const col = typeof color === 'string' ? C(color) : color;
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      // 角部裁剪
      const cx = xx < r ? r - 0.5 : xx >= w - r ? w - r - 0.5 : null;
      const cy = yy < r ? r - 0.5 : yy >= h - r ? h - r - 0.5 : null;
      if (cx !== null && cy !== null) {
        const dx = xx - cx;
        const dy = yy - cy;
        if (dx * dx + dy * dy > (r + 0.3) * (r + 0.3)) continue;
      }
      pc.set(x + xx, y + yy, col);
    }
  }
}

function blitTo(pc: PixelCanvas, rows: string[], x0: number, y0: number, pal: Record<string, string>): void {
  for (let y = 0; y < rows.length; y++) {
    for (let x = 0; x < rows[y].length; x++) {
      const ch = rows[y][x];
      if (ch === '.' || ch === ' ') continue;
      const col = pal[ch];
      if (col) pc.set(x0 + x, y0 + y, col);
    }
  }
}

// -------------------- 静态背景 --------------------

export function renderRoomBase(): PixelCanvas {
  const pc = new PixelCanvas(ROOM_W, ROOM_H);
  const W = ROOM_W;

  // 墙纸
  pc.rect(0, 0, W, 146, '#f2e1c6');
  for (let x = 0; x < W; x += 12) pc.rect(x, 8, 5, 126, '#edd9bc');
  // 墙纸小花点
  for (let y = 16; y < 130; y += 14) {
    for (let x = 4 + ((y / 14) % 2) * 6; x < W; x += 14) pc.set(x, y, '#e4cdab');
  }
  // 顶角线
  pc.rect(0, 0, W, 8, '#d9b98d');
  pc.rect(0, 7, W, 1, '#b98f63');
  for (let x = 2; x < W; x += 7) pc.set(x, 3, '#c49f72');
  // 踢脚线
  pc.rect(0, 134, W, 12, '#cfa274');
  pc.rect(0, 134, W, 1, '#e6c49c');
  pc.rect(0, 145, W, 1, '#a67c55');
  for (let x = 6; x < W; x += 18) pc.rect(x, 138, 1, 6, '#be9060');

  // 地板
  pc.rect(0, 146, W, ROOM_H - 146, '#d7a877');
  pc.rect(0, 146, W, 3, '#bd8a5d');
  const planks = [158, 172, 188, 206, 226, 244];
  for (const py of planks) pc.rect(0, py, W, 1, '#c6915e');
  // 木板竖缝与高光
  const joints: [number, number][][] = [
    [[30, 146], [96, 146], [150, 146]],
    [[12, 158], [70, 158], [128, 158], [172, 158]],
    [[44, 172], [104, 172], [156, 172]],
    [[20, 188], [86, 188], [140, 188]],
    [[58, 206], [118, 206], [8, 206]],
    [[36, 226], [96, 226], [160, 226]],
    [[66, 244], [130, 244], [18, 244]],
  ];
  for (const row of joints) for (const [jx, jy] of row) pc.rect(jx, jy, 1, 10, '#c6915e');
  for (const py of [150, 163, 178, 195, 214, 233]) {
    for (let x = 4; x < W; x += 26) pc.rect(x + (py % 7), py, 9, 1, '#e2b789');
  }

  // ---------- 窗户 ----------
  // 窗外天空
  for (let y = 22; y < 66; y++) {
    const t = (y - 22) / 44;
    const col: [number, number, number, number] = [
      Math.round(176 + (224 - 176) * t),
      Math.round(224 + (242 - 224) * t),
      Math.round(244 + (250 - 244) * t),
      255,
    ];
    pc.rect(17, y, 46, 1, col);
  }
  // 云朵
  for (const [cx, cy, rx, ry] of [
    [31, 33, 7, 2.6],
    [37, 31, 4.5, 2.4],
    [54, 46, 5, 2],
    [43, 56, 6, 2],
  ] as [number, number, number, number][]) {
    pc.ellipse(cx, cy, rx, ry, '#ffffff');
    pc.ellipse(cx + 1, cy + 1.4, rx * 0.8, ry * 0.6, '#dceef8');
  }
  // 窗框
  pc.frame(13, 18, 54, 52, '#b07a4a');
  pc.rect(19, 24, 1, 38, '#c99a6b');
  pc.rect(14, 19, 1, 50, '#8f5f38');
  // 窗棂
  pc.rect(39, 22, 2, 44, '#b07a4a');
  pc.rect(17, 42, 46, 2, '#b07a4a');
  pc.rect(17, 22, 46, 1, '#8f5f38');
  // 窗台
  pc.rect(8, 69, 64, 4, '#e8c99e');
  pc.rect(8, 72, 64, 1, '#b1855a');
  pc.rect(11, 70, 58, 1, '#f6ddb8');
  // 窗帘杆
  pc.rect(5, 13, 70, 2, '#8a5d3b');
  pc.circle(5, 14, 1.8, '#f2c14e');
  pc.circle(75, 14, 1.8, '#f2c14e');
  pc.set(5, 13, '#fff0c0');
  pc.set(75, 13, '#fff0c0');
  // 左窗帘
  pc.rect(8, 15, 9, 59, '#ef9d95');
  pc.rect(8, 15, 2, 58, '#f7b7ae');
  pc.rect(11, 15, 1, 58, '#dd857d');
  pc.rect(14, 15, 1, 58, '#dd857d');
  pc.rect(8, 46, 9, 3, '#f8d5b0');
  for (let x = 8; x < 17; x++) if (x % 2 === 0) pc.rect(x, 74, 1, 2, '#e08880');
  // 右窗帘
  pc.rect(63, 15, 9, 59, '#ef9d95');
  pc.rect(70, 15, 2, 58, '#f7b7ae');
  pc.rect(65, 15, 1, 58, '#dd857d');
  pc.rect(68, 15, 1, 58, '#dd857d');
  pc.rect(63, 46, 9, 3, '#f8d5b0');
  for (let x = 63; x < 72; x++) if (x % 2 === 0) pc.rect(x, 74, 1, 2, '#e08880');

  // ---------- 挂钟底盘（指针动态画） ----------
  pc.circle(89, 28, 8.6, '#a8693d');
  pc.circle(89, 28, 7.2, '#fff6e6');
  pc.circle(89, 28, 6.2, '#f7e9d2');
  pc.set(89, 22, '#8a5d3b');
  pc.set(95, 28, '#8a5d3b');
  pc.set(89, 34, '#8a5d3b');
  pc.set(83, 28, '#8a5d3b');

  // ---------- 置物架 ----------
  pc.rect(94, 42, 52, 3, '#b07a4a');
  pc.rect(94, 42, 52, 1, '#d09a68');
  pc.rect(94, 45, 52, 1, '#8f5f38');
  pc.rect(98, 46, 2, 3, '#8f5f38');
  pc.rect(141, 46, 2, 3, '#8f5f38');
  // 书
  pc.rect(97, 33, 3, 9, '#e0705a');
  pc.rect(97, 35, 3, 1, '#f7d9c9');
  pc.rect(100, 31, 3, 11, '#7fb6e0');
  pc.rect(100, 36, 3, 1, '#d6ebfa');
  pc.rect(103, 34, 2, 8, '#f2c14e');
  pc.rect(105, 32, 3, 10, '#8fbf8f');
  // 盆栽
  pc.rect(112, 36, 9, 6, '#d9885f');
  pc.rect(111, 35, 11, 2, '#e6a077');
  pc.circle(113, 31, 3.1, '#5fa66a');
  pc.circle(119, 30, 3.3, '#7cc07f');
  pc.circle(116, 27, 3.0, '#5fa66a');
  pc.circle(112, 27, 2.2, '#7cc07f');
  pc.circle(121, 27, 2.2, '#5fa66a');
  pc.set(116, 26, '#a8dcab');
  pc.set(113, 30, '#8fd095');
  // 相框
  pc.rect(127, 26, 16, 17, '#8a5d3b');
  pc.rect(129, 28, 12, 13, '#fff7e8');
  pc.rect(131, 30, 8, 8, '#bfe0ef');
  pc.rect(131, 35, 8, 3, '#a8d5b5');
  pc.set(135, 32, '#ff9fb2');
  pc.set(136, 33, '#ff9fb2');
  pc.set(134, 33, '#ff9fb2');
  pc.set(135, 34, '#e0708a');

  // ---------- 门 ----------
  pc.rect(148, 50, 32, 2, '#8a5d3b');
  pc.rect(148, 52, 2, 94, '#8a5d3b');
  pc.rect(150, 52, 30, 94, '#b87e50');
  pc.rect(150, 52, 1, 94, '#d6a070');
  pc.rect(154, 58, 22, 34, '#a9714a');
  pc.rect(154, 58, 22, 1, '#c08a5e');
  pc.rect(154, 91, 22, 1, '#d09a68');
  pc.rect(154, 98, 22, 40, '#a9714a');
  pc.rect(154, 98, 22, 1, '#c08a5e');
  pc.rect(154, 137, 22, 1, '#d09a68');
  pc.circle(154, 104, 2.0, '#f2c14e');
  pc.set(153, 103, '#fff3c4');
  pc.rect(155, 106, 2, 2, '#8f5f38');

  // ---------- 地毯 ----------
  roundRect(pc, 22, 178, 112, 52, 15, '#c98874');
  roundRect(pc, 25, 181, 106, 46, 13, '#eab8a4');
  roundRect(pc, 32, 186, 92, 36, 10, '#f5d3c3');
  // 菱形花纹
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 3; j++) {
      const cx = 44 + i * 14 + (j % 2) * 7;
      const cy = 196 + j * 8;
      pc.set(cx, cy, '#e3ad98');
      pc.set(cx - 1, cy, '#e3ad97');
      pc.set(cx + 1, cy, '#e3ad97');
      pc.set(cx, cy - 1, '#e3ad97');
      pc.set(cx, cy + 1, '#e3ad97');
    }
  }
  // 地毯流苏
  for (let x = 24; x < 132; x += 3) {
    pc.rect(x, 177, 1, 2, '#e3b7a3');
    pc.rect(x + 1, 230, 1, 2, '#e3b7a3');
  }

  // ---------- 猫爬架 ----------
  roundRect(pc, 2, 160, 30, 8, 3, '#c9a37a');
  pc.rect(4, 160, 26, 1, '#e0bb92');
  pc.rect(11, 116, 7, 45, '#c9a37a');
  for (let y = 120; y < 158; y += 3) pc.rect(11, y, 7, 1, '#b08a60');
  pc.rect(11, 116, 1, 44, '#d8b58c');
  roundRect(pc, 4, 107, 22, 10, 3, '#6fa6ae');
  pc.rect(6, 107, 18, 2, '#a9d6da');
  pc.rect(6, 115, 18, 2, '#52858d');
  pc.rect(23, 117, 1, 7, '#8a5d3b');
  pc.circle(23, 127, 3, '#f2a24b');
  pc.set(22, 126, '#ffe0b5');
  pc.set(21, 128, '#d07a2c');

  // ---------- 宠物窝 ----------
  roundRect(pc, 114, 163, 60, 22, 8, '#4f8a83');
  roundRect(pc, 114, 161, 60, 12, 6, '#6aa9a0');
  roundRect(pc, 118, 164, 52, 8, 4, '#a9dbce');
  pc.rect(124, 164, 40, 1, '#c9ece2');
  // 窝的正面小爪印
  pc.set(136, 179, '#3f746e');
  pc.set(135, 178, '#3f746e');
  pc.set(137, 178, '#3f746e');
  pc.set(134, 180, '#3f746e');
  pc.set(138, 180, '#3f746e');

  // ---------- 门口地垫 ----------
  pc.ellipse(163, 155, 15, 6, '#b98a6b');
  pc.ellipse(163, 155, 12, 4.2, '#c99a7b');
  for (let x = 154; x <= 172; x += 3) pc.rect(x, 153, 1, 4, '#b18363');

  // ---------- 窗边盆栽 ----------
  roundRect(pc, 75, 135, 18, 3, 1, '#e0a077');
  roundRect(pc, 77, 138, 14, 10, 2, '#cf8a5f');
  pc.rect(79, 139, 2, 7, '#e2a67d');
  pc.circle(80, 128, 3.2, '#5fa66a');
  pc.circle(87, 126, 3.4, '#7cc07f');
  pc.circle(84, 122, 3.0, '#5fa06a');
  pc.circle(78, 122, 2.3, '#7cc07f');
  pc.circle(89, 131, 2.3, '#5fa66a');
  pc.set(84, 121, '#a8dcab');

  // ---------- 餐垫与碗（右移到中下，给左下角的沙发让位） ----------
  roundRect(pc, 66, 231, 56, 18, 6, '#9dbb8d');
  roundRect(pc, 69, 233, 50, 14, 4, '#c2dbb2');
  for (let x = 74; x < 116; x += 6) pc.rect(x, 234, 1, 12, '#b3d0a2');
  // 食盆
  pc.ellipse(82, 243, 8.2, 4.2, '#c9704f');
  pc.ellipse(82, 240.5, 9.2, 5.0, '#e98f6e');
  pc.ellipse(82, 238.5, 8.8, 2.9, '#f6b39a');
  pc.ellipse(82, 238.5, 6.6, 1.8, '#7a4034');
  pc.set(78, 237, '#ffd9c4');
  // 水碗
  pc.ellipse(104, 244, 7.2, 4.0, '#4f84b0');
  pc.ellipse(104, 241.5, 8.0, 4.6, '#6fa8d6');
  pc.ellipse(104, 239.5, 7.6, 2.7, '#b7d8f0');
  pc.ellipse(104, 239.5, 5.6, 1.6, '#4f8fc6');
  pc.set(100, 238, '#cfe8fa');

  // ---------- 砂盆 ----------
  roundRect(pc, 124, 215, 46, 26, 5, '#7f95b3');
  roundRect(pc, 124, 214, 46, 12, 5, '#a3b8d3');
  roundRect(pc, 128, 219, 38, 16, 3, '#e9dfc9');
  pc.rect(130, 221, 34, 1, '#d6c9ad');
  // 干净的砂粒点
  for (let i = 0; i < 14; i++) {
    const x = 131 + ((i * 7 + 3) % 32);
    const y = 222 + ((i * 5 + 1) % 11);
    pc.set(x, y, i % 2 ? '#d8ccb2' : '#f2ead9');
  }
  // 小铲子
  pc.rect(168, 205, 2, 14, '#8a5d3b');
  roundRect(pc, 165, 202, 8, 5, 1, '#b0b6c4');

  // ---------- 左下角单人沙发（后半层：靠背与座面） ----------
  drawSofaBack(pc);

  return pc;
}

// -------------------- 沙发 --------------------

function drawSofaBack(pc: PixelCanvas): void {
  // 靠背外框
  roundRect(pc, 8, 200, 42, 30, 7, '#559089');
  roundRect(pc, 9, 201, 40, 2, 1, '#7fb7ad');
  // 靠背软垫
  roundRect(pc, 12, 205, 34, 20, 5, '#6fada4');
  pc.rect(15, 206, 28, 1, '#8cc2b8');
  // 拉扣与小缝线
  pc.rect(22, 207, 1, 17, '#5b9a92');
  pc.rect(36, 207, 1, 17, '#5b9a92');
  for (const by of [211, 219]) {
    pc.set(29, by, '#4a8780');
    pc.set(30, by, '#8cc2b8');
    pc.set(29, by + 1, '#4a8780');
  }
  // 座面（靠背与前沿之间露出的坐垫上表面）
  pc.rect(10, 224, 38, 4, '#86bdb3');
  pc.rect(12, 224, 34, 1, '#a3d1c7');
  pc.rect(10, 227, 38, 1, '#5b9a92');
}

/** 沙发前半层：扶手、坐垫前沿、沙发脚。画在“坐在沙发上的角色/宠物”之后，形成遮挡 */
export function drawSofaFront(pc: PixelCanvas): void {
  // 沙发底下的地板投影
  pc.rect(5, 243, 48, 2, withAlpha('#4a2e1f', 0.26));
  // 沙发脚
  pc.rect(8, 244, 4, 2, '#6b4a34');
  pc.rect(47, 244, 4, 2, '#6b4a34');
  pc.set(8, 244, '#8a6247');
  pc.set(47, 244, '#8a6247');
  // 坐垫前沿
  roundRect(pc, 11, 228, 36, 15, 3, '#6fada4');
  pc.rect(13, 228, 32, 1, '#9ccdc4');
  pc.rect(12, 240, 34, 2, '#559089');
  pc.rect(13, 242, 32, 1, '#447d76');
  // 左扶手
  roundRect(pc, 4, 213, 9, 31, 4, '#559089');
  roundRect(pc, 6, 214, 5, 2, 1, '#86bdb3');
  pc.set(6, 216, '#a3d1c7');
  pc.set(7, 216, '#a3d1c7');
  pc.set(8, 216, '#8cc2b8');
  pc.rect(4, 228, 1, 15, '#447d76');
  pc.rect(5, 229, 8, 1, '#3f7670');
  pc.rect(4, 241, 9, 2, '#447d76');
  // 右扶手
  roundRect(pc, 46, 213, 9, 31, 4, '#559089');
  roundRect(pc, 48, 214, 5, 2, 1, '#86bdb3');
  pc.set(48, 216, '#a3d1c7');
  pc.set(49, 216, '#a3d1c7');
  pc.set(50, 216, '#8cc2b8');
  pc.rect(54, 228, 1, 15, '#447d76');
  pc.rect(46, 229, 8, 1, '#3f7670');
  pc.rect(46, 241, 9, 2, '#447d76');
}

const SOFA_DIRT_POS: [number, number][] = [
  // 坐垫前沿
  [13, 232],
  [19, 236],
  [25, 233],
  [31, 238],
  [37, 234],
  [43, 237],
  [16, 239],
  [40, 231],
  // 扶手
  [6, 218],
  [8, 234],
  [49, 221],
  [51, 236],
  // 靠背两角
  [12, 207],
  [44, 204],
  [14, 211],
  [43, 209],
];

/** 沙发脏污（跟着 envClean 走）：污点 + 太脏时冒臭气。在沙发前半层之后调用 */
export function drawSofaDirt(pc: PixelCanvas, envClean: number, now: number): void {
  const n = sofaDirtCount(envClean);
  for (let i = 0; i < n; i++) {
    const [x, y] = SOFA_DIRT_POS[i];
    pc.set(x, y, '#8a7458');
    pc.set(x + 1, y, '#6f5d49');
    pc.set(x, y + 1, '#a89372');
    pc.set(x + 1, y + 1, '#7d6b55');
    pc.set(x + 2, y + 1, '#9a8468');
  }
  if (envClean < 28) {
    const phase = Math.floor(now / 260) % 6;
    for (let i = 0; i < 3; i++) {
      const baseX = 15 + i * 13;
      for (let k = 0; k < 5; k++) {
        const yy = 198 - k - ((phase + i * 2) % 4);
        const xx = baseX + Math.round(Math.sin((k + phase + i * 3) * 0.9) * 1.6);
        pc.set(xx, yy, withAlpha('#8fae7e', 0.85 - k * 0.12));
        pc.set(xx, yy - 1, withAlpha('#8fae7e', 0.5 - k * 0.08));
      }
    }
  }
}

// -------------------- 动态装饰 --------------------

/** 挂钟指针（按真实时间） */
export function drawClockHands(pc: PixelCanvas, now: number): void {
  const d = new Date(now);
  const h = (d.getHours() % 12) + d.getMinutes() / 60;
  const m = d.getMinutes();
  const cx = 89;
  const cy = 28;
  // 分针
  const ma = (m / 60) * Math.PI * 2 - Math.PI / 2;
  pc.line(cx, cy, cx + Math.cos(ma) * 5.4, cy + Math.sin(ma) * 5.4, 1, '#5b3a29');
  // 时针
  const ha = (h / 12) * Math.PI * 2 - Math.PI / 2;
  pc.line(cx, cy, cx + Math.cos(ha) * 3.4, cy + Math.sin(ha) * 3.4, 1.6, '#3b2a21');
  pc.set(cx, cy, '#f2c14e');
}

/** 食盆里的粮、水碗反光、砂盆脏污与臭气（随时间/状态变化） */
export function drawRoomDynamic(pc: PixelCanvas, opts: { now: number; envClean: number; hasFood: boolean; frame: number }): void {
  const { envClean, hasFood, frame, now } = opts;
  // 食盆里的粮
  if (hasFood) {
    const dots: [number, number][] = [
      [78, 238],
      [81, 237],
      [84, 238],
      [80, 239],
      [83, 239],
      [85, 237],
      [79, 237],
    ];
    for (const [x, y] of dots) pc.set(x, y, '#a9714a');
    for (const [x, y] of dots) if ((x + y) % 2 === 0) pc.set(x, y + 0, '#c98a5a');
    pc.set(82, 238, '#7d5638');
  }
  // 水碗反光
  const shimmer = [0, 3, 6, 9][frame % 4];
  pc.set(100 + shimmer * 0.4, 239, '#ffffff');
  pc.set(105 - shimmer * 0.3, 240, '#d6ecfc');

  // 砂盆脏污
  const dirtCount = envClean < 28 ? 16 : envClean < 55 ? 8 : envClean < 75 ? 3 : 0;
  const dirtPos: [number, number][] = [
    [132, 225],
    [136, 228],
    [139, 223],
    [143, 230],
    [146, 226],
    [150, 229],
    [154, 224],
    [157, 231],
    [160, 227],
    [134, 232],
    [141, 233],
    [148, 222],
    [152, 232],
    [159, 222],
    [163, 229],
    [137, 224],
  ];
  for (let i = 0; i < dirtCount; i++) {
    const [x, y] = dirtPos[i];
    pc.set(x, y, '#9a6b4a');
    pc.set(x + 1, y, '#7d5638');
    pc.set(x, y + 1, '#b07f58');
  }
  // 太脏了冒臭气
  if (envClean < 28) {
    const phase = Math.floor(now / 260) % 6;
    for (let i = 0; i < 3; i++) {
      const baseX = 136 + i * 10;
      for (let k = 0; k < 5; k++) {
        const yy = 210 - k - ((phase + i * 2) % 4);
        const xx = baseX + Math.round(Math.sin((k + phase + i * 3) * 0.9) * 1.6);
        pc.set(xx, yy, withAlpha('#8fae7e', 0.85 - k * 0.12));
        pc.set(xx, yy - 1, withAlpha('#8fae7e', 0.5 - k * 0.08));
      }
    }
  }
}

/** 按真实时间给房间叠一层夜色/晨光（返回新的画布） */
export function applyTimeOfDay(pc: PixelCanvas, now: number): PixelCanvas {
  const hour = new Date(now).getHours() + new Date(now).getMinutes() / 60;
  // 亮度/色调：深夜最暗，傍晚暖橙
  let dark = 0;
  let warm = 0;
  if (hour >= 7 && hour < 17) {
    dark = 0;
  } else if (hour >= 17 && hour < 20) {
    warm = (hour - 17) / 3; // 0..1 傍晚
    dark = warm * 0.12;
  } else if (hour >= 20 || hour < 5) {
    dark = 0.36;
    warm = 0.15;
  } else {
    // 5..7 清晨
    dark = 0.36 * (1 - (hour - 5) / 2);
    warm = 0.15 * (1 - (hour - 5) / 2);
  }
  if (dark > 0) {
    pc.rect(0, 0, pc.w, pc.h, withAlpha('#101632', dark));
  }
  if (warm > 0) {
    pc.rect(0, 0, pc.w, pc.h, withAlpha('#ff8a4a', warm * 0.16));
  }
  if (dark > 0.2) {
    // 房间里亮着一盏暖灯
    const cx = 90;
    const cy = 72;
    for (let y = 20; y < 150; y++) {
      for (let x = 20; x < 160; x++) {
        const d = Math.hypot((x - cx) / 62, (y - cy) / 58);
        if (d < 1) {
          const a = (1 - d) * (1 - d) * dark * 0.62;
          pc.set(x, y, withAlpha('#ffd98a', a));
        }
      }
    }
    // 小夜灯
    pc.circle(89, 62, 2.2, '#fff3c4');
  }
  return pc;
}
