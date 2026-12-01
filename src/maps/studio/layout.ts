import type { Spot } from '../types';
import { ARC } from './config';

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
