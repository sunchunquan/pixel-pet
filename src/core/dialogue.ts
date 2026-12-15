import { ILLNESSES, SPECIES } from './data';
import { localHour, stageOf } from './sim';
import type { GameState, Pet, SpeciesId } from './types';
import { DAY, HOUR } from './types';

type Ctx =
  | 'sick'
  | 'hungry'
  | 'thirsty'
  | 'dirty'
  | 'houseDirty'
  | 'heat'
  | 'lonely'
  | 'sad'
  | 'sleep'
  | 'pregnant'
  | 'nursing'
  | 'baby'
  | 'senior'
  | 'happy'
  | 'walkRequest'
  | 'morning'
  | 'night';

const LINES: Record<Ctx, string[]> = {
  sick: [
    '{name}蔫蔫地趴着，鼻子干干的，看起来不太舒服。',
    '{name}缩成一团，连最爱的小零食都提不起兴趣。',
    '{name}没什么精神，呼吸有点重……快看看它哪里不舒服。',
  ],
  hungry: [
    '{name}的肚子咕咕叫，眼巴巴地盯着食盆。',
    '{name}绕着你转圈，时不时瞟一眼放粮的柜子。',
    '{name}把空碗舔得锃亮，抬头委屈地看着你。',
    '“{sound}……”{name}饿了。',
  ],
  thirsty: [
    '{name}舔了舔干干的嘴唇，水碗已经见底了。',
    '{name}在空水碗边转来转去。',
    '{name}眼巴巴地望着水龙头。',
  ],
  dirty: [
    '{name}身上有点味道了，毛也乱糟糟的。',
    '{name}不停地挠痒痒，该收拾一下窝了。',
    '{name}踩了一脚灰，留下了一串小脚印。',
  ],
  houseDirty: [
    '家里该收拾了，{name}嫌弃地绕开了砂盆。',
    '{name}对着乱糟糟的窝皱了皱鼻子。',
  ],
  heat: [
    '{name}坐立不安，叫声比平时多，总想往外跑。',
    '{name}在地上翻来覆去，还时不时哼唧几声。',
    '{name}变得格外黏人，蹭完你又突然跑开。',
  ],
  lonely: [
    '{name}趴在门口，耳朵一直朝着你的方向。',
    '{name}叼着玩具来找你，好像在说“陪我玩一会儿嘛”。',
    '{name}蹭了蹭你的裤脚，抬头望着你。',
    '{name}趴在窗边发呆，背影有点落寞。',
  ],
  sad: [
    '{name}无精打采地趴着，尾巴都懒得动。',
    '{name}缩在角落里，看起来心情不太好。',
    '{name}叹了口气（如果它会叹气的话）。',
  ],
  sleep: [
    'Zzz……{name}睡得正香。',
    '{name}团成一团，梦里还在吧唧嘴。',
    '{name}的小肚皮一起一伏，睡得很沉。',
  ],
  pregnant: [
    '{name}的肚子圆滚滚的，走路都小心翼翼的。',
    '{name}最近特别能吃，还在窝里转来转去地踩来踩去。',
    '{name}趴着的时候会侧过身，小心地护着肚子。',
  ],
  nursing: [
    '{name}寸步不离地守着宝宝，警惕地抬头看了看你。',
    '{name}温柔地给小家伙们舔毛。',
    '{name}喂完奶，累得直接瘫倒了。',
  ],
  baby: [
    '{name}还只是个毛茸茸的小团子，走两步就会摔一跤。',
    '{name}好奇地嗅来嗅去，对什么都新鲜。',
    '{name}奶声奶气地叫了一声。',
    '{name}跌跌撞撞地跟在你脚边。',
  ],
  senior: [
    '{name}动作慢了许多，喜欢趴在有阳光的地方。',
    '{name}走几步就要歇一歇，但看到你仍然会摇尾巴。',
    '{name}的毛里多了几根白须，眼神却依然温柔。',
  ],
  happy: [
    '{name}心满意足地眯着眼，尾巴轻轻晃着。',
    '{name}在屋里溜达了一圈，心情不错的样子。',
    '{name}伸了个大大的懒腰，真舒服呀。',
    '{name}凑过来闻了闻你的手，又心满意足地趴下了。',
  ],
  walkRequest: [
    '{name}叼着牵引绳蹲在门口，尾巴摇得像风扇——该出门了！',
    '{name}在门口来回踱步，急得直哼唧。',
  ],
  morning: [
    '早上好！{name}早就醒了，正等着你呢。',
    '{name}伸了个懒腰，新的一天开始啦。',
  ],
  night: [
    '夜深了，{name}打了个大大的哈欠。',
    '{name}揉了揉眼睛，往窝里挪了挪。',
  ],
};

const SPECIES_FLAVOR: Record<SpeciesId, Partial<Record<Ctx, string[]>>> = {
  cat: {
    hungry: ['“喵——”{name}的叫声拖得老长，它饿了。'],
    happy: ['{name}在沙发扶手上踩起了奶。', '{name}把尾巴竖得笔直，心情很好。'],
    sleep: ['{name}把自己团成一个毛球，尾巴盖住了鼻子。'],
  },
  dog: {
    happy: ['{name}咧嘴吐着舌头，尾巴快摇断了。'],
    lonely: ['{name}把下巴搁在你的鞋上，眼巴巴地等你理它。'],
    walkRequest: ['{name}把牵引绳叼到你面前，“汪！”'],
  },
  rabbit: {
    happy: ['{name}原地蹦起来，在半空中扭了一下身子。', '{name}侧身躺倒，后腿一蹬，进入了放松模式。'],
    sleep: ['{name}缩成一个毛茸茸的团子，耳朵还竖着。'],
  },
};

const VARS = (pet: Pet) => ({ name: pet.name, sound: SPECIES[pet.species].sound });

function fill(tpl: string, pet: Pet): string {
  const vars = VARS(pet);
  return tpl.replace(/\{(\w+)\}/g, (_, k) => (vars as Record<string, string>)[k] ?? '');
}

function pickAny(pet: Pet, arr: string[]): string {
  return fill(arr[Math.floor(Math.random() * arr.length)], pet);
}

/** 判断某只宠物此刻最想说的话；返回 null 表示没有特别想说的 */
export function ambientLine(state: GameState, pet: Pet, now: number, hourOverride?: number): string | null {
  if (pet.status !== 'home') return null;
  const hour = hourOverride ?? localHour(now);
  const n = pet.needs;
  const stage = stageOf(pet);

  if (pet.illnesses.length > 0 && Math.random() < 0.75) {
    return pickAny(pet, LINES.sick);
  }
  if (pet.pregnant) return pickAny(pet, LINES.pregnant);
  if (pet.nursingUntil > now) return pickAny(pet, LINES.nursing);
  if (n.satiety < 28) return pickSpecies(pet, 'hungry');
  if (n.hydration < 25) return pickSpecies(pet, 'thirsty');
  if (n.cleanliness < 25) return pickAny(pet, LINES.dirty);
  if (state.envClean < 20 && Math.random() < 0.6) return pickAny(pet, LINES.houseDirty);
  if (pet.inHeatUntil > now) return pickAny(pet, LINES.heat);
  if (pet.asleep) return pickAny(pet, LINES.sleep);
  if (now - pet.lastInteractionAt > 8 * HOUR) return pickSpecies(pet, 'lonely');
  if (n.mood < 30) return pickAny(pet, LINES.sad);
  if (pet.species === 'dog' && stage === 'adult' && hour >= 7 && hour < 20 && n.energy > 55 && Math.random() < 0.3) {
    return pickSpecies(pet, 'walkRequest');
  }
  if (stage === 'baby' && Math.random() < 0.5) return pickAny(pet, LINES.baby);
  if (stage === 'senior' && Math.random() < 0.5) return pickAny(pet, LINES.senior);
  if (hour >= 6 && hour < 9 && Math.random() < 0.35) return pickAny(pet, LINES.morning);
  if (hour >= 21 && Math.random() < 0.4) return pickAny(pet, LINES.night);
  if (n.mood > 60 && n.satiety > 50 && n.cleanliness > 50) return pickSpecies(pet, 'happy');
  return null;
}

// 按物种挑选风味台词
function pickSpecies(pet: Pet, ctx: Ctx): string {
  const flavor = SPECIES_FLAVOR[pet.species][ctx];
  const pool = flavor && flavor.length ? flavor : LINES[ctx];
  return pickAny(pet, pool);
}

/** 外出回来后的问候 */
export function welcomeBackLine(pet: Pet, awayMs: number): string {
  const days = awayMs / DAY;
  if (days >= 3) return `${pet.name}听到开门声，从窝里探出头，犹豫了一下才慢慢蹭过来。`;
  if (days >= 1) return `${pet.name}早就守在门口了，一见到你就“${SPECIES[pet.species].sound}”地叫了起来。`;
  return `${pet.name}抬头看了你一眼，继续干自己的事去了。`;
}

/** 详情页/卡片上的一句话状态摘要 */
export function statusSummary(state: GameState, pet: Pet, now: number): string {
  const n = pet.needs;
  if (pet.illnesses.length) {
    const names = pet.illnesses.map((i) => ILLNESSES[i.id].name).join('、');
    return `生病了：${names}`;
  }
  if (pet.pregnant) return `怀孕中 · 还有约 ${Math.max(0, Math.round((pet.pregnant.dueAt - now) / HOUR))} 小时生产`;
  if (pet.inHeatUntil > now) return '发情期 · 情绪躁动';
  if (pet.asleep) return '睡着了';
  if (pet.status === 'boarding') return '在寄养店';
  if (n.satiety < 25) return '饿坏了';
  if (n.hydration < 25) return '渴坏了';
  if (n.cleanliness < 25) return '脏兮兮';
  if (n.mood < 30) return '心情低落';
  if (pet.nursingUntil > now) return '在哺乳宝宝';
  if (n.energy < 25) return '有点累了';
  return '状态不错';
}
