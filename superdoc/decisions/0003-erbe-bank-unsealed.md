# 0003 — The "Das Erbe" question bank is not sealed

Date: 2026-11-29 · Status: accepted

## Context

The built-in decks of the other games are sealed in the repo ([0002](0002-sealed-decks.md)): the password that opens them is only known to the maintainer who owns that content, and the plaintext lives outside git. "Das Erbe" ([minigames-erbe](../features/minigames-erbe.md)) needs a much larger bank (about 8,700 questions, words and clues in seven kinds, about 1.1 MB as JSON) and it was written in this fork, as the fork owner's own content. The password of the existing vault is not available in the fork, so the bank could not go into that vault, and a new vault with a new password would only add a secret that has to be shared, carried and unlocked again for a quiz whose content nobody needs to hide.

## Decision

- The bank is plain JSON in `src/words/erbe/<kind>-<n>.json`, committed and deployed as it is. No password, no unlock box, no deck choice: the game works in every room from the first start.
- It is loaded lazily with `import.meta.glob` (one chunk per file), so the main bundle does not grow with the bank.
- The reason it is allowed to be plain is **ownership and kind of content**, not convenience: the sealing rule in 0002 protects content the owner wants unreadable (NSFW cards, the word decks). The Erbe items are original, family-friendly general knowledge. They are written new (nothing copied from the TV show or from quiz sites), so there is nothing to protect from the public and nothing that could be taken down.
- The no-brands rule ([status](../project/status.md), "Content rules") and the public-repo hygiene rule still apply to the items: no items centred on a brand, nothing personal.
- `tests/erbe-bank.test.ts` checks the shipped files strictly, so a broken item is caught in CI and not dropped silently in a room.

## Consequences

- Everybody can read every answer on GitHub and in the deployed files. This is accepted: a quiz among friends is played on trust, and the answers are in the browser's memory of every bot-free client anyway. (The game state itself never carries an answer before the reveal; the host looks it up by item id.)
- Adding questions is a normal commit (append to a file or add a new `<kind>-<n>.json`); no seal step, no password file.
- A different owner who wants the Erbe bank hidden would have to seal it like the other decks and give `loadBank` a key. That is possible (the loader is one function) but not planned.
- Ids are `<file>#<index>`: inserting or reordering items inside an existing file changes ids and makes a running game on an older version ask a new question. Append instead.
