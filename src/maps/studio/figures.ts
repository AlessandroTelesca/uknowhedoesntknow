import * as THREE from 'three';
import type { Look } from '../../characters/look';
import { Person } from '../../characters/person';
import { hash01 } from '../../core/rng';
import { group, std } from '../../scene/build';
import { LECTERN, STAGE } from './config';

/** Standing figures are scaled like the world's standing NPCs; feet end 0.9 below the root. */
const STAND_SCALE = 0.94;
const STAND_Y = 0.9 * STAND_SCALE;

/** Generic presenter: a man in a dark suit (no likeness of anybody). */
const PRESENTER_LOOK: Look = {
  female: false,
  build: 'normal',
  skin: 0xe6b894,
  hair: 'kurz',
  hairCol: 0x2b2118,
  top: 0x14161c,
  pants: 0x14161c,
  shoes: 0x0a0a0c,
  hat: 0x14161c,
  glasses: false,
  beard: 'none',
  face: 'oval',
  topStyle: 'shirt',
  footwear: 'sneaker',
  acc: 0x14161c,
  short: false,
};

/** Where he stands: behind the lectern on the wall side, facing the players. */
const SPOT = { x: 0, z: 0.74, y: STAGE.h + LECTERN.discH + STAND_Y };

/**
 * The presenter at the lectern: weight shifting, head sweeping over the arc, a cue card in his
 * hand, his mouth moving in bursts now and then. Idle only: nothing here follows the game, so he
 * never disagrees with the voice of the quiz show.
 */
export class Presenter {
  readonly person: Person;

  constructor(parent: THREE.Object3D) {
    const root = group('studio_presenter', parent);
    root.scale.setScalar(STAND_SCALE);
    root.position.set(SPOT.x, SPOT.y, SPOT.z);
    root.rotation.y = Math.PI;
    this.person = new Person(root, PRESENTER_LOOK, 'stand');
    root.traverse((o) => {
      if (o.userData.role === 'player') o.userData.role = 'npc';
    });
    const p = this.person;
    // White shirt front and a red tie over the dark suit.
    const fit = p.rig.fit;
    const shirt = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.3, 0.012), std(0xe8e8ec, { roughness: 0.8, metalness: 0 }));
    shirt.position.set(0, fit.belly.y + 0.16, fit.belly.zf + 0.012);
    const tie = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.26, 0.014), std(0xb0182c, { roughness: 0.6, metalness: 0 }));
    tie.position.set(0, fit.belly.y + 0.13, fit.belly.zf + 0.02);
    for (const m of [shirt, tie]) {
      m.userData.role = 'npc';
      p.rig.torso.add(m);
    }
    // A cue card in the right hand.
    const card = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.002, 0.18), std(0xf0eee6, { roughness: 0.9, metalness: 0 }));
    card.userData.role = 'npc';
    card.position.set(0, 0, 0.08);
    p.rig.arms!.R.hand.add(card);
    p.handSide = null;
    p.armOverride = { R: 'hold', L: 'lap' };
    p.settle();
  }

  update(t: number, dt: number, seed: number): void {
    const p = this.person;
    const root = p.root;
    // Looks along the arc, slowly, with an occasional glance down at the card.
    const down = (t + (seed % 11)) % 17 > 14.5;
    const yaw = 0.75 * Math.sin(t * 0.21 + seed) + 0.15 * Math.sin(t * 0.7);
    const pitch = down ? 0.45 : 0.05 + 0.03 * Math.sin(t * 0.5);
    root.rotation.z = 0.02 * Math.sin(t * 0.6);
    root.rotation.x = 0.015 * Math.sin(t * 0.43 + 1);
    p.armOverride = { R: 'hold', L: 'lap' };
    p.rig.arms!.L.bob = 0.04 * Math.sin(t * 1.3);
    // Talks in bursts of a few seconds, half of the time.
    const slot = Math.floor(t / 5);
    const talking = hash01(seed, slot, 0x7a1) < 0.5 && !down;
    const mouth = talking ? Math.max(0, Math.sin(t * 11) * 0.5 + 0.3 * Math.sin(t * 17)) : 0;
    p.update(dt, t, yaw, pitch, 3, mouth);
  }
}
