# Minigame: Das Erbe — a quiz show with a speaking presenter

The seventh minigame, built on the contract in [minigame-framework.md](minigame-framework.md) (host-authoritative `logic.ts` + `game.ts` + `ui.ts` + `bots.ts`) and the only one with its own question bank, its own stylesheet and a text-to-speech host. Id `erbe`, message prefix `eb:`, folder `src/game/erbe/`, bank `src/words/erbe/`. Two to eight players (more than four only in a room on the TV studio map, [Maps](maps.md); `GameInfo.max` = `NET.maxSeats`, the other games stop at four); **money is the score** (euros, "das Erbe"): everybody starts every game at 0. Terms in [TERMINOLOGY](../meta/TERMINOLOGY.md).

Why this game exists and why it looks the way it does:

- It is modelled on an Italian TV quiz (the README names it) and played entirely in German. *Why the neutral name:* the repo's no-brands rule ([status](../project/status.md), "Content rules"). The show's last stage (a one-word association puzzle) was **dropped on purpose**: it cannot be judged by a program without a human host, and every other stage can.
- **Typed answers only, no human judge.** Every answer is checked by `src/game/erbe/answer.ts` (see "Answer matching"). *Why:* a judge would be one more player who cannot play, and a vote after every answer would stall a quiz that is about speed.
- **A presenter speaks.** The "Moderator" announces stages, reads questions and comments on results through the browser's speech synthesis ("Presenter" below). The spoken intro of a stage is two or three sentences (`lines.ts:INTRO_VARIANTS`, `INTRO_KO`) and only the gist; the full rules are the text on the intro screen.

## How it works

### Stages and flow

All stage logic is pure and lives in `src/game/erbe/rounds/`; `src/game/erbe/logic.ts:ErbeHost` keeps the state, the seeded random generator, the undo stack and the stage order.

| Stage (phase) | File | What happens | Money |
| --- | --- | --- | --- |
| Intro (`step: 'intro'`) | `logic.ts:enterStage`, `rounds/kopf.ts:startKopf` | Every stage, every Kopf an Kopf included, is announced first: rule text and "Bereit" button. It starts when everybody who plays it pressed "Bereit" **and** `ERBE.introMinMs` (2.5 s) have passed; there is no timeout (see "The intro: Bereit") | none |
| "Aus Fehlern lernt man" (`fehler`) | `rounds/warm.ts` | A saying or phrase with one swapped word; the player on turn **types the original word** (12 s plus reading time) | +5,000 € if right; 2 errors = at risk |
| "1, 2, 3 … das ist es!" (`hinweise`) | `rounds/warm.ts` | A topic with three clues, the 2nd after 5 s, the 3rd after 10 s; one typed answer, 18 s from the first clue | 10,000 / 7,000 / 5,000 € by clues shown; 2 wrong in a row (the same player's own turns) = at risk |
| "Die Jahreszahlen" (`jahre`) | `rounds/warm.ts` | An event, four years (at most 15 years apart, 1900 to 2024); pick one in 10 s | +5,000 €; 2 errors = at risk |
| "Der Stromschlag" (`schlag`) | `rounds/warm.ts` | One question, nine options; the players take turns picking an option (10 s, a random free one on timeout). The one **right** option is the shock: whoever picks it is at risk | none |
| Gegnerwahl (`risk`) | `rounds/warm.ts:goRisk` | The at-risk player picks an opponent (12 s, random on timeout; automatic with only one opponent left) | none |
| "Kopf an Kopf" (`kopf`) | `rounds/kopf.ts` | The duel, see below | winner takes half the loser's Erbe plus 10,000 €; with more than four players in, no money and the loser is out |
| Ausgeschieden (`cut`) | `logic.ts:eliminate` | The player with the least Erbe is out (shown for `revealMs` 3.5 s) | none |
| "Das Triell" (`triell`) | `rounds/triell.ts` | Three players, a board of six tiles | 10,000 to 30,000 €, Überraschung 20,000 to 60,000 € |
| "Das Duell" (`duell`) | `rounds/duell.ts` | The last two, one hidden 100 s clock | decides the winner |
| End (`done`) | `logic.ts:finish` | Winner and standings | none |

### The intro: "Bereit"

Every stage opens with an intro (`step: 'intro'`): the stage title, a rule text of three or four lines (`ui.ts:RULES`, numbers from `ERBE`) and a **"Bereit"** button. The stage starts only when everybody who plays it pressed the button, so a table that talks over the rules is not hurried and nobody is dropped into a question cold.

- **State.** `ErbeState.ready: string[]`: ids that pressed "Bereit"; cleared by `enterStage` and `startKopf` (every intro). The list is public like everything else, so a new host (`fromState`) keeps it (a state from an older host without the field reads as empty, `parseState` accepts both).
- **Who has to** (`types.ts:mustReady`, pure on the state, so screen, bots and host ask the same thing): the two duelists of a Kopf an Kopf (warm-up, knockout and tiebreak alike), everybody still in for a warm-up, the Triell (three) and the Duell (two). Only those **in the room** count for the start (`ErbeHost.readyNeeded`, `present`): a player whose connection dropped never blocks the others, and when they come back they are waited for again. `removePlayer` deletes them from the list and re-checks the intro; if that leaves two in the intro of the Triell (no Triell state yet), `removePlayer` goes on with `post`, i.e. the Duell intro, instead of a Triell for two (the intro has no time limit, so the window is real); `replace` renames the id in the list (the "Bereit" carries over).
- **Intents.** `{ a: 'ready' }` (any player of the stage, once; accepted only in an intro) and `{ a: 'start' }` (**host only**, only in an intro: starts at once, without the others and without the minimum time). A "Bereit" after the minimum time starts the stage on the spot (`tick` is called from the intent).
- **Minimum time `introMinMs` (2.5 s).** The intro's `deadline` is the earliest start. *Why:* the presenter's line should be able to begin before a fast table skips the intro, and a second player's click must not start the stage at the same instant the first one's did. Bots (`bots.ts`) press it after `READY_MIN_MS` + a random part of `READY_SPREAD_MS` (0.8 to 3 s), like somebody who reads.
- **Why a button, no timeout, and a host override.** The user asked for explicit confirmation of every stage ("accept with a ready-up button"); the old 7 s timer started the stage whether people had read the rules or not, and the rules are now longer. A timeout would bring that back, so there is none. The price is that one player who stands up can stall the room: the host's "Ohne Warten starten" button (the `start` intent) is the way out, together with the existing rules for absent players (not in the room: no blocking; gone for 30 minutes: removed).
- **Not an undo step.** "Zug zurück" takes back decisions (an answer, a pick, a tile, an opponent, the end of a duel); a "Bereit" is not one and takes no snapshot. An undo pressed during an intro goes back to the last decision, which restores an `ask` or `reveal` state; the intro of the stage that was running is discarded and starts anew (empty list) when the stage is reached again. The one way a snapshot holds an intro is the host's "Spiel beenden" during an intro: taking that back restores the intro with the list it had.
- **No countdown and no fines.** The screen's countdown is only shown while `step === 'ask'`; in an intro the ready status is shown instead. `penalize` refuses during an intro (unchanged), so the Schaffner cannot fine anybody for talking while they read.

Why the warm-ups end in a duel: in the show the player who trips a stage's limit is "at risk" and must face somebody. Here the at-risk player **chooses** the opponent (so there is a decision and some table talk) and the duel moves money, so every stage can change the standings, not only the questions.

- **Cap rule.** If nobody trips the limit after `ERBE.warmTurnsMax` (4) turns per active player in a stage, but at most `ERBE.warmTurnsStageMax` (16) turns (`rounds/warm.ts:settle`; unchanged for 2 to 4 players: 8, 12, 16), the player with the most errors is at risk (ties: least Erbe, then table order). *Why:* a stage must end even if everyone is good, and a very good table would otherwise never reach a duel. The 16-turn cap is there because with eight players 4 turns each would be 32 turns in one stage.
- **Turn order** is the table order (`src/game/tableOrder.ts:byTableOrder`), like every game. A warm-up stage continues from where its turn counter stands, so the turns rotate evenly.
- **Questions are not repeated** within a game: `ErbeState.used` lists the asked ids and `ErbeHost.draw` picks only unused ones (all used: that selection starts over). Two refinements, both in `draw`:
  - **Same text under another kind.** The bank has about 200 questions that exist in two kinds under the same text (Stromschlag, Triell and Duell share topics: about 120 Duell~Triell, 50 Stromschlag~Triell, 30 Duell~Stromschlag), so one game could ask a question twice, and a Triell reveal would give away a later Duell answer. `draw` skips a candidate of `schlag`, `triell` or `hundert` whose normalised text (`answer.ts:normalize`: case, umlauts, accents, punctuation) equals one already asked; the asked texts are derived from `used` and the bank (no new state field, nothing more on the wire) and cached per host. If that would empty the pool the plain pool is used, so a kind never runs dry. *Why in code, not in the content:* the twins are valid questions in their own kind; the cheapest fix that cannot break ids (see "Question bank") is not to ask both in one game.
  - **`used` is bounded.** The host trims it to `USED_KEEP` (768) ids, dropping the oldest `begriffe` ids first (only if that is not enough, the oldest ids of any kind). `parseState` accepts up to `USED_MAX` (1024). *Why:* a word of the Kopf an Kopf is drawn every few seconds, so a long four-player game with fast duels was measured to reach 152 ids (4 s per word), 193 (2.5 s) and 427 (1.2 s) in simulation; with the old limit of 256 every client would reject all further states and freeze without a message. Only raising the limit would only move the edge; trimming makes a state the host builds always pass. The Kopf words go first because they are the bulk and the cheapest to see again (2,594 words, one repeat in a long game is harmless), while an asked question that comes back is a visible bug. The worst-case heartbeat is about 19 kB at `USED_MAX`; the network layer has no size limit of its own (it only JSON-copies).

### Per player count

| Players | Sequence |
| --- | --- |
| 5 to 8 | four warm-ups, each with a Kopf an Kopf that is a **knockout** while more than four players are in (`kind: 'ko'`, loser out, no money); 8 players play four knockouts and are four left, 5 players play one and then three money duels → cut of the lowest Erbe → Triell with the three left → cut → Duell |
| 4 | four warm-ups (each with its Kopf an Kopf) → cut of the lowest Erbe → Triell with the three left → cut → Duell |
| 3 | four warm-ups → Triell → cut → Duell (no cut before the Triell: it is already three) |
| 2 | four warm-ups → Duell (no Triell) |

`src/game/erbe/logic.ts:ErbeHost.post` decides this by the number of players still in (`triellDone` stops the Triell from repeating). A stage whose bank part is empty is skipped (the constructor filters `warmLeft`; `post` skips the Triell or the Duell). *Why:* an incomplete bank (a test, or a host with a damaged file) must not stop the game.

A **tie for the lowest Erbe** at a cut becomes a tiebreak Kopf an Kopf (`kind: 'tie'`, 30 s clocks instead of 45 s) between the first two tied players in table order; the loser is out. *Why who starts is a seeded coin and not table order:* with the starter bonus below the clocks are even, but a fixed starter would still always be the same seat.

### Kopf an Kopf (`rounds/kopf.ts`)

- Two players, a chess clock each (`kopfClockMs` 45 s, tiebreak `kopfTieClockMs` 30 s). Only the runner's clock runs. The runner sees a definition and a word masked with `_`: the first letter at once, one more every `kopfLetterMs` (2 s) in a seeded order, **one letter always stays hidden** (`visibleAt`). Typing guesses is free (unlimited guesses, a miss only shakes the input); a correct word stops that clock and starts the other player's with a new word.
- The player whose clock runs out loses. In a warm-up duel the winner **takes half of the loser's Erbe** (`kopfTakeShare`, rounded down to whole thousands) **plus `kopfBonus` 10,000 €** from the bank (nobody leaves). In a tiebreak the loser is eliminated.
- **Starter bonus `kopfStarterBonusMs` (+4 s).** *Why:* measured with equal simulated players over the real word bank, the player whose clock starts first wins only 31 to 38 % of the duels, because the first clock to run is the first to run out. +2 s gives about 40 %, +4 s about 48 % (45 s and 30 s clocks alike), +6 s about 57 %. 4 s is the closest to fair.
- **Passing** (`{a:'pass'}`, key <kbd>Tab</kbd> in the answer box or the button "Passen (−4 s)"): gives up the word on screen, costs `kopfPassMs` (4 s) of the runner's own clock and brings a new word; the clock stays with the same player. *Why:* a word you do not know used to burn the clock until enough letters appeared; the cost makes passing a tactical choice and not a free skip. A pass that empties the clock loses the duel.
- A word may have several accepted spellings (`alt`, e.g. "Delfin" and "Delphin"); the mask and the reveal always show the main `word`.
- **Knockout while more than four players are in (`kind: 'ko'`, `ERBE.koAbove` = 4).** `rounds/warm.ts:challenge` starts the duel as `ko` when `h.active().length > ERBE.koAbove`, else as `warm`. In a `ko` duel the loser is out at once (`rounds/kopf.ts:end` puts them in `out`) and **no money changes hands** (`result.amount` is 0). From four players on, the money rules above apply again. The presenter has its own intro and result lines (`lines.ts:INTRO_KO`, `KO_WIN`), the screen its own rule text and result line (`ui.ts:KO_RULE`, `kopfOutText`). `kopfAfter` treats `warm` and `ko` alike (standings, next warm-up). `parseState` accepts `'ko'`. *Why:* with up to eight players there must be a way down to four before the cut/Triell/Duell chain starts; every elimination is played out in a duel (the TV show's own mechanic) rather than cut by a bare comparison of Erbe, and money decides from four players on, as before. *Fallback:* if still more than four are in after the warm-ups (a stage skipped for an empty bank, a player removed), `ErbeHost.post` cuts the lowest Erbe one at a time (tie: tiebreak Kopf an Kopf), as it always did at four.
- A player who leaves during a duel loses it; nothing changes hands (`kopfAbandon`).

### Das Triell (`rounds/triell.ts`)

- Six tiles: five topics worth `triellValues` (10,000 to 30,000 €, topics drawn from the bank, five different) and the Überraschung (code name `imprevisto`, from the show's Italian original) at a random position. The player with the **least Erbe chooses first** (a comeback mechanic); a correct answer lets the same player choose the next tile.
- A topic tile: a question with four options. Wrong or too slow: the **same question passes on** to the next player in table order who has not tried it (`triellPassMs` 8 s); a wrong option stays visible but marked, and the right answer is **hidden** until nobody is left (so the others cannot just copy the reveal). If everybody fails, the answer is shown and the next chooser is the player after the last chooser.
- Überraschung: a topic not yet played on this board is drawn; the chooser picks **2, 3 or 4 options** (keys 2, 3, 4) for 20,000 / 40,000 / 60,000 € (`triellImprevisto`); fewer options, less money. The chooser answers **alone**: a miss gives the value, split and rounded to thousands, to the **other** players. *Why:* a risky pick should hurt the one who made it and reward the table.
- Options shown for `n` choices are the right answer plus the `n - 1` most plausible wrong ones (`TriellItem.wrong` is ordered by plausibility), so two options is a real coin-flip-with-knowledge and not a giveaway.
- The board ends when all six tiles are used; then the cut follows.

### Das Duell (`rounds/duell.ts`)

- The show's "100 seconds". One shared clock of `duellClockMs` (100 s) that **never stops** and is **hidden** (`duellShowClock: false`; the screen only says "100 Sekunden laufen …"). *Why hidden:* it keeps the tension and stops people from timing their guesses to the last second.
- The **holder** answers question after question (typed). A correct answer keeps the turn. A wrong or missing answer (`duellAnswerMs` 10 s plus reading time) passes the **same question** to the opponent, answer hidden; if they get it right they become the holder, if not a new question goes to the old holder.
- The leader (more Erbe; tie: first in table order) starts as holder and holds the **Jolly** (the UI says "Joker"): once per game, on a fresh question and only on one's own turn, it skips the question (button "Joker einsetzen" only; no key). *Why the leader:* the money earned before is worth something.
- **When the clock reaches zero the holder wins the game**, whatever the money (an answer still in flight does not count). The Erbe shown on the winner's screen is the money collected before.
- With 2 players this stage ends the game directly; the host can also end the game early ("Spiel beenden", asks twice), then the leader wins.

### Fines, undo, absence

- **Schaffner fine** (`ErbeHost.penalize`): points times `finePerPoint` (1,000 €) off the Erbe, never below 0; not during an intro or after the end. `main.ts` marks the game `fineable` while it runs and is past the intro.
- **Zug zurück** ([framework](minigame-framework.md)): one decision per undo: an answer, a pick, a tile, the chosen opponent, the end of a duel. A cut is not a step of its own (it is the consequence of the last decision). `ErbeHost.undo` restores the snapshot, keeps the presenter stream and the used-question list (the presenter text was already spoken, and a question the table has seen must not come back), restores waits with at least `UNDO.resumeMinS` left, and **draws a new question** if the answer of the old one had been shown. Fines survive (`keepFines`).
- **Absent players.** The one on turn: after `absentPassS` (8 s) their time counts as up (`ErbeHost.due`); after `absentLeaveS` (30 min) or "Ohne X weiterspielen" they are removed (`removePlayer`); fewer than two left ends the game. `replace(old, new)` renames a rejoining player everywhere (state, undo history).

### Host authority and the state

- `ErbeHost` runs only on the host; clients send **intents** (`eb:intent`: `answer`, `pick`, `tile`, `count`, `opponent`, `jolly`, `pass`, `ready`, `start` (host only), `end` (host only); `src/game/erbe/types.ts:parseIntent` validates each) and show the public state `eb:state` (also a 3 s heartbeat, `eb:drop` for "weiterspielen"). The state is checked by `types.ts:parseState` on arrival.
- **Up to eight players in the state.** `parseState` caps `players`, `out` and `triell.passed` at `NET.maxSeats` (8, was 4), so a room of eight is not refused by its own clients. `warmLeft` (the stages still to come) stays at 4.
- **The answers are never in the state before the reveal.** The question view (`QView`) carries the bank id (`<file base>#<index>`) and the displayed material only; the host looks the answer up by that id. *Why:* the host is a player too and every client can read the state in the browser tools; an answer in the state would be a cheat sheet. The reveal then carries the right answer.
- **A new host resumes the game** (`ErbeHost.fromState`): the public state holds everything that decides the future: the asked ids (`used`), the random generator state (`rng`, a mulberry32 seed that advances by a fixed step, so it fits in the state), deadlines and clocks. Waits restart with at least `takeoverMs` (3 s); an intro keeps its `ready` list and goes on waiting for the rest (it starts after the grace if everybody had pressed it already, never by a timeout); the letter and clue timers are recomputed from what was already shown. The new host needs the bank: `ErbeGame` loads it first (`loading`) and takes over after that. Undo history is lost, like in every game.
  - **Time left is kept.** Every time in the state (`deadline`, `kopf.since`, `duell.since`) is in the old host's clock. `fromState(state, bank, now, old)` gets `old = {now, at}`: what the old host's clock shows now (the new host's own clock plus the skew it measured on the last state, `hostSkew`) and the old host's time when it sent that state (`ErbeGame.stateAt`, the state's `sentAt`). Deadlines are moved by the difference of the two clocks, so a deadline with 10 s left still has 10 s left when the new host's clock is 20 s behind (before, the skew was dropped and it had 30 s). The running clock (the Duell clock, or the runner's clock in the Kopf an Kopf, only while a question is open) is reduced by what had run off between its last change and the last state (`left -= clamp(at - since, 0, left)`), then restarts at the new host's now. *Why:* `left` is only written at the start, a timeout, an undo or a pass or answer, so restarting `since` alone gave a full 100 s Duell clock (a measured 40 s left became 100 s) and the runner's Kopf clock got back the time of the word on screen. The time between the last state and the takeover is not charged to anyone: nobody was hosting, and the waits above get the same grace. Without `old` (tests, direct use) the clocks are taken as equal and the state as current.
  - **A failed bank load is retried with a backoff.** `ErbeGame.takeover` waits 5 s after a failed load, doubling to at most 60 s, instead of trying again on every tick (the game driver ticks every frame: an offline host would have hammered the loader). A failed load at a round start is unaffected: it can be tried again at the next start.
- **The bank loads asynchronously**, so `ErbeGame.start` waits for it (`starting`) and a lobby start with a slow connection only delays the round. A failed load can be tried again at the next start.
- Public state deliberately includes `says` (the presenter's last eight lines, `saysKept`).

### Answer matching (`src/game/erbe/answer.ts`)

`matches(input, answer, alt, opts)` is pure:

- `normalize`: NFC, lower case, ä/ö/ü/ß to ae/oe/ue/ss, diacritics removed, "1.000" and "1 000" read as 1000, punctuation and hyphens/blanks dropped, and a **leading article** (der, die, das, ein, …) removed **only for multi-word input** (a single word "Die" stays).
- Typos are forgiven by Damerau-Levenshtein distance by the length of the normalised answer without blanks: up to 3 letters exact, 4 to 7 letters one edit, longer two (`tolerance`). **Answers containing digits must be exact.**
- "Aus Fehlern lernt man" passes `reject: [the swapped word]`: an input that is as close to the **wrong** word as to the right one is refused (the swapped word is derived from the phrase pair by `swapped`: exactly one differing word). *Why:* "Ringer" must not count as a typo of "Ringe" when "Ringer" is exactly what the phrase has wrong.
- Kopf an Kopf uses the **tight** mode: only words of 8 or more letters get one typo, shorter words are exact. *Why:* with unlimited free guesses a loose matcher would let players brute-force similar short words.

### Presenter ("Der Moderator")

Files: `src/game/erbe/lines.ts` (text), `src/game/erbe/presenter.ts` (speech), the card in `ui.ts` and `erbe.css`.

- The host emits **`says`** events (`{seq, kind, args, v}`), 22 kinds (welcome, intro, turn, question, correct, wrong, timeout, pass, atRisk, pickOpponent, challenge, kopfWin, schlagSafe, schlagHit, cut, tie, topic, imprevisto, standings, jolly, timeUp, winner). `args` carries display names and euro integers, never ids.
- **Each client renders the German text itself** (`lines.ts:renderSay`): the wording variant is `v % n` with `v` a seeded number from the event, so every client says the same sentence, with no text over the wire and no local randomness. *Why:* a test can pin it, and subtitles and speech never disagree. The renderer is tolerant: an unknown kind or a missing argument gives a neutral wording or nothing, never "undefined".
- Speech is `speechSynthesis` with `de-DE` and the voice from the shared picker `src/audio/speechVoice.ts:pickVoice` (the `Sprachausgabe` setting, else the best-ranked German voice), the same voice as the ambient announcements and the Schaffner ([voice-audio](voice-audio.md), "Speech voice"). The voice is fixed when a line starts (`Line.voice`), so a voice list that changes mid-line never switches voices between chunks. Pitch 1, rate 1. Subtitles are **always** shown; the speech is an extra.
- **Dedupe per (round, undo, seq).** The state is re-published on every change and heartbeat, so one say arrives many times. A client that joins or reloads mid-game speaks **only the newest** line (older ones are history); after a Zug zurück the whole list is the restored past and nothing is spoken. After "Zug zurück" the subtitle shows the redrawn question without speaking it; if the newest line is not a question (the undone step was a pick, tile or opponent choice), it is cleared. *Why:* `says` is not rewound on undo, and only a redraw emits a fresh question line.
- **Never a backlog:** at most one line waits behind the current one; a `question` line cancels the line in progress (a stale remark must not delay the question). Long text is cut into chunks of at most 180 characters at sentence ends, then commas, then blanks, because Chrome stops an utterance after about 15 s; a watchdog timer moves on if an engine never fires `onend`.
- **Volume** is the "Durchsagen" slider with the Schaffner floor (`SCHAFFNER.minVolume`), so the presenter **never goes silent** by the slider alone. *Why:* it is gameplay, not ambience; a muted host would make the question text easy to miss. Subtitles stay.
- `Presenter.prime()` speaks one silent utterance on the first click or key on the game screen. *Why:* Chrome blocks speech before a user interaction.
- The presenter card is CSS only (a badge with eyes and a mouth that wobbles while speaking); no asset file ([overview](../architecture/overview.md), "Everything is procedural").

### Question bank

- **Where:** plain JSON arrays in `src/words/erbe/<kind>-<n>.json` (kinds `fehler`, `hinweise`, `jahre`, `schlag`, `triell`, `begriffe`, `hundert`; at the time of writing about 8,700 items in 21 files: 900 fehler, 850 hinweise, 1,000 jahre, 500 schlag, 1,440 triell, 2,594 begriffe, 1,400 hundert, about 1.1 MB of JSON). `src/words/erbe/bank.ts` documents each item shape, validates every item (`parseFile`: a bad item is dropped, never thrown on) and builds the `Bank`.
- **Lazy loading:** `bank.ts:loadBank` uses `import.meta.glob('./*.json')`, so each file is its own chunk and the main bundle does not grow with the bank; it is cached for the page's lifetime. Ids are `<file base>#<index>` (e.g. `triell-2#17`), so **a new host with the same files finds the item a state names**. *Why not an id inside the item:* an index id cannot clash and needs no tool; the price is that **inserting or reordering items inside an existing file changes ids** (a running game on another version would not find them; the host then asks a new question, `lost`). Append, or add a new file.
- **Not sealed.** The built-in decks of the other games are sealed ([0002](../decisions/0002-sealed-decks.md)); this bank is plain on purpose: [0003](../decisions/0003-erbe-bank-unsealed.md).
- **Content rules** (when you add items): original wording, nothing copied from the TV show or from quiz sites; facts that stay true; family-friendly; no items centred on a brand (the no-brands rule). **Fehler items must be phrases a 20- to 40-year-old German player knows at once** (a saying, a film or song title, a well-known slogan or fixed expression), because "Aus Fehlern lernt man" is only fun if the swapped word is spotted instantly; obscure or merely old phrases make it a vocabulary test (the bank was rewritten for this reason on 2026-12-01). Each item was written, then fact-checked and sense-checked one by one. Field rules: Fehler `wrong` differs from `right` in exactly one word and `answer` is the original word; Hinweise clues go from hardest to easiest; Jahre years 1900 to 2024; Schlag has one right and eight wrong options, all different; Triell has one right and three wrong ones ordered by plausibility; Begriffe words are letters only, 4 to 12 (`WORD`); Hundert has a question and an answer, with `alt` for other accepted forms.
- **Same question text in two kinds.** About 200 questions of the bank (Stromschlag, Triell, Duell) share their text with one of another kind. Not fixed in the content on purpose (each is valid in its kind, and ids must not move); `ErbeHost.draw` does not ask a twin once its text was asked ("Questions are not repeated" above). New content should still avoid reusing a question across kinds.
- **Test:** `tests/erbe-bank.test.ts` is strict on the shipped files (no file is of an unknown kind, no item is dropped, no duplicate ids or questions inside a kind, the field rules per kind); an invalid item fails the test instead of being silently dropped at runtime.

### UI and keys (`src/game/erbe/ui.ts`, `erbe.css`)

- `ErbeUi` is a DOM overlay: a bar at the top (stage title, countdown, whose turn it is, the question, the answer form), the "Wer erbt?" column on the side (Erbe per player, errors as ✗, "dran", "raus"), the presenter card, and an end screen. Prefix `er-`; the stylesheet `erbe.css` is imported by `ui.ts`.
- **Names, never ids.** Every text that mentions a player (result line, reveal lines, Konter, "Schon versucht") goes through the display name from `state.names` (`resultTextFor`, `nameOf`); a peer id is a random string and must not reach the screen.
- **Persistent bar buttons.** The foot's controls (Joker, Passen, Spiel beenden and their notes) are created once and only get new text or are shown/hidden; the DOM is touched only when the set of shown controls changes. *Why:* the screen is rebuilt on every state change (heartbeats, every Kopf letter), and a click whose press and release straddle a rebuild was lost. The option buttons in the body are still rebuilt each time (their label is usually the thing that changes).
- **Small result texts.** Kopf an Kopf with money: "Du gewinnst 15.000 € (5.000 € von Mo)"; the state carries only the sum (`result.amount` = share taken + `ERBE.kopfBonus`), so the share is `amount − kopfBonus` (no state change). Triell "Schon versucht" leaves out the player now answering (`triell.passed` contains them; the round logic is unchanged). Duell "Zuletzt" names the *right* answer first ("Richtig: … – Deniz lag falsch"); during a Konter the line reads "Konter: <Name>" instead of "Am Zug bleibt" so only one player appears to have the turn.
- **Benchmark layout.** While `body.benching` the docked panel (`style.css .bench`, 352 px with its margin) would hide the presenter card, bar, hint line and the undo controls; `erbe.css` shifts them left by the panel width (`body.er-on`, set while the screen shows, scopes the changes to this game). Below 1180 px the card has no room beside the panel and becomes a slim subtitle box bottom left above the (shortened) "Wer erbt?" column. Below 1120 px the column is hidden while the end card is open (the card lists the standings itself) so the centred card does not cover it half.
- **More than four players** (`ui.ts:DENSE_ABOVE` = 4). The "Wer erbt?" column gets compact rows (class `dense`, smaller type and padding, `erbe.css`) and `body.er-many` is set while more than four seats play. In the benchmark layout below 1180 px the slim subtitle box no longer fits above the taller column, so it sits beside the column in the space left of the docked panel (`body.benching.er-many .er-host`); with the end card open the column is hidden below 1120 px and the box goes back to the corner. The opponent choice for the player at risk uses three columns above four opponents (`er-opps-many`), two below 700 px. Opponent keys reach <kbd>7</kbd> (the most opponents with eight players). The result of a knockout Kopf an Kopf reads "Du bist weiter, Mo ist raus" / "Du bist raus, Mo ist weiter" / "Mo ist raus, Deniz ist weiter" (`kopfOutText`), and the rule text of its intro adds `KO_RULE` ("Wem die Zeit ausgeht, scheidet aus; es geht kein Geld über den Tisch."). *Why compact and not scrolling:* eight rows of the old size would run into the bar and the presenter card on a laptop screen, and the column must stay readable at a glance during a duel.
- **One persistent answer input** is created once and reused; the screen is rebuilt on every state change but the input keeps its focus and text. The Esc menu's key help lists the Erbe keys while the game runs (`GAME_KEYS` in `src/ui/menu.ts`), and the answer box takes the focus when a turn starts, unless the focus sits in the Esc menu or in a foreign text field (`mayTakeFocus` in `ui.ts`); `menu:close` then gives it the focus back (covers a Kopf an Kopf turn that began while the menu was open). `dispose()` removes all window listeners and the end timer. Its `keydown` handler **stops propagation** (except <kbd>Esc</kbd>), so typed letters never trigger global shortcuts (<kbd>M</kbd> mute, <kbd>G</kbd>, <kbd>T</kbd>, <kbd>V</kbd>) or the mouse-look keys.
- **Intro screen** (`ui.ts:intro`, and the Kopf an Kopf branch of `kopf`): the stage title, the rules as a short bullet list (`ruleLines(phase, kopfKind)`; the Kopf an Kopf has its own last line for the money duel, the knockout (`KO_RULE`) and the tiebreak (`TIE_RULE`, 30 s clock), so the screen never states money that does not move), then one chip per player who has to press (a tick once ready, the display name, never the id; smaller chips above four players, `er-ready dense`) and a line "Warte auf Anna und Ben …" (a count above three missing). The "Bereit [Enter]" button and, for the host, "Ohne Warten starten" are **persistent foot buttons** like Joker and Passen (created once in `buildFoot`, only shown/hidden/retexted in `renderFoot`); after the press the button reads "Bereit ✓" and is disabled. Spectators and eliminated players see the chips and no button. *Why a bullet list and not a paragraph:* the rule text is now up to four sentences, and one idea per line is read faster on a screen shared across a table; numbers come from `ERBE`, so a changed config cannot leave a wrong rule on screen (`tests/erbe-ui.test.ts` checks them).
- Keys (`ui.ts:keyAction`, only while it is your turn and you are not typing): <kbd>1</kbd> to <kbd>9</kbd> (also numpad) pick an option in Jahre (1 to 4), Stromschlag (1 to 9), Triell question (1 to 4); a Triell tile (1 to 6); the opponent of the player at risk (1 to the number of opponents); <kbd>2</kbd>, <kbd>3</kbd>, <kbd>4</kbd> the number of options of the Überraschung. There is deliberately no key for the Jolly: any letter would collide with the typed answer ("Jurassic Park" starts with a J, and the answer box has the focus on your Duell turn, so the key never fired), and Ctrl+J is a browser shortcut; only the button "Joker einsetzen" plays it. <kbd>Enter</kbd> sends a typed answer. In an intro <kbd>Enter</kbd>, the numpad <kbd>Enter</kbd> and <kbd>Space</kbd> press "Bereit" (not while typing, and not while the Esc menu has the focus: `key()` leaves them to the menu's buttons). <kbd>Tab</kbd> in the answer box passes the word in the Kopf an Kopf (<kbd>Shift</kbd>+<kbd>Tab</kbd> still leaves the box); the button "Passen (−4 s)" does the same and does not steal the focus from the input.
- Spectators and eliminated players see a note ("Du schaust zu." / "Du bist ausgeschieden und schaust zu.") and the same screens.
- The host's bar has "Spiel beenden" with a confirmation click.

### Bots (`src/game/erbe/bots.ts`)

Solo bots are extra `ErbeGame` instances on the `LocalGameRoom`. They load the bank themselves and **look the answer up by id** (a solo bot may cheat; it is only a test opponent), giving the right one with probability `KNOWS` (55 %) and a plausible wrong one otherwise. They press "Bereit" in every intro after 0.8 to 3 s (`READY_MIN_MS`, `READY_SPREAD_MS`; the situation key of an intro includes `sayN`, so two Kopf an Kopf intros in a row are two situations). They think a human-like time (shorter in the duels) and, in the Kopf an Kopf, **pass a word they do not know** after 6 to 12 s (`PASS_MIN_MS`, `PASS_SPREAD_MS`) instead of waiting for letters; a Jolly holder plays it with `JOLLY_RATE` (6 %) per new question.

## Using it

- Start it like any game: the host picks "Das Erbe" with <kbd>T</kbd> and starts with <kbd>G</kbd> (from two players, up to eight; above four people it is the only game the lobby leaves enabled); alone, <kbd>T</kbd>/<kbd>G</kbd> in the benchmark plays it against bots. It needs **no password and no deck**: `lobby.ts` has no deck note for it (`main.ts:deckNote`), and the room's deck choice does not matter.
- Add questions: append items to the last file of a kind or add `<kind>-<n+1>.json`, run `npm test` (the bank test) and keep the content rules above. Nothing to register: the glob finds new files.
- Change a rule or timing: the `ERBE` block in `src/config.ts` (table below) or the matching `rounds/*.ts`; the presenter's wording is `lines.ts`.

## Options (`ERBE` in `src/config.ts`)

| Key | Default | Meaning |
| --- | --- | --- |
| `minPlayers` | 2 | Fewest players to start |
| `introMinMs` | 2500 | Shortest intro of every stage (also each Kopf an Kopf, and the first one after the welcome): the stage starts when everybody who plays it is ready *and* this time has passed. Replaces `introMs` / `welcomeMs` / `kopfIntroMs` (7 s / 4 s / 4 s fixed waits) |
| `revealMs` | 3500 | How long a result stays up |
| `readMsPerChar` / `readMaxMs` | 55 / 6000 | Reading time before an answer window (characters times this, at most the cap) |
| `maxAnswerLen` | 60 | Longest typed answer |
| `fehlerAnswerMs` / `fehlerPoints` / `fehlerErrors` | 12000 / 5000 / 2 | Aus Fehlern lernt man |
| `hinweiseClueMs` / `hinweiseAnswerMs` / `hinweisePoints` / `hinweiseWrongRow` | 5000 / 18000 / `[10000, 7000, 5000]` / 2 | 1, 2, 3 … das ist es! |
| `jahreAnswerMs` / `jahrePoints` / `jahreErrors` / `jahreSpread` | 10000 / 5000 / 2 / 15 | Die Jahreszahlen |
| `warmTurnsMax` | 4 | Turns per player after which the cap rule picks who is at risk |
| `warmTurnsStageMax` | 16 | ...but never more than this many turns in one warm-up stage (4 per player would be 32 with eight players; 2 to 4 players unchanged) |
| `koAbove` | 4 | With more players than this still in, the loser of a warm-up Kopf an Kopf is out and no money changes hands |
| `schlagPickMs` / `pickOpponentMs` | 10000 / 12000 | Stromschlag pick, choice of the opponent |
| `kopfClockMs` / `kopfTieClockMs` / `kopfLetterMs` | 45000 / 30000 / 2000 | Chess clock (tiebreak shorter), one more letter per step |
| `kopfBonus` / `kopfTakeShare` | 10000 / 0.5 | Winner's bonus, share of the loser's Erbe taken (rounded down to 1,000 €) |
| `kopfStarterBonusMs` | 4000 | Extra clock for the player who starts (measured fairness, see above) |
| `kopfPassMs` | 4000 | What passing a word costs on the runner's clock |
| `triellValues` / `triellImprevisto` | 10,000 to 30,000 € / `{2: 20000, 3: 40000, 4: 60000}` | Tile values, Überraschung by number of options |
| `triellPickMs` / `triellAnswerMs` / `triellPassMs` | 12000 / 10000 / 8000 | Tile or count pick, answer window, answer window after a pass |
| `duellClockMs` / `duellAnswerMs` / `duellShowClock` | 100000 / 10000 / false | The one clock, an answer, whether the clock is shown |
| `finePerPoint` | 1000 | The Schaffner's fine per point, in euros |
| `saysKept` | 8 | Presenter lines the state keeps |
| `takeoverMs` | 3000 | Minimum wait after a host takeover |
| `absentPassS` / `absentLeaveS` | 8 s / 30 min | Absent player on turn counts as timed out / leaves the game |

## Files

| File | Role |
| --- | --- |
| `src/game/erbe/types.ts` | `ErbeState`, `Intent`, `parseIntent`, `parseState`, `cleanAnswer` |
| `src/game/erbe/logic.ts` | `ErbeHost`: stage order, random numbers, undo, rejoin, fines |
| `src/game/erbe/rounds/{warm,kopf,triell,duell}.ts` | The stages (pure functions on the host) |
| `src/game/erbe/answer.ts` | Normalising, tolerance, `matches`, `swapped` |
| `src/game/erbe/game.ts` | `ErbeGame`: network glue, heartbeat, bank loading, takeover |
| `src/game/erbe/ui.ts`, `erbe.css` | The screens, keys, presenter card |
| `src/game/erbe/presenter.ts`, `lines.ts` | Speech and the German lines |
| `src/game/erbe/bots.ts` | Solo bots |
| `src/words/erbe/bank.ts`, `*.json` | The bank and its loader |
| `tests/erbe*.test.ts`, `tests/fixtures/erbe.ts` | Answers, bank, rules (`erbe.test.ts`), room (`erbe-room.test.ts`), presenter, UI helpers |

## Known limits

- **The voice depends on the OS and browser.** `speechSynthesis` quality, available German voices and the exact loudness differ; some engines ignore the volume. Without a voice the subtitles still work. Same trade-off as the Durchsagen ([voice-audio](voice-audio.md)).
- **Speech needs a first interaction** in Chrome; before it the first lines are subtitles only (`prime()`).
- **Kopf an Kopf difficulty.** The 2,594 words are of mixed difficulty; hard or unusual words make a duel a coin flip, and the tight matcher means a short word must be spelled exactly (alternative spellings are in `alt`). Passing exists because of this.
- **No judge:** an unusual but correct answer that is neither the answer nor an `alt` and not within the typo tolerance counts as wrong. The remedy is more `alt` entries in the bank, or the host's Zug zurück.
- **Bundle size.** The game code is part of the main bundle (about 704 kB after this game, up from about 604 kB; Vite's warning limit is 600 kB, see [overview](../architecture/overview.md), "Known open areas"); only the bank is split off. The bank adds about 1.1 MB of JSON chunks that load once when a game starts.
- **`used` is capped, so a Kopf word can come back.** The host keeps at most `USED_KEEP` (768) asked ids, the oldest Kopf words go first, and the client's shape check accepts `USED_MAX` (1024), so a long, fast game can no longer freeze the clients. The price: in a very long game a Kopf word asked hundreds of words ago may be asked again. Details and the numbers behind it: "Questions are not repeated" above.
- **Questions that share a text across kinds** are asked at most once per game, but only while another candidate of the kind is left; with the Duell bank nearly used up a twin of an earlier question can still come.
- **Play test pending, in particular with five to eight players:** the knockout rule, the 16-turn cap and the dense layouts are checked by tests and a desk check only (status). Timings, amounts and the starter bonus come from simulations and a desk check, like the rules of the other games (status F4).

## Related links

- [Minigame framework](minigame-framework.md)
- [Voice and audio](voice-audio.md) (the Durchsagen volume and the Schaffner floor)
- [Built-in decks](content-decks.md) (sealed; the Erbe bank is separate)
- [Decision 0003: the Erbe bank is not sealed](../decisions/0003-erbe-bank-unsealed.md)
- [Architecture overview](../architecture/overview.md)
- [Terminology](../meta/TERMINOLOGY.md)
