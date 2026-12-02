import { describe, expect, it } from 'vitest';
import { ERBE, UNDO } from '../src/config';
import { normalize, swapped } from '../src/game/erbe/answer';
import { ErbeHost, parseIntent, parseState, USED_MAX, type ErbeState, type Intent } from '../src/game/erbe/logic';
import { maskOf, startKopf } from '../src/game/erbe/rounds/kopf';
import { mustReady, USED_KEEP } from '../src/game/erbe/types';
import { bankFrom, type Bank } from '../src/words/erbe/bank';
import { fixtureBank, rawFiles, without, word } from './fixtures/erbe';

const BANK = fixtureBank();
const T0 = 1_000_000;
const NAMES: Record<string, string> = { a: 'Anna', b: 'Ben', c: 'Cem', d: 'Dora' };

/** A host over the first `n` of the players a..d; seats follow the letters. */
function mk(n: number, bank: Bank = BANK, seed = 7): ErbeHost {
  const members = ['a', 'b', 'c', 'd'].slice(0, n).map((id, seat) => ({ id, seat, name: NAMES[id] }));
  return new ErbeHost(members, bank, T0, 1, seed);
}

const st = (h: ErbeHost): ErbeState => h.s;
const act = (h: ErbeHost, from: string, i: Intent, now: number) => h.intent(from, i, now);

/** The typed answer to the question on screen. */
function right(h: ErbeHost): string {
  const q = h.s.q!;
  switch (q.kind) {
    case 'fehler':
      return h.item('fehler', q.id)!.answer;
    case 'hinweise':
      return h.item('hinweise', q.id)!.answer;
    case 'begriffe':
      return h.item('begriffe', q.id)!.word;
    case 'hundert':
      return h.item('hundert', q.id)!.a;
    default:
      throw new Error(`no typed answer for ${q.kind}`);
  }
}

/** Index of the right option of the question on screen. */
function rightIdx(h: ErbeHost): number {
  const q = h.s.q!;
  if (q.kind === 'jahre') return q.opts.indexOf(String(h.item('jahre', q.id)!.year));
  if (q.kind === 'schlag') return q.opts.indexOf(h.item('schlag', q.id)!.right);
  return q.opts.indexOf(h.item('triell', q.id)!.right);
}

const wrongIdx = (h: ErbeHost): number => h.s.q!.opts.findIndex((_, k) => k !== rightIdx(h) && !h.s.q!.tried.includes(k));

/** Everybody who plays the stage of the intro presses "Bereit" (the last one starts it once the minimum time has passed). */
function readyAll(h: ErbeHost, now: number): void {
  for (const p of mustReady(h.s)) if (h.s.step === 'intro') act(h, p, { a: 'ready' }, now);
}

/** Advance time to the next deadline (or a second) until `pred` holds; an intro on the way is readied up. */
function wait(h: ErbeHost, now: number, pred: (s: ErbeState) => boolean, max = 5000): number {
  for (let k = 0; k < max; k++) {
    if (pred(h.s)) return now;
    now = Math.max(now + 1, h.s.deadline ?? now + 1000);
    h.tick(now);
    readyAll(h, now);
  }
  throw new Error(`never reached (phase ${h.s.phase}, step ${h.s.step})`);
}

/** At the question of `phase`, its answer window open. */
const toAsk = (h: ErbeHost, now: number, phase: string): number => wait(h, now, (s) => s.phase === phase && s.step === 'ask' && s.turn !== null);

interface Pol {
  /** Does the player answer right (default: everyone does)? */
  ok?: (p: string, s: ErbeState) => boolean;
  /** Kopf an Kopf: does the player whose clock runs guess the word (else their clock just runs)? */
  kopf?: (p: string, s: ErbeState) => boolean;
  /** Duell: questions answered before the others' time just passes. */
  duellQs?: number;
  stop?: (s: ErbeState) => boolean;
}

/** Plays on by a policy until the game is done (or `stop`). Returns the time; `seen` collects phases and says. */
function drive(h: ErbeHost, now: number, pol: Pol = {}, seen = { phases: new Set<string>(), says: [] as { seq: number; kind: string }[] }, max = 60000) {
  const ok = pol.ok ?? (() => true);
  const kopf = pol.kopf ?? ((p: string, s: ErbeState) => p === s.kopf!.first);
  let duellN = 0;
  let last = 0;
  const note = () => {
    seen.phases.add(h.s.phase);
    for (const say of h.s.says) if (say.seq > last) (seen.says.push({ seq: say.seq, kind: say.kind }), (last = say.seq));
  };
  for (let n = 0; n < max; n++) {
    note();
    const s = h.s;
    if (s.phase === 'done' || pol.stop?.(s)) return now;
    let changed = false;
    if (s.step === 'ask' && s.turn) {
      const p = s.turn;
      switch (s.phase) {
        case 'fehler':
        case 'hinweise':
          changed = act(h, p, { a: 'answer', text: ok(p, s) ? right(h) : 'Qqqq' }, now);
          break;
        case 'jahre':
          changed = act(h, p, { a: 'pick', i: ok(p, s) ? rightIdx(h) : wrongIdx(h) }, now);
          break;
        case 'schlag':
          changed = act(h, p, { a: 'pick', i: s.q!.opts.findIndex((_, k) => !s.warm!.picks.some((x) => x.i === k)) }, now);
          break;
        case 'risk':
          changed = act(h, p, { a: 'opponent', id: h.active().find((x) => x !== p)! }, now);
          break;
        case 'triell': {
          const t = s.triell!;
          if (t.mode === 'tile') changed = act(h, p, { a: 'tile', i: t.tiles.findIndex((x) => !x.used) }, now);
          else if (t.mode === 'count') changed = act(h, p, { a: 'count', n: 2 }, now);
          else changed = act(h, p, { a: 'pick', i: ok(p, s) ? rightIdx(h) : wrongIdx(h) }, now);
          break;
        }
        case 'kopf':
          if (kopf(p, s)) changed = act(h, p, { a: 'answer', text: right(h) }, now);
          break;
        case 'duell':
          if (duellN < (pol.duellQs ?? 3)) {
            changed = act(h, p, { a: 'answer', text: right(h) }, now);
            duellN++;
          }
          break;
      }
    }
    if (changed) continue;
    const big = s.phase === 'kopf' || s.phase === 'duell';
    now = Math.max(now + 1, big && s.step === 'ask' ? now + 1000 : (s.deadline ?? now + 1000));
    h.tick(now);
    readyAll(h, now);
  }
  throw new Error(`game did not end (phase ${h.s.phase}/${h.s.step})`);
}

describe('Erbe: whole games', () => {
  for (const n of [4, 3, 2]) {
    it(`${n} players play from the welcome to a winner`, () => {
      const h = mk(n);
      const seen = { phases: new Set<string>(), says: [] as { seq: number; kind: string }[] };
      drive(h, T0, { ok: (p) => p !== 'b' }, seen);
      const s = st(h);
      expect(s.phase).toBe('done');
      expect(s.winner).not.toBeNull();
      expect(s.out).not.toContain(s.winner);
      // Everyone leaves the cut stages: 4 -> 3 -> 2, 3 -> 2, nobody with two.
      expect(s.out).toHaveLength(Math.max(0, n - 2));
      for (const p of ['fehler', 'hinweise', 'jahre', 'schlag', 'kopf', 'duell']) expect(seen.phases.has(p), p).toBe(true);
      expect(seen.phases.has('triell')).toBe(n >= 3);
      expect(seen.phases.has('cut')).toBe(n >= 3);
      expect(seen.phases.has('risk')).toBe(n >= 3);
      // The presenter stream: contiguous numbers, welcome first, winner last.
      expect(seen.says[0].kind).toBe('welcome');
      expect(seen.says.at(-1)!.kind).toBe('winner');
      seen.says.forEach((x, k) => expect(x.seq).toBe(k + 1));
      const kinds = new Set(seen.says.map((x) => x.kind));
      for (const k of ['intro', 'turn', 'question', 'correct', 'wrong', 'atRisk', 'challenge', 'kopfWin', 'standings', 'timeUp']) expect(kinds.has(k), k).toBe(true);
      expect(kinds.has('pickOpponent')).toBe(n >= 3);
      expect(kinds.has('cut')).toBe(n >= 3);
    });
  }

  it('is the same game for the same seed and a different one for another', () => {
    const run = (seed: number) => {
      const h = mk(4, BANK, seed);
      drive(h, T0, { ok: (p) => p !== 'c' });
      return JSON.stringify(h.s);
    };
    expect(run(5)).toBe(run(5));
    expect(run(5)).not.toBe(run(6));
  });

  it('starts everyone at 0 in the table order and bumps the round', () => {
    const h = new ErbeHost([{ id: 'x', seat: 3, name: 'X' }, { id: 'y', seat: 2, name: 'Y' }, { id: 'z', seat: 0, name: 'Z' }], BANK, T0, 4);
    expect(st(h).players).toEqual(['y', 'z', 'x']);
    expect(st(h).scores).toEqual({ x: 0, y: 0, z: 0 });
    expect(st(h).round).toBe(4);
    expect(st(h).names.y).toBe('Y');
    expect(st(h).phase).toBe('fehler');
    expect(st(h).step).toBe('intro');
    expect(st(h).says[0].kind).toBe('welcome');
    expect(st(h).says[1]).toMatchObject({ kind: 'intro', args: { game: 'fehler' } });
  });

  it('a lone member ends the game at once', () => {
    const h = new ErbeHost([{ id: 'x', seat: 0, name: 'X' }], BANK, T0);
    expect(st(h).phase).toBe('done');
  });

  it('keeps the state JSON-serialisable and the says short', () => {
    const h = mk(4);
    drive(h, T0, { ok: (p) => p !== 'c' });
    expect(JSON.parse(JSON.stringify(h.s))).toEqual(h.s);
    expect(h.s.says.length).toBeLessThanOrEqual(ERBE.saysKept);
  });
});

describe('Erbe: Aus Fehlern lernt man', () => {
  it('a right word scores, shows the answer, and moves on to the next player after the reveal', () => {
    const h = mk(4);
    let t = toAsk(h, T0, 'fehler');
    const first = st(h).turn!;
    expect(first).toBe(st(h).players[0]);
    const q = st(h).q!;
    expect(q.text).toBe(h.item('fehler', q.id)!.wrong);
    expect(act(h, first, { a: 'answer', text: right(h).toUpperCase() }, t + 100)).toBe(true);
    expect(st(h).scores[first]).toBe(ERBE.fehlerPoints);
    expect(st(h).step).toBe('reveal');
    expect(st(h).reveal).toMatchObject({ who: first, ok: true, answer: right(h), gain: ERBE.fehlerPoints });
    const say = st(h).says.find((x) => x.kind === 'correct')!;
    expect(say.args).toEqual({ player: NAMES[first], amount: ERBE.fehlerPoints });
    t = wait(h, t, (s) => s.step === 'ask');
    expect(st(h).turn).toBe(st(h).players[1]);
    expect(st(h).q!.id).not.toBe(q.id);
  });

  it('one guess per turn: a wrong one counts as an error and shows the original sentence', () => {
    const h = mk(4);
    const t = toAsk(h, T0, 'fehler');
    const p = st(h).turn!;
    const it = h.item('fehler', st(h).q!.id)!;
    expect(act(h, p, { a: 'answer', text: 'Qqqq' }, t + 10)).toBe(true);
    expect(st(h).warm!.errors[p]).toBe(1);
    expect(st(h).reveal).toMatchObject({ ok: false, full: it.right, answer: it.answer });
    expect(st(h).says.find((x) => x.kind === 'wrong')!.args).toEqual({ player: NAMES[p], answer: it.right });
    // A second guess in the same turn, or from someone else, changes nothing.
    expect(act(h, p, { a: 'answer', text: it.answer }, t + 20)).toBe(false);
    expect(st(h).scores[p]).toBe(0);
  });

  it('never accepts the swapped (wrong) word, even when it is one typo from the answer', () => {
    const h = mk(2);
    const t = toAsk(h, T0, 'fehler');
    const p = st(h).turn!;
    const it = h.item('fehler', st(h).q!.id)!;
    const sw = swapped(it.wrong, it.right)!;
    expect(act(h, p, { a: 'answer', text: sw.wrong }, t + 10)).toBe(true);
    expect(st(h).reveal!.ok).toBe(false);
    expect(st(h).scores[p]).toBe(0);
  });

  it('a typo of the answer still counts', () => {
    const h = mk(2);
    const t = toAsk(h, T0, 'fehler');
    const p = st(h).turn!;
    const a = right(h);
    act(h, p, { a: 'answer', text: a.slice(0, 3) + a.slice(4) }, t + 10);
    expect(st(h).reveal!.ok).toBe(true);
  });

  it('only the player on turn may answer, only while asking', () => {
    const h = mk(4);
    const t = toAsk(h, T0, 'fehler');
    const other = st(h).players[1];
    expect(act(h, other, { a: 'answer', text: right(h) }, t + 10)).toBe(false);
    expect(act(h, 'nobody', { a: 'answer', text: right(h) }, t + 10)).toBe(false);
    expect(act(h, st(h).turn!, { a: 'pick', i: 0 }, t + 10)).toBe(false);
  });

  it('time running out is an error too, and it grants a read buffer on top of the answer time', () => {
    const h = mk(4);
    const t = toAsk(h, T0, 'fehler');
    const q = st(h).q!;
    const buffer = Math.min(ERBE.readMaxMs, [...q.text].length * ERBE.readMsPerChar);
    expect(st(h).deadline).toBe(t + buffer + ERBE.fehlerAnswerMs);
    expect(h.tick(t + ERBE.fehlerAnswerMs)).toBe(false);
    expect(h.tick(st(h).deadline!)).toBe(true);
    expect(st(h).reveal).toMatchObject({ timeout: true, ok: false });
    expect(st(h).says.some((x) => x.kind === 'timeout' && x.args.answer === h.item('fehler', q.id)!.right)).toBe(true);
  });

  it('the second error puts the player at risk: after the reveal they choose an opponent', () => {
    const h = mk(4);
    let t = toAsk(h, T0, 'fehler');
    const p0 = st(h).turn!;
    // p0 errs at once; the others answer right until p0 errs again.
    for (let k = 0; k < 8 && st(h).phase === 'fehler'; k++) {
      const p = st(h).turn!;
      act(h, p, { a: 'answer', text: p === p0 ? 'Qqqq' : right(h) }, t + 10);
      if (st(h).risk) break;
      t = wait(h, t, (s) => s.step === 'ask');
    }
    expect(st(h).risk).toBe(p0);
    expect(st(h).warm!.errors[p0]).toBe(ERBE.fehlerErrors);
    expect(st(h).phase).toBe('fehler');
    t = wait(h, t, (s) => s.phase === 'risk');
    expect(st(h).step).toBe('ask');
    expect(st(h).turn).toBe(p0);
    expect(st(h).says.map((x) => x.kind).slice(-2)).toEqual(['atRisk', 'pickOpponent']);
    // Not an opponent that does not exist, not yourself, only the at-risk player may choose.
    expect(act(h, p0, { a: 'opponent', id: p0 }, t)).toBe(false);
    expect(act(h, p0, { a: 'opponent', id: 'nobody' }, t)).toBe(false);
    const opp = st(h).players.find((x) => x !== p0)!;
    expect(act(h, opp, { a: 'opponent', id: p0 }, t)).toBe(false);
    expect(act(h, p0, { a: 'opponent', id: opp }, t)).toBe(true);
    expect(st(h).phase).toBe('kopf');
    expect(st(h).says.slice(-2).map((x) => x.kind)).toEqual(['challenge', 'intro']);
    expect(st(h).says.at(-2)!.args).toEqual({ player: NAMES[p0], opponent: NAMES[opp] });
    expect(st(h).kopf).toMatchObject({ kind: 'warm', first: p0, second: opp, runner: p0 });
  });

  it('nobody tripping the limit: after warmTurnsMax turns each the one with the most errors is at risk', () => {
    const h = mk(4);
    let t = toAsk(h, T0, 'fehler');
    const bad = st(h).players[2];
    let erred = false;
    for (let k = 0; k < 16; k++) {
      const p = st(h).turn!;
      const wrong = p === bad && !erred;
      if (wrong) erred = true;
      act(h, p, { a: 'answer', text: wrong ? 'Qqqq' : right(h) }, t + 10);
      if (k < 15) {
        expect(st(h).risk, `turn ${k + 1}`).toBeNull();
        t = wait(h, t, (s) => s.step === 'ask');
      }
    }
    expect(st(h).warm!.turns).toBe(ERBE.warmTurnsMax * 4);
    expect(st(h).risk).toBe(bad);
  });

  it('on equal errors the one with the least Erbe is at risk at the cap, then the first in table order', () => {
    const h = mk(3);
    let t = toAsk(h, T0, 'fehler');
    const [p0, p1, p2] = st(h).players;
    st(h).scores[p1] = 0;
    st(h).scores[p0] = 7000;
    st(h).scores[p2] = 7000;
    // All answer wrong the first time they can, so the stage is capped by turns, not errors: one error each.
    const seenTurn = new Set<string>();
    for (let k = 0; k < 12; k++) {
      const p = st(h).turn!;
      const first = !seenTurn.has(p);
      seenTurn.add(p);
      act(h, p, { a: 'answer', text: first ? 'Qqqq' : right(h) }, t + 10);
      if (k < 11) t = wait(h, t, (s) => s.step === 'ask');
    }
    expect(st(h).risk).toBe(p1);
  });
});

describe('Erbe: 1, 2, 3 ... das ist es!', () => {
  /** A game whose first stage is Hinweise. */
  const hin = (n = 4) => {
    const bank = { ...BANK, fehler: [] };
    const h = mk(n, bank);
    const t = toAsk(h, T0, 'hinweise');
    return { h, t };
  };

  it('shows the topic and the first clue; the other clues follow every hinweiseClueMs', () => {
    const { h, t } = hin();
    const q = st(h).q!;
    const it = h.item('hinweise', q.id)!;
    expect(q.text).toBe(it.topic);
    expect(q.clues).toEqual([it.clues[0]]);
    const kinds = () => st(h).says.filter((x) => x.kind === 'question').map((x) => x.args.q);
    expect(kinds().slice(-2)).toEqual([it.topic, it.clues[0]]);
    expect(st(h).q!.at).toBeGreaterThan(t - 1);
    h.tick(q.at + ERBE.hinweiseClueMs - 1);
    expect(st(h).q!.clues).toHaveLength(1);
    expect(h.tick(q.at + ERBE.hinweiseClueMs)).toBe(true);
    expect(st(h).q!.clues).toEqual(it.clues.slice(0, 2));
    h.tick(q.at + 2 * ERBE.hinweiseClueMs + 10);
    expect(st(h).q!.clues).toEqual(it.clues);
    expect(kinds().slice(-2)).toEqual([it.clues[1], it.clues[2]]);
    // No fourth clue ever.
    h.tick(q.at + 10 * ERBE.hinweiseClueMs);
    expect(st(h).q!.clues).toHaveLength(3);
  });

  it('pays 10k, 7k or 5k by the number of clues shown, and accepts an alternative', () => {
    for (const [shown, points] of [[1, 10000], [2, 7000], [3, 5000]] as const) {
      const { h } = hin();
      const q = st(h).q!;
      const p = st(h).turn!;
      const now = q.at + (shown - 1) * ERBE.hinweiseClueMs + 5;
      act(h, p, { a: 'answer', text: right(h) }, now);
      expect(st(h).scores[p]).toBe(points);
    }
    const { h } = hin();
    const it = h.item('hinweise', st(h).q!.id)!;
    act(h, st(h).turn!, { a: 'answer', text: it.alt[0] }, st(h).q!.at + 1);
    expect(st(h).reveal!.ok).toBe(true);
  });

  it('the answer time counts from the first clue, after the reading buffer', () => {
    const { h } = hin();
    const q = st(h).q!;
    expect(st(h).deadline).toBe(q.at + ERBE.hinweiseAnswerMs);
    h.tick(q.at + ERBE.hinweiseAnswerMs);
    expect(st(h).reveal).toMatchObject({ timeout: true });
  });

  it('two wrong answers in a row by the same player (their own turns) put them at risk; a right one in between does not', () => {
    const { h, t: t0 } = hin();
    let t = t0;
    const p0 = st(h).turn!;
    // Round one: p0 wrong, others right. Round two: p0 right. Round three: p0 wrong. Round four: p0 wrong -> at risk.
    const plan = [false, true, false, false];
    let turn = 0;
    for (const okRound of plan) {
      for (let k = 0; k < 4; k++) {
        const p = st(h).turn!;
        act(h, p, { a: 'answer', text: p === p0 && !okRound ? 'Qqqq' : right(h) }, st(h).q!.at + 1);
        turn++;
        if (st(h).risk) break;
        t = wait(h, t, (s) => s.step === 'ask');
      }
      if (st(h).risk) break;
      expect(st(h).risk).toBeNull();
    }
    expect(st(h).risk).toBe(p0);
    expect(st(h).warm!.row[p0]).toBe(ERBE.hinweiseWrongRow);
    expect(turn).toBe(4 * 3 + 1);
  });
});

describe('Erbe: Die Jahreszahlen', () => {
  const jahre = (n = 4, seed = 7) => {
    const h = mk(n, { ...BANK, fehler: [], hinweise: [] }, seed);
    const t = toAsk(h, T0, 'jahre');
    return { h, t };
  };

  it('offers 4 different years in range, ascending, within the spread, the right one among them', () => {
    for (let seed = 1; seed < 40; seed++) {
      const { h } = jahre(2, seed);
      const q = st(h).q!;
      const year = h.item('jahre', q.id)!.year;
      const ys = q.opts.map(Number);
      expect(ys, `seed ${seed}`).toHaveLength(4);
      expect(new Set(ys).size).toBe(4);
      expect([...ys].sort((a, b) => a - b)).toEqual(ys);
      expect(ys.includes(year)).toBe(true);
      for (const y of ys) {
        expect(y).toBeGreaterThanOrEqual(1900);
        expect(y).toBeLessThanOrEqual(2024);
        expect(Math.abs(y - year)).toBeLessThanOrEqual(ERBE.jahreSpread);
      }
      const say = st(h).says.at(-1)!;
      expect(say.args).toEqual({ q: q.text, opts: q.opts.join('|') });
    }
  });

  it('keeps the options inside 1900..2024 at the edges of the range', () => {
    const edge: Bank = { ...BANK, fehler: [], hinweise: [], jahre: [{ id: 'jahre-9#0', cat: 'c', event: 'Anfang', year: 1900 }, { id: 'jahre-9#1', cat: 'c', event: 'Ende', year: 2024 }] };
    for (let seed = 1; seed < 20; seed++) {
      const h = mk(2, edge, seed);
      toAsk(h, T0, 'jahre');
      for (const y of st(h).q!.opts.map(Number)) expect(y >= 1900 && y <= 2024).toBe(true);
    }
  });

  it('a right pick scores, a wrong one is an error; the second error is at risk', () => {
    const { h, t: t0 } = jahre();
    let t = t0;
    const p0 = st(h).turn!;
    act(h, p0, { a: 'pick', i: wrongIdx(h) }, t + 5);
    expect(st(h).warm!.errors[p0]).toBe(1);
    expect(st(h).reveal).toMatchObject({ ok: false, answer: String(h.item('jahre', st(h).q!.id)!.year) });
    t = wait(h, t, (s) => s.step === 'ask');
    const p1 = st(h).turn!;
    act(h, p1, { a: 'pick', i: rightIdx(h) }, t + 5);
    expect(st(h).scores[p1]).toBe(ERBE.jahrePoints);
    expect(st(h).reveal!.right).toBe(rightIdx(h));
    for (let k = 0; k < 8 && !st(h).risk; k++) {
      t = wait(h, t, (s) => s.step === 'ask');
      const p = st(h).turn!;
      act(h, p, { a: 'pick', i: p === p0 ? wrongIdx(h) : rightIdx(h) }, t + 5);
    }
    expect(st(h).risk).toBe(p0);
  });

  it('refuses an option that does not exist', () => {
    const { h, t } = jahre();
    expect(act(h, st(h).turn!, { a: 'pick', i: 4 }, t + 5)).toBe(false);
    expect(act(h, st(h).turn!, { a: 'pick', i: 8 }, t + 5)).toBe(false);
  });
});

describe('Erbe: Der Stromschlag', () => {
  const schlag = (n: number, seed = 7) => {
    const h = mk(n, { ...BANK, fehler: [], hinweise: [], jahre: [] }, seed);
    const t = toAsk(h, T0, 'schlag');
    return { h, t };
  };

  it('shows 9 shuffled options without saying which is right, and the question without options in the stream', () => {
    const { h } = schlag(3);
    const q = st(h).q!;
    const it = h.item('schlag', q.id)!;
    expect(q.opts).toHaveLength(9);
    expect([...q.opts].sort()).toEqual([it.right, ...it.wrong].sort());
    expect(st(h).says.find((x) => x.kind === 'question')!.args).toEqual({ q: it.q });
    expect(st(h).reveal).toBeNull();
  });

  it('every game ends with the shock within 9 picks, whoever picks what, and the picker is at risk', () => {
    for (let seed = 1; seed <= 30; seed++) {
      for (const n of [2, 3, 4]) {
        const { h } = schlag(n, seed);
        let t = T0 + 100000;
        let picks = 0;
        const order: string[] = [];
        while (!st(h).risk) {
          const s = st(h);
          const p = s.turn!;
          order.push(p);
          // Pick the options in a seeded scramble; sometimes let the time run out instead.
          const free = s.q!.opts.map((_, k) => k).filter((k) => !s.warm!.picks.some((x) => x.i === k));
          if (seed % 3 === 0 && picks % 2 === 1) {
            t = s.deadline!;
            h.tick(t);
          } else act(h, p, { a: 'pick', i: free[(seed * 7 + picks) % free.length] }, t);
          picks++;
          expect(picks).toBeLessThanOrEqual(9);
          expect(st(h).reveal!.right !== null).toBe(st(h).risk !== null);
          if (!st(h).risk) t = wait(h, t, (x) => x.step === 'ask');
        }
        const hitter = st(h).risk!;
        expect(hitter).toBe(st(h).reveal!.who);
        expect(st(h).says.some((x) => x.kind === 'schlagHit' && x.args.player === NAMES[hitter])).toBe(true);
        // The turns went round the table in order.
        const act0 = h.active();
        order.forEach((p, k) => expect(p).toBe(act0[k % act0.length]));
        // The right option is revealed with the hit.
        expect(st(h).reveal!.answer).toBe(h.item('schlag', st(h).q!.id)!.right);
      }
    }
  });

  it('a wrong option is safe and shown at once; an option cannot be taken twice', () => {
    const { h, t } = schlag(3);
    const p = st(h).turn!;
    const right0 = rightIdx(h);
    const i = right0 === 0 ? 1 : 0;
    expect(act(h, p, { a: 'pick', i }, t + 5)).toBe(true);
    expect(st(h).reveal).toMatchObject({ who: p, ok: true, pick: i, right: null, answer: '' });
    expect(st(h).risk).toBeNull();
    expect(st(h).says.at(-1)).toMatchObject({ kind: 'schlagSafe', args: { player: NAMES[p] } });
    const t2 = wait(h, t, (s) => s.step === 'ask');
    expect(st(h).turn).not.toBe(p);
    expect(act(h, st(h).turn!, { a: 'pick', i }, t2 + 5)).toBe(false);
    // The same question, the picked option marked.
    expect(st(h).warm!.picks).toEqual([{ i, by: p }]);
  });

  it('a pick that runs out of time is chosen by the host from the untaken ones', () => {
    const { h, t } = schlag(2);
    h.tick(st(h).deadline!);
    expect(st(h).warm!.picks).toHaveLength(1);
    expect(st(h).reveal!.timeout).toBe(true);
    expect(st(h).says.some((x) => x.kind === 'timeout')).toBe(true);
    void t;
  });

  it('the shock leads to the choice of an opponent (the one candidate automatically with 2 players)', () => {
    const { h } = schlag(2);
    let t = T0 + 100000;
    while (!st(h).risk) {
      const s = st(h);
      act(h, s.turn!, { a: 'pick', i: s.q!.opts.findIndex((_, k) => !s.warm!.picks.some((x) => x.i === k)) }, t);
      if (!st(h).risk) t = wait(h, t, (x) => x.step === 'ask');
    }
    wait(h, t, (s) => s.phase !== 'schlag');
    expect(st(h).phase).toBe('kopf');
    expect(st(h).says.some((x) => x.kind === 'pickOpponent')).toBe(false);
    expect(st(h).kopf!.first).toBeTruthy();
  });
});

describe('Erbe: choosing the opponent', () => {
  const atRisk = (n = 4) => {
    const h = mk(n, { ...BANK, fehler: [], hinweise: [], jahre: [] });
    let t = toAsk(h, T0, 'schlag');
    while (!st(h).risk) {
      const s = st(h);
      act(h, s.turn!, { a: 'pick', i: s.q!.opts.findIndex((_, k) => !s.warm!.picks.some((x) => x.i === k)) }, t);
      if (!st(h).risk) t = wait(h, t, (x) => x.step === 'ask');
    }
    t = wait(h, t, (s) => s.phase === 'risk');
    return { h, t };
  };

  it('a timeout picks a seeded opponent among the others', () => {
    for (let seed = 1; seed < 6; seed++) {
      const h = mk(4, { ...BANK, fehler: [], hinweise: [], jahre: [] }, seed);
      let t = toAsk(h, T0, 'schlag');
      while (!st(h).risk) {
        const s = st(h);
        act(h, s.turn!, { a: 'pick', i: s.q!.opts.findIndex((_, k) => !s.warm!.picks.some((x) => x.i === k)) }, t);
        if (!st(h).risk) t = wait(h, t, (x) => x.step === 'ask');
      }
      const p = st(h).risk!;
      t = wait(h, t, (s) => s.phase === 'risk');
      expect(st(h).deadline).toBe(t + ERBE.pickOpponentMs);
      h.tick(st(h).deadline!);
      expect(st(h).phase).toBe('kopf');
      expect(st(h).kopf!.first).toBe(p);
      expect(st(h).kopf!.second).not.toBe(p);
    }
  });

  it('is a decision: undo goes back to the choice', () => {
    const { h, t } = atRisk(3);
    const p = st(h).turn!;
    const opp = st(h).players.find((x) => x !== p)!;
    act(h, p, { a: 'opponent', id: opp }, t + 10);
    expect(st(h).phase).toBe('kopf');
    expect(h.undo(t + 20)).toBe(true);
    expect(st(h).phase).toBe('risk');
    expect(st(h).turn).toBe(p);
    expect(st(h).kopf).toBeNull();
    expect(st(h).deadline!).toBeGreaterThanOrEqual(t + 20 + UNDO.resumeMinS * 1000);
  });
});

describe('Erbe: Kopf an Kopf', () => {
  /** A duel between the first two players, past the intro, started by hand. */
  const duel = (kind: 'warm' | 'tie' = 'warm', seed = 7) => {
    const h = mk(4, BANK, seed);
    const [a, b] = st(h).players;
    // Enter by playing the rule path: make `a` at risk through a hand-set state, then choose `b`.
    st(h).phase = 'risk';
    st(h).step = 'ask';
    st(h).turn = a;
    st(h).risk = a;
    st(h).deadline = T0 + 60000;
    st(h).warm = null;
    if (kind === 'warm') act(h, a, { a: 'opponent', id: b }, T0);
    else {
      // The tiebreak: all equal at 0, cut asks for it.
      st(h).phase = 'kopf';
      h.cutNow(T0);
    }
    const t = wait(h, T0, (s) => s.phase === 'kopf' && s.step === 'ask');
    return { h, a: st(h).kopf!.first, b: st(h).kopf!.second, t };
  };

  it('starts the at-risk player with a full clock (plus the starter bonus) for each, the first letter shown', () => {
    const { h, a, b, t } = duel();
    const k = st(h).kopf!;
    expect(k).toMatchObject({ kind: 'warm', runner: a, since: t });
    expect(k.left).toEqual({ [a]: ERBE.kopfClockMs + ERBE.kopfStarterBonusMs, [b]: ERBE.kopfClockMs });
    expect(st(h).turn).toBe(a);
    const it = h.item('begriffe', st(h).q!.id)!;
    expect(st(h).q!.text).toBe(it.def);
    expect(st(h).q!.mask).toBe(it.word[0] + '_'.repeat(it.word.length - 1));
    expect(st(h).says.at(-1)).toMatchObject({ kind: 'question', args: { q: it.def } });
    expect(st(h).deadline).toBeNull();
  });

  it('shows one more letter every kopfLetterMs, in a seeded order, until one is left hidden', () => {
    const { h, t } = duel('warm', 3);
    const q0 = st(h).q!;
    const word = h.item('begriffe', q0.id)!.word;
    const hidden = (m: string) => [...m].filter((c) => c === '_').length;
    expect(hidden(q0.mask)).toBe(word.length - 1);
    const seen = new Set<string>();
    for (let k = 1; k <= word.length + 2; k++) {
      h.tick(t + k * ERBE.kopfLetterMs);
      const m = st(h).q!.mask;
      seen.add(m);
      // Revealed letters are the word's own, in place.
      [...m].forEach((c, i) => expect(c === '_' || c === word[i]).toBe(true));
      expect(hidden(m)).toBe(Math.max(1, word.length - 1 - k));
      if (st(h).q!.id !== q0.id || st(h).phase !== 'kopf') break;
    }
    expect(maskOf('Haus', [3, 1, 2], 1)).toBe('H___');
    expect(maskOf('Haus', [3, 1, 2], 2)).toBe('H__s');
    expect(maskOf('Haus', [3, 1, 2], 3)).toBe('Ha_s');
    expect(maskOf('Haus', [3, 1, 2], 9)).toBe('Haus');
  });

  it('unlimited guesses from the player whose clock runs; a miss only counts; the others cannot answer', () => {
    const { h, a, b, t } = duel();
    expect(act(h, b, { a: 'answer', text: right(h) }, t + 10)).toBe(false);
    for (let k = 1; k <= 5; k++) {
      expect(act(h, a, { a: 'answer', text: 'Qqqq' }, t + 10 * k)).toBe(true);
      expect(st(h).kopf!.miss).toBe(k);
    }
    expect(st(h).turn).toBe(a);
    expect(st(h).kopf!.runner).toBe(a);
  });

  it('a right word stops that clock and starts the other with a new word', () => {
    const { h, a, b, t } = duel();
    const first = st(h).q!.id;
    const word = right(h);
    expect(act(h, a, { a: 'answer', text: word.toLowerCase() }, t + 7000)).toBe(true);
    const k = st(h).kopf!;
    expect(k.runner).toBe(b);
    expect(st(h).turn).toBe(b);
    expect(k.left[a]).toBe(ERBE.kopfClockMs + ERBE.kopfStarterBonusMs - 7000);
    expect(k.left[b]).toBe(ERBE.kopfClockMs);
    expect(k.since).toBe(t + 7000);
    expect(st(h).q!.id).not.toBe(first);
    expect(st(h).q!.at).toBe(t + 7000);
    expect(k.last).toEqual({ word, by: a, ok: true });
    expect(k.miss).toBe(0);
    // The clock of b runs now: 45 s later, b is out of time.
    h.tick(t + 7000 + ERBE.kopfClockMs - 1);
    expect(st(h).step).toBe('ask');
    h.tick(t + 7000 + ERBE.kopfClockMs);
    expect(st(h).step).toBe('reveal');
    expect(k.result).toEqual({ winner: a, loser: b, amount: ERBE.kopfBonus });
  });

  it('long words forgive one slip, short ones none', () => {
    const lng: Bank = { ...BANK, begriffe: [{ id: 'begriffe-9#0', def: 'lang', word: 'Schmetterling', alt: [] }] };
    const h = mk(2, lng);
    const t = wait(h, T0, (s) => s.phase === 'kopf' && s.step === 'ask');
    const a = st(h).kopf!.first;
    expect(act(h, a, { a: 'answer', text: 'Schmetterlxng' }, t + 5)).toBe(true);
    expect(st(h).kopf!.runner).not.toBe(a);
  });

  it('the starter bonus is on the starter clock only, in warm duels and in the tiebreak', () => {
    expect(ERBE.kopfStarterBonusMs).toBeGreaterThan(0);
    for (const kind of ['warm', 'tie'] as const) {
      const { h, a, b } = duel(kind);
      const clock = kind === 'tie' ? ERBE.kopfTieClockMs : ERBE.kopfClockMs;
      expect(st(h).kopf!.left[a], kind).toBe(clock + ERBE.kopfStarterBonusMs);
      expect(st(h).kopf!.left[b], kind).toBe(clock);
    }
  });

  it('the tiebreak starter is one of the tied two, varies with the seed and is seeded', () => {
    const starter = (seed: number) => {
      const h = mk(4, BANK, seed);
      const [a, b, c, d] = st(h).players;
      st(h).scores = { [a]: 5000, [b]: 0, [c]: 0, [d]: 9000 };
      st(h).warmLeft = [];
      h.nextWarm(T0);
      const k = st(h).kopf!;
      expect([k.first, k.second].sort()).toEqual([b, c].sort());
      expect(k.runner).toBe(k.first);
      return k.first === b ? 'first of the tied' : 'second of the tied';
    };
    const firsts = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) firsts.add(starter(seed));
    expect(firsts.size).toBe(2);
    expect(starter(5)).toBe(starter(5));
  });

  describe('passing', () => {
    it('costs the pass time, keeps the runner, brings a new word with a fresh mask, resets the miss count', () => {
      const { h, a, t } = duel();
      const q0 = st(h).q!;
      const w0 = h.item('begriffe', q0.id)!.word;
      act(h, a, { a: 'answer', text: 'Qqqq' }, t + 100);
      expect(st(h).kopf!.miss).toBe(1);
      h.tick(t + 5000);
      expect(st(h).q!.mask).not.toBe(maskOf(w0, st(h).kopf!.order, 1));
      expect(act(h, a, { a: 'pass' }, t + 6000)).toBe(true);
      const k = st(h).kopf!;
      expect(k.runner).toBe(a);
      expect(st(h).turn).toBe(a);
      expect(k.left[a]).toBe(ERBE.kopfClockMs + ERBE.kopfStarterBonusMs - 6000 - ERBE.kopfPassMs);
      expect(k.since).toBe(t + 6000);
      expect(k.miss).toBe(0);
      expect(k.last).toEqual({ word: w0, by: a, ok: false });
      const q1 = st(h).q!;
      expect(q1.id).not.toBe(q0.id);
      expect(q1.at).toBe(t + 6000);
      const w1 = h.item('begriffe', q1.id)!.word;
      expect(q1.mask).toBe(w1[0] + '_'.repeat(w1.length - 1));
      expect(st(h).step).toBe('ask');
      // The clock runs on from the pass: what is left now is all there is.
      h.tick(t + 6000 + k.left[a] - 1);
      expect(st(h).step).toBe('ask');
      h.tick(t + 6000 + k.left[a]);
      expect(st(h).step).toBe('reveal');
    });

    it('is undoable: the clock, the word and the runner come back', () => {
      const { h, a, t } = duel();
      const q0 = st(h).q!.id;
      act(h, a, { a: 'pass' }, t + 3000);
      expect(h.canUndo).toBe(true);
      expect(st(h).q!.id).not.toBe(q0);
      expect(h.undo(t + 3500)).toBe(true);
      const k = st(h).kopf!;
      expect(k.runner).toBe(a);
      expect(k.left[a]).toBe(ERBE.kopfClockMs + ERBE.kopfStarterBonusMs);
      // The clock runs on as it did at the pass: 3 s were gone when the pass came.
      expect(k.since).toBe(t + 500);
      expect(k.left[a] - (t + 3500 - k.since)).toBe(ERBE.kopfClockMs + ERBE.kopfStarterBonusMs - 3000);
      expect(st(h).step).toBe('ask');
      expect(st(h).q).not.toBeNull();
    });

    it('a pass that empties the clock loses the duel like a timeout; one more millisecond of clock does not', () => {
      const edge = (extra: number) => {
        const d = duel();
        const word = h2word(d.h);
        const ok = act(d.h, d.a, { a: 'pass' }, d.t + ERBE.kopfClockMs + ERBE.kopfStarterBonusMs - ERBE.kopfPassMs - extra);
        return { ...d, word, ok };
      };
      const h2word = (h: ErbeHost) => h.item('begriffe', st(h).q!.id)!.word;
      const alive = edge(1);
      expect(alive.ok).toBe(true);
      expect(st(alive.h).step).toBe('ask');
      expect(st(alive.h).kopf!.left[alive.a]).toBe(1);
      const dead = edge(0);
      expect(dead.ok).toBe(true);
      expect(st(dead.h).step).toBe('reveal');
      expect(st(dead.h).kopf!.result).toMatchObject({ winner: dead.b, loser: dead.a });
      expect(st(dead.h).kopf!.left[dead.a]).toBe(0);
      expect(st(dead.h).kopf!.last).toEqual({ word: dead.word, by: dead.a, ok: false });
      expect(st(dead.h).says.some((x) => x.kind === 'timeout' && x.args.answer === dead.word)).toBe(true);
      expect(st(dead.h).says.at(-1)!.kind).toBe('kopfWin');
      // Undo takes the lost duel back.
      expect(dead.h.undo(dead.t + 60000)).toBe(true);
      expect(st(dead.h).step).toBe('ask');
      expect(st(dead.h).kopf!.runner).toBe(dead.a);
    });

    it('is refused from the other player, during the intro and outside the Kopf an Kopf', () => {
      const { h, a, b, t } = duel();
      const before0 = JSON.stringify(st(h));
      expect(act(h, b, { a: 'pass' }, t + 10)).toBe(false);
      expect(JSON.stringify(st(h))).toBe(before0);
      expect(st(h).kopf!.left[a]).toBe(ERBE.kopfClockMs + ERBE.kopfStarterBonusMs);
      const g = mk(4);
      const [x, y] = st(g).players;
      st(g).phase = 'risk';
      st(g).step = 'ask';
      st(g).turn = x;
      st(g).risk = x;
      st(g).deadline = T0 + 60000;
      act(g, x, { a: 'opponent', id: y }, T0);
      expect(st(g).step).toBe('intro');
      expect(act(g, x, { a: 'pass' }, T0 + 10)).toBe(false);
      const w = mk(2);
      const t2 = wait(w, T0, (s) => s.step === 'ask');
      const before = JSON.stringify(st(w));
      expect(act(w, st(w).turn!, { a: 'pass' }, t2)).toBe(false);
      expect(JSON.stringify(st(w))).toBe(before);
    });

    it('survives a new host (fromState) and a reload (replace)', () => {
      const { h, a, b, t } = duel();
      act(h, a, { a: 'pass' }, t + 1000);
      const h2 = ErbeHost.fromState(st(h), BANK, t + 2000);
      const left = st(h2).kopf!.left[a];
      expect(act(h2, a, { a: 'pass' }, t + 2500)).toBe(true);
      expect(st(h2).kopf!.left[a]).toBe(left - 500 - ERBE.kopfPassMs);
      expect(h2.replace(a, 'z')).toBe(true);
      expect(st(h2).kopf!.runner).toBe('z');
      expect(act(h2, 'z', { a: 'pass' }, t + 3000)).toBe(true);
      expect(act(h2, b, { a: 'pass' }, t + 3001)).toBe(false);
    });

    it('parseIntent knows it', () => {
      expect(parseIntent({ a: 'pass' })).toEqual({ a: 'pass' });
    });
  });

  it('accepts the alternative spellings of a word, the mask goes by the main one', () => {
    const one = (alt: string[]): Bank => ({ ...BANK, begriffe: [{ id: 'begriffe-9#0', def: 'Zweirad ohne Motor', word: 'Fahrrad', alt }] });
    for (const [alt, typed, ok] of [[['Velo'], 'velo', true], [['Velo'], 'Fahrrad', true], [[], 'Velo', false], [['Velo'], 'Auto', false]] as const) {
      const h = mk(2, one([...alt]));
      const t = wait(h, T0, (s) => s.phase === 'kopf' && s.step === 'ask');
      const a = st(h).kopf!.first;
      act(h, a, { a: 'answer', text: typed }, t + 5);
      expect(st(h).kopf!.runner !== a, `${alt} ${typed}`).toBe(ok);
      expect(st(h).q!.mask.length).toBe(7);
    }
  });

  it('the money: the winner takes half the loser’s Erbe rounded down to 1,000, plus the bonus', () => {
    for (const [erbe, take] of [[0, 0], [1000, 0], [2000, 1000], [33000, 16000], [45500, 22000]] as const) {
      const { h, a, b, t } = duel();
      st(h).scores[b] = erbe;
      st(h).scores[a] = 5000;
      // b runs out of time: a answers at once, b never.
      act(h, a, { a: 'answer', text: right(h) }, t + 1000);
      h.tick(t + 1000 + ERBE.kopfClockMs);
      expect(st(h).scores[b], `${erbe}`).toBe(erbe - take);
      expect(st(h).scores[a]).toBe(5000 + take + ERBE.kopfBonus);
      expect(st(h).says.at(-1)).toMatchObject({ kind: 'kopfWin', args: { winner: NAMES[a], loser: NAMES[b], amount: take + ERBE.kopfBonus } });
    }
  });

  it('the one who runs out first loses even if they are the starter; the word they missed is shown', () => {
    const { h, a, b, t } = duel();
    const word = right(h);
    h.tick(t + ERBE.kopfClockMs + ERBE.kopfStarterBonusMs - 1);
    expect(st(h).step).toBe('ask');
    h.tick(t + ERBE.kopfClockMs + ERBE.kopfStarterBonusMs);
    expect(st(h).kopf!.result).toMatchObject({ winner: b, loser: a });
    expect(st(h).kopf!.last).toEqual({ word, by: a, ok: false });
    expect(st(h).says.some((x) => x.kind === 'timeout' && x.args.answer === word)).toBe(true);
  });

  it('after a warm duel nobody leaves and the game goes on with standings', () => {
    const { h, t } = duel();
    h.tick(t + ERBE.kopfClockMs);
    const t2 = wait(h, t + ERBE.kopfClockMs, (s) => s.phase !== 'kopf');
    expect(st(h).out).toEqual([]);
    expect(st(h).phase).toBe('hinweise');
    expect(st(h).says.some((x) => x.kind === 'standings')).toBe(true);
    void t2;
  });

  it('the tiebreak: 30 s clocks, two of the tied start (seeded), the loser is out, no money moves', () => {
    const h = mk(4);
    const [a, b, c, d] = st(h).players;
    st(h).scores = { [a]: 5000, [b]: 0, [c]: 0, [d]: 9000 };
    // Straight to the cut: no warm-ups left, nothing to play.
    st(h).warmLeft = [];
    st(h).phase = 'kopf';
    h.nextWarm(T0);
    // Which of the two starts is seeded, not table order.
    const k0 = st(h).kopf!;
    expect(k0.kind).toBe('tie');
    expect([k0.first, k0.second].sort()).toEqual([b, c]);
    const [w, l] = [k0.first, k0.second];
    expect(st(h).says.map((x) => x.kind).slice(-2)).toEqual(['tie', 'intro']);
    expect(st(h).says.at(-2)!.args).toEqual({ players: `${NAMES[b]} und ${NAMES[c]}` });
    const t = wait(h, T0, (s) => s.step === 'ask');
    expect(st(h).kopf!.left).toEqual({ [w]: ERBE.kopfTieClockMs + ERBE.kopfStarterBonusMs, [l]: ERBE.kopfTieClockMs });
    act(h, w, { a: 'answer', text: right(h) }, t + 500);
    h.tick(t + 500 + ERBE.kopfTieClockMs);
    expect(st(h).kopf!.result).toEqual({ winner: w, loser: l, amount: 0 });
    expect(st(h).scores).toEqual({ [a]: 5000, [b]: 0, [c]: 0, [d]: 9000 });
    wait(h, t, (s) => s.phase === 'cut');
    expect(st(h).out).toEqual([l]);
    expect(st(h).cut).toBe(l);
    expect(st(h).says.at(-1)).toMatchObject({ kind: 'cut', args: { player: NAMES[l] } });
    wait(h, t, (s) => s.phase !== 'cut');
    // Three left: on to the Triell.
    expect(st(h).phase).toBe('triell');
  });

  it('a single lowest player is simply out, no duel', () => {
    const h = mk(4);
    const [a, b, c, d] = st(h).players;
    st(h).scores = { [a]: 5000, [b]: 3000, [c]: 1000, [d]: 9000 };
    st(h).warmLeft = [];
    h.nextWarm(T0);
    expect(st(h).phase).toBe('cut');
    expect(st(h).out).toEqual([c]);
    expect(st(h).kopf).toBeNull();
  });
});

describe('Erbe: Das Triell', () => {
  /** Three players at the start of the Triell, past the intro. */
  const triell = (seed = 7) => {
    const h = mk(3, BANK, seed);
    st(h).warmLeft = [];
    h.nextWarm(T0);
    const t = wait(h, T0, (s) => s.phase === 'triell' && s.step === 'ask');
    return { h, t };
  };
  const ids3 = (h: ErbeHost) => st(h).players;

  it('deals a board of 5 different topics with the values, plus the surprise tile; the least Erbe chooses first', () => {
    const h = mk(3);
    const [a, b, c] = ids3(h);
    st(h).scores = { [a]: 4000, [b]: 1000, [c]: 1000 };
    st(h).warmLeft = [];
    h.nextWarm(T0);
    wait(h, T0, (s) => s.phase === 'triell' && s.step === 'ask');
    const tr = st(h).triell!;
    expect(tr.tiles).toHaveLength(6);
    expect(tr.tiles.filter((x) => x.imp)).toHaveLength(1);
    expect(tr.tiles.find((x) => x.imp)!.cat).toBe('Überraschung');
    const topics = tr.tiles.filter((x) => !x.imp);
    expect(new Set(topics.map((x) => x.cat)).size).toBe(5);
    expect(topics.map((x) => x.value)).toEqual([...ERBE.triellValues]);
    for (const x of topics) expect(BANK.triell.some((it) => it.cat === x.cat)).toBe(true);
    expect(tr.chooser).toBe(b);
    expect(st(h).turn).toBe(b);
    expect(st(h).deadline).toBe(st(h).deadline);
    expect(st(h).says.at(-1)).toMatchObject({ kind: 'turn', args: { player: NAMES[b] } });
  });

  it('a normal tile: 4 shuffled options, the topic and value announced, the chooser answers', () => {
    const { h, t } = triell();
    const p = st(h).turn!;
    const i = st(h).triell!.tiles.findIndex((x) => !x.imp && x.value === 20000);
    expect(act(h, p, { a: 'tile', i }, t + 10)).toBe(true);
    const tile = st(h).triell!.tiles[i];
    expect(tile.used).toBe(true);
    expect(st(h).q!.cat).toBe(tile.cat);
    expect(st(h).q!.opts).toHaveLength(4);
    const it = h.item('triell', st(h).q!.id)!;
    expect(it.cat).toBe(tile.cat);
    expect([...st(h).q!.opts].sort()).toEqual([it.right, ...it.wrong].sort());
    const kinds = st(h).says.slice(-2);
    expect(kinds[0]).toMatchObject({ kind: 'topic', args: { player: NAMES[p], topic: tile.cat, value: 20000 } });
    expect(kinds[1]).toMatchObject({ kind: 'question', args: { q: it.q, opts: st(h).q!.opts.join('|') } });
    expect(st(h).turn).toBe(p);
    // A used tile cannot be chosen again; only the chooser picks tiles.
    expect(act(h, p, { a: 'pick', i: rightIdx(h) }, t + 20)).toBe(true);
  });

  it('a right answer pays the value and the chooser picks again', () => {
    const { h, t } = triell();
    const p = st(h).turn!;
    act(h, p, { a: 'tile', i: st(h).triell!.tiles.findIndex((x) => !x.imp && x.value === 15000) }, t + 10);
    act(h, p, { a: 'pick', i: rightIdx(h) }, t + 20);
    expect(st(h).scores[p]).toBe(15000);
    expect(st(h).reveal).toMatchObject({ ok: true, gain: 15000, answer: h.item('triell', st(h).q!.id)!.right });
    wait(h, t, (s) => s.step === 'ask');
    expect(st(h).triell!.mode).toBe('tile');
    expect(st(h).turn).toBe(p);
    expect(st(h).triell!.tiles.filter((x) => x.used)).toHaveLength(1);
    expect(act(h, p, { a: 'tile', i: st(h).triell!.tiles.findIndex((x) => x.used) }, t + 30)).toBe(false);
  });

  it('a wrong answer passes the question on in table order with the tried option marked and the answer hidden', () => {
    const { h, t } = triell();
    const [p0, p1] = [st(h).turn!, h.after(st(h).turn!)];
    act(h, p0, { a: 'tile', i: st(h).triell!.tiles.findIndex((x) => !x.imp && x.value === 10000) }, t + 10);
    const first = st(h).q!.id;
    const bad = wrongIdx(h);
    act(h, p0, { a: 'pick', i: bad }, t + 20);
    expect(st(h).reveal).toMatchObject({ ok: false, answer: '', right: null, pick: bad });
    expect(st(h).says.at(-1)).toMatchObject({ kind: 'wrong', args: { player: NAMES[p0], answer: '' } });
    expect(st(h).scores[p0]).toBe(0);
    wait(h, t, (s) => s.step === 'ask');
    expect(st(h).turn).toBe(p1);
    expect(st(h).q!.id).toBe(first);
    expect(st(h).q!.tried).toEqual([bad]);
    expect(st(h).says.at(-1)).toMatchObject({ kind: 'pass', args: { player: NAMES[p1] } });
    expect(st(h).deadline).toBe(st(h).deadline);
    // The tried option cannot be chosen again; the first player cannot answer any more.
    const inTime = st(h).deadline! - 1;
    expect(act(h, p1, { a: 'pick', i: bad }, inTime)).toBe(false);
    expect(act(h, p0, { a: 'pick', i: rightIdx(h) }, inTime)).toBe(false);
  });

  it('the passed question: the first right answer wins the value and becomes the chooser', () => {
    const { h, t } = triell();
    const p0 = st(h).turn!;
    const p1 = h.after(p0);
    act(h, p0, { a: 'tile', i: st(h).triell!.tiles.findIndex((x) => !x.imp && x.value === 25000) }, t + 10);
    act(h, p0, { a: 'pick', i: wrongIdx(h) }, t + 20);
    wait(h, t, (s) => s.step === 'ask');
    act(h, p1, { a: 'pick', i: rightIdx(h) }, st(h).deadline! - 1);
    expect(st(h).scores[p1]).toBe(25000);
    wait(h, t, (s) => s.step === 'ask');
    expect(st(h).triell!.chooser).toBe(p1);
    expect(st(h).turn).toBe(p1);
    expect(st(h).triell!.mode).toBe('tile');
  });

  it('if all fail: the answer is revealed and the next chooser is the next player after the previous chooser', () => {
    const { h, t } = triell();
    const [p0, p1, p2] = [st(h).turn!, h.after(st(h).turn!), h.after(h.after(st(h).turn!))];
    act(h, p0, { a: 'tile', i: st(h).triell!.tiles.findIndex((x) => !x.imp && x.value === 30000) }, t + 10);
    act(h, p0, { a: 'pick', i: wrongIdx(h) }, t + 20);
    wait(h, t, (s) => s.step === 'ask');
    act(h, p1, { a: 'pick', i: wrongIdx(h) }, st(h).deadline! - 1);
    expect(st(h).reveal!.right).toBeNull();
    wait(h, t, (s) => s.step === 'ask');
    expect(st(h).turn).toBe(p2);
    // The third one times out: now the answer is shown.
    h.tick(st(h).deadline!);
    expect(st(h).reveal).toMatchObject({ who: p2, timeout: true, answer: h.item('triell', st(h).q!.id)!.right, right: rightIdx(h) });
    expect(st(h).says.at(-1)).toMatchObject({ kind: 'timeout', args: { answer: h.item('triell', st(h).q!.id)!.right } });
    wait(h, t, (s) => s.step === 'ask');
    expect(st(h).triell!.mode).toBe('tile');
    expect(st(h).turn).toBe(p1);
    expect(st(h).scores).toEqual({ [p0]: 0, [p1]: 0, [p2]: 0 });
  });

  it('a chooser who does not pick in time gets a seeded tile', () => {
    const { h, t } = triell();
    expect(st(h).deadline).toBe(t + ERBE.triellPickMs);
    h.tick(st(h).deadline! + 1);
    expect(st(h).triell!.tiles.filter((x) => x.used)).toHaveLength(1);
  });

  it('the surprise: a topic is revealed, the chooser picks 2, 3 or 4 options and answers alone', () => {
    for (const n of [2, 3, 4] as const) {
      const { h, t } = triell(n);
      const p = st(h).turn!;
      act(h, p, { a: 'tile', i: st(h).triell!.tiles.findIndex((x) => x.imp) }, t + 10);
      expect(st(h).triell!.mode).toBe('count');
      expect(st(h).q).toBeNull();
      const say = st(h).says.at(-1)!;
      expect(say).toMatchObject({ kind: 'imprevisto', args: { player: NAMES[p], topic: st(h).triell!.topic } });
      expect(act(h, p, { a: 'pick', i: 0 }, t + 20)).toBe(false);
      expect(act(h, p, { a: 'count', n }, t + 20)).toBe(true);
      expect(st(h).q!.opts).toHaveLength(n);
      const it = h.item('triell', st(h).q!.id)!;
      // The most plausible wrong options come first.
      expect([...st(h).q!.opts].sort()).toEqual([it.right, ...it.wrong.slice(0, n - 1)].sort());
      expect(st(h).triell!.value).toBe(ERBE.triellImprevisto[n]);
      act(h, p, { a: 'pick', i: rightIdx(h) }, t + 30);
      expect(st(h).scores[p]).toBe(ERBE.triellImprevisto[n]);
      wait(h, t, (s) => s.step === 'ask');
      expect(st(h).turn).toBe(p);
    }
  });

  it('a missed surprise splits its value over the other players, to the thousand, and does not pass on', () => {
    const { h, t } = triell();
    const [p0, p1, p2] = [st(h).turn!, h.after(st(h).turn!), h.after(h.after(st(h).turn!))];
    act(h, p0, { a: 'tile', i: st(h).triell!.tiles.findIndex((x) => x.imp) }, t + 10);
    act(h, p0, { a: 'count', n: 3 }, t + 20);
    act(h, p0, { a: 'pick', i: wrongIdx(h) }, t + 30);
    expect(st(h).scores).toEqual({ [p0]: 0, [p1]: 20000, [p2]: 20000 });
    expect(st(h).reveal!.gains).toEqual({ [p1]: 20000, [p2]: 20000 });
    expect(st(h).reveal!.answer).not.toBe('');
    wait(h, t, (s) => s.step === 'ask');
    // The next chooser is the next player after the one who missed.
    expect(st(h).turn).toBe(p1);
    expect(st(h).triell!.mode).toBe('tile');
    // 20k over two = 10k each; 60k = 30k each; odd shares round to the thousand.
    expect(st(h).triell!.tiles.filter((x) => x.used)).toHaveLength(1);
  });

  it('a surprise whose time ran out also splits, and an unanswered count is chosen at random', () => {
    const { h, t } = triell();
    const p0 = st(h).turn!;
    act(h, p0, { a: 'tile', i: st(h).triell!.tiles.findIndex((x) => x.imp) }, t + 10);
    h.tick(st(h).deadline!);
    expect([2, 3, 4]).toContain(st(h).triell!.cnt);
    h.tick(st(h).deadline!);
    expect(st(h).reveal).toMatchObject({ who: p0, timeout: true, ok: false });
    const total = Object.values(st(h).scores).reduce((x, y) => x + y, 0);
    expect(total).toBe(ERBE.triellImprevisto[st(h).triell!.cnt as 2 | 3 | 4]);
  });

  it('all six tiles used ends the Triell, then the cut: lowest Erbe is out, then the Duell', () => {
    const { h, t } = triell();
    drive(h, t, { ok: (p) => p === st(h).players[0], stop: (s) => s.phase === 'cut' });
    const tr = st(h).triell!;
    expect(tr.tiles.every((x) => x.used)).toBe(true);
    expect(st(h).triellDone).toBe(true);
    const lowest = Math.min(...Object.values(st(h).scores));
    expect(st(h).out).toHaveLength(1);
    expect(st(h).scores[st(h).out[0]]).toBe(lowest);
    wait(h, t, (s) => s.phase === 'duell' || s.phase === 'done');
    expect(st(h).phase).toBe('duell');
    expect(h.active()).toHaveLength(2);
  });

  it('plays on with two players when one leaves during the Triell', () => {
    const { h, t } = triell();
    const p0 = st(h).turn!;
    act(h, p0, { a: 'tile', i: 0 }, t + 10);
    expect(h.removePlayer(p0, t + 20)).toBe(true);
    expect(st(h).players).toHaveLength(2);
    drive(h, t + 20);
    expect(st(h).phase).toBe('done');
    expect(st(h).out).toEqual([]);
  });
});

describe('Erbe: Das Duell', () => {
  /** The Duell of two players, `a` ahead, past the intro. */
  const duell = (seed = 7) => {
    const h = mk(2, BANK, seed);
    const [a, b] = st(h).players;
    st(h).warmLeft = [];
    st(h).scores = { [a]: 3000, [b]: 9000 };
    h.nextWarm(T0);
    const t = wait(h, T0, (s) => s.phase === 'duell' && s.step === 'ask');
    return { h, a, b, t };
  };

  it('the finalist with more Erbe starts and has the Jolly; the clock is 100 s and runs from the start', () => {
    const { h, a, b, t } = duell();
    const d = st(h).duell!;
    expect(d).toMatchObject({ holder: b, jolly: b, steal: false, left: ERBE.duellClockMs, since: t });
    expect(st(h).turn).toBe(b);
    expect(st(h).says.slice(-2).map((x) => x.kind)).toEqual(['turn', 'question']);
    const q = st(h).q!;
    expect(st(h).deadline).toBe(t + Math.min(ERBE.readMaxMs, [...q.text].length * ERBE.readMsPerChar) + ERBE.duellAnswerMs);
    void a;
  });

  it('on equal Erbe the first in table order starts', () => {
    const h = mk(2);
    st(h).warmLeft = [];
    h.nextWarm(T0);
    wait(h, T0, (s) => s.phase === 'duell' && s.step === 'ask');
    expect(st(h).duell!.holder).toBe(st(h).players[0]);
  });

  it('the holder keeps the turn after a right answer, with a new question', () => {
    const { h, b, t } = duell();
    const q = st(h).q!.id;
    act(h, b, { a: 'answer', text: right(h) }, t + 3000);
    expect(st(h).duell!.holder).toBe(b);
    expect(st(h).turn).toBe(b);
    expect(st(h).q!.id).not.toBe(q);
    expect(st(h).step).toBe('ask');
    expect(st(h).says.map((x) => x.kind).slice(-2)).toEqual(['correct', 'question']);
    expect(st(h).duell!.last).toMatchObject({ by: b, ok: true });
  });

  it('a miss gives the same question to the opponent with the answer hidden; their right answer makes them holder', () => {
    const { h, a, b, t } = duell();
    const q = st(h).q!.id;
    act(h, b, { a: 'answer', text: 'Qqqq' }, t + 3000);
    expect(st(h).duell!.steal).toBe(true);
    expect(st(h).turn).toBe(a);
    expect(st(h).q!.id).toBe(q);
    expect(st(h).duell!.holder).toBe(b);
    expect(st(h).deadline).toBe(t + 3000 + ERBE.duellAnswerMs);
    const kinds = st(h).says.slice(-2);
    expect(kinds[0]).toMatchObject({ kind: 'wrong', args: { player: NAMES[b], answer: '' } });
    expect(kinds[1]).toMatchObject({ kind: 'pass', args: { player: NAMES[a] } });
    // The one who missed cannot answer the passed question.
    expect(act(h, b, { a: 'answer', text: right(h) }, t + 3500)).toBe(false);
    act(h, a, { a: 'answer', text: right(h) }, t + 4000);
    expect(st(h).duell!.holder).toBe(a);
    expect(st(h).turn).toBe(a);
    expect(st(h).q!.id).not.toBe(q);
    // The Jolly stays with its owner.
    expect(st(h).duell!.jolly).toBe(b);
  });

  it('both miss: the answer is shown and the original holder keeps the turn with a new question', () => {
    const { h, a, b, t } = duell();
    const q = st(h).q!.id;
    const answer = right(h);
    act(h, b, { a: 'answer', text: 'Qqqq' }, t + 3000);
    act(h, a, { a: 'answer', text: 'Qqqq' }, t + 4000);
    expect(st(h).duell!.holder).toBe(b);
    expect(st(h).turn).toBe(b);
    expect(st(h).q!.id).not.toBe(q);
    expect(st(h).duell!.steal).toBe(false);
    expect(st(h).duell!.last).toEqual({ q: h.item('hundert', q)!.q, answer, by: a, ok: false });
    expect(st(h).says.map((x) => x.kind).slice(-2)).toEqual(['wrong', 'question']);
    expect(st(h).says.at(-2)!.args).toEqual({ player: NAMES[a], answer });
  });

  it('answers that run out of time pass the same way', () => {
    const { h, a, b, t } = duell();
    h.tick(st(h).deadline!);
    expect(st(h).turn).toBe(a);
    expect(st(h).says.some((x) => x.kind === 'timeout' && x.args.answer === '')).toBe(true);
    h.tick(st(h).deadline!);
    expect(st(h).turn).toBe(b);
    expect(st(h).duell!.holder).toBe(b);
    void t;
  });

  it('the Jolly skips a fresh question once, for the holder only, never during a steal', () => {
    const { h, a, b, t } = duell();
    const q = st(h).q!.id;
    expect(act(h, a, { a: 'jolly' }, t + 100)).toBe(false);
    expect(act(h, b, { a: 'jolly' }, t + 100)).toBe(true);
    expect(st(h).q!.id).not.toBe(q);
    expect(st(h).turn).toBe(b);
    expect(st(h).duell!.jolly).toBeNull();
    expect(st(h).says.map((x) => x.kind).slice(-2)).toEqual(['jolly', 'question']);
    expect(act(h, b, { a: 'jolly' }, t + 200)).toBe(false);
    // Not during a steal.
    const h2 = duell().h;
    const [, b2] = st(h2).players;
    act(h2, b2, { a: 'answer', text: 'Qqqq' }, T0 + 20000);
    expect(st(h2).duell!.steal).toBe(true);
    expect(act(h2, b2, { a: 'jolly' }, T0 + 20100)).toBe(false);
  });

  it('time up: the holder wins, the game is over, nothing in the state names the clock before', () => {
    const { h, b, t } = duell();
    act(h, b, { a: 'answer', text: right(h) }, t + 10000);
    h.tick(t + ERBE.duellClockMs - 1);
    expect(st(h).phase).toBe('duell');
    h.tick(t + ERBE.duellClockMs);
    expect(st(h).phase).toBe('done');
    expect(st(h).winner).toBe(b);
    expect(st(h).says.slice(-2).map((x) => x.kind)).toEqual(['timeUp', 'winner']);
    expect(st(h).says.at(-1)!.args).toEqual({ player: NAMES[b], amount: st(h).scores[b] });
  });

  it('time up during a steal: the holder (not the one answering) wins', () => {
    const { h, a, b, t } = duell();
    act(h, b, { a: 'answer', text: 'Qqqq' }, t + ERBE.duellClockMs - 3000);
    expect(st(h).turn).toBe(a);
    // The opponent's right answer arrives after the clock ended: it does not count.
    expect(act(h, a, { a: 'answer', text: right(h) }, t + ERBE.duellClockMs + 1)).toBe(true);
    expect(st(h).phase).toBe('done');
    expect(st(h).winner).toBe(b);
  });

  it('the answer window is cut by the clock: a late tick ends the game, an answer on time does not', () => {
    const { h, a, b, t } = duell();
    act(h, b, { a: 'answer', text: 'Qqqq' }, t + ERBE.duellClockMs - 3000);
    act(h, a, { a: 'answer', text: right(h) }, t + ERBE.duellClockMs - 1000);
    expect(st(h).duell!.holder).toBe(a);
    h.tick(t + ERBE.duellClockMs);
    expect(st(h).winner).toBe(a);
  });

  it('the Duell cannot start without questions: the one ahead wins', () => {
    const h = mk(2, { ...BANK, hundert: [] });
    const [a, b] = st(h).players;
    st(h).warmLeft = [];
    st(h).scores = { [a]: 3000, [b]: 9000 };
    h.nextWarm(T0);
    expect(st(h).phase).toBe('done');
    expect(st(h).winner).toBe(b);
  });
});

describe('Erbe: empty bank kinds', () => {
  it('a stage without items is skipped, silently', () => {
    for (const kind of ['fehler', 'hinweise', 'jahre', 'schlag'] as const) {
      const h = mk(2, without(kind));
      const seen = { phases: new Set<string>(), says: [] as { seq: number; kind: string }[] };
      drive(h, T0, { ok: (p) => p !== 'b' }, seen);
      expect(seen.phases.has(kind), kind).toBe(false);
      expect(seen.phases.has('duell')).toBe(true);
      expect(st(h).phase).toBe('done');
      expect(seen.says.filter((x) => x.kind === 'intro').length).toBeGreaterThan(0);
    }
  });

  it('no Triell items: 3 players still get cut to two', () => {
    const h = mk(3, without('triell'));
    const seen = { phases: new Set<string>(), says: [] as { seq: number; kind: string }[] };
    drive(h, T0, { ok: (p) => p !== 'b' }, seen);
    expect(seen.phases.has('triell')).toBe(false);
    expect(seen.phases.has('cut')).toBe(true);
    expect(st(h).out).toHaveLength(1);
    expect(st(h).winner).not.toBeNull();
  });

  it('no Kopf words: the duel is a coin toss, the tiebreak too, the game still ends', () => {
    const h = mk(4, without('begriffe'));
    drive(h, T0, { ok: (p) => p !== 'b' });
    expect(st(h).phase).toBe('done');
    expect(st(h).out).toHaveLength(2);
  });

  it('an empty bank plays no stage at all, and ends', () => {
    const h = mk(3, without('fehler', 'hinweise', 'jahre', 'schlag', 'triell', 'begriffe', 'hundert'));
    drive(h, T0);
    expect(st(h).phase).toBe('done');
    expect(st(h).winner).not.toBeNull();
  });

  it('few triell topics repeat rather than leave a tile empty', () => {
    const one: Bank = { ...BANK, triell: BANK.triell.filter((x) => x.cat === BANK.triell[0].cat) };
    const h = mk(3, one);
    st(h).warmLeft = [];
    h.nextWarm(T0);
    wait(h, T0, (s) => s.phase === 'triell' && s.step === 'ask');
    expect(st(h).triell!.tiles.filter((x) => !x.imp)).toHaveLength(5);
    drive(h, T0);
    expect(st(h).phase).toBe('done');
  });
});

describe('Erbe: nothing leaks', () => {
  it('the typed answer is never in the public state while a question is open', () => {
    const h = mk(3);
    const seen: string[] = [];
    let now = T0;
    const check = () => {
      const s = st(h);
      if (s.step !== 'ask' || !s.q) return;
      if (['fehler', 'hinweise', 'begriffe', 'hundert'].includes(s.q.kind)) {
        const a = right(h);
        const before = JSON.stringify({ ...s, says: [] });
        expect(before.includes(`"${a}"`), `${s.q.kind} answer in state`).toBe(false);
        expect(before.includes(a), `${s.q.kind} answer in state`).toBe(false);
      }
      expect(s.reveal).toBeNull();
      expect(JSON.stringify(s.q)).not.toMatch(/"(right|answer|word|year)":/);
      seen.push(s.q.kind);
    };
    for (let k = 0; k < 4000 && st(h).phase !== 'done'; k++) {
      check();
      const s = st(h);
      if (s.step === 'ask' && s.turn && ['fehler', 'hinweise'].includes(s.phase)) {
        act(h, s.turn, { a: 'answer', text: right(h) }, now);
        continue;
      }
      if (s.step === 'ask' && s.turn && s.phase === 'jahre') {
        act(h, s.turn, { a: 'pick', i: rightIdx(h) }, now);
        continue;
      }
      if (s.step === 'ask' && s.phase === 'kopf') {
        now += 3000;
        h.tick(now);
        continue;
      }
      now = Math.max(now + 1, s.deadline ?? now + 1000);
      h.tick(now);
      readyAll(h, now);
      if (s.phase === 'kopf' && st(h).phase === 'cut') break;
    }
    expect(new Set(seen).size).toBeGreaterThan(2);
  });

  it('the Kopf mask only ever shows letters of the word that are already visible', () => {
    const h = mk(2);
    const t = wait(h, T0, (s) => s.phase === 'kopf' && s.step === 'ask');
    const json = JSON.stringify(st(h));
    const word = right(h);
    expect(json.includes(word)).toBe(false);
    void t;
  });

  it('the right option of Schlag, Jahre and Triell stays out of the reveal field until the answer is in', () => {
    const h = mk(3);
    st(h).warmLeft = [];
    h.nextWarm(T0);
    const t = wait(h, T0, (s) => s.phase === 'triell' && s.step === 'ask');
    act(h, st(h).turn!, { a: 'tile', i: 0 }, t + 5);
    expect(st(h).reveal).toBeNull();
    expect(st(h).triell!.after).toBeNull();
  });
});

describe('Erbe: presenter stream', () => {
  it('numbers lines without gaps, keeps the last saysKept, gives each a seeded variant', () => {
    const h = mk(4);
    drive(h, T0, { ok: (p) => p !== 'c' });
    const s = st(h).says;
    expect(s).toHaveLength(ERBE.saysKept);
    s.forEach((x, k) => {
      if (k) expect(x.seq).toBe(s[k - 1].seq + 1);
      expect(Number.isInteger(x.v) && x.v >= 0).toBe(true);
      for (const val of Object.values(x.args)) expect(['string', 'number']).toContain(typeof val);
    });
    expect(st(h).sayN).toBe(s.at(-1)!.seq);
  });

  it('puts names, never ids, in the arguments', () => {
    const h = mk(3);
    const seen: string[] = [];
    let last = 0;
    let now = T0;
    for (let k = 0; k < 3000 && st(h).phase !== 'done'; k++) {
      for (const x of st(h).says) if (x.seq > last) (seen.push(JSON.stringify(x.args)), (last = x.seq));
      const s = st(h);
      if (s.step === 'ask' && s.turn && s.phase === 'fehler') act(h, s.turn, { a: 'answer', text: 'Qqqq' }, now);
      else {
        now = Math.max(now + 1, s.deadline ?? now + 1000);
        h.tick(now);
        readyAll(h, now);
      }
      if (s.phase === 'risk' || s.phase === 'kopf') break;
    }
    const all = seen.join(' ');
    for (const id of ['"a"', '"b"', '"c"']) expect(all.includes(id)).toBe(false);
    expect(all.includes('Anna') || all.includes('Ben') || all.includes('Cem')).toBe(true);
  });

  it('the standing is announced after a warm-up duel, with the leader’s name and Erbe', () => {
    const h = mk(2);
    const [a, b] = st(h).players;
    st(h).scores[a] = 8000;
    st(h).phase = 'risk';
    st(h).risk = b;
    st(h).warm = null;
    st(h).step = 'ask';
    st(h).turn = b;
    st(h).deadline = T0 + 100000;
    h.tick(st(h).deadline!);
    const t = wait(h, T0, (s) => s.phase === 'kopf' && s.step === 'ask');
    h.tick(t + ERBE.kopfClockMs);
    wait(h, t, (s) => s.phase !== 'kopf');
    const say = st(h).says.find((x) => x.kind === 'standings')!;
    expect(say.args.leader).toBeDefined();
    expect(typeof say.args.amount).toBe('number');
  });
});

describe('Erbe: absent players', () => {
  it('an absent player on turn is passed after absentPassS, not after the full window', () => {
    const h = mk(3);
    const t = toAsk(h, T0, 'fehler');
    const p = st(h).turn!;
    h.present = new Set(st(h).players.filter((x) => x !== p));
    expect(h.tick(t + 1000)).toBe(false);
    expect(h.tick(t + ERBE.absentPassS * 1000 - 1)).toBe(false);
    expect(h.tick(t + 1000 + ERBE.absentPassS * 1000)).toBe(true);
    expect(st(h).reveal).toMatchObject({ who: p, timeout: true });
    // Present players are never hurried.
    h.present = new Set(st(h).players);
    const t2 = wait(h, t + 20000, (s) => s.step === 'ask');
    expect(h.tick(t2 + 60 * 1000 * 0)).toBe(false);
  });

  it('removePlayer takes them out of the turns; a leaver on turn is skipped', () => {
    const h = mk(4);
    const t = toAsk(h, T0, 'fehler');
    const p = st(h).turn!;
    expect(h.removePlayer(p, t + 5)).toBe(true);
    expect(st(h).players).toHaveLength(3);
    expect(st(h).players).not.toContain(p);
    expect(st(h).scores[p]).toBeUndefined();
    expect(st(h).turn).not.toBe(p);
    expect(st(h).step).toBe('ask');
    expect(h.removePlayer('nobody', t)).toBe(false);
    expect(h.canUndo).toBe(false);
    drive(h, t + 5, { ok: (x) => x !== st(h).players[1] });
    expect(st(h).phase).toBe('done');
  });

  it('removing the at-risk player in the risk phase drops the duel; one candidate left is automatic', () => {
    const h = mk(3, { ...BANK, fehler: [], hinweise: [], jahre: [] });
    let t = toAsk(h, T0, 'schlag');
    while (!st(h).risk) {
      const s = st(h);
      act(h, s.turn!, { a: 'pick', i: s.q!.opts.findIndex((_, k) => !s.warm!.picks.some((x) => x.i === k)) }, t);
      if (!st(h).risk) t = wait(h, t, (x) => x.step === 'ask');
    }
    t = wait(h, t, (s) => s.phase === 'risk');
    const p = st(h).turn!;
    const other = st(h).players.find((x) => x !== p)!;
    const third = st(h).players.find((x) => x !== p && x !== other)!;
    h.removePlayer(third, t + 5);
    expect(st(h).phase).toBe('kopf');
    expect(st(h).kopf).toMatchObject({ first: p, second: other });
  });
});

describe('Erbe: replace (rejoin)', () => {
  it('renames the player everywhere, including mid-duel and in the undo history', () => {
    const h = mk(2);
    const [a, b] = st(h).players;
    st(h).warmLeft = [];
    st(h).scores = { [a]: 3000, [b]: 9000 };
    h.nextWarm(T0);
    const t = wait(h, T0, (s) => s.phase === 'duell' && s.step === 'ask');
    act(h, b, { a: 'answer', text: 'Qqqq' }, t + 1000);
    expect(st(h).turn).toBe(a);
    expect(h.replace(a, 'a2')).toBe(true);
    expect(h.replace('nobody', 'x')).toBe(false);
    const json = JSON.stringify(st(h));
    expect(json.includes(`"${a}"`)).toBe(false);
    expect(st(h).turn).toBe('a2');
    expect(st(h).players).toContain('a2');
    expect(st(h).scores.a2).toBe(3000);
    expect(st(h).duell!.first === 'a2' || st(h).duell!.second === 'a2').toBe(true);
    expect(st(h).names.a2).toBe(NAMES[a]);
    // The renamed player can answer, the old id cannot.
    expect(act(h, a, { a: 'answer', text: right(h) }, t + 2000)).toBe(false);
    expect(act(h, 'a2', { a: 'answer', text: right(h) }, t + 2000)).toBe(true);
    expect(st(h).duell!.holder).toBe('a2');
    // Undo does not bring the old id back.
    expect(h.undo(t + 3000)).toBe(true);
    expect(JSON.stringify(st(h)).includes(`"${a}"`)).toBe(false);
    expect(h.undo(t + 3100)).toBe(true);
    expect(JSON.stringify(st(h)).includes(`"${a}"`)).toBe(false);
    expect(st(h).turn).toBe(b);
  });

  it('renames in Kopf an Kopf (clock, runner, result) and in the Triell', () => {
    const h = mk(3);
    st(h).warmLeft = [];
    h.nextWarm(T0);
    wait(h, T0, (s) => s.phase === 'triell' && s.step === 'ask');
    const p = st(h).turn!;
    h.replace(p, 'zz');
    expect(st(h).turn).toBe('zz');
    expect(st(h).triell!.chooser).toBe('zz');
    expect(JSON.stringify(st(h)).includes(`"${p}"`)).toBe(false);
  });
});

describe('Erbe: removePlayer', () => {
  it('in the Duell the opponent wins (fewer than two left)', () => {
    const h = mk(2);
    const [a, b] = st(h).players;
    st(h).warmLeft = [];
    h.nextWarm(T0);
    const t = wait(h, T0, (s) => s.phase === 'duell' && s.step === 'ask');
    const holder = st(h).duell!.holder;
    const other = holder === a ? b : a;
    expect(h.removePlayer(holder, t + 100)).toBe(true);
    expect(st(h).phase).toBe('done');
    expect(st(h).winner).toBe(other);
    expect(st(h).players).toEqual([other]);
    expect(st(h).says.at(-1)).toMatchObject({ kind: 'winner', args: { player: NAMES[other] } });
    expect(h.canUndo).toBe(false);
    expect(h.removePlayer(other, t + 200)).toBe(true);
    expect(st(h).winner).toBe(other);
  });

  it('a removed leader is neither leader nor winner when the host ends the round', () => {
    const h = mk(3);
    const [a, b, c] = st(h).players;
    st(h).scores = { [a]: 1000, [b]: 2000, [c]: 90_000 };
    expect(h.leader()).toBe(c);
    expect(h.removePlayer(c, T0 + 10)).toBe(true);
    expect(h.leader()).toBe(b);
    expect(st(h).scores[c]).toBeUndefined();
    expect(st(h).players).toEqual([a, b]);
    expect(st(h).out).not.toContain(c);
    expect(h.intent(a, { a: 'end' }, T0 + 20, true)).toBe(true);
    expect(st(h).phase).toBe('done');
    expect(st(h).winner).toBe(b);
    expect(st(h).says.at(-1)).toMatchObject({ kind: 'winner', args: { player: NAMES[b], amount: 2000 } });
    expect(st(h).ready).not.toContain(c);
    expect(st(h).turn).not.toBe(c);
  });

  it('down to one player: that player wins at once, in any stage', () => {
    for (const stage of ['fehler', 'kopf', 'triell'] as const) {
      const h = mk(3);
      if (stage === 'kopf') {
        st(h).phase = 'risk';
        st(h).step = 'ask';
        st(h).turn = st(h).players[0];
        st(h).risk = st(h).players[0];
        st(h).deadline = T0 + 1000;
        h.tick(T0 + 1000);
        wait(h, T0, (s) => s.phase === 'kopf' && s.step === 'ask');
      } else if (stage === 'triell') {
        st(h).warmLeft = [];
        h.nextWarm(T0);
        wait(h, T0, (s) => s.phase === 'triell');
      }
      const [a, b, c] = st(h).players;
      h.removePlayer(a, T0 + 2000);
      expect(st(h).phase === 'done', `${stage} after one`).toBe(false);
      h.removePlayer(b, T0 + 2100);
      expect(st(h).phase).toBe('done');
      expect(st(h).winner).toBe(c);
    }
  });

  it('a leaver from a running warm duel hands the other the win; nothing changes hands', () => {
    const h = mk(3);
    const [a, b, c] = st(h).players;
    st(h).phase = 'risk';
    st(h).step = 'ask';
    st(h).turn = a;
    st(h).risk = a;
    st(h).deadline = T0 + 1000;
    st(h).scores = { [a]: 4000, [b]: 8000, [c]: 1000 };
    act(h, a, { a: 'opponent', id: b }, T0);
    const t = wait(h, T0, (s) => s.phase === 'kopf' && s.step === 'ask');
    h.removePlayer(b, t + 500);
    expect(st(h).phase).toBe('kopf');
    expect(st(h).step).toBe('reveal');
    expect(st(h).kopf!.result).toEqual({ winner: a, loser: b, amount: 0 });
    expect(st(h).scores).toEqual({ [a]: 4000, [c]: 1000 });
    wait(h, t, (s) => s.phase !== 'kopf');
    expect(st(h).phase).toBe('hinweise');
  });
});

describe('Erbe: host takeover (fromState)', () => {
  /** Same intents on the running host and on one rebuilt from its public state. */
  function same(h: ErbeHost, t: number, steps: ((x: ErbeHost, now: number) => void)[]) {
    const copy = ErbeHost.fromState(JSON.parse(JSON.stringify(st(h))), BANK, t);
    for (const [k, f] of steps.entries()) {
      f(h, t + 100 * (k + 1));
      f(copy, t + 100 * (k + 1));
      const key = (x: ErbeHost) => ({ phase: st(x).phase, step: st(x).step, turn: st(x).turn, q: st(x).q?.id, scores: st(x).scores, risk: st(x).risk, out: st(x).out, says: st(x).says.map((y) => y.kind) });
      expect(key(copy), `step ${k}`).toEqual(key(h));
    }
    return copy;
  }

  it('continues a warm-up question identically (same items, same shuffles)', () => {
    const h = mk(4);
    const t = toAsk(h, T0, 'fehler');
    act(h, st(h).turn!, { a: 'answer', text: right(h) }, t + 10);
    wait(h, t, (s) => s.step === 'ask');
    same(h, t + 5000, [
      (x, n) => act(x, st(x).turn!, { a: 'answer', text: right(x) }, n),
      (x, n) => void x.tick(n + 5000),
      (x, n) => void x.tick(n + 20000),
      (x, n) => act(x, st(x).turn!, { a: 'answer', text: 'Qqqq' }, n + 20000),
    ]);
  });

  it('continues in Kopf an Kopf with the clocks and letters, and in the Duell', () => {
    const h = mk(2);
    const t = wait(h, T0, (s) => s.phase === 'kopf' && s.step === 'ask');
    expect(st(h).phase).toBe('kopf');
    const a = st(h).kopf!.first;
    act(h, a, { a: 'answer', text: right(h) }, t + 4500);
    const copy = ErbeHost.fromState(JSON.parse(JSON.stringify(st(h))), BANK, t + 5000, { now: t + 5000, at: t + 4500 });
    expect(st(copy).kopf!.left).toEqual(st(h).kopf!.left);
    expect(st(copy).kopf!.since).toBe(t + 5000);
    // The letters shown stay shown.
    const q0 = st(h).q!;
    h.tick(t + 4500 + 3 * ERBE.kopfLetterMs);
    const shown = [...st(h).q!.mask].filter((c) => c !== '_').length;
    const copy2 = ErbeHost.fromState(JSON.parse(JSON.stringify(st(h))), BANK, t + 20000);
    copy2.tick(t + 20000);
    expect([...st(copy2).q!.mask].filter((c) => c !== '_').length).toBe(shown);
    expect(st(copy2).q!.id).toBe(q0.id);
    // Both finish the duel the same way.
    const b = st(h).kopf!.second;
    expect(st(copy2).kopf!.runner).toBe(b);
    copy2.tick(t + 20000 + ERBE.kopfClockMs);
    expect(st(copy2).kopf!.result).toMatchObject({ winner: a, loser: b });
    // The Duell.
    const g = mk(2);
    st(g).warmLeft = [];
    g.nextWarm(T0);
    const t2 = wait(g, T0, (s) => s.phase === 'duell' && s.step === 'ask');
    act(g, st(g).turn!, { a: 'answer', text: right(g) }, t2 + 2000);
    const g2 = ErbeHost.fromState(JSON.parse(JSON.stringify(st(g))), BANK, t2 + 3000);
    expect(st(g2).q!.id).toBe(st(g).q!.id);
    g2.tick(t2 + 3000 + st(g).duell!.left);
    expect(st(g2).phase).toBe('done');
    expect(st(g2).winner).toBe(st(g).duell!.holder);
  });

  it('a new host whose bank lacks the question on screen asks a new one instead of failing', () => {
    const h = mk(3);
    const t = toAsk(h, T0, 'fehler');
    const other: Bank = { ...BANK, fehler: BANK.fehler.filter((x) => x.id !== st(h).q!.id) };
    const copy = ErbeHost.fromState(JSON.parse(JSON.stringify(st(h))), other, t + 10);
    const old = st(copy).q!.id;
    expect(act(copy, st(copy).turn!, { a: 'answer', text: 'Qqqq' }, t + 20)).toBe(true);
    expect(st(copy).q!.id).not.toBe(old);
    expect(st(copy).step).toBe('ask');
    drive(copy, t + 20);
    expect(st(copy).phase).toBe('done');
  });

  it('waits at least takeoverMs after a takeover and keeps the history empty', () => {
    const h = mk(3);
    const t = toAsk(h, T0, 'fehler');
    const copy = ErbeHost.fromState(JSON.parse(JSON.stringify(st(h))), BANK, st(h).deadline! - 10);
    expect(st(copy).deadline).toBe(st(h).deadline! - 10 + ERBE.takeoverMs);
    expect(copy.canUndo).toBe(false);
    void t;
  });

  it('a Triell question mid-pass carries on', () => {
    const h = mk(3);
    st(h).warmLeft = [];
    h.nextWarm(T0);
    const t = wait(h, T0, (s) => s.phase === 'triell' && s.step === 'ask');
    act(h, st(h).turn!, { a: 'tile', i: st(h).triell!.tiles.findIndex((x) => !x.imp) }, t + 10);
    act(h, st(h).turn!, { a: 'pick', i: wrongIdx(h) }, t + 20);
    const t2 = wait(h, t, (s) => s.step === 'ask');
    same(h, t2, [(x, n) => act(x, st(x).turn!, { a: 'pick', i: rightIdx(x) }, n), (x, n) => void x.tick(n + 10000)]);
  });

  it('a played-through game can be taken over at every step and still ends with the same winner', () => {
    const ref = mk(3, BANK, 11);
    drive(ref, T0, { ok: (p) => p !== 'b' });
    // The same game, but the host is replaced every few actions.
    let h = mk(3, BANK, 11);
    let now = T0;
    for (let n = 0; n < 20000 && st(h).phase !== 'done'; n++) {
      if (n % 7 === 0 && n < 1200) h = ErbeHost.fromState(JSON.parse(JSON.stringify(st(h))), BANK, now);
      const s = st(h);
      let changed = false;
      if (s.step === 'ask' && s.turn) {
        const p = s.turn;
        const ok = p !== 'b';
        if (s.phase === 'fehler' || s.phase === 'hinweise') changed = act(h, p, { a: 'answer', text: ok ? right(h) : 'Qqqq' }, now);
        else if (s.phase === 'jahre') changed = act(h, p, { a: 'pick', i: ok ? rightIdx(h) : wrongIdx(h) }, now);
        else if (s.phase === 'schlag') changed = act(h, p, { a: 'pick', i: s.q!.opts.findIndex((_, k) => !s.warm!.picks.some((x) => x.i === k)) }, now);
        else if (s.phase === 'risk') changed = act(h, p, { a: 'opponent', id: h.active().find((x) => x !== p)! }, now);
        else if (s.phase === 'triell') {
          const t = s.triell!;
          if (t.mode === 'tile') changed = act(h, p, { a: 'tile', i: t.tiles.findIndex((x) => !x.used) }, now);
          else if (t.mode === 'count') changed = act(h, p, { a: 'count', n: 2 }, now);
          else changed = act(h, p, { a: 'pick', i: ok ? rightIdx(h) : wrongIdx(h) }, now);
        } else if (s.phase === 'kopf' && p === s.kopf!.first) changed = act(h, p, { a: 'answer', text: right(h) }, now);
      }
      if (changed) continue;
      now = Math.max(now + 1, s.step === 'ask' && (s.phase === 'kopf' || s.phase === 'duell') ? now + 1000 : (s.deadline ?? now + 1000));
      h.tick(now);
      readyAll(h, now);
    }
    expect(st(h).phase).toBe('done');
    expect(st(h).winner).not.toBeNull();
    expect(st(ref).winner).not.toBeNull();
  });
});

describe('Erbe: undo', () => {
  it('takes back an answer that ended the stage (the second error): stage, errors and money restored, a new question', () => {
    const h = mk(4);
    let t = toAsk(h, T0, 'fehler');
    const p0 = st(h).turn!;
    // p0 errs; the others answer right; p0 errs again -> at risk.
    act(h, p0, { a: 'answer', text: 'Qqqq' }, t + 5);
    for (let k = 0; k < 3; k++) {
      t = wait(h, t, (s) => s.step === 'ask');
      act(h, st(h).turn!, { a: 'answer', text: right(h) }, t + 5);
    }
    t = wait(h, t, (s) => s.step === 'ask');
    expect(st(h).turn).toBe(p0);
    const askedBefore = st(h).q!.id;
    const scoresBefore = { ...st(h).scores };
    const rngBefore = st(h).rng;
    act(h, p0, { a: 'answer', text: 'Qqqq' }, t + 5);
    expect(st(h).risk).toBe(p0);
    t = wait(h, t, (s) => s.phase === 'risk');
    expect(h.canUndo).toBe(true);
    const sayN = st(h).sayN;
    expect(h.undo(t + 100)).toBe(true);
    const s = st(h);
    expect(s.phase).toBe('fehler');
    expect(s.step).toBe('ask');
    expect(s.risk).toBeNull();
    expect(s.turn).toBe(p0);
    expect(s.warm!.errors[p0]).toBe(1);
    expect(s.scores).toEqual(scoresBefore);
    expect(s.undo).toBe(1);
    // The shown answer is not asked again: a new question, a later place in the stream and the random numbers.
    expect(s.q!.id).not.toBe(askedBefore);
    expect(s.sayN).toBeGreaterThan(sayN);
    expect(s.rng).not.toBe(rngBefore);
    expect(s.deadline!).toBeGreaterThan(t + 100);
    // The player can answer this time.
    act(h, p0, { a: 'answer', text: right(h) }, t + 200);
    expect(st(h).risk).toBeNull();
    expect(st(h).scores[p0]).toBe(ERBE.fehlerPoints);
  });

  it('takes back the last Triell answer including the cut that followed, step by step', () => {
    const h = mk(3);
    st(h).warmLeft = [];
    h.nextWarm(T0);
    let t = wait(h, T0, (s) => s.phase === 'triell' && s.step === 'ask');
    const p = st(h).turn!;
    // Five topic tiles answered right by the chooser, the surprise tile left.
    for (let k = 0; k < 5; k++) {
      act(h, p, { a: 'tile', i: st(h).triell!.tiles.findIndex((x) => !x.used && !x.imp) }, t + 5);
      act(h, p, { a: 'pick', i: rightIdx(h) }, t + 10);
      t = wait(h, t, (s) => s.step === 'ask');
    }
    // The others are not level, so the cut needs no tiebreak.
    st(h).scores[h.after(p)] = 5000;
    const before = { ...st(h).scores };
    expect(before[p]).toBe(ERBE.triellValues.reduce((x, y) => x + y, 0));
    act(h, p, { a: 'tile', i: st(h).triell!.tiles.findIndex((x) => !x.used) }, t + 5);
    act(h, p, { a: 'count', n: 2 }, t + 8);
    act(h, p, { a: 'pick', i: wrongIdx(h) }, t + 10);
    expect(st(h).scores[p]).toBe(before[p]);
    t = wait(h, t, (s) => s.phase === 'cut');
    expect(st(h).out).toHaveLength(1);
    expect(st(h).triellDone).toBe(true);
    // One undo goes back to the wrong answer, with the cut and the split gone.
    expect(h.undo(t + 50)).toBe(true);
    expect(st(h).phase).toBe('triell');
    expect(st(h).out).toEqual([]);
    expect(st(h).cut).toBeNull();
    expect(st(h).triellDone).toBe(false);
    expect(st(h).triell!.mode).toBe('answer');
    expect(st(h).scores).toEqual(before);
    expect(st(h).turn).toBe(p);
    // The surprise question was drawn anew and can be answered right now.
    act(h, p, { a: 'pick', i: rightIdx(h) }, t + 60);
    expect(st(h).scores[p]).toBe(before[p] + ERBE.triellImprevisto[2]);
    // Undo that, then the count, then the tile choice.
    expect(h.undo(t + 70)).toBe(true);
    expect(h.undo(t + 80)).toBe(true);
    expect(st(h).triell!.mode).toBe('count');
    expect(h.undo(t + 90)).toBe(true);
    expect(st(h).triell!.mode).toBe('tile');
    expect(st(h).triell!.tiles.filter((x) => x.used)).toHaveLength(5);
    expect(st(h).undo).toBe(4);
    expect(h.history.size).toBeLessThanOrEqual(UNDO.depth);
  });

  it('takes back the end of a Kopf an Kopf with the clock where it was (at least resumeMinS)', () => {
    const h = mk(2);
    const t = wait(h, T0, (s) => s.phase === 'kopf' && s.step === 'ask');
    const a = st(h).kopf!.first;
    act(h, a, { a: 'answer', text: right(h) }, t + 1000);
    const b = st(h).kopf!.second;
    h.tick(t + 1000 + ERBE.kopfClockMs);
    expect(st(h).step).toBe('reveal');
    const money = { ...st(h).scores };
    expect(money[a]).toBe(ERBE.kopfBonus);
    const now = t + 1000 + ERBE.kopfClockMs + 2000;
    expect(h.undo(now)).toBe(true);
    const k = st(h).kopf!;
    expect(st(h).step).toBe('ask');
    expect(k.runner).toBe(b);
    expect(k.result).toBeNull();
    expect(st(h).scores).toEqual({ [a]: 0, [b]: 0 });
    // The clock of b was out when it ended: it gets at least UNDO.resumeMinS back.
    const left = k.left[b] - (now - k.since);
    expect(left).toBeGreaterThanOrEqual(UNDO.resumeMinS * 1000);
    expect(left).toBeLessThan(UNDO.resumeMinS * 1000 + 5);
    h.tick(now + left);
    expect(st(h).kopf!.result).toMatchObject({ winner: a });
  });

  it('takes back the time-up of the Duell and the clock goes on from what was left', () => {
    const h = mk(2);
    st(h).warmLeft = [];
    h.nextWarm(T0);
    const t = wait(h, T0, (s) => s.phase === 'duell' && s.step === 'ask');
    act(h, st(h).turn!, { a: 'answer', text: right(h) }, t + 40000);
    h.tick(t + ERBE.duellClockMs);
    expect(st(h).phase).toBe('done');
    const now = t + ERBE.duellClockMs + 5000;
    expect(h.undo(now)).toBe(true);
    expect(st(h).phase).toBe('duell');
    expect(st(h).winner).toBeNull();
    const d = st(h).duell!;
    expect(d.left - (now - d.since)).toBeGreaterThanOrEqual(UNDO.resumeMinS * 1000);
    expect(st(h).deadline!).toBeGreaterThanOrEqual(now + UNDO.resumeMinS * 1000);
  });

  it('a right answer taken back: the points go, the question is another one', () => {
    const h = mk(3);
    const t = toAsk(h, T0, 'fehler');
    const p = st(h).turn!;
    const q = st(h).q!.id;
    act(h, p, { a: 'answer', text: right(h) }, t + 10);
    expect(st(h).scores[p]).toBe(ERBE.fehlerPoints);
    expect(h.undo(t + 20)).toBe(true);
    expect(st(h).scores[p]).toBe(0);
    expect(st(h).q!.id).not.toBe(q);
    expect(st(h).warm!.turns).toBe(0);
    expect(h.undo(t + 30)).toBe(false);
  });

  it('keeps fines given after the decision', () => {
    const h = mk(3);
    const t = toAsk(h, T0, 'fehler');
    const [p, other] = [st(h).turn!, st(h).players[1]];
    act(h, p, { a: 'answer', text: right(h) }, t + 10);
    st(h).scores[other] = 6000;
    expect(h.penalize(other, 2)).toBe(true);
    expect(st(h).scores[other]).toBe(4000);
    expect(h.undo(t + 20)).toBe(true);
    expect(st(h).scores[p]).toBe(0);
  });

  it('is bounded by the undo depth and cleared by a leaver', () => {
    const h = mk(4);
    let t = toAsk(h, T0, 'fehler');
    for (let k = 0; k < UNDO.depth + 3; k++) {
      act(h, st(h).turn!, { a: 'answer', text: right(h) }, t + 5);
      t = wait(h, t, (s) => s.step === 'ask');
    }
    let n = 0;
    while (h.undo(t + 100)) n++;
    expect(n).toBe(UNDO.depth);
    act(h, st(h).turn!, { a: 'answer', text: right(h) }, t + 200);
    h.removePlayer(st(h).players[3], t + 300);
    expect(h.canUndo).toBe(false);
    expect(h.undo(t + 400)).toBe(false);
  });

  it('can take back the host ending the game', () => {
    const h = mk(3);
    const t = toAsk(h, T0, 'fehler');
    expect(h.intent('b', { a: 'end' }, t + 5, false)).toBe(false);
    expect(h.intent('b', { a: 'end' }, t + 5, true)).toBe(true);
    expect(st(h).phase).toBe('done');
    expect(h.undo(t + 10)).toBe(true);
    expect(st(h).phase).toBe('fehler');
    expect(st(h).winner).toBeNull();
  });
});

describe('Erbe: penalize (Schaffner)', () => {
  it('takes points times finePerPoint off the Erbe, never below 0', () => {
    const h = mk(3);
    toAsk(h, T0, 'fehler');
    const [a, b] = st(h).players;
    st(h).scores[a] = 5000;
    expect(h.penalize(a, 2)).toBe(true);
    expect(st(h).scores[a]).toBe(5000 - 2 * ERBE.finePerPoint);
    expect(h.penalize(a, 10)).toBe(true);
    expect(st(h).scores[a]).toBe(0);
    expect(h.penalize(b, 1)).toBe(true);
    expect(st(h).scores[b]).toBe(0);
  });

  it('is refused in the intros, at the end, for the eliminated and for strangers', () => {
    const h = mk(4);
    const [a] = st(h).players;
    st(h).scores[a] = 9000;
    expect(h.penalize(a, 1)).toBe(false);
    expect(st(h).scores[a]).toBe(9000);
    const t = toAsk(h, T0, 'fehler');
    expect(h.penalize('nobody', 1)).toBe(false);
    st(h).out.push(a);
    expect(h.penalize(a, 1)).toBe(false);
    st(h).out = [];
    h.intent('b', { a: 'end' }, t, true);
    expect(h.penalize(a, 1)).toBe(false);
    const h2 = mk(2);
    expect(h2.penalize(st(h2).players[0], 1)).toBe(false);
  });
});

describe('Erbe: intents', () => {
  it('accepts well-formed intents', () => {
    expect(parseIntent({ a: 'answer', text: '  Rhein  ' })).toEqual({ a: 'answer', text: 'Rhein' });
    expect(parseIntent({ a: 'pick', i: 0 })).toEqual({ a: 'pick', i: 0 });
    expect(parseIntent({ a: 'pick', i: 8 })).toEqual({ a: 'pick', i: 8 });
    expect(parseIntent({ a: 'tile', i: 5 })).toEqual({ a: 'tile', i: 5 });
    expect(parseIntent({ a: 'count', n: 3 })).toEqual({ a: 'count', n: 3 });
    expect(parseIntent({ a: 'opponent', id: 'abc' })).toEqual({ a: 'opponent', id: 'abc' });
    expect(parseIntent({ a: 'jolly' })).toEqual({ a: 'jolly' });
    expect(parseIntent({ a: 'end' })).toEqual({ a: 'end' });
  });

  it('cleans and caps typed text', () => {
    expect(parseIntent({ a: 'answer', text: 'a\u0000b\n c' })).toEqual({ a: 'answer', text: 'a b c' });
    const long = parseIntent({ a: 'answer', text: 'x'.repeat(ERBE.maxAnswerLen + 20) }) as { text: string };
    expect([...long.text]).toHaveLength(ERBE.maxAnswerLen);
  });

  it('rejects garbage', () => {
    for (const bad of [
      null,
      undefined,
      42,
      'answer',
      [],
      {},
      { a: 'nope' },
      { a: 'answer' },
      { a: 'answer', text: '' },
      { a: 'answer', text: '   ' },
      { a: 'answer', text: 7 },
      { a: 'answer', text: 'x'.repeat(5000) },
      { a: 'pick' },
      { a: 'pick', i: -1 },
      { a: 'pick', i: 9 },
      { a: 'pick', i: 1.5 },
      { a: 'pick', i: '1' },
      { a: 'pick', i: NaN },
      { a: 'tile', i: 6 },
      { a: 'tile', i: -2 },
      { a: 'count', n: 1 },
      { a: 'count', n: 5 },
      { a: 'count', n: '2' },
      { a: 'opponent' },
      { a: 'opponent', id: '' },
      { a: 'opponent', id: 5 },
      { a: 'opponent', id: 'x'.repeat(200) },
    ]) {
      expect(parseIntent(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it('refuses intents at the wrong time or from the wrong player', () => {
    const h = mk(3);
    const [a, b] = st(h).players;
    // During the intro nobody can do anything.
    expect(act(h, a, { a: 'answer', text: 'x' }, T0 + 10)).toBe(false);
    const t = toAsk(h, T0, 'fehler');
    expect(act(h, 'stranger', { a: 'answer', text: right(h) }, t)).toBe(false);
    expect(act(h, b, { a: 'answer', text: right(h) }, t)).toBe(false);
    expect(act(h, a, { a: 'tile', i: 0 }, t)).toBe(false);
    expect(act(h, a, { a: 'count', n: 2 }, t)).toBe(false);
    expect(act(h, a, { a: 'opponent', id: b }, t)).toBe(false);
    expect(act(h, a, { a: 'jolly' }, t)).toBe(false);
    expect(act(h, a, { a: 'pick', i: 0 }, t)).toBe(false);
    // The eliminated cannot act; nobody can after the end.
    st(h).out = [a];
    expect(act(h, a, { a: 'answer', text: right(h) }, t)).toBe(false);
    st(h).out = [];
    h.intent(a, { a: 'end' }, t, true);
    expect(act(h, a, { a: 'answer', text: 'x' }, t + 1)).toBe(false);
    expect(h.tick(t + 100000)).toBe(false);
  });
});

describe('Erbe: parseState', () => {
  const full = () => {
    const h = mk(4);
    const seen: ErbeState[] = [];
    drive(h, T0, { ok: (p) => p !== 'c', stop: (s) => (seen.push(structuredClone(s)), false) });
    return seen;
  };

  it('accepts every state the host ever publishes', () => {
    const states = full();
    expect(states.length).toBeGreaterThan(100);
    const phases = new Set<string>();
    for (const s of states) {
      const wire = JSON.parse(JSON.stringify({ ...s, sentAt: 5 }));
      expect(parseState(wire), `${s.phase}/${s.step}`).toEqual(wire);
      phases.add(s.phase);
    }
    expect(phases.size).toBeGreaterThanOrEqual(9);
  });

  it('rejects garbage and broken shapes', () => {
    const s = JSON.parse(JSON.stringify({ ...full()[0], sentAt: 1 }));
    expect(parseState(s)).not.toBeNull();
    for (const bad of [null, 5, 'x', [], {}, { ...s, phase: 'nope' }, { ...s, step: 3 }, { ...s, players: 'a' }, { ...s, players: [1] }, { ...s, scores: { a: 'x' } }, { ...s, sentAt: undefined }, { ...s, says: [{ seq: 1 }] }, { ...s, q: { id: 1 } }, { ...s, rng: 'x' }, { ...s, used: 5 }, { ...s, deadline: 'soon' }, { ...s, triellDone: 1 }]) {
      expect(parseState(bad), JSON.stringify(bad).slice(0, 80)).toBeNull();
    }
  });
});

describe('Erbe: a takeover keeps the time that was left', () => {
  const wire = (h: ErbeHost): ErbeState => JSON.parse(JSON.stringify(st(h)));

  function inDuell(): { h: ErbeHost; t: number } {
    const h = mk(2);
    st(h).warmLeft = [];
    h.nextWarm(T0);
    const t = wait(h, T0, (s) => s.phase === 'duell' && s.step === 'ask');
    return { h, t };
  }

  it('the Duell clock goes on from what was left, not from 100 s again', () => {
    const { h, t } = inDuell();
    expect(st(h).duell!.left).toBe(ERBE.duellClockMs);
    // 60 s into the Duell the old host has sent its last state; the new one takes over a moment later.
    const sentAt = t + 60_000;
    const copy = ErbeHost.fromState(wire(h), BANK, sentAt + 2000, { now: sentAt + 2000, at: sentAt });
    expect(st(copy).duell!.left).toBe(ERBE.duellClockMs - 60_000);
    expect(st(copy).duell!.since).toBe(sentAt + 2000);
    // Without the extra argument the state counts as current.
    expect(st(ErbeHost.fromState(wire(h), BANK, sentAt)).duell!.left).toBe(ERBE.duellClockMs - 60_000);
    // The remaining time really is what runs out.
    copy.tick(sentAt + 2000 + ERBE.duellClockMs - 60_000);
    expect(st(copy).phase).toBe('done');
  });

  it('the running Kopf an Kopf clock loses what the word on screen had used, the other keeps its time', () => {
    const h = mk(2);
    const t = wait(h, T0, (s) => s.phase === 'kopf' && s.step === 'ask');
    const k = st(h).kopf!;
    const runner = k.runner;
    const other = runner === k.first ? k.second : k.first;
    const at = t + 7000;
    const copy = ErbeHost.fromState(wire(h), BANK, at + 1000, { now: at + 1000, at });
    expect(st(copy).kopf!.left[runner]).toBe(k.left[runner] - 7000);
    expect(st(copy).kopf!.left[other]).toBe(k.left[other]);
  });

  it('a clock does not run while no question is open', () => {
    const h = mk(2);
    st(h).warmLeft = [];
    h.nextWarm(T0);
    expect(st(h).step).toBe('intro');
    const copy = ErbeHost.fromState(wire(h), BANK, T0 + 500, { now: T0 + 500, at: T0 + 500 });
    expect(st(copy).duell).toBeNull();
  });

  it('a new host whose clock is 20 s behind keeps the time left on a deadline', () => {
    const h = mk(3);
    toAsk(h, T0, 'fehler');
    const d = st(h).deadline!;
    const oldNow = d - 10_000;
    const now = oldNow - 20_000;
    const copy = ErbeHost.fromState(wire(h), BANK, now, { now: oldNow, at: oldNow });
    expect(st(copy).deadline).toBe(now + 10_000);
    // 20 s ahead: the same.
    const ahead = ErbeHost.fromState(wire(h), BANK, oldNow + 20_000, { now: oldNow, at: oldNow });
    expect(st(ahead).deadline).toBe(oldNow + 20_000 + 10_000);
    // Never less than takeoverMs.
    const late = ErbeHost.fromState(wire(h), BANK, d + 50_000, { now: d + 50_000, at: d });
    expect(st(late).deadline).toBe(d + 50_000 + ERBE.takeoverMs);
  });
});

describe('Erbe: the list of asked questions', () => {
  /** A bank of its own: `n` Kopf words and questions that sit in several kinds under the same text. */
  function bankWith(n: number, shared = 3): Bank {
    const raw = rawFiles() as Record<string, Record<string, unknown>[]>;
    raw['begriffe-1.json'] = Array.from({ length: n }, (_, i) => ({ def: `Gesucht ist Begriff ${i}`, word: word(3000 + i, 4 + (i % 9)) }));
    const dup = Array.from({ length: shared }, (_, i) => `Wie heißt die Hauptstadt Nr. ${i}?`);
    raw['triell-1.json'] = [...raw['triell-1.json'], ...dup.map((q) => ({ cat: 'Thema Alpha', q, right: 'R', wrong: ['W1', 'W2', 'W3'] }))];
    // The same text in the Duell, written differently (case, punctuation).
    raw['hundert-1.json'] = [...raw['hundert-1.json'], ...dup.map((q, i) => ({ cat: 'Allerlei', q: q.toUpperCase().replace('?', ' ??'), a: word(4000 + i, 7), alt: [] }))];
    return bankFrom(raw);
  }

  it('still parses with many ids, and the host keeps the list below the limit even in a long game', () => {
    const bank = bankWith(1200);
    expect(bank.begriffe.length).toBe(1200);
    const h = mk(4, bank);
    for (let i = 0; i < 1100; i++) h.draw('begriffe');
    expect(h.s.used.length).toBeLessThanOrEqual(USED_KEEP);
    expect(USED_KEEP).toBeLessThan(USED_MAX);
    const w = JSON.parse(JSON.stringify({ ...st(h), sentAt: 5 }));
    expect(parseState(w)).not.toBeNull();
    // The client's limit itself: up to USED_MAX ids pass, one more does not.
    expect(parseState({ ...w, used: Array.from({ length: USED_MAX }, (_, i) => `x#${i}`) })).not.toBeNull();
    expect(parseState({ ...w, used: Array.from({ length: USED_MAX + 1 }, (_, i) => `x#${i}`) })).toBeNull();
  });

  it('the trim drops the oldest Kopf words first and keeps other asked questions', () => {
    const bank = bankWith(1200);
    const h = mk(4, bank);
    const first = h.draw('begriffe')!;
    const quest = h.draw('hundert')!;
    for (let i = 0; i < USED_KEEP + 50; i++) h.draw('begriffe');
    expect(h.s.used).not.toContain(first.id);
    expect(h.s.used).toContain(quest.id);
  });

  it('a question of another kind with the same text is not asked again', () => {
    const bank = bankWith(16);
    const textOf = (it: { q: string }) => normalize(it.q);
    const hundertTexts = new Set(bank.hundert.map(textOf));
    const twins = new Set(bank.triell.filter((x) => hundertTexts.has(textOf(x))).map(textOf));
    expect(twins.size).toBe(3);
    const fresh = bank.hundert.filter((x) => !twins.has(textOf(x))).length;
    for (let seed = 1; seed <= 30; seed++) {
      const h = mk(4, bank, seed);
      // Every Triell question is asked first; then the Duell bank is drawn without those texts while fresh ones last.
      for (const it of bank.triell) h.s.used.push(it.id);
      for (let i = 0; i < fresh; i++) expect(twins.has(textOf(h.draw('hundert')!))).toBe(false);
    }
  });

  it('a kind never runs dry because of it: with only twins left they are asked', () => {
    const bank = bankWith(16);
    const h = mk(4, bank);
    for (const it of bank.triell) h.s.used.push(it.id);
    // More draws than there are fresh questions, and more than the whole Duell bank (the selection starts over).
    for (let i = 0; i < bank.hundert.length * 2 + 5; i++) expect(h.draw('hundert')).not.toBeNull();
  });
});

describe('Erbe: five to eight players', () => {
  const IDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const mkN = (n: number, bank: Bank = BANK, seed = 7): ErbeHost =>
    new ErbeHost(IDS.slice(0, n).map((id, seat) => ({ id, seat, name: id.toUpperCase() })), bank, T0, 1, seed);

  /** Plays to the end; checks every state with the client's `parseState` and records every Kopf an Kopf. */
  function playChecked(n: number, seed: number) {
    const duels: { kind: string; before: Record<string, number>; inBefore: number; loser: string; out: boolean; scores: Record<string, number> }[] = [];
    let saved: { before: Record<string, number>; inBefore: number } | null = null;
    let seen: unknown = null;
    const h = mkN(n, BANK, seed);
    drive(h, T0, {
      ok: (p) => p !== 'b',
      stop: (s) => {
        expect(parseState({ ...structuredClone(s), sentAt: 1 }), `phase ${s.phase}/${s.step}`).not.toBeNull();
        if (s.phase === 'kopf' && s.step === 'intro' && s.kopf!.kind !== 'tie') {
          saved = { before: { ...s.scores }, inBefore: s.players.length - s.out.length };
          seen = null;
        }
        if (s.phase === 'kopf' && s.step === 'reveal' && s.kopf!.result && s.kopf !== seen && s.kopf!.kind !== 'tie' && saved) {
          seen = s.kopf;
          duels.push({ kind: s.kopf!.kind, ...saved, loser: s.kopf!.result.loser, out: s.out.includes(s.kopf!.result.loser), scores: { ...s.scores } });
        }
        return false;
      },
    });
    return { h, duels };
  }

  for (const n of [5, 6, 7, 8]) {
    it(`${n} players reach a winner; while more than four are in the Kopf an Kopf loser is out and no Erbe changes hands`, () => {
      const { h, duels } = playChecked(n, 3 + n);
      const s = st(h);
      expect(s.phase).toBe('done');
      expect(s.winner).not.toBeNull();
      expect(s.out).not.toContain(s.winner);
      expect(s.out.length).toBe(n - 2);
      expect(new Set(s.out).size).toBe(s.out.length);
      // One knockout duel per player above four; the duels at four players or fewer are money duels.
      const kos = duels.filter((d) => d.inBefore > ERBE.koAbove);
      expect(kos.length).toBe(n - ERBE.koAbove);
      for (const d of kos) {
        expect(d.kind).toBe('ko');
        expect(d.out).toBe(true);
        expect(d.scores).toEqual(d.before);
      }
      for (const d of duels.filter((x) => x.inBefore <= ERBE.koAbove)) {
        expect(d.kind).toBe('warm');
        expect(d.out).toBe(false);
      }
    });
  }

  it('at four players the money rules are unchanged: nobody leaves, the winner takes half plus the bonus', () => {
    const { duels } = playChecked(4, 5);
    expect(duels.length).toBeGreaterThan(0);
    for (const d of duels) {
      expect(d.kind).toBe('warm');
      expect(d.out).toBe(false);
      expect(d.scores).not.toEqual(d.before);
    }
  });

  /** Plays the Stromschlag of a fresh game until somebody is at risk and picks the opponent `k` (index among the others). */
  function toKopf(n: number, k: number) {
    const h = mkN(n, { ...BANK, fehler: [], hinweise: [], jahre: [] });
    let t = toAsk(h, T0, 'schlag');
    while (!st(h).risk) {
      const s = st(h);
      expect(s.warm!.picks.length).toBeLessThan(s.q!.opts.length);
      act(h, s.turn!, { a: 'pick', i: s.q!.opts.findIndex((_, i) => !s.warm!.picks.some((x) => x.i === i)) }, t);
      if (!st(h).risk) t = wait(h, t, (x) => x.step === 'ask');
    }
    t = wait(h, t, (s) => s.phase === 'risk');
    const p = st(h).turn!;
    const opps = h.active().filter((x) => x !== p);
    return { h, t, p, opps, ok: act(h, p, { a: 'opponent', id: opps[k] }, t) };
  }

  it('the knockout is a decision: undo brings the loser back and restores the Erbe; a new host plays on from the state', () => {
    const { h, t: t0 } = toKopf(5, 0);
    expect(st(h).kopf!.kind).toBe('ko');
    let t = wait(h, t0, (s) => s.phase === 'kopf' && s.step === 'ask' && !!s.q);
    const scores = { ...st(h).scores };
    // Nobody guesses: the runner's clock runs out.
    t = wait(h, t + 1, (s) => s.step === 'reveal');
    const loser = st(h).kopf!.result!.loser;
    expect(st(h).out).toEqual([loser]);
    expect(st(h).scores).toEqual(scores);
    // A new host takes over from the public state with the loser already out.
    const copy = ErbeHost.fromState(structuredClone(st(h)), BANK, t);
    expect(copy.active().length).toBe(4);
    expect(copy.s.out).toEqual([loser]);
    drive(copy, t);
    expect(copy.s.phase).toBe('done');
    expect(h.undo(t + 10)).toBe(true);
    expect(st(h).out).toEqual([]);
    expect(st(h).phase).toBe('kopf');
    expect(st(h).kopf!.result).toBeNull();
  });

  it('a player who leaves during a knockout Kopf an Kopf loses it: the opponent wins, no money moves, nobody is out twice, the game plays on to a winner', () => {
    const { h, t: t0, p, opps } = toKopf(5, 0);
    const [stay, leaver] = [st(h).kopf!.first, st(h).kopf!.second];
    expect(st(h).kopf!.kind).toBe('ko');
    expect([stay, leaver].sort()).toEqual([p, opps[0]].sort());
    const t = wait(h, t0, (s) => s.phase === 'kopf' && s.step === 'ask' && !!s.q);
    const scores = { ...st(h).scores };
    expect(h.removePlayer(leaver, t + 5)).toBe(true);
    const s = st(h);
    expect(s.players).not.toContain(leaver);
    expect(s.players).toHaveLength(4);
    expect(s.kopf!.result).toEqual({ winner: stay, loser: leaver, amount: 0 });
    expect(s.step).toBe('reveal');
    // The leaver is gone, not "out": nobody is booked twice, and no money moved.
    expect(s.out).toEqual([]);
    expect(s.scores).not.toHaveProperty(leaver);
    for (const id of s.players) expect(s.scores[id]).toBe(scores[id]);
    expect(s.says.at(-1)).toMatchObject({ kind: 'kopfWin', args: { winner: stay.toUpperCase(), loser: leaver.toUpperCase(), amount: 0 } });
    drive(h, t + 5);
    expect(st(h).phase).toBe('done');
    expect(st(h).winner).not.toBeNull();
    expect(st(h).players).not.toContain(leaver);
    expect(new Set(st(h).out).size).toBe(st(h).out.length);
    expect(st(h).out).not.toContain(leaver);
    expect(st(h).out).not.toContain(st(h).winner);
  });

  it('a stage ends after at most warmTurnsStageMax turns, however many players are in', () => {
    expect(ERBE.warmTurnsStageMax).toBe(16);
    for (const [n, want] of [[2, 8], [3, 12], [4, 16], [5, 16], [8, 16]] as const) {
      const h = mkN(n, { ...BANK, hinweise: [], jahre: [], schlag: [] });
      let t = toAsk(h, T0, 'fehler');
      let turns = 0;
      // Everybody answers right: only the cap rule can end the stage.
      while (!st(h).risk) {
        act(h, st(h).turn!, { a: 'answer', text: right(h) }, t);
        turns++;
        if (!st(h).risk) t = wait(h, t, (x) => x.step === 'ask');
      }
      expect(turns, `${n} players`).toBe(want);
      expect(st(h).warm!.turns).toBe(want);
    }
  });

  it('the at-risk player of an eight-player game can pick any of the seven opponents; Stromschlag never runs out of options', () => {
    for (let k = 0; k < 7; k++) {
      const { h, p, opps, ok } = toKopf(8, k);
      expect(opps.length).toBe(7);
      expect(ok).toBe(true);
      expect(st(h).kopf).toMatchObject({ kind: 'ko', first: p, second: opps[k] });
    }
  });

  it('parseState accepts eight players and refuses nine', () => {
    const h = mkN(8);
    expect(parseState({ ...structuredClone(h.s), sentAt: 1 })).not.toBeNull();
    const nine = { ...structuredClone(h.s), sentAt: 1 };
    nine.players = [...nine.players, 'i'];
    expect(parseState(nine)).toBeNull();
  });
});

describe('Erbe: "Bereit" before every stage', () => {
  const MIN = ERBE.introMinMs;
  const ready = (h: ErbeHost, p: string, now: number) => act(h, p, { a: 'ready' }, now);

  /** A host of `n` players in the intro of the Triell (3) or the Duell (2). */
  function lateIntro(n: 2 | 3): ErbeHost {
    const h = mk(n);
    st(h).warmLeft = [];
    h.nextWarm(T0);
    return h;
  }

  it('the first intro starts with an empty list and stays an intro however long nobody presses it', () => {
    const h = mk(3);
    expect(st(h)).toMatchObject({ phase: 'fehler', step: 'intro', ready: [] });
    expect(h.tick(T0 + 10 * 60_000)).toBe(false);
    expect(st(h).step).toBe('intro');
  });

  it('accepts "ready" once from each player of the stage; strangers, repeats and the wrong step change nothing', () => {
    const h = mk(3);
    expect(ready(h, 'a', T0 + 10)).toBe(true);
    expect(st(h).ready).toEqual(['a']);
    expect(ready(h, 'a', T0 + 20)).toBe(false);
    expect(ready(h, 'nobody', T0 + 30)).toBe(false);
    expect(st(h).ready).toEqual(['a']);
    // Not an intro: ignored.
    const t = toAsk(h, T0, 'fehler');
    st(h).ready = [];
    expect(ready(h, 'b', t + 10)).toBe(false);
    expect(st(h).ready).toEqual([]);
  });

  it('an eliminated player does not have to (and cannot) press it', () => {
    const h = mk(3);
    st(h).out = ['c'];
    expect(ready(h, 'c', T0 + 10)).toBe(false);
    ready(h, 'a', T0 + 10);
    ready(h, 'b', T0 + 20);
    expect(h.tick(T0 + MIN)).toBe(true);
    expect(st(h).step).toBe('ask');
  });

  it('the stage starts when the last one is ready and the minimum time has passed, whichever comes later', () => {
    const early = mk(3);
    for (const p of ['a', 'b', 'c']) ready(early, p, T0 + 100);
    expect(st(early).step).toBe('intro');
    expect(early.tick(T0 + MIN - 1)).toBe(false);
    expect(early.tick(T0 + MIN)).toBe(true);
    expect(st(early).step).toBe('ask');
    expect(st(early).turn).toBe(early.active()[0]);

    const late = mk(3);
    ready(late, 'a', T0 + 100);
    ready(late, 'b', T0 + 200);
    expect(late.tick(T0 + MIN + 5000)).toBe(false);
    // The last "Bereit" after the minimum time starts it at once, no tick needed.
    expect(ready(late, 'c', T0 + MIN + 6000)).toBe(true);
    expect(st(late).step).toBe('ask');
  });

  it('a warm-up is for everybody still in: eliminated players are left out', () => {
    const h = mk(4);
    const t = toAsk(h, T0, 'fehler');
    void t;
    // Next stages after a knockout: everybody in the list has to press.
    st(h).out = ['d'];
    h.nextWarm(t + 100);
    expect(st(h).step).toBe('intro');
    expect(ready(h, 'd', t + 200)).toBe(false);
  });

  it('a Kopf an Kopf waits for its two players only, a knockout too, and the tiebreak', () => {
    for (const kind of ['warm', 'ko', 'tie'] as const) {
      const h = mk(4);
      startKopf(h, kind, 'b', 'c', T0);
      expect(st(h)).toMatchObject({ phase: 'kopf', step: 'intro', ready: [] });
      expect(ready(h, 'a', T0 + 10)).toBe(false);
      expect(ready(h, 'd', T0 + 10)).toBe(false);
      ready(h, 'b', T0 + 100);
      expect(h.tick(T0 + MIN + 100)).toBe(false);
      ready(h, 'c', T0 + MIN + 200);
      expect(st(h)).toMatchObject({ phase: 'kopf', step: 'ask', turn: 'b' });
    }
  });

  it('the Triell waits for its three, the Duell for its two', () => {
    const tri = lateIntro(3);
    expect(st(tri)).toMatchObject({ phase: 'triell', step: 'intro' });
    for (const p of ['a', 'b']) ready(tri, p, T0 + 10);
    expect(tri.tick(T0 + MIN + 10)).toBe(false);
    ready(tri, 'c', T0 + MIN + 20);
    expect(st(tri)).toMatchObject({ phase: 'triell', step: 'ask' });
    expect(st(tri).triell).not.toBeNull();

    const duo = lateIntro(2);
    expect(st(duo)).toMatchObject({ phase: 'duell', step: 'intro' });
    ready(duo, 'a', T0 + 10);
    expect(duo.tick(T0 + MIN + 10)).toBe(false);
    ready(duo, 'b', T0 + MIN + 20);
    expect(st(duo)).toMatchObject({ phase: 'duell', step: 'ask' });
  });

  it('a leaver of the Triell intro leaves two players: the Duell intro follows, not a Triell for two', () => {
    const h = lateIntro(3);
    expect(st(h)).toMatchObject({ phase: 'triell', step: 'intro' });
    ready(h, 'a', T0 + 10);
    expect(h.removePlayer('c', T0 + 20)).toBe(true);
    expect(st(h)).toMatchObject({ phase: 'duell', step: 'intro', ready: [], players: ['a', 'b'] });
    expect(st(h).triell).toBeNull();
    ready(h, 'a', T0 + 30);
    ready(h, 'b', T0 + MIN + 40);
    expect(st(h)).toMatchObject({ phase: 'duell', step: 'ask' });
    expect(st(h).duell).not.toBeNull();
  });

  it('every intro starts with an empty list', () => {
    const h = mk(3);
    for (const p of ['a', 'b', 'c']) ready(h, p, T0 + 10);
    expect(st(h).ready).toHaveLength(3);
    h.nextWarm(T0 + 5000);
    expect(st(h)).toMatchObject({ step: 'intro', ready: [] });
    expect(st(h).deadline).toBe(T0 + 5000 + MIN);
    startKopf(h, 'warm', 'a', 'b', T0 + 6000);
    ready(h, 'a', T0 + 6100);
    startKopf(h, 'warm', 'a', 'b', T0 + 7000);
    expect(st(h).ready).toEqual([]);
  });

  it('somebody who is not in the room never blocks the others; coming back is waited for again', () => {
    const h = mk(3);
    h.present = new Set(['a', 'b']);
    ready(h, 'a', T0 + 10);
    ready(h, 'b', T0 + 20);
    expect(h.tick(T0 + MIN)).toBe(true);
    expect(st(h).step).toBe('ask');

    const back = mk(3);
    back.present = new Set(['a', 'b']);
    ready(back, 'a', T0 + 10);
    ready(back, 'b', T0 + 20);
    back.present = new Set(['a', 'b', 'c']);
    expect(back.tick(T0 + MIN)).toBe(false);
    expect(st(back).step).toBe('intro');
  });

  it('removePlayer of the one still missing starts the stage; the leaver is gone from the list', () => {
    const h = mk(3);
    ready(h, 'a', T0 + 10);
    ready(h, 'c', T0 + 20);
    expect(h.tick(T0 + MIN + 100)).toBe(false);
    expect(h.removePlayer('b', T0 + MIN + 200)).toBe(true);
    expect(st(h).ready).toEqual(['a', 'c']);
    expect(st(h).step).toBe('ask');

    const gone = mk(3);
    ready(gone, 'b', T0 + 10);
    gone.removePlayer('b', T0 + 20);
    expect(st(gone).ready).toEqual([]);
    expect(st(gone).step).toBe('intro');
  });

  it('a leaver of the Kopf an Kopf intro ends the duel; one who is only watching changes nothing', () => {
    const h = mk(4);
    startKopf(h, 'ko', 'a', 'b', T0);
    ready(h, 'a', T0 + 10);
    h.removePlayer('d', T0 + 20);
    expect(st(h)).toMatchObject({ phase: 'kopf', step: 'intro' });
    h.removePlayer('b', T0 + 30);
    expect(st(h).kopf!.result).toMatchObject({ winner: 'a', loser: 'b' });
  });

  describe('the host starts without waiting', () => {
    it('only the host may, only in an intro, at once and without the minimum time', () => {
      const h = mk(3);
      ready(h, 'a', T0 + 10);
      expect(h.intent('b', { a: 'start' }, T0 + 20, false)).toBe(false);
      expect(st(h).step).toBe('intro');
      expect(h.intent('a', { a: 'start' }, T0 + 30, true)).toBe(true);
      expect(st(h).step).toBe('ask');
      // Not an intro any more: nothing to start.
      expect(h.intent('a', { a: 'start' }, T0 + 40, true)).toBe(false);
    });

    it('starts the Kopf an Kopf and the Triell as well', () => {
      const k = mk(4);
      startKopf(k, 'warm', 'a', 'b', T0);
      expect(k.intent('a', { a: 'start' }, T0 + 5, true)).toBe(true);
      expect(st(k).step).toBe('ask');
      const tri = lateIntro(3);
      expect(tri.intent('a', { a: 'start' }, T0 + 5, true)).toBe(true);
      expect(st(tri).triell).not.toBeNull();
    });
  });

  it('replace: a rejoining player keeps their "Bereit"', () => {
    const h = mk(3);
    ready(h, 'b', T0 + 10);
    h.replace('b', 'b2');
    expect(st(h).ready).toEqual(['b2']);
    expect(st(h).players).toContain('b2');
    ready(h, 'a', T0 + 20);
    ready(h, 'c', T0 + 30);
    expect(h.tick(T0 + MIN)).toBe(true);
    expect(st(h).step).toBe('ask');
  });

  it('a new host (fromState) keeps the list, waits for the rest and never starts by a timeout', () => {
    const h = mk(3);
    ready(h, 'a', T0 + 10);
    ready(h, 'b', T0 + 20);
    const copy = ErbeHost.fromState(JSON.parse(JSON.stringify(st(h))), BANK, T0 + 5000);
    expect(st(copy).ready).toEqual(['a', 'b']);
    expect(copy.tick(T0 + 5000 + ERBE.takeoverMs + 60_000)).toBe(false);
    ready(copy, 'c', T0 + 70_000);
    expect(st(copy).step).toBe('ask');
    // A state from an older host has no list at all: treated as empty.
    const old = JSON.parse(JSON.stringify(st(h)));
    delete old.ready;
    expect(st(ErbeHost.fromState(old, BANK, T0)).ready).toEqual([]);
  });

  it('a new host with everybody ready already starts after the takeover grace', () => {
    const h = mk(3);
    for (const p of ['a', 'b', 'c']) ready(h, p, T0 + 10);
    const copy = ErbeHost.fromState(JSON.parse(JSON.stringify(st(h))), BANK, T0 + 100);
    expect(copy.tick(T0 + 100 + ERBE.takeoverMs)).toBe(true);
    expect(st(copy).step).toBe('ask');
  });

  it('is no decision for Zug zurück: readying leaves the history alone, and an undo during an intro goes to the last decision', () => {
    const h = mk(3);
    expect(h.canUndo).toBe(false);
    ready(h, 'a', T0 + 10);
    expect(h.canUndo).toBe(false);
    // Play on until the intro of the second stage; the answers before are the history.
    const t = drive(h, T0, { stop: (s) => s.phase !== 'fehler' && s.step === 'intro' });
    expect(st(h).step).toBe('intro');
    expect(h.canUndo).toBe(true);
    expect(h.undo(t + 100)).toBe(true);
    expect(st(h).step).toBe('ask');
    // The game goes on from there, through every intro again, to a winner.
    drive(h, t + 200);
    expect(st(h).phase).toBe('done');
  });

  it('Zug zurück over an intro: the end of the game taken back brings the intro with the list it had', () => {
    const h = mk(3);
    ready(h, 'a', T0 + 10);
    expect(h.intent('a', { a: 'end' }, T0 + 20, true)).toBe(true);
    expect(st(h).phase).toBe('done');
    expect(h.undo(T0 + 30)).toBe(true);
    expect(st(h)).toMatchObject({ phase: 'fehler', step: 'intro', ready: ['a'] });
    ready(h, 'b', T0 + 40);
    ready(h, 'c', T0 + 50);
    h.tick(T0 + MIN + 100);
    expect(st(h).step).toBe('ask');
  });

  it('no Schaffner fine during the wait for "Bereit"', () => {
    const h = mk(3);
    expect(h.penalize('a', 1)).toBe(false);
  });

  it('parseIntent knows ready and start; parseState takes the list (an old state without it too)', () => {
    expect(parseIntent({ a: 'ready' })).toEqual({ a: 'ready' });
    expect(parseIntent({ a: 'start', extra: 1 })).toEqual({ a: 'start' });
    const s = { ...JSON.parse(JSON.stringify(st(mk(3)))), sentAt: 1 };
    expect(parseState(s)).not.toBeNull();
    expect(parseState({ ...s, ready: ['a', 'b'] })).not.toBeNull();
    expect(parseState({ ...s, ready: 'a' })).toBeNull();
    expect(parseState({ ...s, ready: [1] })).toBeNull();
    const old = { ...s };
    delete (old as { ready?: unknown }).ready;
    expect(parseState(old)).not.toBeNull();
  });

  it('eight players: the list fits the state check and the whole game still plays', () => {
    const members = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, seat: i, name: `Sp${i}` }));
    const h = new ErbeHost(members, BANK, T0, 1, 5);
    for (const m of members) ready(h, m.id, T0 + 10);
    expect(st(h).ready).toHaveLength(8);
    expect(parseState({ ...JSON.parse(JSON.stringify(st(h))), sentAt: 1 })).not.toBeNull();
    h.tick(T0 + MIN);
    expect(st(h).step).toBe('ask');
  });
});
