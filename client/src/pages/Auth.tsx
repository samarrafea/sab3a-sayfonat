import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { Avatar as AvatarT } from '@shared/index';
import { api, useSession } from '../lib/session';
import { AvatarEditor } from '../components/AvatarEditor';

/** Create Account / Login */
export default function Auth() {
  const [tab, setTab] = useState<'login' | 'register' | 'guest'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [avatar, setAvatar] = useState<AvatarT>({ skin: 1, hair: 0, style: 0, accent: 2 });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { setAuth } = useSession();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const next = params.get('next') || '/menu';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const path = tab === 'login' ? '/auth/login' : tab === 'register' ? '/auth/register' : '/auth/guest';
      const body = tab === 'guest' ? { name: username || undefined, avatar } : { username, password, avatar };
      const r = await api(path, { body });
      setAuth(r.token, r.user);
      nav(next);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page narrow">
      <div className="card">
        <div className="tabs big">
          <button className={tab === 'login' ? 'sel' : ''} onClick={() => setTab('login')}>
            تسجيل الدخول
          </button>
          <button className={tab === 'register' ? 'sel' : ''} onClick={() => setTab('register')}>
            حساب جديد
          </button>
          <button className={tab === 'guest' ? 'sel' : ''} onClick={() => setTab('guest')}>
            ضيف
          </button>
        </div>
        <form onSubmit={submit} className="form">
          {tab !== 'guest' ? (
            <>
              <label>
                اسم المستخدم
                <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required minLength={3} maxLength={20} />
              </label>
              <label>
                كلمة المرور
                <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={tab === 'login' ? 'current-password' : 'new-password'} required minLength={6} />
              </label>
            </>
          ) : (
            <label>
              لقب (اختياري)
              <input value={username} onChange={(e) => setUsername(e.target.value)} maxLength={14} placeholder="مثلاً: حمودي" />
            </label>
          )}
          {tab !== 'login' && <AvatarEditor value={avatar} onChange={setAvatar} />}
          {tab === 'register' && (
            <p className="muted-note">
              🔒 الخصوصية: نطلب اسم مستخدم وكلمة مرور فقط — بدون بريد أو رقم هاتف أو اسم حقيقي. لا تستخدم اسمك الحقيقي كاسم مستخدم.
            </p>
          )}
          {err && <div className="form-error">{err}</div>}
          <button className="btn big" disabled={busy}>
            {tab === 'login' ? 'دخول' : tab === 'register' ? 'إنشاء الحساب' : 'ادخل كضيف'}
          </button>
        </form>
        {tab === 'login' && (
          <div className="test-accounts">
            <b>حسابات تجريبية:</b> ahmed / zainab / ali / noor — كلمة المرور <code>test1234</code>
            <br />
            <b>المشرف:</b> admin / <code>admin1234</code>
          </div>
        )}
      </div>
    </div>
  );
}
