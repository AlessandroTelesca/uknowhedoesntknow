import { AHNUNG, ERBE, NET, ZEIG } from '../config';
import { el } from '../ui/dom';

export type GameId = 'whoami' | 'sags' | 'gleich' | 'zeig' | 'ahnungslos' | 'slf' | 'erbe';

export interface GameInfo {
  id: GameId;
  title: string;
  blurb: string;
  /** Fewest players a round can start with. */
  min: number;
  /** Most players a round can start with: 4 for every game but "Das Erbe" (8). A room above it can play the others only after people leave. */
  max: number;
}

/** Whether a round of `game` can start with `n` players in the room. */
export const gameFits = (game: GameInfo, n: number): boolean => n >= game.min && n <= game.max;

/** Why a round of `game` cannot start with `n` players ("Höchstens vier Spieler." / "Mindestens drei Spieler."), null when it can. */
export function playerLimitNote(game: GameInfo, n: number): string | null {
  if (n > game.max) return `Höchstens ${countWord(game.max)} Spieler.`;
  if (n < game.min) return `Mindestens ${countWord(game.min)} Spieler.`;
  return null;
}

export const GAMES: readonly GameInfo[] = [
  { id: 'whoami', title: 'Wer bin ich?', blurb: 'Bild über dem Kopf, Ja/Nein-Fragen, geheime Abstimmung.', min: 2, max: NET.defaultSeats },
  { id: 'sags', title: "Sag's anders", blurb: 'Wort erklären, ohne die verbotenen Wörter.', min: 2, max: NET.defaultSeats },
  { id: 'gleich', title: 'Gleich gedacht', blurb: 'Alle schreiben ein Wort, bis alle dasselbe denken. Ohne Absprache.', min: 2, max: NET.defaultSeats },
  { id: 'zeig', title: 'Zeig drauf', blurb: 'Wer würde am ehesten …? Alle zeigen gleichzeitig, mit dem Blick.', min: ZEIG.minPlayers, max: NET.defaultSeats },
  { id: 'ahnungslos', title: 'Ahnungslos', blurb: 'Alle kennen das Wort, nur einer nicht. Reihum ein Wort dazu, dann: Wer ist ahnungslos?', min: AHNUNG.minPlayers, max: NET.defaultSeats },
  { id: 'slf', title: 'Stadt, Land, Fluss', blurb: 'Ein Buchstabe, sechs Kategorien. Oder: Bilder suchen statt schreiben.', min: 2, max: NET.defaultSeats },
  { id: 'erbe', title: 'Das Erbe', blurb: 'Quizshow mit Moderator: Aufwärmrunden, Kopf an Kopf, Triell und das 100-Sekunden-Duell.', min: ERBE.minPlayers, max: NET.maxSeats },
];

/** A game's own switch in the lobby bar (the host picks a mode right before starting). */
export interface LobbyOption {
  label: string;
  choices: readonly (readonly [text: string, value: string])[];
  value: string;
  set(value: string): void;
}

/** "zwei", "drei" … "acht" for "Mindestens drei Spieler." */
export const countWord = (n: number) => ['null', 'ein', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht'][n] ?? String(n);

export interface LobbyRoom {
  isHost(): boolean;
  hostName(): string;
  players(): number;
  /** No round running and no end screen open. */
  idle(): boolean;
  /** Solo benchmark: rounds are against bots. */
  solo: boolean;
  start(id: GameId): void;
  /** Host only: a mode switch for the selected game, if it has one. */
  option?(id: GameId): LobbyOption | null;
  /** State of the built-in decks, for games that draw from them (null: the game doesn't). */
  deckNote?(id: GameId): string | null;
}

/** Keys: G starts the chosen game, T switches it (the host keeps the mouse look). */
const KEYS = { start: 'KeyG', next: 'KeyT' } as const;

/**
 * Top bar between rounds: which minigame is next and who can start it. The host picks the game;
 * the others just see whom they're waiting for.
 */
export class GameLobby {
  private root = el('div', 'wi-bar wi-lobby');
  private key = '';
  selected: GameId = 'whoami';

  constructor(
    host: HTMLElement,
    private room: LobbyRoom,
  ) {
    this.root.hidden = true;
    host.append(this.root);
    addEventListener('keydown', (e) => {
      if (e.repeat || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (!this.room.idle() || !this.room.isHost()) return;
      if (e.code === KEYS.next) this.pick(this.nextGame().id);
      else if (e.code === KEYS.start && this.canStart) this.room.start(this.selected);
    });
  }

  private get game(): GameInfo {
    return GAMES.find((g) => g.id === this.selected)!;
  }

  private get canStart(): boolean {
    return gameFits(this.game, this.room.players());
  }

  /** The game after the selected one; games the room is too big for are skipped (grey in the bar). */
  private nextGame(): GameInfo {
    const n = this.room.players();
    const i = GAMES.findIndex((g) => g.id === this.selected);
    for (let k = 1; k <= GAMES.length; k++) {
      const g = GAMES[(i + k) % GAMES.length];
      if (n <= g.max) return g;
    }
    return GAMES[(i + 1) % GAMES.length];
  }

  pick(id: GameId): void {
    this.selected = id;
    this.key = '';
    this.update();
  }

  /** Per frame; rebuilds only when something it shows changed. */
  update(): void {
    const r = this.room;
    const idle = r.idle();
    // The room grew past the selected game's limit (it is greyed): move on to the next game that takes everyone.
    if (r.players() > this.game.max) {
      const next = this.nextGame();
      if (r.players() <= next.max) this.selected = next.id;
    }
    const opt = r.isHost() ? (r.option?.(this.selected) ?? null) : null;
    const deck = r.deckNote?.(this.selected) ?? null;
    const key = `${idle}|${r.players()}|${r.isHost()}|${r.hostName()}|${this.selected}|${opt?.value ?? ''}|${deck}`;
    if (key === this.key) return;
    this.key = key;
    this.root.hidden = !idle;
    if (!idle) return;
    const l = this.root;
    l.replaceChildren();
    if (!r.isHost()) {
      l.append(el('strong', '', 'Minigame'), el('span', '', `Warte, bis ${r.hostName()} ein Spiel startet …`));
      if (deck) l.append(el('span', 'note deck-note', deck));
      return;
    }
    const seg = el('div', 'seg');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', 'Minigame');
    for (const g of GAMES) {
      const b = el('button', '', g.title);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(g.id === this.selected));
      // Too many people for this game: grey, with the reason.
      if (r.players() > g.max) {
        b.disabled = true;
        b.title = playerLimitNote(g, r.players()) ?? '';
      }
      b.addEventListener('click', () => this.pick(g.id));
      seg.append(b);
    }
    l.append(seg);
    if (opt) {
      const mode = el('div', 'seg');
      mode.setAttribute('role', 'group');
      mode.setAttribute('aria-label', opt.label);
      for (const [text, v] of opt.choices) {
        const b = el('button', '', text);
        b.type = 'button';
        b.setAttribute('aria-pressed', String(v === opt.value));
        b.addEventListener('click', () => opt.set(v));
        mode.append(b);
      }
      l.append(mode);
    }
    const game = this.game;
    const row = el('div', 'wi-actions');
    if (this.canStart) {
      row.append(el('span', 'note', r.solo ? `Testrunde gegen Bots · ${game.blurb}` : `${r.players()} im Raum · ${game.blurb}`));
      const b = el('button', 'btn big', 'Runde starten [G]');
      b.type = 'button';
      b.addEventListener('click', () => r.start(this.selected));
      row.append(b, el('span', 'note', 'T wechselt das Spiel'));
    } else if (r.players() > game.max) row.append(el('span', '', `${game.title}: höchstens ${countWord(game.max)} Spieler.`), el('span', 'note', 'T wechselt das Spiel'));
    else if (r.players() >= 2) row.append(el('span', '', `${game.title}: mindestens ${countWord(game.min)} Spieler.`), el('span', 'note', 'T wechselt das Spiel · Link teilen: Esc → Link kopieren'));
    else row.append(el('span', '', 'Warte auf Mitspieler …'), el('span', 'note', 'Link teilen: Esc → Link kopieren'));
    l.append(row);
    if (deck) l.append(el('span', 'note deck-note', deck));
  }
}
