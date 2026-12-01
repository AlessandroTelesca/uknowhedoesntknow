import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HEAD } from '../src/config';
import { isPermutation, mapFillOrder } from '../src/game/tableOrder';
import { MAPS, mapFits, mapSeats } from '../src/maps';
import { ARC, CLATTER, DESK } from '../src/maps/studio/config';
import { clatterAt, clatterHits } from '../src/maps/studio/events';
import { studioScoldSpot, studioSeats } from '../src/maps/studio/layout';
import type { MapScene } from '../src/maps/types';

// The studio paints textures on <canvas>; node has none, so a canvas that swallows every call is enough.
const swallow = (): unknown => new Proxy(function () {}, { get: (_t, k) => (k === 'width' || k === 'height' ? 0 : swallow()), set: () => true, apply: () => swallow() });
const realDocument = (globalThis as { document?: unknown }).document;
beforeAll(() => {
  (globalThis as { document?: unknown }).document = { createElement: () => ({ width: 1, height: 1, getContext: () => swallow(), style: {} }) };
});
afterAll(() => {
  (globalThis as { document?: unknown }).document = realDocument;
});

const build = (): MapScene => MAPS.studio.build(new THREE.Scene(), 7);

describe('studio map', () => {
  it('is registered with eight seats', () => {
    expect(MAPS.studio.id).toBe('studio');
    expect(MAPS.studio.seats).toBe(8);
    expect(mapSeats(MAPS.studio)).toBe(8);
    expect(mapFits(MAPS.studio, 8)).toBe(true);
    expect(MAPS.studio.name).toBe('Fernsehstudio');
    expect(MAPS.studio.blurb).toContain('8');
  });

  it('has eight seats, at least a metre apart', () => {
    const { seats } = build();
    expect(seats).toHaveLength(8);
    for (let i = 0; i < seats.length; i++)
      for (let j = i + 1; j < seats.length; j++) expect(Math.hypot(seats[i].x - seats[j].x, seats[i].z - seats[j].z), `${i}/${j}`).toBeGreaterThanOrEqual(1);
    // Neighbours sit one pitch apart; the numbering runs left to right as the presenter sees it (rising x).
    for (let i = 1; i < seats.length; i++) {
      expect(seats[i].x).toBeGreaterThan(seats[i - 1].x);
      expect(Math.hypot(seats[i].x - seats[i - 1].x, seats[i].z - seats[i - 1].z)).toBeGreaterThan(1.1);
      expect(Math.hypot(seats[i].x - seats[i - 1].x, seats[i].z - seats[i - 1].z)).toBeLessThan(1.3);
    }
  });

  it('turns every seat to the presenter, who is straight ahead', () => {
    const { seats } = build();
    for (const [i, s] of seats.entries()) {
      const want = Math.atan2(ARC.focus.x - s.x, ARC.focus.z - s.z);
      expect(Math.abs(Math.atan2(Math.sin(s.yaw - want), Math.cos(s.yaw - want))), `seat ${i}`).toBeLessThan((3 * Math.PI) / 180);
      expect(s.y).toBe(ARC.seatY);
    }
  });

  it('lets every seat see every other one within the head turn limit', () => {
    const { seats } = build();
    for (const [i, a] of seats.entries())
      for (const [j, b] of seats.entries()) {
        if (i === j) continue;
        const to = Math.atan2(b.x - a.x, b.z - a.z);
        const rel = Math.atan2(Math.sin(to - a.yaw), Math.cos(to - a.yaw));
        expect(Math.abs(rel), `${i} -> ${j}`).toBeLessThan(HEAD.maxYaw);
      }
  });

  it('sits a small game in the middle: fill and turn order are permutations, the first two are adjacent in the centre', () => {
    const map = build();
    expect(map.fillOrder && isPermutation(map.fillOrder, 8)).toBe(true);
    expect(map.turnOrder && isPermutation(map.turnOrder, 8)).toBe(true);
    const fill = mapFillOrder(map);
    expect(fill).toEqual([3, 4, 2, 5, 1, 6, 0, 7]);
    expect(Math.abs(fill[0] - fill[1])).toBe(1);
    expect([fill[0], fill[1]].sort()).toEqual([3, 4]);
    // Any prefix of four is a contiguous block (no gaps in a small game).
    for (let n = 2; n <= 8; n++) {
      const used = fill.slice(0, n);
      expect(Math.max(...used) - Math.min(...used), `first ${n}`).toBe(n - 1);
    }
  });

  it('turns left to right from the players view: falling x', () => {
    const { seats, turnOrder } = build();
    const order = turnOrder!;
    for (let k = 1; k < order.length; k++) expect(seats[order[k]].x).toBeLessThan(seats[order[k - 1]].x);
  });

  it('puts the Schaffner next to each podium, off the floor of the stools, looking at the seat', () => {
    const map = build();
    const seats = studioSeats();
    for (let i = 0; i < 8; i++) {
      const sp = map.scoldSpot(i);
      expect(sp.y).toBe(0);
      expect(sp).toEqual(studioScoldSpot(seats, i));
      expect(Math.hypot(sp.x - seats[i].x, sp.z - seats[i].z)).toBeLessThan(1.2);
      // Not on top of any seat.
      for (const s of seats) expect(Math.hypot(sp.x - s.x, sp.z - s.z)).toBeGreaterThan(0.4);
      const want = Math.atan2(seats[i].x - sp.x, seats[i].z - sp.z);
      expect(sp.yaw).toBeCloseTo(want, 6);
    }
  });

  it('shows all eight podiums in the overview camera', () => {
    const map = build();
    const cam = new THREE.PerspectiveCamera(map.overview.fov, 16 / 9, 0.05, 120);
    cam.position.set(...map.overview.pos);
    cam.lookAt(...map.overview.look);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    for (const [i, s] of map.seats.entries()) {
      const p = new THREE.Vector3(s.x, 1.2, s.z).project(cam);
      expect(Math.abs(p.x), `seat ${i} x`).toBeLessThan(0.95);
      expect(Math.abs(p.y), `seat ${i} y`).toBeLessThan(0.95);
      expect(p.z).toBeLessThan(1);
    }
    // Keeps the desk out of the way: the desk itself is nearer than every seat.
    expect(map.overview.pos[2]).toBeGreaterThan(DESK.z);
  });

  it('dims with the supply and honours blackouts off, steady comfort and the fuse', () => {
    const map = build();
    const camera = new THREE.PerspectiveCamera();
    const comfort = { steady: false, fade: false };
    const frame = (t: number, blackouts: boolean, forced = -Infinity) => map.update({ t, dt: 0.016, kmh: 0, distance: 0, blackouts, forcedBlackoutAt: forced, comfort, camera });
    frame(10, false);
    expect(map.power).toBe(1);
    // A forced outage still works with random ones off.
    frame(10.6 + 0.5, false, 10);
    expect(map.power).toBe(0);
    expect(map.events()).toContain('Stromausfall');
    frame(30, false);
    expect(map.power).toBe(1);
    // Steady comfort builds a frame without trouble.
    map.update({ t: 20, dt: 0.016, kmh: 0, distance: 0, blackouts: true, forcedBlackoutAt: -Infinity, comfort: { steady: true, fade: true }, camera });
  });
});

describe('studio layout (pure)', () => {
  it('is the same every time', () => {
    expect(studioSeats()).toEqual(studioSeats());
  });
});

describe('studio clatter', () => {
  it('is a pure function of clock and seed, and stays inside its window', () => {
    let found = 0;
    for (const seed of [1, 42, 777]) {
      for (let t = 0; t < 600; t += 0.25) {
        const a = clatterAt(t, seed);
        expect(clatterAt(t, seed)).toEqual(a);
        if (!a) continue;
        found++;
        expect(a.ph).toBeGreaterThanOrEqual(0);
        expect(a.ph).toBeLessThanOrEqual(CLATTER.durS);
        expect(Math.floor((t - a.ph) / CLATTER.windowS)).toBe(a.id);
      }
      for (const id of [0, 1, 2, 3]) {
        const hits = clatterHits(id, seed);
        expect(clatterHits(id, seed)).toEqual(hits);
        expect(hits.length).toBeGreaterThanOrEqual(3);
        expect(hits.length).toBeLessThanOrEqual(5);
        expect(hits[0]).toBe(0);
        expect(hits[hits.length - 1]).toBeLessThan(CLATTER.durS);
        expect([...hits].sort((x, y) => x - y)).toEqual(hits);
      }
    }
    expect(found).toBeGreaterThan(0);
  });
});
