/**
 * Picks the German speech-synthesis voice for everything the browser speaks: the ambient
 * announcements, the Schaffner and the Erbe presenter.
 *
 * Why one shared picker: the presenter and the announcements used to choose with different rules
 * ("first de-DE" against "first de*"), so one game could be spoken by two different voices.
 * Browsers also list their worst voices first (eSpeak on Linux), so "the first German one" was
 * often the robotic one while a clear network or neural voice sat further down the list.
 */

/** The part of `SpeechSynthesisVoice` we read. */
export interface VoiceLike {
  lang: string;
  name?: string;
  localService?: boolean;
  default?: boolean;
}

const norm = (lang: string) => lang.replace('_', '-').toLowerCase();

export const isGerman = (v: VoiceLike): boolean => norm(v.lang).startsWith('de');

/**
 * Quality guess for a German voice, higher is better. Names are the only hint browsers give:
 * neural and network voices ("Natural", "Online", "Google", "Enhanced") are far easier to follow
 * than the formant synthesizers (eSpeak, its "+variant" names, MBROLA) Linux falls back to.
 */
export function voiceScore(v: VoiceLike): number {
  const name = v.name ?? '';
  let s = 0;
  if (/natural|neural|online|premium|enhanced|wavenet/i.test(name)) s += 40;
  if (/google/i.test(name)) s += 30;
  if (/microsoft|apple|siri/i.test(name)) s += 15;
  if (/pico|rhvoice|piper/i.test(name)) s += 10;
  if (/espeak|mbrola|festival|\+/i.test(name)) s -= 30;
  if (norm(v.lang) === 'de-de') s += 5;
  if (v.default) s += 2;
  return s;
}

/** German voices, best first (ties keep the browser's order). */
export function germanVoices<V extends VoiceLike>(voices: readonly V[]): V[] {
  return voices
    .map((v, i) => ({ v, i, s: voiceScore(v) }))
    .filter((x) => isGerman(x.v))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.v);
}

/**
 * The voice to use: the one named `preferred` if it exists, else the best German one, else null
 * (the utterance's `lang` then lets the engine choose).
 */
export function pickVoice<V extends VoiceLike>(voices: readonly V[], preferred = ''): V | null {
  if (preferred) {
    const own = voices.find((v) => v.name === preferred);
    if (own) return own;
  }
  return germanVoices(voices)[0] ?? null;
}
