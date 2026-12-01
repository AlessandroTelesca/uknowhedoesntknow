import { coachPower, flick, smoothstep, type BlackoutWindow } from '../../core/motion';
import { hash01 } from '../../core/rng';
import { CLATTER, EVENTS, WALL } from './config';

// Everything that happens in the studio, as pure functions of clock and seed: every client shows
// the same wall programme, the same glitch and the same dying letter at the same moment.

// --- The clatter -------------------------------------------------------------------------------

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

// --- Hashed one-off events ---------------------------------------------------------------------

/** One event of at most `durS` per window with the given chance, at a hashed start; null outside it. */
function windowed(t: number, seed: number, w: { windowS: number; chance: number; durS: number }, salt: number): { id: number; ph: number } | null {
  const id = Math.floor(t / w.windowS);
  if (hash01(seed, id, salt) >= w.chance) return null;
  const start = 1 + hash01(seed, id, salt + 1) * (w.windowS - w.durS - 2);
  const ph = t - id * w.windowS - start;
  return ph >= 0 && ph <= w.durS ? { id, ph } : null;
}

export interface Glitch {
  id: number;
  ph: number;
  /** Vertical position of the shifted band (0 top .. 1 bottom), its height and its sideways shift, in wall widths. */
  y: number;
  h: number;
  shift: number;
}

/** The wall's glitch: a horizontal band shifted sideways for 0.2 s ("Bildausfall"). */
export function glitchAt(t: number, seed: number): Glitch | null {
  const g = windowed(t, seed, EVENTS.glitch, 701);
  if (!g) return null;
  const sign = hash01(seed, g.id, 703) < 0.5 ? -1 : 1;
  return { ...g, y: 0.1 + hash01(seed, g.id, 704) * 0.7, h: 0.05 + hash01(seed, g.id, 705) * 0.12, shift: sign * (0.02 + hash01(seed, g.id, 706) * 0.05) };
}

/** Canned applause (the sign blinks, the track plays), or null. */
export const applauseAt = (t: number, seed: number) => windowed(t, seed, EVENTS.applause, 711);

/** A dolly squeak, sound only. */
export const squeakAt = (t: number, seed: number) => windowed(t, seed, EVENTS.squeak, 721);

/** The APPLAUS sign during applause: on and off at 2 Hz, lit steadily outside it. Reduced flicker keeps it lit. */
export function applauseSign(t: number, seed: number, steady: boolean): number {
  const a = applauseAt(t, seed);
  if (!a || steady) return a ? 1 : 0.18;
  return Math.floor(a.ph * 4) % 2 === 0 ? 1 : 0.2;
}

export interface Tension {
  /** 0..1 how deep the tint is. */
  k: number;
  /** Blue or red. */
  hue: 'blue' | 'red';
}

/** Tension peaks: the contestant wash tints deep blue or red for a few seconds. */
export function tensionAt(t: number, seed: number): Tension | null {
  const a = windowed(t, seed, EVENTS.tension, 731);
  if (!a) return null;
  const k = smoothstep(0, 1.2, a.ph) * (1 - smoothstep(EVENTS.tension.durS - 1.5, EVENTS.tension.durS, a.ph));
  return { k, hue: hash01(seed, a.id, 733) < 0.5 ? 'blue' : 'red' };
}

// --- The wall programme ------------------------------------------------------------------------

/** The five programmes of the wall: blue cubes, light streams, red facets, ring countdown, tile board. */
export const THEMES = 5;

export interface Theme {
  id: number;
  /** Seconds into this programme and until it ends. */
  ph: number;
  left: number;
  /** Window index and the programme before it (for the light colour cross-fade). */
  idx: number;
  prev: number;
}

/** The programmes of a block of `THEMES` windows: a hashed shuffle, so each one comes round before any repeats. */
function themeBlock(block: number, seed: number): number[] {
  const p = [0, 1, 2, 3, 4];
  for (let i = THEMES - 1; i > 0; i--) {
    const j = Math.floor(hash01(seed, block, 741 + i) * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  return p;
}

function themeOf(idx: number, seed: number): number {
  const block = Math.floor(idx / THEMES);
  const p = themeBlock(block, seed);
  // Never the same programme twice in a row across blocks (the last of a block never moves).
  if (p[0] === themeBlock(block - 1, seed)[THEMES - 1]) [p[0], p[1]] = [p[1], p[0]];
  return p[idx - block * THEMES];
}

/** Which programme the wall shows at `t`; a fresh one every `WALL.themeS` seconds. */
export function wallTheme(t: number, seed: number): Theme {
  const idx = Math.floor(t / WALL.themeS);
  const ph = t - idx * WALL.themeS;
  return { id: themeOf(idx, seed), ph, left: WALL.themeS - ph, idx, prev: themeOf(idx - 1, seed) };
}

// --- Dying letter ------------------------------------------------------------------------------

/**
 * Brightness of each letter of the red recording sign. Some windows hold one dying letter: it
 * stutters, goes dark for a few seconds and stutters back. Returns the index of the troubled
 * letter (-1 = all fine). Reduced flicker turns the stutter into one clean cut.
 */
export function signLetters(t: number, seed: number, count: number, out: number[], steady = false): number {
  out.length = count;
  out.fill(1);
  const W = EVENTS.letter;
  const idx = Math.floor(t / W.windowS);
  if (hash01(seed, idx, 751) > W.chance) return -1;
  const letter = Math.floor(hash01(seed, idx, 752) * count) % count;
  const off = W.minOffS + hash01(seed, idx, 753) * (W.maxOffS - W.minOffS);
  const start = idx * W.windowS + 2 + hash01(seed, idx, 754) * (W.windowS - off - 5);
  const ph = t - start;
  if (ph < 0 || ph > off + 1.6) return -1;
  let k: number;
  if (ph < 0.8) k = steady ? 1 : Math.sin(ph * 70 + letter) > 0.2 ? 1 : 0.1;
  else if (ph < 0.8 + off) k = 0;
  else k = steady ? 1 : Math.sin(ph * 48) > -0.2 ? 0.9 : 0.05;
  out[letter] = k;
  return letter;
}

// --- Flicker sites (all honour `steady`) -------------------------------------------------------

/** The key light over the lectern: sputters now and then on its own seed. */
export const keyLight = (t: number, seed: number, steady: boolean) => flick(t, 3.7 + (seed % 7) * 0.13, steady);

/** One contestant screen on a bad connection. */
export const podiumFlicker = (t: number, seed: number, steady: boolean) => flick(t, 8.2 + (seed % 5) * 0.11, steady);

/** One floor LED ring segment on a loose contact. */
export const ringFlicker = (t: number, seed: number, steady: boolean) => flick(t, 5.9 + (seed % 3) * 0.17, steady);

/** A cluster of dot-rail LEDs on a loose contact: about 2.3 Hz, below the flicker limit; lit steadily with reduced flicker. */
export function dotBlink(t: number, seed: number, steady: boolean): number {
  if (steady) return 1;
  const slot = Math.floor(t * 2.3 + hash01(seed, 761) * 4);
  // Mostly on, sometimes dark for a slot.
  return hash01(seed, slot, 762) < 0.35 ? 0.1 : 1;
}

// --- The fuse ----------------------------------------------------------------------------------

/** The supply as the studio's lights see it: window, option and forced time as in `coachPower`. */
export const supply = (t: number, seed: number, w: BlackoutWindow, forcedAt: number) => coachPower(t, seed, w, forcedAt);

/** Longest look back for the fuse sequence; everything has recovered by then. */
const LOOKBACK = EVENTS.restore.searchS + 4 * EVENTS.restore.panelStepS + 1;

/**
 * Seconds since the supply last dipped below 0.98 (0 while it is down), `Infinity` when it has not
 * within the look-back. Sampled backwards, because the outage itself is only a function of `t`.
 * The restore also stutters, so this keeps resetting until the supply is stable.
 */
export function sinceTrip(t: number, seed: number, w: BlackoutWindow, forcedAt: number): number {
  for (let back = 0; back <= LOOKBACK; back += 0.1) if (supply(t - back, seed, w, forcedAt) < 0.98) return back;
  return Infinity;
}

/** How much of panel `i` is lit `since` seconds after the trip: 0 until its turn, then a quick pop on. */
export function panelLevel(i: number, since: number): number {
  const R = EVENTS.restore;
  return smoothstep(R.panelFirstS + i * R.panelStepS, R.panelFirstS + i * R.panelStepS + 0.15, since);
}

/** Whether the wall still shows the blue search screen instead of the programme. */
export const searching = (since: number): boolean => since < EVENTS.restore.searchS;

/** The tungsten house light: dies with the first dip, comes back last. */
export const houseLevel = (since: number): number => smoothstep(EVENTS.restore.houseS, EVENTS.restore.houseS + 1.2, since);
