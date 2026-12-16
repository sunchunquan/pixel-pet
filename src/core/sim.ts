import {
  BREEDS,
  BREEDS_BY_SPECIES,
  EPITAPHS,
  ILLNESSES,
  NAME_POOL,
  RANDOM_EVENTS,
  SPECIES,
} from './data';
import { chance, pickOne, rand, randInt, randRange, uid, weightedIndex } from './rng';
import { DEFAULT_OWNER_NAME } from './owner';
import {
  ABSENCE_GAP_MS,
  ABSENCE_LIMIT_MS,
  DAY,
  HEAT_MS,
  HOUR,
  ILLNESS_DEATH_MS,
  MAX_ADULT_PETS,
  MAX_HOME_PETS,
  STEP_MS,
  WEAN_MS,
} from './types';
import type {
  BreedDef,
  GameState,
  IllnessId,
  MemorialEntry,
  ParentInfo,
  Pet,
  SimEvent,
  SpeciesId,
  Stage,
  TagId,
} from './types';

// ============================================================
// 时间与阶段
// ============================================================

export const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));

export function localDateKey(t: number): string {
  const d = new Date(t);
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function localHour(t: number): number {
  return new Date(t).getHours();
}

export function shortTime(t: number): string {
  const d = new Date(t);
  const m = `${d.getMinutes()}`.padStart(2, '0');
  return `${d.getHours()}:${m}`;
}

export function shortDateTime(t: number): string {
  const d = new Date(t);
  return `${d.getMonth() + 1}/${d.getDate()} ${shortTime(t)}`;
}

export function stageOf(pet: Pet): Stage {
  const sp = SPECIES[pet.species];
  const days = pet.ageMs / DAY;
  if (days < sp.babyDays) return 'baby';
  if (days < sp.babyDays + sp.adultDays) return 'adult';
  return 'senior';
}

export const STAGE_NAME: Record<Stage, string> = { baby: '幼崽', adult: '成年', senior: '老年' };

export function ageDays(pet: Pet): number {
  return pet.ageMs / DAY;
}

export function stageProgress(pet: Pet): number {
  const sp = SPECIES[pet.species];
  const d = pet.ageMs / DAY;
  if (d < sp.babyDays) return d / sp.babyDays;
  if (d < sp.babyDays + sp.adultDays) return (d - sp.babyDays) / sp.adultDays;
  return clamp((d - sp.babyDays - sp.adultDays) / Math.max(0.01, sp.lifespanDays - sp.babyDays - sp.adultDays), 0, 1);
}

// ============================================================
// 关系默认值
// ============================================================

export function defaultBond(a: { species: SpeciesId }, b: { species: SpeciesId }): number {
  if (a.species === b.species) return -5;
  const pair = [a.species, b.species].sort().join('-');
  if (pair === 'cat-dog') return -45;
  if (pair === 'dog-rabbit') return -35;
  return -25; // cat-rabbit
}

// ============================================================
// 初始状态 / 创建宠物
// ============================================================

export const SAVE_VERSION = 1;
export const DEFAULT_HOME_NAME = '毛茸茸的家';

export function makeInitialState(now: number, seed: number): GameState {
  return {
    version: SAVE_VERSION,
    clock: now,
    lastSeenAt: now,
    createdAt: now,
    homeName: DEFAULT_HOME_NAME,
    owner: { name: DEFAULT_OWNER_NAME, look: 'orange', sitting: true, lastWipeAt: 0 },
    coins: 120,
    inventory: { litter: 2, cat_food: 1 },
    hasToy: false,
    hasFeeder: false,
    feederPortions: 0,
    neighborUntil: 0,
    boardingScheduledDays: 0,
    envClean: 85,
    rng: seed >>> 0,
    pets: [],
    memorial: [],
    rehomed: 0,
    daily: { lastSignDate: '', signStreak: 0, jobsDate: '', jobsDone: 0 },
    settings: { slowMode: false },
    absence: emptyAbsence(),
    timeline: [],
    seeded: false,
  };
}

export function emptyAbsence(): GameState['absence'] {
  return {
    active: false,
    startedAt: 0,
    uncoveredMs: 0,
    neighborWindowEnd: 0,
    boardingActive: false,
    totalMs: 0,
    gapMs: 0,
    nextVisitAt: 0,
  };
}

export interface PetInit {
  species: SpeciesId;
  breedId: string;
  sex: 'm' | 'f';
  name: string;
  tags: TagId[];
  now: number;
  ageMs?: number;
  bornAt?: number;
  parents?: Pet['parents'];
}

export function createPet(state: GameState, init: PetInit): Pet {
  const sp = SPECIES[init.species];
  const breed = BREEDS[init.breedId] ?? BREEDS[BREEDS_BY_SPECIES[init.species][0].id];
  const ageMs = init.ageMs ?? 0;
  const isNewborn = ageMs < 1000;
  const pet: Pet = {
    id: uid(state),
    name: init.name,
    species: init.species,
    breedId: breed.id,
    sex: init.sex,
    tags: init.tags,
    attachment: 50,
    spoiled: 15,
    bold: 45,
    bornAt: init.bornAt ?? init.now - ageMs,
    adoptedAt: init.now,
    ageMs,
    lifespanMs: sp.lifespanDays * DAY * randRange(state, 0.94, 1.06),
    needs: { satiety: 72, hydration: 72, cleanliness: 78, mood: 72, energy: 82, health: 100 },
    weight: isNewborn ? sp.baseWeight * 0.45 : sp.baseWeight * 0.9,
    asleep: false,
    illnesses: [],
    neutered: false,
    vaccineUntil: 0,
    dewormedAt: init.now - 20 * DAY, // 领养时刚驱过虫，30 天内不会得寄生虫
    inHeatUntil: 0,
    lastHeatAt: 0,
    nursingUntil: 0,
    lastInteractionAt: init.now,
    pets30m: [],
    cooldowns: {},
    status: 'home',
    boardUntil: 0,
    relations: {},
    events: [],
    parents: init.parents,
    zeroSatietySince: 0,
    zeroHydrationSince: 0,
    awaySince: 0,
    sickDuringAbsence: false,
    milestones: {},
  };
  if (init.sex === 'f') {
    const interval = sp.heatIntervalDays * DAY;
    pet.lastHeatAt = isNewborn ? pet.bornAt : init.now - (interval - 3 * DAY);
  } else {
    pet.lastHeatAt = init.now;
  }
  // 与现有宠物建立初始关系
  for (const other of state.pets) {
    const bond = defaultBond(pet, other);
    pet.relations[other.id] = { bond };
    other.relations[pet.id] = { bond };
  }
  return pet;
}

export function addPet(state: GameState, pet: Pet): void {
  state.pets.push(pet);
}

/** 随机性格：2–3 个标签，“黏人”和“高冷”不共存 */
export function randomTags(state: GameState): TagId[] {
  const pool: TagId[] = ['affectionate', 'aloof', 'glutton', 'timid', 'destructive', 'tidy'];
  const count = chance(state, 0.45) ? 3 : 2;
  const out: TagId[] = [];
  while (out.length < count && pool.length) {
    const i = randInt(state, pool.length);
    const tag = pool.splice(i, 1)[0];
    if (tag === 'aloof' && out.includes('affectionate')) continue;
    if (tag === 'affectionate' && out.includes('aloof')) continue;
    out.push(tag);
  }
  if (out.length === 0) out.push('glutton');
  return out;
}

export function randomName(state: GameState, species: SpeciesId): string {
  const pool = NAME_POOL[species].filter((n) => !state.pets.some((p) => p.name === n));
  if (pool.length) return pickOne(state, pool);
  return `${pickOne(state, NAME_POOL[species])}${randInt(state, 90) + 10}`;
}

export function randomBreed(state: GameState, species: SpeciesId): BreedDef {
  return pickOne(state, BREEDS_BY_SPECIES[species]);
}

// ============================================================
// 事件记录
// ============================================================

export function logEvent(
  state: GameState | null,
  pet: Pet | null,
  kind: SimEvent['kind'],
  text: string,
  timeline = true,
): SimEvent {
  const t = state ? state.clock : Date.now();
  const ev: SimEvent = { t, kind, text, petId: pet?.id };
  if (pet) {
    pet.events.push(ev);
    if (pet.events.length > 60) pet.events.splice(0, pet.events.length - 60);
  }
  if (state && timeline) {
    state.timeline.push(ev);
    if (state.timeline.length > 300) state.timeline.splice(0, state.timeline.length - 300);
  }
  return ev;
}

function fmt(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
}

// ============================================================
// 外出（离线）机制
// ============================================================

export function nextNeighborVisit(after: number): number {
  const d = new Date(after);
  for (let add = 0; add < 3; add++) {
    const base = new Date(d.getFullYear(), d.getMonth(), d.getDate() + add, 0, 0, 0, 0).getTime();
    for (const h of [9, 19]) {
      const t = base + h * HOUR;
      if (t > after) return t;
    }
  }
  return after + 12 * HOUR;
}

function startAbsence(state: GameState, t: number): void {
  const stepStart = t - STEP_MS;
  const start = Math.min(state.lastSeenAt, stepStart);
  const gap = Math.max(0, stepStart - start);
  state.absence = {
    active: true,
    startedAt: start,
    uncoveredMs: 0,
    neighborWindowEnd: state.neighborUntil > start ? state.neighborUntil : 0,
    boardingActive: false,
    totalMs: 0,
    gapMs: gap,
    nextVisitAt: state.neighborUntil > start ? nextNeighborVisit(start) : 0,
  };
  for (const pet of state.pets) {
    pet.awaySince = start;
    pet.sickDuringAbsence = false;
  }
  // 预约寄养：离开时自动送过去
  if (state.boardingScheduledDays > 0 && state.pets.some((p) => p.status === 'home')) {
    const days = state.boardingScheduledDays;
    for (const pet of state.pets) {
      if (pet.status !== 'home') continue;
      pet.status = 'boarding';
      pet.boardUntil = start + days * DAY;
      logEvent(state, pet, 'care', `你把${pet.name}送到了寄养店，预约了 ${days} 天。`);
    }
    state.absence.boardingActive = true;
    state.boardingScheduledDays = 0;
  }
}

function neighborVisit(state: GameState, t: number): void {
  const home = state.pets.filter((p) => p.status === 'home');
  if (!home.length) return;
  for (const pet of home) {
    pet.needs.satiety = clamp(pet.needs.satiety + 42);
    pet.needs.hydration = clamp(pet.needs.hydration + 42);
    pet.needs.cleanliness = clamp(pet.needs.cleanliness + 38);
    pet.needs.mood = clamp(pet.needs.mood + 14);
    pet.needs.health = clamp(pet.needs.health + 3);
    clearMilestone(pet, 'satiety20');
    clearMilestone(pet, 'hydration20');
    clearMilestone(pet, 'clean20');
  }
  state.envClean = clamp(state.envClean + 25);
  const names = home.map((p) => p.name).join('、');
  logEvent(state, null, 'care', `邻居拿着备用钥匙来串门，给${names}添了粮和水，还把砂盆铲干净了。`);
}

function feederTick(state: GameState, t: number): void {
  for (const pet of state.pets) {
    if (pet.status !== 'home' || pet.asleep) continue;
    if (pet.needs.satiety < 38 && state.feederPortions > 0) {
      state.feederPortions -= 1;
      pet.needs.satiety = clamp(pet.needs.satiety + 45);
      pet.weight += 0.012;
      clearMilestone(pet, 'satiety20');
      logEvent(state, pet, 'care', `自动喂食器出粮了，${pet.name}凑过去吃了几口（还剩 ${state.feederPortions} 份）。`);
    }
  }
}

function coverageTick(state: GameState, t: number): void {
  const ab = state.absence;
  const stepStart = t - STEP_MS;
  const home = state.pets.filter((p) => p.status === 'home');
  const neighborActive = ab.neighborWindowEnd > stepStart;
  const feederCovers = state.feederPortions > 0 && home.length > 0;
  const covered = home.length === 0 || neighborActive || feederCovers;
  if (!covered) ab.uncoveredMs += ab.gapMs + STEP_MS;
  ab.gapMs = 0;
  ab.totalMs = t - ab.startedAt;
}

function checkAbsenceLoss(state: GameState, t: number): void {
  if (state.absence.uncoveredMs < ABSENCE_LIMIT_MS) return;
  for (const pet of [...state.pets]) {
    if (pet.status !== 'home') continue;
    const hasIll = pet.illnesses.length > 0;
    // 有未治疗的病 → 病死；否则就是饿、脏、被冷落到极点 → 离家出走
    if (hasIll) {
      const cause = `${ILLNESSES[pet.illnesses[0].id].name}一直没得到治疗，拖了太久`;
      killPet(state, pet, 'illness', cause, t);
    } else {
      killPet(state, pet, 'runaway', '又饿又脏，等不到你回来，自己离开了这个家', t);
    }
  }
}

// ============================================================
// 疾病与死亡
// ============================================================

export function hasIllness(pet: Pet, id: IllnessId): boolean {
  return pet.illnesses.some((i) => i.id === id);
}

function addIllness(state: GameState, pet: Pet, id: IllnessId, t: number, absence: boolean): void {
  if (hasIllness(pet, id)) return;
  pet.illnesses.push({ id, since: t, duringAbsence: absence });
  if (absence) pet.sickDuringAbsence = true;
  const def = ILLNESSES[id];
  logEvent(state, pet, 'warn', `${pet.name}生病了：${def.name}。${def.desc}`);
}

export function removeIllness(pet: Pet, id: IllnessId): boolean {
  const i = pet.illnesses.findIndex((x) => x.id === id);
  if (i < 0) return false;
  pet.illnesses.splice(i, 1);
  return true;
}

export function killPet(
  state: GameState,
  pet: Pet,
  kind: 'illness' | 'runaway' | 'oldage',
  cause: string,
  t: number,
): void {
  pet.status = 'gone';
  pet.death = { at: t, kind, cause };
  const daysLived = Math.round((pet.ageMs / DAY) * 10) / 10;
  const epitaph = pickOne(state, EPITAPHS[kind]);
  let ev: SimEvent;
  if (kind === 'oldage') {
    ev = { t, kind: 'good', petId: pet.id, text: `${pet.name}老了，在睡梦中安详离世，走完了 ${daysLived} 天的一生。` };
  } else if (kind === 'illness') {
    ev = { t, kind: 'danger', petId: pet.id, text: `${pet.name}没能撑过去……（${cause}）` };
  } else {
    ev = { t, kind: 'danger', petId: pet.id, text: `${pet.name}离家出走了，再也没有回来。` };
  }
  pet.events.push(ev);
  state.timeline.push(ev);
  if (state.timeline.length > 300) state.timeline.splice(0, state.timeline.length - 300);

  // 纪念册快照
  const snapshot: Pet = JSON.parse(JSON.stringify(pet));
  snapshot.events = snapshot.events.slice(-16);
  const entry: MemorialEntry = {
    pet: snapshot,
    at: t,
    kind,
    cause,
    daysLived,
    epitaph,
    bornAt: pet.bornAt,
  };
  state.memorial.unshift(entry);
  if (state.memorial.length > 60) state.memorial.length = 60;

  state.pets = state.pets.filter((p) => p.id !== pet.id);
  // 清理其他宠物与它的关系；家人会难过
  for (const other of state.pets) {
    const rel = other.relations[pet.id];
    if (rel && (rel.kin || rel.sibling)) {
      other.needs.mood = clamp(other.needs.mood - 6);
      logEvent(state, other, 'info', `「${pet.name}」不在了，${other.name}在空荡荡的窝边趴了很久。`);
    }
    delete other.relations[pet.id];
  }
}

// ============================================================
// 生育
// ============================================================

export function findMateFor(state: GameState, mother: Pet): Pet | undefined {
  return state.pets.find(
    (p) =>
      p.id !== mother.id &&
      p.species === mother.species &&
      p.sex === 'm' &&
      !p.neutered &&
      stageOf(p) === 'adult' &&
      p.status === 'home' &&
      mother.relations[p.id] !== undefined,
  );
}

function inheritBreed(state: GameState, mother: Pet, father: ParentInfo): string {
  const r = rand(state);
  let breedId: string;
  if (r < 0.44) breedId = mother.breedId;
  else if (r < 0.88) breedId = BREEDS[father.breedId]?.species === mother.species ? father.breedId : mother.breedId;
  else breedId = pickOne(state, BREEDS_BY_SPECIES[mother.species]).id; // 变异
  return breedId;
}

function inheritTags(state: GameState, mother: Pet, father: ParentInfo): TagId[] {
  const count = chance(state, 0.42) ? 3 : 2;
  const out: TagId[] = [];
  const sources: TagId[][] = [mother.tags, father.tags, ['affectionate', 'aloof', 'glutton', 'timid', 'destructive', 'tidy']];
  const weights = [0.44, 0.44, 0.12];
  let guard = 0;
  while (out.length < count && guard++ < 30) {
    const src = sources[weightedIndex(state, weights)];
    const tag = pickOne(state, src);
    if (out.includes(tag)) continue;
    if ((tag === 'aloof' && out.includes('affectionate')) || (tag === 'affectionate' && out.includes('aloof'))) continue;
    out.push(tag);
  }
  if (out.length < 2) out.push('glutton');
  return out;
}

export function giveBirth(state: GameState, mother: Pet, t: number): void {
  const preg = mother.pregnant;
  if (!preg) return;
  mother.pregnant = undefined;
  mother.nursingUntil = t + WEAN_MS;
  mother.needs.energy = clamp(mother.needs.energy - 15);
  mother.needs.satiety = clamp(mother.needs.satiety - 10);
  mother.attachment = clamp(mother.attachment + 4);
  const father = preg.father;
  const n = Math.max(1, Math.min(3, preg.litterSize));
  const babies: Pet[] = [];
  for (let i = 0; i < n; i++) {
    const sex = chance(state, 0.5) ? 'm' : 'f';
    const breedId = inheritBreed(state, mother, father);
    const tags = inheritTags(state, mother, father);
    const name = randomName(state, mother.species);
    const baby = createPet(state, {
      species: mother.species,
      breedId,
      sex,
      name,
      tags,
      now: t,
      ageMs: 0,
      bornAt: t,
      parents: { motherId: mother.id, motherName: mother.name, fatherName: father.name },
    });
    baby.needs = { satiety: 80, hydration: 80, cleanliness: 88, mood: 78, energy: 85, health: 100 };
    baby.weight = SPECIES[mother.species].baseWeight * 0.4;
    // 与妈妈、其他宝宝、家里其他成员建立关系
    baby.relations = {};
    for (const other of [...state.pets, ...babies]) {
      let relBond: number;
      let rel: { bond: number; sibling?: boolean; kin?: 'parent' | 'child' };
      if (other.id === mother.id) {
        rel = { bond: 70, kin: 'child' };
        mother.relations[baby.id] = { bond: 70, kin: 'parent' };
      } else if (other.parents?.motherId === mother.id && other.id !== baby.id) {
        rel = { bond: 60, sibling: true };
        other.relations[baby.id] = { bond: 60, sibling: true };
      } else if (preg.fatherId && other.id === preg.fatherId) {
        rel = { bond: 55, kin: 'child' };
        other.relations[baby.id] = { bond: 55, kin: 'parent' };
      } else {
        rel = { bond: defaultBond(baby, other) };
        other.relations[baby.id] = { bond: rel.bond };
      }
      baby.relations[other.id] = rel;
    }
    babies.push(baby);
  }
  for (const b of babies) state.pets.push(b);
  const names = babies.map((b) => `${b.name}（${b.sex === 'm' ? '公' : '母'}·${BREEDS[b.breedId].name}）`).join('、');
  logEvent(
    state,
    mother,
    'birth',
    `${mother.name}生了 ${n} 只宝宝：${names}。母子平安！`,
  );
}

// ============================================================
// 单只宠物每步更新
// ============================================================

function boardingTick(state: GameState, pet: Pet, t: number, dtH: number): void {
  const hour = localHour(t);
  pet.asleep = hour >= 22 || hour < 7;
  // 寄养店管吃管住：需求维持在“被照顾”的水平，只有心情会因想家慢慢往下掉
  pet.needs.satiety = Math.max(pet.needs.satiety - 3.0 * dtH, 68);
  pet.needs.hydration = Math.max(pet.needs.hydration - 3.0 * dtH, 68);
  pet.needs.cleanliness = Math.min(100, Math.max(pet.needs.cleanliness + 4 * dtH, 80));
  pet.needs.mood = clamp(pet.needs.mood - 2.0 * dtH, 35, 100);
  pet.needs.energy = clamp(pet.needs.energy + (pet.asleep ? 9 : 2) * dtH);
  pet.needs.health = clamp(pet.needs.health + 0.3 * dtH);
  // 寄养期间病情不恶化，也不算“拖着不治”
  for (const il of pet.illnesses) il.since += STEP_MS;
  pet.attachment = clamp(pet.attachment - 0.15 * dtH);
  if (t >= pet.boardUntil) {
    pet.status = 'home';
    pet.boardUntil = 0;
    logEvent(state, pet, 'info', `寄养结束了，${pet.name}回到了家。`);
  }
}

function clearMilestone(pet: Pet, key: string): void {
  delete pet.milestones[key];
}

function ageAndStage(state: GameState, pet: Pet, t: number, dtMs: number): boolean {
  const before = stageOf(pet);
  pet.ageMs += dtMs * (state.settings.slowMode ? 1 / 3 : 1);
  const after = stageOf(pet);
  if (after !== before) {
    if (after === 'adult') {
      pet.weight = Math.max(pet.weight, SPECIES[pet.species].baseWeight * 0.85);
      logEvent(state, pet, 'good', `${pet.name}长大了，从一只毛茸茸的幼崽变成了神气的成年${SPECIES[pet.species].name}。`);
    } else if (after === 'senior') {
      logEvent(state, pet, 'info', `${pet.name}步入老年了，动作慢了下来，需要更细心的照顾。`);
    }
  }
  if (pet.ageMs >= pet.lifespanMs) {
    killPet(state, pet, 'oldage', '寿终正寝', t);
    return false;
  }
  return true;
}

function updatePet(state: GameState, pet: Pet, t: number, dtH: number, absence: boolean): void {
  if (pet.status === 'boarding') {
    boardingTick(state, pet, t, dtH);
    return;
  }
  if (pet.status !== 'home') return;

  // ---- 衰老与自然老死 ----
  if (!ageAndStage(state, pet, t, STEP_MS)) return;
  const sp = SPECIES[pet.species];
  const stage = stageOf(pet);
  const tags = new Set(pet.tags);
  const n = pet.needs;

  // ---- 睡眠 ----
  const hour = localHour(t);
  const isNight = hour >= 22 || hour < 7;
  if (isNight) pet.asleep = true;
  else if (pet.asleep && n.energy >= 55) pet.asleep = false;
  if (!pet.asleep && !isNight && n.energy <= 18) pet.asleep = true;

  // ---- 系数 ----
  const ill = pet.illnesses.map((i) => ILLNESSES[i.id]);
  const satietyIll = ill.reduce((a, d) => a * d.satietyMult, 1);
  const hydrationIll = ill.reduce((a, d) => a * d.hydrationMult, 1);
  const moodIll = ill.reduce((a, d) => a + d.moodDrain, 0);
  const healthIll = ill.reduce((a, d) => a + d.drain, 0);
  const isBaby = stage === 'baby';
  const isSenior = stage === 'senior';
  const stageMet = isBaby ? 1.18 : isSenior ? 0.88 : 1;
  const stageHyd = isBaby ? 1.15 : isSenior ? 0.9 : 1;
  const stageClean = isBaby ? 1.1 : isSenior ? 0.95 : 1;
  const stageMood = isBaby ? 1.1 : isSenior ? 0.95 : 1;
  const stageEnergy = isBaby ? 1.1 : isSenior ? 0.9 : 1;
  const moodTag = (tags.has('affectionate') ? 1.25 : 1) * (tags.has('aloof') ? 0.75 : 1) * (tags.has('timid') ? 1.15 : 1);
  const pregnant = !!pet.pregnant;
  const overcrowded = isOvercrowded(state);
  const awake = !pet.asleep;

  // ---- 需求衰减 ----
  if (awake) {
    const satDrain = 8.5 * satietyIll * stageMet * (tags.has('glutton') ? 1.3 : 1) * (pregnant ? 1.2 : 1);
    const hydDrain = 7.5 * hydrationIll * stageHyd * (pregnant ? 1.15 : 1);
    const cleanDrain = 4.5 * stageClean * (tags.has('tidy') ? 0.7 : 1) + (state.envClean < 35 ? 1.2 : 0);
    let moodDrain = 5.5 * stageMood * moodTag + moodIll;
    if (n.satiety < 20) moodDrain += 3;
    if (n.hydration < 20) moodDrain += 3;
    if (n.cleanliness < 25) moodDrain += tags.has('tidy') ? 4.5 : 2.5;
    if (state.envClean < 30) moodDrain += 1.5;
    if (t - pet.lastInteractionAt > 8 * HOUR) {
      moodDrain += 2.0 + (tags.has('affectionate') ? 1.5 : 0) - (tags.has('aloof') ? 0.8 : 0);
    }
    if (overcrowded) moodDrain += 1.0;
    if (pet.inHeatUntil > t) moodDrain += 1.5;
    const companions = state.pets.filter(
      (o) => o.id !== pet.id && o.status === 'home' && (pet.relations[o.id]?.bond ?? 0) >= 40,
    ).length;
    if (companions > 0) moodDrain -= 0.8;
    // 主人坐在沙发上时，醒着的宠物能窝在旁边：心情掉得更慢（黏人的小家伙更明显）
    if (state.owner?.sitting) moodDrain -= 0.7 + (tags.has('affectionate') ? 0.3 : 0);
    n.satiety = clamp(n.satiety - satDrain * dtH);
    n.hydration = clamp(n.hydration - hydDrain * dtH);
    n.cleanliness = clamp(n.cleanliness - cleanDrain * dtH);
    n.mood = clamp(n.mood - Math.max(0, moodDrain) * dtH);
    n.energy = clamp(n.energy - 4.2 * stageEnergy * dtH);
    if (n.energy <= 0) pet.asleep = true;
  } else {
    const satDrain = 5.0 * satietyIll * stageMet * (tags.has('glutton') ? 1.3 : 1) * (pregnant ? 1.2 : 1);
    const hydDrain = 4.5 * hydrationIll * stageHyd * (pregnant ? 1.15 : 1);
    const cleanDrain = 1.5 * stageClean * (tags.has('tidy') ? 0.7 : 1);
    let moodDrain = 2.2 * stageMood * moodTag + moodIll * 0.7;
    if (n.cleanliness < 25) moodDrain += tags.has('tidy') ? 2 : 1;
    if (state.envClean < 30) moodDrain += 1.0;
    if (overcrowded) moodDrain += 0.6;
    n.satiety = clamp(n.satiety - satDrain * dtH);
    n.hydration = clamp(n.hydration - hydDrain * dtH);
    n.cleanliness = clamp(n.cleanliness - cleanDrain * dtH);
    n.mood = clamp(n.mood - Math.max(0, moodDrain) * dtH);
    n.energy = clamp(n.energy + 9 * dtH);
  }

  // ---- 体重 / 肥胖 ----
  if (n.satiety < 65) pet.weight = Math.max(0.45, pet.weight - 0.006 * dtH);
  if (pet.weight >= 1.55 && !hasIllness(pet, 'obesity')) {
    addIllness(state, pet, 'obesity', t, absence);
    logEvent(state, pet, 'warn', `${pet.name}胖了一大圈，走两步就喘——该控制饮食、多动一动了。`, true);
  }
  if (hasIllness(pet, 'obesity') && pet.weight < 1.4) {
    removeIllness(pet, 'obesity');
    logEvent(state, pet, 'good', `${pet.name}的体重降下来了，肥胖好转了。`);
  }

  // ---- 新发疾病 ----
  if (awake) {
    const vac = pet.vaccineUntil > t;
    const riskMul = (tags.has('timid') ? 1.2 : 1) * dtH;
    if (!hasIllness(pet, 'cold')) {
      let r = 0;
      if (n.health < 55) r += 0.004;
      if (n.energy < 15) r += 0.003;
      if (n.cleanliness < 20) r += 0.002;
      r *= vac ? 0.2 : 1;
      if (chance(state, r * riskMul)) addIllness(state, pet, 'cold', t, absence);
    }
    if (!hasIllness(pet, 'gastro')) {
      let r = 0;
      if (n.cleanliness < 25) r += 0.0015;
      if (state.envClean < 28) r += 0.0015;
      r *= vac ? 0.3 : 1;
      if (chance(state, r * riskMul)) addIllness(state, pet, 'gastro', t, absence);
    }
    if (!hasIllness(pet, 'parasites') && t - pet.dewormedAt > 30 * DAY) {
      let r = 0;
      if (state.envClean < 35 || n.cleanliness < 25) r += 0.005;
      if (t - pet.dewormedAt > 45 * DAY) r *= 1.5;
      if (chance(state, r * riskMul)) addIllness(state, pet, 'parasites', t, absence);
    }
    if (!hasIllness(pet, 'dental')) {
      const r = (isSenior ? 0.003 : 0) + (pet.spoiled > 65 ? 0.002 : 0);
      if (chance(state, r * dtH)) addIllness(state, pet, 'dental', t, absence);
    }
    if (!hasIllness(pet, 'senior') && isSenior) {
      if (chance(state, 0.0025 * dtH)) addIllness(state, pet, 'senior', t, absence);
    }
  }

  // ---- 健康 ----
  let health = n.health;
  if (n.satiety <= 0) {
    if (!pet.zeroSatietySince) pet.zeroSatietySince = t;
    if (t - pet.zeroSatietySince > 2 * HOUR) health -= 0.25 * dtH;
  } else pet.zeroSatietySince = 0;
  if (n.hydration <= 0) {
    if (!pet.zeroHydrationSince) pet.zeroHydrationSince = t;
    if (t - pet.zeroHydrationSince > 1 * HOUR) health -= 0.3 * dtH;
  } else pet.zeroHydrationSince = 0;
  if (n.cleanliness < 12) health -= 0.08 * dtH;
  health -= healthIll * dtH;
  if (pet.illnesses.length === 0 && n.satiety > 35 && n.hydration > 35 && n.cleanliness > 20 && n.mood > 25 && n.energy > 12) {
    health += 1.0 * dtH;
  }
  n.health = clamp(health);
  // 外出且还在 7 天宽限期内：身体再差也先吊着一口气，等第 7 天的结算
  if (absence && state.absence.active && state.absence.uncoveredMs < ABSENCE_LIMIT_MS && n.health < 4) {
    n.health = 4;
  }

  // 病死判定
  if (pet.illnesses.length) {
    const overdue = pet.illnesses.find((i) => t - i.since >= ILLNESS_DEATH_MS);
    if (overdue) {
      const def = ILLNESSES[overdue.id];
      killPet(state, pet, 'illness', `${def.name}一直没得到治疗，拖了 ${Math.floor((t - overdue.since) / DAY)} 天`, t);
      return;
    }
  }
  if (n.health <= 0) {
    const cause = pet.illnesses.length
      ? `${ILLNESSES[pet.illnesses[0].id].name}拖垮了身体`
      : n.satiety <= 0 || n.hydration <= 0
        ? '又饿又渴，身体撑不住了'
        : '身体衰竭';
    killPet(state, pet, 'illness', cause, t);
    return;
  }

  // ---- 发情 ----
  if (pet.sex === 'f' && stage === 'adult' && !pet.neutered && !pet.pregnant && t >= pet.nursingUntil) {
    const interval = sp.heatIntervalDays * DAY;
    if (t >= pet.lastHeatAt + interval && t >= pet.inHeatUntil) {
      pet.lastHeatAt = t;
      pet.inHeatUntil = t + HEAT_MS;
      logEvent(state, pet, 'info', `${pet.name}发情了，变得烦躁不安、总想往外跑。可以给它配种、做绝育，或者让它自己熬过去。`);
    }
  }

  // ---- 生产 ----
  if (pet.pregnant && t >= pet.pregnant.dueAt) {
    giveBirth(state, pet, t);
  }

  // ---- 无人照看的里程碑提醒 ----
  if (absence) {
    logMilestone(state, pet, 'satiety20', n.satiety < 20, `${pet.name}的碗早就空了，饿得直叫。`);
    logMilestone(state, pet, 'hydration20', n.hydration < 20, `${pet.name}渴得来回转圈，水碗里一滴水都没有。`);
    logMilestone(state, pet, 'clean20', n.cleanliness < 20, `${pet.name}身上脏得打结，窝里散发出难闻的味道。`);
    logMilestone(state, pet, 'mood20', n.mood < 20, `${pet.name}缩在角落里，怎么叫都不肯出来。`);
  }

  // ---- 依恋与娇气的时间漂移 ----
  if (t - pet.lastInteractionAt > 12 * HOUR) pet.attachment = clamp(pet.attachment - 0.35 * dtH);
  if (t - pet.lastInteractionAt > 24 * HOUR) pet.spoiled = clamp(pet.spoiled - 0.3 * dtH);

  // ---- 行为小事件（清醒时） ----
  if (!pet.asleep) {
    if (tags.has('destructive') && n.mood < 50 && chance(state, 0.004)) {
      const text = fmt(pickOne(state, RANDOM_EVENTS.destructive), { name: pet.name });
      logEvent(state, pet, 'warn', text);
      state.envClean = clamp(state.envClean - 12);
      n.cleanliness = clamp(n.cleanliness - 8);
      n.mood = clamp(n.mood + 4);
      if (chance(state, 0.07)) {
        addIllness(state, pet, 'injury', t, absence);
        logEvent(state, pet, 'warn', pickOne(state, RANDOM_EVENTS.destructiveInjured).replace('{name}', pet.name));
      }
    }
    if (chance(state, 0.0015) && (pet.species === 'cat' || stage === 'baby')) {
      logEvent(state, pet, 'info', pickOne(state, RANDOM_EVENTS.zoomies).replace('{name}', pet.name), absence);
    }
    if (pet.species === 'cat' && stage !== 'baby' && chance(state, 0.0008)) {
      logEvent(state, pet, 'info', pickOne(state, RANDOM_EVENTS.hairball).replace('{name}', pet.name), absence);
      state.envClean = clamp(state.envClean - 8);
    }
  }
}

function logMilestone(state: GameState, pet: Pet, key: string, cond: boolean, text: string): void {
  if (!cond) {
    delete pet.milestones[key];
    return;
  }
  const last = pet.milestones[key];
  if (last && state.clock - last < 12 * HOUR) return;
  pet.milestones[key] = state.clock;
  logEvent(state, pet, 'warn', text);
}

// ============================================================
// 环境与关系
// ============================================================

function householdTick(state: GameState, t: number, dtH: number): void {
  const home = state.pets.filter((p) => p.status === 'home');
  const awake = home.filter((p) => !p.asleep).length;
  state.envClean = clamp(state.envClean - (0.7 + 0.6 * awake) * dtH);
}

function updateRelations(state: GameState, t: number, dtH: number): void {
  const pets = state.pets;
  const overcrowded = isOvercrowded(state);
  for (let i = 0; i < pets.length; i++) {
    for (let j = i + 1; j < pets.length; j++) {
      const a = pets[i];
      const b = pets[j];
      if (a.status !== 'home' || b.status !== 'home') continue;
      if (!a.relations[b.id]) a.relations[b.id] = { bond: defaultBond(a, b) };
      if (!b.relations[a.id]) b.relations[a.id] = { bond: a.relations[b.id].bond };
      const ra = a.relations[b.id];
      const rb = b.relations[a.id];
      let bond = ra.bond;
      if (bond < 45) bond += (overcrowded ? 0.3 : 1.2) * dtH;
      if (overcrowded) bond -= 0.5 * dtH;
      bond = clamp(bond, -100, 100);
      const bothAwake = !a.asleep && !b.asleep;
      // 磨合期的冲突
      if (bond < -15 && bothAwake && (!ra.lastEventAt || t - ra.lastEventAt > 10 * HOUR) && chance(state, 0.05)) {
        const text = fmt(pickOne(state, RANDOM_EVENTS.fight), { name: a.name, other: b.name });
        logEvent(state, null, 'warn', text);
        a.needs.mood = clamp(a.needs.mood - 3);
        b.needs.mood = clamp(b.needs.mood - 3);
        bond -= 2;
        ra.lastEventAt = t;
        if (chance(state, 0.07)) {
          addIllness(state, chance(state, 0.5) ? a : b, 'injury', t, state.absence.active);
        }
      } else if (bond >= 45 && bothAwake && (!ra.lastEventAt || t - ra.lastEventAt > 8 * HOUR) && chance(state, 0.035)) {
        const text = fmt(pickOne(state, RANDOM_EVENTS.company), { name: a.name, other: b.name });
        logEvent(state, null, 'good', text);
        a.needs.mood = clamp(a.needs.mood + 2);
        b.needs.mood = clamp(b.needs.mood + 2);
        bond += 1;
        ra.lastEventAt = t;
      }
      ra.bond = bond;
      rb.bond = bond;
    }
  }
}

export function relationLabel(bond: number, rel?: { sibling?: boolean; kin?: string }): string {
  if (rel?.sibling) return bond >= 20 ? '手足情深' : '手足闹别扭';
  if (rel?.kin) return bond >= 20 ? '血浓于水' : '亲子疏远';
  if (bond <= -35) return '见面就掐';
  if (bond <= -15) return '互相哈气';
  if (bond < 15) return '陌生';
  if (bond < 45) return '渐渐熟悉';
  if (bond < 75) return '伙伴';
  return '形影不离';
}

// ============================================================
// 主步进
// ============================================================

export function isOvercrowded(state: GameState): boolean {
  const adults = state.pets.filter((p) => stageOf(p) !== 'baby').length;
  return adults > MAX_ADULT_PETS || state.pets.length > MAX_HOME_PETS;
}

export function simulateStep(state: GameState, t: number): void {
  const stepStart = t - STEP_MS;
  const dtH = STEP_MS / HOUR;
  state.clock = t;
  const absence = stepStart - state.lastSeenAt >= ABSENCE_GAP_MS;

  if (absence && !state.absence.active) startAbsence(state, t);
  if (!absence && state.absence.active) state.absence.active = false;
  const ab = state.absence.active;

  // 每天 0 点重置零工次数
  const dk = localDateKey(t);
  if (state.daily.jobsDate !== dk) {
    state.daily.jobsDate = dk;
    state.daily.jobsDone = 0;
  }

  if (ab) {
    // 邻居探望
    if (state.absence.neighborWindowEnd > 0 && state.absence.nextVisitAt) {
      let guard = 0;
      while (state.absence.nextVisitAt <= t && guard++ < 8) {
        const vt = state.absence.nextVisitAt;
        if (vt < state.absence.neighborWindowEnd) neighborVisit(state, t);
        state.absence.nextVisitAt = nextNeighborVisit(vt);
      }
    }
    feederTick(state, t);
    coverageTick(state, t);
  }

  householdTick(state, t, dtH);

  for (const pet of [...state.pets]) {
    updatePet(state, pet, t, dtH, ab);
  }

  if (ab) checkAbsenceLoss(state, t);

  updateRelations(state, t, dtH);
}

/** 推进模拟到 to（以 5 分钟为步长）。不修改 lastSeenAt。 */
export function advance(state: GameState, to: number): void {
  let guard = 0;
  while (state.clock + STEP_MS <= to && guard++ < 300000) {
    const t = state.clock + STEP_MS;
    simulateStep(state, t);
    if (state.pets.length === 0 && to - state.clock > STEP_MS) {
      state.clock = to;
      break;
    }
  }
}

export interface CatchUpReport {
  from: number;
  to: number;
  gapMs: number;
  hadAbsence: boolean;
  events: SimEvent[];
  returned: string[];
  lost: { name: string; kind: string; cause: string }[];
}

export function endAbsence(state: GameState): string[] {
  const returned: string[] = [];
  for (const pet of state.pets) {
    if (pet.status === 'boarding') {
      pet.status = 'home';
      pet.boardUntil = 0;
      logEvent(state, pet, 'info', `你提前把${pet.name}从寄养店接回了家。`);
      returned.push(pet.name);
    }
  }
  state.absence = emptyAbsence();
  return returned;
}

/** 打开游戏 / 切回前台时调用：把离线期间逐段重放出来 */
export function runCatchUp(state: GameState, now: number): CatchUpReport {
  const from = state.clock;
  const gapMs = now - state.lastSeenAt;
  const hadAbsence = gapMs >= ABSENCE_GAP_MS && state.pets.length > 0;
  const before = new Set(state.memorial.map((m) => m.pet.id));
  advance(state, now);
  const events = state.timeline.filter((e) => e.t > from && e.t <= now);
  const lost = state.memorial
    .filter((m) => !before.has(m.pet.id))
    .map((m) => ({ name: m.pet.name, kind: m.kind, cause: m.cause }));
  const returned = state.absence.active ? endAbsence(state) : [];
  state.lastSeenAt = now;
  return { from, to: now, gapMs, hadAbsence, events, returned, lost };
}

// ============================================================
// 外出托付能力估算
// ============================================================

export function absenceInfo(state: GameState, now: number) {
  const neighborLeftMs = Math.max(0, state.neighborUntil - now);
  const neighborDays = neighborLeftMs > 0 ? Math.ceil(neighborLeftMs / DAY) : 0;
  const feederDays = state.hasFeeder ? state.feederPortions * 0.23 : 0; // 每份粮约顶 5.5 小时
  const boardDays = state.boardingScheduledDays;
  const totalDays = 7 + neighborDays + feederDays + boardDays;
  return { neighborDays, neighborLeftMs, feederDays, boardDays, totalDays };
}
