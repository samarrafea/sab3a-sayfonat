import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { DIFFICULTY, type Avatar as AvatarT, type Difficulty } from '@shared/index';
import { api, useSession, type User } from '../lib/session';
import { Avatar } from '../components/Avatar';
import { AvatarEditor } from '../components/AvatarEditor';

/** Player Profile */
export default function Profile() {
  const { username } = useParams();
  const { user, refresh, logout } = useSession();
  const nav = useNavigate();
  const name = username ?? user?.username;
  const isMe = !!user && name === user.username;
  const [data, setData] = useState<{ user: User; history: any[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [avatar, setAvatar] = useState<AvatarT | null>(null);
  const [saved, setSaved] = useState(false);
  const [up, setUp] = useState({ username: '', password: '' });
  const [upMsg, setUpMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!name) return;
    api(`/profile/${encodeURIComponent(name)}`)
      .then((d) => {
        setData(d);
        setAvatar(d.user.avatar);
      })
      .catch((e) => setErr(e.message));
  }, [name]);

  if (err) return <div className="page narrow"><div className="card">{err}</div></div>;
  if (!data || !avatar) return <div className="page center-page">…</div>;
  const st = data.user.stats;
  const ratio = st.matches ? Math.round((st.wins / st.matches) * 100) : 0;

  return (
    <div className="page">
      <div className="profile-head card">
        <Avatar avatar={avatar} size={96} />
        <div>
          <h1>
            {data.user.username} {data.user.isGuest && <small className="chip small">ضيف</small>} {data.user.role === 'admin' && <small className="chip small">مشرف</small>}
          </h1>
          <div className="muted-note">عضو منذ {new Date(data.user.createdAt).toLocaleDateString('ar-IQ')}</div>
        </div>
      </div>
      <div className="stat-grid">
        <div className="stat"><b>{st.matches}</b><span>مباريات</span></div>
        <div className="stat"><b>{st.wins}</b><span>فوز</span></div>
        <div className="stat"><b>{st.losses}</b><span>خسارة</span></div>
        <div className="stat"><b>{ratio}%</b><span>نسبة الفوز</span></div>
        <div className="stat"><b>{st.hits}</b><span>ضربات</span></div>
        <div className="stat"><b>{st.capsPlaced}</b><span>سيفونات</span></div>
        <div className="stat"><b>{st.catches}</b><span>تلقيف</span></div>
      </div>

      {isMe && (
        <div className="card">
          <h2>شخصيتك</h2>
          <AvatarEditor value={avatar} onChange={(a) => { setAvatar(a); setSaved(false); }} />
          <button
            className="btn"
            onClick={async () => {
              await api('/me', { method: 'PUT', body: { avatar } });
              await refresh();
              setSaved(true);
            }}
          >
            حفظ الشخصية
          </button>
          {saved && <span className="ok-note"> ✓ تم الحفظ</span>}
        </div>
      )}

      {isMe && user?.isGuest && (
        <div className="card">
          <h2>احفظ تقدمك بحساب دائم</h2>
          <p className="muted-note">حساب الضيف مرتبط بهذا المتصفح. حوّله لحساب باسم وكلمة مرور حتى تحتفظ بإحصائياتك.</p>
          <form
            className="form row gap wrap"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api('/me/upgrade', { body: up });
                await refresh();
                setUpMsg('✓ تم تحويل الحساب');
                nav(`/profile`);
              } catch (er: any) {
                setUpMsg(er.message);
              }
            }}
          >
            <input placeholder="اسم المستخدم" value={up.username} onChange={(e) => setUp({ ...up, username: e.target.value })} />
            <input placeholder="كلمة المرور" type="password" value={up.password} onChange={(e) => setUp({ ...up, password: e.target.value })} />
            <button className="btn">حفظ</button>
          </form>
          {upMsg && <div className="muted-note">{upMsg}</div>}
        </div>
      )}

      <div className="card">
        <h2>سجل المباريات</h2>
        {data.history.length === 0 ? (
          <p className="muted-note">لا توجد مباريات أونلاين بعد.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>التاريخ</th>
                <th>الصعوبة</th>
                <th>الدور</th>
                <th>النتيجة</th>
                <th>ضربات</th>
                <th>سيفونات</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {data.history.map((h) => (
                <tr key={h.id}>
                  <td>{new Date(h.started_at).toLocaleString('ar-IQ')}</td>
                  <td>{DIFFICULTY[h.difficulty as Difficulty]?.label}</td>
                  <td>{h.rebuild_team ? (h.rebuild_team === h.team ? 'بنّاء' : 'مدافع') : '-'}</td>
                  <td className={h.result === 'win' ? 'win' : 'loss'}>{h.result === 'win' ? 'فوز' : 'خسارة'}</td>
                  <td>{h.hits}</td>
                  <td>{h.caps_placed}</td>
                  <td>
                    <Link to={`/results/${h.id}`}>التفاصيل</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {isMe && user?.role !== 'admin' && (
        <div className="card danger-zone">
          <h2>الخصوصية</h2>
          <p className="muted-note">لا نجمع بريداً أو رقم هاتف. تُحذف رسائل الدردشة تلقائياً بعد 30 يوماً. يمكنك حذف حسابك وكل رسائلك نهائياً.</p>
          <button
            className="btn danger small"
            onClick={async () => {
              if (!confirm('هل أنت متأكد؟ سيتم حذف حسابك نهائياً.')) return;
              await api('/me', { method: 'DELETE' });
              logout();
              nav('/');
            }}
          >
            حذف حسابي
          </button>
        </div>
      )}
    </div>
  );
}
