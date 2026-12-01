import { ERBE } from '../../../config';
import { matches, swapped } from '../answer';
import { reveal, type ErbeHost } from '../logic';
import type { Intent, QView } from '../types';
import { startKopf } from './kopf';

// The warm-ups: "Aus Fehlern lernt man" (fehler), "1, 2, 3 ... das ist es!" (hinweise), "Die Jahreszahlen" (jahre) and
// "Der Stromschlag" (schlag). The players take turns; whoever trips the stage's limit is at risk and has a Kopf an Kopf
// against an opponent they choose (kopf.ts).

const newQ = (id: string, kind: QView['kind'], cat: string, text: string, at: number): QView => ({ id, kind, cat, text, clues: [], opts: [], mask: '', at, tried: [] });

/** Clues of the running Hinweise question shown at `now` (1 to 3). */
export function cluesShown(q: QView, now: number): number {
  return 1 + Math.max(0, Math.min(2, Math.floor((now - q.at) / ERBE.hinweiseClueMs)));
}

/** Four different years, the right one among them, within `jahreSpread` of it and inside the range of the bank, ascending. */
export function yearOptions(h: ErbeHost, year: number): number[] {
  const lo = Math.max(1900, year - ERBE.jahreSpread);
  const hi = Math.min(2024, year + ERBE.jahreSpread);
  const near: number[] = [];
  for (let y = lo; y <= hi; y++) if (y !== year) near.push(y);
  return [year, ...h.shuffle(near).slice(0, 3)].sort((a, b) => a - b);
}

/** The next turn of the stage: the next active player, a new question (Schlag: the same question, the next pick). */
export function warmTurn(h: ErbeHost, now: number): void {
  const s = h.s;
  const w = s.warm!;
  const act = h.active();
  const player = act[w.turns % act.length];
  s.step = 'ask';
  s.turn = player;
  s.reveal = null;
  h.say('turn', { player: h.name(player) });
  if (s.phase === 'schlag') return schlagAsk(h, now);
  present(h, now);
}

/** Draw the question of the running stage for the player on turn. */
function present(h: ErbeHost, now: number): void {
  const s = h.s;
  if (s.phase === 'fehler') {
    const it = h.draw('fehler')!;
    s.q = newQ(it.id, 'fehler', it.cat, it.wrong, now);
    s.deadline = now + h.readMs(it.wrong) + ERBE.fehlerAnswerMs;
    h.say('question', { q: it.wrong });
  } else if (s.phase === 'hinweise') {
    const it = h.draw('hinweise')!;
    const read = h.readMs(it.topic + it.clues[0]);
    s.q = newQ(it.id, 'hinweise', it.topic, it.topic, now + read);
    s.q.clues = [it.clues[0]];
    s.deadline = s.q.at + ERBE.hinweiseAnswerMs;
    h.say('question', { q: it.topic });
    h.say('question', { q: it.clues[0] });
  } else {
    const it = h.draw('jahre')!;
    s.q = newQ(it.id, 'jahre', it.cat, it.event, now);
    s.q.opts = yearOptions(h, it.year).map(String);
    s.deadline = now + h.readMs(it.event) + ERBE.jahreAnswerMs;
    h.say('question', { q: it.event, opts: s.q.opts.join('|') });
  }
}

function schlagAsk(h: ErbeHost, now: number): void {
  const s = h.s;
  const first = !s.q;
  if (!s.q) {
    const it = h.draw('schlag')!;
    s.q = newQ(it.id, 'schlag', '', it.q, now);
    s.q.opts = h.shuffle([it.right, ...it.wrong]);
    h.say('question', { q: it.q });
  }
  s.deadline = now + (first ? h.readMs(s.q.text) : 0) + ERBE.schlagPickMs;
}

/** The question is not in this host's bank (it came from another host's files): ask a new one. */
function lost(h: ErbeHost, now: number): true {
  if (h.s.phase === 'schlag') {
    h.s.q = null;
    h.s.warm!.picks = [];
    schlagAsk(h, now);
  } else present(h, now);
  return true;
}

/** After an undo: a question whose answer was shown is replaced by a new one. */
export function warmRedraw(h: ErbeHost, now: number): void {
  present(h, now);
}

export function warmIntent(h: ErbeHost, from: string, i: Intent, now: number): boolean {
  const s = h.s;
  const q = s.q;
  if (!q || s.turn !== from) return false;
  if (!h.item(q.kind, q.id)) return lost(h, now);
  if (s.phase === 'schlag') {
    if (i.a !== 'pick' || i.i >= q.opts.length || s.warm!.picks.some((p) => p.i === i.i)) return false;
    h.snap(now);
    schlagPick(h, i.i, false, now);
  } else if (s.phase === 'jahre') {
    if (i.a !== 'pick' || i.i >= q.opts.length) return false;
    h.snap(now);
    settle(h, now, { pick: i.i });
  } else {
    if (i.a !== 'answer') return false;
    h.snap(now);
    settle(h, now, { given: i.text });
  }
  return true;
}

export function warmTick(h: ErbeHost, now: number): boolean {
  const s = h.s;
  const q = s.q;
  if (!q || s.step !== 'ask') return false;
  if (h.due(now)) {
    if (!h.item(q.kind, q.id)) return lost(h, now);
    h.snap(now);
    if (s.phase === 'schlag') {
      const free = q.opts.map((_, k) => k).filter((k) => !s.warm!.picks.some((p) => p.i === k));
      schlagPick(h, h.pickOf(free), true, now);
    } else settle(h, now, { timeout: true });
    return true;
  }
  if (s.phase === 'hinweise') {
    const n = cluesShown(q, now);
    if (n > q.clues.length) {
      const it = h.item('hinweise', q.id);
      if (!it) return false;
      while (q.clues.length < n) {
        q.clues.push(it.clues[q.clues.length]);
        h.say('question', { q: q.clues[q.clues.length - 1] });
      }
      return true;
    }
  }
  return false;
}

/** Schlag: option `i` was picked by the player on turn (or chosen for them when time ran out). */
function schlagPick(h: ErbeHost, i: number, timeout: boolean, now: number): void {
  const s = h.s;
  const q = s.q!;
  const w = s.warm!;
  const who = s.turn!;
  const it = h.item('schlag', q.id);
  const hit = !!it && q.opts[i] === it.right;
  w.picks.push({ i, by: who });
  w.turns++;
  if (timeout) h.say('timeout', { player: h.name(who), answer: '' });
  h.say(hit ? 'schlagHit' : 'schlagSafe', { player: h.name(who) });
  s.reveal = reveal({ who, ok: !hit, timeout, pick: i, right: hit ? i : null, answer: hit && it ? it.right : '' });
  if (hit) s.risk = who;
  s.step = 'reveal';
  s.deadline = now + ERBE.revealMs;
}

/** Fehler, Hinweise and Jahre: the player on turn answered (or ran out of time). */
function settle(h: ErbeHost, now: number, a: { given?: string; pick?: number; timeout?: boolean }): void {
  const s = h.s;
  const q = s.q!;
  const w = s.warm!;
  const who = s.turn!;
  const player = h.name(who);
  const given = a.given ?? '';
  let ok = false;
  let answer = '';
  let full = '';
  let right: number | null = null;
  let gain = 0;
  let trigger = false;
  if (s.phase === 'fehler') {
    const it = h.item('fehler', q.id)!;
    const sw = swapped(it.wrong, it.right);
    ok = !a.timeout && matches(given, it.answer, it.alt, { reject: sw ? [sw.wrong] : [] });
    answer = it.answer;
    full = it.right;
    if (ok) gain = ERBE.fehlerPoints;
    else w.errors[who] = (w.errors[who] ?? 0) + 1;
    trigger = (w.errors[who] ?? 0) >= ERBE.fehlerErrors;
  } else if (s.phase === 'hinweise') {
    const it = h.item('hinweise', q.id)!;
    ok = !a.timeout && matches(given, it.answer, it.alt);
    answer = it.answer;
    if (ok) {
      gain = ERBE.hinweisePoints[cluesShown(q, now) - 1];
      w.row[who] = 0;
    } else {
      w.errors[who] = (w.errors[who] ?? 0) + 1;
      w.row[who] = (w.row[who] ?? 0) + 1;
    }
    trigger = (w.row[who] ?? 0) >= ERBE.hinweiseWrongRow;
  } else {
    const it = h.item('jahre', q.id)!;
    answer = String(it.year);
    right = q.opts.indexOf(answer);
    ok = !a.timeout && a.pick !== undefined && q.opts[a.pick] === answer;
    if (ok) gain = ERBE.jahrePoints;
    else w.errors[who] = (w.errors[who] ?? 0) + 1;
    trigger = (w.errors[who] ?? 0) >= ERBE.jahreErrors;
  }
  if (ok) {
    h.gain(who, gain);
    h.say('correct', { player, amount: gain });
  } else h.say(a.timeout ? 'timeout' : 'wrong', { player, answer: full || answer });
  w.turns++;
  s.reveal = reveal({ who, ok, timeout: !!a.timeout, given, answer, full, pick: a.pick ?? null, right, gain });
  const act = h.active();
  if (trigger) s.risk = who;
  else if (w.turns >= Math.min(ERBE.warmTurnsMax * act.length, ERBE.warmTurnsStageMax)) s.risk = capRisk(h);
  s.step = 'reveal';
  s.deadline = now + ERBE.revealMs;
}

/** Nobody tripped the limit: the one with the most errors in this stage, then the least Erbe, then table order. */
function capRisk(h: ErbeHost): string {
  const act = h.active();
  const errors = (p: string) => h.s.warm!.errors[p] ?? 0;
  const most = Math.max(...act.map(errors));
  return h.lowest(act.filter((p) => errors(p) === most));
}

// ---------- the player at risk chooses an opponent ----------

/** `risk` is at risk: say so and have them pick an opponent (automatic if only one is left). */
export function goRisk(h: ErbeHost, now: number): void {
  const s = h.s;
  const p = s.risk!;
  const cands = h.active().filter((x) => x !== p);
  h.say('atRisk', { player: h.name(p) });
  s.reveal = null;
  s.q = null;
  if (cands.length === 1) return challenge(h, p, cands[0], now);
  s.phase = 'risk';
  s.step = 'ask';
  s.turn = p;
  s.deadline = now + ERBE.pickOpponentMs;
  h.say('pickOpponent', { player: h.name(p) });
}

export function challenge(h: ErbeHost, risk: string, opponent: string, now: number): void {
  h.say('challenge', { player: h.name(risk), opponent: h.name(opponent) });
  startKopf(h, h.active().length > ERBE.koAbove ? 'ko' : 'warm', risk, opponent, now);
}

export function riskIntent(h: ErbeHost, from: string, i: Intent, now: number): boolean {
  const s = h.s;
  if (i.a !== 'opponent' || from !== s.risk || i.id === from || !h.active().includes(i.id)) return false;
  h.snap(now);
  challenge(h, from, i.id, now);
  return true;
}

export function riskTick(h: ErbeHost, now: number): boolean {
  const s = h.s;
  if (!h.due(now)) return false;
  h.snap(now);
  challenge(h, s.risk!, h.pickOf(h.active().filter((p) => p !== s.risk)), now);
  return true;
}
