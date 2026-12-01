import * as THREE from 'three';
import type { Role } from '../../scene/build';
import type { Spot } from '../types';
import { Batch } from './batch';
import { buildFloor } from './floor';
import { buildHall, type HallParts } from './hall';
import { buildPodiums, type PodiumParts } from './podium';
import { buildWall, buildWings, type WallParts } from './wall';

/** Glowing material groups, each dimmed on its own (supply, the exit sign's battery, one loose contact). */
export type GlowKey = 'trim' | 'amber' | 'dots' | 'dotsB' | 'led' | 'ledf' | 'seat' | 'tally' | 'tallyOn' | 'lens' | 'mon';
const GLOW_KEYS: GlowKey[] = ['trim', 'amber', 'dots', 'dotsB', 'led', 'ledf', 'seat', 'tally', 'tallyOn', 'lens', 'mon'];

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
  b.build(root, mats, roles);
  return { glow, wall, podiums, hall };
}
