import { describe, expect, it } from 'vitest';
import { COLORS, NET } from '../src/config';
import { countWord, GAMES, gameFits, playerLimitNote } from '../src/game/lobby';

describe('players per game', () => {
  const startable = (n: number) => GAMES.filter((g) => gameFits(g, n)).map((g) => g.id);

  it('only "Das Erbe" starts with five to eight', () => {
    for (let n = 5; n <= 8; n++) expect(startable(n), String(n)).toEqual(['erbe']);
  });

  it('all games start at four as before (those with at most that minimum)', () => {
    expect(startable(4)).toEqual(GAMES.map((g) => g.id));
    for (const g of GAMES) expect(g.max, g.id).toBe(g.id === 'erbe' ? 8 : 4);
  });

  it('"Das Erbe" stops at eight, the roomiest map', () => {
    expect(GAMES.find((g) => g.id === 'erbe')!.max).toBe(NET.maxSeats);
    expect(gameFits(GAMES.find((g) => g.id === 'erbe')!, 9)).toBe(false);
  });

  it('says why a start is refused, in German', () => {
    const whoami = GAMES.find((g) => g.id === 'whoami')!;
    expect(playerLimitNote(whoami, 5)).toBe('Höchstens vier Spieler.');
    expect(playerLimitNote(whoami, 1)).toBe('Mindestens zwei Spieler.');
    expect(playerLimitNote(whoami, 3)).toBeNull();
  });

  it('counts words up to eight', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(countWord)).toEqual(['ein', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht']);
  });
});

describe('seat colours', () => {
  it('has one distinct colour per seat of the roomiest map, the first four unchanged', () => {
    expect(COLORS.players).toHaveLength(NET.maxSeats);
    expect(new Set(COLORS.players).size).toBe(NET.maxSeats);
    expect(COLORS.players.slice(0, 4)).toEqual([0xffb224, 0x4fd8ff, 0xff5fa8, 0x9bff7a]);
  });
});
