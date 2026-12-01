import * as THREE from 'three';
import { COLORS } from '../../config';
import { tag, type Role } from '../../scene/build';
import type { Spot } from '../types';
import { Batch } from './batch';
import { ARC, COLORS_STUDIO as C, DESK, PODIUM, ROOM, STAND, TRUSS, WALL } from './config';
import { seatLocal } from './layout';
import { floorTex, wallTex } from './textures';

/** Glowing material groups, each dimmed on its own (power, the exit sign's bad contact). */
export type GlowKey = 'trim' | 'lens' | 'buzz' | 'exit';

export interface StudioParts {
  glow: Record<GlowKey, THREE.MeshBasicMaterial>;
  /** The spotlight cones (additive); their opacity follows the supply. */
  beam: THREE.MeshBasicMaterial;
  /** The video wall's screen; its texture offset drifts with the clock. */
  wall: THREE.MeshBasicMaterial;
}

const up = new THREE.Vector3(0, 1, 0);
const fwd = new THREE.Vector3(0, 0, 1);
const q = new THREE.Quaternion();
const eul = new THREE.Euler();

/** Euler angles (XYZ, what `Batch` takes) that turn `axis` onto `dir`. */
const aim = (axis: THREE.Vector3, dir: THREE.Vector3) => {
  eul.setFromQuaternion(q.setFromUnitVectors(axis, dir), 'XYZ');
  return { rx: eul.x, ry: eul.y, rz: eul.z };
};

/** Everything static in one pass; returns the handles the update needs. */
export function buildStudio(root: THREE.Object3D, seats: readonly Spot[]): StudioParts {
  const b = new Batch();
  shell(b);
  videoFrame(b);
  presenterDesk(b);
  seats.forEach((s, i) => podium(b, s, i));
  audienceStand(b);
  truss(b, seats);
  exits(b);

  const vc = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  const glowMat = () => new THREE.MeshBasicMaterial({ vertexColors: true });
  const glow: Record<GlowKey, THREE.MeshBasicMaterial> = { trim: glowMat(), lens: glowMat(), buzz: glowMat(), exit: glowMat() };
  const beam = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: TRUSS.beamOpacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const mats: Record<string, THREE.Material> = {
    m: vc({ roughness: 0.85, metalness: 0.05 }),
    g: vc({ roughness: 0.28, metalness: 0.2 }),
    c: vc({ roughness: 0.25, metalness: 0.8 }),
    beam,
    ...Object.fromEntries(Object.entries(glow).map(([k, v]) => [`glow_${k}`, v])),
  };
  const roles: Record<string, Role> = { beam: 'fx', glow_trim: 'light', glow_lens: 'light', glow_buzz: 'light', glow_exit: 'light' };
  b.build(root, mats, roles);

  // Dark polished floor, one tile per 1.2 m.
  const tex = floorTex();
  const fw = ROOM.halfW * 2;
  const fd = ROOM.zFront - ROOM.zBack;
  tex.repeat.set(fw / 1.2, fd / 1.2);
  const floor = tag(new THREE.Mesh(new THREE.PlaneGeometry(fw, fd).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.18, metalness: 0.35 })), 'struct');
  floor.position.set(0, 0, (ROOM.zFront + ROOM.zBack) / 2);
  root.add(floor);

  // The video wall: a plane facing the players (-z).
  const wall = new THREE.MeshBasicMaterial({ map: wallTex() });
  const screen = tag(new THREE.Mesh(new THREE.PlaneGeometry(WALL.w, WALL.h).rotateY(Math.PI), wall), 'light');
  // A hair in front of the frame's backing panel, which would z-fight with it.
  screen.position.set(0, WALL.y0 + WALL.h / 2, ROOM.zFront - WALL.gap - 0.01);
  root.add(screen);

  return { glow, beam, wall };
}

/** Floor-to-ceiling box room with a light strip along each side wall. */
function shell(b: Batch): void {
  const { halfW, zBack, zFront, height: H } = ROOM;
  const t = 0.3;
  b.span('m', -halfW - t, 0, zBack - t, halfW + t, H, zBack, C.wall);
  b.span('m', -halfW - t, 0, zFront, halfW + t, H, zFront + t, C.wall);
  b.span('m', -halfW - t, 0, zBack, -halfW, H, zFront, C.wall);
  b.span('m', halfW, 0, zBack, halfW + t, H, zFront, C.wall);
  b.span('m', -halfW, H, zBack, halfW, H + t, zFront, C.ceiling);
  // Skirting and a light strip along both side walls, so the room has an edge to read.
  for (const sx of [-1, 1]) {
    b.span('glow_trim', sx * (halfW - 0.02), 3.0, zBack + 1, sx * (halfW - 0.06), 3.06, zFront - 1, C.trim);
    b.span('m', sx * (halfW - 0.12), 0, zBack, sx * halfW, 0.25, zFront, C.stand);
  }
}

/** The video wall's frame: four bars around the screen and a backing panel. */
function videoFrame(b: Batch): void {
  const { w, h, y0, gap, frame: f } = WALL;
  const z = ROOM.zFront;
  const zs = z - gap;
  b.span('m', -w / 2 - f, y0 - f, zs, w / 2 + f, y0 + h + f, z, C.stand);
  b.span('c', -w / 2 - f, y0 - f, zs - 0.12, w / 2 + f, y0, zs, C.truss);
  b.span('c', -w / 2 - f, y0 + h, zs - 0.12, w / 2 + f, y0 + h + f, zs, C.truss);
  b.span('c', -w / 2 - f, y0, zs - 0.12, -w / 2, y0 + h, zs, C.truss);
  b.span('c', w / 2, y0, zs - 0.12, w / 2 + f, y0 + h, zs, C.truss);
  // A light line under the frame.
  b.span('glow_trim', -w / 2, y0 - f - 0.1, zs - 0.06, w / 2, y0 - f - 0.06, zs - 0.02, C.trim);
}

/** The presenter's desk on its round riser; the front (towards the players) is -z. */
function presenterDesk(b: Batch): void {
  const { w, d, h, z, riserR, riserH } = DESK;
  b.cyl('glow_trim', riserR + 0.05, riserR + 0.05, 0.04, C.trim, { y: 0.02 }, 48);
  b.cyl('m', riserR, riserR, riserH, C.riser, { y: riserH / 2 }, 48);
  b.box('m', w, h, d, C.desk, { y: riserH + h / 2, z });
  b.box('g', w + 0.1, 0.05, d + 0.1, C.deskTop, { y: riserH + h + 0.025, z });
  b.box('glow_trim', w - 0.3, 0.07, 0.02, C.trim, { y: riserH + 0.55, z: z - d / 2 - 0.01 });
}

/** One contestant's podium and stool. All offsets are in the seat's own frame (+z towards the desk). */
function podium(b: Batch, s: Spot, i: number): void {
  const P = PODIUM;
  const at = (lx: number, y: number, lz: number) => ({ ...seatLocal(s, lx, lz), y, ry: s.yaw });
  const depth = P.zFar - P.zNear;
  const mid = (P.zNear + P.zFar) / 2;
  // Side cheeks, front panel, top.
  for (const sx of [-1, 1]) b.box('m', 0.04, P.top - 0.02, depth, C.podium, at(sx * (P.width / 2 - 0.02), (P.top - 0.02) / 2, mid));
  b.box('m', P.width, P.top - 0.05, P.panel, C.podium, at(0, (P.top - 0.05) / 2, P.zFar - P.panel / 2));
  b.box('g', P.width + 0.04, P.topThick, depth + 0.04, C.podiumTop, at(0, P.top - P.topThick / 2, mid));
  // Lights on the front: a blue base line, the player's colour under the desk top, and the buzzer.
  const col = COLORS.players[i % COLORS.players.length];
  b.box('glow_trim', P.width - 0.12, 0.035, 0.012, C.trim, at(0, 0.18, P.zFar + 0.006));
  b.box('glow_buzz', P.width - 0.08, 0.05, 0.012, col, at(0, P.top - 0.12, P.zFar + 0.006));
  b.cyl('glow_buzz', P.buzzerR, P.buzzerR, 0.025, col, at(0, P.top + 0.012, P.buzzerZ), 14);
  // Foot bar for the dangling feet (the seated rig's soles are 0.26 above the floor).
  b.box('c', P.width - 0.1, 0.03, 0.05, C.chrome, at(0, P.footBarY, P.footBarZ));
  // Stool: base, pole, seat.
  const sy = ARC.seatY;
  b.cyl('c', P.baseR, P.baseR, 0.03, C.chrome, at(0, 0.015, 0));
  b.cyl('c', P.stoolPole, P.stoolPole, sy - 0.08, C.chrome, at(0, (sy - 0.08) / 2, 0), 10);
  b.cyl('m', P.stoolSeat, P.stoolSeat, P.stoolSeatThick, C.stool, at(0, sy - 0.055, 0), 20);
}

/** Tiered benches behind the players (empty in phase A). */
function audienceStand(b: Batch): void {
  const S = STAND;
  const total = S.segments * S.segW + (S.segments - 1) * S.gap;
  for (let r = 0; r < S.rows; r++) {
    const z = S.z0 - r * S.rowPitch;
    const top = (r + 1) * S.riseStep;
    b.span('m', -total / 2 - 0.2, 0, z - S.rowPitch / 2, total / 2 + 0.2, top, z + S.rowPitch / 2, C.stand);
    for (let k = 0; k < S.segments; k++) {
      const x = -total / 2 + S.segW / 2 + k * (S.segW + S.gap);
      b.box('m', S.segW, S.benchH, S.benchD, C.bench, { x, y: top + S.benchH / 2, z: z + 0.15 });
      b.box('m', S.segW, 0.3, 0.06, C.bench, { x, y: top + S.benchH + 0.15, z: z - 0.12 });
    }
  }
}

/** Lighting truss over the arc with one spotlight per podium, each throwing a faint cone. */
function truss(b: Batch, seats: readonly Spot[]): void {
  const { z, y, halfW } = TRUSS;
  for (const dz of [-0.25, 0.25]) {
    for (const dy of [-0.25, 0.25]) b.span('c', -halfW, y + dy - 0.03, z + dz - 0.03, halfW, y + dy + 0.03, z + dz + 0.03, C.truss);
    for (let x = -halfW; x <= halfW + 0.01; x += 0.5) b.box('c', 0.03, 0.5, 0.03, C.truss, { x, y, z: z + dz });
  }
  for (const x of [-halfW + 0.2, -2.2, 2.2, halfW - 0.2]) b.box('m', 0.04, ROOM.height - y - 0.25, 0.04, C.fixture, { x, y: (ROOM.height + y + 0.25) / 2, z });

  const target = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const lens = new THREE.Vector3();
  const end = new THREE.Vector3();
  for (const s of seats) {
    pos.set(s.x * 0.85, y - 0.55, z);
    target.set(s.x, TRUSS.aimY, s.z);
    dir.subVectors(target, pos).normalize();
    // Yoke from the truss, then the lamp body and its lens, turned onto the podium.
    b.box('m', 0.04, 0.3, 0.04, C.fixture, { x: pos.x, y: pos.y + 0.2, z: pos.z });
    const turn = aim(fwd, dir);
    b.box('m', 0.24, 0.24, 0.34, C.fixture, { x: pos.x, y: pos.y, z: pos.z, ...turn });
    lens.copy(pos).addScaledVector(dir, 0.18);
    b.box('glow_lens', 0.19, 0.19, 0.02, C.lens, { x: lens.x, y: lens.y, z: lens.z, ...turn });
    // The beam runs on to the floor: narrow at the lens, wide where it lands.
    end.copy(pos).addScaledVector(dir, -pos.y / dir.y);
    const len = lens.distanceTo(end);
    const cone = new THREE.CylinderGeometry(0.08, 0.08 + len * TRUSS.beamSpread, len, 16, 1, true);
    b.add('beam', cone, C.beam, { x: (lens.x + end.x) / 2, y: (lens.y + end.y) / 2, z: (lens.z + end.z) / 2, ...aim(up, dir.clone().negate()) });
    cone.dispose();
  }
}

/** Two emergency exit signs (no lettering in phase A): they keep glowing when the supply fails. */
function exits(b: Batch): void {
  b.box('glow_exit', 0.55, 0.2, 0.05, C.exit, { x: 7.2, y: 3.4, z: ROOM.zBack + 0.03 });
  b.box('glow_exit', 0.55, 0.2, 0.05, C.exit, { x: -7.8, y: 3.4, z: ROOM.zFront - 0.03 });
}
