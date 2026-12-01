import { ERBE, NET } from '../../config';

// Public state, intents and their validation for "Das Erbe". No rules here, see logic.ts and rounds/.

export type WarmGame = 'fehler' | 'hinweise' | 'jahre' | 'schlag';
/** Names a stage in the `intro` line of the presenter stream. */
export type Game = WarmGame | 'kopf' | 'triell' | 'duell';

/** What the game shows: a stage, the choice of an opponent, the elimination, the end. */
export type Phase = Game | 'risk' | 'cut' | 'done';
export const PHASES: readonly Phase[] = ['fehler', 'hinweise', 'jahre', 'schlag', 'kopf', 'triell', 'duell', 'risk', 'cut', 'done'];

/** `intro`: the stage is announced; `ask`: someone has to act (or the clock runs); `reveal`: the result is shown. */
export type Step = 'intro' | 'ask' | 'reveal';
export const STEPS: readonly Step[] = ['intro', 'ask', 'reveal'];

export const WARM: readonly WarmGame[] = ['fehler', 'hinweise', 'jahre', 'schlag'];

/** One line of the presenter stream; the presenter renders the German text from `kind` and `args`. */
export interface Say {
  /** Strictly increasing within a round (survives undo and host takeover). */
  seq: number;
  kind: string;
  /** Display names and euro integers, never ids. */
  args: Record<string, string | number>;
  /** Seeded random non-negative int: the presenter picks the wording variant `v % n`. */
  v: number;
}

export type ItemKind = 'fehler' | 'hinweise' | 'jahre' | 'schlag' | 'triell' | 'begriffe' | 'hundert';

/** The question on screen. The right answer is never in here before the reveal. */
export interface QView {
  /** Bank item id (the host looks the answer up there). */
  id: string;
  kind: ItemKind;
  /** Category or topic, '' if none. */
  cat: string;
  /** What is shown or read: the wrong phrase, the topic, the event, the question, the definition. */
  text: string;
  /** Hinweise: the clues shown so far. */
  clues: string[];
  /** Choices: years (Jahre), options (Schlag, Triell). */
  opts: string[];
  /** Kopf an Kopf: the word with `_` for hidden letters. */
  mask: string;
  /** Host ms: the question started (Hinweise and Kopf: the first clue or letter shows; may lie in the future while the text is read). */
  at: number;
  /** Triell: options already tried (wrong), they stay visible but marked. */
  tried: number[];
}

/** The result of the last decision, shown during `reveal` (and kept until the next one). */
export interface Reveal {
  /** Who answered; null if nobody did. */
  who: string | null;
  ok: boolean;
  /** Time ran out instead of an answer. */
  timeout: boolean;
  /** What was typed, '' otherwise. */
  given: string;
  /** The right answer, '' while it must stay hidden (a Triell question that passes on). */
  answer: string;
  /** Fehler: the right phrase. */
  full: string;
  /** Option chosen, null if typed or timed out. */
  pick: number | null;
  /** Index of the right option, null if hidden or typed. */
  right: number | null;
  /** Euros `who` got (the Triell Überraschung gives the others theirs, see `gains`). */
  gain: number;
  /** Euros others got (Überraschung split). */
  gains: Record<string, number>;
}

/** Warm-ups ("Aus Fehlern", "1, 2, 3", "Jahre", "Schlag"). */
export interface Warm {
  /** Turns taken so far in this stage. */
  turns: number;
  errors: Record<string, number>;
  /** Hinweise: wrong answers in a row of that player's own turns. */
  row: Record<string, number>;
  /** Schlag: options picked, in order. */
  picks: { i: number; by: string }[];
}

export interface Kopf {
  /** `warm`: the at-risk player against a chosen opponent, money changes hands; `ko`: the same with more than `ERBE.koAbove` players in, the loser is out and no money moves; `tie`: tiebreak at a cut, the loser is out. */
  kind: 'warm' | 'ko' | 'tie';
  /** The one who starts, and the other. */
  first: string;
  second: string;
  /** Clock left per player (ms) as of `since` for the runner, final for the other. */
  left: Record<string, number>;
  /** Whose clock runs. */
  runner: string;
  /** Host ms the runner's clock last started. */
  since: number;
  /** Order the hidden letters appear in (positions 1..len-1; position 0 is shown at once). */
  order: number[];
  len: number;
  /** Wrong guesses on the running word (the screen reacts to the count growing). */
  miss: number;
  /** The last word of the duel: guessed (`ok`) or what the loser failed to find. */
  last: { word: string; by: string; ok: boolean } | null;
  result: { winner: string; loser: string; amount: number } | null;
}

export interface Tile {
  /** Category; "Überraschung" on the surprise tile. */
  cat: string;
  value: number;
  used: boolean;
  imp: boolean;
}

export interface Triell {
  tiles: Tile[];
  /** Who picked the running tile (or is to pick). */
  chooser: string;
  /** `tile`: pick a tile; `count`: Überraschung, pick 2, 3 or 4 options; `answer`: `state.turn` answers. */
  mode: 'tile' | 'count' | 'answer';
  /** Index of the running tile, null while picking. */
  tile: number | null;
  /** Euros the running question is worth. */
  value: number;
  imp: boolean;
  /** Überraschung: the topic and the number of options chosen. */
  topic: string;
  cnt: number;
  /** Players who already tried the running question. */
  passed: string[];
  /** What follows the reveal: `tile`: `p` picks the next tile; `pass`: `p` gets the same question. */
  after: { k: 'tile' | 'pass'; p: string } | null;
}

export interface Duell {
  first: string;
  second: string;
  /** Holds the turn; during a steal the other one answers, but the holder stays. */
  holder: string;
  /** Who still has the Jolly (null once used). */
  jolly: string | null;
  /** The question passed to the opponent. */
  steal: boolean;
  /** Clock left (ms) as of `since`; runs continuously. */
  left: number;
  since: number;
  /** The last question that was settled, with the answer, so the screen can show it. */
  last: { q: string; answer: string; by: string; ok: boolean } | null;
}

export interface ErbeState {
  phase: Phase;
  step: Step;
  round: number;
  /** Moves the host took back. */
  undo: number;
  /** Everyone who started, in table order (the eliminated stay for display). */
  players: string[];
  names: Record<string, string>;
  /** Eliminated. */
  out: string[];
  /** The Erbe in euros. */
  scores: Record<string, number>;
  /** Who has to act (answer, pick, or whose clock runs); null if nobody. */
  turn: string | null;
  /** Host ms the current wait ends; null if none (Kopf an Kopf and Duell run on their clocks). In an intro: the earliest start (see `ready`). */
  deadline: number | null;
  /** Intro only: who pressed "Bereit" (cleared whenever an intro starts). The stage starts once everyone in `mustReady` is in here and `deadline` has passed. */
  ready: string[];
  /** The player at risk (set when it is triggered, until the Kopf an Kopf starts). */
  risk: string | null;
  /** The eliminated player of the shown `cut`. */
  cut: string | null;
  q: QView | null;
  reveal: Reveal | null;
  warm: Warm | null;
  /** Warm-up stages still to come. */
  warmLeft: WarmGame[];
  kopf: Kopf | null;
  triell: Triell | null;
  triellDone: boolean;
  duell: Duell | null;
  winner: string | null;
  /** Item ids already asked this game. */
  used: string[];
  /** State of the seeded random generator. */
  rng: number;
  says: Say[];
  /** Number of the last say. */
  sayN: number;
}

/**
 * Who has to press "Bereit" in the intro of this state: the players of the stage being introduced (the two of a Kopf an Kopf,
 * else everybody still in: the three of the Triell, the two of the Duell, all of a warm-up). Pure on the public state, so the
 * screen and the bots ask the same thing as the host; the host additionally leaves out players who are not in the room.
 */
export function mustReady(s: ErbeState): string[] {
  const k = s.phase === 'kopf' ? s.kopf : null;
  const who = k ? [k.first, k.second] : s.players;
  return who.filter((p) => s.players.includes(p) && !s.out.includes(p));
}

// ---------- intents ----------

export type Intent =
  /** A typed answer: Fehler, Hinweise, Kopf an Kopf, Duell. */
  | { a: 'answer'; text: string }
  /** An option: Jahre (0..3), Schlag (0..8), Triell (0..3). */
  | { a: 'pick'; i: number }
  /** A Triell tile (0..5). */
  | { a: 'tile'; i: number }
  /** Überraschung: how many options. */
  | { a: 'count'; n: 2 | 3 | 4 }
  /** The at-risk player's opponent. */
  | { a: 'opponent'; id: string }
  | { a: 'jolly' }
  /** Kopf an Kopf: give up the word on screen (costs `ERBE.kopfPassMs`), a new one comes. */
  | { a: 'pass' }
  /** Intro: "Bereit", the player is ready to start the stage. */
  | { a: 'ready' }
  /** Host only, intro: start the stage now without waiting for the others. */
  | { a: 'start' }
  /** Host only: end the game. */
  | { a: 'end' };

/** A typed answer as it is used: control characters out, blanks collapsed, trimmed, at most `ERBE.maxAnswerLen` characters. */
export function cleanAnswer(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 4 * ERBE.maxAnswerLen) return null;
  const t = [...raw.replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, ERBE.maxAnswerLen).join('').trim();
  return t || null;
}

export function parseIntent(v: unknown): Intent | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  const idx = (max: number) => typeof o.i === 'number' && Number.isInteger(o.i) && o.i >= 0 && o.i < max;
  switch (o.a) {
    case 'answer': {
      const text = cleanAnswer(o.text);
      return text ? { a: 'answer', text } : null;
    }
    case 'pick':
      return idx(9) ? { a: 'pick', i: o.i as number } : null;
    case 'tile':
      return idx(6) ? { a: 'tile', i: o.i as number } : null;
    case 'count':
      return o.n === 2 || o.n === 3 || o.n === 4 ? { a: 'count', n: o.n } : null;
    case 'opponent':
      return typeof o.id === 'string' && o.id.length > 0 && o.id.length <= 64 ? { a: 'opponent', id: o.id } : null;
    case 'jolly':
    case 'pass':
    case 'ready':
    case 'start':
    case 'end':
      return { a: o.a };
    default:
      return null;
  }
}

// ---------- shape check of the host's broadcast ----------

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown, max = 400): v is string => typeof v === 'string' && v.length <= max;
const isStrs = (v: unknown, max = 64): v is string[] => Array.isArray(v) && v.length <= max && v.every((x) => isStr(x));
const isNums = (v: unknown, max = 64): v is number[] => Array.isArray(v) && v.length <= max && v.every(isNum);
const isNumRec = (v: unknown): v is Record<string, number> => isRec(v) && Object.values(v).every(isNum);
const isStrRec = (v: unknown): v is Record<string, string> => isRec(v) && Object.values(v).every((x) => isStr(x));
const orNull = <T>(v: unknown, ok: (x: unknown) => x is T): boolean => v === null || ok(v);
const strOrNull = (v: unknown): v is string => isStr(v);

const isQ = (v: unknown): v is QView => isRec(v) && isStr(v.id) && isStr(v.kind) && isStr(v.cat) && isStr(v.text) && isStrs(v.clues, 3) && isStrs(v.opts, 9) && isStr(v.mask) && isNum(v.at) && isNums(v.tried, 9);
const isReveal = (v: unknown): v is Reveal =>
  isRec(v) && orNull(v.who, strOrNull) && typeof v.ok === 'boolean' && typeof v.timeout === 'boolean' && isStr(v.given) && isStr(v.answer) && isStr(v.full) && orNull(v.pick, isNum) && orNull(v.right, isNum) && isNum(v.gain) && isNumRec(v.gains);
const isWarm = (v: unknown): v is Warm =>
  isRec(v) && isNum(v.turns) && isNumRec(v.errors) && isNumRec(v.row) && Array.isArray(v.picks) && v.picks.length <= 9 && v.picks.every((p) => isRec(p) && isNum(p.i) && isStr(p.by));
const isKopf = (v: unknown): v is Kopf =>
  isRec(v) &&
  (v.kind === 'warm' || v.kind === 'tie' || v.kind === 'ko') &&
  isStr(v.first) &&
  isStr(v.second) &&
  isNumRec(v.left) &&
  isStr(v.runner) &&
  isNum(v.since) &&
  isNums(v.order, 16) &&
  isNum(v.len) &&
  isNum(v.miss) &&
  orNull(v.last, (x): x is object => isRec(x) && isStr(x.word) && isStr(x.by) && typeof x.ok === 'boolean') &&
  orNull(v.result, (x): x is object => isRec(x) && isStr(x.winner) && isStr(x.loser) && isNum(x.amount));
const isTile = (v: unknown): v is Tile => isRec(v) && isStr(v.cat) && isNum(v.value) && typeof v.used === 'boolean' && typeof v.imp === 'boolean';
const isTriell = (v: unknown): v is Triell =>
  isRec(v) &&
  Array.isArray(v.tiles) &&
  v.tiles.length <= 6 &&
  v.tiles.every(isTile) &&
  isStr(v.chooser) &&
  (v.mode === 'tile' || v.mode === 'count' || v.mode === 'answer') &&
  orNull(v.tile, isNum) &&
  isNum(v.value) &&
  typeof v.imp === 'boolean' &&
  isStr(v.topic) &&
  isNum(v.cnt) &&
  isStrs(v.passed, NET.maxSeats) &&
  orNull(v.after, (x): x is object => isRec(x) && (x.k === 'tile' || x.k === 'pass') && isStr(x.p));
const isDuell = (v: unknown): v is Duell =>
  isRec(v) &&
  isStr(v.first) &&
  isStr(v.second) &&
  isStr(v.holder) &&
  orNull(v.jolly, strOrNull) &&
  typeof v.steal === 'boolean' &&
  isNum(v.left) &&
  isNum(v.since) &&
  orNull(v.last, (x): x is object => isRec(x) && isStr(x.q) && isStr(x.answer) && isStr(x.by) && typeof x.ok === 'boolean');
const isSay = (v: unknown): v is Say => isRec(v) && isNum(v.seq) && isStr(v.kind, 40) && isNum(v.v) && isRec(v.args) && Object.values(v.args).every((x) => isNum(x) || isStr(x));

/** Most ids a client accepts in `used` (about 19 kB of heartbeat at most). */
export const USED_MAX = 1024;
/** What the host keeps `used` to (see `ErbeHost.trimUsed`): below `USED_MAX`, so a state the host built always passes. */
export const USED_KEEP = 768;

/** Shape check of the host's broadcast, before a client takes it over (the host is trusted for decisions, not for well-formedness). */
export function parseState(v: unknown): (ErbeState & { sentAt: number }) | null {
  if (!isRec(v)) return null;
  if (!PHASES.includes(v.phase as Phase) || !STEPS.includes(v.step as Step)) return null;
  if (!isNum(v.round) || !isNum(v.undo) || !isNum(v.sentAt) || !isNum(v.rng) || !isNum(v.sayN)) return null;
  if (!isStrs(v.players, NET.maxSeats) || !isStrs(v.out, NET.maxSeats) || !isStrRec(v.names) || !isNumRec(v.scores)) return null;
  if (!orNull(v.turn, strOrNull) || !orNull(v.deadline, isNum) || !orNull(v.risk, strOrNull) || !orNull(v.cut, strOrNull) || !orNull(v.winner, strOrNull)) return null;
  if (!orNull(v.q, isQ) || !orNull(v.reveal, isReveal) || !orNull(v.warm, isWarm) || !orNull(v.kopf, isKopf) || !orNull(v.triell, isTriell) || !orNull(v.duell, isDuell)) return null;
  if (v.ready !== undefined && !isStrs(v.ready, NET.maxSeats)) return null;
  if (!isStrs(v.warmLeft, 4) || !isStrs(v.used, USED_MAX) || typeof v.triellDone !== 'boolean') return null;
  if (!Array.isArray(v.says) || v.says.length > 64 || !v.says.every(isSay)) return null;
  return v as unknown as ErbeState & { sentAt: number };
}
