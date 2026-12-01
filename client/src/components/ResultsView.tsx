import type { ReactNode } from 'react';
import { TEAM_COLORS, type Avatar as AvatarT, type TeamId } from '@shared/index';
import { Avatar } from './Avatar';

export interface ResultData {
  winner: TeamId;
  reason: string;
  rebuildTeam: TeamId | null;
  teamNames: Record<TeamId, string>;
  duration?: number;
  matchId?: number | null;
  players: { id: string; name: string; team: TeamId; isBot: boolean; avatar?: AvatarT; hits: number; caps: number; catches: number; eliminated: boolean }[];
}

const REASONS: Record<string, string> = {
  rebuilt: 'رجّعوا السيفونات السبعة لمربعاتها!',
  eliminated: 'ضربوا كل البنّائين ودخلوهم السجن!',
  time: 'خلص الوقت قبل ما تكتمل السيفونات.',
  forfeit: 'انسحاب الفريق الآخر.',
};

/** Match Results Screen */
export function ResultsView({ r, myTeam, actions }: { r: ResultData; myTeam?: TeamId | null; actions?: ReactNode }) {
  const won = myTeam ? myTeam === r.winner : null;
  const mvp = [...r.players].sort((a, b) => b.hits * 2 + b.caps * 2 + b.catches - (a.hits * 2 + a.caps * 2 + a.catches))[0];
  return (
    <div className="results">
      <div className="results-banner" style={{ borderColor: TEAM_COLORS[r.winner].shirt }}>
        <div className="results-emoji">{won === null ? '🏆' : won ? '🎉' : '😔'}</div>
        <h1>{won === null ? `فاز ${r.teamNames[r.winner]}` : won ? 'فزتوا!' : 'خسرتوا… المرة الجاية!'}</h1>
        <p>
          <b style={{ color: TEAM_COLORS[r.winner].light }}>{r.teamNames[r.winner]}</b> — {REASONS[r.reason] ?? r.reason}
        </p>
        {r.duration ? <small>مدة المباراة: {Math.round(r.duration)} ثانية</small> : null}
      </div>
      <div className="results-teams">
        {(['A', 'B'] as TeamId[]).map((t) => (
          <div key={t} className={`results-team ${t === r.winner ? 'win' : ''}`}>
            <h3 style={{ color: TEAM_COLORS[t].light }}>
              {r.teamNames[t]} {r.rebuildTeam === t ? '(البنّاؤون)' : r.rebuildTeam ? '(المدافعون)' : ''} {t === r.winner ? '🏆' : ''}
            </h3>
            <table>
              <thead>
                <tr>
                  <th>اللاعب</th>
                  <th>ضربات</th>
                  <th>سيفونات</th>
                  <th>تلقيف</th>
                  <th>الحالة</th>
                </tr>
              </thead>
              <tbody>
                {r.players
                  .filter((p) => p.team === t)
                  .map((p) => (
                    <tr key={p.id}>
                      <td className="pcell">
                        {p.avatar && <Avatar avatar={p.avatar} team={p.team} size={28} />}
                        {p.name} {mvp?.id === p.id && <span title="أفضل لاعب">⭐</span>}
                      </td>
                      <td>{p.hits}</td>
                      <td>{p.caps}</td>
                      <td>{p.catches}</td>
                      <td>{p.eliminated ? 'مُقصى' : 'سليم'}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
      {actions && <div className="row gap center wrap">{actions}</div>}
    </div>
  );
}
