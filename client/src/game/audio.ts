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
}

export const sfx = new Sfx();
