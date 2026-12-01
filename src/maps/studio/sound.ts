import { smoothstep } from '../../core/motion';
import type { MapSound, SoundKit } from '../types';
import { EVENTS } from './config';
import { applauseAt, clatterAt, clatterHits, squeakAt } from './events';

/**
 * The studio's sound: air handling, mains hum and the faint hiss of the PA and the floor monitors
 * on `bed`; on `out` the distant clatter of a stagehand, canned applause with the APPLAUS sign, a
 * dolly squeak, and a second relay clunk when the house light comes back after a fuse trip (the
 * kit already clunks when the supply drops). All of it from the shared clock, so everyone hears it
 * at the same moment; all of it stops with the supply or with the map.
 */
export function studioSound(kit: SoundKit, seed: number): MapSound {
  const { ctx } = kit;
  const src = new AudioBufferSourceNode(ctx, { buffer: kit.noise, loop: true });
  src.start();

  // Air conditioning: low-passed, slightly breathing noise.
  const air = new GainNode(ctx, { gain: 0 });
  src.connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 520 })).connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: 90 })).connect(air).connect(kit.bed);

  // The PA and the monitors: a thin high hiss that goes with the supply.
  const hiss = new GainNode(ctx, { gain: 0 });
  src.connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: 5200 })).connect(hiss).connect(kit.bed);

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

  // Canned applause: band-passed noise whose level is chopped by two slow oscillators (the hands) under an envelope.
  const hands = new GainNode(ctx, { gain: 0.55 });
  const env = new GainNode(ctx, { gain: 0 });
  src.connect(new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 2300, Q: 0.5 })).connect(hands).connect(env).connect(kit.out);
  for (const f of [7.3, 11.1]) {
    const lfo = new OscillatorNode(ctx, { type: 'sine', frequency: f });
    lfo.connect(new GainNode(ctx, { gain: 0.25 })).connect(hands.gain);
    lfo.start();
  }

  // One knock of the clatter: a short band-passed noise burst.
  const knock = (at: number, freq: number) => {
    const g = new GainNode(ctx, { gain: 0.05 });
    g.gain.setValueAtTime(0.05, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.14);
    kit.burst(at, 0.15).connect(new BiquadFilterNode(ctx, { type: 'bandpass', frequency: freq, Q: 2.5 })).connect(g).connect(kit.out);
  };

  // A dolly wheel squeaking: a gliding tone with a wobble.
  const squeak = (at: number) => {
    const o = new OscillatorNode(ctx, { type: 'triangle', frequency: 1500 });
    o.frequency.setValueAtTime(1500, at);
    o.frequency.linearRampToValueAtTime(1180, at + 0.9);
    const wob = new OscillatorNode(ctx, { type: 'sine', frequency: 9 });
    wob.connect(new GainNode(ctx, { gain: 60 })).connect(o.frequency);
    const g = new GainNode(ctx, { gain: 0 });
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(0.012, at + 0.15);
    g.gain.linearRampToValueAtTime(0, at + 0.9);
    o.connect(new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 1400, Q: 4 })).connect(g).connect(kit.out);
    o.start(at);
    wob.start(at);
    o.stop(at + 1);
    wob.stop(at + 1);
  };

  let lastClatter: number | null = null;
  let lastSqueak: number | null = null;
  // Clock time the supply was last below half: the house light's relay clicks in a little after the lights are back.
  let downAt: number | null = null;
  return {
    update(t, power) {
      const now = ctx.currentTime;
      const on = power > 0.5 ? 1 : 0;
      air.gain.setTargetAtTime(0.012 * (0.9 + 0.1 * Math.sin(t * 0.37)) * (0.4 + 0.6 * on), now, 0.5);
      hum.gain.setTargetAtTime(0.008 * on, now, on ? 0.6 : 0.1);
      hiss.gain.setTargetAtTime(0.0035 * on * (0.85 + 0.15 * Math.sin(t * 0.9)), now, 0.4);

      // Applause: swells in, holds, dies away; gone with the supply.
      const ap = applauseAt(t, seed);
      const lvl = ap ? smoothstep(0, 0.6, ap.ph) * (1 - smoothstep(EVENTS.applause.durS - 1.8, EVENTS.applause.durS, ap.ph)) : 0;
      env.gain.setTargetAtTime(0.05 * lvl * on, now, 0.15);

      const c = clatterAt(t, seed);
      if (c && c.id !== lastClatter) {
        lastClatter = c.id;
        // Only when the moment is fresh (not after a tab was asleep).
        if (c.ph < 0.5) for (const [k, hit] of clatterHits(c.id, seed).entries()) if (hit > c.ph) knock(now + hit - c.ph, 900 + 500 * ((k * 7) % 5));
      }
      const sq = squeakAt(t, seed);
      if (sq && sq.id !== lastSqueak) {
        lastSqueak = sq.id;
        if (sq.ph < 0.5 && on) squeak(now);
      }

      if (power < 0.5) downAt = t;
      else if (downAt !== null && t - downAt > EVENTS.restore.houseS + 0.2) {
        downAt = null;
        kit.clunk(0.09);
      }
    },
  };
}
