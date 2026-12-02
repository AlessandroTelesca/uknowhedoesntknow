import type { GameNet, GameUi, LocalGameRoom, PlayableGame } from '../minigame';
import type { ErbeParts } from './real';
import type { ErbeUiOptions } from './ui';
import type { ErbeState } from './types';

/**
 * "Das Erbe" without its code in the main bundle. The game exists from the start like every other game
 * (a client must hear `eb:` messages even if it never pressed start), but as three thin stand-ins (`game`, `ui`,
 * `bots`) that load the real code, `real.ts`, as its own chunk and hand everything over to it:
 *
 * - The chunk is fetched in idle time after startup, and at once by the first `eb:` message (a round is on in the
 *   room, or a host takeover needs the state) and by `start()`.
 * - Until it is here the `eb:` messages are kept and given to the real game in order, right after it is built
 *   and before anything else reaches it, so nothing is lost. The real game listens on the net itself from then on.
 * - Everything the coach asks of an unloaded game has an answer that matches "no round": not running, no state,
 *   nothing to absent, no fine, no undo. Without messages there is no round, so that is the truth, not a guess.
 *
 * Why not just `import()` in `main.ts` and wait: `launch` is synchronous and the net's handlers are not buffered, so
 * a message arriving while it waits would be dropped.
 */

/** Most `eb:` messages kept while loading (the oldest go first; a state message is whole, so a late one replaces earlier ones). */
const KEEP = 64;

type Sink = (type: string, data: unknown, from: string) => void;

export class LazyErbe {
  private parts: ErbeParts | null = null;
  private loading: Promise<ErbeParts> | null = null;
  private held: { type: string; data: unknown; from: string }[] = [];
  private listeners = new Set<() => void>();
  private shownWanted = false;
  /** Starts asked for while loading; the real game starts when it is here. */
  private startWanted = false;

  readonly game: PlayableGame & { readonly state: ErbeState | null };
  readonly ui: GameUi;
  readonly bots: { tick(now: number): void } | null;

  constructor(
    private net: GameNet,
    private uiOpts: ErbeUiOptions,
    private solo: { room: LocalGameRoom; ids: string[] } | null,
    /** The real code; a seam for the tests. */
    private importReal: () => Promise<typeof import('./real')> = () => import('./real'),
  ) {
    const self = this;
    net.onMessage((type, data, from) => {
      // Once loaded the real game listens itself; this handler only catches what comes before.
      if (self.parts || !type.startsWith('eb:')) return;
      self.held.push({ type, data, from });
      if (self.held.length > KEEP) self.held.shift();
      self.load();
    });
    this.game = {
      get state() {
        return self.parts?.game.state ?? null;
      },
      get running() {
        return self.parts?.game.running ?? false;
      },
      get canUndo() {
        return self.parts?.game.canUndo ?? false;
      },
      start() {
        if (self.parts) return self.parts.game.start();
        // Only the host starts; the real game checks again once it is here.
        self.startWanted = true;
        self.load();
      },
      // Unloaded, no `eb:` message has come: nobody is in a round, so these have nothing to act on.
      onMessage: (t, d, f) => self.parts?.game.onMessage(t, d, f),
      tick: (now) => self.parts?.game.tick(now),
      end: () => self.parts?.game.end(),
      absent: () => self.parts?.game.absent() ?? [],
      drop: (id) => self.parts?.game.drop(id),
      rejoin: (a, b) => self.parts?.game.rejoin(a, b),
      penalize: (id, points) => self.parts?.game.penalize(id, points) ?? false,
      undo: () => self.parts?.game.undo(),
      onChange(f) {
        self.listeners.add(f);
        return () => self.listeners.delete(f);
      },
    } as PlayableGame & { readonly state: ErbeState | null };
    this.ui = {
      set shown(on: boolean) {
        self.shownWanted = on;
        if (self.parts) self.parts.ui.shown = on;
      },
      get doneOpen() {
        return self.parts?.ui.doneOpen ?? false;
      },
      close: () => self.parts?.ui.close(),
      tick: () => self.parts?.ui.tick(),
    };
    this.bots = solo ? { tick: (now) => this.parts?.bots?.tick(now) } : null;
  }

  /** Fetch the code in idle time, so it is there before anybody starts a round. */
  preload(): void {
    const go = () => this.load();
    if (typeof requestIdleCallback === 'function') requestIdleCallback(go, { timeout: 5000 });
    else setTimeout(go, 1500);
  }

  /** Fetch and build the real game once (a failure is tried again by the next message, start or `preload`). */
  load(): Promise<ErbeParts> {
    this.loading ??= this.importReal().then(
      (m) => this.build(m),
      (e: unknown) => {
        // Nobody may start a game later just because some unrelated message triggered a successful retry.
        this.startWanted = false;
        console.warn('Das Erbe: the game code could not be loaded', e);
        throw e;
      },
    ).catch((e: unknown) => {
      this.loading = null;
      throw e;
    });
    // The callers do not wait for it; a failed fetch must not end up as an unhandled rejection.
    this.loading.catch(() => undefined);
    return this.loading;
  }

  private build(m: typeof import('./real')): ErbeParts {
    // `ErbeGame` registers its net handler in its constructor and the net has no way to remove one. If building throws
    // after that (e.g. in the `ErbeUi` constructor), the half-built game must not keep answering next to the one a
    // retry builds: its handlers go through this gate, which is closed on failure.
    let alive = true;
    const net = new Proxy(this.net, {
      get: (t, k) => {
        if (k === 'onMessage') {
          return (h: (type: string, data: unknown, from: string) => void) =>
            t.onMessage((type, data, from) => {
              if (alive) h(type, data, from);
            });
        }
        const v = Reflect.get(t, k, t);
        return typeof v === 'function' ? v.bind(t) : v;
      },
    });
    let parts: ErbeParts;
    try {
      parts = m.buildErbe(net, this.uiOpts, this.solo);
    } catch (e) {
      alive = false;
      this.startWanted = false;
      console.warn('Das Erbe: the game could not be built', e);
      throw e;
    }
    this.parts = parts;
    // Before the replay, so the first state already reaches the coach and the screens.
    parts.game.onChange(() => {
      for (const f of this.listeners) f();
    });
    if (this.shownWanted) parts.ui.shown = true;
    const held = this.held;
    this.held = [];
    if (held.length > 0) console.debug(`Das Erbe: replayed ${held.length} held message(s)`);
    for (const h of held) (parts.game.onMessage as Sink)(h.type, h.data, h.from);
    if (this.startWanted) {
      this.startWanted = false;
      parts.game.start();
    }
    return parts;
  }
}
