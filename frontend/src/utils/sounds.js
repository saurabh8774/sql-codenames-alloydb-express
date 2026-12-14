/** Pure Web Audio API arcade sound synthesizer (zero external audio files). */

let _ctx = null;

function getCtx() {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!_ctx) _ctx = new AudioCtx();
  if (_ctx.state === 'suspended') _ctx.resume().catch(() => {});
  return _ctx;
}

function tone(freq, duration = 0.14, type = 'sine', gainVal = 0.12, delay = 0) {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export const sfx = {
  lockClue(muted) {
    if (muted) return;
    tone(440, 0.09, 'triangle', 0.11, 0);
    tone(660, 0.14, 'triangle', 0.12, 0.07);
  },
  hit(muted, streak = 1) {
    if (muted) return;
    const boost = Math.min(streak - 1, 5) * 55;
    tone(523 + boost, 0.11, 'triangle', 0.13, 0);
    tone(659 + boost, 0.12, 'triangle', 0.13, 0.07);
    tone(784 + boost, 0.2, 'sine', 0.14, 0.14);
  },
  neutral(muted) {
    if (muted) return;
    tone(310, 0.14, 'sine', 0.09, 0);
    tone(260, 0.18, 'sine', 0.08, 0.1);
  },
  opponent(muted) {
    if (muted) return;
    tone(280, 0.14, 'sawtooth', 0.08, 0);
    tone(210, 0.22, 'sawtooth', 0.09, 0.11);
  },
  assassin(muted) {
    if (muted) return;
    tone(190, 0.22, 'sawtooth', 0.14, 0);
    tone(155, 0.26, 'sawtooth', 0.14, 0.16);
    tone(110, 0.45, 'sawtooth', 0.15, 0.34);
  },
  powerup(muted) {
    if (muted) return;
    tone(587, 0.08, 'sine', 0.11, 0);
    tone(880, 0.1, 'sine', 0.12, 0.06);
    tone(1174, 0.18, 'triangle', 0.12, 0.12);
  },
  victory(muted) {
    if (muted) return;
    [523, 659, 784, 1046].forEach((f, idx) => {
      tone(f, idx === 3 ? 0.38 : 0.14, 'triangle', 0.13, idx * 0.1);
    });
  },
  tick(muted) {
    if (muted) return;
    tone(880, 0.04, 'square', 0.04, 0);
  },
};
