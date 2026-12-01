import { useMemo, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Game, type PlayerInit, type TeamId } from '@shared/index';
import { GameView, type ControllerSpec, type Transport } from '../game/GameView';
import { ResultsView, type ResultData } from '../components/ResultsView';
import { useSession } from '../lib/session';
import type { LocalConfig } from './LocalSetup';

const NAMES: Record<TeamId, string[]> = { A: ['حمودي', 'زهراء', 'كرار', 'نبأ'], B: ['سجاد', 'مريم', 'حيدر', 'رسل'] };

function buildGame(cfg: LocalConfig, userAvatar?: PlayerInit['avatar']) {
  const players: PlayerInit[] = [];
  (['A', 'B'] as TeamId[]).forEach((t, ti) => {
    for (let i = 0; i < cfg.size[t]; i++) {
      const human = i === 0 && (t === 'A' || cfg.humans === 2);
      players.push({
        id: `${t}${i}`,
        name: human ? cfg.names[ti] || `اللاعب ${ti + 1}` : NAMES[t][i],
        team: t,
        avatar: human && t === 'A' && userAvatar ? userAvatar : { skin: (i + ti * 2) % 5, hair: (i * 3) % 5, style: (i + ti) % 4, accent: (i + 2 * ti) % 6 },
        isBot: !human,
      });
    }
  });
  return new Game({ difficulty: cfg.difficulty, teamNames: cfg.teamNames, firstTeam: Math.random() < 0.5 ? 'A' : 'B' }, players, Math.floor(Math.random() * 1e9));
}

/** Local multiplayer gameplay — the full engine runs in the browser. */
export default function LocalPlay() {
  const loc = useLocation();
  const nav = useNavigate();
  const { user } = useSession();
  const cfg = loc.state as LocalConfig | null;
  const [round, setRound] = useState(0);
  const game = useMemo(() => (cfg ? buildGame(cfg, user?.avatar) : null), [cfg, round]);
  const initialCtl = (): ControllerSpec[] =>
    cfg?.humans === 2
      ? [
          { playerId: 'A0', scheme: 'p1', label: cfg.names[0] || 'P1' },
          { playerId: 'B0', scheme: 'p2', label: cfg.names[1] || 'P2' },
        ]
      : [{ playerId: 'A0', scheme: 'solo' }];
  const [controllers, setControllers] = useState<ControllerSpec[]>(initialCtl);
  const ctlRef = useRef(controllers);
  ctlRef.current = controllers;
  const [result, setResult] = useState<ResultData | null>(null);
  const events = useRef<ReturnType<Game['drainEvents']>>([]);
  const endScheduled = useRef(-1);

  const transport = useMemo<Transport>(
    () => ({
      setInput: (pid, inp) => game?.setInput(pid, inp),
      action: (pid, a) => game!.action(pid, a),
    }),
    [game],
  );

  if (!cfg || !game) return <Navigate to="/local" replace />;

  const switchTo = (i: number, auto = false) => {
    const ctl = ctlRef.current[i];
    const cur = game.player(ctl.playerId)!;
    const taken = new Set(ctlRef.current.map((c) => c.playerId));
    const mates = game.teamPlayers(cur.team).filter((p) => p.status === 'active' && !taken.has(p.id));
    if (!mates.length) return;
    // pick the next teammate in order (or the nearest one when auto-switching after elimination)
    const next = auto ? mates.sort((a, b) => Math.hypot(a.x - cur.x, a.y - cur.y) - Math.hypot(b.x - cur.x, b.y - cur.y))[0] : mates.find((m) => m.id > cur.id) ?? mates[0];
    // during the throwing phase only the current thrower may act, so switching is pointless
    if (game.phase === 'throwing' && !auto) return;
    game.setBot(cur.id, cur.status === 'active');
    game.setBot(next.id, false);
    game.setInput(cur.id, { mx: 0, my: 0 });
    const n = [...ctlRef.current];
    n[i] = { ...ctl, playerId: next.id };
    ctlRef.current = n;
    setControllers(n);
  };

  const tick = (dt: number) => {
    if (game.phase === 'ended') return;
    // a human whose turn it is to throw must be controlling the thrower
    if (game.phase === 'throwing' && game.turn) {
      const thrower = game.player(game.turn.playerId)!;
      const i = ctlRef.current.findIndex((c) => game.player(c.playerId)?.team === thrower.team);
      if (i >= 0 && ctlRef.current[i].playerId !== thrower.id) {
        game.setBot(ctlRef.current[i].playerId, true);
        game.setBot(thrower.id, false);
        const n = [...ctlRef.current];
        n[i] = { ...n[i], playerId: thrower.id };
        ctlRef.current = n;
        setControllers(n);
      }
    }
    game.step(dt);
    events.current.push(...game.drainEvents());
    ctlRef.current.forEach((c, i) => {
      if (game.player(c.playerId)?.status === 'eliminated') switchTo(i, true);
    });
    if ((game.phase as string) === 'ended' && endScheduled.current !== round) {
      endScheduled.current = round;
      setTimeout(
        () =>
          setResult({
            winner: game.winner!,
            reason: game.endReason!,
            rebuildTeam: game.rebuildTeam,
            teamNames: game.cfg.teamNames,
            duration: game.time,
            players: game.players.map((p) => ({ id: p.id, name: p.name, team: p.team, isBot: p.isBot, avatar: p.avatar, hits: p.stats.hits, caps: p.stats.caps, catches: p.stats.catches, eliminated: p.status === 'eliminated' })),
          }),
        1800,
      );
    }
  };

  return (
    <div className="play-page">
      <GameView
        key={round}
        getSnapshot={() => game.snapshot(cfg.humans === 2 ? 'neutral' : 'A')}
        drainEvents={() => events.current.splice(0)}
        controllers={controllers}
        transport={transport}
        tick={tick}
        onSwitch={(i) => switchTo(i)}
        viewTeam={cfg.humans === 2 ? 'neutral' : 'A'}
        topRight={
          <button className="icon-btn" title="القائمة" onClick={() => nav('/menu')}>
            🏠
          </button>
        }
      />
      {result && (
        <div className="overlay">
          <ResultsView
            r={result}
            myTeam={cfg.humans === 2 ? null : 'A'}
            actions={
              <>
                <button
                  className="btn big"
                  onClick={() => {
                    setResult(null);
                    const c = initialCtl();
                    ctlRef.current = c;
                    setControllers(c);
                    setRound((r) => r + 1);
                  }}
                >
                  العب مرة ثانية 🔁
                </button>
                <button className="btn ghost" onClick={() => nav('/local')}>
                  تغيير الإعدادات
                </button>
                <button className="btn ghost" onClick={() => nav('/menu')}>
                  القائمة
                </button>
              </>
            }
          />
        </div>
      )}
    </div>
  );
}
