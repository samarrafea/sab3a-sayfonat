import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import type { ReactNode } from 'react';
import { SessionProvider, useSession } from './lib/session';
import { Avatar } from './components/Avatar';
import Landing from './pages/Landing';
import Menu from './pages/Menu';
import Auth from './pages/Auth';
import Profile from './pages/Profile';
import CreateRoom from './pages/CreateRoom';
import JoinRoom from './pages/JoinRoom';
import Matchmaking from './pages/Matchmaking';
import Room from './pages/Room';
import Instructions from './pages/Instructions';
import DifficultyPage from './pages/Difficulty';
import LocalSetup from './pages/LocalSetup';
import LocalPlay from './pages/LocalPlay';
import Results from './pages/Results';
import Leaderboard from './pages/Leaderboard';
import Admin from './pages/Admin';

function TopBar() {
  const { user, logout, connected } = useSession();
  const nav = useNavigate();
  const loc = useLocation();
  if (loc.pathname === '/' || loc.pathname.startsWith('/local/play')) return null;
  return (
    <header className="topbar">
      <Link to={user ? '/menu' : '/'} className="brand">
        <span className="brand-cap" />
        سبع سيفونات
      </Link>
      <nav>
        <Link to="/instructions">طريقة اللعب</Link>
        <Link to="/leaderboard">المتصدرون</Link>
        {user?.role === 'admin' && <Link to="/admin">الإشراف</Link>}
      </nav>
      <div className="topbar-user">
        {user ? (
          <>
            <span className={`dot ${connected ? 'ok' : ''}`} title={connected ? 'متصل' : 'غير متصل'} />
            <Link to="/profile" className="me">
              <Avatar avatar={user.avatar} size={30} />
              {user.username}
              {user.isGuest && <small> (ضيف)</small>}
            </Link>
            <button
              className="btn ghost small"
              onClick={() => {
                logout();
                nav('/');
              }}
            >
              خروج
            </button>
          </>
        ) : (
          <Link to="/auth" className="btn small">
            دخول
          </Link>
        )}
      </div>
    </header>
  );
}

function Notice() {
  const { notice, clearNotice } = useSession();
  if (!notice) return null;
  return (
    <div className={`notice notice-${notice.kind}`} role="alert">
      <span>{notice.text}</span>
      <button className="icon-btn small" onClick={clearNotice} aria-label="إغلاق">
        ✕
      </button>
    </div>
  );
}

function RequireUser({ children, admin }: { children: ReactNode; admin?: boolean }) {
  const { user, loading } = useSession();
  const loc = useLocation();
  if (loading) return <div className="page center-page">…جارِ التحميل</div>;
  if (!user) return <Navigate to={`/auth?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (admin && user.role !== 'admin') return <Navigate to="/menu" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <SessionProvider>
      <BrowserRouter>
        <TopBar />
        <Notice />
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/auth" element={<Auth />} />
          <Route path="/menu" element={<Menu />} />
          <Route path="/instructions" element={<Instructions />} />
          <Route path="/difficulty" element={<DifficultyPage />} />
          <Route path="/local" element={<LocalSetup />} />
          <Route path="/local/play" element={<LocalPlay />} />
          <Route path="/leaderboard" element={<Leaderboard />} />
          <Route path="/results/:id" element={<Results />} />
          <Route path="/profile" element={<RequireUser><Profile /></RequireUser>} />
          <Route path="/profile/:username" element={<Profile />} />
          <Route path="/create" element={<RequireUser><CreateRoom /></RequireUser>} />
          <Route path="/join" element={<RequireUser><JoinRoom /></RequireUser>} />
          <Route path="/matchmaking" element={<RequireUser><Matchmaking /></RequireUser>} />
          <Route path="/room/:code" element={<RequireUser><Room /></RequireUser>} />
          <Route path="/admin" element={<RequireUser admin><Admin /></RequireUser>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </SessionProvider>
  );
}
