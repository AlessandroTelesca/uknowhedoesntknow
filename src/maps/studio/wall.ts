import * as THREE from 'three';
import { hash01 } from '../../core/rng';
import { tag } from '../../scene/build';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { arcBlock, type Batch } from './batch';
import { COLORS_STUDIO as C, ROOM, WALL } from './config';
import { seatLocal } from './layout';
import { deadTex, panelWindow, searchTex, testPatternTex, WallCanvas } from './wallart';

/** Centre of the wall's circle: in front of the wall, on the stage side. */
const ZC = ROOM.zFront - WALL.off - WALL.r;
/** Angular pitch of the panels (panel plus gap, in radians) and the half angle a panel covers. */
const PITCH = (WALL.panelW + WALL.gap) / WALL.r;
const HALF = WALL.panelW / 2 / WALL.r;
const EDGE = ((WALL.panels - 1) / 2) * PITCH + HALF;

/** Angle of panel `i`'s middle seen from the wall's circle centre (positive towards +x). Panel 0 is on the viewer's left, which is +x for people facing the wall. */
const panelAngle = (i: number) => (((WALL.panels - 1) / 2) - i) * PITCH;
const wallPoint = (r: number, th: number): [number, number] => [r * Math.sin(th), ZC + r * Math.cos(th)];

export interface WallParts {
  /** The three live panels as one mesh: the programme (or the search screen) on all of them, one vertex colour per panel for its supply. */
  liveMesh: THREE.Mesh;
  liveMat: THREE.MeshBasicMaterial;
  /** Vertex colours of `liveMesh` (dynamic); `liveVerts` vertices per panel, in the order of `liveIdx`. */
  liveColors: THREE.BufferAttribute;
  liveVerts: number;
  /** The dead and the frozen panel: a mesh and a material each, because their pictures are their own textures. */
  deadMat: THREE.MeshBasicMaterial;
  frozenMat: THREE.MeshBasicMaterial;
  live: WallCanvas;
  /** Indices of the panels that show the programme (not dead, not frozen). */
  liveIdx: number[];
  search: THREE.CanvasTexture;
}

/**
 * The video wall: five panels on a concave arc in three draw calls (the live ones fused, the dead one,
 * the frozen one); truss gaps, kick strip with LED dots. *Why fused:* the live panels share the
 * programme texture and a supply that only differs per panel in time, so a per-panel brightness
 * is a vertex colour (material colour times vertex colour is what five materials did before).
 */
export function buildWall(b: Batch, root: THREE.Object3D, seed: number): WallParts {
  const live = new WallCanvas();
  const liveIdx = [...Array(WALL.panels).keys()].filter((i) => i !== WALL.dead && i !== WALL.frozen);
  const search = searchTex(liveIdx);
  const own = (i: number, tex: THREE.Texture) => {
    const mat = new THREE.MeshBasicMaterial({ map: tex });
    root.add(tag(new THREE.Mesh(panelGeo(panelAngle(i), 0, 1), mat), 'light'));
    return mat;
  };
  const deadMat = own(WALL.dead, deadTex());
  const frozenMat = own(WALL.frozen, testPatternTex());
  const geos = liveIdx.map((i) => {
    const [u0, u1] = panelWindow(i);
    return panelGeo(panelAngle(i), u0, u1);
  });
  const liveVerts = geos[0].attributes.position.count;
  const liveGeo = mergeGeometries(geos)!;
  for (const g of geos) g.dispose();
  const liveColors = new THREE.Float32BufferAttribute(new Array(liveVerts * liveIdx.length * 3).fill(1), 3);
  liveColors.setUsage(THREE.DynamicDrawUsage);
  liveGeo.setAttribute('color', liveColors);
  const liveMat = new THREE.MeshBasicMaterial({ map: live.texture, vertexColors: true });
  const liveMesh = tag(new THREE.Mesh(liveGeo, liveMat), 'light');
  liveMesh.name = 'studio_wall_live';
  root.add(liveMesh);
  backing(b);
  gaps(b);
  dotRail(b, seed);
  return { liveMesh, liveMat, liveColors, liveVerts, deadMat, frozenMat, live, liveIdx, search };
}

/** A panel as a strip of quads on the arc, facing the circle's centre; UVs span the window u0..u1. */
function panelGeo(centre: number, u0: number, u1: number): THREE.BufferGeometry {
  const n = 10;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let k = 0; k <= n; k++) {
    // Left to right as the viewer sees it: the angle falls.
    const th = centre + HALF - (2 * HALF * k) / n;
    const [x, z] = wallPoint(WALL.r, th);
    pos.push(x, WALL.y0, z, x, WALL.y0 + WALL.h, z);
    const u = u0 + ((u1 - u0) * k) / n;
    uv.push(u, 0, u, 1);
    if (k > 0) {
      const a = (k - 1) * 2;
      idx.push(a, a + 2, a + 3, a, a + 3, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Black wall behind the panels, curved with them, and the frame above. */
function backing(b: Batch): void {
  const place = { z: ZC, ry: Math.PI };
  b.add('m', arcBlock(WALL.r + 0.015, WALL.r + 0.06, -EDGE - 0.02, EDGE + 0.02, 0, 6.2), C.black, place);
  // Top frame and a base strip under the kick strip.
  b.add('m', arcBlock(WALL.r - 0.1, WALL.r + 0.02, -EDGE - 0.02, EDGE + 0.02, WALL.y0 + WALL.h, WALL.y0 + WALL.h + 0.15), C.black, place);
  b.add('m', arcBlock(WALL.r - 0.07, WALL.r + 0.02, -EDGE - 0.02, EDGE + 0.02, 0.35, WALL.y0), C.black, place);
  b.add('m', arcBlock(WALL.r - 0.03, WALL.r + 0.02, -EDGE - 0.02, EDGE + 0.02, 0, 0.35), 0x101218, place);
  // Light line under the top frame: the amber glow of the truss.
  b.add('amber', arcBlock(WALL.r - 0.101, WALL.r - 0.09, -EDGE - 0.02, EDGE + 0.02, WALL.y0 + WALL.h - 0.03, WALL.y0 + WALL.h), C.amber, place);
}

/** Box truss in the gaps between the panels: four chords, zig-zag bracing, an amber line. */
function gaps(b: Batch): void {
  const a = new THREE.Vector3();
  const c = new THREE.Vector3();
  const chord = 0.05;
  for (let g = 0; g < WALL.panels - 1; g++) {
    const th = (panelAngle(g) + panelAngle(g + 1)) / 2;
    const at = (side: number, depth: number, y: number): THREE.Vector3 => {
      const [x, z] = wallPoint(WALL.r - 0.02 - depth, th);
      // Sideways along the tangent.
      return new THREE.Vector3(x + side * Math.cos(th), y, z - side * Math.sin(th));
    };
    for (const sx of [-1, 1])
      for (const d of [0, 0.07]) b.rod('c', at(sx * 0.05, d, WALL.y0), at(sx * 0.05, d, WALL.y0 + WALL.h), chord / 2, C.truss, 5);
    // Zig-zag bracing on the front face.
    for (let y = WALL.y0; y < WALL.y0 + WALL.h - 0.3; y += 0.3) {
      const up = Math.round((y - WALL.y0) / 0.3) % 2 === 0;
      b.rod('c', a.copy(at(up ? -0.05 : 0.05, 0, y)), c.copy(at(up ? 0.05 : -0.05, 0, y + 0.3)), 0.008, C.truss, 4);
    }
    // The amber tape on the front chord.
    b.rod('amber', at(0, -0.01, WALL.y0), at(0, -0.01, WALL.y0 + WALL.h), 0.012, C.amber, 4);
  }
}

/** Pale cyan dots (Ø 0.06) every 0.18 m on the black kick strip: about 12 % dead, one cluster blinking on a loose contact. */
function dotRail(b: Batch, seed: number): void {
  const total = 2 * EDGE * WALL.r;
  const n = Math.floor(total / 0.18);
  const r = WALL.r - 0.075;
  const blinkAt = Math.floor(hash01(seed, 771) * (n - 8)) + 3;
  for (let k = 0; k < n; k++) {
    const dead = hash01(0x57d075, k) < 0.12;
    const cluster = k >= blinkAt && k < blinkAt + 5;
    if (dead && !cluster) continue;
    const th = EDGE - ((k + 0.5) * 0.18) / WALL.r;
    const [x, z] = wallPoint(r, th);
    b.cyl(cluster ? 'dotsB' : 'dots', 0.03, 0.03, 0.01, C.cyan, { x, y: 0.475, z, rx: Math.PI / 2, ry: th + Math.PI, order: 'YXZ' }, 6);
  }
}

/** Top edge of the wing flats; low enough that the sign and the stain on the +x wall show over it. */
const FLAT_TOP = 4.0;

/** The two wing flats beside the wall, turned inward: amber-lit box truss below, a dark blue flat with a column of LED dots above. */
export function buildWings(b: Batch): void {
  for (const side of [-1, 1]) {
    const spot = { x: side * 7.15, y: 0, z: 3.1, yaw: Math.PI + side * 0.61 };
    const at = (lx: number, y: number, lz: number) => ({ ...seatLocal(spot, lx, lz), y });
    const w = 2.2;
    const half = 2.25;
    const wp = (lx: number, y: number, lz: number) => {
      const p = at(lx, y, lz);
      return new THREE.Vector3(p.x, y, p.z);
    };
    // The upper flat and its dots.
    b.box('m', w, FLAT_TOP - half, 0.08, 0x0b1a4a, { ...at(0, (FLAT_TOP + half) / 2, 0), ry: spot.yaw });
    b.box('m', w + 0.08, 0.06, 0.12, C.black, { ...at(0, FLAT_TOP, 0), ry: spot.yaw });
    for (let k = 0; k < 6; k++) b.cyl('trim', 0.04, 0.04, 0.01, C.cyan, { ...at(0.75, half + 0.2 + k * 0.27, 0.05), rx: Math.PI / 2, ry: spot.yaw, order: 'YXZ' }, 6);
    // The truss below: four chords, bands at 0.8 / 2.0 and the foot, X-bracing between.
    const cx = w / 2 - 0.05;
    const cz = 0.18;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) b.rod('c', wp(sx * cx, 0, sz * cz), wp(sx * cx, half, sz * cz), 0.025, C.truss, 5);
    for (const y of [0.05, 0.8, 1.5, 2.2]) {
      for (const sz of [-1, 1]) b.rod('c', wp(-cx, y, sz * cz), wp(cx, y, sz * cz), 0.015, C.truss, 4);
      for (const sx of [-1, 1]) b.rod('c', wp(sx * cx, y, -cz), wp(sx * cx, y, cz), 0.015, C.truss, 4);
    }
    // X-bracing on the front face and amber tape along the front chords and bands.
    for (const [y0, y1] of [
      [0.05, 0.8],
      [0.8, 1.5],
      [1.5, 2.2],
    ]) {
      b.rod('c', wp(-cx, y0, cz), wp(cx, y1, cz), 0.01, C.truss, 4);
      b.rod('c', wp(cx, y0, cz), wp(-cx, y1, cz), 0.01, C.truss, 4);
      b.rod('amber', wp(-cx, y1, cz + 0.02), wp(cx, y1, cz + 0.02), 0.012, C.amber, 4);
    }
    for (const sx of [-1, 1]) b.rod('amber', wp(sx * cx, 0, cz + 0.03), wp(sx * cx, half, cz + 0.03), 0.012, C.amber, 4);
  }
}
