import { ERBE } from '../../../config';
import { matches } from '../answer';
import type { ErbeHost } from '../logic';
import type { Intent } from '../types';

// "Kopf an Kopf": two players, a chess clock each. The one whose clock runs sees a definition and a word that shows
// one more letter every `kopfLetterMs`; a correct guess stops their clock and starts the other's with a new word.
// Whose clock runs out loses. As a warm-up duel the winner takes money from the loser (nobody leaves); as a tiebreak
// the loser is eliminated. With more than `ERBE.koAbove` players still in, the warm-up duel (kind `ko`) is a knockout
// like the tiebreak: the loser is out, no money moves.

/** The word with `_` for hidden letters: the first one and `visible - 1` more in the given order are shown. */
export function maskOf(word: string, order: readonly number[], visible: number): string {
  const show = new Set([0, ...order.slice(0, Math.max(0, visible - 1))]);
  return [...word].map((c, i) => (show.has(i) ? c : '_')).join('');
}

/** Letters shown `now` after the word appeared: one at once, one more per `kopfLetterMs`, never the last one. */
function visibleAt(len: number, at: number, now: number): number {
  return Math.min(Math.max(1, len - 1), 1 + Math.floor(Math.max(0, now - at) / ERBE.kopfLetterMs));
}

/** `a` starts: their clock runs first and gets `kopfStarterBonusMs` on top (starting first is a measurable disadvantage). */
export function startKopf(h: ErbeHost, kind: 'warm' | 'ko' | 'tie', a: string, b: string, now: number): void {
  const s = h.s;
  const clock = kind === 'tie' ? ERBE.kopfTieClockMs : ERBE.kopfClockMs;
  s.phase = 'kopf';
  s.step = 'intro';
  s.deadline = now + ERBE.introMinMs;
  s.ready = [];
  s.turn = null;
  s.q = null;
  s.reveal = null;
  s.warm = null;
  s.cut = null;
  s.kopf = { kind, first: a, second: b, left: { [a]: clock + ERBE.kopfStarterBonusMs, [b]: clock }, runner: a, since: now, order: [], len: 0, miss: 0, last: null, result: null };
  h.say('intro', kind === 'ko' ? { game: 'kopf', ko: 1 } : { game: 'kopf' });
}

/** The intro is over: the first clock starts. */
export function kopfBegin(h: ErbeHost, now: number): void {
  const s = h.s;
  const k = s.kopf!;
  s.step = 'ask';
  s.deadline = null;
  s.turn = k.runner;
  k.since = now;
  if (!h.bank.begriffe.length) {
    // No words in the bank: the duel cannot be played, a coin decides.
    const winner = h.pickOf([k.first, k.second]);
    return end(h, winner, winner === k.first ? k.second : k.first, now, true);
  }
  present(h, now);
}

/** A new word for the player whose clock runs. */
function present(h: ErbeHost, now: number): void {
  const s = h.s;
  const k = s.kopf!;
  const it = h.draw('begriffe')!;
  const len = [...it.word].length;
  k.order = h.shuffle(Array.from({ length: len - 1 }, (_, i) => i + 1));
  k.len = len;
  k.miss = 0;
  s.q = { id: it.id, kind: 'begriffe', cat: '', text: it.def, clues: [], opts: [], mask: maskOf(it.word, k.order, 1), at: now, tried: [] };
  h.say('question', { q: it.def });
}

export function kopfRedraw(h: ErbeHost, now: number): void {
  if (h.s.q) present(h, now);
}

/** Left on the running clock. */
export function clockLeft(h: ErbeHost, now: number): number {
  const k = h.s.kopf!;
  return k.left[k.runner] - (now - k.since);
}

export function kopfIntent(h: ErbeHost, from: string, i: Intent, now: number): boolean {
  const s = h.s;
  const k = s.kopf!;
  const q = s.q;
  if ((i.a !== 'answer' && i.a !== 'pass') || from !== k.runner || !q) return false;
  const it = h.item('begriffe', q.id);
  if (!it) return false;
  if (i.a === 'pass') {
    h.snap(now);
    k.left[from] = clockLeft(h, now) - ERBE.kopfPassMs;
    k.since = now;
    k.last = { word: it.word, by: from, ok: false };
    if (k.left[from] <= 0) timeUp(h, now);
    else present(h, now);
    return true;
  }
  if (!matches(i.text, it.word, it.alt, { tight: true })) {
    // Unlimited guesses: a miss changes nothing but the counter the screen shakes on.
    k.miss++;
    return true;
  }
  h.snap(now);
  k.left[from] = clockLeft(h, now);
  k.since = now;
  k.last = { word: it.word, by: from, ok: true };
  h.say('correct', { player: h.name(from) });
  k.runner = from === k.first ? k.second : k.first;
  s.turn = k.runner;
  present(h, now);
  return true;
}

export function kopfTick(h: ErbeHost, now: number): boolean {
  const s = h.s;
  const k = s.kopf!;
  const q = s.q;
  if (!q) return false;
  if (clockLeft(h, now) <= 0) {
    h.snap(now);
    timeUp(h, now);
    return true;
  }
  const it = h.item('begriffe', q.id);
  if (!it) return false;
  const mask = maskOf(it.word, k.order, visibleAt(k.len, q.at, now));
  if (mask === q.mask) return false;
  q.mask = mask;
  return true;
}

/** The runner's clock is empty (ran out, or a pass cost the rest): they lose the duel. */
function timeUp(h: ErbeHost, now: number): void {
  const k = h.s.kopf!;
  const loser = k.runner;
  const winner = loser === k.first ? k.second : k.first;
  const it = h.s.q ? h.item('begriffe', h.s.q.id) : undefined;
  k.left[loser] = 0;
  k.last = { word: it?.word ?? '', by: loser, ok: false };
  h.say('timeout', { player: h.name(loser), answer: it?.word ?? '' });
  end(h, winner, loser, now, true);
}

/** The duel is decided. `settle` is false when the loser left: nothing to take from them. */
function end(h: ErbeHost, winner: string, loser: string, now: number, settle: boolean): void {
  const s = h.s;
  const k = s.kopf!;
  let amount = 0;
  if (k.kind === 'warm' && settle) {
    const take = Math.floor(Math.floor((s.scores[loser] ?? 0) * ERBE.kopfTakeShare) / 1000) * 1000;
    s.scores[loser] = (s.scores[loser] ?? 0) - take;
    amount = take + ERBE.kopfBonus;
    h.gain(winner, amount);
  }
  // A knockout duel (more than `koAbove` players in): the loser is out at once and nothing changes hands.
  const ko = k.kind === 'ko';
  if (ko && s.players.includes(loser) && !s.out.includes(loser)) s.out.push(loser);
  k.result = { winner, loser, amount };
  h.say('kopfWin', ko ? { winner: h.name(winner), loser: h.name(loser), amount, out: 1 } : { winner: h.name(winner), loser: h.name(loser), amount });
  s.step = 'reveal';
  s.deadline = now + ERBE.revealMs;
  s.turn = null;
}

/** One of the two left the room during the duel: the other wins it, nothing changes hands. */
export function kopfAbandon(h: ErbeHost, winner: string, loser: string, now: number): void {
  end(h, winner, loser, now, false);
}

/** The result has been shown: on with the next stage, or the tiebreak loser is out. */
export function kopfAfter(h: ErbeHost, now: number): void {
  const s = h.s;
  const k = s.kopf!;
  s.risk = null;
  if (k.kind !== 'tie') {
    h.standings();
    return h.nextWarm(now);
  }
  if (h.active().includes(k.result!.loser)) h.eliminate(k.result!.loser, now);
  else h.post(now);
}
