/**
 * Procedural canvas textures for the 3D neighbourhood — nothing is downloaded,
 * every surface is painted in code (asphalt, Iraqi brick/طابوق, metal doors,
 * شناشيل lattice, curb paint, chalk, the caps' print and the tennis ball felt).
 */
import * as THREE from 'three';
import { LAYOUT, PRISON, SQUARE, SQUARES, STACK, WORLD_H, WORLD_W, mulberry32 } from '@shared/index';
import { CHALK, chalkLine, chalkRect, chalkText } from '../game/scene';

type R = () => number;
const cache = new Map<string, THREE.Texture>();

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
}

export function tex(c: HTMLCanvasElement, repeat = 1, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  return t;
}

function noise(ctx: CanvasRenderingContext2D, w: number, h: number, rng: R, density: number, colors: string[], size = 2) {
  const n = Math.floor(w * h * density);
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = colors[Math.floor(rng() * colors.length)];
    ctx.fillRect(rng() * w, rng() * h, size * (0.4 + rng()), size * (0.4 + rng()));
  }
}

function cached(key: string, make: () => THREE.Texture) {
  let t = cache.get(key);
  if (!t) {
    t = make();
    cache.set(key, t);
  }
  return t;
}

export const asphalt = () =>
  cached('asphalt', () => {
    const [c, ctx] = canvas(1024, 1024);
    const rng = mulberry32(7);
    ctx.fillStyle = '#5b5852';
    ctx.fillRect(0, 0, 1024, 1024);
    noise(ctx, 1024, 1024, rng, 0.09, ['#3c3a36', '#77736b', '#4a4743', '#8a857c', '#55524c'], 2.4);
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = `rgba(35,33,30,${0.12 + rng() * 0.15})`;
      ctx.beginPath();
      ctx.ellipse(rng() * 1024, rng() * 1024, 60 + rng() * 140, 30 + rng() * 70, rng() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(20,18,16,0.6)';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 22; i++) {
      let x = rng() * 1024;
      let y = rng() * 1024;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k < 7; k++) {
        x += (rng() - 0.5) * 70;
        y += (rng() - 0.5) * 40;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    return tex(c, 1);
  });

/** Bump-ish roughness variation for asphalt (grayscale, linear). */
export const asphaltRough = () =>
  cached('asphaltRough', () => {
    const [c, ctx] = canvas(512, 512);
    const rng = mulberry32(8);
    ctx.fillStyle = '#d8d8d8';
    ctx.fillRect(0, 0, 512, 512);
    noise(ctx, 512, 512, rng, 0.2, ['#ffffff', '#b0b0b0', '#e8e8e8'], 2);
    return tex(c, 1, false);
  });

export function brick(base: string) {
  return cached('brick' + base, () => {
    const [c, ctx] = canvas(512, 512);
    const rng = mulberry32(base.length * 31 + base.charCodeAt(2));
    ctx.fillStyle = '#b79b78';
    ctx.fillRect(0, 0, 512, 512);
    const bh = 24;
    const bw = 64;
    for (let row = 0; row * bh < 512; row++) {
      const off = row % 2 ? bw / 2 : 0;
      for (let x = -bw; x < 512 + bw; x += bw) {
        const v = (rng() - 0.5) * 26;
        ctx.fillStyle = shade(base, v);
        ctx.fillRect(x + off + 2, row * bh + 2, bw - 4, bh - 4);
      }
    }
    noise(ctx, 512, 512, rng, 0.03, ['rgba(90,60,30,0.3)', 'rgba(255,240,210,0.2)'], 3);
    // dust / water stains running down
    for (let i = 0; i < 6; i++) {
      const g = ctx.createLinearGradient(0, 0, 0, 512);
      g.addColorStop(0, 'rgba(70,50,30,0)');
      g.addColorStop(1, 'rgba(70,50,30,0.25)');
      ctx.fillStyle = g;
      ctx.fillRect(rng() * 512, 0, 20 + rng() * 60, 512);
    }
    return tex(c, 1);
  });
}

export function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v + amt)));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

export const plaster = () =>
  cached('plaster', () => {
    const [c, ctx] = canvas(256, 256);
    const rng = mulberry32(3);
    ctx.fillStyle = '#e4d2b0';
    ctx.fillRect(0, 0, 256, 256);
    noise(ctx, 256, 256, rng, 0.08, ['#d6c19c', '#efe0c4', '#cdb894'], 2);
    return tex(c, 1);
  });

export const sidewalk = () =>
  cached('sidewalk', () => {
    const [c, ctx] = canvas(512, 512);
    const rng = mulberry32(5);
    ctx.fillStyle = '#b9aa90';
    ctx.fillRect(0, 0, 512, 512);
    for (let x = 0; x < 512; x += 128) {
      for (let y = 0; y < 512; y += 128) {
        ctx.fillStyle = shade('#b9aa90', (rng() - 0.5) * 20);
        ctx.fillRect(x + 3, y + 3, 122, 122);
      }
    }
    noise(ctx, 512, 512, rng, 0.04, ['rgba(80,60,40,0.3)', 'rgba(255,255,255,0.2)'], 2);
    return tex(c, 1);
  });

export const curb = () =>
  cached('curb', () => {
    const [c, ctx] = canvas(256, 32);
    ctx.fillStyle = '#e8c547';
    ctx.fillRect(0, 0, 128, 32);
    ctx.fillStyle = '#232323';
    ctx.fillRect(128, 0, 128, 32);
    const rng = mulberry32(9);
    noise(ctx, 256, 32, rng, 0.08, ['rgba(0,0,0,0.25)', 'rgba(255,255,255,0.15)'], 2);
    return tex(c, 1);
  });

export function door(color: string, seed: number) {
  return cached('door' + color + seed, () => {
    const [c, ctx] = canvas(256, 512);
    const rng = mulberry32(seed);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 256, 512);
    for (let leaf = 0; leaf < 2; leaf++) {
      const x0 = leaf * 128;
      const g = ctx.createLinearGradient(x0, 0, x0 + 128, 512);
      g.addColorStop(0, shade(color, 18));
      g.addColorStop(1, shade(color, -28));
      ctx.fillStyle = g;
      ctx.fillRect(x0 + 4, 4, 120, 504);
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 4;
      ctx.strokeRect(x0 + 16, 40, 96, 170);
      ctx.strokeRect(x0 + 16, 240, 96, 230);
      // geometric (rhombus + star) motif
      ctx.beginPath();
      ctx.moveTo(x0 + 64, 70);
      ctx.lineTo(x0 + 100, 125);
      ctx.lineTo(x0 + 64, 180);
      ctx.lineTo(x0 + 28, 125);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const r = k % 2 ? 9 : 20;
        ctx.lineTo(x0 + 64 + Math.cos(a) * r, 125 + Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,230,160,0.55)';
      ctx.fill();
      ctx.fillStyle = 'rgba(255,240,200,0.8)';
      for (let k = 0; k < 6; k++) {
        ctx.beginPath();
        ctx.arc(x0 + 26 + k * 15, 300, 3, 0, Math.PI * 2);
        ctx.arc(x0 + 26 + k * 15, 420, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.fillStyle = '#d9b45a';
    ctx.fillRect(118, 250, 8, 26);
    noise(ctx, 256, 512, rng, 0.02, ['rgba(120,60,20,0.5)', 'rgba(80,40,10,0.4)'], 4);
    return tex(c, 1);
  });
}

export const grille = () =>
  cached('grille', () => {
    const [c, ctx] = canvas(256, 256);
    const g = ctx.createLinearGradient(0, 0, 256, 256);
    g.addColorStop(0, '#ffcf8a');
    g.addColorStop(1, '#a8682e');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#1d2228';
    ctx.lineWidth = 8;
    ctx.strokeRect(0, 0, 256, 256);
    ctx.lineWidth = 5;
    for (let i = 1; i < 5; i++) {
      ctx.beginPath();
      ctx.moveTo((256 * i) / 5, 0);
      ctx.lineTo((256 * i) / 5, 256);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(0, 128);
    ctx.lineTo(256, 128);
    ctx.stroke();
    ctx.lineWidth = 3;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.arc(51 + i * 51, 128, 16, 0, Math.PI * 2);
      ctx.stroke();
    }
    return tex(c, 1);
  });

export const lattice = () =>
  cached('lattice', () => {
    const [c, ctx] = canvas(256, 256);
    ctx.fillStyle = '#7a4a26';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = 'rgba(255,190,110,0.55)';
    for (let x = 0; x < 256; x += 16) for (let y = 0; y < 256; y += 16) ctx.fillRect(x + 4, y + 4, 8, 8);
    ctx.strokeStyle = '#4a2a12';
    ctx.lineWidth = 3;
    for (let i = 0; i <= 256; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 256);
      ctx.moveTo(0, i);
      ctx.lineTo(256, i);
      ctx.stroke();
    }
    return tex(c, 1);
  });

export const louver = () =>
  cached('louver', () => {
    const [c, ctx] = canvas(128, 128);
    ctx.fillStyle = '#cfc6ad';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#8c846c';
    ctx.lineWidth = 3;
    for (let y = 10; y < 128; y += 10) {
      ctx.beginPath();
      ctx.moveTo(8, y);
      ctx.lineTo(120, y);
      ctx.stroke();
    }
    return tex(c, 1);
  });

export function sign(text: string) {
  return cached('sign' + text, () => {
    const [c, ctx] = canvas(512, 128);
    ctx.fillStyle = '#f1e4c2';
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = '#7a2d0c';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 502, 118);
    ctx.fillStyle = '#7a2d0c';
    ctx.font = '700 62px "Reem Kufi", Tahoma, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.direction = 'rtl';
    ctx.fillText(text, 256, 68);
    return tex(c, 1);
  });
}

export function graffiti(text: string, seed: number) {
  return cached('graf' + text, () => {
    const [c, ctx] = canvas(512, 128);
    chalkText(ctx, text, 256, 64, 54, mulberry32(seed), (mulberry32(seed)() - 0.5) * 0.1, 'rgba(255,255,255,0.9)');
    const t = tex(c, 1);
    return t;
  });
}

export const capTop = (n: number) =>
  cached('cap' + n, () => {
    const [c, ctx] = canvas(256, 256);
    const g = ctx.createRadialGradient(100, 100, 10, 128, 128, 128);
    g.addColorStop(0, '#ffc15a');
    g.addColorStop(1, '#df5a19');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#fff2c4';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(128, 128, 92, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#fffbe8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 70px Cairo, Tahoma, sans-serif';
    ctx.fillText('مشن', 128, 100);
    ctx.font = '900 62px Cairo, Tahoma, sans-serif';
    ctx.fillText(String.fromCharCode(0x660 + n), 128, 175);
    return tex(c, 1);
  });

export const tennis = () =>
  cached('tennis', () => {
    const [c, ctx] = canvas(512, 256);
    const rng = mulberry32(4);
    ctx.fillStyle = '#c9e235';
    ctx.fillRect(0, 0, 512, 256);
    noise(ctx, 512, 256, rng, 0.25, ['#d8ef55', '#b5ce22', '#e5f77a'], 2);
    ctx.strokeStyle = '#fbfff0';
    ctx.lineWidth = 11;
    ctx.beginPath();
    for (let x = 0; x <= 512; x += 4) {
      const y = 128 + Math.sin((x / 512) * Math.PI * 4) * 70;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    return tex(c, 1);
  });

export const leaf = () =>
  cached('leaf', () => {
    const [c, ctx] = canvas(64, 256);
    ctx.clearRect(0, 0, 64, 256);
    ctx.strokeStyle = '#5b3d1e';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(32, 0);
    ctx.lineTo(32, 256);
    ctx.stroke();
    for (let y = 8; y < 250; y += 7) {
      const len = 30 * Math.sin((y / 256) * Math.PI) + 4;
      ctx.strokeStyle = y % 14 ? '#4f7e33' : '#3f6b2a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(32, y);
      ctx.lineTo(32 - len, y + 10);
      ctx.moveTo(32, y);
      ctx.lineTo(32 + len, y + 10);
      ctx.stroke();
    }
    const t = tex(c, 1);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });

export function nameTag(text: string, color: string, sub?: string) {
  const [c, ctx] = canvas(512, 128);
  ctx.font = '800 54px Cairo, Tahoma, sans-serif';
  const w = Math.min(500, ctx.measureText(text).width + 50);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(256 - w / 2, sub ? 6 : 24, w, 72, 30);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, sub ? 44 : 62);
  if (sub) {
    ctx.font = '700 34px Cairo, sans-serif';
    ctx.fillStyle = '#ffd56b';
    ctx.fillText(sub, 256, 104);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export const questionBubble = () =>
  cached('q', () => {
    const [c, ctx] = canvas(128, 128);
    ctx.fillStyle = '#fff8e6';
    ctx.beginPath();
    ctx.arc(64, 58, 50, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(50, 100);
    ctx.lineTo(64, 126);
    ctx.lineTo(78, 100);
    ctx.fill();
    ctx.fillStyle = '#7a2d0c';
    ctx.font = '900 80px Cairo, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('؟', 64, 64);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });

export const softDot = () =>
  cached('dot', () => {
    const [c, ctx] = canvas(64, 64);
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  });

// ------------------------------------------------------------------ chalk
const DECAL_SCALE = 1.25;

/** Everything chalked on the ground except the seven squares (which are drawn live). */
export function groundDecal(lineX: number) {
  const [c, ctx] = canvas(WORLD_W * DECAL_SCALE, WORLD_H * DECAL_SCALE);
  ctx.scale(DECAL_SCALE, DECAL_SCALE);
  const rng = mulberry32(1996);
  // throw line
  for (let y = LAYOUT.streetTop + 12; y < LAYOUT.streetBottom - 12; y += 26) chalkLine(ctx, lineX, y, lineX, y + 16, rng, 3.6);
  chalkText(ctx, 'خط الرمي', lineX - 22, LAYOUT.streetBottom - 70, 20, rng, -Math.PI / 2);
  // the stack spot inside the head square
  ctx.save();
  ctx.strokeStyle = 'rgba(250,248,240,0.55)';
  ctx.setLineDash([4, 5]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(STACK.x, STACK.y, 16, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  // prison on the bottom sidewalk
  chalkRect(ctx, PRISON.x, PRISON.y, PRISON.w, PRISON.h, rng, 3.4);
  for (let bx = PRISON.x + 14; bx < PRISON.x + PRISON.w; bx += 24) chalkLine(ctx, bx, PRISON.y + 2, bx, PRISON.y + 12, rng, 2.2);
  chalkText(ctx, 'السجن', PRISON.x + PRISON.w / 2, PRISON.y + PRISON.h / 2, 24, rng, 0, 'rgba(255,220,200,0.95)');
  // hopscotch, a sun, names — kids' street art
  const hx = 120;
  const hy = 560;
  for (let i = 0; i < 5; i++) chalkRect(ctx, hx + i * 38, hy, 38, 38, rng, 2.4);
  chalkRect(ctx, hx + 190, hy - 19, 38, 38, rng, 2.4);
  chalkRect(ctx, hx + 190, hy + 19, 38, 38, rng, 2.4);
  for (let i = 0; i < 5; i++) chalkText(ctx, String.fromCharCode(0x661 + i), hx + 19 + i * 38, hy + 19, 16, rng, 0, CHALK, 'Cairo');
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    chalkLine(ctx, 250 + Math.cos(a) * 24, 300 + Math.sin(a) * 24, 250 + Math.cos(a) * 34, 300 + Math.sin(a) * 34, rng, 2.2, 'rgba(255,230,120,0.85)');
  }
  ctx.strokeStyle = 'rgba(255,230,120,0.85)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(250, 300, 18, 0, Math.PI * 2);
  ctx.stroke();
  chalkText(ctx, 'علي ♥ الحارة', 1440, 660, 18, rng, -0.05, 'rgba(255,190,200,0.85)');
  chalkText(ctx, 'فريق الدربونة ضد فريق العگد', 560, 250, 16, rng, 0.02, 'rgba(250,248,240,0.6)');
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** The seven squares, drawable progressively (for the intro) — a closed path per square. */
export class ChalkGrid {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  /** world rect covered by the canvas */
  rect = { x: 0, y: 0, w: 0, h: 0 };
  private segs: { x1: number; y1: number; x2: number; y2: number; len: number }[] = [];
  private total = 0;
  private drawn = 0;
  private rng = mulberry32(77);
  readonly scale = 3;

  constructor() {
    const pad = 40;
    const xs = SQUARES.map((s) => s.x);
    const ys = SQUARES.map((s) => s.y);
    this.rect = {
      x: Math.min(...xs) - SQUARE / 2 - pad,
      y: Math.min(...ys) - SQUARE / 2 - pad,
      w: Math.max(...xs) - Math.min(...xs) + SQUARE + pad * 2,
      h: Math.max(...ys) - Math.min(...ys) + SQUARE + pad * 2,
    };
    [this.canvas, this.ctx] = canvas(this.rect.w * this.scale, this.rect.h * this.scale);
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    // drawing order: head square first, then row 2, row 3 — like a kid would
    for (const s of SQUARES) {
      const h = SQUARE / 2;
      const pts = [
        [s.x - h, s.y - h],
        [s.x + h, s.y - h],
        [s.x + h, s.y + h],
        [s.x - h, s.y + h],
        [s.x - h, s.y - h],
      ];
      for (let i = 0; i < 4; i++) {
        const [x1, y1] = pts[i];
        const [x2, y2] = pts[i + 1];
        const len = Math.hypot(x2 - x1, y2 - y1);
        this.segs.push({ x1, y1, x2, y2, len });
        this.total += len;
      }
    }
  }

  /** world point where the chalk is at progress f (0..1) */
  pointAt(f: number) {
    let d = Math.max(0, Math.min(1, f)) * this.total;
    for (const s of this.segs) {
      if (d <= s.len) {
        const t = d / s.len;
        return { x: s.x1 + (s.x2 - s.x1) * t, y: s.y1 + (s.y2 - s.y1) * t };
      }
      d -= s.len;
    }
    const last = this.segs[this.segs.length - 1];
    return { x: last.x2, y: last.y2 };
  }

  reset() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.drawn = 0;
    this.rng = mulberry32(77);
    this.texture.needsUpdate = true;
  }

  /** draw up to progress f; returns true if something new was drawn */
  drawTo(f: number) {
    const target = Math.max(0, Math.min(1, f)) * this.total;
    if (target <= this.drawn + 0.5) return false;
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.scale, this.scale);
    ctx.translate(-this.rect.x, -this.rect.y);
    let acc = 0;
    for (const s of this.segs) {
      const a = acc;
      const b = acc + s.len;
      acc = b;
      const from = Math.max(a, this.drawn);
      const to = Math.min(b, target);
      if (to <= from) continue;
      const t1 = (from - a) / s.len;
      const t2 = (to - a) / s.len;
      chalkLine(ctx, s.x1 + (s.x2 - s.x1) * t1, s.y1 + (s.y2 - s.y1) * t1, s.x1 + (s.x2 - s.x1) * t2, s.y1 + (s.y2 - s.y1) * t2, this.rng, 3.6);
    }
    if (target >= this.total - 0.5) {
      // numbers and "الراس" once the drawing is complete
      for (const s of SQUARES) chalkText(ctx, String.fromCharCode(0x660 + s.id), s.x + SQUARE / 2 - 10, s.y + SQUARE / 2 - 10, 13, this.rng, 0, 'rgba(250,248,240,0.75)', 'Cairo');
      chalkText(ctx, 'الراس', SQUARES[0].x, SQUARES[0].y - SQUARE / 2 - 15, 17, this.rng, 0);
    }
    ctx.restore();
    this.drawn = target;
    this.texture.needsUpdate = true;
    return true;
  }
}
