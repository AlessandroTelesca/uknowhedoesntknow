import { COLORS, ERBE } from '../../config';
import { settings } from '../../ui/store';
import { el, releaseMouse } from '../../ui/dom';
import type { GameUi } from '../minigame';
import { stepKey } from '../undo';
import './erbe.css';
import { formatEuro } from './lines';
import { Presenter } from './presenter';
import { mustReady, type ErbeState, type Kopf, type Phase } from './types';

// ---------------------------------------------------------------------------------------------
// Pure helpers (no DOM): what is shown for a state, clocks, keys. Tested in tests/erbe-ui.test.ts.
// ---------------------------------------------------------------------------------------------

/** Which screen a state asks for. `generic` is the fallback for anything unexpected or incomplete. */
export type Screen =
  | 'intro'
  | 'fehler'
  | 'hinweise'
  | 'jahre'
  | 'schlag'
  | 'risk'
  | 'kopf'
  | 'cut'
  | 'triell-tile'
  | 'triell-count'
  | 'triell-answer'
  | 'triell-reveal'
  | 'duell'
  | 'done'
  | 'generic';

export const STAGE_TITLE: Record<Phase, string> = {
  fehler: 'Aus Fehlern lernt man',
  hinweise: '1, 2, 3 … das ist es!',
  jahre: 'Die Jahreszahlen',
  schlag: 'Der Stromschlag',
  risk: 'Gegnerwahl',
  kopf: 'Kopf an Kopf',
  cut: 'Ausgeschieden',
  triell: 'Das Triell',
  duell: 'Das Duell',
  done: 'Das Erbe',
};

export function stageTitle(s: ErbeState | null): string {
  return (s && STAGE_TITLE[s.phase]) || 'Das Erbe';
}

/** The euro amount as "12.500 €" (never empty, never NaN). */
export function euro(n: unknown): string {
  return formatEuro(typeof n === 'number' && Number.isFinite(n) ? n : 0) || '0 €';
}

/** A whole-second countdown for a host-ms deadline; '' without a deadline. */
export function formatCountdown(deadline: number | null | undefined, now: number): string {
  if (deadline === null || deadline === undefined || !Number.isFinite(deadline) || !Number.isFinite(now)) return '';
  const s = Math.max(0, Math.ceil((deadline - now) / 1000));
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s} s`;
}

/** A chess clock: tenths below a minute ("44,3 s"), minutes above. */
export function formatClock(ms: number): string {
  const v = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  if (v >= 60000) return `${Math.floor(v / 60000)}:${String(Math.floor((v % 60000) / 1000)).padStart(2, '0')}`;
  return `${(Math.floor(v / 100) / 10).toFixed(1).replace('.', ',')} s`;
}

/** Whose turn it is to act: in the Kopf an Kopf the runner of the clock, else `turn`. */
export function actorOf(s: ErbeState): string | null {
  if (s.phase === 'kopf' && s.kopf) return s.kopf.runner || s.turn;
  return s.turn;
}

/** Time left on a player's chess clock; only the runner's clock runs, and only while a word is asked. */
export function kopfLeft(s: ErbeState, id: string, now: number): number {
  const k = s.kopf;
  if (!k) return 0;
  const base = k.left?.[id] ?? 0;
  const running = s.step === 'ask' && id === k.runner;
  return Math.max(0, running ? base - (now - k.since) : base);
}

/** Time left on the Duell clock, as of `now`. */
export function duellLeft(s: ErbeState, now: number): number {
  const d = s.duell;
  if (!d) return 0;
  return Math.max(0, s.step === 'ask' ? d.left - (now - d.since) : d.left);
}

/** The letter boxes of a mask: `_` is hidden. */
export function maskCells(mask: string): { ch: string; hidden: boolean }[] {
  return [...(mask ?? '')].map((ch) => ({ ch: ch === '_' ? '' : ch, hidden: ch === '_' }));
}

/** Active (not eliminated) players other than `me`, in table order: the choice of the at-risk player. */
export function opponents(s: ErbeState, me: string): string[] {
  return s.players.filter((p) => p !== me && !s.out.includes(p));
}

/** Players ranked by Erbe, highest first; ties keep the table order. */
export function standings(s: ErbeState): string[] {
  return s.players.map((p, i) => ({ p, i })).sort((a, b) => (s.scores[b.p] ?? 0) - (s.scores[a.p] ?? 0) || a.i - b.i).map((x) => x.p);
}

/** The screen a state asks for. */
export function screenOf(s: ErbeState | null): Screen {
  if (!s) return 'generic';
  switch (s.phase) {
    case 'done':
      return 'done';
    case 'cut':
      return 'cut';
    case 'risk':
      return 'risk';
    case 'kopf':
      return s.kopf ? 'kopf' : 'generic';
    case 'triell': {
      if (s.step === 'intro') return 'intro';
      if (!s.triell) return 'generic';
      if (s.step === 'reveal') return 'triell-reveal';
      if (s.triell.mode === 'tile') return 'triell-tile';
      if (s.triell.mode === 'count') return 'triell-count';
      if (s.triell.mode === 'answer') return 'triell-answer';
      return 'generic';
    }
    case 'duell':
      return s.step === 'intro' || !s.duell ? (s.step === 'intro' ? 'intro' : 'generic') : 'duell';
    case 'fehler':
    case 'hinweise':
    case 'jahre':
    case 'schlag':
      return s.step === 'intro' ? 'intro' : s.q ? s.phase : 'generic';
    default:
      return 'generic';
  }
}

/** True when `me` has to type an answer right now (the input is shown and focused). */
export function typingNow(s: ErbeState | null, me: string): boolean {
  if (!s || s.step !== 'ask' || !s.players.includes(me) || s.out.includes(me) || actorOf(s) !== me) return false;
  const scr = screenOf(s);
  return scr === 'fehler' || scr === 'hinweise' || scr === 'kopf' || scr === 'duell';
}

/** Whether the word on screen can be passed: the runner of the Kopf an Kopf clock, while a word is up. Tab in the answer box does it. */
export function canPass(s: ErbeState | null, me: string): boolean {
  return !!s && s.phase === 'kopf' && s.step === 'ask' && !!s.q && s.kopf?.runner === me && s.players.includes(me) && !s.out.includes(me);
}

/** Whether the Jolly can be played: it is mine, the question is fresh (not a steal) and it is my turn. */
export function canJolly(s: ErbeState | null, me: string): boolean {
  const d = s?.duell;
  return !!s && !!d && s.phase === 'duell' && s.step === 'ask' && d.jolly === me && !d.steal && s.turn === me && !s.out.includes(me);
}

/** Points shown for the current number of clues (index = clues - 1), null before the first clue. */
export function cluePoints(clues: number): number | null {
  if (!Number.isFinite(clues) || clues < 1) return null;
  const p = ERBE.hinweisePoints;
  return p[Math.min(clues, p.length) - 1] ?? null;
}

export type ErbeAction =
  | { k: 'ready' }
  | { k: 'pick'; i: number }
  | { k: 'tile'; i: number }
  | { k: 'count'; n: 2 | 3 | 4 }
  | { k: 'opponent'; id: string };

/** 'Digit3' / 'Numpad3' -> 3, else null. */
export function digitOf(code: string): number | null {
  const m = /^(?:Digit|Numpad)([0-9])$/.exec(code);
  return m ? Number(m[1]) : null;
}

/** Enter and Space press "Bereit" (see `canReady`). */
export const READY_CODES: readonly string[] = ['Enter', 'NumpadEnter', 'Space'];

/** Whether `me` still has to press "Bereit": it is an intro, they play the stage and have not pressed yet. */
export function canReady(s: ErbeState | null, me: string): boolean {
  return !!s && s.phase !== 'done' && s.step === 'intro' && mustReady(s).includes(me) && !(s.ready ?? []).includes(me);
}

/** The players of an intro who are not ready yet, in the order of `mustReady` (table order). */
export function missingReady(s: ErbeState): string[] {
  return mustReady(s).filter((p) => !(s.ready ?? []).includes(p));
}

/** What a key press (a `KeyboardEvent.code`) means for `me` in this state; null = ignore it. */
export function keyAction(s: ErbeState | null, me: string, code: string): ErbeAction | null {
  if (canReady(s, me) && READY_CODES.includes(code)) return { k: 'ready' };
  if (!s || s.step !== 'ask' || !s.players.includes(me) || s.out.includes(me)) return null;
  const d = digitOf(code);
  if (d === null || s.turn !== me) return null;
  switch (screenOf(s)) {
    case 'jahre': {
      const n = s.q?.opts.length ?? 0;
      return d >= 1 && d <= n ? { k: 'pick', i: d - 1 } : null;
    }
    case 'schlag': {
      const n = s.q?.opts.length ?? 0;
      if (d < 1 || d > n || s.warm?.picks.some((p) => p.i === d - 1)) return null;
      return { k: 'pick', i: d - 1 };
    }
    case 'triell-answer': {
      const n = s.q?.opts.length ?? 0;
      if (d < 1 || d > n || s.q?.tried.includes(d - 1)) return null;
      return { k: 'pick', i: d - 1 };
    }
    case 'triell-tile': {
      const t = s.triell?.tiles[d - 1];
      return t && !t.used ? { k: 'tile', i: d - 1 } : null;
    }
    case 'triell-count':
      return d === 2 || d === 3 || d === 4 ? { k: 'count', n: d } : null;
    case 'risk': {
      const id = opponents(s, me)[d - 1];
      return id ? { k: 'opponent', id } : null;
    }
    default:
      return null;
  }
}

/** The headline of a revealed answer: tone and text, for the player `name` (null = nobody answered). */
export function resultText(s: ErbeState, name: string | null, you: boolean): { tone: 'good' | 'bad' | 'plain'; text: string } {
  const r = s.reveal;
  if (!r) return { tone: 'plain', text: '' };
  const who = name ? (you ? 'Du' : name) : 'Niemand';
  // Schlag: the right option is the shock, so an answer that is "ok" here is a safe pick.
  if (r.ok && s.phase === 'schlag') return { tone: 'good', text: `${who} ${you ? 'bist' : 'ist'} sicher${r.gain ? `: +${euro(r.gain)}` : ''}` };
  if (r.ok) return { tone: 'good', text: `${who} ${you ? 'hast' : 'hat'} es richtig${r.gain ? `: +${euro(r.gain)}` : ''}` };
  if (r.timeout || !name) return { tone: 'bad', text: name ? `${who}: die Zeit ist um` : 'Die Zeit ist um' };
  return { tone: 'bad', text: `${who} ${you ? 'liegst' : 'liegt'} falsch` };
}

/** `resultText` for the revealed answer of `s`, with the answering player's name (never the id) from `s.names`. */
export function resultTextFor(s: ErbeState, me: string): { tone: 'good' | 'bad' | 'plain'; text: string } {
  const who = s.reveal?.who ?? null;
  return resultText(s, who ? (s.names?.[who] ?? 'Jemand') : null, who === me);
}

/**
 * The result line of a Kopf an Kopf with money: the winner gets the bank's bonus on top of what the
 * loser lost, so only `amount - bonus` came from the loser (the state carries just the sum).
 */
export function kopfWinText(amount: number, you: boolean, winner: string, loser: string): string {
  const taken = amount - ERBE.kopfBonus;
  const from = taken > 0 ? ` (${euro(taken)} von ${loser})` : '';
  return `${you ? 'Du gewinnst' : `${winner} gewinnt`} ${euro(amount)}${from}`;
}

/**
 * The result line of a knockout Kopf an Kopf (more than four players in): nobody gets money, the loser is out.
 * `you` is who the screen is for: the winner, the loser or somebody watching.
 */
export function kopfOutText(you: 'winner' | 'loser' | 'other', winner: string, loser: string): string {
  if (you === 'winner') return `Du bist weiter, ${loser} ist raus`;
  if (you === 'loser') return `Du bist raus, ${winner} ist weiter`;
  return `${loser} ist raus, ${winner} ist weiter`;
}

/** Who has already tried the Triell question, without the player about to answer now. */
export function triedBy(s: ErbeState): string[] {
  const passed = s.triell?.passed ?? [];
  return s.step === 'ask' ? passed.filter((p) => p !== s.turn) : passed;
}

/** "Zuletzt" line of the Duell: the right answer first, then who got it right or wrong. */
export function duellLastText(last: { q: string; answer: string; ok: boolean }, by: string): string {
  return `Zuletzt: ${last.q} Richtig: ${last.answer} – ${by} ${last.ok ? 'hatte recht' : 'lag falsch'}`;
}

/** "Anna, Ben und Cem". */
export function joinNames(names: string[]): string {
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} und ${names.at(-1)}`;
}

/** Whole seconds of a time in ms, for the rule texts. */
const sec = (ms: number): number => Math.round(ms / 1000);

/** A count at the start of a sentence: "Zwei" for 2 (the rules are two errors), else the digits. */
const count = (n: number): string => (n === 2 ? 'Zwei' : String(n));

/**
 * What a stage is about, shown on its intro screen: what you see, what you do and how, how long you have, what earns money
 * and what puts you at risk. Numbers come from `ERBE`, so a rule change in the config cannot leave a stale text behind.
 */
const RULES: Partial<Record<Phase, string[]>> = {
  fehler: [
    'Reihum bekommt ihr einen bekannten Titel oder eine Redewendung, in der ein Wort ausgetauscht wurde.',
    `Wenn du dran bist, tippst du das richtige Wort ein und sendest es mit der Eingabetaste. Du hast ${sec(ERBE.fehlerAnswerMs)} Sekunden, dazu kommt etwas Zeit zum Lesen.`,
    `Richtig bringt ${euro(ERBE.fehlerPoints)}. Falsch oder zu langsam ist ein Fehler.`,
    `${count(ERBE.fehlerErrors)} Fehler, und du bist in Gefahr: Du suchst dir einen Gegner für den Kopf an Kopf aus.`,
  ],
  hinweise: [
    `Zu einem Thema erscheinen nacheinander bis zu drei Hinweise: der erste sofort, der zweite nach ${sec(ERBE.hinweiseClueMs)}, der dritte nach ${sec(2 * ERBE.hinweiseClueMs)} Sekunden.`,
    `Wer dran ist, tippt die Lösung ein und sendet sie mit der Eingabetaste. Du hast insgesamt ${sec(ERBE.hinweiseAnswerMs)} Sekunden ab dem ersten Hinweis.`,
    `Je früher du richtig liegst, desto mehr bekommst du: ${ERBE.hinweisePoints.map(euro).join(', ')}.`,
    `${count(ERBE.hinweiseWrongRow)}mal hintereinander falsch (bei deinen eigenen Zügen), und du bist in Gefahr.`,
  ],
  jahre: [
    `Zu einem Ereignis stehen vier Jahreszahlen zur Wahl, sie liegen höchstens ${ERBE.jahreSpread} Jahre auseinander.`,
    `Wer dran ist, klickt das richtige Jahr an oder drückt die Taste 1 bis 4. Du hast ${sec(ERBE.jahreAnswerMs)} Sekunden, dazu kommt etwas Zeit zum Lesen.`,
    `Richtig bringt ${euro(ERBE.jahrePoints)}. Falsch oder zu langsam ist ein Fehler.`,
    `${count(ERBE.jahreErrors)} Fehler, und du bist in Gefahr: Du suchst dir einen Gegner für den Kopf an Kopf aus.`,
  ],
  schlag: [
    'Eine Frage, neun Antworten, und nur eine ist richtig. Genau die willst du nicht erwischen: Sie gibt den Stromschlag.',
    `Reihum wählt jeder eine Antwort, per Klick oder mit der Taste 1 bis 9, ${sec(ERBE.schlagPickMs)} Sekunden pro Wahl. Schon gewählte Antworten sind weg.`,
    'Wer die Antwort kennt, weiß also, was er meiden muss. Geld gibt es hier nicht.',
    'Wer die richtige Antwort wählt, ist in Gefahr und muss in den Kopf an Kopf.',
  ],
  kopf: [
    `Zwei Spieler, jeder mit einer Schachuhr von ${sec(ERBE.kopfClockMs)} Sekunden. Es läuft immer nur die Uhr dessen, der gerade ein Wort sucht. Wer beginnt, bekommt ${sec(ERBE.kopfStarterBonusMs)} Sekunden extra.`,
    `Du siehst eine Erklärung und ein Wort aus Strichen. Der erste Buchstabe steht da, alle ${sec(ERBE.kopfLetterMs)} Sekunden kommt ein weiterer dazu. Tippe das Wort ein, du darfst beliebig oft raten.`,
    `Richtig: Die Uhr des Gegners läuft, und er bekommt ein neues Wort. Kennst du ein Wort nicht, drückst du Tab oder „Passen“: neues Wort, ${sec(ERBE.kopfPassMs)} Sekunden weniger.`,
    `Wem die Zeit ausgeht, verliert. Der Sieger bekommt die Hälfte vom Erbe des Verlierers plus ${euro(ERBE.kopfBonus)}.`,
  ],
  triell: [
    `Die letzten drei spielen um sechs Felder: fünf Themen mit ${euro(ERBE.triellValues[0])} bis ${euro(ERBE.triellValues[ERBE.triellValues.length - 1])} und eine Überraschung. Wer das niedrigste Erbe hat, wählt zuerst.`,
    `Wähle ein Feld per Klick oder mit der Taste 1 bis 6 (${sec(ERBE.triellPickMs)} Sekunden). Dann kommt eine Frage mit vier Antworten, ${sec(ERBE.triellAnswerMs)} Sekunden zum Antworten, Taste 1 bis 4.`,
    'Richtig: Du bekommst den Wert des Feldes und wählst das nächste. Falsch oder zu langsam: Die Frage geht reihum weiter, und der Nächste kann das Geld holen.',
    `Die Überraschung wählst du allein: 2, 3 oder 4 Antworten für ${euro(ERBE.triellImprevisto[2])}, ${euro(ERBE.triellImprevisto[3])} oder ${euro(ERBE.triellImprevisto[4])}. Liegst du daneben, bekommen die anderen das Geld. Am Ende scheidet aus, wer das wenigste Erbe hat.`,
  ],
  duell: [
    `Die letzten zwei, eine gemeinsame Uhr, die ${sec(ERBE.duellClockMs)} Sekunden läuft und nie stoppt. Niemand sieht, wie viel Zeit noch bleibt.`,
    `Wer am Zug ist, tippt die Antwort ein (${sec(ERBE.duellAnswerMs)} Sekunden pro Frage, dazu kommt etwas Zeit zum Lesen). Richtig: Du bleibst dran und bekommst die nächste Frage.`,
    'Falsch oder zu langsam: Der Gegner darf dieselbe Frage kontern. Weiß er sie, hat er jetzt den Zug, sonst geht es mit einer neuen Frage bei dir weiter.',
    'Wer am Zug ist, wenn die Uhr abläuft, gewinnt das ganze Spiel, egal wie viel Geld er hat. Wer vorne liegt, beginnt und hat einmal einen Joker, um eine Frage zu überspringen.',
  ],
};

/** With more players than this the Erbe column and the opponent choice use compact layouts. */
const DENSE_ABOVE = 4;

/** The note a spectator or an eliminated player sees on every screen, or '' for somebody still in. */
export function watchText(s: ErbeState, me: string): string {
  if (!s.players.includes(me)) return 'Du schaust zu.';
  if (s.out.includes(me)) return 'Du bist ausgeschieden und schaust zu.';
  return '';
}

/** Mark on a ready chip: a tick once ready, a hollow circle while the player is still missing. */
export const readyMark = (ok: boolean): string => (ok ? '✓' : '○');

/** Added to the Kopf an Kopf rule while more than four players are in. */
export const KO_RULE = 'Wem die Zeit ausgeht, scheidet aus; es geht kein Geld über den Tisch.';

/** The Kopf an Kopf that breaks a tie for the lowest Erbe: shorter clocks, the loser is out. */
export const TIE_RULE = 'Gleichstand beim niedrigsten Erbe: Wem die Zeit ausgeht, scheidet aus.';

/** The lines of the rule text of a stage (a bullet list on the intro screen); the Kopf an Kopf has its own ending per kind. */
export function ruleLines(phase: Phase, kopf: Kopf['kind'] = 'warm'): string[] {
  const lines = [...(RULES[phase] ?? [])];
  if (phase !== 'kopf' || kopf === 'warm') return lines;
  if (kopf === 'ko') return [...lines.slice(0, -1), KO_RULE];
  // Tiebreak: the clock is shorter, and the loser is out.
  lines[0] = lines[0].replace(`${sec(ERBE.kopfClockMs)} Sekunden`, `${sec(ERBE.kopfTieClockMs)} Sekunden`);
  return [...lines.slice(0, -1), TIE_RULE];
}

/** The rule text of a stage as one paragraph. */
export function ruleText(phase: Phase): string {
  return ruleLines(phase).join(' ');
}

// ---------------------------------------------------------------------------------------------
// The screen
// ---------------------------------------------------------------------------------------------

/** What the screen needs from the game (the real `ErbeGame` satisfies it). */
export interface ErbeGameView {
  readonly selfId: string;
  readonly state: ErbeState | null;
  readonly loading: boolean;
  readonly running: boolean;
  onChange(f: () => void): () => void;
  /** Date.now() corrected by the host's clock skew: compare with host-ms deadlines. */
  hostNow(): number;
  isHost(): boolean;
  answer(text: string): void;
  pick(i: number): void;
  tile(i: number): void;
  count(n: 2 | 3 | 4): void;
  opponent(id: string): void;
  jolly(): void;
  pass(): void;
  ready(): void;
  startNow(): void;
  endGame(): void;
}

export interface ErbeUiOptions {
  /** Where the screens go (default `document.body`). */
  host?: HTMLElement;
  /** The "Durchsagen" slider (default: `settings.announceVolume`). */
  volume?: () => number;
  /** Seat (colour) of a player id; default: position at the table. */
  seatOf?: (id: string) => number;
  /** "Neue Runde" button of the end screen (the lobby's G key starts one as well). */
  start?: () => void;
  /** Host's name for the end screen of the others. */
  hostName?: () => string;
}

const hex = (seat: number) => `#${(COLORS.players[seat] ?? 0x888888).toString(16).padStart(6, '0')}`;
const isTyping = (e: KeyboardEvent) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;

/** The part of an element `mayTakeFocus` reads (a structural type, so the rule runs without a DOM). */
export interface FocusProbe {
  tagName?: string;
  isContentEditable?: boolean;
  closest?(selector: string): unknown;
}

/**
 * May the answer box grab the focus now? Not while the focus sits in the Esc menu (the menu's own
 * class `pause`) or in a text field of someone else (the menu's name or room code field): a turn
 * that starts meanwhile must not eat the typing. The box then waits for `menu:close`.
 * `own`: the active element is the answer box itself or inside the Erbe bar.
 */
export function mayTakeFocus(active: FocusProbe | null | undefined, own: boolean): boolean {
  if (!active || own) return true;
  if (active.closest?.('.pause')) return false;
  const tag = (active.tagName ?? '').toUpperCase();
  return !(tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active.isContentEditable === true);
}

/**
 * "Das Erbe": the show on screen. A card at the top with the question (and the answer input for
 * whoever is on turn), the Erbe column, the presenter's card with subtitles and the end screen.
 * The state arrives whole on every change; the screen is rebuilt from it, only the input stays.
 */
export class ErbeUi implements GameUi {
  private readonly bar = el('div', 'wi-bar er-bar');
  private readonly head = el('div', 'sa-head');
  private readonly eyebrow = el('span', 'eyebrow');
  private readonly timer = el('span', 'sa-timer er-timer');
  private readonly turnLine = el('div', 'er-turn');
  private readonly body = el('div', 'gg-body er-body');
  private readonly form = el('form', 'er-form');
  private readonly input = el('input', 'text-input er-input');
  private readonly send = el('button', 'btn big', 'Antworten');
  private readonly foot = el('div', 'wi-actions er-foot');
  private readonly jollyBtn: HTMLButtonElement;
  private readonly jollyNote = el('span', 'note', 'Dein Joker: gleich, bei der nächsten neuen Frage.');
  private readonly passBtn = el('button', 'btn small', '');
  private readonly readyBtn = el('button', 'btn big er-ready-btn', '');
  private readonly startBtn = el('button', 'btn small ghost er-start', 'Ohne Warten starten');
  private readonly typeNote = el('span', 'note');
  private readonly endBtn = el('button', 'btn small ghost danger er-end', 'Spiel beenden');
  private readonly board = el('aside', 'wi-board er-board');
  private readonly done = el('section', 'wi-done er-done');
  private readonly card = el('aside', 'er-host');
  private readonly sub = el('p', 'er-sub');
  private readonly presenter: Presenter;
  private readonly off: () => void;
  private readonly seatOf: (id: string) => number;

  private visible = false;
  private closedRound = '';
  /** Per-frame updates of what changes with time (clocks), rebuilt with every render. */
  private live: (() => void)[] = [];
  private lastTurnKey = '';
  private lastMiss = 0;
  private primed = false;
  private endAsk = 0;
  private endTimer: ReturnType<typeof setTimeout> | null = null;
  /** Window listeners, kept so `dispose` can remove them. */
  private readonly onKey = (e: KeyboardEvent) => this.key(e);
  private readonly onMenuClose = () => {
    if (!this.form.hidden && document.activeElement !== this.input) this.input.focus();
  };
  private readonly onFirstGesture = () => {
    if (!this.visible || this.primed) return;
    this.primed = true;
    this.presenter.prime();
  };

  constructor(
    private readonly game: ErbeGameView,
    private readonly opts: ErbeUiOptions = {},
  ) {
    const host = opts.host ?? document.body;
    this.seatOf = opts.seatOf ?? ((id) => this.game.state?.players.indexOf(id) ?? -1);
    this.presenter = new Presenter({
      volume: opts.volume ?? (() => settings.announceVolume),
      important: true,
      preferredVoice: () => settings.ttsVoice,
    });
    this.presenter.onLine = (text) => {
      this.sub.textContent = text;
    };
    this.presenter.onSpeaking = (on) => this.card.classList.toggle('speaking', on);

    this.jollyBtn = this.btn('Joker einsetzen', () => this.game.jolly(), 'big');
    this.passBtn.type = 'button';
    this.readyBtn.type = 'button';
    this.startBtn.type = 'button';
    this.endBtn.type = 'button';
    this.buildFoot();
    this.input.type = 'text';
    this.input.maxLength = ERBE.maxAnswerLen;
    this.input.placeholder = 'Antwort eingeben…';
    this.input.autocomplete = 'off';
    this.input.spellcheck = false;
    this.input.setAttribute('aria-label', 'Deine Antwort');
    this.input.setAttribute('enterkeyhint', 'send');
    this.send.type = 'submit';
    this.form.append(this.input, this.send);
    this.form.hidden = true;
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      this.submit();
    });
    // Typed keys belong to the input: neither a global shortcut nor the mouse-look keys see them.
    this.input.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') e.stopPropagation();
      // Tab passes the word in the Kopf an Kopf (Shift+Tab still leaves the box).
      if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && canPass(this.game.state, this.me())) {
        e.preventDefault();
        this.pass();
      }
    });

    this.head.append(this.eyebrow, this.timer);
    this.bar.append(this.head, this.turnLine, this.body, this.form, this.foot);
    this.bar.setAttribute('role', 'status');

    const badge = el('div', 'er-badge');
    badge.setAttribute('aria-hidden', 'true');
    const mouth = el('span', 'er-mouth');
    badge.append(el('span', 'er-eye'), el('span', 'er-eye'), mouth);
    const who = el('div', 'er-who');
    who.append(el('span', 'eyebrow', 'Moderator'), el('strong', '', 'Der Moderator'));
    const top = el('div', 'er-host-top');
    top.append(badge, who);
    this.sub.setAttribute('aria-live', 'polite');
    this.card.append(top, this.sub);

    for (const e of [this.bar, this.board, this.done, this.card]) {
      e.hidden = true;
      host.append(e);
    }
    this.off = game.onChange(() => this.render());
    addEventListener('keydown', this.onKey);
    // A turn that began while the Esc menu was open: the answer box gets the focus back when it closes.
    addEventListener('menu:close', this.onMenuClose);
    // Chrome allows speech only after a first interaction: use the first click or key on the screen.
    addEventListener('pointerdown', this.onFirstGesture, true);
    addEventListener('keydown', this.onFirstGesture, true);
  }

  get doneOpen(): boolean {
    const s = this.game.state;
    return !this.done.hidden || (!!s && s.phase === 'done' && this.closedRound !== stepKey(s) && this.visible);
  }

  set shown(on: boolean) {
    if (this.visible === on) return;
    this.visible = on;
    if (!on) {
      this.presenter.stop(true);
      this.sub.textContent = '';
    }
    this.render();
  }

  /** Stops the presenter and detaches from the game. */
  dispose(): void {
    this.off();
    removeEventListener('keydown', this.onKey);
    removeEventListener('menu:close', this.onMenuClose);
    removeEventListener('pointerdown', this.onFirstGesture, true);
    removeEventListener('keydown', this.onFirstGesture, true);
    if (this.endTimer !== null) clearTimeout(this.endTimer);
    this.endTimer = null;
    this.visible = false;
    this.presenter.dispose();
    for (const e of [this.bar, this.board, this.done, this.card]) e.remove();
    document.body.classList.remove('wi-dialog', 'er-on', 'er-many');
  }

  close(): void {
    const s = this.game.state;
    if (s) this.closedRound = stepKey(s);
    this.done.hidden = true;
    this.presenter.stop();
    document.body.classList.remove('wi-dialog');
  }

  tick(): void {
    if (!this.visible) return;
    const s = this.game.state;
    if (!s) return;
    const now = this.game.hostNow();
    const text = s.step === 'ask' && s.phase !== 'done' ? formatCountdown(s.deadline, now) : '';
    if (this.timer.textContent !== text) this.timer.textContent = text;
    const low = text !== '' && s.deadline !== null && s.deadline - now <= 3000;
    this.timer.classList.toggle('low', low);
    for (const f of this.live) f();
  }

  // ----- helpers -----

  private me(): string {
    return this.game.selfId;
  }

  private nameOf(id: string | null | undefined): string {
    const s = this.game.state;
    return (id && s?.names?.[id]) || 'Jemand';
  }

  private colored(id: string | null | undefined, text?: string): HTMLElement {
    const b = el('strong', 'er-name', text ?? (id === this.me() ? `${this.nameOf(id)} (du)` : this.nameOf(id)));
    b.style.color = hex(this.seatOf(id ?? ''));
    return b;
  }

  private btn(text: string, onClick: () => void, cls = ''): HTMLButtonElement {
    const b = el('button', `btn ${cls}`.trim(), text);
    b.type = 'button';
    b.addEventListener('click', () => {
      this.prime();
      onClick();
    });
    return b;
  }

  private prime(): void {
    if (this.primed) return;
    this.primed = true;
    this.presenter.prime();
  }

  private submit(): void {
    const s = this.game.state;
    const text = this.input.value.trim();
    if (!s || !text || !typingNow(s, this.me())) return;
    this.prime();
    this.game.answer(text);
    if (s.phase === 'kopf') {
      // A wrong word stays in the box so it can be corrected; a right one ends the word anyway.
      this.input.select();
    } else this.input.value = '';
  }

  private pass(): void {
    if (!canPass(this.game.state, this.me())) return;
    this.prime();
    this.game.pass();
  }

  private act(a: ErbeAction): void {
    this.prime();
    switch (a.k) {
      case 'pick':
        return this.game.pick(a.i);
      case 'tile':
        return this.game.tile(a.i);
      case 'count':
        return this.game.count(a.n);
      case 'opponent':
        return this.game.opponent(a.id);
      case 'ready':
        return this.game.ready();
    }
  }

  private key(e: KeyboardEvent): void {
    if (e.repeat || !this.visible || isTyping(e) || e.ctrlKey || e.altKey || e.metaKey) return;
    const a = keyAction(this.game.state, this.me(), e.code);
    if (!a) return;
    // Enter and Space also press a focused button: leave them to the Esc menu while it is open.
    if (a.k === 'ready' && e.target instanceof Element && e.target.closest('.pause')) return;
    e.preventDefault();
    this.act(a);
  }

  // ----- render -----

  private render(): void {
    const s = this.game.state;
    const show = this.visible && (!!s || this.game.loading);
    if (!show) {
      for (const e of [this.bar, this.board, this.done, this.card]) e.hidden = true;
      this.live = [];
      this.input.blur();
      document.body.classList.remove('wi-dialog', 'er-on', 'er-many');
      return;
    }
    this.card.hidden = false;
    document.body.classList.add('er-on');
    // More than four seats: the Erbe column gets compact rows (erbe.css), and the benchmark layout makes room for them.
    document.body.classList.toggle('er-many', (s?.players.length ?? 0) > DENSE_ABOVE);
    if (!s) {
      this.bar.hidden = false;
      this.board.hidden = true;
      this.done.hidden = true;
      this.eyebrow.textContent = 'Das Erbe';
      this.timer.textContent = '';
      this.turnLine.replaceChildren();
      this.body.replaceChildren(el('strong', 'er-big', 'Das Erbe wird vorbereitet …'));
      this.form.hidden = true;
      this.foot.replaceChildren();
      return;
    }
    try {
      this.presenter.feed(s.round, s.undo, s.says ?? []);
    } catch {
      /* the presenter must never break the screen */
    }
    if (!this.sub.textContent) this.sub.textContent = this.presenter.subtitle;
    this.live = [];
    this.renderBoard(s);
    this.renderBar(s);
    this.renderDone(s);
    this.syncInput(s);
    document.body.classList.toggle('wi-dialog', !this.done.hidden);
  }

  /** Shows, focuses or releases the input; clears it whenever the question or the actor changed. */
  private syncInput(s: ErbeState): void {
    const me = this.me();
    const typing = typingNow(s, me);
    const key = `${stepKey(s)}|${s.phase}|${s.step}|${s.q?.id ?? ''}|${actorOf(s) ?? ''}|${s.duell?.steal ? 's' : ''}`;
    const fresh = key !== this.lastTurnKey;
    if (fresh) {
      this.lastTurnKey = key;
      this.input.value = '';
    }
    const wasHidden = this.form.hidden;
    this.form.hidden = !typing;
    if (typing && (wasHidden || fresh)) {
      // The input needs the mouse: let go of the mouse look.
      releaseMouse();
      requestAnimationFrame(() => {
        const active = document.activeElement;
        if (this.form.hidden || !mayTakeFocus(active, !!active && this.bar.contains(active))) return;
        this.input.focus();
      });
    }
    if (!typing && document.activeElement === this.input) this.input.blur();
    // A wrong guess in the Kopf an Kopf: shake the box, keep the text.
    const miss = s.kopf?.miss ?? 0;
    if (s.phase === 'kopf' && miss > this.lastMiss && typing) {
      this.input.classList.remove('shake');
      void this.input.offsetWidth;
      this.input.classList.add('shake');
    }
    this.lastMiss = s.phase === 'kopf' ? miss : 0;
  }

  private renderBoard(s: ErbeState): void {
    const b = this.board;
    b.hidden = false;
    const actor = s.step === 'ask' ? actorOf(s) : null;
    b.replaceChildren(el('span', 'eyebrow', 'Das Erbe'), el('strong', 'wi-phase', 'Wer erbt?'));
    const ol = el('ol', s.players.length > DENSE_ABOVE ? 'wi-scores er-scores dense' : 'wi-scores er-scores');
    for (const id of s.players) {
      const out = s.out.includes(id);
      const li = el('li');
      li.style.setProperty('--c', hex(this.seatOf(id)));
      if (out) li.classList.add('out');
      if (id === actor && !out) li.classList.add('turn');
      if (id === s.winner) li.classList.add('winner');
      li.append(el('span', 'pname', id === this.me() ? `${this.nameOf(id)} (du)` : this.nameOf(id)));
      const limit = s.phase === 'fehler' ? ERBE.fehlerErrors : s.phase === 'jahre' ? ERBE.jahreErrors : 0;
      const errs = s.warm?.errors?.[id] ?? 0;
      if (limit && errs > 0 && !out) li.append(el('span', 'er-errs', `${'✗'.repeat(Math.min(errs, limit))}`));
      if (id === s.winner) li.append(el('span', 'tag ok', 'Sieger'));
      else if (out) li.append(el('span', 'tag', 'raus'));
      else if (id === actor) li.append(el('span', 'tag hot', 'dran'));
      li.append(el('b', '', euro(s.scores[id] ?? 0)));
      ol.append(li);
    }
    b.append(ol);
  }

  private renderBar(s: ErbeState): void {
    const scr = screenOf(s);
    if (scr === 'done') {
      this.bar.hidden = true;
      return;
    }
    this.bar.hidden = false;
    this.eyebrow.textContent = stageTitle(s);
    this.tick();
    this.turnLine.replaceChildren(...this.turnNote(s));
    const parts = this.screen(s, scr);
    this.body.replaceChildren(...parts);
    this.renderFoot(s);
  }

  /** The note for spectators and eliminated players ("Du schaust zu." / "Du bist ausgeschieden und schaust zu."), else nothing. */
  private watchNote(s: ErbeState): HTMLElement[] {
    const text = watchText(s, this.me());
    return text ? [el('span', 'note', text)] : [];
  }

  /** "Du bist dran" / "Anna ist dran", or why you only watch. */
  private turnNote(s: ErbeState): HTMLElement[] {
    const me = this.me();
    if (s.phase === 'cut' || s.phase === 'done') return [];
    const watch = this.watchNote(s);
    if (watch.length) return watch;
    if (s.step !== 'ask') return [];
    const actor = actorOf(s);
    if (!actor) return [];
    if (actor === me) return [el('strong', 'er-mine', 'Du bist dran!')];
    const who = this.colored(actor, this.nameOf(actor));
    const line = el('span', 'er-theirs');
    line.append(who, el('span', '', ' ist dran'));
    return [line];
  }

  /**
   * The bar's buttons live as long as the screen: every state change (heartbeats, letter steps)
   * only updates their text and visibility and touches the DOM when the set of shown controls
   * changes, so a click whose press and release straddle a render is not lost.
   */
  private renderFoot(s: ErbeState): void {
    const me = this.me();
    const want: HTMLElement[] = [];
    if (canJolly(s, me)) want.push(this.jollyBtn);
    else if (s.phase === 'duell' && s.step === 'ask' && s.duell?.jolly === me) want.push(this.jollyNote);
    if (s.step === 'intro' && mustReady(s).includes(me)) {
      const ready = !canReady(s, me);
      this.readyBtn.textContent = ready ? 'Bereit ✓' : 'Bereit [Enter]';
      this.readyBtn.disabled = ready;
      this.readyBtn.classList.toggle('done', ready);
      want.push(this.readyBtn);
    }
    if (s.step === 'intro' && this.game.isHost() && missingReady(s).length > 0) want.push(this.startBtn);
    if (canPass(s, me)) {
      this.passBtn.textContent = `Passen (−${Math.round(ERBE.kopfPassMs / 1000)} s)`;
      want.push(this.passBtn);
    }
    if (typingNow(s, me)) {
      this.typeNote.textContent = canPass(s, me) ? 'Eingabetaste zum Absenden, Tab zum Passen' : 'Eingabetaste zum Absenden';
      want.push(this.typeNote);
    }
    if (this.game.isHost()) {
      this.endBtn.textContent = this.endAsk ? 'Wirklich beenden?' : 'Spiel beenden';
      want.push(this.endBtn);
    }
    const have = Array.from(this.foot.children);
    if (have.length !== want.length || have.some((n, i) => n !== want[i])) this.foot.replaceChildren(...want);
  }

  /** Builds the persistent buttons of the foot once (see renderFoot). */
  private buildFoot(): void {
    this.passBtn.title = 'Neues Wort, kostet Zeit (Tab)';
    this.passBtn.addEventListener('click', () => this.pass());
    // The mouse must not take the focus (and the cursor) out of the answer box.
    this.passBtn.addEventListener('mousedown', (e) => e.preventDefault());
    // Same for the intro buttons: a clicked button keeps the focus, and a later Space would press it again.
    this.readyBtn.addEventListener('mousedown', (e) => e.preventDefault());
    this.startBtn.addEventListener('mousedown', (e) => e.preventDefault());
    this.readyBtn.addEventListener('click', () => {
      this.prime();
      this.game.ready();
    });
    this.startBtn.title = 'Der Host startet die Runde, auch wenn noch nicht alle bereit sind';
    this.startBtn.addEventListener('click', () => {
      this.prime();
      this.game.startNow();
    });
    this.endBtn.addEventListener('click', () => {
      if (this.endAsk) {
        this.endAsk = 0;
        this.game.endGame();
        return;
      }
      this.endAsk = 1;
      this.endBtn.textContent = 'Wirklich beenden?';
      if (this.endTimer) clearTimeout(this.endTimer);
      this.endTimer = setTimeout(() => {
        this.endAsk = 0;
        this.endBtn.textContent = 'Spiel beenden';
      }, 4000);
    });
  }

  // ----- the screens -----

  private screen(s: ErbeState, scr: Screen): HTMLElement[] {
    try {
      switch (scr) {
        case 'intro':
          return this.intro(s);
        case 'fehler':
          return this.fehler(s);
        case 'hinweise':
          return this.hinweise(s);
        case 'jahre':
          return this.jahre(s);
        case 'schlag':
          return this.schlag(s);
        case 'risk':
          return this.risk(s);
        case 'kopf':
          return this.kopf(s);
        case 'cut':
          return this.cut(s);
        case 'triell-tile':
          return this.triellTile(s);
        case 'triell-count':
          return this.triellCount(s);
        case 'triell-answer':
          return this.triellAnswer(s);
        case 'triell-reveal':
          return this.triellReveal(s);
        case 'duell':
          return this.duell(s);
        default:
          return this.generic(s);
      }
    } catch {
      return this.generic(s);
    }
  }

  private generic(s: ErbeState): HTMLElement[] {
    const out: HTMLElement[] = [];
    if (s.q?.text) out.push(el('strong', 'gg-question er-question', s.q.text));
    else out.push(el('strong', 'er-big', stageTitle(s)));
    return out;
  }

  private intro(s: ErbeState): HTMLElement[] {
    const out: HTMLElement[] = [el('strong', 'er-big', stageTitle(s))];
    const rule = this.rules(s.phase);
    if (rule) out.push(rule);
    out.push(...this.readyBlock(s));
    return out;
  }

  /** The rule text of a stage as a short list; null if the stage has none. */
  private rules(phase: Phase, kopf: Kopf['kind'] = 'warm'): HTMLElement | null {
    const lines = ruleLines(phase, kopf);
    if (!lines.length) return null;
    const ul = el('ul', 'er-rules');
    for (const l of lines) ul.append(el('li', '', l));
    return ul;
  }

  /**
   * Who is ready for the stage and who is still missing, by name (the buttons are in the foot, see renderFoot). No countdown:
   * the stage starts when everybody pressed "Bereit", not after a time.
   */
  private readyBlock(s: ErbeState): HTMLElement[] {
    const need = mustReady(s);
    if (!need.length) return [];
    const ready = s.ready ?? [];
    const row = el('ul', need.length > DENSE_ABOVE ? 'er-ready dense' : 'er-ready');
    for (const id of need) {
      const ok = ready.includes(id);
      const li = el('li', ok ? 'ok' : 'wait');
      li.style.setProperty('--c', hex(this.seatOf(id)));
      li.append(el('span', 'er-tick', readyMark(ok)), el('span', 'er-rname', id === this.me() ? `${this.nameOf(id)} (du)` : this.nameOf(id)));
      row.append(li);
    }
    const missing = missingReady(s);
    const line = missing.length === 0 ? 'Alle sind bereit, es geht gleich los.' : missing.length <= 3 ? `Warte auf ${joinNames(missing.map((p) => this.nameOf(p)))} …` : `${need.length - missing.length} von ${need.length} sind bereit.`;
    return [row, el('span', 'note er-ready-note', line)];
  }

  /** Names of the two in a duel, with colours. */
  private versus(a: string, b: string): HTMLElement {
    const row = el('div', 'er-versus');
    row.append(this.colored(a), el('span', 'er-vs', 'gegen'), this.colored(b));
    return row;
  }

  private resultBox(s: ErbeState): HTMLElement | null {
    const r = s.reveal;
    if (!r || s.step !== 'reveal') return null;
    const res = resultTextFor(s, this.me());
    const box = el('div', 'er-result');
    box.dataset.tone = res.tone;
    box.append(el('strong', '', res.text));
    return box;
  }

  private fehler(s: ErbeState): HTMLElement[] {
    const q = s.q!;
    const out: HTMLElement[] = [el('span', 'er-lead', 'Welches Wort ist falsch?'), el('strong', 'gg-question er-question', q.text)];
    const r = s.reveal;
    if (s.step === 'reveal' && r) {
      const box = this.resultBox(s);
      if (box) out.push(box);
      if (r.given) out.push(el('span', 'note', `Eingegeben: ${r.given}`));
      if (r.answer) {
        const a = el('div', 'er-answer');
        a.append(el('span', 'note', 'Richtig ist'), el('strong', '', r.answer));
        out.push(a);
      }
      if (r.full) out.push(el('span', 'er-full', r.full));
    } else out.push(el('span', 'note', 'Tippe das richtige Wort ein.'));
    return out;
  }

  private hinweise(s: ErbeState): HTMLElement[] {
    const q = s.q!;
    const out: HTMLElement[] = [];
    if (q.text) out.push(el('strong', 'gg-question er-question', q.text));
    const clues = q.clues ?? [];
    const list = el('ol', 'er-clues');
    const slots = Math.max(3, clues.length);
    for (let i = 0; i < slots; i++) {
      const li = el('li', clues[i] ? 'shown' : 'hidden', clues[i] ?? '?');
      list.append(li);
    }
    out.push(list);
    const n = clues.length;
    const prize = el('div', 'er-prize');
    ERBE.hinweisePoints.forEach((p, i) => {
      const t = el('span', i === n - 1 ? 'on' : '', euro(p));
      prize.append(t);
    });
    out.push(prize);
    if (s.step === 'ask' && n === 0) out.push(el('span', 'note', 'Gleich kommt der erste Hinweis …'));
    const r = s.reveal;
    if (s.step === 'reveal' && r) {
      const box = this.resultBox(s);
      if (box) out.push(box);
      if (r.given) out.push(el('span', 'note', `Eingegeben: ${r.given}`));
      if (r.answer) {
        const a = el('div', 'er-answer');
        a.append(el('span', 'note', 'Gesucht war'), el('strong', '', r.answer));
        out.push(a);
      }
    }
    return out;
  }

  private optionButton(i: number, label: string, enabled: boolean, onClick: () => void, state = ''): HTMLButtonElement {
    const b = el('button', 'er-opt');
    b.type = 'button';
    b.append(el('span', 'er-key', String(i + 1)), el('span', 'er-label', label));
    if (state) b.dataset.state = state;
    b.disabled = !enabled;
    b.addEventListener('click', () => {
      this.prime();
      onClick();
    });
    return b;
  }

  private canPick(s: ErbeState): boolean {
    const me = this.me();
    return s.step === 'ask' && s.turn === me && s.players.includes(me) && !s.out.includes(me);
  }

  private jahre(s: ErbeState): HTMLElement[] {
    const q = s.q!;
    const r = s.reveal;
    const rev = s.step === 'reveal' && !!r;
    const out: HTMLElement[] = [el('span', 'er-lead', 'In welchem Jahr?'), el('strong', 'gg-question er-question', q.text)];
    const grid = el('div', 'er-opts er-years');
    const can = this.canPick(s);
    (q.opts ?? []).forEach((o, i) => {
      let state = '';
      if (rev) state = i === r!.right ? 'right' : i === r!.pick ? 'wrong' : 'dim';
      grid.append(this.optionButton(i, o, can, () => this.game.pick(i), state));
    });
    out.push(grid);
    if (rev) {
      const box = this.resultBox(s);
      if (box) out.push(box);
    }
    return out;
  }

  private schlag(s: ErbeState): HTMLElement[] {
    const q = s.q!;
    const r = s.reveal;
    const hit = r?.right ?? null;
    const picks = s.warm?.picks ?? [];
    const out: HTMLElement[] = [el('span', 'er-lead', 'Meide die richtige Antwort!'), el('strong', 'gg-question er-question', q.text)];
    const grid = el('div', 'er-opts er-nine');
    const can = this.canPick(s);
    (q.opts ?? []).forEach((o, i) => {
      const taken = picks.find((p) => p.i === i);
      const isHit = hit === i;
      const b = this.optionButton(i, o, can && !taken && !isHit, () => this.game.pick(i), isHit ? 'hit' : taken ? 'safe' : '');
      if (taken || isHit) {
        const by = isHit ? (r?.who ?? s.risk) : taken?.by;
        if (by) {
          const tag = el('span', 'er-by', this.nameOf(by));
          tag.style.color = hex(this.seatOf(by));
          b.append(tag);
        }
      }
      grid.append(b);
    });
    out.push(grid);
    if (hit !== null) {
      const victim = r?.who ?? s.risk;
      const box = el('div', 'er-result');
      box.dataset.tone = 'bad';
      box.append(el('strong', '', victim ? `Stromschlag! ${victim === this.me() ? 'Das war deine Antwort' : `${this.nameOf(victim)} hat sie erwischt`}` : 'Stromschlag!'));
      out.push(box);
    } else if (s.step === 'reveal') {
      const box = this.resultBox(s);
      if (box) out.push(box);
    }
    return out;
  }

  private risk(s: ErbeState): HTMLElement[] {
    const me = this.me();
    const who = s.risk ?? s.turn;
    // Only the Schlag leaves picks behind; the other warm-ups (Fehler, Hinweise, Jahre) reset them.
    const out: HTMLElement[] = [el('strong', 'er-big er-bad', s.warm?.picks.length ? 'Stromschlag!' : 'In Gefahr!')];
    const line = el('div', 'er-lead');
    line.append(who ? this.colored(who) : el('span', '', 'Jemand'), el('span', '', ' muss in den Kopf an Kopf'));
    out.push(line);
    if (s.turn === me && s.step === 'ask' && !s.out.includes(me)) {
      out.push(el('span', 'er-pick', 'Wähle deinen Gegner:'));
      const row = el('div', opponents(s, me).length > DENSE_ABOVE ? 'er-opts er-opps er-opps-many' : 'er-opts er-opps');
      opponents(s, me).forEach((id, i) => {
        const b = this.optionButton(i, `${this.nameOf(id)} · ${euro(s.scores[id] ?? 0)}`, true, () => this.game.opponent(id));
        b.style.setProperty('--c', hex(this.seatOf(id)));
        row.append(b);
      });
      out.push(row);
    } else if (s.step === 'ask') out.push(el('span', 'note', `${this.nameOf(who)} wählt einen Gegner …`));
    return out;
  }

  private clockBox(s: ErbeState, id: string): HTMLElement {
    const k = s.kopf!;
    const box = el('div', 'er-clock');
    if (id === k.runner && s.step === 'ask') box.classList.add('run');
    box.style.setProperty('--c', hex(this.seatOf(id)));
    const t = el('span', 'er-time');
    const upd = () => {
      const left = kopfLeft(s, id, this.game.hostNow());
      const text = formatClock(left);
      if (t.textContent !== text) t.textContent = text;
      box.classList.toggle('low', left < 10000 && s.step === 'ask');
    };
    upd();
    this.live.push(upd);
    box.append(this.colored(id, id === this.me() ? `${this.nameOf(id)} (du)` : this.nameOf(id)), t);
    return box;
  }

  private kopf(s: ErbeState): HTMLElement[] {
    const k: Kopf = s.kopf!;
    const q = s.q;
    const out: HTMLElement[] = [this.versus(k.first, k.second)];
    const clocks = el('div', 'er-clocks');
    clocks.append(this.clockBox(s, k.first), this.clockBox(s, k.second));
    out.push(clocks);
    if (s.step === 'intro') {
      const rule = this.rules('kopf', k.kind);
      if (rule) out.push(rule);
      out.push(...this.readyBlock(s));
      return out;
    }
    if (q) {
      out.push(el('span', 'er-lead', 'Gesucht ist …'), el('strong', 'gg-question er-question', q.text));
      const reveal = s.step === 'reveal' && k.last?.word ? [...k.last.word.toUpperCase()] : null;
      const cells = reveal ? reveal.map((ch) => ({ ch, hidden: false })) : maskCells(q.mask);
      const row = el('div', 'er-letters');
      row.setAttribute('aria-label', `Gesuchtes Wort mit ${cells.length} Buchstaben`);
      for (const c of cells) row.append(el('span', c.hidden ? 'er-cell hidden' : 'er-cell', c.ch.toUpperCase()));
      out.push(row);
    }
    if (s.step === 'ask' && k.last?.word) out.push(el('span', 'note', `Das letzte Wort war: ${k.last.word}`));
    if (s.step === 'reveal' && k.result) {
      const r = k.result;
      const box = el('div', 'er-result');
      box.dataset.tone = r.winner === this.me() ? 'good' : r.loser === this.me() ? 'bad' : 'plain';
      const me = this.me();
      const text =
        k.kind === 'ko'
          ? kopfOutText(r.winner === me ? 'winner' : r.loser === me ? 'loser' : 'other', this.nameOf(r.winner), this.nameOf(r.loser))
          : r.amount > 0
          ? kopfWinText(r.amount, r.winner === this.me(), this.nameOf(r.winner), this.nameOf(r.loser))
          : `${this.nameOf(r.loser)} scheidet aus, ${this.nameOf(r.winner)} bleibt im Spiel`;
      box.append(el('strong', '', text));
      out.push(box);
    } else if (s.step === 'reveal' && k.last) {
      out.push(el('span', 'note', k.last.ok ? `${this.nameOf(k.last.by)} hat „${k.last.word}“ gefunden` : `Gesucht war: ${k.last.word}`));
    }
    return out;
  }

  private cut(s: ErbeState): HTMLElement[] {
    const id = s.cut;
    const you = id === this.me();
    const out: HTMLElement[] = [el('strong', 'er-big er-bad', you ? 'Du scheidest aus' : `${this.nameOf(id)} scheidet aus`)];
    if (id) out.push(el('span', 'note', `Erbe: ${euro(s.scores[id] ?? 0)}`));
    // Whoever is cut now already reads "Du scheidest aus", so the note would only repeat it; everybody else who watches gets it.
    if (!you) out.push(...this.watchNote(s));
    const rest = s.players.filter((p) => !s.out.includes(p) && p !== id);
    if (rest.length) out.push(el('span', 'er-lead', `Weiter geht es mit ${joinNames(rest.map((p) => this.nameOf(p)))}`));
    return out;
  }

  private triellTile(s: ErbeState): HTMLElement[] {
    const t = s.triell!;
    const out: HTMLElement[] = [el('span', 'er-lead', 'Wähle ein Thema')];
    const grid = el('div', 'er-tiles');
    const can = this.canPick(s);
    t.tiles.forEach((tile, i) => {
      const b = el('button', 'er-tile');
      b.type = 'button';
      b.disabled = !can || tile.used;
      if (tile.used) b.dataset.state = 'used';
      if (tile.imp) b.dataset.imp = '1';
      b.append(el('span', 'er-key', String(i + 1)), el('span', 'er-cat', tile.imp ? 'Überraschung' : tile.cat), el('strong', 'er-val', tile.imp ? '?' : euro(tile.value)));
      b.addEventListener('click', () => {
        this.prime();
        this.game.tile(i);
      });
      grid.append(b);
    });
    out.push(grid);
    return out;
  }

  private triellCount(s: ErbeState): HTMLElement[] {
    const t = s.triell!;
    const out: HTMLElement[] = [el('span', 'er-lead', 'Überraschung'), el('strong', 'gg-question er-question', t.topic || 'Überraschung')];
    out.push(el('span', 'er-pick', 'Wie viele Antworten sollen zur Wahl stehen? Je mehr, desto mehr Erbe.'));
    const row = el('div', 'er-opts er-counts');
    const can = this.canPick(s);
    for (const n of [2, 3, 4] as const) {
      const b = el('button', 'er-opt');
      b.type = 'button';
      b.disabled = !can;
      b.append(el('span', 'er-key', String(n)), el('span', 'er-label', `${n} Antworten`), el('span', 'er-by', euro(ERBE.triellImprevisto[n])));
      b.addEventListener('click', () => {
        this.prime();
        this.game.count(n);
      });
      row.append(b);
    }
    out.push(row);
    return out;
  }

  private triellHead(s: ErbeState): HTMLElement[] {
    const t = s.triell;
    const q = s.q;
    const out: HTMLElement[] = [];
    const meta = el('div', 'er-meta');
    meta.append(el('span', 'tag', t?.imp ? 'Überraschung' : (q?.cat ?? '')), el('strong', 'er-value', euro(t?.value ?? 0)));
    out.push(meta);
    if (q?.text) out.push(el('strong', 'gg-question er-question', q.text));
    return out;
  }

  private triellAnswer(s: ErbeState): HTMLElement[] {
    const q = s.q;
    const out = this.triellHead(s);
    if (!q) return out;
    const grid = el('div', 'er-opts er-four');
    const can = this.canPick(s);
    (q.opts ?? []).forEach((o, i) => {
      const tried = q.tried?.includes(i);
      grid.append(this.optionButton(i, o, can && !tried, () => this.game.pick(i), tried ? 'tried' : ''));
    });
    out.push(grid);
    const tried = triedBy(s);
    if (tried.length) out.push(el('span', 'note', `Schon versucht: ${joinNames(tried.map((p) => this.nameOf(p)))}`));
    if (q.tried?.length) out.push(el('span', 'note', 'Durchgestrichene Antworten sind falsch.'));
    return out;
  }

  private triellReveal(s: ErbeState): HTMLElement[] {
    const r = s.reveal;
    const q = s.q;
    const out = this.triellHead(s);
    if (q) {
      const grid = el('div', 'er-opts er-four');
      (q.opts ?? []).forEach((o, i) => {
        let state = q.tried?.includes(i) ? 'tried' : '';
        if (r) {
          if (r.right !== null && i === r.right) state = 'right';
          else if (r.pick === i) state = r.ok ? 'right' : 'wrong';
        }
        grid.append(this.optionButton(i, o, false, () => {}, state));
      });
      out.push(grid);
    }
    const box = this.resultBox(s);
    if (box) out.push(box);
    if (r?.answer) {
      const a = el('div', 'er-answer');
      a.append(el('span', 'note', 'Richtig ist'), el('strong', '', r.answer));
      out.push(a);
    }
    const gains = Object.entries(r?.gains ?? {}).filter(([, v]) => v);
    if (gains.length) out.push(el('span', 'note', gains.map(([id, v]) => `${this.nameOf(id)}: +${euro(v)}`).join(' · ')));
    return out;
  }

  private duell(s: ErbeState): HTMLElement[] {
    const d = s.duell!;
    const q = s.q;
    const out: HTMLElement[] = [this.versus(d.first, d.second)];
    const clock = el('div', 'er-duell-clock');
    if (ERBE.duellShowClock) {
      const t = el('strong', 'er-time');
      const upd = () => {
        const text = formatClock(duellLeft(s, this.game.hostNow()));
        if (t.textContent !== text) t.textContent = text;
      };
      upd();
      this.live.push(upd);
      clock.append(t);
    } else clock.append(el('span', 'note', `${Math.round(ERBE.duellClockMs / 1000)} Sekunden laufen …`));
    out.push(clock);
    const countering = d.steal && s.step === 'ask';
    const hold = el('div', 'er-holder');
    // During a Konter the turn is the opponent's: say so once, not "X bleibt am Zug" next to "Y ist dran".
    if (countering) hold.append(el('span', 'note', 'Konter:'), this.colored(actorOf(s)));
    else hold.append(el('span', 'note', 'Am Zug bleibt'), this.colored(d.holder));
    out.push(hold);
    if (countering) {
      const k = el('div', 'er-result');
      k.dataset.tone = 'bad';
      k.append(el('strong', '', actorOf(s) === this.me() ? 'Konter! Die Frage geht an dich.' : 'Konter! Die Frage geht an den Gegner.'));
      out.push(k);
    }
    if (q?.text) out.push(el('strong', 'gg-question er-question', q.text));
    const box = this.resultBox(s);
    if (box) out.push(box);
    if (s.step === 'reveal' && s.reveal?.answer) {
      const a = el('div', 'er-answer');
      a.append(el('span', 'note', 'Richtig ist'), el('strong', '', s.reveal.answer));
      out.push(a);
    }
    if (d.last && s.step === 'ask') {
      out.push(el('span', 'er-last', duellLastText(d.last, this.nameOf(d.last.by))));
    }
    if (d.jolly) out.push(el('span', 'note', `Joker: ${this.nameOf(d.jolly)}`));
    return out;
  }

  // ----- the end -----

  private renderDone(s: ErbeState): void {
    const open = s.phase === 'done' && this.closedRound !== stepKey(s);
    if (!open) {
      this.done.hidden = true;
      return;
    }
    const wasHidden = this.done.hidden;
    this.done.hidden = false;
    if (wasHidden) releaseMouse();
    const d = this.done;
    const w = s.winner;
    d.replaceChildren(el('span', 'eyebrow', 'Das Erbe · Ende'));
    if (w) {
      const you = w === this.me();
      d.append(el('h2', 'er-win', you ? `Du gewinnst ein Erbe von ${euro(s.scores[w] ?? 0)}!` : `${this.nameOf(w)} gewinnt ein Erbe von ${euro(s.scores[w] ?? 0)}!`));
    } else d.append(el('h2', 'er-win', 'Das Spiel ist vorbei'));
    const ol = el('ol', 'wi-scores er-final');
    for (const id of standings(s)) {
      const li = el('li');
      li.style.setProperty('--c', hex(this.seatOf(id)));
      if (s.out.includes(id)) li.classList.add('out');
      li.append(el('span', 'pname', id === this.me() ? `${this.nameOf(id)} (du)` : this.nameOf(id)));
      if (id === w) li.append(el('span', 'tag ok', 'Sieger'));
      li.append(el('b', '', euro(s.scores[id] ?? 0)));
      ol.append(li);
    }
    d.append(ol);
    const row = el('div', 'row');
    if (this.game.isHost()) {
      if (this.opts.start) row.append(this.btn('Neue Runde [G]', () => this.opts.start?.(), 'big'));
      else row.append(el('span', 'note', 'Mit G in der Lobby startest du eine neue Runde.'));
    } else row.append(el('span', 'note', `${this.opts.hostName?.() ?? 'Der Host'} kann eine neue Runde starten.`));
    row.append(this.btn('Schließen', () => this.close(), 'ghost'));
    d.append(row);
  }
}
