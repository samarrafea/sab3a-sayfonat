import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { DEFAULT_TEAM_NAMES, DIFFICULTY, type Difficulty, type TeamId } from '@shared/index';
import { api, useSession } from '../lib/session';
import { ResultsView, type ResultData } from '../components/ResultsView';

/** Match Results Screen for a stored (online) match */
export default function Results() {
  const { id } = useParams();
  const { user } = useSession();
  const [data, setData] = useState<{ r: ResultData; difficulty: Difficulty; date: number; myTeam: TeamId | null } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api(`/matches/${id}`)
      .then(({ match, players }) => {
        const names = match.team_names ? JSON.parse(match.team_names) : DEFAULT_TEAM_NAMES;
        setData({
          difficulty: match.difficulty,
          date: match.started_at,
          myTeam: players.find((p: any) => p.user_id === user?.id)?.team ?? null,
          r: {
            winner: match.winner_team,
            reason: match.end_reason,
            rebuildTeam: match.rebuild_team,
            teamNames: names,
            duration: match.ended_at ? (match.ended_at - match.started_at) / 1000 : undefined,
            matchId: match.id,
            players: players.map((p: any, i: number) => ({
              id: String(i),
              name: p.name,
              team: p.team,
              isBot: !!p.is_bot,
              hits: p.hits,
              caps: p.caps_placed,
              catches: p.catches,
              eliminated: !!p.eliminated,
            })),
          },
        });
      })
      .catch((e) => setErr(e.message));
  }, [id, user?.id]);

  if (err) return <div className="page narrow"><div className="card">{err}</div></div>;
  if (!data) return <div className="page center-page">…</div>;
  return (
    <div className="page">
      <div className="muted-note center">
        مباراة #{id} · {DIFFICULTY[data.difficulty]?.label} · {new Date(data.date).toLocaleString('ar-IQ')}
      </div>
      <ResultsView
        r={data.r}
        myTeam={data.myTeam}
        actions={
          <>
            <Link to="/profile" className="btn ghost">
              ملفي
            </Link>
            <Link to="/menu" className="btn">
              القائمة
            </Link>
          </>
        }
      />
    </div>
  );
}
