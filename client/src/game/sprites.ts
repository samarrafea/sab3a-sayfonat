import { ACCENT_COLORS, HAIR_COLORS, SKIN_TONES, TEAM_COLORS, type Avatar, type TeamId } from '@shared/index';

export interface KidOpts {
  team: TeamId | null;
  avatar: Avatar;
  facing: number;
  t: number;
  moving: boolean;
  scale?: number;
  eliminated?: boolean;
  shirt?: string;
}

/** A 90s neighbourhood kid, drawn in the oblique top-down view used in-game. */
export function drawKid(ctx: CanvasRenderingContext2D, x: number, y: number, o: KidOpts) {
  const s = o.scale ?? 1;
  const skin = SKIN_TONES[o.avatar.skin % SKIN_TONES.length];
  const hair = HAIR_COLORS[o.avatar.hair % HAIR_COLORS.length];
  const accent = ACCENT_COLORS[o.avatar.accent % ACCENT_COLORS.length];
  const shirt = o.shirt ?? (o.team ? TEAM_COLORS[o.team].shirt : '#c9a13b');
  const shirtDark = o.team ? TEAM_COLORS[o.team].dark : '#8a6a1f';
  const swing = o.moving ? Math.sin(o.t * 14) : 0;
  const bob = o.moving ? Math.abs(Math.sin(o.t * 14)) * 1.5 : 0;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  if (o.eliminated) ctx.globalAlpha = 0.78;

  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(0, 14, 13, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(0, -bob);
  // legs + sneakers
  for (const side of [-1, 1]) {
    const lx = side * 4.5;
    const ly = 6 + side * swing * 3;
    ctx.fillStyle = skin;
    ctx.fillRect(lx - 2, 2, 4, ly + 4);
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.ellipse(lx, ly + 7, 3.4, 2.4, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // shorts
  ctx.fillStyle = '#2c3550';
  roundRect(ctx, -8, -1, 16, 7, 2);
  ctx.fill();
  // arms
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(side * 9.5, -10);
    ctx.rotate(-side * swing * 0.35 + (o.eliminated ? side * -0.5 : 0));
    ctx.fillStyle = shirt;
    ctx.fillRect(-2.5, 0, 5, 6);
    ctx.fillStyle = skin;
    ctx.fillRect(-2, 6, 4, 6);
    ctx.restore();
  }
  // torso (t-shirt)
  const g = ctx.createLinearGradient(0, -14, 0, 2);
  g.addColorStop(0, shirt);
  g.addColorStop(1, shirtDark);
  ctx.fillStyle = g;
  roundRect(ctx, -9, -14, 18, 15, 4);
  ctx.fill();
  // stripe detail
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.fillRect(-9, -7, 18, 2);
  // head
  const hx = 0;
  const hy = -22;
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.arc(hx, hy, 9, 0, Math.PI * 2);
  ctx.fill();
  // hair
  ctx.fillStyle = hair;
  const style = o.avatar.style % 4;
  if (style === 0) {
    ctx.beginPath();
    ctx.arc(hx, hy - 1, 9.2, Math.PI * 1.02, Math.PI * 1.98);
    ctx.fill();
  } else if (style === 1) {
    for (let i = -3; i <= 3; i++) {
      ctx.beginPath();
      ctx.arc(hx + i * 2.6, hy - 6 - Math.cos(i * 0.5) * 2, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (style === 2) {
    // white skullcap (عرقچين)
    ctx.fillStyle = '#f4efe2';
    ctx.beginPath();
    ctx.arc(hx, hy - 2, 8.6, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#c9bfa6';
    ctx.lineWidth = 0.8;
    for (let i = -6; i <= 6; i += 3) {
      ctx.beginPath();
      ctx.moveTo(hx + i, hy - 2);
      ctx.lineTo(hx + i * 0.6, hy - 9);
      ctx.stroke();
    }
  } else {
    ctx.beginPath();
    ctx.arc(hx, hy - 1, 9.6, Math.PI * 0.95, Math.PI * 2.05);
    ctx.fill();
    ctx.fillRect(hx - 10, hy - 2, 4, 13);
    ctx.fillRect(hx + 6, hy - 2, 4, 13);
    // hair clip
    ctx.fillStyle = accent;
    ctx.fillRect(hx + 3, hy - 8, 4, 2);
  }
  // face direction
  const fx = Math.cos(o.facing);
  const fy = Math.sin(o.facing);
  if (fy > -0.55) {
    ctx.fillStyle = '#1b1410';
    const ex = fx * 3.2;
    const ey = hy + 1 + fy * 1.5;
    ctx.beginPath();
    ctx.arc(ex - 2.8, ey, 1.2, 0, Math.PI * 2);
    ctx.arc(ex + 2.8, ey, 1.2, 0, Math.PI * 2);
    ctx.fill();
    if (o.eliminated) {
      ctx.strokeStyle = '#1b1410';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(ex, ey + 5, 2.2, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(160,60,50,0.7)';
      ctx.fillRect(ex - 1.5, ey + 3.5, 3, 1.2);
    }
  }
  ctx.restore();
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** A crimped soda bottle cap (سيفونة) seen from above. */
export function drawCap(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, label?: string | number, opts: { flipped?: boolean; glow?: string } = {}) {
  ctx.save();
  ctx.translate(x, y);
  if (opts.glow) {
    ctx.shadowColor = opts.glow;
    ctx.shadowBlur = 10;
  }
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(1.5, 2.5, r, r * 0.8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  // crimped edge
  const teeth = 21;
  ctx.beginPath();
  for (let i = 0; i <= teeth * 2; i++) {
    const a = (i / (teeth * 2)) * Math.PI * 2;
    const rr = i % 2 ? r * 0.86 : r;
    const px = Math.cos(a) * rr;
    const py = Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  const edge = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 1, 0, 0, r);
  edge.addColorStop(0, '#fff4d6');
  edge.addColorStop(1, '#b9a789');
  ctx.fillStyle = opts.flipped ? '#d8d4cc' : edge;
  ctx.fill();
  ctx.strokeStyle = 'rgba(80,60,30,0.6)';
  ctx.lineWidth = Math.max(0.6, r * 0.06);
  ctx.stroke();
  if (!opts.flipped) {
    // printed top
    const top = ctx.createRadialGradient(-r * 0.25, -r * 0.25, 1, 0, 0, r * 0.75);
    top.addColorStop(0, '#ffb84a');
    top.addColorStop(1, '#e0601d');
    ctx.fillStyle = top;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fff3c4';
    ctx.lineWidth = Math.max(0.6, r * 0.07);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.56, 0, Math.PI * 2);
    ctx.stroke();
    if (label !== undefined) {
      ctx.fillStyle = '#fffbe8';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${typeof label === 'number' ? r * 0.85 : r * 0.55}px Cairo, Tahoma, sans-serif`;
      ctx.fillText(String(label), 0, r * 0.06);
    }
  }
  ctx.restore();
}

/** Seven caps stacked on top of each other (side-ish view). */
export function drawStack(ctx: CanvasRenderingContext2D, x: number, y: number, count = 7, r = 12) {
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(x + 3, y + 4, r + 3, (r + 3) * 0.45, 0, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < count; i++) {
    const cy = y - i * 5.2;
    // side band
    ctx.fillStyle = i % 2 ? '#c95316' : '#e0601d';
    ctx.fillRect(x - r, cy - 2.5, r * 2, 5);
    ctx.fillStyle = '#b9a789';
    for (let k = -r; k < r; k += 3) ctx.fillRect(x + k, cy + 1.5, 1.5, 1.6);
    // top ellipse
    ctx.fillStyle = '#ff9a3c';
    ctx.beginPath();
    ctx.ellipse(x, cy - 2.5, r, r * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(90,40,10,0.5)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
  ctx.fillStyle = '#fff3c4';
  ctx.font = `700 ${r * 0.7}px Cairo, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('مشن', x, y - (count - 1) * 5.2 - 2.5);
  ctx.restore();
}

/** Green tennis ball with height (z) and ground shadow. */
export function drawBall(ctx: CanvasRenderingContext2D, x: number, y: number, z: number, r = 9, spin = 0) {
  const lift = z * 34;
  ctx.save();
  ctx.fillStyle = `rgba(0,0,0,${0.35 - z * 0.15})`;
  ctx.beginPath();
  ctx.ellipse(x + lift * 0.25, y + 3, r * (1 - z * 0.25), r * 0.45 * (1 - z * 0.25), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.translate(x, y - lift);
  const g = ctx.createRadialGradient(-r * 0.35, -r * 0.4, 1, 0, 0, r);
  g.addColorStop(0, '#f3ff8a');
  g.addColorStop(0.6, '#c6e033');
  g.addColorStop(1, '#7f9a12');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.rotate(spin);
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = r * 0.16;
  ctx.beginPath();
  ctx.arc(-r * 0.95, 0, r * 0.75, -0.9, 0.9);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(r * 0.95, 0, r * 0.75, Math.PI - 0.9, Math.PI + 0.9);
  ctx.stroke();
  ctx.restore();
}
