import { useEffect, useState } from 'react';
import { api } from '../lib/session';

export const REPORT_REASONS: { id: string; label: string }[] = [
  { id: 'offensive_language', label: 'ألفاظ مسيئة' },
  { id: 'bullying', label: 'تنمّر' },
  { id: 'harassment', label: 'مضايقة' },
  { id: 'threats', label: 'تهديد' },
  { id: 'inappropriate_messages', label: 'رسائل غير لائقة' },
  { id: 'inappropriate_voice', label: 'كلام غير لائق في الدردشة الصوتية' },
  { id: 'cheating', label: 'غش' },
  { id: 'other', label: 'سلوك سيئ آخر' },
];

export interface ReportTarget {
  username: string;
  messageId?: number;
  reason?: string;
}

/** Player Reporting Screen */
export function ReportModal({
  target,
  players,
  roomCode,
  matchId,
  onClose,
}: {
  target: ReportTarget | null;
  players: string[];
  roomCode?: string;
  matchId?: number | null;
  onClose: () => void;
}) {
  const [username, setUsername] = useState(target?.username ?? players[0] ?? '');
  const [reason, setReason] = useState(target?.reason ?? (target?.messageId ? 'inappropriate_messages' : 'offensive_language'));
  const [details, setDetails] = useState('');
  const [messages, setMessages] = useState<{ id: number; username: string; text: string; created_at: number; channel: string }[]>([]);
  const [selected, setSelected] = useState<number[]>(target?.messageId ? [target.messageId] : []);
  const [status, setStatus] = useState<'idle' | 'sending' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!roomCode) return;
    api<{ messages: any[] }>(`/rooms/${roomCode}/messages`)
      .then((r) => setMessages(r.messages))
      .catch(() => {});
  }, [roomCode]);

  const theirs = messages.filter((m) => m.username === username);

  const submit = async () => {
    setStatus('sending');
    setError(null);
    try {
      await api('/reports', { body: { reportedUsername: username, reason, details, roomCode, matchId: matchId ?? undefined, messageIds: selected } });
      setStatus('done');
    } catch (e: any) {
      setError(e.message);
      setStatus('idle');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="الإبلاغ عن لاعب">
        <h2>⚑ الإبلاغ عن لاعب</h2>
        {status === 'done' ? (
          <>
            <p>شكراً لك. وصل بلاغك إلى فريق الإشراف وسيتم مراجعته. لن يعرف اللاعب من أبلغ عنه.</p>
            <p className="muted-note">يمكنك أيضاً كتم اللاعب من نافذة الدردشة أو الصوت حتى لا ترى/تسمع رسائله.</p>
            <button className="btn" onClick={onClose}>
              إغلاق
            </button>
          </>
        ) : (
          <>
            <label>
              اللاعب
              <select value={username} onChange={(e) => setUsername(e.target.value)}>
                {[...new Set([...(target ? [target.username] : []), ...players])].map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
            <div className="reason-grid">
              {REPORT_REASONS.map((r) => (
                <button key={r.id} type="button" className={`chip ${reason === r.id ? 'sel' : ''}`} onClick={() => setReason(r.id)}>
                  {r.label}
                </button>
              ))}
            </div>
            {roomCode && (
              <div className="evidence">
                <div className="label">أرفق رسائل كدليل (اختياري):</div>
                {theirs.length === 0 && <div className="muted-note">لا توجد رسائل من هذا اللاعب في هذه الغرفة.</div>}
                {theirs.slice(0, 15).map((m) => (
                  <label key={m.id} className="evidence-row">
                    <input
                      type="checkbox"
                      checked={selected.includes(m.id)}
                      onChange={(e) => setSelected((s) => (e.target.checked ? [...s, m.id] : s.filter((x) => x !== m.id)))}
                    />
                    <span dir="auto">{m.text}</span>
                    <small>{new Date(m.created_at).toLocaleTimeString('ar-IQ')}</small>
                  </label>
                ))}
              </div>
            )}
            {reason === 'inappropriate_voice' && (
              <p className="muted-note">
                ملاحظة: المحادثات الصوتية لا تُسجَّل حفاظاً على الخصوصية، لذلك يعتمد المشرف على وصفك وعدد البلاغات. اكتم اللاعب صوتياً فوراً.
              </p>
            )}
            <label>
              تفاصيل إضافية
              <textarea dir="auto" maxLength={500} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="ماذا حدث؟" />
            </label>
            {error && <div className="form-error">{error}</div>}
            <div className="row gap">
              <button className="btn danger" disabled={!username || status === 'sending'} onClick={submit}>
                إرسال البلاغ
              </button>
              <button className="btn ghost" onClick={onClose}>
                إلغاء
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
