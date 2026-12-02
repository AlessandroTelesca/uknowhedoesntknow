import { describe, expect, it } from 'vitest';
import { ERBE, SCHAFFNER } from '../src/config';
import { germanVoices } from '../src/audio/speechVoice';
import { formatEuro, formatNumber, GAMES, INTRO_VARIANTS, KINDS, parseOptions, renderSay, VARIANTS, type Say } from '../src/game/erbe/lines';
import {
  MAX_CHUNK,
  pickVoice,
  Presenter,
  presenterGain,
  splitSpeech,
  utteranceVolume,
  type SpeechSynthesisLike,
  type UtteranceLike,
  type VoiceLike,
} from '../src/game/erbe/presenter';

// ---------------------------------------------------------------------------------------------
// lines.ts
// ---------------------------------------------------------------------------------------------

const FULL_ARGS: Record<string, string | number> = {
  player: 'Anna',
  opponent: 'Ben',
  winner: 'Anna',
  loser: 'Ben',
  leader: 'Cem',
  players: 'Anna|Ben',
  amount: 12500,
  value: 20000,
  answer: 'Rom',
  topic: 'Flüsse',
  q: 'Wie heißt die Hauptstadt von Italien?',
  opts: 'Rom|Mailand|Turin|Neapel',
  game: 'duell',
};
const say = (kind: string, args: Record<string, string | number> = {}, v = 0, seq = 1): Say => ({ seq, kind, args, v });
const BAD = /undefined|NaN|null|\[object/;

/** Every (kind, variant) pair, intro per game. */
function allVariants(): { kind: string; args: Record<string, string | number>; v: number }[] {
  const out: { kind: string; args: Record<string, string | number>; v: number }[] = [];
  for (const [kind, list] of Object.entries(VARIANTS)) for (let v = 0; v < list.length; v++) out.push({ kind, args: FULL_ARGS, v });
  for (const g of GAMES) for (let v = 0; v < INTRO_VARIANTS[g].length; v++) out.push({ kind: 'intro', args: { game: g }, v });
  return out;
}

describe('erbe lines: coverage', () => {
  it('has at least four variants for every kind but question, and every game has an intro', () => {
    for (const k of KINDS) {
      if (k === 'question' || k === 'intro') continue;
      expect(VARIANTS[k].length, k).toBeGreaterThanOrEqual(4);
    }
    for (const g of GAMES) expect(INTRO_VARIANTS[g].length, g).toBeGreaterThanOrEqual(4);
    expect(KINDS).toContain('question');
    expect(KINDS).toContain('intro');
  });

  it('renders non-empty text and speech for all variants with full args', () => {
    for (const { kind, args, v } of allVariants()) {
      const r = renderSay(say(kind, args, v));
      expect(r.text, `${kind}#${v}`).not.toBe('');
      expect(r.speech, `${kind}#${v}`).not.toBe('');
      expect(r.text).not.toMatch(BAD);
      expect(r.speech).not.toMatch(BAD);
    }
  });

  it('renders every kind without any args and never prints undefined or NaN', () => {
    for (const k of KINDS) {
      if (k === 'question') continue;
      for (let v = 0; v < 6; v++) {
        for (const args of [{}, { game: 'fehler' }, { amount: 'abc', value: NaN, player: '', players: '' }]) {
          const r = renderSay(say(k, args as Record<string, number>, v));
          expect(r.text, `${k}#${v}`).not.toBe('');
          expect(r.text).not.toMatch(BAD);
          expect(r.speech).not.toMatch(BAD);
          // No dangling separators from a missing argument.
          expect(r.text).not.toMatch(/ ,|,,|\(\)|: \.| {2}/);
        }
      }
    }
  });

  it('keeps lines short (about 20 words, rules a little more)', () => {
    for (const { kind, args, v } of allVariants()) {
      const words = renderSay(say(kind, args, v)).text.split(/\s+/).length;
      expect(words, `${kind}#${v}`).toBeLessThanOrEqual(kind === 'intro' ? 50 : 28);
    }
  });

  it('unknown kinds and garbage render as empty strings', () => {
    expect(renderSay(say('nope'))).toEqual({ text: '', speech: '' });
    expect(renderSay({ seq: 1, kind: 'turn', args: undefined as never, v: 0 }).text).not.toMatch(BAD);
    expect(renderSay(null as never)).toEqual({ text: '', speech: '' });
    expect(renderSay(say('constructor'))).toEqual({ text: '', speech: '' });
    expect(renderSay(say('toString'))).toEqual({ text: '', speech: '' });
  });

  it('unknown intro game still says something', () => {
    expect(renderSay(say('intro', { game: 'quatsch' })).text).not.toBe('');
  });

  it('picks the variant from v (modulo, tolerant of odd values)', () => {
    const n = VARIANTS.turn.length;
    const a = renderSay(say('turn', { player: 'Anna' }, 1)).text;
    expect(renderSay(say('turn', { player: 'Anna' }, 1 + n)).text).toBe(a);
    expect(renderSay(say('turn', { player: 'Anna' }, 0)).text).not.toBe(a);
    expect(renderSay(say('turn', { player: 'Anna' }, -1)).text).not.toMatch(BAD);
    expect(renderSay(say('turn', { player: 'Anna' }, NaN)).text).not.toMatch(BAD);
  });

  it('uses proper German characters, not ASCII fallbacks', () => {
    const all = allVariants()
      .map((x) => renderSay(say(x.kind, x.args, x.v)).text)
      .join(' ');
    expect(all).toMatch(/[äöüß]/);
    expect(all).not.toMatch(/\b(fuer|ueber|Gefahr\w*ae|waehl)/i);
  });
});

describe('erbe lines: numbers and amounts', () => {
  it('formats with German thousands separators, independent of ICU', () => {
    expect(formatNumber(0)).toBe('0');
    expect(formatNumber(999)).toBe('999');
    expect(formatNumber(1000)).toBe('1.000');
    expect(formatNumber(10000)).toBe('10.000');
    expect(formatNumber(1234567)).toBe('1.234.567');
    expect(formatNumber(-20000)).toBe('-20.000');
    expect(formatNumber(12.6)).toBe('13');
    expect(formatNumber(NaN)).toBe('');
    expect(formatNumber(10000)).toBe((10000).toLocaleString('de-DE'));
  });

  it('writes € in subtitles and Euro in speech', () => {
    expect(formatEuro(10000)).toBe('10.000 €');
    expect(formatEuro(10000, 'speech')).toBe('10.000 Euro');
    const r = renderSay(say('winner', { player: 'Anna', amount: 125000 }, 1));
    expect(r.text).toContain('125.000 €');
    expect(r.speech).toContain('125.000 Euro');
    expect(r.speech).not.toContain('€');
  });

  it('accepts amounts given as numeric strings', () => {
    expect(renderSay(say('winner', { player: 'Anna', amount: '5000' }, 1)).text).toContain('5.000 €');
  });

  it('correct mentions the amount only when it is above zero', () => {
    for (let v = 0; v < VARIANTS.correct.length; v++) {
      expect(renderSay(say('correct', { player: 'Anna', amount: 3000 }, v)).text, `#${v}`).toContain('3.000 €');
      const none = renderSay(say('correct', { player: 'Anna', amount: 0 }, v)).text;
      expect(none, `#${v}`).not.toMatch(/€|0 /);
      expect(renderSay(say('correct', { player: 'Anna' }, v)).text).not.toMatch(/€/);
    }
  });

  it('kopfWin with amount 0 is a tiebreak: the loser is out, no money named', () => {
    for (let v = 0; v < VARIANTS.kopfWin.length; v++) {
      const r = renderSay(say('kopfWin', { winner: 'Anna', loser: 'Ben', amount: 0 }, v));
      expect(r.text, `#${v}`).not.toMatch(/€/);
      expect(r.text).toMatch(/Anna/);
      expect(r.text).toMatch(/Ben/);
      const paid = renderSay(say('kopfWin', { winner: 'Anna', loser: 'Ben', amount: 8000 }, v));
      expect(paid.text, `#${v}`).toContain('8.000 €');
    }
  });

  it('kopfWin with money: the winner gets the total, the loser loses only the share (amount - kopfBonus)', () => {
    const bonus = ERBE.kopfBonus;
    for (let v = 0; v < VARIANTS.kopfWin.length; v++) {
      for (const mode of ['text', 'speech'] as const) {
        const pick = (r: { text: string; speech: string }) => r[mode];
        const unit = mode === 'text' ? '€' : 'Euro';
        // Loser had 20,000: share 10,000 + bonus 10,000 = 20,000 for the winner.
        const some = pick(renderSay(say('kopfWin', { winner: 'Sascha', loser: 'Mo', amount: 20000 }, v)));
        expect(some, `share#${v}`).toContain(`10.000 ${unit}`);
        expect(some, `share#${v}`).not.toMatch(/nichts/);
        expect(some, `share#${v}`).not.toBe('');
        // Loser had nothing: the whole amount is the bank's bonus, nothing is taken from the loser.
        const none = pick(renderSay(say('kopfWin', { winner: 'Sascha', loser: 'Möwe 18', amount: bonus }, v)));
        expect(none, `zero#${v}`).toContain(`10.000 ${unit}`);
        expect(none, `zero#${v}`).not.toMatch(/von Möwe 18/);
        expect(none, `zero#${v}`).not.toMatch(/wandern von|verliert 10\.000/);
        expect(none, `zero#${v}`).toMatch(/Topf|nichts/);
      }
    }
    // The two screenshot cases, wording pinned.
    expect(renderSay(say('kopfWin', { winner: 'Sascha', loser: 'Möwe 18', amount: bonus }, 0)).text).toBe('Sascha gewinnt das Duell und holt 10.000 € aus dem Topf!');
    expect(renderSay(say('kopfWin', { winner: 'Sascha', loser: 'Mo', amount: 20000 }, 0)).text).toBe('Sascha gewinnt das Duell und holt 20.000 €, davon 10.000 € von Mo!');
    expect(renderSay(say('kopfWin', { winner: 'Sascha', loser: 'Mo', amount: 20000 }, 2)).text).toBe('Das Kopf an Kopf geht an Sascha und bringt 20.000 €, Mo verliert 10.000 €.');
    expect(renderSay(say('kopfWin', { winner: 'Sascha', loser: 'Möwe 18', amount: bonus }, 2)).text).toBe('Das Kopf an Kopf geht an Sascha und bringt 10.000 €, Möwe 18 verliert nichts.');
  });

  it('no double punctuation after an answer that already ends in one', () => {
    for (const kind of ['wrong', 'timeout']) {
      for (let v = 0; v < VARIANTS[kind as 'wrong'].length; v++) {
        for (const [answer, tail] of [
          ['Ach du dickes Ei!', 'Richtig wäre: Ach du dickes Ei!'],
          ['Wer war das?', 'Richtig wäre: Wer war das?'],
          ['Und so weiter…', 'Richtig wäre: Und so weiter…'],
          ['Dr. No.', 'Richtig wäre: Dr. No.'],
          ['Rom', 'Richtig wäre: Rom.'],
        ]) {
          const r = renderSay(say(kind, { player: 'Anna', answer }, v));
          expect(r.text, `${kind}#${v} ${answer}`).toContain(tail);
          expect(r.text, `${kind}#${v} ${answer}`).not.toMatch(/[.!?…]\./);
          expect(r.speech, `${kind}#${v} ${answer}`).not.toMatch(/[.!?]\./);
        }
      }
    }
  });

  it('a topic that ends in a question mark gets no extra period', () => {
    for (const v of [0, 3]) {
      expect(renderSay(say('topic', { player: 'Anna', topic: 'Wer war das?' }, v)).text, `#${v}`).not.toMatch(/[.!?]\./);
    }
  });

  it('a title with a leading article is lower case inside a sentence, capitalised at the start', () => {
    const intro = (game: string, v: number, mode: 'text' | 'speech' = 'text') => renderSay(say('intro', { game }, v))[mode];
    for (const mode of ['text', 'speech'] as const) {
      expect(intro('triell', 3, mode)).toContain('Allora, das Triell!');
      expect(intro('triell', 1, mode)).toContain('Jetzt folgt das Triell:');
      expect(intro('duell', 1, mode)).toContain('Zum Finale: das Duell.');
      expect(intro('duell', 3, mode)).toContain('Und nun das Duell!');
      expect(intro('schlag', 1, mode)).toContain('elektrisch: der Stromschlag!');
      expect(intro('jahre', 1, mode)).toContain('Jetzt kommen die Jahreszahlen:');
      // Sentence start and titles without an article stay as they are.
      expect(intro('triell', 0, mode).startsWith('Das Triell!')).toBe(true);
      expect(intro('duell', 0, mode).startsWith('Das Duell!')).toBe(true);
      expect(intro('schlag', 0, mode).startsWith('Der Stromschlag!')).toBe(true);
      expect(intro('fehler', 0, mode).startsWith('Aus Fehlern lernt man!')).toBe(true);
      expect(intro('kopf', 3, mode)).toContain('Ring frei für Kopf an Kopf!');
    }
    expect(renderSay(say('intro', { game: 'hinweise' }, 1)).text).toContain('Weiter mit 1, 2, 3 … das ist es!');
    // No variant of any intro has a capital article after a comma, colon or a preposition.
    const midCap = /(?:[,:]|\b(?:mit|für|nun|kommt|kommen|folgt|bei|zu|zum)) (?:Das|Der|Die) (?:Triell|Duell|Erbe|Stromschlag|Jahreszahlen)/;
    // (`welcome` names the show itself, "zu Das Erbe", and is left alone.)
    for (const { kind, args, v } of allVariants().filter((x) => x.kind !== 'welcome')) {
      const r = renderSay(say(kind, args, v));
      expect(r.text, `${kind}#${v}`).not.toMatch(midCap);
      expect(r.speech, `${kind}#${v}`).not.toMatch(midCap);
    }
    // The end card: "gewinnt das Erbe".
    expect(renderSay(say('winner', { player: 'Ali', amount: 40000 }, 1)).text).toBe('Ali gewinnt das Erbe und nimmt 40.000 € mit nach Hause! Applaus!');
  });

  it('topic names the value, imprevisto asks for two, three or four answers', () => {
    expect(renderSay(say('topic', { player: 'Anna', topic: 'Flüsse', value: 20000 }, 0)).text).toMatch(/Flüsse.*20\.000 €/);
    for (let v = 0; v < VARIANTS.imprevisto.length; v++) {
      expect(renderSay(say('imprevisto', { player: 'Anna', topic: 'Flüsse' }, v)).text, `#${v}`).toMatch(/zwei, drei oder vier/);
    }
  });

  it('tie lists the names with "und"', () => {
    const r = renderSay(say('tie', { players: 'Anna|Ben|Cem' }, 0));
    expect(r.text).toContain('Anna, Ben und Cem');
  });

  it('wrong and timeout reveal the answer only when given', () => {
    for (const kind of ['wrong', 'timeout']) {
      for (let v = 0; v < VARIANTS[kind as 'wrong'].length; v++) {
        expect(renderSay(say(kind, { player: 'Anna', answer: 'Rom' }, v)).text, `${kind}#${v}`).toContain('Richtig wäre: Rom.');
        expect(renderSay(say(kind, { player: 'Anna', answer: '' }, v)).text, `${kind}#${v}`).not.toMatch(/Richtig wäre/);
      }
    }
  });

  it('winner speaks the Erbe line', () => {
    const r = renderSay(say('winner', { player: 'Anna', amount: 40000 }, 0));
    expect(r.text).toMatch(/Erbe von 40\.000 € mit nach Hause/);
  });

  it('the Hinweise title is spoken as words, written as digits', () => {
    const r = renderSay(say('intro', { game: 'hinweise' }, 0));
    expect(r.text).toContain('1, 2, 3');
    expect(r.speech).toContain('Eins, zwei, drei');
    expect(r.speech).not.toContain('…');
  });
});

describe('erbe lines: questions', () => {
  it('reads the question verbatim, options as A: …, B: …', () => {
    const r = renderSay(say('question', { q: 'Wie heißt die Hauptstadt von Italien?', opts: 'Rom|Mailand|Turin|Neapel' }, 5));
    expect(r.speech).toBe('Wie heißt die Hauptstadt von Italien? A: Rom, B: Mailand, C: Turin, D: Neapel');
    expect(r.text).toBe('Wie heißt die Hauptstadt von Italien? A: Rom · B: Mailand · C: Turin · D: Neapel');
  });

  it('is the same for every v (no variants) and works without options', () => {
    const q = { q: 'Wer schrieb die Göttliche Komödie?' };
    const a = renderSay(say('question', q, 0));
    expect(renderSay(say('question', q, 7))).toEqual(a);
    expect(a).toEqual({ text: q.q, speech: q.q });
  });

  it('puts a full stop after a question without punctuation when options follow', () => {
    expect(renderSay(say('question', { q: 'Ergänze den Titel', opts: 'a|b' })).speech).toBe('Ergänze den Titel. A: a, B: b');
  });

  it('copes with a missing question and drops empty options', () => {
    expect(renderSay(say('question', {}))).toEqual({ text: '', speech: '' });
    expect(parseOptions('a||b| ')).toEqual(['a', 'b']);
    expect(parseOptions(undefined)).toEqual([]);
    expect(renderSay(say('question', { q: 'X?', opts: '' })).text).toBe('X?');
  });
});

// ---------------------------------------------------------------------------------------------
// presenter.ts
// ---------------------------------------------------------------------------------------------

class FakeUtterance implements UtteranceLike {
  lang = '';
  voice: VoiceLike | null = null;
  rate = 1;
  pitch = 1;
  volume = 1;
  onend: ((ev?: unknown) => void) | null = null;
  onerror: ((ev?: unknown) => void) | null = null;
  constructor(public text: string) {}
}

class FakeSynth implements SpeechSynthesisLike {
  voices: VoiceLike[] = [];
  spoken: FakeUtterance[] = [];
  cancels = 0;
  listeners: (() => void)[] = [];
  /** The utterance currently playing (not yet ended). */
  playing: FakeUtterance | null = null;
  speak(u: UtteranceLike): void {
    this.playing = u as FakeUtterance;
    this.spoken.push(u as FakeUtterance);
  }
  cancel(): void {
    this.cancels++;
    this.playing = null;
  }
  getVoices(): readonly VoiceLike[] {
    return this.voices;
  }
  addEventListener(_t: 'voiceschanged', fn: () => void): void {
    this.listeners.push(fn);
  }
  removeEventListener(_t: 'voiceschanged', fn: () => void): void {
    this.listeners = this.listeners.filter((l) => l !== fn);
  }
  /** Ends the playing utterance the way a browser does. */
  end(): void {
    const u = this.playing;
    this.playing = null;
    u?.onend?.();
  }
  fail(): void {
    const u = this.playing;
    this.playing = null;
    u?.onerror?.({ error: 'synthesis-failed' });
  }
  texts(): string[] {
    return this.spoken.map((u) => u.text);
  }
}

function setup(over: { volume?: () => number; important?: boolean; voices?: VoiceLike[]; preferredVoice?: () => string } = {}) {
  const synth = new FakeSynth();
  synth.voices = over.voices ?? [];
  const timers = new Map<number, () => void>();
  let nextTimer = 1;
  const p = new Presenter({
    volume: over.volume ?? (() => 0.8),
    important: over.important,
    preferredVoice: over.preferredVoice,
    synth,
    Utterance: FakeUtterance,
    setTimeout: (fn) => {
      timers.set(nextTimer, fn);
      return nextTimer++;
    },
    clearTimeout: (h) => void timers.delete(h as number),
  });
  return { p, synth, timers };
}

const Q = (seq: number, q = 'Frage?'): Say => say('question', { q }, 0, seq);
const T = (seq: number, player = 'Anna'): Say => say('turn', { player }, 0, seq);

describe('presenter: dedupe', () => {
  it('speaks a say once, however often the state is re-published', () => {
    const { p, synth } = setup();
    const says = [T(1)];
    for (let i = 0; i < 5; i++) p.feed(1, 0, says);
    expect(synth.spoken).toHaveLength(1);
    synth.end();
    p.feed(1, 0, says); // heartbeat after the line ended
    p.feed(1, 0, says);
    expect(synth.spoken).toHaveLength(1);
    expect(p.speaking).toBe(false);
  });

  it('speaks new says as they arrive, one after the other', () => {
    const { p, synth } = setup();
    p.feed(1, 0, [T(1)]);
    synth.end();
    p.feed(1, 0, [T(1), T(2, 'Ben')]);
    expect(synth.texts()).toHaveLength(2);
    expect(synth.spoken[1].text).toContain('Ben');
    synth.end();
    p.feed(1, 0, [T(1), T(2, 'Ben'), T(3, 'Cem')]);
    expect(synth.spoken[2].text).toContain('Cem');
  });

  it('on the first feed only the newest say is spoken (joining mid-game, reload)', () => {
    const { p, synth } = setup();
    p.feed(3, 0, [T(4, 'Anna'), T(5, 'Ben'), T(6, 'Cem')]);
    expect(synth.spoken).toHaveLength(1);
    expect(synth.spoken[0].text).toContain('Cem');
    synth.end();
    p.feed(3, 0, [T(4, 'Anna'), T(5, 'Ben'), T(6, 'Cem')]);
    expect(synth.spoken).toHaveLength(1); // the older ones were marked as heard
  });

  it('a new round starts a fresh sequence (seq may restart)', () => {
    const { p, synth } = setup();
    p.feed(1, 0, [say('welcome', {}, 0, 1)]);
    synth.end();
    p.feed(2, 0, [say('turn', { player: 'Ben' }, 0, 1)]);
    expect(synth.spoken).toHaveLength(2);
    expect(synth.spoken[1].text).toContain('Ben');
  });

  it('after "Zug zurück" the restored history is not spoken again, later says are', () => {
    const { p, synth } = setup();
    p.feed(1, 0, [T(1), T(2, 'Ben'), T(3, 'Cem')]);
    synth.end();
    expect(synth.spoken).toHaveLength(1);
    // undo: counter up, seq goes backwards, history restored
    p.feed(1, 1, [T(1), T(2, 'Ben')]);
    expect(synth.spoken).toHaveLength(1);
    p.feed(1, 1, [T(1), T(2, 'Ben')]);
    expect(synth.spoken).toHaveLength(1);
    // the game goes on with a seq that was used before the undo
    p.feed(1, 1, [T(1), T(2, 'Ben'), T(3, 'Dora')]);
    expect(synth.spoken).toHaveLength(2);
    expect(synth.spoken[1].text).toContain('Dora');
  });

  it('after "Zug zurück" the subtitle shows the redrawn question, without speaking it', () => {
    const { p, synth } = setup();
    const lines: string[] = [];
    p.onLine = (text) => lines.push(text);
    p.feed(1, 0, [T(1), Q(2, 'Wie heißt die Hauptstadt?'), say('correct', {}, 0, 3)]);
    synth.end();
    expect(p.subtitle).toBe(renderSay(say('correct', {}, 0, 3)).text);
    const spoken = synth.spoken.length;
    // undo: the question is drawn anew and is the newest line
    const redrawn = [T(1), Q(2, 'Wie heißt die Hauptstadt?'), say('correct', {}, 0, 3), Q(4, 'Wie heißt die Hauptstadt?')];
    p.feed(1, 1, redrawn);
    const q = renderSay(Q(4, 'Wie heißt die Hauptstadt?')).text;
    expect(p.subtitle).toBe(q);
    expect(lines.at(-1)).toBe(q);
    expect(synth.spoken).toHaveLength(spoken);
    expect(p.speaking).toBe(false);
    // a heartbeat does not repeat it, and a later line still replaces it
    p.feed(1, 1, redrawn);
    expect(lines.filter((l) => l === q)).toHaveLength(1);
    p.feed(1, 1, [...redrawn, T(5, 'Dora')]);
    expect(p.subtitle).toBe(renderSay(T(5, 'Dora')).text);
  });

  it('after undoing a step without a question (pick, tile, opponent) the subtitle is cleared', () => {
    for (const kind of ['correct', 'topic', 'challenge', 'atRisk']) {
      const { p, synth } = setup();
      const lines: string[] = [];
      p.onLine = (text) => lines.push(text);
      const newest = say(kind, { player: 'Ben', topic: 'Zug', opponent: 'Cem' }, 0, 2);
      p.feed(1, 0, [T(1), newest]);
      synth.end();
      expect(p.subtitle).not.toBe('');
      p.feed(1, 1, [T(1), newest]);
      expect(p.subtitle).toBe('');
      expect(lines.at(-1)).toBe('');
      expect(synth.spoken).toHaveLength(1);
      // a heartbeat does not call back again, and the next line shows as usual
      const n = lines.length;
      p.feed(1, 1, [T(1), newest]);
      expect(lines).toHaveLength(n);
      p.feed(1, 1, [T(1), newest, T(3, 'Dora')]);
      expect(p.subtitle).toBe(renderSay(T(3, 'Dora')).text);
    }
  });

  it('an undo to an empty history leaves the subtitle alone, an unknown newest line clears it', () => {
    const { p, synth } = setup();
    p.feed(1, 0, [T(1), T(2, 'Ben')]);
    synth.end();
    const sub = p.subtitle;
    p.feed(1, 1, []);
    expect(p.subtitle).toBe(sub);
    p.feed(1, 2, [T(1), say('mystery', {}, 0, 2)]);
    expect(p.subtitle).toBe('');
  });

  it('an undo drops lines that were still waiting', () => {
    const { p, synth } = setup();
    p.feed(1, 0, [T(1)]);
    p.feed(1, 0, [T(1), T(2, 'Ben')]); // waits behind the first
    p.feed(1, 1, [T(1)]);
    synth.end();
    expect(synth.spoken).toHaveLength(1);
  });

  it('tolerates empty, unsorted and malformed input', () => {
    const { p, synth } = setup();
    p.feed(1, 0, []);
    p.feed(1, 0, undefined as never);
    p.feed(1, 0, [null as never, { kind: 'turn' } as never]);
    expect(synth.spoken).toHaveLength(0);
    p.feed(1, 0, [T(3, 'Cem'), T(2, 'Ben')]); // newest by seq is Cem
    expect(synth.spoken[0].text).toContain('Cem');
  });

  it('ignores unknown kinds without speaking or changing the subtitle', () => {
    const { p, synth } = setup();
    p.feed(1, 0, [T(1)]);
    const sub = p.subtitle;
    synth.end();
    p.feed(1, 0, [T(1), say('mystery', {}, 0, 2)]);
    expect(synth.spoken).toHaveLength(1);
    expect(p.subtitle).toBe(sub);
  });
});

describe('presenter: queue', () => {
  it('never falls behind: of several waiting lines only the newest is kept', () => {
    const { p, synth } = setup();
    p.feed(1, 0, [T(1, 'Anna')]);
    p.feed(1, 0, [T(1, 'Anna'), T(2, 'Ben')]);
    p.feed(1, 0, [T(1, 'Anna'), T(2, 'Ben'), T(3, 'Cem')]);
    p.feed(1, 0, [T(1, 'Anna'), T(2, 'Ben'), T(3, 'Cem'), T(4, 'Dora')]);
    synth.end(); // Anna done; Ben and Cem were stale
    expect(synth.texts()).toHaveLength(2);
    expect(synth.spoken[1].text).toContain('Dora');
    synth.end();
    expect(synth.spoken).toHaveLength(2);
  });

  it('several new says in one feed: only the newest is spoken', () => {
    const { p, synth } = setup();
    p.feed(1, 0, [T(1)]);
    synth.end();
    p.feed(1, 0, [T(1), T(2, 'Ben'), T(3, 'Cem')]);
    expect(synth.spoken).toHaveLength(2);
    expect(synth.spoken[1].text).toContain('Cem');
  });

  it('a question cancels what is being spoken', () => {
    const { p, synth } = setup();
    p.feed(1, 0, [T(1)]);
    const first = synth.playing!;
    p.feed(1, 0, [T(1), say('question', { q: 'Wer war Dante?' }, 0, 2)]);
    expect(synth.cancels).toBeGreaterThan(0);
    expect(synth.playing?.text).toBe('Wer war Dante?');
    first.onend?.(); // the browser reports the cancelled one late: must not skip the question
    expect(synth.spoken).toHaveLength(2);
    expect(synth.playing?.text).toBe('Wer war Dante?');
    synth.end();
    expect(p.speaking).toBe(false);
  });

  it('other lines do not cancel the current one', () => {
    const { p, synth } = setup();
    p.feed(1, 0, [T(1)]);
    p.feed(1, 0, [T(1), T(2, 'Ben')]);
    expect(synth.cancels).toBe(0);
    expect(synth.spoken).toHaveLength(1);
  });

  it('continues after an utterance error', () => {
    const { p, synth } = setup();
    p.feed(1, 0, [T(1)]);
    p.feed(1, 0, [T(1), T(2, 'Ben')]);
    synth.fail();
    expect(synth.spoken).toHaveLength(2);
    expect(synth.spoken[1].text).toContain('Ben');
  });

  it('the watchdog moves on when onend never fires', () => {
    const { p, synth, timers } = setup();
    p.feed(1, 0, [T(1)]);
    p.feed(1, 0, [T(1), T(2, 'Ben')]);
    expect(timers.size).toBe(1);
    [...timers.values()][0]();
    expect(synth.spoken).toHaveLength(2);
    expect(synth.spoken[1].text).toContain('Ben');
  });

  it('stop() silences, clears the queue and ignores late callbacks; heard says stay heard', () => {
    const { p, synth, timers } = setup();
    p.feed(1, 0, [T(1)]);
    p.feed(1, 0, [T(1), T(2, 'Ben')]);
    const u = synth.playing!;
    p.stop();
    expect(synth.cancels).toBeGreaterThan(0);
    expect(p.speaking).toBe(false);
    expect(timers.size).toBe(0);
    u.onend?.();
    expect(synth.spoken).toHaveLength(1);
    p.feed(1, 0, [T(1), T(2, 'Ben')]);
    expect(synth.spoken).toHaveLength(1);
    p.feed(1, 0, [T(1), T(2, 'Ben'), T(3, 'Cem')]);
    expect(synth.spoken).toHaveLength(2);
    expect(p.subtitle).toContain('Cem');
    p.stop(true);
    expect(p.subtitle).toBe('');
  });

  it('dispose() stops, unhooks voiceschanged and ignores further feeds', () => {
    const { p, synth } = setup();
    p.feed(1, 0, [T(1)]);
    p.dispose();
    expect(synth.listeners).toHaveLength(0);
    expect(p.speaking).toBe(false);
    p.feed(1, 0, [T(1), T(2, 'Ben')]);
    expect(synth.spoken).toHaveLength(1);
    p.dispose();
  });
});

describe('presenter: subtitle and callbacks', () => {
  it('updates the subtitle and calls onLine / onSpeaking', () => {
    const { p, synth } = setup();
    const lines: string[] = [];
    const flags: boolean[] = [];
    p.onLine = (t, s) => lines.push(`${s.kind}:${t}`);
    p.onSpeaking = (b) => flags.push(b);
    expect(p.subtitle).toBe('');
    p.feed(1, 0, [say('turn', { player: 'Anna' }, 0, 1)]);
    expect(p.subtitle).toBe(renderSay(say('turn', { player: 'Anna' }, 0)).text);
    expect(lines).toEqual([`turn:${p.subtitle}`]);
    expect(p.speaking).toBe(true);
    synth.end();
    expect(p.speaking).toBe(false);
    expect(flags).toEqual([true, false]);
    expect(p.subtitle).not.toBe(''); // the last line stays
  });
});

describe('presenter: chunking', () => {
  it('splits long text at sentence ends, merging short sentences up to the limit', () => {
    const a = 'Erster Satz mit etwas Text. ';
    const text = (a.repeat(10) + 'Letzter Satz!').trim();
    const chunks = splitSpeech(text, 100);
    expect(chunks.length).toBeGreaterThan(2);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(100);
    expect(chunks.join(' ')).toBe(text);
  });

  it('keeps a short text as one chunk', () => {
    expect(splitSpeech('Hallo, liebe Zuschauer! Willkommen.')).toEqual(['Hallo, liebe Zuschauer! Willkommen.']);
    expect(splitSpeech('   ')).toEqual([]);
  });

  it('falls back to commas, then spaces, then hard cuts', () => {
    const commas = Array.from({ length: 40 }, (_, i) => `Wort${i}`).join(', ');
    const c1 = splitSpeech(commas, 60);
    expect(c1.every((c) => c.length <= 60)).toBe(true);
    expect(c1.join(' ')).toBe(commas);
    const spaces = Array.from({ length: 60 }, (_, i) => `w${i}`).join(' ');
    const c2 = splitSpeech(spaces, 50);
    expect(c2.every((c) => c.length <= 50)).toBe(true);
    expect(c2.join(' ')).toBe(spaces);
    const long = 'x'.repeat(130);
    const c3 = splitSpeech(long, 50);
    expect(c3.every((c) => c.length <= 50)).toBe(true);
    expect(c3.join('')).toBe(long);
  });

  it('speaks a long question chunk by chunk, in order, as one line', () => {
    const q = Array.from({ length: 12 }, (_, i) => `Das ist der ${i + 1}. lange Satz einer sehr ausführlichen Frage.`).join(' ');
    const { p, synth } = setup();
    p.feed(1, 0, [say('question', { q }, 0, 1)]);
    expect(synth.spoken).toHaveLength(1);
    expect(p.speaking).toBe(true);
    let guard = 0;
    while (synth.playing && guard++ < 50) synth.end();
    expect(synth.spoken.length).toBeGreaterThan(2);
    for (const u of synth.spoken) expect(u.text.length).toBeLessThanOrEqual(MAX_CHUNK);
    expect(synth.texts().join(' ')).toBe(q);
    expect(p.speaking).toBe(false);
  });

  it('a waiting line starts only after the last chunk of the current one', () => {
    const q = Array.from({ length: 10 }, () => 'Dies ist ein ziemlich langer Satz für die Frage.').join(' ');
    const { p, synth } = setup();
    p.feed(1, 0, [say('question', { q }, 0, 1)]);
    p.feed(1, 0, [say('question', { q }, 0, 1), T(2, 'Ben')]);
    let guard = 0;
    while (synth.playing && !synth.playing.text.includes('Ben') && guard++ < 50) synth.end();
    expect(synth.playing?.text).toContain('Ben');
  });
});

describe('presenter: volume', () => {
  it('uses the squared curve of the ambient announcements', () => {
    expect(utteranceVolume(1.5)).toBe(1);
    expect(utteranceVolume(0.75)).toBeCloseTo(0.375, 5);
    expect(utteranceVolume(3)).toBe(1);
    expect(utteranceVolume(-1)).toBe(0);
  });

  it('floors the slider at the Schaffner minimum when important', () => {
    expect(presenterGain(0, true)).toBe(SCHAFFNER.minVolume);
    expect(presenterGain(1.2, true)).toBe(1.2);
    expect(presenterGain(0, false)).toBe(0);
  });

  it('never goes silent with the slider at 0, and follows later slider changes', () => {
    let vol = 0;
    const { p, synth } = setup({ volume: () => vol });
    p.feed(1, 0, [T(1)]);
    expect(synth.spoken).toHaveLength(1);
    expect(synth.spoken[0].volume).toBeCloseTo(utteranceVolume(SCHAFFNER.minVolume), 5);
    synth.end();
    vol = 1.5;
    p.feed(1, 0, [T(1), T(2, 'Ben')]);
    expect(synth.spoken[1].volume).toBe(1);
  });

  it('not important: volume 0 means no sound, but subtitles still update', () => {
    const { p, synth } = setup({ volume: () => 0, important: false });
    p.feed(1, 0, [T(1)]);
    expect(synth.spoken).toHaveLength(0);
    expect(p.subtitle).toContain('Anna');
    expect(p.speaking).toBe(false);
  });
});

describe('presenter: no speech available', () => {
  it('works silently without a synth: subtitles, onLine, dedupe', () => {
    const p = new Presenter({ volume: () => 1, synth: null, Utterance: FakeUtterance });
    const got: string[] = [];
    p.onLine = (t) => got.push(t);
    expect(p.canSpeak).toBe(false);
    p.feed(1, 0, [T(1)]);
    p.feed(1, 0, [T(1)]);
    p.feed(1, 0, [T(1), T(2, 'Ben')]);
    expect(got).toHaveLength(2);
    expect(p.subtitle).toContain('Ben');
    expect(p.speaking).toBe(false);
    p.stop();
    p.prime();
    p.dispose();
  });

  it('works without an Utterance class too', () => {
    const p = new Presenter({ volume: () => 1, synth: new FakeSynth(), Utterance: undefined });
    // The global class does not exist under Node.
    p.feed(1, 0, [T(1)]);
    expect(p.subtitle).toContain('Anna');
    expect(p.speaking).toBe(false);
  });

  it('survives a speak() that throws', () => {
    const synth = new FakeSynth();
    synth.speak = () => {
      throw new Error('not-allowed');
    };
    const p = new Presenter({ volume: () => 1, synth, Utterance: FakeUtterance });
    p.feed(1, 0, [T(1)]);
    expect(p.subtitle).toContain('Anna');
    expect(p.speaking).toBe(false);
    p.feed(1, 0, [T(1), T(2, 'Ben')]);
    expect(p.subtitle).toContain('Ben');
  });
});

describe('presenter: voice selection', () => {
  const de = { lang: 'de-DE', name: 'Deutsch A' };
  const at = { lang: 'de-AT', name: 'Österreichisch' };
  const en = { lang: 'en-US', name: 'English' };

  it('prefers de-DE, then any de*, else none', () => {
    expect(pickVoice([en, at, de])).toBe(de);
    expect(pickVoice([en, at])).toBe(at);
    expect(pickVoice([{ lang: 'de_CH', name: 'x' }])?.name).toBe('x');
    expect(pickVoice([en])).toBeNull();
    expect(pickVoice([])).toBeNull();
  });

  it('puts the voice and lang on the utterance', () => {
    const { p, synth } = setup({ voices: [en, at, de] });
    p.feed(1, 0, [T(1)]);
    expect(synth.spoken[0].voice).toBe(de);
    expect(synth.spoken[0].lang).toBe('de-DE');
    expect(p.voiceName).toBe('Deutsch A');
  });

  it('falls back to the default voice with lang de-DE when there is no German one', () => {
    const { p, synth } = setup({ voices: [en] });
    p.feed(1, 0, [T(1)]);
    expect(synth.spoken[0].voice).toBeNull();
    expect(synth.spoken[0].lang).toBe('de-DE');
  });

  it('picks up voices that load late (voiceschanged)', () => {
    const { p, synth } = setup({ voices: [] });
    expect(p.voiceName).toBe('');
    synth.voices = [en, de];
    for (const l of synth.listeners) l();
    expect(p.voiceName).toBe('Deutsch A');
    p.feed(1, 0, [T(1)]);
    expect(synth.spoken[0].voice).toBe(de);
  });

  it('ranks clear voices above eSpeak, whatever the browser order', () => {
    const espeak = { lang: 'de', name: 'eSpeak German' };
    const variant = { lang: 'de-DE', name: 'German+klatt' };
    const google = { lang: 'de-DE', name: 'Google Deutsch' };
    const natural = { lang: 'de-DE', name: 'Microsoft Katja Online (Natural) - German (Germany)' };
    expect(pickVoice([espeak, variant, en, google])).toBe(google);
    expect(pickVoice([espeak, google, natural])).toBe(natural);
    expect(germanVoices([en, espeak, google, variant])).toEqual([google, variant, espeak]);
  });

  it('uses the voice chosen in the settings, and falls back when it is gone', () => {
    const google = { lang: 'de-DE', name: 'Google Deutsch' };
    expect(pickVoice([de, google], 'Deutsch A')).toBe(de);
    expect(pickVoice([de, google], 'Weg')).toBe(google);
    let pref = 'Deutsch A';
    const { p, synth } = setup({ voices: [de, google], preferredVoice: () => pref });
    p.feed(1, 0, [T(1)]);
    expect(synth.spoken[0].voice).toBe(de);
    synth.end();
    pref = '';
    p.feed(1, 0, [T(1), T(2, 'Ben')]);
    expect(synth.spoken[1].voice).toBe(google);
  });

  it('keeps one voice for the whole line when the voice list changes mid-line', () => {
    const google = { lang: 'de-DE', name: 'Google Deutsch' };
    const long = 'Dies ist ein sehr langer Satz, der über die Grenze hinausgeht. '.repeat(8);
    const { p, synth } = setup({ voices: [de] });
    p.feed(1, 0, [say('question', { q: long }, 0, 1)]);
    expect(synth.spoken.length).toBe(1);
    synth.voices = [de, google];
    for (const l of synth.listeners) l();
    synth.end();
    expect(synth.spoken.length).toBeGreaterThan(1);
    expect(synth.spoken.every((u) => u.voice === de)).toBe(true);
  });

  it('also finds late voices when the event never comes', () => {
    const { p, synth } = setup({ voices: [] });
    p.feed(1, 0, [T(1)]);
    expect(synth.spoken[0].voice).toBeNull();
    synth.end();
    synth.voices = [de];
    p.feed(1, 0, [T(1), T(2, 'Ben')]);
    expect(synth.spoken[1].voice).toBe(de);
  });
});
