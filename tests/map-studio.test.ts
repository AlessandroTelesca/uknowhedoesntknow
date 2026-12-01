import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HEAD } from '../src/config';
import { isPermutation, mapFillOrder } from '../src/game/tableOrder';
import { MAPS, mapFits, mapSeats } from '../src/maps';
import { ARC, CLATTER, EVENTS, LECTERN, RIG, STUDIO_BLACKOUT, WALL } from '../src/maps/studio/config';
import { applauseAt, applauseSign, clatterAt, clatterHits, dotBlink, glitchAt, houseLevel, keyLight, panelLevel, podiumFlicker, ringFlicker, searching, signLetters, sinceTrip, squeakAt, tensionAt, THEMES, wallTheme } from '../src/maps/studio/events';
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
    // Keeps the lectern out of the way: the lectern itself is nearer than every seat.
    expect(map.overview.pos[2]).toBeGreaterThan(LECTERN.z);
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

describe('studio events (pure in clock and seed)', () => {
  const SEEDS = [1, 42, 777];

  /** Collects every moment an event is on, checks it is pure and that its phase fits its window. */
  const windowCheck = (name: string, fn: (t: number, seed: number) => { id: number; ph: number } | null, w: { windowS: number; durS: number }) => {
    let found = 0;
    for (const seed of SEEDS)
      for (let t = 0; t < 900; t += 0.05) {
        const a = fn(t, seed);
        expect(fn(t, seed), `${name} pure`).toEqual(a);
        if (!a) continue;
        found++;
        expect(a.ph).toBeGreaterThanOrEqual(0);
        expect(a.ph).toBeLessThanOrEqual(w.durS);
        expect(Math.floor((t - a.ph) / w.windowS), `${name} inside its window`).toBe(a.id);
      }
    expect(found, `${name} happens`).toBeGreaterThan(0);
  };

  it('glitches the wall for 0.2 s inside a window, shifting a band within the picture', () => {
    windowCheck('glitch', glitchAt, EVENTS.glitch);
    for (const seed of SEEDS)
      for (let t = 0; t < 400; t += 0.05) {
        const g = glitchAt(t, seed);
        if (!g) continue;
        expect(g.y).toBeGreaterThan(0);
        expect(g.y + g.h).toBeLessThan(1);
        expect(Math.abs(g.shift)).toBeGreaterThan(0);
      }
  });

  it('claps for a few seconds in a window, the sign blinks during it and stays lit with steady comfort', () => {
    windowCheck('applause', applauseAt, EVENTS.applause);
    windowCheck('squeak', squeakAt, EVENTS.squeak);
    const seed = 42;
    let on = 0;
    let off = 0;
    for (let t = 0; t < 900; t += 0.05) {
      const a = applauseAt(t, seed);
      // Steady: constant while the applause runs, never blinking.
      expect(applauseSign(t, seed, true)).toBe(a ? 1 : 0.18);
      if (!a) continue;
      if (applauseSign(t, seed, false) === 1) on++;
      else off++;
    }
    expect(on).toBeGreaterThan(0);
    expect(off).toBeGreaterThan(0);
  });

  it('tints the wash blue or red at a tension peak and ramps in and out', () => {
    const hues = new Set<string>();
    let found = 0;
    for (const seed of SEEDS)
      for (let t = 0; t < 2000; t += 0.25) {
        const a = tensionAt(t, seed);
        expect(tensionAt(t, seed)).toEqual(a);
        if (!a) continue;
        found++;
        expect(a.k).toBeGreaterThanOrEqual(0);
        expect(a.k).toBeLessThanOrEqual(1);
        hues.add(a.hue);
      }
    expect(found).toBeGreaterThan(0);
    expect([...hues].sort()).toEqual(['blue', 'red']);
  });

  it('cycles the wall programme: five themes, a fresh one each window, never twice in a row', () => {
    for (const seed of SEEDS) {
      const seen = new Set<number>();
      let prev = -1;
      for (let idx = 0; idx < 25; idx++) {
        const th = wallTheme(idx * WALL.themeS + 1, seed);
        expect(th.id).toBeGreaterThanOrEqual(0);
        expect(th.id).toBeLessThan(THEMES);
        expect(th.id).not.toBe(prev);
        expect(th.ph + th.left).toBeCloseTo(WALL.themeS, 6);
        // The whole window shows the same programme and it is pure.
        expect(wallTheme(idx * WALL.themeS + WALL.themeS - 0.01, seed).id).toBe(th.id);
        expect(wallTheme(idx * WALL.themeS + 1, seed)).toEqual(th);
        expect(wallTheme((idx + 1) * WALL.themeS + 1, seed).prev).toBe(th.id);
        if (idx < THEMES) seen.add(th.id);
        prev = th.id;
      }
      // Every programme comes round within the first block of five.
      expect(seen.size).toBe(THEMES);
    }
  });

  it('lets one letter of the recording sign die for a few seconds; steady comfort turns the stutter into one clean cut', () => {
    const letters: number[] = [];
    const steadyLetters: number[] = [];
    let dying = 0;
    let stutter = 0;
    for (const seed of SEEDS)
      for (let t = 0; t < 600; t += 0.02) {
        const idx = signLetters(t, seed, 8, letters);
        expect(letters).toHaveLength(8);
        const sIdx = signLetters(t, seed, 8, steadyLetters, true);
        expect(sIdx).toBe(idx);
        // At most one letter is troubled; the others stay at 1.
        expect(letters.filter((v) => v !== 1).length).toBeLessThanOrEqual(1);
        if (idx < 0) {
          expect(letters.every((v) => v === 1)).toBe(true);
          continue;
        }
        dying++;
        expect(idx).toBeLessThan(8);
        // Steady: lit or dark, nothing in between.
        expect([0, 1]).toContain(steadyLetters[idx]);
        if (letters[idx] !== 0 && letters[idx] !== 1) stutter++;
      }
    expect(dying).toBeGreaterThan(0);
    expect(stutter).toBeGreaterThan(0);
  });

  it('gives every flicker site a constant brightness with steady comfort and a moving one without', () => {
    const sites: [string, (t: number, seed: number, steady: boolean) => number][] = [
      ['key light', keyLight],
      ['podium screen', podiumFlicker],
      ['floor ring segment', ringFlicker],
      ['dot rail cluster', dotBlink],
    ];
    for (const [name, fn] of sites) {
      const steady = new Set<number>();
      const live = new Set<number>();
      for (const seed of SEEDS)
        for (let t = 0; t < 120; t += 0.01) {
          steady.add(fn(t, seed, true));
          live.add(fn(t, seed, false));
        }
      expect(steady.size, `${name} steady`).toBe(1);
      expect(live.size, `${name} moves`).toBeGreaterThan(1);
    }
    // The dot-rail blink stays below 3 Hz.
    let changes = 0;
    for (let t = 0.01; t < 60; t += 0.01) if (dotBlink(t, 7, false) !== dotBlink(t - 0.01, 7, false)) changes++;
    expect(changes / 60 / 2).toBeLessThan(3);
  });

  it('runs the fuse trip: the house light dies with the first dip and returns last, the wall panels return one after another', () => {
    const fuse = { windowS: 71, chance: -1, minS: 1.5, maxS: 4 };
    const forced = 10;
    const seed = 5;
    // Before the trip nothing is going on.
    expect(sinceTrip(5, seed, fuse, forced)).toBe(Infinity);
    expect(searching(Infinity)).toBe(false);
    expect(houseLevel(Infinity)).toBe(1);
    for (let i = 0; i < WALL.panels; i++) expect(panelLevel(i, Infinity)).toBe(1);
    // During the dip `since` is 0: everything is off.
    const trip = sinceTrip(forced + 0.6 + 1, seed, fuse, forced);
    expect(trip).toBe(0);
    expect(houseLevel(trip)).toBe(0);
    for (let i = 0; i < WALL.panels; i++) expect(panelLevel(i, trip)).toBe(0);
    // Stagger: panel i is lit before panel i + 1, and the house light is the last to come back.
    const R = EVENTS.restore;
    for (let i = 0; i + 1 < WALL.panels; i++) {
      const s = R.panelFirstS + (i + 0.5) * R.panelStepS;
      expect(panelLevel(i, s + 0.2)).toBe(1);
      expect(panelLevel(i + 1, s)).toBeLessThan(1);
    }
    const lastPanel = R.panelFirstS + (WALL.panels - 1) * R.panelStepS + 0.15;
    expect(houseLevel(lastPanel)).toBe(0);
    expect(houseLevel(R.houseS + 2)).toBe(1);
    // The search screen stays up for a few seconds, longer than the first panel's return.
    expect(searching(R.panelFirstS + 0.1)).toBe(true);
    expect(searching(R.searchS + 0.1)).toBe(false);
    // Along the real timeline `since` is pure and never goes backwards once the supply is stable.
    let prev = -1;
    for (let t = forced + 4; t < forced + 14; t += 0.1) {
      const s = sinceTrip(t, seed, fuse, forced);
      expect(sinceTrip(t, seed, fuse, forced)).toBe(s);
      if (prev !== -1 && prev !== Infinity) expect(s).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = s;
    }
  });
});

describe('studio map (set dressing, lights, extras)', () => {
  const camera = new THREE.PerspectiveCamera();
  const frame = (map: MapScene, t: number, steady = false, blackouts = false, forced = -Infinity) =>
    map.update({ t, dt: 0.016, kmh: 0, distance: 0, blackouts, forcedBlackoutAt: forced, comfort: { steady, fade: false }, camera });

  it('uses five real point lights, no more', () => {
    const scene = new THREE.Scene();
    MAPS.studio.build(scene, 7);
    let lights = 0;
    scene.traverse((o) => {
      if ((o as THREE.PointLight).isPointLight) lights++;
    });
    expect(lights).toBe(5);
  });

  it('seats a sparse audience on the benches, behind the players, and keeps the presenter at the lectern away from the Schaffner', () => {
    const map = build();
    expect(map.npcs.length).toBeGreaterThanOrEqual(8);
    expect(map.npcs.length).toBeLessThanOrEqual(14);
    for (const n of map.npcs) {
      expect(n.pose).toBe('sit');
      // Behind the arc and above the floor on a tier, looking at the lectern.
      expect(Math.hypot(n.at.x, n.at.z)).toBeGreaterThan(8.4);
      expect(n.at.z).toBeLessThan(0);
      expect(n.at.y).toBeGreaterThan(0.8);
      const want = Math.atan2(-n.at.x, -n.at.z);
      expect(Math.abs(Math.atan2(Math.sin(n.at.yaw - want), Math.cos(n.at.yaw - want)))).toBeLessThan(0.01);
    }
    const presenter = map.root.getObjectByName('studio_presenter');
    expect(presenter).toBeTruthy();
    const p = presenter!.position;
    expect(Math.hypot(p.x - LECTERN.z, p.z)).toBeLessThan(1.2);
    for (let i = 0; i < 8; i++) {
      const sp = map.scoldSpot(i);
      expect(Math.hypot(sp.x - p.x, sp.z - p.z), `scold spot ${i}`).toBeGreaterThan(3);
    }
  });

  it('shows the new events in the stutter labels: Sicherung raus, Bildausfall, Applaus', () => {
    const map = build();
    // Fuse: both labels while the supply is down.
    frame(map, 30, false, false, 29.4);
    expect(map.power).toBe(0);
    expect(map.events()).toEqual(expect.arrayContaining(['Stromausfall', 'Sicherung raus']));
    // Glitch and applause windows, found by scanning the pure functions with the same seed.
    const seed = 7;
    let glitchT = -1;
    let applauseT = -1;
    for (let t = 0; t < 2000 && (glitchT < 0 || applauseT < 0); t += 0.05) {
      if (glitchT < 0 && glitchAt(t, seed)) glitchT = t;
      if (applauseT < 0 && applauseAt(t, seed)) applauseT = t;
    }
    expect(glitchT).toBeGreaterThan(0);
    expect(applauseT).toBeGreaterThan(0);
    frame(map, glitchT);
    expect(map.events()).toContain('Bildausfall');
    frame(map, applauseT);
    expect(map.events()).toContain('Applaus');
    // Outside of every window none of them is shown.
    let quiet = -1;
    for (let t = 1000; t < 3000 && quiet < 0; t += 0.5) if (!glitchAt(t, seed) && !applauseAt(t, seed) && !clatterAt(t, seed) && !squeakAt(t, seed)) quiet = t;
    frame(map, quiet);
    expect(map.events()).toEqual([]);
  });

  it('draws the key light, the floor ring segment and the dot-rail cluster steadily with Weniger Flackern', () => {
    const scene = new THREE.Scene();
    const map = MAPS.studio.build(scene, 7);
    const byName = (name: string) => {
      let found: THREE.Mesh | null = null;
      scene.traverse((o) => {
        if (o.name === name) found = o as THREE.Mesh;
      });
      return found as unknown as THREE.Mesh;
    };
    const ring = byName('studio_ledf').material as THREE.MeshBasicMaterial;
    const dots = byName('studio_dotsB').material as THREE.MeshBasicMaterial;
    let key: THREE.PointLight | null = null;
    scene.traverse((o) => {
      if ((o as THREE.PointLight).isPointLight && (o as THREE.PointLight).color.getHex() === 0xffe6c8) key = o as THREE.PointLight;
    });
    const light = key as unknown as THREE.PointLight;
    const sample = (steady: boolean) => {
      const out = { ring: new Set<number>(), dots: new Set<number>(), key: new Set<number>() };
      for (let t = 40; t < 100; t += 0.013) {
        frame(map, t, steady);
        out.ring.add(ring.color.r);
        out.dots.add(dots.color.r);
        out.key.add(light.intensity);
      }
      return out;
    };
    const steady = sample(true);
    expect(steady.ring.size).toBe(1);
    expect(steady.dots.size).toBe(1);
    expect(steady.key.size).toBe(1);
    const live = sample(false);
    expect(live.ring.size).toBeGreaterThan(1);
    expect(live.dots.size).toBeGreaterThan(1);
    expect(live.key.size).toBeGreaterThan(1);
  });
});

/** Draw calls the way three.js issues them (one per visible mesh and material group, one per InstancedMesh), without the subtree of `skip`. */
function drawCalls(root: THREE.Object3D, skip?: THREE.Object3D): number {
  let n = 0;
  const walk = (o: THREE.Object3D) => {
    if (!o.visible || o === skip) return;
    const m = o as THREE.Mesh;
    if (m.isMesh) n += Array.isArray(m.material) ? Math.max(1, m.geometry.groups.length) : 1;
    o.children.forEach(walk);
  };
  walk(root);
  return n;
}

describe('studio map (draw calls)', () => {
  const camera = new THREE.PerspectiveCamera();
  const frame = (map: MapScene, t: number, forced = -Infinity) => map.update({ t, dt: 0.016, kmh: 0, distance: 0, blackouts: false, forcedBlackoutAt: forced, comfort: { steady: false, fade: false }, camera });
  const find = (scene: THREE.Scene, name: string) => {
    let found: THREE.Mesh | null = null;
    scene.traverse((o) => {
      if (o.name === name) found = o as THREE.Mesh;
    });
    return found as unknown as THREE.Mesh;
  };

  it('keeps the static set (everything but the people) to at most 25 draw calls (23 measured)', () => {
    const scene = new THREE.Scene();
    const map = MAPS.studio.build(scene, 7);
    let presenter: THREE.Object3D | undefined;
    scene.traverse((o) => {
      if (o.name === 'studio_presenter') presenter = o;
    });
    // 42 were measured before the beams, the wall panels, the drapes and the glow materials were fused (23 now).
    expect(drawCalls(map.root, presenter)).toBeLessThanOrEqual(25);
    // The presenter is a person (about 21 calls) plus shirt, tie and cue card.
    expect(drawCalls(presenter!)).toBeLessThanOrEqual(26);
  });

  it('draws the eight beams as one instanced mesh that still pans, with the crooked one stuck', () => {
    const scene = new THREE.Scene();
    const map = MAPS.studio.build(scene, 7);
    const beams = find(scene, 'studio_beams') as unknown as THREE.InstancedMesh;
    expect(beams.isInstancedMesh).toBe(true);
    expect(beams.count).toBe(RIG.heads);
    expect(beams.instanceColor).toBeTruthy();
    const at = (k: number) => {
      const m = new THREE.Matrix4();
      beams.getMatrixAt(k, m);
      return m.elements.slice();
    };
    frame(map, 20);
    const a = Array.from({ length: RIG.heads }, (_, k) => at(k));
    frame(map, 23);
    const b = Array.from({ length: RIG.heads }, (_, k) => at(k));
    for (let k = 0; k < RIG.heads; k++) {
      if (k === RIG.crooked) expect(b[k], `beam ${k} is stuck`).toEqual(a[k]);
      else expect(b[k], `beam ${k} pans`).not.toEqual(a[k]);
      // Each cone hangs at its head: the translation part never moves.
      expect(b[k].slice(12, 15)).toEqual(a[k].slice(12, 15));
    }
  });

  it('keeps every wall panel on its own supply: live panels by vertex colour, the dead and frozen one by material', () => {
    const scene = new THREE.Scene();
    const map = MAPS.studio.build(scene, 7);
    const live = find(scene, 'studio_wall_live');
    const colors = live.geometry.getAttribute('color') as THREE.BufferAttribute;
    const per = colors.count / 3;
    const level = (slot: number) => colors.getX(slot * per);
    // Steady supply: everything at full level.
    frame(map, 5);
    for (let s = 0; s < 3; s++) expect(level(s)).toBe(1);
    expect((live.material as THREE.MeshBasicMaterial).color.r).toBeGreaterThan(0);
    // During a forced outage every panel is dark, whichever way the dimming is done.
    frame(map, 10 + 0.6 + 1, 10);
    expect(map.power).toBe(0);
    expect((live.material as THREE.MeshBasicMaterial).color.r).toBe(0);
    // In the restore the panels come back one after another: the live panels' levels follow `panelLevel`.
    const fuse = { ...STUDIO_BLACKOUT, chance: -1 };
    const idx = [0, 2, 3];
    let seenStaggered = false;
    for (let t = 11.6; t < 20; t += 0.05) {
      frame(map, t, 10);
      const since = sinceTrip(t, 7, fuse, 10);
      idx.forEach((i, s) => expect(level(s), `t ${t} panel ${i}`).toBeCloseTo(panelLevel(i, since), 6));
      if (level(0) > 0.99 && level(2) < 0.01) seenStaggered = true;
    }
    expect(seenStaggered).toBe(true);
  });

  it('keeps one glow mesh dimmed by the supply, plus the flicker and battery ones on their own', () => {
    const scene = new THREE.Scene();
    const map = MAPS.studio.build(scene, 7);
    const glow = find(scene, 'studio_glow').material as THREE.MeshBasicMaterial;
    const tallyOn = find(scene, 'studio_tallyOn').material as THREE.MeshBasicMaterial;
    frame(map, 5);
    const lit = glow.color.r;
    expect(lit).toBeGreaterThan(0);
    expect(tallyOn.color.r).toBeGreaterThan(0);
    frame(map, 10 + 0.6 + 1, 10);
    expect(glow.color.r).toBe(0);
    // The battery tally stays lit in a blackout.
    expect(tallyOn.color.r).toBeGreaterThan(0);
  });
});
