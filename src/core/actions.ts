import { BREEDS, ILLNESSES, ITEMS, JOBS, SERVICES, SPECIES } from './data';
import { chance, pickOne, randRange, weightedIndex } from './rng';
import { isOwnerLook, ownerLookDef, SOFA_CLEAN_ENOUGH, SOFA_WIPE_CD_MS, SOFA_WIPE_GAIN } from './owner';
import {
  addPet,
  clamp,
  createPet,
  findMateFor,
  hasIllness,
  localDateKey,
  logEvent,
  randomTags,
  removeIllness,
  stageOf,
} from './sim';
import {
  BOARD_PRICE_PER_DAY,
  DAILY_ALLOWANCE,
  DAY,
  FEEDER_PORTION_PRICE,
  HOUR,
  JOBS_PER_DAY,
  MAX_ADULT_PETS,
  MAX_BOARD_DAYS,
  MAX_FEEDER_PORTIONS,
  NEIGHBOR_COVER_MS,
  WEAN_MS,
} from './types';
import type { GameState, JobDef, Pet, ServiceDef, SpeciesId, TagId } from './types';

export interface ActionResult {
  ok: boolean;
  msg: string;
  kind?: 'good' | 'warn' | 'info';
}

const ok = (msg: string, kind: ActionResult['kind'] = 'good'): ActionResult => ({ ok: true, msg, kind });
const fail = (msg: string): ActionResult => ({ ok: false, msg, kind: 'warn' });

export function findPet(state: GameState, id: string): Pet | undefined {
  return state.pets.find((p) => p.id === id);
}

function cdLeft(pet: Pet, key: string, now: number): number {
  const until = pet.cooldowns[key] ?? 0;
  return Math.max(0, until - now);
}

function setCd(pet: Pet, key: string, now: number, ms: number): void {
  pet.cooldowns[key] = now + ms;
}

function cdFail(name: string, ms: number): ActionResult {
  const s = Math.ceil(ms / 1000);
  return fail(s >= 60 ? `${name}要先歇一会儿，大约 ${Math.ceil(s / 60)} 分钟后再来吧。` : `${name}要先缓一缓，${s} 秒后再来。`);
}

function baseOk(pet: Pet, now: number): string | null {
  if (!pet) return '找不到这只小家伙。';
  if (pet.status === 'boarding') return `${pet.name}正在寄养店，接回家才能互动。`;
  if (pet.status !== 'home') return `${pet.name}已经不在家里了。`;
  return null;
}

// ============================================================
// 喂食 / 喝水
// ============================================================

export function feedMain(state: GameState, petId: string, now: number): ActionResult {
  const pet = findPet(state, petId);
  if (!pet) return fail('找不到这只小家伙。');
  const err = baseOk(pet, now);
  if (err) return fail(err);
  const sp = SPECIES[pet.species];
  const foodId = sp.foodId;
  const def = ITEMS[foodId];
  if ((state.inventory[foodId] ?? 0) <= 0) return fail(`没有${def.name}了，去商店买一点吧。`);
  if (pet.asleep) return fail(`${pet.name}睡得正香，别吵它，等它醒了再喂吧。`);
  if (pet.needs.satiety >= 95) return fail(`${pet.name}已经吃得肚皮滚圆，实在吃不下了。`);
  if (pet.spoiled > 60 && chance(state, 0.32)) {
    pet.needs.mood = clamp(pet.needs.mood - 1);
    return fail(`${pet.name}闻了闻，嫌弃地走开了——零食吃多了，嘴被惯刁了。`);
  }
  state.inventory[foodId] -= 1;
  const overfeed = pet.needs.satiety > 86;
  pet.needs.satiety = clamp(pet.needs.satiety + 40);
  pet.needs.hydration = clamp(pet.needs.hydration + 4);
  pet.needs.mood = clamp(pet.needs.mood + 2);
  pet.needs.cleanliness = clamp(pet.needs.cleanliness - 2);
  pet.weight += overfeed ? 0.06 : 0.018;
  pet.attachment = clamp(pet.attachment + 0.3);
  pet.lastInteractionAt = now;
  if (overfeed) {
    if (chance(state, 0.14) && !hasIllness(pet, 'gastro')) {
      pet.illnesses.push({ id: 'gastro', since: now, duringAbsence: false });
      logEvent(state, pet, 'warn', `${pet.name}吃得太撑了，闹起了肚子：肠胃炎。`);
      return ok(`${pet.name}吃得太撑了，没过多久就开始闹肚子……`, 'warn');
    }
    logEvent(state, pet, 'info', `${pet.name}又吃撑了，肚皮圆滚滚的。`, false);
    return ok(`${pet.name}吃撑了，打了个响亮的饱嗝。下次别喂这么急啦。`, 'warn');
  }
  logEvent(state, pet, 'info', `${pet.name}吃了一份${def.name}。`, false);
  return ok(`${pet.name}把${def.name}吃得干干净净。`);
}

export function feedTreat(state: GameState, petId: string, now: number): ActionResult {
  const pet = findPet(state, petId);
  if (!pet) return fail('找不到这只小家伙。');
  const err = baseOk(pet, now);
  if (err) return fail(err);
  const sp = SPECIES[pet.species];
  const treatId = sp.treatId;
  const def = ITEMS[treatId];
  if ((state.inventory[treatId] ?? 0) <= 0) return fail(`没有${def.name}了，去商店买一点吧。`);
  if (pet.asleep) return fail(`${pet.name}睡着了，小零食等它醒了再给吧。`);
  if (pet.needs.satiety >= 98) return fail(`${pet.name}实在塞不下了。`);
  state.inventory[treatId] -= 1;
  pet.needs.mood = clamp(pet.needs.mood + 10);
  pet.needs.satiety = clamp(pet.needs.satiety + 8);
  pet.weight += 0.045;
  pet.spoiled = clamp(pet.spoiled + 1.6);
  pet.attachment = clamp(pet.attachment + 0.5);
  pet.lastInteractionAt = now;
  logEvent(state, pet, 'info', `${pet.name}吃了一根${def.name}，开心得直摇尾巴。`, false);
  return ok(`${pet.name}吃到${def.name}，眼睛都亮了。`);
}

export function giveWater(state: GameState, petId: string, now: number): ActionResult {
  const pet = findPet(state, petId);
  if (!pet) return fail('找不到这只小家伙。');
  const err = baseOk(pet, now);
  if (err) return fail(err);
  if (pet.asleep) return fail(`${pet.name}睡着了，水碗里有水，它醒了自然会喝。`);
  if (pet.needs.hydration > 92) return fail(`${pet.name}不渴，舔了舔嘴唇走开了。`);
  pet.needs.hydration = clamp(pet.needs.hydration + 48);
  pet.attachment = clamp(pet.attachment + 0.1);
  pet.lastInteractionAt = now;
  return ok(`你给${pet.name}换了一碗清水，它咕咚咕咚喝了个够。`);
}

// ============================================================
// 抚摸 / 玩耍 / 清洁 / 教导
// ============================================================

const PET_LINES: Record<SpeciesId, string[]> = {
  cat: ['{name}眯起眼睛，发出呼噜呼噜的声音。', '{name}用脑袋蹭了蹭你的手心。', '{name}翻了个身，把肚皮露给了你。'],
  dog: ['{name}的尾巴摇成了螺旋桨！', '{name}一个劲儿地往你怀里拱。', '{name}舔了舔你的手，一脸满足。'],
  rabbit: ['{name}舒服得眯起了眼睛，鼻子一耸一耸的。', '{name}把脑袋贴在你的手心，一动不动。', '{name}轻轻磨了磨牙，表示很满意。'],
};

export function petPet(state: GameState, petId: string, now: number): ActionResult {
  const pet = findPet(state, petId);
  if (!pet) return fail('找不到这只小家伙。');
  const err = baseOk(pet, now);
  if (err) return fail(err);
  const left = cdLeft(pet, 'pet', now);
  if (left > 0) return cdFail(`先让${pet.name}`, left);
  const tags = new Set(pet.tags);
  const d = 0.85 + (pet.bold / 100) * 0.3;
  if (pet.asleep) pet.asleep = false;
  // 还不够熟、又高冷：可能躲开
  if (tags.has('aloof') && pet.attachment < 25 && chance(state, 0.45)) {
    setCd(pet, 'pet', now, 15_000);
    return fail(`${pet.name}一扭头躲开了——你们还没那么熟。多陪陪它吧。`);
  }
  pet.pets30m = pet.pets30m.filter((x) => now - x < 30 * 60_000);
  const k = pet.pets30m.length;
  const diminish = Math.max(0.35, 1 - 0.18 * k);
  const spMul = pet.species === 'dog' ? 1.15 : pet.species === 'cat' ? 1.0 : 0.9;
  const tagMul = tags.has('affectionate') ? 1.5 : tags.has('aloof') ? 0.55 : 1;
  const attachMul = pet.attachment < 25 ? 0.6 : 1;
  const heatMul = pet.inHeatUntil > now ? 0.7 : 1;
  const gain = 7 * spMul * tagMul * diminish * attachMul * heatMul * d;
  pet.needs.mood = clamp(pet.needs.mood + gain);
  pet.attachment = clamp(pet.attachment + 0.8 * (1 - pet.attachment / 140));
  pet.spoiled = clamp(pet.spoiled + 0.08);
  pet.bold = clamp(pet.bold + 0.05);
  pet.pets30m.push(now);
  pet.lastInteractionAt = now;
  setCd(pet, 'pet', now, 45_000);
  const line = pickOne(state, PET_LINES[pet.species]).replace('{name}', pet.name);
  if (k >= 4) return ok(`${line}（它有点被撸烦了，歇一会儿再摸吧）`, 'info');
  return ok(line);
}

const PLAY_LINES: Record<SpeciesId, { withToy: string; noToy: string }> = {
  cat: {
    withToy: '{name}扑向逗猫棒，飞檐走壁，玩得不亦乐乎！',
    noToy: '{name}追着自己的尾巴转了好几圈，玩累了才停下。',
  },
  dog: {
    withToy: '你牵着{name}在楼下溜了一大圈，它开心得直蹦！',
    noToy: '你带{name}下楼走了走，它一路嗅个不停。',
  },
  rabbit: {
    withToy: '{name}在客厅里蹦蹦跳跳地放风，还钻进了草编隧道里。',
    noToy: '{name}在客厅里蹦跶了一会儿，来了个原地腾空转体。',
  },
};

export function playWith(state: GameState, petId: string, now: number): ActionResult {
  const pet = findPet(state, petId);
  if (!pet) return fail('找不到这只小家伙。');
  const err = baseOk(pet, now);
  if (err) return fail(err);
  const left = cdLeft(pet, 'play', now);
  if (left > 0) return cdFail(`${pet.name}`, left);
  if (pet.asleep) return fail(`${pet.name}睡得正香，等它醒了再陪它玩吧。`);
  if (pet.illnesses.length > 0) return fail(`${pet.name}正不舒服呢，没力气玩，先给它治病吧。`);
  if (pet.needs.energy < 18) return fail(`${pet.name}累得直打哈欠，先让它歇一会儿。`);
  const tags = new Set(pet.tags);
  if (pet.attachment < 20 && !tags.has('affectionate') && chance(state, 0.35)) {
    setCd(pet, 'play', now, 3 * 60_000);
    return fail(`${pet.name}不太想理你，自己趴到一边去了。`);
  }
  if (pet.needs.mood < 20 && tags.has('timid') && chance(state, 0.25)) {
    setCd(pet, 'play', now, 3 * 60_000);
    return fail(`${pet.name}有点害怕，缩在角落里不肯出来。`);
  }
  const base = pet.species === 'dog' ? 14 : pet.species === 'cat' ? 11 : 10;
  const tagMul = tags.has('affectionate') ? 1.25 : tags.has('aloof') ? 0.8 : 1;
  const gain = base * tagMul + (state.hasToy ? 3.5 : 0);
  pet.needs.mood = clamp(pet.needs.mood + gain);
  pet.needs.energy = clamp(pet.needs.energy - 7);
  pet.needs.cleanliness = clamp(pet.needs.cleanliness - 4);
  pet.needs.satiety = clamp(pet.needs.satiety - 2.5);
  pet.needs.hydration = clamp(pet.needs.hydration - 1.5);
  pet.weight = Math.max(0.45, pet.weight - 0.02);
  pet.attachment = clamp(pet.attachment + 1.1);
  pet.bold = clamp(pet.bold + 0.5);
  pet.lastInteractionAt = now;
  setCd(pet, 'play', now, 20 * 60_000);
  const line = (state.hasToy ? PLAY_LINES[pet.species].withToy : PLAY_LINES[pet.species].noToy).replace('{name}', pet.name);
  logEvent(state, pet, 'info', line, false);
  return ok(line);
}

export function cleanUp(state: GameState, petId: string, now: number): ActionResult {
  const pet = findPet(state, petId);
  if (!pet) return fail('找不到这只小家伙。');
  const err = baseOk(pet, now);
  if (err) return fail(err);
  const left = cdLeft(pet, 'clean', now);
  if (left > 0) return cdFail(`${pet.name}的窝刚收拾过`, left);
  const hasLitter = (state.inventory.litter ?? 0) > 0;
  if (hasLitter) state.inventory.litter -= 1;
  state.envClean = clamp(state.envClean + (hasLitter ? 55 : 26));
  pet.needs.cleanliness = clamp(pet.needs.cleanliness + (hasLitter ? 40 : 20));
  pet.needs.mood = clamp(pet.needs.mood + (pet.tags.includes('tidy') ? 4 : 2));
  pet.attachment = clamp(pet.attachment + 0.15);
  pet.lastInteractionAt = now;
  setCd(pet, 'clean', now, 15 * 60_000);
  if (!hasLitter) {
    return ok(`没有清洁垫料了，你只好先简单收拾了一下。去商店补一点吧。`, 'warn');
  }
  return ok(`你把${pet.name}的窝、砂盆和地板都收拾得干干净净。`);
}

const TRAIN_LINES = [
  '你耐心地教了{name}一会儿，它好像听懂了，又好像没有。',
  '训练了一阵，{name}规矩了不少，零食的诱惑也没那么大了。',
  '你一遍遍示范，{name}歪着头看了半天，总算做对了一次。',
];

export function trainPet(state: GameState, petId: string, now: number): ActionResult {
  const pet = findPet(state, petId);
  if (!pet) return fail('找不到这只小家伙。');
  const err = baseOk(pet, now);
  if (err) return fail(err);
  const left = cdLeft(pet, 'train', now);
  if (left > 0 || pet.asleep) return fail(`${pet.name}现在没法专心，等它醒着、歇够了再教吧。`);
  if (pet.illnesses.length > 0) return fail(`${pet.name}病着呢，训练的事等好了再说。`);
  pet.bold = clamp(pet.bold + 0.8);
  pet.spoiled = clamp(pet.spoiled - 1.4);
  pet.needs.mood = clamp(pet.needs.mood - 1.5);
  if (pet.attachment < 60) pet.attachment = clamp(pet.attachment - 0.1);
  else pet.attachment = clamp(pet.attachment + 0.25);
  pet.lastInteractionAt = now;
  setCd(pet, 'train', now, 10 * 60_000);
  return ok(pickOne(state, TRAIN_LINES).replace('{name}', pet.name), 'info');
}

// ============================================================
// 用药 / 医院
// ============================================================

export function giveMedicine(state: GameState, petId: string, illnessId: string, now: number): ActionResult {
  const pet = findPet(state, petId);
  if (!pet) return fail('找不到这只小家伙。');
  const ill = pet.illnesses.find((i) => i.id === illnessId);
  if (!ill) return fail('这个病已经好了。');
  const def = ILLNESSES[ill.id as keyof typeof ILLNESSES];
  const item = ITEMS[def.medicine];
  if ((state.inventory[def.medicine] ?? 0) <= 0) return fail(`没有${item.name}了，去医院看诊或者去商店买。`);
  state.inventory[def.medicine] -= 1;
  removeIllness(pet, ill.id);
  pet.needs.health = clamp(pet.needs.health + 4);
  pet.needs.mood = clamp(pet.needs.mood + 2);
  if (ill.id === 'obesity') pet.weight = Math.max(0.9, pet.weight - 0.22);
  pet.lastInteractionAt = now;
  logEvent(state, pet, 'good', `${pet.name}用了${item.name}，${def.name}好多了。`);
  return ok(`${pet.name}吃了${item.name}，精神明显好起来了。`);
}

export function vetService(state: GameState, petId: string, serviceId: ServiceDef['id'], now: number): ActionResult {
  const pet = findPet(state, petId);
  if (!pet) return fail('找不到这只小家伙。');
  if (pet.status !== 'home') return fail(pet.status === 'boarding' ? `${pet.name}在寄养店，接回家再带它去医院。` : `${pet.name}不在家。`);
  const svc = SERVICES[serviceId];
  if (state.coins < svc.price) return fail(`钱不够，${svc.name}需要 ¥${svc.price}。去接点零工吧。`);
  if (serviceId === 'neuter') {
    if (pet.neutered) return fail(`${pet.name}已经做过绝育了。`);
    if (stageOf(pet) === 'baby') return fail(`${pet.name}还太小，等长大一点再做绝育。`);
    if (pet.pregnant) return fail(`${pet.name}正怀着宝宝，现在不能做绝育。`);
  }
  if (serviceId === 'consult' && pet.illnesses.length === 0 && pet.needs.health >= 95) {
    return fail(`${pet.name}健健康康的，医生检查了一圈说不用开药（这钱就不收了）。`);
  }
  state.coins -= svc.price;
  if (serviceId === 'consult') {
    const had = pet.illnesses.map((i) => ILLNESSES[i.id].name);
    pet.illnesses = [];
    pet.needs.health = clamp(pet.needs.health + 20);
    pet.needs.mood = clamp(pet.needs.mood - 3);
    pet.lastInteractionAt = now;
    const msg = had.length
      ? `医生给${pet.name}做了检查、开了药，${had.join('、')}都治好了。`
      : `医生给${pet.name}做了个全面检查，健康 +20。`;
    logEvent(state, pet, 'good', msg);
    return ok(msg);
  }
  if (serviceId === 'vaccine') {
    pet.vaccineUntil = now + 14 * DAY;
    pet.needs.mood = clamp(pet.needs.mood - 2);
    logEvent(state, pet, 'good', `${pet.name}打了疫苗，14 天内不容易感冒和闹肚子了。`);
    return ok(`${pet.name}打了疫苗，接下来两周都有保护。`);
  }
  if (serviceId === 'deworm') {
    const hadParasites = removeIllness(pet, 'parasites');
    pet.dewormedAt = now;
    logEvent(state, pet, 'good', hadParasites ? `${pet.name}做了驱虫，寄生虫被清干净了。` : `${pet.name}做了常规驱虫。`);
    return ok(hadParasites ? `${pet.name}做了驱虫，虫子被清掉了。` : `${pet.name}做了体内外驱虫，30 天内不会长寄生虫。`);
  }
  if (serviceId === 'neuter') {
    pet.neutered = true;
    pet.inHeatUntil = 0;
    pet.lifespanMs = Math.round(pet.lifespanMs * 1.1);
    pet.needs.mood = clamp(pet.needs.mood + 5);
    logEvent(state, pet, 'good', `${pet.name}做了绝育手术，以后不会再发情，寿命也延长了约 10%。`);
    return ok(`${pet.name}做完绝育了，医生说恢复得很好。`);
  }
  return fail('未知的服务。');
}

// ============================================================
// 商店 / 领养 / 配种 / 送养
// ============================================================

export function buyItem(state: GameState, itemId: string, now: number): ActionResult {
  const def = ITEMS[itemId];
  if (!def) return fail('没有这件商品。');
  if (def.kind === 'toy') {
    if (state.hasToy) return fail('家里已经有玩具了。');
    if (state.coins < def.price) return fail(`钱不够，${def.name}要 ¥${def.price}。`);
    state.coins -= def.price;
    state.hasToy = true;
    return ok(`买了一套${def.name}，以后陪它们玩效果更好。`);
  }
  if (state.coins < def.price) return fail(`钱不够，${def.name}要 ¥${def.price}。去接点零工吧。`);
  state.coins -= def.price;
  const qty = def.pack ?? 1;
  state.inventory[itemId] = (state.inventory[itemId] ?? 0) + qty;
  return ok(`买到了：${def.name} ×${qty}。`);
}

export interface AdoptReq {
  species: SpeciesId;
  breedId: string;
  sex: 'm' | 'f';
  name: string;
  tags?: TagId[];
}

export function adoptPet(state: GameState, req: AdoptReq, now: number): ActionResult {
  if (state.pets.length >= MAX_ADULT_PETS) {
    return fail('家里最多住 4 只，已经满了。先给某一只找个新家，或者等宝宝长大一点再说。');
  }
  const name = req.name.trim();
  if (!name) return fail('先给它起个名字吧。');
  if (name.length > 8) return fail('名字最多 8 个字。');
  if (state.pets.some((p) => p.name === name)) return fail('家里已经有一只叫这个名字的了。');
  const breed = BREEDS[req.breedId];
  if (!breed || breed.species !== req.species) return fail('品种不对。');
  const pet = createPet(state, {
    species: req.species,
    breedId: req.breedId,
    sex: req.sex,
    name,
    tags: req.tags && req.tags.length ? req.tags : randomTags(state),
    now,
    ageMs: 0,
  });
  addPet(state, pet);
  logEvent(state, pet, 'good', `${name}来到了这个家。欢迎回家！`);
  return ok(`欢迎${name}回家！它还是一只幼崽，好好照顾它吧。`);
}

export function matePet(state: GameState, motherId: string, now: number): ActionResult {
  const mother = findPet(state, motherId);
  if (!mother) return fail('找不到这只小家伙。');
  if (mother.sex !== 'f') return fail('只有母宠才能怀孕。');
  if (mother.neutered) return fail(`${mother.name}已经绝育了。`);
  if (mother.pregnant) return fail(`${mother.name}已经怀上了。`);
  if (stageOf(mother) !== 'adult') return fail(`${mother.name}还没成年（或者已经老了），现在不适合生育。`);
  if (mother.inHeatUntil <= now) return fail(`${mother.name}现在不在发情期。`);
  if (mother.status !== 'home') return fail(`${mother.name}不在家。`);
  const father = findMateFor(state, mother);
  if (!father) {
    return fail(`家里没有同物种、未绝育的成年公${SPECIES[mother.species].name}，配不了种。`);
  }
  if (father.asleep && mother.asleep) return fail('两只都睡着了，改天再说吧。');
  const sp = SPECIES[mother.species];
  const litterSize = weightedIndex(state, sp.litterWeights) + 1;
  const hours = sp.pregnancyHours * randRange(state, 0.94, 1.06);
  mother.pregnant = {
    fatherId: father.id,
    father: { name: father.name, breedId: father.breedId, tags: [...father.tags] },
    conceivedAt: now,
    dueAt: now + hours * HOUR,
    litterSize,
  };
  mother.inHeatUntil = 0;
  mother.attachment = clamp(mother.attachment + 2);
  mother.needs.energy = clamp(mother.needs.energy - 6);
  logEvent(
    state,
    mother,
    'good',
    `配种成功！${mother.name}怀上了${father.name}的宝宝，预产期大约在 ${Math.round(hours / 24 * 10) / 10} 天后。`,
  );
  return ok(`配种成功！${mother.name}怀孕了，大约 ${Math.round(hours / 24 * 10) / 10} 天后生产。这段时间要多照顾它。`);
}

export function rehomePet(state: GameState, petId: string, now: number): ActionResult {
  const pet = findPet(state, petId);
  if (!pet) return fail('找不到这只小家伙。');
  if (pet.status === 'boarding') return fail('它在寄养店，接回来再送养吧。');
  const name = pet.name;
  state.pets = state.pets.filter((p) => p.id !== petId);
  state.rehomed += 1;
  for (const other of state.pets) {
    const rel = other.relations[petId];
    if (rel && (rel.kin || rel.sibling || rel.bond >= 45)) other.needs.mood = clamp(other.needs.mood - 5);
    delete other.relations[petId];
  }
  logEvent(state, null, 'info', `你为${name}找了一个新家。希望它在那边过得好。`);
  return ok(`${name}被新家庭接走了。祝它幸福。`, 'info');
}

export function renameHome(state: GameState, raw: string): ActionResult {
  const name = raw.replace(/\s+/g, ' ').trim();
  if (!name) return fail('家的名字不能为空。');
  if (name.length > 8) return fail('家的名字最多 8 个字。');
  if (name === state.homeName) return ok('家的名字没有变化。', 'info');
  state.homeName = name;
  logEvent(state, null, 'info', `这个家改名叫「${name}」了。`);
  return ok(`这个家以后就叫「${name}」了。`);
}

// ============================================================
// 主人与沙发
// ============================================================

export function renameOwner(state: GameState, raw: string): ActionResult {
  const name = raw.replace(/\s+/g, ' ').trim();
  if (!name) return fail('主人的名字不能为空。');
  if (name.length > 8) return fail('名字最多 8 个字。');
  if (name === state.owner.name) return ok('主人的名字没有变化。', 'info');
  const old = state.owner.name;
  state.owner.name = name;
  logEvent(state, null, 'info', `「${old}」改名叫「${name}」了——是房间里的主人。`);
  return ok(`以后就叫你「${name}」了。`);
}

export function setOwnerLook(state: GameState, look: string): ActionResult {
  if (!isOwnerLook(look)) return fail('没有这套外观。');
  const def = ownerLookDef(look);
  if (state.owner.look === look) return ok(`已经穿着「${def.name}」了。`, 'info');
  state.owner.look = look;
  return ok(`主人换上了「${def.name}」。`);
}

/** 擦沙发：和现有 envClean 挂钩，沙发脏了会一起拖累家里环境 */
export function wipeSofa(state: GameState, now: number): ActionResult {
  const left = state.owner.lastWipeAt + SOFA_WIPE_CD_MS - now;
  if (left > 0) return fail(`刚擦过沙发，${Math.ceil(left / 1000)} 秒后再来吧。`);
  if (state.envClean >= SOFA_CLEAN_ENOUGH) return fail('沙发已经很干净了，不用再擦。');
  state.owner.lastWipeAt = now;
  const before = state.envClean;
  state.envClean = clamp(state.envClean + SOFA_WIPE_GAIN);
  const gain = Math.round(state.envClean - before);
  logEvent(state, null, 'info', `你把沙发擦干净了，靠垫也拍了拍（环境清洁 +${gain}）。`, false);
  return ok(`你把沙发擦得干干净净，靠垫也拍了拍（环境清洁 +${gain}）。`);
}

export function renamePet(state: GameState, petId: string, raw: string): ActionResult {
  const pet = findPet(state, petId);
  if (!pet) return fail('找不到这只小家伙。');
  const name = raw.trim();
  if (!name) return fail('名字不能为空。');
  if (name.length > 8) return fail('名字最多 8 个字。');
  if (state.pets.some((p) => p.id !== petId && p.name === name)) return fail('家里已经有一只叫这个名字的了。');
  const old = pet.name;
  pet.name = name;
  for (const other of state.pets) {
    if (other.parents?.motherId === petId) other.parents.motherName = name;
  }
  logEvent(state, pet, 'info', `${old}改名叫${name}了。`);
  return ok(`以后它就叫${name}了。`);
}

// ============================================================
// 经济：签到 / 零工
// ============================================================

export function canSignIn(state: GameState, now: number): boolean {
  return state.daily.lastSignDate !== localDateKey(now);
}

function yesterdayKey(now: number): string {
  return localDateKey(now - DAY);
}

export function signIn(state: GameState, now: number): ActionResult {
  const today = localDateKey(now);
  if (state.daily.lastSignDate === today) return fail('今天已经领过家用啦，明天再来。');
  state.daily.signStreak = state.daily.lastSignDate === yesterdayKey(now) ? state.daily.signStreak + 1 : 1;
  state.daily.lastSignDate = today;
  state.coins += DAILY_ALLOWANCE;
  return ok(`今日家用到账 +¥${DAILY_ALLOWANCE}（连续签到 ${state.daily.signStreak} 天）。`);
}

export function jobsLeft(state: GameState, now: number): number {
  const dk = localDateKey(now);
  if (state.daily.jobsDate !== dk) return JOBS_PER_DAY;
  return Math.max(0, JOBS_PER_DAY - state.daily.jobsDone);
}

export function claimJob(state: GameState, jobId: JobDef['id'], score: number, now: number): ActionResult {
  const dk = localDateKey(now);
  if (state.daily.jobsDate !== dk) {
    state.daily.jobsDate = dk;
    state.daily.jobsDone = 0;
  }
  if (state.daily.jobsDone >= JOBS_PER_DAY) return fail('今天已经打过两份工了，明天再来吧。');
  const job = JOBS[jobId];
  const s = Math.max(0, Math.min(3, score));
  const reward = job.rewards[Math.max(0, s - 1)];
  state.coins += reward;
  state.daily.jobsDone += 1;
  return ok(`零工结束，${job.name}赚到 ¥${reward}。`);
}

// ============================================================
// 外出托付
// ============================================================

export function buyFeeder(state: GameState, now: number): ActionResult {
  if (state.hasFeeder) return fail('家里已经有自动喂食器了。');
  if (state.coins < 60) return fail('钱不够，自动喂食器要 ¥60。');
  state.coins -= 60;
  state.hasFeeder = true;
  state.feederPortions = 2;
  return ok('自动喂食器装好了（附赠 2 份粮）。出门前记得把它加满。');
}

export function addFeederPortions(state: GameState, n: number, now: number): ActionResult {
  if (!state.hasFeeder) return fail('还没有自动喂食器。');
  const room = MAX_FEEDER_PORTIONS - state.feederPortions;
  if (room <= 0) return fail('喂食器已经装满了（最多 6 份）。');
  const add = Math.min(n, room);
  const cost = add * FEEDER_PORTION_PRICE;
  if (state.coins < cost) return fail(`钱不够，加 ${add} 份粮要 ¥${cost}。`);
  state.coins -= cost;
  state.feederPortions += add;
  return ok(`给喂食器加了 ${add} 份粮，现在有 ${state.feederPortions} 份（约能顶 ${Math.round(state.feederPortions * 5.5)} 小时）。`);
}

export function giveNeighborKey(state: GameState, now: number): ActionResult {
  if (state.neighborUntil > now) {
    return fail('邻居已经答应帮忙了，这次托付还没过期。');
  }
  state.neighborUntil = now + NEIGHBOR_COVER_MS;
  return ok('你把备用钥匙交给了邻居。接下来 3 天，你不在家时邻居会每天来喂食、添水、铲屎。');
}

export function scheduleBoarding(state: GameState, days: number, now: number): ActionResult {
  if (days < 1 || days > MAX_BOARD_DAYS) return fail(`寄养天数要在 1–${MAX_BOARD_DAYS} 天之间。`);
  if (state.boardingScheduledDays > 0) return fail('已经预约过寄养了，要改的话先取消。');
  const cost = days * BOARD_PRICE_PER_DAY;
  if (state.coins < cost) return fail(`钱不够，寄养 ${days} 天要 ¥${cost}。`);
  state.coins -= cost;
  state.boardingScheduledDays = days;
  return ok(`预约了 ${days} 天寄养（¥${cost}）。下次你离开游戏时，家里所有宠物会被自动送去寄养店。`);
}

export function cancelBoarding(state: GameState, now: number): ActionResult {
  const days = state.boardingScheduledDays;
  if (days <= 0) return fail('还没有预约寄养。');
  state.coins += days * BOARD_PRICE_PER_DAY;
  state.boardingScheduledDays = 0;
  return ok(`已取消寄养预约，¥${days * BOARD_PRICE_PER_DAY} 全额退回。`);
}

export function toggleSlowMode(state: GameState, now: number): ActionResult {
  state.settings.slowMode = !state.settings.slowMode;
  return ok(state.settings.slowMode ? '已开启慢养模式：成长和衰老速度变为 1/3。' : '已关闭慢养模式，恢复正常成长速度。', 'info');
}

/** 给 UI 用：这只宠物身上有哪种病可以立刻用药 */
export function availableMedicines(state: GameState, pet: Pet): { illnessId: string; name: string; icon: string; qty: number }[] {
  return pet.illnesses.map((i) => {
    const def = ILLNESSES[i.id];
    const item = ITEMS[def.medicine];
    return { illnessId: i.id, name: item.name, icon: item.icon, qty: state.inventory[def.medicine] ?? 0 };
  });
}

