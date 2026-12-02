import { describe, expect, it, vi } from 'vitest';
import { ERBE, NET } from '../src/config';
import { mulberry32 } from '../src/core/rng';
import { Brain, ErbeBots, play, READY_MIN_MS, READY_SPREAD_MS, situation, thinkMs } from '../src/game/erbe/bots';
import { ErbeGame } from '../src/game/erbe/game';
import { mustReady } from '../src/game/erbe/types';
import { LocalGameRoom, type Member } from '../src/game/minigame';
import type { Bank } from '../src/words/erbe/bank';
import { fixtureBank } from './fixtures/erbe';

// "Das Erbe" over the in-memory room: the host's game, clients, bots, a fake clock.

const bank = fixtureBank();
const flush = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};

interface Rig {
  room: LocalGameRoom;
  g: Record<string, ErbeGame>;
  /** Who is host right now (mutable: a takeover test changes it). */
  host: { id: string };
  now(): number;
  loadBank: ReturnType<typeof vi.fn<() => Promise<Bank>>>;
  /** Players that play on their own (through the same brain the bots use). */
  pilots: Map<string, (now: number) => void>;
  /** Games that take part in `step` (a leaver stops ticking). */
  live: Set<string>;
  step(ms?: number): void;
  until(pred: () => boolean, maxS?: number, ms?: number): boolean;
  start(): Promise<void>;
  /** These players play on their own turn. */
  autopilot(...ids: string[]): void;
  /** Every live player presses "Bereit" in an intro right away (default); a test of the ready-up itself switches it off. */
  autoReady: boolean;
}

/** `late` ids have a game and a transport but are not in the room (yet): reloaded players. */
function rig(ids: string[], late: string[] = []): Rig {
  const all: Member[] = [...ids, ...late].map((id, i) => ({ id, seat: i, name: id.toUpperCase() }));
  const room = new LocalGameRoom(all);
  room.roster.splice(ids.length, late.length);
  let t = 5_000_000;
  const host = { id: ids[0] };
  const loadBank = vi.fn<() => Promise<Bank>>(async () => bank);
  const net = (id: string) => ({ ...room.net(id), isHost: () => host.id === id, hostId: () => host.id });
  const g: Record<string, ErbeGame> = {};
  for (const id of [...ids, ...late]) g[id] = new ErbeGame(net(id), { loadBank, now: () => t });
  const live = new Set(ids);
  const pilots = new Map<string, (now: number) => void>();
  const r: Rig = {
    room,
    g,
    host,
    now: () => t,
    loadBank,
    pilots,
    live,
    autoReady: true,
    step(ms = 250) {
      t += ms;
      for (const id of live) {
        g[id].tick(t);
        const s = g[id].state;
        if (r.autoReady && s && s.step === 'intro' && s.phase !== 'done' && mustReady(s).includes(id) && !s.ready.includes(id)) g[id].ready();
        pilots.get(id)?.(t);
      }
      room.pump();
      room.pump();
    },
    until(pred, maxS = 3000, ms = 250) {
      for (let i = 0; i < (maxS * 1000) / ms; i++) {
        if (pred()) return true;
        r.step(ms);
      }
      return pred();
    },
    async start() {
      g[host.id].start();
      await flush();
      room.pump();
    },
    autopilot(...who) {
      for (const id of who) {
        const brain = new Brain(bank, mulberry32(id.charCodeAt(0) * 31 + 7));
        const rand = mulberry32(id.charCodeAt(0));
        let key = '';
        let wait = 0;
        pilots.set(id, (now) => {
          const s = g[id].state;
          if (!s || s.phase === 'done' || s.step !== 'ask' || s.turn !== id) return;
          const k = situation(s);
          if (k !== key) {
            key = k;
            wait = now + thinkMs(s, rand);
          }
          if (now < wait) return;
          wait = Infinity;
          const m = brain.move(s, id);
          if (m) play(g[id], m);
        });
      }
    },
  };
  return r;
}

const askNow = (r: Rig, phase: string) => () => {
  const s = r.g[r.host.id].state;
  return !!s && s.phase === phase && s.step === 'ask';
};

/** The right typed answer of the Fehler question on screen (the state never holds it before the reveal). */
function rightAnswer(r: Rig): string {
  const q = r.g[r.host.id].state!.q!;
  return bank.fehler.find((x) => x.id === q.id)!.answer;
}

describe('Das Erbe over the network: whole games', () => {
  it.each([2, 3, 4])('%i players (host plays too, the others are bots) finish with a winner everybody agrees on', async (n) => {
    const ids = ['a', 'b', 'c', 'd'].slice(0, n);
    const r = rig(ids);
    const bots = new ErbeBots(r.room, ids.slice(1), { loadBank: r.loadBank, now: r.now, rand: mulberry32(11 + n) });
    r.autopilot('a');
    await r.start();
    await flush();
    expect(r.g.a.state!.players).toHaveLength(n);
    let i = 0;
    while (r.g.a.running && i++ < 40_000) {
      r.step(250);
      bots.tick(r.now());
    }
    const s = r.g.a.state!;
    expect(s.phase).toBe('done');
    expect(s.winner).not.toBeNull();
    expect(s.players).toContain(s.winner);
    expect(r.g.a.running).toBe(false);
    // The bots' own copies show the same end.
    r.room.pump();
    const copy = (bots as unknown as { bots: { game: ErbeGame }[] }).bots[0].game.state!;
    expect(copy.phase).toBe('done');
    expect(copy.winner).toBe(s.winner);
    expect(copy.scores).toEqual(s.scores);
  });

  it.each([5, 8])('%i players (the host plays, the others are bots) finish with a winner; knockouts leave nobody in with a lost seat', async (n) => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].slice(0, n);
    const r = rig(ids);
    const bots = new ErbeBots(r.room, ids.slice(1), { loadBank: r.loadBank, now: r.now, rand: mulberry32(21 + n) });
    r.autopilot('a');
    await r.start();
    await flush();
    expect(r.g.a.state!.players).toHaveLength(n);
    let i = 0;
    while (r.g.a.running && i++ < 60_000) {
      r.step(250);
      bots.tick(r.now());
    }
    const s = r.g.a.state!;
    expect(s.phase).toBe('done');
    expect(s.players).toContain(s.winner);
    expect(s.out).toHaveLength(n - 2);
    r.room.pump();
    const copy = (bots as unknown as { bots: { game: ErbeGame }[] }).bots[0].game.state!;
    expect(copy.phase).toBe('done');
    expect(copy.winner).toBe(s.winner);
  });

  it('a second start after the end is round 2 with everybody at zero again', async () => {
    const r = rig(['a', 'b']);
    await r.start();
    expect(r.g.b.state!.round).toBe(1);
    r.g.a.endGame();
    expect(r.g.a.state!.phase).toBe('done');
    await r.start();
    r.room.pump();
    expect(r.g.b.state).toMatchObject({ round: 2, phase: 'fehler', step: 'intro', scores: { a: 0, b: 0 } });
  });

  it('does not start with fewer than two players, and only on the host', async () => {
    const r = rig(['a', 'b']);
    r.g.b.start();
    await flush();
    expect(r.g.b.state).toBeNull();
    expect(r.loadBank).not.toHaveBeenCalled();
    r.room.roster.pop();
    await r.start();
    expect(r.g.a.state).toBeNull();
  });
});

describe('Das Erbe over the network: loading the bank', () => {
  it('waits for the bank (loading), guards a second start, then starts once', async () => {
    let done!: (b: Bank) => void;
    const r = rig(['a', 'b', 'c']);
    r.loadBank.mockImplementation(() => new Promise<Bank>((res) => (done = res)));
    let changes = 0;
    r.g.a.onChange(() => changes++);
    r.g.a.start();
    expect(r.g.a.loading).toBe(true);
    expect(r.g.a.state).toBeNull();
    r.g.a.start();
    r.g.a.start();
    expect(r.loadBank).toHaveBeenCalledTimes(1);
    done(bank);
    await flush();
    r.room.pump();
    expect(r.g.a.loading).toBe(false);
    expect(r.g.a.state).toMatchObject({ phase: 'fehler', step: 'intro', round: 1 });
    expect(r.g.c.state!.players).toHaveLength(3);
    expect(changes).toBeGreaterThanOrEqual(2);
    // Only one round came out of the three starts, and the bank is not loaded again.
    r.g.a.endGame();
    await r.start();
    expect(r.loadBank).toHaveBeenCalledTimes(1);
    expect(r.g.a.state!.round).toBe(2);
  });

  it('a failed load ends the wait and the next start tries again', async () => {
    const r = rig(['a', 'b']);
    r.loadBank.mockRejectedValueOnce(new Error('offline'));
    r.g.a.start();
    await flush();
    expect(r.g.a.loading).toBe(false);
    expect(r.g.a.state).toBeNull();
    await r.start();
    expect(r.g.a.state?.phase).toBe('fehler');
  });
});

describe('Das Erbe over the network: intents and state', () => {
  it('a client answers on its turn; others are rejected; only the host can end the game', async () => {
    const r = rig(['a', 'b', 'c']);
    await r.start();
    expect(r.until(askNow(r, 'fehler'))).toBe(true);
    const turn = r.g.a.state!.turn!;
    const other = ['a', 'b', 'c'].find((p) => p !== turn)!;
    const before = JSON.stringify(r.g.a.state);
    r.g[other].answer(rightAnswer(r));
    r.room.pump();
    expect(JSON.stringify(r.g.a.state)).toBe(before);
    // Typed blanks are dropped on the client already.
    r.g[turn].answer('   ');
    r.room.pump();
    expect(r.g.a.state!.step).toBe('ask');
    r.g[turn].answer(rightAnswer(r));
    r.room.pump();
    for (const id of ['a', 'b', 'c']) {
      expect(r.g[id].state!.step).toBe('reveal');
      expect(r.g[id].state!.reveal).toMatchObject({ who: turn, ok: true, gain: ERBE.fehlerPoints });
      expect(r.g[id].state!.scores[turn]).toBe(ERBE.fehlerPoints);
    }
    // A client cannot end the game.
    r.g.b.endGame();
    r.g.c.end();
    r.room.pump();
    expect(r.g.a.running).toBe(true);
    r.g.a.endGame();
    r.room.pump();
    expect(r.g.c.state).toMatchObject({ phase: 'done', winner: turn });
  });

  it('malformed intents and ones from the wrong player change nothing', async () => {
    const r = rig(['a', 'b', 'c']);
    await r.start();
    r.until(askNow(r, 'fehler'));
    const turn = r.g.a.state!.turn!;
    const before = JSON.stringify(r.g.a.state);
    const to = r.room.net(turn === 'b' ? 'c' : 'b');
    for (const bad of [{ a: 'answer' }, { a: 'answer', text: 5 }, { a: 'pick', i: 99 }, { a: 'nope' }, null, 'x']) to.send('eb:intent', bad, 'a');
    to.send('eb:intent', { a: 'end' }, 'a');
    to.send('eb:intent', { a: 'answer', text: rightAnswer(r) }, 'a');
    r.room.pump();
    expect(JSON.stringify(r.g.a.state)).toBe(before);
  });

  it('state from anyone but the host, or with a wrong shape, is ignored', async () => {
    const r = rig(['a', 'b', 'c']);
    await r.start();
    const good = r.g.c.state!;
    const fake = { ...structuredClone(good), phase: 'done', winner: 'b', sentAt: r.now() };
    r.room.net('b').send('eb:state', fake, 'c');
    r.room.net('a').send('eb:state', { ...fake, players: 'x' }, 'c');
    r.room.net('a').send('eb:state', { phase: 'done' }, 'c');
    r.room.pump();
    expect(r.g.c.state).toEqual(good);
    expect(r.g.c.running).toBe(true);
  });

  it('hostNow follows the host clock', async () => {
    const r = rig(['a', 'b']);
    await r.start();
    expect(r.g.b.hostNow()).toBe(r.now());
    expect(r.g.a.hostNow()).toBe(r.now());
    expect(r.g.a.isHost()).toBe(true);
    expect(r.g.b.isHost()).toBe(false);
  });

  it('republishes on a heartbeat even when nothing changed', async () => {
    const r = rig(['a', 'b', 'c']);
    r.autoReady = false;
    await r.start();
    let n = 0;
    r.room.net('c').onMessage((t) => {
      if (t === 'eb:state') n++;
    });
    // The intro of the first stage waits for "Bereit": a second of ticks changes nothing.
    r.step(500);
    r.step(500);
    r.room.pump();
    expect(n).toBe(0);
    r.step(3000);
    r.room.pump();
    expect(n).toBeGreaterThanOrEqual(1);
  });
});

describe('Das Erbe over the network: Zug zurück and fines', () => {
  it('undo publishes the restored state; clients see undo bumped and can answer again', async () => {
    const r = rig(['a', 'b', 'c']);
    await r.start();
    expect(r.g.a.canUndo).toBe(false);
    r.until(askNow(r, 'fehler'));
    const turn = r.g.a.state!.turn!;
    r.g[turn].answer('Quatsch');
    r.room.pump();
    expect(r.g.c.state!.step).toBe('reveal');
    expect(r.g.a.canUndo).toBe(true);
    expect(r.g.b.canUndo).toBe(false);
    expect(r.g.a.state!.undo).toBe(0);
    r.g.a.undo();
    r.room.pump();
    for (const id of ['a', 'b', 'c']) {
      const s = r.g[id].state!;
      expect(s.undo).toBe(1);
      expect(s.step).toBe('ask');
      expect(s.reveal).toBeNull();
      expect(s.turn).toBe(turn);
    }
    expect(r.g.a.canUndo).toBe(false);
    // The same player answers again; a client cannot undo that.
    r.g[turn].answer(rightAnswer(r));
    r.room.pump();
    r.g.b.undo();
    r.room.pump();
    expect(r.g.a.state!.undo).toBe(1);
    expect(r.g.a.state!.step).toBe('reveal');
  });

  it('penalize costs the Erbe on everyone\'s screen; false where it makes no sense', async () => {
    const r = rig(['a', 'b', 'c']);
    await r.start();
    // Not during an intro.
    expect(r.g.a.penalize('b', 1)).toBe(false);
    r.until(askNow(r, 'fehler'));
    const turn = r.g.a.state!.turn!;
    r.g[turn].answer(rightAnswer(r));
    r.room.pump();
    expect(r.g.a.penalize('nobody', 1)).toBe(false);
    expect(r.g.b.penalize(turn, 1)).toBe(false);
    expect(r.g.a.penalize(turn, 2)).toBe(true);
    r.room.pump();
    expect(r.g.c.state!.scores[turn]).toBe(ERBE.fehlerPoints - 2 * ERBE.finePerPoint);
    r.g.a.endGame();
    expect(r.g.a.penalize(turn, 1)).toBe(false);
  });
});

describe('Das Erbe over the network: leaving and coming back', () => {
  it('rejoin mid Kopf an Kopf: the new id keeps place, Erbe and the duel', async () => {
    const r = rig(['a', 'b', 'c', 'd'], ['b2']);
    // Everybody is wrong, so somebody is at risk soon and a Kopf an Kopf follows.
    const bots = new ErbeBots(r.room, ['b', 'c', 'd'], { loadBank: r.loadBank, now: r.now, rand: () => 0.99 });
    await r.start();
    await flush();
    expect(
      r.until(() => {
        bots.tick(r.now());
        return askNow(r, 'kopf')();
      }),
    ).toBe(true);
    const k = r.g.a.state!.kopf!;
    const old = [k.first, k.second].find((p) => p !== 'a')!;
    const scoresBefore = { ...r.g.a.state!.scores };
    r.room.roster.splice(
      r.room.roster.findIndex((m) => m.id === old),
      1,
      { id: 'b2', seat: 1, name: old.toUpperCase() },
    );
    r.g.a.rejoin(old, 'b2');
    r.room.pump();
    const s = r.g.b2.state!;
    expect(s.phase).toBe('kopf');
    expect(s.players).toContain('b2');
    expect(s.players).not.toContain(old);
    expect([s.kopf!.first, s.kopf!.second]).toContain('b2');
    expect(JSON.stringify(s)).not.toContain(`"${old}"`);
    expect(s.scores.b2).toBe(scoresBefore[old]);
    expect(r.g.a.absent()).toEqual([]);
    // The round goes on and ends.
    r.live.add('b2');
    let i = 0;
    while (r.g.a.running && i++ < 40_000) {
      r.step(250);
      bots.tick(r.now());
    }
    expect(r.g.a.state!.phase).toBe('done');
    expect(r.g.b2.state!.winner).toBe(r.g.a.state!.winner);
  });

  it('a new host takes over mid Triell, loads the bank and carries on from the public state', async () => {
    const r = rig(['a', 'b', 'c']);
    r.autopilot('a', 'b', 'c');
    await r.start();
    expect(r.until(askNow(r, 'triell'), 4000)).toBe(true);
    const before = r.g.c.state!;
    expect(r.loadBank).toHaveBeenCalledTimes(1);
    expect(r.g.b.loading).toBe(false);
    // The host leaves; b is next.
    r.live.delete('a');
    r.pilots.delete('a');
    r.room.roster.shift();
    r.host.id = 'b';
    r.g.b.tick(r.now());
    expect(r.g.b.loading).toBe(true);
    await flush();
    expect(r.g.b.loading).toBe(false);
    expect(r.loadBank).toHaveBeenCalledTimes(2);
    r.step(250);
    expect(r.g.b.canUndo).toBe(false);
    expect(r.g.b.state).toMatchObject({ phase: 'triell', round: before.round });
    expect(r.g.b.state!.triell!.tiles.length).toBe(6);
    // The old host is still in the player list, absent; the others play on to the end (an absent one passes).
    expect(r.g.b.absent()).toContain('a');
    expect(r.until(() => !r.g.b.running, 4000)).toBe(true);
    expect(r.g.c.state!.phase).toBe('done');
    expect(r.g.c.state!.winner).not.toBeNull();
  });

  it('a new host mid Duell carries on with the clock that was left, not a full 100 s', async () => {
    const r = rig(['a', 'b']);
    r.autopilot('a', 'b');
    await r.start();
    expect(r.until(askNow(r, 'duell'), 4000)).toBe(true);
    const t0 = r.now();
    r.step(45_000);
    const d = r.g.b.state!.duell!;
    // What the clock showed at the last state b saw (a heartbeat is at most 3 s old).
    const shown = d.left - (r.now() - d.since);
    expect(shown).toBeLessThan(ERBE.duellClockMs - 40_000);
    expect(shown).toBeGreaterThan(0);
    expect(r.now() - t0).toBe(45_000);
    // The host leaves; b is next and has to load the bank first.
    r.live.delete('a');
    r.pilots.delete('a');
    r.room.roster.shift();
    r.host.id = 'b';
    r.g.b.tick(r.now());
    await flush();
    r.step(250);
    const after = r.g.b.state!.duell!;
    expect(r.g.b.isHost()).toBe(true);
    // Still about what was left (up to one heartbeat of the old host is not charged), never anything near 100 s.
    const left = after.left - (r.now() - after.since);
    expect(left).toBeLessThanOrEqual(shown + 250);
    expect(left).toBeGreaterThan(shown - 4000);
  });

  it('a takeover whose bank load fails waits 5 s, then 10 s, before trying again', async () => {
    const r = rig(['a', 'b', 'c']);
    await r.start();
    expect(r.loadBank).toHaveBeenCalledTimes(1);
    r.live.delete('a');
    r.room.roster.shift();
    r.host.id = 'b';
    r.loadBank.mockRejectedValue(new Error('offline'));
    const calls = () => r.loadBank.mock.calls.length;
    r.g.b.tick(r.now());
    await flush();
    expect(calls()).toBe(2);
    expect(r.g.b.loading).toBe(false);
    // Ticks every second: no new attempt for 5 s ...
    for (let i = 0; i < 4; i++) {
      r.step(1000);
      await flush();
    }
    expect(calls()).toBe(2);
    r.step(1500);
    await flush();
    expect(calls()).toBe(3);
    // ... and then 10 s.
    for (let i = 0; i < 9; i++) {
      r.step(1000);
      await flush();
    }
    expect(calls()).toBe(3);
    r.step(2000);
    await flush();
    expect(calls()).toBe(4);
    // Once the network is back, the next attempt works and the round goes on.
    r.loadBank.mockResolvedValue(bank);
    r.step(25_000);
    await flush();
    r.step(250);
    expect(calls()).toBe(5);
    expect(r.g.b.loading).toBe(false);
    // b is host now: it publishes its own state (a client would never bump `sentAt` itself).
    const sent = r.g.b.state!;
    r.step(4000);
    expect(r.g.b.state).not.toBe(sent);
    expect(calls()).toBe(5);
  });

  it('a host that gave way to another drops its host part', async () => {
    const r = rig(['a', 'b', 'c']);
    await r.start();
    r.host.id = 'b';
    r.step(250);
    await flush();
    r.step(250);
    expect(r.g.a.canUndo).toBe(false);
    // a's heartbeat does not go out any more: c only hears b.
    const from: string[] = [];
    r.room.net('c').onMessage((t, _d, f) => {
      if (t === 'eb:state') from.push(f);
    });
    r.step(3500);
    r.room.pump();
    expect(from.length).toBeGreaterThan(0);
    expect(new Set(from)).toEqual(new Set(['b']));
  });

  it('an absent player on turn is passed after absentPassS; "weiterspielen" drops them from the round', async () => {
    const r = rig(['a', 'b', 'c']);
    await r.start();
    r.room.roster.pop();
    expect(r.g.a.absent()).toEqual(['c']);
    expect(r.g.b.absent()).toEqual(['c']);
    let passed = false;
    const t0 = r.now();
    r.until(() => {
      const s = r.g.a.state!;
      if (s.reveal?.who === 'c') passed = s.reveal.timeout;
      return passed || r.now() - t0 > 120_000;
    });
    expect(passed).toBe(true);
    r.g.b.drop('c');
    r.room.pump();
    expect(r.g.a.state!.players).toEqual(['a', 'b']);
    expect(r.g.b.state!.players).toEqual(['a', 'b']);
    expect(r.g.a.absent()).toEqual([]);
  });

  it('a drop request for somebody still in the room waits (dropWaitMs) and acts once they are gone', async () => {
    const r = rig(['a', 'b', 'c']);
    await r.start();
    r.g.b.drop('c');
    r.room.pump();
    expect(r.g.a.state!.players).toHaveLength(3);
    r.room.roster.pop();
    r.step(250);
    r.room.pump();
    expect(r.g.a.state!.players).toEqual(['a', 'b']);
    // Too late: a request older than dropWaitMs is not acted on.
    const r2 = rig(['a', 'b', 'c']);
    await r2.start();
    r2.g.b.drop('c');
    r2.room.pump();
    r2.step(NET.dropWaitMs + 1000);
    r2.room.roster.pop();
    r2.step(250);
    expect(r2.g.a.state!.players).toHaveLength(3);
  });

  it('somebody gone longer than absentLeaveS is removed; one left wins', async () => {
    const r = rig(['a', 'b']);
    await r.start();
    r.room.roster.pop();
    r.step(250);
    r.step(ERBE.absentLeaveS * 1000 + 1000);
    r.room.pump();
    expect(r.g.a.state).toMatchObject({ phase: 'done', winner: 'a', players: ['a'] });
  });

  it('an absent player stays in until absentLeaveS, then is removed and cannot win, even as the leader', async () => {
    const r = rig(['a', 'b', 'c']);
    r.autopilot('a', 'b');
    await r.start();
    // c is far ahead of the others, then closes the tab.
    (r.g.a as unknown as { host: { s: { scores: Record<string, number> } } }).host.s.scores.c = 900_000;
    r.step(3500);
    expect(r.g.b.state!.scores.c).toBeGreaterThanOrEqual(900_000);
    r.room.roster.pop();
    r.step(250);
    const leaveMs = ERBE.absentLeaveS * 1000;
    r.step(leaveMs - 5000);
    r.room.pump();
    expect([...r.g.a.state!.players].sort()).toEqual(['a', 'b', 'c']);
    expect(r.g.a.absent()).toEqual(['c']);
    r.step(6000);
    r.room.pump();
    expect([...r.g.a.state!.players].sort()).toEqual(['a', 'b']);
    expect([...r.g.b.state!.players].sort()).toEqual(['a', 'b']);
    expect(r.g.a.state!.scores.c).toBeUndefined();
    expect(r.g.a.absent()).toEqual([]);
    expect(r.until(() => r.g.a.state!.phase === 'done', 3000)).toBe(true);
    const s = r.g.a.state!;
    expect(['a', 'b']).toContain(s.winner);
    expect(s.players).not.toContain('c');
    expect(s.scores.c).toBeUndefined();
  });

  it('coming back resets the absence clock', async () => {
    const r = rig(['a', 'b', 'c']);
    await r.start();
    const c = r.room.roster[2];
    const leaveMs = ERBE.absentLeaveS * 1000;
    r.room.roster.pop();
    r.step(250);
    r.step(leaveMs - 60_000);
    expect(r.g.a.state!.players).toHaveLength(3);
    // Back for a moment ...
    r.room.roster.push(c);
    r.step(250);
    r.room.pump();
    expect(r.g.a.absent()).toEqual([]);
    // ... and gone again: the full time starts over.
    r.room.roster.pop();
    r.step(250);
    r.step(leaveMs - 60_000);
    r.room.pump();
    expect(r.g.a.state!.players).toHaveLength(3);
    r.step(61_000);
    r.room.pump();
    expect([...r.g.a.state!.players].sort()).toEqual(['a', 'b']);
  });
});

describe('Das Erbe bots', () => {
  it('act only on their own turn, after a pause, and wait for the bank', async () => {
    const r = rig(['a', 'b', 'c']);
    let resolve!: (b: Bank) => void;
    const slow = () => new Promise<Bank>((res) => (resolve = res));
    const bots = new ErbeBots(r.room, ['b', 'c'], { loadBank: slow, now: r.now, rand: mulberry32(3) });
    await r.start();
    r.until(askNow(r, 'fehler'));
    const turn = r.g.a.state!.turn!;
    // No bank for the bots yet: they do not answer.
    if (turn !== 'a') {
      for (let i = 0; i < 20; i++) {
        r.step(250);
        bots.tick(r.now());
      }
      expect(r.g.a.state!.step).toBe('ask');
    }
    resolve(bank);
    await flush();
    const seen = new Set<string>();
    r.until(() => {
      bots.tick(r.now());
      const s = r.g.a.state!;
      if (s.reveal?.who && s.reveal.who !== 'a' && !s.reveal.timeout) seen.add(s.reveal.who);
      return seen.size >= 2;
    }, 600);
    expect([...seen].sort()).toEqual(['b', 'c']);
  });

  it('bots press "Bereit" in an intro while the bank is still loading', async () => {
    const r = rig(['a', 'b', 'c']);
    r.autoReady = false;
    const bots = new ErbeBots(r.room, ['b', 'c'], { loadBank: () => new Promise<Bank>(() => undefined), now: r.now, rand: mulberry32(3) });
    await r.start();
    expect(r.g.a.state).toMatchObject({ phase: 'fehler', step: 'intro', ready: [] });
    let early = -1;
    for (let i = 0; i < 40 && r.g.a.state!.ready.length < 2; i++) {
      r.step(250);
      bots.tick(r.now());
      r.room.pump();
      if (i === 0) early = r.g.a.state!.ready.length;
    }
    // Not at once (the human-like pause), but without any bank.
    expect(early).toBe(0);
    expect([...r.g.a.state!.ready].sort()).toEqual(['b', 'c']);
  });

  it('in the Kopf an Kopf the brain answers with the word if it knows it and passes if not', () => {
    const it = bank.begriffe[0];
    const s = { step: 'ask', turn: 'x', phase: 'kopf', q: { id: it.id, kind: 'begriffe', cat: '', text: it.def, clues: [], opts: [], mask: '', at: 0, tried: [] } } as never;
    const brain = new Brain(bank, mulberry32(5));
    expect(brain.move(s, 'x', true)).toEqual({ k: 'answer', text: it.word });
    expect(brain.move(s, 'x', false)).toEqual({ k: 'pass' });
    expect(brain.move(s, 'y', false)).toBeNull();
    let passes = 0;
    for (let i = 0; i < 200; i++) if (brain.move(s, 'x')?.k === 'pass') passes++;
    expect(passes).toBeGreaterThan(50);
    expect(passes).toBeLessThan(150);
  });

  it('a bot that does not know the word passes it after 6 to 12 s, the clock pays for it', async () => {
    const r = rig(['a', 'b']);
    // rand 0.99: the bots never know a word, so they pass.
    const bots = new ErbeBots(r.room, ['b'], { loadBank: r.loadBank, now: r.now, rand: () => 0.99 });
    r.autopilot('a');
    await r.start();
    await flush();
    let passed = false;
    let i = 0;
    let last: { q: string; left: number; runner: string } | null = null;
    while (r.g.a.running && i++ < 40_000 && !passed) {
      r.step(250);
      bots.tick(r.now());
      const s = r.g.a.state!;
      if (s.phase !== 'kopf' || s.step !== 'ask' || !s.q) {
        last = null;
        continue;
      }
      const k = s.kopf!;
      const cur = { q: s.q.id, left: k.left[k.runner], runner: k.runner };
      if (last && last.runner === 'b' && cur.runner === 'b' && last.q !== cur.q && cur.left < last.left) {
        passed = true;
        expect(last.left - cur.left).toBeGreaterThanOrEqual(ERBE.kopfPassMs);
        expect(k.left[k.runner]).toBeLessThan(last.left);
      }
      last = cur;
    }
    expect(passed).toBe(true);
  });

  it('the brain gives right and wrong answers, never an invalid pick', () => {
    const brain = new Brain(bank, mulberry32(5));
    const q = (kind: string, id: string, opts: string[] = []) => ({ id, kind, cat: '', text: '', clues: [], opts, mask: '', at: 0, tried: [] as number[] });
    const base = { step: 'ask', turn: 'x', phase: 'fehler', q: q('fehler', bank.fehler[0].id) } as never;
    let right = 0;
    for (let i = 0; i < 200; i++) {
      const m = brain.move(base, 'x');
      expect(m).toMatchObject({ k: 'answer' });
      if (m?.k === 'answer' && m.text === bank.fehler[0].answer) right++;
    }
    expect(right).toBeGreaterThan(70);
    expect(right).toBeLessThan(150);
    expect(brain.move(base, 'y')).toBeNull();
    const opts = Array.from({ length: 9 }, (_, i) => `o${i}`);
    const schlag = { step: 'ask', turn: 'x', phase: 'schlag', q: q('schlag', 'schlag-1#0', opts), warm: { picks: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ i, by: 'x' })) } } as never;
    for (let i = 0; i < 20; i++) expect(brain.move(schlag, 'x')).toEqual({ k: 'pick', i: 8 });
  });
});

describe('Das Erbe over the network: "Bereit"', () => {
  it('the stage starts when everybody pressed it, from the host and from clients; nothing starts it by time', async () => {
    const r = rig(['a', 'b', 'c']);
    r.autoReady = false;
    await r.start();
    expect(r.g.c.state).toMatchObject({ step: 'intro', ready: [] });
    r.step(ERBE.introMinMs + 60_000);
    expect(r.g.c.state!.step).toBe('intro');
    r.g.b.ready();
    r.room.pump();
    expect(r.g.c.state!.ready).toEqual(['b']);
    r.g.b.ready();
    r.room.pump();
    expect(r.g.a.state!.ready).toEqual(['b']);
    r.g.a.ready();
    r.room.pump();
    expect(r.g.c.state!.step).toBe('intro');
    r.g.c.ready();
    r.room.pump();
    for (const id of ['a', 'b', 'c']) expect(r.g[id].state).toMatchObject({ step: 'ask', phase: 'fehler' });
  });

  it('only the host can start without waiting', async () => {
    const r = rig(['a', 'b', 'c']);
    r.autoReady = false;
    await r.start();
    r.g.b.startNow();
    r.room.pump();
    expect(r.g.a.state!.step).toBe('intro');
    r.g.a.startNow();
    r.room.pump();
    for (const id of ['a', 'b', 'c']) expect(r.g[id].state!.step).toBe('ask');
  });

  it('somebody who left the room does not block, and a player the host drops is gone from the list', async () => {
    const r = rig(['a', 'b', 'c']);
    r.autoReady = false;
    await r.start();
    r.g.a.ready();
    r.g.b.ready();
    r.room.pump();
    r.step(ERBE.introMinMs + 500);
    expect(r.g.a.state!.step).toBe('intro');
    // c closes the tab: the room no longer has them, so the others are not kept waiting.
    r.live.delete('c');
    r.room.roster.pop();
    r.step(250);
    r.room.pump();
    expect(r.g.a.state!.step).toBe('ask');
    expect(r.g.b.state!.step).toBe('ask');
  });

  it('a new host takes the ready list over and waits for the rest', async () => {
    const r = rig(['a', 'b', 'c']);
    r.autoReady = false;
    await r.start();
    r.g.b.ready();
    r.g.c.ready();
    r.room.pump();
    expect(r.g.b.state!.ready).toEqual(['b', 'c']);
    // The host leaves; b is the new host.
    r.live.delete('a');
    r.room.roster.shift();
    r.host.id = 'b';
    r.step(250);
    await flush();
    r.step(250);
    r.room.pump();
    expect(r.g.b.state).toMatchObject({ step: 'intro', ready: ['b', 'c'] });
    r.step(ERBE.takeoverMs + 1000);
    r.room.pump();
    // a is still in the game (not removed) but not in the room: nobody waits for them.
    expect(r.g.c.state!.step).toBe('ask');
  });
});

describe('Das Erbe bots: "Bereit"', () => {
  it('a bot presses it on its own after a human-like pause, not at once; the stage then starts', async () => {
    const r = rig(['a', 'b', 'c']);
    r.autoReady = false;
    const bots = new ErbeBots(r.room, ['b', 'c'], { loadBank: r.loadBank, now: r.now, rand: mulberry32(9) });
    await r.start();
    await flush();
    r.g.a.ready();
    r.room.pump();
    bots.tick(r.now());
    r.room.pump();
    expect(r.g.a.state!.ready).toEqual(['a']);
    let readyAt: Record<string, number> = {};
    const t0 = r.now();
    for (let i = 0; i < 40 && r.g.a.state!.step === 'intro'; i++) {
      r.step(250);
      bots.tick(r.now());
      r.room.pump();
      for (const id of r.g.a.state!.ready) readyAt[id] ??= r.now() - t0;
    }
    expect(r.g.a.state!.step).toBe('ask');
    for (const id of ['b', 'c']) {
      expect(readyAt[id], id).toBeGreaterThanOrEqual(READY_MIN_MS - 250);
      expect(readyAt[id], id).toBeLessThanOrEqual(READY_MIN_MS + READY_SPREAD_MS + 500);
    }
  });

  it('bots ready up in every intro of a whole game (also two Kopf an Kopf intros in a row)', async () => {
    const r = rig(['a', 'b', 'c', 'd']);
    r.autoReady = false;
    const bots = new ErbeBots(r.room, ['b', 'c', 'd'], { loadBank: r.loadBank, now: r.now, rand: mulberry32(21) });
    r.autopilot('a');
    // The host's seat readies itself too (a human would press the button).
    const pilot = r.pilots.get('a')!;
    r.pilots.set('a', (now) => {
      const s = r.g.a.state;
      if (s && s.step === 'intro' && s.phase !== 'done' && !s.ready.includes('a')) r.g.a.ready();
      pilot(now);
    });
    await r.start();
    await flush();
    let intros = 0;
    let last = '';
    let i = 0;
    while (r.g.a.running && i++ < 40_000) {
      r.step(250);
      bots.tick(r.now());
      const s = r.g.a.state!;
      const key = s.step === 'intro' ? `${s.phase}|${s.sayN}` : '';
      if (key && key !== last) intros++;
      last = key || last;
    }
    expect(r.g.a.state!.phase).toBe('done');
    expect(intros).toBeGreaterThanOrEqual(6);
  });

  it('the brain says "ready" in an intro for a player of the stage, once, and only for them', () => {
    const brain = new Brain(bank, mulberry32(5));
    const base = { phase: 'fehler', step: 'intro', players: ['x', 'y'], out: [], ready: [], kopf: null } as never;
    expect(brain.move(base, 'x')).toEqual({ k: 'ready' });
    expect(brain.move(base, 'nobody')).toBeNull();
    expect(brain.move({ ...(base as object), ready: ['x'] } as never, 'x')).toBeNull();
    const kopf = { phase: 'kopf', step: 'intro', players: ['x', 'y', 'z'], out: [], ready: [], kopf: { first: 'x', second: 'y' } } as never;
    expect(brain.move(kopf, 'x')).toEqual({ k: 'ready' });
    expect(brain.move(kopf, 'z')).toBeNull();
  });
});
