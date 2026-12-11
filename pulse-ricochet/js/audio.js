// ==========================================================================
// PULSE RICOCHET: Web Audio API Procedural Sound Synthesizer
// Zero external audio files required!
// ==========================================================================
(function(global) {
  'use strict';

  // Pentatonic scale frequencies (C5..G6) for rising combo pitch!
  const COMBO_NOTES = [523.25, 587.33, 659.25, 783.99, 880.00, 1046.50, 1174.66, 1318.51, 1567.98];

  class SoundManager {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.volume = 0.45;
    }

    _ensureCtx() {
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
      this.muted = !!muted;
    }

    _panFromDelta(dx = 0) {
      const pan = Math.max(-0.85, Math.min(0.85, dx / 700));
      return pan;
    }

    _playTone({ freq = 440, endFreq = null, type = 'sine', duration = 0.12, gain = 0.25, pan = 0 }) {
      const ctx = this._ensureCtx();
      if (!ctx) return;

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      }

      const finalGain = Math.max(0.001, gain * this.volume);
      gainNode.gain.setValueAtTime(finalGain, now);
      gainNode.gain.exponentialRampToValueAtTime(0.001, now + duration);

      if (ctx.createStereoPanner) {
        const panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(pan, now);
        osc.connect(gainNode);
        gainNode.connect(panner);
        panner.connect(ctx.destination);
      } else {
        osc.connect(gainNode);
        gainNode.connect(ctx.destination);
      }

      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    playClick() {
      this._playTone({ freq: 720, endFreq: 960, type: 'triangle', duration: 0.06, gain: 0.18 });
    }

    playShoot(power = 0.8, dx = 0) {
      const base = 180 + power * 120;
      this._playTone({
        freq: base,
        endFreq: base * 2.4,
        type: 'sawtooth',
        duration: 0.14,
        gain: 0.24,
        pan: this._panFromDelta(dx)
      });
    }

    playBounce(bounces = 1, dx = 0) {
      const note = COMBO_NOTES[Math.min(bounces - 1, COMBO_NOTES.length - 1)] || 523.25;
      this._playTone({
        freq: note * 0.75,
        endFreq: note,
        type: 'sine',
        duration: 0.09,
        gain: 0.22,
        pan: this._panFromDelta(dx)
      });
    }

    playHit(combo = 0, dx = 0) {
      const note = COMBO_NOTES[Math.min(combo, COMBO_NOTES.length - 1)];
      this._playTone({
        freq: note,
        endFreq: note * 1.15,
        type: 'triangle',
        duration: 0.11,
        gain: 0.28,
        pan: this._panFromDelta(dx)
      });
    }

    playShockwave(dx = 0) {
      this._playTone({
        freq: 160,
        endFreq: 42,
        type: 'sawtooth',
        duration: 0.26,
        gain: 0.32,
        pan: this._panFromDelta(dx)
      });
    }

    playKill(dx = 0) {
      const pan = this._panFromDelta(dx);
      this._playTone({ freq: 523.25, endFreq: 783.99, type: 'square', duration: 0.14, gain: 0.2, pan });
      setTimeout(() => {
        this._playTone({ freq: 1046.5, endFreq: 1318.5, type: 'sine', duration: 0.16, gain: 0.22, pan });
      }, 45);
    }

    playLevelUp() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((f, idx) => {
        setTimeout(() => {
          this._playTone({ freq: f, type: 'triangle', duration: 0.18, gain: 0.25 });
        }, idx * 70);
      });
    }

    playWaveStart(isBoss = false) {
      const f1 = isBoss ? 140 : 330;
      const f2 = isBoss ? 95 : 495;
      this._playTone({ freq: f1, endFreq: f2, type: isBoss ? 'sawtooth' : 'triangle', duration: 0.35, gain: 0.28 });
    }
  }

  global.soundManager = new SoundManager();
})(typeof window !== 'undefined' ? window : globalThis);
