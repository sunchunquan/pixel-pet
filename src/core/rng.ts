/** 可复现的伪随机数（mulberry32），状态存在存档里，保证离线重放与在线一致 */
export interface RngHolder {
  rng: number;
}

export function rand(s: RngHolder): number {
  let t = (s.rng = (s.rng + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function chance(s: RngHolder, p: number): boolean {
  return rand(s) < p;
}

export function randInt(s: RngHolder, n: number): number {
  return Math.floor(rand(s) * n);
}

export function randRange(s: RngHolder, a: number, b: number): number {
  return a + rand(s) * (b - a);
}

export function pickOne<T>(s: RngHolder, arr: readonly T[]): T {
  return arr[Math.floor(rand(s) * arr.length)];
}

export function weightedIndex(s: RngHolder, weights: number[]): number {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rand(s) * total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r < 0) return i;
  }
  return weights.length - 1;
}

export function newSeed(): number {
  return ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0) || 123456789;
}

export function uid(s: RngHolder, prefix = 'p'): string {
  return `${prefix}${Math.floor(rand(s) * 0xffffffff).toString(36)}${Math.floor(rand(s) * 0xffff).toString(36)}`;
}
