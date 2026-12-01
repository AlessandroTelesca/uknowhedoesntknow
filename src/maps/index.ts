import { NET } from '../config';
import { BUERGERAMT } from './buergeramt';
import { DINER } from './diner';
import { HYPERTRAIN } from './hypertrain';
import { SPAETI } from './spaeti';
import { STUDIO } from './studio';
import type { MapDef, MapId } from './types';
import { WASCHSALON } from './waschsalon';
import { WG } from './wg';

/** Every playable map; the host picks one per room (RoomOpts.map). */
export const MAPS: Record<MapId, MapDef> = {
  hypertrain: HYPERTRAIN,
  waschsalon: WASCHSALON,
  buergeramt: BUERGERAMT,
  spaeti: SPAETI,
  wg: WG,
  diner: DINER,
  studio: STUDIO,
};

export const mapDef = (id: MapId): MapDef => MAPS[id] ?? MAPS.hypertrain;

/** Maps in the picker's order. */
export const mapList = (): MapDef[] => Object.values(MAPS);

/** Seats at this map: `MapDef.seats`, 4 when the def does not say (every original map). */
export const mapSeats = (def: MapDef): number => Math.max(NET.defaultSeats, Math.min(NET.maxSeats, def.seats ?? NET.defaultSeats));

/** Whether a room that needs `players` seats (see `seatsNeeded`) fits this map. The host never switches to a map that does not. */
export const mapFits = (def: MapDef, players: number): boolean => players <= mapSeats(def);

/** Hint for a map that does not fit: "Nur bis 4 Spieler". */
export const mapLimitHint = (def: MapDef): string => `Nur bis ${mapSeats(def)} Spieler`;

/** The note under a map row when some maps are greyed for `players` people ("Nur bis 4 Spieler"), null when none is. */
export const mapGreyNote = (players: number): string | null => {
  const limits = [...new Set(mapList().filter((m) => !mapFits(m, players)).map(mapSeats))].sort((a, b) => a - b);
  return limits.length ? limits.map((n) => `Nur bis ${n} Spieler`).join(' / ') : null;
};

/**
 * Seats a room needs right now: one per person, and at least up to the highest seat taken (people
 * can leave and leave a gap, so five players on seats 0-3 and 6 still need seven seats). A map
 * with fewer seats than this must not be switched to: someone would lose their seat.
 */
export const seatsNeeded = (members: readonly { seat: number }[]): number => Math.max(members.length, ...members.map((m) => m.seat + 1));
