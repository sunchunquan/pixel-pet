import * as A from '../core/actions';
import { JOBS } from '../core/data';
import type { JobDef } from '../core/types';
import { coinsPill, h, openSheet, toast } from './dom';
import type { SheetHandle } from './dom';
import type { Ctx } from './panels';

const ROUND_TEXT: Record<JobDef['id'], string[]> = {
  pet_shop: ['第一箱罐头到了，趁准时机摆上货架！', '第二箱零食，手别抖！', '最后一箱，一鼓作气补满它！'],
  dog_walk: ['大金毛突然停下来要拉便便——快接住！', '前方冲过来一辆自行车——拉紧绳子！', '路边有只小猫——别让它追上去！'],
};
const ROUND_BTN: Record<JobDef['id'], string> = { pet_shop: '上架！', dog_walk: '稳住！' };
const ZONE_W = [0.3, 0.24, 0.18];
const SPEED = [0.95, 1.2, 1.45];

export function openMinigame(ctx: Ctx, jobId: JobDef['id']): void {
  const state = ctx.state;
  const job = JOBS[jobId];
  let round = 0;
  let hits = 0;
  const results: boolean[] = [];
  let phase: 'play' | 'feedback' | 'done' = 'play';
  let zoneStart = 0.3;
  let zoneW = ZONE_W[0];
  let marker = 0; // 0..1
  let dir = 1;
  let speed = SPEED[0];
  let lastGood: boolean | null = null;
  let raf = 0;
  let lastT = 0;
  let alive = true;
  let rewardMsg = '';
  let rewardAmount = 0;
  let timer = 0;

  const newRound = () => {
    zoneW = ZONE_W[Math.min(2, round)];
    zoneStart = 0.06 + Math.random() * (0.88 - zoneW);
    speed = SPEED[Math.min(2, round)];
    marker = Math.random() * 0.6 + 0.2;
    dir = Math.random() < 0.5 ? 1 : -1;
    lastGood = null;
    phase = 'play';
    lastT = performance.now();
  };

  const loop = (t: number) => {
    if (!alive || (hd && hd.closed)) return;
    const dt = Math.min(0.05, (t - lastT) / 1000);
    lastT = t;
    if (phase === 'play') {
      marker += dir * speed * dt;
      if (marker >= 1) {
        marker = 1;
        dir = -1;
      } else if (marker <= 0) {
        marker = 0;
        dir = 1;
      }
      const mk = hd.el.querySelector('.mg-marker') as HTMLElement | null;
      if (mk) mk.style.left = `${(marker * 100).toFixed(2)}%`;
    }
    raf = requestAnimationFrame(loop);
  };

  const finish = (hd: SheetHandle) => {
    phase = 'done';
    const r = A.claimJob(state, jobId, hits, ctx.now());
    rewardMsg = r.msg;
    rewardAmount = r.ok ? job.rewards[Math.max(0, Math.min(2, hits - 1))] : 0;
    if (!r.ok) toast(r.msg, 'warn');
    ctx.changed();
  };

  const press = (hd: SheetHandle, btn: HTMLButtonElement) => {
    if (phase !== 'play') return;
    const center = marker;
    const okHit = center >= zoneStart - 0.015 && center <= zoneStart + zoneW + 0.015;
    lastGood = okHit;
    if (okHit) hits++;
    results[round] = okHit;
    phase = 'feedback';
    btn.disabled = true;
    // 刷新按钮和提示条
    const fb = hd.el.querySelector('.mg-fb') as HTMLElement | null;
    if (fb) {
      fb.textContent = okHit ? ['漂亮！', '干得漂亮！', '完美！'][Math.min(2, round)] : ['慢了半拍……', '手滑了……', '有点可惜……'][Math.min(2, round)];
      fb.style.color = okHit ? '#3f7d4a' : '#c2453b';
    }
    const mk = hd.el.querySelector('.mg-marker') as HTMLElement | null;
    if (mk) mk.style.background = okHit ? '#7fc98a' : '#e8645a';
    timer = window.setTimeout(() => {
      if (!alive || hd.closed) return;
      if (round >= 2) {
        finish(hd);
        hd.rebuild();
      } else {
        round++;
        newRound();
        hd.rebuild();
      }
    }, 720);
  };

  const hd = openSheet({
    title: job.name,
    icon: 'work',
    center: true,
    onClose: () => {
      alive = false;
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    },
    render: (handle) => {
      handle.setRight(coinsPill(state.coins));
      if (phase === 'done') {
        const good = hits >= 3 ? '干得漂亮，老板多给了点奖金！' : hits === 2 ? '还不错，老板点了点头。' : hits === 1 ? '勉强过关，老板叹了口气。' : '搞砸了……老板让你下次再来。';
        return h(
          'div',
          { class: 'mg-stage' },
          h('div', { class: 'mg-title', style: { fontSize: '20px', margin: '6px 0' } }, rewardAmount > 0 ? `+ ¥${rewardAmount}` : '这次没赚到'),
          h('p', { class: 'mg-desc', style: { marginBottom: '4px' } }, `${hits} / 3 轮成功 · ${good}`),
          h('p', { class: 'note', style: { marginBottom: '10px' } }, '今天还可以接 ' + `${A.jobsLeft(state, ctx.now())} 份零工。`),
          h(
            'button',
            {
              class: 'btn primary mg-big',
              onClick: () => {
                handle.close();
                ctx.changed();
              },
            },
            '收工',
          ),
        );
      }
      return h(
        'div',
        { class: 'mg-stage' },
        h(
          'div',
          { class: 'mg-rounds' },
          [0, 1, 2].map((i) => h('i', { class: i < round ? (results[i] ? 'ok' : 'bad') : '' }, i < round ? (results[i] ? '✓' : '✗') : i === round ? `${i + 1}` : '')),
        ),
        h('p', { class: 'mg-desc' }, ROUND_TEXT[jobId][round]),
        h(
          'div',
          { class: 'mg-track' },
          h('div', { class: 'mg-zone', style: { left: `${(zoneStart * 100).toFixed(2)}%`, width: `${(zoneW * 100).toFixed(2)}%` } }),
          h('div', { class: 'mg-marker', style: { left: `${(marker * 100).toFixed(2)}%`, background: lastGood === false ? '#e8645a' : lastGood === true ? '#7fc98a' : '' } }),
        ),
        h('div', { class: 'mg-fb', style: { height: '18px', fontSize: '13px', fontWeight: '900', marginBottom: '8px' } }, lastGood === true ? '漂亮！' : lastGood === false ? '没赶上……' : `第 ${round + 1} / 3 轮`),
        h(
          'button',
          {
            class: 'btn primary mg-big',
            disabled: phase !== 'play',
            onClick: (e: Event) => press(handle, e.currentTarget as HTMLButtonElement),
          },
          ROUND_BTN[jobId],
        ),
        h('p', { class: 'note', style: { textAlign: 'center', marginTop: '8px', marginBottom: '0' } }, '光标停在绿色区域里再按。'),
      );
    },
  });

  // 首次渲染后启动循环
  lastT = performance.now();
  raf = requestAnimationFrame(loop);
}
