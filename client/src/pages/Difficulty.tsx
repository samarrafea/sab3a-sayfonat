import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { Difficulty } from '@shared/index';
import { DifficultyPicker } from '../components/DifficultyPicker';

/** Difficulty Selection Screen */
export default function DifficultyPage() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [d, setD] = useState<Difficulty>('medium');
  const next = params.get('next') === 'create' ? '/create' : params.get('next') === 'matchmaking' ? '/matchmaking' : '/local';
  return (
    <div className="page narrow">
      <div className="card">
        <h1>اختر الصعوبة</h1>
        <p className="muted-note">الصعوبة تحدد بُعد خط الرمي عن السيفونات المرصوصة، ودقة الرمي، وسرعة اللاعبين الآليين.</p>
        <DifficultyPicker value={d} onChange={setD} />
        <button className="btn big" onClick={() => nav(`${next}?difficulty=${d}`)}>
          متابعة ←
        </button>
      </div>
    </div>
  );
}
