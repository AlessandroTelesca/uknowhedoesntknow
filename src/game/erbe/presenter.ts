/**
 * "Das Erbe": the presenter ("Moderator"), a text-to-speech bot that reads the game's `says`.
 *
 * The game state is re-published on every change and every heartbeat, so the same `Say` arrives
 * many times; `feed` speaks each one at most once. Lines never pile up: the presenter is part of
 * the game, so a line that is already stale when its turn comes is dropped. Everything the browser
 * provides (speech synthesis, utterance class, timers) is injectable, so the logic runs in tests.
 */
import { SCHAFFNER } from '../../config';
import { pickVoice, type VoiceLike } from '../../audio/speechVoice';
import { renderSay, type Say } from './lines';

export { pickVoice, type VoiceLike };

/** The part of `SpeechSynthesisUtterance` we set and listen to. */
export interface UtteranceLike {
  lang: string;
  voice: VoiceLike | null;
  rate: number;
  pitch: number;
  volume: number;
  onend: ((ev?: unknown) => void) | null;
  onerror: ((ev?: unknown) => void) | null;
}
export type UtteranceCtor = new (text: string) => UtteranceLike;

/** The part of `speechSynthesis` we use. */
export interface SpeechSynthesisLike {
  speak(u: UtteranceLike): void;
  cancel(): void;
  getVoices(): readonly VoiceLike[];
  addEventListener?(type: 'voiceschanged', fn: () => void): void;
  removeEventListener?(type: 'voiceschanged', fn: () => void): void;
}

export interface PresenterOptions {
  /** The "Durchsagen" slider (0..1.5), read on every utterance so changes apply at once. */
  volume: () => number;
  /** Floor the volume at the Schaffner's minimum (default true: the presenter is gameplay). */
  important?: boolean;
  /** Default: `window.speechSynthesis` when present, else the presenter is silent (subtitles only). */
  synth?: SpeechSynthesisLike | null;
  /** Default: the global `SpeechSynthesisUtterance`. */
  Utterance?: UtteranceCtor;
  /** Name of the voice chosen in the settings ("Sprachausgabe"), '' = best German one. */
  preferredVoice?: () => string;
  rate?: number;
  pitch?: number;
  /** Test hooks, default the global timers. */
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (h: unknown) => void;
}

/** Chrome cuts an utterance after about 15 seconds; chunks stay well below that. */
export const MAX_CHUNK = 180;

/**
 * Splits speech into chunks of at most `max` characters, at sentence ends first, then at commas,
 * then at spaces; short sentences are merged back so the voice keeps a natural flow.
 */
export function splitSpeech(text: string, max = MAX_CHUNK): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const pieces: string[] = [];
  for (const sentence of clean.split(/(?<=[.!?…:;])\s+/)) {
    if (sentence.length <= max) {
      pieces.push(sentence);
      continue;
    }
    for (const part of sentence.split(/(?<=,)\s+/)) {
      if (part.length <= max) {
        pieces.push(part);
        continue;
      }
      let rest = part;
      while (rest.length > max) {
        let cut = rest.lastIndexOf(' ', max);
        if (cut <= 0) cut = max; // a single word longer than the limit
        pieces.push(rest.slice(0, cut).trim());
        rest = rest.slice(cut).trim();
      }
      if (rest) pieces.push(rest);
    }
  }
  const chunks: string[] = [];
  for (const p of pieces) {
    const last = chunks.length - 1;
    if (last >= 0 && chunks[last].length + 1 + p.length <= max) chunks[last] += ` ${p}`;
    else chunks.push(p);
  }
  return chunks;
}

/** Same curve as the ambient announcements (`announceGain` in `audio/ambience.ts`). */
export function presenterGain(volume: number, important: boolean): number {
  return important ? Math.max(volume, SCHAFFNER.minVolume) : volume;
}

/** `SpeechSynthesisUtterance.volume` for a gain: squared, because browser speech is loud by default. */
export function utteranceVolume(gain: number): number {
  return Math.min(1, (Math.max(0, gain) / 1.5) ** 2 * 1.5);
}

interface Line {
  say: Say;
  text: string;
  chunks: string[];
  /** Fixed when the line starts, so a voice list that changes mid-line cannot switch the voice. */
  voice?: VoiceLike | null;
}

export class Presenter {
  /** Called when a line starts (also without sound), with the subtitle text. */
  onLine?: (text: string, say: Say) => void;
  /** Called when `speaking` changes. */
  onSpeaking?: (speaking: boolean) => void;

  private readonly opts: PresenterOptions;
  private readonly synth: SpeechSynthesisLike | null;
  private readonly Utterance: UtteranceCtor | null;
  private readonly setT: (fn: () => void, ms: number) => unknown;
  private readonly clearT: (h: unknown) => void;
  private readonly onVoices = () => {
    this.voice = pickVoice(this.synth?.getVoices() ?? [], this.opts.preferredVoice?.() ?? '');
  };

  private voice: VoiceLike | null = null;
  private group: string | null = null;
  private round = -1;
  private seen = new Set<number>();
  private queue: Line[] = [];
  private current: Line | null = null;
  /** Bumped whenever the current line is abandoned; stale callbacks compare against it. */
  private token = 0;
  private timer: unknown = null;
  /** Keeps the utterance alive: Chrome may collect it before `onend` fires. */
  private activeUtterance: UtteranceLike | null = null;
  private _subtitle = '';
  private _speaking = false;
  private disposed = false;

  constructor(opts: PresenterOptions) {
    this.opts = opts;
    const g = globalThis as { speechSynthesis?: SpeechSynthesisLike; SpeechSynthesisUtterance?: UtteranceCtor };
    this.synth = opts.synth !== undefined ? opts.synth : (g.speechSynthesis ?? null);
    this.Utterance = opts.Utterance ?? g.SpeechSynthesisUtterance ?? null;
    this.setT = opts.setTimeout ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearT = opts.clearTimeout ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
    if (this.synth) {
      // Chrome loads voices asynchronously: the first getVoices() can be empty.
      this.onVoices();
      this.synth.addEventListener?.('voiceschanged', this.onVoices);
    }
  }

  /** Current or last line, for the subtitle card. */
  get subtitle(): string {
    return this._subtitle;
  }

  /** True while the speech engine is reading a line (for a mouth wobble or speaker icon). */
  get speaking(): boolean {
    return this._speaking;
  }

  /** Name of the voice in use, '' when the browser's default is used. */
  get voiceName(): string {
    return this.voice?.name ?? '';
  }

  /** True when speech output exists at all (subtitles work either way). */
  get canSpeak(): boolean {
    return !!this.synth && !!this.Utterance;
  }

  /**
   * Call on every state change. Speaks the says it has not heard yet.
   *
   * A say is identified by `(round, undo, seq)`. The first feed of a new round (or the very first
   * feed after joining or reloading) only speaks the newest say, the older ones are history. When
   * only `undo` changed ("Zug zurück"), the whole list is the restored past: nothing is spoken,
   * and `seq` numbers may repeat, so the seen-set starts afresh.
   */
  feed(round: number, undo: number, says: readonly Say[]): void {
    if (this.disposed || !Array.isArray(says)) return;
    const group = `${round}:${undo}`;
    const sorted = says.filter((s) => s && typeof s.seq === 'number').sort((a, b) => a.seq - b.seq);
    if (group !== this.group) {
      const undone = this.group !== null && round === this.round;
      this.group = group;
      this.round = round;
      this.seen = new Set();
      if (undone) {
        // Restored history: drop whatever was waiting, let the current line finish.
        this.queue = [];
        for (const s of sorted) this.seen.add(s.seq);
        // The subtitle must match the restored screen, not the undone timeline. An undo that
        // redraws a question leaves that question as the newest line: show it without speaking
        // it. Any other newest line (a pick, a tile, the opponent) belongs to the step that was
        // just undone, so the subtitle is cleared instead. The UI follows `onLine`, not the getter.
        const last = sorted[sorted.length - 1];
        if (last) {
          const text = last.kind === 'question' ? renderSay(last).text : '';
          const changes = last.kind === 'question' ? text !== '' : this._subtitle !== '';
          if (changes) {
            this._subtitle = text;
            this.onLine?.(text, last);
          }
        }
        return;
      }
      const newest = sorted[sorted.length - 1];
      for (const s of sorted) if (s !== newest) this.seen.add(s.seq);
    }
    const fresh = sorted.filter((s) => !this.seen.has(s.seq));
    if (fresh.length === 0) return;
    for (const s of fresh) this.seen.add(s.seq);
    // Only the newest of a burst matters: older ones would be stale before they were spoken.
    const say = fresh[fresh.length - 1];
    const { text, speech } = renderSay(say);
    if (!text && !speech) return;
    this.queue = [{ say, text, chunks: splitSpeech(speech) }];
    if (say.kind === 'question' && this.current) this.abandonCurrent();
    this.pump();
  }

  /** Silences everything and forgets the queue; already-heard says stay marked as heard. */
  stop(clearSubtitle = false): void {
    this.queue = [];
    this.abandonCurrent();
    if (clearSubtitle) this._subtitle = '';
  }

  /** Call from a click handler once: some browsers only allow speech after a user gesture. */
  prime(): void {
    if (!this.synth || !this.Utterance) return;
    try {
      const u = new this.Utterance(' ');
      u.volume = 0;
      u.lang = 'de-DE';
      if (this.voice) u.voice = this.voice;
      this.synth.speak(u);
    } catch {
      /* no speech, no problem */
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    this.synth?.removeEventListener?.('voiceschanged', this.onVoices);
    this.onLine = undefined;
    this.onSpeaking = undefined;
  }

  // -------------------------------------------------------------------------------------------

  private setSpeaking(on: boolean): void {
    if (this._speaking === on) return;
    this._speaking = on;
    this.onSpeaking?.(on);
  }

  private clearTimer(): void {
    if (this.timer !== null) this.clearT(this.timer);
    this.timer = null;
  }

  /** Cancels the line in progress; its pending callbacks become no-ops. */
  private abandonCurrent(): void {
    this.token++;
    this.clearTimer();
    const had = this.current !== null || this.activeUtterance !== null;
    this.current = null;
    this.activeUtterance = null;
    if (had) {
      try {
        this.synth?.cancel();
      } catch {
        /* ignore */
      }
    }
    this.setSpeaking(false);
  }

  /** Starts the next waiting line if nothing is being spoken. */
  private pump(): void {
    if (this.current || this.disposed) return;
    const line = this.queue.shift();
    if (!line) return;
    this.current = line;
    this._subtitle = line.text;
    this.onLine?.(line.text, line.say);
    if (this.disposed || this.current !== line) return; // a callback stopped us
    if (!this.canSpeak || line.chunks.length === 0 || presenterGain(this.opts.volume(), this.opts.important ?? true) <= 0) {
      this.current = null;
      this.pump();
      return;
    }
    this.onVoices(); // voices may have arrived without an event, or the setting changed
    line.voice = this.voice;
    this.setSpeaking(true);
    this.speakChunk(line, 0, ++this.token);
  }

  private speakChunk(line: Line, i: number, token: number): void {
    if (i >= line.chunks.length) {
      this.finish(token);
      return;
    }
    const advance = () => {
      if (token !== this.token) return;
      this.clearTimer();
      this.activeUtterance = null;
      this.speakChunk(line, i + 1, token);
    };
    const text = line.chunks[i];
    try {
      const u = new this.Utterance!(text);
      u.lang = 'de-DE';
      if (line.voice) u.voice = line.voice;
      u.rate = this.opts.rate ?? 1;
      // Neutral pitch: any shift makes the formant voices (eSpeak) noticeably harder to follow.
      u.pitch = this.opts.pitch ?? 1;
      u.volume = utteranceVolume(presenterGain(this.opts.volume(), this.opts.important ?? true));
      u.onend = advance;
      u.onerror = advance;
      this.activeUtterance = u;
      // Safety net: some engines never fire onend (tab in background, voice vanished).
      this.clearTimer();
      this.timer = this.setT(() => {
        if (token !== this.token) return;
        try {
          this.synth?.cancel();
        } catch {
          /* ignore */
        }
        advance();
      }, 4000 + text.length * 120);
      this.synth!.speak(u);
    } catch {
      advance();
    }
  }

  private finish(token: number): void {
    if (token !== this.token) return;
    this.clearTimer();
    this.current = null;
    this.activeUtterance = null;
    this.setSpeaking(false);
    this.pump();
  }
}
