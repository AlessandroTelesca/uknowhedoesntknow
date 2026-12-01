# Terminology

Project-specific vocabulary. When the user uses a term defined here, use the same meaning. German terms are kept verbatim (they are the UI text); definitions are in English.

**If the user uses a non-standard term that is not defined here, ask what they mean by it before acting on it.** Once its meaning is clear, add it to this file. Keep this file up to date automatically: whenever the user introduces or clarifies a term, add or amend the entry here.

## Terms

### Rooms and people

- **Raumcode** — the room's 8-character code (`NET.codeLength`), drawn from a 31-symbol alphabet without `0`, `o`, `1`, `l`, `i` (they get misread over voice chat). Shown as `ABCD-EFGH` (`src/net/roomCode.ts:formatRoomCode`), stored internally lowercase without the dash, put in the URL hash, and used as the Trystero room password. It is the only access secret. See [networking](../features/networking.md).
- **Host / Client** — one player in a room is the host and owns the authoritative game state; everyone else is a client. The host can change (host takeover when the host leaves, or Host übergeben on purpose). See [networking](../features/networking.md) and [minigame-framework](../features/minigame-framework.md).
- **Host übergeben / Host transfer** — the host hands the host role to another connected player on purpose, via a button in the Esc menu's player list (`src/net/session.ts:Session.handOver`). The old host becomes a client and the round goes on. Not the same as host takeover, which happens when the host leaves. See [networking](../features/networking.md), "Host transfer".
- **Sitz / Seat** — one of the player seats of the map (4 to `NET.maxSeats` = 8, see Sitzzahl). Seats are filled in the map's fill order (`src/game/tableOrder.ts:fillOrder`, or the map's own `MapScene.fillOrder`): on the four-seat maps seat 0, the seat across from it, then the other pair, so the first two players face each other; `NET.seatOrder` = `[0, 2, 1, 3]` (`src/config.ts:seatOrder`) is only the four-seat default until the map's order is set. The fill order is also the host-takeover rank, not the turn order (see Tischreihenfolge).
- **Sitzzahl / Seat count** — how many people sit at a map: `MapDef.seats` (4 to `NET.maxSeats` = 8, absent = 4; read through `src/maps/index.ts:mapSeats`). It is the room's player cap, since a joiner needs a free seat in the map's fill order, and it limits where the host may switch: a map with fewer seats than the room needs (`seatsNeeded`: head count, at least highest seat taken plus one) is greyed out ("Nur bis N Spieler") and never entered. Games have a separate limit, `GameInfo.max` (4, "Das Erbe" 8). See [maps](../features/maps.md), "Seat count".
- **Tischreihenfolge / Table order** — turn order in all games and the menu roster: counter-clockwise around the table seen from above, starting top right. Derived from the map's real seat positions (or the map's own `MapScene.turnOrder` when its seats sit in a row), because maps number their seats differently (`src/game/tableOrder.ts`; see [maps](../features/maps.md), "Seat layouts and turn order").
- **Host-Epoche / Host epoch** — a number every host carries in `welcome` and `roster` (`Session.epoch`): the room creator starts at 0, a newly elected host claims one less until a player of the room confirms it, then two more; a handover target claims two more at once. Of two hosts the higher epoch stays, on a tie the smaller peer id. See [networking](../features/networking.md), "Host migration and split brain".
- **Rejoin** — coming back into a room after leaving or reloading. The seat is held for `NET.rejoinMs` (30 minutes). See [networking](../features/networking.md).
- **Lobby** — the state of a room before a minigame starts, where the host picks the map, decks and game (`src/game/lobby.ts`).
- **Bots** — fake players that sit on the free seats in the solo test round (see Bench) so games can be tried alone (`src/game/fakePeers.ts`, per-game `bots.ts`).

### Places and ambience

- **Map** — the room around the table (geometry, light, background people, events, sound). Seven exist: Hypertrain, Waschsalon, Bürgeramt, Späti 3 Uhr, WG-Wohnzimmer, Diner, Fernsehstudio. See [maps](../features/maps.md).
- **Hypertrain** — the default map, a U-Bahn coach at night, built from the shared scene modules in `src/scene/`.
- **Fernsehstudio** — the TV quiz studio map (id `studio`, `src/maps/studio/`), the only map with eight seats (`seats: 8`): a run-down set with chrome ring-cage podiums on an arc around the presenter's lectern, a five-panel video wall (one panel dead, one frozen), a thin audience on three tiers, a generic presenter and a crooked spotlight. Modelled on the original show only as a reference; no show name or logo. See [maps](../features/maps.md), "Fernsehstudio".
- **Sicherung raus** — the label (`MapScene.events`) of a deep power cut on a map: Waschsalon and WG (their fuse windows) and, in the studio, while the supply is below 0.5: wall, floor LEDs and house light go dark, the exit sign and one camera tally stay lit, and the restore runs as a sequence (panels one by one, a blue "SIGNAL WIRD GESUCHT" screen, house light last). Not the same as the Stromausfall label, which the studio shows from a supply below 0.98.
- **Bildausfall** — studio event: for 0.2 s a band of the video wall shifts sideways (`src/maps/studio/events.ts:glitchAt`). Not drawn with Weniger Flackern.
- **Applaus** — studio event: for 5.5 s the sign "APPLAUS" blinks at 2 Hz and canned applause plays (`events.ts:applauseAt`). Lit steadily with Weniger Flackern.
- **Stromausfall / Blackout** — a short power cut on a map: lights drop to the supply value `power` (0..1), driven by `src/core/motion.ts:coachPower`. Deterministic from the shared clock, so every peer sees it at the same moment. See [shared-clock-determinism](../features/shared-clock-determinism.md).
- **Durchsage** — a spoken announcement through the browser's speech synthesis (halts on the Hypertrain, calls in the Bürgeramt, and the Schaffner's scolding). Setting "Durchsagen" switches the ambient ones; the Schaffner's always play.
- **Schaffner** — the conductor figure who scolds players who talk too loud (`src/game/schaffner.ts`). Three modes: off (`Schaffner aus`), `nur ermahnen` (warns only), `mit Punktabzug` (warns and costs a point). See [voice-audio](../features/voice-audio.md).
- **Ruhige Umgebung** — setting `quietAmbience`: lowers the steady ambience bed (rumble, hum, rain), one-off noises like a bell or knock stay as they are.
- **Nur Mundbewegung** — voice mode `voiceMode: 'mouth'`, the default: no audio is sent, only the player's mouth level (message `lvl`) while it is above the Schwelle, so mouths and the Schaffner work while the group talks over another voice app. The other modes are Offen, Automatisch, Push-to-talk. See [voice-audio](../features/voice-audio.md).
- **Sprachausgabe** — setting `ttsVoice` (Ton tab): the speech-synthesis voice for Durchsagen, the Schaffner and the Moderator, Automatisch by default (best-ranked German voice, `src/audio/speechVoice.ts`). See [voice-audio](../features/voice-audio.md), "Speech voice".
- **Schwelle** — setting `vadLevel`: the level above which Automatisch opens the gate or Nur Mundbewegung moves the mouth.

### Graphics and comfort

- **Leuchten** — setting `glow`, the strength of the bloom around bright lights: Standard (100 %), Mittel (50 %), Niedrig (15 %), Aus (0 %); `src/ui/store.ts:GLOW_LEVELS`. See [rendering-scene](../features/rendering-scene.md).
- **Renderhelligkeit** — setting `renderBrightness`: the renderer's exposure multiplier, so lit parts and glow change with it; 50 to 200 %. It is the only brightness control: the former `Bildhelligkeit` (CSS filter on the canvas) was removed, as was the old `Licht` (Nacht/Hell) choice.
- **Weniger Bewegung** — setting `reduceMotion`: no camera shake and slower tunnel lines on the hypertrain (shake itself is a fixed 5 mm times the map factor; the old `Wackeln` strength is gone).
- **Weniger Flackern** — setting `reduceFlicker`: lights stay steady instead of flickering, and a blackout becomes one clean cut. Visual only; events, sounds and timing stay as they are.
- **Stromausfälle überblenden** — setting `fadeBlackouts`: with Weniger Flackern, blackouts fade out and in softly instead of cutting. On by default; has no effect (and is hidden) without Weniger Flackern. Not the same as the room option **Stromausfälle** (whether random blackouts happen at all).
- **Vignette / Unschärfe hinter Fenstern** — picture effects (on by default, can be switched off): darker corners, and blur behind every window-like box (menus, HUD panels, game bars and banners). `Nachschärfen` (sharpen) was removed.

### Games and content

- **Minigame** — one of the seven games a room can play: "Wer bin ich?", "Sag's anders", "Gleich gedacht", "Zeig drauf", "Ahnungslos", "Stadt, Land, Fluss", "Das Erbe" (`src/game/lobby.ts`). See [minigame-framework](../features/minigame-framework.md).
- **Kategorienwahl / Vorschlag** — the step "Kategorien" before every "Stadt, Land, Fluss" round (phase `pick`): the host changes the category list directly, everyone else makes a *Vorschlag* (proposal) the host accepts or rejects. **Klassisch** is the preset Stadt, Land, Fluss plus the classic fallback categories. See [minigames-zeig-ahnungslos-slf](../features/minigames-zeig-ahnungslos-slf.md).
- **Ahnungslos** — both a minigame and a role in it: everyone knows the word except one player, "der Ahnungslose" (the clueless one), who only learns "Du bist ahnungslos". See [minigames-zeig-ahnungslos-slf](../features/minigames-zeig-ahnungslos-slf.md).
- **Stapel / Wortstapel** — a content deck that words, questions and categories are drawn from. Three can be switched on per room: Normal, NSFW, Eigene. See [content-decks](../features/content-decks.md).
- **Eigene Listen** — a player's own named lists, stored in their browser. Kinds: `words`, `zeig`, `fragen`, `kategorien` (`src/words/lists.ts:LIST_KINDS`). Lists switched on join the Stapel "Eigene" in a room. See [custom-lists](../features/custom-lists.md).
- **Tresor / Vault** — the sealed, encrypted file `src/words/vault.json` holding the built-in deck content. Only the unlock password opens it.
- **Freischalten** — entering the password in the unlock box (`src/ui/deckLockView.ts:DeckLockView`) so the vault opens and NSFW and the full built-in decks become available.
- **Versiegeln** — encrypting the plaintext decks into the vault with `npm run seal` (`scripts/seal-content.mjs`). The plaintext lives only in the gitignored `private/` folder.
- **Zug zurück** — undo: the host takes back a wrong decision of the game shown last (`src/main.ts`, `src/game/undo.ts`).
- **Das Erbe** — the seventh minigame, a German quiz show with a speaking presenter (id `erbe`, `src/game/erbe/`), for two to eight players; money is the score. The name is neutral on purpose (no-brands rule); the README says what show it follows. See [minigames-erbe](../features/minigames-erbe.md).
- **Erbe** (the money) — a player's score in "Das Erbe", in euros ("Wer erbt?" is the column that shows it). Everybody starts every game at 0; the winner is the last player standing, not necessarily the richest (the Duell decides). Not the game's name; context shows which is meant.
- **Moderator** ("Der Moderator") — the presenter of "Das Erbe": announces stages, reads questions and comments on results through `speechSynthesis`, with always-on subtitles (`src/game/erbe/presenter.ts`, `lines.ts`). Volume is the Durchsagen slider with the Schaffner floor. See [voice-audio](../features/voice-audio.md).
- **Aufwärmrunde** — one of the four warm-up stages of "Das Erbe": "Aus Fehlern lernt man", "1, 2, 3 … das ist es!", "Die Jahreszahlen", "Der Stromschlag". Whoever trips a stage's limit is at risk and picks an opponent for a Kopf an Kopf.
- **Kopf an Kopf** — the duel after every Aufwärmrunde: two players, a chess clock each, a word hidden behind a definition whose letters appear one by one; whoever's clock runs out loses (`src/game/erbe/rounds/kopf.ts`). While more than four players are still in (`ERBE.koAbove`), the loser is out and no money moves (kind `ko`); from four on the winner takes half the loser's Erbe plus 10,000 €. The player who starts gets +4 s. Also used (with shorter clocks) to break a tie for the lowest Erbe at a cut.
- **Passen** — giving up the word on screen in the Kopf an Kopf: a new word, −4 s on one's own clock (Tab in the answer box, or the button "Passen (−4 s)"). Not the same as "P" in "Wer bin ich?", which passes the turn.
- **Stromschlag** — the fourth Aufwärmrunde: nine options to a question, and the one **right** option is the shock; whoever picks it is at risk.
- **Bereit (Das Erbe)** — the button on every stage intro; the stage starts when everyone who plays it pressed it (Enter or Space), plus the host's "Ohne Warten starten". Code: `ErbeState.ready`, intents `ready` and `start`, `mustReady` (`src/game/erbe/types.ts`). See [minigames-erbe](../features/minigames-erbe.md).
- **Triell** — "Das Triell", the stage for the last three players of "Das Erbe": a board of six tiles (five topics and one Überraschung); the player with the least Erbe chooses first. Not played with two players.
- **Überraschung** — the special tile of the Triell (code name `imprevisto`): the chooser picks 2, 3 or 4 answer options for 20,000 / 40,000 / 60,000 € and answers alone; a miss gives the money to the others.
- **Duell (Erbe)** — "Das Duell", the last stage of "Das Erbe": the last two players, one hidden 100 s clock that never stops; the holder who has the turn when it hits zero wins. A different stage from the Kopf an Kopf, which is also a duel between two players.
- **Joker / Jolly** — the leader's once-per-game skip in the Duell (UI: the button "Joker einsetzen", no key on purpose; code: `jolly`).
- **Fragenbank** — the question bank of "Das Erbe": plain JSON in `src/words/erbe/<kind>-<n>.json`, not sealed ([0003](../decisions/0003-erbe-bank-unsealed.md)), lazily loaded.
- **Gaze / Kopfblick** — picking a player by looking at their head with the camera ray, used by "Zeig drauf" and "Ahnungslos" (`src/game/gaze.ts:Gaze`). "Kopfblick" is the German name used in conversation; it does not appear in the code.

### Tools and code names

- **Meine Sicht** — debug view that swaps tagged meshes for role-coloured wireframes (`src/debug/sight.ts`). Cyan in the UI. See [debug-build](../features/debug-build.md).
- **Bench / Benchmark** — a solo round against bots with live frame stats and recorders, started from the main menu (`Einstellungen` → `Grafik` → `Benchmark starten`; `src/ui/benchPanel.ts`).
- **Mundbewegung testen** — toggle in the Bench panel: the own microphone level (with the Schwelle) moves the mouths of all bots, to check the mouth animation alone.
- **Settings version / Upgrade chain (Upgrade-Kette)** — `SETTINGS_VERSION` in `src/ui/store.ts` and the list `UPGRADES` of one-step migrations; an old saved settings object runs through every step so no setting is lost. Rule and recipe: [menu-settings](../features/menu-settings.md), "Settings version and upgrade chain".
- **Coach** — ambiguous, always say which one:
  - *the coach in `src/main.ts`* is the game driver: it wires the minigames to the net, UI and scene through the `Minigame`/`PlayableGame` interfaces.
  - *the coach in `src/scene/coach.ts`* is the train car (Wagen) geometry of the Hypertrain.
  When the user says "Coach" without context, ask which is meant. Docs should write "game driver (`main.ts`)" or "train coach (`scene/coach.ts`)".
