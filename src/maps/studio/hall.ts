import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash01 } from '../../core/rng';
import { tag } from '../../scene/build';
import { arcBlock, type Batch } from './batch';
import { COLORS_STUDIO as C, RIG, ROOM, STAGE, STAND } from './config';
import { studioBenches } from './layout';
import { applauseSign, drapeTex, exitTex, posterTex, recSign, stainTex, type LetterSign } from './textures';

/** Everything of the hall the update animates: the signs and the moving heads' beams. */
export interface HallParts {
  rec: LetterSign;
  recMat: THREE.MeshBasicMaterial;
  applause: LetterSign;
  applauseMat: THREE.MeshBasicMaterial;
  exitMat: THREE.MeshBasicMaterial;
  /** The beam cones of the moving heads (all but the crooked one pan): one instanced mesh, one instance per head. */
  beams: Beam[];
  beamMesh: THREE.InstancedMesh;
  beamMat: THREE.MeshBasicMaterial;
}

export interface Beam {
  /** Instance index in `HallParts.beamMesh`. */
  index: number;
  /** Head position and the floor point the beam rests on. */
  from: THREE.Vector3;
  target: THREE.Vector3;
  phase: number;
  /** The crooked head's beam is stuck. */
  stuck: boolean;
}

/** Walls, ceiling and the light line along the side walls. */
function shell(b: Batch): void {
  const { halfW, zBack, zFront, height: H } = ROOM;
  const t = 0.3;
  b.span('m', -halfW - t, 0, zBack - t, halfW + t, H, zBack, C.wall);
  b.span('m', -halfW - t, 0, zFront, halfW + t, H, zFront + t, C.wall);
  b.span('m', -halfW - t, 0, zBack, -halfW, H, zFront, C.wall);
  b.span('m', halfW, 0, zBack, halfW + t, H, zFront, C.wall);
  b.span('m', -halfW, H, zBack, halfW, H + t, zFront, C.ceiling);
  for (const sx of [-1, 1]) {
    b.span('trim', sx * (halfW - 0.02), 3.0, zBack + 1, sx * (halfW - 0.06), 3.04, zFront - 1, C.cyan);
    b.span('m', sx * (halfW - 0.12), 0, zBack, sx * halfW, 0.25, zFront, 0x14161c);
  }
}

/** Three curved tiers of benches with carpet steps, aisle and end stairs, worn lanes, gum, torn and lopsided benches. */
function stand(b: Batch): void {
  const S = STAND;
  const lopsided = 10;
  S.radii.forEach((r, tier) => {
    const top = (tier + 1) * S.step;
    const r0 = r - S.half;
    const r1 = r + S.half;
    const aisle = S.aisle / r;
    const st = 0.09;
    const cuts = [-S.span, -S.span + st, -aisle, aisle, S.span - st, S.span];
    // Darker, flattened lanes along the aisle and the end stairs.
    for (let i = 0; i < 5; i++) b.add('m', arcBlock(r0, r1, cuts[i], cuts[i + 1], 0, top), i % 2 === 0 ? C.carpetWorn : C.carpet);
    // A nosing line on each step's front edge.
    b.add('m', arcBlock(r0, r0 + 0.04, -S.span, S.span, top - 0.01, top + 0.002), 0x44464e);
    // Gum on the carpet in front of the benches.
    for (let k = 0; k < 7; k++) {
      const a = (hash01(tier, k, 5) * 2 - 1) * S.span;
      const rr = r - 0.35 + hash01(tier, k, 6) * 0.2;
      b.cyl('m', 0.022, 0.022, 0.006, 0x7a6a72, { x: rr * Math.sin(a), y: top + 0.003, z: -rr * Math.cos(a) }, 6);
    }
  });
  studioBenches().forEach((bn, i) => {
    const len = (bn.a1 - bn.a0) * bn.r;
    const mid = (bn.a0 + bn.a1) / 2;
    const sy0 = bn.top + 0.38;
    if (i === lopsided) {
      // Tilted four degrees about its middle; the low end rests on a beer crate, the high end's leg is taller.
      const tilt = (4 * Math.PI) / 180;
      b.add('m', arcBlock(bn.r - S.benchIn, bn.r + S.benchOut, bn.a0 - mid, bn.a1 - mid, 0.38, S.benchH), C.upholstery, { y: bn.top, ry: -mid, rz: -tilt });
      const drop = (len / 2) * Math.sin(tilt);
      const leg = (a: number, h: number) => b.box('m', 0.08, h, 0.3, 0x25262c, { x: (bn.r + 0.05) * Math.sin(a), y: bn.top + h / 2, z: -(bn.r + 0.05) * Math.cos(a), ry: -a });
      leg(bn.a0 + 0.04 / bn.r, 0.38 + drop - 0.01);
      const ac = bn.a1 - 0.2 / bn.r;
      b.box('m', 0.34, 0.28, 0.3, C.crate, { x: (bn.r + 0.05) * Math.sin(ac), y: bn.top + 0.14, z: -(bn.r + 0.05) * Math.cos(ac), ry: -ac });
      b.box('m', 0.36, 0.03, 0.32, 0x7a5a30, { x: (bn.r + 0.05) * Math.sin(ac), y: bn.top + 0.265, z: -(bn.r + 0.05) * Math.cos(ac), ry: -ac });
      return;
    }
    b.add('m', arcBlock(bn.r - S.benchIn, bn.r + S.benchOut, bn.a0, bn.a1, sy0, bn.top + S.benchH), C.upholstery);
    for (const a of [bn.a0 + 0.06 / bn.r, bn.a1 - 0.06 / bn.r]) b.box('m', 0.08, 0.38, 0.28, 0x25262c, { x: (bn.r + 0.05) * Math.sin(a), y: bn.top + 0.19, z: -(bn.r + 0.05) * Math.cos(a), ry: -a });
    // Torn upholstery on some benches: foam showing yellow.
    if (hash01(i, 33) < 0.45) {
      const a = bn.a0 + (bn.a1 - bn.a0) * (0.2 + hash01(i, 34) * 0.6);
      const rr = bn.r + 0.04;
      b.box('m', 0.14, 0.004, 0.1, C.foam, { x: rr * Math.sin(a), y: bn.top + S.benchH + 0.002, z: -rr * Math.cos(a), ry: -a + hash01(i, 35) });
    }
  });
}

/** The black drape behind the stand (curved, with a gap for the fire exit), the fire exit and the entrance. */
function drapes(b: Batch, root: THREE.Object3D): void {
  const tex = drapeTex();
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
  // The two drape arcs and the two entrance drapes share one material, so they are one mesh.
  const cloth: THREE.BufferGeometry[] = [];
  const arc = (a0: number, a1: number) => {
    // Cylinder angle runs from +z; the stand lies towards -z.
    const g = new THREE.CylinderGeometry(STAND.drapeR, STAND.drapeR, ROOM.height, 40, 1, true, Math.PI - a1, a1 - a0);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 10);
    cloth.push(g.translate(0, ROOM.height / 2, 0));
  };
  const d = (55 * Math.PI) / 180;
  // The fire exit is cut into the drape at about -32 degrees.
  const door = (-32 * Math.PI) / 180;
  const w = 0.045;
  arc(-d, door - w);
  arc(door + w, d);
  const dx = (STAND.drapeR + 0.05) * Math.sin(door);
  const dz = -(STAND.drapeR + 0.05) * Math.cos(door);
  b.box('m', 1.05, 2.1, 0.1, 0x1c2a22, { x: dx, y: 1.05, z: dz, ry: -door });
  b.box('c', 0.7, 0.04, 0.04, C.chrome, { x: dx * 0.995, y: 1.0, z: dz * 0.995, ry: -door });
  // Entrance for the presenter at the +x end of the front wall: a drape with a gap, a dark passage behind it.
  const zc = ROOM.zFront - 0.25;
  b.box('mon', 0.8, 4.6, 0.04, 0x03081c, { x: 8.3, y: 2.3, z: ROOM.zFront - 0.06 });
  for (const [x0, x1] of [
    [6.5, 7.9],
    [8.7, 9.45],
  ] as const) {
    const g = new THREE.PlaneGeometry(x1 - x0, 5.2).rotateY(Math.PI);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (x1 - x0));
    cloth.push(g.translate((x0 + x1) / 2, 2.6, zc));
  }
  const drape = tag(new THREE.Mesh(mergeGeometries(cloth)!, mat), 'struct');
  drape.name = 'studio_drape';
  for (const g of cloth) g.dispose();
  root.add(drape);
  // Water stain on the drape above the entrance, a bucket on the floor under it.
  const stain = tag(
    new THREE.Mesh(new THREE.PlaneGeometry(0.7, 1.4).rotateY(Math.PI), new THREE.MeshStandardMaterial({ map: stainTex(), transparent: true, depthWrite: false, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2 })),
    'struct',
  );
  stain.position.set(9.0, 4.8, zc - 0.01);
  root.add(stain);
  b.cyl('m', 0.17, 0.14, 0.3, 0x8a8f99, { x: 9.0, y: 0.15, z: ROOM.zFront - 0.8 }, 12);
  b.cyl('m', 0.15, 0.15, 0.01, 0x2a2018, { x: 9.0, y: 0.28, z: ROOM.zFront - 0.8 }, 12);
}

/** Overhead truss ring with eight moving heads, junk on the floor, cameras, wedge monitor, acrylic table, signs. */
export function buildHall(b: Batch, root: THREE.Object3D): HallParts {
  shell(b);
  stand(b);
  drapes(b, root);
  const beams = rig(b, root);
  cameras(b);
  props(b);
  const signs = buildSigns(b, root);
  return { ...signs, beams: beams.beams, beamMesh: beams.beamMesh, beamMat: beams.beamMat };
}

const up = new THREE.Vector3(0, 1, 0);
const q = new THREE.Quaternion();

function rig(b: Batch, root: THREE.Object3D): { beams: Beam[]; beamMesh: THREE.InstancedMesh; beamMat: THREE.MeshBasicMaterial } {
  const cz = -2;
  const R = 6.4;
  const y = RIG.y;
  const pt = (a: number, r: number, h: number) => new THREE.Vector3(r * Math.sin(a), h, cz - r * Math.cos(a));
  // Two chords, rungs between them, drop rods to the ceiling.
  const n = 40;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    for (const dy of [-0.12, 0.12]) b.rod('c', pt(a0, R, y + dy), pt(a1, R, y + dy), 0.02, C.truss, 4);
    b.rod('c', pt(a0, R, y - 0.12), pt(a1, R, y + 0.12), 0.01, C.truss, 3);
  }
  for (let k = 0; k < 4; k++) b.rod('m', pt((k * Math.PI) / 2 + 0.4, R, y + 0.12), pt((k * Math.PI) / 2 + 0.4, R, ROOM.height), 0.015, C.fixture, 4);

  const beamMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: RIG.beamOpacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  // One cone geometry (white, fading towards the tip through its vertex colours) drawn RIG.heads times: the tint is the instance colour, the pose is set per frame.
  const len = RIG.beamLen;
  const cone = new THREE.CylinderGeometry(0.06, 0.06 + len * 0.16, len, 14, 1, true).translate(0, -len / 2, 0);
  const cs: number[] = [];
  const ys = cone.attributes.position;
  for (let i = 0; i < ys.count; i++) {
    const f = 1 + ys.getY(i) / len;
    cs.push(f, f, f);
  }
  cone.setAttribute('color', new THREE.Float32BufferAttribute(cs, 3));
  const beamMesh = tag(new THREE.InstancedMesh(cone, beamMat, RIG.heads), 'fx');
  beamMesh.name = 'studio_beams';
  // The instances move every frame, so a bounding sphere of the first pose would cull them wrongly.
  beamMesh.frustumCulled = false;
  root.add(beamMesh);
  const pose = new THREE.Matrix4();
  const beams: Beam[] = [];
  const tints = [0xffe9c8, 0x9ab8ff, 0xffd0a0, 0xc8d8ff];
  for (let k = 0; k < RIG.heads; k++) {
    const a = ((k + 0.5) * Math.PI * 2) / RIG.heads;
    const head = pt(a, R, y - 0.2);
    const crooked = k === RIG.crooked;
    // The target: a floor point inside the ring (the crooked one's beam is stuck on the audience).
    const target = crooked ? new THREE.Vector3(1.5, 1.0, -9.5) : pt(a + Math.PI, 1.5 + 2.5 * hash01(k, 91), 0.2);
    const dir = target.clone().sub(head).normalize();
    // Yoke from the truss, the lamp body hanging on it (crooked: swung 25 degrees out of line).
    b.box('m', 0.05, 0.2, 0.05, C.black, { x: head.x, y: head.y + 0.1, z: head.z });
    const sway = crooked ? (25 * Math.PI) / 180 : 0;
    const bodyDir = dir.clone().applyAxisAngle(new THREE.Vector3(1, 0, 0), sway);
    q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), bodyDir);
    const e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
    b.box('m', 0.24, 0.24, 0.36, C.fixture, { x: head.x, y: head.y, z: head.z, rx: e.x, ry: e.y, rz: e.z });
    const lp = head.clone().addScaledVector(bodyDir, 0.19);
    b.cyl('lens', 0.1, 0.1, 0.02, C.lens, { x: lp.x, y: lp.y, z: lp.z, ...eulerOf(bodyDir) }, 12);

    beamMesh.setColorAt(k, new THREE.Color(tints[k % tints.length]));
    beamMesh.setMatrixAt(k, pose.makeTranslation(lp.x, lp.y, lp.z));
    beams.push({ index: k, from: lp, target, phase: k * 1.3, stuck: crooked });
  }
  return { beams, beamMesh, beamMat };
}

/** Euler angles (XYZ) that turn +y onto `dir` when the part's axis is y: for cylinders (lens discs). */
function eulerOf(dir: THREE.Vector3) {
  q.setFromUnitVectors(up, dir);
  const e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
  return { rx: e.x, ry: e.y, rz: e.z };
}

/** Two pedestal TV cameras at the ends of the arc with tally lights; the right one's tally runs on a battery. */
function cameras(b: Batch): void {
  for (const side of [-1, 1]) {
    const a = side * ((48 * Math.PI) / 180);
    const x = 7.5 * Math.sin(a);
    const z = -7.5 * Math.cos(a);
    const yaw = Math.atan2(-x, -z);
    const base = (lx: number, y: number, lz: number) => ({ x: x + lx * Math.cos(yaw) + lz * Math.sin(yaw), y, z: z - lx * Math.sin(yaw) + lz * Math.cos(yaw) });
    const y0 = STAGE.h;
    b.cyl('m', 0.4, 0.4, 0.08, C.fixture, { x, y: y0 + 0.07, z }, 16);
    for (let k = 0; k < 3; k++) b.cyl('m', 0.05, 0.05, 0.06, 0x000000, { x: x + 0.34 * Math.cos(k * 2.09), y: y0 + 0.03, z: z + 0.34 * Math.sin(k * 2.09) }, 8);
    b.cyl('c', 0.07, 0.07, 1.1, C.chrome, { x, y: y0 + 0.65, z }, 10);
    b.cyl('c', 0.1, 0.1, 0.12, C.truss, { x, y: y0 + 1.2, z }, 10);
    b.box('m', 0.4, 0.36, 0.62, 0x22252c, { ...base(0, y0 + 1.4, 0.05), ry: yaw });
    b.box('m', 0.12, 0.14, 0.34, 0x16181d, { ...base(0, y0 + 1.66, 0.0), ry: yaw });
    b.cyl('m', 0.12, 0.12, 0.3, 0x0d0e12, { ...base(0, y0 + 1.4, 0.5), rx: Math.PI / 2, ry: yaw, order: 'YXZ' }, 14);
    b.box('m', 0.34, 0.26, 0.2, 0x0d0e12, { ...base(0, y0 + 1.4, 0.68), ry: yaw });
    b.box(side < 0 ? 'tally' : 'tallyOn', 0.05, 0.05, 0.02, 0xff2a18, { ...base(0, y0 + 1.6, 0.36), ry: yaw });
    // Handles.
    for (const sx of [-1, 1]) b.rod('m', new THREE.Vector3(base(sx * 0.2, y0 + 1.4, -0.2).x, y0 + 1.4, base(sx * 0.2, y0 + 1.4, -0.2).z), new THREE.Vector3(base(sx * 0.3, y0 + 1.1, -0.9).x, y0 + 1.1, base(sx * 0.3, y0 + 1.1, -0.9).z), 0.015, 0x0d0e12, 5);
  }
}

/** Floor prompter wedge, acrylic table, flight case with the junk on it, sandbag, cable coil. */
function props(b: Batch): void {
  const y0 = STAGE.h;
  // The wedge monitor at the arc's foot, facing the presenter.
  b.box('m', 0.7, 0.1, 0.34, C.fixture, { x: 0.9, y: y0 + 0.05, z: -3.2 });
  b.box('m', 0.7, 0.03, 0.36, C.fixture, { x: 0.9, y: y0 + 0.17, z: -3.2, rx: (38 * Math.PI) / 180 });
  b.box('mon', 0.62, 0.005, 0.28, 0x1a3fbf, { x: 0.9, y: y0 + 0.19, z: -3.19, rx: (38 * Math.PI) / 180 });
  // Acrylic table top (transparent).
  b.box('acr', 0.8, 0.03, 0.8, 0xaad8e8, { x: -3.8, y: y0 + 0.49, z: 1.9 });
  // Flight case with a coffee cup, a coiled cable and a sandbag by the left wing.
  b.box('m', 0.9, 0.5, 0.55, 0x15171c, { x: -6.0, y: y0 + 0.25, z: 3.0, ry: 0.4 });
  for (const sx of [-1, 1]) b.box('c', 0.05, 0.52, 0.57, C.truss, { x: -6.0 + sx * 0.42 * Math.cos(0.4), y: y0 + 0.25, z: 3.0 - sx * 0.42 * Math.sin(0.4), ry: 0.4 });
  b.cyl('m', 0.04, 0.03, 0.1, 0xe8e6de, { x: -6.1, y: y0 + 0.55, z: 3.05 }, 8);
  b.ring('m', 0.14, 0.02, 0x101010, { x: -5.4, y: y0 + 0.03, z: 3.2 }, 12);
  b.ring('m', 0.1, 0.02, 0x101010, { x: -5.4, y: y0 + 0.07, z: 3.2 }, 12);
  b.box('m', 0.34, 0.12, 0.2, 0x2a2e24, { x: -6.7, y: y0 + 0.06, z: 2.4, ry: 0.7 });
}

/** The recording sign over the entrance, the applause box over the audience, the exit sign and the casting poster. */
function buildSigns(b: Batch, root: THREE.Object3D): Pick<HallParts, 'rec' | 'recMat' | 'applause' | 'applauseMat' | 'exitMat'> {
  const rec = recSign();
  const recMat = new THREE.MeshBasicMaterial({ map: rec.texture });
  const recMesh = tag(new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.375).rotateY(Math.PI), recMat), 'light');
  recMesh.position.set(8.3, 5.7, ROOM.zFront - 0.3);
  root.add(recMesh);
  b.box('m', 1.56, 0.43, 0.1, C.black, { x: 8.3, y: 5.7, z: ROOM.zFront - 0.22 });

  const applause = applauseSign();
  const applauseMat = new THREE.MeshBasicMaterial({ map: applause.texture });
  const apMesh = tag(new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.45), applauseMat), 'light');
  apMesh.position.set(0, 4.9, -9.0);
  root.add(apMesh);
  b.box('m', 1.88, 0.53, 0.14, C.black, { x: 0, y: 4.9, z: -9.08 });
  for (const sx of [-0.7, 0.7]) b.rod('m', new THREE.Vector3(sx, 5.16, -9.08), new THREE.Vector3(sx, ROOM.height, -9.08), 0.012, C.fixture, 4);

  const exitMat = new THREE.MeshBasicMaterial({ map: exitTex() });
  const door = (-32 * Math.PI) / 180;
  const ex = tag(new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.23), exitMat), 'light');
  const r = STAND.drapeR - 0.04;
  ex.position.set(r * Math.sin(door), 2.5, -r * Math.cos(door));
  ex.rotation.y = -door;
  root.add(ex);

  const poster = tag(new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.69), new THREE.MeshStandardMaterial({ map: posterTex(), roughness: 0.9, metalness: 0 })), 'struct');
  poster.position.set(-ROOM.halfW + 0.02, 1.6, -2.5);
  poster.rotation.y = Math.PI / 2;
  root.add(poster);
  return { rec, recMat, applause, applauseMat, exitMat };
}
