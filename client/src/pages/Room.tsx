import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { DIFFICULTY, TEAM_COLORS, type Avatar as AvatarT, type Difficulty, type GameEvent, type Snapshot, type TeamId } from '@shared/index';
import { emit, useSession } from '../lib/session';
import { Avatar } from '../components/Avatar';
import { ChatPanel, type ChatMsg } from '../components/ChatPanel';
import { VoicePanel } from '../components/VoicePanel';
import { ReportModal, type ReportTarget } from '../components/ReportModal';
import { ResultsView, type ResultData } from '../components/ResultsView';
import { GameView, type Transport } from '../game/GameView';
import { sfx } from '../game/audio';
import { lazy, Suspense } from 'react';
import type { StageInfo } from '../game3d/Game3DView';
// the 3D engine (three.js) is loaded only when a match or lobby needs it
const Game3DView = lazy(() => import('../game3d/Game3DView').then((m) => ({ default: m.Game3DView })));
const LobbyStage = lazy(() => import('../game3d/LobbyStage').then((m) => ({ default: m.LobbyStage })));
import { loadSettings, saveSettings } from '../game3d/settings';

interface RoomState {
  code: string;
  name: string;
  mode: string;
  hostId: string;
  settings: { difficulty: Difficulty; maxPerTeam: number; voice: boolean; publicChat: boolean };
  status: 'lobby' | 'intro' | 'countdown' | 'playing' | 'finished';
  countdown: number;
  serverNow: number;
  introStartedAt: number;
  introEndsAt: number;
  introSeed: number;
  countdownEndsAt: number;
  countdownStartedAt: number;
  skipped: string[];
  players: { id: string; userId: number | null; name: string; avatar: AvatarT; team: TeamId; isBot: boolean; ready: boolean; connected: boolean }[];
  result: ResultData | null;
  teamNames: Record<TeamId, string>;
  limits: { min: number; max: number };
}

const inMatchEarly = (s: string) => s === 'intro' || s === 'countdown';

/** Team Selection (lobby) + online gameplay + results for a room */
export default function Room() {
  const { code = '' } = useParams();
  const { socket, user, connected } = useSession();
  const nav = useNavigate();
  const [room, setRoom] = useState<RoomState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [report, setReport] = useState<ReportTarget | null | 'open'>(null);
  const [countdown, setCountdown] = useState(0);
  const snap = useRef<Snapshot | null>(null);
  const events = useRef<GameEvent[]>([]);
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [view, setView] = useState(() => loadSettings().view);
  const clockOffset = useRef(0);
  const roomRef = useRef<RoomState | null>(null);
  const [endHold, setEndHold] = useState(false);
  const [skipped, setSkipped] = useState(false);

  useEffect(() => {
    if (!socket || !connected) return;
    const onState = (s: RoomState) => {
      clockOffset.current = s.serverNow - Date.now();
      const prev = roomRef.current?.status;
      roomRef.current = s;
      if (s.status === 'finished' && prev === 'playing') {
        // let the victory / defeat sequence play before the results screen
        setEndHold(true);
        setTimeout(() => setEndHold(false), 5200);
      }
      if (s.status === 'intro' && prev !== 'intro') setSkipped(false);
      setRoom(s);
      if (s.status === 'countdown') setCountdown(Math.ceil(s.countdown / 1000));
      if (s.status === 'lobby') snap.current = null;
    };
    const onSnap = (s: Snapshot) => (snap.current = s);
    const onEvents = (e: GameEvent[]) => events.current.push(...e);
    const onKicked = () => nav('/menu');
    const onMsg = (m: ChatMsg) => setMsgs((x) => [...x.slice(-150), m]);
    socket.on('chat:msg', onMsg);
    socket.on('room:state', onState);
    socket.on('game:snap', onSnap);
    socket.on('game:events', onEvents);
    socket.on('room:kicked', onKicked);
    emit(socket, 'room:join', { code }).then((r) => {
      if (!r.ok) setErr(r.error);
      else {
        clockOffset.current = r.room.serverNow - Date.now();
        roomRef.current = r.room;
        setRoom(r.room);
      }
    });
    return () => {
      socket.off('room:state', onState);
      socket.off('game:snap', onSnap);
      socket.off('game:events', onEvents);
      socket.off('room:kicked', onKicked);
      socket.off('chat:msg', onMsg);
    };
  }, [socket, connected, code, nav]);

  // leave the room when navigating away
  useEffect(
    () => () => {
      socket?.emit('room:leave');
    },
    [socket],
  );

  useEffect(() => {
    if (room?.status !== 'countdown') return;
    const t = setInterval(() => {
      setCountdown((c) => {
        if (c > 1) sfx.play('tick');
        return Math.max(0, c - 1);
      });
    }, 1000);
    return () => clearInterval(t);
  }, [room?.status]);

  const myId = user ? `u${user.id}` : '';
  const me = room?.players.find((p) => p.id === myId);
  const isHost = room?.hostId === myId;

  const transport = useMemo<Transport>(
    () => ({
      setInput: (_pid, input) => socket?.volatile.emit('game:input', input),
      action: (_pid, a) => emit(socket, 'game:action', a),
    }),
    [socket],
  );

  const act = async (ev: string, data?: unknown) => {
    const r = await emit(socket, ev, data);
    setActionErr(r.ok ? null : r.error ?? null);
    return r;
  };

  if (err)
    return (
      <div className="page narrow">
        <div className="card">
          <h2>تعذّر الدخول للغرفة</h2>
          <p>{err}</p>
          <button className="btn" onClick={() => nav('/join')}>
            رجوع
          </button>
        </div>
      </div>
    );
  if (!room) return <div className="page center-page">…جارِ الدخول للغرفة {code}</div>;

  const others = room.players.filter((p) => !p.isBot && p.id !== myId).map((p) => p.name);
  const openReport = (name?: string, messageId?: number, reason?: string) => setReport(name ? { username: name, messageId, reason } : 'open');
  const reportModal = report && (
    <ReportModal
      target={report === 'open' ? null : report}
      players={others}
      roomCode={room.code}
      matchId={room.result?.matchId ?? null}
      onClose={() => setReport(null)}
    />
  );

  const voiceDock = (
    <div className={`voice-dock ${room.status === 'playing' || inMatchEarly(room.status) ? 'in-game' : ''}`}>
      <VoicePanel enabled={room.settings.voice} onReport={(n) => openReport(n, undefined, 'inappropriate_voice')} />
    </div>
  );
  const wrap = (content: React.ReactElement) => (
    <>
      {content}
      {voiceDock}
      {reportModal}
    </>
  );

  const getStage = (): StageInfo => {
    const r = roomRef.current!;
    const now = Date.now() + clockOffset.current;
    if (r.status === 'intro') return { stage: 'intro', time: (now - r.introStartedAt) / 1000, countdownLeft: 99 };
    if (r.status === 'countdown') return { stage: 'countdown', time: (now - r.countdownStartedAt) / 1000, countdownLeft: Math.max(0, (r.countdownEndsAt - now) / 1000) };
    if (r.status === 'finished' || snap.current?.phase === 'ended') return { stage: 'ended', time: 0, countdownLeft: 0 };
    return { stage: 'playing', time: 0, countdownLeft: 0 };
  };
  const switchView = (v: '2d' | '3d') => {
    saveSettings({ ...loadSettings(), view: v });
    setView(v);
  };
  const inMatch = room.status === 'intro' || room.status === 'countdown' || room.status === 'playing' || (room.status === 'finished' && endHold);
  const gameButtons = (
    <>
      <button className="icon-btn" title="إبلاغ عن لاعب" onClick={() => openReport()}>
        ⚑
      </button>
      <button
        className="icon-btn"
        title="مغادرة المباراة"
        onClick={() => {
          if (confirm('مغادرة المباراة؟ سيلعب الكمبيوتر بدلاً عنك.')) nav('/menu');
        }}
      >
        🚪
      </button>
    </>
  );

  // ---------------------------------------------------------- 3D match (intro → team intro → play → finale)
  if (inMatch && me && view === '3d') {
    return wrap(
      <div className="play-page">
        <Suspense fallback={<div className="center-page">…جارِ تحميل الحارة</div>}>
        <Game3DView
          difficulty={room.settings.difficulty}
          roster={room.players.map((p) => ({ id: p.id, name: p.name, team: p.team, avatar: p.avatar }))}
          myId={myId}
          viewTeam={me.team}
          introSeed={room.introSeed}
          getStage={getStage}
          getSnapshot={() => snap.current}
          drainEvents={() => events.current.splice(0)}
          transport={transport}
          inputHz={30}
          skipWaiting={skipped}
          onSkipIntro={() => {
            setSkipped(true);
            sfx.stopMusic();
            socket?.emit('room:skipIntro');
          }}
          onSwitchTo2D={() => switchView('2d')}
          topRight={gameButtons}
        >
          <div className="game-side">
            <ChatPanel msgs={msgs} compact allowRoom={room.settings.publicChat} onReport={(n, id) => openReport(n, id)} />
          </div>
        </Game3DView>
        </Suspense>
      </div>,
    );
  }

  // ---------------------------------------------------------- classic 2D (intro is skipped visually)
  if ((room.status === 'intro' || room.status === 'countdown') && me && view === '2d') {
    return wrap(
      <div className="page center-page">
        <div className="countdown-overlay">
          <div className="countdown-num">{room.status === 'countdown' ? countdown || 'يلا!' : '🎬'}</div>
          <div>{room.status === 'intro' ? 'اللاعبون يشاهدون مقدمة المباراة…' : 'استعدوا!'}</div>
          {room.status === 'intro' && !skipped && (
            <button
              className="btn"
              onClick={() => {
                setSkipped(true);
                socket?.emit('room:skipIntro');
              }}
            >
              تخطي المقدمة
            </button>
          )}
          <button className="btn ghost small" onClick={() => switchView('3d')}>
            العرض ثلاثي الأبعاد
          </button>
        </div>
      </div>,
    );
  }

  // ---------------------------------------------------------- in-game (classic 2D)
  if (room.status === 'playing' && me) {
    return wrap(
      <div className="play-page">
        <GameView
          getSnapshot={() => snap.current}
          drainEvents={() => events.current.splice(0)}
          controllers={[{ playerId: myId, scheme: 'solo' }]}
          transport={transport}
          smooth
          inputHz={30}
          viewTeam={me.team}
          topRight={
            <>
              <button className="icon-btn" title="العرض ثلاثي الأبعاد" onClick={() => switchView('3d')}>
                3D
              </button>
              {gameButtons}
            </>
          }
        >
          <div className="game-side">
            <ChatPanel msgs={msgs} compact allowRoom={room.settings.publicChat} onReport={(n, id) => openReport(n, id)} />
          </div>
        </GameView>
      </div>
    );
  }

  // ---------------------------------------------------------- results
  if (room.status === 'finished' && room.result) {
    return wrap(
      <div className="page">
        <ResultsView
          r={room.result}
          myTeam={me?.team}
          actions={
            <>
              {isHost && (
                <button className="btn big" onClick={() => act('room:rematch')}>
                  جولة ثانية 🔁
                </button>
              )}
              {!isHost && <span className="muted-note">بانتظار صاحب الغرفة لبدء جولة جديدة…</span>}
              <button className="btn ghost" onClick={() => openReport()}>
                ⚑ إبلاغ عن لاعب
              </button>
              <button className="btn ghost" onClick={() => nav('/menu')}>
                القائمة
              </button>
            </>
          }
        />
        <div className="room-chat-under">
          <ChatPanel msgs={msgs} allowRoom={room.settings.publicChat} onReport={(n, id) => openReport(n, id)} />
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------- lobby
  const link = `${location.origin}/room/${room.code}`;
  const count = (t: TeamId) => room.players.filter((p) => p.team === t).length;
  return wrap(
    <div className="page lobby">
      <div className="lobby-head card">
        <div>
          <h1>{room.name}</h1>
          <div className="muted-note">
            {room.mode === 'private' ? '🔒 غرفة خاصة' : room.mode === 'public' ? '🌐 غرفة عامة' : '🎲 مباراة عشوائية'} · الصعوبة: {DIFFICULTY[room.settings.difficulty].label}
          </div>
        </div>
        <div className="room-code">
          <span>رمز الغرفة</span>
          <code dir="ltr">{room.code}</code>
          <button
            className="btn small ghost"
            onClick={() => {
              navigator.clipboard?.writeText(link);
            }}
          >
            نسخ رابط الدعوة
          </button>
        </div>
      </div>

      {view === '3d' && (
        <div className="lobby-stage-wrap">
          <Suspense fallback={<div className="lobby-stage" />}>
            <LobbyStage players={room.players} meId={myId} />
          </Suspense>
          <div className="stage-legend">
            <span style={{ color: TEAM_COLORS.A.light }}>{room.teamNames.A}</span>
            <span style={{ color: TEAM_COLORS.B.light }}>{room.teamNames.B}</span>
          </div>
        </div>
      )}

      <div className="teams">
        {(['A', 'B'] as TeamId[]).map((t) => (
          <div key={t} className={`team-col team-${t}`} style={{ borderColor: TEAM_COLORS[t].shirt }}>
            <div className="team-title" style={{ background: TEAM_COLORS[t].shirt }}>
              {room.teamNames[t]}
              <span className="team-count">
                {count(t)} / {room.settings.maxPerTeam} لاعبين
              </span>
            </div>
            {room.players
              .filter((p) => p.team === t)
              .map((p) => (
                <div key={p.id} className={`player-card ${p.id === myId ? 'me' : ''}`}>
                  <Avatar avatar={p.avatar} team={t} size={44} />
                  <div className="pc-name">
                    <b>
                      {p.name} {room.hostId === p.id && <span title="صاحب الغرفة">👑</span>}
                    </b>
                    <small>
                      {p.isBot ? 'لاعب آلي' : !p.connected ? 'غير متصل' : p.ready || room.hostId === p.id ? '✓ جاهز' : 'غير جاهز'}
                    </small>
                  </div>
                  {isHost && p.id !== myId && room.status === 'lobby' && (
                    <button className="icon-btn small" title="إزالة" onClick={() => act('room:remove', { playerId: p.id })}>
                      ✕
                    </button>
                  )}
                  {!p.isBot && p.id !== myId && (
                    <button className="icon-btn small" title="إبلاغ" onClick={() => openReport(p.name)}>
                      ⚑
                    </button>
                  )}
                </div>
              ))}
            {count(t) < room.limits.min && <div className="slot-hint">يحتاج {room.limits.min - count(t)} لاعب على الأقل</div>}
            <div className="team-actions">
              {me && me.team !== t && (
                <button className="btn small" disabled={count(t) >= room.settings.maxPerTeam} onClick={() => act('room:team', { team: t })}>
                  انضم لهذا الفريق
                </button>
              )}
              {isHost && (
                <button className="btn small ghost" disabled={count(t) >= room.settings.maxPerTeam} onClick={() => act('room:addBot', { team: t })}>
                  + لاعب آلي 🤖
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="lobby-bottom">
        <div className="card lobby-controls">
          {isHost ? (
            <>
              <h3>إعدادات الغرفة</h3>
              <div className="row gap wrap">
                {(Object.keys(DIFFICULTY) as Difficulty[]).map((d) => (
                  <button key={d} className={`chip ${room.settings.difficulty === d ? 'sel' : ''}`} onClick={() => act('room:settings', { difficulty: d })}>
                    {DIFFICULTY[d].label}
                  </button>
                ))}
              </div>
              <div className="row gap wrap">
                {[2, 3, 4].map((n) => (
                  <button key={n} className={`chip ${room.settings.maxPerTeam === n ? 'sel' : ''}`} onClick={() => act('room:settings', { maxPerTeam: n })}>
                    {n}×{n}
                  </button>
                ))}
                <label className="check">
                  <input type="checkbox" checked={room.settings.voice} onChange={(e) => act('room:settings', { voice: e.target.checked })} /> صوت
                </label>
                <label className="check">
                  <input type="checkbox" checked={room.settings.publicChat} onChange={(e) => act('room:settings', { publicChat: e.target.checked })} /> دردشة عامة
                </label>
              </div>
              <button className="btn big" onClick={() => act('room:start')}>
                ابدأ المباراة ▶
              </button>
            </>
          ) : (
            <>
              <p>بانتظار صاحب الغرفة لبدء المباراة.</p>
              <button className={`btn big ${me?.ready ? 'ghost' : ''}`} onClick={() => act('room:ready', { ready: !me?.ready })}>
                {me?.ready ? 'إلغاء الجاهزية' : 'أنا جاهز ✓'}
              </button>
            </>
          )}
          {actionErr && <div className="form-error">{actionErr}</div>}
          <div className="row gap">
            <button className="btn ghost small" onClick={() => nav('/instructions')}>
              طريقة اللعب
            </button>
            <button className="btn ghost small" onClick={() => nav('/menu')}>
              مغادرة الغرفة
            </button>
          </div>
        </div>
        <ChatPanel msgs={msgs} allowRoom={room.settings.publicChat} onReport={(n, id) => openReport(n, id)} />
      </div>
    </div>
  );
}
