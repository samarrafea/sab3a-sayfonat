import { useEffect, useRef, useState, type ReactNode } from 'react';
import { DIFFICULTY, PHYS, STACK, TEAM_COLORS, type ActionResult, type GameAction, type GameEvent, type PlayerInput, type Snapshot, type TeamId } from '@shared/index';
import { Renderer, Smoother } from './render';
import { sfx } from './audio';
import { Avatar } from '../components/Avatar';

export type Scheme = 'solo' | 'p1' | 'p2';
export interface ControllerSpec {
  playerId: string;
  scheme: Scheme;
  label?: string;
}
export interface Transport {
  setInput(playerId: string, input: PlayerInput): void;
  action(playerId: string, a: GameAction): Promise<ActionResult> | ActionResult;
}

interface Props {
  getSnapshot: () => Snapshot | null;
  drainEvents: () => GameEvent[];
  controllers: ControllerSpec[];
  transport: Transport;
  smooth?: boolean;
  /** local mode: advance the simulation */
  tick?: (dt: number) => void;
  /** local mode: switch which teammate a controller drives */
  onSwitch?: (controllerIndex: number) => void;
  inputHz?: number;
  viewTeam: TeamId | 'neutral';
  children?: ReactNode;
  topRight?: ReactNode;
}

const KEYS: Record<Scheme, { up: string[]; down: string[]; left: string[]; right: string[]; throw: string[]; pass: string[]; hide: string[]; sw: string[] }> = {
  solo: {
    up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
    throw: ['Space'], pass: ['KeyE'], hide: ['KeyQ'], sw: ['Tab'],
  },
  p1: { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'], throw: ['KeyF'], pass: ['KeyG'], hide: ['KeyR'], sw: ['KeyQ'] },
  p2: {
    up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'],
    throw: ['Enter', 'NumpadEnter'], pass: ['ShiftRight'], hide: ['Slash'], sw: ['Period'],
  },
};

const ERRORS: Record<string, string> = {
  'need a teammate close by': 'لازم زميل قريب منك حتى تخبّي الكرة',
  cooldown: 'انتظر قليلاً قبل المحاولة مرة أخرى',
  'no teammate': 'ما عندك زميل تمرر له',
  'too soon': 'لحظة… استلم الكرة أولاً',
  'already hidden': 'الكرة مخبأة أصلاً',
  'defenders catch automatically': 'المدافعون يمسكون الكرة تلقائياً',
};

interface CtlState {
  charging: number | null; // start time
  mouse: { x: number; y: number; at: number } | null;
  touchAim: { x: number; y: number; at: number } | null;
  lastStep: number;
}

const pingpong = (t: number) => {
  const p = (t / 0.9) % 2;
  return p < 1 ? p : 2 - p;
};

export function GameView(props: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const keys = useRef(new Set<string>());
  const ctl = useRef<CtlState[]>([]);
  const joy = useRef<{ x: number; y: number; id: number | null; ox: number; oy: number }>({ x: 0, y: 0, id: null, ox: 0, oy: 0 });
  const [hud, setHud] = useState<Snapshot | null>(null);
  const [power, setPower] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [feed, setFeed] = useState<{ id: number; text: string; color?: string }[]>([]);
  const [touch, setTouch] = useState(() => matchMedia('(pointer: coarse)').matches);
  const [muted, setMuted] = useState(sfx.muted);
  const rendererRef = useRef<Renderer | null>(null);
  const lastSnap = useRef<Snapshot | null>(null);

  const toastTimer = useRef<number | undefined>(undefined);
  const showToast = (t: string) => {
    setToast(t);
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2200);
  };
  const feedId = useRef(0);
  const pushFeed = (text: string, color?: string) =>
    setFeed((f) => [...f.slice(-4), { id: ++feedId.current, text, color }]);

  // ------------------------------------------------------- intent helpers
  const nameOf = (s: Snapshot | null, id: string) => s?.players.find((p) => p.id === id)?.name ?? '';

  function autoAim(s: Snapshot, pid: string) {
    const me = s.players.find((p) => p.id === pid);
    if (!me) return { x: STACK.x, y: STACK.y };
    if (s.phase === 'throwing') return { x: STACK.x, y: STACK.y };
    const foes = s.players.filter((p) => p.team !== me.team && p.status === 'active');
    if (!foes.length) return { x: me.x + Math.cos(me.facing) * 200, y: me.y + Math.sin(me.facing) * 200 };
    const f = foes.sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0];
    const t = Math.hypot(f.x - me.x, f.y - me.y) / 850;
    return { x: f.x + f.vx * t + (f.x - me.x) * 0.12, y: f.y + f.vy * t + (f.y - me.y) * 0.12 };
  }

  function aimFor(i: number, s: Snapshot) {
    const c = propsRef.current.controllers[i];
    const st = ctl.current[i];
    const now = performance.now();
    if (st?.touchAim && now - st.touchAim.at < 3000) return st.touchAim;
    if (c.scheme !== 'p1' && st?.mouse && now - st.mouse.at < 4000) return st.mouse;
    return autoAim(s, c.playerId);
  }

  function canThrow(s: Snapshot, pid: string) {
    if (s.phase === 'throwing') return s.throwTurn?.playerId === pid;
    if (s.phase !== 'chase') return false;
    const me = s.players.find((p) => p.id === pid);
    if (!me || me.team === s.rebuildTeam) return false;
    return s.ball.holderId === pid; // the defending team always sees the truth
  }

  async function doAction(i: number, a: GameAction) {
    const c = propsRef.current.controllers[i];
    if (!c) return;
    const res = await propsRef.current.transport.action(c.playerId, a);
    if (res && !res.ok && res.error && ERRORS[res.error]) showToast(ERRORS[res.error]);
  }

  function pressThrow(i: number) {
    const s = lastSnap.current;
    const c = propsRef.current.controllers[i];
    if (!s || !c) return;
    sfx.ensure();
    if (canThrow(s, c.playerId)) {
      ctl.current[i].charging = performance.now();
    } else if (s.phase === 'chase' && s.rebuildTeam === s.players.find((p) => p.id === c.playerId)?.team) {
      doAction(i, { type: 'catch' });
    }
  }

  function releaseThrow(i: number) {
    const st = ctl.current[i];
    const s = lastSnap.current;
    const c = propsRef.current.controllers[i];
    if (!st || st.charging === null || !s || !c) return;
    const p = pingpong((performance.now() - st.charging) / 1000);
    st.charging = null;
    const aim = aimFor(i, s);
    doAction(i, { type: 'throw', power: s.phase === 'throwing' ? p : 0.35 + p * 0.65, ax: aim.x, ay: aim.y });
  }

  function pass(i: number) {
    const s = lastSnap.current;
    const c = propsRef.current.controllers[i];
    if (!s || !c) return;
    const aim = aimFor(i, s);
    const me = s.players.find((p) => p.id === c.playerId);
    let targetId: string | undefined;
    if (c.scheme === 'p1' && me) {
      // keyboard-only: pass to the teammate closest to the nearest opponent
      const mates = s.players.filter((p) => p.team === me.team && p.id !== me.id && p.status === 'active');
      targetId = mates.sort((a, b) => Math.hypot(a.x - aim.x, a.y - aim.y) - Math.hypot(b.x - aim.x, b.y - aim.y))[0]?.id;
    }
    doAction(i, { type: 'pass', targetId, ax: aim.x, ay: aim.y });
  }

  // ------------------------------------------------------------ main loop
  useEffect(() => {
    const canvas = canvasRef.current!;
    const r = new Renderer(canvas);
    rendererRef.current = r;
    const smoother = new Smoother();
    let raf = 0;
    let last = performance.now();
    let inputAcc = 0;
    let hudAcc = 0;
    sfx.startAmbience();

    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const P = propsRef.current;
      while (ctl.current.length < P.controllers.length) ctl.current.push({ charging: null, mouse: null, touchAim: null, lastStep: 0 });
      P.tick?.(dt);
      const raw = P.getSnapshot();
      const snap = P.smooth ? smoother.frame(raw, dt) : raw;
      lastSnap.current = raw;
      const evs = P.drainEvents();
      if (evs.length) {
        r.handleEvents(evs, raw);
        for (const e of evs) onEvent(e, raw);
      }
      // controller intents
      inputAcc += dt;
      const sendNow = !P.inputHz || inputAcc >= 1 / P.inputHz;
      if (raw && sendNow) {
        inputAcc = 0;
        P.controllers.forEach((c, i) => {
          const k = KEYS[c.scheme];
          const down = (list: string[]) => list.some((x) => keys.current.has(x));
          let mx = (down(k.right) ? 1 : 0) - (down(k.left) ? 1 : 0);
          let my = (down(k.down) ? 1 : 0) - (down(k.up) ? 1 : 0);
          if (i === 0 && (joy.current.x || joy.current.y)) {
            mx = joy.current.x;
            my = joy.current.y;
          }
          const aim = aimFor(i, raw);
          P.transport.setInput(c.playerId, { mx, my, ax: aim.x, ay: aim.y });
          const me = raw.players.find((p) => p.id === c.playerId);
          if (me && me.status === 'active' && (mx || my) && raw.phase === 'chase' && now - ctl.current[i].lastStep > 260) {
            ctl.current[i].lastStep = now;
            sfx.play('step', me.x);
          }
        });
      }
      const st0 = ctl.current[0];
      const activeCharging = ctl.current.find((x) => x.charging !== null);
      setPower(activeCharging ? pingpong((now - activeCharging.charging!) / 1000) : null);
      r.draw(snap, {
        localIds: P.controllers.map((c) => c.playerId),
        activeId: P.controllers[0]?.playerId ?? null,
        aim: raw && P.controllers[0] && (st0?.mouse || st0?.touchAim || P.controllers[0].scheme === 'p1') ? aimFor(0, raw) : raw && P.controllers[0] ? autoAim(raw, P.controllers[0].playerId) : null,
        power: null,
        labels: Object.fromEntries(P.controllers.map((c) => [c.playerId, c.label ?? 'أنت'])),
        time: now / 1000,
      });
      hudAcc += dt;
      if (hudAcc > 0.1) {
        hudAcc = 0;
        setHud(raw);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    // keyboard
    const kd = (e: KeyboardEvent) => {
      const tgt = e.target as HTMLElement;
      if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA')) return;
      const P = propsRef.current;
      const relevant = P.controllers.some((c) => Object.values(KEYS[c.scheme]).some((l) => l.includes(e.code)));
      if (!relevant) return;
      e.preventDefault();
      if (keys.current.has(e.code)) return;
      keys.current.add(e.code);
      P.controllers.forEach((c, i) => {
        const k = KEYS[c.scheme];
        if (k.throw.includes(e.code)) pressThrow(i);
        if (k.pass.includes(e.code)) pass(i);
        if (k.hide.includes(e.code)) doAction(i, { type: 'hide' });
        if (k.sw.includes(e.code)) P.onSwitch?.(i);
      });
    };
    const ku = (e: KeyboardEvent) => {
      keys.current.delete(e.code);
      propsRef.current.controllers.forEach((c, i) => {
        if (KEYS[c.scheme].throw.includes(e.code)) releaseThrow(i);
      });
    };
    const blur = () => keys.current.clear();
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    window.addEventListener('blur', blur);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
      window.removeEventListener('blur', blur);
      sfx.stopAmbience();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onEvent(e: GameEvent, s: Snapshot | null) {
    const P = propsRef.current;
    const mine = (id: string) => P.controllers.some((c) => c.playerId === id);
    const team = (id: string) => s?.players.find((p) => p.id === id)?.team;
    const color = (id: string) => (team(id) ? TEAM_COLORS[team(id)!].light : undefined);
    switch (e.type) {
      case 'sound':
        sfx.play(e.name, e.x);
        break;
      case 'turn':
        pushFeed(`دور ${nameOf(s, e.playerId)} بالرمي`, color(e.playerId));
        if (mine(e.playerId)) showToast('دورك! صوّب على السيفونات واضغط مطولاً للرمي');
        break;
      case 'stackHit':
        pushFeed(`🎯 ${nameOf(s, e.playerId)} وگّع السيفونات!`, color(e.playerId));
        break;
      case 'hit':
        pushFeed(`💥 ${nameOf(s, e.byId)} ضرب ${nameOf(s, e.victimId)}`, color(e.byId));
        if (mine(e.victimId)) showToast('انضربت! روح للسجن 😅');
        break;
      case 'capPlaced':
        pushFeed(`🧢 ${nameOf(s, e.playerId)} رجّع سيفونة (${e.squareId})`, color(e.playerId));
        break;
      case 'intercept':
        pushFeed(`🧤 ${nameOf(s, e.playerId)} لگف الكرة وشمرها!`, color(e.playerId));
        break;
      case 'hideStart':
        pushFeed('🤫 المدافعين تجمّعوا وخبّوا الكرة… منو عنده؟');
        break;
      case 'hideEnd':
        pushFeed('👀 انكشفت الكرة!');
        break;
      case 'secretPass':
        pushFeed(`🤫 ${nameOf(s, e.fromId)} سلّم الكرة سراً لـ ${nameOf(s, e.toId)}`);
        break;
      case 'end': {
        const myTeam = P.viewTeam;
        sfx.play(myTeam === 'neutral' || myTeam === e.winner ? 'win' : 'lose');
        break;
      }
    }
  }

  // ------------------------------------------------------- mouse & touch
  const onPointerMove = (e: React.PointerEvent) => {
    if (!rendererRef.current) return;
    const w = rendererRef.current.toWorld(e.clientX, e.clientY);
    if (e.pointerType === 'mouse') {
      const i = propsRef.current.controllers.findIndex((c) => c.scheme !== 'p1');
      if (i >= 0 && ctl.current[i]) ctl.current[i].mouse = { ...w, at: performance.now() };
    } else if (e.buttons && ctl.current[0]) ctl.current[0].touchAim = { ...w, at: performance.now() };
  };
  const onPointerDown = (e: React.PointerEvent) => {
    if (!rendererRef.current) return;
    sfx.ensure();
    const w = rendererRef.current.toWorld(e.clientX, e.clientY);
    if (e.pointerType === 'mouse') {
      const i = propsRef.current.controllers.findIndex((c) => c.scheme !== 'p1');
      if (i < 0) return;
      ctl.current[i].mouse = { ...w, at: performance.now() };
      if (e.button === 0) pressThrow(i);
      if (e.button === 2) pass(i);
    } else {
      setTouch(true);
      if (ctl.current[0]) ctl.current[0].touchAim = { ...w, at: performance.now() };
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button === 0) {
      const i = propsRef.current.controllers.findIndex((c) => c.scheme !== 'p1');
      if (i >= 0) releaseThrow(i);
    }
  };

  const joyStart = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    joy.current = { id: e.pointerId, ox: r.left + r.width / 2, oy: r.top + r.height / 2, x: 0, y: 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
    joyMove(e);
  };
  const joyMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joy.current.id !== e.pointerId) return;
    let dx = (e.clientX - joy.current.ox) / 45;
    let dy = (e.clientY - joy.current.oy) / 45;
    const l = Math.hypot(dx, dy);
    if (l > 1) {
      dx /= l;
      dy /= l;
    }
    joy.current.x = Math.abs(dx) < 0.15 ? 0 : dx;
    joy.current.y = Math.abs(dy) < 0.15 ? 0 : dy;
    const knob = e.currentTarget.querySelector('.knob') as HTMLElement;
    if (knob) knob.style.transform = `translate(${dx * 32}px, ${dy * 32}px)`;
  };
  const joyEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    joy.current = { x: 0, y: 0, id: null, ox: 0, oy: 0 };
    const knob = e.currentTarget.querySelector('.knob') as HTMLElement;
    if (knob) knob.style.transform = '';
  };

  // ----------------------------------------------------------------- HUD
  const s = hud;
  const myId = props.controllers[0]?.playerId;
  const me = s?.players.find((p) => p.id === myId);
  const myRole = !s || !me ? '' : s.phase === 'throwing' ? 'رامي' : me.team === s.rebuildTeam ? 'بنّاء' : 'مدافع';
  const fmt = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
  const amHolder = !!(s && me && s.phase === 'chase' && s.ball.holderId === me.id);
  const amRebuilder = !!(s && me && s.phase === 'chase' && me.team === s.rebuildTeam);

  return (
    <div className="game-wrap">
      <canvas
        ref={canvasRef}
        className="game-canvas"
        onPointerMove={onPointerMove}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onContextMenu={(e) => e.preventDefault()}
      />
      {s && (
        <div className="hud-top">
          {(['A', 'B'] as TeamId[]).map((t) => (
            <div key={t} className={`hud-team team-${t}`}>
              <div className="hud-team-name">
                {s.teamNames[t]}
                {s.rebuildTeam && <span className="role-chip">{s.rebuildTeam === t ? 'يبني 🧢' : 'يدافع 🎾'}</span>}
              </div>
              <div className="hud-avatars">
                {s.players
                  .filter((p) => p.team === t)
                  .map((p) => (
                    <span key={p.id} className={`hud-av ${p.status === 'eliminated' ? 'out' : ''}`} title={`${p.name}${p.status === 'eliminated' ? ' — مُقصى' : ''}`}>
                      <Avatar avatar={p.avatar} team={p.team} size={30} />
                    </span>
                  ))}
              </div>
              <div className="hud-count">
                {s.players.filter((p) => p.team === t && p.status === 'active').length}/{s.players.filter((p) => p.team === t).length} نشطين
              </div>
            </div>
          ))}
          <div className="hud-center">
            {s.phase === 'throwing' && s.throwTurn && (
              <>
                <div className="hud-phase">مرحلة الرمي · {DIFFICULTY[s.difficulty].label}</div>
                <div className="hud-big" style={{ color: TEAM_COLORS[s.throwTurn.team].light }}>
                  يرمي: {nameOf(s, s.throwTurn.playerId)}
                </div>
                <div className="hud-timer">{Math.ceil(s.throwTurn.timeLeft)} ث</div>
              </>
            )}
            {s.phase !== 'throwing' && (
              <>
                <div className="hud-phase">{s.phase === 'ended' ? 'انتهت المباراة' : 'المطاردة!'}</div>
                <div className="hud-caps">
                  {Array.from({ length: 7 }, (_, i) => (
                    <span key={i} className={`cap-dot ${i < s.placedCount ? 'on' : ''}`} />
                  ))}
                  <b>{s.placedCount}/7</b>
                </div>
                <div className="hud-timer">⏱ {fmt(s.chaseTimeLeft)}</div>
              </>
            )}
          </div>
        </div>
      )}
      {s?.hidden.active && (
        <div className="hud-hidden">
          🤫 الكرة مخبّأة تحت قميص أحد المدافعين! ({Math.ceil(s.hidden.timeLeft)} ث)
          {s.view !== 'neutral' && s.view === (s.rebuildTeam === 'A' ? 'B' : 'A') && s.ball.holderId && (
            <span> — الكرة مع {nameOf(s, s.ball.holderId)}</span>
          )}
        </div>
      )}
      <div className="hud-feed">
        {feed.map((f) => (
          <div key={f.id} className="feed-item" style={{ color: f.color }}>
            {f.text}
          </div>
        ))}
      </div>
      {toast && <div className="hud-toast">{toast}</div>}
      {power !== null && (
        <div className="power-meter">
          <div className="power-fill" style={{ width: `${power * 100}%` }} />
          <span>القوة</span>
        </div>
      )}
      {me && s && s.phase !== 'ended' && (
        <div className="hud-role">
          {me.status === 'eliminated' ? '🔒 أنت في السجن — شجّع فريقك!' : `دورك: ${myRole}`}
          {me.carryingCap ? ` · تحمل سيفونة ${me.carryingCap}${s.requireMatch ? ' (ضعها بمربعها)' : ''}` : ''}
          {amHolder ? ' · الكرة معك 🎾' : ''}
        </div>
      )}
      <div className="hud-tools">
        <button
          className="icon-btn"
          title={muted ? 'تشغيل الصوت' : 'كتم الصوت'}
          onClick={() => {
            sfx.setMuted(!muted);
            setMuted(!muted);
          }}
        >
          {muted ? '🔇' : '🔊'}
        </button>
        {props.topRight}
      </div>
      {touch && (
        <>
          <div className="joystick" onPointerDown={joyStart} onPointerMove={joyMove} onPointerUp={joyEnd} onPointerCancel={joyEnd}>
            <div className="knob" />
          </div>
          <div className="touch-buttons">
            <button
              className="tbtn throw"
              onPointerDown={(e) => {
                e.preventDefault();
                pressThrow(0);
              }}
              onPointerUp={() => releaseThrow(0)}
            >
              {amRebuilder ? 'لگف 🧤' : 'رمي 🎾'}
            </button>
            <button className="tbtn" onPointerDown={() => pass(0)} disabled={!amHolder}>
              تمرير
            </button>
            <button className="tbtn" onPointerDown={() => doAction(0, { type: 'hide' })} disabled={!amHolder}>
              خبّي 🤫
            </button>
            {props.onSwitch && (
              <button className="tbtn" onPointerDown={() => props.onSwitch!(0)}>
                تبديل
              </button>
            )}
          </div>
        </>
      )}
      {!touch && props.controllers.length > 0 && (
        <div className="hud-help">
          {props.controllers.map((c, i) => (
            <div key={i}>
              {c.label ? <b>{c.label}: </b> : null}
              {c.scheme === 'solo' && 'حركة WASD/الأسهم · تصويب بالماوس · رمي: اضغط مطولاً كليك/Space · تمرير: E أو كليك يمين · خبّي الكرة: Q · لگف: Space · تبديل اللاعب: Tab'}
              {c.scheme === 'p1' && 'حركة WASD · رمي/لگف: F (مطولاً) · تمرير: G · خبّي: R · تبديل: Q'}
              {c.scheme === 'p2' && 'حركة الأسهم · رمي/لگف: Enter أو كليك · تمرير: Shift يمين · خبّي: / · تبديل: .'}
            </div>
          ))}
          <div className="muted-note">تلقيف الكرة يحتاج توقيت (نافذة {PHYS.catchWindow} ث)</div>
        </div>
      )}
      {props.children}
    </div>
  );
}
