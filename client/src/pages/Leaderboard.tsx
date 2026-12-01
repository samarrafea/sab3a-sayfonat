import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/session';
import { Avatar } from '../components/Avatar';

/** Leaderboard */
export default function Leaderboard() {
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => {
    api('/leaderboard').then((r) => setRows(r.leaderboard)).catch(() => setRows([]));
  }, []);
  return (
    <div className="page narrow">
      <div className="card">
        <h1>🏆 أبطال الحارة</h1>
        <p className="muted-note">النقاط = الفوز × ٣ + الضربات + السيفونات + التلقيف</p>
        {!rows ? (
          <p>…</p>
        ) : rows.length === 0 ? (
          <p>لا يوجد لاعبون بعد — كن الأول!</p>
        ) : (
          <table className="table leaderboard">
            <thead>
              <tr>
                <th>#</th>
                <th>اللاعب</th>
                <th>نقاط</th>
                <th>فوز</th>
                <th>مباريات</th>
                <th>ضربات</th>
                <th>سيفونات</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id} className={i < 3 ? `top${i + 1}` : ''}>
                  <td>{i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1}</td>
                  <td className="pcell">
                    <Avatar avatar={r.avatar} size={28} />
                    <Link to={`/profile/${encodeURIComponent(r.username)}`}>{r.username}</Link>
                    {r.isGuest && <small className="muted-note"> (ضيف)</small>}
                  </td>
                  <td>
                    <b>{r.points}</b>
                  </td>
                  <td>{r.wins}</td>
                  <td>{r.matches}</td>
                  <td>{r.hits}</td>
                  <td>{r.caps_placed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
