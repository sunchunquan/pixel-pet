import type { Pet, OwnerLookId, BreedDef } from '../core/types';
import { BREEDS } from '../core/data';
import { stageOf } from '../core/sim';
import { OWNER_IDLE_RETURN_MS, OWNER_KEY_SPEED, OWNER_PET_STOP_DIST, OWNER_WALK_SPEED, OWNER_WALK_TIMEOUT_MS } from '../core/owner';
import { renderPetPose, type Pose } from './petSprite';
import {
  ROOM_W,
  ROOM_H,
  renderRoomBase,
  drawRoomDynamic,
  drawClockHands,
  applyTimeOfDay,
  drawSofaFront,
  drawSofaDirt,
  SOFA,
  SOFA_OWNER_SLOT,
  SOFA_PET_SLOTS,
  FOOD_SPOT,
} from './room';
import { PixelCanvas } from './pixel';
import { OWNER_FOOT_Y, type OwnerSpriteMap } from './ownerSprites';

const SCALE = 2; // 画布内部分辨率 = 逻辑像素 × 2
const WALK_BOUNDS = { minX: 18, maxX: 162, minY: 194, maxY: 236 };
const OWNER_BOUNDS = { minX: 12, maxX: 168, minY: 192, maxY: 247 };
/** 地板上的宠物 / 主人要绕开左下角沙发（沙发前沿 y>=245 那条窄道可以走） */
const SOFA_KEEP_OUT = { x: 59, yMin: 197.5, yMax: 245 };
const BED_SLOTS: [number, number][] = [
  [137, 185],
  [157, 184],
];
const RUG_SLOTS: [number, number][] = [
  [68, 206],
  [94, 201],
  [114, 212],
  [76, 222],
];
/** 走到沙发正前方（跳上/跳下沙发的中转点）的脚底 y */
const SOFA_FRONT_EDGE_Y = 247;

type Mode = 'idle' | 'walk' | 'sleep' | 'eat' | 'sofa';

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
  /** 当前占用的沙发窝位（-1 = 不在沙发上） */
  sofaSlot: number;
  /** 正打算去窝的沙发位（-1 = 没有） */
  cuddleSlot: number;
  /** 从沙发/窝下来时先走到沙发前沿 */
  leaving: boolean;
  /** 跳上沙发的起跳进度 0..1 */
  hopT: number;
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

/** 主人走到位后要结算的事 */
export type OwnerArriveCmd = { kind: 'pet'; petId: string; actId: string } | { kind: 'sofaWipe' } | { kind: 'sofaSit' };
export interface OwnerArriveResult {
  ok: boolean;
  /** 到位结算后播放的演出时长（毫秒），失败不演出 */
  actMs?: number;
}

type OwnerTarget =
  | { kind: 'point'; x: number; y: number }
  | { kind: 'pet'; petId: string; actId: string }
  | { kind: 'sofaFront'; then: 'sit' | 'wipe' }
  | { kind: 'free' };

export type OwnerMode = 'sit' | 'idle' | 'walk' | 'act';

export interface OwnerActor {
  x: number;
  y: number;
  dir: 1 | -1;
  mode: OwnerMode;
  target: OwnerTarget | null;
  actId: string | null;
  actPetId: string | null;
  actStart: number;
  actEnd: number;
  actDir: 1 | -1;
  idleT: number;
  frameT: number;
  frame: number;
  walkStart: number;
  look: OwnerLookId;
}

function clampNum(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** 地板宠物可走范围：绕开左下角沙发 */
function clampPetWalk(x: number, y: number): [number, number] {
  let nx = clampNum(x, WALK_BOUNDS.minX, WALK_BOUNDS.maxX);
  // y 上限放到沙发前沿：宠物要能走到沙发正前方再跳上去（平时闲逛的目标仍在 WALK_BOUNDS 内）
  const ny = clampNum(y, WALK_BOUNDS.minY, SOFA_FRONT_EDGE_Y);
  if (ny > SOFA_KEEP_OUT.yMin && ny < SOFA_KEEP_OUT.yMax && nx < SOFA_KEEP_OUT.x) nx = SOFA_KEEP_OUT.x;
  return [nx, ny];
}

/** 主人在房间地板上的位置约束（不能穿过沙发） */
function resolveOwnerPos(ox: number, oy: number, nx: number, ny: number): [number, number] {
  const cx = clampNum(nx, OWNER_BOUNDS.minX, OWNER_BOUNDS.maxX);
  const cy = clampNum(ny, OWNER_BOUNDS.minY, OWNER_BOUNDS.maxY);
  const blocked = (x: number, y: number) => x < SOFA_KEEP_OUT.x && y < SOFA_KEEP_OUT.yMax && y > SOFA_KEEP_OUT.yMin;
  if (!blocked(cx, cy)) return [cx, cy];
  if (!blocked(ox, cy)) return [ox, cy];
  if (!blocked(cx, oy)) return [cx, oy];
  return [ox, oy];
}

export class RoomEngine {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private off: HTMLCanvasElement;
  private offCtx: CanvasRenderingContext2D;
  private base: PixelCanvas;
  private buf: PixelCanvas;
  private sofaFrontLayer: PixelCanvas;
  actors: Actor[] = [];
  particles: Particle[] = [];
  owner: OwnerActor;
  /** 弹层 / 轮盘 / 沙发菜单 / 小游戏打开时暂停“25 秒自动回沙发”的计时 */
  idlePaused = false;
  onOwnerArrive: ((cmd: OwnerArriveCmd) => OwnerArriveResult | null) | null = null;
  onOwnerSitChange: ((sitting: boolean) => void) | null = null;
  private ownerSprites: OwnerSpriteMap | null = null;
  private ownerCache = new Map<string, PixelCanvas>();
  private keyDir = { x: 0, y: 0 };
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
    this.sofaFrontLayer = new PixelCanvas(ROOM_W, ROOM_H);
    drawSofaFront(this.sofaFrontLayer);
    this.owner = {
      x: SOFA_OWNER_SLOT[0],
      y: SOFA_OWNER_SLOT[1],
      dir: 1,
      mode: 'sit',
      target: null,
      actId: null,
      actPetId: null,
      actStart: 0,
      actEnd: 0,
      actDir: 1,
      idleT: 0,
      frameT: 0,
      frame: 0,
      walkStart: 0,
      look: 'orange',
    };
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

  // ============================================================
  // 主人：资源 / 外观 / 状态
  // ============================================================

  setOwnerSprites(map: OwnerSpriteMap | null): void {
    this.ownerSprites = map;
    this.ownerCache.clear();
  }

  setOwnerLook(look: OwnerLookId): void {
    this.owner.look = look;
  }

  get ownerSitting(): boolean {
    return this.owner.mode === 'sit';
  }

  private setSitting(sitting: boolean): void {
    if (this.onOwnerSitChange) this.onOwnerSitChange(sitting);
  }

  /** 离线重放 / 读档 / 重开：主人直接坐回沙发 */
  forceSit(): void {
    const o = this.owner;
    o.x = SOFA_OWNER_SLOT[0];
    o.y = SOFA_OWNER_SLOT[1];
    o.dir = 1;
    o.mode = 'sit';
    o.target = null;
    o.actId = null;
    o.actPetId = null;
    o.idleT = 0;
    o.frame = 0;
    o.frameT = 0;
    this.setSitting(true);
  }

  /** 坐下（已经在沙发前就直接坐，否则先走过去） */
  commandSofaSit(now = Date.now()): boolean {
    const o = this.owner;
    if (o.mode === 'act' || o.mode === 'sit') return false;
    if (this.atSofaFront()) {
      this.sitDown();
      return true;
    }
    o.target = { kind: 'sofaFront', then: 'sit' };
    o.mode = 'walk';
    o.idleT = 0;
    o.walkStart = now;
    return true;
  }

  /** 起身：从沙发站到沙发前 */
  ownerStand(): boolean {
    const o = this.owner;
    if (o.mode !== 'sit') return false;
    o.x = SOFA.frontX;
    o.y = SOFA.frontFootY;
    o.dir = 1;
    o.mode = 'idle';
    o.target = null;
    o.idleT = 0;
    o.frame = 0;
    o.frameT = 0;
    this.setSitting(false);
    return true;
  }

  /** 点地板：走过去 */
  moveTo(x: number, y: number, now = Date.now()): boolean {
    const o = this.owner;
    if (o.mode === 'act') return false;
    this.standUpIfSitting();
    let tx = clampNum(x, OWNER_BOUNDS.minX, OWNER_BOUNDS.maxX);
    let ty = clampNum(y, OWNER_BOUNDS.minY, OWNER_BOUNDS.maxY);
    if (tx < SOFA_KEEP_OUT.x && ty < SOFA_KEEP_OUT.yMax) ty = SOFA.frontFootY;
    o.target = { kind: 'point', x: tx, y: ty };
    o.mode = 'walk';
    o.idleT = 0;
    o.walkStart = now;
    return true;
  }

  /** 点宠物选了动作：主人走过去，到位后才结算（已在停靠距离内则原地结算） */
  commandPetAction(petId: string, actId: string, now = Date.now()): boolean {
    const o = this.owner;
    if (o.mode === 'act') return false;
    const pet = this.actors.find((a) => a.petId === petId);
    if (!pet) return false;
    this.standUpIfSitting();
    o.dir = pet.x >= o.x ? 1 : -1;
    if (Math.hypot(pet.x - o.x, pet.y - o.y) <= OWNER_PET_STOP_DIST + 0.5) {
      o.mode = 'idle';
      o.target = null;
      o.idleT = 0;
      this.arriveAt({ kind: 'pet', petId, actId }, now);
      return true;
    }
    o.target = { kind: 'pet', petId, actId };
    o.mode = 'walk';
    o.idleT = 0;
    o.walkStart = now;
    return true;
  }

  /** 擦沙发：走到沙发前，到位后结算并演出 1.2s */
  commandSofaWipe(now = Date.now()): boolean {
    const o = this.owner;
    if (o.mode === 'act') return false;
    this.standUpIfSitting();
    if (this.atSofaFront()) {
      o.dir = -1;
      o.target = null;
      this.arriveAt({ kind: 'sofaWipe' }, now);
      return true;
    }
    o.target = { kind: 'sofaFront', then: 'wipe' };
    o.mode = 'walk';
    o.idleT = 0;
    o.walkStart = now;
    return true;
  }

  /** 键盘 / WASD：持续按住时每帧移动，松开回到 idle */
  setKeyDir(x: number, y: number): void {
    this.keyDir.x = x;
    this.keyDir.y = y;
    const o = this.owner;
    if (x === 0 && y === 0) {
      if (o.mode === 'walk' && o.target?.kind === 'free') {
        o.mode = 'idle';
        o.target = null;
        o.idleT = 0;
      }
      return;
    }
    if (o.mode === 'act') return; // 演出不可打断，演完再动
    this.standUpIfSitting();
    if (o.target?.kind !== 'free') {
      o.target = { kind: 'free' };
      o.idleT = 0;
    }
    o.mode = 'walk';
  }

  private standUpIfSitting(): void {
    const o = this.owner;
    if (o.mode !== 'sit') return;
    o.x = SOFA.frontX;
    o.y = SOFA.frontFootY;
    o.mode = 'idle';
    o.target = null;
    o.idleT = 0;
    o.frame = 0;
    o.frameT = 0;
    this.setSitting(false);
  }

  private atSofaFront(): boolean {
    return Math.hypot(this.owner.x - SOFA.frontX, this.owner.y - SOFA.frontFootY) < 2.5;
  }

  private sitDown(): void {
    const o = this.owner;
    o.x = SOFA_OWNER_SLOT[0];
    o.y = SOFA_OWNER_SLOT[1];
    o.dir = 1;
    o.mode = 'sit';
    o.target = null;
    o.idleT = 0;
    o.frame = 0;
    o.frameT = 0;
    this.setSitting(true);
  }

  private arriveAt(cmd: OwnerArriveCmd, nowMs: number): void {
    const o = this.owner;
    if (cmd.kind === 'sofaSit') {
      this.sitDown();
      return;
    }
    const res = this.onOwnerArrive ? this.onOwnerArrive(cmd) : null;
    if (!res || !res.ok) {
      o.mode = 'idle';
      o.target = null;
      o.idleT = 0;
      o.actId = null;
      o.actPetId = null;
      return;
    }
    const ms = res.actMs ?? 900;
    o.mode = 'act';
    o.actId = cmd.kind === 'pet' ? cmd.actId : 'sofaWipe';
    o.actPetId = cmd.kind === 'pet' ? cmd.petId : null;
    o.actStart = nowMs;
    o.actEnd = nowMs + ms;
    o.actDir = cmd.kind === 'sofaWipe' ? -1 : o.dir;
    o.idleT = 0;
    o.frame = 0;
    o.frameT = 0;
  }

  // ============================================================
  // 宠物同步与行为
  // ============================================================

  /** 把模拟状态同步到房间里的角色 */
  sync(pets: Pet[], nowMs: number): void {
    const home = pets.filter((p) => p.status === 'home');
    const ids = new Set(home.map((p) => p.id));
    this.actors = this.actors.filter((a) => ids.has(a.petId));
    for (const pet of home) {
      let a = this.actors.find((x) => x.petId === pet.id);
      if (!a) {
        const x = WALK_BOUNDS.minX + 30 + Math.random() * (WALK_BOUNDS.maxX - WALK_BOUNDS.minX - 44);
        const y = WALK_BOUNDS.minY + Math.random() * (WALK_BOUNDS.maxY - WALK_BOUNDS.minY);
        const [sx, sy] = clampPetWalk(x, y);
        a = {
          petId: pet.id,
          x: sx,
          y: sy,
          dir: Math.random() < 0.5 ? 1 : -1,
          mode: 'idle',
          tx: sx,
          ty: sy,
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
          sofaSlot: -1,
          cuddleSlot: -1,
          leaving: false,
          hopT: 1,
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
    if (a.sofaSlot >= 0 || a.mode === 'sofa') {
      // 先跳下沙发走到前沿，再跑去吃饭
      a.sofaSlot = -1;
      a.cuddleSlot = -1;
      a.leaving = true;
      a.tx = a.x;
      a.ty = SOFA_FRONT_EDGE_Y;
      a.mode = 'walk';
      a.pose = 'walk';
      return;
    }
    a.tx = FOOD_SPOT.x;
    a.ty = FOOD_SPOT.y;
    a.mode = 'walk';
  }

  burst(petId: string, kind: Particle['kind'], n = 5): void {
    const a = this.actors.find((x) => x.petId === petId);
    if (!a) return;
    this.burstAt(a.x, a.y - 22, kind, n);
  }

  /** 在房间某个逻辑坐标处撒粒子（比如擦沙发时） */
  burstAt(x: number, y: number, kind: Particle['kind'], n = 5): void {
    for (let i = 0; i < n; i++) {
      this.particles.push({
        kind,
        x: x + (Math.random() - 0.5) * 14,
        y: y - Math.random() * 6,
        vx: (Math.random() - 0.5) * 7,
        vy: kind === 'drop' ? 10 + Math.random() * 6 : -(8 + Math.random() * 8),
        life: 0,
        maxLife: 0.8 + Math.random() * 0.5,
      });
    }
  }

  update(dt: number, nowMs: number): void {
    // 睡眠宠物的床位分配：2 个窝 → 2 个沙发角 → 地毯
    const sleepers = this.actors.filter((a) => a.asleep);
    const slotOf = new Map<string, { x: number; y: number; sofa: number }>();
    let sofaSleepMask = 0;
    sleepers.forEach((a, i) => {
      if (i < 2) slotOf.set(a.petId, { x: BED_SLOTS[i][0], y: BED_SLOTS[i][1], sofa: -1 });
      else if (i < 4) {
        const idx = i - 2;
        sofaSleepMask |= 1 << idx;
        slotOf.set(a.petId, { x: SOFA_PET_SLOTS[idx][0], y: SOFA_PET_SLOTS[idx][1], sofa: idx });
      } else {
        const r = RUG_SLOTS[Math.min(RUG_SLOTS.length - 1, i - 4)];
        slotOf.set(a.petId, { x: r[0], y: r[1], sofa: -1 });
      }
    });
    const ownerSitting = this.owner.mode === 'sit';
    // 已被“窝沙发”的宠物（或正走向沙发的）占着的窝位
    const cuddleUsed = new Set<number>();
    for (const a of this.actors) {
      if (a.asleep) continue;
      if (a.mode === 'sofa' && a.sofaSlot >= 0) cuddleUsed.add(a.sofaSlot);
      else if (a.cuddleSlot >= 0) cuddleUsed.add(a.cuddleSlot);
    }

    for (const a of this.actors) {
      a.frameT += dt;
      if (a.sofaSlot >= 0 && a.hopT < 1) a.hopT = Math.min(1, a.hopT + dt * 4.5);
      // 主人起身了：还在半路想去窝沙发的宠物就别去了
      if (a.cuddleSlot >= 0 && !ownerSitting) a.cuddleSlot = -1;

      if (a.asleep) {
        const sl = slotOf.get(a.petId)!;
        if (sl.sofa >= 0 && a.sofaSlot !== sl.sofa) {
          // 要跳上沙发睡：先走到沙发正前方，再跳上去
          if (Math.hypot(a.x - sl.x, a.y - SOFA_FRONT_EDGE_Y) > 2.2) {
            this.moveTowards(a, sl.x, SOFA_FRONT_EDGE_Y, dt, 30);
            a.pose = 'walk';
            if (a.frameT > 0.13) {
              a.frameT = 0;
              a.frame = (a.frame + 1) % 4;
            }
            continue;
          }
          a.sofaSlot = sl.sofa;
          a.cuddleSlot = -1;
          a.leaving = false;
          a.x = sl.x;
          a.y = sl.y;
          a.hopT = 0;
          a.mode = 'sleep';
          a.pose = 'sleep';
          continue;
        }
        if (sl.sofa < 0 && a.sofaSlot >= 0) {
          // 窝位变了：先从沙发上下来
          a.sofaSlot = -1;
          a.y = SOFA_FRONT_EDGE_Y;
          a.hopT = 1;
        }
        const dx = sl.x - a.x;
        const dy = sl.y - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 2.5) {
          // 走向窝里睡觉
          this.moveTowards(a, sl.x, sl.y, dt, 30);
          a.pose = 'walk';
          if (a.frameT > 0.13) {
            a.frameT = 0;
            a.frame = (a.frame + 1) % 4;
          }
        } else {
          a.x = sl.x;
          a.y = sl.y;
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
        if (a.sofaSlot >= 0) {
          // 从沙发上跳下来
          a.sofaSlot = -1;
          a.cuddleSlot = -1;
          a.leaving = true;
          a.tx = a.x;
          a.ty = SOFA_FRONT_EDGE_Y;
          a.mode = 'walk';
          a.pose = 'walk';
        } else {
          a.mode = 'idle';
          a.pose = 'sit';
          a.waitT = 1.5 + Math.random() * 2;
        }
      }

      // 醒着窝在主人旁边的沙发位上
      if (a.mode === 'sofa') {
        const slotTakenBySleeper = a.sofaSlot >= 0 && (sofaSleepMask & (1 << a.sofaSlot)) !== 0;
        if (!ownerSitting || slotTakenBySleeper || a.eatUntil > nowMs || a.sick) {
          a.sofaSlot = -1;
          a.cuddleSlot = -1;
          a.leaving = true;
          a.tx = a.x;
          a.ty = SOFA_FRONT_EDGE_Y;
          a.mode = 'walk';
          a.pose = 'walk';
        } else {
          a.pose = 'sit';
          if (a.frameT > 0.42) {
            a.frameT = 0;
            a.frame = (a.frame + 1) % 4;
          }
          continue;
        }
      }

      if (a.eatUntil > nowMs) {
        if (a.leaving) {
          // 先从沙发前沿下来
          if (Math.hypot(a.x - a.tx, a.y - a.ty) > 2) {
            this.moveTowards(a, a.tx, a.ty, dt, 34);
            a.pose = 'walk';
            if (a.frameT > 0.12) {
              a.frameT = 0;
              a.frame = (a.frame + 1) % 4;
            }
            continue;
          }
          a.leaving = false;
        }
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
          if (a.cuddleSlot >= 0) {
            // 走到沙发前了：跳上去窝在主人旁边
            const idx = a.cuddleSlot;
            a.cuddleSlot = -1;
            a.sofaSlot = idx;
            a.x = SOFA_PET_SLOTS[idx][0];
            a.y = SOFA_PET_SLOTS[idx][1];
            a.hopT = 0;
            a.mode = 'sofa';
            a.pose = 'sit';
            a.frame = 0;
            a.frameT = 0;
          } else {
            a.mode = 'idle';
            a.pose = 'sit';
            a.waitT = 2.5 + Math.random() * 5;
            a.leaving = false;
          }
        } else {
          this.moveTowards(a, a.tx, a.ty, dt, 19);
          a.pose = 'walk';
          if (a.frameT > 0.14) {
            a.frameT = 0;
            a.frame = (a.frame + 1) % 4;
          }
        }
      } else {
        // idle：主人坐在沙发上时，偶尔自己跑去窝在旁边
        if (ownerSitting && a.cuddleSlot < 0 && !a.sick && !a.leaving) {
          const free: number[] = [];
          for (const idx of [0, 1]) {
            if ((sofaSleepMask & (1 << idx)) === 0 && !cuddleUsed.has(idx)) free.push(idx);
          }
          if (free.length && Math.random() < dt * 0.07) {
            const idx = free[Math.floor(Math.random() * free.length)];
            cuddleUsed.add(idx);
            a.cuddleSlot = idx;
            a.tx = SOFA_PET_SLOTS[idx][0];
            a.ty = SOFA_FRONT_EDGE_Y;
            a.mode = 'walk';
            a.pose = 'walk';
            continue;
          }
        }
        a.pose = 'sit';
        if (a.frameT > 0.42) {
          a.frameT = 0;
          a.frame = (a.frame + 1) % 4;
        }
        a.waitT -= dt;
        if (a.waitT <= 0) {
          const r = Math.random();
          if (r < 0.72) {
            const [wx, wy] = clampPetWalk(
              WALK_BOUNDS.minX + Math.random() * (WALK_BOUNDS.maxX - WALK_BOUNDS.minX),
              WALK_BOUNDS.minY + Math.random() * (WALK_BOUNDS.maxY - WALK_BOUNDS.minY),
            );
            a.tx = wx;
            a.ty = wy;
            a.mode = 'walk';
          } else if (r < 0.84) {
            // 去食盆旁边转一圈
            a.tx = FOOD_SPOT.x - 18 + Math.random() * 30;
            a.ty = FOOD_SPOT.y - 12 + Math.random() * 8;
            a.mode = 'walk';
          } else {
            a.dir = a.dir === 1 ? -1 : 1;
            a.waitT = 2 + Math.random() * 3;
          }
        }
      }
    }

    this.updateOwner(dt, nowMs);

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

  private updateOwner(dt: number, nowMs: number): void {
    const o = this.owner;
    if (o.mode === 'act') {
      o.frameT += dt;
      if (o.frameT > 0.13) {
        o.frameT = 0;
        o.frame = (o.frame + 1) % 4;
      }
      if (nowMs >= o.actEnd) {
        const petId = o.actPetId;
        o.mode = 'idle';
        o.target = null;
        o.actId = null;
        o.actPetId = null;
        o.idleT = 0;
        if (petId) {
          const a = this.actors.find((x) => x.petId === petId);
          if (a) o.dir = a.x >= o.x ? 1 : -1;
        }
      }
      return;
    }

    // 键盘 / WASD 自由移动
    if ((this.keyDir.x !== 0 || this.keyDir.y !== 0) && o.mode !== 'sit') {
      const len = Math.hypot(this.keyDir.x, this.keyDir.y) || 1;
      const [rx, ry] = resolveOwnerPos(o.x, o.y, o.x + (this.keyDir.x / len) * OWNER_KEY_SPEED * dt, o.y + (this.keyDir.y / len) * OWNER_KEY_SPEED * dt);
      o.x = rx;
      o.y = ry;
      if (this.keyDir.x !== 0) o.dir = this.keyDir.x > 0 ? 1 : -1;
      o.mode = 'walk';
      o.target = { kind: 'free' };
      o.idleT = 0;
      o.frameT += dt;
      if (o.frameT > 0.18) {
        o.frameT = 0;
        o.frame = (o.frame + 1) % 4;
      }
      return;
    }

    if (o.mode === 'walk' && o.target) {
      const t = o.target;
      if (t.kind === 'free') {
        o.mode = 'idle';
        o.target = null;
        return;
      }
      if (t.kind === 'pet') {
        const pet = this.actors.find((a) => a.petId === t.petId);
        if (!pet) {
          o.mode = 'idle';
          o.target = null;
          o.idleT = 0;
          return;
        }
        const d = Math.hypot(pet.x - o.x, pet.y - o.y);
        let arrived = d <= OWNER_PET_STOP_DIST + 0.5;
        if (!arrived) {
          const k = (d - OWNER_PET_STOP_DIST) / d;
          const gx = o.x + (pet.x - o.x) * k;
          const gy = o.y + (pet.y - o.y) * k;
          const gd = Math.hypot(gx - o.x, gy - o.y);
          const step = Math.min(gd, OWNER_WALK_SPEED * dt);
          const [nx, ny] = resolveOwnerPos(o.x, o.y, o.x + ((gx - o.x) / gd) * step, o.y + ((gy - o.y) / gd) * step);
          o.x = nx;
          o.y = ny;
          o.dir = pet.x >= o.x ? 1 : -1;
          if (Math.hypot(pet.x - o.x, pet.y - o.y) <= OWNER_PET_STOP_DIST + 0.5) arrived = true;
          if (!arrived && nowMs - o.walkStart >= OWNER_WALK_TIMEOUT_MS) {
            // 6 秒还没到位：直接吸附到停靠点
            const d2 = Math.hypot(pet.x - o.x, pet.y - o.y);
            if (d2 > OWNER_PET_STOP_DIST) {
              const kk = (d2 - OWNER_PET_STOP_DIST) / d2;
              const [sx, sy] = resolveOwnerPos(o.x, o.y, o.x + (pet.x - o.x) * kk, o.y + (pet.y - o.y) * kk);
              o.x = sx;
              o.y = sy;
            }
            o.dir = pet.x >= o.x ? 1 : -1;
            arrived = true;
          }
        }
        if (!arrived) {
          o.frameT += dt;
          if (o.frameT > 0.18) {
            o.frameT = 0;
            o.frame = (o.frame + 1) % 4;
          }
          return;
        }
        o.target = null;
        this.arriveAt({ kind: 'pet', petId: t.petId, actId: t.actId }, nowMs);
        return;
      }
      // point / sofaFront
      const tx = t.kind === 'point' ? t.x : SOFA.frontX;
      const ty = t.kind === 'point' ? t.y : SOFA.frontFootY;
      const d = Math.hypot(tx - o.x, ty - o.y);
      let arrived = d <= 1.2;
      if (!arrived) {
        const step = Math.min(d, OWNER_WALK_SPEED * dt);
        const [nx, ny] = resolveOwnerPos(o.x, o.y, o.x + ((tx - o.x) / d) * step, o.y + ((ty - o.y) / d) * step);
        o.x = nx;
        o.y = ny;
        if (Math.abs(tx - o.x) > 0.8) o.dir = tx > o.x ? 1 : -1;
        if (Math.hypot(tx - o.x, ty - o.y) <= 1.2) arrived = true;
      }
      if (!arrived) {
        o.frameT += dt;
        if (o.frameT > 0.18) {
          o.frameT = 0;
          o.frame = (o.frame + 1) % 4;
        }
        return;
      }
      o.target = null;
      if (t.kind === 'sofaFront') {
        if (t.then === 'sit') this.sitDown();
        else {
          o.dir = -1;
          this.arriveAt({ kind: 'sofaWipe' }, nowMs);
        }
      } else {
        o.mode = 'idle';
        o.idleT = 0;
      }
      return;
    }

    if (o.mode === 'idle') {
      o.frameT += dt;
      if (o.frameT > 0.26) {
        o.frameT = 0;
        o.frame = (o.frame + 1) % 4;
      }
      if (!this.idlePaused) {
        o.idleT += dt * 1000;
        if (o.idleT >= OWNER_IDLE_RETURN_MS) this.commandSofaSit(nowMs);
      }
      return;
    }

    // sit：坐在沙发上（轻微呼吸 + 待机帧）
    o.frameT += dt;
    if (o.frameT > 0.26) {
      o.frameT = 0;
      o.frame = (o.frame + 1) % 4;
    }
  }

  private moveTowards(a: Actor, tx: number, ty: number, dt: number, speed: number): void {
    const dx = tx - a.x;
    const dy = ty - a.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.001) return;
    const stepLen = Math.min(d, speed * dt);
    const [nx, ny] = clampPetWalk(a.x + (dx / d) * stepLen, a.y + (dy / d) * stepLen);
    a.x = nx;
    a.y = ny;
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

  private getOwnerSprite(look: OwnerLookId, strip: 'stand' | 'idle' | 'walk', frame: number, dir: 1 | -1): PixelCanvas | null {
    const set = this.ownerSprites?.[look];
    if (!set) return null;
    const key = `${look}|${strip}|${frame}|${dir}`;
    let spr = this.ownerCache.get(key);
    if (!spr) {
      const frames = strip === 'stand' ? [set.stand] : set[strip];
      let s = frames[((frame % frames.length) + frames.length) % frames.length];
      if (dir < 0) s = s.flipX();
      spr = s;
      this.ownerCache.set(key, spr);
    }
    return spr;
  }

  private drawPet(a: Actor, nowMs: number): void {
    const onSofa = a.sofaSlot >= 0 || a.mode === 'sofa';
    const hopOff = a.sofaSlot >= 0 && a.hopT < 1 ? Math.round((1 - a.hopT) * 12) : 0;
    if (!onSofa) {
      // 影子
      const shadowRx = a.baby ? 7 : 9;
      this.buf.ellipse(Math.round(a.x), Math.round(a.y) - 1, shadowRx, 2.3, [50, 32, 24, 52]);
    }
    const mouthOpen = a.mode === 'eat' && Math.floor(nowMs / 250) % 2 === 0;
    const spr = this.getSprite(a.breedId, a.pose, a.frame % 4, a.sick, a.pose === 'sleep', mouthOpen, a.dir);
    if (a.baby) {
      blitScaled(this.buf, spr, Math.round(a.x - 14), Math.round(a.y - 23) + hopOff, 0.78);
    } else {
      this.buf.blit(spr, Math.round(a.x - 18), Math.round(a.y - 30) + hopOff);
    }
    if (a.sick && a.pose !== 'sleep') {
      // 头顶的小汗珠 / 难受标记
      const bob = Math.sin(nowMs / 300 + a.x) > 0 ? 0 : 1;
      const hx = Math.round(a.x + 9);
      const hy = Math.round(a.y - 34 + bob) + hopOff;
      this.buf.set(hx, hy, '#8fd0f0');
      this.buf.set(hx + 1, hy, '#bfe6fa');
      this.buf.set(hx, hy + 1, '#6fb6e0');
      this.buf.set(hx + 1, hy + 1, '#8fd0f0');
    }
  }

  private drawOwner(nowMs: number): void {
    const o = this.owner;
    const set = this.ownerSprites?.[o.look];
    if (!set) return;
    const sitting = o.mode === 'sit';
    if (!sitting) {
      this.buf.ellipse(Math.round(o.x), Math.round(o.y) - 1, 10, 2.6, [50, 32, 24, 52]);
    }
    let strip: 'idle' | 'walk' = 'idle';
    let bobX = 0;
    let bobY = 0;
    if (o.mode === 'walk') {
      strip = 'walk';
    } else {
      strip = 'idle';
      if (o.mode === 'act') {
        // 演出：朝目标方向轻轻前倾 1–2px，配合更快的手部帧
        const t = clampNum((nowMs - o.actStart) / Math.max(1, o.actEnd - o.actStart), 0, 1);
        bobX = Math.round(Math.sin(t * Math.PI) * 2) * o.actDir;
        bobY = Math.sin(nowMs / 180) > 0 ? -1 : 0;
      } else {
        // 待机 / 坐着：1px 呼吸浮动（别太静）
        bobY = Math.sin(nowMs / 520) > 0 ? -1 : 0;
      }
    }
    const spr = this.getOwnerSprite(o.look, strip, o.frame, o.dir);
    if (!spr) return;
    this.buf.blit(spr, Math.round(o.x + bobX) - 24, Math.round(o.y + bobY) - OWNER_FOOT_Y);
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

    // 宠物、主人、沙发前半层按脚底 y 排序绘制（靠前的盖住靠后的）
    const items: { y: number; draw: () => void }[] = [];
    for (const a of this.actors) items.push({ y: a.y, draw: () => this.drawPet(a, nowMs) });
    items.push({ y: this.owner.y, draw: () => this.drawOwner(nowMs) });
    items.push({
      y: SOFA.bottomY,
      draw: () => {
        this.buf.blit(this.sofaFrontLayer, 0, 0);
        drawSofaDirt(this.buf, opts.envClean, simNow);
      },
    });
    items.sort((p, q) => p.y - q.y);
    for (const it of items) it.draw();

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

  /** 屏幕坐标 → 房间逻辑坐标 */
  clientToLogic(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / Math.max(1, rect.width)) * ROOM_W,
      y: ((clientY - rect.top) / Math.max(1, rect.height)) * ROOM_H,
    };
  }

  /** 房间逻辑坐标 → 屏幕坐标（用于定位气泡、小菜单） */
  roomToClient(x: number, y: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return { x: rect.left + (x / ROOM_W) * rect.width, y: rect.top + (y / ROOM_H) * rect.height };
  }

  /** 点击命中检测：返回被点到的宠物 id（取最靠前的那只） */
  hitTest(clientX: number, clientY: number): string | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0) return null;
    const { x: lx, y: ly } = this.clientToLogic(clientX, clientY);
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

  /** 是否点到了左下角的沙发 */
  hitSofa(clientX: number, clientY: number): boolean {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0) return false;
    const { x: lx, y: ly } = this.clientToLogic(clientX, clientY);
    return lx >= SOFA.x - 2 && lx <= SOFA.x + SOFA.w + 2 && ly >= SOFA.y - 2 && ly <= SOFA.bottomY + 2;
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
