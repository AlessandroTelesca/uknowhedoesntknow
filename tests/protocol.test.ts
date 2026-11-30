import { describe, expect, it } from 'vitest';
import { makeLook } from '../src/characters/look';
import { mulberry32 } from '../src/core/rng';
import { parseRoster, parseRosterMsg, parseWelcome } from '../src/net/protocol';

const entry = (seat: number) => ({ id: `p${seat}`, seat, state: { name: `P${seat}`, look: makeLook(mulberry32(seat + 1)), items: {} } });
const roster = (seats: number[]) => seats.map(entry);

describe('roster on the wire', () => {
  it('takes up to eight entries on seats 0 to 7', () => {
    expect(parseRoster(roster([0, 1, 2, 3]))).toHaveLength(4);
    expect(parseRoster(roster([4, 5, 6, 7]))?.map((e) => e.seat)).toEqual([4, 5, 6, 7]);
    expect(parseRoster(roster([0, 1, 2, 3, 4, 5, 6, 7]))).toHaveLength(8);
  });

  it('rejects seats 8 and 9, and more than eight entries', () => {
    expect(parseRoster(roster([0, 8]))).toBeNull();
    expect(parseRoster(roster([9]))).toBeNull();
    expect(parseRoster(roster([-1]))).toBeNull();
    expect(parseRoster([...roster([0, 1, 2, 3, 4, 5, 6, 7]), entry(0)])).toBeNull();
  });

  it('carries the same limits into the roster message and the welcome', () => {
    expect(parseRosterMsg({ e: 0, r: roster([0, 5, 7]) })?.roster).toHaveLength(3);
    expect(parseRosterMsg({ e: 0, r: roster([0, 8]) })).toBeNull();
    const welcome = (r: unknown) => ({ epoch: 0, seed: 1, startMs: 0, hostMs: 0, roster: r, train: { kmh: 0, t0: 0, d0: 0 }, blackoutAt: null, opts: {} });
    expect(parseWelcome(welcome(roster([0, 1, 2, 3, 4, 5, 6, 7])))?.roster).toHaveLength(8);
    expect(parseWelcome(welcome(roster([0, 9])))).toBeNull();
  });
});
