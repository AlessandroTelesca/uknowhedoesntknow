import type { MapSound, SoundKit } from '../types';
import { clatterAt, clatterHits } from './events';

/**
 * A quiet studio bed: the air handling (filtered noise plus a low mains hum), and now and then
 * something clattering in a dark corner of the hall. The clatter comes from the shared clock, so
 * everyone hears it at the same moment. Both stop with the supply.
 */
export function studioSound(kit: SoundKit, seed: number): MapSound {
  const { ctx } = kit;
  const src = new AudioBufferSourceNode(ctx, { buffer: kit.noise, loop: true });
  src.start();

  // Air conditioning: low-passed, slightly breathing noise.
  const air = new GainNode(ctx, { gain: 0 });
  src.connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 520 })).connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: 90 })).connect(air).connect(kit.bed);

  // Mains hum of the lamps and the video wall's power supplies.
  const hum = new GainNode(ctx, { gain: 0 });
  const humLp = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 260 });
  humLp.connect(hum).connect(kit.bed);
  for (const [f, g] of [
    [50, 1],
    [100, 0.45],
  ] as const) {
    const o = new OscillatorNode(ctx, { type: 'sine', frequency: f });
    o.connect(new GainNode(ctx, { gain: g })).connect(humLp);
    o.start();
  }

  // One knock of the clatter: a short band-passed noise burst.
  const knock = (at: number, freq: number) => {
    const g = new GainNode(ctx, { gain: 0.05 });
    g.gain.setValueAtTime(0.05, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.14);
    kit.burst(at, 0.15).connect(new BiquadFilterNode(ctx, { type: 'bandpass', frequency: freq, Q: 2.5 })).connect(g).connect(kit.out);
  };

  let lastClatter: number | null = null;
  return {
    update(t, power) {
      const now = ctx.currentTime;
      const on = power > 0.5 ? 1 : 0;
      air.gain.setTargetAtTime(0.012 * (0.9 + 0.1 * Math.sin(t * 0.37)) * (0.4 + 0.6 * on), now, 0.5);
      hum.gain.setTargetAtTime(0.008 * on, now, on ? 0.6 : 0.1);

      const c = clatterAt(t, seed);
      if (c && c.id !== lastClatter) {
        lastClatter = c.id;
        // Only when the moment is fresh (not after a tab was asleep).
        if (c.ph < 0.5) for (const [k, hit] of clatterHits(c.id, seed).entries()) if (hit > c.ph) knock(now + hit - c.ph, 900 + 500 * ((k * 7) % 5));
      }
    },
  };
}
