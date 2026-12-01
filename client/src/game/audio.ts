/**
 * All sounds are synthesised live with the Web Audio API — no recorded or
 * copyrighted audio is used.
 */
import type { SoundName } from '@shared/index';

class Sfx {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  ambience: { stop: () => void } | null = null;
  muted = false;
  volume = 0.7;

  constructor() {
    try {
      this.muted = localStorage.getItem('sab3a.muted') === '1';
    } catch {}
  }

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  setMuted(m: boolean) {
    this.muted = m;
    try {
      localStorage.setItem('sab3a.muted', m ? '1' : '0');
    } catch {}
    if (this.master) this.master.gain.value = m ? 0 : this.volume;
  }

  private noiseBuffer(seconds: number) {
    const ctx = this.ctx!;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  private tone(freq: number, dur: number, type: OscillatorType, gain: number, when = 0, slideTo?: number, pan = 0) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(p).connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(dur: number, gain: number, filter: BiquadFilterType, freq: number, when = 0, q = 1, pan = 0, sweepTo?: number) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(dur + 0.05);
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    src.connect(f).connect(g).connect(p).connect(this.master!);
    src.start(t);
  }

  play(name: SoundName | 'step' | 'win' | 'lose' | 'click' | 'tick', x?: number) {
    const ctx = this.ensure();
    if (!ctx || this.muted) return;
    const pan = x === undefined ? 0 : Math.max(-0.8, Math.min(0.8, (x - 800) / 900));
    switch (name) {
      case 'bounce':
        this.tone(140, 0.12, 'sine', 0.5, 0, 70, pan);
        this.noise(0.05, 0.25, 'lowpass', 900, 0, 1, pan);
        break;
      case 'throw':
        this.noise(0.25, 0.35, 'bandpass', 600, 0, 1.2, pan, 2400);
        break;
      case 'swish':
        this.noise(0.35, 0.18, 'bandpass', 1800, 0, 2, pan, 600);
        break;
      case 'capsFall':
        for (let i = 0; i < 9; i++) {
          const w = i * 0.035 + Math.random() * 0.05;
          this.tone(2400 + Math.random() * 2400, 0.09, 'triangle', 0.18, w, undefined, pan);
          this.tone(5200 + Math.random() * 1600, 0.05, 'sine', 0.08, w, undefined, pan);
        }
        this.noise(0.25, 0.2, 'highpass', 3000, 0, 1, pan);
        break;
      case 'capClink':
        this.tone(3200 + Math.random() * 1500, 0.07, 'triangle', 0.16, 0, undefined, pan);
        break;
      case 'place':
        this.tone(2800, 0.08, 'triangle', 0.2, 0, undefined, pan);
        this.tone(660, 0.18, 'sine', 0.25, 0.04, 990, pan);
        break;
      case 'hit':
        this.tone(220, 0.18, 'square', 0.18, 0, 90, pan);
        this.noise(0.12, 0.35, 'lowpass', 1200, 0, 1, pan);
        this.tone(520, 0.25, 'sawtooth', 0.08, 0.05, 260, pan);
        break;
      case 'catch':
        this.tone(300, 0.08, 'sine', 0.35, 0, 160, pan);
        this.noise(0.04, 0.2, 'lowpass', 700, 0, 1, pan);
        break;
      case 'whistle':
        this.tone(1900, 0.18, 'sine', 0.14, 0, 2100);
        this.tone(1900, 0.32, 'sine', 0.14, 0.22, 2300);
        break;
      case 'step':
        this.noise(0.05, 0.06, 'bandpass', 500 + Math.random() * 300, 0, 3, pan);
        break;
      case 'click':
        this.tone(900, 0.04, 'square', 0.06);
        break;
      case 'tick':
        this.tone(1200, 0.05, 'sine', 0.1);
        break;
      case 'win': {
        // a cheerful phrase in maqam Ajam (major-like)
        const notes = [523, 587, 659, 698, 784, 880, 1046];
        notes.forEach((n, i) => this.tone(n, 0.22, 'triangle', 0.22, i * 0.11));
        this.tone(1046, 0.6, 'triangle', 0.22, 0.85);
        break;
      }
      case 'lose': {
        // descending phrase hinting at maqam Bayati (neutral 2nd)
        const notes = [587, 554, 523, 494, 440];
        notes.forEach((n, i) => this.tone(n, 0.3, 'sine', 0.2, i * 0.18));
        break;
      }
    }
  }

  /** Neighbourhood ambience: distant traffic hum, wind, sparrows and kids far away. */
  startAmbience() {
    const ctx = this.ensure();
    if (!ctx || this.ambience) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(4);
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 380;
    const g = ctx.createGain();
    g.gain.value = 0.05;
    src.connect(lp).connect(g).connect(this.master!);
    src.start();
    let alive = true;
    const chirp = () => {
      if (!alive) return;
      if (!this.muted && this.ctx) {
        const r = Math.random();
        if (r < 0.55) {
          // sparrow
          const base = 3200 + Math.random() * 1500;
          const n = 2 + Math.floor(Math.random() * 4);
          for (let i = 0; i < n; i++) this.tone(base + Math.random() * 600, 0.06, 'sine', 0.025, i * 0.09, base * 1.3, (Math.random() - 0.5) * 1.6);
        } else if (r < 0.8) {
          // kids playing far away: soft vowel-like formant bursts
          for (let i = 0; i < 3; i++) this.noise(0.18, 0.02, 'bandpass', 700 + Math.random() * 600, i * 0.22, 6, (Math.random() - 0.5) * 1.4);
        } else {
          // an old car passing on the main road
          this.noise(2.5, 0.03, 'lowpass', 200, 0, 1, Math.random() - 0.5, 500);
        }
      }
      setTimeout(chirp, 1500 + Math.random() * 3500);
    };
    setTimeout(chirp, 800);
    this.ambience = {
      stop: () => {
        alive = false;
        try {
          src.stop();
        } catch {}
        this.ambience = null;
      },
    };
  }

  stopAmbience() {
    this.ambience?.stop();
  }

  /** chalk scraping on rough asphalt — short filtered noise grains */
  chalk(intensity = 1) {
    const ctx = this.ensure();
    if (!ctx || this.muted) return;
    this.noise(0.07 + Math.random() * 0.05, 0.05 * intensity, 'bandpass', 2600 + Math.random() * 1800, 0, 4, (Math.random() - 0.5) * 0.3);
    this.noise(0.05, 0.03 * intensity, 'highpass', 5000, 0.02, 1);
  }

  /** soft vocal-ish murmur of kids gathering */
  chatter() {
    const ctx = this.ensure();
    if (!ctx || this.muted) return;
    for (let i = 0; i < 3; i++) this.noise(0.14, 0.03, 'bandpass', 600 + Math.random() * 900, i * 0.16, 7, (Math.random() - 0.5) * 1.2);
  }

  // ------------------------------------------------------------ music
  private plucks = new Map<number, AudioBuffer>();
  private musicNodes: AudioScheduledSourceNode[] = [];
  private musicGain: GainNode | null = null;

  /** Karplus–Strong plucked string (an oud-like timbre), cached per pitch. */
  private pluckBuffer(freq: number) {
    const key = Math.round(freq * 10);
    const hit = this.plucks.get(key);
    if (hit) return hit;
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 1.8);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const period = Math.max(2, Math.round(sr / freq));
    const ring = new Float32Array(period);
    for (let i = 0; i < period; i++) ring[i] = Math.random() * 2 - 1;
    let idx = 0;
    for (let i = 0; i < len; i++) {
      const next = (idx + 1) % period;
      const v = (ring[idx] + ring[next]) * 0.5 * 0.996;
      d[i] = ring[idx];
      ring[idx] = v;
      idx = next;
    }
    this.plucks.set(key, buf);
    return buf;
  }

  /**
   * A gentle nostalgic phrase in maqam Bayati on D (with its neutral second),
   * plucked and lightly accompanied by a frame drum. `offset` lets late joiners
   * start mid-way so everybody hears the same moment.
   */
  startIntroMusic(offset = 0, length = 28) {
    const ctx = this.ensure();
    if (!ctx) return;
    this.stopMusic();
    const g = ctx.createGain();
    g.gain.value = 0.55;
    g.connect(this.master!);
    this.musicGain = g;
    const D = 146.83;
    // Bayati: D, E½♭, F, G, A, B♭, C, D  (E half-flat ≈ 3/4 tone above D)
    const scale = [0, 1.5, 3, 5, 7, 8, 10, 12, 13.5, 15];
    const f = (deg: number, oct = 0) => D * Math.pow(2, (scale[deg] + oct * 12) / 12);
    // [time, degree, octave, gain]
    const phrase: [number, number, number, number][] = [
      [0.0, 4, 0, 0.5], [0.6, 3, 0, 0.4], [1.0, 2, 0, 0.45], [1.6, 1, 0, 0.4], [2.4, 0, 0, 0.55],
      [3.6, 2, 0, 0.4], [4.0, 3, 0, 0.4], [4.4, 4, 0, 0.5], [5.2, 5, 0, 0.45], [5.6, 4, 0, 0.4], [6.4, 3, 0, 0.5],
      [7.6, 4, 0, 0.45], [8.0, 6, 0, 0.45], [8.4, 5, 0, 0.4], [8.8, 4, 0, 0.45], [9.6, 2, 0, 0.4], [10.0, 1, 0, 0.4], [10.8, 0, 0, 0.55],
    ];
    const notes: [number, number, number][] = [];
    for (let rep = 0; rep * 12 < length; rep++) {
      for (const [t, deg, oct, gain] of phrase) notes.push([rep * 12 + t, f(deg, oct + (rep === 1 ? 1 : 0) * (deg < 3 ? 1 : 0)), gain]);
      // drone on the tonic
      notes.push([rep * 12, D / 2, 0.35]);
      notes.push([rep * 12 + 6, D / 2, 0.3]);
    }
    const now = ctx.currentTime;
    for (const [t, freq, gain] of notes) {
      if (t < offset - 0.05 || t > length) continue;
      const src = ctx.createBufferSource();
      src.buffer = this.pluckBuffer(freq);
      const ng = ctx.createGain();
      ng.gain.value = gain * 0.6;
      src.connect(ng).connect(g);
      src.start(now + (t - offset));
      this.musicNodes.push(src);
    }
    // frame drum (دف) from the title onwards: dum . tak tak
    for (let t = 20; t < length; t += 1.2) {
      if (t < offset) continue;
      this.drum(now + (t - offset), 90, 0.35);
      this.drum(now + (t - offset) + 0.6, 220, 0.15);
      this.drum(now + (t - offset) + 0.9, 220, 0.12);
    }
    // fade out at the end
    g.gain.setValueAtTime(0.55, now + Math.max(0, length - offset - 1.5));
    g.gain.linearRampToValueAtTime(0.0001, now + Math.max(0.1, length - offset));
  }

  private drum(at: number, freq: number, gain: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const gn = ctx.createGain();
    o.frequency.setValueAtTime(freq, at);
    o.frequency.exponentialRampToValueAtTime(freq * 0.5, at + 0.15);
    gn.gain.setValueAtTime(0.0001, at);
    gn.gain.exponentialRampToValueAtTime(gain, at + 0.005);
    gn.gain.exponentialRampToValueAtTime(0.0001, at + 0.25);
    o.connect(gn).connect(this.musicGain!);
    o.start(at);
    o.stop(at + 0.3);
    this.musicNodes.push(o);
  }

  stopMusic() {
    for (const n of this.musicNodes) {
      try {
        n.stop();
      } catch {}
    }
    this.musicNodes = [];
    this.musicGain?.disconnect();
    this.musicGain = null;
  }

  /** a rising sting for team introductions / match start */
  sting() {
    const ctx = this.ensure();
    if (!ctx || this.muted) return;
    [293.66, 349.23, 440, 587.33].forEach((f, i) => this.tone(f, 0.5, 'triangle', 0.12, i * 0.07));
    this.noise(0.6, 0.08, 'highpass', 3000, 0, 1, 0, 9000);
  }
}

export const sfx = new Sfx();
