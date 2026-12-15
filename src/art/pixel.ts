// 一个不依赖 DOM 的像素画布：同一份代码既能画到浏览器 Canvas，也能在 Node 里导出 PNG 预览
export type RGBA = [number, number, number, number];

const cache = new Map<string, RGBA>();

export function C(hex: string): RGBA {
  const hit = cache.get(hex);
  if (hit) return hit;
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (h.length === 6) h += 'ff';
  const v: RGBA = [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), parseInt(h.slice(6, 8), 16)];
  cache.set(hex, v);
  return v;
}

export function withAlpha(hex: string, a: number): RGBA {
  const c = C(hex);
  return [c[0], c[1], c[2], Math.max(0, Math.min(255, Math.round(a * 255)))];
}

export function mix(a: RGBA, b: RGBA, t: number): RGBA {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
    Math.round(a[3] + (b[3] - a[3]) * t),
  ];
}

export function darken(hex: string, amt: number): RGBA {
  const c = C(hex);
  return [Math.max(0, Math.round(c[0] * (1 - amt))), Math.max(0, Math.round(c[1] * (1 - amt))), Math.max(0, Math.round(c[2] * (1 - amt))), 255];
}

export function lighten(hex: string, amt: number): RGBA {
  const c = C(hex);
  return [
    Math.min(255, Math.round(c[0] + (255 - c[0]) * amt)),
    Math.min(255, Math.round(c[1] + (255 - c[1]) * amt)),
    Math.min(255, Math.round(c[2] + (255 - c[2]) * amt)),
    255,
  ];
}

export type Color = RGBA | string;

export class PixelCanvas {
  readonly w: number;
  readonly h: number;
  data: Uint8ClampedArray;

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.data = new Uint8ClampedArray(w * h * 4);
  }

  clear(): this {
    this.data.fill(0);
    return this;
  }

  clone(): PixelCanvas {
    const c = new PixelCanvas(this.w, this.h);
    c.data.set(this.data);
    return c;
  }

  private col(c: Color): RGBA {
    return typeof c === 'string' ? C(c) : c;
  }

  /** 写入一个像素（带 alpha 混合） */
  set(x: number, y: number, c: Color): void {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const col = this.col(c);
    const a = col[3];
    if (a === 0) return;
    const i = (y * this.w + x) * 4;
    const d = this.data;
    if (a === 255) {
      d[i] = col[0];
      d[i + 1] = col[1];
      d[i + 2] = col[2];
      d[i + 3] = 255;
      return;
    }
    const sa = a / 255;
    const da = d[i + 3] / 255;
    const outA = sa + da * (1 - sa);
    if (outA <= 0) return;
    d[i] = Math.round((col[0] * sa + d[i] * da * (1 - sa)) / outA);
    d[i + 1] = Math.round((col[1] * sa + d[i + 1] * da * (1 - sa)) / outA);
    d[i + 2] = Math.round((col[2] * sa + d[i + 2] * da * (1 - sa)) / outA);
    d[i + 3] = Math.round(outA * 255);
  }

  get(x: number, y: number): RGBA | null {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return null;
    const i = (y * this.w + x) * 4;
    if (this.data[i + 3] === 0) return null;
    return [this.data[i], this.data[i + 1], this.data[i + 2], this.data[i + 3]];
  }

  opaque(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return false;
    return this.data[(y * this.w + x) * 4 + 3] > 40;
  }

  rect(x: number, y: number, w: number, h: number, c: Color): this {
    const col = this.col(c);
    for (let yy = Math.round(y); yy < Math.round(y) + Math.round(h); yy++) {
      for (let xx = Math.round(x); xx < Math.round(x) + Math.round(w); xx++) this.set(xx, yy, col);
    }
    return this;
  }

  frame(x: number, y: number, w: number, h: number, c: Color): this {
    this.rect(x, y, w, 1, c).rect(x, y + h - 1, w, 1, c).rect(x, y, 1, h, c).rect(x + w - 1, y, 1, h, c);
    return this;
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, c: Color): this {
    const col = this.col(c);
    const x0 = Math.floor(cx - rx);
    const x1 = Math.ceil(cx + rx);
    const y0 = Math.floor(cy - ry);
    const y1 = Math.ceil(cy + ry);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = (x - cx) / (rx + 0.0001);
        const dy = (y - cy) / (ry + 0.0001);
        if (dx * dx + dy * dy <= 1.0) this.set(x, y, col);
      }
    }
    return this;
  }

  circle(cx: number, cy: number, r: number, c: Color): this {
    return this.ellipse(cx, cy, r, r, c);
  }

  ring(cx: number, cy: number, r: number, thickness: number, c: Color): this {
    const col = this.col(c);
    const x0 = Math.floor(cx - r - thickness);
    const x1 = Math.ceil(cx + r + thickness);
    const y0 = Math.floor(cy - r - thickness);
    const y1 = Math.ceil(cy + r + thickness);
    const outer = r + thickness / 2;
    const inner = Math.max(0, r - thickness / 2);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d <= outer && d >= inner) this.set(x, y, col);
      }
    }
    return this;
  }

  /** 粗线段（圆头） */
  line(x0: number, y0: number, x1: number, y1: number, thickness: number, c: Color): this {
    const col = this.col(c);
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
    const r = thickness / 2;
    for (let i = 0; i <= steps; i++) {
      const x = x0 + ((x1 - x0) * i) / steps;
      const y = y0 + ((y1 - y0) * i) / steps;
      const xa = Math.floor(x - r);
      const xb = Math.ceil(x + r);
      const ya = Math.floor(y - r);
      const yb = Math.ceil(y + r);
      for (let yy = ya; yy <= yb; yy++) {
        for (let xx = xa; xx <= xb; xx++) {
          if (Math.hypot(xx - x, yy - y) <= r + 0.35) this.set(xx, yy, col);
        }
      }
    }
    return this;
  }

  /** 折线（粗线依次连接），用于尾巴等曲线 */
  curve(points: [number, number][], thickness: number, c: Color, taper = 0): this {
    for (let i = 0; i < points.length - 1; i++) {
      const t0 = taper ? thickness * (1 - taper * (i / Math.max(1, points.length - 1))) : thickness;
      this.line(points[i][0], points[i][1], points[i + 1][0], points[i + 1][1], Math.max(1, t0), c);
    }
    return this;
  }

  triangle(p: [number, number], q: [number, number], r: [number, number], c: Color): this {
    const col = this.col(c);
    const minX = Math.floor(Math.min(p[0], q[0], r[0]));
    const maxX = Math.ceil(Math.max(p[0], q[0], r[0]));
    const minY = Math.floor(Math.min(p[1], q[1], r[1]));
    const maxY = Math.ceil(Math.max(p[1], q[1], r[1]));
    const sign = (a: [number, number], b: [number, number], cc: [number, number]) => (a[0] - cc[0]) * (b[1] - cc[1]) - (b[0] - cc[0]) * (a[1] - cc[1]);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const d1 = sign([x, y], p, q);
        const d2 = sign([x, y], q, r);
        const d3 = sign([x, y], r, p);
        const neg = d1 < 0 || d2 < 0 || d3 < 0;
        const pos = d1 > 0 || d2 > 0 || d3 > 0;
        if (!(neg && pos)) this.set(x, y, col);
      }
    }
    return this;
  }

  /** 把另一张画布贴到这张上（直接覆盖，不混合） */
  blit(src: PixelCanvas, dx: number, dy: number): this {
    for (let y = 0; y < src.h; y++) {
      for (let x = 0; x < src.w; x++) {
        const i = (y * src.w + x) * 4;
        if (src.data[i + 3] === 0) continue;
        const tx = dx + x;
        const ty = dy + y;
        if (tx < 0 || ty < 0 || tx >= this.w || ty >= this.h) continue;
        const di = (ty * this.w + tx) * 4;
        const a = src.data[i + 3];
        if (a === 255) {
          this.data[di] = src.data[i];
          this.data[di + 1] = src.data[i + 1];
          this.data[di + 2] = src.data[i + 2];
          this.data[di + 3] = 255;
        } else {
          this.set(tx, ty, [src.data[i], src.data[i + 1], src.data[i + 2], a]);
        }
      }
    }
    return this;
  }

  /** 镜像翻转 */
  flipX(): PixelCanvas {
    const out = new PixelCanvas(this.w, this.h);
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const si = (y * this.w + x) * 4;
        const di = (y * this.w + (this.w - 1 - x)) * 4;
        out.data[di] = this.data[si];
        out.data[di + 1] = this.data[si + 1];
        out.data[di + 2] = this.data[si + 2];
        out.data[di + 3] = this.data[si + 3];
      }
    }
    return out;
  }

  /** 整体染色（用于夜晚/寄养变暗） */
  tint(r: number, g: number, b: number, k: number): PixelCanvas {
    const out = this.clone();
    for (let i = 0; i < out.data.length; i += 4) {
      if (out.data[i + 3] === 0) continue;
      out.data[i] = Math.round(out.data[i] + (r - out.data[i]) * k);
      out.data[i + 1] = Math.round(out.data[i + 1] + (g - out.data[i + 1]) * k);
      out.data[i + 2] = Math.round(out.data[i + 2] + (b - out.data[i + 2]) * k);
    }
    return out;
  }

  /** 按比例绘制到目标（最近邻） */
  drawTo(ctx: CanvasRenderingContext2D, dx: number, dy: number, scale = 1): void {
    const img = new ImageData(new Uint8ClampedArray(this.data), this.w, this.h);
    const tmp = document.createElement('canvas');
    tmp.width = this.w;
    tmp.height = this.h;
    tmp.getContext('2d')!.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tmp, 0, 0, this.w, this.h, dx, dy, this.w * scale, this.h * scale);
  }

  toCanvas(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = this.w;
    c.height = this.h;
    const ctx = c.getContext('2d')!;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(this.data), this.w, this.h), 0, 0);
    return c;
  }

  /** 给所有不透明像素描 1px 外轮廓（4 邻域），描边画在原本透明的位置上 */
  outline(c: Color, diagonal = false): PixelCanvas {
    const col = this.col(c);
    const src = new Uint8Array(this.w * this.h);
    for (let i = 0; i < this.w * this.h; i++) src[i] = this.data[i * 4 + 3] > 60 ? 1 : 0;
    const at = (x: number, y: number) => x >= 0 && y >= 0 && x < this.w && y < this.h && src[y * this.w + x] === 1;
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (at(x, y)) continue;
        const n = at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1) || (diagonal && (at(x - 1, y - 1) || at(x + 1, y - 1) || at(x - 1, y + 1) || at(x + 1, y + 1)));
        if (n) this.set(x, y, col);
      }
    }
    return this;
  }
}

/** 12×12 像素图标：把字符矩阵画成图标画布 */
export function spriteFromRows(rows: string[], palette: Record<string, string>): PixelCanvas {
  const h = rows.length;
  const w = rows[0].length;
  const pc = new PixelCanvas(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ch = rows[y][x];
      if (ch === '.' || ch === ' ') continue;
      const col = palette[ch];
      if (col) pc.set(x, y, col);
    }
  }
  return pc;
}
