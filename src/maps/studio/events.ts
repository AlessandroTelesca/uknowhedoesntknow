import { hash01 } from '../../core/rng';
import { CLATTER } from './config';

/** One clatter somewhere in the dark corners of the hall: `id` is the window, `ph` seconds since it started. */
export interface Clatter {
  id: number;
  ph: number;
}

/** The clatter running at clock time `t`, or null. Pure in `(t, seed)`: every peer hears it at the same moment. */
export function clatterAt(t: number, seed: number): Clatter | null {
  const idx = Math.floor(t / CLATTER.windowS);
  if (hash01(seed, idx, 61) >= CLATTER.chance) return null;
  const start = hash01(seed, idx, 62) * (CLATTER.windowS - CLATTER.durS);
  const ph = t - idx * CLATTER.windowS - start;
  return ph >= 0 && ph <= CLATTER.durS ? { id: idx, ph } : null;
}

/** Offsets (seconds after the clatter starts) of its knocks: three to five, shortening intervals. */
export function clatterHits(id: number, seed: number): number[] {
  const n = 3 + Math.floor(hash01(seed, id, 63) * 3);
  const out: number[] = [];
  let at = 0;
  for (let i = 0; i < n; i++) {
    out.push(at);
    at += (0.5 - 0.08 * i) * (0.6 + 0.8 * hash01(seed, id, 64 + i));
  }
  return out;
}
