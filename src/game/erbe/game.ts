import { ERBE, NET } from '../../config';
import { loadBank as loadRealBank, type Bank } from '../../words/erbe/bank';
import type { GameNet, PlayableGame } from '../minigame';
import { ErbeHost } from './logic';
import { cleanAnswer, parseIntent, parseState, type ErbeState, type Intent } from './types';

/** Seams for the tests: the bank (the real one loads lazily) and the clock (host ms). */
export interface ErbeDeps {
  loadBank?: () => Promise<Bank>;
  now?: () => number;
}

/** Heartbeat of the public state, so a client that missed a message catches up. */
const HEARTBEAT_MS = 3000;

/** Wait between attempts to load the bank for a takeover after a failure: first, and the most it grows to by doubling. */
const RETRY_MIN_MS = 5000;
const RETRY_MAX_MS = 60000;

/**
 * "Das Erbe" on one client. The rules (`ErbeHost`) run only on the host: clients send what the player did as an
 * intent (`eb:intent`) and show the public state the host broadcasts (`eb:state`, also on a heartbeat). The question
 * bank loads lazily, so the host waits for it before a round starts (`loading`).
 */
export class ErbeGame implements PlayableGame {
  private host: ErbeHost | null = null;
  private s: ErbeState | null = null;
  private bank: Bank | null = null;
  private bankP: Promise<Bank> | null = null;
  /** The host is loading the bank for a start. */
  private starting = false;
  /** The host is loading the bank to take over a running round. */
  private takingOver = false;
  private hostSkew = 0;
  /** The host's own time when it sent the state in `s` (host ms): how far its clocks had run, for a takeover. */
  private stateAt: number | null = null;
  /** After a failed bank load for a takeover: no new attempt before this (own clock), and the wait that follows a further failure. */
  private retryAt = 0;
  private retryWaitMs = 0;
  private lastPublish: number | null = null;
  /** The `now` of the last `tick`, the clock of the heartbeat (a publish before the first tick counts as made at the first tick). */
  private tickNow: number | null = null;
  private listeners = new Set<() => void>();
  private goneSince = new Map<string, number>();
  private dropAsked = new Map<string, number>();
  private readonly loader: () => Promise<Bank>;
  private readonly clock: () => number;

  constructor(
    private net: GameNet,
    deps: ErbeDeps = {},
  ) {
    this.loader = deps.loadBank ?? loadRealBank;
    this.clock = deps.now ?? Date.now;
    net.onMessage((t, d, f) => this.onMessage(t, d, f));
  }

  get selfId(): string {
    return this.net.selfId;
  }

  /** Last accepted public state (the host's own on the host). */
  get state(): ErbeState | null {
    return this.s;
  }

  /** The host is loading the bank (round start or takeover). */
  get loading(): boolean {
    return this.starting || this.takingOver;
  }

  get running(): boolean {
    return !!this.s && this.s.phase !== 'done';
  }

  isHost(): boolean {
    return this.net.isHost();
  }

  /** The host's clock now, for countdowns against the host-ms `deadline` and clocks of the state. */
  hostNow(): number {
    return this.clock() + this.hostSkew;
  }

  get canUndo(): boolean {
    return this.isHost() && !!this.host?.canUndo;
  }

  onChange(f: () => void): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }

  private emit(): void {
    for (const f of this.listeners) f();
  }

  // ---------- player actions ----------

  /** A typed answer: Fehler, Hinweise, Kopf an Kopf, Duell. */
  answer(text: string): void {
    const t = cleanAnswer(text);
    if (t) this.toHost({ a: 'answer', text: t });
  }

  /** An option: Jahre, Schlag, Triell. */
  pick(i: number): void {
    this.toHost({ a: 'pick', i });
  }

  tile(i: number): void {
    this.toHost({ a: 'tile', i });
  }

  /** Überraschung: how many options. */
  count(n: 2 | 3 | 4): void {
    this.toHost({ a: 'count', n });
  }

  /** The player at risk chooses their opponent. */
  opponent(id: string): void {
    this.toHost({ a: 'opponent', id });
  }

  jolly(): void {
    this.toHost({ a: 'jolly' });
  }

  /** Kopf an Kopf: pass the word on screen (costs time from the own clock), a new word comes. */
  pass(): void {
    this.toHost({ a: 'pass' });
  }

  /** Intro: "Bereit". The stage starts when everybody who plays it said so. */
  ready(): void {
    this.toHost({ a: 'ready' });
  }

  /** Host only (the host's rules ignore anyone else): start the stage of the intro now, without waiting for the others. */
  startNow(): void {
    this.toHost({ a: 'start' });
  }

  /** Host only (the host's rules ignore anyone else): end the game, the leader wins. */
  endGame(): void {
    this.toHost({ a: 'end' });
  }

  private toHost(i: Intent): void {
    if (this.isHost()) this.applyIntent(this.selfId, i);
    else {
      const h = this.net.hostId();
      if (h) this.net.send('eb:intent', i, h);
    }
  }

  // ---------- Minigame ----------

  /** Host: begin a round with the players in the room (the bank loads first if need be). */
  start(): void {
    if (!this.isHost() || this.starting) return;
    if (this.net.members().length < ERBE.minPlayers) return;
    if (this.bank) return this.begin(this.bank);
    this.starting = true;
    this.emit();
    this.load().then(
      (b) => {
        this.starting = false;
        // Someone else may have become host meanwhile; then this start is void.
        if (this.isHost()) this.begin(b);
        else this.emit();
      },
      () => {
        this.starting = false;
        this.emit();
      },
    );
  }

  private load(): Promise<Bank> {
    this.bankP ??= this.loader().then(
      (b) => (this.bank = b),
      (e: unknown) => {
        // A failed load may be tried again at the next start.
        this.bankP = null;
        throw e;
      },
    );
    return this.bankP;
  }

  private begin(bank: Bank): void {
    const members = this.net.members().filter((m) => m.id);
    if (members.length < ERBE.minPlayers) return this.emit();
    this.goneSince.clear();
    this.dropAsked.clear();
    this.hostSkew = 0;
    const now = this.clock();
    this.host = new ErbeHost(members, bank, now, (this.s?.round ?? 0) + 1, now);
    this.host.present = this.hereSet();
    this.publish();
  }

  /** Host: stop the round for everyone (the leader wins). */
  end(): void {
    this.endGame();
  }

  absent(): string[] {
    const s = this.s;
    if (!s || s.phase === 'done') return [];
    const here = this.hereSet();
    return s.players.filter((p) => !s.out.includes(p) && !here.has(p));
  }

  drop(id: string): void {
    if (this.isHost()) this.dropNow(id);
    else {
      const h = this.net.hostId();
      if (h) this.net.send('eb:drop', id, h);
    }
  }

  /** Host: someone reloaded and came back with a new id; they keep place and Erbe. */
  rejoin(oldId: string, newId: string): void {
    if (!this.host?.replace(oldId, newId)) return;
    this.goneSince.delete(oldId);
    this.dropAsked.delete(oldId);
    this.host.present = this.hereSet();
    this.publish();
  }

  /** The Schaffner's fine; false where a fine makes no sense (no host here, over, or during an intro). */
  penalize(id: string, points: number): boolean {
    if (!this.host?.penalize(id, points)) return false;
    this.publish();
    return true;
  }

  /** Host: take back the last decision; everyone gets the restored state. */
  undo(): void {
    if (this.isHost() && this.host?.undo(this.clock())) this.publish();
  }

  private hereSet(): Set<string> {
    return new Set(this.net.members().map((m) => m.id));
  }

  /** Host: play on without `id`, once they are really gone (the asker may see the drop-out a moment before the host). */
  private dropNow(id: string): void {
    if (!this.host) return;
    if (this.net.members().some((m) => m.id === id)) {
      this.dropAsked.set(id, this.clock());
      return;
    }
    this.dropAsked.delete(id);
    this.goneSince.delete(id);
    this.host.present = this.hereSet();
    if (this.host.removePlayer(id, this.clock())) this.publish();
  }

  tick(now: number): void {
    this.tickNow = now;
    this.lastPublish ??= now;
    // Gave way to another host (network split or handover): their state counts from now on.
    if (this.host && !this.isHost()) this.host = null;
    if (!this.host && this.isHost() && this.s && this.s.phase !== 'done' && !this.starting) this.takeover();
    if (!this.host) return;
    const t = this.clock();
    const here = this.hereSet();
    this.host.present = here;
    let changed = this.host.tick(t);
    for (const p of [...this.host.s.players]) {
      if (here.has(p) || this.host.s.out.includes(p)) {
        this.goneSince.delete(p);
        continue;
      }
      const since = this.goneSince.get(p) ?? t;
      this.goneSince.set(p, since);
      const asked = this.dropAsked.get(p);
      if (asked !== undefined) {
        this.dropAsked.delete(p);
        if (t - asked < NET.dropWaitMs) {
          this.dropNow(p);
          changed = true;
          continue;
        }
      }
      if (t - since > ERBE.absentLeaveS * 1000) {
        this.goneSince.delete(p);
        changed = this.host.removePlayer(p, t) || changed;
      }
    }
    if (changed || (this.lastPublish !== null && now - this.lastPublish > HEARTBEAT_MS)) this.publish();
  }

  /** A new host (the old one left) continues the running round from its public state, once the bank is here. */
  private takeover(): void {
    if (this.bank) {
      const now = this.clock();
      // The state's times are the old host's: its clock now is ours plus the skew measured on its last state.
      const old = { now: now + this.hostSkew, at: this.stateAt ?? now + this.hostSkew };
      this.host = ErbeHost.fromState(this.s!, this.bank, now, old);
      this.hostSkew = 0;
      this.host.present = this.hereSet();
      this.goneSince.clear();
      this.dropAsked.clear();
      this.publish();
      return;
    }
    // After a failed load, wait (5 s, doubling up to 60 s) instead of trying again on every tick.
    if (this.takingOver || this.clock() < this.retryAt) return;
    this.takingOver = true;
    this.emit();
    this.load().then(
      () => {
        this.takingOver = false;
        this.retryWaitMs = 0;
        this.emit();
      },
      () => {
        this.takingOver = false;
        this.retryWaitMs = Math.min(RETRY_MAX_MS, this.retryWaitMs ? this.retryWaitMs * 2 : RETRY_MIN_MS);
        this.retryAt = this.clock() + this.retryWaitMs;
        this.emit();
      },
    );
  }

  onMessage(type: string, data: unknown, from: string): void {
    if (type === 'eb:state') {
      if (from !== this.net.hostId()) return;
      const s = parseState(data);
      if (!s) return;
      this.hostSkew = s.sentAt - this.clock();
      this.stateAt = s.sentAt;
      this.applyState(s);
    } else if (type === 'eb:drop') {
      if (typeof data === 'string') this.dropNow(data);
    } else if (type === 'eb:intent') {
      const i = parseIntent(data);
      if (i && this.host) this.applyIntent(from, i);
    }
  }

  private applyIntent(from: string, i: Intent): void {
    if (!this.host) return;
    this.host.present = this.hereSet();
    if (this.host.intent(from, i, this.clock(), from === this.selfId)) this.publish();
  }

  private publish(): void {
    if (!this.host) return;
    this.lastPublish = this.tickNow;
    const s = structuredClone(this.host.s);
    const sentAt = this.clock();
    this.stateAt = sentAt;
    this.net.send('eb:state', { ...s, sentAt });
    this.s = s;
    this.emit();
  }

  private applyState(s: ErbeState & { sentAt: number }): void {
    const { sentAt: _sentAt, ...state } = s;
    state.undo ??= 0;
    state.ready ??= [];
    this.s = state;
    this.emit();
  }
}
