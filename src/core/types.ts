// ---------- 时间常量 ----------
export const MIN = 60_000;
export const HOUR = 3_600_000;
export const DAY = 86_400_000;
/** 模拟步长：5 分钟 */
export const STEP_MS = 5 * MIN;
/** 超过这个间隔没打开，就按“外出/离线”结算 */
export const ABSENCE_GAP_MS = 10 * MIN;
/** 无人照看的持续时长达到 7 天 → 永久失去 */
export const ABSENCE_LIMIT_MS = 7 * DAY;
/** 生病未治疗满 7 天 → 病死 */
export const ILLNESS_DEATH_MS = 7 * DAY;
/** 发情持续时间 */
export const HEAT_MS = 12 * HOUR;
/** 新生儿断奶时长 */
export const WEAN_MS = 2 * DAY;
/** 幼崽离乳前的护理时长 */
export const MAX_ADULT_PETS = 4;
export const MAX_HOME_PETS = 6;
export const DAILY_ALLOWANCE = 60;
export const JOBS_PER_DAY = 2;
export const NEIGHBOR_COVER_MS = 3 * DAY;
export const MAX_FEEDER_PORTIONS = 6;
export const FEEDER_PORTION_PRICE = 3;
export const BOARD_PRICE_PER_DAY = 25;
export const MAX_BOARD_DAYS = 14;

export type SpeciesId = 'cat' | 'dog' | 'rabbit';
export type Sex = 'm' | 'f';
export type Stage = 'baby' | 'adult' | 'senior';
export type EarStyle = 'pointed' | 'floppy' | 'lop' | 'upright';
export type TailStyle = 'long' | 'curl' | 'wag' | 'puff' | 'stub';
export type PatternId = 'stripes' | 'tuxedo' | 'patches' | 'colorpoint' | 'dutch' | 'none';

export interface Palette {
  main: string;
  shade: string;
  light: string;
  point: string;
  eye: string;
  nose: string;
  inner: string;
  pattern: PatternId;
}

export interface BreedDef {
  id: string;
  species: SpeciesId;
  name: string;
  desc: string;
  ears: EarStyle;
  tail: TailStyle;
  fluff?: boolean;
  palette: Palette;
  weight?: number; // 幼崽起始体重
}

export type TagId = 'affectionate' | 'aloof' | 'glutton' | 'timid' | 'destructive' | 'tidy';

export interface TagDef {
  id: TagId;
  name: string;
  desc: string;
  color: string;
}

export type IllnessId =
  | 'cold'
  | 'gastro'
  | 'parasites'
  | 'dental'
  | 'obesity'
  | 'senior'
  | 'injury';

export interface IllnessDef {
  id: IllnessId;
  name: string;
  icon: string;
  desc: string;
  /** 每小时健康流失 */
  drain: number;
  /** 饱食衰减倍率（在基础衰减上乘） */
  satietyMult: number;
  hydrationMult: number;
  /** 每小时额外心情下降 */
  moodDrain: number;
  /** 治愈所需药品 */
  medicine: string;
  /** 兽医诊疗可治 */
  incurable?: boolean;
}

export type ItemKind = 'food' | 'treat' | 'medicine' | 'supply' | 'toy';

export interface ItemDef {
  id: string;
  name: string;
  kind: ItemKind;
  icon: string;
  price: number;
  /** 买一次得到几份（默认 1） */
  pack?: number;
  desc: string;
  species?: SpeciesId;
  /** 对应治疗的疾病 */
  cures?: IllnessId;
}

export interface ServiceDef {
  id: 'consult' | 'vaccine' | 'deworm' | 'neuter';
  name: string;
  icon: string;
  price: number;
  desc: string;
}

export interface JobDef {
  id: 'pet_shop' | 'dog_walk';
  name: string;
  icon: string;
  desc: string;
  /** 三档成绩对应奖励 */
  rewards: [number, number, number];
  guide: string;
}

export interface Relationship {
  bond: number; // -100..100
  sibling?: boolean;
  kin?: 'parent' | 'child';
  lastEventAt?: number;
}

export interface Illness {
  id: IllnessId;
  since: number;
  /** 本次生病是否发生在无人照看的外出期间 */
  duringAbsence?: boolean;
}

export interface ParentInfo {
  name: string;
  breedId: string;
  tags: TagId[];
}

export interface Pregnancy {
  fatherId?: string;
  father: ParentInfo;
  conceivedAt: number;
  dueAt: number;
  litterSize: number;
}

export interface SimEvent {
  t: number;
  kind: 'info' | 'good' | 'warn' | 'danger' | 'birth' | 'death' | 'away' | 'care';
  text: string;
  petId?: string;
}

export interface DeathInfo {
  at: number;
  kind: 'illness' | 'runaway' | 'oldage';
  cause: string;
}

export type PetStatus = 'home' | 'boarding' | 'gone';

/** 主人（玩家角色）的三套外观 */
export type OwnerLookId = 'orange' | 'cream' | 'apron';

export interface OwnerState {
  name: string;
  look: OwnerLookId;
  /** 是否正坐在沙发上（模拟层据此给“窝在旁边”的宠物心情加成） */
  sitting: boolean;
  /** 上次擦沙发的时间（冷却用） */
  lastWipeAt: number;
}

export interface Needs {
  satiety: number;
  hydration: number;
  cleanliness: number;
  mood: number;
  energy: number;
  health: number;
}

export interface Pet {
  id: string;
  name: string;
  species: SpeciesId;
  breedId: string;
  sex: Sex;
  tags: TagId[];
  /** 后天塑造 0..100 */
  attachment: number; // 依恋
  spoiled: number; // 娇气
  bold: number; // 胆量

  bornAt: number;
  adoptedAt: number;
  ageMs: number;
  lifespanMs: number;

  needs: Needs;
  weight: number;
  asleep: boolean;

  illnesses: Illness[];
  neutered: boolean;
  vaccineUntil: number;
  dewormedAt: number;

  inHeatUntil: number;
  lastHeatAt: number;
  pregnant?: Pregnancy;
  nursingUntil: number;

  lastInteractionAt: number;
  pets30m: number[]; // 抚摸递减记录（时间戳）
  cooldowns: Record<string, number>;

  status: PetStatus;
  boardUntil: number;
  death?: DeathInfo;

  relations: Record<string, Relationship>;
  events: SimEvent[];

  parents?: { motherId?: string; motherName?: string; fatherId?: string; fatherName?: string };

  // 模拟用内部计时器
  zeroSatietySince: number;
  zeroHydrationSince: number;
  awaySince: number;
  sickDuringAbsence: boolean;
  milestones: Record<string, number>;
}

export interface MemorialEntry {
  pet: Pet;
  at: number;
  kind: DeathInfo['kind'];
  cause: string;
  daysLived: number;
  epitaph: string;
  bornAt: number;
}

export interface GameState {
  version: number;
  clock: number;
  lastSeenAt: number;
  createdAt: number;

  /** 家的名字，玩家可修改；默认「毛茸茸的家」 */
  homeName: string;

  /** 房间里的主人：名字 / 外观 / 是否坐在沙发上 */
  owner: OwnerState;

  coins: number;
  inventory: Record<string, number>;
  hasToy: boolean;
  hasFeeder: boolean;
  feederPortions: number;
  neighborUntil: number;
  boardingScheduledDays: number;

  envClean: number; // 家里环境清洁 0..100

  rng: number;

  pets: Pet[];
  memorial: MemorialEntry[];
  rehomed: number;

  daily: {
    lastSignDate: string;
    signStreak: number;
    jobsDate: string;
    jobsDone: number;
  };

  settings: {
    slowMode: boolean;
  };

  // 本次外出（离线）状态
  absence: {
    active: boolean;
    startedAt: number;
    uncoveredMs: number;
    neighborWindowEnd: number;
    boardingActive: boolean;
    totalMs: number;
    gapMs: number;
    nextVisitAt: number;
  };

  timeline: SimEvent[];
  pendingReport?: { from: number; to: number; events: SimEvent[]; hadAbsence: boolean };
  seeded: boolean;
}
