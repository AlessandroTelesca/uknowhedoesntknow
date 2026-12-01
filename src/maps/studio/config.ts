// Studio tuning. Map-local on purpose: src/config.ts belongs to the hypertrain and the shared parts.

/**
 * Coordinates in metres, y up. The presenter's lectern stands at the origin, the video wall behind
 * it on +z; the players sit on a shallow arc on -z, the audience stand behind them.
 */
export const ROOM = {
  halfW: 9.5,
  /** Back wall behind the audience stand. */
  zBack: -11.6,
  /** Front wall carrying the video wall. */
  zFront: 5.6,
  height: 6.4,
} as const;

/**
 * The player arc: seats on a circle of radius `radius` around the lectern, so every seat faces it
 * exactly. Seat 0 is the left end as seen from the presenter (who looks towards -z, so the
 * presenter's left is -x), seat 7 the right end.
 */
export const ARC = {
  count: 8,
  /** Distance from the lectern to the players' seats. */
  radius: 6.5,
  /** Spacing along the arc (podium centre to podium centre). */
  pitch: 1.2,
  /** The focal point every seat looks at: the middle of the lectern. */
  focus: { x: 0, z: 0 },
  /**
   * Root height of a seated player: a tall stool. The seated rig reaches 0.49 below its root, so
   * the feet hang about 0.26 m above the floor.
   */
  seatY: 0.75,
} as const;

/**
 * Seats fill from the middle of the arc outwards (a small game sits together in the centre, the
 * first two next to each other), alternating right and left. On a row there is no "across".
 */
export const FILL_ORDER: readonly number[] = [3, 4, 2, 5, 1, 6, 0, 7];

/**
 * Turn order: the players' left to right. The players face +z, so their right hand is -x and left
 * to right is falling x: seat 7 down to seat 0. Seen from above with the players at the top of the
 * picture that is counter-clockwise, like at every other table (src/game/tableOrder.ts). The
 * computed table order cannot be used: a row has no centre to measure angles from, and the arc's
 * curvature would scramble it, so the map states the order outright.
 */
export const TURN_ORDER: readonly number[] = [7, 6, 5, 4, 3, 2, 1, 0];

/** The stage: a glossy black disc around the lectern, clipped by the wall, one step down at its edge. */
export const STAGE = { r: 8.5, h: 0.15, clipZ: 5.45 } as const;

/**
 * One contestant's podium, in the seat's own frame (+z forward, towards the lectern; +x to the
 * seat's left side). The seated legs reach 0.7 m forward (knees 0.42, feet 0.53 and more), so the
 * column stands in front of them (`z`), not right under the head unit.
 */
export const PODIUM = {
  /** Distance of the column from the seat root. */
  z: 0.98,
  /** Top of the front screen (world height; the head unit sits above the seated knees). */
  top: 1.05,
  headW: 0.62,
  headH: 0.44,
  headD: 0.22,
  bezel: 0.035,
  plinthR: 0.225,
  /** Chrome ring cage: rings from r0 at the bottom to r1 at the top. */
  rings: 8,
  r0: 0.16,
  r1: 0.29,
  tube: 0.012,
  /** Stool: pedestal radius, seat disc radius and thickness. */
  stoolPole: 0.035,
  stoolSeat: 0.2,
  stoolSeatThick: 0.05,
  baseR: 0.24,
  /** The one podium that stands off its spike mark (visual only), and by how much. */
  offMarkSeat: 5,
  offMark: 0.15,
} as const;

/** The lectern: same ring cage, bigger, on a raised LED disc. */
export const LECTERN = { z: 0, discR: 1.4, discH: 0.12, column: 0.95, rings: 8, r0: 0.2, r1: 0.45, slabW: 1.1, slabD: 0.5, slabT: 0.05, tilt: (12 * Math.PI) / 180 } as const;

/** The video wall: five panels on a shallow concave arc, black truss gaps between them. */
export const WALL = {
  panels: 5,
  panelW: 2.4,
  gap: 0.15,
  h: 4.8,
  y0: 0.6,
  /** Radius of the concave arc (centre in front of the wall, on the stage side). */
  r: 10,
  /** Distance of the wall's middle from the front wall. */
  off: 0.35,
  /** Canvas of the live programme, covering the whole wall. */
  texW: 1536,
  texH: 576,
  /** Panel that is permanently dead, and the one frozen on a test pattern. */
  dead: 1,
  frozen: 4,
  /** HDR factor of the screen: it colours the scene without blowing out. */
  glow: 0.62,
  /** The programme changes about this often (hashed per window). */
  themeS: 47,
} as const;

/** The audience stand: three curved tiers behind the players, a black drape behind them. */
export const STAND = {
  /** Bench centre radii and the step height of each tier. */
  radii: [8.95, 9.85, 10.75] as readonly number[],
  step: 0.3,
  /** Radial half-width of a tier's step. */
  half: 0.45,
  /** Bench: height above the step, radial extent from the centre. */
  benchH: 0.45,
  benchIn: 0.1,
  benchOut: 0.2,
  /** Half span (radians from -z) and the half width of the centre aisle (m). */
  span: (40 * Math.PI) / 180,
  aisle: 0.7,
  /** Benches per side per tier. */
  perSide: 3,
  drapeR: 11.4,
} as const;

/** Overhead lighting truss ring with the moving heads, and the beams they throw. */
export const RIG = { r: 7, y: 5.9, heads: 8, crooked: 5, beamOpacity: 0.02, beamLen: 6.2 } as const;

export const COLORS_STUDIO = {
  background: 0x04050a,
  wall: 0x0b0d14,
  concrete: 0x2a2c33,
  ceiling: 0x06070b,
  black: 0x07080c,
  blue: 0x1a3fbf,
  navy: 0x0b1f7a,
  cyan: 0x3fd0ff,
  red: 0xc8102e,
  amber: 0xff8a1a,
  chrome: 0xc9ced6,
  alu: 0x8c9098,
  gold: 0xf2b632,
  green: 0x2fae3a,
  truss: 0x7a7f88,
  fixture: 0x14161c,
  carpet: 0x30323a,
  carpetWorn: 0x1c1d23,
  upholstery: 0x0c0d11,
  foam: 0xe8d27a,
  crate: 0x5a3a1c,
  primer: 0x6a6d74,
  tape: 0xa9abb0,
  lens: 0xfff0d8,
  beam: 0xffe9c8,
  drape: 0x0a0a10,
} as const;

/**
 * Lights in the prototype's units (see LIGHTS in src/config.ts): five point lights plus the
 * hemisphere, scaled by the global preset so "hell" still brightens the studio.
 */
export const STUDIO_LIGHT = {
  hemi: 0.025,
  key: 5,
  wash: 4.5,
  wall: 4,
  amber: 2,
  house: 3.2,
  /** HDR factor on the glowing parts (relative to LIGHTS.neonTubeHdr). */
  glow: 1.0,
} as const;

/** The studio's fuse: rare, and the emergency exit sign stays lit. */
export const STUDIO_BLACKOUT = { windowS: 71, chance: 0.3, minS: 1.5, maxS: 4 } as const;

/** Something falling over in the dark corners of the hall: one clatter per window with this chance. */
export const CLATTER = { windowS: 47, chance: 0.5, durS: 2.4 } as const;

/** Windows of the studio's other hashed events (all pure in clock and seed). */
export const EVENTS = {
  /** A glitch shifts a band of the wall for `durS`. */
  glitch: { windowS: 19, chance: 0.5, durS: 0.2 },
  /** Canned applause: the sign blinks, the track plays. */
  applause: { windowS: 83, chance: 0.5, durS: 5.5 },
  /** A dolly squeak (sound only). */
  squeak: { windowS: 61, chance: 0.4, durS: 1.6 },
  /** The contestant wash tints blue or red at a tension peak. */
  tension: { windowS: 37, chance: 0.45, durS: 9 },
  /** One dying letter in the red recording sign. */
  letter: { windowS: 29, chance: 0.6, minOffS: 2.5, maxOffS: 6 },
  /** After a fuse trip: the house light stays dark this long, the wall panels return one after another, the search screen shows. */
  restore: { houseS: 3.2, panelStepS: 0.55, panelFirstS: 0.5, searchS: 5 },
} as const;

/** Overview camera: from behind the lectern over the whole arc, TV-camera style. */
export const CAMERA_STUDIO = {
  pos: [1.4, 4.5, 3.6] as const,
  look: [0, 0.95, -6] as const,
  fov: 52,
};

/** Shake factor: a solid hall, only the air handling hums. */
export const STUDIO_SHAKE = 0.05;

