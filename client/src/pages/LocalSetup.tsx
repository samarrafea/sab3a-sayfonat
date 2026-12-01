import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { DEFAULT_TEAM_NAMES, TEAM_COLORS, type Difficulty, type TeamId } from '@shared/index';
import { DifficultyPicker } from '../components/DifficultyPicker';
import { useSession } from '../lib/session';

export interface LocalConfig {
  difficulty: Difficulty;
  size: Record<TeamId, number>;
  humans: 1 | 2;
  names: [string, string];
  teamNames: Record<TeamId, string>;
}

/** Local multiplayer setup (same device) */
export default function LocalSetup() {
  const [params] = useSearchParams();
  const { user } = useSession();
  const nav = useNavigate();
  const [cfg, setCfg] = useState<LocalConfig>({
    difficulty: (params.get('difficulty') as Difficulty) || 'medium',
    size: { A: 3, B: 3 },
    humans: 1,
    names: [user?.username ?? 'اللاعب ١', 'اللاعب ٢'],
    teamNames: { ...DEFAULT_TEAM_NAMES },
  });

  return (
    <div className="page narrow">
      <div className="card">
        <h1>👥 لعب محلي</h1>
        <p className="muted-note">العب على نفس الجهاز: لاعب واحد مع/ضد الكمبيوتر، أو لاعبَين على نفس الكيبورد (فريق ضد فريق). باقي اللاعبين يتحكم بهم الكمبيوتر، ويمكنك التبديل بين لاعبي فريقك.</p>
        <h3>عدد اللاعبين البشر على هذا الجهاز</h3>
        <div className="row gap">
          <button className={`chip ${cfg.humans === 1 ? 'sel' : ''}`} onClick={() => setCfg({ ...cfg, humans: 1 })}>
            لاعب واحد (كيبورد + ماوس / لمس)
          </button>
          <button className={`chip ${cfg.humans === 2 ? 'sel' : ''}`} onClick={() => setCfg({ ...cfg, humans: 2 })}>
            لاعبان (WASD ضد الأسهم)
          </button>
        </div>
        <div className="row gap wrap">
          <label>
            اسم اللاعب ١ ({cfg.teamNames.A})
            <input value={cfg.names[0]} maxLength={14} onChange={(e) => setCfg({ ...cfg, names: [e.target.value, cfg.names[1]] })} />
          </label>
          {cfg.humans === 2 && (
            <label>
              اسم اللاعب ٢ ({cfg.teamNames.B})
              <input value={cfg.names[1]} maxLength={14} onChange={(e) => setCfg({ ...cfg, names: [cfg.names[0], e.target.value] })} />
            </label>
          )}
        </div>
        <h3>حجم الفرق (٢–٤)</h3>
        <div className="row gap wrap">
          {(['A', 'B'] as TeamId[]).map((t) => (
            <div key={t} className="team-size" style={{ borderColor: TEAM_COLORS[t].shirt }}>
              <input
                className="team-name-input"
                value={cfg.teamNames[t]}
                maxLength={18}
                onChange={(e) => setCfg({ ...cfg, teamNames: { ...cfg.teamNames, [t]: e.target.value } })}
              />
              <div className="row gap">
                {[2, 3, 4].map((n) => (
                  <button key={n} className={`chip ${cfg.size[t] === n ? 'sel' : ''}`} onClick={() => setCfg({ ...cfg, size: { ...cfg.size, [t]: n } })}>
                    {n}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="muted-note">المجموع: {cfg.size.A + cfg.size.B} لاعبين</div>
        <h3>الصعوبة</h3>
        <DifficultyPicker value={cfg.difficulty} onChange={(d) => setCfg({ ...cfg, difficulty: d })} />
        <button className="btn big" onClick={() => nav('/local/play', { state: cfg })}>
          ابدأ اللعب ▶
        </button>
      </div>
    </div>
  );
}
