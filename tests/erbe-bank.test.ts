import { describe, expect, it } from 'vitest';
import { stripWord, swapped } from '../src/game/erbe/answer';
import { bankFrom, emptyBank, fileBase, kindOf, KINDS, loadBank, parseFile, WORD, YEARS, type Bank, type Kind } from '../src/words/erbe/bank';
import { CATS, fixtureBank, rawFiles, word } from './fixtures/erbe';

describe('Erbe bank: files and kinds', () => {
  it('names the kind by the file base before the last -n', () => {
    expect(fileBase('./triell-2.json')).toBe('triell-2');
    expect(fileBase('../src/words/erbe/begriffe-10.json')).toBe('begriffe-10');
    expect(kindOf('triell-2')).toBe('triell');
    expect(kindOf('hundert-12')).toBe('hundert');
    expect(kindOf('hundert')).toBe('hundert');
    expect(kindOf('unbekannt-1')).toBeNull();
  });

  it('the fixture bank has every kind and drops nothing', () => {
    const raw = rawFiles();
    const bank = fixtureBank();
    for (const k of KINDS) expect(bank[k].length).toBe((raw[`${k}-1.json`] as unknown[]).length);
  });

  it('gives items the id <file base>#<index>, in natural file order', () => {
    const one = [{ q: 'a', right: 'r', wrong: ['1', '2', '3', '4', '5', '6', '7', '8'] }];
    const bank = bankFrom({ './schlag-10.json': one, './schlag-2.json': one, './schlag-1.json': one });
    expect(bank.schlag.map((x) => x.id)).toEqual(['schlag-1#0', 'schlag-2#0', 'schlag-10#0']);
  });

  it('ignores unknown kinds and files that are no list', () => {
    const bank = bankFrom({ './kaese-1.json': [{ cat: 'x' }], './jahre-1.json': { year: 1990 }, './jahre-2.json': null });
    expect(bank).toEqual(emptyBank());
  });
});

describe('Erbe bank: malformed items are dropped, never thrown on', () => {
  it('fehler: one swapped word, the answer is the original', () => {
    const ok = { cat: 'c', wrong: 'Der Hund bellt leise', right: 'Der Hund bellt laut', answer: 'laut', alt: ['Laut'] };
    expect(parseFile('fehler', [ok], 'fehler-1')).toEqual([{ id: 'fehler-1#0', ...ok }]);
    const items = [
      { ...ok, alt: undefined },
      { ...ok, wrong: 'Der Hund bellt laut' },
      { ...ok, wrong: 'Der Katze bellt leise' },
      { ...ok, answer: 'leise' },
      { ...ok, cat: '' },
      { ...ok, alt: 'laut' },
      42,
      null,
      [],
    ];
    expect(parseFile('fehler', items).map((x) => x.id)).toEqual(['fehler#0']);
  });

  it('hinweise: exactly three clues', () => {
    const ok = { topic: 't', clues: ['a', 'b', 'c'], answer: 'x', alt: [] };
    expect(parseFile('hinweise', [ok, { ...ok, clues: ['a', 'b'] }, { ...ok, clues: ['a', 'b', 'c', 'd'] }, { ...ok, clues: ['a', 'b', 3] }, { ...ok, answer: '' }])).toHaveLength(1);
  });

  it('jahre: an integer year from 1900 to 2024', () => {
    const ok = { cat: 'c', event: 'e', year: 1990 };
    const bad = [1899, 2025, 1990.5, '1990', null, NaN].map((year) => ({ ...ok, year }));
    expect(parseFile('jahre', [ok, ...bad, { ...ok, year: YEARS.min }, { ...ok, year: YEARS.max }])).toHaveLength(3);
  });

  it('schlag: eight different wrong options, none equal to the right one', () => {
    const wrong = ['1', '2', '3', '4', '5', '6', '7', '8'];
    const ok = { q: 'q', right: 'r', wrong };
    expect(parseFile('schlag', [ok])).toHaveLength(1);
    expect(parseFile('schlag', [{ ...ok, wrong: wrong.slice(1) }, { ...ok, wrong: [...wrong, '9'] }, { ...ok, wrong: [...wrong.slice(1), '2'] }, { ...ok, right: '3' }])).toHaveLength(0);
  });

  it('triell: three different wrong options', () => {
    const ok = { cat: 'c', q: 'q', right: 'r', wrong: ['a', 'b', 'c'] };
    expect(parseFile('triell', [ok, { ...ok, wrong: ['a', 'b'] }, { ...ok, wrong: ['a', 'a', 'c'] }, { ...ok, wrong: ['a', 'b', 'R'] }])).toHaveLength(1);
  });

  it('begriffe: one word of 4 to 12 letters', () => {
    const items = ['Haus', 'Äpfelchen', 'Strassenbahn', 'Straßenbahnen', 'Abc', 'Zwei Wörter', 'Haus1', 'Weg-weiser', 'Fuß'].map((w) => ({ def: 'd', word: w }));
    expect(parseFile('begriffe', items).map((x) => x.word)).toEqual(['Haus', 'Äpfelchen', 'Strassenbahn']);
  });

  it('begriffe: alt is optional, each spelling follows the same rule as the word', () => {
    const it = (alt?: unknown) => ({ def: 'd', word: 'Delphin', ...(alt === undefined ? {} : { alt }) });
    expect(parseFile('begriffe', [it()])[0].alt).toEqual([]);
    expect(parseFile('begriffe', [it(['Delfin', 'Delphine'])])[0].alt).toEqual(['Delfin', 'Delphine']);
    expect(parseFile('begriffe', [it(['Del fin'])])).toHaveLength(0);
    expect(parseFile('begriffe', [it(['Abc'])])).toHaveLength(0);
    expect(parseFile('begriffe', [it([''])])).toHaveLength(0);
    expect(parseFile('begriffe', [it('Delfin')])).toHaveLength(0);
    expect(parseFile('begriffe', [it([1])])).toHaveLength(0);
  });

  it('hundert: alt is optional', () => {
    expect(parseFile('hundert', [{ cat: 'c', q: 'q', a: 'a' }, { cat: 'c', q: 'q', a: 'a', alt: ['b'] }, { cat: 'c', q: 'q' }])).toHaveLength(2);
  });

  it('trims text and refuses absurdly long text', () => {
    const [it] = parseFile('hundert', [{ cat: ' c ', q: ' q ', a: ' a ' }]);
    expect([it.cat, it.q, it.a]).toEqual(['c', 'q', 'a']);
    expect(parseFile('hundert', [{ cat: 'c', q: 'q'.repeat(500), a: 'a' }])).toHaveLength(0);
  });
});

describe('Erbe bank: swapped word', () => {
  it('finds the one differing word and strips punctuation at its edges', () => {
    expect(swapped('Das ist „falsch“, sagte er.', 'Das ist „richtig“, sagte er.')).toEqual({ wrong: 'falsch', right: 'richtig' });
    expect(swapped('a b c', 'a x c')).toEqual({ wrong: 'b', right: 'x' });
    expect(stripWord('(Hallo!)')).toBe('Hallo');
  });
  it('is null for anything but exactly one word', () => {
    expect(swapped('a b c', 'a b c')).toBeNull();
    expect(swapped('a b c', 'x y c')).toBeNull();
    expect(swapped('a b', 'a b c')).toBeNull();
    expect(swapped('a b,', 'a b.')).toBeNull();
  });
});

// The shipped content: whatever JSON files exist in src/words/erbe/ must be complete and well-formed. With no
// files (an empty bank) this passes trivially; content merged later is validated here.
const shipped = import.meta.glob('../src/words/erbe/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;

describe('Erbe bank: the shipped files', () => {
  const entries = Object.entries(shipped);
  const bank: Bank = bankFrom(shipped);
  const text = (s: unknown, max = 300) => typeof s === 'string' && s.trim() === s && s.length >= 1 && s.length <= max;

  it('every file is a known kind and a list; no item is dropped', () => {
    for (const [path, raw] of entries) {
      const base = fileBase(path);
      const kind = kindOf(base);
      expect(kind, `${base}: unknown kind`).not.toBeNull();
      expect(Array.isArray(raw), `${base}: not a list`).toBe(true);
      const parsed = parseFile(kind as Kind, raw, base);
      const dropped = (raw as unknown[]).map((_, i) => `${base}#${i}`).filter((id) => !parsed.some((p) => p.id === id));
      expect(dropped, `${base}: malformed items`).toEqual([]);
    }
  });

  it('no duplicate ids and no duplicate questions', () => {
    const ids = new Set<string>();
    const keys: Record<string, Set<string>> = {};
    const key = (k: Kind, it: Record<string, unknown>) => String(k === 'fehler' ? it.wrong : k === 'hinweise' ? `${it.topic}|${it.answer}` : k === 'jahre' ? it.event : k === 'begriffe' ? it.word : it.q).toLowerCase();
    for (const k of KINDS) {
      keys[k] = new Set();
      for (const it of bank[k] as unknown as Record<string, unknown>[]) {
        expect(ids.has(String(it.id)), `duplicate id ${it.id}`).toBe(false);
        ids.add(String(it.id));
        const kk = key(k, it);
        expect(keys[k].has(kk), `${it.id}: duplicate "${kk}"`).toBe(false);
        keys[k].add(kk);
      }
    }
  });

  it('fehler: wrong and right differ in exactly one word, which is the answer', () => {
    for (const it of bank.fehler) {
      const sw = swapped(it.wrong, it.right);
      expect(sw, `${it.id}: not exactly one swapped word`).not.toBeNull();
      expect(sw!.right, `${it.id}: answer is not the original word`).toBe(it.answer);
      expect(text(it.wrong) && text(it.right) && text(it.cat, 60), it.id).toBe(true);
    }
  });

  it('hinweise: topic, three clues, answer', () => {
    for (const it of bank.hinweise) {
      expect(it.clues, it.id).toHaveLength(3);
      expect([it.topic, it.answer, ...it.clues].every((x) => text(x)), it.id).toBe(true);
      expect(new Set(it.clues).size, `${it.id}: repeated clue`).toBe(3);
    }
  });

  it('jahre: 1900 to 2024', () => {
    for (const it of bank.jahre) {
      expect(it.year >= YEARS.min && it.year <= YEARS.max && Number.isInteger(it.year), it.id).toBe(true);
      expect(text(it.event) && text(it.cat, 60), it.id).toBe(true);
    }
  });

  it('schlag: right and eight wrong, nine different options', () => {
    for (const it of bank.schlag) {
      expect(it.wrong, it.id).toHaveLength(8);
      expect(new Set([it.right, ...it.wrong].map((x) => x.toLowerCase())).size, `${it.id}: options repeat`).toBe(9);
      expect([it.q, it.right, ...it.wrong].every((x) => text(x)), it.id).toBe(true);
    }
  });

  it('triell: right and three different wrong, categories named', () => {
    for (const it of bank.triell) {
      expect(it.wrong, it.id).toHaveLength(3);
      expect(new Set([it.right, ...it.wrong].map((x) => x.toLowerCase())).size, `${it.id}: options repeat`).toBe(4);
      expect([it.q, it.right, ...it.wrong].every((x) => text(x)) && text(it.cat, 60), it.id).toBe(true);
    }
  });

  it('begriffe: one word of 4 to 12 letters', () => {
    for (const it of bank.begriffe) {
      expect(WORD.test(it.word), `${it.id}: ${it.word}`).toBe(true);
      for (const a of it.alt) expect(WORD.test(a), `${it.id}: alt ${a}`).toBe(true);
      expect(text(it.def), it.id).toBe(true);
      expect(it.def.toLowerCase().includes(it.word.toLowerCase()), `${it.id}: the definition gives the word away`).toBe(false);
    }
  });

  it('hundert: question and answer', () => {
    for (const it of bank.hundert) expect(text(it.q) && text(it.a) && text(it.cat, 60) && it.alt.every((x) => text(x)), it.id).toBe(true);
  });
});

describe('Erbe bank: loadBank', () => {
  it('loads the shipped files lazily into the same bank as bankFrom, and caches the promise', async () => {
    const a = loadBank();
    expect(loadBank()).toBe(a);
    const bank = await a;
    const expected = bankFrom(shipped);
    for (const k of KINDS) expect(bank[k].map((x) => x.id)).toEqual(expected[k].map((x) => x.id));
  });
});

describe('Erbe bank: fixture sanity', () => {
  it('its words are all different', () => {
    const words = Array.from({ length: 300 }, (_, i) => word(i, 8));
    expect(new Set(words).size).toBe(300);
    expect(CATS).toHaveLength(6);
  });
});
