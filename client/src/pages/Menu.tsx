import { Link } from 'react-router-dom';
import { useSession } from '../lib/session';
import { Avatar } from '../components/Avatar';

/** Main Menu */
export default function Menu() {
  const { user, loading } = useSession();
  if (loading) return <div className="page center-page">…</div>;
  const tiles = [
    { to: '/local', icon: '👥', title: 'لعب محلي', sub: 'على نفس الجهاز — لاعب أو لاعبين ضد الكمبيوتر', auth: false },
    { to: '/matchmaking', icon: '🎲', title: 'لعب عشوائي', sub: 'نلقيلك لاعبين ونقسمكم فرق', auth: true },
    { to: '/create', icon: '🏠', title: 'إنشاء غرفة', sub: 'غرفة خاصة لأصدقائك برمز دعوة', auth: true },
    { to: '/join', icon: '🔑', title: 'الانضمام لغرفة', sub: 'برمز الغرفة أو من الغرف العامة', auth: true },
    { to: '/instructions', icon: '📜', title: 'طريقة اللعب', sub: 'القواعد والأزرار', auth: false },
    { to: '/leaderboard', icon: '🏆', title: 'المتصدرون', sub: 'أبطال الحارة', auth: false },
    { to: '/profile', icon: '🧒', title: 'ملفي', sub: 'الشخصية والإحصائيات وسجل المباريات', auth: true },
  ];
  if (user?.role === 'admin') tiles.push({ to: '/admin', icon: '🛡️', title: 'لوحة الإشراف', sub: 'البلاغات والعقوبات', auth: true });
  return (
    <div className="page">
      <div className="menu-head">
        {user ? (
          <>
            <Avatar avatar={user.avatar} size={64} />
            <div>
              <h1>هلا {user.username}!</h1>
              <div className="muted-note">
                {user.stats.wins} فوز · {user.stats.losses} خسارة · {user.stats.capsPlaced} سيفونة رجّعتها
              </div>
            </div>
          </>
        ) : (
          <div>
            <h1>القائمة الرئيسية</h1>
            <div className="muted-note">
              <Link to="/auth">سجّل الدخول</Link> أو ادخل كضيف للعب أونلاين.
            </div>
          </div>
        )}
      </div>
      <div className="menu-grid">
        {tiles.map((t) =>
          t.auth && !user ? null : (
            <Link key={t.to} to={t.to} className="menu-tile">
              <span className="tile-icon">{t.icon}</span>
              <b>{t.title}</b>
              <small>{t.sub}</small>
            </Link>
          ),
        )}
      </div>
    </div>
  );
}
