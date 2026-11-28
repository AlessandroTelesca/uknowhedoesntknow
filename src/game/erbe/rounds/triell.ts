import { ERBE } from '../../../config';
import { reveal, type ErbeHost } from '../logic';
import type { Intent, Tile, Triell } from '../types';

// "Das Triell": a board of six tiles, five topics (each worth more than the last) and one Überraschung. The chooser
// picks a tile and answers a multiple-choice question; a wrong answer passes the same question on. Whoever has the
// least Erbe chooses first.

const SURPRISE = 'Überraschung';

/** Rounded to whole thousands. */
const thousands = (n: number) => Math.round(n / 1000) * 1000;

export function startTriell(h: ErbeHost, now: number): void {
  const s = h.s;
  const cats = [...new Set(h.bank.triell.map((it) => it.cat))];
  // Five different topics; a bank with fewer repeats them rather than leaving a tile empty.
  const picked = h.shuffle(cats).slice(0, ERBE.triellValues.length);
  const tiles: Tile[] = ERBE.triellValues.map((value, i) => ({ cat: picked[i % picked.length], value, used: false, imp: false }));
  tiles.splice(h.int(tiles.length + 1), 0, { cat: SURPRISE, value: 0, used: false, imp: true });
  const chooser = h.lowest(h.active());
  s.triell = { tiles, chooser, mode: 'tile', tile: null, value: 0, imp: false, topic: '', cnt: 0, passed: [], after: null };
  askTile(h, chooser, now);
}

/** `p` is to pick a tile. */
function askTile(h: ErbeHost, p: string, now: number): void {
  const s = h.s;
  const t = s.triell!;
  s.step = 'ask';
  s.turn = p;
  s.q = null;
  s.reveal = null;
  t.chooser = p;
  t.mode = 'tile';
  t.tile = null;
  t.after = null;
  s.deadline = now + ERBE.triellPickMs;
  h.say('turn', { player: h.name(p) });
}

/** The question of the running tile with `n` options: the right one and the `n - 1` most plausible wrong ones, shuffled. */
function present(h: ErbeHost, n: number, now: number): void {
  const s = h.s;
  const t = s.triell!;
  // A bank that lost the topic (a new host with other files) still has a question.
  const it = (h.draw('triell', (x) => x.cat === t.topic) ?? h.draw('triell'))!;
  const opts = h.shuffle([it.right, ...it.wrong.slice(0, n - 1)]);
  s.q = { id: it.id, kind: 'triell', cat: t.topic, text: it.q, clues: [], opts, mask: '', at: now, tried: [] };
  t.mode = 'answer';
  t.passed = [t.chooser];
  t.after = null;
  s.reveal = null;
  s.turn = t.chooser;
  s.step = 'ask';
  s.deadline = now + h.readMs(it.q + opts.join(' ')) + ERBE.triellAnswerMs;
  h.say('question', { q: it.q, opts: opts.join('|') });
}

export function triellRedraw(h: ErbeHost, now: number): void {
  const t = h.s.triell!;
  if (t.mode === 'answer' && h.s.q && !h.s.q.tried.length && t.passed.length <= 1) present(h, t.imp ? t.cnt : 4, now);
}

export function triellIntent(h: ErbeHost, from: string, i: Intent, now: number): boolean {
  const s = h.s;
  const t = s.triell!;
  if (from !== s.turn) return false;
  if (t.mode === 'tile' && i.a === 'tile') {
    if (!t.tiles[i.i] || t.tiles[i.i].used) return false;
    h.snap(now);
    chooseTile(h, i.i, now);
    return true;
  }
  if (t.mode === 'count' && i.a === 'count') {
    h.snap(now);
    chooseCount(h, i.n, now);
    return true;
  }
  if (t.mode === 'answer' && i.a === 'pick' && s.q && i.i < s.q.opts.length && !s.q.tried.includes(i.i)) {
    h.snap(now);
    settle(h, i.i, false, now);
    return true;
  }
  return false;
}

export function triellTick(h: ErbeHost, now: number): boolean {
  const s = h.s;
  const t = s.triell!;
  if (!h.due(now)) return false;
  h.snap(now);
  if (t.mode === 'tile') chooseTile(h, h.pickOf(t.tiles.map((x, i) => (x.used ? -1 : i)).filter((i) => i >= 0)), now);
  else if (t.mode === 'count') chooseCount(h, h.pickOf([2, 3, 4] as const), now);
  else settle(h, null, true, now);
  return true;
}

function chooseTile(h: ErbeHost, i: number, now: number): void {
  const s = h.s;
  const t = s.triell!;
  const tile = t.tiles[i];
  tile.used = true;
  t.tile = i;
  t.imp = tile.imp;
  if (tile.imp) {
    // A topic not played yet on this board (if all were, any).
    const played = new Set(t.tiles.filter((x) => x.used && !x.imp).map((x) => x.cat));
    const cats = [...new Set(h.bank.triell.map((it) => it.cat))];
    const fresh = cats.filter((c) => !played.has(c));
    t.topic = h.pickOf(fresh.length ? fresh : cats);
    t.value = 0;
    t.cnt = 0;
    t.mode = 'count';
    s.deadline = now + ERBE.triellPickMs;
    h.say('imprevisto', { player: h.name(t.chooser), topic: t.topic });
    return;
  }
  t.topic = tile.cat;
  t.value = tile.value;
  t.cnt = 4;
  h.say('topic', { player: h.name(t.chooser), topic: tile.cat, value: tile.value });
  present(h, 4, now);
}

function chooseCount(h: ErbeHost, n: 2 | 3 | 4, now: number): void {
  const t = h.s.triell!;
  t.cnt = n;
  t.value = ERBE.triellImprevisto[n];
  present(h, n, now);
}

/** Option `pick` was chosen by the player on turn (null: time ran out). */
function settle(h: ErbeHost, pick: number | null, timeout: boolean, now: number): void {
  const s = h.s;
  const t = s.triell!;
  const q = s.q!;
  const who = s.turn!;
  const it = h.item('triell', q.id);
  const rightIdx = it ? q.opts.indexOf(it.right) : -1;
  const ok = pick !== null && pick === rightIdx;
  const player = h.name(who);
  s.step = 'reveal';
  s.deadline = now + ERBE.revealMs;
  if (ok) {
    h.gain(who, t.value);
    h.say('correct', { player, amount: t.value });
    s.reveal = reveal({ who, ok, pick, right: rightIdx, answer: it!.right, gain: t.value });
    t.after = { k: 'tile', p: who };
    return;
  }
  if (pick !== null) q.tried.push(pick);
  const verdict = timeout ? 'timeout' : 'wrong';
  if (t.imp) {
    // The surprise is answered alone: a miss gives its value to the others.
    const others = h.active().filter((p) => p !== who);
    const share = others.length ? thousands(t.value / others.length) : 0;
    const gains: Record<string, number> = {};
    for (const p of others) {
      h.gain(p, share);
      gains[p] = share;
    }
    h.say(verdict, { player, answer: it?.right ?? '' });
    s.reveal = reveal({ who, timeout, pick, right: rightIdx >= 0 ? rightIdx : null, answer: it?.right ?? '', gains });
    t.after = { k: 'tile', p: h.after(t.chooser) };
    return;
  }
  const next = nextTry(h, who);
  if (next) {
    h.say(verdict, { player, answer: '' });
    s.reveal = reveal({ who, timeout, pick });
    t.after = { k: 'pass', p: next };
  } else {
    h.say(verdict, { player, answer: it?.right ?? '' });
    s.reveal = reveal({ who, timeout, pick, right: rightIdx >= 0 ? rightIdx : null, answer: it?.right ?? '' });
    t.after = { k: 'tile', p: h.after(t.chooser) };
  }
}

/** Who gets the question next: the next player in table order after `who` who has not tried it. */
function nextTry(h: ErbeHost, who: string): string | null {
  const t = h.s.triell!;
  let p = who;
  for (let k = 0; k < h.s.players.length; k++) {
    p = h.after(p);
    if (!t.passed.includes(p)) return p;
  }
  return null;
}

/** The result has been shown: pass the question on, or on to the next tile (or the end of the board). */
export function triellAfter(h: ErbeHost, now: number): void {
  const s = h.s;
  const t = s.triell!;
  const a = t.after;
  if (a && a.k === 'pass') {
    t.passed.push(a.p);
    s.turn = a.p;
    s.step = 'ask';
    s.reveal = null;
    s.deadline = now + ERBE.triellPassMs;
    h.say('pass', { player: h.name(a.p) });
    return;
  }
  if (t.tiles.every((x) => x.used)) {
    s.triellDone = true;
    h.standings();
    return h.post(now);
  }
  askTile(h, a?.p ?? h.after(t.chooser), now);
}

/** A player left during the Triell (already taken out of the lists; `succ` followed them at the table). */
export function triellRemove(h: ErbeHost, id: string, succ: string, wasTurn: boolean, now: number): void {
  const s = h.s;
  const t: Triell = s.triell!;
  const wasChooser = t.chooser === id;
  t.passed = t.passed.filter((p) => p !== id);
  if (t.after?.p === id) t.after.p = succ;
  if (wasChooser) t.chooser = succ;
  if (s.step !== 'ask' || !wasTurn) return;
  if (t.mode !== 'answer') return askTile(h, succ, now);
  // The one answering left: the question goes on as if their time had run out, without the reveal.
  const next = t.imp || wasChooser ? null : t.passed.includes(succ) ? nextTry(h, succ) : succ;
  t.after = next ? { k: 'pass', p: next } : { k: 'tile', p: succ };
  triellAfter(h, now);
}
