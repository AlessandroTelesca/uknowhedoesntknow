import { ERBE, UNDO } from '../../config';
import { mulberry32 } from '../../core/rng';
import { KINDS, type Bank, type Item, type Kind } from '../../words/erbe/bank';
import { byTableOrder } from '../tableOrder';
import { keepFines, renameDeep, UndoStack } from '../undo';
import { duellIntent, duellRedraw, duellTick, startDuell } from './rounds/duell';
import { kopfBegin, kopfAfter, kopfAbandon, kopfIntent, kopfRedraw, kopfTick, startKopf } from './rounds/kopf';
import { triellAfter, triellIntent, triellRedraw, triellRemove, triellTick, startTriell } from './rounds/triell';
import { challenge, goRisk, riskIntent, riskTick, warmIntent, warmRedraw, warmTick, warmTurn } from './rounds/warm';
import { WARM, type ErbeState, type Game, type Intent, type Reveal, type WarmGame } from './types';

export { parseIntent, parseState } from './types';
export type { ErbeState, Intent } from './types';

// Rules of "Das Erbe" as a pure state machine on the host, modelled on a TV quiz: warm-up stages, each ending in a
// Kopf an Kopf for the player at risk; then (with 4 players) a cut, the Triell, a cut, and the Duell of the last two.
// Money is the score. A presenter (text to speech, see `says`) hosts: the machine only emits what happened.
// The stages live in rounds/: this class keeps the state, the random numbers, the undo history and the stage order.

/** One seated player at the start. */
export interface Member {
  id: string;
  seat: number;
  name: string;
}

/** The empty result: fill in what applies. */
export const reveal = (p: Partial<Reveal> = {}): Reveal => ({ who: null, ok: false, timeout: false, given: '', answer: '', full: '', pick: null, right: null, gain: 0, gains: {}, ...p });

export class ErbeHost {
  s: ErbeState;
  readonly bank: Bank;
  /** Who is in the room right now; null = everyone (tests). An absent player on turn only costs `absentPassS`. */
  present: ReadonlySet<string> | null = null;
  readonly history = new UndoStack<ErbeState>();
  private index = Object.fromEntries(KINDS.map((k) => [k, new Map<string, Item>()])) as Record<Kind, Map<string, Item>>;
  private gone: { id: string; d: number; t: number } | null = null;

  /** Everyone starts at 0; `members` may come in any order (table order is applied). Fewer than 2 end the game at once. */
  constructor(members: readonly Member[], bank: Bank, now: number, round = 1, seed = now) {
    this.bank = bank;
    for (const k of KINDS) for (const it of bank[k] as Item[]) this.index[k].set(it.id, it);
    const order = [...members].sort((a, b) => byTableOrder(a.seat, b.seat));
    this.s = {
      phase: 'fehler',
      step: 'intro',
      round,
      undo: 0,
      players: order.map((m) => m.id),
      names: Object.fromEntries(order.map((m) => [m.id, m.name])),
      out: [],
      scores: Object.fromEntries(order.map((m) => [m.id, 0])),
      turn: null,
      deadline: null,
      risk: null,
      cut: null,
      q: null,
      reveal: null,
      warm: null,
      warmLeft: (WARM as readonly WarmGame[]).filter((k) => bank[k].length > 0),
      kopf: null,
      triell: null,
      triellDone: false,
      duell: null,
      winner: null,
      used: [],
      rng: seed | 0,
      says: [],
      sayN: 0,
    };
    if (order.length < 2) {
      this.s.phase = 'done';
      this.s.step = 'reveal';
      return;
    }
    this.say('welcome');
    this.nextWarm(now);
    if (this.s.deadline !== null) this.s.deadline += ERBE.welcomeMs;
  }

  /** Continue a game from its public state: the new host after the old one left. Running waits get at least `takeoverMs` more. */
  static fromState(state: ErbeState, bank: Bank, now: number): ErbeHost {
    const h = new ErbeHost([], bank, now);
    const s = structuredClone(state);
    s.undo ??= 0;
    if (s.deadline !== null) s.deadline = Math.max(s.deadline, now + ERBE.takeoverMs);
    // Clocks are wall-clock times of the old host: they restart from what was left at their last change.
    if (s.kopf) s.kopf.since = now;
    if (s.duell) s.duell.since = now;
    if (s.q?.kind === 'begriffe') s.q.at = now - Math.max(0, [...s.q.mask].filter((c) => c !== '_').length - 1) * ERBE.kopfLetterMs;
    if (s.q?.kind === 'hinweise') s.q.at = now - Math.max(0, s.q.clues.length - 1) * ERBE.hinweiseClueMs;
    h.s = s;
    return h;
  }

  get canUndo(): boolean {
    return this.history.size > 0;
  }

  // ---------- helpers for the stages ----------

  /** Players still in the game, in table order. */
  active(): string[] {
    return this.s.players.filter((p) => !this.s.out.includes(p));
  }

  name(id: string): string {
    return this.s.names[id] ?? '';
  }

  /** The next player after `id` in table order who is still in (cyclic); also for an `id` that has just left the list. */
  after(id: string): string {
    const { players, out } = this.s;
    const i = players.indexOf(id);
    for (let k = 1; k <= players.length; k++) {
      const p = players[(i + k + players.length) % players.length];
      if (!out.includes(p)) return p;
    }
    return players[0];
  }

  /** The one with the least Erbe among `ids`; the first of them in table order on a tie. */
  lowest(ids: readonly string[]): string {
    return ids.reduce((best, p) => (this.s.scores[p] < this.s.scores[best] ? p : best), ids[0]);
  }

  leader(): string | null {
    const act = this.active();
    return act.length ? act.reduce((best, p) => (this.s.scores[p] > this.s.scores[best] ? p : best), act[0]) : null;
  }

  rand(): number {
    // mulberry32 advances its seed by this constant per draw, so the state can live in the public state.
    const r = mulberry32(this.s.rng)();
    this.s.rng = (this.s.rng + 0x6d2b79f5) | 0;
    return r;
  }

  int(n: number): number {
    return Math.floor(this.rand() * n);
  }

  pickOf<T>(xs: readonly T[]): T {
    return xs[this.int(xs.length)];
  }

  shuffle<T>(xs: readonly T[]): T[] {
    const a = [...xs];
    for (let i = a.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /** Append a line to the presenter stream. */
  say(kind: string, args: Record<string, string | number> = {}): void {
    const s = this.s;
    s.sayN++;
    s.says.push({ seq: s.sayN, kind, args, v: this.int(0x7fffffff) });
    if (s.says.length > ERBE.saysKept) s.says.splice(0, s.says.length - ERBE.saysKept);
  }

  /** The bank item of an id the state names (undefined if this bank does not have it). */
  item<K extends Kind>(kind: K, id: string): Bank[K][number] | undefined {
    return this.index[kind].get(id) as Bank[K][number] | undefined;
  }

  /** A seeded item of `kind` not asked yet (when all were, the ones of that selection again), recorded as used. Null if there is none. */
  draw<K extends Kind>(kind: K, fits: (it: Bank[K][number]) => boolean = () => true): Bank[K][number] | null {
    const all = (this.bank[kind] as Bank[K][number][]).filter(fits);
    if (!all.length) return null;
    const s = this.s;
    let pool = all.filter((it) => !s.used.includes(it.id));
    if (!pool.length) {
      const ids = new Set(all.map((it) => it.id));
      s.used = s.used.filter((id) => !ids.has(id));
      pool = all;
    }
    const it = this.pickOf(pool);
    s.used.push(it.id);
    return it;
  }

  /** Reading time before an answer window for this much text. */
  readMs(text: string): number {
    return Math.min(ERBE.readMaxMs, [...text].length * ERBE.readMsPerChar);
  }

  gain(id: string, amount: number): void {
    this.s.scores[id] = (this.s.scores[id] ?? 0) + amount;
  }

  /** Remember the state right before a decision resolves ("Zug zurück"). */
  snap(now: number): void {
    this.history.push(this.s, now);
  }

  /** Whether the wait of the player on turn is over: the deadline passed, or they are absent and `absentPassS` have gone. */
  due(now: number): boolean {
    const s = this.s;
    if (s.deadline === null) return false;
    if (now >= s.deadline) return true;
    if (s.turn && this.present && !this.present.has(s.turn)) {
      if (!this.gone || this.gone.id !== s.turn || this.gone.d !== s.deadline) this.gone = { id: s.turn, d: s.deadline, t: now };
      return now - this.gone.t >= ERBE.absentPassS * 1000;
    }
    return false;
  }

  // ---------- stage order ----------

  /** A stage is announced; it starts when the intro is over (see `tick`). */
  enterStage(game: Exclude<Game, 'kopf'>, now: number): void {
    const s = this.s;
    s.phase = game;
    s.step = 'intro';
    s.deadline = now + ERBE.introMs;
    s.turn = null;
    s.q = null;
    s.reveal = null;
    s.risk = null;
    s.cut = null;
    s.kopf = null;
    s.triell = null;
    s.duell = null;
    s.warm = (WARM as readonly string[]).includes(game) ? { turns: 0, errors: {}, row: {}, picks: [] } : null;
    this.say('intro', { game });
  }

  /** The next warm-up, or what follows them. */
  nextWarm(now: number): void {
    const next = this.s.warmLeft.shift();
    if (next) this.enterStage(next, now);
    else this.post(now);
  }

  /** After the warm-ups, the Triell and every cut: what the number of players left decides. */
  post(now: number): void {
    const s = this.s;
    const act = this.active();
    if (act.length < 2) return this.finish(now, act[0] ?? null);
    if (act.length >= 4) return this.cutNow(now);
    if (act.length === 3) {
      if (!s.triellDone && this.bank.triell.length) return this.enterStage('triell', now);
      s.triellDone = true;
      return this.cutNow(now);
    }
    if (!this.bank.hundert.length) return this.finish(now, this.leader());
    this.enterStage('duell', now);
  }

  /** The one with the least Erbe is out; on a tie the first two of them (table order) have a Kopf an Kopf, one of the two (seeded) starts. */
  cutNow(now: number): void {
    const act = this.active();
    const min = Math.min(...act.map((p) => this.s.scores[p]));
    const tied = act.filter((p) => this.s.scores[p] === min);
    if (tied.length === 1) return this.eliminate(tied[0], now);
    this.say('tie', { players: `${this.name(tied[0])} und ${this.name(tied[1])}` });
    // Who starts is a seeded coin, not table order (the starter bonus evens out the rest).
    const first = this.pickOf([tied[0], tied[1]]);
    startKopf(this, 'tie', first, first === tied[0] ? tied[1] : tied[0], now);
  }

  eliminate(id: string, now: number): void {
    const s = this.s;
    s.out.push(id);
    s.phase = 'cut';
    s.step = 'reveal';
    s.cut = id;
    s.turn = null;
    s.q = null;
    s.risk = null;
    s.deadline = now + ERBE.revealMs;
    this.say('cut', { player: this.name(id) });
  }

  standings(): void {
    const l = this.leader();
    if (l) this.say('standings', { leader: this.name(l), amount: this.s.scores[l] });
  }

  finish(_now: number, winner: string | null): void {
    const s = this.s;
    s.phase = 'done';
    s.step = 'reveal';
    s.turn = null;
    s.deadline = null;
    s.risk = null;
    s.winner = winner;
    if (winner) this.say('winner', { player: this.name(winner), amount: s.scores[winner] ?? 0 });
  }

  // ---------- intents and time ----------

  /** Apply an intent from `from`. Returns whether the public state changed. */
  intent(from: string, i: Intent, now: number, isHost = false): boolean {
    if (this.s.phase === 'done') return false;
    // Anything that ran out before this intent arrived counts first.
    const t = this.tick(now);
    const s = this.s;
    if (s.phase === 'done') return t;
    if (i.a === 'end') {
      if (!isHost) return t;
      this.snap(now);
      this.finish(now, this.leader());
      return true;
    }
    if (s.step !== 'ask' || !this.active().includes(from)) return t;
    let r = false;
    switch (s.phase) {
      case 'fehler':
      case 'hinweise':
      case 'jahre':
      case 'schlag':
        r = warmIntent(this, from, i, now);
        break;
      case 'risk':
        r = riskIntent(this, from, i, now);
        break;
      case 'kopf':
        r = kopfIntent(this, from, i, now);
        break;
      case 'triell':
        r = triellIntent(this, from, i, now);
        break;
      case 'duell':
        r = duellIntent(this, from, i, now);
        break;
    }
    return r || t;
  }

  /** Time passes: stage intros end, waits run out, clues and letters show. Returns whether the public state changed. */
  tick(now: number): boolean {
    const s = this.s;
    if (s.phase === 'done') return false;
    if (s.step === 'intro') {
      if (s.deadline === null || now < s.deadline) return false;
      switch (s.phase) {
        case 'kopf':
          kopfBegin(this, now);
          break;
        case 'triell':
          startTriell(this, now);
          break;
        case 'duell':
          startDuell(this, now);
          break;
        default:
          warmTurn(this, now);
      }
      return true;
    }
    if (s.step === 'reveal') {
      if (s.deadline === null || now < s.deadline) return false;
      switch (s.phase) {
        case 'kopf':
          kopfAfter(this, now);
          break;
        case 'triell':
          triellAfter(this, now);
          break;
        case 'cut':
          this.post(now);
          break;
        default:
          if (s.risk) goRisk(this, now);
          else warmTurn(this, now);
      }
      return true;
    }
    switch (s.phase) {
      case 'risk':
        return riskTick(this, now);
      case 'kopf':
        return kopfTick(this, now);
      case 'triell':
        return triellTick(this, now);
      case 'duell':
        return duellTick(this, now);
      default:
        return warmTick(this, now);
    }
  }

  // ---------- undo, rejoin, leaving, fines ----------

  /**
   * Back to before the last decision (an answer, a pick, a tile, the opponent, the end of a duel), the stage with it.
   * Waits and clocks resume with the time they had (at least `UNDO.resumeMinS`); a question the answer of which was
   * shown is drawn anew. The presenter stream is not rewound (it was spoken), and fines stay.
   */
  undo(now: number): boolean {
    const r = this.history.pop();
    if (!r) return false;
    const cur = this.s;
    const s = r.snap;
    const shift = now - r.at;
    s.undo = cur.undo + 1;
    s.says = cur.says;
    s.sayN = cur.sayN;
    s.rng = cur.rng;
    s.used = [...new Set([...s.used, ...cur.used])];
    keepFines(s.scores, r.later);
    for (const p of Object.keys(s.scores)) s.scores[p] = Math.max(0, s.scores[p]);
    if (s.deadline !== null) s.deadline += shift;
    if (s.q) s.q.at += shift;
    if (s.kopf) s.kopf.since += shift;
    if (s.duell) s.duell.since += shift;
    if (s.step === 'ask') {
      const min = UNDO.resumeMinS * 1000;
      if (s.deadline !== null && s.deadline - now < min) s.deadline = now + min;
      if (s.kopf) {
        const rem = s.kopf.left[s.kopf.runner] - (now - s.kopf.since);
        if (rem < min) s.kopf.left[s.kopf.runner] += min - rem;
      }
      if (s.duell) {
        const rem = s.duell.left - (now - s.duell.since);
        if (rem < min) s.duell.left += min - rem;
      }
    }
    this.s = s;
    this.gone = null;
    if (s.step === 'ask') {
      if (s.phase === 'fehler' || s.phase === 'hinweise' || s.phase === 'jahre') warmRedraw(this, now);
      else if (s.phase === 'kopf') kopfRedraw(this, now);
      else if (s.phase === 'triell') triellRedraw(this, now);
      else if (s.phase === 'duell') duellRedraw(this, now);
    }
    return true;
  }

  /** The Schaffner's fine: points times `finePerPoint` off the Erbe, never below 0. False where a fine makes no sense. */
  penalize(id: string, points: number): boolean {
    const s = this.s;
    if (s.phase === 'done' || s.step === 'intro' || !s.players.includes(id) || s.out.includes(id)) return false;
    const cut = Math.min(s.scores[id] ?? 0, Math.max(0, points) * ERBE.finePerPoint);
    s.scores[id] -= cut;
    this.history.fine(id, cut);
    return true;
  }

  /** A player came back under a new id (reload): everything that names them follows. */
  replace(oldId: string, newId: string): boolean {
    if (!this.s.players.includes(oldId)) return false;
    this.history.rename(oldId, newId);
    this.s = renameDeep(this.s, oldId, newId);
    if (this.gone) this.gone = renameDeep(this.gone, oldId, newId);
    return true;
  }

  /** Someone left for good: out of the round. One left wins; a running duel against them is won by the other. */
  removePlayer(id: string, now: number): boolean {
    const s = this.s;
    if (!s.players.includes(id)) return false;
    // An undo would bring them back into a game they left: the history ends here.
    this.history.clear();
    this.gone = null;
    const succ = this.after(id);
    const k = s.kopf;
    const inKopf = s.phase === 'kopf' && !!k && (k.first === id || k.second === id);
    const wasTurn = s.turn === id;
    s.players = s.players.filter((p) => p !== id);
    s.out = s.out.filter((p) => p !== id);
    delete s.scores[id];
    if (s.warm) {
      delete s.warm.errors[id];
      delete s.warm.row[id];
    }
    if (s.phase === 'done') return true;
    const act = this.active();
    if (act.length < 2) {
      this.finish(now, act[0] ?? null);
      return true;
    }
    if (s.risk === id) s.risk = null;
    switch (s.phase) {
      case 'kopf':
        if (inKopf && s.step !== 'reveal') kopfAbandon(this, k!.first === id ? k!.second : k!.first, id, now);
        break;
      case 'risk':
        if (wasTurn) this.nextWarm(now);
        else if (act.length === 2) challenge(this, s.turn!, act.find((p) => p !== s.turn)!, now);
        break;
      case 'triell':
        if (s.triell) triellRemove(this, id, succ, wasTurn, now);
        break;
      case 'cut':
        break;
      default:
        if (s.step === 'ask' && wasTurn) warmTurn(this, now);
    }
    return true;
  }
}
