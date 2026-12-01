import * as THREE from 'three';
import { LIGHT_SCALE, LIGHTS, POINT_LIGHT_SCALE } from '../../config';
import { coachPower, flick, LightPower, smoothstep, type BlackoutWindow } from '../../core/motion';
import { group } from '../../scene/build';
import type { MapDef, MapScene, Spot } from '../types';
import { CAMERA_STUDIO, COLORS_STUDIO as C, FILL_ORDER, RIG, STUDIO_BLACKOUT, STUDIO_LIGHT as SL, STUDIO_SHAKE, TURN_ORDER, WALL } from './config';
import { applauseAt, applauseSign, clatterAt, dotBlink, glitchAt, houseLevel, keyLight, panelLevel, podiumFlicker, ringFlicker, searching, signLetters, sinceTrip, squeakAt, tensionAt, wallTheme } from './events';
import { Presenter } from './figures';
import { studioNpcs, studioScoldSpot, studioSeats } from './layout';
import { PODIUM_FAULTS } from './textures';
import { buildStudio } from './scene';
import { studioSound } from './sound';
import { THEME_SCROLL } from './wallart';

const FUSE: BlackoutWindow = STUDIO_BLACKOUT;
const NO_FUSE: BlackoutWindow = { ...FUSE, chance: -1 };

/** Colour of the wall's bounce light per programme: blue cubes, cyan streams, red facets, blue rings, blue board. */
const THEME_LIGHT = [0x2f6cff, 0x3fb0ff, 0xff3b2a, 0x2f6cff, 0x2f58e0].map((c) => new THREE.Color(c));
const WASH_WHITE = new THREE.Color(0xdfe8ff);
const WASH_BLUE = new THREE.Color(0x1a3fff);
const WASH_RED = new THREE.Color(0xff2a2a);
const down = new THREE.Vector3(0, -1, 0);
const aimDir = new THREE.Vector3();
const aim = new THREE.Quaternion();
const pose = new THREE.Matrix4();
const one = new THREE.Vector3(1, 1, 1);

/**
 * TV quiz studio, worn down: eight chrome-ring podiums on an arc around the presenter's lectern,
 * a video wall of five panels (one dead, one frozen), a presenter, a sparse audience on three
 * tiers and a hall that has seen better days. Everything animated is a pure function of the shared
 * clock and the seed; comfort settings only change how the light is drawn.
 */
function build(scene: THREE.Scene, seed: number): MapScene {
  scene.background = new THREE.Color(C.background);
  scene.fog = new THREE.Fog(C.background, 16, 44);
  const root = group('studio', scene);
  const seats: Spot[] = studioSeats();
  const parts = buildStudio(root, seats, seed);
  const presenter = new Presenter(root);

  const hemi = new THREE.HemisphereLight(0x4a5a8a, 0x16121c, 1);
  // Five real point lights, no more: key over the lectern, contestant wash, the wall's bounce, a low amber rake, the house light.
  const key = new THREE.PointLight(0xffe6c8, 0, 12, 1.4);
  key.position.set(0, 4.4, -1.4);
  const wash = new THREE.PointLight(0xdfe8ff, 0, 15, 1.2);
  wash.position.set(0, 5.2, -4.6);
  const bounce = new THREE.PointLight(0x2f6cff, 0, 11, 1.4);
  bounce.position.set(0, 3.0, 1.8);
  const rake = new THREE.PointLight(0xff8a1a, 0, 9, 1.5);
  rake.position.set(-7.0, 1.7, 1.6);
  const house = new THREE.PointLight(0xffb070, 0, 11, 1.4);
  house.position.set(0, 5.0, -9.0);
  scene.add(hemi, key, wash, bounce, rake, house);

  const glow = new LightPower();
  const letters: number[] = [];
  const { podiums, wall, hall } = parts;
  const colorAt = podiums.screens.geometry.getAttribute('color') as THREE.BufferAttribute;
  let flickerShown = 1;
  /** Level last written into each live panel's vertex colours (NaN: nothing yet, so the first frame writes them all). */
  const liveShown: number[] = wall.liveIdx.map(() => NaN);
  let state = { clatter: false, glitch: false, applause: false, squeak: false };

  const map: MapScene = {
    root,
    seats,
    fillOrder: FILL_ORDER,
    turnOrder: TURN_ORDER,
    npcs: studioNpcs(),
    scoldSpot: (i) => studioScoldSpot(seats, i),
    overview: { pos: CAMERA_STUDIO.pos, look: CAMERA_STUDIO.look, fov: CAMERA_STUDIO.fov },
    power: 1,
    shake: STUDIO_SHAKE,
    events: () => [
      ...(map.power < 0.98 ? ['Stromausfall'] : []),
      ...(map.power < 0.5 ? ['Sicherung raus'] : []),
      ...(state.glitch ? ['Bildausfall'] : []),
      ...(state.applause ? ['Applaus'] : []),
      ...(state.clatter ? ['Klappern'] : []),
      ...(state.squeak ? ['Kamerawagen'] : []),
    ],
    update(f) {
      const { t } = f;
      const fuse = f.blackouts ? FUSE : NO_FUSE;
      const raw = (map.power = coachPower(t, seed, fuse, f.forcedBlackoutAt));
      // What the lights show: steady / faded on request. `map.power` stays the raw supply.
      const power = glow.step(raw, f.dt, f.comfort);
      const steady = f.comfort.steady;
      // The fuse sequence: the house light dies first and returns last, the wall panels come back one after another.
      const since = sinceTrip(t, seed, fuse, f.forcedBlackoutAt);
      state = { clatter: !!clatterAt(t, seed), glitch: !!glitchAt(t, seed), applause: !!applauseAt(t, seed), squeak: !!squeakAt(t, seed) };

      const pt = POINT_LIGHT_SCALE * (LIGHTS.neonBlue / 0.9);
      const hdr = LIGHTS.neonTubeHdr * SL.glow;
      hemi.intensity = (SL.hemi + LIGHTS.hemi) * LIGHT_SCALE * (0.45 + 0.55 * power);

      // The wall: programme, glitch, per-panel supply and the search screen.
      const th = wallTheme(t, seed);
      const glitch = glitchAt(t, seed);
      wall.live.draw(th.id, Math.max(1, Math.ceil(th.left)), steady ? null : glitch);
      wall.live.texture.offset.x = (t * THEME_SCROLL[th.id]) % 1;
      // Panel brightness is material colour times panel level: the live panels carry the level in their vertex colours, the dead and the frozen panel in their own material.
      const panelGlow = WALL.glow * LIGHTS.neonTubeHdr * 0.5 * power;
      wall.liveMat.color.setScalar(panelGlow);
      wall.liveMat.map = searching(since) ? wall.search : wall.live.texture;
      let lit = 0;
      for (let i = 0; i < WALL.panels; i++) {
        const lvl = panelLevel(i, since) * (i === WALL.frozen ? 0.75 : 1);
        const slot = wall.liveIdx.indexOf(i);
        if (slot >= 0) {
          if (liveShown[slot] !== lvl) {
            liveShown[slot] = lvl;
            for (let k = 0; k < wall.liveVerts; k++) wall.liveColors.setXYZ(slot * wall.liveVerts + k, lvl, lvl, lvl);
            wall.liveColors.needsUpdate = true;
          }
        } else (i === WALL.dead ? wall.deadMat : wall.frozenMat).color.setScalar(panelGlow * lvl);
        lit += lvl / WALL.panels;
      }
      const mix = smoothstep(0, 2.5, th.ph);
      bounce.color.copy(THEME_LIGHT[th.prev]).lerp(THEME_LIGHT[th.id], mix);
      bounce.intensity = SL.wall * pt * power * lit;

      // Key light sputters on its own seed; the wash tints at a tension peak; the rake is steady; the house light is the weakest link.
      key.intensity = SL.key * pt * power * keyLight(t, seed, steady);
      const tens = tensionAt(t, seed);
      wash.color.copy(WASH_WHITE);
      if (tens) wash.color.lerp(tens.hue === 'blue' ? WASH_BLUE : WASH_RED, tens.k * 0.85);
      wash.intensity = SL.wash * pt * power * (1 - 0.3 * (tens?.k ?? 0));
      rake.intensity = SL.amber * pt * power;
      house.intensity = SL.house * pt * power * houseLevel(since);

      // Emissive parts. `glow` carries trim, amber, dots, LEDs, seat lines, tally, lenses and monitors: their factors sit in the vertex colours (scene.ts:GLOW_FOLD).
      const g = parts.glow;
      g.glow.color.setScalar(hdr * power);
      g.dotsB.color.setScalar(hdr * 0.6 * power * dotBlink(t, seed, steady));
      g.ledf.color.setScalar(hdr * 0.26 * power * ringFlicker(t, seed, steady));
      // Battery: the right camera's tally and the exit sign stay lit in a blackout.
      g.tallyOn.color.setScalar(hdr * 0.5);
      podiums.screenMat.color.setScalar(hdr * 0.3 * power);
      podiums.discMat.color.setScalar(hdr * 0.4 * power);
      podiums.discTex.rotation = t * 0.12;
      // One contestant screen on a bad connection.
      const fl = podiumFlicker(t, seed, steady);
      if (fl !== flickerShown) {
        flickerShown = fl;
        const at = podiums.screenAt[PODIUM_FAULTS.flicker];
        for (let k = 0; k < 4; k++) colorAt.setXYZ(at + k, fl, fl, fl);
        colorAt.needsUpdate = true;
      }

      // Signs: the recording sign with a dying letter, the applause box blinking during applause, the exit sign on its battery.
      signLetters(t, seed, hall.rec.count, letters, steady);
      hall.rec.draw(letters, 1);
      hall.recMat.color.setScalar(hdr * 0.5 * power);
      hall.applause.draw(null, applauseSign(t, seed, steady));
      hall.applauseMat.color.setScalar(hdr * 0.5 * power);
      hall.exitMat.color.setScalar(hdr * 0.45 * flick(t, (seed % 97) * 0.1 + 1.7, steady));

      // Moving heads: the beams pan with the clock; the crooked one hangs stuck on the audience.
      hall.beamMat.opacity = RIG.beamOpacity * power;
      for (const bm of hall.beams) {
        const sw = bm.stuck ? 0 : 1;
        aimDir.set(bm.target.x + sw * 1.6 * Math.sin(t * 0.37 + bm.phase), bm.target.y, bm.target.z + sw * 1.6 * Math.cos(t * 0.29 + bm.phase * 1.7)).sub(bm.from).normalize();
        pose.compose(bm.from, aim.setFromUnitVectors(down, aimDir), one);
        hall.beamMesh.setMatrixAt(bm.index, pose);
      }
      hall.beamMesh.instanceMatrix.needsUpdate = true;
      presenter.update(t, f.dt, seed);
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
