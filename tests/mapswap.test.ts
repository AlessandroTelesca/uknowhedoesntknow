import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { COLORS, NET } from '../src/config';
import { MAPS, mapDef, mapFits, mapGreyNote, mapLimitHint, mapList, mapSeats, seatsNeeded } from '../src/maps';
import { MAP_IDS } from '../src/maps/types';
import { Players } from '../src/game/players';
import type { Spot } from '../src/maps/types';
import { collectResources, disposeExcept } from '../src/scene/dispose';

const disposed = (o: THREE.EventDispatcher<{ dispose: object }>) => {
  const hit = { n: 0 };
  o.addEventListener('dispose', () => hit.n++);
  return hit;
};

describe('map change: freeing the old world', () => {
  it('frees what only the old scene used and keeps what the new one shares', () => {
    const sharedGeo = new THREE.BoxGeometry();
    const sharedMat = new THREE.MeshStandardMaterial();
    const ownTex = new THREE.Texture();
    const uniformTex = new THREE.Texture();
    const ownGeo = new THREE.SphereGeometry();
    const ownMat = new THREE.MeshStandardMaterial({ map: ownTex });
    const shaderMat = new THREE.ShaderMaterial({ uniforms: { tex: { value: uniformTex } } });
    const bg = new THREE.Texture();

    const old = new THREE.Scene();
    old.background = bg;
    old.add(new THREE.Mesh(sharedGeo, sharedMat), new THREE.Mesh(ownGeo, [ownMat, shaderMat]));
    const inst = new THREE.InstancedMesh(ownGeo, ownMat, 4);
    old.add(inst);
    const next = new THREE.Scene();
    next.add(new THREE.Mesh(sharedGeo, sharedMat));

    const hits = { sharedGeo: disposed(sharedGeo), sharedMat: disposed(sharedMat), ownGeo: disposed(ownGeo), ownMat: disposed(ownMat), shaderMat: disposed(shaderMat), ownTex: disposed(ownTex), uniformTex: disposed(uniformTex), bg: disposed(bg), inst: disposed(inst) };
    const n = disposeExcept(old, collectResources(next));

    expect(hits.sharedGeo.n).toBe(0);
    expect(hits.sharedMat.n).toBe(0);
    for (const k of ['ownGeo', 'ownMat', 'shaderMat', 'ownTex', 'uniformTex', 'bg', 'inst'] as const) expect(hits[k].n, k).toBe(1);
    expect(n).toEqual({ geometries: 1, materials: 2, textures: 3 });
  });
});

describe('map change: people carry over', () => {
  const seatsA: Spot[] = [0, 1, 2, 3].map((i) => ({ x: i, y: 0.525, z: 0, yaw: 0 }));
  const seatsB: Spot[] = [0, 1, 2, 3].map((i) => ({ x: 0, y: 0.525, z: i * 2, yaw: Math.PI / 2 }));

  it('keeps seat, mode, occupancy, head target and looks; seats move to the new spots', () => {
    const a = new Players(new THREE.Group(), 7, seatsA);
    a.applyRoster(
      [
        { seat: 2, state: { ...a.people[2].state(), name: 'Ich' } },
        { seat: 0, state: { ...a.people[0].state(), name: 'Host', items: {} } },
      ],
      2,
      true,
    );
    a.look.yaw = 0.4;
    a.look.pitch = -0.1;
    a.instant = true;
    const pose = () => ({ yaw: 0.3, pitch: 0 });
    a.remotePose = pose;
    a.randomLook(3, () => 0.25);

    const b = new Players(new THREE.Group(), 7, seatsB);
    b.adopt(a);
    expect(b.active).toBe(2);
    expect(b.mode).toBe('net');
    expect(b.occupied).toEqual([true, false, true, false]);
    expect(b.look).toEqual({ yaw: 0.4, pitch: -0.1 });
    expect(b.instant).toBe(true);
    expect(b.remotePose).toBe(pose);
    for (let i = 0; i < 4; i++) expect(b.people[i].state()).toEqual(a.people[i].state());
    expect(b.people[2].name).toBe('Ich');
    expect(b.people[1].root.position.z).toBe(2);
  });
});

describe('map change: another number of seats', () => {
  const seatsOf = (n: number): Spot[] => Array.from({ length: n }, (_, i) => ({ x: i, y: 0.525, z: 0, yaw: 0 }));
  const roster = (p: Players, seats: number[]) => seats.map((seat) => ({ seat, state: { ...p.people[seat].state(), name: `S${seat}` } }));

  it('four to eight: the four carry over, the new seats start fresh', () => {
    const a = new Players(new THREE.Group(), 7, seatsOf(4));
    a.applyRoster(roster(a, [0, 1, 3]), 1, true);
    const b = new Players(new THREE.Group(), 7, seatsOf(8));
    expect(() => b.adopt(a)).not.toThrow();
    expect(b.people).toHaveLength(8);
    expect(b.occupied).toEqual([true, true, false, true, false, false, false, false]);
    expect(b.active).toBe(1);
    for (const i of [0, 1, 3]) expect(b.people[i].name).toBe(`S${i}`);
    // Solo (fake) players: the extra seats get their bots.
    const solo = new Players(new THREE.Group(), 7, seatsOf(4));
    const wide = new Players(new THREE.Group(), 7, seatsOf(8));
    wide.adopt(solo);
    expect(wide.occupied).toEqual(Array(8).fill(true));
  });

  it('eight to four with at most four people: nobody is lost', () => {
    const a = new Players(new THREE.Group(), 7, seatsOf(8));
    a.applyRoster(roster(a, [0, 2, 3]), 2, true);
    a.look.yaw = 0.2;
    const b = new Players(new THREE.Group(), 7, seatsOf(4));
    expect(() => b.adopt(a)).not.toThrow();
    expect(b.people).toHaveLength(4);
    expect(b.occupied).toEqual([true, false, true, true]);
    expect(b.active).toBe(2);
    expect(b.look.yaw).toBe(0.2);
    for (const i of [0, 2, 3]) expect(b.people[i].name).toBe(`S${i}`);
  });

  it('ignores a roster entry for a seat the map does not have', () => {
    const p = new Players(new THREE.Group(), 7, seatsOf(4));
    const stale = { seat: 6, state: { ...p.people[0].state(), name: 'Zu spät' } };
    expect(() => p.applyRoster([...roster(p, [0, 1]), stale], 1, true)).not.toThrow();
    expect(p.occupied).toEqual([true, true, false, false]);
  });

  it('has a name, a look and a colour for every seat of the roomiest map', () => {
    const p = new Players(new THREE.Group(), 7, seatsOf(NET.maxSeats));
    expect(p.people.map((x) => x.name).every((n) => n.length > 0)).toBe(true);
    expect(new Set(p.people.map((x) => x.name)).size).toBe(NET.maxSeats);
    expect(p.people.map((x) => x.state().look.top)).toEqual([...COLORS.players]);
  });
});

describe('map change: the host never picks a map with fewer seats than people', () => {
  it('fits by seat count; maps without a seat count have four', () => {
    expect(mapSeats(mapDef('hypertrain'))).toBe(4);
    for (const id of MAP_IDS) expect(mapSeats(MAPS[id]), id).toBeGreaterThanOrEqual(4);
    const four = mapDef('hypertrain');
    const eight = { ...four, seats: 8 };
    for (let n = 1; n <= 4; n++) expect(mapFits(four, n), `4 seats, ${n}`).toBe(true);
    for (let n = 5; n <= 8; n++) {
      expect(mapFits(four, n), `4 seats, ${n}`).toBe(false);
      expect(mapFits(eight, n), `8 seats, ${n}`).toBe(true);
    }
    // A def cannot claim more than the wire format takes, or fewer than the classic four.
    expect(mapSeats({ ...four, seats: 12 })).toBe(8);
    expect(mapSeats({ ...four, seats: 2 })).toBe(4);
  });

  it('counts the highest seat taken, not just the people (gaps after leavers)', () => {
    expect(seatsNeeded([])).toBe(0);
    expect(seatsNeeded([{ seat: 0 }, { seat: 1 }, { seat: 2 }])).toBe(3);
    // Two people left on seats 4 and 5 of an eight-seat map: a four-seat map would lose them.
    expect(seatsNeeded([{ seat: 4 }, { seat: 5 }])).toBe(6);
    expect(mapFits(mapDef('hypertrain'), seatsNeeded([{ seat: 4 }, { seat: 5 }]))).toBe(false);
    expect(mapFits({ ...mapDef('hypertrain'), seats: 8 }, seatsNeeded([{ seat: 4 }, { seat: 5 }]))).toBe(true);
  });

  it('tells which maps to grey out and why', () => {
    expect(mapGreyNote(4)).toBeNull();
    expect(mapLimitHint(mapDef('hypertrain'))).toBe('Nur bis 4 Spieler');
    // Only maps with at most four seats exist until a bigger one is added; they all grey out at five.
    const small = mapList().filter((m) => mapSeats(m) === 4).length;
    expect(mapList().filter((m) => !mapFits(m, 5))).toHaveLength(small);
    expect(mapGreyNote(5)).toBe('Nur bis 4 Spieler');
  });
});
