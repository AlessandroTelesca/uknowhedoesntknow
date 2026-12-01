import type { NpcAct, NpcSpot, Spot } from '../types';
import { ARC, STAND } from './config';

/** A point in a seat's own frame (+z forward, +x to the seat's left) as a world position. */
export function seatLocal(seat: Spot, lx: number, lz: number): { x: number; z: number } {
  const s = Math.sin(seat.yaw);
  const c = Math.cos(seat.yaw);
  return { x: seat.x + lx * c + lz * s, z: seat.z - lx * s + lz * c };
}

/**
 * The eight seats on a circle around the presenter's desk, left to right as seen from the
 * presenter. Every seat faces the desk exactly (yaw = minus the angle on the arc).
 */
export function studioSeats(): Spot[] {
  const step = ARC.pitch / ARC.radius;
  return Array.from({ length: ARC.count }, (_, i) => {
    const a = (i - (ARC.count - 1) / 2) * step;
    return { x: ARC.focus.x + ARC.radius * Math.sin(a), y: ARC.seatY, z: ARC.focus.z - ARC.radius * Math.cos(a), yaw: -a };
  });
}

/**
 * Where the Schaffner stands to tell seat `i` off: behind the stool row, in the gap towards the
 * middle of the arc (podiums leave only a hand's width between them, a person does not fit
 * there), turned towards the seat.
 */
export function studioScoldSpot(seats: readonly Spot[], i: number): Spot {
  const s = seats[i];
  const side = i < seats.length / 2 ? 1 : -1;
  const { x, z } = seatLocal(s, 0.6 * side, -0.45);
  return { x, y: 0, z, yaw: Math.atan2(s.x - x, s.z - z) };
}

/** One audience bench: a curved slab on a tier, between angles `a0` and `a1` (radians from -z towards +x). */
export interface Bench {
  tier: number;
  /** Centre radius and the height of the step it stands on. */
  r: number;
  top: number;
  a0: number;
  a1: number;
}

/** Angle where the benches stop short of the tier's end, leaving a short stair there (rad). */
const STAIR = 0.07;

/** All benches of the stand, tier by tier, both sides of the centre aisle. */
export function studioBenches(): Bench[] {
  const out: Bench[] = [];
  STAND.radii.forEach((r, tier) => {
    const top = (tier + 1) * STAND.step;
    const aisle = STAND.aisle / r;
    const end = STAND.span - STAIR;
    const gap = 0.1 / r;
    const len = (end - aisle - (STAND.perSide - 1) * gap) / STAND.perSide;
    for (const side of [-1, 1]) {
      for (let k = 0; k < STAND.perSide; k++) {
        const a = aisle + k * (len + gap);
        out.push(side > 0 ? { tier, r, top, a0: a, a1: a + len } : { tier, r, top, a0: -(a + len), a1: -a });
      }
    }
  });
  return out;
}

/** A person's seat on a bench at fraction `f` (0..1) along it, facing the lectern. */
export function benchSpot(bench: Bench, f: number): Spot {
  const a = bench.a0 + (bench.a1 - bench.a0) * f;
  const r = bench.r + 0.03;
  const x = r * Math.sin(a);
  const z = -r * Math.cos(a);
  return { x, y: bench.top + STAND.benchH + 0.075, z, yaw: Math.atan2(-x, -z) };
}

/**
 * The sparse audience: who sits where on which bench (bench index in `studioBenches()`, fraction
 * along it) and what they do. Fixed, like the rest of the set; looks come from the room seed.
 */
export function studioNpcs(): NpcSpot[] {
  const benches = studioBenches();
  const pick: [number, number, NpcAct][] = [
    [0, 0.3, 'phone'],
    [2, 0.6, 'sleep'],
    [5, 0.2, 'beer'],
    [6, 0.7, 'phone'],
    [8, 0.4, 'paper'],
    [11, 0.3, 'sleep'],
    [12, 0.6, 'phone'],
    [14, 0.5, 'beer'],
  ];
  return pick.map(([b, f, act]) => ({ act, pose: 'sit' as const, can: act === 'beer' && b % 2 === 0, at: benchSpot(benches[b], f) }));
}
