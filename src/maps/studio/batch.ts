import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { tag, type Role } from '../../scene/build';

const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler();
const p = new THREE.Vector3();
const s = new THREE.Vector3();
const col = new THREE.Color();

/** Placement of one part; rotation in radians (XYZ order), scale per axis. */
export interface Place {
  x?: number;
  y?: number;
  z?: number;
  rx?: number;
  ry?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
  /** Euler order of the rotation (default XYZ: yaw last in the world frame; YXZ tilts in the part's own frame, then yaws). */
  order?: THREE.EulerOrder;
}

/**
 * Collects static parts per material key and fuses them into one mesh each. The colour of a part
 * goes into a vertex attribute, so a whole studio of differently coloured panels, benches and
 * truss costs a handful of draw calls instead of hundreds.
 */
export class Batch {
  private parts = new Map<string, THREE.BufferGeometry[]>();

  add(key: string, geo: THREE.BufferGeometry, color: number, at: Place = {}): void {
    const g = geo.clone();
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
    e.set(at.rx ?? 0, at.ry ?? 0, at.rz ?? 0, at.order ?? 'XYZ');
    m4.compose(p.set(at.x ?? 0, at.y ?? 0, at.z ?? 0), q.setFromEuler(e), s.set(at.sx ?? 1, at.sy ?? 1, at.sz ?? 1));
    g.applyMatrix4(m4);
    col.setHex(color);
    const n = g.attributes.position.count;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.toArray(c, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    let list = this.parts.get(key);
    if (!list) this.parts.set(key, (list = []));
    list.push(g);
  }

  /** Box by its min/max corners, which is how a room plan is easiest to write down. */
  span(key: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number): void {
    this.add(key, unitBox, color, { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, sx: Math.abs(x1 - x0), sy: Math.abs(y1 - y0), sz: Math.abs(z1 - z0) });
  }

  box(key: string, w: number, h: number, d: number, color: number, at: Place = {}): void {
    this.add(key, unitBox, color, { ...at, sx: w * (at.sx ?? 1), sy: h * (at.sy ?? 1), sz: d * (at.sz ?? 1) });
  }

  /** Upright cylinder; `seg` stays low for small props nobody looks at closely. */
  cyl(key: string, rTop: number, rBot: number, h: number, color: number, at: Place = {}, seg = 16): void {
    this.add(key, cylGeo(rTop, rBot, h, seg), color, at);
  }

  /** Thin torus lying flat (a ring of the chrome cages). */
  ring(key: string, r: number, tube: number, color: number, at: Place = {}, seg = 20): void {
    this.add(key, torusGeo(r, tube, seg), color, { ...at, rx: Math.PI / 2 });
  }

  /** Rod between two points. */
  rod(key: string, a: THREE.Vector3, b: THREE.Vector3, r: number, color: number, seg = 6): void {
    const d = b.clone().sub(a);
    const len = d.length();
    e.setFromQuaternion(q.setFromUnitVectors(UP, d.normalize()), 'XYZ');
    this.add(key, cylGeo(r, r, len, seg), color, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2, rx: e.x, ry: e.y, rz: e.z });
  }

  /**
   * One mesh per material key (render role from `roles`, default struct); keys without a material are skipped.
   * `fold` moves a key into another one with its colours scaled by `gain`: keys that differ only by a constant
   * brightness factor share one material (and one draw call), the factor lives in the vertex colours.
   */
  build(parent: THREE.Object3D, mats: Record<string, THREE.Material>, roles: Record<string, Role> = {}, fold: Record<string, { into: string; gain: number }> = {}): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const [key, geos] of [...this.parts]) {
      const f = fold[key];
      if (!f) continue;
      for (const g of geos) {
        const c = g.getAttribute('color') as THREE.BufferAttribute;
        for (let i = 0; i < c.array.length; i++) c.array[i] *= f.gain;
      }
      let into = this.parts.get(f.into);
      if (!into) this.parts.set(f.into, (into = []));
      into.push(...geos);
      this.parts.delete(key);
    }
    for (const [key, geos] of this.parts) {
      const mat = mats[key];
      if (!mat) continue;
      const merged = mergeGeometries(geos);
      for (const g of geos) g.dispose();
      if (!merged) continue;
      const mesh = tag(new THREE.Mesh(merged, mat), roles[key] ?? 'struct');
      mesh.name = `studio_${key}`;
      parent.add(mesh);
      out.push(mesh);
    }
    this.parts.clear();
    return out;
  }
}

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const cylCache = new Map<string, THREE.CylinderGeometry>();
function cylGeo(rTop: number, rBot: number, h: number, seg: number): THREE.CylinderGeometry {
  const k = `${rTop}|${rBot}|${h}|${seg}`;
  let g = cylCache.get(k);
  if (!g) cylCache.set(k, (g = new THREE.CylinderGeometry(rTop, rBot, h, seg)));
  return g;
}

const UP = new THREE.Vector3(0, 1, 0);
const torusCache = new Map<string, THREE.TorusGeometry>();
function torusGeo(r: number, tube: number, seg: number): THREE.TorusGeometry {
  const k = `${r}|${tube}|${seg}`;
  let g = torusCache.get(k);
  if (!g) torusCache.set(k, (g = new THREE.TorusGeometry(r, tube, 5, seg)));
  return g;
}

/**
 * A curved block: the part of a ring between radii `r0`..`r1` and angles `a0`..`a1` (radians from
 * the -z axis, towards +x), from `y0` to `y1`. Centred on the origin, so a part is rotated about y
 * (by minus its middle angle) or tilted about its own radial axis (rz) with the origin as pivot.
 */
export function arcBlock(r0: number, r1: number, a0: number, a1: number, y0: number, y1: number): THREE.BufferGeometry {
  const n = Math.max(2, Math.ceil(((a1 - a0) * r1) / 0.35));
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const A = new THREE.Vector3();
  const B = new THREE.Vector3();
  const C = new THREE.Vector3();
  /** A quad from four corners with a normal each; the winding is flipped to match the normals. */
  const quad = (p: number[][], nn: number[][]) => {
    const base = pos.length / 3;
    p.forEach((v, i) => {
      pos.push(...v);
      nor.push(...nn[i]);
    });
    A.fromArray(p[1]).sub(B.fromArray(p[0]));
    C.fromArray(p[2]).sub(B);
    A.cross(C);
    const flip = A.x * (nn[0][0] + nn[2][0]) + A.y * (nn[0][1] + nn[2][1]) + A.z * (nn[0][2] + nn[2][2]) < 0;
    idx.push(...(flip ? [base, base + 2, base + 1, base, base + 3, base + 2] : [base, base + 1, base + 2, base, base + 2, base + 3]));
  };
  const at = (r: number, a: number, y: number) => [r * Math.sin(a), y, -r * Math.cos(a)];
  const radial = (a: number, s: number) => [s * Math.sin(a), 0, -s * Math.cos(a)];
  const up = [0, 1, 0];
  for (let i = 0; i < n; i++) {
    const s = a0 + ((a1 - a0) * i) / n;
    const e = a0 + ((a1 - a0) * (i + 1)) / n;
    quad([at(r0, s, y1), at(r0, e, y1), at(r1, e, y1), at(r1, s, y1)], [up, up, up, up]);
    quad([at(r1, s, y0), at(r1, e, y0), at(r1, e, y1), at(r1, s, y1)], [radial(s, 1), radial(e, 1), radial(e, 1), radial(s, 1)]);
    quad([at(r0, s, y0), at(r0, e, y0), at(r0, e, y1), at(r0, s, y1)], [radial(s, -1), radial(e, -1), radial(e, -1), radial(s, -1)]);
  }
  // End caps, facing along the tangent.
  for (const [a, sg] of [[a0, -1], [a1, 1]] as const) {
    const t = [sg * Math.cos(a), 0, sg * Math.sin(a)];
    quad([at(r0, a, y0), at(r1, a, y0), at(r1, a, y1), at(r0, a, y1)], [t, t, t, t]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
  g.setIndex(idx);
  return g;
}
