import * as THREE from 'three';
import { LIGHT_SCALE, LIGHTS, POINT_LIGHT_SCALE } from '../../config';
import { coachPower, flick, LightPower, type BlackoutWindow } from '../../core/motion';
import { group } from '../../scene/build';
import type { MapDef, MapScene, Spot } from '../types';
import { CAMERA_STUDIO, COLORS_STUDIO as C, FILL_ORDER, STUDIO_BLACKOUT, STUDIO_LIGHT as SL, STUDIO_SHAKE, TRUSS, TURN_ORDER, WALL } from './config';
import { clatterAt } from './events';
import { studioScoldSpot, studioSeats } from './layout';
import { buildStudio } from './scene';
import { studioSound } from './sound';

const FUSE: BlackoutWindow = STUDIO_BLACKOUT;
const NO_FUSE: BlackoutWindow = { ...FUSE, chance: -1 };

/**
 * TV quiz studio: eight podiums on a shallow arc facing the presenter's desk and a big video
 * wall, a small audience stand behind the players. Phase A is the plain layout; the presenter,
 * the audience and the worn-down details come later.
 */
function build(scene: THREE.Scene, seed: number): MapScene {
  scene.background = new THREE.Color(C.background);
  scene.fog = new THREE.Fog(C.background, 16, 44);
  const root = group('studio', scene);
  const seats: Spot[] = studioSeats();
  const parts = buildStudio(root, seats);

  const hemi = new THREE.HemisphereLight(0x4a5a8a, 0x16121c, 1);
  const desk = new THREE.PointLight(0xffe2c0, 0, 10, 1.4);
  desk.position.set(0, 4.4, 0.8);
  const left = new THREE.PointLight(0xcfe0ff, 0, 11, 1.4);
  left.position.set(-3.6, 4.6, -3.2);
  const right = new THREE.PointLight(0xcfe0ff, 0, 11, 1.4);
  right.position.set(3.6, 4.6, -3.2);
  const wall = new THREE.PointLight(0x7a5cff, 0, 9, 1.4);
  wall.position.set(0, 3.2, 3.4);
  const stand = new THREE.PointLight(0xffc890, 0, 9, 1.4);
  stand.position.set(0, 4.8, -9);
  scene.add(hemi, desk, left, right, wall, stand);

  const glow = new LightPower();
  let clattering = false;

  const map: MapScene = {
    root,
    seats,
    fillOrder: FILL_ORDER,
    turnOrder: TURN_ORDER,
    npcs: [],
    scoldSpot: (i) => studioScoldSpot(seats, i),
    overview: { pos: CAMERA_STUDIO.pos, look: CAMERA_STUDIO.look, fov: CAMERA_STUDIO.fov },
    power: 1,
    shake: STUDIO_SHAKE,
    events: () => [...(map.power < 0.98 ? ['Stromausfall'] : []), ...(clattering ? ['Klappern'] : [])],
    update(f) {
      const { t } = f;
      const raw = (map.power = coachPower(t, seed, f.blackouts ? FUSE : NO_FUSE, f.forcedBlackoutAt));
      // What the lights show: steady / faded on request. `map.power` stays the raw supply.
      const power = glow.step(raw, f.dt, f.comfort);
      clattering = !!clatterAt(t, seed);

      const pt = POINT_LIGHT_SCALE * (LIGHTS.neonBlue / 0.9);
      const hdr = LIGHTS.neonTubeHdr * SL.glow;
      hemi.intensity = (SL.hemi + LIGHTS.hemi) * LIGHT_SCALE * (0.45 + 0.55 * power);
      desk.intensity = SL.desk * pt * power;
      left.intensity = SL.left * pt * power;
      right.intensity = SL.right * pt * power;
      wall.intensity = SL.wall * pt * power;
      stand.intensity = SL.stand * pt * power;

      parts.glow.trim.color.setScalar(hdr * 0.3 * power);
      parts.glow.lens.color.setScalar(hdr * 0.9 * power);
      parts.glow.buzz.color.setScalar(hdr * 0.35 * power);
      // The emergency exit signs run on their own battery: lit in a blackout, one with a bad contact.
      parts.glow.exit.color.setScalar(hdr * 0.45 * flick(t, (seed % 97) * 0.1 + 1.7, f.comfort.steady));
      parts.beam.opacity = TRUSS.beamOpacity * power;
      parts.wall.color.setScalar(WALL.glow * power);
      // The wall's pattern drifts slowly; the texture tiles horizontally.
      const map0 = parts.wall.map;
      if (map0) map0.offset.x = (t * WALL.scroll) % 1;
    },
  };
  return map;
}

export const STUDIO: MapDef = {
  id: 'studio',
  name: 'Fernsehstudio',
  blurb: 'Quizshow-Studio mit Podien, Videowand und Publikum: bis zu 8 Spieler.',
  seats: 8,
  build,
  sound: studioSound,
};
