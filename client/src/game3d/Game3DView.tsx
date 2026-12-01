import { useEffect, useRef, useState, type ReactNode } from 'react';
import { DIFFICULTY, TEAM_COLORS, type Difficulty, type GameEvent, type Snapshot, type TeamId } from '@shared/index';
import { Game3D, type RosterEntry, type Stage } from './Game3D';
import type { Transport } from '../game/GameView';
import { sfx } from '../game/audio';
import { Avatar } from '../components/Avatar';
import { loadSettings, saveSettings, type Settings } from './settings';

export interface StageInfo {
  stage: Stage;
  /** seconds since the stage began (shared clock) */
  time: number;
  /** seconds until control is given (countdown) */
  countdownLeft: number;
}

interface Props {
  difficulty: Difficulty;
  roster: RosterEntry[];
  myId: string | null;
  viewTeam: TeamId | 'neutral';
  introSeed: number;
  getStage: () => StageInfo;
  getSnapshot: () => Snapshot | null;
  drainEvents: () => GameEvent[];
  transport: Transport;
  inputHz?: number;
  /** local mode: advance the engine while playing */
  tick?: (dt: number) => void;
  onSkipIntro?: () => void;
  skipWaiting?: boolean;
  onSwitchTo2D?: () => void;
  topRight?: ReactNode;
  children?: ReactNode;
}

const fmt = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

export function Game3DView(props: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game3D | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [hud, setHud] = useState<{ snap: Snapshot | null; stage: StageInfo; extra: ReturnType<Game3D['hud']>; overlay: ReturnType<Game3D['intro']['overlay']> } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [feed, setFeed] = useState<{ id: number; text: string; color?: string }[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [touch] = useState(() => matchMedia('(pointer: coarse)').matches);
  const [err, setErr] = useState<string | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const feedId = useRef(0);

  const showToast = (t: string) => {
    setToast(t);
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2400);
  };
  const pushFeed = (text: string, color?: string) => setFeed((f) => [...f.slice(-4), { id: ++feedId.current, text, color }]);

  useEffect(() => {
    const P = propsRef.current;
    let g: Game3D;
    try {
      g = new Game3D({
        canvas: canvasRef.current!,
        difficulty: P.difficulty,
        roster: P.roster,
        myId: P.myId,
        transport: P.transport,
        quality: settings.quality,
        camMode: settings.cam,
        sensitivity: settings.sens,
        invertY: settings.invertY,
        introSeed: P.introSeed,
        inputHz: P.inputHz,
        onToast: showToast,
        onEvent: (e, s) => onEvent(e, s),
      });
    } catch (e: any) {
      setErr('تعذر تشغيل العرض ثلاثي الأبعاد (WebGL) على هذا الجهاز.');
      return;
    }
    gameRef.current = g;
    (window as any).__sab3a3d = g; // handle for automated browser tests
    sfx.startAmbience();
    let raf = 0;
    let last = performance.now();
    let hudAcc = 0;
    const loop = (now: number) => {
      const real = Math.min(0.1, (now - last) / 1000);
      const dt = Math.min(0.05, real);
      last = now;
      const Q = propsRef.current;
      const st = Q.getStage();
      // the simulation follows real time even on slow devices (the engine sub-steps internally)
      if (st.stage === 'playing') Q.tick?.(real);
      g.setMyId(Q.myId);
      const snap = Q.getSnapshot();
      const events = st.stage === 'intro' ? [] : Q.drainEvents();
      g.frame(dt, st.stage, st.time, snap, events);
      hudAcc += dt;
      if (hudAcc > 0.1) {
        hudAcc = 0;
        setHud({ snap, stage: st, extra: g.hud(), overlay: g.intro.overlay(st.time) });
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      g.dispose();
      sfx.stopAmbience();
      gameRef.current = null;
    };
    // the 3D scene is rebuilt only when the graphics quality changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.quality]);

  useEffect(() => {
    gameRef.current?.setOptions({ camMode: settings.cam, sensitivity: settings.sens, invertY: settings.invertY });
    saveSettings(settings);
  }, [settings]);

  function onEvent(e: GameEvent, s: Snapshot | null) {
    const P = propsRef.current;
    const nameOf = (id: string) => s?.players.find((p) => p.id === id)?.name ?? '';
    const color = (id: string) => {
      const t = s?.players.find((p) => p.id === id)?.team;
      return t ? TEAM_COLORS[t].light : undefined;
    };
    switch (e.type) {
      case 'turn':
        pushFeed(`دور ${nameOf(e.playerId)} بالرمي`, color(e.playerId));
        if (e.playerId === P.myId) showToast('دورك! وجّه الكاميرا على السيفونات، اضغط مطولاً واترك للرمي');
        break;
      case 'miss':
        pushFeed(e.timeout ? `انتهى وقت ${nameOf(e.playerId)}` : `${nameOf(e.playerId)} ما صاب`, color(e.playerId));
        break;
      case 'stackHit':
        pushFeed(`🎯 ${nameOf(e.playerId)} وگّع السيفونات!`, color(e.playerId));
        break;
      case 'hit':
        pushFeed(`💥 ${nameOf(e.byId)} ضرب ${nameOf(e.victimId)}`, color(e.byId));
        if (e.victimId === P.myId) showToast('انضربت! روح للسجن 😅 — Tab لمتابعة زملائك');
        break;
      case 'capPlaced':
        pushFeed(`🧢 ${nameOf(e.playerId)} رجّع سيفونة (${e.squareId})`, color(e.playerId));
        break;
      case 'intercept':
        pushFeed(`🧤 ${nameOf(e.playerId)} لگف الكرة وشمرها!`, color(e.playerId));
        break;
      case 'hideStart':
        pushFeed('🤫 المدافعين تجمّعوا وخبّوا الكرة… منو عنده؟');
        break;
      case 'hideEnd':
        pushFeed('👀 انكشفت الكرة!');
        break;
      case 'secretPass':
        pushFeed(`🤫 ${nameOf(e.fromId)} سلّم الكرة سراً لـ ${nameOf(e.toId)}`);
        break;
      case 'end':
        sfx.play(P.viewTeam === 'neutral' || P.viewTeam === e.winner ? 'win' : 'lose');
        break;
    }
  }

  // ------------------------------------------------------------ touch
  const joy = useRef<{ id: number | null; ox: number; oy: number }>({ id: null, ox: 0, oy: 0 });
  const knob = useRef<HTMLDivElement>(null);
  const look = useRef<{ id: number | null; x: number; y: number }>({ id: null, x: 0, y: 0 });
  const joyDown = (e: React.PointerEvent<HTMLDivElement>) => {
    sfx.ensure();
    joy.current = { id: e.pointerId, ox: e.clientX, oy: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const joyMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joy.current.id !== e.pointerId || !gameRef.current) return;
    let dx = (e.clientX - joy.current.ox) / 50;
    let dy = (e.clientY - joy.current.oy) / 50;
    const l = Math.hypot(dx, dy);
    if (l > 1) {
      dx /= l;
      dy /= l;
    }
    gameRef.current.input.joy = { x: Math.abs(dx) < 0.12 ? 0 : dx, y: Math.abs(dy) < 0.12 ? 0 : dy };
    if (knob.current) knob.current.style.transform = `translate(${dx * 36}px, ${dy * 36}px)`;
  };
  const joyUp = () => {
    joy.current.id = null;
    if (gameRef.current) gameRef.current.input.joy = { x: 0, y: 0 };
    if (knob.current) knob.current.style.transform = '';
  };
  const lookDown = (e: React.PointerEvent<HTMLDivElement>) => {
    look.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const lookMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (look.current.id !== e.pointerId || !gameRef.current) return;
    const s = 0.006 * settings.sens;
    gameRef.current.rig.look((e.clientX - look.current.x) * s, (e.clientY - look.current.y) * s * (settings.invertY ? -1 : 1));
    look.current.x = e.clientX;
    look.current.y = e.clientY;
  };
  const lookUp = () => (look.current.id = null);

  // ------------------------------------------------------------ render
  const s = hud?.snap;
  const st = hud?.stage;
  const me = s?.players.find((p) => p.id === props.myId);
  const playing = st?.stage === 'playing' || st?.stage === 'ended';
  const amRebuilder = !!(s && me && s.phase === 'chase' && me.team === s.rebuildTeam);
  const amHolder = !!(s && me && s.phase === 'chase' && s.ball.holderId === me.id);
  const ov = hud?.overlay;
  const teamCard: TeamId | null = st?.stage === 'countdown' ? (st.time < 1.8 ? 'A' : st.time < 3.6 ? 'B' : null) : null;
  const roleText = !s || !me ? '' : s.phase === 'throwing' ? (s.throwTurn?.playerId === me.id ? 'دورك بالرمي 🎯' : 'انتظر دورك بالرمي') : me.team === s.rebuildTeam ? 'بنّاء: رجّع السيفونات 🧢' : 'مدافع: اضرب البنّائين 🎾';

  if (err)
    return (
      <div className="game-wrap center-page">
        <p>{err}</p>
        {props.onSwitchTo2D && (
          <button className="btn" onClick={props.onSwitchTo2D}>
            العب بالعرض الكلاسيكي ثنائي الأبعاد
          </button>
        )}
      </div>
    );

  return (
    <div className="game-wrap g3d">
      <canvas ref={canvasRef} className="game-canvas" />

      {/* ---------------- intro overlays */}
      {st?.stage === 'intro' && ov && (
        <div className="cine-layer">
          <div className="letterbox top" />
          <div className="letterbox bottom" />
          {ov.place && <div className="cine-place">بغداد · صيف ١٩٩٦ · العصرية</div>}
          {ov.title && (
            <div className="cine-title">
              <div className="cine-ar">سبع سيفونات</div>
              <div className="cine-en">SEVEN SIPHONAT</div>
              {ov.message && (
                <div className="cine-msg">
                  <div>الشارع جاهز… واللعبة تبدأ</div>
                  <div dir="ltr" className="cine-msg-en">The street is ready. The game begins.</div>
                </div>
              )}
            </div>
          )}
          <div className="cine-fade" style={{ opacity: Math.max(ov.fade, ov.fadeIn) }} />
          {props.onSkipIntro && !props.skipWaiting && (
            <button className="btn ghost skip-btn" onClick={props.onSkipIntro}>
              تخطي ⏭
            </button>
          )}
          {props.skipWaiting && <div className="skip-wait">تخطيت المقدمة — المباراة تبدأ مع الجميع بعد قليل…</div>}
        </div>
      )}

      {/* ---------------- team introductions + countdown */}
      {st?.stage === 'countdown' && (
        <div className="cine-layer">
          <div className="letterbox top" />
          <div className="letterbox bottom" />
          {teamCard && s && (
            <div key={teamCard} className={`team-card team-${teamCard}`} style={{ borderColor: TEAM_COLORS[teamCard].shirt }}>
              <div className="tc-name">{s.teamNames[teamCard]}</div>
              <div className="tc-players">
                {s.players
                  .filter((p) => p.team === teamCard)
                  .map((p) => (
                    <span key={p.id} className="tc-p">
                      <Avatar avatar={p.avatar} team={p.team} size={40} />
                      {p.name}
                    </span>
                  ))}
              </div>
            </div>
          )}
          {st.countdownLeft <= 3.05 && (
            <div className="big-count" key={Math.ceil(st.countdownLeft)}>
              {Math.ceil(st.countdownLeft) || 'يلا!'}
            </div>
          )}
          <div className="cd-diff">{s ? `الصعوبة: ${DIFFICULTY[s.difficulty].label}` : ''}</div>
        </div>
      )}

      {/* ---------------- gameplay HUD */}
      {playing && s && (
        <>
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
                      <span key={p.id} className={`hud-av ${p.status === 'eliminated' ? 'out' : ''}`} title={p.name}>
                        <Avatar avatar={p.avatar} team={p.team} size={28} />
                      </span>
                    ))}
                </div>
              </div>
            ))}
            <div className="hud-center">
              {s.phase === 'throwing' && s.throwTurn ? (
                <>
                  <div className="hud-phase">مرحلة الرمي</div>
                  <div className="hud-big" style={{ color: TEAM_COLORS[s.throwTurn.team].light }}>
                    يرمي: {s.players.find((p) => p.id === s.throwTurn!.playerId)?.name}
                  </div>
                  <div className="hud-timer">{Math.ceil(s.throwTurn.timeLeft)} ث</div>
                </>
              ) : (
                <>
                  <div className="hud-phase">{s.phase === 'ended' ? 'انتهت المباراة' : 'المطاردة!'}</div>
                  <div className="hud-caps">
                    {Array.from({ length: 7 }, (_, i) => (
                      <span key={i} className={`cap-dot ${i < s.placedCount ? 'on' : ''}`} />
                    ))}
                    <b>{s.placedCount}/7</b>
                  </div>
                  <div className={`hud-timer ${s.chaseTimeLeft < 30 ? 'urgent' : ''}`}>⏱ {fmt(s.chaseTimeLeft)}</div>
                </>
              )}
            </div>
          </div>
          {s.hidden.active && (
            <div className="hud-hidden">
              🤫 الكرة مخبّأة تحت قميص أحد المدافعين! ({Math.ceil(s.hidden.timeLeft)} ث)
              {me && s.rebuildTeam && me.team !== s.rebuildTeam && s.ball.holderId && <span> — الكرة مع {s.players.find((p) => p.id === s.ball.holderId)?.name}</span>}
            </div>
          )}
          {s.phase === 'chase' && s.placedCount >= 6 && <div className="hud-tension">سيفونة وحدة باقية!</div>}
          <div className="hud-feed">
            {feed.map((f) => (
              <div key={f.id} className="feed-item" style={{ color: f.color }}>
                {f.text}
              </div>
            ))}
          </div>
          {hud?.extra.aimDot && <div className="aim-dot" />}
          {hud?.extra.power != null && (
            <div className="power-meter">
              <div className="power-fill" style={{ width: `${hud.extra.power * 100}%` }} />
              <span>القوة</span>
            </div>
          )}
          {me && me.status === 'active' && s.phase === 'chase' && (
            <div className={`stamina ${hud?.extra.sprinting ? 'on' : ''}`}>
              <div style={{ width: `${hud?.extra.stamina ?? 100}%` }} />
            </div>
          )}
          {me && st?.stage === 'playing' && (
            <div className="hud-role">
              {me.status === 'eliminated' ? `🔒 أنت في السجن — تتابع: ${hud?.extra.spectating ?? '…'} (Tab للتبديل)` : roleText}
              {me.carryingCap ? ` · تحمل سيفونة ${me.carryingCap}` : ''}
            </div>
          )}
          {!touch && st?.stage === 'playing' && (
            <div className="hud-help">
              WASD حركة · الماوس كاميرا · Shift ركض · Space قفز · اضغط مطولاً كليك يسار للرمي · E/كليك يمين تمرير · Q خبّي الكرة · F لگف · V منظور أول/ثالث
            </div>
          )}
        </>
      )}
      {toast && <div className="hud-toast">{toast}</div>}

      <div className="hud-tools">
        <button className="icon-btn" title="الإعدادات" onClick={() => setShowSettings((v) => !v)}>
          ⚙️
        </button>
        <button
          className="icon-btn"
          title="منظور الكاميرا (V)"
          onClick={() => setSettings((x) => ({ ...x, cam: x.cam === 'tpp' ? 'fpp' : 'tpp' }))}
        >
          {settings.cam === 'tpp' ? '🎥' : '👁️'}
        </button>
        {props.topRight}
      </div>
      {showSettings && (
        <div className="settings-panel">
          <h3>الإعدادات</h3>
          <label className="check">
            منظور الكاميرا:
            <select value={settings.cam} onChange={(e) => setSettings({ ...settings, cam: e.target.value as Settings['cam'] })}>
              <option value="tpp">الشخص الثالث (TPP)</option>
              <option value="fpp">الشخص الأول (FPP)</option>
            </select>
          </label>
          <label>
            حساسية الماوس/اللمس: {settings.sens.toFixed(1)}
            <input type="range" min={0.3} max={2.5} step={0.1} value={settings.sens} onChange={(e) => setSettings({ ...settings, sens: Number(e.target.value) })} />
          </label>
          <label className="check">
            <input type="checkbox" checked={settings.invertY} onChange={(e) => setSettings({ ...settings, invertY: e.target.checked })} /> عكس المحور العمودي
          </label>
          <label className="check">
            الرسوميات:
            <select value={settings.quality} onChange={(e) => setSettings({ ...settings, quality: e.target.value as Settings['quality'] })}>
              <option value="high">عالية</option>
              <option value="low">منخفضة (أجهزة ضعيفة)</option>
            </select>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={sfx.muted}
              onChange={(e) => {
                sfx.setMuted(e.target.checked);
                setSettings({ ...settings });
              }}
            />{' '}
            كتم الصوت
          </label>
          {props.onSwitchTo2D && (
            <button className="btn small ghost" onClick={props.onSwitchTo2D}>
              العرض الكلاسيكي ثنائي الأبعاد
            </button>
          )}
          <button className="btn small" onClick={() => setShowSettings(false)}>
            إغلاق
          </button>
        </div>
      )}

      {touch && st?.stage === 'playing' && (
        <>
          <div className="look-pad" onPointerDown={lookDown} onPointerMove={lookMove} onPointerUp={lookUp} onPointerCancel={lookUp} />
          <div className="joystick" onPointerDown={joyDown} onPointerMove={joyMove} onPointerUp={joyUp} onPointerCancel={joyUp}>
            <div className="knob" ref={knob} />
          </div>
          <div className="touch-buttons t3d">
            <button
              className="tbtn throw"
              onPointerDown={(e) => {
                e.preventDefault();
                gameRef.current?.throwDown();
              }}
              onPointerUp={() => gameRef.current?.throwUp()}
            >
              {amRebuilder ? 'لگف 🧤' : 'رمي 🎾'}
            </button>
            <button className="tbtn" onPointerDown={() => gameRef.current?.act({ type: 'jump' })}>
              قفز
            </button>
            <button
              className="tbtn"
              onPointerDown={() => gameRef.current && (gameRef.current.input.sprintTouch = true)}
              onPointerUp={() => gameRef.current && (gameRef.current.input.sprintTouch = false)}
              onPointerCancel={() => gameRef.current && (gameRef.current.input.sprintTouch = false)}
            >
              ركض
            </button>
            <button className="tbtn" disabled={!amHolder} onPointerDown={() => gameRef.current?.pass()}>
              تمرير
            </button>
            <button className="tbtn" disabled={!amHolder} onPointerDown={() => gameRef.current?.act({ type: 'hide' })}>
              خبّي
            </button>
          </div>
        </>
      )}
      {props.children}
    </div>
  );
}
