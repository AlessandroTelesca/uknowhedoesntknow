import type { GameNet, LocalGameRoom } from '../minigame';
import { ErbeBots } from './bots';
import { ErbeGame } from './game';
import { ErbeUi, type ErbeUiOptions } from './ui';

/**
 * The code of "Das Erbe" that is loaded on demand: `lazy.ts` imports only this module, dynamically, so game, bots,
 * screens, presenter, stylesheet and the rules form their own chunk instead of sitting in the main bundle.
 */
export interface ErbeParts {
  game: ErbeGame;
  ui: ErbeUi;
  /** Solo test round only. */
  bots: ErbeBots | null;
}

export function buildErbe(net: GameNet, ui: ErbeUiOptions, solo: { room: LocalGameRoom; ids: string[] } | null): ErbeParts {
  const game = new ErbeGame(net);
  return { game, ui: new ErbeUi(game, ui), bots: solo ? new ErbeBots(solo.room, solo.ids) : null };
}
