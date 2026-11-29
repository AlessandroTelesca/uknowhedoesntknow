import { swapped } from '../../game/erbe/answer';

// The question bank of "Das Erbe": plain JSON files `<kind>-<n>.json` next to this file, each a JSON array of
// items of one kind. Not sealed (unlike the vault of the other games): this bank is the fork owner's own content.
// The files load lazily, one chunk each, so the main bundle does not grow with the bank.

/** Longest text of any item, in characters; protects the screen and the answer messages from absurd data. */
const MAX_TEXT = 400;
const MAX_ALT = 8;

interface Base {
  /** `<file base>#<index>`, e.g. `triell-2#17`: stable, so a new host finds the item a state names. */
  id: string;
}

/** "Aus Fehlern lernt man": `wrong` is `right` with one word swapped; the player types the original word `answer`. */
export interface FehlerItem extends Base {
  cat: string;
  wrong: string;
  right: string;
  answer: string;
  alt: string[];
}

/** "1, 2, 3 ... das ist es!": clues from hardest to easiest. */
export interface HinweiseItem extends Base {
  topic: string;
  clues: [string, string, string];
  answer: string;
  alt: string[];
}

/** "Die Jahreszahlen". */
export interface JahreItem extends Base {
  cat: string;
  event: string;
  year: number;
}

/** "Der Stromschlag": one right option among nine. */
export interface SchlagItem extends Base {
  q: string;
  right: string;
  wrong: string[];
}

/** "Das Triell": `wrong` from most to least plausible, so two options are `right + wrong[0]`. */
export interface TriellItem extends Base {
  cat: string;
  q: string;
  right: string;
  wrong: [string, string, string];
}

/** "Kopf an Kopf": a definition and its word (letters only, 4 to 12). `alt`: other accepted spellings (same rule), e.g. Delfin / Delphin; the mask and the reveal show `word`. */
export interface BegriffeItem extends Base {
  def: string;
  word: string;
  alt: string[];
}

/** "Das Duell" (100 Sekunden). */
export interface HundertItem extends Base {
  cat: string;
  q: string;
  a: string;
  alt: string[];
}

export interface Bank {
  fehler: FehlerItem[];
  hinweise: HinweiseItem[];
  jahre: JahreItem[];
  schlag: SchlagItem[];
  triell: TriellItem[];
  begriffe: BegriffeItem[];
  hundert: HundertItem[];
}

export type Kind = keyof Bank;
export type Item = Bank[Kind][number];

export const KINDS: readonly Kind[] = ['fehler', 'hinweise', 'jahre', 'schlag', 'triell', 'begriffe', 'hundert'];

export const WORD = /^[A-Za-zÄÖÜäöüß]{4,12}$/;
export const YEARS = { min: 1900, max: 2024 } as const;

export function emptyBank(): Bank {
  return { fehler: [], hinweise: [], jahre: [], schlag: [], triell: [], begriffe: [], hundert: [] };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A non-empty trimmed string of sane length, or null. */
function str(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t && t.length <= MAX_TEXT ? t : null;
}

/** An array of `n` (or any number of, with `n` null) different non-empty strings, or null. */
function strs(v: unknown, n: number | null, max = MAX_ALT): string[] | null {
  if (!Array.isArray(v) || (n !== null && v.length !== n) || v.length > max) return null;
  const out: string[] = [];
  for (const x of v) {
    const t = str(x);
    if (t === null) return null;
    out.push(t);
  }
  return out;
}

const distinct = (xs: readonly string[]) => new Set(xs.map((x) => x.toLowerCase())).size === xs.length;

/** `alt` may be missing (then empty); anything else that is no list of strings drops the item. */
const alts = (v: unknown): string[] | null => (v === undefined ? [] : strs(v, null));

type Parser<T extends Item> = (o: Record<string, unknown>, id: string) => T | null;

const PARSERS: { [K in Kind]: Parser<Bank[K][number]> } = {
  fehler(o, id) {
    const cat = str(o.cat);
    const wrong = str(o.wrong);
    const right = str(o.right);
    const answer = str(o.answer);
    const alt = alts(o.alt);
    if (!cat || !wrong || !right || !answer || !alt) return null;
    const sw = swapped(wrong, right);
    return sw && sw.right === answer ? { id, cat, wrong, right, answer, alt } : null;
  },
  hinweise(o, id) {
    const topic = str(o.topic);
    const clues = strs(o.clues, 3);
    const answer = str(o.answer);
    const alt = alts(o.alt);
    return topic && clues && answer && alt ? { id, topic, clues: clues as [string, string, string], answer, alt } : null;
  },
  jahre(o, id) {
    const cat = str(o.cat);
    const event = str(o.event);
    const year = o.year;
    if (!cat || !event || typeof year !== 'number' || !Number.isInteger(year) || year < YEARS.min || year > YEARS.max) return null;
    return { id, cat, event, year };
  },
  schlag(o, id) {
    const q = str(o.q);
    const right = str(o.right);
    const wrong = strs(o.wrong, 8);
    return q && right && wrong && distinct([right, ...wrong]) ? { id, q, right, wrong } : null;
  },
  triell(o, id) {
    const cat = str(o.cat);
    const q = str(o.q);
    const right = str(o.right);
    const wrong = strs(o.wrong, 3);
    return cat && q && right && wrong && distinct([right, ...wrong]) ? { id, cat, q, right, wrong: wrong as [string, string, string] } : null;
  },
  begriffe(o, id) {
    const def = str(o.def);
    const word = str(o.word);
    const alt = alts(o.alt);
    return def && word && WORD.test(word) && alt && alt.every((a) => WORD.test(a)) ? { id, def, word, alt } : null;
  },
  hundert(o, id) {
    const cat = str(o.cat);
    const q = str(o.q);
    const a = str(o.a);
    const alt = alts(o.alt);
    return cat && q && a && alt ? { id, cat, q, a, alt } : null;
  },
};

/** Items of one file; malformed ones are dropped, never thrown on (the file is untrusted data like anything else). */
export function parseFile<K extends Kind>(kind: K, raw: unknown, base: string = kind): Bank[K] {
  const out: Item[] = [];
  if (!Array.isArray(raw) || !PARSERS[kind]) return out as Bank[K];
  raw.forEach((o, i) => {
    if (!isObj(o)) return;
    const it = (PARSERS[kind] as Parser<Item>)(o, `${base}#${i}`);
    if (it) out.push(it);
  });
  return out as Bank[K];
}

/** `src/words/erbe/triell-2.json` -> `triell-2`. */
export function fileBase(path: string): string {
  return (path.split('/').pop() ?? path).replace(/\.json$/i, '');
}

/** `triell-2` -> `triell`; null for anything that is no known kind. */
export function kindOf(base: string): Kind | null {
  const k = base.replace(/-\d+$/, '');
  return (KINDS as readonly string[]).includes(k) ? (k as Kind) : null;
}

/** Natural order, so `triell-2` comes before `triell-10`. */
const byBase = (a: string, b: string) => fileBase(a).localeCompare(fileBase(b), 'en', { numeric: true });

/** The bank of a set of files (path -> parsed JSON). Pure: `loadBank` and the tests both use it. Unknown kinds are ignored. */
export function bankFrom(files: Record<string, unknown>): Bank {
  const bank = emptyBank();
  for (const path of Object.keys(files).sort(byBase)) {
    const base = fileBase(path);
    const kind = kindOf(base);
    if (kind) (bank[kind] as Item[]).push(...parseFile(kind, files[path], base));
  }
  return bank;
}

let cached: Promise<Bank> | null = null;

/** All JSON files next to this one, each fetched as its own chunk on first use. */
export function loadBank(): Promise<Bank> {
  cached ??= (async () => {
    const lazy = import.meta.glob<unknown>('./*.json', { import: 'default' });
    const files: Record<string, unknown> = {};
    await Promise.all(
      Object.entries(lazy).map(async ([path, load]) => {
        try {
          files[path] = await load();
        } catch {
          // A file that fails to load only costs its items.
        }
      }),
    );
    return bankFrom(files);
  })();
  return cached;
}
