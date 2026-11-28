import { ERBE } from '../../../config';
import { matches } from '../answer';
import type { ErbeHost } from '../logic';
import type { Intent } from '../types';

// "Das Duell": the last two, one shared clock that never stops. The holder answers question after question; a miss
// hands the same question to the opponent, who takes the turn if they get it. When the clock hits zero the holder wins.

export function startDuell(h: ErbeHost, now: number): void {
  const s = h.s;
  const [a, b] = h.active();
  // More Erbe starts (and has the Jolly); on a tie the first in table order.
  const holder = s.scores[b] > s.scores[a] ? b : a;
  s.duell = { first: a, second: b, holder, jolly: holder, steal: false, left: ERBE.duellClockMs, since: now, last: null };
  s.step = 'ask';
  h.say('turn', { player: h.name(holder) });
  ask(h, now);
}

/** A new question for the holder. */
function ask(h: ErbeHost, now: number): void {
  const s = h.s;
  const d = s.duell!;
  const it = h.draw('hundert')!;
  s.q = { id: it.id, kind: 'hundert', cat: it.cat, text: it.q, clues: [], opts: [], mask: '', at: now, tried: [] };
  d.steal = false;
  s.turn = d.holder;
  s.deadline = now + h.readMs(it.q) + ERBE.duellAnswerMs;
  h.say('question', { q: it.q });
}

export function duellRedraw(h: ErbeHost, now: number): void {
  const d = h.s.duell!;
  if (!d.steal && h.s.q) ask(h, now);
}

export function duellIntent(h: ErbeHost, from: string, i: Intent, now: number): boolean {
  const s = h.s;
  const d = s.duell!;
  const q = s.q;
  if (!q) return false;
  if (i.a === 'jolly') {
    if (from !== d.holder || d.jolly !== from || d.steal) return false;
    h.snap(now);
    d.jolly = null;
    d.last = null;
    h.say('jolly', { player: h.name(from) });
    ask(h, now);
    return true;
  }
  if (i.a !== 'answer' || from !== s.turn) return false;
  const it = h.item('hundert', q.id);
  if (!it) return false;
  h.snap(now);
  settle(h, matches(i.text, it.a, it.alt), false, now);
  return true;
}

export function duellTick(h: ErbeHost, now: number): boolean {
  const s = h.s;
  const d = s.duell!;
  // The clock goes first: an answer still in flight when it ends does not count.
  if (now - d.since >= d.left) {
    h.snap(now);
    d.left = 0;
    h.say('timeUp');
    h.finish(now, d.holder);
    return true;
  }
  if (!h.due(now)) return false;
  h.snap(now);
  settle(h, false, true, now);
  return true;
}

/** The player on turn answered (or ran out of their `duellAnswerMs`). */
function settle(h: ErbeHost, ok: boolean, timeout: boolean, now: number): void {
  const s = h.s;
  const d = s.duell!;
  const q = s.q!;
  const who = s.turn!;
  const other = who === d.first ? d.second : d.first;
  const it = h.item('hundert', q.id);
  const answer = it?.a ?? '';
  const player = h.name(who);
  if (ok) {
    h.say('correct', { player });
    d.last = { q: q.text, answer, by: who, ok: true };
    if (d.steal) d.holder = who;
    return ask(h, now);
  }
  if (!d.steal) {
    // The same question goes to the opponent, the answer stays hidden.
    h.say(timeout ? 'timeout' : 'wrong', { player, answer: '' });
    d.steal = true;
    s.turn = other;
    s.deadline = now + ERBE.duellAnswerMs;
    h.say('pass', { player: h.name(other) });
    return;
  }
  h.say(timeout ? 'timeout' : 'wrong', { player, answer });
  d.last = { q: q.text, answer, by: who, ok: false };
  ask(h, now);
}
