import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { DemoStreet } from '../components/DemoStreet';
import { api, useSession } from '../lib/session';
import { sfx } from '../game/audio';

/** Welcome / Landing Page */
export default function Landing() {
  const { user, setAuth } = useSession();
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const guest = async () => {
    sfx.ensure();
    setBusy(true);
    try {
      const r = await api('/auth/guest', { body: {} });
      setAuth(r.token, r.user);
      nav('/menu');
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="landing">
      <section className="hero">
        <DemoStreet />
        <div className="hero-shade" />
        <div className="hero-content">
          <div className="hero-year">بغداد · ١٩٩٦ · عصرية صيف</div>
          <h1 className="chalk-title">سبع سيفونات</h1>
          <p className="hero-sub">
            سبع سيفونات مشن، كرة تنس خضراء، وطباشير على إسفلت الدربونة… <br />
            ارجع لطفولتك وإلعب مع أصدقائك لعبة الحارة اللي ما ننساها.
          </p>
          <div className="hero-cta">
            {user ? (
              <Link className="btn big" to="/menu" onClick={() => sfx.ensure()}>
                يلا نلعب ▶
              </Link>
            ) : (
              <>
                <button className="btn big" disabled={busy} onClick={guest}>
                  العب كضيف ▶
                </button>
                <Link className="btn big ghost" to="/auth">
                  تسجيل الدخول / حساب جديد
                </Link>
              </>
            )}
            <Link className="btn big ghost" to="/local">
              لعب محلي على نفس الجهاز
            </Link>
          </div>
          {err && <div className="form-error">{err}</div>}
        </div>
      </section>

      <section className="kit">
        <h2>عدّة اللعب</h2>
        <div className="kit-grid">
          <div className="kit-card">
            <div className="kit-icon caps-icon" />
            <h3>٧ سيفونات مشن</h3>
            <p>أغطية قناني المشروب، نرصّها فوق بعض بنص الشارع.</p>
          </div>
          <div className="kit-card">
            <div className="kit-icon ball-icon" />
            <h3>كرة تنس خضراء</h3>
            <p>نرميها ونسوّرها حتى توقع السيفونات… وبعدين نضرب بيها!</p>
          </div>
          <div className="kit-card">
            <div className="kit-icon chalk-icon" />
            <h3>طباشير أبيض</h3>
            <p>نرسم سبع مربعات: الراس فوق، وتحته صفين كل صف ثلاثة.</p>
          </div>
          <div className="kit-card">
            <div className="kit-icon street-icon" />
            <h3>شارع الدربونة</h3>
            <p>بين البيوت والأبواب الحديد والرصيف — والسجن على الرصيف.</p>
          </div>
        </div>
      </section>

      <section className="howto">
        <h2>شلون نلعبها؟</h2>
        <ol className="steps">
          <li>
            <b>الرمي:</b> الفريقين يتناوبون على رمي الكرة من ورا الخط على السيفونات المرصوصة.
          </li>
          <li>
            <b>المطاردة:</b> الفريق اللي وگّعها يركض يجمع السيفونات ويرجعها للمربعات السبعة.
          </li>
          <li>
            <b>الضرب:</b> الفريق الثاني يجيب الكرة، يمررها بيناتهم ويضرب البنّائين. اللي ينضرب يروح للسجن.
          </li>
          <li>
            <b>الحيلة:</b> المدافعين يتجمعون ويخبّون الكرة تحت القميص… محد يدري منو عنده الكرة!
          </li>
        </ol>
        <Link to="/instructions" className="btn ghost">
          القواعد الكاملة
        </Link>
      </section>
      <footer className="foot">صُنعت بحب لذكريات دربونتنا · جميع الرسوم والأصوات مولّدة برمجياً</footer>
    </div>
  );
}
