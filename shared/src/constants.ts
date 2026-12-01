import type { Difficulty, TeamId } from './types';

export const WORLD_W = 1600;
export const WORLD_H = 900;

/** Vertical layout of the neighbourhood (world units, top-down / oblique view). */
export const LAYOUT = {
  housesBottom: 150, // house facades occupy 0..150
  topSidewalkTop: 150,
  streetTop: 215,
  streetBottom: 715,
  bottomSidewalkBottom: 795,
};

/** Area where active players / ball / caps may move. */
export const BOUNDS = { minX: 22, maxX: 1578, minY: 170, maxY: 782 };

/** Prison (السجن) — a chalk rectangle on the bottom sidewalk. */
export const PRISON = { x: 1290, y: 724, w: 290, h: 62 };

export const PLAYER_R = 16;
export const BALL_R = 9;
export const CAP_R = 11;
export const STACK_R = 17;

export const SQUARE = 60;
export const SQUARE_GAP = 6;
export const GRID_CX = 1180;
export const GRID_TOP_Y = 318;

/** Seven chalk squares:   [1] / [2][3][4] / [5][6][7] */
export const SQUARES: { id: number; x: number; y: number }[] = (() => {
  const step = SQUARE + SQUARE_GAP;
  const out: { id: number; x: number; y: number }[] = [{ id: 1, x: GRID_CX, y: GRID_TOP_Y }];
  let id = 2;
  for (let row = 1; row <= 2; row++) {
    for (let col = -1; col <= 1; col++) {
      out.push({ id: id++, x: GRID_CX + col * step, y: GRID_TOP_Y + row * step });
    }
  }
  return out;
})();

/** The seven caps are stacked inside the head square (the top square). */
export const STACK = { x: GRID_CX, y: GRID_TOP_Y };

export const DIFFICULTY: Record<
  Difficulty,
  { label: string; labelEn: string; distance: number; maxRollSpeed: number; spread: number; botAim: number; requireMatch: boolean }
> = {
  easy: { label: 'سهل', labelEn: 'Easy', distance: 250, maxRollSpeed: 640, spread: 0.035, botAim: 0.6, requireMatch: false },
  medium: { label: 'متوسط', labelEn: 'Medium', distance: 420, maxRollSpeed: 780, spread: 0.05, botAim: 0.8, requireMatch: false },
  hard: { label: 'صعب', labelEn: 'Hard', distance: 600, maxRollSpeed: 920, spread: 0.065, botAim: 0.85, requireMatch: true },
};

export const SPEED = {
  defender: 225,
  rebuilder: 235,
  carrying: 195,
  throwerSlide: 160,
  sprintMult: 1.35,
};

/** Vertical motion (world units; 1 unit ≈ 2 cm). */
export const JUMP = {
  velocity: 390,
  gravity: 1500,
  cooldown: 0.55,
  bodyHeight: 66, // a kid is ~1.3 m tall
  /** height of a flat attack throw above the ground (thigh height — jump to dodge) */
  attackHeight: 18,
  /** extra apex height of a lobbed pass */
  passArc: 120,
};

export const STAMINA = { max: 100, drain: 30, regen: 16, minToSprint: 15 };

export const PHYS = {
  rollFriction: 300, // u/s^2 linear deceleration for ground ball
  capFriction: 260,
  minRoll: 320, // stack throw minimum speed
  attackSpeedMin: 640,
  attackSpeedMax: 1000,
  attackRange: 560,
  passSpeed: 620,
  passRange: 640,
  catchWindow: 0.35,
  catchCooldown: 1.6,
  hideDuration: 6,
  hideCooldown: 14,
  hideRadius: 115,
  huddleRadius: 150,
  pickupDelay: 0.25,
};

export const TEAM_COLORS: Record<TeamId, { shirt: string; dark: string; light: string }> = {
  A: { shirt: '#b8322a', dark: '#7a1f19', light: '#f3a497' },
  B: { shirt: '#2a6db8', dark: '#173f6e', light: '#9cc7f3' },
};

export const DEFAULT_TEAM_NAMES: Record<TeamId, string> = { A: 'فريق الدربونة', B: 'فريق العگد' };

export const SKIN_TONES = ['#f1c9a5', '#e0ac7e', '#c68b59', '#a8693e', '#7d4a2a'];
export const HAIR_COLORS = ['#1c1410', '#3b2414', '#5a3a1e', '#7b5a36', '#2b2b2b'];
export const ACCENT_COLORS = ['#f2f2f2', '#e8c547', '#3fae5a', '#e07a2e', '#8f5bd6', '#111111'];

export const MIN_PER_TEAM = 2;
export const MAX_PER_TEAM = 4;

export function lineXFor(d: Difficulty) {
  return STACK.x - DIFFICULTY[d].distance;
}
