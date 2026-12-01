import * as THREE from 'three';
import { mulberry32 } from '../../core/rng';
import { tag } from '../../scene/build';
import type { Spot } from '../types';
import { arcBlock, type Batch } from './batch';
import { COLORS_STUDIO as C, PODIUM, ROOM, STAGE } from './config';
import { seatLocal } from './layout';
import { concreteTex, stageTex, stageUV } from './textures';

/** Half the angle of the stage disc that is left once the wall clips it: x = r sin a, z = -r cos a, |a| <= this. */
const CLIP = Math.acos(-STAGE.clipZ / STAGE.r);

/** Height of the LED inlays above the stage top. */
const LED_Y = STAGE.h + 0.003;

/** Dull dark-grey inlay of a dead LED spoke. */
const DEAD_LED = 0x14222c;

/** The two spokes (by index) that are dark and the ring segment that flickers on a loose contact. */
const DEAD_SPOKES = [-3, 2];
const FLICKER_ARC = { r: 4.6, from: (22 * Math.PI) / 180, to: (50 * Math.PI) / 180 };

/** The stage and the floor around it: glossy scratched top, rim, LED lines, concrete, cables. */
export function buildFloor(b: Batch, root: THREE.Object3D, seats: readonly Spot[]): void {
  stage(root, seats);
  rim(b);
  ledLines(b);
  cables(b, seats);
  // Painted concrete outside, one tile per 3 m.
  const tex = concreteTex();
  const fw = ROOM.halfW * 2;
  const fd = ROOM.zFront - ROOM.zBack;
  tex.repeat.set(fw / 3, fd / 3);
  const floor = tag(new THREE.Mesh(new THREE.PlaneGeometry(fw, fd).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, metalness: 0.05 })), 'struct');
  floor.position.set(0, 0, (ROOM.zFront + ROOM.zBack) / 2);
  root.add(floor);
}

/** The stage top: a fan over the clipped disc, UVs onto the scratched canvas. */
function stage(root: THREE.Object3D, seats: readonly Spot[]): void {
  const pos: number[] = [0, STAGE.h, 0];
  const uv: number[] = [...stageUV(0, 0)];
  const n = 96;
  const push = (x: number, z: number) => {
    pos.push(x, STAGE.h, z);
    uv.push(...stageUV(x, z));
  };
  for (let i = 0; i <= n; i++) {
    const a = -CLIP + (2 * CLIP * i) / n;
    push(STAGE.r * Math.sin(a), -STAGE.r * Math.cos(a));
  }
  const idx: number[] = [];
  const count = n + 2;
  for (let i = 1; i < count; i++) idx.push(0, i + 1 < count ? i + 1 : 1, i);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // The fan winds the wrong way for an upward face; flip the normals instead of the index.
  const nm = g.attributes.normal;
  for (let i = 0; i < nm.count; i++) nm.setXYZ(i, 0, 1, 0);
  const { map, rough } = stageTex(seats, PODIUM.z);
  const mat = new THREE.MeshStandardMaterial({ map, roughnessMap: rough, roughness: 1, metalness: 0.3, side: THREE.DoubleSide });
  root.add(tag(new THREE.Mesh(g, mat), 'struct'));
}

/** The stage's side: black rim with chipped paint showing grey primer. */
function rim(b: Batch): void {
  const rand = mulberry32(0x57c41b);
  b.add('g', arcBlock(STAGE.r - 0.25, STAGE.r, -CLIP, CLIP, 0, STAGE.h), C.black);
  // Under the wall the stage ends in a plain box.
  b.span('m', -STAGE.r * Math.sin(CLIP), 0, STAGE.clipZ - 0.1, STAGE.r * Math.sin(CLIP), STAGE.h, STAGE.clipZ, C.black);
  for (let k = 0; k < 46; k++) {
    const a = (rand() * 2 - 1) * (CLIP - 0.05);
    const w = 0.04 + rand() * 0.16;
    const h = 0.015 + rand() * 0.07;
    // Most chips sit on the top edge, where boots catch.
    const y = rand() < 0.6 ? STAGE.h - h / 2 - 0.002 : 0.02 + rand() * (STAGE.h - 0.05);
    b.box('m', w, h, 0.01, C.primer, { x: (STAGE.r + 0.004) * Math.sin(a), y, z: -(STAGE.r + 0.004) * Math.cos(a), ry: -a });
  }
}

/** Cyan LED inlays: rings at r 3.0, 4.6 (one segment on a loose contact) and 7.8, and 16 spokes (two dark). */
function ledLines(b: Batch): void {
  const arc = (key: string, r: number, from: number, to: number, col: number) => {
    // The ring geometry's angle runs from +x counter-clockwise; ours from -z towards +x.
    b.add(key, new THREE.RingGeometry(r - 0.015, r + 0.015, Math.max(8, Math.ceil((to - from) * r * 6)), 1, Math.PI / 2 - to, to - from), col, { rx: -Math.PI / 2, y: LED_Y });
  };
  arc('led', 3.0, -Math.PI, Math.PI, C.cyan);
  // Ring 4.6: the flickering stretch on one side, the rest steady.
  arc('ledf', FLICKER_ARC.r, FLICKER_ARC.from, FLICKER_ARC.to, C.cyan);
  arc('led', FLICKER_ARC.r, FLICKER_ARC.to, Math.PI * 2 + FLICKER_ARC.from - 0, C.cyan);
  arc('led', 7.8, -CLIP + 0.05, CLIP - 0.05, C.cyan);
  for (let k = -5; k <= 5; k++) {
    const a = k * ((22.5 * Math.PI) / 180);
    const dead = DEAD_SPOKES.includes(k);
    b.box(dead ? 'g' : 'led', 0.03, 0.004, 6.4, dead ? DEAD_LED : C.cyan, { x: 4.6 * Math.sin(a), y: LED_Y, z: -4.6 * Math.cos(a), ry: -a });
  }
}

/** A flat black cable between two points on the stage, with gaffer tape over it at intervals. */
function cable(b: Batch, ax: number, az: number, bx: number, bz: number, w = 0.035): void {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  const yaw = Math.atan2(dx, dz);
  b.box('m', w, 0.012, len, 0x17181d, { x: (ax + bx) / 2, y: STAGE.h + 0.006, z: (az + bz) / 2, ry: yaw });
  for (let d = 0.35; d < len - 0.1; d += 0.9) b.box('m', w + 0.03, 0.013, 0.05, C.tape, { x: ax + (dx * d) / len, y: STAGE.h + 0.007, z: az + (dz * d) / len, ry: yaw });
}

/** Cable runs from every podium towards the middle, a trunk round the lectern disc to the wall. */
function cables(b: Batch, seats: readonly Spot[]): void {
  for (const s of seats) {
    const from = seatLocal(s, 0.12, PODIUM.z - 0.2);
    const a = Math.atan2(s.x, -s.z);
    const jx = 2.3 * Math.sin(a);
    const jz = -2.3 * Math.cos(a);
    cable(b, from.x, from.z, jx, jz);
    b.box('m', 0.12, 0.05, 0.09, 0x30323a, { x: jx, y: STAGE.h + 0.04, z: jz, ry: -a });
  }
  for (const dx of [-0.05, 0, 0.05]) {
    cable(b, dx, -2.3, 1.9 + dx, -1.0, 0.03);
    cable(b, 1.9 + dx, -1.0, 1.9 + dx, STAGE.clipZ - 0.4, 0.03);
  }
}
