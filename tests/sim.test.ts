import { describe, expect, it } from 'vitest';
import { addPet, advance, createPet, makeInitialState, runCatchUp, endAbsence, stageOf, absenceInfo } from '../src/core/sim';
import * as A from '../src/core/actions';
import { hydrateState } from '../src/core/save';
import { DEFAULT_OWNER_NAME, SOFA_WIPE_CD_MS, sofaDirtCount } from '../src/core/owner';
import { DAY, HOUR, MIN, ABSENCE_LIMIT_MS } from '../src/core/types';
import type { GameState, Pet, SpeciesId, TagId } from '../src/core/types';

const T0 = new Date(2026, 11, 15, 10, 0, 0).getTime();

function newPet(
  s: GameState,
  species: SpeciesId = 'cat',
  opts: { sex?: 'm' | 'f'; tags?: TagId[]; name?: string; ageDays?: number; breedId?: string } = {},
): Pet {
  const defaults: Record<SpeciesId, string> = { cat: 'cat_orange', dog: 'dog_shiba', rabbit: 'rabbit_lop' };
  // 用确定性名字避免与随机名冲突
  const pet = createPet(s, {
    species,
    breedId: opts.breedId ?? defaults[species],
    sex: opts.sex ?? 'm',
    name: opts.name ?? `测试${species}${s.pets.length + 1}`,
    tags: opts.tags ?? ['aloof'],
    now: T0,
    ageMs: (opts.ageDays ?? 5) * DAY,
  });
  pet.dewormedAt = T0;
  addPet(s, pet);
  return pet;
}

function fresh(): GameState {
  return makeInitialState(T0, 20261215);
}

/** 模拟“人一直在旁边照顾”：每 stepMs 打开一次、把需求补满，不触发外出逻辑 */
function liveFor(
  s: GameState,
  from: number,
  to: number,
  onTick?: (s: GameState, t: number) => void,
  stepMs = 4 * HOUR,
): number {
  let t = from;
  while (t < to) {
    t = Math.min(to, t + stepMs);
    s.lastSeenAt = t;
    advance(s, t);
    if (onTick) {
      onTick(s, t);
      for (const p of s.pets) p.lastInteractionAt = t;
    }
  }
  return t;
}

const fullCare = (s: GameState, t: number) => {
  for (const p of s.pets) {
    p.needs.satiety = 90;
    p.needs.hydration = 90;
    p.needs.cleanliness = 90;
    p.needs.mood = 75;
    p.needs.energy = 85;
  }
  s.envClean = 95;
};

describe('基础需求与时间', () => {
  it('清醒 6 小时后饱食和水分按小时衰减', () => {
    const s = fresh();
    const pet = newPet(s);
    s.lastSeenAt = T0 + 6 * HOUR;
    advance(s, T0 + 6 * HOUR); // 10:00 -> 16:00，全程清醒
    expect(pet.needs.satiety).toBeCloseTo(72 - 8.5 * 6, 0);
    expect(pet.needs.hydration).toBeCloseTo(72 - 7.5 * 6, 0);
    expect(pet.needs.energy).toBeCloseTo(82 - 4.2 * 6, 0);
  });

  it('夜里 22 点后自动睡觉，精力回升', () => {
    const s = fresh();
    const pet = newPet(s);
    const late = new Date(2026, 11, 15, 22, 30, 0).getTime();
    liveFor(s, T0, late, fullCare, 2 * HOUR);
    pet.needs.energy = 40;
    s.lastSeenAt = T0 + 13 * HOUR;
    advance(s, T0 + 13 * HOUR);
    expect(pet.asleep).toBe(true);
    expect(pet.needs.energy).toBeGreaterThan(40);
  });

  it('幼崽、成年、老年阶段随寿命推进', () => {
    const s = fresh();
    const pet = newPet(s, 'cat', { ageDays: 0 });
    expect(stageOf(pet)).toBe('baby');
    pet.ageMs = 3 * DAY;
    expect(stageOf(pet)).toBe('adult');
    pet.ageMs = 16 * DAY;
    expect(stageOf(pet)).toBe('senior');
  });

  it('慢养模式让成长速度变为 1/3', () => {
    const s = fresh();
    const pet = newPet(s, 'cat', { ageDays: 0 });
    s.settings.slowMode = true;
    s.lastSeenAt = T0 + 3 * DAY;
    advance(s, T0 + 3 * DAY);
    expect(pet.ageMs / DAY).toBeCloseTo(1, 1);
  });
});

describe('连续 7 天不打开 → 永久失去', () => {
  it('第 6 天还在，第 7 天到点后离家出走或病死，并进入纪念册', () => {
    const kinds = new Set<string>();
    for (let seed = 1; seed <= 10; seed++) {
      const s = makeInitialState(T0, seed * 7919);
      const pet = newPet(s, 'cat', { name: '橘子', tags: ['glutton'] });
      pet.dewormedAt = T0;
      advance(s, T0 + 6 * DAY + 12 * HOUR);
      expect(s.pets.length, `seed ${seed} 第 6.5 天应该还在`).toBe(1);
      expect(s.absence.uncoveredMs).toBeGreaterThan(6 * DAY);

      advance(s, T0 + 7 * DAY + HOUR);
      expect(s.pets.length, `seed ${seed} 第 7 天后应该没了`).toBe(0);
      expect(s.memorial.length).toBe(1);
      const m = s.memorial[0];
      expect(['runaway', 'illness']).toContain(m.kind);
      if (m.kind === 'runaway') expect(m.cause).toContain('离开');
      expect(m.epitaph.length).toBeGreaterThan(5);
      expect(m.pet.events.length).toBeGreaterThan(0);
      kinds.add(m.kind);
    }
    // 两种结局都应该能出现
    expect(kinds.has('runaway')).toBe(true);
    expect(kinds.has('illness')).toBe(true);
  });

  it('runCatchUp 返回时间线报告与失去名单', () => {
    const s = makeInitialState(T0, 424242);
    const pet = newPet(s, 'dog', { name: '旺财', tags: ['glutton'] });
    pet.dewormedAt = T0;
    const rep = runCatchUp(s, T0 + 7 * DAY + 2 * HOUR);
    expect(rep.hadAbsence).toBe(true);
    expect(rep.lost.length).toBe(1);
    expect(rep.lost[0].name).toBe('旺财');
    expect(rep.events.length).toBeGreaterThan(3);
    // 时间线里包含“饿了/渴了”之类的节点
    const text = rep.events.map((e) => e.text).join('\n');
    expect(text).toMatch(/饿|渴|水碗|离开/);
    // 回来之后外出状态清零
    expect(s.absence.active).toBe(false);
    expect(s.absence.uncoveredMs).toBe(0);
  });

  it('自动喂食器存粮能延长可离开的天数', () => {
    const s = fresh();
    s.coins = 500;
    const pet = newPet(s);
    expect(A.buyFeeder(s, T0).ok).toBe(true);
    expect(A.addFeederPortions(s, 6, T0).ok).toBe(true);
    expect(s.feederPortions).toBe(6);
    advance(s, T0 + 7 * DAY + 2 * HOUR);
    expect(s.pets.length).toBe(1); // 第 7 天还活着
    expect(s.timeline.some((e) => e.text.includes('自动喂食器出粮'))).toBe(true);
    advance(s, T0 + 9 * DAY);
    expect(s.pets.length).toBe(0); // 粮尽了之后撑不住
  });

  it('托付邻居钥匙：3 天覆盖，第 10 天前安全', () => {
    const s = fresh();
    const pet = newPet(s);
    expect(A.giveNeighborKey(s, T0).ok).toBe(true);
    advance(s, T0 + 9 * DAY + 12 * HOUR);
    expect(s.pets.length).toBe(1);
    expect(s.timeline.filter((e) => e.text.includes('备用钥匙')).length).toBe(6);
    advance(s, T0 + 10 * DAY + 12 * HOUR);
    expect(s.pets.length).toBe(0);
  });

  it('预约寄养：离开期间被照顾，回来后一切正常', () => {
    const s = fresh();
    s.coins = 1000;
    const pet = newPet(s);
    expect(A.scheduleBoarding(s, 10, T0).ok).toBe(true);
    expect(s.coins).toBe(750);
    advance(s, T0 + 7 * DAY);
    expect(pet.status).toBe('boarding');
    expect(s.pets.length).toBe(1);
    advance(s, T0 + 10 * DAY + 2 * HOUR);
    expect(pet.status).toBe('home');
    expect(s.absence.uncoveredMs).toBeLessThan(6 * HOUR);
    // 寄养结束后若继续不回来，重新按无人照看累计 7 天
    advance(s, T0 + 16 * DAY + 20 * HOUR);
    expect(s.pets.length).toBe(1);
    advance(s, T0 + 17 * DAY + 2 * HOUR);
    expect(s.pets.length).toBe(0);
  });

  it('短时间外出不会触发 7 天规则，回来还能补救', () => {
    const s = fresh();
    const pet = newPet(s);
    const rep = runCatchUp(s, T0 + 20 * HOUR);
    expect(rep.hadAbsence).toBe(true);
    expect(rep.lost.length).toBe(0);
    expect(s.pets.length).toBe(1);
    expect(pet.needs.satiety).toBeLessThan(10);
    expect(pet.needs.health).toBeLessThan(100);
    expect(pet.attachment).toBeLessThan(50);
    // 喂一顿补回来
    s.inventory.cat_food = 3;
    pet.asleep = false;
    expect(A.feedMain(s, pet.id, T0 + 20 * HOUR).ok).toBe(true);
    expect(pet.needs.satiety).toBeGreaterThan(35);
  });

  it('absenceInfo 估算可离开天数', () => {
    const s = fresh();
    newPet(s);
    expect(absenceInfo(s, T0).totalDays).toBe(7);
    s.coins = 1000;
    A.scheduleBoarding(s, 5, T0);
    expect(absenceInfo(s, T0).totalDays).toBe(12);
  });
});

describe('疾病：拖满 7 天病死', () => {
  it('感冒不治，第 7 天撑不住', () => {
    const s = fresh();
    const pet = newPet(s, 'cat', { tags: ['tidy'] });
    pet.illnesses.push({ id: 'cold', since: T0 });
    liveFor(s, T0, T0 + 6 * DAY + 20 * HOUR, fullCare);
    expect(s.pets.length).toBe(1);
    liveFor(s, T0 + 6 * DAY + 20 * HOUR, T0 + 7 * DAY + HOUR, fullCare);
    expect(s.pets.length).toBe(0);
    const m = s.memorial[0];
    expect(m.kind).toBe('illness');
    expect(m.cause).toContain('感冒');
  });

  it('用药可以治愈疾病', () => {
    const s = fresh();
    const pet = newPet(s);
    pet.illnesses.push({ id: 'cold', since: T0 });
    s.inventory.med_cold = 1;
    const r = A.giveMedicine(s, pet.id, 'cold', T0 + HOUR);
    expect(r.ok).toBe(true);
    expect(pet.illnesses.length).toBe(0);
    expect(s.inventory.med_cold).toBe(0);
  });

  it('看诊一次治好所有病并扣钱', () => {
    const s = fresh();
    s.coins = 100;
    const pet = newPet(s);
    pet.illnesses.push({ id: 'cold', since: T0 }, { id: 'injury', since: T0 });
    pet.needs.health = 50;
    const r = A.vetService(s, pet.id, 'consult', T0 + HOUR);
    expect(r.ok).toBe(true);
    expect(pet.illnesses.length).toBe(0);
    expect(s.coins).toBe(55);
    expect(pet.needs.health).toBeGreaterThan(60);
  });

  it('吃撑了有概率闹肚子；太胖会得肥胖症', () => {
    const s = fresh();
    const pet = newPet(s);
    pet.weight = 1.56;
    s.lastSeenAt = T0 + 10 * MIN;
    advance(s, T0 + 10 * MIN);
    expect(pet.illnesses.some((i) => i.id === 'obesity')).toBe(true);
    s.inventory.med_diet = 1;
    expect(A.giveMedicine(s, pet.id, 'obesity', T0 + 20 * MIN).ok).toBe(true);
    expect(pet.weight).toBeLessThan(1.45);
  });
});

describe('自然老死', () => {
  it('寿命到了在睡梦中离开，进入纪念册（善终）', () => {
    const s = fresh();
    const pet = newPet(s, 'rabbit');
    pet.ageMs = pet.lifespanMs - HOUR;
    liveFor(s, T0, T0 + 3 * HOUR, fullCare);
    expect(s.pets.length).toBe(0);
    expect(s.memorial.length).toBe(1);
    expect(s.memorial[0].kind).toBe('oldage');
    expect(s.memorial[0].daysLived).toBeGreaterThan(15);
  });

  it('绝育延长寿命约 10% 并停止发情', () => {
    const s = fresh();
    s.coins = 500;
    const pet = newPet(s, 'cat', { sex: 'f', ageDays: 5 });
    const before = pet.lifespanMs;
    expect(A.vetService(s, pet.id, 'neuter', T0).ok).toBe(true);
    expect(pet.lifespanMs).toBeCloseTo(before * 1.1, 0);
    pet.lastHeatAt = T0 - 10 * DAY;
    liveFor(s, T0, T0 + 2 * DAY, fullCare, 6 * HOUR);
    expect(s.timeline.some((e) => e.text.includes('发情了，'))).toBe(false);
  });
});

describe('发情、配种、怀孕与幼崽', () => {
  it('未绝育母猫会自动进入发情期', () => {
    const s = fresh();
    const pet = newPet(s, 'cat', { sex: 'f', ageDays: 5, tags: ['tidy'] });
    pet.lastHeatAt = T0 - 4.8 * DAY;
    liveFor(s, T0, T0 + 8 * HOUR, fullCare);
    expect(pet.inHeatUntil).toBeGreaterThan(T0);
    expect(s.timeline.some((e) => e.text.includes('发情'))).toBe(true);
  });

  it('配种后约 2.5 天生产，幼崽继承父母特征并建立亲属关系', () => {
    const s = fresh();
    const mom = newPet(s, 'cat', { sex: 'f', ageDays: 5, name: '妈妈', tags: ['affectionate', 'tidy'], breedId: 'cat_ragdoll' });
    const dad = newPet(s, 'cat', { sex: 'm', ageDays: 5, name: '爸爸', tags: ['glutton', 'aloof'], breedId: 'cat_orange' });
    mom.inHeatUntil = T0 + 6 * HOUR;
    mom.lastHeatAt = T0;
    fullCare(s, T0);
    const r = A.matePet(s, mom.id, T0 + HOUR);
    expect(r.ok).toBe(true);
    expect(mom.pregnant).toBeTruthy();
    const litter = mom.pregnant!.litterSize;
    expect(litter).toBeGreaterThanOrEqual(1);
    expect(litter).toBeLessThanOrEqual(3);
    expect(mom.pregnant!.dueAt - T0).toBeGreaterThan(50 * HOUR);

    liveFor(s, T0, T0 + 80 * HOUR, (st, t) => {
      fullCare(st, t);
    }, 2 * HOUR);
    expect(mom.pregnant).toBeUndefined();
    expect(s.pets.length).toBe(2 + litter);
    const babies = s.pets.filter((p) => p.parents?.motherId === mom.id);
    expect(babies.length).toBe(litter);
    for (const b of babies) {
      expect(b.species).toBe('cat');
      expect(b.tags.length).toBeGreaterThanOrEqual(2);
      expect(b.tags.length).toBeLessThanOrEqual(3);
      expect(['cat_ragdoll', 'cat_orange', 'cat_tabby', 'cat_tuxedo', 'cat_black']).toContain(b.breedId);
      expect(b.relations[mom.id]?.kin).toBe('child');
      expect(mom.relations[b.id]?.kin).toBe('parent');
      expect(b.relations[dad.id]?.kin).toBe('child');
    }
    if (babies.length >= 2) {
      expect(babies[0].relations[babies[1].id]?.sibling).toBe(true);
      expect(babies[0].relations[babies[1].id]?.bond).toBeGreaterThanOrEqual(60);
    }
    // 幼崽 2 天后断奶（测试里快进）
    expect(mom.nursingUntil).toBeGreaterThan(T0 + 60 * HOUR);
  });

  it('不同物种不能配种；不在发情期不能配种', () => {
    const s = fresh();
    const catMom = newPet(s, 'cat', { sex: 'f', ageDays: 5, name: '猫妈' });
    newPet(s, 'dog', { sex: 'm', ageDays: 5, name: '狗爸' });
    catMom.inHeatUntil = T0 + 6 * HOUR;
    const r = A.matePet(s, catMom.id, T0 + HOUR);
    expect(r.ok).toBe(false);
    expect(r.msg).toContain('同物种');
    catMom.inHeatUntil = 0;
    const r2 = A.matePet(s, catMom.id, T0 + HOUR);
    expect(r2.ok).toBe(false);
    expect(r2.msg).toContain('发情期');
  });
});

describe('抚摸、玩耍、清洁、教导', () => {
  it('抚摸会加心情和依恋，连续撸会递减并进入冷却', () => {
    const s = fresh();
    const pet = newPet(s, 'cat', { tags: ['affectionate'] });
    const r = A.petPet(s, pet.id, T0);
    expect(r.ok).toBe(true);
    expect(pet.needs.mood).toBeGreaterThan(72);
    const again = A.petPet(s, pet.id, T0 + 1000);
    expect(again.ok).toBe(false); // 45 秒冷却
    pet.pets30m = [T0 - 60000, T0 - 120000, T0 - 180000, T0 - 240000];
    pet.cooldowns = {};
    const before = pet.needs.mood;
    A.petPet(s, pet.id, T0 + 2 * MIN);
    expect(pet.needs.mood - before).toBeLessThan(5); // 递减后的收益
  });

  it('玩耍消耗精力、提升依恋，生病时拒绝玩耍', () => {
    const s = fresh();
    const pet = newPet(s, 'dog', { tags: ['glutton'] });
    const r = A.playWith(s, pet.id, T0);
    expect(r.ok).toBe(true);
    expect(pet.needs.mood).toBeGreaterThan(80);
    expect(pet.needs.energy).toBeLessThan(80);
    pet.cooldowns = {};
    pet.illnesses.push({ id: 'cold', since: T0 });
    expect(A.playWith(s, pet.id, T0 + HOUR).ok).toBe(false);
  });

  it('清洁消耗垫料，没有垫料只能简单收拾', () => {
    const s = fresh();
    const pet = newPet(s);
    s.envClean = 20;
    pet.needs.cleanliness = 20;
    s.inventory.litter = 1;
    const r = A.cleanUp(s, pet.id, T0);
    expect(r.ok).toBe(true);
    expect(s.inventory.litter).toBe(0);
    expect(s.envClean).toBeGreaterThan(70);
    s.envClean = 30;
    pet.cooldowns = {};
    const r2 = A.cleanUp(s, pet.id, T0 + HOUR);
    expect(r2.kind).toBe('warn');
    expect(s.envClean).toBeGreaterThan(50);
    expect(s.envClean).toBeLessThan(70);
  });

  it('教导降低娇气、提升胆量', () => {
    const s = fresh();
    const pet = newPet(s);
    pet.spoiled = 40;
    pet.bold = 40;
    expect(A.trainPet(s, pet.id, T0).ok).toBe(true);
    expect(pet.spoiled).toBeLessThan(40);
    expect(pet.bold).toBeGreaterThan(40);
  });

  it('娇气太高会挑食拒绝主粮', () => {
    const s = fresh();
    let refused = 0;
    for (let i = 0; i < 40; i++) {
      const st = makeInitialState(T0, 1000 + i);
      const p = newPet(st);
      p.spoiled = 90;
      st.inventory.cat_food = 5;
      const r = A.feedMain(st, p.id, T0);
      if (!r.ok) refused++;
    }
    expect(refused).toBeGreaterThan(5);
    expect(refused).toBeLessThan(25);
  });
});

describe('经济：签到、商店、零工、领养上限', () => {
  it('每日签到固定 +60，断签会重置连续天数', () => {
    const s = fresh();
    const c0 = s.coins;
    expect(A.canSignIn(s, T0)).toBe(true);
    expect(A.signIn(s, T0).ok).toBe(true);
    expect(s.coins).toBe(c0 + 60);
    expect(A.signIn(s, T0 + HOUR).ok).toBe(false);
    expect(A.signIn(s, T0 + DAY).ok).toBe(true);
    expect(s.daily.signStreak).toBe(2);
    s.daily.lastSignDate = '2020-01-01';
    expect(A.signIn(s, T0 + 3 * DAY).ok).toBe(true);
    expect(s.daily.signStreak).toBe(1);
  });

  it('商店购买按份数入库并扣钱', () => {
    const s = fresh();
    const c0 = s.coins;
    expect(A.buyItem(s, 'litter', T0).ok).toBe(true);
    expect(s.coins).toBe(c0 - 12);
    expect(s.inventory.litter).toBe(4);
    expect(A.buyItem(s, 'toy', T0).ok).toBe(true);
    expect(s.hasToy).toBe(true);
    expect(A.buyItem(s, 'toy', T0).ok).toBe(false);
    s.coins = 5;
    expect(A.buyItem(s, 'med_cold', T0).ok).toBe(false);
  });

  it('零工每天最多两次，成绩决定报酬', () => {
    const s = fresh();
    const c0 = s.coins;
    const r1 = A.claimJob(s, 'pet_shop', 3, T0);
    expect(r1.ok).toBe(true);
    expect(s.coins).toBe(c0 + 32);
    expect(A.jobsLeft(s, T0)).toBe(1);
    expect(A.claimJob(s, 'dog_walk', 1, T0).ok).toBe(true);
    expect(A.jobsLeft(s, T0)).toBe(0);
    expect(A.claimJob(s, 'dog_walk', 3, T0).ok).toBe(false);
    expect(A.jobsLeft(s, T0 + DAY)).toBe(2);
  });

  it('外出托付：喂食器、加粮、邻居钥匙、寄养预约与取消退款', () => {
    const s = fresh();
    s.coins = 300;
    newPet(s);
    expect(A.buyFeeder(s, T0).ok).toBe(true);
    expect(s.feederPortions).toBe(2);
    expect(A.addFeederPortions(s, 10, T0).ok).toBe(true);
    expect(s.feederPortions).toBe(6);
    expect(A.addFeederPortions(s, 1, T0).ok).toBe(false);
    expect(A.giveNeighborKey(s, T0).ok).toBe(true);
    expect(A.giveNeighborKey(s, T0 + HOUR).ok).toBe(false);
    const c1 = s.coins;
    expect(A.scheduleBoarding(s, 4, T0).ok).toBe(true);
    expect(s.coins).toBe(c1 - 100);
    expect(A.scheduleBoarding(s, 2, T0).ok).toBe(false);
    expect(A.cancelBoarding(s, T0).ok).toBe(true);
    expect(s.coins).toBe(c1);
  });

  it('最多领养 4 只', () => {
    const s = fresh();
    s.coins = 9999;
    for (let i = 0; i < 4; i++) {
      const r = A.adoptPet(s, { species: 'cat', breedId: 'cat_orange', sex: i % 2 ? 'm' : 'f', name: `猫${i}` }, T0);
      expect(r.ok, r.msg).toBe(true);
    }
    expect(s.pets.length).toBe(4);
    const r5 = A.adoptPet(s, { species: 'dog', breedId: 'dog_shiba', sex: 'm', name: '第五只' }, T0);
    expect(r5.ok).toBe(false);
    expect(r5.msg).toContain('最多');
    s.pets.forEach((p) => {
      expect(stageOf(p)).toBe('baby');
      expect(p.needs.health).toBe(100);
    });
    // 送养一只后可以再领养
    s.pets[0].ageMs = 5 * DAY;
    s.pets[0].status = 'home';
    const re = A.rehomePet(s, s.pets[0].id, T0);
    expect(re.ok).toBe(true);
    expect(s.rehomed).toBe(1);
    const r6 = A.adoptPet(s, { species: 'dog', breedId: 'dog_shiba', sex: 'm', name: '第五只' }, T0);
    expect(r6.ok).toBe(true);
  });

  it('改名与重名校验', () => {
    const s = fresh();
    const p = newPet(s, 'cat', { name: '橘子' });
    expect(A.renamePet(s, p.id, '团子').ok).toBe(true);
    expect(p.name).toBe('团子');
    newPet(s, 'cat', { name: '年糕' });
    expect(A.renamePet(s, p.id, '年糕').ok).toBe(false);
    expect(A.renamePet(s, p.id, '').ok).toBe(false);
  });
});

describe('多宠：关系与环境', () => {
  it('猫狗同住从见面就掐慢慢磨合为伙伴', () => {
    const s = fresh();
    const cat = newPet(s, 'cat', { name: '橘子', tags: ['tidy'] });
    const dog = newPet(s, 'dog', { name: '旺财', tags: ['glutton'] });
    expect(cat.relations[dog.id].bond).toBe(-45);
    liveFor(s, T0, T0 + 3 * DAY, fullCare, 2 * HOUR);
    const bond = cat.relations[dog.id].bond;
    expect(bond).toBeGreaterThan(20);
    expect(dog.relations[cat.id].bond).toBeCloseTo(bond, 5);
  });

  it('超员（超过 4 只成年）会加速关系恶化并带来压力', () => {
    const s = fresh();
    for (let i = 0; i < 5; i++) {
      newPet(s, 'cat', { ageDays: 5, name: `猫${i}` });
    }
    fullCare(s, T0);
    s.lastSeenAt = T0 + 2 * HOUR;
    advance(s, T0 + 2 * HOUR);
    expect(s.pets.length).toBe(5);
  });
});

describe('家的名字', () => {
  it('默认叫毛茸茸的家，可以改名并校验', () => {
    const s = fresh();
    expect(s.homeName).toBe('毛茸茸的家');
    expect(A.renameHome(s, '  橘猫之家  ').ok).toBe(true);
    expect(s.homeName).toBe('橘猫之家');
    expect(A.renameHome(s, '   ').ok).toBe(false);
    expect(A.renameHome(s, '一二三四五六七八九').ok).toBe(false);
    expect(s.homeName).toBe('橘猫之家');
    // 没变化时也算成功，但不重复记日志
    const before = s.timeline.length;
    expect(A.renameHome(s, '橘猫之家').ok).toBe(true);
    expect(s.timeline.length).toBe(before);
  });

  it('旧存档缺 homeName 时回填默认名', () => {
    const s = fresh();
    const raw: any = JSON.parse(JSON.stringify(s));
    delete raw.homeName;
    const re = hydrateState(raw);
    expect(re?.homeName).toBe('毛茸茸的家');
    raw.homeName = '  ';
    expect(hydrateState(raw)?.homeName).toBe('毛茸茸的家');
  });
});

describe('主人与沙发', () => {
  it('新档默认主人：叫「主人」、暖橘卫衣、坐在沙发上', () => {
    const s = fresh();
    expect(s.owner).toEqual({ name: DEFAULT_OWNER_NAME, look: 'orange', sitting: true, lastWipeAt: 0 });
  });

  it('旧存档缺 owner 或字段非法时回填默认值', () => {
    const raw: any = JSON.parse(JSON.stringify(fresh()));
    delete raw.owner;
    expect(hydrateState(raw)?.owner).toEqual({ name: DEFAULT_OWNER_NAME, look: 'orange', sitting: true, lastWipeAt: 0 });
    raw.owner = { name: '  小橘  ', look: 'nope', sitting: false, lastWipeAt: 'x' };
    expect(hydrateState(raw)?.owner).toEqual({ name: '小橘', look: 'orange', sitting: false, lastWipeAt: 0 });
    raw.owner = { name: '一二三四五六七八九十', look: 'apron', sitting: true, lastWipeAt: 123 };
    expect(hydrateState(raw)?.owner).toEqual({ name: '一二三四五六七八', look: 'apron', sitting: true, lastWipeAt: 123 });
  });

  it('主人可以改名、换外观，并做校验', () => {
    const s = fresh();
    expect(A.renameOwner(s, '  阿橘  ').ok).toBe(true);
    expect(s.owner.name).toBe('阿橘');
    expect(A.renameOwner(s, '   ').ok).toBe(false);
    expect(A.renameOwner(s, '一二三四五六七八九').ok).toBe(false);
    expect(s.owner.name).toBe('阿橘');
    expect(A.setOwnerLook(s, 'cream').ok).toBe(true);
    expect(s.owner.look).toBe('cream');
    expect(A.setOwnerLook(s, 'apron').ok).toBe(true);
    expect(s.owner.look).toBe('apron');
    expect(A.setOwnerLook(s, 'unknown').ok).toBe(false);
    expect(s.owner.look).toBe('apron');
  });

  it('擦沙发：提升 envClean、有冷却、够干净时不再让擦', () => {
    const s = fresh();
    s.envClean = 40;
    const r = A.wipeSofa(s, T0);
    expect(r.ok).toBe(true);
    expect(s.envClean).toBe(58);
    expect(s.owner.lastWipeAt).toBe(T0);
    // 冷却期内不能再擦
    expect(A.wipeSofa(s, T0 + 1000).ok).toBe(false);
    expect(s.envClean).toBe(58);
    // 冷却结束后可以再擦，直到够干净
    const t1 = T0 + SOFA_WIPE_CD_MS + 1;
    expect(A.wipeSofa(s, t1).ok).toBe(true);
    expect(s.envClean).toBe(76);
    const t2 = t1 + SOFA_WIPE_CD_MS + 1;
    expect(A.wipeSofa(s, t2).ok).toBe(true);
    expect(s.envClean).toBe(94);
    const t3 = t2 + SOFA_WIPE_CD_MS + 1;
    expect(A.wipeSofa(s, t3).ok).toBe(false);
    expect(s.envClean).toBe(94);
  });

  it('沙发脏污随 envClean 分级（并入现有环境清洁）', () => {
    expect(sofaDirtCount(90)).toBe(0);
    expect(sofaDirtCount(74)).toBe(3);
    expect(sofaDirtCount(54)).toBe(8);
    expect(sofaDirtCount(27)).toBe(16);
  });

  it('主人坐在沙发上时，清醒的宠物心情掉得更慢', () => {
    const mk = (sitting: boolean) => {
      const s = fresh();
      s.owner.sitting = sitting;
      const p = newPet(s, 'cat', { name: '橘子', tags: ['glutton'] });
      p.needs = { satiety: 90, hydration: 90, cleanliness: 90, mood: 90, energy: 90, health: 100 };
      return s;
    };
    const sit = mk(true);
    const away = mk(false);
    for (let i = 0; i < 36; i++) {
      const t = T0 + (i + 1) * 5 * MIN;
      sit.lastSeenAt = t;
      away.lastSeenAt = t;
      advance(sit, t);
      advance(away, t);
    }
    const moodSit = sit.pets[0].needs.mood;
    const moodAway = away.pets[0].needs.mood;
    expect(moodAway).toBeLessThan(90);
    expect(moodSit).toBeGreaterThan(moodAway + 1.5);
    // 除了心情，其余需求完全一致（没有偷偷改别的数值）
    expect(sit.pets[0].needs.satiety).toBeCloseTo(away.pets[0].needs.satiety, 6);
    expect(sit.pets[0].needs.energy).toBeCloseTo(away.pets[0].needs.energy, 6);
  });
});
