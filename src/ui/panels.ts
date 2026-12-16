import * as A from '../core/actions';
import {
  BREEDS,
  BREEDS_BY_SPECIES,
  ILLNESSES,
  ITEMS,
  JOBS,
  NAME_POOL,
  SERVICES,
  SPECIES,
  SPECIES_ORDER,
  TAGS,
} from '../core/data';
import { absenceInfo, ageDays, DEFAULT_HOME_NAME, findMateFor, relationLabel, STAGE_NAME, stageOf } from '../core/sim';
import { statusSummary } from '../core/dialogue';
import { DEFAULT_OWNER_NAME, OWNER_LOOKS } from '../core/owner';
import { OWNER_PREVIEW_URL } from '../art/ownerSprites';
import { exportState, importState } from '../core/save';
import type { GameState, JobDef, Pet, ServiceDef, SimEvent, SpeciesId, Stage } from '../core/types';
import {
  BOARD_PRICE_PER_DAY,
  DAY,
  FEEDER_PORTION_PRICE,
  HOUR,
  ILLNESS_DEATH_MS,
  JOBS_PER_DAY,
  MAX_ADULT_PETS,
  MAX_BOARD_DAYS,
  MAX_FEEDER_PORTIONS,
  MIN,
} from '../core/types';
import type { CatchUpReport } from '../core/sim';
import { clampNum, coinsPill, confirmDialog, h, iconImg, openSheet, petSpriteUrl, promptDialog, spriteUrlByBreed, timeFull, timeHM, timeMD, toast } from './dom';
import type { SheetHandle } from './dom';

export interface Ctx {
  state: GameState;
  now(): number;
  engine: import('../art/roomEngine').RoomEngine;
  changed(): void;
  bubble(petId: string, text: string, ms?: number): void;
  openDetail(petId: string): void;
  startMinigame(jobId: JobDef['id']): void;
  replaceState(s: GameState): void;
  resetGame(): void;
}

// ============================================================
// 通用小组件
// ============================================================

type NeedKey = 'satiety' | 'hydration' | 'cleanliness' | 'mood' | 'energy' | 'health';

export const NEED_DEFS: { key: NeedKey; label: string; icon: string; color: string }[] = [
  { key: 'satiety', label: '饱食', icon: 'bowl', color: '#f2a24b' },
  { key: 'hydration', label: '水分', icon: 'drop', color: '#6fa8dc' },
  { key: 'cleanliness', label: '清洁', icon: 'bubbles', color: '#7fc9c0' },
  { key: 'mood', label: '心情', icon: 'heart', color: '#ff8fa3' },
  { key: 'energy', label: '精力', icon: 'bolt', color: '#ffd75c' },
  { key: 'health', label: '健康', icon: 'cross', color: '#7fc98a' },
];

export function barColor(v: number): string {
  if (v >= 55) return '#7fc98a';
  if (v >= 30) return '#f2a24b';
  return '#e8645a';
}

export function petFaceImg(pet: Pet, cls = 'px'): HTMLElement {
  return h('img', { src: petSpriteUrl(pet, 'sit', 0, false), class: cls, alt: '' });
}

export function stageCn(pet: Pet): Stage {
  return stageOf(pet);
}

export function kindLabel(kind: string): string {
  if (kind === 'illness') return '病死';
  if (kind === 'runaway') return '离家出走';
  return '善终';
}

function tagEl(id: string): HTMLElement {
  const t = TAGS[id as keyof typeof TAGS];
  return h('span', { class: 'tag', style: { background: `${t.color}33`, borderColor: t.color } }, t.name);
}

function modalHeadRight(hd: SheetHandle, state: GameState): void {
  hd.setRight(coinsPill(state.coins));
}

function petChips(state: GameState, selectedId: string | null, onPick: (id: string) => void): HTMLElement {
  return h(
    'div',
    { class: 'chips' },
    state.pets.map((p) =>
      h(
        'button',
        { class: `chip${p.id === selectedId ? ' on' : ''}`, onClick: () => onPick(p.id) },
        h('img', { src: petSpriteUrl(p), alt: '', class: 'px' }),
        p.name,
      ),
    ),
  );
}

function eventRows(events: { t: number; kind: string; text: string }[], limit = 8, withDate = false): HTMLElement {
  const list = events.slice(-limit).reverse();
  return h(
    'div',
    { class: 'event-list' },
    list.map((e) =>
      h('div', { class: `ev ${e.kind}` }, h('span', { class: 'tm' }, withDate ? timeFull(e.t) : timeHM(e.t)), h('span', {}, e.text)),
    ),
  );
}

// ============================================================
// 商店
// ============================================================

export function openShop(ctx: Ctx): void {
  const state = ctx.state;
  let tab: 'food' | 'medicine' | 'supply' = 'food';
  const tabs: { id: 'food' | 'medicine' | 'supply'; label: string; kinds: string[] }[] = [
    { id: 'food', label: '食物', kinds: ['food', 'treat'] },
    { id: 'medicine', label: '药品', kinds: ['medicine'] },
    { id: 'supply', label: '用品', kinds: ['supply', 'toy'] },
  ];
  openSheet({
    title: '商店',
    icon: 'bag',
    render: (hd) => {
      modalHeadRight(hd, state);
      const now = ctx.now();
      const cur = tabs.find((t) => t.id === tab)!;
      const items = Object.values(ITEMS).filter((it) => cur.kinds.includes(it.kind));
      return h(
        'div',
        {},
        h(
          'div',
          { class: 'tabs' },
          tabs.map((t) =>
            h(
              'button',
              {
                class: t.id === tab ? 'on' : '',
                onClick: () => {
                  tab = t.id;
                  hd.rebuild();
                },
              },
              t.label,
            ),
          ),
        ),
        items.map((def) => {
          const owned = def.kind === 'toy' ? (state.hasToy ? 1 : 0) : (state.inventory[def.id] ?? 0);
          const canBuy = state.coins >= def.price && !(def.kind === 'toy' && state.hasToy);
          return h(
            'div',
            { class: 'row' },
            h('div', { class: 'ic' }, def.icon),
            h(
              'div',
              { class: 'tx' },
              h(
                'b',
                {},
                def.name,
                def.pack && def.pack > 1 ? h('span', { class: 'tag' }, `一份 ${def.pack} 个`) : null,
                owned > 0 && def.kind !== 'toy' ? h('span', { class: 'tag' }, `有 ${owned}`) : null,
              ),
              h('small', {}, def.desc),
            ),
            h(
              'div',
              { class: 'rt' },
              h('span', { class: 'price' }, `¥${def.price}`),
              def.kind === 'toy' && state.hasToy
                ? h('span', { class: 'tag' }, '已拥有')
                : h(
                    'button',
                    {
                      class: 'btn small primary',
                      disabled: !canBuy,
                      onClick: () => {
                        const r = A.buyItem(state, def.id, now);
                        toast(r.msg, r.ok ? 'good' : 'warn');
                        if (r.ok) ctx.changed();
                        else hd.rebuild();
                      },
                    },
                    '购买',
                  ),
            ),
          );
        }),
        h('p', { class: 'note' }, '每天签到可领 ¥60 家用；钱不够时可以去「零工」接点活（每天最多 2 次）。'),
      );
    },
  });
}

// ============================================================
// 医院
// ============================================================

function serviceBlockReason(state: GameState, pet: Pet, id: ServiceDef['id']): string | null {
  if (pet.status !== 'home') return '不在家';
  if (state.coins < SERVICES[id].price) return '钱不够';
  if (id === 'consult' && pet.illnesses.length === 0 && pet.needs.health >= 95) return '很健康';
  if (id === 'neuter') {
    if (pet.neutered) return '已绝育';
    if (stageOf(pet) === 'baby') return '还太小';
    if (pet.pregnant) return '怀孕中';
  }
  return null;
}

export function openVet(ctx: Ctx, initialPetId?: string): void {
  const state = ctx.state;
  let sel = initialPetId && state.pets.some((p) => p.id === initialPetId) ? initialPetId : (state.pets[0]?.id ?? null);
  openSheet({
    title: '宠物医院',
    icon: 'cross',
    render: (hd) => {
      modalHeadRight(hd, state);
      const now = ctx.now();
      if (state.pets.length === 0) {
        return h('div', { class: 'empty' }, h('span', { class: 'big-emoji' }, '🏥'), '家里还没有毛孩子。');
      }
      const pet = state.pets.find((p) => p.id === sel) ?? state.pets[0];
      sel = pet.id;
      const illHtml =
        pet.illnesses.length === 0
          ? h('p', { class: 'note', style: { color: '#3f7d4a', margin: '2px 0 0' } }, '目前没有查出疾病，继续保持～')
          : h(
              'div',
              {},
              pet.illnesses.map((i) => {
                const def = ILLNESSES[i.id];
                const leftH = Math.max(0, (ILLNESS_DEATH_MS - (now - i.since)) / HOUR);
                return h(
                  'div',
                  { class: 'row', style: { padding: '6px 0' } },
                  h('div', { class: 'ic' }, def.icon),
                  h(
                    'div',
                    { class: 'tx' },
                    h('b', {}, def.name, h('span', { class: 'tag', style: { background: '#ffd2cb' } }, `约 ${leftH.toFixed(0)} 小时后危险`)),
                    h('small', {}, def.desc),
                  ),
                  h(
                    'div',
                    { class: 'rt' },
                    h(
                      'button',
                      {
                        class: 'btn small green',
                        disabled: (state.inventory[def.medicine] ?? 0) <= 0 || pet.status !== 'home',
                        onClick: () => {
                          const r = A.giveMedicine(state, pet.id, i.id, now);
                          toast(r.msg, r.ok ? 'good' : 'warn');
                          if (r.ok) {
                            ctx.engine.burst(pet.id, 'sparkle', 5);
                            ctx.changed();
                          }
                        },
                      },
                      `用药 (${state.inventory[def.medicine] ?? 0})`,
                    ),
                  ),
                );
              }),
            );

      return h(
        'div',
        {},
        petChips(state, pet.id, (id) => {
          sel = id;
          hd.rebuild();
        }),
        h(
          'div',
          { class: 'card' },
          h(
            'div',
            { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
            h('img', { src: petSpriteUrl(pet), class: 'px', style: { width: '54px', height: '48px' }, alt: '' }),
            h(
              'div',
              { style: { flex: '1', minWidth: '0' } },
              h('h3', { style: { margin: '0' } }, pet.name, h('span', { class: 'tag' }, STAGE_NAME[stageOf(pet)])),
              h('p', {}, `健康 ${Math.round(pet.needs.health)} / 100 · ${statusSummary(state, pet, now)}`),
            ),
          ),
          h('div', { style: { height: '6px' } }),
          illHtml,
        ),
        Object.values(SERVICES).map((svc) => {
          const reason = serviceBlockReason(state, pet, svc.id);
          const extra =
            svc.id === 'vaccine' && pet.vaccineUntil > now
              ? `保护期还有 ${Math.ceil((pet.vaccineUntil - now) / DAY)} 天`
              : svc.id === 'deworm'
                ? `上次驱虫：${Math.max(0, Math.round((now - pet.dewormedAt) / DAY))} 天前`
                : svc.id === 'neuter' && pet.neutered
                  ? '已经做过绝育'
                  : svc.desc;
          return h(
            'div',
            { class: 'row' },
            h('div', { class: 'ic' }, svc.icon),
            h(
              'div',
              { class: 'tx' },
              h('b', {}, svc.name, svc.id === 'consult' ? h('span', { class: 'tag' }, '治好全部疾病') : null),
              h('small', {}, extra),
            ),
            h(
              'div',
              { class: 'rt' },
              h('span', { class: 'price' }, `¥${svc.price}`),
              reason ? h('span', { class: 'tag' }, reason) : h(
                'button',
                {
                  class: 'btn small primary',
                  onClick: () => {
                    const r = A.vetService(state, pet.id, svc.id, now);
                    toast(r.msg, r.ok ? 'good' : 'warn');
                    if (r.ok) {
                      ctx.engine.burst(pet.id, 'sparkle', 4);
                      ctx.changed();
                    }
                  },
                },
                svc.id === 'consult' ? '看诊' : '安排',
              ),
            ),
          );
        }),
        h('p', { class: 'note' }, '病拖得越久越危险：轻症 7 天不治会撑不住，重症可能更早拖垮身体。药可以在商店买，也可以直接看诊一次治好。'),
      );
    },
  });
}

// ============================================================
// 领养
// ============================================================

function suggestName(state: GameState, species: SpeciesId, except?: string): string {
  const used = new Set(state.pets.map((p) => p.name));
  const pool = NAME_POOL[species].filter((n) => !used.has(n) && n !== except);
  if (!pool.length) return `${NAME_POOL[species][0]}${Math.floor(Math.random() * 90) + 10}`;
  return pool[Math.floor(Math.random() * pool.length)];
}

function adoptForm(ctx: Ctx, opts: { onAdopted?: () => void }): (hd: SheetHandle) => HTMLElement {
  const state = ctx.state;
  let species: SpeciesId = 'cat';
  let breedId = BREEDS_BY_SPECIES[species][0].id;
  let sex: 'm' | 'f' = Math.floor(Math.random() * 2) === 0 ? 'm' : 'f';
  let name = suggestName(state, species);

  return (hd: SheetHandle): HTMLElement => {
    const now = ctx.now();
    const breeds = BREEDS_BY_SPECIES[species];
    const full = state.pets.length >= MAX_ADULT_PETS;
    const nameInput = h('input', {
      type: 'text',
      value: name,
      maxLength: 8,
      placeholder: '给它起个名字',
      onInput: (e: Event) => {
        name = (e.target as HTMLInputElement).value;
      },
    }) as HTMLInputElement;
    return h(
      'div',
      {},
      h(
        'div',
        { class: 'tabs' },
        SPECIES_ORDER.map((sp) =>
          h(
            'button',
            {
              class: sp === species ? 'on' : '',
              onClick: () => {
                if (sp === species) return;
                species = sp;
                breedId = BREEDS_BY_SPECIES[sp][0].id;
                name = suggestName(state, sp);
                hd.rebuild();
              },
            },
            `${SPECIES[sp].icon} ${SPECIES[sp].name}`,
          ),
        ),
      ),
      h('p', { class: 'note', style: { marginTop: '0' } }, `${SPECIES[species].lead} 领养是免费的，它刚到家时还是一只幼崽。`),
      h(
        'div',
        { class: 'breed-grid' },
        breeds.map((b) =>
          h(
            'button',
            {
              class: `breed-cell${b.id === breedId ? ' on' : ''}`,
              onClick: () => {
                breedId = b.id;
                hd.rebuild();
              },
            },
            h('img', { src: spriteUrlByBreed(b.id, 'sit', 0, { scale: 2 }), alt: '', class: 'px' }),
            h('b', {}, b.name),
          ),
        ),
      ),
      h(
        'div',
        { class: 'sex-toggle' },
        h('button', { class: sex === 'm' ? 'on' : '', onClick: () => { sex = 'm'; hd.rebuild(); } }, '♂ 公'),
        h('button', { class: sex === 'f' ? 'on' : '', onClick: () => { sex = 'f'; hd.rebuild(); } }, '♀ 母'),
      ),
      h(
        'div',
        { class: 'name-field' },
        nameInput,
        h(
          'button',
          {
            class: 'btn',
            title: '随机起名',
            onClick: () => {
              name = suggestName(state, species, name);
              hd.rebuild();
            },
          },
          '🎲 换一个',
        ),
      ),
      h('p', { class: 'note' }, '性格由 2–3 个先天标签（黏人 / 高冷 / 贪吃 / 胆小 / 拆家 / 爱干净）随机决定；以后你怎么对它，会把它慢慢塑造成不一样的样子。'),
      full
        ? h('p', { class: 'note', style: { color: '#c2453b' } }, `家里最多住 ${MAX_ADULT_PETS} 只，已经住满了。先给某一只找个新家，或者等家里的宝宝长大些再说。`)
        : null,
      h(
        'button',
        {
          class: 'btn primary block',
          disabled: full,
          style: { marginTop: '8px', padding: '12px 0', fontSize: '15px' },
          onClick: () => {
            const r = A.adoptPet(state, { species, breedId, sex, name }, now);
            if (!r.ok) {
              toast(r.msg, 'warn');
              return;
            }
            toast(r.msg, 'good');
            hd.close();
            if (opts.onAdopted) opts.onAdopted();
            else ctx.changed();
          },
        },
        '领养回家',
      ),
      h('p', { class: 'note', style: { textAlign: 'center' } }, '领养免费 · 请对它的一生负责'),
    );
  };
}

export function openAdopt(ctx: Ctx): void {
  const form = adoptForm(ctx, { onAdopted: () => ctx.changed() });
  openSheet({
    title: '领养',
    icon: 'paw',
    render: form,
  });
}

// ============================================================
// 零工（入口面板，小游戏在 minigame.ts）
// ============================================================

export function openJobs(ctx: Ctx): void {
  const state = ctx.state;
  openSheet({
    title: '零工',
    icon: 'work',
    render: (hd) => {
      modalHeadRight(hd, state);
      const now = ctx.now();
      const left = A.jobsLeft(state, now);
      return h(
        'div',
        {},
        h(
          'div',
          { class: 'card', style: { background: '#fff6d6' } },
          h('h3', {}, `今日剩余零工次数：${left} / ${JOBS_PER_DAY}`),
          h('p', {}, '家用不够的时候来接点活。每次零工有 3 轮，表现越好报酬越高；每天最多 2 次，刷不了钱，但足够应急。'),
        ),
        Object.values(JOBS).map((job) =>
          h(
            'div',
            { class: 'card' },
            h('h3', {}, h('span', { style: { fontSize: '18px' } }, job.icon), job.name, h('span', { class: 'tag', style: { background: '#ffe9b3' } }, `最高 ¥${job.rewards[2]}`)),
            h('p', {}, job.desc),
            h('p', { style: { marginTop: '3px', fontSize: '11px' } }, `报酬：0–1 轮 ¥${job.rewards[0]} · 2 轮 ¥${job.rewards[1]} · 3 轮 ¥${job.rewards[2]}`),
            h(
              'button',
              {
                class: 'btn primary block',
                disabled: left <= 0,
                style: { marginTop: '8px' },
                onClick: () => {
                  hd.close();
                  ctx.startMinigame(job.id);
                },
              },
              left > 0 ? '开始' : '今天已经打满两份工了',
            ),
          ),
        ),
      );
    },
  });
}

// ============================================================
// 纪念册
// ============================================================

export function openAlbum(ctx: Ctx): void {
  const state = ctx.state;
  openSheet({
    title: '纪念册',
    icon: 'book',
    render: () => {
      if (state.memorial.length === 0) {
        return h(
          'div',
          { class: 'empty' },
          h('span', { class: 'big-emoji' }, '📖'),
          '这里还空着。',
          h('br', {}),
          '愿每一段故事都结束得很晚很晚。',
        );
      }
      return h(
        'div',
        {},
        state.memorial.map((m) => {
          const p = m.pet;
          const breed = BREEDS[p.breedId];
          return h(
            'div',
            { class: `memo kind-${m.kind}` },
            h(
              'div',
              { class: 'memo-top' },
              h(
                'div',
                { class: 'pic' },
                h('img', { src: spriteUrlByBreed(p.breedId, 'sit', 0, { scale: 2 }), alt: '', class: 'px' }),
              ),
              h(
                'div',
                { class: 'who' },
                h('b', {}, p.name, h('span', { class: 'tag' }, kindLabel(m.kind))),
                h('small', {}, `${breed?.name ?? ''} · ${p.sex === 'm' ? '公' : '母'} · 活了 ${m.daysLived} 天`),
                h('small', {}, `${timeMD(m.bornAt)} – ${timeMD(m.at)}`),
                h('small', {}, `原因：${m.cause}`),
              ),
            ),
            h('div', { class: 'memo-epitaph' }, `「${m.epitaph}」`),
          );
        }),
        h('p', { class: 'note', style: { textAlign: 'center' } }, '它们不会再回来了。但你可以一直记得。'),
      );
    },
  });
}

// ============================================================
// 外出托付
// ============================================================

export function openOuting(ctx: Ctx): void {
  const state = ctx.state;
  let days = state.boardingScheduledDays > 0 ? state.boardingScheduledDays : 3;
  openSheet({
    title: '外出托付',
    icon: 'case',
    render: (hd) => {
      modalHeadRight(hd, state);
      const now = ctx.now();
      const info = absenceInfo(state, now);
      const cost = days * BOARD_PRICE_PER_DAY;
      const neighborLeftH = info.neighborLeftMs / HOUR;

      return h(
        'div',
        {},
        h(
          'div',
          { class: 'card', style: { background: '#fff6d6' } },
          h('h3', {}, '出门前，先安顿好它们'),
          h(
            'p',
            {},
            `你不在的时候，时间照常流逝。完全没人照看的话，第 7 天它们就会撑不住——生病不治会病死，又饿又脏、彻底失望了就会离家出走，再也回不来。出门前做点准备，能多撑一阵子。`,
          ),
        ),
        // 自动喂食器
        h(
          'div',
          { class: 'card' },
          h('h3', {}, '🍚 自动喂食器', state.hasFeeder ? h('span', { class: 'tag' }, '已安装') : null),
          !state.hasFeeder
            ? h(
                'div',
                {},
                h('p', {}, '你不在家时，它会按点自动出粮。¥60，附赠 2 份粮，最多装 6 份。'),
                h(
                  'button',
                  {
                    class: 'btn primary',
                    disabled: state.coins < 60,
                    style: { marginTop: '6px' },
                    onClick: () => {
                      const r = A.buyFeeder(state, now);
                      toast(r.msg, r.ok ? 'good' : 'warn');
                      ctx.changed();
                    },
                  },
                  '购买安装 ¥60',
                ),
              )
            : h(
                'div',
                {},
                h(
                  'div',
                  { class: 'pips' },
                  Array.from({ length: MAX_FEEDER_PORTIONS }, (_, i) => h('i', { class: i < state.feederPortions ? 'on' : '' })),
                ),
                h('p', {}, `存粮 ${state.feederPortions} / ${MAX_FEEDER_PORTIONS} 份，大约能顶 ${Math.round(state.feederPortions * 5.5)} 小时（每份约 5.5 小时，¥${FEEDER_PORTION_PRICE}/份）。有粮的时候不消耗“7 天”的额度。`),
                h(
                  'div',
                  { style: { display: 'flex', gap: '6px', marginTop: '6px' } },
                  h(
                    'button',
                    {
                      class: 'btn small',
                      disabled: state.feederPortions >= MAX_FEEDER_PORTIONS || state.coins < FEEDER_PORTION_PRICE,
                      onClick: () => {
                        const r = A.addFeederPortions(state, 1, now);
                        toast(r.msg, r.ok ? 'good' : 'warn');
                        ctx.changed();
                      },
                    },
                    '+1 份 ¥3',
                  ),
                  h(
                    'button',
                    {
                      class: 'btn small',
                      disabled: state.feederPortions >= MAX_FEEDER_PORTIONS || state.coins < FEEDER_PORTION_PRICE * (MAX_FEEDER_PORTIONS - state.feederPortions),
                      onClick: () => {
                        const r = A.addFeederPortions(state, MAX_FEEDER_PORTIONS, now);
                        toast(r.msg, r.ok ? 'good' : 'warn');
                        ctx.changed();
                      },
                    },
                    '加满',
                  ),
                ),
              ),
        ),
        // 邻居钥匙
        h(
          'div',
          { class: 'card' },
          h('h3', {}, '🔑 托付邻居备用钥匙', info.neighborDays > 0 ? h('span', { class: 'tag', style: { background: '#c9edc0' } }, '已托付') : h('span', { class: 'tag' }, '免费')),
          h(
            'p',
            {},
            info.neighborDays > 0
              ? `邻居答应了，有效期到 ${timeFull(state.neighborUntil)}（还剩约 ${neighborLeftH.toFixed(0)} 小时）。这期间你不在家，邻居每天 9:00 和 19:00 会来喂食、添水、铲屎。`
              : '免费的。托付后 3 天内，你不在家时邻居每天早晚各来一次：喂饭、添水、收拾砂盆。过期了要回来重新托付。',
          ),
          info.neighborDays > 0
            ? null
            : h(
                'button',
                {
                  class: 'btn primary',
                  style: { marginTop: '6px' },
                  onClick: () => {
                    const r = A.giveNeighborKey(state, now);
                    toast(r.msg, r.ok ? 'good' : 'warn');
                    ctx.changed();
                  },
                },
                '把钥匙交给邻居',
              ),
        ),
        // 寄养
        h(
          'div',
          { class: 'card' },
          h('h3', {}, '🏨 宠物寄养店', state.boardingScheduledDays > 0 ? h('span', { class: 'tag', style: { background: '#c9edc0' } }, '已预约') : null),
          state.boardingScheduledDays > 0
            ? h(
                'div',
                {},
                h('p', {}, `已预约 ${state.boardingScheduledDays} 天（¥${state.boardingScheduledDays * BOARD_PRICE_PER_DAY}）。下次你离开游戏时，家里所有宠物会被送去寄养店；你回来时自动接回家，或者等预约到期。寄养期间它们被照顾得好好的，只是会有点想你。`),
                h(
                  'button',
                  {
                    class: 'btn small',
                    style: { marginTop: '6px' },
                    onClick: () => {
                      const r = A.cancelBoarding(state, now);
                      toast(r.msg, r.ok ? 'good' : 'warn');
                      ctx.changed();
                    },
                  },
                  '取消预约（全额退款）',
                ),
              )
            : h(
                'div',
                {},
                h('p', {}, `¥${BOARD_PRICE_PER_DAY}/天，最多 ${MAX_BOARD_DAYS} 天。预约后，下次你离开游戏时家里所有宠物自动送过去；期间需求不掉、病情不恶化、不会走失，只是心情和依恋会慢慢往下掉一点。`),
                h(
                  'div',
                  { class: 'day-pick' },
                  h('button', { class: 'btn small', disabled: days <= 1, onClick: () => { days = Math.max(1, days - 1); hd.rebuild(); } }, '−'),
                  h('span', { class: 'num' }, `${days} 天`),
                  h('button', { class: 'btn small', disabled: days >= MAX_BOARD_DAYS, onClick: () => { days = Math.min(MAX_BOARD_DAYS, days + 1); hd.rebuild(); } }, '+'),
                  h('span', { class: 'price', style: { marginLeft: 'auto' } }, `共 ¥${cost}`),
                ),
                h(
                  'button',
                  {
                    class: 'btn primary',
                    disabled: state.coins < cost,
                    onClick: () => {
                      const r = A.scheduleBoarding(state, days, now);
                      toast(r.msg, r.ok ? 'good' : 'warn');
                      ctx.changed();
                    },
                  },
                  state.coins < cost ? `钱不够（还差 ¥${cost - state.coins}）` : `预约 ${days} 天寄养`,
                ),
              ),
        ),
        h(
          'div',
          { class: 'prep-summary' },
          `按现在的准备，下次离开最多能撑约 ${info.totalDays.toFixed(1)} 天：基础 7 天`,
          info.neighborDays > 0 ? ` + 邻居 ${info.neighborDays} 天` : '',
          info.boardDays > 0 ? ` + 寄养 ${info.boardDays} 天` : '',
          info.feederDays > 0 ? ` + 喂食器约 ${info.feederDays.toFixed(1)} 天` : '',
          '。',
          h('br', {}),
          '超过这个时间，回来时可能就再也见不到它们了。',
        ),
      );
    },
  });
}

// ============================================================
// 宠物档案（详情）
// ============================================================

export function openDetail(ctx: Ctx, petId: string): void {
  const state = ctx.state;
  openSheet({
    title: '宠物档案',
    icon: 'paw',
    render: (hd) => {
      const now = ctx.now();
      const pet = state.pets.find((p) => p.id === petId);
      if (!pet) {
        return h('div', { class: 'empty' }, h('span', { class: 'big-emoji' }, '🕯️'), '它已经不在这里了。', h('br', {}), '去纪念册看看它吧。');
      }
      const breed = BREEDS[pet.breedId];
      const sp = SPECIES[pet.species];
      const stage = stageOf(pet);
      const stageText = `${STAGE_NAME[stage]} · 第 ${ageDays(pet).toFixed(1)} 天 / 约 ${sp.lifespanDays} 天`;
      const sick = pet.illnesses.length > 0;
      const asleep = pet.asleep && pet.status === 'home';
      const portrait = spriteUrlByBreed(pet.breedId, asleep ? 'sleep' : 'sit', 0, { sick, asleep, scale: 3 });
      const relations = Object.entries(pet.relations)
        .map(([oid, rel]) => ({ other: state.pets.find((p) => p.id === oid), rel }))
        .filter((r) => r.other);

      const statusLine = h(
        'div',
        { class: 'tags-inline', style: { marginBottom: '6px' } },
        pet.illnesses.map((i) => {
          const def = ILLNESSES[i.id];
          return h('span', { class: 'tag', style: { background: '#ffd2cb', borderColor: '#e8645a' } }, `${def.icon} ${def.name}`);
        }),
        pet.inHeatUntil > now ? h('span', { class: 'tag', style: { background: '#ffe0e8' } }, '💗 发情期') : null,
        pet.pregnant ? h('span', { class: 'tag', style: { background: '#ffe0e8' } }, `🤰 怀孕 ${pet.pregnant.litterSize} 只`) : null,
        pet.nursingUntil > now ? h('span', { class: 'tag', style: { background: '#e6f4d8' } }, '🍼 哺乳期') : null,
        pet.status === 'boarding' ? h('span', { class: 'tag', style: { background: '#dcecfb' } }, '🏨 寄养中') : null,
        pet.neutered ? h('span', { class: 'tag', style: { background: '#e8e8e8' } }, '已绝育') : null,
        asleep ? h('span', { class: 'tag', style: { background: '#e6e1f5' } }, '💤 睡着了') : null,
      );

      const foodId = sp.foodId;
      const treatId = sp.treatId;

      return h(
        'div',
        {},
        h(
          'div',
          { class: 'pet-hero' },
          h('div', { class: 'portrait' }, h('img', { src: portrait, alt: '', class: 'px' })),
          h(
            'div',
            { class: 'meta' },
            h(
              'div',
              { class: 'name' },
              pet.name,
              h(
                'button',
                {
                  class: 'btn small',
                  onClick: async () => {
                    const nv = await promptDialog({ title: '给它改个名字', value: pet.name, maxLength: 8 });
                    if (nv === null) return;
                    const r = A.renamePet(ctx.state, pet.id, nv);
                    toast(r.msg, r.ok ? 'good' : 'warn');
                    if (r.ok) ctx.changed();
                  },
                },
                '改名',
              ),
            ),
            h('div', { class: 'sub' }, `${breed?.name ?? ''} · ${sp.name} · ${pet.sex === 'm' ? '公' : '母'} · ${stageText}`),
            h('div', { class: 'tags-inline' }, pet.tags.map((t) => tagEl(t))),
          ),
        ),
        statusLine,
        h('p', { class: 'note', style: { marginTop: '0' } }, statusSummary(state, pet, now) + '。' + (pet.needs.health < 40 ? ' 身体很虚弱，快带它去看医生！' : '')),

        // 需求条
        h(
          'div',
          { class: 'big-bars' },
          NEED_DEFS.map((nd) => {
            const v = pet.needs[nd.key];
            return h(
              'div',
              { class: 'big-bar' },
              h('span', { class: 'lbl' }, iconImg(nd.icon), nd.label),
              h('span', { class: 'track' }, h('b', { style: { width: `${Math.round(v)}%`, background: nd.color } })),
              h('span', { class: 'num' }, Math.round(v)),
            );
          }),
        ),
        h('p', { class: 'note', style: { marginTop: '0' } }, `体重 ${pet.weight.toFixed(2)} kg（成年标准约 1.0，超过 1.55 会肥胖）· 疫苗：${pet.vaccineUntil > now ? `还有 ${Math.ceil((pet.vaccineUntil - now) / DAY)} 天` : '未接种'} · 驱虫：${Math.max(0, Math.round((now - pet.dewormedAt) / DAY))} 天前`),

        // 后天塑造
        h('div', { class: 'card' }, h('h3', {}, '🌱 后天塑造'), h('p', {}, '你的对待方式正在改变它：'),
          h(
            'div',
            { class: 'up-bars' },
            upBar('依恋', pet.attachment, '', '越高越亲人；太低会躲着你'),
            upBar('娇气', pet.spoiled, 'orange', '太高会挑食、耍脾气'),
            upBar('胆量', pet.bold, 'blue', '越高越勇敢、不容易被吓到'),
          ),
        ),

        // 疾病
        pet.illnesses.length > 0
          ? h(
              'div',
              { class: 'card', style: { background: '#ffeae5' } },
              h('h3', {}, '🩺 它生病了'),
              pet.illnesses.map((i) => {
                const def = ILLNESSES[i.id];
                const item = ITEMS[def.medicine];
                const qty = state.inventory[def.medicine] ?? 0;
                const leftH = Math.max(0, (ILLNESS_DEATH_MS - (now - i.since)) / HOUR);
                const ageH = (now - i.since) / HOUR;
                return h(
                  'div',
                  { class: 'row' },
                  h('div', { class: 'ic' }, def.icon),
                  h(
                    'div',
                    { class: 'tx' },
                    h('b', {}, def.name, h('span', { class: 'tag', style: { background: '#ffd2cb' } }, `拖了 ${ageH.toFixed(0)} 小时`)),
                    h('small', {}, `${def.desc} 再拖约 ${leftH.toFixed(0)} 小时会有生命危险。`),
                  ),
                  h(
                    'div',
                    { class: 'rt' },
                    h(
                      'button',
                      {
                        class: 'btn small green',
                        disabled: qty <= 0,
                        onClick: () => {
                          const r = A.giveMedicine(state, pet.id, i.id, now);
                          toast(r.msg, r.ok ? 'good' : 'warn');
                          if (r.ok) {
                            ctx.engine.burst(pet.id, 'sparkle', 5);
                            ctx.changed();
                          }
                        },
                      },
                      qty > 0 ? `吃${item.name}` : `缺${item.name}`,
                    ),
                  ),
                );
              }),
              h(
                'button',
                { class: 'btn small block', style: { marginTop: '6px' }, onClick: () => openVet(ctx, pet.id) },
                '带它去医院 →',
              ),
            )
          : null,

        // 生育
        pet.sex === 'f' && !pet.neutered && stage !== 'baby'
          ? h(
              'div',
              { class: 'card' },
              h('h3', {}, '💗 发情与生育'),
              pet.pregnant
                ? h(
                    'div',
                    {},
                    h('p', {}, `怀孕中：孩子的爸爸是 ${pet.pregnant.father.name}，预计还有约 ${Math.max(0, Math.round((pet.pregnant.dueAt - now) / HOUR))} 小时生产，这一胎大约 ${pet.pregnant.litterSize} 只。这段时间它饿得更快，别让它饿着。`),
                  )
                : pet.inHeatUntil > now
                  ? (() => {
                      const mate = findMateFor(state, pet);
                      return h(
                        'div',
                        {},
                        h('p', {}, `正在发情期（还剩约 ${Math.max(0, Math.round((pet.inHeatUntil - now) / HOUR))} 小时结束），情绪躁动、总想往外跑。你可以让它配种、带去绝育，或者什么都不做让它自己熬过去。`),
                        h(
                          'div',
                          { style: { display: 'flex', gap: '6px', marginTop: '6px', flexWrap: 'wrap' } },
                          mate
                            ? h(
                                'button',
                                {
                                  class: 'btn primary small',
                                  onClick: () => {
                                    const r = A.matePet(state, pet.id, now);
                                    toast(r.msg, r.ok ? 'good' : 'warn');
                                    if (r.ok) {
                                      ctx.engine.burst(pet.id, 'heart', 5);
                                      ctx.changed();
                                    }
                                  },
                                },
                                `配种（和 ${mate.name}）`,
                              )
                            : h('span', { class: 'tag' }, '家里没有同物种未绝育的成年公宠'),
                          h('button', { class: 'btn small', onClick: () => openVet(ctx, pet.id) }, '去医院绝育'),
                        ),
                      );
                    })()
                  : h('p', {}, pet.nursingUntil > now ? '正在哺乳宝宝，暂时不会发情。' : '平时很安稳。大约每几天会有一次发情期提示，到时候可以决定配种或绝育。'),
              )
          : null,

        // 关系
        h(
          'div',
          { class: 'card' },
          h('h3', {}, '👨‍👩‍👧 它和家里的其他成员'),
          relations.length === 0
            ? h('p', {}, '家里只有它一个，再多养一只就有伴了（或者互相看不顺眼）。')
            : relations.map(({ other, rel }) =>
                h(
                  'div',
                  { class: 'row' },
                  h('img', { src: petSpriteUrl(other!), class: 'px', style: { width: '40px', height: '36px', borderRadius: '9px', background: '#f7e2c4', border: '2px solid #4a3125' }, alt: '' }),
                  h(
                    'div',
                    { class: 'tx' },
                    h('b', {}, other!.name, h('span', { class: 'tag' }, relationLabel(rel.bond, rel)), rel.sibling ? h('span', { class: 'tag' }, '手足') : null, rel.kin ? h('span', { class: 'tag' }, rel.kin === 'parent' ? '孩子' : '父母') : null),
                    h('small', {}, `亲密 ${Math.round(rel.bond)} / 100`),
                  ),
                ),
              ),
        ),

        // 最近事件
        pet.events.length > 0
          ? h('div', { class: 'card' }, h('h3', {}, '📜 最近发生的事'), eventRows(pet.events, 6, true))
          : null,

        h(
          'div',
          { style: { display: 'flex', gap: '8px', marginTop: '4px' } },
          h('button', { class: 'btn blue', style: { flex: '1' }, onClick: () => openVet(ctx, pet.id) }, '🩺 去医院'),
          h(
            'button',
            {
              class: 'btn red',
              style: { flex: '1' },
              onClick: async () => {
                const ok = await confirmDialog({
                  title: `把${pet.name}送养？`,
                  text: `送养后它不会再回来${relations.length ? '，家里的其他成员也会难过一阵子' : ''}。确定要给它找个新家吗？`,
                  okText: '送养',
                  danger: true,
                });
                if (!ok) return;
                const r = A.rehomePet(ctx.state, pet.id, ctx.now());
                toast(r.msg, r.ok ? 'info' : 'warn');
                if (r.ok) {
                  hd.close();
                  ctx.changed();
                }
              },
            },
            '送养',
          ),
        ),
      );
    },
  });
}

function upBar(label: string, v: number, cls: string, hint: string): HTMLElement {
  return h(
    'div',
    { class: 'up-bar', title: hint },
    h('span', {}, label),
    h('span', { class: `track ${cls}` }, h('b', { style: { width: `${Math.round(clampNum(v, 0, 100))}%` } })),
    h('span', { style: { width: '24px', textAlign: 'right', color: 'var(--ink-soft)' } }, Math.round(v)),
  );
}

// ============================================================
// 喂食面板
// ============================================================

export function openMealSheet(ctx: Ctx, petId: string): void {
  const state = ctx.state;
  openSheet({
    title: '喂食',
    icon: 'bowl',
    center: true,
    render: (hd) => {
      const now = ctx.now();
      const pet = state.pets.find((p) => p.id === petId);
      if (!pet) {
        hd.close();
        return h('div', {});
      }
      const sp = SPECIES[pet.species];
      const food = ITEMS[sp.foodId];
      const treat = ITEMS[sp.treatId];
      const fq = state.inventory[sp.foodId] ?? 0;
      const tq = state.inventory[sp.treatId] ?? 0;
      const done = (r: { ok: boolean; msg: string; kind?: string }, isMain: boolean) => {
        ctx.bubble(pet.id, r.msg, 4200);
        if (r.ok) {
          if (isMain || r.kind !== 'warn') ctx.engine.startEat(pet.id, now);
          ctx.engine.burst(pet.id, 'heart', 3);
          hd.close();
          ctx.changed();
        } else {
          toast(r.msg, 'warn');
          hd.rebuild();
        }
      };
      return h(
        'div',
        {},
        h(
          'div',
          { class: 'row' },
          h('div', { class: 'ic' }, food.icon),
          h('div', { class: 'tx' }, h('b', {}, food.name, h('span', { class: 'tag' }, `有 ${fq}`)), h('small', {}, '饱食 +40，可能会吃撑；被惯坏了可能会嫌弃。')),
          h('button', { class: 'btn small primary', disabled: fq <= 0, onClick: () => done(A.feedMain(state, pet.id, now), true) }, '喂主食'),
        ),
        h(
          'div',
          { class: 'row' },
          h('div', { class: 'ic' }, treat.icon),
          h('div', { class: 'tx' }, h('b', {}, treat.name, h('span', { class: 'tag' }, `有 ${tq}`)), h('small', {}, '心情 +10，但吃多了会变娇气、挑食、发胖。')),
          h('button', { class: 'btn small', disabled: tq <= 0, onClick: () => done(A.feedTreat(state, pet.id, now), false) }, '喂零食'),
        ),
        fq <= 0 || tq <= 0
          ? h(
              'button',
              {
                class: 'btn small block',
                style: { marginTop: '8px' },
                onClick: () => {
                  hd.close();
                  openShop(ctx);
                },
              },
              '去商店买点吃的 →',
            )
          : null,
      );
    },
  });
}

// ============================================================
// 设置
// ============================================================

function lookPicker(state: GameState, onPick: (id: string) => void): HTMLElement {
  return h(
    'div',
    { class: 'look-grid' },
    OWNER_LOOKS.map((l) =>
      h(
        'button',
        { class: `look-cell${state.owner.look === l.id ? ' on' : ''}`, title: l.desc, onClick: () => onPick(l.id) },
        h('span', { class: 'look-pic' }, h('img', { src: OWNER_PREVIEW_URL[l.id], alt: '', class: 'px' })),
        h('b', {}, l.name),
        h('small', {}, l.desc),
        h(
          'span',
          { class: 'look-swatches' },
          l.swatch.map((c) => h('i', { style: { background: c } })),
        ),
      ),
    ),
  );
}

export function openRenameOwner(ctx: Ctx): void {
  const cur = ctx.state.owner.name || DEFAULT_OWNER_NAME;
  void promptDialog({
    title: '给主人改个名字',
    label: '怎么称呼你（最多 8 个字）',
    value: cur,
    okText: '保存',
    maxLength: 8,
  }).then((v) => {
    if (v === null) return;
    const r = A.renameOwner(ctx.state, v);
    toast(r.msg, r.ok ? 'good' : 'warn');
    if (r.ok) ctx.changed();
  });
}

export function openRenameHome(ctx: Ctx): void {
  const cur = ctx.state.homeName || DEFAULT_HOME_NAME;
  void promptDialog({
    title: '修改家的名字',
    label: '给这个家起个名字（最多 8 个字）',
    value: cur,
    okText: '保存',
    maxLength: 8,
  }).then((v) => {
    if (v === null) return;
    const r = A.renameHome(ctx.state, v);
    toast(r.msg, r.ok ? 'good' : 'warn');
    if (r.ok) ctx.changed();
  });
}

export function openSettings(ctx: Ctx): void {
  const state = ctx.state;
  let importText = '';
  openSheet({
    title: '设置',
    icon: 'cog',
    render: (hd) => {
      const exportStr = exportState(state);
      const switchBtn = h('button', { class: `switch${state.settings.slowMode ? ' on' : ''}`, 'aria-label': '慢养模式' });
      switchBtn.addEventListener('click', () => {
        const r = A.toggleSlowMode(state, ctx.now());
        toast(r.msg, 'info');
        ctx.changed();
      });
      return h(
        'div',
        {},
        h(
          'div',
          { class: 'card' },
          h('h3', {}, '🏠 家的名字'),
          h('p', {}, '顶栏上的名字就是它，点顶栏标题也能直接改。'),
          h(
            'div',
            { class: 'switch-row' },
            h('b', { style: { fontSize: '13px' } }, state.homeName || DEFAULT_HOME_NAME),
            h('button', { class: 'btn small', onClick: () => openRenameHome(ctx) }, '修改名字'),
          ),
        ),
        h(
          'div',
          { class: 'card' },
          h('h3', {}, '🙋 房间里的主人'),
          h('p', {}, '主人会一直在房间里陪着你：点地板或按 WASD / 方向键走动，点宠物选动作他会走过去照料；他坐在沙发上时，宠物会自己窝到旁边来，心情也掉得更慢。'),
          h(
            'div',
            { class: 'switch-row' },
            h('b', { style: { fontSize: '13px' } }, state.owner.name || DEFAULT_OWNER_NAME),
            h('button', { class: 'btn small', onClick: () => openRenameOwner(ctx) }, '改名字'),
          ),
          h('div', { style: { height: '8px' } }),
          lookPicker(state, (id) => {
            const r = A.setOwnerLook(state, id);
            toast(r.msg, r.ok ? 'good' : 'info');
            if (r.ok) ctx.changed();
          }),
        ),
        h(
          'div',
          { class: 'card' },
          h('h3', {}, '🐢 慢养模式'),
          h('p', {}, '开启后，成长和衰老速度变为 1/3：一只宠物的一生大约能陪你两个月。需求和现实时间的关系不变。'),
          h('div', { class: 'switch-row' }, h('b', { style: { fontSize: '13px' } }, state.settings.slowMode ? '已开启（慢速成长）' : '未开启（正常速度）'), switchBtn),
        ),
        h(
          'div',
          { class: 'card' },
          h('h3', {}, '💾 存档'),
          h('p', {}, '存档保存在本机浏览器里。换设备或清缓存前，记得先导出备份。'),
          h('textarea', { class: 'io-area', readOnly: true, value: exportStr, style: { marginTop: '6px' } }),
          h(
            'div',
            { style: { display: 'flex', gap: '6px', marginTop: '6px', flexWrap: 'wrap' } },
            h(
              'button',
              {
                class: 'btn small',
                onClick: async () => {
                  try {
                    await navigator.clipboard.writeText(exportStr);
                    toast('存档已复制到剪贴板。', 'good');
                  } catch {
                    const ta = h('textarea', { class: 'io-area', value: exportStr }) as HTMLTextAreaElement;
                    document.body.appendChild(ta);
                    ta.select();
                    try {
                      document.execCommand('copy');
                      toast('存档已复制到剪贴板。', 'good');
                    } catch {
                      toast('复制失败，请手动全选复制。', 'warn');
                    }
                    ta.remove();
                  }
                },
              },
              '复制存档',
            ),
            h(
              'button',
              {
                class: 'btn small',
                onClick: () => {
                  const blob = new Blob([exportStr], { type: 'application/json' });
                  const url = URL.createObjectURL(blob);
                  const a = h('a', { href: url, download: `毛茸茸的家-存档-${new Date().toISOString().slice(0, 10)}.json` });
                  document.body.appendChild(a);
                  a.click();
                  a.remove();
                  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
                  toast('存档文件已开始下载。', 'good');
                },
              },
              '下载文件',
            ),
          ),
          h('textarea', {
            class: 'io-area',
            placeholder: '把导出的存档粘贴到这里，再点「导入存档」',
            style: { marginTop: '8px' },
            onInput: (e: Event) => {
              importText = (e.target as HTMLTextAreaElement).value;
            },
          }),
          h(
            'button',
            {
              class: 'btn small block',
              style: { marginTop: '6px' },
              onClick: async () => {
                const s = importState(importText.trim());
                if (!s) {
                  toast('这不是有效的存档，检查一下有没有复制完整。', 'warn');
                  return;
                }
                const ok = await confirmDialog({ title: '导入存档', text: '导入会覆盖当前进度，确定吗？', okText: '覆盖导入', danger: true });
                if (!ok) return;
                ctx.replaceState(s);
                toast('存档已导入。', 'good');
              },
            },
            '导入存档',
          ),
        ),
        h(
          'div',
          { class: 'card', style: { background: '#ffeae5' } },
          h('h3', {}, '🧹 重新开始'),
          h('p', {}, '清空现在的所有宠物、纪念册和存档，从领养第一只幼崽重新开始。这个操作不可恢复。'),
          h(
            'button',
            {
              class: 'btn small red',
              style: { marginTop: '6px' },
              onClick: async () => {
                const ok = await confirmDialog({
                  title: '确定要清空一切吗？',
                  text: '现在家里所有的毛孩子、纪念册里的回忆和金币都会消失，无法找回。',
                  okText: '清空重来',
                  danger: true,
                });
                if (!ok) return;
                ctx.resetGame();
              },
            },
            '清空存档，重新开始',
          ),
        ),
        h(
          'p',
          { class: 'note', style: { textAlign: 'center' } },
          '毛茸茸的家 v0.1 · 纯前端离线养成小游戏',
          h('br', {}),
          '没有后端、没有账号，你的一切只留在这台设备的浏览器里。',
        ),
      );
    },
  });
}

// ============================================================
// 外出归来报告
// ============================================================

function fmtDuration(ms: number): string {
  if (ms < HOUR) return `${Math.max(1, Math.round(ms / MIN))} 分钟`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)} 小时 ${Math.round((ms % HOUR) / MIN)} 分钟`;
  const d = Math.floor(ms / DAY);
  const h = Math.floor((ms % DAY) / HOUR);
  return h > 0 ? `${d} 天 ${h} 小时` : `${d} 天`;
}

const KIND_EMOJI: Record<string, string> = {
  info: '📌',
  good: '💚',
  warn: '⚠️',
  danger: '❗',
  birth: '🍼',
  care: '🏠',
  away: '🚪',
  death: '🕯️',
};

export function openAwayReport(ctx: Ctx, report: CatchUpReport): void {
  const state = ctx.state;
  const rawEvents = report.events.filter((e) => e.kind !== 'info' || !e.text.includes('吃了一份'));
  // 把反复出现的同类提醒（断粮、缺水、脏乱）合并成一条，避免时间线被刷屏
  const uniq: { e: SimEvent; count: number }[] = [];
  const idxByKey = new Map<string, number>();
  for (const e of rawEvents) {
    if (e.kind === 'warn' || e.kind === 'danger') {
      const key = `${e.kind}|${e.text}`;
      const idx = idxByKey.get(key);
      if (idx !== undefined) {
        uniq[idx].count++;
        continue;
      }
      idxByKey.set(key, uniq.length);
    }
    uniq.push({ e, count: 1 });
  }
  const shown = uniq.slice(0, 60);
  openSheet({
    title: '你不在的时候',
    icon: 'clock',
    center: true,
    closable: false,
    render: (hd) => {
      return h(
        'div',
        {},
        h(
          'div',
          { class: 'report-hero' },
          h('div', { class: 'big' }, `你离开了 ${fmtDuration(report.gapMs)}`),
          h('div', { class: 'sub' }, report.lost.length ? '有些告别，来不及说再见。' : '它们一直在等你回来。'),
        ),
        report.returned.length
          ? h('p', { class: 'note', style: { textAlign: 'center' } }, `你回来时，把 ${report.returned.join('、')} 从寄养店接回了家。`)
          : null,
        report.lost.map((l) =>
          h(
            'div',
            { class: 'lost-card' },
            h('b', {}, `「${l.name}」${kindLabel(l.kind)}了`),
            h('small', {}, l.cause),
            h('small', {}, '它已经被记入纪念册。'),
          ),
        ),
        shown.length
          ? h(
              'div',
              { class: 'timeline' },
              shown.map(({ e, count }) =>
                h(
                  'div',
                  { class: `tl-item ${report.lost.some((l) => e.text.includes(l.name)) && (e.kind === 'danger' || e.kind === 'good') ? 'danger' : e.kind}` },
                  h('span', { class: 'when' }, timeFull(e.t)),
                  h('span', {}, `${KIND_EMOJI[e.kind] ?? '·'} ${e.text}${count > 1 ? `（共 ${count} 次）` : ''}`),
                ),
              ),
            )
          : h('div', { class: 'empty' }, '这段时间家里安安静静的，什么都没发生。'),
        uniq.length > shown.length ? h('p', { class: 'note', style: { textAlign: 'center' } }, `……还有 ${uniq.length - shown.length} 条记录没有列出。`) : null,
        report.lost.length
          ? h(
              'button',
              {
                class: 'btn block',
                style: { marginBottom: '8px' },
                onClick: () => {
                  hd.close();
                  openAlbum(ctx);
                },
              },
              '翻开纪念册',
            )
          : null,
        h(
          'button',
          {
            class: 'btn primary block',
            style: { padding: '12px 0', fontSize: '15px' },
            onClick: () => {
              hd.close();
              ctx.changed();
            },
          },
          report.lost.length ? '我回来了' : '欢迎回家',
        ),
        h('p', { class: 'note', style: { textAlign: 'center', marginBottom: '0' } }, '小提示：出门前可以在「外出托付」里请邻居帮忙、开自动喂食器或预约寄养。'),
      );
    },
  });
}

// ============================================================
// 新手引导（领养第一只）
// ============================================================

export function openOnboarding(ctx: Ctx): void {
  const form = adoptForm(ctx, {
    onAdopted: () => {
      ctx.state.seeded = true;
      ctx.changed();
    },
  });
  openSheet({
    title: '领养第一只毛孩子',
    icon: 'paw',
    center: true,
    closable: false,
    render: (hd) => {
      return h(
        'div',
        {},
        h(
          'div',
          { class: 'intro-hero' },
          h('h1', {}, '毛茸茸的家'),
          h('p', {}, '一款把现实养宠的甜和苦，都装进像素小屋的养成小游戏。'),
        ),
        h(
          'div',
          { class: 'intro-points' },
          h('div', {}, '🕐 时间跟着现实走：需求几小时就会掉，一天来看两三次刚刚好；一只毛孩子的一生大约三周。'),
          h('div', {}, '🍚 喂饭、换水、铲屎、陪玩、教导，生病了要用药或看医生。'),
          h('div', {}, '⚠️ 连续 7 天不回来、也没托付人照看：生病不治会病死，饿到极点会离家出走——真的会失去它。'),
          h('div', {}, '🏠 最多同养 4 只，猫、狗、兔可以一起长大、发情、生宝宝，也会吃醋、打架、慢慢变成伙伴。'),
          h('div', {}, '💰 每天签到领家用；钱不够就去接零工。'),
        ),
        h(
          'div',
          { class: 'card', style: { background: '#fff6d6' } },
          h('h3', {}, '🙋 先挑一套今天想穿的衣服'),
          h('p', {}, '你也是这个家的一员：房间里的主人会替你照顾毛孩子。三套外观开局任选一套，以后随时能在设置里换。'),
          lookPicker(ctx.state, (id) => {
            const r = A.setOwnerLook(ctx.state, id);
            if (r.ok) {
              toast(r.msg, 'good');
              ctx.changed();
            }
          }),
        ),
        form(hd),
      );
    },
  });
}
