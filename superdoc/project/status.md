# Project status — goal, milestones, backlog, open questions

Where the project stands and what is still undecided. History of what was done, day by day: [CHANGELOG](../CHANGELOG.md). Decisions with their reasoning: [decisions/](../decisions/README.md).

## Goal

A multiplayer 3D party game in the browser for 2–4 friends (up to 8 on the TV studio map), first in a futuristic night-train coach ("Hypertrain"), now in seven places. Live head turning, proximity voice chat and minigames. PC and browser only, private rooms by Raumcode only.

Explicitly not: matchmaking, accounts, an own server, mobile.

**Why this shape:**
- Web first (TypeScript, Vite, three.js): friends only open a link.
- Peer to peer over Trystero, deployed on GitHub Pages: no server and no open home address ([0001](../decisions/0001-static-hosting.md)).
- Shared clock + seed: all ambience is deterministic and needs no network traffic ([Shared clock](../features/shared-clock-determinism.md)).

Fixed choices from the brief: three.js, Trystero, host authority, WebRTC mesh voice, Web Audio, no asset files (everything procedural).

## Status

M1–M8 are done. The game has seven minigames on seven maps. Rooms hold as many players as the map has seats: four everywhere, up to eight on the TV studio map, where "Das Erbe" is the only game that takes more than four ([Maps](../features/maps.md), "Seat count"). The studio (phase A: layout, light, events, sound; phase B: the run-down look with presenter, audience and worn details) and the rules of "Das Erbe" for five to eight players landed on 2026-12-01. A play test with friends is still to come; game rules (F4) are tuned after it.

## Milestones

| Phase | Content | Status |
| --- | --- | --- |
| M1 | Skeleton: Vite/TS, coach, tunnel, neon, shake, debug panel, Pages workflow | done |
| M2 | Characters ("Mensch" style), rig root > torso > head, arm poses, hair, accessories, POV, fake peers | done (the prototype's six other styles dropped, see F6) |
| M3 | Trystero lobby, Raumcode, host, clock sync, live head pose, look sync | done |
| M4 | Voice, proximity with lowpass and reverb, mouth from level | done |
| M5 | NPCs, rolling bottles, stickers, announcements, synthetic sound | done |
| M6 | "Wer bin ich?": cards, secrecy, majority vote, Schaffner, points | done; play test pending |
| M7 | Performance, reconnect, error cases, README | done |
| M8 | "Das Erbe": quiz show with stages, Kopf an Kopf, Triell and Duell, a speaking presenter and a bank of about 8,700 original items ([Minigame: Das Erbe](../features/minigames-erbe.md), [0003](../decisions/0003-erbe-bank-unsealed.md)) | done; play test pending, browser QA in progress |

## Backlog (wishes)

| No | Wish | State |
| --- | --- | --- |
| B1 | Cards over the heads easy to read (sharp, framed, readable with zoom) | done: HTML cards over the head instead of a 3D mesh (no bloom, always sharp, frame in seat colour, grows with zoom) |
| B2 | A brighter light preset without losing bloom | done, later replaced by the graphics settings ([Menu and settings](../features/menu-settings.md)) |
| B3 | Loading screen | done |
| B4 | Name and character in the main menu, settings tab, Esc menu, onboarding | done |
| B5 | "Sag's anders" with teams/FFA, challenges, Normal/NSFW/own word lists | done; play test pending |
| B6 | Five more maps: Waschsalon, Bürgeramt, Späti, WG, Diner | done; play test pending |
| B7 | Shared improvements for maps: walking animation; sitting pose for low seats (feet up to 8 cm in the floor on bean bag and sofa); lying pose; hook to freeze NPCs or give them a gaze target (Späti drinker, Waschsalon sleeper do not react); NPC offset instead of lookup by name `npc_N` (Bürgeramt queue); debug trigger for map events (`forcedEventAt`); XXL pokes through the Diner table | open, postponed on purpose |
| B8 | Rooms of up to eight players: a map with more seats, "Das Erbe" for five to eight | done (2026-12-01): `MapDef.seats`, the studio map with its run-down look (phase B: presenter, audience, worn details, events), `GameInfo.max`, knockout Kopf an Kopf; 8-player play test pending |

Known gaps after the reconnect work are listed in [Architecture overview](../architecture/overview.md) ("Remaining reconnect gaps").

## Open questions

Open:

| No | Question | Current answer |
| --- | --- | --- |
| F4 | Rules and points of "Wer bin ich?" (and the other games) | Rules stay until the first play test, then adjust. |
| F8 | Public Nostr relays are partly rate-limited, joining takes ≈ 10 s. Own relay list or other signaling? | Watch; change only if it becomes a problem. Worse on 2026-12-01: three of the five relays picked were unusable and guests waited 45 s to 3 min (see F19). |
| F9 | Voice when someone walks away or gets thrown out: needs positions that only moving characters have. | Postponed until a minigame with movement exists. |
| F11 | Das Erbe: timings, amounts and the +4 s starter bonus of the Kopf an Kopf come from simulations (whole games over the real bank at hit rates of 50, 65 and 80 % for 2 to 8 players, 2026-12-01: 11 to 20 min, every warm-up ends in a duel, starter wins 43 to 50 %, the Triell changes the lowest Erbe in 43 to 78 % of the games; nothing needed changing) and a desk check, not from a play test; browser QA (2026-12-01/02, headless Chromium, software WebGL) is done for full solo games on two maps, a room of three real players (join, reload, host takeover) and a screenshot review that led to the fixes in the changelog; not covered by a screenshot: the opponent choice with many opponents, the benchmark layout below 1180 px, Überraschung, the active player's Duell/Joker/Konter, the tiebreak and Zug zurück, and the presenter's real voices were not heard. | Tune after the first play test, like F4; the simulated player model (answer and recognition times) is the weak part, so check there first. |
| F14 | The main bundle is about 682 kB (2026-12-01) and so still over Vite's 600 kB warning. Das Erbe left it on 2026-12-01 (772 kB before; its 93 kB code is a lazy chunk behind `src/game/erbe/lazy.ts`). | Open, reduced. The next candidate is a lazy chunk per map (`src/maps/` is about 480 kB of source, all eager; the studio about 36 kB minified), then "Stadt, Land, Fluss" ([overview](../architecture/overview.md), "Known open areas"). |
| F18 | Das Erbe: an absent Duell holder can still win. Before `absentLeaveS` (5 min since 2026-12-01) removes them, an absent holder times out after 8 s, the question passes and a miss gives it back, so over a Duell of about 100 s the absent player can keep the turn when the clock ends. | Open; the owner has not decided whether to change the Duell rules. The remedy today is the host's "Ohne X weiterspielen" ([Minigame: Das Erbe](../features/minigames-erbe.md), "Fines, undo, absence"). |
| F19 | Joining a room was slow in a three-client test (45 s to 3 min, a reload about 200 s). Trystero 0.26 takes five of its default Nostr relays from the appId; on 2026-12-01 three of them were unreachable or rate-limited, and all test clients shared one IP. | Open; the owner keeps the Trystero defaults for now. Option if it recurs: pin `relayConfig.urls` in `joinRoom`, with overlap with the old list so deployed pages still meet ([Networking](../features/networking.md), "Known limitations"). |
| F15 | Eight players (TV studio map): never played with eight real people. The voice mesh has 7 connections per player (28 in the room); "Das Erbe" with five to eight (knockout Kopf an Kopf above four players, the 16-turn warm-up cap, the compact "Wer erbt?" column) and the studio's podium positions are checked by tests and a desk check only. | Open; play test with five or more people ([Voice and audio](../features/voice-audio.md), "Known limits"; [Minigame: Das Erbe](../features/minigames-erbe.md)). |
| F17 | The run-down TV studio (phase B) has not been seen by anyone but its builder: the look, the lights and the events want a play test, and its draw calls are the highest of all maps (about 430 in the overview camera after the 2026-12-01 merge, was about 447; about 83 in first person; `src/maps/studio/` is about 2.7k lines against 1.3 to 1.9k for the others). | Open; look at it with five to eight people and run the Benchmark on the studio on a weak machine. The static set is down from 42 to 23 draw calls (beams instanced, live wall panels, drapes and glow materials fused, guarded in `tests/map-studio.test.ts`); the rest is people: one `Person` is 21 calls, 17 of them are about 360, so going well below 300 needs a change in the shared character code (fewer materials per person, or baking the far audience) ([Maps](../features/maps.md), "Known limits of the studio"). |

Answered (kept for the reasoning):

| No | Question | Answer |
| --- | --- | --- |
| F1 | Folder name not kebab-case | Renamed to `uknowhedoesntknow` (= game name); Hypertrain is the first map. |
| F2 | Repo name and visibility | Public repo, Pages live. |
| F3 | Tunnel distance per client from the speed slider? | Host sends speed changes with a timestamp; distance is the integral (`trainDistance`). |
| F5 | Voices for Schaffner and announcements | Browser TTS stays, without the loudspeaker filter (TTS cannot be routed through Web Audio). |
| F6 | Add the prototype's six other character styles? | No, "Mensch" is enough. |
| F7 | Reconnect after a dropped connection | Tab token and browser id hashes in the roster, every peer remembers who left for 30 min, unique name as fallback (other browser), two hosts after a split agree. Since then extended by host epochs and recovery ([Networking](../features/networking.md)). |
| F10 | Chrome echo cancellation without headphones (play Web Audio over a WebRTC loopback?) | No loopback (more latency and effort); Chromium shows "Kopfhörer empfohlen" when a room has voice chat. |
| F13 | Das Erbe: `used` accepted at most 256 entries, so a very long game could make clients ignore the state (2026-11-30). | Fixed: clients accept up to 1024 ids (`USED_MAX`, `src/game/erbe/types.ts`); the host trims `used` to 768 (`USED_KEEP`), dropping the oldest Kopf-an-Kopf word ids first, so a Kopf word can come back in a very long game but asked questions do not. |
| F12 | Das Erbe, Kopf an Kopf: in the hard tier of the word bank (`begriffe-5.json`, the 500 "schwere Begriffe") about half of the words could be guessed from the definition alone, before any letter showed. | Fixed on 2026-12-01: 314 definitions rewritten to describe a use, context or idiom instead of a synonym or the word's own parts, and 31 obscure or old-fashioned words replaced in place by everyday long words (ids unchanged). "Fair" is a judgment, not measured; check it in the first play test (F11). |
| F16 | Phase B of the TV studio map: the detailed look (presenter figure, audience, worn-down details, lettering on the signs). | Done 2026-12-01: run-down set with ring-cage podiums, a five-panel video wall (one dead, one frozen), eight audience NPCs, a presenter, five point lights, the events `Sicherung raus`, `Bildausfall`, `Applaus`, `Kamerawagen` and its own sound; drawn by code only, modelled on the original show as a reference only (user's decision 2026-11-30). Open points: F15, F17 ([Maps](../features/maps.md), "Fernsehstudio"). |

## Content rules (owner's decisions)

- No real brands, logos or protected characters. *Why:* the repo and the game are public. Examples: the word game avoids a well-known trademarked name; a requested cartoon restaurant was replaced by an own fast-food diner; the Späti has a convenience-store feel without name or logo. One station name that is also a brand is there on purpose (owner's wish).
- "Sag's anders" challenges only by key, no speech recognition. *Why:* it must work in Firefox.
- Map constants live in the map folder instead of `src/config.ts`. *Why:* maps were built in parallel; a deliberate exception to "constants in `src/config.ts`".
