import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/session';
import { REPORT_REASONS } from '../components/ReportModal';

const reasonLabel = (id: string) => REPORT_REASONS.find((r) => r.id === id)?.label ?? id;
const fmt = (t: number | null) => (t ? new Date(t).toLocaleString('ar-IQ') : '—');
const STATUS_LABEL: Record<string, string> = { active: 'نشط', suspended: 'موقوف مؤقتاً', banned: 'محظور' };
const ACTION_LABEL: Record<string, string> = { warn: 'تحذير', suspend: 'إيقاف مؤقت', ban: 'حظر', dismiss: 'رفض البلاغ', unban: 'رفع العقوبة', auto_mute: 'كتم تلقائي', mute_chat: 'كتم الدردشة' };

/** Administrator Dashboard */
export default function Admin() {
  const [tab, setTab] = useState<'reports' | 'users' | 'messages'>('reports');
  const [stats, setStats] = useState<any>(null);
  const loadStats = useCallback(() => api('/admin/stats').then(setStats).catch(() => {}), []);
  useEffect(() => {
    loadStats();
  }, [loadStats]);
  return (
    <div className="page admin">
      <h1>🛡️ لوحة الإشراف</h1>
      {stats && (
        <div className="stat-grid">
          <div className="stat warn"><b>{stats.openReports}</b><span>بلاغات مفتوحة</span></div>
          <div className="stat"><b>{stats.totalReports}</b><span>كل البلاغات</span></div>
          <div className="stat"><b>{stats.flaggedMessages}</b><span>رسائل مرصودة</span></div>
          <div className="stat"><b>{stats.users}</b><span>لاعبون</span></div>
          <div className="stat"><b>{stats.suspended}</b><span>موقوفون</span></div>
          <div className="stat"><b>{stats.banned}</b><span>محظورون</span></div>
          <div className="stat"><b>{stats.matches}</b><span>مباريات</span></div>
          <div className="stat"><b>{stats.liveRooms}</b><span>غرف نشطة</span></div>
        </div>
      )}
      <div className="tabs big">
        <button className={tab === 'reports' ? 'sel' : ''} onClick={() => setTab('reports')}>البلاغات</button>
        <button className={tab === 'users' ? 'sel' : ''} onClick={() => setTab('users')}>اللاعبون</button>
        <button className={tab === 'messages' ? 'sel' : ''} onClick={() => setTab('messages')}>الرسائل المرصودة تلقائياً</button>
      </div>
      {tab === 'reports' && <Reports onChange={loadStats} />}
      {tab === 'users' && <Users onChange={loadStats} />}
      {tab === 'messages' && <Flagged />}
    </div>
  );
}

function Reports({ onChange }: { onChange: () => void }) {
  const [status, setStatus] = useState('open');
  const [list, setList] = useState<any[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const load = useCallback(() => api(`/admin/reports?status=${status}`).then((r) => setList(r.reports)), [status]);
  useEffect(() => {
    load();
  }, [load]);
  return (
    <div className="admin-split">
      <div className="card">
        <div className="row gap wrap">
          {[
            ['open', 'مفتوحة'],
            ['actioned', 'تم اتخاذ إجراء'],
            ['dismissed', 'مرفوضة'],
            ['all', 'الكل'],
          ].map(([v, l]) => (
            <button key={v} className={`chip ${status === v ? 'sel' : ''}`} onClick={() => setStatus(v)}>
              {l}
            </button>
          ))}
        </div>
        {list.length === 0 && <p className="muted-note">لا توجد بلاغات.</p>}
        <div className="report-list">
          {list.map((r) => (
            <button key={r.id} className={`report-row ${sel === r.id ? 'sel' : ''}`} onClick={() => setSel(r.id)}>
              <div>
                <b>{r.reported_name}</b> — {reasonLabel(r.reason)} {r.source === 'auto' && <span className="chip small">آلي</span>}
              </div>
              <small>
                من {r.reporter_name} · {fmt(r.created_at)} · {r.total_against} بلاغ ضده {r.room_code && `· غرفة ${r.room_code}`}
              </small>
            </button>
          ))}
        </div>
      </div>
      {sel && (
        <ReportDetail
          id={sel}
          onDone={() => {
            load();
            onChange();
          }}
        />
      )}
    </div>
  );
}

function ReportDetail({ id, onDone }: { id: number; onDone: () => void }) {
  const [d, setD] = useState<any>(null);
  const [note, setNote] = useState('');
  const [hours, setHours] = useState(24);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => api(`/admin/reports/${id}`).then(setD), [id]);
  useEffect(() => {
    setMsg(null);
    load();
  }, [load]);
  if (!d) return <div className="card">…</div>;
  const r = d.report;
  const evidenceIds = new Set(r.evidence.map((e: any) => e.id));
  const act = async (action: string) => {
    try {
      await api(`/admin/reports/${id}/action`, { body: { action, note, hours } });
      setMsg(`✓ تم: ${ACTION_LABEL[action]}`);
      load();
      onDone();
    } catch (e: any) {
      setMsg(e.message);
    }
  };
  return (
    <div className="card report-detail">
      <h2>
        بلاغ #{r.id} — {reasonLabel(r.reason)}
      </h2>
      <div className="kv">
        <span>اللاعب المُبلغ عنه</span>
        <b>
          {r.reported_name} {d.reportedUser && <Link to={`/profile/${encodeURIComponent(r.reported_name)}`}>(الملف)</Link>}
        </b>
        <span>المُبلِّغ</span>
        <b>{r.reporter_name}</b>
        <span>الغرفة / المباراة</span>
        <b>
          {r.room_code ?? '—'} / {r.match_id ? <Link to={`/results/${r.match_id}`}>#{r.match_id}</Link> : '—'}
        </b>
        <span>التاريخ</span>
        <b>{fmt(r.created_at)}</b>
        <span>الحالة</span>
        <b>
          {r.status === 'open' ? 'مفتوح' : r.status === 'dismissed' ? 'مرفوض' : `تم (${ACTION_LABEL[r.action] ?? r.action})`}
        </b>
        {d.reportedUser && (
          <>
            <span>حالة الحساب</span>
            <b>
              {STATUS_LABEL[d.reportedUser.status] ?? d.reportedUser.status}
              {d.reportedUser.suspendedUntil ? ` حتى ${fmt(d.reportedUser.suspendedUntil)}` : ''}
            </b>
          </>
        )}
      </div>
      {r.details && (
        <blockquote dir="auto" className="details">
          {r.details}
        </blockquote>
      )}
      <h3>الأدلة المرفقة</h3>
      {r.evidence.length === 0 ? (
        <p className="muted-note">لا رسائل مرفقة.{r.reason === 'inappropriate_voice' && ' (الصوت لا يُسجّل — اعتمد على الوصف وتكرار البلاغات)'}</p>
      ) : (
        r.evidence.map((e: any) => (
          <div key={e.id} className="evidence-msg">
            <span dir="auto">«{e.text}»</span>
            <small>
              {fmt(e.ts)} · ظهرت للاعبين: <span dir="auto">{e.shown}</span>
            </small>
          </div>
        ))
      )}
      {d.context.length > 0 && (
        <>
          <h3>سياق دردشة الغرفة</h3>
          <div className="context">
            {[...d.context].reverse().map((m: any) => (
              <div key={m.id} className={`ctx-msg ${evidenceIds.has(m.id) ? 'hl' : ''} ${m.flagged ? 'flag' : ''}`}>
                <b>{m.username}</b> <small>({m.channel === 'team' ? `فريق ${m.team}` : 'الكل'})</small>: <span dir="auto">{m.text}</span>
              </div>
            ))}
          </div>
        </>
      )}
      {d.history.length > 0 && (
        <>
          <h3>سجل العقوبات</h3>
          <ul className="history">
            {d.history.map((h: any) => (
              <li key={h.id}>
                {fmt(h.created_at)} — {ACTION_LABEL[h.action] ?? h.action} {h.reason ? `: ${h.reason}` : ''}
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>الإجراء</h3>
      <textarea placeholder="ملاحظة / سبب (يظهر للاعب في حالة التحذير)" value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="row gap wrap">
        <button className="btn small" onClick={() => act('warn')}>⚠️ تحذير</button>
        <label className="row gap">
          <button className="btn small warn" onClick={() => act('suspend')}>⏸ إيقاف مؤقت</button>
          <select value={hours} onChange={(e) => setHours(Number(e.target.value))}>
            <option value={1}>ساعة</option>
            <option value={24}>يوم</option>
            <option value={72}>3 أيام</option>
            <option value={168}>أسبوع</option>
            <option value={720}>شهر</option>
          </select>
        </label>
        <button className="btn small danger" onClick={() => confirm('حظر نهائي؟') && act('ban')}>⛔ حظر</button>
        <button className="btn small ghost" onClick={() => act('dismiss')}>✕ رفض البلاغ</button>
      </div>
      {msg && <div className="ok-note">{msg}</div>}
    </div>
  );
}

function Users({ onChange }: { onChange: () => void }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<any[]>([]);
  const load = useCallback(() => api(`/admin/users?q=${encodeURIComponent(q)}`).then((r) => setRows(r.users)), [q]);
  useEffect(() => {
    load();
  }, [load]);
  const act = async (id: number, action: string, hours = 24) => {
    try {
      await api(`/admin/users/${id}/action`, { body: { action, hours } });
      load();
      onChange();
    } catch (e: any) {
      alert(e.message);
    }
  };
  return (
    <div className="card">
      <input placeholder="بحث باسم المستخدم" value={q} onChange={(e) => setQ(e.target.value)} />
      <table className="table">
        <thead>
          <tr>
            <th>المستخدم</th>
            <th>الحالة</th>
            <th>بلاغات</th>
            <th>مباريات</th>
            <th>آخر ظهور</th>
            <th>إجراءات</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((u) => (
            <tr key={u.id}>
              <td>
                <Link to={`/profile/${encodeURIComponent(u.username)}`}>{u.username}</Link> {u.is_guest ? '(ضيف)' : ''} {u.role === 'admin' ? '🛡️' : ''}
              </td>
              <td>
                {STATUS_LABEL[u.status] ?? u.status}
                {u.suspended_until && u.status === 'suspended' ? ` حتى ${fmt(u.suspended_until)}` : ''}
                {u.chat_muted_until && u.chat_muted_until > Date.now() ? ' · دردشة مكتومة' : ''}
              </td>
              <td>{u.reports}</td>
              <td>{u.matches}</td>
              <td>{fmt(u.last_seen)}</td>
              <td className="row gap">
                {u.role !== 'admin' && (
                  <>
                    <button className="btn small" onClick={() => act(u.id, 'warn')}>تحذير</button>
                    <button className="btn small" onClick={() => act(u.id, 'mute_chat')}>كتم دردشة يوم</button>
                    <button className="btn small warn" onClick={() => act(u.id, 'suspend')}>إيقاف يوم</button>
                    <button className="btn small danger" onClick={() => confirm('حظر؟') && act(u.id, 'ban')}>حظر</button>
                    {u.status !== 'active' && <button className="btn small ghost" onClick={() => act(u.id, 'unban')}>رفع العقوبة</button>}
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Flagged() {
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => {
    api('/admin/messages').then((r) => setRows(r.messages));
  }, []);
  return (
    <div className="card">
      <p className="muted-note">
        رسائل رصدها الفلتر الآلي (قاموس عربي/إنجليزي مع كشف التحايل + كشف المعلومات الشخصية والروابط + كشف الإغراق). الفلتر مساعد فقط — القرار النهائي للمشرف.
      </p>
      <table className="table">
        <thead>
          <tr>
            <th>الوقت</th>
            <th>اللاعب</th>
            <th>الرسالة الأصلية</th>
            <th>ما ظهر للاعبين</th>
            <th>التصنيف</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.id}>
              <td>{fmt(m.created_at)}</td>
              <td>{m.username}</td>
              <td dir="auto">{m.text}</td>
              <td dir="auto">{m.shown_text}</td>
              <td>
                {m.categories} ({m.score})
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
