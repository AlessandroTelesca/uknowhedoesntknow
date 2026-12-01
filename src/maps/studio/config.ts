// Studio tuning (phase A: plain layout). Map-local on purpose: src/config.ts belongs to the hypertrain and the shared parts.
// Phase B (worn-down details) should only need to touch the colours, the textures and the props in scene.ts.

/**
 * Coordinates in metres, y up. The presenter's desk stands at the origin, the video wall behind it
 * on +z; the players sit on a shallow arc on -z, the audience stand behind them.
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
 * The player arc: seats on a circle of radius `radius` around the presenter's desk, so every seat
 * faces the desk exactly. Seat 0 is the left end as seen from the presenter (who looks towards -z,
 * so the presenter's left is -x), seat 7 the right end.
 */
export const ARC = {
  count: 8,
  /** Distance from the desk to the players' seats. */
  radius: 6.5,
  /** Spacing along the arc (podium centre to podium centre). */
  pitch: 1.2,
  /** The focal point every seat looks at: the middle of the presenter's desk. */
  focus: { x: 0, z: 0 },
  /**
   * Root height of a seated player: a tall stool. The seated rig reaches 0.49 below its root, so
   * the feet hang about 0.26 m above the floor, where the stool's foot ring is.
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

/** One player's podium, in the seat's own frame (+z forward, towards the desk; +x to the seat's left side). */
export const PODIUM = {
  width: 0.96,
  /** Desk top surface. */
  top: 0.98,
  topThick: 0.05,
  /** Near and far edge of the desk top, measured forward from the seat. */
  zNear: 0.17,
  zFar: 0.75,
  panel: 0.05,
  /** Stool: pedestal radius, seat disc radius and thickness; foot bar under the desk (the seated soles are 0.26 above the floor). */
  stoolPole: 0.035,
  stoolSeat: 0.2,
  stoolSeatThick: 0.05,
  footBarY: 0.24,
  footBarZ: 0.45,
  baseR: 0.24,
  /** Buzzer button on the desk. */
  buzzerR: 0.06,
  buzzerZ: 0.5,
} as const;

/** Presenter's desk and the riser it stands on. */
export const DESK = {
  w: 3.2,
  d: 0.8,
  h: 1.05,
  /** Desk centre on z (the presenter stands behind it, on the +z side). */
  z: 0,
  riserR: 2.7,
  riserH: 0.12,
} as const;

/** The video wall on the front wall: a screen with a frame. */
export const WALL = {
  w: 12,
  h: 5,
  /** Height of the bottom edge. */
  y0: 0.7,
  /** Gap between the screen and the front wall. */
  gap: 0.15,
  frame: 0.22,
  /** Texture scroll in screen widths per second (a slow drift keeps the wall alive). */
  scroll: 0.012,
  /** Brightness of the screen (a MeshBasicMaterial colour factor; above 1 it blooms). */
  glow: 0.85,
} as const;

/** Audience stand behind the players: tiers of benches. */
export const STAND = {
  /** z of the first bench's centre (the middle seat's stool is at -radius). */
  z0: -8.5,
  rows: 3,
  rowPitch: 0.95,
  riseStep: 0.32,
  benchH: 0.42,
  benchD: 0.42,
  /** Bench segments per row, with a gap between: width of one and the gap. */
  segments: 4,
  segW: 2.7,
  gap: 0.35,
} as const;

/** The lighting truss over the players and the spotlights hanging on it. */
export const TRUSS = {
  z: -3,
  y: 5.1,
  halfW: 6.4,
  /** Light beams (additive cones) opacity and the radius where they land. */
  beamOpacity: 0.018,
  /** Cone widening per metre of beam length. */
  beamSpread: 0.06,
  beamR: 0.6,
  /** Aim height at the podium. */
  aimY: 1.35,
} as const;

export const COLORS_STUDIO = {
  background: 0x05070d,
  wall: 0x10131c,
  floor: 0x0b0d14,
  ceiling: 0x07080c,
  riser: 0x1a1d29,
  desk: 0x23283a,
  deskTop: 0xcfd4e0,
  podium: 0x1c2030,
  podiumTop: 0xaab0c0,
  stool: 0x2a2f40,
  chrome: 0x9aa0ad,
  bench: 0x3a2a30,
  stand: 0x181b26,
  truss: 0x363a46,
  fixture: 0x14161c,
  trim: 0x5a8cff,
  lens: 0xfff0d8,
  beam: 0xffe9c8,
  exit: 0x2cff7a,
} as const;

/**
 * Lights in the prototype's units (see LIGHTS in src/config.ts): five point lights plus the
 * hemisphere, scaled by the global preset so "hell" still brightens the studio.
 */
export const STUDIO_LIGHT = {
  hemi: 0.03,
  desk: 4,
  left: 4,
  right: 4,
  wall: 3,
  stand: 2,
  /** HDR factor on the glowing parts (relative to LIGHTS.neonTubeHdr). */
  glow: 1.0,
} as const;

/** The studio's fuse: rare, and the emergency exit sign stays lit. */
export const STUDIO_BLACKOUT = { windowS: 71, chance: 0.3, minS: 1.5, maxS: 4 } as const;

/** Something falling over in the dark corners of the hall: one clatter per window with this chance. */
export const CLATTER = { windowS: 47, chance: 0.5, durS: 2.4 } as const;

/** Overview camera: from behind the presenter's desk over the whole arc, TV-camera style. */
export const CAMERA_STUDIO = {
  pos: [0, 3.4, 2.4] as const,
  look: [0, 0.95, -6] as const,
  fov: 52,
};

/** Shake factor: a solid hall, only the air handling hums. */
export const STUDIO_SHAKE = 0.05;
