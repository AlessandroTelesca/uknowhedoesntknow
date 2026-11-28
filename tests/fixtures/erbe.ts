import { bankFrom, emptyBank, type Bank } from '../../src/words/erbe/bank';

// A made-up mini bank for the "Das Erbe" tests: the real content never appears in tests. Words are built from
// letters only (answers with digits must match exactly, which would hide the typo rules), all different.

const CONS = 'bdfghklmnprstz';
const VOWELS = 'aeiou';

/** A unique pronounceable word from a number (at least 4 letters, letters only; two numbers never give the same word). */
export function word(i: number, len = 6): string {
  const syl = (n: number) => CONS[n % CONS.length] + VOWELS[Math.floor(n / CONS.length) % VOWELS.length];
  const w = syl(i) + syl(Math.floor(i / (CONS.length * VOWELS.length)) + 3 * i);
  return (w + 'lorem'.repeat(3)).slice(0, Math.max(4, len)).replace(/^./, (c) => c.toUpperCase());
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

export const CATS = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta'].map((c) => `Thema ${c}`);

/** Raw file contents, as the JSON files would hold them. */
export function rawFiles(): Record<string, unknown> {
  return {
    'fehler-1.json': range(14).map((i) => ({
      cat: 'Fehlerwelt',
      wrong: `Im Garten steht ein ${word(100 + i, 7)} neben dem Haus.`,
      right: `Im Garten steht ein ${word(200 + i, 8)} neben dem Haus.`,
      answer: word(200 + i, 8),
      alt: [],
    })),
    'hinweise-1.json': range(10).map((i) => ({
      topic: `Gesucht wird Sache ${word(300 + i, 3)}`,
      clues: [`Schwerer Hinweis ${word(i, 4)}`, `Mittlerer Hinweis ${word(i + 1, 4)}`, `Leichter Hinweis ${word(i + 2, 4)}`],
      answer: word(400 + i, 9),
      alt: [`${word(400 + i, 9)}chen`],
    })),
    'jahre-1.json': range(12).map((i) => ({ cat: 'Zeit', event: `Ereignis ${word(500 + i, 5)}`, year: 1905 + i * 9 })),
    'schlag-1.json': range(4).map((i) => ({
      q: `Schlagfrage ${word(600 + i, 5)}`,
      right: `Richtig ${word(700 + i, 5)}`,
      wrong: range(8).map((k) => `Falsch ${word(800 + i * 10 + k, 5)}`),
    })),
    'triell-1.json': CATS.flatMap((cat, c) =>
      range(4).map((i) => ({
        cat,
        q: `Frage ${word(900 + c * 10 + i, 6)}`,
        right: `R ${word(1000 + c * 10 + i, 6)}`,
        wrong: [`W1 ${word(1100 + c * 10 + i, 6)}`, `W2 ${word(1200 + c * 10 + i, 6)}`, `W3 ${word(1300 + c * 10 + i, 6)}`],
      })),
    ),
    'begriffe-1.json': range(16).map((i) => ({ def: `Gesucht ist Begriff ${word(1400 + i, 3)}`, word: word(1500 + i, 4 + (i % 9)) })),
    'hundert-1.json': range(30).map((i) => ({ cat: 'Allerlei', q: `Hundertfrage ${word(1600 + i, 5)}`, a: word(1700 + i, 8), alt: i % 2 ? [`${word(1700 + i, 8)}s`] : [] })),
  };
}

export function fixtureBank(): Bank {
  return bankFrom(rawFiles());
}

/** A bank with one kind emptied. */
export function without(...kinds: (keyof Bank)[]): Bank {
  const b = fixtureBank();
  const e = emptyBank();
  for (const k of kinds) (b[k] as unknown[]) = e[k];
  return b;
}
