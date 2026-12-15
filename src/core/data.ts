import type {
  BreedDef,
  IllnessDef,
  IllnessId,
  ItemDef,
  JobDef,
  ServiceDef,
  SpeciesId,
  TagDef,
  TagId,
} from './types';
import { DAY, HOUR } from './types';

export interface SpeciesDef {
  id: SpeciesId;
  name: string;
  icon: string;
  foodId: string;
  treatId: string;
  /** 玩耍动作的叫法：逗猫 / 遛弯 / 放风 */
  playName: string;
  playEmoji: string;
  petVerb: string;
  sound: string;
  babyDays: number;
  adultDays: number;
  lifespanDays: number;
  /** 发情间隔（天） */
  heatIntervalDays: number;
  /** 怀孕时长（小时） */
  pregnancyHours: number;
  /** 每窝数量权重 [1,2,3] */
  litterWeights: [number, number, number];
  baseWeight: number;
  lead: string;
}

export const SPECIES: Record<SpeciesId, SpeciesDef> = {
  cat: {
    id: 'cat',
    name: '猫',
    icon: '🐱',
    foodId: 'cat_food',
    treatId: 'cat_treat',
    playName: '逗猫',
    playEmoji: '🪶',
    petVerb: '撸',
    sound: '喵',
    babyDays: 2.5,
    adultDays: 12,
    lifespanDays: 20.5,
    heatIntervalDays: 5,
    pregnancyHours: 58,
    litterWeights: [34, 46, 20],
    baseWeight: 1.0,
    lead: '傲娇又黏人，会用尾巴表达心情。',
  },
  dog: {
    id: 'dog',
    name: '狗',
    icon: '🐶',
    foodId: 'dog_food',
    treatId: 'dog_treat',
    playName: '遛弯',
    playEmoji: '🎾',
    petVerb: '摸',
    sound: '汪',
    babyDays: 2.5,
    adultDays: 12.5,
    lifespanDays: 21,
    heatIntervalDays: 7,
    pregnancyHours: 62,
    litterWeights: [38, 44, 18],
    baseWeight: 1.0,
    lead: '热情直白，需要每天出门放放风。',
  },
  rabbit: {
    id: 'rabbit',
    name: '兔',
    icon: '🐰',
    foodId: 'rabbit_food',
    treatId: 'rabbit_treat',
    playName: '放风',
    playEmoji: '🥕',
    petVerb: '摸',
    sound: '咕',
    babyDays: 2,
    adultDays: 10.5,
    lifespanDays: 18,
    heatIntervalDays: 4,
    pregnancyHours: 52,
    litterWeights: [18, 42, 40],
    baseWeight: 1.0,
    lead: '安静胆小，需要干净的空间和干草。',
  },
};

export const SPECIES_ORDER: SpeciesId[] = ['cat', 'dog', 'rabbit'];

export const BREEDS: Record<string, BreedDef> = {
  // ----- 猫 -----
  cat_orange: {
    id: 'cat_orange',
    species: 'cat',
    name: '橘猫',
    desc: '十个橘猫九个胖，还有一个特别胖。',
    ears: 'pointed',
    tail: 'long',
    palette: {
      main: '#f0a04b',
      shade: '#d07a2c',
      light: '#ffe6c2',
      point: '#f0a04b',
      eye: '#3f7d3a',
      nose: '#e8787a',
      inner: '#f4a7a0',
      pattern: 'stripes',
    },
  },
  cat_tabby: {
    id: 'cat_tabby',
    species: 'cat',
    name: '狸花猫',
    desc: '中华田园猫，身手矫健，自带虎斑。',
    ears: 'pointed',
    tail: 'long',
    palette: {
      main: '#9b8568',
      shade: '#6f5c46',
      light: '#e6dabf',
      point: '#7d6b52',
      eye: '#c9a227',
      nose: '#b9776f',
      inner: '#c99890',
      pattern: 'stripes',
    },
  },
  cat_tuxedo: {
    id: 'cat_tuxedo',
    species: 'cat',
    name: '奶牛猫',
    desc: '猫中哈士奇，精力旺盛的拆家预备役。',
    ears: 'pointed',
    tail: 'long',
    palette: {
      main: '#3b3a45',
      shade: '#26252d',
      light: '#fbf6ec',
      point: '#3b3a45',
      eye: '#e8b93a',
      nose: '#e58a8a',
      inner: '#d98f8f',
      pattern: 'tuxedo',
    },
  },
  cat_ragdoll: {
    id: 'cat_ragdoll',
    species: 'cat',
    name: '布偶猫',
    desc: '温柔的大布偶，喜欢被人抱在怀里。',
    ears: 'pointed',
    tail: 'long',
    fluff: true,
    palette: {
      main: '#f4ecdd',
      shade: '#d9c8ae',
      light: '#fffcfa',
      point: '#6d5748',
      eye: '#4f8fd0',
      nose: '#e9a2a2',
      inner: '#f0b6b6',
      pattern: 'colorpoint',
    },
  },
  cat_black: {
    id: 'cat_black',
    species: 'cat',
    name: '黑猫',
    desc: '玄猫镇宅，夜里只看得见两只金眼睛。',
    ears: 'pointed',
    tail: 'long',
    palette: {
      main: '#34323d',
      shade: '#22212a',
      light: '#4a4856',
      point: '#34323d',
      eye: '#f0c242',
      nose: '#b76a6a',
      inner: '#a56666',
      pattern: 'none',
    },
  },
  // ----- 狗 -----
  dog_shiba: {
    id: 'dog_shiba',
    species: 'dog',
    name: '柴犬',
    desc: '表情包大户，倔强又爱干净。',
    ears: 'pointed',
    tail: 'curl',
    palette: {
      main: '#e0973f',
      shade: '#b97327',
      light: '#fdf1dc',
      point: '#e0973f',
      eye: '#3a2a20',
      nose: '#2b2320',
      inner: '#f1b3a6',
      pattern: 'tuxedo',
    },
  },
  dog_corgi: {
    id: 'dog_corgi',
    species: 'dog',
    name: '柯基',
    desc: '小短腿大屁股，跑起来一颠一颠。',
    ears: 'pointed',
    tail: 'stub',
    palette: {
      main: '#e6a04a',
      shade: '#bd7a2e',
      light: '#fff4e2',
      point: '#e6a04a',
      eye: '#3a2a20',
      nose: '#2b2320',
      inner: '#f1b3a6',
      pattern: 'tuxedo',
    },
  },
  dog_border: {
    id: 'dog_border',
    species: 'dog',
    name: '边牧',
    desc: '狗界智商天花板，无聊了就开始拆家。',
    ears: 'floppy',
    tail: 'wag',
    palette: {
      main: '#2f2f38',
      shade: '#1e1e26',
      light: '#fbfaf5',
      point: '#2f2f38',
      eye: '#8a5a2a',
      nose: '#1a1a1a',
      inner: '#d9a0a0',
      pattern: 'tuxedo',
    },
  },
  dog_golden: {
    id: 'dog_golden',
    species: 'dog',
    name: '金毛',
    desc: '大暖男，对谁都摇尾巴，就是掉毛有点多。',
    ears: 'floppy',
    tail: 'wag',
    fluff: true,
    palette: {
      main: '#e8b25c',
      shade: '#c48c3c',
      light: '#fdf0cf',
      point: '#e8b25c',
      eye: '#3a2a20',
      nose: '#2b2320',
      inner: '#e5a79c',
      pattern: 'none',
    },
  },
  dog_poodle: {
    id: 'dog_poodle',
    species: 'dog',
    name: '泰迪',
    desc: '卷毛小机灵，黏人又爱撒娇。',
    ears: 'floppy',
    tail: 'stub',
    fluff: true,
    palette: {
      main: '#b97a4e',
      shade: '#965c37',
      light: '#e0b089',
      point: '#b97a4e',
      eye: '#2a1d17',
      nose: '#2a1d17',
      inner: '#d8a48a',
      pattern: 'none',
    },
  },
  // ----- 兔 -----
  rabbit_lop: {
    id: 'rabbit_lop',
    species: 'rabbit',
    name: '垂耳兔',
    desc: '两只大耳朵垂下来，脾气好得没边。',
    ears: 'lop',
    tail: 'puff',
    palette: {
      main: '#d9b38c',
      shade: '#b58c64',
      light: '#f8ead8',
      point: '#8a6a4c',
      eye: '#3a2a20',
      nose: '#e39a9a',
      inner: '#edb4b0',
      pattern: 'none',
    },
  },
  rabbit_white: {
    id: 'rabbit_white',
    species: 'rabbit',
    name: '小白兔',
    desc: '红眼睛白毛团，人见人爱。',
    ears: 'upright',
    tail: 'puff',
    palette: {
      main: '#f6f2ec',
      shade: '#d8cfc4',
      light: '#ffffff',
      point: '#f6f2ec',
      eye: '#d0534f',
      nose: '#f0a0a0',
      inner: '#f3b7bc',
      pattern: 'none',
    },
  },
  rabbit_dutch: {
    id: 'rabbit_dutch',
    species: 'rabbit',
    name: '荷兰兔',
    desc: '黑白拼色的小绅士，穿了一身小礼服。',
    ears: 'upright',
    tail: 'puff',
    palette: {
      main: '#f4efe7',
      shade: '#d6cec2',
      light: '#ffffff',
      point: '#5b4a40',
      eye: '#3a2a20',
      nose: '#e39a9a',
      inner: '#edb4b0',
      pattern: 'dutch',
    },
  },
  rabbit_grey: {
    id: 'rabbit_grey',
    species: 'rabbit',
    name: '灰兔',
    desc: '毛色像一团小乌云，安静又贪吃。',
    ears: 'upright',
    tail: 'puff',
    palette: {
      main: '#a8a29b',
      shade: '#837d77',
      light: '#eee9e2',
      point: '#7d7770',
      eye: '#2f2622',
      nose: '#c98d8d',
      inner: '#cfa3a0',
      pattern: 'none',
    },
  },
};

export const BREEDS_BY_SPECIES: Record<SpeciesId, BreedDef[]> = {
  cat: Object.values(BREEDS).filter((b) => b.species === 'cat'),
  dog: Object.values(BREEDS).filter((b) => b.species === 'dog'),
  rabbit: Object.values(BREEDS).filter((b) => b.species === 'rabbit'),
};

export const TAGS: Record<TagId, TagDef> = {
  affectionate: {
    id: 'affectionate',
    name: '黏人',
    desc: '喜欢贴着你。被冷落时格外难过；抚摸和互动效果 +50%。',
    color: '#ff8fa3',
  },
  aloof: {
    id: 'aloof',
    name: '高冷',
    desc: '不太主动，但情绪稳定；心情掉得慢，抚摸效果打六折。',
    color: '#8e9bd6',
  },
  glutton: {
    id: 'glutton',
    name: '贪吃',
    desc: '饿得快（饱食掉得快 30%），也更容易吃胖。',
    color: '#f2a24b',
  },
  timid: {
    id: 'timid',
    name: '胆小',
    desc: '一点动静就紧张，生病的概率稍高。',
    color: '#b391d9',
  },
  destructive: {
    id: 'destructive',
    name: '拆家',
    desc: '无聊或心情差时会搞破坏：啃沙发、翻垃圾桶、咬电线。',
    color: '#e0705a',
  },
  tidy: {
    id: 'tidy',
    name: '爱干净',
    desc: '脏得慢（清洁掉得慢 30%），脏了会格外难受。',
    color: '#5fb8a6',
  },
};

export const TAG_IDS = Object.keys(TAGS) as TagId[];

export const ILLNESSES: Record<IllnessId, IllnessDef> = {
  cold: {
    id: 'cold',
    name: '感冒',
    icon: '🤧',
    desc: '打喷嚏、流鼻涕、没精神。着凉或身子弱的时候容易得。',
    drain: 0.5,
    satietyMult: 1.0,
    hydrationMult: 1.0,
    moodDrain: 1.5,
    medicine: 'med_cold',
  },
  gastro: {
    id: 'gastro',
    name: '肠胃炎',
    icon: '🤢',
    desc: '上吐下泻，掉水掉得厉害。吃撑了或者环境太脏容易得。',
    drain: 0.62,
    satietyMult: 1.25,
    hydrationMult: 1.5,
    moodDrain: 2.0,
    medicine: 'med_gastro',
  },
  parasites: {
    id: 'parasites',
    name: '寄生虫',
    icon: '🪱',
    desc: '虫子抢营养，越来越瘦、毛色发暗。环境脏或太久没驱虫。',
    drain: 0.4,
    satietyMult: 1.15,
    hydrationMult: 1.0,
    moodDrain: 1.2,
    medicine: 'med_deworm',
  },
  dental: {
    id: 'dental',
    name: '口腔问题',
    icon: '🦷',
    desc: '牙疼吃不下，嘴里有味道。年纪大或零食吃太多。',
    drain: 0.3,
    satietyMult: 1.3,
    hydrationMult: 1.0,
    moodDrain: 1.5,
    medicine: 'med_dental',
  },
  obesity: {
    id: 'obesity',
    name: '肥胖',
    icon: '⚖️',
    desc: '太胖了，走两步就喘。控制饮食、多陪着动一动就会好。',
    drain: 0.18,
    satietyMult: 0.9,
    hydrationMult: 1.0,
    moodDrain: 0.8,
    medicine: 'med_diet',
  },
  senior: {
    id: 'senior',
    name: '老年病',
    icon: '🩺',
    desc: '年纪大了，身子骨一天不如一天，需要细心照料。',
    drain: 0.55,
    satietyMult: 1.0,
    hydrationMult: 1.0,
    moodDrain: 1.2,
    medicine: 'med_senior',
  },
  injury: {
    id: 'injury',
    name: '外伤',
    icon: '🩹',
    desc: '磕了碰了，走路一瘸一拐。拆家、打架都可能伤到。',
    drain: 0.45,
    satietyMult: 1.0,
    hydrationMult: 1.0,
    moodDrain: 1.8,
    medicine: 'med_injury',
  },
};

export const ITEMS: Record<string, ItemDef> = {
  cat_food: {
    id: 'cat_food',
    name: '猫粮',
    kind: 'food',
    icon: '🥣',
    price: 15,
    pack: 3,
    species: 'cat',
    desc: '一份猫粮，饱食 +40。买一次 3 份。',
  },
  dog_food: {
    id: 'dog_food',
    name: '狗粮',
    kind: 'food',
    icon: '🦴',
    price: 18,
    pack: 3,
    species: 'dog',
    desc: '一份狗粮，饱食 +40。买一次 3 份。',
  },
  rabbit_food: {
    id: 'rabbit_food',
    name: '兔粮干草',
    kind: 'food',
    icon: '🌾',
    price: 12,
    pack: 3,
    species: 'rabbit',
    desc: '一把干草加兔粮，饱食 +38。买一次 3 份。',
  },
  cat_treat: {
    id: 'cat_treat',
    name: '猫条',
    kind: 'treat',
    icon: '🐟',
    price: 8,
    pack: 2,
    species: 'cat',
    desc: '心情 +10，但吃多了会惯出挑食的毛病。买一次 2 根。',
  },
  dog_treat: {
    id: 'dog_treat',
    name: '肉干',
    kind: 'treat',
    icon: '🥓',
    price: 8,
    pack: 2,
    species: 'dog',
    desc: '心情 +10，但吃多了会惯出挑食的毛病。买一次 2 片。',
  },
  rabbit_treat: {
    id: 'rabbit_treat',
    name: '胡萝卜干',
    kind: 'treat',
    icon: '🥕',
    price: 8,
    pack: 2,
    species: 'rabbit',
    desc: '心情 +10，但吃多了会惯出挑食的毛病。买一次 2 根。',
  },
  med_cold: { id: 'med_cold', name: '感冒药', kind: 'medicine', icon: '💊', price: 22, desc: '治愈感冒。', cures: 'cold' },
  med_gastro: { id: 'med_gastro', name: '肠胃药', kind: 'medicine', icon: '💊', price: 24, desc: '治愈肠胃炎。', cures: 'gastro' },
  med_deworm: { id: 'med_deworm', name: '驱虫药', kind: 'medicine', icon: '💊', price: 20, desc: '治愈寄生虫。', cures: 'parasites' },
  med_dental: { id: 'med_dental', name: '口腔护理', kind: 'medicine', icon: '🪥', price: 28, desc: '治愈口腔问题。', cures: 'dental' },
  med_diet: { id: 'med_diet', name: '减肥处方粮', kind: 'medicine', icon: '🥗', price: 30, desc: '治愈肥胖，体重降下来。', cures: 'obesity' },
  med_senior: { id: 'med_senior', name: '老年护理', kind: 'medicine', icon: '💊', price: 35, desc: '缓解老年病。', cures: 'senior' },
  med_injury: { id: 'med_injury', name: '外伤药', kind: 'medicine', icon: '🩹', price: 22, desc: '治愈外伤。', cures: 'injury' },
  litter: {
    id: 'litter',
    name: '清洁垫料',
    kind: 'supply',
    icon: '🧹',
    price: 12,
    pack: 2,
    desc: '猫砂 / 尿垫 / 兔笼垫料。每次清洁用掉 1 份。',
  },
  toy: {
    id: 'toy',
    name: '家居玩具',
    kind: 'toy',
    icon: '🧶',
    price: 35,
    desc: '逗猫棒、磨牙绳、草球……一次买齐，玩耍效果更好。',
  },
};

export const ITEM_ORDER = Object.keys(ITEMS);

export const SERVICES: Record<ServiceDef['id'], ServiceDef> = {
  consult: {
    id: 'consult',
    name: '看诊',
    icon: '🩺',
    price: 45,
    desc: '一次治好所有疾病，健康 +20。',
  },
  vaccine: {
    id: 'vaccine',
    name: '打疫苗',
    icon: '💉',
    price: 60,
    desc: '14 天内感冒、肠胃炎概率大幅降低。',
  },
  deworm: {
    id: 'deworm',
    name: '驱虫',
    icon: '🐛',
    price: 25,
    desc: '体内外驱虫，30 天内不会得寄生虫。',
  },
  neuter: {
    id: 'neuter',
    name: '绝育',
    icon: '🏥',
    price: 80,
    desc: '不再发情，情绪更稳定，寿命延长约 10%。',
  },
};

export const JOBS: Record<JobDef['id'], JobDef> = {
  pet_shop: {
    id: 'pet_shop',
    name: '宠物店零工',
    icon: '🛍️',
    desc: '帮店主把新到的货摆上货架，眼疾手快。',
    rewards: [12, 22, 32],
    guide: '光标来回滑动，停在绿色区域时按「上架」。',
  },
  dog_walk: {
    id: 'dog_walk',
    name: '遛邻居的狗',
    icon: '🦮',
    desc: '邻居加班，托你带他家的大金毛出去遛一圈。',
    rewards: [15, 26, 38],
    guide: '看准时机按「稳住」，三件事都处理妥当就能拿满。',
  },
};

/** 品种稀有度不影响数值，仅用于领养页排序 */
export const NAME_POOL: Record<SpeciesId, string[]> = {
  cat: ['橘子', '团子', '奶盖', '芝麻', '煤球', '年糕', '布丁', '花卷', '元宝', '汤圆', '可乐', '糯米', '雪球', '咪咪', '芒果'],
  dog: ['旺财', '豆豆', '馒头', '土豆', '大黄', '阿福', '可乐', '多多', '旺仔', '奶糖', '墩墩', '麦芽', '团子', '年糕'],
  rabbit: ['兔兔', '白白', '麻薯', '奶糖', '灰灰', '萝卜', '棉花', '团子', '小满', '布丁', '雪糕', '芝麻'],
};

export const EPITAPHS = {
  illness: [
    '它撑了很久，只是没能等到你好起来的那一天。',
    '如果那天早点带它去看医生，也许结局会不一样。',
    '它走的时候很安静。下辈子，找个会照顾人的家吧。',
    '它把一生都交给了你，包括最后那段难熬的日子。',
  ],
  runaway: [
    '它不是不爱这个家，只是太饿、太累、太失望了。',
    '它走的时候回头看了一眼，然后钻进了巷子深处。',
    '也许某个下雨的傍晚，它会在别人家的屋檐下想起你。',
    '它把最喜欢的玩具留在了门口，自己走了。',
  ],
  oldage: [
    '它活了很长、很好的一生，最后是在睡梦里离开的。',
    '谢谢你陪它走完这一程。它走的时候很安详。',
    '它只是老了，走不动了，在晒过太阳的垫子上睡着了。',
    '这一生有你，它觉得很满足。',
  ],
};

export const RANDOM_EVENTS = {
  destructive: [
    '{name}把沙发角啃出了一个洞，还一脸无辜地看着你。',
    '{name}翻倒了垃圾桶，满地狼藉。',
    '{name}把纸巾撕成了雪花，玩得可开心了。',
    '{name}把桌上的数据线咬断了，心在滴血。',
    '{name}把花盆推下了窗台，土撒了一地。',
  ],
  destructiveInjured: [
    '{name}拆家的时候磕伤了腿，走路一瘸一拐的。',
  ],
  zoomies: [
    '{name}突然在客厅里上蹿下跳跑酷，拦都拦不住。',
  ],
  hairball: [
    '{name}吐了一团毛球，一脸嫌弃地走开了。',
  ],
  company: [
    '{name}和{other}挤在一起打了个盹。',
    '{name}给{other}舔了舔毛，画面很温馨。',
    '{name}和{other}追着玩了好一会儿。',
  ],
  fight: [
    '{name}和{other}又打起来了，毛都炸了。',
    '{name}冲{other}哈气，谁也不让谁。',
    '{name}追着{other}满屋子跑，一片鸡飞狗跳。',
  ],
  jealous: [
    '{name}看到你摸{other}，气得扭过头去。',
    '{name}挤到你和{other}中间，非要你摸它不可。',
    '{name}吃醋了，在一边故意弄出很大的动静。',
  ],
};

export const TIME = { DAY, HOUR };
