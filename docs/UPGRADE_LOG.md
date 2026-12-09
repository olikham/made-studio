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

## U16–U20 — Safety and start-up (finished 8 December, as V0 of plan V)

**What changed**
- **U16:** project and user documents are written with `writeFileAtomic` (temporary file, flush, rename; Windows rename retried while a scanner holds the file). The backup also runs hourly, so an app left open for days still backs up once a day.
- **U17:** every IPC call is checked in `src/main/ipc-input.ts` before its handler runs: the input must be an object, a channel's required fields must be there, and known fields must have the right type. A bad call fails with a clear message.
- **U18:** portfolio images are stored relative to the data folder and resolved on read, so moving the data drive or restoring a backup keeps them.
- **U19:** a failed agent start releases its project lock; a crashing window reloads at most three times a minute, then asks; the render log is one stream per job and progress writes are throttled to one every 250 ms; HyperFrames warm-check daemons are ended on quit.
- **U20:** the player, graph and editors page load on demand, and the renderer bundle is minified. Main chunk 2.38 MB → 0.99 MB, with no mixed-import warning.

**Found on the way:** the plan's lazy-loading alone left the main chunk at 2.15 MB. The rest was the renderer bundle not being minified at all (electron-vite's renderer default); `build.minify: 'esbuild'` took it under the 1.2 MB target.

**Tested:** typecheck, 224 unit tests, build, smoke (no console errors), phase3 11/11, phase4 11/11, startup (window usable in about 3.7 s, harness included).

## V1 — Loudness finish on delivery renders
- New render setting `loudness: 'off' | 'platform'`, on by default for delivery quality, with a switch in the Render dialog. After the render, FFmpeg's `loudnorm` measures the file, then applies one linear gain to −14 LUFS with peaks under −1 dBTP. The picture is stream-copied; the result replaces the render only once it is complete. Silence (below −50 LUFS) and mixes already within 0.5 LU are left alone.
- QA gets a "Loudness finish" row saying what was done, and the loudness check measures the finished file.
- **Tested:** unit tests for the filter, the pass-1 parse, the decision and the arguments, plus a real FFmpeg round trip (a −26 dB tone lands within 1 LU of −14). e2e: a draft of the assembled talk went from −17.5 to −14 and HyperFrames then measured −14.8 LUFS, a pass.

## V2 — Captions files
- `src/shared/captions.ts` places each logged clip's words where the clip plays on the timeline (file offset and speed from HyperFrames, as the footage log already did for lines), drops the fillers the log found and overlapping words from a second take, groups them by the house rule (2–5 words, break at 0.3 s pauses and sentence ends, at most 42 characters, at least 0.7 s on screen) and writes SRT (CRLF) and WebVTT.
- Project menu → **Export captions (SRT, VTT)**; the delivery pack includes them automatically.
- **Limit:** voiceover made inside the composition has no transcript, so it is not captioned.
- **Tested:** unit tests (placement, speed, fillers, overlaps, grouping, formats). e2e on the assembled talk: more than five cues, the first one is "everyone…", no "um" or "uh", no cue over five words.

## V3 — Cover picker
- **More → Choose cover…** on a completed render. FFmpeg grabs a frame every 2 s plus one into each storyboard scene (four at a time), with a 16×16 greyscale signature of each. Near-black frames and repeats of a held shot are left out, but at least six bright moments are always offered. Up to 24 are offered. You can also type any moment.
- Saved as `<render>-cover.png` and `<render>-cover-1280.jpg`; recorded on the job; used by the delivery pack and as the portfolio thumbnail when a piece is made from the project.
- **Found on the way:** the project's stored duration can lag behind an edit (the smoke project said 6 s; the assembled render was 24 s), so candidates use the render file's probed length.
- **Tested:** unit tests (times, black, repeats, the minimum, spreading). e2e: the picker shows the frames and saving the third one writes both files.

## V4 — Delivery pack
- Deliver now writes the video, captions, cover, a plain `README.txt` for the client (size, format, length, platform, sound level, what is in the folder, and from v2 on, the QA issues closed since the last delivery) and `delivery.json`. **Also make a .zip** writes one archive beside the folder with a small built-in ZIP writer (stored entries, streamed in 1 MB pieces, refuses over 4 GB). Nothing is sent.
- **Tested:** unit tests for the README and for the zip (extracted with Windows' own `tar.exe` and compared byte for byte). e2e: all six files and the zip; a second delivery after ticking "Make the logo bigger" lists it under "Changed since the last version".

## V5 — Offline client review page
- **More → Make review page…** writes `review-vN\` with the video, a single `review.html` and a README, optionally zipped. The page has a strict CSP: only its own script by hash, its own styles and the video beside it; no network. The client adds notes at moments (or general notes), edits or deletes them, then copies or downloads them. The text is in exactly the form **QA → Client notes** already reads. The page's time and text functions are the same TypeScript functions the unit tests check, embedded with `toString()`.
- MOV (ProRes) is refused with a reason, because browsers cannot play it.
- **Tested:** unit tests (moment format, round trip through `parseClientNotes`, escaping, CSP hash matches the script). e2e: the page opened in a real Chromium window with no console errors, two timed notes and one general note, Copy, then pasted into QA as two timed issues.

## V6 — Compare two renders
- **More → Compare with…** opens two renders of the same project in one player: side by side or a draggable wipe, one transport (the newer render leads and the older follows within a frame), frame steps, J/K/L, a choice of which one you hear, and the project's timed QA notes as marks on the bar.
- Cover, review page and compare sit in a **More** menu so the row still fits at 1100×700.
- **Found on the way:** a Zustand selector that filtered the renders list returned a new array every time and looped (React error 185). It now selects the list and filters in `useMemo`.
- **Tested:** e2e: seeking puts both at 3.00 s; after playing they stay within a frame; the wipe drags; screenshots v-04 and v-05.

## V7 — Find any spoken moment
- Ctrl+K: three or more letters add **Said in footage**: every logged clip in every project where the phrase is spoken (case, punctuation and curly apostrophes ignored; the last word may be a prefix while you type), the current project first, with the match highlighted. Choosing one opens the project, switches the left panel to this project's assets, opens the clip's footage log with the line picked and scrolled to, and seeks the preview when the line is in the cut.
- Each clip's words are normalised once and kept in memory until its log changes.
- **Tested:** unit tests (punctuation, prefix, highlight, ranking, and 1,000 logged minutes searched in under 50 ms). e2e: "thousand quiet" found and landed on its line.

## W0 — Regression check and commit
- Full e2e regression before committing U16–U20 and V1–V7: smoke, phase 2–4, layout, editing, assembly, timeline and delivery all pass. One editing failure (quick-edit range chips) did not repeat on a solo rerun (8/8). Committed as `f30b4dc`.

## W5 — A bin for business records
- Deleting any business record now sets `deletedAt` (migration 9) instead of removing the row. Lists, `get`, saves and every figure skip binned records. A portfolio piece's or style's files move to `deleted\` in the data folder and come back on restore.
- An invoice's payments are unlinked while it is binned (so they count as plain money received, as before) and the ids are kept in `binNote`, so **Restore** links them again unless a payment was changed meanwhile.
- A toast with **Undo** replaces the "This cannot be undone" questions on business pages. **Settings → Bin** lists everything with its purge date, **Restore** and **Delete for good** (asks first). Records older than 30 days are removed for good once per start.
- **Found on the way:** `dirs.bin` already holds the helper commands on PATH, so the bin's files use `deleted\` instead.
- **Tested:** unit tests (invoice with a payment, restore relinks; no edits while binned; purge only from the bin; portfolio files move and come back; 30-day expiry; labels). e2e (`w-series`): Undo from the toast, restore from Settings relinks the payment, Delete for good asks first. Phase 3, outreach and proposals still pass.

## W4 — Storage: see it, tidy it, archive finished projects
- **Settings → Storage**: Measure gives each project's footage (`assets`), renders, footage logs (`.studio`), checkpoint history and the rest, plus the preview-frame, cover and temp caches. Links are not followed.
- **Tidy…** works out a plan first and shows every item with its size; you untick what to keep. Rules (`removableRenders`, pure and unit-tested): draft or review quality, finished, failed, cancelled or interrupted, never delivered, older than 14/30/60/90 days, and never the newest finished render of its project. A render file is only touched when it sits in that project's own `renders` folder. Orphaned review pages are `review-vN` folders under the export folder whose project is gone. Items go to the Recycle Bin (`shell.trashItem`); the main process works the plan out again and only moves keys that it still lists, so the window cannot ask for anything else.
- **Archive to a zip…** (delivered or archived projects): the project folder without `node_modules`, `.hyperframes` and `.git`, the checkpoint repository under `_made-studio/history.git/`, and `_made-studio/archive.json` with the project row and every row of every table that belongs to it through a foreign key (assets, markers, sessions and their events, renders, QA notes). The zip is read back with every checksum checked before the folder and the history go to the Recycle Bin and the project leaves the list. **Restore** (only from the archive folder) unpacks into a free folder in the projects folder, refuses unsafe names (`..`, drives, roots) and anything outside its target, rewrites stored paths from the old folder to the new one, and inserts the rows again in one transaction.
- `zip.ts` gains named entries, a reader (`readZip`, `readEntry`, `verifyZip`, `unzipTo`) for its own stored zips. Still no ZIP64: archives over 4 GB are refused with a reason.
- New setting `archiveDir` (default `Made Studio Archive` beside the projects folder), in Settings → Folders.
- **Tested:** unit tests (tidy rules; archive skips; byte sizes; zip round trip, unsafe names, a flipped byte caught by the checksum; archive → restore with files, history, markers and the render path moved; a tidy that ignores keys outside its plan and never touches footage). e2e: Measure; Tidy moves exactly the two old drafts (488 KB) and they show up in the Recycle Bin (read through `Shell.Application`), the newest stays; Archive from the Projects menu; Restore from Settings and `validate.run` passes.
- **Note:** each run of the e2e suite puts the two seeded drafts and the archived test project folder in the real Recycle Bin.

## W1 — Captions on the video, without AI
- **Captions** on the path (once the cut has logged speech and no captions yet) or **Add captions to the video…** in the project menu opens a choice of three looks with a live sample in the brand's font and colour. `captions.burn` takes a checkpoint, writes `compositions/captions.html` and mounts it as the top track of `index.html` (`data-track-kind="captions"`, `z-index: 50`), then takes a second checkpoint, so Ctrl+Z removes it. Running it again replaces its own host and style.
- The scene (pure, `src/shared/caption-track.ts`): one `.clip` per cue from the same grouping as the V2 files (`captionGroups`, now with words), each word a span lit with `tl.set` from its start until the next word starts, so nothing flickers in a pause. Placement uses the exact clear bands `hyperframes check --safe-zone` uses (TikTok lower band, Reels, Shorts; title-safe 10% otherwise), anchored to the band's lower edge so a second line grows upwards inside it. Brand: the first font in the kit's `Fonts:` line (quotes and CSS characters stripped) and its most colourful `Colours:` entry (greys, black and white are skipped); text on the Bold pop box turns dark or white by contrast.
- **Found on the way:** the timeline turned a scene host's `children` (only `{kind, index}` summaries) into clips with no times, and showed a scene's cues among the graphics as well. `parseTimeline` now skips non-rows and puts the cues of a captions scene in the Captions lane, nested.
- **Tested:** unit tests (word timing, escaping, safe-zone positions per platform, brand choice and fallback, contrast, host insertion and replacement, the timeline lanes). e2e: talk logged and assembled → Captions → Bold pop → host and scene written; `validate.run` with the project's safe zone has no errors and no safe-area finding on the captions; a draft render with captions has no failed QA item; Ctrl+Z takes them off and the path offers Captions again. Frames at 3.3 s of all three looks were captured with `hyperframes snapshot` and checked by eye.

## W6 — Results and case studies
- New record kind `results` (platform, link, views, average watch, % watched, clicks, sales, measured date, note), typed in; nothing is fetched. A result belongs to a project or to a portfolio piece made elsewhere. Deleting one goes to the bin like any record.
- Render jobs now keep `deliveredAt`. Home's **Needs you** lists each project's latest delivery from 7 to 45 days old with no result yet, as a "Results" nudge (never red, so the desktop reminder fires once on day 7, not daily). Clicking it opens the results form; saving clears it.
- Portfolio cards show the best result (most views, then clicks and sales, then retention); the piece has **Results** and **Case study** sections. The case study page (`src/shared/case-study.ts`, pure) uses the invoice and proposal house style: client, title, facts, cover (embedded as a data URL, PNG or JPEG only), the brief, what was made (or the description), the result as big numbers with platform and date, the quote, and the link (http/https only). Its CSP allows images from `data:` only.
- **Draft with ChatGPT** (`ai.caseStudy`, through the same asker as proposals, so ChatGPT per the routing rule) fills only the brief and what was made; the prompt forbids invented numbers, results, client names and quotes, and the reader ignores anything else in the answer.
- Client work without granted permission cannot be saved as a case study or printed in a proposal. Proposals hold up to three `caseStudies`; their PDFs append one page each.
- **Tested:** unit tests (result schema, best choice, wording, the 7-to-45-day window per latest delivery, page escaping, a refused SVG cover and `javascript:` link, the prompt rule and answer reader, permission refusal, the reminder appearing and clearing). e2e: Home's Results nudge → record 12,400 views → it clears; the card shows the best result; a one-page case study PDF; a proposal PDF is one page longer with the case study attached. Both PDFs were read back and checked by eye.

## W7 — Capacity before you say yes
- `src/shared/capacity.ts` (pure): `typicalHours` (median of the last ten finished jobs of a type; logged minutes, or agent time when none were logged; the `defaultJobHours` setting below three samples), `spread` (evenly over working days to the deadline; overdue work on today, weekend days move to Monday), `weekLoads` (six Monday-start weeks; this week only counts the days left), `bookedHours` (typical less logged), `freeByDay`, `landing` (fits if free hours before the deadline cover the job; otherwise the weeks it pushes over and the earliest working day with enough free hours, within twelve weeks).
- Settings `weeklyHours` (30) and `defaultJobHours` (8), in Settings → Business. Channels `capacity.weeks` and `capacity.landing`; finished = approved, delivered or archived; booked = any other project with a deadline.
- **Your weeks** on Home and Finances; a landing note in the **They said yes** dialog (deadline = today + the option's turnaround in working days) and in a won listing (its deadline, or five working days; **Use …** sets the suggested deadline). Warnings never block.
- Fixed in passing: a proposal with fewer options than its recommended index opened **They said yes** with nothing chosen; the choice is now clamped.
- **Tested:** unit tests (median and sample window, default below three, agent-time fallback, spreading incl. overdue and weekends, week totals with a part week, booked less logged, fits/does not fit, earliest fitting date, nothing fits). e2e: Home's six weeks at 5h a week; a 20h job in two working days warns with a suggested date and still accepts; a won listing warns, and **Use …** makes it fit. Screenshots checked by eye.

## W2 — Platform versions
- `src/shared/versions.ts` (pure): the four shapes with their platform and slug, `versionSize` (keeps the short side, even pixels), `aspectOf`, `versionName` (`<name> – 1x1`), `resizeComposition` (viewport, html/body size, and every `data-width`/`data-height` on the old frame), `versionInstruction` (the fixed reflow brief, with the safe zone as percentages from the same bands the captions and `hyperframes check` use).
- Projects gain `versionOf`. `Projects.makeVersion` copies the original (a version of a version links to the original), resizes `index.html` and `compositions/**`, sets the platform, checkpoints it, and refuses a shape the original already has or a version that already exists. `duplicate` shares the copy code and never links.
- Workspace: **Versions** menu (original and versions, make one at each shape) and dialog. The brief is handed to the new project's editor panel, which sends it to the default editor through the normal path (consent, check after the edit, review round); with no signed-in editor it waits in the composer.
- Render: **Also render the versions** queues each at its own composition size. Delivery: `versions: true` copies each version's newest render with no failed check into `<size>/` inside the same `vN` folder, lists them in `delivery.json` and the README, and marks those renders delivered.
- Fixed before commit: two new store selectors returned a fresh array on every read and looped (React #185); they now filter outside the selector.
- **Tested:** unit tests (sizes for each shape, shape detection, naming, resizing only the old frame, the brief's safe zone and rules, `makeVersion` link and refusals, version-of-a-version, duplicates unlinked). e2e with the fake Codex editor: Versions → Square 1:1 makes `– 1x1` at 1080×1080, the brief reaches the editor and the check runs; rendering the original renders both; the delivery dialog offers the version; the delivery has `1x1/…-1x1.mp4`, `versions` in delivery.json and README. The reflow quality itself needs a live Claude run.

## W3 — Hook variants for testing
- `src/shared/hooks.ts` (pure): `hookRange` (the first scene when it starts at 0 and ends by 6s, else the first 3s), `hookInstruction` (the scoped brief: only the opening changes, everything after it stays byte-for-byte, duration and hand-off kept, lands before 1.0s, brand and safe zone), names `hook-a…c`, `cleanIdeas`.
- Checkpoints: named variants as `refs/variants/<name>` (`setVariant`, `variants`, `clearVariants`) and `swapTo`, which puts a commit's files in place without recording anything.
- `AgentRunner.runToEnd` starts an edit and waits for it, its check and any review round.
- `src/main/hooks.ts` `HookVariants`: saves "Before hook variants", then for each idea restores that state, runs the editor with the scoped brief and the hook range attached, saves `Hook B: <idea>` and names it. A failed run is recorded and skipped. The project is restored to the original at the end, whatever happened. Ideas and outcomes are kept in the data folder (`hooks/<projectId>.json`), not in the project, so switching never deletes them. `use` is a normal restore (Undo goes back).
- Renders: `settings.variant` renders a variant. The queue holds the project, saves the present state, swaps the variant's files in, renders and checks, then swaps back. Output names carry `-hook-b`; the queue labels the row "· Hook B".
- `ai.hooks` asks ChatGPT (routing rule) for three ideas from the brief, the first storyboard scene and FOOTAGE.md; words only, no invented facts.
- UI: **Try other hooks…** dialog (three ideas, Suggest with ChatGPT, progress, variants with Use this one, Draft, and Render all as drafts). Delivery: **Include the N hook variants** copies each variant's newest good render beside the main video, listed in delivery.json and the README.
- **Tested:** unit tests (hook range, scoped brief, ideas prompt and reader, and the orchestration against a real git history with a stand-in editor: every run starts from the original, a failed run is skipped, names and ideas kept, original restored, switching restores the right files, a render swap puts the present state back, missing variant refused, no lock left held). e2e with the fake Codex editor: three variants made from the same start with scoped prompts, original back in place; switching gives four distinct states; three draft renders with the project's files unchanged afterwards; the delivery dialog offers the hooks; the delivery has `-hook-a/b/c.mp4`, `hooks` in delivery.json and the README. The quality of the rewritten openings needs a live Claude run.
