export type TeamId = 'A' | 'B';
export type Difficulty = 'easy' | 'medium' | 'hard';
export type Phase = 'throwing' | 'chase' | 'ended';
export type EndReason = 'rebuilt' | 'eliminated' | 'time' | 'forfeit';

/** Avatar is a set of indices into the palettes in constants.ts */
export interface Avatar {
  skin: number;
  hair: number;
  style: number; // 0 short hair, 1 curly, 2 cap (عرقچين), 3 long hair
  accent: number; // sneaker / detail colour
}

export interface PlayerInit {
  id: string;
  name: string;
  team: TeamId;
  avatar: Avatar;
  isBot: boolean;
  userId?: number | null;
}

/** Continuous input sent by a controller (human or bot). */
export interface PlayerInput {
  mx: number; // movement vector -1..1
  my: number;
  ax: number; // aim point in world coordinates
  ay: number;
  sprint?: boolean;
  /** the player is winding up a throw (shown to everyone) */
  charging?: boolean;
}

export type GameAction =
  | { type: 'throw'; power: number; ax: number; ay: number }
  | { type: 'pass'; targetId?: string; ax?: number; ay?: number }
  | { type: 'hide' }
  | { type: 'catch' }
  | { type: 'jump' };

export interface GameConfig {
  difficulty: Difficulty;
  /** seconds the chase may last before the defenders win on time */
  chaseLimit: number;
  /** seconds a thrower has to throw at the stack */
  turnTime: number;
  firstTeam: TeamId;
  teamNames: Record<TeamId, string>;
}

export interface PlayerStats {
  hits: number;
  caps: number;
  throws: number;
  catches: number;
}

export interface PlayerView {
  id: string;
  name: string;
  team: TeamId;
  avatar: Avatar;
  isBot: boolean;
  connected: boolean;
  x: number;
  y: number;
  /** height above the ground while jumping */
  z: number;
  vx: number;
  vy: number;
  facing: number;
  sprinting: boolean;
  stamina: number;
  charging: boolean;
  status: 'active' | 'eliminated';
  carryingCap: number | null;
  catching: boolean;
  hasBall: boolean;
  inHuddle: boolean;
  stats: PlayerStats;
}

export interface BallView {
  visible: boolean;
  x: number;
  y: number;
  z: number; // 0..1 visual height (2D view)
  /** real height above ground in world units (3D view) */
  h: number;
  state: 'held' | 'air' | 'ground';
  holderId: string | null;
  kind: 'stack' | 'attack' | 'pass' | 'kick' | null;
}

export interface CapView {
  id: number;
  x: number;
  y: number;
  state: 'stacked' | 'loose' | 'carried' | 'placed';
  carrierId: string | null;
  squareId: number | null;
}

export interface HiddenView {
  active: boolean;
  members: string[];
  timeLeft: number;
  /** only sent to the defending team */
  cooldownLeft?: number;
}

export interface Snapshot {
  t: number;
  phase: Phase;
  difficulty: Difficulty;
  requireMatch: boolean;
  lineX: number;
  rebuildTeam: TeamId | null;
  throwTurn: { team: TeamId; playerId: string; timeLeft: number; throwsTaken: number } | null;
  ball: BallView;
  caps: CapView[];
  players: PlayerView[];
  hidden: HiddenView;
  chaseTimeLeft: number;
  winner: TeamId | null;
  endReason: EndReason | null;
  placedCount: number;
  teamNames: Record<TeamId, string>;
  /** which perspective this snapshot was filtered for */
  view: TeamId | 'neutral' | 'all';
}

export type GameEvent =
  | { type: 'sound'; name: SoundName; x: number; y: number; visibleTo?: TeamId }
  | { type: 'turn'; team: TeamId; playerId: string }
  | { type: 'miss'; team: TeamId; playerId: string; timeout?: boolean }
  | { type: 'stackHit'; team: TeamId; playerId: string }
  | { type: 'hit'; victimId: string; byId: string }
  | { type: 'intercept'; playerId: string }
  | { type: 'catch'; playerId: string; visibleTo?: TeamId }
  | { type: 'throw'; playerId: string; kind: 'stack' | 'attack' | 'pass' }
  | { type: 'capPicked'; playerId: string; capId: number }
  | { type: 'capPlaced'; playerId: string; capId: number; squareId: number }
  | { type: 'hideStart'; members: string[] }
  | { type: 'hideEnd'; holderId: string }
  | { type: 'secretPass'; fromId: string; toId: string; visibleTo: TeamId }
  | { type: 'end'; winner: TeamId; reason: EndReason };

export type SoundName =
  | 'throw'
  | 'bounce'
  | 'capsFall'
  | 'capClink'
  | 'hit'
  | 'catch'
  | 'place'
  | 'whistle'
  | 'swish';
