export interface Settings {
  view: '3d' | '2d';
  cam: 'tpp' | 'fpp';
  sens: number;
  invertY: boolean;
  quality: 'high' | 'low';
}

const KEY = 'sab3a.settings';

export function loadSettings(): Settings {
  const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  const def: Settings = { view: '3d', cam: 'tpp', sens: 1, invertY: false, quality: coarse ? 'low' : 'high' };
  try {
    return { ...def, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return def;
  }
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
}
