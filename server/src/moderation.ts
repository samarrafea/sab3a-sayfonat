/**
 * Automatic text moderation for chat (Arabic + English).
 *
 * Layers (keyword matching is only one of them):
 *  1. Normalisation that defeats common evasion: Arabic diacritics/tatweel,
 *     letter variants, repeated letters, leetspeak, separators (k.i.l.l).
 *  2. Lexicon match with categories & severities (profanity, insult/bullying,
 *     harassment, threats, hate) using token and compact matching.
 *  3. Pattern detectors independent of word lists: personal information
 *     (phone numbers / e-mails — masked to protect children), links,
 *     shouting, character flooding.
 *  4. Behavioural signals: message rate (flood), duplicate messages, and
 *     accumulated violations -> temporary auto chat-mute + automatic report.
 *  5. Human review: player reports + admin dashboard decide sanctions.
 *
 * An external ML classifier (e.g. Perspective API) can be plugged into
 * `externalClassifier` — it is NOT connected by default.
 */

export type Category = 'profanity' | 'insult' | 'harassment' | 'threat' | 'hate' | 'personal_info' | 'link' | 'spam' | 'shouting';

interface Term {
  t: string;
  cat: Category;
  sev: number; // 1 mild .. 3 severe
}

// The lists are intentionally compact and can be extended in deployment.
const LEXICON: Term[] = [
  // English
  ...['fuck', 'fucking', 'fucker', 'shit', 'bitch', 'bastard', 'asshole', 'dick', 'cunt', 'pussy', 'slut', 'whore', 'motherfucker', 'wtf', 'stfu'].map((t) => ({ t, cat: 'profanity' as const, sev: 2 })),
  ...['idiot', 'stupid', 'dumb', 'loser', 'noob', 'trash', 'ugly', 'fat', 'moron', 'retard', 'retarded'].map((t) => ({ t, cat: 'insult' as const, sev: 1 })),
  ...['kys', 'kill yourself', 'go die', 'nobody likes you', 'everyone hates you', 'uninstall'].map((t) => ({ t, cat: 'harassment' as const, sev: 3 })),
  ...['i will kill you', 'ill kill you', 'gonna kill you', 'i will find you', 'i know where you live', 'i will hurt you', 'beat you up'].map((t) => ({ t, cat: 'threat' as const, sev: 3 })),
  ...['nigger', 'nigga', 'faggot', 'fag', 'tranny'].map((t) => ({ t, cat: 'hate' as const, sev: 3 })),
  // Arabic (normalised forms: ة→ه, ى→ي, أإآ→ا)
  ...['كس', 'كسمك', 'كسختك', 'عير', 'زب', 'منيوك', 'منيوج', 'قحبه', 'شرموط', 'شرموطه', 'گحبه', 'كحبه', 'نيك', 'انيك', 'خرا', 'زق', 'طيز', 'لوطي', 'عرص', 'معرص', 'ديوث'].map((t) => ({ t, cat: 'profanity' as const, sev: 2 })),
  ...['غبي', 'حمار', 'كلب', 'حيوان', 'تافه', 'جحش', 'زمال', 'مطي', 'خنزير', 'سخيف', 'فاشل', 'اثول', 'دايح', 'قشمر', 'بقره', 'قرد'].map((t) => ({ t, cat: 'insult' as const, sev: 1 })),
  ...['ابن الكلب', 'ابن الحرام', 'ابن القحبه', 'يا حقير', 'محد يحبك', 'كلنا نكرهك', 'روح موت', 'انتحر', 'اطلع من اللعبه'].map((t) => ({ t, cat: 'harassment' as const, sev: 3 })),
  ...['اقتلك', 'راح اقتلك', 'اذبحك', 'اموتك', 'اكسر راسك', 'اعرف بيتكم', 'اعرف وين تسكن', 'اضربك', 'افجرك'].map((t) => ({ t, cat: 'threat' as const, sev: 3 })),
];

const AR_DIACRITICS = /[ؐ-ًؚ-ٰٟۖ-ۭ]/g;
const ZERO_WIDTH = /[​-‏‪-‮⁦-⁩﻿]/g;
const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '!': 'i', '|': 'l' };

export function normalize(text: string) {
  let s = text.normalize('NFKC').toLowerCase().replace(ZERO_WIDTH, '').replace(AR_DIACRITICS, '').replace(/ـ/g, '');
  s = s
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[گ]/g, 'ك')
    .replace(/[چ]/g, 'ج')
    .replace(/[پ]/g, 'ب')
    .replace(/[ڤ]/g, 'ف');
  s = s.replace(/[013457@$!|]/g, (c) => LEET[c] ?? c);
  // collapse letters repeated 3+ times ("stuuuupid", "غبييييي")
  s = s.replace(/(\p{L})\1{2,}/gu, '$1');
  return s;
}

const NORM_LEXICON = LEXICON.map((x) => ({ ...x, n: normalize(x.t), compact: normalize(x.t).replace(/[^\p{L}]/gu, '') }));
const AR_PREFIXES = ['وال', 'بال', 'لل', 'ال', 'و', 'ب', 'يا', 'ل', 'ف'];
const AR_SUFFIXES = ['ين', 'ات', 'ون', 'ها', 'هم', 'كم', 'ك', 'ه', 'ي'];

function tokenVariants(tok: string) {
  const out = new Set([tok, tok.replace(/(\p{L})\1+/gu, '$1')]);
  for (const p of AR_PREFIXES) if (tok.startsWith(p) && tok.length - p.length >= 2) out.add(tok.slice(p.length));
  for (const v of [...out]) for (const s of AR_SUFFIXES) if (v.endsWith(s) && v.length - s.length >= 2) out.add(v.slice(0, -s.length));
  return out;
}

export interface ModerationResult {
  shown: string;
  flagged: boolean;
  blocked: boolean;
  score: number;
  categories: Category[];
}

/** Optional hook for an external classifier. Not connected by default. */
export let externalClassifier: ((text: string) => Promise<{ score: number; categories: Category[] } | null>) | null = null;

export function moderateText(raw: string): ModerationResult {
  const text = raw.replace(/\s+/g, ' ').trim().slice(0, 200);
  const cats = new Set<Category>();
  let score = 0;
  const norm = normalize(text);
  const tokens = norm.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const compact = norm.replace(/[^\p{L}]/gu, '');
  const joined = ` ${tokens.join(' ')} `;
  const badTokenIdx = new Set<number>();

  for (const term of NORM_LEXICON) {
    let hit = false;
    if (term.n.includes(' ')) {
      hit = joined.includes(` ${term.n} `) || (term.compact.length >= 7 && compact.includes(term.compact));
    } else {
      tokens.forEach((tok, i) => {
        const match = term.n.length <= 2 ? tok === term.n || tok === 'يا' + term.n : tokenVariants(tok).has(term.n);
        if (match) {
          hit = true;
          badTokenIdx.add(i);
        }
      });
      // spaced-out / dotted evasion of longer words ("f.u.c.k", "ش ر م و ط")
      if (!hit && term.compact.length >= 4) {
        const singles = tokens.filter((t) => t.length === 1).join('');
        if (singles.includes(term.compact)) hit = true;
      }
    }
    if (hit) {
      cats.add(term.cat);
      score += term.sev;
    }
  }

  let shown = text;
  // personal information protection (players are often children)
  const phone = /(\+?\d[\d\s\-]{7,}\d)/g;
  const email = /[\w.+-]+@[\w-]+\.[\w.]+/g;
  if (phone.test(shown) || email.test(shown)) {
    cats.add('personal_info');
    score += 2;
    shown = shown.replace(phone, '[رقم محجوب]').replace(email, '[بريد محجوب]');
  }
  const link = /(https?:\/\/|www\.)\S+|\b\S+\.(com|net|org|io|gg|me|ly|xyz)\b/gi;
  if (link.test(shown)) {
    cats.add('link');
    score += 1;
    shown = shown.replace(link, '[رابط محذوف]');
  }
  const latin = text.replace(/[^A-Za-z]/g, '');
  if (latin.length >= 10 && latin === latin.toUpperCase()) {
    cats.add('shouting');
    shown = shown.toLowerCase();
  }
  if (/(.)\1{9,}/u.test(text)) {
    cats.add('spam');
    score += 1;
    shown = shown.replace(/(.)\1{9,}/gu, '$1$1$1');
  }

  // mask offending words in the displayed text
  if (badTokenIdx.size || [...cats].some((c) => ['profanity', 'insult', 'harassment', 'threat', 'hate'].includes(c))) {
    const words = shown.split(/(\s+)/);
    let wi = 0;
    shown = words
      .map((w) => {
        if (/^\s+$/.test(w)) return w;
        const idx = wi++;
        const n = normalize(w).replace(/[^\p{L}\p{N}]/gu, '');
        const bad = badTokenIdx.has(idx) || NORM_LEXICON.some((t) => !t.n.includes(' ') && t.n.length > 2 && n && tokenVariants(n).has(t.n));
        return bad ? '★'.repeat(Math.min(6, Math.max(3, w.length))) : w;
      })
      .join('');
    // multi-word harassment / threats are not shown at all
    if (cats.has('threat') || cats.has('harassment') || cats.has('hate')) shown = '⚠️ تم حجب هذه الرسالة لمخالفتها قواعد اللعب النظيف';
  }

  // anything other than shouting is logged for moderators; only score >= 2 counts as a violation
  const flagged = [...cats].some((c) => c !== 'shouting');
  return { shown, flagged, blocked: score >= 3, score, categories: [...cats] };
}

/** Per-user behavioural tracking (flood, duplicates, repeated violations). */
export class ChatGuard {
  private history = new Map<number, { times: number[]; last: string[]; violations: number[] }>();

  check(userId: number, text: string, now = Date.now()): { ok: boolean; reason?: string; spam?: boolean } {
    const h = this.history.get(userId) ?? { times: [], last: [], violations: [] };
    this.history.set(userId, h);
    h.times = h.times.filter((t) => now - t < 10_000);
    if (h.times.length >= 6) return { ok: false, reason: 'أنت ترسل بسرعة كبيرة، انتظر قليلاً', spam: true };
    const n = normalize(text);
    if (h.last.filter((x) => x === n).length >= 2) return { ok: false, reason: 'لا تكرر نفس الرسالة', spam: true };
    h.times.push(now);
    h.last = [...h.last.slice(-4), n];
    return { ok: true };
  }

  /** returns how many violations in the last 10 minutes */
  addViolation(userId: number, now = Date.now()) {
    const h = this.history.get(userId) ?? { times: [], last: [], violations: [] };
    this.history.set(userId, h);
    h.violations = [...h.violations.filter((t) => now - t < 600_000), now];
    return h.violations.length;
  }
}
