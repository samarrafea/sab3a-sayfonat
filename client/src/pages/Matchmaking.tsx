import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Difficulty } from '@shared/index';
import { emit, useSession } from '../lib/session';
import { DifficultyPicker } from '../components/DifficultyPicker';

/** Matchmaking Screen */
export default function Matchmaking() {
  const { socket, connected } = useSession();
  const nav = useNavigate();
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [searching, setSearching] = useState(false);
  const [status, setStatus] = useState<{ waiting: number; waitedMs: number; botFillIn: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!socket) return;
    const onStatus = (s: any) => setStatus(s);
    const onFound = ({ code }: { code: string }) => nav(`/room/${code}`);
    socket.on('mm:status', onStatus);
    socket.on('mm:found', onFound);
    return () => {
      socket.off('mm:status', onStatus);
      socket.off('mm:found', onFound);
    };
  }, [socket, nav]);

  useEffect(
    () => () => {
      socket?.emit('mm:leave');
    },
    [socket],
  );

  const start = async () => {
    const r = await emit(socket, 'mm:join', { difficulty });
    if (!r.ok) return setErr(r.error);
    setSearching(true);
  };
  const cancel = async () => {
    await emit(socket, 'mm:leave');
    setSearching(false);
    setStatus(null);
  };

  return (
    <div className="page narrow">
      <div className="card">
        <h1>🎲 لعب عشوائي</h1>
        {!searching ? (
          <>
            <p>نجمعك مع لاعبين متاحين ونقسمكم على فريقين بالتساوي (من ٢ إلى ٤ لكل فريق).</p>
            <DifficultyPicker value={difficulty} onChange={setDifficulty} />
            {err && <div className="form-error">{err}</div>}
            <button className="btn big" disabled={!connected} onClick={start}>
              ابحث عن مباراة
            </button>
          </>
        ) : (
          <div className="searching">
            <div className="spinner-cap" />
            <h2>نبحث عن لاعبين في الحارة…</h2>
            {status && (
              <>
                <p>
                  في قائمة الانتظار: <b>{status.waiting}</b> لاعب · انتظرت {Math.floor(status.waitedMs / 1000)} ث
                </p>
                <p className="muted-note">
                  {status.botFillIn > 0
                    ? `إذا لم يكتمل العدد خلال ${Math.ceil(status.botFillIn / 1000)} ث سنكمل الفرق بلاعبين آليين 🤖`
                    : 'نكمل الفرق بلاعبين آليين…'}
                </p>
              </>
            )}
            <button className="btn ghost" onClick={cancel}>
              إلغاء
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
