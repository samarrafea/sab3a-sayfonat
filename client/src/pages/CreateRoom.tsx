import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { Difficulty } from '@shared/index';
import { emit, useSession } from '../lib/session';
import { DifficultyPicker } from '../components/DifficultyPicker';

/** Create Game Room */
export default function CreateRoom() {
  const { socket, user, connected } = useSession();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [name, setName] = useState(`حارة ${user?.username ?? ''}`);
  const [isPublic, setPublic] = useState(false);
  const [difficulty, setDifficulty] = useState<Difficulty>((params.get('difficulty') as Difficulty) || 'medium');
  const [maxPerTeam, setMax] = useState(4);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const create = async () => {
    setBusy(true);
    const r = await emit(socket, 'room:create', { name, isPublic, difficulty, maxPerTeam });
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    nav(`/room/${r.code}`);
  };

  return (
    <div className="page narrow">
      <div className="card">
        <h1>🏠 إنشاء غرفة</h1>
        <label>
          اسم الغرفة
          <input value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="row gap wrap">
          <button className={`chip ${!isPublic ? 'sel' : ''}`} onClick={() => setPublic(false)}>
            🔒 خاصة (برمز دعوة)
          </button>
          <button className={`chip ${isPublic ? 'sel' : ''}`} onClick={() => setPublic(true)}>
            🌐 عامة (تظهر للجميع)
          </button>
        </div>
        <h3>الصعوبة</h3>
        <DifficultyPicker value={difficulty} onChange={setDifficulty} />
        <h3>عدد اللاعبين لكل فريق (الحد الأقصى)</h3>
        <div className="row gap">
          {[2, 3, 4].map((n) => (
            <button key={n} className={`chip ${maxPerTeam === n ? 'sel' : ''}`} onClick={() => setMax(n)}>
              {n} × {n}
            </button>
          ))}
        </div>
        <p className="muted-note">كل فريق يحتاج لاعبَين على الأقل. يمكنك إكمال الفرق بلاعبين آليين من داخل الغرفة.</p>
        {err && <div className="form-error">{err}</div>}
        <button className="btn big" disabled={busy || !connected} onClick={create}>
          {connected ? 'إنشاء الغرفة' : '…جارِ الاتصال'}
        </button>
      </div>
    </div>
  );
}
