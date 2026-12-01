import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { COLORS, NET } from '../src/config';
import { countWord, GAMES, GameLobby, gameFits, playerLimitNote, type LobbyRoom } from '../src/game/lobby';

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

describe('the lobby selection follows the room size', () => {
  /** Just enough DOM for the lobby bar: elements that remember their children and attributes. */
  const fakeEl = (): Record<string, unknown> => {
    const e: Record<string, unknown> = { children: [] as unknown[], attrs: {} as Record<string, string>, hidden: false, disabled: false, title: '', className: '', textContent: '' };
    e.append = (...c: unknown[]) => (e.children as unknown[]).push(...c);
    e.replaceChildren = () => {
      e.children = [];
    };
    e.setAttribute = (k: string, v: string) => ((e.attrs as Record<string, string>)[k] = v);
    e.addEventListener = () => undefined;
    return e;
  };
  const room = (players: { n: number }): LobbyRoom => ({ isHost: () => true, hostName: () => 'A', players: () => players.n, idle: () => true, solo: false, start: () => undefined });
  const make = (players: { n: number }) => {
    vi.stubGlobal('document', { createElement: fakeEl });
    vi.stubGlobal('addEventListener', () => undefined);
    onTestFinished(() => void vi.unstubAllGlobals());
    return new GameLobby(fakeEl() as unknown as HTMLElement, room(players));
  };

  it('keeps the selected game while it fits', () => {
    const lobby = make({ n: 4 });
    lobby.update();
    expect(lobby.selected).toBe('whoami');
  });

  it('with more than four in the room, a greyed game is replaced by the next one that fits ("Das Erbe")', () => {
    const p = { n: 8 };
    const lobby = make(p);
    expect(lobby.selected).toBe('whoami');
    lobby.update();
    expect(lobby.selected).toBe('erbe');
    // Fewer people again: the selection stays (nothing is greyed), and the host can still pick any game.
    p.n = 3;
    lobby.update();
    expect(lobby.selected).toBe('erbe');
    lobby.pick('zeig');
    lobby.update();
    expect(lobby.selected).toBe('zeig');
    // Back up to five: the greyed pick moves on to "Das Erbe" again.
    p.n = 5;
    lobby.update();
    expect(lobby.selected).toBe('erbe');
  });
});
