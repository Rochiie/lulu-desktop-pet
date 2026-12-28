// Lulu's sounds, made on the spot (no sound files). Only the ball's squeak so
// far. The sound system is opened for a squeak and closed again soon after,
// so it costs nothing while she is quiet.
(function (root) {
  'use strict';

  const CLOSE_AFTER_MS = 3000;
  // Pitch of the squeak over time: [seconds, Hz]. Up as the ball is squeezed,
  // a short breath, then a smaller, lower squeak as it fills again.
  const SQUEEZE = [[0, 950], [0.05, 1750], [0.13, 1450]];
  const REFILL = [[0.17, 1250], [0.22, 1050], [0.27, 800]];
  const PEAK = 0.35; // loudness at full volume, well below clipping

  function chirp(ctx, out, at, points, level) {
    const start = at + points[0][0];
    const end = at + points[points.length - 1][0];
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(level, start + 0.012);
    gain.gain.setValueAtTime(level, end - 0.04);
    gain.gain.linearRampToValueAtTime(0, end);
    gain.connect(out);
    // A soft tone plus a little of the octave above: rubbery, not a beep.
    for (const [type, times, share] of [['triangle', 1, 0.8], ['sine', 2, 0.2]]) {
      const osc = ctx.createOscillator();
      const mix = ctx.createGain();
      osc.type = type;
      mix.gain.value = share;
      points.forEach(([t, hz], i) => {
        if (i === 0) osc.frequency.setValueAtTime(hz * times, at + t);
        else osc.frequency.exponentialRampToValueAtTime(hz * times, at + t);
      });
      osc.connect(mix).connect(gain);
      osc.start(start);
      osc.stop(end);
    }
  }

  // Schedules one squeak on an audio context. volume: 0 to 1.
  function squeak(ctx, volume, at = ctx.currentTime) {
    chirp(ctx, ctx.destination, at, SQUEEZE, PEAK * volume);
    chirp(ctx, ctx.destination, at, REFILL, PEAK * volume * 0.5);
  }

  class Sound {
    // onError: (err) => void; a sound that cannot play never stops Lulu.
    constructor({ onError }) {
      this.onError = onError;
      this.volume = 0;
      this.ctx = null;
      this.timer = null;
    }

    // volume: 0 to 1; 0 is silent.
    setVolume(volume) {
      this.volume = volume;
    }

    squeak() {
      if (!(this.volume > 0)) return;
      try {
        if (!this.ctx) this.ctx = new AudioContext();
        squeak(this.ctx, this.volume);
      } catch (err) {
        this.onError(err);
      }
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.close(), CLOSE_AFTER_MS);
    }

    close() {
      const { ctx } = this;
      this.ctx = null;
      if (ctx) ctx.close().catch((err) => this.onError(err));
    }
  }

  root.LuluSound = { Sound, squeak };
})(self);
