import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DIFFICULTY, type Difficulty } from '@shared/index';
import { api } from '../lib/session';

/** Join Game Room */
export default function JoinRoom() {
  const nav = useNavigate();
  const [code, setCode] = useState('');
  const [rooms, setRooms] = useState<{ code: string; name: string; difficulty: Difficulty; players: number; max: number; teamA: number; teamB: number }[]>([]);

  useEffect(() => {
    const load = () => api('/rooms/public').then((r) => setRooms(r.rooms)).catch(() => {});
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="page narrow">
      <div className="card">
        <h1>🔑 الانضمام لغرفة</h1>
        <form
          className="row gap"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim().length >= 4) nav(`/room/${code.trim().toUpperCase()}`);
          }}
        >
          <input className="code-input" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="رمز الغرفة" maxLength={5} dir="ltr" />
          <button className="btn">دخول</button>
        </form>
      </div>
      <div className="card">
        <h2>🌐 الغرف العامة</h2>
        {rooms.length === 0 && <p className="muted-note">لا توجد غرف عامة مفتوحة الآن. جرّب "لعب عشوائي" أو أنشئ غرفة عامة.</p>}
        <div className="room-list">
          {rooms.map((r) => (
            <button key={r.code} className="room-row" onClick={() => nav(`/room/${r.code}`)}>
              <b>{r.name}</b>
              <span>{DIFFICULTY[r.difficulty].label}</span>
              <span>
                {r.teamA} ضد {r.teamB}
              </span>
              <span>
                {r.players}/{r.max}
              </span>
              <code>{r.code}</code>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
