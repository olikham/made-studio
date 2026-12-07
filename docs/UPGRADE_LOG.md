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

## U6. House quality bar checked from the source
- New `src/shared/house-lint.ts` runs with every `hyperframes check`: type under 40 px at 1080 wide (short
  side for landscape), more than eight words in one beat, holds shorter than 0.3 s a word (1 s minimum),
  nothing on screen at the end or a final beat under 1.5 s, linear eases on moves, placeholder copy.
- **Decision:** only placeholder copy (lorem ipsum, TODO, TBD, "[your logo]") is an error, so it sends the
  review round; the rest are warnings, because a kicker at 38 px or a steady linear drift can be right.
  Eight words, not seven, to allow for "about seven".
- A scene that holds timed parts is judged through its parts.
- QA › Automatic has a "House style" row.
- Checked: 6 unit tests (the bundled example has no house errors); `quality.mjs` 6/6 including a planted
  "Lorem ipsum" caught as an error; QA screenshot.

## U11. The next editor starts from the last report
- `PROJECT_CONTEXT.md` gains "Last edit report": the final message of the latest completed edit (what was
  done, what is still open), capped at 1,500 characters on a sentence end, plus the latest check result.
- **Decision:** the check line comes from editor runs (their validation events), not from a manual Check
  click, so it always matches the report above it.
- Checked: unit test (content, order, cap); `quality.mjs` 7/7 including a manual-handoff refresh that
  writes the section.

## U7. Claude edits; Adobe skills flagged; a HyperFrames talking-head skill
- With no saved choice and no default editor, a project picks a signed-in Claude editor first. A saved choice
  or the Settings default still wins. **Decision:** ChatGPT is never blocked from editing; when it is
  chosen for an edit role, one line under the composer says "Video edits are set to go to Claude".
- Skills that build in After Effects or Premiere are marked "needs Adobe" and are not switched on by
  default. A skill that only *refuses* Adobe ("no After Effects") is not flagged.
- New bundled skill `resources/skills/talking-head`: the taste from your podcast skill (story, cutting on
  silence, a camera change on every cut, split screens, reactions, passes), rebuilt for HyperFrames only.
  **Decision:** bundled skills stay on unless switched off (saved as `-name`), so it reaches you even
  though you already chose skills; your own skill of the same name wins. Your `podcast-edit` skill was
  read for its taste and not changed.
- Checked: unit tests (routing, Adobe detection, bundled sync); new `tests/e2e/skills.mjs` 3/3 with a
  temporary home folder; `editing.mjs` 8/8 with the routing note; Settings screenshot.

## U3. A yes becomes a briefed, priced, dated project
- "Start the video" on an accepted proposal opens New video with the name, client, price, package type,
  length (from the first deliverable, e.g. "30–60s" → 30), the brief (their goal, the agreed approach,
  deliverables, revision rounds) and a deadline. Creating it links the project to the proposal, and the
  proposal then shows "Open project".
- **Decision:** the deadline is the package turnaround counted in working days (Monday to Friday),
  because the rate card calls it "days to first cut".
- **Decision:** the client's brand kit still comes from the client record (not the proposal).
- Checked: unit tests; `proposals.mjs` 10/10, including a project created from the proposal with price
  1200, the deadline and the link; screenshot of the prefilled form.

## U4. Delivery offers the balance invoice
- The Deliver dialog shows "Create a draft balance invoice of £X" (on by default) when the project price is
  more than the invoices already raised for it (drafts count, void ones do not, and the deposit written
  when its proposal was accepted counts too). Confirming writes one **draft** invoice in the MBO series,
  due in 14 days, linked to the project and client. Nothing is sent; a second delivery makes nothing new.
- **Decision:** the balance is offered in the dialog, not written silently, and is only written after the
  delivery folder is made.
- Checked: unit tests (balance rules, deposit counted, once only); `phase3.mjs` 10/10 including a real
  draft render, delivery and the £550 draft; Deliver dialog screenshot.

## U12. Honest goal figures, warm leads, listings that need Adobe
- The Outreach goal strip shows profit and unpaid money apart ("£142 profit + £290 invoiced or agreed, not
  yet paid · goal £2,000"), so it no longer disagrees with Finances. For the outreach maths, unpaid money
  counts at the share of received money that has been profit so far, kept between 50% and 100% (100% with
  no history).
- A lead that replied, booked a call or has a proposal out is labelled "Warm: …" instead of "Long shot";
  the score still sorts cold leads.
- Listings whose skills or title ask for After Effects, Premiere or Adobe show "Needs Adobe" in the list
  and the detail. **Decision:** a flag, not a filter: some of those clients will take a HyperFrames edit.
- STATUS.md now says research runs on ChatGPT.
- Checked: unit tests; `phase3.mjs` 11/11 (new goal-strip step), `proposals.mjs` 10/10; screenshot.

## U9: client notes and revision rounds
- QA tab: "Paste client notes" turns a client's message into timed issues ("0:04 …", "0:04-0:07 …", "at 12s", bullets and numbering dropped). Lines without a time are kept as general notes, prefixed "Client:".
- Each paste counts as one revision round (.studio/revisions.json), clears internal sign-off and moves a project in client review, approved or delivered back to Revisions.
- The round chip compares against the revision rounds in the accepted proposal ("Round 3 of 2: extra round, consider quoting", amber). With no proposal it just counts.
- Decision: a paste is a round. Rounds are not editable yet; delete .studio/revisions.json to reset.
- Tested: unit tests for the parser and rounds, phase2.mjs step (3 notes, times 1s/2s/none, round 1, status revisions), screenshots p2-06b/c.

## U5: rough assembly from the footage log (no AI)
- "Rough assembly" (editor path bar, shown while nothing is built and a talking clip is logged; also in the command menu) cuts the longest speech clip to its words: every pause of 0.3 s or more, the filler words and the earlier take of each retake out, 0.08 s handles, 10 ms audio fades. The longest voiceless audio clip goes underneath at -18 dB. Saved under a checkpoint with Undo in the toast; the cut list is in studio/ASSEMBLY.md.
- Decisions:
  - The earlier take of a retake is dropped (editors keep the last take).
  - Footage goes on track 1, music on track 2; existing titles and graphics stay on top of it, with a soft text shadow so they stay legible over footage (the check's contrast rule failed without it).
  - If the composition already has its own audio, no second music bed is added.
  - Re-running replaces the previous assembly instead of stacking a second one.
  - The First cut prompt now tells the editor to keep the assembly's cuts and build on them.
- Fixed on the way: tests/e2e/quality.mjs never repointed its copied database, so every run added another `beat-track` audio to the shared smoke project (three copies by now, which fail the check as duplicate media ids). It now works on its own copy; the smoke fixture was cleaned.
- Tested: 4 unit tests (segments, handles, idempotent HTML, existing music); new tests/e2e/assembly.mjs 6/6 (log, button, 5 pieces 31.4 s → 24.4 s, timeline, check 0 errors 0 warnings, draft render passes QA, Undo); quality.mjs 7/7; editing.mjs 8/8. Looked at a rendered frame: footage fills the frame under the title.
