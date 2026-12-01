import * as THREE from 'three';
import type { Role } from '../../scene/build';
import type { Spot } from '../types';
import { Batch } from './batch';
import { buildFloor } from './floor';
import { buildHall, type HallParts } from './hall';
import { buildPodiums, type PodiumParts } from './podium';
import { buildWall, buildWings, type WallParts } from './wall';

/**
 * Glowing material groups, each dimmed on its own: `glow` (everything that only follows the supply), the
 * floor ring segment on a loose contact, the dot-rail cluster that blinks, and the exit-battery tally.
 */
export type GlowKey = 'glow' | 'ledf' | 'dotsB' | 'tallyOn';
const GLOW_KEYS: GlowKey[] = ['glow', 'ledf', 'dotsB', 'tallyOn'];

/**
 * Glowing parts that differ from each other only by a constant brightness factor (times the supply)
 * fold into the `glow` mesh; the factor is baked into their vertex colours. *Why:* eight materials
 * (trim, amber, dots, led, seat, tally, lens, mon) meant eight draw calls for what is one colour
 * multiplied by a constant: `material.color * vertex colour` renders the same.
 */
export const GLOW_FOLD: Record<string, { into: GlowKey; gain: number }> = {
  trim: { into: 'glow', gain: 0.3 },
  amber: { into: 'glow', gain: 0.5 },
  dots: { into: 'glow', gain: 0.6 },
  led: { into: 'glow', gain: 0.26 },
  seat: { into: 'glow', gain: 0.5 },
  tally: { into: 'glow', gain: 0.8 },
  lens: { into: 'glow', gain: 0.9 },
  mon: { into: 'glow', gain: 0.25 },
};

export interface StudioParts {
  glow: Record<GlowKey, THREE.MeshBasicMaterial>;
  wall: WallParts;
  podiums: PodiumParts;
  hall: HallParts;
}

/** Everything static in a handful of merged meshes; returns the handles the update needs. */
export function buildStudio(root: THREE.Object3D, seats: readonly Spot[], seed: number): StudioParts {
  const b = new Batch();
  buildFloor(b, root, seats);
  const wall = buildWall(b, root, seed);
  buildWings(b);
  const podiums = buildPodiums(b, root, seats);
  const hall = buildHall(b, root);

  const vc = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  const glow = Object.fromEntries(GLOW_KEYS.map((k) => [k, new THREE.MeshBasicMaterial({ vertexColors: true })])) as Record<GlowKey, THREE.MeshBasicMaterial>;
  const mats: Record<string, THREE.Material> = {
    m: vc({ roughness: 0.85, metalness: 0.05 }),
    g: vc({ roughness: 0.22, metalness: 0.3 }),
    c: vc({ roughness: 0.3, metalness: 0.55 }),
    b: vc({ roughness: 0.85, metalness: 0.1 }),
    acr: vc({ roughness: 0.1, metalness: 0, transparent: true, opacity: 0.3, depthWrite: false }),
    ...glow,
  };
  const roles: Record<string, Role> = Object.fromEntries(GLOW_KEYS.map((k) => [k, 'light' as Role]));
  b.build(root, mats, roles, GLOW_FOLD);
  return { glow, wall, podiums, hall };
}
