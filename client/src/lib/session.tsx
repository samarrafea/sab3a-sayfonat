import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { Avatar } from '@shared/index';

export interface User {
  id: number;
  username: string;
  isGuest: boolean;
  role: string;
  avatar: Avatar;
  stats: { wins: number; losses: number; matches: number; hits: number; capsPlaced: number; catches: number };
  createdAt: number;
}

const TOKEN_KEY = 'sab3a.token';

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = getToken();
  const r = await fetch(`/api${path}`, {
    method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  let data: any = null;
  try {
    data = await r.json();
  } catch {
    /* empty */
  }
  if (!r.ok) throw new Error(data?.error || `خطأ ${r.status}`);
  return data as T;
}

interface Session {
  user: User | null;
  loading: boolean;
  socket: Socket | null;
  connected: boolean;
  notice: { kind: string; text: string } | null;
  clearNotice: () => void;
  setAuth: (token: string, user: User) => void;
  refresh: () => Promise<void>;
  logout: () => void;
}

const Ctx = createContext<Session>(null as unknown as Session);
export const useSession = () => useContext(Ctx);

/** Promise wrapper around socket.emit with acknowledgement. */
export function emit<T = any>(socket: Socket | null, ev: string, data?: unknown): Promise<T> {
  return new Promise((res) => {
    if (!socket) return res({ ok: false, error: 'غير متصل بالخادم' } as T);
    const timer = setTimeout(() => res({ ok: false, error: 'انتهت مهلة الاتصال' } as T), 8000);
    socket.emit(ev, data, (r: T) => {
      clearTimeout(timer);
      res(r);
    });
  });
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [notice, setNotice] = useState<{ kind: string; text: string } | null>(null);

  const refresh = useCallback(async () => {
    if (!getToken()) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const r = await api<{ user: User }>('/me');
      setUser(r.user);
      // pending admin warnings
      const n = await api<{ notices: { id: number; action: string; reason: string }[] }>('/me/notices');
      if (n.notices.length) {
        const w = n.notices[0];
        setNotice({ kind: 'warning', text: `⚠️ ${w.action === 'warn' ? 'تحذير من الإدارة' : 'تنبيه'}: ${w.reason || 'يرجى الالتزام بقواعد اللعب النظيف.'}` });
        for (const x of n.notices) api(`/me/notices/${x.id}/ack`, { method: 'POST', body: {} }).catch(() => {});
      }
    } catch (e: any) {
      if (/403|محظور|موقوف/.test(e.message)) setNotice({ kind: 'sanction', text: e.message });
      localStorage.removeItem(TOKEN_KEY);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // one authenticated socket per logged-in user
  useEffect(() => {
    if (!user) return;
    const s = io({ auth: { token: getToken() }, transports: ['websocket', 'polling'] });
    s.on('connect', () => setConnected(true));
    s.on('disconnect', () => setConnected(false));
    s.on('connect_error', (err) => {
      setConnected(false);
      if (err.message && err.message !== 'unauthorized' && /محظور|موقوف/.test(err.message)) setNotice({ kind: 'sanction', text: err.message });
    });
    s.on('notice', (n: { kind: string; text: string }) => setNotice(n));
    setSocket(s);
    return () => {
      s.close();
      setSocket(null);
    };
  }, [user?.id]);

  const value = useMemo<Session>(
    () => ({
      user,
      loading,
      socket,
      connected,
      notice,
      clearNotice: () => setNotice(null),
      setAuth: (token, u) => {
        localStorage.setItem(TOKEN_KEY, token);
        setUser(u);
      },
      refresh,
      logout: () => {
        localStorage.removeItem(TOKEN_KEY);
        setUser(null);
      },
    }),
    [user, loading, socket, connected, notice, refresh],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** players muted locally by this user (chat + voice) */
export function useMutedPlayers() {
  const [muted, setMuted] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('sab3a.mutedPlayers') || '[]');
    } catch {
      return [];
    }
  });
  const toggle = (name: string) => {
    setMuted((m) => {
      const next = m.includes(name) ? m.filter((x) => x !== name) : [...m, name];
      try {
        localStorage.setItem('sab3a.mutedPlayers', JSON.stringify(next));
      } catch {}
      return next;
    });
  };
  return { muted, toggle };
}
