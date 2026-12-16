import { DEFAULT_HOME_NAME, emptyAbsence, makeInitialState, SAVE_VERSION } from './sim';
import { newSeed } from './rng';
import { normalizeOwner } from './owner';
import type { GameState } from './types';

const DB_NAME = 'pixel-pet';
const STORE = 'saves';
const KEY = 'slot1';
const LS_KEY = 'pixel-pet-save-v1';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no indexedDB'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('idb open failed'));
  });
}

async function idbGet(): Promise<string | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get(KEY);
    req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(value: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDel(): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** 兼容旧档/半截档：补齐缺失字段 */
export function hydrateState(raw: any): GameState | null {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.pets) || typeof raw.clock !== 'number') return null;
  const base = makeInitialState(raw.clock, raw.rng ?? newSeed());
  const s: GameState = {
    ...base,
    ...raw,
    inventory: { ...base.inventory, ...(raw.inventory ?? {}) },
    daily: { ...base.daily, ...(raw.daily ?? {}) },
    settings: { ...base.settings, ...(raw.settings ?? {}) },
    absence: { ...emptyAbsence(), ...(raw.absence ?? {}) },
    memorial: Array.isArray(raw.memorial) ? raw.memorial : [],
    timeline: Array.isArray(raw.timeline) ? raw.timeline : [],
  };
  s.version = SAVE_VERSION;
  if (typeof s.homeName !== 'string' || !s.homeName.trim()) s.homeName = DEFAULT_HOME_NAME;
  s.owner = normalizeOwner((raw as any).owner);
  for (const p of s.pets) {
    if (!p.relations) p.relations = {};
    if (!p.events) p.events = [];
    if (!p.milestones) p.milestones = {};
    if (!p.pets30m) p.pets30m = [];
    if (!p.cooldowns) p.cooldowns = {};
    if (!p.illnesses) p.illnesses = [];
    if (p.milestones && typeof p.milestones !== 'object') p.milestones = {};
  }
  return s;
}

export async function loadState(): Promise<GameState | null> {
  let text: string | null = null;
  try {
    text = await idbGet();
  } catch {
    /* ignore */
  }
  if (!text) {
    try {
      text = localStorage.getItem(LS_KEY);
    } catch {
      /* ignore */
    }
  }
  if (!text) return null;
  try {
    const parsed = JSON.parse(text);
    return hydrateState(parsed);
  } catch {
    return null;
  }
}

let saveChain: Promise<void> = Promise.resolve();

/** 串行写入，避免并发覆盖 */
export function saveState(state: GameState): Promise<void> {
  const text = JSON.stringify(state);
  saveChain = saveChain
    .then(async () => {
      try {
        await idbSet(text);
      } catch {
        try {
          localStorage.setItem(LS_KEY, text);
        } catch {
          /* 存储不可用时静默失败，不影响本次游玩 */
        }
      }
    })
    .catch(() => {});
  return saveChain;
}

export async function clearSave(): Promise<void> {
  try {
    await idbDel();
  } catch {
    /* ignore */
  }
  try {
    localStorage.removeItem(LS_KEY);
  } catch {
    /* ignore */
  }
}

export function exportState(state: GameState): string {
  return JSON.stringify({ app: 'pixel-pet', exportedAt: Date.now(), state });
}

export function importState(json: string): GameState | null {
  try {
    const parsed = JSON.parse(json);
    const raw = parsed?.state ?? parsed;
    return hydrateState(raw);
  } catch {
    return null;
  }
}
