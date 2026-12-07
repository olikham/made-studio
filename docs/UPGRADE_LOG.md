# Upgrade log (December 2026)

What was done from [UPGRADE_PLAN.md](UPGRADE_PLAN.md), the decisions made along the way, and how each
change was checked. Branch `upgrade/major-2026-12`, one commit per upgrade, nothing pushed or merged.

## U2. Footage log follows the editing rules
- Pauses of 0.3 s or more are now "cuttable" (the house rule); 0.7 s still ends a transcript line.
- Fillers: um, uh, erm, ah, hmm always; "you know", "I mean", "sort of", "kind of" only when set off by a
  comma or at the start; "like" only when set off by commas. **Decision:** keep "like" strict, because it
  is usually meant, and a wrong cut is worse than a missed one.
- Retakes: consecutive lines whose first three words match (fillers ignored).
- Old logs are upgraded from the transcript they already saved, with no new transcription.
- `tests/e2e/editing.mjs` makes its own talking clip with Windows speech (`tests/e2e/make-talk.mjs`).
- Checked: unit tests; `editing.mjs` 7/7 (8 lines, 3 pauses, 3 fillers, 1 retake found); footage-log
  screenshot.

## U1. Check errors go back to the editor
- With "check after each edit" on, the check now runs **before** the review frames. Any error sends the
  one review round (even if Claude reviewed its own frames), with up to 12 findings, errors first.
- **Decision:** when no round is sent, the same check result is reused as the final one, so a clean edit
  no longer waits for a second 9–17 s check.
- Checked: unit tests for `decideRound`, `reviewPrompt`, `findingLines`; `quality.mjs` 5/5. A real edit
  needs a live run (not done: no AI usage in this upgrade).
