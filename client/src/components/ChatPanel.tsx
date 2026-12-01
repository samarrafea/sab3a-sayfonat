import { useEffect, useRef, useState } from 'react';
import { TEAM_COLORS, type TeamId } from '@shared/index';
import { emit, useMutedPlayers, useSession } from '../lib/session';

export interface ChatMsg {
  id: number;
  userId: number;
  playerId: string;
  name: string;
  team: TeamId;
  channel: 'team' | 'room';
  text: string;
  filtered: boolean;
  ts: number;
}

const QUICK = ['يلا!', 'مرّر الكرة 🎾', 'انتبه وراك!', 'عاشت إيدك 👏', 'تجمّعوا نخبّي الكرة 🤫', 'Pass!', 'GG'];

export function ChatPanel({ allowRoom, onReport, compact, msgs }: { allowRoom: boolean; onReport: (name: string, msgId?: number) => void; compact?: boolean; msgs: ChatMsg[] }) {
  const { socket, user } = useSession();
  const [channel, setChannel] = useState<'team' | 'room'>('team');
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(!compact);
  const [unread, setUnread] = useState(0);
  const { muted, toggle } = useMutedPlayers();
  const listRef = useRef<HTMLDivElement>(null);

  const seen = useRef(msgs.length);
  useEffect(() => {
    if (!open) setUnread((u) => u + Math.max(0, msgs.length - seen.current));
    seen.current = msgs.length;
  }, [msgs.length, open]);

  useEffect(() => {
    if (open) setUnread(0);
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [msgs, open]);

  const send = async (t = text) => {
    const v = t.trim();
    if (!v) return;
    const r = await emit(socket, 'chat:send', { channel, text: v });
    if (!r.ok) setErr(r.error || 'تعذر الإرسال');
    else {
      setErr(null);
      setText('');
    }
  };

  if (compact && !open) {
    return (
      <button className="chat-fab" onClick={() => setOpen(true)}>
        💬 دردشة {unread > 0 && <span className="badge">{unread}</span>}
      </button>
    );
  }

  return (
    <div className={`chat-panel ${compact ? 'floating' : ''}`}>
      <div className="chat-head">
        <div className="tabs">
          <button className={channel === 'team' ? 'sel' : ''} onClick={() => setChannel('team')}>
            الفريق
          </button>
          {allowRoom && (
            <button className={channel === 'room' ? 'sel' : ''} onClick={() => setChannel('room')}>
              الكل
            </button>
          )}
        </div>
        {compact && (
          <button className="icon-btn small" onClick={() => setOpen(false)} aria-label="إغلاق">
            ✕
          </button>
        )}
      </div>
      <div className="chat-list" ref={listRef}>
        {msgs.length === 0 && <div className="muted-note">لا رسائل بعد. كن لطيفاً وشجّع فريقك 😊</div>}
        {msgs
          .filter((m) => !muted.includes(m.name))
          .map((m) => (
            <div key={m.id} className="chat-msg">
              <span className="chat-name" style={{ color: TEAM_COLORS[m.team].light }}>
                {m.channel === 'room' ? '📢 ' : ''}
                {m.name}:
              </span>{' '}
              <span dir="auto" className={m.filtered ? 'filtered' : ''}>
                {m.text}
              </span>
              {m.userId !== user?.id && (
                <span className="msg-actions">
                  <button title="كتم هذا اللاعب" onClick={() => toggle(m.name)}>
                    🔇
                  </button>
                  <button title="إبلاغ عن الرسالة" onClick={() => onReport(m.name, m.id)}>
                    ⚑
                  </button>
                </span>
              )}
            </div>
          ))}
      </div>
      {muted.length > 0 && (
        <div className="muted-list">
          مكتومون:{' '}
          {muted.map((n) => (
            <button key={n} className="chip small" onClick={() => toggle(n)} title="إلغاء الكتم">
              {n} ✕
            </button>
          ))}
        </div>
      )}
      <div className="quick">
        {QUICK.map((q) => (
          <button key={q} className="chip small" onClick={() => send(q)}>
            {q}
          </button>
        ))}
      </div>
      {err && <div className="form-error">{err}</div>}
      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <input dir="auto" value={text} maxLength={200} onChange={(e) => setText(e.target.value)} placeholder={channel === 'team' ? 'رسالة للفريق… / Team message' : 'رسالة للجميع… / Message all'} />
        <button className="btn small">إرسال</button>
      </form>
    </div>
  );
}
