import { ERBE } from '../../config';

/**
 * "Das Erbe": the presenter's German lines. Pure text, no browser APIs.
 *
 * The game logic emits `Say` events (what happened); this file turns one into a subtitle (`text`)
 * and a version for speech synthesis (`speech`). The variant is picked from the event's own random
 * number `v`, never from a local random: every client renders the same wording for the same event,
 * and a test can pin it.
 *
 * Tolerant on purpose: unknown kinds render as empty strings, missing arguments get a neutral
 * wording ("unser Kandidat", no amount), nothing ever prints "undefined" or "NaN".
 */

/** One presenter event as carried in the public state (`says`). */
export interface Say {
  /** Strictly increasing within a round; may go backwards after "Zug zurück". */
  seq: number;
  kind: string;
  args: Record<string, string | number>;
  /** Random non-negative integer: variant = `v % variants.length`. */
  v: number;
}

export type RenderMode = 'text' | 'speech';

/** Everything a variant needs to read its arguments in the right form for `text` or `speech`. */
export interface LineCtx {
  readonly mode: RenderMode;
  /** A name argument, or `fallback` when missing/empty. */
  n(key: string, fallback?: string): string;
  /** Same, first letter capitalised (for the start of a sentence). */
  N(key: string, fallback?: string): string;
  /** "Name, rest" when the name is known, else "Rest" (capitalised): for addressing a player. */
  to(key: string, rest: string): string;
  /** The amount argument as "10.000 €" (text) / "10.000 Euro" (speech); '' when missing. */
  eur(key?: string): string;
  /** Raw numeric value of an argument, `undefined` when missing or not a number. */
  num(key: string): number | undefined;
  /** Any string argument verbatim (trimmed), '' when missing. */
  s(key: string): string;
  /** A list argument ("Anna|Ben|Cem") as "Anna, Ben und Cem". */
  list(key: string, fallback: string): string;
  /** The game's name in the form the mode needs ("1, 2, 3 … das ist es" is spoken as words). */
  title(game: string): string;
  /** Same, for the middle of a sentence: a leading article is lower case ("Allora, das Triell!"). */
  titleMid(game: string): string;
}

export type Variant = (c: LineCtx) => string;

export const GAMES = ['fehler', 'hinweise', 'jahre', 'schlag', 'kopf', 'triell', 'duell'] as const;
export type GameId = (typeof GAMES)[number];

export const KINDS = [
  'welcome',
  'intro',
  'turn',
  'question',
  'correct',
  'wrong',
  'timeout',
  'pass',
  'atRisk',
  'pickOpponent',
  'challenge',
  'kopfWin',
  'schlagSafe',
  'schlagHit',
  'cut',
  'tie',
  'topic',
  'imprevisto',
  'standings',
  'jolly',
  'timeUp',
  'winner',
] as const;
export type Kind = (typeof KINDS)[number];
/** Kinds with a plain variant list (`intro` has one list per game, `question` is read verbatim). */
export type VariantKind = Exclude<Kind, 'intro' | 'question'>;

// ---------------------------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------------------------

/**
 * "12345" -> "12.345". Written by hand instead of `toLocaleString('de-DE')`: that depends on the
 * ICU data of the runtime (small-icu Node, some browsers drop the separator for four digits).
 */
export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return '';
  const r = Math.round(Math.abs(n));
  const digits = String(r).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (n < 0 && r !== 0 ? '-' : '') + digits;
}

/** "10.000 €" for subtitles, "10.000 Euro" for speech. */
export function formatEuro(n: number, mode: RenderMode = 'text'): string {
  const s = formatNumber(n);
  return s ? `${s} ${mode === 'speech' ? 'Euro' : '€'}` : '';
}

/** Answer options "a|b|c" -> ['a','b','c'] (empty entries dropped). */
export function parseOptions(opts: unknown): string[] {
  if (typeof opts !== 'string') return [];
  return opts
    .split('|')
    .map((o) => o.trim())
    .filter(Boolean);
}

const ucfirst = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** "Das Triell" -> "das Triell": a title with a leading article, inside a sentence. */
const lowerArticle = (s: string) => s.replace(/^(Das|Der|Die)(?=\s)/, (a) => a.toLowerCase());

/** `text` + "." unless it already ends in sentence punctuation ("Ach du dickes Ei!" stays as it is). */
const endSentence = (text: string) => /[.!?…][)"'“”«»]*$/.test(text) ? text : `${text}.`;

const TITLES: Record<GameId, { text: string; speech: string }> = {
  fehler: { text: 'Aus Fehlern lernt man', speech: 'Aus Fehlern lernt man' },
  hinweise: { text: '1, 2, 3 … das ist es!', speech: 'Eins, zwei, drei, das ist es!' },
  jahre: { text: 'Die Jahreszahlen', speech: 'Die Jahreszahlen' },
  schlag: { text: 'Der Stromschlag', speech: 'Der Stromschlag' },
  kopf: { text: 'Kopf an Kopf', speech: 'Kopf an Kopf' },
  triell: { text: 'Das Triell', speech: 'Das Triell' },
  duell: { text: 'Das Duell', speech: 'Das Duell' },
};

function makeCtx(args: Record<string, unknown> | undefined, mode: RenderMode): LineCtx {
  const a = args && typeof args === 'object' ? args : {};
  const s = (key: string): string => {
    const x = a[key];
    return typeof x === 'string' ? x.trim() : typeof x === 'number' && Number.isFinite(x) ? String(x) : '';
  };
  const num = (key: string): number | undefined => {
    const x = a[key];
    if (typeof x === 'number') return Number.isFinite(x) ? x : undefined;
    if (typeof x === 'string' && x.trim() !== '') {
      const n = Number(x);
      return Number.isFinite(n) ? n : undefined;
    }
    return undefined;
  };
  const n = (key: string, fallback = 'unser Kandidat') => s(key) || fallback;
  const title = (game: string): string => {
    const t = (TITLES as Record<string, { text: string; speech: string }>)[game];
    return t ? t[mode] : game;
  };
  return {
    mode,
    n,
    N: (key, fallback) => ucfirst(n(key, fallback)),
    to: (key, rest) => (s(key) ? `${s(key)}, ${rest}` : ucfirst(rest)),
    eur: (key = 'amount') => {
      const v = num(key);
      return v === undefined ? '' : formatEuro(v, mode);
    },
    num,
    s,
    list: (key, fallback) => {
      const names = s(key)
        .split(/[|,]/)
        .map((x) => x.trim())
        .filter(Boolean);
      if (names.length === 0) return fallback;
      if (names.length === 1) return names[0];
      return `${names.slice(0, -1).join(', ')} und ${names[names.length - 1]}`;
    },
    title,
    titleMid: (game) => lowerArticle(title(game)),
  };
}

// ---------------------------------------------------------------------------------------------
// Variants
// ---------------------------------------------------------------------------------------------

/** Rules per game, two or three sentences (spoken, so no more), at least four wordings each. The screen shows the full rule text (ui.ts). */
export const INTRO_VARIANTS: Record<GameId, Variant[]> = {
  fehler: [
    (c) => `${c.title('fehler')}! In jedem bekannten Satz steckt ein falsches Wort, und ihr tippt das richtige ein. Richtig bringt Geld, aber zwei Fehler, und es wird gefährlich. Drückt auf Bereit, wenn ihr loslegen wollt.`,
    (c) => `Erste Runde: ${c.titleMid('fehler')}. Ich zeige einen berühmten Titel mit einem falschen Wort, und ihr findet das richtige, reihum und gegen die Uhr. Zweimal daneben, und ihr seid in Gefahr.`,
    (c) => `Allora, es geht los mit ${c.titleMid('fehler')}! Ein Wort ist falsch, ihr tippt das richtige und sendet es mit der Eingabetaste. Wer zweimal danebenliegt, landet im Kopf an Kopf.`,
    () => `Aufgepasst, liebe Zuschauer: In diesen Sätzen hat sich ein Fehler eingeschlichen. Tippt das richtige Wort ein, bevor die Zeit abläuft, denn zwei Fehler bringen euch in Gefahr.`,
  ],
  hinweise: [
    (c) => `${c.title('hinweise')} Ich nenne ein Thema und dazu bis zu drei Hinweise, einen nach dem anderen. Wer früher richtig rät, bekommt mehr Geld. Drückt auf Bereit, wenn ihr so weit seid.`,
    (c) => `Weiter mit ${c.titleMid('hinweise')} Je weniger Hinweise ihr braucht, desto mehr Geld gibt es, und ihr tippt eure Lösung selbst ein. Zweimal hintereinander daneben, und ihr seid in Gefahr.`,
    () => `Jetzt wird gerätselt! Zu einem Thema gibt es bis zu drei Hinweise, und wer früh richtig liegt, kassiert mehr. Zwei Fehlversuche in Folge bedeuten Gefahr.`,
    (c) => `Bravo, weiter geht es mit ${c.titleMid('hinweise')} Ein Thema, drei Hinweise, und die Uhr drängt. Früh geraten lohnt sich, aber wer zweimal hintereinander danebenliegt, muss zittern.`,
  ],
  jahre: [
    (c) => `${c.title('jahre')}! Zu jeder Frage gibt es vier Jahre, und nur eins stimmt. Ihr klickt es an oder drückt die passende Zahl. Zwei Fehler, und ihr seid in Gefahr.`,
    (c) => `Jetzt kommen ${c.titleMid('jahre')}: Ich stelle eine Frage, ihr wählt aus vier Jahren das richtige, und zwar reihum. Wer zweimal danebenliegt, ist in Gefahr. Drückt auf Bereit, wenn es losgehen kann.`,
    () => `Wann war das noch gleich? Aus vier Jahren wählt ihr das richtige, und die Zeit dafür ist knapp. Richtig bringt Geld, bei zwei Fehlern wird es gefährlich.`,
    (c) => `Allora, ${c.titleMid('jahre')}! Vier Jahre stehen zur Wahl, nur eins ist richtig, und jeder kommt reihum dran. Zwei Fehler bringen euch in Gefahr.`,
  ],
  schlag: [
    (c) => `${c.title('schlag')}! Neun Antworten, nur eine ist richtig, und genau die wollt ihr nicht. Ihr wählt reihum, und wer sie erwischt, bekommt den Schlag und muss ins Kopf an Kopf.`,
    (c) => `Jetzt wird es elektrisch: ${c.titleMid('schlag')}! Wählt eine der neun Antworten, aber bloß nicht die richtige, sonst gibt es den Stromschlag und ein Duell. Geld gibt es hier nicht zu holen. Drückt auf Bereit, wenn ihr euch traut.`,
    () => `Vorsicht, liebe Zuschauer, hier ist Wissen gefährlich: Unter neun Antworten verbirgt sich die richtige, und jede Antwort darf nur einmal gewählt werden. Wer sie erwischt, bekommt den Stromschlag und muss ins Kopf an Kopf.`,
    (c) => `Mamma mia, ${c.titleMid('schlag')}! Neun Antworten, nur eine stimmt, und die wollt ihr auf keinen Fall treffen. Wer die Antwort kennt, weiß also, was er meiden muss.`,
  ],
  kopf: [
    (c) => `${c.title('kopf')}! Zu einer Erklärung erscheinen nach und nach die Buchstaben, und eure Schachuhr läuft. Wem die Zeit ausgeht, verliert. Wer ein Wort nicht kennt, kann passen, das kostet aber Zeit.`,
    (c) => `Jetzt wird es ernst: ${c.titleMid('kopf')}. Der Sieger bekommt die Hälfte vom Geld des Gegners plus Bonus, im Stechen scheidet der Verlierer aus. Drückt auf Bereit, wenn ihr euch traut.`,
    () => `Zwei Kandidaten, eine Schachuhr und ein gesuchtes Wort, dessen Buchstaben nach und nach erscheinen. Es läuft immer nur die Uhr dessen, der dran ist, und wem zuerst die Zeit ausgeht, hat verloren.`,
    (c) => `Ring frei für ${c.titleMid('kopf')}! Ich lese die Erklärung vor, ihr ratet gegen die Uhr, und der Sieger holt sich die Hälfte vom Geld des anderen. Ein unbekanntes Wort könnt ihr gegen Zeit passen.`,
  ],
  triell: [
    (c) => `${c.title('triell')}! Ihr wählt reihum ein Thema mit einem Wert, falsche Antworten wandern zum Nächsten weiter. Wer am Ende das wenigste Geld hat, scheidet aus. Drückt auf Bereit, wenn ihr euch gewappnet fühlt.`,
    (c) => `Jetzt folgt ${c.titleMid('triell')}: Wer dran ist, sucht sich ein Thema aus, und wer falsch liegt, reicht die Frage weiter. Aber Vorsicht, es gibt auch ein Überraschungsthema, bei dem ihr allein antwortet.`,
    () => `Themen mit Werten, Fragen, die weiterwandern, und ein Überraschungsthema, bei dem ein Fehler den anderen Geld schenkt: Das ist das Triell. Der mit dem wenigsten Geld scheidet aus.`,
    (c) => `Allora, ${c.titleMid('triell')}! Wählt euer Thema weise, wer das wenigste Geld hat, beginnt, und am Ende ist für den Letzten Schluss.`,
  ],
  duell: [
    (c) => `${c.title('duell')}! Hundert versteckte Sekunden laufen, und wer beim Ablauf am Zug ist, gewinnt alles. Wer richtig antwortet, bleibt dran, wer danebenliegt, lässt den anderen kontern. Wer führt, hat einen Joker.`,
    (c) => `Zum Finale: ${c.titleMid('duell')}. Niemand weiß, wie viel Zeit noch bleibt, und wer am Zug ist, wenn die Uhr abläuft, gewinnt das ganze Spiel. Drückt auf Bereit, wenn ihr so weit seid.`,
    () => `Letzte Runde, liebe Zuschauer! Hundert geheime Sekunden entscheiden alles, und der Führende darf einmal den Joker ziehen. Wer falsch antwortet, gibt dieselbe Frage an den Gegner.`,
    (c) => `Und nun ${c.titleMid('duell')}! Die Uhr tickt im Verborgenen, und wer dann am Zug ist, nimmt alles mit. Der Joker rettet euch einmal vor einer Frage, ein Fehler gibt dem Gegner die Chance zum Konter.`,
  ],
};

/** The Kopf an Kopf with more than four players still in: the loser is out, no money changes hands. */
export const INTRO_KO: Variant[] = [
  (c) => `${c.title('kopf')}! Zu einer Erklärung erscheinen nach und nach die Buchstaben, und eure Schachuhr läuft. Wem die Zeit ausgeht, scheidet aus, und es geht kein Geld über den Tisch. Wer ein Wort nicht kennt, kann passen, das kostet Zeit.`,
  (c) => `Jetzt wird es ernst: ${c.titleMid('kopf')}. Solange mehr als vier von euch im Spiel sind, ist der Verlierer raus. Es läuft immer nur die Uhr dessen, der dran ist.`,
  () => `Zwei Kandidaten, eine Schachuhr und ein gesuchtes Wort, dessen Buchstaben nach und nach erscheinen. Wem zuerst die Zeit ausgeht, muss gehen. Drückt auf Bereit, wenn ihr so weit seid.`,
  (c) => `Ring frei für ${c.titleMid('kopf')}! Ich lese die Erklärung vor, ihr ratet gegen die Uhr, und wer verliert, scheidet aus. Ein unbekanntes Wort könnt ihr gegen Zeit passen.`,
];

/** `kopfWin` of a knockout duel (`out` argument): the loser is out. */
export const KO_WIN: Variant[] = [
  (c) => `${c.N('winner')} gewinnt das Duell, ${c.n('loser', 'der andere')} scheidet aus!`,
  (c) => `Bravissimo, ${c.n('winner', 'Sieger')}! Du bleibst im Spiel, ${c.n('loser', 'dein Gegner')} ist ausgeschieden.`,
  (c) => `Das war's für ${c.n('loser', 'den Verlierer')}! ${c.N('winner')} ist weiter.`,
  (c) => `Entscheidung im Kopf an Kopf: ${c.N('winner')} bleibt, ${c.n('loser', 'der andere')} ist raus.`,
];

export const VARIANTS: Record<VariantKind, Variant[]> = {
  welcome: [
    () => `Herzlich willkommen, liebe Zuschauer, zu Das Erbe! Wer von euch nimmt am Ende das Geld mit nach Hause?`,
    () => `Buonasera und willkommen bei Das Erbe! Heute wird gerätselt, gezittert und gewonnen.`,
    () => `Allora, liebe Zuschauer: Willkommen zu Das Erbe! Viele Kandidaten, aber nur ein Erbe.`,
    () => `Das Erbe beginnt! Kluge Köpfe, große Summen, und am Ende gewinnt nur einer. Viel Glück euch allen!`,
    () => `Hereinspaziert zu Das Erbe! Haltet die Daumen und die Köpfe bereit, es geht los.`,
  ],
  turn: [
    (c) => c.to('player', 'du bist dran!'),
    (c) => `Jetzt ${c.s('player') ? `bist du an der Reihe, ${c.s('player')}` : 'seid ihr an der Reihe'}.`,
    (c) => c.to('player', 'die Bühne gehört dir!'),
    (c) => c.to('player', 'auf geht\'s, konzentrier dich!'),
    (c) => (c.s('player') ? `Weiter mit ${c.s('player')}: Du bist am Zug!` : 'Weiter geht es, du bist am Zug!'),
  ],
  correct: [
    (c) => (c.eur() && (c.num('amount') ?? 0) > 0 ? `Bravissimo, ${c.n('player', 'mein Lieber')}! Das bringt dir ${c.eur()}.` : `Bravissimo, ${c.n('player', 'mein Lieber')}, das war richtig!`),
    (c) => ((c.num('amount') ?? 0) > 0 ? `Richtig! ${c.eur()} wandern auf dein Konto, ${c.n('player', 'mein Lieber')}.` : c.to('player', 'richtig, weiter so!')),
    (c) => ((c.num('amount') ?? 0) > 0 ? c.to('player', `genau so! Das macht ${c.eur()}.`) : c.to('player', 'genau, das sitzt!')),
    (c) => ((c.num('amount') ?? 0) > 0 ? `Ja, richtig${c.s('player') ? ', ' + c.s('player') : ''}! ${c.eur()} für dich.` : `Ja, richtig${c.s('player') ? ', ' + c.s('player') : ''}!`),
    (c) => ((c.num('amount') ?? 0) > 0 ? c.to('player', `ausgezeichnet, ${c.eur()} mehr im Topf!`) : c.to('player', 'ausgezeichnet, das war richtig!')),
  ],
  wrong: [
    (c) => `${c.to('player', 'das war leider falsch.')}${reveal(c)}`,
    (c) => `Mamma mia, ${c.n('player', 'mein Lieber')}, das stimmt nicht.${reveal(c)}`,
    (c) => `${c.to('player', 'knapp daneben, aber leider falsch.')}${reveal(c)}`,
    (c) => `${c.to('player', 'schade, das war nicht richtig.')}${reveal(c)}`,
    (c) => `Autsch! ${c.to('player', 'das war leider falsch.')}${reveal(c)}`,
  ],
  timeout: [
    (c) => `${c.to('player', 'die Zeit ist um!')}${reveal(c)}`,
    (c) => `Zu spät, ${c.n('player', 'mein Lieber')}, die Zeit ist abgelaufen.${reveal(c)}`,
    (c) => `Stopp! ${c.to('player', 'die Uhr ist leider abgelaufen.')}${reveal(c)}`,
    (c) => `Tick, tack, aus! ${c.to('player', 'die Zeit ist um.')}${reveal(c)}`,
  ],
  pass: [
    (c) => `Die Frage geht weiter an ${c.n('player', 'den Nächsten')}.`,
    (c) => c.to('player', 'jetzt bist du dran, die Frage wandert zu dir!'),
    (c) => `Weitergereicht an ${c.n('player', 'den Nächsten')}: Kannst du es besser?`,
    (c) => c.to('player', 'die Frage gehört jetzt dir.'),
  ],
  atRisk: [
    (c) => c.to('player', 'du bist in Gefahr! Es geht ins Kopf an Kopf.'),
    (c) => `Oh, ${c.n('player')} muss ins Kopf an Kopf!`,
    (c) => `Achtung, ${c.n('player')}: Wer in Gefahr ist, muss ins Kopf an Kopf.`,
    (c) => `Mamma mia, ${c.n('player')} ist in Gefahr und muss ins Kopf an Kopf!`,
  ],
  pickOpponent: [
    (c) => c.to('player', 'wen willst du herausfordern?'),
    (c) => c.to('player', 'du hast die Wahl: Wer ist dein Gegner?'),
    (c) => c.to('player', 'such dir einen Gegner aus!'),
    (c) => `Allora, ${c.n('player', 'mein Lieber')}, wen rufst du ins Kopf an Kopf?`,
  ],
  challenge: [
    (c) => `${c.N('player')} fordert ${c.n('opponent', 'den anderen')} heraus! Kopf an Kopf!`,
    (c) => `Das Duell lautet: ${c.n('player')} gegen ${c.n('opponent', 'den Herausforderer')}!`,
    (c) => `${c.n('opponent', 'Gegner')}, ${c.n('player', 'dein Herausforderer')} fordert dich heraus. Viel Glück euch beiden!`,
    (c) => `Ring frei für ${c.n('player', 'unseren Kandidaten')} und ${c.n('opponent', 'seinen Gegner')}!`,
  ],
  kopfWin: [
    (c) => (c.num('amount') ? (kopfShare(c) > 0 ? `${c.N('winner')} gewinnt das Duell und holt ${c.eur()}, davon ${share(c)} von ${c.n('loser', 'dem anderen')}!` : `${c.N('winner')} gewinnt das Duell und holt ${c.eur()} aus dem Topf!`) : `${c.N('winner')} gewinnt das Stechen, ${c.n('loser', 'der andere')} scheidet aus!`),
    (c) => (c.num('amount') ? (kopfShare(c) > 0 ? `Bravissimo, ${c.n('winner', 'Sieger')}! ${share(c)} wandern von ${c.n('loser', 'deinem Gegner')} zu dir, dazu kommt der Bonus: zusammen ${c.eur()}.` : `Bravissimo, ${c.n('winner', 'Sieger')}! ${c.eur()} Bonus aus dem Topf gehen an dich, ${c.n('loser', 'dein Gegner')} verliert nichts.`) : `Entscheidung im Stechen: ${c.N('winner')} bleibt, ${c.n('loser', 'der andere')} ist raus.`),
    (c) => (c.num('amount') ? `Das Kopf an Kopf geht an ${c.n('winner')} und bringt ${c.eur()}, ${c.n('loser', 'der andere')} verliert ${kopfShare(c) > 0 ? share(c) : 'nichts'}.` : `Das war's für ${c.n('loser', 'den Verlierer')}! ${c.N('winner')} gewinnt das Stechen.`),
    (c) => (c.num('amount') ? (kopfShare(c) > 0 ? `Sieg für ${c.n('winner')}! ${share(c)} wechseln den Besitzer, dazu gibt es den Bonus aus dem Topf, ${c.n('loser', 'der andere')} muss leider zahlen.` : `Sieg für ${c.n('winner')}! Der Bonus von ${c.eur()} geht aus dem Topf an den Sieger, ${c.n('loser', 'der andere')} muss nichts zahlen.`) : `Bravissimo, ${c.n('winner', 'Sieger')}! ${c.N('loser', 'Der andere')} muss gehen.`),
  ],
  schlagSafe: [
    (c) => `Glück gehabt, ${c.n('player', 'mein Lieber')}, kein Stromschlag!`,
    (c) => `Sicher! ${c.N('player')} bleibt verschont.`,
    (c) => `Puh, ${c.n('player', 'mein Lieber')}, nichts passiert.`,
    (c) => `Falsche Antwort, aber genau die richtige Wahl: ${c.N('player')} ist sicher.`,
  ],
  schlagHit: [
    (c) => `Zack! ${c.N('player')} hat die richtige Antwort und kriegt den Stromschlag!`,
    (c) => `Mamma mia, ${c.n('player', 'mein Lieber')}, das war die richtige Antwort, und die wolltest du nicht! Stromschlag!`,
    (c) => `Funken fliegen! Der Stromschlag trifft ${c.n('player')}.`,
    (c) => `Autsch, ${c.n('player', 'mein Lieber')}, Volltreffer: Das war die richtige Antwort, also gibt es den Schlag.`,
  ],
  cut: [
    (c) => `${c.N('player')} scheidet aus.`,
    (c) => `Das war's für ${c.n('player')}, leider ausgeschieden.`,
    (c) => `${c.N('player')} muss uns verlassen. Danke fürs Mitspielen!`,
    (c) => `Arrivederci, ${c.n('player', 'mein Lieber')}! Du scheidest aus.`,
  ],
  tie: [
    (c) => `Gleichstand auf dem letzten Platz zwischen ${c.list('players', 'mehreren Kandidaten')}! Ein Stechen entscheidet.`,
    (c) => `Das gibt es doch nicht: ${c.list('players', 'Mehrere Kandidaten')} liegen gleichauf. Kopf an Kopf!`,
    (c) => `Patt zwischen ${c.list('players', 'mehreren Kandidaten')}! Jetzt muss das Stechen ran.`,
    (c) => `Mamma mia, ${c.list('players', 'mehrere Kandidaten')} sind am Ende gleichauf. Das Stechen muss entscheiden!`,
  ],
  topic: [
    (c) => endSentence(`${c.N('player')} wählt ${c.s('topic') || 'ein Thema'}${c.eur('value') ? ` für ${c.eur('value')}` : ''}`),
    (c) => `${c.s('topic') || 'Dieses Thema'}${c.eur('value') ? ` für ${c.eur('value')}` : ''}, gute Wahl, ${c.n('player', 'mein Lieber')}!`,
    (c) => `Thema ${c.s('topic') || 'gewählt'}${c.eur('value') ? `, ${c.eur('value')} stehen auf dem Spiel` : ''}. Bitte, ${c.n('player', 'mein Lieber')}!`,
    (c) => endSentence(`${c.N('player')} geht auf ${c.s('topic') || 'ein Thema'}${c.eur('value') ? `: Es geht um ${c.eur('value')}` : ''}`),
  ],
  imprevisto: [
    (c) => `Imprevisto! ${c.n('player', 'Mein Lieber')}, beim Thema ${c.s('topic') || 'Überraschung'}: zwei, drei oder vier Antworten? Das sind 20, 40 oder 60 Tausend Euro.`,
    (c) => `Überraschung, ${c.n('player', 'mein Lieber')}! ${c.s('topic') || 'Dieses Thema'} ist ein Imprevisto. Wie viele Antworten traust du dir zu: zwei, drei oder vier?`,
    (c) => `Mamma mia, ein Überraschungsthema${c.s('topic') ? ': ' + c.s('topic') : ''}! ${c.to('player', 'zwei, drei oder vier Antworten?')}`,
    (c) => `Das Risiko steigt, ${c.n('player', 'mein Lieber')}: ${c.s('topic') || 'Dieses Thema'} als Imprevisto, zwei, drei oder vier Antworten, 20, 40 oder 60 Tausend Euro!`,
  ],
  standings: [
    (c) => `${c.N('leader', 'Unser Spitzenreiter')} führt${c.eur() ? ` mit ${c.eur()}` : ''}.`,
    (c) => `Zwischenstand: ${c.n('leader', 'Der Spitzenreiter')} liegt vorn${c.eur() ? ` mit ${c.eur()}` : ''}.`,
    (c) => `An der Spitze steht ${c.n('leader', 'unser Spitzenreiter')}${c.eur() ? `, mit ${c.eur()}` : ''}.`,
    (c) => `Im Moment hat ${c.n('leader', 'unser Spitzenreiter')}${c.eur() ? ` mit ${c.eur()}` : ''} die Nase vorn.`,
  ],
  jolly: [
    (c) => `${c.N('player')} setzt den Joker ein, die Frage wird übersprungen!`,
    (c) => `Jolly! ${c.N('player')} überspringt die Frage.`,
    (c) => `Der Joker ist im Spiel: ${c.n('player')} winkt die Frage durch.`,
    (c) => `Mamma mia, ${c.n('player')} zieht den Jolly!`,
  ],
  timeUp: [
    () => 'Die Zeit ist abgelaufen!',
    () => 'Stopp! Die hundert Sekunden sind vorbei.',
    () => 'Aus und vorbei, die Uhr ist abgelaufen!',
    () => 'Zeit, liebe Zuschauer! Die Uhr ist stehen geblieben.',
  ],
  winner: [
    (c) => `Bravissimo, ${c.n('player', 'mein Lieber')}! ${c.eur() ? `Du nimmst ein Erbe von ${c.eur()} mit nach Hause!` : 'Du nimmst das Erbe mit nach Hause!'}`,
    (c) => `${c.N('player')} gewinnt das Erbe und nimmt ${c.eur() ? c.eur() : 'das ganze Geld'} mit nach Hause! Applaus!`,
    (c) => `Und der Sieger ist ${c.n('player')}! ${c.eur() ? `Ein Erbe von ${c.eur()} geht mit nach Hause.` : 'Das Erbe geht mit nach Hause.'}`,
    (c) => `Liebe Zuschauer, wir haben einen Gewinner: ${c.n('player')} nimmt ${c.eur() ? `ein Erbe von ${c.eur()}` : 'das Erbe'} mit nach Hause! Complimenti!`,
  ],
};

/**
 * Money of a Kopf an Kopf: the event's `amount` is the winner's whole gain (share taken from the
 * loser + `ERBE.kopfBonus` from the bank). The loser only loses the share (same idea as `kopfWinText` in ui.ts).
 */
const kopfShare = (c: LineCtx): number => Math.max(0, (c.num('amount') ?? 0) - ERBE.kopfBonus);
const share = (c: LineCtx): string => formatEuro(kopfShare(c), c.mode);

/** " Richtig wäre: X." when the answer is known, else nothing. */
function reveal(c: LineCtx): string {
  const a = c.s('answer');
  return a ? ` Richtig wäre: ${endSentence(a)}` : '';
}

// ---------------------------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------------------------

/** Picks `list[v % list.length]`, tolerant of negative, fractional or non-finite `v`. */
export function pick<T>(list: readonly T[], v: number): T {
  const i = Number.isFinite(v) ? Math.abs(Math.trunc(v)) % list.length : 0;
  return list[i];
}

const collapse = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Things speech engines stumble over: ellipsis and dashes become a comma pause, "€" a word. */
function forSpeech(s: string): string {
  return collapse(
    s
      .replace(/€/g, ' Euro')
      .replace(/\s*[…–—]\s*/g, ', ')
      .replace(/\.{3}/g, ', ')
      .replace(/[*_#<>]/g, ' ')
      .replace(/,\s*,/g, ',')
      .replace(/,\s*([.!?])/g, '$1')
      .replace(/,$/, '.'),
  );
}

/** Question text: the text verbatim, options as "A: …". */
function renderQuestion(args: Record<string, unknown> | undefined): { text: string; speech: string } {
  const c = makeCtx(args, 'text');
  const q = c.s('q');
  const opts = parseOptions((args as Record<string, unknown> | undefined)?.opts);
  const labelled = opts.map((o, i) => `${String.fromCharCode(65 + (i % 26))}: ${o}`);
  const text = collapse([q, labelled.join(' · ')].filter(Boolean).join(' '));
  const spoken = labelled.join(', ');
  const qSpeech = q && spoken && !/[.!?:…]$/.test(q) ? `${q}.` : q;
  const speech = collapse([qSpeech, spoken].filter(Boolean).join(' ')).replace(/€/g, ' Euro');
  return { text, speech };
}

/**
 * Subtitle and speech text for one event. Unknown kind (or garbage input) -> empty strings.
 */
export function renderSay(s: Say): { text: string; speech: string } {
  const empty = { text: '', speech: '' };
  if (!s || typeof s !== 'object' || typeof s.kind !== 'string') return empty;
  const args = s.args && typeof s.args === 'object' ? (s.args as Record<string, unknown>) : {};
  if (s.kind === 'question') return renderQuestion(args);
  let variant: Variant | undefined;
  if (s.kind === 'intro') {
    const game = typeof args.game === 'string' ? args.game : '';
    const list = (INTRO_VARIANTS as Record<string, Variant[] | undefined>)[game];
    // A game we have no rules for: a neutral line instead of silence.
    variant = list ? pick(list, s.v) : () => 'Neues Spiel, neue Chance!';
    // The Kopf an Kopf of a knockout (more than four players in) has its own rules text: the loser is out.
    if (game === 'kopf' && args.ko) variant = pick(INTRO_KO, s.v);
  } else if (s.kind === 'kopfWin' && args.out) {
    variant = pick(KO_WIN, s.v);
  } else if (Object.prototype.hasOwnProperty.call(VARIANTS, s.kind)) {
    variant = pick(VARIANTS[s.kind as VariantKind], s.v);
  }
  if (!variant) return empty;
  return {
    text: collapse(variant(makeCtx(args, 'text'))),
    speech: forSpeech(variant(makeCtx(args, 'speech'))),
  };
}
