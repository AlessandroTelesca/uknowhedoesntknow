import { describe, expect, it, vi } from 'vitest';
import { ErbeGame } from '../src/game/erbe/game';
import { LazyErbe } from '../src/game/erbe/lazy';
import type { ErbeParts } from '../src/game/erbe/real';
import { LocalGameRoom } from '../src/game/minigame';
import type { GameUi } from '../src/game/minigame';
import { fixtureBank } from './fixtures/erbe';

// "Das Erbe" behind its lazy stand-ins (the real code is a separate chunk): nothing the room says before the
// chunk is here may be lost, and a start asked for meanwhile still happens.

const bank = fixtureBank();
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

function setup() {
  const room = new LocalGameRoom(['a', 'b', 'c'].map((id, i) => ({ id, seat: i, name: id.toUpperCase() })));
  let t = 5_000_000;
  const now = () => t;
  const host = new ErbeGame(room.net('a'), { loadBank: async () => bank, now });
  const shown: boolean[] = [];
  const ui: GameUi = {
    set shown(on: boolean) {
      shown.push(on);
    },
    doneOpen: false,
    close: () => undefined,
    tick: () => undefined,
  };
  // The chunk arrives when the test says so.
  let arrive!: () => void;
  const gate = new Promise<void>((r) => (arrive = r));
  const builds: ErbeGame[] = [];
  const importReal = vi.fn(async () => {
    await gate;
    return {
      buildErbe: (net) => {
        const game = new ErbeGame(net, { loadBank: async () => bank, now });
        builds.push(game);
        return { game, ui, bots: null } as unknown as ErbeParts;
      },
    } as typeof import('../src/game/erbe/real');
  });
  const lazy = new LazyErbe(room.net('b'), {}, null, importReal);
  return { room, host, lazy, importReal, arrive, builds, shown, tick: (ms = 250) => ((t += ms), host.tick(t)) };
}

describe('LazyErbe', () => {
  it('knows no round, loads nothing and fines nobody while the room says nothing about Das Erbe', async () => {
    const x = setup();
    x.room.net('a').send('wi:other', { x: 1 });
    x.room.pump();
    expect(x.importReal).not.toHaveBeenCalled();
    expect(x.lazy.game.running).toBe(false);
    expect(x.lazy.game.state).toBeNull();
    expect(x.lazy.game.absent()).toEqual([]);
    expect(x.lazy.game.penalize('a', 1)).toBe(false);
    expect(x.lazy.game.canUndo).toBe(false);
    expect(x.lazy.ui.doneOpen).toBe(false);
    x.lazy.game.tick(1);
    x.lazy.ui.tick();
  });

  it('keeps the state of a round that arrives before the chunk and hands it over in order', async () => {
    const x = setup();
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const seen = vi.fn();
    x.lazy.game.onChange(seen);
    x.lazy.ui.shown = true;
    x.host.start();
    await flush();
    x.room.pump();
    // The first eb: message started the fetch; the game still knows nothing.
    expect(x.importReal).toHaveBeenCalledTimes(1);
    expect(x.lazy.game.state).toBeNull();
    x.tick(6000);
    x.room.pump();
    x.arrive();
    await flush();
    expect(x.builds).toHaveLength(1);
    expect(x.lazy.game.state).not.toBeNull();
    expect(x.lazy.game.running).toBe(true);
    expect(x.lazy.game.state!.players).toEqual(x.host.state!.players);
    expect(seen).toHaveBeenCalled();
    expect(x.shown).toEqual([true]);
    expect(debug).toHaveBeenCalledTimes(1);
    expect(debug).toHaveBeenCalledWith(expect.stringMatching(/^Das Erbe: replayed \d+ held message/));
    debug.mockRestore();
    // From now on the real game hears the room itself (no second copy of a message).
    const before = seen.mock.calls.length;
    x.tick(6000);
    x.room.pump();
    expect(seen.mock.calls.length).toBeGreaterThan(before);
    expect(x.importReal).toHaveBeenCalledTimes(1);
  });

  it('a start asked for before the chunk is here happens once it is (host)', async () => {
    const room = new LocalGameRoom(['a', 'b'].map((id, i) => ({ id, seat: i, name: id })));
    const t = 5_000_000;
    const game = vi.fn();
    const lazy = new LazyErbe(room.net('a'), {}, null, async () => ({
      buildErbe: (net) => {
        const g = new ErbeGame(net, { loadBank: async () => bank, now: () => t });
        game.mockImplementation(() => g.state);
        return { game: g, ui: { shown: false, doneOpen: false, close() {}, tick() {} }, bots: null } as unknown as ErbeParts;
      },
    }) as typeof import('../src/game/erbe/real'));
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    lazy.game.start();
    await flush();
    await flush();
    expect(game()).not.toBeNull();
    expect(lazy.game.running).toBe(true);
    // Nothing was held, so nothing is announced.
    expect(debug).not.toHaveBeenCalled();
    debug.mockRestore();
  });

  it('keeps only the last 64 held messages, replays them in order and says so', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const room = new LocalGameRoom(['a', 'b'].map((id, i) => ({ id, seat: i, name: id })));
    let arrive!: () => void;
    const gate = new Promise<void>((r) => (arrive = r));
    const got: unknown[] = [];
    const lazy = new LazyErbe(room.net('b'), {}, null, async () => {
      await gate;
      return {
        buildErbe: () =>
          ({
            game: { onMessage: (_t: string, d: { n: number }) => got.push(d.n), onChange: () => undefined, start: () => undefined },
            ui: { shown: false, doneOpen: false, close() {}, tick() {} },
            bots: null,
          }) as unknown as ErbeParts,
      } as unknown as typeof import('../src/game/erbe/real');
    });
    for (let n = 0; n < 70; n++) room.net('a').send('eb:x', { n });
    room.pump();
    arrive();
    await lazy.load();
    expect(got).toEqual(Array.from({ length: 64 }, (_, i) => i + 6));
    expect(debug).toHaveBeenCalledTimes(1);
    expect(debug).toHaveBeenCalledWith('Das Erbe: replayed 64 held message(s)');
    debug.mockRestore();
  });

  it('tries again after a failed fetch', async () => {
    const room = new LocalGameRoom(['a', 'b'].map((id, i) => ({ id, seat: i, name: id })));
    let fail = true;
    const importReal = vi.fn(async () => {
      if (fail) throw new Error('offline');
      return {
        buildErbe: (net) => ({ game: new ErbeGame(net, { loadBank: async () => bank }), ui: { shown: false, doneOpen: false, close() {}, tick() {} }, bots: null }) as unknown as ErbeParts,
      } as typeof import('../src/game/erbe/real');
    });
    const lazy = new LazyErbe(room.net('b'), {}, null, importReal);
    lazy.load().catch(() => undefined);
    await flush();
    fail = false;
    await lazy.load();
    expect(importReal).toHaveBeenCalledTimes(2);
  });
});

describe('LazyErbe failures', () => {
  const quiet = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const uiStub = { shown: false, doneOpen: false, close() {}, tick() {} };

  it('a failed fetch forgets the wanted start, so a later load does not start a game', async () => {
    const warn = quiet();
    const room = new LocalGameRoom(['a', 'b'].map((id, i) => ({ id, seat: i, name: id })));
    let fail = true;
    const importReal = vi.fn(async () => {
      if (fail) throw new Error('offline');
      return {
        buildErbe: (net) => ({ game: new ErbeGame(net, { loadBank: async () => bank }), ui: uiStub, bots: null }) as unknown as ErbeParts,
      } as typeof import('../src/game/erbe/real');
    });
    const lazy = new LazyErbe(room.net('a'), {}, null, importReal);
    lazy.game.start();
    await flush();
    fail = false;
    await lazy.load();
    await flush();
    expect(lazy.game.running).toBe(false);
    warn.mockRestore();
  });

  it('a build that throws is tried again, and the half-built game stays silent', async () => {
    const warn = quiet();
    const room = new LocalGameRoom(['a', 'b'].map((id, i) => ({ id, seat: i, name: id })));
    const games: ErbeGame[] = [];
    let boom = true;
    const importReal = vi.fn(async () => ({
      buildErbe: (net) => {
        const game = new ErbeGame(net, { loadBank: async () => bank });
        games.push(game);
        if (boom) throw new Error('ui broke');
        return { game, ui: uiStub, bots: null } as unknown as ErbeParts;
      },
    }) as typeof import('../src/game/erbe/real'));
    const lazy = new LazyErbe(room.net('a'), {}, null, importReal);
    lazy.game.start();
    await flush();
    expect(lazy.game.running).toBe(false);
    boom = false;
    await lazy.load();
    expect(importReal).toHaveBeenCalledTimes(2);
    expect(games).toHaveLength(2);
    // The start asked for before the failure is gone; only messages reach the games now.
    expect(lazy.game.running).toBe(false);
    const stale = vi.spyOn(games[0], 'onMessage');
    const live = vi.spyOn(games[1], 'onMessage');
    room.net('b').send('eb:x', { x: 1 });
    room.pump();
    expect(stale).not.toHaveBeenCalled();
    expect(live).toHaveBeenCalled();
    warn.mockRestore();
  });
});
