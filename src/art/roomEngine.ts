import type { Pet } from '../core/types';
import { BREEDS } from '../core/data';
import { stageOf } from '../core/sim';
import { renderPetPose, type Pose } from './petSprite';
import { ROOM_W, ROOM_H, renderRoomBase, drawRoomDynamic, drawClockHands, applyTimeOfDay } from './room';
import { PixelCanvas } from './pixel';
import type { BreedDef } from '../core/types';

const SCALE = 2; // 画布内部分辨率 = 逻辑像素 × 2
const WALK_BOUNDS = { minX: 20, maxX: 160, minY: 194, maxY: 234 };
const FOOD_SPOT = { x: 37, y: 235 };
const BED_SLOTS: [number, number][] = [
  [137, 185],
  [157, 184],
];
const RUG_SLOTS: [number, number][] = [
  [62, 208],
  [92, 203],
  [112, 214],
  [46, 222],
];

type Mode = 'idle' | 'walk' | 'sleep' | 'eat';

export interface Actor {
  petId: string;
  x: number;
  y: number;
  dir: 1 | -1;
  mode: Mode;
  tx: number;
  ty: number;
  pose: Pose;
  frame: number;
  frameT: number;
  waitT: number;
  sick: boolean;
  asleep: boolean;
  baby: boolean;
  breedId: string;
  name: string;
  eatUntil: number;
}

interface Particle {
  kind: 'heart' | 'sparkle' | 'zzz' | 'drop';
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
}

interface BubbleState {
  text: string;
  until: number;
}

export class RoomEngine {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private off: HTMLCanvasElement;
  private offCtx: CanvasRenderingContext2D;
  private base: PixelCanvas;
  private buf: PixelCanvas;
  actors: Actor[] = [];
  particles: Particle[] = [];
  private spriteCache = new Map<string, PixelCanvas>();
  private zzzTimer = 0;
  private frameCount = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    canvas.width = ROOM_W * SCALE;
    canvas.height = ROOM_H * SCALE;
    this.ctx = canvas.getContext('2d')!;
    this.ctx.imageSmoothingEnabled = false;
    this.off = document.createElement('canvas');
    this.off.width = ROOM_W;
    this.off.height = ROOM_H;
    this.offCtx = this.off.getContext('2d')!;
    this.base = renderRoomBase();
    this.buf = this.base.clone();
    const ro = new ResizeObserver(() => this.fit());
    ro.observe(canvas);
    this.fit();
  }

  /** 让 canvas 的 CSS 尺寸保持 180:250 的宽高比，占满可用空间（扣掉舞台的内边距） */
  fit(): void {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const cs = getComputedStyle(parent);
    const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const pw = parent.clientWidth - padX;
    const ph = parent.clientHeight - padY;
    if (pw <= 0 || ph <= 0) return;
    const ratio = ROOM_W / ROOM_H;
    let w = pw;
    let h = w / ratio;
    if (h > ph) {
      h = ph;
      w = h * ratio;
    }
    this.canvas.style.width = `${Math.floor(w)}px`;
    this.canvas.style.height = `${Math.floor(h)}px`;
  }

  /** 把模拟状态同步到房间里的角色 */
  sync(pets: Pet[], nowMs: number): void {
    const home = pets.filter((p) => p.status === 'home');
    const ids = new Set(home.map((p) => p.id));
    this.actors = this.actors.filter((a) => ids.has(a.petId));
    for (const pet of home) {
      let a = this.actors.find((x) => x.petId === pet.id);
      if (!a) {
        const x = WALK_BOUNDS.minX + 14 + Math.random() * (WALK_BOUNDS.maxX - WALK_BOUNDS.minX - 28);
        const y = WALK_BOUNDS.minY + Math.random() * (WALK_BOUNDS.maxY - WALK_BOUNDS.minY);
        a = {
          petId: pet.id,
          x,
          y,
          dir: Math.random() < 0.5 ? 1 : -1,
          mode: 'idle',
          tx: x,
          ty: y,
          pose: 'sit',
          frame: 0,
          frameT: 0,
          waitT: 1 + Math.random() * 3,
          sick: false,
          asleep: false,
          baby: false,
          breedId: pet.breedId,
          name: pet.name,
          eatUntil: 0,
        };
        this.actors.push(a);
      }
      a.sick = pet.illnesses.length > 0;
      a.asleep = pet.asleep;
      a.baby = stageOf(pet) === 'baby';
      a.breedId = pet.breedId;
      a.name = pet.name;
    }
  }

  /** 让宠物跑去食盆边吃东西 */
  startEat(petId: string, nowMs: number, durationMs = 3600): void {
    const a = this.actors.find((x) => x.petId === petId);
    if (!a || a.asleep) return;
    a.eatUntil = nowMs + durationMs;
    a.tx = FOOD_SPOT.x;
    a.ty = FOOD_SPOT.y;
    a.mode = 'walk';
  }

  burst(petId: string, kind: Particle['kind'], n = 5): void {
    const a = this.actors.find((x) => x.petId === petId);
    if (!a) return;
    for (let i = 0; i < n; i++) {
      this.particles.push({
        kind,
        x: a.x + (Math.random() - 0.5) * 14,
        y: a.y - 22 - Math.random() * 6,
        vx: (Math.random() - 0.5) * 7,
        vy: kind === 'drop' ? 10 + Math.random() * 6 : -(8 + Math.random() * 8),
        life: 0,
        maxLife: 0.8 + Math.random() * 0.5,
      });
    }
  }

  update(dt: number, nowMs: number): void {
    // 睡眠宠物的床位分配
    const sleepers = this.actors.filter((a) => a.asleep);
    const slotOf = new Map<string, [number, number]>();
    sleepers.forEach((a, i) => {
      const slot = i < 2 ? BED_SLOTS[i] : RUG_SLOTS[Math.min(RUG_SLOTS.length - 1, i - 2)];
      slotOf.set(a.petId, slot);
    });

    for (const a of this.actors) {
      a.frameT += dt;
      if (a.asleep) {
        const [sx, sy] = slotOf.get(a.petId)!;
        const dx = sx - a.x;
        const dy = sy - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 2.5) {
          // 走向窝里睡觉
          this.moveTowards(a, sx, sy, dt, 30);
          a.pose = 'walk';
          if (a.frameT > 0.13) {
            a.frameT = 0;
            a.frame = (a.frame + 1) % 4;
          }
        } else {
          a.x = sx;
          a.y = sy;
          a.mode = 'sleep';
          a.pose = 'sleep';
          if (a.frameT > 0.75) {
            a.frameT = 0;
            a.frame = (a.frame + 1) % 2;
          }
        }
        continue;
      }
      // 醒了
      if (a.mode === 'sleep') {
        a.mode = 'idle';
        a.pose = 'sit';
        a.waitT = 1.5 + Math.random() * 2;
      }
      if (a.eatUntil > nowMs) {
        const dx = FOOD_SPOT.x - a.x;
        const dy = FOOD_SPOT.y - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 2) {
          this.moveTowards(a, FOOD_SPOT.x, FOOD_SPOT.y, dt, 34);
          a.pose = 'walk';
          if (a.frameT > 0.12) {
            a.frameT = 0;
            a.frame = (a.frame + 1) % 4;
          }
        } else {
          a.x = FOOD_SPOT.x;
          a.y = FOOD_SPOT.y;
          a.dir = -1;
          a.mode = 'eat';
          a.pose = 'sit';
          a.frame = Math.floor(nowMs / 260) % 2 === 0 ? 0 : 2;
        }
        continue;
      } else if (a.mode === 'eat') {
        a.mode = 'idle';
        a.waitT = 1 + Math.random() * 2;
      }
      if (a.mode === 'walk') {
        const dx = a.tx - a.x;
        const dy = a.ty - a.y;
        if (Math.hypot(dx, dy) <= 1.5) {
          a.mode = 'idle';
          a.pose = 'sit';
          a.waitT = 2.5 + Math.random() * 5;
        } else {
          this.moveTowards(a, a.tx, a.ty, dt, 19);
          a.pose = 'walk';
          if (a.frameT > 0.14) {
            a.frameT = 0;
            a.frame = (a.frame + 1) % 4;
          }
        }
      } else {
        // idle
        a.pose = 'sit';
        if (a.frameT > 0.42) {
          a.frameT = 0;
          a.frame = (a.frame + 1) % 4;
        }
        a.waitT -= dt;
        if (a.waitT <= 0) {
          const r = Math.random();
          if (r < 0.72) {
            a.tx = WALK_BOUNDS.minX + Math.random() * (WALK_BOUNDS.maxX - WALK_BOUNDS.minX);
            a.ty = WALK_BOUNDS.minY + Math.random() * (WALK_BOUNDS.maxY - WALK_BOUNDS.minY);
            a.mode = 'walk';
          } else if (r < 0.84) {
            // 去食盆旁边转一圈
            a.tx = FOOD_SPOT.x - 6 + Math.random() * 22;
            a.ty = FOOD_SPOT.y - 4 + Math.random() * 8;
            a.mode = 'walk';
          } else {
            a.dir = a.dir === 1 ? -1 : 1;
            a.waitT = 2 + Math.random() * 3;
          }
        }
      }
    }

    // 睡觉冒 Zzz
    this.zzzTimer += dt;
    if (this.zzzTimer > 1.1) {
      this.zzzTimer = 0;
      for (const a of this.actors) {
        if (a.mode === 'sleep') {
          this.particles.push({ kind: 'zzz', x: a.x + 6, y: a.y - 18, vx: 4, vy: -6, life: 0, maxLife: 2.2 });
        }
      }
    }

    // 粒子
    for (const p of this.particles) {
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'heart') p.vx += Math.sin(p.life * 6) * 6 * dt;
    }
    this.particles = this.particles.filter((p) => p.life < p.maxLife);
  }

  private moveTowards(a: Actor, tx: number, ty: number, dt: number, speed: number): void {
    const dx = tx - a.x;
    const dy = ty - a.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.001) return;
    const stepLen = Math.min(d, speed * dt);
    a.x += (dx / d) * stepLen;
    a.y += (dy / d) * stepLen;
    if (Math.abs(dx) > 1) a.dir = dx > 0 ? 1 : -1;
  }

  private getSprite(breedId: string, pose: Pose, frame: number, sick: boolean, asleep: boolean, mouthOpen: boolean, dir: 1 | -1): PixelCanvas {
    const key = `${breedId}|${pose}|${frame}|${sick ? 1 : 0}|${asleep ? 1 : 0}|${mouthOpen ? 1 : 0}|${dir}`;
    let spr = this.spriteCache.get(key);
    if (!spr) {
      const breed: BreedDef = BREEDS[breedId] ?? Object.values(BREEDS)[0];
      let s = renderPetPose(breed, pose, frame, { sick, asleep: pose === 'sleep' || asleep, mouthOpen });
      if (dir < 0) s = s.flipX();
      spr = s;
      this.spriteCache.set(key, spr);
      if (this.spriteCache.size > 400) {
        const first = this.spriteCache.keys().next().value;
        if (first) this.spriteCache.delete(first);
      }
    }
    return spr;
  }

  render(nowMs: number, simNow: number, opts: { envClean: number; hasFood: boolean }): void {
    this.frameCount++;
    // 背景：每 6 帧才重新应用一次昼夜（昼夜变化很慢），其余帧复制缓存
    if (this.frameCount % 6 === 1 || this.frameCount === 1) {
      this.base = renderRoomBase();
      drawRoomDynamic(this.base, { now: simNow, envClean: opts.envClean, hasFood: opts.hasFood, frame: Math.floor(performance.now() / 350) });
      drawClockHands(this.base, simNow);
      applyTimeOfDay(this.base, simNow);
    }
    this.buf.data.set(this.base.data);

    // 宠物按 y 排序绘制（靠前的盖住靠后的）
    const sorted = [...this.actors].sort((a, b) => a.y - b.y);
    for (const a of sorted) {
      // 影子
      const shadowRx = a.baby ? 7 : 9;
      this.buf.ellipse(Math.round(a.x), Math.round(a.y) - 1, shadowRx, 2.3, [50, 32, 24, 52]);
      const mouthOpen = a.mode === 'eat' && Math.floor(nowMs / 250) % 2 === 0;
      const spr = this.getSprite(a.breedId, a.pose, a.frame % 4, a.sick, a.pose === 'sleep', mouthOpen, a.dir);
      if (a.baby) {
        blitScaled(this.buf, spr, Math.round(a.x - 14), Math.round(a.y - 23), 0.78);
      } else {
        this.buf.blit(spr, Math.round(a.x - 18), Math.round(a.y - 30));
      }
      if (a.sick && a.pose !== 'sleep') {
        // 头顶的小汗珠 / 难受标记
        const bob = Math.sin(nowMs / 300 + a.x) > 0 ? 0 : 1;
        const hx = Math.round(a.x + 9);
        const hy = Math.round(a.y - 34 + bob);
        this.buf.set(hx, hy, '#8fd0f0');
        this.buf.set(hx + 1, hy, '#bfe6fa');
        this.buf.set(hx, hy + 1, '#6fb6e0');
        this.buf.set(hx + 1, hy + 1, '#8fd0f0');
      }
    }

    // 粒子
    for (const p of this.particles) {
      const k = 1 - p.life / p.maxLife;
      if (p.kind === 'heart') drawHeart(this.buf, Math.round(p.x), Math.round(p.y), k > 0.35 ? '#ff7f96' : '#ffb3c0');
      else if (p.kind === 'sparkle') drawSparkle(this.buf, Math.round(p.x), Math.round(p.y), k > 0.4 ? '#ffd75c' : '#fff0b8');
      else if (p.kind === 'zzz') drawZ(this.buf, Math.round(p.x + Math.sin(p.life * 3) * 2), Math.round(p.y), k > 0.3 ? '#fff7e6' : '#d8c9b0');
      else if (p.kind === 'drop') {
        this.buf.set(Math.round(p.x), Math.round(p.y), '#8fd0f0');
        this.buf.set(Math.round(p.x), Math.round(p.y) + 1, '#6fb6e0');
      }
    }

    // 输出：逻辑画布 → 离屏 → 放大
    this.offCtx.putImageData(new ImageData(new Uint8ClampedArray(this.buf.data), ROOM_W, ROOM_H), 0, 0);
    this.ctx.imageSmoothingEnabled = false;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.ctx.drawImage(this.off, 0, 0, ROOM_W, ROOM_H, 0, 0, ROOM_W * SCALE, ROOM_H * SCALE);
  }

  /** 点击命中检测：返回被点到的宠物 id（取最靠前的那只） */
  hitTest(clientX: number, clientY: number): string | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0) return null;
    const lx = ((clientX - rect.left) / rect.width) * ROOM_W;
    const ly = ((clientY - rect.top) / rect.height) * ROOM_H;
    let best: Actor | null = null;
    for (const a of this.actors) {
      const halfW = a.baby ? 11 : 15;
      const top = a.y - (a.baby ? 24 : 28);
      if (lx >= a.x - halfW && lx <= a.x + halfW && ly >= top && ly <= a.y + 3) {
        if (!best || a.y > best.y) best = a;
      }
    }
    return best ? best.petId : null;
  }

  /** 宠物在屏幕上的位置（用于定位气泡和动作轮盘） */
  actorClientPos(petId: string): { x: number; y: number; w: number } | null {
    const a = this.actors.find((x) => x.petId === petId);
    if (!a) return null;
    const rect = this.canvas.getBoundingClientRect();
    const sx = rect.width / ROOM_W;
    const sy = rect.height / ROOM_H;
    return { x: rect.left + a.x * sx, y: rect.top + a.y * sy, w: rect.width };
  }

  hasActor(petId: string): boolean {
    return this.actors.some((a) => a.petId === petId);
  }
}

function blitScaled(dst: PixelCanvas, src: PixelCanvas, dx: number, dy: number, scale: number): void {
  const w = Math.round(src.w * scale);
  const h = Math.round(src.h * scale);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(src.h - 1, Math.floor(y / scale));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(src.w - 1, Math.floor(x / scale));
      const i = (sy * src.w + sx) * 4;
      if (src.data[i + 3] === 0) continue;
      dst.set(dx + x, dy + y, [src.data[i], src.data[i + 1], src.data[i + 2], src.data[i + 3]]);
    }
  }
}

function drawHeart(pc: PixelCanvas, x: number, y: number, col: string): void {
  const rows = ['.X.X.', 'XXXXX', 'XXXXX', '.XXX.', '..X..'];
  for (let j = 0; j < rows.length; j++) for (let i = 0; i < 5; i++) if (rows[j][i] === 'X') pc.set(x - 2 + i, y - 3 + j, col);
}

function drawSparkle(pc: PixelCanvas, x: number, y: number, col: string): void {
  pc.set(x, y - 2, col);
  pc.set(x, y + 2, col);
  pc.set(x - 2, y, col);
  pc.set(x + 2, y, col);
  pc.set(x, y, '#ffffff');
  pc.set(x - 1, y, col);
  pc.set(x + 1, y, col);
  pc.set(x, y - 1, col);
  pc.set(x, y + 1, col);
}

function drawZ(pc: PixelCanvas, x: number, y: number, col: string): void {
  const rows = ['XXX', '..X', '.X.', 'X..', 'XXX'];
  for (let j = 0; j < rows.length; j++) {
    for (let i = 0; i < 3; i++) {
      if (rows[j][i] === 'X') {
        pc.set(x + i, y + j, col);
        pc.set(x + i + 1, y + j + 1, '#3b2a21');
      }
    }
  }
  // 重画一遍让字压住阴影
  for (let j = 0; j < rows.length; j++) {
    for (let i = 0; i < 3; i++) if (rows[j][i] === 'X') pc.set(x + i, y + j, col);
  }
}

