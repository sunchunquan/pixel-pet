// 房间里的“主人”角色：外观、状态与动作常量（纯数据，不依赖 DOM / 模拟层）
import type { OwnerLookId, OwnerState } from './types';

export interface OwnerLookDef {
  id: OwnerLookId;
  name: string;
  desc: string;
  /** 主色 / 发色 / 点缀色，用于外观卡的小色点 */
  swatch: string[];
}

export const OWNER_LOOKS: OwnerLookDef[] = [
  {
    id: 'orange',
    name: '暖橘卫衣',
    desc: '暖橘连帽卫衣 + 深棕短发，元气满满。',
    swatch: ['#e98f6e', '#5a4034', '#f5e6cf'],
  },
  {
    id: 'cream',
    name: '米白开衫',
    desc: '米白针织开衫 + 深栗低马尾，温柔居家。',
    swatch: ['#f3e6d0', '#6a4030', '#e2a08f'],
  },
  {
    id: 'apron',
    name: '围裙丸子头',
    desc: '灰蓝衬衫 + 米色围裙 + 丸子头，干活利落。',
    swatch: ['#7f97b0', '#efe0c2', '#4f3a32'],
  },
];

export const OWNER_LOOK_IDS: OwnerLookId[] = OWNER_LOOKS.map((l) => l.id);
export const DEFAULT_OWNER_NAME = '主人';

/** 沙发“脏了”的告警阈值（与 envClean 挂钩，低于它会出现告警 chip） */
export const SOFA_DIRTY_ENVCLEAN = 55;
/** 擦沙发：环境清洁低于该值才允许擦 */
export const SOFA_CLEAN_ENOUGH = 92;
/** 擦沙发带来的环境清洁提升 */
export const SOFA_WIPE_GAIN = 18;
/** 擦沙发冷却 */
export const SOFA_WIPE_CD_MS = 60_000;

/** 主人闲置多久自动回沙发 */
export const OWNER_IDLE_RETURN_MS = 25_000;
/** 走向宠物超过这个时长还没到位，就直接吸附到停靠点 */
export const OWNER_WALK_TIMEOUT_MS = 6_000;
/** 主人步行速度（逻辑像素/秒） */
export const OWNER_WALK_SPEED = 52;
/** 键盘控制速度 */
export const OWNER_KEY_SPEED = 58;
/** 停在宠物旁边的距离 */
export const OWNER_PET_STOP_DIST = 22;

/** 各类互动演出时长（毫秒）：到位结算后才播放，不可打断 */
export const OWNER_ACT_MS: Record<string, number> = {
  feed: 1000,
  water: 900,
  pet: 900,
  play: 1200,
  clean: 1100,
  train: 1000,
  sofaWipe: 1200,
};

export function isOwnerLook(v: unknown): v is OwnerLookId {
  return typeof v === 'string' && (OWNER_LOOK_IDS as string[]).includes(v);
}

export function ownerLookDef(id: string): OwnerLookDef {
  return OWNER_LOOKS.find((l) => l.id === id) ?? OWNER_LOOKS[0];
}

export function defaultOwner(): OwnerState {
  return { name: DEFAULT_OWNER_NAME, look: 'orange', sitting: true, lastWipeAt: 0 };
}

/** 兼容旧存档 / 半截存档：补齐并校验主人字段 */
export function normalizeOwner(raw: any): OwnerState {
  const d = defaultOwner();
  if (!raw || typeof raw !== 'object') return d;
  const name = typeof raw.name === 'string' ? raw.name.replace(/\s+/g, ' ').trim().slice(0, 8) : '';
  return {
    name: name || d.name,
    look: isOwnerLook(raw.look) ? raw.look : d.look,
    sitting: typeof raw.sitting === 'boolean' ? raw.sitting : true,
    lastWipeAt: typeof raw.lastWipeAt === 'number' && Number.isFinite(raw.lastWipeAt) ? raw.lastWipeAt : 0,
  };
}

/** 沙发脏污程度（0–16 个污点），并入现有 envClean 一起算 */
export function sofaDirtCount(envClean: number): number {
  return envClean < 28 ? 16 : envClean < 55 ? 8 : envClean < 75 ? 3 : 0;
}
