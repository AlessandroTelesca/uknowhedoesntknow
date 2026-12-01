# Changelog

What changed, day by day, newest first (date-based, see the [version policy](claude-instructions/documentation-version-policy.md)). Add a few lines to today's block after each work session; the details belong in the feature pages and in the commits.

## 2026-12-01

- Rooms of up to eight players (phase A). A map has a seat count (`MapDef.seats`, 4 to `NET.maxSeats` = 8, absent = 4) and a room holds as many players as the current map has seats: the length of the host's seat order is the join cap, so there is no separate player-count setting (`NET.maxPlayers` is gone; `NET.maxSeats` = 8, `NET.defaultSeats` = 4). The wire format takes up to 8 roster entries and seats 0..7. A joiner finding no seat gets "Der Raum ist voll."; the player list shows "N/M im Raum" with M = the map's seats. The host never switches to a map with fewer seats than the room needs (`seatsNeeded`, `mapFits`): the Esc menu's map picker and the room dialog grey such maps ("Nur bis N Spieler"), `swapMap` and `onRoomOpts` refuse them, nobody is kicked or reseated. Seat colours, looks, names, name tags, "Wer bin ich?" cards, gaze and voice levels exist for eight seats; maps can bring their own `fillOrder` / `turnOrder` ([Maps](features/maps.md), "Seat count"; [Networking](features/networking.md); [Menu and settings](features/menu-settings.md)).
- Every game has a player maximum, `GameInfo.max`: 4 for all but "Das Erbe" (8). The lobby bar greys the games a room is too big for, `T` skips them and a start above the maximum is refused ([Minigame framework](features/minigame-framework.md), "Player limits per game"). *Why:* the other six games are laid out for four.
- "Das Erbe" for five to eight players: while more than four are still in, the loser of a warm-up Kopf an Kopf is out and no money changes hands (kind `ko`, `ERBE.koAbove` = 4); from four on the money rules apply as before. A warm-up ends after at most 16 turns (`ERBE.warmTurnsStageMax`). Dense "Wer erbt?" column, three-column opponent choice, own presenter lines and result texts. *Why:* every elimination is played out in a duel, as on the TV show, and money still decides from four players ([Minigame: Das Erbe](features/minigames-erbe.md)).
- New map "Fernsehstudio" (`src/maps/studio/`), the first with eight seats: stool podiums on an arc around the presenter's desk, video wall, empty audience benches, spot truss; events `Stromausfall` and `Klappern`; own fill and turn order. Plain phase-A version, the detailed look follows (phase B). Seven maps now ([Maps](features/maps.md), "Fernsehstudio").
- Main bundle about 727 kB (was about 704 kB). Open: play test with five to eight players, the voice mesh with eight untested ([Voice and audio](features/voice-audio.md), "Known limits"), phase B of the studio (F15, F16 in [Project status](project/status.md)).
- Docs: README, overview, terminology (Sitz, new Sitzzahl and Fernsehstudio, Kopf an Kopf) and the pages above updated.

## 2026-11-30

- Das Erbe, fixes from the browser test (UI): the result line shows the player's name instead of the peer id; the Joker has no key any more (a letter key was typed into the answer box; the button stays); the benchmark panel no longer covers the presenter card, the bar, the hint line or "Zug zurück"; Triell "Schon versucht" leaves out the player answering; Konter shows one player with the turn; Kopf an Kopf result ("Du gewinnst … (x € von Mo)") names the share taken from the loser; Duell "Zuletzt" names the right answer first; the end card no longer covers the "Wer erbt?" column on narrow screens; the bar's buttons survive re-renders so a click is not lost ([Minigame: Das Erbe](features/minigames-erbe.md), "UI and keys").
- Esc menu: the focus stays in the answer box (it comes back when the menu closes), the key help is per running game (`GAME_KEYS`); the presenter subtitle matches the screen again after Zug zurück.
- Das Erbe, fixes from the code review: `used` capped at 768 on the host and 1024 on clients; a host takeover keeps the Duell and Kopf-an-Kopf clock time and corrects deadlines for the clock difference between hosts; cross-kind duplicate questions are no longer drawn in one game; the bank load on takeover retries with a backoff; the answer box no longer takes the focus from the Esc menu; after an undo of a pick, tile or opponent choice the subtitle is cleared.
- New minigame "Das Erbe" (the seventh): a quiz show for two to four players, played for money (the Erbe). Four warm-ups ("Aus Fehlern lernt man", "1, 2, 3 … das ist es!", "Die Jahreszahlen", "Der Stromschlag"), each followed by a "Kopf an Kopf" duel of the player at risk against a chosen opponent; then a cut, "Das Triell" (six tiles, Überraschung with 2/3/4 options) and "Das Duell" (one hidden 100 s clock, Joker for the leader). Typed answers checked by `src/game/erbe/answer.ts` with typo tolerance; no human judge. Rules, flow per player count, state and takeover: [Minigame: Das Erbe](features/minigames-erbe.md).
- Das Erbe has a presenter ("Der Moderator"): German lines rendered on every client from a seeded event, spoken through `speechSynthesis` with the Durchsagen volume and the Schaffner floor, subtitles always ([Voice and audio](features/voice-audio.md)).
- Kopf an Kopf fairness: the starter gets +4 s (measured with simulated equal players: the starter won only 31 to 38 % without it, about 48 % with it) and a word can be passed with Tab or "Passen (−4 s)".
- Question bank of about 8,700 original items in `src/words/erbe/` (seven kinds, 21 JSON files), loaded lazily as separate chunks, validated strictly by `tests/erbe-bank.test.ts`. Not sealed on purpose: [0003](decisions/0003-erbe-bank-unsealed.md); [Built-in decks](features/content-decks.md) points to it.
- Main bundle is now about 704 kB (was about 604 kB), so over Vite's 600 kB warning; see [Architecture overview](architecture/overview.md), "Known open areas". Open points (play test, browser QA, `used` limit of 256, hard-tier Kopf words guessable from the definition) are F11 to F14 in [Project status](project/status.md).
- Docs: new feature page, decision 0003, entries in the overview, framework page, terminology (Das Erbe, Erbe, Moderator, Aufwärmrunde, Kopf an Kopf, Passen, Stromschlag, Triell, Überraschung, Duell, Joker/Jolly, Fragenbank) and the README section "Das Erbe" (keys checked against `src/game/erbe/ui.ts:keyAction`; the Kopf an Kopf cut and the winner rule corrected).

## 2026-11-09

- "Wer bin ich?": who makes whose card is shuffled anew every round instead of following the turn order; a player leaving during the card phase only changes their own author's target (issue #2, [Wer bin ich?](features/minigames-whoami-sags-gleich.md)).
- "Wer bin ich?": after Zug zurück, a vote reopened in the same clock tick no longer blocks everyone from voting again (the vote key now includes the undo counter); this also fixes a test in `tests/undo.test.ts` that failed at random.

## 2026-11-01

- Host transfer ("Host übergeben") from the Esc menu; host epochs decide between two hosts, a host guard asks everyone and survives sleep.
- Recovery after reconnects: missing data is requested again with retries; private per-tab game state in `sessionStorage` (`src/game/tabStore.ts`); every game keeps drafts, votes and cards across a reload.
- Table order counter-clockwise around the table in all games; the first two players face each other on every map.
- Settings v2/v3: regrouped, graphics (glow levels, render brightness, vignette, blur behind menus), comfort (less motion, less flicker, soften blackouts), "Nur Mundbewegung"; card size setting removed.
- Deck editor `npm run listen` (`tools/listen/`, Rust): edits the built-in decks right in the sealed vault (password file or prompt, nothing in plaintext on disk), seals compatible with the browser, and pushes only the vault with a three-way merge against what others pushed meanwhile ([Built-in decks](features/content-decks.md)).
- Docs moved into this public `superdoc/`: project status, decisions 0001/0002 and this changelog replace the former private notes. Public repo hygiene rule added.
- "Stadt, Land, Fluss": new step "Kategorien" before every round (no timer, letter drawn only at the start): reroll, replace from the pool or free text, remove, add, presets "Klassisch" and "Zufall"; the host edits directly, everyone else proposes and the host accepts or rejects (3 open per player, duplicates dropped); "Für nächste Runden behalten"; typed categories can go into an own list. Stadt, Land, Fluss are no longer forced: "Klassisch" is the default while the decks are locked, unlocked rooms start with a random draw. Zug zurück works inside the step but never leads back into it from the writing ([SLF](features/minigames-zeig-ahnungslos-slf.md)).

## 2026-10-31

- Rejoin rebuilt: roster carries hashed tab token and browser id, every peer remembers who left for 30 min, name as fallback, seats held, two hosts after a split agree. Absent players stay in the round; bar "X ist getrennt" with "Ohne X weiterspielen". Checked end to end with three headless browsers over real WebRTC.
- Announcements quieter and rarer, speech follows the slider, 0 = silent. Character editor no longer spins; hair styles Glatze and Mittelscheitel (later reworked as 90s curtains).
- New minigames "Gleich gedacht" (commit/reveal), "Zeig drauf" and "Ahnungslos" (gaze picking, `src/game/gaze.ts`), "Stadt, Land, Fluss" (text or pictures, rating). Game registry in `src/main.ts`.
- Map change inside a running room, scores kept.
- "Eigene Listen": several named lists per kind, shared in the room. Host undo ("Zug zurück") in all six games.
- Built-in decks sealed ([0002](decisions/0002-sealed-decks.md)); old plaintext removed from history. Sealing keeps the salt for the same password.

## 2026-10-29

- Room settings (Schaffner, vote time, blackouts) for the host, also live from the Esc menu.
- Published: public repo and GitHub Pages. Bundle split into three/vendor/game.
- Open questions answered (F4–F10, see [Status](project/status.md)); "Kopfhörer empfohlen" hint in Chromium.
- Minigame "Sag's anders" with teams or free-for-all, challenges, Normal/NSFW/own word decks.
- Maps as modules (`src/maps/`), five new maps: Waschsalon, Bürgeramt, Späti, WG, Diner. Wider seat spacing.
- Sound split into ambience, music and announcement channels; "Ruhige Umgebung". Settings with sub-tabs.

## 2026-10-28

- M2–M7: characters (faces, beards, hair shells, builds, 30+ accessories, outfits), Trystero lobby with host and clock sync, voice mesh with proximity, voice activation, AI noise filter, NPCs and ambience, "Wer bin ich?" with cards over the heads, Schaffner, rejoin, performance work (merged meshes, lean light set), menu and onboarding.
- Mouse: raw pointer lock input, mouse and frame diagnostics in the benchmark.

## 2026-10-27

- Project started. M1: Vite + TypeScript + three.js, coach, neon, deterministic tunnel and shake from the shared clock, debug panel, Pages workflow.
