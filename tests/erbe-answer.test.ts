import { describe, expect, it } from 'vitest';
import { distance, matches, normalize, tolerance } from '../src/game/erbe/answer';

describe('Erbe answers: normalize', () => {
  it('lowercases, trims, collapses blanks, drops punctuation and quotes', () => {
    expect(normalize('  Der   Rhein! ')).toBe('rhein');
    expect(normalize('„Hallo“, Welt.')).toBe('hallo welt');
    expect(normalize("d'Artagnan")).toBe('d artagnan');
    expect(normalize('Sankt-Petersburg')).toBe('sankt petersburg');
  });
  it('writes umlauts and ß out, so Bär and Baer are the same', () => {
    expect(normalize('Bär')).toBe('baer');
    expect(normalize('Baer')).toBe('baer');
    expect(normalize('Größe')).toBe('groesse');
    expect(normalize('Grösse')).toBe('groesse');
    expect(normalize('Übung')).toBe('uebung');
  });
  it('drops accents', () => {
    expect(normalize('Café')).toBe('cafe');
    expect(normalize('Zoë')).toBe('zoe');
  });
  it('strips a leading article only from multi-word input', () => {
    expect(normalize('der Rhein')).toBe('rhein');
    expect(normalize('Die Ärzte')).toBe('aerzte');
    expect(normalize('eine kleine Nachtmusik')).toBe('kleine nachtmusik');
    expect(normalize('Das')).toBe('das');
    expect(normalize('Den')).toBe('den');
    expect(normalize('Rhein der')).toBe('rhein der');
  });
  it('reads 1.000 and 1 000 as 1000', () => {
    expect(normalize('1.000')).toBe('1000');
    expect(normalize('1 000 000')).toBe('1000000');
    expect(normalize('3.14')).toBe('3 14');
  });
});

describe('Erbe answers: foreign diacritics and hyphens', () => {
  it('strips combining diacritics after the German umlaut mapping', () => {
    expect(normalize('Pelé')).toBe('pele');
    expect(normalize('Dalí')).toBe('dali');
    expect(normalize('Zátopek')).toBe('zatopek');
    expect(normalize('Comăneci')).toBe('comaneci');
    expect(normalize('Saint-Saëns')).toBe('saint saens');
    expect(normalize('Crêpes')).toBe('crepes');
    expect(normalize('Tiramisù')).toBe('tiramisu');
    // German letters still become digraphs, not bare vowels.
    expect(normalize('Müller Zoë')).toBe('mueller zoe');
    // A decomposed input (letter plus combining mark) gives the same.
    expect(normalize('Pele\u0301')).toBe('pele');
    expect(normalize('Ma\u0308dchen')).toBe('maedchen');
  });
  it('accepts the plain spelling of such answers and the other way round', () => {
    expect(matches('Pele', 'Pelé')).toBe(true);
    expect(matches('pelé', 'Pele')).toBe(true);
    expect(matches('Dali', 'Dalí')).toBe(true);
    expect(matches('Zatopek', 'Zátopek')).toBe(true);
    expect(matches('Comaneci', 'Comăneci')).toBe(true);
    expect(matches('Saint Saens', 'Saint-Saëns')).toBe(true);
    expect(matches('Saint-Saens', 'Saint-Saëns')).toBe(true);
    expect(matches('Crepes', 'Crêpes')).toBe(true);
    expect(matches('Tiramisu', 'Tiramisù')).toBe(true);
  });
  it('treats hyphens like spaces, and spaces do not matter either', () => {
    expect(normalize('Hat-Trick')).toBe('hat trick');
    for (const input of ['Hat-Trick', 'Hat Trick', 'Hattrick', 'hat - trick', 'HAT-TRICK!']) expect(matches(input, 'Hat-Trick'), input).toBe(true);
    for (const input of ['Hat-Trick', 'Hat Trick', 'Hattrick']) expect(matches(input, 'Hattrick'), input).toBe(true);
    expect(matches('Hut-Trick', 'Hat-Trick')).toBe(true); // one slip in a 9-letter answer
    expect(matches('Hut-Truck', 'Hat-Trick')).toBe(true); // two slips from 8 letters
    expect(matches('Hut-Truck-X', 'Hat-Trick')).toBe(false);
  });
});

describe('Erbe answers: distance and tolerance', () => {
  it('counts a swap of neighbours as one edit', () => {
    expect(distance('haus', 'hasu')).toBe(1);
    expect(distance('haus', 'maus')).toBe(1);
    expect(distance('haus', 'hausen')).toBe(2);
    expect(distance('', 'abc')).toBe(3);
    expect(distance('kitten', 'sitting')).toBe(3);
  });
  it('forgives nothing in short words, one slip up to 7 letters, two from 8', () => {
    expect([1, 3, 4, 7, 8, 12].map((n) => tolerance(n))).toEqual([0, 0, 1, 1, 2, 2]);
    expect([4, 7, 8, 12].map((n) => tolerance(n, true))).toEqual([0, 0, 1, 1]);
  });
});

describe('Erbe answers: matches', () => {
  it('accepts the answer however it is written', () => {
    expect(matches('rhein', 'Rhein')).toBe(true);
    expect(matches('Der Rhein', 'Rhein')).toBe(true);
    expect(matches('  RHEIN!! ', 'Rhein')).toBe(true);
    expect(matches('Baer', 'Bär')).toBe(true);
    expect(matches('Bär', 'Baer')).toBe(true);
    expect(matches('New York', 'newyork')).toBe(true);
  });
  it('accepts any of the alternatives', () => {
    expect(matches('Schlumpf', 'Schlümpfe', ['Schlumpf', 'Schluempfe'])).toBe(true);
    expect(matches('Pommes', 'Pommes frites', ['Pommes', 'Fritten'])).toBe(true);
    expect(matches('Kartoffel', 'Pommes frites', ['Pommes', 'Fritten'])).toBe(false);
  });
  it('forgives a typo in longer words', () => {
    expect(matches('Elefnat', 'Elefant')).toBe(true); // swap
    expect(matches('Elefat', 'Elefant')).toBe(true); // missing letter
    expect(matches('Elefaant', 'Elefant')).toBe(true); // extra letter
    expect(matches('Elefont', 'Elefant')).toBe(true); // wrong letter
    expect(matches('Elefont', 'Elefant', [], { tight: true })).toBe(false);
    expect(matches('Schmetterlnig', 'Schmetterling')).toBe(true);
    expect(matches('Schmetterlng', 'Schmetterling')).toBe(true);
    expect(matches('Schmetterlxng', 'Schmetterling', [], { tight: true })).toBe(true);
    expect(matches('Schmetterxxng', 'Schmetterling', [], { tight: true })).toBe(false);
  });
  it('forgives two slips only from 8 letters', () => {
    expect(matches('Schmettxrlxng', 'Schmetterling')).toBe(true);
    expect(matches('Elefxnx', 'Elefant')).toBe(false);
  });
  it('forgives nothing in short words: a different real word is a different word', () => {
    expect(matches('Maus', 'Haus')).toBe(true); // 4 letters: one slip is allowed ...
    expect(matches('Mus', 'Haus')).toBe(false);
    expect(matches('Ei', 'Eis')).toBe(false);
    expect(matches('Ofen', 'Ofen')).toBe(true);
    expect(matches('Ort', 'Ost')).toBe(false);
    expect(matches('Elf', 'Elk')).toBe(false);
    expect(matches('Tee', 'See')).toBe(false);
  });
  it('rejects the empty input and a wrong answer', () => {
    expect(matches('', 'Rhein')).toBe(false);
    expect(matches('   ', 'Rhein')).toBe(false);
    expect(matches('!!!', 'Rhein')).toBe(false);
    expect(matches('Donau', 'Rhein')).toBe(false);
    expect(matches('Rhein', '')).toBe(false);
  });
  it('wants numbers and answers with digits exactly', () => {
    expect(matches('1989', '1989')).toBe(true);
    expect(matches('1988', '1989')).toBe(false);
    expect(matches('1 989', '1989')).toBe(true); // a thousands separator
    expect(matches('19 89', '1989')).toBe(true); // blanks are ignored like in any word
    expect(matches('1.000', '1000')).toBe(true);
    expect(matches('Apollo 12', 'Apollo 11')).toBe(false);
    expect(matches('Apollo 11', 'apollo 11')).toBe(true);
    expect(matches('R2D3', 'R2D2')).toBe(false);
  });
  it('never accepts the rejected form, even as a typo of the answer ("Ringer" is no "Ringe")', () => {
    const reject = ['Ringer'];
    expect(matches('Ringe', 'Ringe', [], { reject })).toBe(true);
    expect(matches('Ringer', 'Ringe', [], { reject })).toBe(false);
    expect(matches('Ringer', 'Ringe')).toBe(true); // without the list it is a typo
    expect(matches('Ringee', 'Ringe', [], { reject })).toBe(false); // as near to the wrong word: refused
    expect(matches('Ringge', 'Ringe', [], { reject })).toBe(true); // nearer to the answer
    expect(matches('Rnige', 'Ringe', [], { reject })).toBe(true);
    // The wrong word of the sentence itself.
    expect(matches('leise', 'laute', [], { reject: ['leise'] })).toBe(false);
    expect(matches('Reiter', 'Reihen', [], { reject: ['Reiter'] })).toBe(false);
  });
  it('rejects by distance, not only by equality: as near to the wrong word as to the answer', () => {
    // "Hunde" is one edit from "Hund" and from "Hunden": the rejected word wins a tie.
    expect(matches('Hunde', 'Hund', [], { reject: ['Hunden'] })).toBe(false);
    expect(matches('Hunden', 'Hund', [], { reject: ['Hunden'] })).toBe(false);
    expect(matches('Hunds', 'Hund', [], { reject: ['Hunden'] })).toBe(true);
  });
  it('handles umlaut spellings of the rejected word', () => {
    expect(matches('Bär', 'Bar', [], { reject: ['Baer'] })).toBe(false);
    expect(matches('Bar', 'Bar', [], { reject: ['Baer'] })).toBe(true);
  });
});
