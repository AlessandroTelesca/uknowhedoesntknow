import * as THREE from 'three';
import { COLORS } from '../../config';
import { tag } from '../../scene/build';
import type { Spot } from '../types';
import type { Batch } from './batch';
import { ARC, COLORS_STUDIO as C, LECTERN, PODIUM, STAGE } from './config';
import { seatLocal } from './layout';
import { discTex, podiumAtlas, podiumCell } from './textures';

/** Slope of a podium's lid towards the contestant. */
const LID = (20 * Math.PI) / 180;

/** What the update needs from the podiums: the screens mesh with its dynamic vertex colours, and the lectern disc. */
export interface PodiumParts {
  /** One mesh for all front screens and back strips: a vertex colour per corner carries each screen's brightness. */
  screens: THREE.Mesh;
  screenMat: THREE.MeshBasicMaterial;
  /** First vertex index of each seat's front screen (4 corners). */
  screenAt: number[];
  disc: THREE.Mesh;
  discMat: THREE.MeshBasicMaterial;
  discTex: THREE.Texture;
}

/** A cage of chrome rings round a column: rings grow from `r0` at `y0` to `r1` at `y1`, three thin rods along the cone. */
function cage(b: Batch, at: (lx: number, y: number, lz: number) => { x: number; y: number; z: number }, r0: number, r1: number, y0: number, y1: number, n: number, tube: number, rods = 3): void {
  const ringAt = (j: number) => ({ y: y0 + ((y1 - y0) * j) / (n - 1), r: r0 + ((r1 - r0) * j) / (n - 1) });
  for (let j = 0; j < n; j++) {
    const { y, r } = ringAt(j);
    const p = at(0, y, 0);
    b.ring('c', r, tube, C.chrome, { x: p.x, y: p.y, z: p.z }, 24);
  }
  const a = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let k = 0; k < rods; k++) {
    const ang = Math.PI / 2 + (k * Math.PI * 2) / rods;
    const lo = at(r0 * Math.cos(ang), y0, r0 * Math.sin(ang));
    const hi = at(r1 * Math.cos(ang), y1, r1 * Math.sin(ang));
    b.rod('c', a.set(lo.x, lo.y, lo.z), c.set(hi.x, hi.y, hi.z), tube * 0.7, C.chrome, 5);
  }
}

/** Every contestant's podium, stool and screens, the lectern with its LED disc, and the guest corner's lectern. */
export function buildPodiums(b: Batch, root: THREE.Object3D, seats: readonly Spot[]): PodiumParts {
  const P = PODIUM;
  const top = STAGE.h;
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const screenAt: number[] = [];
  /** Adds a quad (corners in order bl, br, tr, tl as seen by the viewer) with the atlas cell. */
  const quad = (c: THREE.Vector3[], cell: [number, number, number, number], flip: boolean) => {
    const base = pos.length / 3;
    // Viewed from the front u grows to the viewer's right, from behind to their left: `flip` mirrors the cell.
    const [u0, v0, u1, v1] = cell;
    const us = flip ? [u1, u0, u0, u1] : [u0, u1, u1, u0];
    c.forEach((p, k) => {
      pos.push(p.x, p.y, p.z);
      uv.push(us[k], k < 2 ? v0 : v1);
      col.push(1, 1, 1);
    });
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  seats.forEach((s, i) => {
    const off = i === P.offMarkSeat ? P.offMark : 0;
    const at = (lx: number, y: number, lz: number) => ({ ...seatLocal(s, lx + off, lz + P.z), y });
    const colr = COLORS.players[i % COLORS.players.length];
    const hw = P.headW / 2;
    // Plinth, pole, the ring cage and the head unit's brushed bezel.
    const pl = at(0, top + 0.02, 0);
    b.cyl('g', P.plinthR, P.plinthR, 0.04, C.black, { ...pl, ry: s.yaw }, 24);
    const pole = at(0, (top + 0.04 + P.top - P.headH) / 2, 0);
    b.cyl('c', 0.025, 0.025, P.top - P.headH - top - 0.04, C.chrome, pole, 8);
    cage(b, at, P.r0, P.r1, top + 0.1, P.top - P.headH - 0.03, P.rings, P.tube);
    // The head unit: a body whose top slopes down towards the contestant (a slanted lid with a dark tablet), a flat front panel up to the full height.
    const rise = 0.28 * Math.sin(LID);
    const bodyH = P.headH - rise;
    b.box('b', P.headW, bodyH, P.headD, C.alu, { ...at(0, P.top - P.headH + bodyH / 2, 0), ry: s.yaw });
    b.box('b', P.headW, rise, 0.03, C.alu, { ...at(0, P.top - rise / 2, P.headD / 2 - 0.015), ry: s.yaw });
    const lidY = P.top - rise / 2;
    b.box('b', P.headW, 0.02, 0.28, C.alu, { ...at(0, lidY, -0.03), ry: s.yaw, rx: -LID, order: 'YXZ' });
    b.box('m', P.headW - 0.1, 0.006, 0.2, 0x050608, { ...at(0, lidY + 0.012, -0.034), ry: s.yaw, rx: -LID, order: 'YXZ' });
    // The seat's colour as a line along the bottom of the head unit, front and back.
    const e = P.headD / 2 + 0.004;
    for (const sz of [1, -1]) {
      const l = at(0, P.top - P.headH + 0.022, sz * e);
      b.box('seat', P.headW - 0.1, 0.016, 0.006, colr, { ...l, ry: s.yaw });
    }
    // Stool on the stage: base, pole, seat; a foot bar under the soles with two posts.
    const sy = ARC.seatY;
    const st = (lx: number, y: number, lz: number) => ({ ...seatLocal(s, lx, lz), y });
    b.cyl('c', P.baseR, P.baseR, 0.03, C.chrome, st(0, top + 0.015, 0), 24);
    b.cyl('c', P.stoolPole, P.stoolPole, sy - 0.08 - top, C.chrome, st(0, (sy - 0.08 + top) / 2, 0), 10);
    b.cyl('m', P.stoolSeat, P.stoolSeat, P.stoolSeatThick, 0x1a1c24, st(0, sy - 0.055, 0), 20);
    b.box('c', 0.5, 0.03, 0.05, C.chrome, { ...st(0, 0.24, 0.45), ry: s.yaw });
    for (const sx of [-0.2, 0.2]) b.box('c', 0.03, 0.24 - top, 0.03, C.chrome, { ...st(sx, (0.24 + top) / 2, 0.45), ry: s.yaw });

    // Front screen (towards the lectern) and the back strip (towards the contestant), in world space.
    const w = (lx: number, y: number, lz: number) => {
      const p = at(lx, y, lz);
      return new THREE.Vector3(p.x, y, p.z);
    };
    const zf = P.headD / 2 + 0.002;
    const sw = hw - P.bezel;
    const y0 = P.top - P.headH + P.bezel;
    const y1 = P.top - P.bezel;
    screenAt.push(pos.length / 3);
    quad([w(-sw, y0, zf), w(sw, y0, zf), w(sw, y1, zf), w(-sw, y1, zf)], podiumCell(i, 'front'), false);
    const zb = -P.headD / 2 - 0.002;
    quad([w(sw, P.top - P.headH + 0.05, zb), w(-sw, P.top - P.headH + 0.05, zb), w(-sw, P.top - P.headH + 0.05 + 0.12, zb), w(sw, P.top - P.headH + 0.05 + 0.12, zb)], podiumCell(i, 'back'), false);
  });

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const colors = new THREE.Float32BufferAttribute(col, 3);
  colors.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('color', colors);
  g.setIndex(idx);
  const screenMat = new THREE.MeshBasicMaterial({ map: podiumAtlas(), vertexColors: true });
  const screens = tag(new THREE.Mesh(g, screenMat), 'light');
  root.add(screens);

  const { disc, discMat, tex } = lectern(b, root);
  guestCorner(b);
  return { screens, screenMat, screenAt, disc, discMat, discTex: tex };
}

/** The presenter's lectern on its raised LED disc. */
function lectern(b: Batch, root: THREE.Object3D): { disc: THREE.Mesh; discMat: THREE.MeshBasicMaterial; tex: THREE.Texture } {
  const L = LECTERN;
  const y0 = STAGE.h;
  b.cyl('g', L.discR + 0.03, L.discR + 0.03, L.discH, C.black, { y: y0 + L.discH / 2 }, 48);
  const tex = discTex();
  tex.center.set(0.5, 0.5);
  const discMat = new THREE.MeshBasicMaterial({ map: tex });
  const disc = tag(new THREE.Mesh(new THREE.CircleGeometry(L.discR, 48).rotateX(-Math.PI / 2), discMat), 'light');
  disc.position.y = y0 + L.discH + 0.002;
  root.add(disc);
  lecternBody(b, 0, 0, y0 + L.discH, 1, 0);
  return { disc, discMat, tex };
}

/** One lectern (ring cage, hub with bolts, slanted brushed slab) at x, z with a scale; `yaw` turns it. */
export function lecternBody(b: Batch, x: number, z: number, y0: number, scale: number, yaw: number): void {
  const L = LECTERN;
  const spot = { x, y: 0, z, yaw };
  const at = (lx: number, y: number, lz: number) => ({ ...seatLocal(spot, lx, lz), y });
  const top = L.column * scale;
  b.cyl('c', 0.08 * scale, 0.1 * scale, 0.08 * scale, C.chrome, { x, y: y0 + 0.04 * scale, z }, 16);
  b.cyl('c', 0.04 * scale, 0.04 * scale, top, C.chrome, { x, y: y0 + top / 2, z }, 10);
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3;
    b.cyl('c', 0.012 * scale, 0.012 * scale, 0.02 * scale, 0x8a8f99, at(Math.cos(a) * 0.08 * scale, y0 + 0.09 * scale, Math.sin(a) * 0.08 * scale), 6);
  }
  cage(b, at, L.r0 * scale, L.r1 * scale, y0 + 0.12 * scale, y0 + (L.column - 0.1) * scale, L.rings, 0.014 * scale);
  // Slanted slab, higher at the players' side, brushed metal; a cyan light line under its front edge.
  b.box('b', L.slabW * scale, L.slabT * scale, L.slabD * scale, C.alu, { x, y: y0 + (L.column + 0.02) * scale, z, ry: yaw, rx: L.tilt, order: 'YXZ' });
  b.box('led', L.slabW * scale - 0.1, 0.012, 0.01, C.cyan, { ...at(0, y0 + (L.column - 0.03) * scale, (-L.slabD / 2 + 0.01) * scale), ry: yaw });
}

/** Guest corner: a small second lectern, a lone stool, a low acrylic table with an ice bucket and two bottles. */
function guestCorner(b: Batch): void {
  const y0 = STAGE.h;
  lecternBody(b, -5.0, 1.1, y0, 0.8, 0.25);
  // The lone stool.
  b.cyl('c', 0.2, 0.2, 0.03, C.chrome, { x: -5.9, y: y0 + 0.015, z: 2.0 }, 16);
  b.cyl('c', 0.03, 0.03, 0.6, C.chrome, { x: -5.9, y: y0 + 0.33, z: 2.0 }, 8);
  b.cyl('m', 0.18, 0.18, 0.05, 0x1a1c24, { x: -5.9, y: y0 + 0.66, z: 2.0 }, 16);
  // Acrylic table (the top itself is the transparent mesh in the hall batch), legs and what stands on it.
  for (const [dx, dz] of [
    [-0.3, -0.3],
    [0.3, -0.3],
    [-0.3, 0.3],
    [0.3, 0.3],
  ]) b.box('m', 0.02, 0.48, 0.02, 0xc8d8e0, { x: -3.8 + dx, y: y0 + 0.24, z: 1.9 + dz });
  b.cyl('c', 0.11, 0.08, 0.2, 0xb0b6c0, { x: -3.8, y: y0 + 0.6, z: 1.9 }, 14);
  b.cyl('m', 0.03, 0.03, 0.26, 0x1f5a2a, { x: -3.95, y: y0 + 0.62, z: 1.78 }, 8);
  b.cyl('m', 0.03, 0.03, 0.26, 0x6a3a14, { x: -3.65, y: y0 + 0.62, z: 2.0 }, 8);
}
