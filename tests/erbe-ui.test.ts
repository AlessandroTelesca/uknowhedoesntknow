import { describe, expect, it } from 'vitest';
import { ERBE } from '../src/config';
import { INTRO_KO, KO_WIN, renderSay } from '../src/game/erbe/lines';
import type { ErbeState } from '../src/game/erbe/types';
import {
  actorOf,
  canJolly,
  canPass,
  cluePoints,
  digitOf,
  duellLastText,
  duellLeft,
  euro,
  formatClock,
  formatCountdown,
  joinNames,
  keyAction,
  kopfLeft,
  canReady,
  KO_RULE,
  missingReady,
  ruleLines,
  TIE_RULE,
  kopfOutText,
  kopfWinText,
  maskCells,
  mayTakeFocus,
  opponents,
  resultText,
  resultTextFor,
  ruleText,
  screenOf,
  standings,
  stageTitle,
  triedBy,
  typingNow,
  readyMark,
  watchText,
} from '../src/game/erbe/ui';

const base = (over: Partial<ErbeState> = {}): ErbeState => ({
  phase: 'fehler',
  step: 'ask',
  round: 1,
  undo: 0,
  players: ['a', 'b', 'c', 'd'],
  names: { a: 'Anna', b: 'Ben', c: 'Cem', d: 'Dora' },
  out: [],
  scores: { a: 10000, b: 25000, c: 25000, d: 0 },
  turn: 'a',
  deadline: null,
  ready: [],
  risk: null,
  cut: null,
  q: { id: 'x', kind: 'fehler', cat: '', text: 'Phrase', clues: [], opts: [], mask: '', at: 0, tried: [] },
  reveal: null,
  warm: { turns: 0, errors: {}, row: {}, picks: [] },
  warmLeft: [],
  kopf: null,
  triell: null,
  triellDone: false,
  duell: null,
  winner: null,
  used: [],
  rng: 1,
  says: [],
  sayN: 0,
  ...over,
});

const q = (over: Partial<NonNullable<ErbeState['q']>>): ErbeState['q'] => ({ ...base().q!, ...over });

const kopf = (over: Partial<NonNullable<ErbeState['kopf']>> = {}): NonNullable<ErbeState['kopf']> => ({
  kind: 'warm',
  first: 'a',
  second: 'b',
  left: { a: 45000, b: 45000 },
  runner: 'a',
  since: 1000,
  order: [],
  len: 5,
  miss: 0,
  last: null,
  result: null,
  ...over,
});

const tiles = [
  { cat: 'Film', value: 10000, used: false, imp: false },
  { cat: 'Sport', value: 15000, used: true, imp: false },
  { cat: 'Überraschung', value: 0, used: false, imp: true },
];

const triell = (mode: 'tile' | 'count' | 'answer'): NonNullable<ErbeState['triell']> => ({
  tiles,
  chooser: 'a',
  mode,
  tile: null,
  value: 20000,
  imp: false,
  topic: 'Geografie',
  cnt: 0,
  passed: [],
  after: null,
});

describe('euro / countdown / clock formatting', () => {
  it('writes euros with German thousands separators', () => {
    expect(euro(12500)).toBe('12.500 €');
    expect(euro(0)).toBe('0 €');
    expect(euro(1000000)).toBe('1.000.000 €');
  });
  it('never prints NaN', () => {
    expect(euro(NaN)).toBe('0 €');
    expect(euro(undefined)).toBe('0 €');
  });
  it('counts whole seconds down, rounding up, never below 0', () => {
    expect(formatCountdown(10_000, 0)).toBe('10 s');
    expect(formatCountdown(10_000, 8_500)).toBe('2 s');
    expect(formatCountdown(10_000, 20_000)).toBe('0 s');
    expect(formatCountdown(125_000, 0)).toBe('2:05');
  });
  it('shows nothing without a deadline', () => {
    expect(formatCountdown(null, 0)).toBe('');
    expect(formatCountdown(undefined, 0)).toBe('');
    expect(formatCountdown(NaN, 0)).toBe('');
  });
  it('formats chess clocks with tenths', () => {
    expect(formatClock(44_321)).toBe('44,3 s');
    expect(formatClock(0)).toBe('0,0 s');
    expect(formatClock(-5)).toBe('0,0 s');
    expect(formatClock(9_999)).toBe('9,9 s');
    expect(formatClock(75_000)).toBe('1:15');
    expect(formatClock(NaN)).toBe('0,0 s');
  });
});

describe('mask and names', () => {
  it('turns the mask into letter boxes', () => {
    expect(maskCells('B_U_M')).toEqual([
      { ch: 'B', hidden: false },
      { ch: '', hidden: true },
      { ch: 'U', hidden: false },
      { ch: '', hidden: true },
      { ch: 'M', hidden: false },
    ]);
    expect(maskCells('')).toEqual([]);
  });
  it('lists names the German way', () => {
    expect(joinNames([])).toBe('');
    expect(joinNames(['Anna'])).toBe('Anna');
    expect(joinNames(['Anna', 'Ben'])).toBe('Anna und Ben');
    expect(joinNames(['Anna', 'Ben', 'Cem'])).toBe('Anna, Ben und Cem');
  });
  it('knows a title for every stage', () => {
    expect(stageTitle(base({ phase: 'hinweise' }))).toBe('1, 2, 3 … das ist es!');
    expect(stageTitle(null)).toBe('Das Erbe');
  });
  it('has a rule text for the stages that need one', () => {
    for (const p of ['fehler', 'hinweise', 'jahre', 'schlag', 'kopf', 'triell', 'duell'] as const) expect(ruleText(p).length).toBeGreaterThan(10);
    expect(ruleText('hinweise')).toContain('10.000 €');
  });
  it('explains every stage in a few lines, with the numbers of the config', () => {
    for (const p of ['fehler', 'hinweise', 'jahre', 'schlag', 'kopf', 'triell', 'duell'] as const) {
      const lines = ruleLines(p);
      expect(lines.length, p).toBeGreaterThanOrEqual(3);
      expect(lines.length, p).toBeLessThanOrEqual(5);
      for (const l of lines) expect(l, p).not.toMatch(/undefined|NaN|\[object/);
      // Long enough to explain, short enough for a laptop screen.
      expect(lines.join(' ').length, p).toBeGreaterThan(200);
      expect(lines.join(' ').length, p).toBeLessThan(700);
    }
    expect(ruleText('fehler')).toContain(`${Math.round(ERBE.fehlerAnswerMs / 1000)} Sekunden`);
    expect(ruleText('fehler')).toContain('5.000 €');
    expect(ruleText('jahre')).toContain(`${ERBE.jahreSpread} Jahre`);
    expect(ruleText('duell')).toContain(`${Math.round(ERBE.duellClockMs / 1000)} Sekunden`);
    expect(ruleText('triell')).toContain('60.000 €');
    expect(ruleText('kopf')).toContain(`${Math.round(ERBE.kopfClockMs / 1000)} Sekunden`);
    expect(ruleText('kopf')).toContain('Tab');
  });
  it('the Kopf an Kopf rule says what is true for its kind: money, knockout or tiebreak', () => {
    const warm = ruleLines('kopf', 'warm').join(' ');
    expect(warm).toContain('Hälfte');
    expect(warm).not.toContain(KO_RULE);
    const ko = ruleLines('kopf', 'ko').join(' ');
    expect(ko).toContain(KO_RULE);
    expect(ko).not.toContain('Hälfte');
    const tie = ruleLines('kopf', 'tie').join(' ');
    expect(tie).toContain(TIE_RULE);
    expect(tie).toContain(`${Math.round(ERBE.kopfTieClockMs / 1000)} Sekunden`);
    expect(tie).not.toContain(`${Math.round(ERBE.kopfClockMs / 1000)} Sekunden`);
    expect(ruleLines('risk')).toEqual([]);
  });
});

describe('clocks', () => {
  it('runs only the runner\'s chess clock, from `since`', () => {
    const s = base({ phase: 'kopf', kopf: kopf() });
    expect(kopfLeft(s, 'a', 4000)).toBe(42000);
    expect(kopfLeft(s, 'b', 4000)).toBe(45000);
  });
  it('freezes the clocks outside the ask step and never goes negative', () => {
    expect(kopfLeft(base({ phase: 'kopf', step: 'reveal', kopf: kopf() }), 'a', 9000)).toBe(45000);
    expect(kopfLeft(base({ phase: 'kopf', kopf: kopf() }), 'a', 999_999)).toBe(0);
    expect(kopfLeft(base(), 'a', 0)).toBe(0);
  });
  it('runs the Duell clock', () => {
    const d = { first: 'a', second: 'b', holder: 'a', jolly: null, steal: false, left: 100000, since: 5000, last: null };
    expect(duellLeft(base({ phase: 'duell', duell: d }), 15000)).toBe(90000);
    expect(duellLeft(base({ phase: 'duell', step: 'reveal', duell: d }), 15000)).toBe(100000);
    expect(duellLeft(base(), 0)).toBe(0);
  });
  it('picks the clue prize', () => {
    expect(cluePoints(0)).toBeNull();
    expect(cluePoints(1)).toBe(ERBE.hinweisePoints[0]);
    expect(cluePoints(3)).toBe(ERBE.hinweisePoints[2]);
    expect(cluePoints(9)).toBe(ERBE.hinweisePoints[2]);
  });
});

describe('screenOf', () => {
  it('maps every phase and step to a screen', () => {
    expect(screenOf(null)).toBe('generic');
    expect(screenOf(base())).toBe('fehler');
    expect(screenOf(base({ step: 'reveal' }))).toBe('fehler');
    expect(screenOf(base({ step: 'intro' }))).toBe('intro');
    expect(screenOf(base({ phase: 'hinweise' }))).toBe('hinweise');
    expect(screenOf(base({ phase: 'jahre' }))).toBe('jahre');
    expect(screenOf(base({ phase: 'schlag' }))).toBe('schlag');
    expect(screenOf(base({ phase: 'risk' }))).toBe('risk');
    expect(screenOf(base({ phase: 'cut', step: 'reveal' }))).toBe('cut');
    expect(screenOf(base({ phase: 'done', step: 'reveal' }))).toBe('done');
  });
  it('splits the Triell by mode and the Kopf an Kopf by data', () => {
    expect(screenOf(base({ phase: 'triell', triell: triell('tile') }))).toBe('triell-tile');
    expect(screenOf(base({ phase: 'triell', triell: triell('count') }))).toBe('triell-count');
    expect(screenOf(base({ phase: 'triell', triell: triell('answer') }))).toBe('triell-answer');
    expect(screenOf(base({ phase: 'triell', step: 'reveal', triell: triell('answer') }))).toBe('triell-reveal');
    expect(screenOf(base({ phase: 'triell', step: 'intro', triell: null }))).toBe('intro');
    expect(screenOf(base({ phase: 'triell', triell: null }))).toBe('generic');
    expect(screenOf(base({ phase: 'kopf', step: 'intro', kopf: kopf() }))).toBe('kopf');
    expect(screenOf(base({ phase: 'kopf', kopf: null }))).toBe('generic');
  });
  it('falls back to generic when the data of a stage is missing', () => {
    expect(screenOf(base({ q: null }))).toBe('generic');
    expect(screenOf(base({ phase: 'duell', duell: null }))).toBe('generic');
    expect(screenOf(base({ phase: 'duell', step: 'intro', duell: null }))).toBe('intro');
    expect(screenOf(base({ phase: 'bogus' as never }))).toBe('generic');
  });
});

describe('who types and who may act', () => {
  it('lets only the actor type, only in typing stages, only while asking', () => {
    expect(typingNow(base(), 'a')).toBe(true);
    expect(typingNow(base(), 'b')).toBe(false);
    expect(typingNow(base({ step: 'reveal' }), 'a')).toBe(false);
    expect(typingNow(base({ phase: 'jahre' }), 'a')).toBe(false);
    expect(typingNow(base({ phase: 'hinweise' }), 'a')).toBe(true);
    expect(typingNow(base({ out: ['a'] }), 'a')).toBe(false);
    expect(typingNow(null, 'a')).toBe(false);
  });
  it('uses the runner of the clock in the Kopf an Kopf', () => {
    const s = base({ phase: 'kopf', turn: null, kopf: kopf({ runner: 'b' }) });
    expect(actorOf(s)).toBe('b');
    expect(typingNow(s, 'b')).toBe(true);
    expect(typingNow(s, 'a')).toBe(false);
  });
  it('types in the Duell, not while the Triell question is answered by option', () => {
    const d = { first: 'a', second: 'b', holder: 'a', jolly: 'a', steal: false, left: 1, since: 0, last: null };
    expect(typingNow(base({ phase: 'duell', duell: d }), 'a')).toBe(true);
    expect(typingNow(base({ phase: 'triell', triell: triell('answer') }), 'a')).toBe(false);
  });
  it('lets only the runner of the clock pass, while a word is up', () => {
    const s = base({ phase: 'kopf', turn: null, kopf: kopf({ runner: 'b' }) });
    expect(canPass(s, 'b')).toBe(true);
    expect(canPass(s, 'a')).toBe(false);
    expect(canPass({ ...s, step: 'reveal' }, 'b')).toBe(false);
    expect(canPass({ ...s, step: 'intro' }, 'b')).toBe(false);
    expect(canPass({ ...s, q: null }, 'b')).toBe(false);
    expect(canPass({ ...s, out: ['b'] }, 'b')).toBe(false);
    expect(canPass(base(), 'a')).toBe(false);
    expect(canPass(null, 'a')).toBe(false);
  });
  it('allows the Jolly only for its owner on a fresh question', () => {
    const d = { first: 'a', second: 'b', holder: 'a', jolly: 'a', steal: false, left: 1, since: 0, last: null };
    expect(canJolly(base({ phase: 'duell', duell: d }), 'a')).toBe(true);
    expect(canJolly(base({ phase: 'duell', duell: d }), 'b')).toBe(false);
    expect(canJolly(base({ phase: 'duell', duell: { ...d, steal: true } }), 'a')).toBe(false);
    expect(canJolly(base({ phase: 'duell', duell: { ...d, jolly: null } }), 'a')).toBe(false);
    expect(canJolly(base({ phase: 'duell', turn: 'b', duell: d }), 'a')).toBe(false);
    expect(canJolly(base({ phase: 'duell', step: 'reveal', duell: d }), 'a')).toBe(false);
    expect(canJolly(null, 'a')).toBe(false);
  });
  it('lists the opponents to choose from', () => {
    expect(opponents(base({ out: ['c'] }), 'a')).toEqual(['b', 'd']);
    expect(opponents(base({ players: ['a'] }), 'a')).toEqual([]);
  });
  it('ranks by Erbe, ties in table order', () => {
    expect(standings(base())).toEqual(['b', 'c', 'a', 'd']);
  });
});

describe('keys', () => {
  it('reads digits from the top row and the numpad', () => {
    expect(digitOf('Digit3')).toBe(3);
    expect(digitOf('Numpad9')).toBe(9);
    expect(digitOf('KeyJ')).toBeNull();
    expect(digitOf('Digit10')).toBeNull();
  });
  it('picks a year with 1 to 4, only on my turn', () => {
    const s = base({ phase: 'jahre', q: q({ opts: ['1900', '1910', '1920', '1930'] }) });
    expect(keyAction(s, 'a', 'Digit3')).toEqual({ k: 'pick', i: 2 });
    expect(keyAction(s, 'a', 'Digit5')).toBeNull();
    expect(keyAction(s, 'b', 'Digit3')).toBeNull();
    expect(keyAction({ ...s, step: 'reveal' }, 'a', 'Digit3')).toBeNull();
  });
  it('ignores digits in typing stages', () => {
    expect(keyAction(base(), 'a', 'Digit1')).toBeNull();
  });
  it('skips taken Stromschlag options', () => {
    const s = base({ phase: 'schlag', q: q({ opts: Array.from({ length: 9 }, (_, i) => `o${i}`) }), warm: { turns: 1, errors: {}, row: {}, picks: [{ i: 0, by: 'b' }] } });
    expect(keyAction(s, 'a', 'Digit1')).toBeNull();
    expect(keyAction(s, 'a', 'Digit9')).toEqual({ k: 'pick', i: 8 });
  });
  it('skips options already tried in the Triell', () => {
    const s = base({ phase: 'triell', triell: triell('answer'), q: q({ opts: ['a', 'b', 'c', 'd'], tried: [1] }) });
    expect(keyAction(s, 'a', 'Digit2')).toBeNull();
    expect(keyAction(s, 'a', 'Digit4')).toEqual({ k: 'pick', i: 3 });
  });
  it('picks tiles that are not used, and the Überraschung count with 2, 3, 4', () => {
    const t = base({ phase: 'triell', triell: triell('tile') });
    expect(keyAction(t, 'a', 'Digit1')).toEqual({ k: 'tile', i: 0 });
    expect(keyAction(t, 'a', 'Digit2')).toBeNull();
    expect(keyAction(t, 'a', 'Digit3')).toEqual({ k: 'tile', i: 2 });
    expect(keyAction(t, 'a', 'Digit6')).toBeNull();
    const c = base({ phase: 'triell', triell: triell('count') });
    expect(keyAction(c, 'a', 'Digit1')).toBeNull();
    expect(keyAction(c, 'a', 'Digit4')).toEqual({ k: 'count', n: 4 });
  });
  it('chooses an opponent by number, never oneself or the eliminated', () => {
    const s = base({ phase: 'risk', turn: 'a', risk: 'a', out: ['b'] });
    expect(keyAction(s, 'a', 'Digit1')).toEqual({ k: 'opponent', id: 'c' });
    expect(keyAction(s, 'a', 'Digit2')).toEqual({ k: 'opponent', id: 'd' });
    expect(keyAction(s, 'a', 'Digit3')).toBeNull();
    expect(keyAction(s, 'c', 'Digit1')).toBeNull();
  });
  it('chooses among seven opponents with the keys 1 to 7 (eight players), also on the numpad', () => {
    const players = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const s = base({ phase: 'risk', turn: 'a', risk: 'a', players, names: {}, scores: {} });
    expect(opponents(s, 'a')).toEqual(['b', 'c', 'd', 'e', 'f', 'g', 'h']);
    for (let d = 1; d <= 7; d++) expect(keyAction(s, 'a', `Digit${d}`)).toEqual({ k: 'opponent', id: players[d] });
    expect(keyAction(s, 'a', 'Numpad7')).toEqual({ k: 'opponent', id: 'h' });
    expect(keyAction(s, 'a', 'Digit8')).toBeNull();
    // Somebody already out is skipped.
    const t = { ...s, out: ['c'] };
    expect(keyAction(t, 'a', 'Digit2')).toEqual({ k: 'opponent', id: 'd' });
    expect(keyAction(t, 'a', 'Digit7')).toBeNull();
  });
  it('has no key for the Joker (the answer box has the focus, a letter would be typed)', () => {
    const d = { first: 'a', second: 'b', holder: 'a', jolly: 'a', steal: false, left: 1, since: 0, last: null };
    const s = base({ phase: 'duell', duell: d });
    expect(canJolly(s, 'a')).toBe(true);
    expect(keyAction(s, 'a', 'KeyJ')).toBeNull();
  });
  it('ignores everything for spectators, the eliminated and no state', () => {
    const s = base({ phase: 'jahre', q: q({ opts: ['1', '2', '3', '4'] }), out: ['a'] });
    expect(keyAction(s, 'a', 'Digit1')).toBeNull();
    expect(keyAction(s, 'zz', 'Digit1')).toBeNull();
    expect(keyAction(null, 'a', 'Digit1')).toBeNull();
  });
});

describe('resultText', () => {
  const rev = (over: Partial<NonNullable<ErbeState['reveal']>>): ErbeState['reveal'] => ({
    who: 'a', ok: true, timeout: false, given: '', answer: '', full: '', pick: null, right: null, gain: 5000, gains: {}, ...over,
  });
  it('says what happened', () => {
    expect(resultText(base({ reveal: rev({}) }), 'Anna', false)).toEqual({ tone: 'good', text: 'Anna hat es richtig: +5.000 €' });
    expect(resultText(base({ reveal: rev({}) }), 'Anna', true).text).toBe('Du hast es richtig: +5.000 €');
    expect(resultText(base({ reveal: rev({ ok: false, gain: 0 }) }), 'Anna', false)).toEqual({ tone: 'bad', text: 'Anna liegt falsch' });
    expect(resultText(base({ reveal: rev({ ok: false, gain: 0 }) }), 'Anna', true).text).toBe('Du liegst falsch');
    expect(resultText(base({ reveal: rev({ ok: false, timeout: true, who: null }) }), null, false).text).toBe('Die Zeit ist um');
    expect(resultText(base(), null, false).text).toBe('');
  });
  it('calls a safe Stromschlag pick safe, not right', () => {
    const s = base({ phase: 'schlag', reveal: rev({ gain: 0 }) });
    expect(resultText(s, 'Mo', false)).toEqual({ tone: 'good', text: 'Mo ist sicher' });
    expect(resultText(s, 'Mo', true).text).toBe('Du bist sicher');
    expect(resultText({ ...s, reveal: rev({ ok: false, gain: 0, timeout: true }) }, 'Mo', false).text).toBe('Mo: die Zeit ist um');
  });
  it('writes the player name, never the id', () => {
    const s = base({ names: { a: 'Anna', 'wj8aeyBLBOfAvfRECDi0': 'Ben' }, reveal: rev({ who: 'wj8aeyBLBOfAvfRECDi0' }) });
    expect(resultTextFor(s, 'a').text).toBe('Ben hat es richtig: +5.000 €');
    expect(resultTextFor({ ...s, reveal: rev({ who: 'wj8aeyBLBOfAvfRECDi0', ok: false, gain: 0 }) }, 'a').text).toBe('Ben liegt falsch');
    expect(resultTextFor({ ...s, reveal: rev({ who: 'a' }) }, 'a').text).toBe('Du hast es richtig: +5.000 €');
    expect(resultTextFor({ ...s, reveal: rev({ ok: false, timeout: true, who: null }) }, 'a').text).toBe('Die Zeit ist um');
  });
});

describe('texts from the browser test', () => {
  it('triedBy leaves out the player about to answer', () => {
    const t = { ...triell('answer'), passed: ['b', 'a'] };
    expect(triedBy(base({ phase: 'triell', turn: 'a', triell: t }))).toEqual(['b']);
    expect(triedBy(base({ phase: 'triell', turn: 'a', step: 'reveal', triell: t }))).toEqual(['b', 'a']);
    expect(triedBy(base({ phase: 'triell', triell: null }))).toEqual([]);
  });
  it('kopfWinText names the share taken from the loser, not the bonus', () => {
    const bonus = ERBE.kopfBonus;
    expect(kopfWinText(5000 + bonus, true, 'Ente', 'Mo')).toBe(`Du gewinnst ${euro(5000 + bonus)} (5.000 € von Mo)`);
    expect(kopfWinText(5000 + bonus, false, 'Ente', 'Mo')).toBe(`Ente gewinnt ${euro(5000 + bonus)} (5.000 € von Mo)`);
    expect(kopfWinText(bonus, false, 'Ente', 'Mo')).toBe(`Ente gewinnt ${euro(bonus)}`);
  });
  it('kopfOutText says who is out and names no money', () => {
    expect(kopfOutText('winner', 'Ente', 'Mo')).toBe('Du bist weiter, Mo ist raus');
    expect(kopfOutText('loser', 'Ente', 'Mo')).toBe('Du bist raus, Ente ist weiter');
    expect(kopfOutText('other', 'Ente', 'Mo')).toBe('Mo ist raus, Ente ist weiter');
    for (const w of ['winner', 'loser', 'other'] as const) expect(kopfOutText(w, 'Ente', 'Mo')).not.toMatch(/€/);
  });
  it('the knockout Kopf an Kopf has its own presenter lines: the loser is out, no money, no tiebreak talk', () => {
    for (let v = 0; v < KO_WIN.length * 2; v++) {
      const r = renderSay({ seq: 1, kind: 'kopfWin', args: { winner: 'Anna', loser: 'Ben', amount: 0, out: 1 }, v });
      expect(r.text, `#${v}`).toMatch(/Anna/);
      expect(r.text, `#${v}`).toMatch(/Ben/);
      expect(r.text, `#${v}`).toMatch(/aus|raus|weiter|bleibt/);
      expect(r.text, `#${v}`).not.toMatch(/€|Stechen/);
      const intro = renderSay({ seq: 1, kind: 'intro', args: { game: 'kopf', ko: 1 }, v });
      expect(intro.text, `#${v}`).toMatch(/aus|raus|gehen/);
      expect(intro.text, `#${v}`).not.toMatch(/Hälfte/);
    }
    expect(KO_WIN.length).toBeGreaterThanOrEqual(4);
    expect(INTRO_KO.length).toBeGreaterThanOrEqual(4);
    // Without the flag the old money lines stay.
    expect(renderSay({ seq: 1, kind: 'kopfWin', args: { winner: 'Anna', loser: 'Ben', amount: 8000 }, v: 0 }).text).toContain('8.000 €');
    expect(ruleText('kopf')).not.toContain(KO_RULE);
  });
  it('duellLastText shows the right answer first, then who got it wrong', () => {
    expect(duellLastText({ q: 'Welches Gas?', answer: 'Kohlenmonoxid', ok: false }, 'Deniz')).toBe('Zuletzt: Welches Gas? Richtig: Kohlenmonoxid – Deniz lag falsch');
    expect(duellLastText({ q: 'F', answer: 'A', ok: true }, 'Deniz')).toBe('Zuletzt: F Richtig: A – Deniz hatte recht');
  });
});

describe('mayTakeFocus', () => {
  const field = (tagName: string, inMenu = false, isContentEditable = false) => ({
    tagName,
    isContentEditable,
    closest: (sel: string) => (inMenu && sel === '.pause' ? {} : null),
  });
  it('takes the focus when nothing or something harmless has it', () => {
    expect(mayTakeFocus(null, false)).toBe(true);
    expect(mayTakeFocus(undefined, false)).toBe(true);
    expect(mayTakeFocus(field('BODY'), false)).toBe(true);
    expect(mayTakeFocus(field('BUTTON'), false)).toBe(true);
    expect(mayTakeFocus({}, false)).toBe(true);
  });
  it('leaves a text field of someone else alone', () => {
    expect(mayTakeFocus(field('INPUT'), false)).toBe(false);
    expect(mayTakeFocus(field('input'), false)).toBe(false);
    expect(mayTakeFocus(field('TEXTAREA'), false)).toBe(false);
    expect(mayTakeFocus(field('DIV', false, true), false)).toBe(false);
  });
  it('leaves the open Esc menu alone, buttons included', () => {
    expect(mayTakeFocus(field('BUTTON', true), false)).toBe(false);
    expect(mayTakeFocus(field('INPUT', true), false)).toBe(false);
  });
  it('the own answer box and bar are always fine', () => {
    expect(mayTakeFocus(field('INPUT'), true)).toBe(true);
  });
});

describe('"Bereit" in the intro', () => {
  const intro = (over: Partial<ErbeState> = {}) => base({ step: 'intro', turn: null, q: null, warm: null, ...over });

  it('asks the players of the stage: everybody in a warm-up, the two of a Kopf an Kopf', () => {
    expect(canReady(intro(), 'a')).toBe(true);
    expect(canReady(intro({ out: ['a'] }), 'a')).toBe(false);
    expect(canReady(intro(), 'stranger')).toBe(false);
    const k = intro({ phase: 'kopf', kopf: kopf() });
    expect(canReady(k, 'a')).toBe(true);
    expect(canReady(k, 'c')).toBe(false);
    expect(missingReady(k)).toEqual(['a', 'b']);
  });
  it('is done once pressed, and never outside an intro or after the end', () => {
    expect(canReady(intro({ ready: ['a'] }), 'a')).toBe(false);
    expect(missingReady(intro({ ready: ['a', 'c'] }))).toEqual(['b', 'd']);
    expect(canReady(base({ step: 'ask' }), 'a')).toBe(false);
    expect(canReady(intro({ phase: 'done' }), 'a')).toBe(false);
    expect(canReady(null, 'a')).toBe(false);
    // An old state without the list reads as empty.
    expect(missingReady(intro({ ready: undefined as never }))).toEqual(['a', 'b', 'c', 'd']);
  });
  it('Enter, the numpad Enter and Space press it; other keys, and a player who is ready, do not', () => {
    const s = intro();
    for (const code of ['Enter', 'NumpadEnter', 'Space']) expect(keyAction(s, 'a', code)).toEqual({ k: 'ready' });
    expect(keyAction(s, 'a', 'Digit1')).toBeNull();
    expect(keyAction(s, 'a', 'KeyA')).toBeNull();
    expect(keyAction(intro({ ready: ['a'] }), 'a', 'Enter')).toBeNull();
    expect(keyAction(s, 'stranger', 'Enter')).toBeNull();
    expect(keyAction(base({ step: 'ask' }), 'a', 'Enter')).toBeNull();
    // The digit keys of the stage are not there yet during an intro.
    expect(keyAction(intro({ phase: 'jahre' }), 'a', 'Digit1')).toBeNull();
  });
  it('no countdown is needed: the intro is not an asking step, so the typing and the clock logic leave it alone', () => {
    expect(typingNow(intro(), 'a')).toBe(false);
    expect(screenOf(intro())).toBe('intro');
  });
});

describe('spectator note and ready chips', () => {
  it('names the spectator note for spectators and eliminated players only', () => {
    const s = base({ players: ['a', 'b', 'c'], out: ['c'] });
    expect(watchText(s, 'a')).toBe('');
    expect(watchText(s, 'c')).toBe('Du bist ausgeschieden und schaust zu.');
    expect(watchText(s, 'z')).toBe('Du schaust zu.');
  });
  it('marks a missing player with a visible hollow circle, not an ellipsis', () => {
    expect(readyMark(true)).toBe('✓');
    expect(readyMark(false)).toBe('○');
  });
});
