import { iconUrl } from '../art/icons';
import { BREEDS } from '../core/data';
import { renderPetPose, type Pose } from '../art/petSprite';
import type { Pet } from '../core/types';

type Child = Node | string | number | null | undefined | false | Child[];

export function h(tag: string, props?: Record<string, any> | null, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = String(v);
      else if (k === 'html') el.innerHTML = String(v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
      else if (k === 'dataset' && typeof v === 'object') Object.assign(el.dataset, v);
      else if (k in el && k !== 'list' && k !== 'type' && k !== 'form') {
        try {
          (el as any)[k] = v;
        } catch {
          el.setAttribute(k, String(v));
        }
      } else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  append(el, children);
  return el;
}

function append(el: HTMLElement, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

export function clear(el: HTMLElement): HTMLElement {
  el.innerHTML = '';
  return el;
}

export function iconImg(name: string, cls = 'px', alt = ''): HTMLImageElement {
  return h('img', { src: iconUrl(name), class: cls, alt }) as HTMLImageElement;
}

export function fmtCoins(n: number): string {
  return `¥${Math.round(n)}`;
}

// ---------- 宠物精灵图片（dataURL 缓存） ----------
const spriteUrlCache = new Map<string, string>();

export function spriteUrlByBreed(breedId: string, pose: Pose = 'sit', frame = 0, opts: { sick?: boolean; asleep?: boolean; scale?: number; flip?: boolean } = {}): string {
  const scale = opts.scale ?? 2;
  const key = `${breedId}|${pose}|${frame}|${opts.sick ? 1 : 0}|${opts.asleep ? 1 : 0}|${scale}|${opts.flip ? 1 : 0}`;
  const hit = spriteUrlCache.get(key);
  if (hit) return hit;
  const breed = BREEDS[breedId] ?? Object.values(BREEDS)[0];
  let pc = renderPetPose(breed, pose, frame, { sick: opts.sick, asleep: pose === 'sleep' || opts.asleep });
  if (opts.flip) pc = pc.flipX();
  const c = pc.toCanvas();
  let url: string;
  if (scale === 1) url = c.toDataURL();
  else {
    const big = document.createElement('canvas');
    big.width = pc.w * scale;
    big.height = pc.h * scale;
    const g = big.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    g.drawImage(c, 0, 0, pc.w * scale, pc.h * scale);
    url = big.toDataURL();
  }
  spriteUrlCache.set(key, url);
  return url;
}

export function petSpriteUrl(pet: Pick<Pet, 'breedId' | 'illnesses'>, pose: Pose = 'sit', frame = 0, asleep = false): string {
  return spriteUrlByBreed(pet.breedId, pose, frame, { sick: (pet.illnesses?.length ?? 0) > 0, asleep });
}

// ---------- 弹层管理 ----------
export interface SheetHandle {
  el: HTMLElement;
  body: HTMLElement;
  overlay: HTMLElement;
  close(): void;
  rebuild(): void;
  setRight(node: HTMLElement | null): void;
  readonly closed: boolean;
}

export interface OpenSheetOpts {
  title: string;
  icon?: string;
  center?: boolean;
  closable?: boolean;
  onClose?: () => void;
  /** 返回要放进 body 的节点（重建时会再次调用） */
  render: (handle: SheetHandle) => HTMLElement | void;
}

const sheetStack: SheetHandle[] = [];

export function modalRoot(): HTMLElement {
  return document.getElementById('modal-root') as HTMLElement;
}

export function openSheet(opts: OpenSheetOpts): SheetHandle {
  const overlay = h('div', { class: `overlay${opts.center ? ' center' : ''}` });
  const titleEl = h('h2', {}, opts.icon ? iconImg(opts.icon) : null, opts.title);
  const rightEl = h('div', { class: 'head-right' });
  const body = h('div', { class: 'sheet-body' });
  let closed = false;

  const handle: SheetHandle = {
    el: null as any,
    body,
    overlay,
    get closed() {
      return closed;
    },
    close() {
      if (closed) return;
      closed = true;
      overlay.remove();
      const i = sheetStack.indexOf(handle);
      if (i >= 0) sheetStack.splice(i, 1);
      opts.onClose?.();
    },
    setRight(node) {
      rightEl.innerHTML = '';
      if (node) rightEl.appendChild(node);
    },
    rebuild() {
      if (closed) return;
      const st = body.scrollTop;
      body.innerHTML = '';
      rightEl.innerHTML = '';
      const node = opts.render(handle);
      if (node) body.appendChild(node);
      body.scrollTop = st;
    },
  };

  const closeBtn = opts.closable === false ? null : h('button', { class: 'sheet-close', 'aria-label': '关闭', onClick: () => handle.close() }, iconImg('close'));
  const sheet = h('div', { class: 'sheet' }, h('div', { class: 'sheet-head' }, titleEl, rightEl, closeBtn), body);
  handle.el = sheet;
  overlay.appendChild(sheet);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay && opts.closable !== false) handle.close();
  });
  sheetStack.push(handle);
  modalRoot().appendChild(overlay);
  handle.rebuild();
  return handle;
}

export function closeAllSheets(): void {
  for (const s of [...sheetStack].reverse()) s.close();
}

export function rebuildAllSheets(): void {
  for (const s of sheetStack) s.rebuild();
}

export function topSheet(): SheetHandle | null {
  return sheetStack.length ? sheetStack[sheetStack.length - 1] : null;
}

export function coinsPill(coins: number): HTMLElement {
  return h('span', { class: 'coins' }, iconImg('coin'), fmtCoins(coins));
}

// ---------- 轻提示 ----------
export function toast(msg: string, kind: 'good' | 'warn' | 'info' = 'info', ms = 2600): void {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = h('div', { class: `toast ${kind}` }, msg);
  root.appendChild(el);
  while (root.children.length > 3) root.firstElementChild?.remove();
  window.setTimeout(() => {
    el.classList.add('out');
    window.setTimeout(() => el.remove(), 280);
  }, ms);
}

// ---------- 确认框 ----------
export function confirmDialog(opts: { title: string; text: string; okText?: string; cancelText?: string; danger?: boolean }): Promise<boolean> {
  return new Promise((resolve) => {
    let result = false;
    const handle = openSheet({
      title: opts.title,
      center: true,
      onClose: () => resolve(result),
      render: (hd) =>
        h(
          'div',
          {},
          h('p', { class: 'note', style: { fontSize: '13px', margin: '0 0 12px' } }, opts.text),
          h(
            'div',
            { style: { display: 'flex', gap: '8px' } },
            h(
              'button',
              {
                class: 'btn block',
                onClick: () => {
                  result = false;
                  hd.close();
                },
              },
              opts.cancelText ?? '再想想',
            ),
            h(
              'button',
              {
                class: `btn block ${opts.danger ? 'red' : 'primary'}`,
                onClick: () => {
                  result = true;
                  hd.close();
                },
              },
              opts.okText ?? '确定',
            ),
          ),
        ),
    });
  });
}

export function promptDialog(opts: { title: string; label?: string; value?: string; okText?: string; maxLength?: number }): Promise<string | null> {
  return new Promise((resolve) => {
    let result: string | null = null;
    let input: HTMLInputElement;
    const handle = openSheet({
      title: opts.title,
      center: true,
      onClose: () => resolve(result),
      render: (hd) => {
        input = h('input', {
          type: 'text',
          value: opts.value ?? '',
          maxLength: opts.maxLength ?? 8,
          placeholder: opts.label ?? '',
          style: { width: '100%' },
        }) as HTMLInputElement;
        input.className = 'name-input';
        return h(
          'div',
          {},
          h('div', { class: 'name-field' }, input),
          h(
            'div',
            { style: { display: 'flex', gap: '8px', marginTop: '6px' } },
            h('button', { class: 'btn block', onClick: () => hd.close() }, '取消'),
            h(
              'button',
              {
                class: 'btn block primary',
                onClick: () => {
                  result = input.value;
                  hd.close();
                },
              },
              opts.okText ?? '确定',
            ),
          ),
        );
      },
    });
    window.setTimeout(() => {
      try {
        input?.focus();
        input?.select();
      } catch {
        /* ignore */
      }
    }, 60);
  });
}

export function timeHM(t: number): string {
  const d = new Date(t);
  return `${`${d.getHours()}`.padStart(2, '0')}:${`${d.getMinutes()}`.padStart(2, '0')}`;
}

export function timeMD(t: number): string {
  const d = new Date(t);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

export function timeFull(t: number): string {
  return `${timeMD(t)} ${timeHM(t)}`;
}

export function clampNum(v: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, v));
}
