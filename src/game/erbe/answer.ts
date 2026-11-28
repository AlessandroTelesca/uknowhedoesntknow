// Answer checking for "Das Erbe": players type, there is no human judge. Everything here is pure.

const ARTICLES = new Set(['der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer']);

/** The form answers are compared in: case, umlauts, accents, punctuation and a leading article (multi-word input only) don't matter. */
export function normalize(raw: string): string {
  let t = raw
    // Compose first, so a decomposed ä (a + combining mark) still becomes ae.
    .normalize('NFC')
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    // 1.000 and 1 000 are 1000.
    .replace(/(?<=\d)[.\s](?=\d{3}(?!\d))/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const words = t.split(' ');
  if (words.length > 1 && ARTICLES.has(words[0])) t = words.slice(1).join(' ');
  return t;
}

/** Damerau-Levenshtein distance (adjacent swaps count as one edit). */
export function distance(a: string, b: string): number {
  const n = a.length;
  const m = b.length;
  if (!n) return m;
  if (!m) return n;
  const d: number[][] = Array.from({ length: n + 1 }, (_, i) => {
    const row = new Array<number>(m + 1).fill(0);
    row[0] = i;
    return row;
  });
  for (let j = 1; j <= m; j++) d[0][j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[n][m];
}

/** Typos forgiven by the length of the normalized answer (no spaces); `tight` (Kopf an Kopf): only long words, at most one. */
export function tolerance(len: number, tight = false): number {
  if (tight) return len >= 8 ? 1 : 0;
  return len <= 3 ? 0 : len <= 7 ? 1 : 2;
}

export interface MatchOptions {
  /**
   * Wrong forms that must never count (the swapped word in "Aus Fehlern lernt man"): an input that is as close
   * to one of them as to the answer is refused, so "Ringer" is no typo of "Ringe".
   */
  reject?: readonly string[];
  tight?: boolean;
}

const squash = (s: string) => s.replace(/ /g, '');

/** Whether `input` is `answer` (or one of its spellings `alt`). Numbers and answers containing digits must be exact. */
export function matches(input: string, answer: string, alt: readonly string[] = [], opts: MatchOptions = {}): boolean {
  const x = squash(normalize(input));
  if (!x) return false;
  let best = Infinity;
  for (const target of [answer, ...alt]) {
    const t = squash(normalize(target));
    if (!t) continue;
    if (x === t) return true;
    if (/\d/.test(t)) continue;
    const tol = tolerance(t.length, opts.tight);
    if (!tol || Math.abs(x.length - t.length) > tol) continue;
    const d = distance(x, t);
    if (d <= tol) best = Math.min(best, d);
  }
  if (best === Infinity) return false;
  for (const r of opts.reject ?? []) {
    const t = squash(normalize(r));
    if (t && distance(x, t) <= best) return false;
  }
  return true;
}

/** A word without punctuation at its edges. */
export function stripWord(w: string): string {
  return w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

/**
 * "Aus Fehlern lernt man": the word of `wrong` that was swapped against the one in `right` (both without edge punctuation).
 * Null unless the sentences differ in exactly one whitespace-separated word.
 */
export function swapped(wrong: string, right: string): { wrong: string; right: string } | null {
  const w = wrong.trim().split(/\s+/);
  const r = right.trim().split(/\s+/);
  if (w.length !== r.length) return null;
  const diff = w.map((x, i) => (x === r[i] ? -1 : i)).filter((i) => i >= 0);
  if (diff.length !== 1) return null;
  const a = stripWord(w[diff[0]]);
  const b = stripWord(r[diff[0]]);
  return a && b && a !== b ? { wrong: a, right: b } : null;
}
