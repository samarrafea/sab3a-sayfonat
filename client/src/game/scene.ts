/**
 * Procedurally painted 1990s Iraqi neighbourhood (الدربونة) — all drawn in
 * code, no external images. Rendered once to an offscreen canvas.
 */
import { LAYOUT, PRISON, SQUARE, SQUARES, STACK, WORLD_H, WORLD_W, mulberry32 } from '@shared/index';
import { roundRect } from './sprites';

type Ctx = CanvasRenderingContext2D;
type R = () => number;

export const CHALK = 'rgba(250,248,240,0.9)';

export function chalkLine(ctx: Ctx, x1: number, y1: number, x2: number, y2: number, rng: R, width = 3, color = CHALK) {
  ctx.save();
  ctx.lineCap = 'round';
  for (let pass = 0; pass < 3; pass++) {
    ctx.strokeStyle = color;
    ctx.globalAlpha = pass === 0 ? 0.75 : 0.35;
    ctx.lineWidth = width * (pass === 0 ? 1 : 0.6);
    ctx.beginPath();
    const segs = Math.max(2, Math.floor(Math.hypot(x2 - x1, y2 - y1) / 14));
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const jx = (rng() - 0.5) * 2.2;
      const jy = (rng() - 0.5) * 2.2;
      const px = x1 + (x2 - x1) * t + jx;
      const py = y1 + (y2 - y1) * t + jy;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  // dusty speckles
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = color;
  const n = Math.hypot(x2 - x1, y2 - y1) / 3;
  for (let i = 0; i < n; i++) {
    const t = rng();
    ctx.fillRect(x1 + (x2 - x1) * t + (rng() - 0.5) * width * 2.5, y1 + (y2 - y1) * t + (rng() - 0.5) * width * 2.5, 1, 1);
  }
  ctx.restore();
}

export function chalkRect(ctx: Ctx, x: number, y: number, w: number, h: number, rng: R, width = 3) {
  chalkLine(ctx, x, y, x + w, y, rng, width);
  chalkLine(ctx, x + w, y, x + w, y + h, rng, width);
  chalkLine(ctx, x + w, y + h, x, y + h, rng, width);
  chalkLine(ctx, x, y + h, x, y, rng, width);
}

export function chalkText(ctx: Ctx, text: string, x: number, y: number, size: number, rng: R, rot = 0, color = CHALK, font = 'Aref Ruqaa') {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.font = `700 ${size}px "${font}", "Reem Kufi", Tahoma, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  for (let i = 0; i < 3; i++) {
    ctx.globalAlpha = i === 0 ? 0.8 : 0.25;
    ctx.fillText(text, (rng() - 0.5) * 1.5, (rng() - 0.5) * 1.5);
  }
  ctx.restore();
}

function noise(ctx: Ctx, x: number, y: number, w: number, h: number, rng: R, density: number, colors: string[], size = 1.5) {
  const n = Math.floor(w * h * density);
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = colors[Math.floor(rng() * colors.length)];
    ctx.fillRect(x + rng() * w, y + rng() * h, size * (0.5 + rng()), size * (0.5 + rng()));
  }
}

// ----------------------------------------------------------------- houses
const WALLS = ['#d9b98c', '#e3c79c', '#cfa877', '#e8d3ad', '#c99d6b', '#dcc29a'];
const DOORS = ['#2f7d6d', '#2a5f8f', '#6b3a22', '#3d7a3a', '#7d2f2f', '#4b5d73'];

function bricks(ctx: Ctx, x: number, y: number, w: number, h: number, base: string, rng: R) {
  ctx.fillStyle = base;
  ctx.fillRect(x, y, w, h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  const bh = 7;
  const bw = 18;
  for (let row = 0; row * bh < h; row++) {
    const off = row % 2 ? bw / 2 : 0;
    for (let bx = -bw; bx < w + bw; bx += bw) {
      const shade = (rng() - 0.5) * 18;
      ctx.fillStyle = `rgba(${shade > 0 ? 255 : 60},${shade > 0 ? 230 : 40},${shade > 0 ? 200 : 20},${Math.abs(shade) / 90})`;
      ctx.fillRect(x + bx + off + 1, y + row * bh + 1, bw - 2, bh - 2);
    }
    ctx.fillStyle = 'rgba(120,90,60,0.25)';
    ctx.fillRect(x, y + row * bh, w, 1);
  }
  ctx.restore();
}

function door(ctx: Ctx, x: number, y: number, w: number, h: number, color: string, rng: R) {
  // frame + arch
  ctx.fillStyle = '#8b7355';
  ctx.beginPath();
  ctx.moveTo(x - 4, y + h);
  ctx.lineTo(x - 4, y + 10);
  ctx.quadraticCurveTo(x + w / 2, y - 12, x + w + 4, y + 10);
  ctx.lineTo(x + w + 4, y + h);
  ctx.fill();
  // two metal leaves
  for (let k = 0; k < 2; k++) {
    const lx = x + (k * w) / 2;
    const g = ctx.createLinearGradient(lx, y, lx + w / 2, y + h);
    g.addColorStop(0, color);
    g.addColorStop(1, shade(color, -30));
    ctx.fillStyle = g;
    ctx.beginPath();
    if (k === 0) {
      ctx.moveTo(lx, y + h);
      ctx.lineTo(lx, y + 10);
      ctx.quadraticCurveTo(lx + w / 4, y - 2, lx + w / 2, y - 2);
      ctx.lineTo(lx + w / 2, y + h);
    } else {
      ctx.moveTo(lx, y + h);
      ctx.lineTo(lx, y - 2);
      ctx.quadraticCurveTo(lx + w / 4, y - 2, lx + w / 2, y + 10);
      ctx.lineTo(lx + w / 2, y + h);
    }
    ctx.fill();
    // geometric panels & studs
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(lx + 3, y + 14, w / 2 - 6, h * 0.35);
    ctx.strokeRect(lx + 3, y + 18 + h * 0.35, w / 2 - 6, h * 0.42);
    // diamond motif
    const cx = lx + w / 4;
    const cy = y + 14 + h * 0.175;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 7);
    ctx.lineTo(cx + 5, cy);
    ctx.lineTo(cx, cy + 7);
    ctx.lineTo(cx - 5, cy);
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,240,200,0.6)';
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.arc(lx + 5 + i * ((w / 2 - 10) / 3), y + 22 + h * 0.35 + h * 0.21, 1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // handle + rust
  ctx.fillStyle = '#e2c26a';
  ctx.fillRect(x + w / 2 - 5, y + h * 0.55, 3, 6);
  noise(ctx, x, y, w, h, rng, 0.01, ['rgba(120,60,20,0.4)'], 1.5);
  // step
  ctx.fillStyle = '#a89070';
  ctx.fillRect(x - 6, y + h, w + 12, 4);
}

function grilleWindow(ctx: Ctx, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = '#3c4a56';
  ctx.fillRect(x, y, w, h);
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, 'rgba(255,214,140,0.55)');
  g.addColorStop(1, 'rgba(255,170,80,0.15)');
  ctx.fillStyle = g;
  ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
  ctx.strokeStyle = '#1f2a33';
  ctx.lineWidth = 1.6;
  for (let i = 1; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(x + (w * i) / 4, y);
    ctx.lineTo(x + (w * i) / 4, y + h);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(x, y + h / 2);
  ctx.lineTo(x + w, y + h / 2);
  ctx.stroke();
  // curl ornaments
  ctx.beginPath();
  ctx.arc(x + w / 2, y + h / 2, 4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#9c8a6e';
  ctx.fillRect(x - 3, y + h, w + 6, 3);
}

function shanasheel(ctx: Ctx, x: number, y: number, w: number, h: number) {
  // wooden latticed bay window (شناشيل)
  ctx.fillStyle = '#6e4325';
  ctx.fillRect(x - 4, y - 4, w + 8, h + 8);
  ctx.fillStyle = '#8b5a32';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#4a2b15';
  ctx.lineWidth = 1;
  for (let i = 0; i <= w; i += 6) {
    ctx.beginPath();
    ctx.moveTo(x + i, y);
    ctx.lineTo(x + i, y + h);
    ctx.stroke();
  }
  for (let j = 0; j <= h; j += 6) {
    ctx.beginPath();
    ctx.moveTo(x, y + j);
    ctx.lineTo(x + w, y + j);
    ctx.stroke();
  }
  // lit panes
  ctx.fillStyle = 'rgba(255,200,110,0.35)';
  ctx.fillRect(x + 6, y + 6, w - 12, h * 0.5);
  // corbels
  ctx.fillStyle = '#5a3519';
  for (let i = 0; i < 4; i++) {
    const cx = x + (w / 3) * i;
    ctx.beginPath();
    ctx.moveTo(cx - 3, y + h + 4);
    ctx.lineTo(cx + 3, y + h + 4);
    ctx.lineTo(cx, y + h + 14);
    ctx.fill();
  }
}

function cooler(ctx: Ctx, x: number, y: number) {
  // evaporative water cooler (مبردة) — a 90s Iraqi summer icon
  ctx.fillStyle = '#c8c0a8';
  ctx.fillRect(x, y, 34, 30);
  ctx.strokeStyle = '#8f8670';
  ctx.lineWidth = 1;
  for (let i = 4; i < 30; i += 4) {
    ctx.beginPath();
    ctx.moveTo(x + 3, y + i);
    ctx.lineTo(x + 31, y + i);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(90,70,40,0.35)';
  ctx.fillRect(x + 8, y + 30, 3, 8);
}

function waterTank(ctx: Ctx, x: number, y: number) {
  ctx.fillStyle = '#e9e4d8';
  roundRect(ctx, x, y, 26, 20, 5);
  ctx.fill();
  ctx.fillStyle = '#bdb6a5';
  ctx.fillRect(x + 2, y + 6, 22, 2);
  ctx.fillRect(x + 2, y + 13, 22, 2);
  ctx.fillStyle = '#7d756a';
  ctx.fillRect(x + 4, y + 20, 3, 6);
  ctx.fillRect(x + 19, y + 20, 3, 6);
}

function palm(ctx: Ctx, x: number, y: number, s: number, rng: R) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = '#6b4a2b';
  ctx.lineWidth = 5 * s;
  ctx.beginPath();
  ctx.moveTo(0, 60 * s);
  ctx.quadraticCurveTo(4 * s, 30 * s, 0, 0);
  ctx.stroke();
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI / 2 + (i - 4) * 0.42 + (rng() - 0.5) * 0.2;
    const len = (34 + rng() * 10) * s;
    ctx.strokeStyle = i % 2 ? '#3f6b2a' : '#4f7e33';
    ctx.lineWidth = 3 * s;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(Math.cos(a) * len * 0.6, Math.sin(a) * len * 0.6 - 8 * s, Math.cos(a) * len, Math.sin(a) * len + 10 * s);
    ctx.stroke();
  }
  ctx.fillStyle = '#c08a2e';
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.arc((rng() - 0.5) * 8 * s, 4 * s + rng() * 4 * s, 2 * s, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, v + amt));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

function houses(ctx: Ctx, rng: R) {
  // dusk sky
  const sky = ctx.createLinearGradient(0, 0, 0, 60);
  sky.addColorStop(0, '#f08a4b');
  sky.addColorStop(1, '#f8c77e');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WORLD_W, LAYOUT.housesBottom);
  // palms behind the houses
  for (let x = 60; x < WORLD_W; x += 240 + rng() * 160) palm(ctx, x, 6 + rng() * 10, 0.9 + rng() * 0.3, rng);

  let x = -20;
  let i = 0;
  const signs = ['دكان أبو حسين', '', 'خياط الحارة', '', '', 'حلاق الشباب', ''];
  while (x < WORLD_W) {
    const w = 170 + Math.floor(rng() * 110);
    const top = 18 + Math.floor(rng() * 30);
    const base = WALLS[i % WALLS.length];
    bricks(ctx, x, top, w, LAYOUT.housesBottom - top, base, rng);
    // parapet
    ctx.fillStyle = shade(base, -25);
    ctx.fillRect(x, top - 6, w, 8);
    for (let px = x + 6; px < x + w - 6; px += 16) {
      ctx.fillStyle = shade(base, -10);
      ctx.fillRect(px, top - 12, 8, 7);
    }
    if (rng() < 0.6) waterTank(ctx, x + 14 + rng() * (w - 50), top - 34);
    // door
    const dw = 46;
    const dx = x + 20 + rng() * (w - dw - 40);
    door(ctx, dx, LAYOUT.housesBottom - 74, dw, 74, DOORS[Math.floor(rng() * DOORS.length)], rng);
    // windows / shanasheel / cooler
    const wx = dx > x + w / 2 ? x + 18 : x + w - 70;
    if (rng() < 0.35) shanasheel(ctx, wx - 4, top + 14, 60, 40);
    else {
      grilleWindow(ctx, wx, top + 22, 44, 34);
      if (rng() < 0.6) cooler(ctx, wx + 5, top + 60 > LAYOUT.housesBottom - 40 ? top + 2 : top + 60);
    }
    // shop sign
    const sign = signs[i % signs.length];
    if (sign && w > 190) {
      ctx.fillStyle = '#f2e6c4';
      ctx.fillRect(x + w / 2 - 55, top + 4, 110, 18);
      ctx.strokeStyle = '#7a2d0c';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + w / 2 - 55, top + 4, 110, 18);
      ctx.fillStyle = '#7a2d0c';
      ctx.font = '700 12px "Reem Kufi", Tahoma, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(sign, x + w / 2, top + 14);
      if (sign.startsWith('دكان')) {
        // crates of soda bottles outside the shop
        for (let k = 0; k < 2; k++) {
          const cx = dx + dw + 10 + k * 26;
          ctx.fillStyle = '#b8322a';
          ctx.fillRect(cx, LAYOUT.housesBottom - 18, 24, 18);
          ctx.fillStyle = '#3a2a1a';
          for (let b = 0; b < 4; b++) {
            ctx.beginPath();
            ctx.arc(cx + 4 + b * 5.5, LAYOUT.housesBottom - 18, 2.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
    // wall graffiti
    if (rng() < 0.45) {
      const words = ['عاشت الحارة', 'حمودي ♥', 'سبع سيفونات', 'دربونة الورد', 'ممنوع الوقوف', '١٩٩٦'];
      chalkText(ctx, words[Math.floor(rng() * words.length)], x + w * (0.3 + rng() * 0.4), LAYOUT.housesBottom - 30 - rng() * 30, 13, rng, (rng() - 0.5) * 0.15, 'rgba(255,255,255,0.75)');
    }
    // vertical seam between houses
    ctx.fillStyle = 'rgba(60,40,20,0.35)';
    ctx.fillRect(x + w - 2, top - 6, 3, LAYOUT.housesBottom - top + 6);
    x += w;
    i++;
  }
  // ground shadow along the facades
  const sh = ctx.createLinearGradient(0, LAYOUT.housesBottom - 10, 0, LAYOUT.housesBottom + 10);
  sh.addColorStop(0, 'rgba(0,0,0,0)');
  sh.addColorStop(1, 'rgba(0,0,0,0.25)');
  ctx.fillStyle = sh;
  ctx.fillRect(0, LAYOUT.housesBottom - 10, WORLD_W, 20);
}

function sidewalk(ctx: Ctx, y: number, h: number, rng: R, curbTop: boolean) {
  ctx.fillStyle = '#b9ab92';
  ctx.fillRect(0, y, WORLD_W, h);
  // tiles
  ctx.strokeStyle = 'rgba(90,75,55,0.35)';
  ctx.lineWidth = 1;
  for (let tx = 0; tx < WORLD_W; tx += 32) {
    ctx.beginPath();
    ctx.moveTo(tx, y);
    ctx.lineTo(tx, y + h);
    ctx.stroke();
  }
  for (let ty = y; ty < y + h; ty += 32) {
    ctx.beginPath();
    ctx.moveTo(0, ty);
    ctx.lineTo(WORLD_W, ty);
    ctx.stroke();
  }
  noise(ctx, 0, y, WORLD_W, h, rng, 0.02, ['rgba(80,60,40,0.25)', 'rgba(255,255,255,0.15)']);
  // painted curb: black & yellow blocks
  const cy = curbTop ? y : y + h - 10;
  for (let cx = 0; cx < WORLD_W; cx += 40) {
    ctx.fillStyle = (cx / 40) % 2 ? '#e8c547' : '#232323';
    ctx.fillRect(cx, cy, 40, 10);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(0, curbTop ? y + 10 : y + h - 12, WORLD_W, 2);
}

function lampPost(ctx: Ctx, x: number, y: number) {
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  ctx.ellipse(x + 6, y + 4, 8, 3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#4a4a46';
  ctx.fillRect(x - 3, y - 120, 6, 124);
  ctx.fillRect(x - 3, y - 120, 30, 4);
  ctx.fillStyle = '#2b2b28';
  ctx.beginPath();
  ctx.moveTo(x + 18, y - 116);
  ctx.lineTo(x + 34, y - 116);
  ctx.lineTo(x + 30, y - 108);
  ctx.lineTo(x + 22, y - 108);
  ctx.fill();
  ctx.fillStyle = '#fff1b8';
  ctx.beginPath();
  ctx.arc(x + 26, y - 106, 3.5, 0, Math.PI * 2);
  ctx.fill();
}

function streetAsphalt(ctx: Ctx, rng: R) {
  const y0 = LAYOUT.streetTop;
  const h = LAYOUT.streetBottom - LAYOUT.streetTop;
  const g = ctx.createLinearGradient(0, y0, 0, y0 + h);
  g.addColorStop(0, '#5d5a55');
  g.addColorStop(0.5, '#67635c');
  g.addColorStop(1, '#5a5650');
  ctx.fillStyle = g;
  ctx.fillRect(0, y0, WORLD_W, h);
  noise(ctx, 0, y0, WORLD_W, h, rng, 0.06, ['rgba(30,30,30,0.35)', 'rgba(140,135,125,0.35)', 'rgba(90,85,80,0.5)'], 1.6);
  // patches
  for (let i = 0; i < 9; i++) {
    ctx.fillStyle = `rgba(40,38,36,${0.18 + rng() * 0.15})`;
    ctx.beginPath();
    const px = rng() * WORLD_W;
    const py = y0 + rng() * h;
    ctx.ellipse(px, py, 30 + rng() * 60, 14 + rng() * 25, rng(), 0, Math.PI * 2);
    ctx.fill();
  }
  // cracks
  ctx.strokeStyle = 'rgba(25,22,20,0.55)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 16; i++) {
    let cx = rng() * WORLD_W;
    let cy = y0 + rng() * h;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let k = 0; k < 6; k++) {
      cx += (rng() - 0.5) * 40;
      cy += (rng() - 0.5) * 20;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }
  // manhole
  ctx.fillStyle = '#3c3a37';
  ctx.beginPath();
  ctx.arc(640, 640, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#2a2826';
  ctx.lineWidth = 2;
  for (let r = 6; r < 22; r += 6) {
    ctx.beginPath();
    ctx.arc(640, 640, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  // a dried water puddle stain
  ctx.fillStyle = 'rgba(70,80,90,0.25)';
  ctx.beginPath();
  ctx.ellipse(1450, 560, 60, 20, 0.2, 0, Math.PI * 2);
  ctx.fill();
}

function kidsChalkArt(ctx: Ctx, rng: R) {
  // hopscotch (توكي) on the left
  const hx = 120;
  const hy = 560;
  for (let i = 0; i < 5; i++) chalkRect(ctx, hx + i * 38, hy, 38, 38, rng, 2.2);
  chalkRect(ctx, hx + 5 * 38, hy - 19, 38, 38, rng, 2.2);
  chalkRect(ctx, hx + 5 * 38, hy + 19, 38, 38, rng, 2.2);
  for (let i = 0; i < 5; i++) chalkText(ctx, String.fromCharCode(0x661 + i), hx + 19 + i * 38, hy + 19, 16, rng, 0, CHALK, 'Cairo');
  // sun
  ctx.save();
  ctx.strokeStyle = 'rgba(255,230,120,0.8)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(250, 300, 18, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    chalkLine(ctx, 250 + Math.cos(a) * 24, 300 + Math.sin(a) * 24, 250 + Math.cos(a) * 34, 300 + Math.sin(a) * 34, rng, 2, 'rgba(255,230,120,0.8)');
  }
  ctx.restore();
  // stick figure + heart + names
  chalkLine(ctx, 1480, 280, 1480, 310, rng, 2);
  chalkLine(ctx, 1480, 310, 1470, 330, rng, 2);
  chalkLine(ctx, 1480, 310, 1490, 330, rng, 2);
  chalkLine(ctx, 1466, 292, 1494, 292, rng, 2);
  ctx.strokeStyle = CHALK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(1480, 272, 8, 0, Math.PI * 2);
  ctx.stroke();
  chalkText(ctx, 'علي ♥ الحارة', 1440, 660, 18, rng, -0.05, 'rgba(255,190,200,0.85)');
  chalkText(ctx, 'فريق الدربونة ضد فريق العگد', 560, 240, 15, rng, 0.02, 'rgba(250,248,240,0.6)');
}

function grid(ctx: Ctx, rng: R) {
  for (const s of SQUARES) {
    chalkRect(ctx, s.x - SQUARE / 2, s.y - SQUARE / 2, SQUARE, SQUARE, rng, 3.2);
    chalkText(ctx, String.fromCharCode(0x660 + s.id), s.x + SQUARE / 2 - 10, s.y - SQUARE / 2 + 11, 13, rng, 0, 'rgba(250,248,240,0.7)', 'Cairo');
  }
  chalkText(ctx, 'الراس', SQUARES[0].x, SQUARES[0].y - SQUARE / 2 - 14, 16, rng, 0);
  // the spot where the caps are stacked
  ctx.save();
  ctx.strokeStyle = 'rgba(250,248,240,0.6)';
  ctx.lineWidth = 2;
  ctx.setLineDash([4, 5]);
  ctx.beginPath();
  ctx.arc(STACK.x, STACK.y, 24, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function prison(ctx: Ctx, rng: R) {
  chalkRect(ctx, PRISON.x, PRISON.y, PRISON.w, PRISON.h, rng, 3);
  for (let bx = PRISON.x + 14; bx < PRISON.x + PRISON.w; bx += 24) chalkLine(ctx, bx, PRISON.y + 2, bx, PRISON.y + 10, rng, 2);
  chalkText(ctx, 'السجن', PRISON.x + PRISON.w / 2, PRISON.y - 12, 18, rng, 0, 'rgba(255,220,200,0.95)');
}

function bottomBand(ctx: Ctx, rng: R) {
  const y = LAYOUT.bottomSidewalkBottom;
  // wall tops of the houses across the street
  bricks(ctx, 0, y, WORLD_W, 22, '#cba779', rng);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(0, y, WORLD_W, 3);
  // gardens
  ctx.fillStyle = '#6f7d45';
  ctx.fillRect(0, y + 22, WORLD_W, WORLD_H - y - 22);
  noise(ctx, 0, y + 22, WORLD_W, WORLD_H - y - 22, rng, 0.05, ['#5d6b39', '#82924f', '#4f5c30']);
  // palm crowns from above
  for (let px = 90; px < WORLD_W; px += 280 + rng() * 120) {
    ctx.save();
    ctx.translate(px, y + 60);
    for (let i = 0; i < 12; i++) {
      ctx.rotate((Math.PI * 2) / 12);
      ctx.fillStyle = i % 2 ? '#3f6b2a' : '#557f36';
      ctx.beginPath();
      ctx.ellipse(22, 0, 24, 6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#6b4a2b';
    ctx.beginPath();
    ctx.arc(0, 0, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  // an old orange sedan parked in a garage (top view)
  const cx = 520;
  const cy = y + 40;
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  roundRect(ctx, cx + 4, cy + 4, 130, 56, 14);
  ctx.fill();
  ctx.fillStyle = '#d8822f';
  roundRect(ctx, cx, cy, 130, 56, 14);
  ctx.fill();
  ctx.fillStyle = '#2f3f4a';
  roundRect(ctx, cx + 30, cy + 7, 70, 42, 8);
  ctx.fill();
  ctx.fillStyle = '#e09a4f';
  roundRect(ctx, cx + 42, cy + 11, 46, 34, 4);
  ctx.fill();
  ctx.fillStyle = '#fff2b0';
  ctx.fillRect(cx + 124, cy + 8, 5, 10);
  ctx.fillRect(cx + 124, cy + 38, 5, 10);
  // a bicycle
  ctx.strokeStyle = '#2b2b2b';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(980, y + 70, 12, 0, Math.PI * 2);
  ctx.arc(1020, y + 70, 12, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(980, y + 70);
  ctx.lineTo(1000, y + 56);
  ctx.lineTo(1020, y + 70);
  ctx.moveTo(1000, y + 56);
  ctx.lineTo(996, y + 48);
  ctx.stroke();
}

function wires(ctx: Ctx, rng: R) {
  const poles = [200, 620, 1060, 1500];
  for (const p of poles) lampPost(ctx, p, LAYOUT.topSidewalkTop + 30);
  ctx.strokeStyle = 'rgba(25,25,25,0.7)';
  ctx.lineWidth = 1.2;
  for (let k = 0; k < 3; k++) {
    for (let i = 0; i < poles.length - 1; i++) {
      const x1 = poles[i];
      const x2 = poles[i + 1];
      const yy = LAYOUT.topSidewalkTop + 30 - 112 + k * 5;
      ctx.beginPath();
      ctx.moveTo(x1, yy);
      ctx.quadraticCurveTo((x1 + x2) / 2, yy + 24 + rng() * 10, x2, yy);
      ctx.stroke();
    }
  }
}

function lighting(ctx: Ctx) {
  // warm late-afternoon light and lamp glows
  const warm = ctx.createLinearGradient(0, 0, WORLD_W, WORLD_H);
  warm.addColorStop(0, 'rgba(255,170,80,0.10)');
  warm.addColorStop(1, 'rgba(120,60,20,0.10)');
  ctx.fillStyle = warm;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);
  for (const p of [200, 620, 1060, 1500]) {
    const g = ctx.createRadialGradient(p + 26, LAYOUT.topSidewalkTop - 70, 2, p + 26, LAYOUT.topSidewalkTop - 70, 160);
    g.addColorStop(0, 'rgba(255,220,140,0.35)');
    g.addColorStop(1, 'rgba(255,220,140,0)');
    ctx.fillStyle = g;
    ctx.fillRect(p - 150, LAYOUT.topSidewalkTop - 230, 340, 330);
  }
  const v = ctx.createRadialGradient(WORLD_W / 2, WORLD_H / 2, WORLD_H * 0.45, WORLD_W / 2, WORLD_H / 2, WORLD_W * 0.62);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(30,10,0,0.35)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);
}

export function paintNeighbourhood(scale = 1, withGrid = true) {
  const c = document.createElement('canvas');
  c.width = Math.round(WORLD_W * scale);
  c.height = Math.round(WORLD_H * scale);
  const ctx = c.getContext('2d')!;
  ctx.scale(scale, scale);
  const rng = mulberry32(1996);
  houses(ctx, rng);
  sidewalk(ctx, LAYOUT.topSidewalkTop, LAYOUT.streetTop - LAYOUT.topSidewalkTop, rng, false);
  streetAsphalt(ctx, rng);
  sidewalk(ctx, LAYOUT.streetBottom, LAYOUT.bottomSidewalkBottom - LAYOUT.streetBottom, rng, true);
  bottomBand(ctx, rng);
  kidsChalkArt(ctx, rng);
  if (withGrid) {
    grid(ctx, rng);
    prison(ctx, rng);
  }
  wires(ctx, rng);
  lighting(ctx);
  return c;
}

let fontsReady: Promise<void> | null = null;
export function waitForFonts() {
  if (!fontsReady) {
    fontsReady = Promise.race([
      Promise.all([
        document.fonts.load('700 16px "Aref Ruqaa"'),
        document.fonts.load('700 16px "Reem Kufi"'),
        document.fonts.load('900 16px Cairo'),
      ]).then(() => undefined),
      new Promise<void>((r) => setTimeout(r, 1500)),
    ]).catch(() => undefined);
  }
  return fontsReady;
}
