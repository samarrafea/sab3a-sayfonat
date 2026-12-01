import { ACCENT_COLORS, HAIR_COLORS, SKIN_TONES, type Avatar as AvatarT } from '@shared/index';
import { Avatar } from './Avatar';

const STYLES = ['شعر قصير', 'شعر مجعّد', 'عرقچين', 'شعر طويل'];

export function AvatarEditor({ value, onChange }: { value: AvatarT; onChange: (a: AvatarT) => void }) {
  const row = (label: string, colors: string[], key: keyof AvatarT) => (
    <div className="swatch-row">
      <span>{label}</span>
      <div className="swatches">
        {colors.map((c, i) => (
          <button
            type="button"
            key={i}
            className={`swatch ${value[key] === i ? 'sel' : ''}`}
            style={{ background: c }}
            onClick={() => onChange({ ...value, [key]: i })}
            aria-label={`${label} ${i + 1}`}
          />
        ))}
      </div>
    </div>
  );
  return (
    <div className="avatar-editor">
      <div className="avatar-preview">
        <Avatar avatar={value} size={110} team="A" />
        <Avatar avatar={value} size={110} team="B" />
      </div>
      <div>
        {row('لون البشرة', SKIN_TONES, 'skin')}
        {row('لون الشعر', HAIR_COLORS, 'hair')}
        <div className="swatch-row">
          <span>التسريحة</span>
          <div className="swatches">
            {STYLES.map((s, i) => (
              <button type="button" key={i} className={`chip ${value.style === i ? 'sel' : ''}`} onClick={() => onChange({ ...value, style: i })}>
                {s}
              </button>
            ))}
          </div>
        </div>
        {row('لون الحذاء', ACCENT_COLORS, 'accent')}
      </div>
    </div>
  );
}
