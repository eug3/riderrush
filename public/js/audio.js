/**
 * Lightweight procedural Web Audio synthesizer for Rider Rush.
 * Zero external audio assets; unlocks cleanly on first user interaction.
 */

export class SoundEffects {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  playTone(freq, duration, { type = 'sine', volume = 0.12, delay = 0, endFreq = null } = {}) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playNewOrder() {
    this.playTone(660, 0.11, { type: 'triangle', volume: 0.08 });
    this.playTone(880, 0.16, { type: 'triangle', volume: 0.08, delay: 0.08 });
  }

  playVipOrder() {
    const notes = [587.3, 739.9, 880, 1174.6];
    notes.forEach((f, i) => {
      this.playTone(f, 0.14, { type: 'triangle', volume: 0.1, delay: i * 0.06 });
    });
  }

  playSelect() {
    this.playTone(520, 0.06, { type: 'sine', volume: 0.07, endFreq: 620 });
  }

  playAccept() {
    this.playTone(440, 0.08, { type: 'triangle', volume: 0.1 });
    this.playTone(659.3, 0.12, { type: 'triangle', volume: 0.11, delay: 0.055 });
  }

  playPickup() {
    this.playTone(392, 0.08, { type: 'sine', volume: 0.11, endFreq: 523.3 });
    this.playTone(784, 0.11, { type: 'triangle', volume: 0.09, delay: 0.06 });
  }

  playDeliver(combo = 1) {
    const shift = Math.min(combo - 1, 8) * 35;
    this.playTone(523.3 + shift, 0.1, { type: 'triangle', volume: 0.12 });
    this.playTone(659.3 + shift, 0.11, { type: 'triangle', volume: 0.12, delay: 0.07 });
    this.playTone(1046.5 + shift, 0.18, { type: 'sine', volume: 0.11, delay: 0.14 });
  }

  playLate() {
    this.playTone(310, 0.16, { type: 'sawtooth', volume: 0.06, endFreq: 230 });
    this.playTone(220, 0.22, { type: 'sawtooth', volume: 0.05, delay: 0.14, endFreq: 175 });
  }

  playTurbo() {
    this.playTone(260, 0.28, { type: 'sawtooth', volume: 0.07, endFreq: 920 });
    this.playTone(520, 0.22, { type: 'triangle', volume: 0.08, delay: 0.08, endFreq: 1180 });
  }

  playRain() {
    this.playTone(740, 0.15, { type: 'sine', volume: 0.07, endFreq: 520 });
    this.playTone(587, 0.2, { type: 'sine', volume: 0.07, delay: 0.12, endFreq: 440 });
  }

  playGameOver() {
    const notes = [523.3, 659.3, 784, 1046.5];
    notes.forEach((f, idx) => {
      this.playTone(f, 0.24, { type: 'triangle', volume: 0.11, delay: idx * 0.1 });
    });
  }
}
