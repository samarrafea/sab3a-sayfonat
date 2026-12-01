import { DIFFICULTY, type Difficulty } from '@shared/index';

const DESC: Record<Difficulty, string> = {
  easy: 'مسافة رمي قصيرة — مناسب للصغار والمبتدئين.',
  medium: 'مسافة متوسطة — مثل ما كنا نلعبها بالدربونة.',
  hard: 'مسافة طويلة، رمية أقل دقة، وكل سيفونة لازم ترجع لمربعها برقمها!',
};

export function DifficultyPicker({ value, onChange }: { value: Difficulty; onChange: (d: Difficulty) => void }) {
  return (
    <div className="diff-grid">
      {(Object.keys(DIFFICULTY) as Difficulty[]).map((d) => (
        <button key={d} type="button" className={`diff-card ${value === d ? 'sel' : ''}`} onClick={() => onChange(d)}>
          <div className="diff-title">
            {DIFFICULTY[d].label} <small>{DIFFICULTY[d].labelEn}</small>
          </div>
          <div className="diff-track">
            <span className="diff-ball" />
            <span className="diff-line" style={{ width: `${(DIFFICULTY[d].distance / 600) * 100}%` }} />
            <span className="diff-stack" />
          </div>
          <div className="diff-dist">مسافة الرمي: {DIFFICULTY[d].distance / 40} خطوة</div>
          <p>{DESC[d]}</p>
        </button>
      ))}
    </div>
  );
}

/** Small SVG of the seven chalk squares. */
export function ChalkGrid({ size = 160 }: { size?: number }) {
  const s = 40;
  const g = 6;
  const sq = (x: number, y: number, n: number) => (
    <g key={n}>
      <rect x={x} y={y} width={s} height={s} fill="none" stroke="#f6f1e1" strokeWidth={3} strokeDasharray="30 2 8 2" rx={2} />
      <text x={x + s / 2} y={y + s / 2 + 6} textAnchor="middle" fill="#f6f1e1" fontSize={18} fontFamily="Cairo">
        {n}
      </text>
    </g>
  );
  const W = 3 * s + 2 * g;
  return (
    <svg viewBox={`-6 -6 ${W + 12} ${3 * s + 2 * g + 12}`} width={size} className="chalk-grid" aria-label="المربعات السبعة">
      {sq(s + g, 0, 1)}
      {[0, 1, 2].map((i) => sq(i * (s + g), s + g, 2 + i))}
      {[0, 1, 2].map((i) => sq(i * (s + g), 2 * (s + g), 5 + i))}
    </svg>
  );
}
