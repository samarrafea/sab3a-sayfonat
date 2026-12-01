import { useEffect, useRef, useState } from 'react';
import { useSession } from '../lib/session';
import { VoiceChat, type VoicePeer } from '../lib/voice';

export function VoicePanel({ enabled, onReport }: { enabled: boolean; onReport: (name: string) => void }) {
  const { socket } = useSession();
  const vc = useRef<VoiceChat | null>(null);
  const [joined, setJoined] = useState(false);
  const [busy, setBusy] = useState(false);
  const [peers, setPeers] = useState<VoicePeer[]>([]);
  const [mic, setMic] = useState(true);
  const [level, setLevel] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => () => vc.current?.leave(), []);
  useEffect(() => {
    if (!enabled && vc.current) {
      vc.current.leave();
      vc.current = null;
      setJoined(false);
    }
  }, [enabled]);

  const join = async () => {
    if (!socket) return;
    setBusy(true);
    setErr(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('المتصفح لا يدعم الميكروفون (يحتاج HTTPS أو localhost)');
      const v = new VoiceChat(socket);
      await v.join((p, m, l) => {
        setPeers(p);
        setMic(m);
        setLevel(l);
      });
      vc.current = v;
      setJoined(true);
    } catch (e: any) {
      setErr(e?.name === 'NotAllowedError' ? 'لم يتم السماح باستخدام الميكروفون' : e.message);
    } finally {
      setBusy(false);
    }
  };
  const leave = () => {
    vc.current?.leave();
    vc.current = null;
    setJoined(false);
    setPeers([]);
  };

  if (!open) {
    return (
      <button className={`voice-fab ${joined ? 'on' : ''}`} onClick={() => setOpen(true)} title="الدردشة الصوتية للفريق">
        🎙️ {joined ? (mic ? 'صوت: مفتوح' : 'صوت: مكتوم') : 'صوت'}
      </button>
    );
  }

  return (
    <div className="voice-panel">
      <div className="chat-head">
        <b>🎙️ صوت الفريق</b>
        <button className="icon-btn small" onClick={() => setOpen(false)} aria-label="إغلاق">
          ✕
        </button>
      </div>
      {!enabled && <div className="muted-note">الصوت معطّل في هذه الغرفة.</div>}
      {enabled && !joined && (
        <>
          <p className="muted-note">صوت مباشر بين أعضاء فريقك فقط (WebRTC). لا يتم تسجيل أي صوت.</p>
          <button className="btn small" disabled={busy} onClick={join}>
            {busy ? '…' : 'انضم للصوت'}
          </button>
        </>
      )}
      {joined && (
        <>
          <div className="row gap center">
            <button
              className={`btn small ${mic ? '' : 'danger'}`}
              onClick={() => {
                vc.current?.setMic(!mic);
              }}
            >
              {mic ? '🎤 كتم الميكروفون' : '🔇 تشغيل الميكروفون'}
            </button>
            <div className="level">
              <div style={{ width: `${level * 100}%` }} />
            </div>
          </div>
          <div className="peer-list">
            {peers.length === 0 && <div className="muted-note">لا يوجد زملاء في الصوت بعد.</div>}
            {peers.map((p) => (
              <div key={p.socketId} className="peer">
                <span className={`speak ${p.level > 0.08 ? 'on' : ''}`}>●</span>
                <span>{p.name}</span>
                <small>{p.state === 'connected' ? '' : p.state === 'failed' ? '(تعذر الاتصال)' : '(يتصل…)'}</small>
                <button className="icon-btn small" title={p.muted ? 'إلغاء الكتم' : 'كتم هذا اللاعب'} onClick={() => vc.current?.setPeerMuted(p.socketId, !p.muted)}>
                  {p.muted ? '🔈' : '🔇'}
                </button>
                <button className="icon-btn small" title="إبلاغ عن كلام غير لائق" onClick={() => onReport(p.name)}>
                  ⚑
                </button>
              </div>
            ))}
          </div>
          <button className="btn ghost small" onClick={leave}>
            مغادرة الصوت
          </button>
        </>
      )}
      {err && <div className="form-error">{err}</div>}
    </div>
  );
}
