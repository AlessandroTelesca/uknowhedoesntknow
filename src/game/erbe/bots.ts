import { loadBank as loadRealBank, type Bank, type Item } from '../../words/erbe/bank';
import type { LocalGameRoom } from '../minigame';
import { stepKey } from '../undo';
import { ErbeGame, type ErbeDeps } from './game';
import { mustReady, type ErbeState } from './types';

/** How often a bot's typed or chosen answer is the right one. */
export const KNOWS = 0.55;
/** How often the holder of the Jolly plays it when a new Duell question comes. */
export const JOLLY_RATE = 0.06;
/** A bot presses "Bereit" this long after an intro began (min, spread): it reads the rules like a person would. */
export const READY_MIN_MS = 800;
export const READY_SPREAD_MS = 2200;
/** A bot that does not know the word in the Kopf an Kopf passes it after this long (min, spread), instead of waiting for the letters. */
export const PASS_MIN_MS = 6000;
export const PASS_SPREAD_MS = 6000;

/** What a bot does, through the public methods of `ErbeGame`. */
export type Move =
  | { k: 'answer'; text: string }
  | { k: 'pick'; i: number }
  | { k: 'tile'; i: number }
  | { k: 'count'; n: 2 | 3 | 4 }
  | { k: 'opponent'; id: string }
  | { k: 'jolly' }
  | { k: 'pass' }
  | { k: 'ready' };

export function play(game: ErbeGame, m: Move): void {
  switch (m.k) {
    case 'answer':
      return game.answer(m.text);
    case 'pick':
      return game.pick(m.i);
    case 'tile':
      return game.tile(m.i);
    case 'count':
      return game.count(m.n);
    case 'opponent':
      return game.opponent(m.id);
    case 'jolly':
      return game.jolly();
    case 'pass':
      return game.pass();
    case 'ready':
      return game.ready();
  }
}

const pickOf = <T>(xs: readonly T[], rand: () => number): T => xs[Math.floor(rand() * xs.length)];

/**
 * What a bot would do on its turn. A bot may look the right answer up in the bank (solo bots may cheat) and gives it
 * with probability `KNOWS`, otherwise a plausible wrong one. Pure apart from `rand`, so a test can let the host's own
 * seat play with it as well.
 */
export class Brain {
  private byId = new Map<string, Item>();

  constructor(
    private bank: Bank,
    private rand: () => number = Math.random,
  ) {
    for (const list of Object.values(bank) as Item[][]) for (const it of list) this.byId.set(it.id, it);
  }

  /** A word of another item of the kind, as a wrong typed answer. */
  private other(kind: keyof Bank, id: string, of: (it: never) => string): string {
    const items = (this.bank[kind] as Item[]).filter((it) => it.id !== id);
    return items.length ? of(pickOf(items, this.rand) as never) : 'Keine Ahnung';
  }

  private typed(s: ErbeState): string | null {
    const q = s.q;
    const it = q ? this.byId.get(q.id) : undefined;
    if (!q || !it) return null;
    const know = this.rand() < KNOWS;
    switch (q.kind) {
      case 'fehler':
      case 'hinweise':
        return know ? (it as { answer: string }).answer : this.other(q.kind, q.id, (x: { answer: string }) => x.answer);
      case 'begriffe':
        return know ? (it as { word: string }).word : this.other('begriffe', q.id, (x: { word: string }) => x.word);
      case 'hundert':
        return know ? (it as { a: string }).a : this.other('hundert', q.id, (x: { a: string }) => x.a);
      default:
        return null;
    }
  }

  /** The option index of a multiple-choice question: the right one if the bot knows it, else one of the free others. */
  private choose(s: ErbeState, rightText: string | null, taken: readonly number[]): number | null {
    const opts = s.q?.opts ?? [];
    const free = opts.map((_, i) => i).filter((i) => !taken.includes(i));
    if (!free.length) return null;
    const right = rightText === null ? -1 : opts.indexOf(rightText);
    if (right >= 0 && free.includes(right) && this.rand() < KNOWS) return right;
    const wrong = free.filter((i) => i !== right);
    return pickOf(wrong.length ? wrong : free, this.rand);
  }

  /**
   * The move of `me` in `s`, or null when it is not their turn (or the bot cannot tell what to do). `know` says whether
   * the bot knows the word of the Kopf an Kopf (it decides for itself when omitted): if not, it passes.
   */
  move(s: ErbeState, me: string, know: boolean = this.rand() < KNOWS): Move | null {
    if (s.phase === 'done') return null;
    if (s.step === 'intro') return mustReady(s).includes(me) && !s.ready.includes(me) ? { k: 'ready' } : null;
    if (s.step !== 'ask' || s.turn !== me) return null;
    const q = s.q;
    switch (s.phase) {
      case 'kopf': {
        const it = q ? this.byId.get(q.id) : undefined;
        if (!it || !('word' in it)) return null;
        return know ? { k: 'answer', text: it.word } : { k: 'pass' };
      }
      case 'fehler':
      case 'hinweise': {
        const text = this.typed(s);
        return text === null ? null : { k: 'answer', text };
      }
      case 'jahre': {
        const it = q ? this.byId.get(q.id) : undefined;
        const i = this.choose(s, it && 'year' in it ? String(it.year) : null, []);
        return i === null ? null : { k: 'pick', i };
      }
      case 'schlag': {
        // Nine options and one shock: just guess among the ones not taken.
        const i = this.choose(s, null, s.warm?.picks.map((p) => p.i) ?? []);
        return i === null ? null : { k: 'pick', i };
      }
      case 'risk': {
        const others = s.players.filter((p) => !s.out.includes(p) && p !== me);
        return others.length ? { k: 'opponent', id: pickOf(others, this.rand) } : null;
      }
      case 'triell': {
        const t = s.triell;
        if (!t) return null;
        if (t.mode === 'tile') {
          const free = t.tiles.map((x, i) => (x.used ? -1 : i)).filter((i) => i >= 0);
          return free.length ? { k: 'tile', i: pickOf(free, this.rand) } : null;
        }
        if (t.mode === 'count') return { k: 'count', n: pickOf([2, 3, 4] as const, this.rand) };
        const it = q ? this.byId.get(q.id) : undefined;
        const i = this.choose(s, it && 'right' in it && typeof it.right === 'string' ? it.right : null, q?.tried ?? []);
        return i === null ? null : { k: 'pick', i };
      }
      case 'duell': {
        const d = s.duell;
        if (!d) return null;
        if (d.jolly === me && d.holder === me && !d.steal && this.rand() < JOLLY_RATE) return { k: 'jolly' };
        const text = this.typed(s);
        return text === null ? null : { k: 'answer', text };
      }
      default:
        return null;
    }
  }
}

/** Seconds a bot thinks before it acts: shorter in the duels, where the clocks run. */
export function thinkMs(s: ErbeState, rand: () => number): number {
  return s.phase === 'kopf' || s.phase === 'duell' ? 1000 + rand() * 2500 : 1500 + rand() * 3500;
}

/** Everything that makes a bot's next move a new one: a new question, turn, tile pick, wrong guess. */
export function situation(s: ErbeState): string {
  return [
    stepKey(s),
    s.phase,
    s.step,
    s.turn,
    s.q?.id,
    s.q?.tried.length,
    s.warm?.turns,
    s.triell?.mode,
    s.triell?.passed.length,
    s.kopf?.runner,
    s.kopf?.miss,
    s.kopf && s.kopf.left[s.kopf.runner],
    s.duell?.steal,
    s.duell?.holder,
  ].join('|');
}

export interface ErbeBotOptions extends ErbeDeps {
  rand?: () => number;
}

/**
 * Test bots for the solo round: extra `ErbeGame` instances on the room that play through the public methods, after
 * a human-like pause, only on their own turn. They load the bank themselves (to look answers up) and wait for it.
 */
export class ErbeBots {
  private bots: { game: ErbeGame; wait: number; key: string; know: boolean }[] = [];
  private brain: Brain | null = null;
  private rand: () => number;

  constructor(
    private room: LocalGameRoom,
    ids: string[],
    opts: ErbeBotOptions = {},
  ) {
    this.rand = opts.rand ?? Math.random;
    for (const id of ids) this.bots.push({ game: new ErbeGame(room.net(id), opts), wait: 0, key: '', know: true });
    (opts.loadBank ?? loadRealBank)().then(
      (b) => (this.brain = new Brain(b, this.rand)),
      () => undefined,
    );
  }

  tick(now: number): void {
    this.room.pump();
    for (const b of this.bots) {
      b.game.tick(now);
      const s = b.game.state;
      if (!s || s.phase === 'done') continue;
      const intro = s.step === 'intro';
      // Pressing "Bereit" needs no bank; every other move waits for the brain.
      if (!intro && !this.brain) continue;
      if (intro ? !mustReady(s).includes(b.game.selfId) || s.ready.includes(b.game.selfId) : s.step !== 'ask' || s.turn !== b.game.selfId) continue;
      // Every intro is its own situation (two Kopf an Kopf intros in a row look alike otherwise): the presenter line count tells them apart.
      const key = intro ? `${situation(s)}|${s.sayN}` : situation(s);
      if (key !== b.key) {
        b.key = key;
        b.know = this.rand() < KNOWS;
        b.wait = now + (intro ? READY_MIN_MS + this.rand() * READY_SPREAD_MS : s.phase === 'kopf' && !b.know ? PASS_MIN_MS + this.rand() * PASS_SPREAD_MS : thinkMs(s, this.rand));
      }
      if (now < b.wait) continue;
      b.wait = Infinity;
      if (intro) {
        play(b.game, { k: 'ready' });
        continue;
      }
      const m = this.brain!.move(s, b.game.selfId, b.know);
      if (m) play(b.game, m);
    }
  }
}
