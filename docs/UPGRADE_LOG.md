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

## U8: starter templates
- Three starter templates come with the app (resources/templates) and are copied into Library › Templates once, marked "Starter":
  - SaaS launch, 15s (1920×1080): hook, dark problem beat, reveal with an accent word, three benefits, logo and tagline, studio card. Clean-saas timings from the mograph skill (blur-in word builds, constant push-in, 0.28 s blur exits).
  - Talking head, captioned (1080×1920): an opening hook, a name card and a ready `.caption` style, made to sit on top of Rough assembly's footage.
  - Testimonial, 20s (1080×1920): quote built line by line, a result stat, a before line, who said it, brand and studio card.
- Text is plain in the file so every line is a parameter (Hook, Brand name, Tagline, colours, font); words are split into spans when the composition loads, so the word-by-word build still works.
- Decisions:
  - Seeded once and remembered in templates/.bundled.json: a starter you delete stays deleted, one you edit keeps your edits.
  - Sample copy is a made-up brand ("Northlane") and people, never "[your brand]", so the house lint's placeholder rule stays meaningful.
  - The 9:16 templates keep text inside the area TikTok, Reels and Shorts all leave clear (x 120–888, y 260–860), using HyperFrames' own safe-area numbers.
  - Each template starts with its first line already faintly visible, because frame 0 is the thumbnail on social players.
  - Rough assembly now layers footage with `isolation: isolate` on the root and `z-index: -1` on the footage, so overlays keep their own positioning (the first version forced `position: relative` on them, which would have broken these templates).
- Tested: `hyperframes check` on each template: 0 errors, no layout or contrast warnings. House lint: no findings. Unit tests: seeding is idempotent, removed stays removed, parameters found. phase4.mjs new step: New video from "SaaS launch, 15s" with a new hook and brand, check 0 errors, draft render passes QA (11/11). assembly.mjs 6/6 again, no warnings. Screenshots: the library with the starters, the template values form.

## U10: the project is free while the check runs
- After an edit, Made Studio only reads the files (the check, the review frames), unless a review round may still send the editor back in. The project lock is now let go at that point instead of after everything:
  - no round possible (round setting off, or the request is itself a round): free as soon as the edit is saved;
  - round possible but not sent: free once that is decided;
  - round sent: free once the round's edit is saved, before the frames and the final check.
- So you can render, restore a checkpoint or move a clip during the 9–17 s check. A run started in the meantime is safe: the old run no longer removes the new one's entry, and its check result is dropped if a newer run has started.
- Decision: the plan assumed the final check was the slow part; since U1 the check usually runs before the review frames, so the release point follows whether a round can still happen rather than "before the final check".
- New test kit: tests/e2e/fake-codex-editor.js stands in for the Codex CLI (signed in, one model, one real file edit, Codex's JSON events), so the whole edit runner can be tested with no AI and no network.
- Tested: new tests/e2e/runner.mjs 5/5: the edit lands; the project is free during the check and a checkpoint can be saved then; a second edit starts straight after; with a review round, the project stays locked during the round and is free for the final check, which still reports. Unit tests pass.

## U13: calm working surfaces
- Page changes are a 180 ms crossfade instead of the 700 ms circular reveal with blur. A change made from the keyboard (Ctrl+1, Ctrl+2 and so on) or with reduced motion switches at once.
- The page entry (`rise`) is 280 ms with a 40 ms stagger instead of 520/70 ms; page titles are plain text from the first frame (no scramble, no 700 ms blur-in).
- The Aurora sky stays on Home. Behind other pages it is dimmed by a 62 % chrome layer so text reads; the editor has no sky at all, just flat neutral grey, so it never tints the footage being judged and costs no GPU.
- AI buttons use a plain wand icon instead of sparkles (17 places). Inactive tab labels and input placeholders moved up a contrast tier (fg-4 → fg-3).
- Decisions: the comet trail and click shockwave were kept (they were already off in the editor and the graph); the page-change light wave went with the old transition. The pointer-following glow and the sky on Home are the owner's look and were left alone.
- Tested: new tests/e2e/motion.mjs 7/7 (click transition ends within 250 ms and is gone by 260 ms; Ctrl+1 runs none; titles read correctly on their first frame; flat editor backdrop with no sky canvas; no sparkle icons); editing.mjs 8/8; smoke.mjs clean; unit tests pass. Screenshots: Finances and Settings in both themes, editor in both themes.

## U14 — The editor holds its layout at 1100×700

**What changed**
- The left panel's tabs switch to named icon buttons (with tooltips) when the panel is narrower than 300 px, so no tab is cut off.
- The editor's name in the agent header keeps at least six characters; the model label hides first when the panel is very narrow.
- The quick-edit chips fade at the edge instead of being cut off hard.
- QA uses two equal columns (the third section goes full width underneath) until its area is 960 px wide, then switches to three columns.
- In the editor, toasts appear top-centre, below the header, so they never cover the timeline. Other pages keep them bottom-centre.
- Only the sidebar's page list scrolls on short windows; the New video button and Settings always stay visible.

**Decisions**
- I faded the chips at the edge instead of adding a "More…" menu. It's simpler, and every chip stays one click away by scrolling. A menu can come later if the list grows.
- Icon tabs start below 300 px of panel width, which is where the four text labels stop fitting.

**Tested:** typecheck, 203 unit tests, the new tests/e2e/layout.mjs (5/5, at 1100×700, 1280×800 and 1600×940, plus a real timeline drag for the toast), editing 8/8, phase2 12/12 and motion 7/7. I checked the screenshots l-1100-qa and l-toast.

## U15 — The preview keeps its last frame while it reloads

**What changed**
- After every edit, undo, move or reload, the preview used to drop its player and go black until the new version loaded. Now the previous player stays on screen, paused, underneath the new one. The new one appears once it's ready, and the old one is removed then.
- Only the live player moves the playhead, play state and duration. The stale one's events are ignored, and it never takes over the transport controls.
- The stale player is worked out during render, not in an effect. That way React keeps the same element and its frame is never torn down. The e2e check confirms the element is the same one.

**Found on the way**
- The U14 toast check was flaky. The first checkpoint in a copied fixture takes about 15 s, because every file has a new modified time and Git re-reads all 470 files (mostly the bundled `.agents/skills` docs). Real projects keep their file times, so this is a test-fixture artifact. The test now saves one checkpoint up front.

**Tested:** typecheck, 203 unit tests, layout 6/6 (new check: during a reload there are two players, the old one is the same element, and it is removed afterwards; Play still works), editing 8/8 (undo/redo reloads) and assembly 6/6.

## U21 — The timeline reads clearly with many tracks

**What changed**
- Each HyperFrames track index gets its own lane with its own header, such as "Graphics 1" to "Graphics 6", instead of everything sitting under one "Graphics" label. Lanes are separated by a hairline. Overlapping clips on the same index still stack into sub-rows. A kind with only one index keeps its plain name.
- The label column is 108 px (was 96), and the lane number never truncates.
- Clips narrower than 28 px show no text. They keep their hover title, and screen readers get "name, start to end".
- **Zoom to selection** (Shift+Z, new in the shortcut list) fits the selected range, or else the selected clip, to the timeline with 8% room either side, and scrolls to it. With nothing selected, it says what to do. It's also in the playback menu (with its key) and the command menu.
- The lane grouping is a pure function (`lanesOf` in `src/shared/timeline-edit.ts`) with unit tests.

**Tested:** typecheck, unit tests (3 new), new tests/e2e/timeline.mjs 6/6 (six named lanes, none clipped, a 0.05 s clip with no text but a name, a Shift+Z hint when nothing is selected, Shift+Z zooming a clip to fill the view, the menu item with its key, and the preview loading this composition), layout 6/6 and editing 8/8. I checked the screenshots t-lanes and t-zoomed.

**Not done:** the plan's fps check on the 454-clip audit project. The audit data (`.e2e/audit-many`) is gone, and zoom is a single re-layout with no animation, so there is no frame loop to measure.
