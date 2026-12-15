import './style.css';
import * as A from './core/actions';
import { ITEMS } from './core/data';
import { ambientLine, statusSummary, welcomeBackLine } from './core/dialogue';
import { newSeed } from './core/rng';
import { clearSave, loadState, saveState } from './core/save';
import { advance, isOvercrowded, makeInitialState, runCatchUp } from './core/sim';
import type { CatchUpReport } from './core/sim';
import { ABSENCE_GAP_MS } from './core/types';
import type { GameState, Pet } from './core/types';
import { RoomEngine } from './art/roomEngine';
import { clampNum, closeAllSheets, h, iconImg, rebuildAllSheets, spriteUrlByBreed, toast, topSheet } from './ui/dom';
import {
  openAdopt,
  openAlbum,
  openAwayReport,
  openDetail,
  openJobs,
  openOnboarding,
  openOuting,
  openRenameHome,
  openSettings,
  openShop,
  openVet,
} from './ui/panels';
import type { Ctx } from './ui/panels';
import { openMinigame } from './ui/minigame';

// ============================================================
// 根 DOM
// ============================================================
const app = document.getElementById('app')!;
app.innerHTML = '';

const topbarEl = h('div', { class: 'topbar' });
const petstripEl = h('div', { class: 'petstrip' });
const alertsEl = h('div', { class: 'stage-alerts' });
const canvas = h('canvas', { id: 'room' }) as HTMLCanvasElement;
const stageEl = h('div', { class: 'stage' }, canvas, alertsEl);
const navbarEl = h('div', { class: 'navbar' });
const modalRootEl = h('div', { id: 'modal-root' });
const toastRootEl = h('div', { id: 'toast-root' });
app.append(topbarEl, petstripEl, stageEl, navbarEl, modalRootEl, toastRootEl);

const engine = new RoomEngine(canvas);

// ============================================================
// 应用状态
// ============================================================
let state: GameState;
let ctx: Ctx;
let activePetId: string | null = null;
let uiTick = 0;
let lastAmbientAt = 0;
let tickTimer = 0;
let rafId = 0;
let started = false;

// ============================================================
// 小工具
// ============================================================
function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function homeePets(): Pet[] {
  return state.pets.filter((p) => p.status === 'home');
}

function hasFoodInBowl(): boolean {
  const inv = state.inventory;
  for (const id of Object.keys(inv)) {
    if ((inv[id] ?? 0) > 0 && ITEMS[id]?.kind === 'food') return true;
  }
  return false;
}

// ============================================================
// 顶部栏
// ============================================================
function renderTopbar(now: number): void {
  const canSign = A.canSignIn(state, now);
  const homeName = state.homeName || '毛茸茸的家';
  document.title = `${homeName} · 像素养宠`;
  const emblem = h(
    'button',
    { class: 'brand', title: '点击修改家的名字', 'aria-label': '修改家的名字', onClick: () => openRenameHome(ctx) },
    h('b', {}, h('span', { class: 'brand-name' }, homeName), h('i', { class: 'brand-pen', 'aria-hidden': 'true' }, '✎')),
    h('span', {}, state.pets.length ? `${state.pets.length} 位家庭成员${state.settings.slowMode ? ' · 慢养中' : ''}` : '把它们接回家吧'),
  );
  const signBtn = h(
    'button',
    {
      class: `signin-btn${canSign ? ' pulse' : ' done'}`,
      title: canSign ? '每日签到领 ¥60' : '今天已经签过到啦',
      onClick: () => {
        const r = A.signIn(state, Date.now());
        toast(r.msg, r.ok ? 'good' : 'warn');
        if (r.ok) {
          const p = homeePets()[0];
          if (p) {
            showBubble(p.id, '今天也有 ¥60 家用啦！', 2600);
            engine.burst(p.id, 'sparkle', 4);
          }
        }
        changed();
      },
    },
    iconImg('calendar'),
    canSign ? '签到' : '已签',
  );
  const iconBtn = (icon: string, title: string, onClick: () => void, dot = false) =>
    h(
      'button',
      { class: 'icon-btn', title, 'aria-label': title, onClick },
      iconImg(icon),
      dot ? h('span', { class: 'dot' }) : null,
    );

  const children: (HTMLElement | null)[] = [
    emblem,
    h('span', { class: 'pill' }, iconImg('coin'), `¥${Math.round(state.coins)}`),
    signBtn,
    iconBtn('case', '外出托付', () => openOuting(ctx)),
    iconBtn('book', '纪念册', () => openAlbum(ctx), state.memorial.length > 0),
    iconBtn('cog', '设置', () => openSettings(ctx)),
  ];
  topbarEl.replaceChildren();
  for (const c of children) if (c) topbarEl.appendChild(c);
}

// ============================================================
// 宠物卡片条
// ============================================================
function petStatusLine(pet: Pet, now: number): { text: string; bad: boolean } {
  const n = pet.needs;
  if (pet.status === 'boarding') {
    return { text: '🏨 在寄养店', bad: false };
  }
  if (pet.illnesses.length > 0) {
    return { text: statusSummary(state, pet, now), bad: true };
  }
  if (n.satiety < 25) return { text: '饿坏了', bad: true };
  if (n.hydration < 25) return { text: '渴坏了', bad: true };
  if (n.cleanliness < 25) return { text: '该清洁了', bad: true };
  if (pet.pregnant) return { text: statusSummary(state, pet, now), bad: false };
  if (pet.inHeatUntil > now) return { text: '发情期', bad: false };
  return { text: statusSummary(state, pet, now), bad: false };
}

function petCard(pet: Pet, now: number): HTMLElement {
  const n = pet.needs;
  const st = petStatusLine(pet, now);
  const sexMark = pet.sex === 'f' ? '♀' : '♂';
  const bars = h(
    'div',
    { class: 'bars' },
    h('i', {}, h('b', { style: { width: `${clamp(n.satiety, 0, 100)}%`, background: '#f2a24b' } })),
    h('i', {}, h('b', { style: { width: `${clamp(n.hydration, 0, 100)}%`, background: '#6fa8dc' } })),
    h('i', {}, h('b', { style: { width: `${clamp(n.mood, 0, 100)}%`, background: '#ff8fa3' } })),
  );
  return h(
    'button',
    {
      class: `pet-card${activePetId === pet.id ? ' active' : ''}`,
      onClick: () => {
        activePetId = pet.id;
        closeWheel();
        openDetail(ctx, pet.id);
        renderPetStrip(Date.now());
      },
    },
    h('div', { class: 'face' }, h('img', { src: petFace(pet), alt: '', class: 'px' })),
    h(
      'div',
      { class: 'info' },
      h('div', { class: 'nm' }, h('span', { class: 'em' }, sexMark), pet.name),
      h('div', { class: `st${st.bad ? ' bad' : ''}` }, st.text),
      bars,
    ),
  );
}

function petFace(pet: Pick<Pet, 'breedId' | 'illnesses'>): string {
  return spriteUrlByBreed(pet.breedId, 'sit', 0, { sick: (pet.illnesses?.length ?? 0) > 0, scale: 2 });
}

const sideTipEl = h(
  'div',
  { class: 'side-tip' },
  h('b', {}, '💡 小提示'),
  h('div', {}, '点房间里的宠物：喂食、喝水、摸摸、玩耍、清洁、教导；点中间头像看完整档案。'),
  h('div', {}, '点左上角家的名字可以给家改名；右上角书页是纪念册，齿轮里能导出存档。'),
  h('div', {}, '时间跟着现实走，离线也会继续；长时间不回来又没托付，毛孩子真的会离开。'),
);

function renderPetStrip(now: number): void {
  const sc = petstripEl.scrollLeft;
  petstripEl.replaceChildren();
  if (!state.pets.length) {
    petstripEl.appendChild(h('div', { class: 'pet-empty' }, '家里还空荡荡的——点下方「领养」接一只毛孩子回家吧。'));
    petstripEl.appendChild(sideTipEl);
    return;
  }
  for (const p of state.pets) petstripEl.appendChild(petCard(p, now));
  petstripEl.appendChild(sideTipEl);
  petstripEl.scrollLeft = sc;
}

// ============================================================
// 舞台提示 chips
// ============================================================
interface AlertChip {
  text: string;
  cls?: 'danger' | 'warn' | 'good';
  onClick: () => void;
}

function collectAlerts(now: number): AlertChip[] {
  const out: AlertChip[] = [];
  const home = homeePets();
  for (const pet of state.pets) {
    if (pet.status === 'boarding') {
      out.push({ text: `🏨 ${pet.name} 在寄养店`, cls: 'good', onClick: () => openOuting(ctx) });
    }
  }
  for (const pet of home) {
    if (pet.illnesses.length > 0) {
      out.push({ text: `💊 ${pet.name} 生病了`, cls: 'danger', onClick: () => openVet(ctx, pet.id) });
    }
  }
  for (const pet of home) {
    if (pet.needs.satiety < 25) {
      out.push({ text: `🍚 ${pet.name} 饿了`, cls: 'warn', onClick: () => quickAction(pet.id, 'feed') });
    }
  }
  for (const pet of home) {
    if (pet.needs.hydration < 25) {
      out.push({ text: `💧 ${pet.name} 渴了`, cls: 'warn', onClick: () => quickAction(pet.id, 'water') });
    }
  }
  for (const pet of home) {
    if (pet.pregnant && pet.pregnant.dueAt - now < 6 * 3600_000) {
      out.push({ text: `🤰 ${pet.name} 快生了`, cls: 'warn', onClick: () => openDetail(ctx, pet.id) });
    }
  }
  for (const pet of home) {
    if (pet.inHeatUntil > now) {
      out.push({ text: `💗 ${pet.name} 发情了`, onClick: () => openDetail(ctx, pet.id) });
    }
  }
  for (const pet of home) {
    if (pet.needs.cleanliness < 25) {
      out.push({ text: `🛁 ${pet.name} 该清洁了`, cls: 'warn', onClick: () => quickAction(pet.id, 'clean') });
    }
  }
  if (home.length && state.envClean < 30) {
    out.push({
      text: '🧹 家里有点脏了',
      cls: 'warn',
      onClick: () => {
        if (home[0]) quickAction(home[0].id, 'clean');
      },
    });
  }
  if (isOvercrowded(state)) {
    out.push({ text: '🏠 家里太挤了', cls: 'danger', onClick: () => openAdopt(ctx) });
  }
  return out.slice(0, 4);
}

function renderAlerts(now: number): void {
  const chips = collectAlerts(now);
  alertsEl.replaceChildren();
  for (const c of chips) {
    alertsEl.appendChild(
      h('button', { class: `alert-chip${c.cls ? ' ' + c.cls : ''}`, onClick: c.onClick }, c.text),
    );
  }
}

// ============================================================
// 底部导航
// ============================================================
function renderNav(now: number): void {
  const sick = state.pets.filter((p) => p.status === 'home' && p.illnesses.length > 0).length;
  const jobs = A.jobsLeft(state, now);
  const boarding = state.pets.some((p) => p.status === 'boarding');
  const items: { icon: string; label: string; badge?: string; onClick: () => void }[] = [
    { icon: 'bag', label: '商店', onClick: () => openShop(ctx) },
    { icon: 'cross', label: '医院', badge: sick > 0 ? String(sick) : undefined, onClick: () => openVet(ctx) },
    { icon: 'paw', label: '领养', onClick: () => openAdopt(ctx) },
    { icon: 'work', label: '零工', badge: jobs > 0 ? String(jobs) : undefined, onClick: () => openJobs(ctx) },
    { icon: 'case', label: '外出托付', badge: boarding ? '!' : undefined, onClick: () => openOuting(ctx) },
  ];
  navbarEl.replaceChildren(
    ...items.map((it) =>
      h(
        'button',
        { onClick: it.onClick },
        iconImg(it.icon),
        h('span', {}, it.label),
        it.badge ? h('span', { class: 'badge' }, it.badge) : null,
      ),
    ),
  );
}

// ============================================================
// 头顶气泡
// ============================================================
interface BubbleRec {
  el: HTMLElement;
  petId: string;
  timer: number;
}
const bubbles = new Map<string, BubbleRec>();

function placeBubble(el: HTMLElement, petId: string): void {
  const pos = engine.actorClientPos(petId);
  if (!pos) return;
  const sr = stageEl.getBoundingClientRect();
  const x = clamp(pos.x - sr.left, 80, Math.max(80, sr.width - 80));
  const y = Math.max(52, pos.y - sr.top - 30);
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
}

function dismissBubble(petId: string): void {
  const rec = bubbles.get(petId);
  if (!rec) return;
  window.clearTimeout(rec.timer);
  rec.el.remove();
  bubbles.delete(petId);
}

function showBubble(petId: string, text: string, ms = 3200): void {
  dismissBubble(petId);
  if (!engine.hasActor(petId)) return;
  const el = h('div', { class: 'bubble' }, text);
  stageEl.appendChild(el);
  placeBubble(el, petId);
  const timer = window.setTimeout(() => {
    el.remove();
    const cur = bubbles.get(petId);
    if (cur && cur.el === el) bubbles.delete(petId);
  }, ms);
  bubbles.set(petId, { el, petId, timer });
}

function clearBubbles(): void {
  for (const rec of bubbles.values()) {
    window.clearTimeout(rec.timer);
    rec.el.remove();
  }
  bubbles.clear();
}

function updateBubblePositions(): void {
  for (const rec of bubbles.values()) placeBubble(rec.el, rec.petId);
}

// ============================================================
// 动作轮盘
// ============================================================
const WHEEL_R = 70;
const WHEEL_ACTS: { id: string; icon: string; label: string }[] = [
  { id: 'feed', icon: 'bowl', label: '喂食' },
  { id: 'water', icon: 'drop', label: '喝水' },
  { id: 'pet', icon: 'heart', label: '摸摸' },
  { id: 'play', icon: 'ball', label: '玩耍' },
  { id: 'clean', icon: 'bubbles', label: '清洁' },
  { id: 'train', icon: 'star', label: '教导' },
];

let wheelEl: HTMLElement | null = null;

function closeWheel(): void {
  if (wheelEl) {
    wheelEl.remove();
    wheelEl = null;
  }
}

function openWheel(petId: string): void {
  const pet = A.findPet(state, petId);
  if (!pet || pet.status !== 'home') return;
  const pos = engine.actorClientPos(petId);
  if (!pos) return;
  closeWheel();
  dismissBubble(petId);
  activePetId = petId;
  const sr = stageEl.getBoundingClientRect();
  const padX = WHEEL_R + 28;
  const padTop = WHEEL_R + 62;
  const padBottom = WHEEL_R + 26;
  const cx = clamp(pos.x - sr.left, padX, Math.max(padX, sr.width - padX));
  const cy = clamp(pos.y - sr.top - 16, padTop, Math.max(padTop, sr.height - padBottom));

  const wrap = h('div', { class: 'wheel', style: { left: `${cx}px`, top: `${cy}px` } });
  wrap.addEventListener('click', (e) => e.stopPropagation());
  wrap.addEventListener('pointerdown', (e) => e.stopPropagation());

  const centerBtn = h(
    'button',
    {
      class: 'wbtn wcenter',
      style: { left: '0px', top: '0px' },
      title: `${pet.name} · 查看档案`,
      onClick: () => {
        closeWheel();
        openDetail(ctx, petId);
      },
    },
    h('img', { src: petFace(pet), alt: '', class: 'px' }),
    h('span', {}, pet.name),
  );
  wrap.appendChild(centerBtn);

  WHEEL_ACTS.forEach((act, i) => {
    const ang = ((-90 + i * 60) * Math.PI) / 180;
    const dx = Math.round(Math.cos(ang) * WHEEL_R);
    const dy = Math.round(Math.sin(ang) * WHEEL_R);
    wrap.appendChild(
      h(
        'button',
        {
          class: 'wbtn',
          style: { left: `${dx}px`, top: `${dy}px` },
          title: act.label,
          onClick: (e: Event) => {
            e.stopPropagation();
            quickAction(petId, act.id);
          },
        },
        iconImg(act.icon),
        h('span', {}, act.label),
      ),
    );
  });

  stageEl.appendChild(wrap);
  wheelEl = wrap;
}

function quickAction(petId: string, actId: string): void {
  const pet = A.findPet(state, petId);
  if (!pet) return;
  const now = Date.now();
  advance(state, now);
  state.lastSeenAt = now;
  let r: A.ActionResult;
  switch (actId) {
    case 'feed':
      r = A.feedMain(state, petId, now);
      break;
    case 'water':
      r = A.giveWater(state, petId, now);
      break;
    case 'pet':
      r = A.petPet(state, petId, now);
      break;
    case 'play':
      r = A.playWith(state, petId, now);
      break;
    case 'clean':
      r = A.cleanUp(state, petId, now);
      break;
    case 'train':
      r = A.trainPet(state, petId, now);
      break;
    default:
      return;
  }
  closeWheel();
  if (r.ok) {
    if (actId === 'feed') engine.startEat(petId, now);
    else if (actId === 'pet' || actId === 'train') engine.burst(petId, 'heart', 5);
    else if (actId === 'play') engine.burst(petId, 'sparkle', 6);
    else if (actId === 'water' || actId === 'clean') engine.burst(petId, 'drop', 4);
    showBubble(petId, r.msg, 3400);
  }
  activePetId = petId;
  toast(r.msg, r.ok ? (r.kind ?? 'good') : 'warn');
  changed();
}

// ============================================================
// 统一刷新 / 存档
// ============================================================
function syncEngine(): void {
  engine.sync(state.pets, Date.now());
}

function renderAll(): void {
  const now = Date.now();
  syncEngine();
  renderTopbar(now);
  renderPetStrip(now);
  renderAlerts(now);
  renderNav(now);
}

function changed(): void {
  renderAll();
  rebuildAllSheets();
  void saveState(state);
}

// ============================================================
// 离线重放 / 回归报告
// ============================================================
function syncOffline(): CatchUpReport | null {
  const now = Date.now();
  const gap = now - state.lastSeenAt;
  if (gap >= ABSENCE_GAP_MS && state.pets.length > 0) {
    const rep = runCatchUp(state, now);
    return rep.hadAbsence ? rep : null;
  }
  advance(state, now);
  state.lastSeenAt = now;
  return null;
}

function welcomeBack(rep: CatchUpReport): void {
  const names = rep.returned;
  window.setTimeout(() => {
    for (const pet of homeePets()) {
      showBubble(pet.id, welcomeBackLine(pet, rep.gapMs), 4400);
    }
    if (names.length) toast(`把 ${names.join('、')} 从寄养店接回家了。`, 'info');
  }, 600);
}

function handleReturn(): void {
  const rep = syncOffline();
  activePetId = null;
  closeWheel();
  clearBubbles();
  renderAll();
  void saveState(state);
  if (rep) {
    openAwayReport(ctx, rep);
    welcomeBack(rep);
  }
}

// ============================================================
// 替换存档 / 重开
// ============================================================
function replaceState(s: GameState): void {
  state = s;
  ctx.state = s;
  closeAllSheets();
  closeWheel();
  clearBubbles();
  activePetId = null;
  const rep = syncOffline();
  renderAll();
  void saveState(state);
  if (!state.seeded) openOnboarding(ctx);
  else if (rep) {
    openAwayReport(ctx, rep);
    welcomeBack(rep);
  }
}

function resetGame(): void {
  void clearSave();
  state = makeInitialState(Date.now(), newSeed());
  ctx.state = state;
  closeAllSheets();
  closeWheel();
  clearBubbles();
  activePetId = null;
  renderAll();
  void saveState(state);
  openOnboarding(ctx);
}

// ============================================================
// 舞台点击
// ============================================================
canvas.addEventListener('click', (e) => {
  const petId = engine.hitTest(e.clientX, e.clientY);
  if (petId) openWheel(petId);
  else closeWheel();
});
stageEl.addEventListener('click', (e) => {
  if (e.target === stageEl) closeWheel();
});

// ============================================================
// 主循环
// ============================================================
let lastFrame = performance.now();

function frame(t: number): void {
  const dt = Math.min(0.05, Math.max(0, (t - lastFrame) / 1000));
  lastFrame = t;
  const now = Date.now();
  engine.update(dt, now);
  engine.render(t, now, { envClean: state.envClean, hasFood: hasFoodInBowl() });
  updateBubblePositions();
  rafId = requestAnimationFrame(frame);
}

function tick(): void {
  if (document.hidden) return;
  const now = Date.now();
  if (now - state.lastSeenAt >= ABSENCE_GAP_MS && state.pets.length > 0) {
    handleReturn();
    return;
  }
  advance(state, now);
  state.lastSeenAt = now;
  uiTick++;
  if (uiTick % 3 === 0) {
    engine.sync(state.pets, now);
    renderPetStrip(now);
    renderAlerts(now);
  }
  if (uiTick % 6 === 0) {
    renderTopbar(now);
    renderNav(now);
  }
  if (uiTick % 12 === 0) void saveState(state);
  // 偶尔冒个泡
  if (now - lastAmbientAt > 7000 && !topSheet()) {
    lastAmbientAt = now;
    const candidates = homeePets().filter((p) => !p.asleep && !bubbles.has(p.id));
    if (candidates.length) {
      const pet = candidates[Math.floor(Math.random() * candidates.length)];
      const line = ambientLine(state, pet, now);
      if (line) showBubble(pet.id, line, 4200);
    }
  }
}

function startLoops(): void {
  if (started) return;
  started = true;
  tickTimer = window.setInterval(tick, 1000);
  rafId = requestAnimationFrame(frame);
  void tickTimer;
  void rafId;
}

// ============================================================
// 生命周期
// ============================================================
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    void saveState(state);
  } else if (started) {
    handleReturn();
  }
});

window.addEventListener('pagehide', () => {
  if (state) void saveState(state);
});

window.addEventListener('beforeunload', () => {
  if (state) void saveState(state);
});

// ============================================================
// 启动
// ============================================================
async function boot(): Promise<void> {
  let loaded: GameState | null = null;
  try {
    loaded = await loadState();
  } catch {
    loaded = null;
  }
  const now = Date.now();
  state = loaded ?? makeInitialState(now, newSeed());
  ctx = {
    state,
    now: () => Date.now(),
    engine,
    changed,
    bubble: (petId, text, ms) => showBubble(petId, text, ms),
    openDetail: (petId) => {
      activePetId = petId;
      openDetail(ctx, petId);
    },
    startMinigame: (jobId) => {
      closeWheel();
      openMinigame(ctx, jobId);
    },
    replaceState,
    resetGame,
  };

  let rep: CatchUpReport | null = null;
  try {
    rep = syncOffline();
  } catch (err) {
    console.error('离线重放出错', err);
    rep = null;
  }
  renderAll();
  engine.fit();
  if (!state.seeded) {
    openOnboarding(ctx);
  } else if (rep) {
    openAwayReport(ctx, rep);
    welcomeBack(rep);
  }
  startLoops();
}

void boot();

// 调试/自动化测试钩子
(window as any).__pp = {
  get state() {
    return state;
  },
  engine,
  changed,
  handleReturn,
  away(ms: number) {
    state.clock -= ms;
    state.lastSeenAt -= ms;
    handleReturn();
  },
};

void clampNum;
