# Status — 16 December 2026

## Business on or off: built
- **Settings › Studio › Business tools** hides or shows everything about clients, leads, proposals, invoices and money,
  at once and without deleting anything. Off for a new install, on for existing data. The rules are in `src/shared/mode.ts`.
- A new install asks once for a name or studio, which can be skipped. It replaces "Made by Ollie" on delivery notes,
  review pages and template sign-offs; existing data keeps "Made by Ollie" and is not asked.
- **Tested** in `tests/mode.test.ts` and `tests/e2e/business-mode.mjs`, which searches every main screen for business words
  with it off, switches it on, off and on, and checks the saved records are unchanged.
- **Left as it is:** the instructions sent to editors behind the scenes still speak of "client video" as a standard of
  quality.
- **Before selling the app:** prices are in pounds only, and each buyer needs their own Claude or ChatGPT plan, whose
  terms for use inside a paid app have not been checked. The app's publisher name and id are still the owner's.

## Parts library (stage 1 of the storyboard overhaul): built, not yet trained on real examples
- **Library › Parts**: add references, review the pieces found, keep some, and the editor you choose rebuilds each
  one, learns the part and makes two samples to approve or send back. A part is only learnt when you press **Learn** on it,
  and again when you add references and press **Learn again**. Runs as one queue that survives restarts and limits.
- **Tested** from end to end with a stand-in ChatGPT and Claude and real rendering (`tests/e2e/parts.mjs`).
- **One real run**, 15 December: Claude (Opus, medium effort) rebuilt a 3.4s prompt animation in 19 minutes, with one
  build and three corrections. Similarity 0.94. Timing, camera and wording matched. It was marked weaker because it
  redrew the photo behind as a gradient. The weekly limit moved by 4 points and the five-hour limit by 36, both shared
  with other Claude work at the time, so the rebuild itself used less. The instructions and the pass mark were
  changed afterwards, and have **not** been run with real Claude since.
- **Not yet done**: training a part on about five real references and approving its samples. Splitting works
  with real Claude inside the app; learning and samples have not finished a real run there yet.
- **Any plan**: splitting and learning each run on the Claude or ChatGPT editor you pick. A part keeps its editor through
  restarts and limits, and only moves when you choose another one.
- **Next stages**: the storyboard built from parts, scenes you describe, and fitting everything together.

## Choosing the editor of every AI action: built, not yet tried on real ChatGPT training
- Every action that uses a plan has its own picker, remembers its choice (`settings.editorFor`) and never switches plan
  by itself. One runner does them all (`src/main/agents/editor-run.ts`).
- **Tested** with stand-ins for both programs: ChatGPT splits a reference, Claude reaches its limit while learning, and
  the part moves to ChatGPT only after the user says so. Routing, limits and older saved data are in `tests/editor-run.test.ts`,
  `tests/parts-*.test.ts` and `tests/phase3.test.ts`.
- **One real ChatGPT split**, 16 December (GPT-6.1 Sol, high effort): a 10-second edit gave five animations in 64 seconds,
  with fitting names. The weekly limit moved by about one point. Around a flash at 1.25s, which the app's own cut list
  missed, one piece ran 7 frames long and the next began 5 frames late; the other boundaries were right.
- **Not tried with the real services:** ChatGPT rebuilding, learning or training a style; web research with
  Codex's file tools off; the exact words of a real limit message; and how good ChatGPT's rebuilds are when it cannot
  take its own snapshots.

## Phase 1: working
Desktop app, design system (dark and light, five accents), SQLite with migrations and daily backup,
projects (list, grid, board; create, import, rename, duplicate, archive, delete to Recycle Bin),
asset import with duplicate and missing-file detection, HyperFrames creation, preview and embedded
Studio, inspection timeline with waveforms, markers and ranges, `hyperframes check`, Claude and Codex
agents with live activity, permission requests, stop, retry and continue, timestamp, range and
annotated-frame feedback, checkpoints with undo and restore, manual handoff, settings, health checks,
command menu, Windows launcher. Render queue, role presets and prompt presets.

## Phase 2: working
- **Editors.** An editor is one Claude or ChatGPT account. Add as many as you like in Settings ›
  Editors or from the editor picker. Each separate account signs in through a private window (Claude)
  or the browser you choose (ChatGPT) and keeps its sign-in in its own folder under
  `data/editors/<id>`, so several accounts work at the same time. Made Studio never sees passwords or
  tokens. "This computer's existing sign-in" reuses `claude auth login` / `codex login`. Each editor
  has its own name, model, effort and default role. You choose the editor when creating a video and
  at the top of the agent panel; each conversation shows which editor did the work.
- **Storyboard** tab: scene columns saved as `studio/STORYBOARD.md`, "Build scene" per scene, draft or
  revise with an editor.
- **QA** tab: automatic checks, timestamped issues in `studio/QA.md`, a manual checklist and internal
  sign-off (checkpoint, status moves to client review).
- **Library** page: templates (save a project, start a new video from it), reusable components, and
  the HyperFrames registry.
- **Assets**: tags, collections, "used by" tracking, bulk copy to a project, an asset library folder
  setting, and "Find new files in assets folder".

## Phase 3: working
- **Clients**: contact details, website and socials, one-off or recurring, retainer, pricing, notes,
  testimonials, and a brand kit (guidelines, style, colours, fonts) with several brands per client.
  New video can start from a client and brand and fills the brand kit in. Each client shows its
  projects, invoices, payments and what is outstanding.
- **Opportunities**: listings are pasted in by hand (no Discord connection, tokens or scraping), with
  every field from the spec and the nine statuses. An editor can read a pasted message and fill the
  empty fields; those values are marked **AI** until you edit them. The application assistant drafts a
  reply using portfolio pieces you may show; you copy it and send it yourself.
- **Analysis**: styles, niches, skills and references (confirmed and AI counts kept apart), average
  and median budgets in GBP using your recorded exchange rates, budgets by niche, recurring clients,
  portfolio coverage and gaps, and matching templates.
- **Outreach**: a prospect CRM with research and message drafts, on the editor you choose. Nothing is sent: "I sent it" records that you did. CSV import adds new prospects only and
  never overwrites existing ones; CSV export is spreadsheet-safe. Google Sheets is not connected; use
  CSV for now.
- **Portfolio**: client and spec pieces, categories, client permission and publication state. Client
  work cannot be marked published or offered in replies without permission. Pieces can be made from a
  project's latest render. Your website is never touched.
- **Finances**: invoices (draft, sent, void; paid comes only from recorded payments), payments in any
  currency with a recorded rate, one-off and recurring expenses, manual time logs with agent and render
  time shown separately. Received, outstanding, overdue, booked, expenses and profit before tax are
  kept apart; unpaid invoices never count as cash. December 2026 goal of 2,000 GBP profit, monthly
  goals, monthly chart, revenue by client, profit by project type.
- **Home** uses only recorded figures: today's tasks (deadlines, unpaid invoices, follow-ups), new
  opportunities, money this month, goals, and quick actions for client, opportunity and payment.

## Phase 4: working
- **Parameters.** Made Studio reads the values a composition exposes: CSS variables for colours,
  fonts, sizes and timings, `font-family` declarations, text in elements with an `id` or
  `data-param`, image/video/audio sources, and clip start and length. The editor's **Parameters** tab
  changes them in place, with a checkpoint before and after and a check that values cannot break out
  of their place in the file. Nothing is written if any value is invalid.
- **Templates** now store their parameters, a category, a version, the last time they were used and
  any media they need but do not include. In Template details you rename parameters and choose which
  ones New video asks for (timing starts switched off). New video shows them on the Brief step and
  writes the values into the files. The Library filters by category.
- **Frame annotations**: numbered notes with a text field each, box, arrow and pen, four mark
  colours, undo, redo and clear, and tool keys (N, B, A, P). Notes are added to the instruction with
  where they are on the frame and the frame's time; the marked frame is attached.
- **Automation** settings: check after each edit, queue a draft render after an edit that passes the
  check (off by default), write `studio/BRIEF.md` when a video is created, and reminders. The page
  lists what always happens and what is always left to you.
- **Notifications**: renders, an editor finishing while the app is in the background, and daily
  desktop reminders for deadlines, unpaid invoices and follow-ups (each once a day).
- **Backups**: how many to keep, "Back up now", the latest backup and the folder.
- **Keyboard shortcuts** are editable in Settings, with clash and reserved-key checks. Tooltips show
  the current keys.
- **Google Sheets** (read only): paste a published or link-shared Sheets link in Outreach; new rows
  are added as prospects, existing ones are never changed, and the sheet is never written to. No
  Google sign-in is involved.
- **Render estimate**: time left on the render queue and in the editor header, from progress so far.
- **Performance**: Render queue, Library, Opportunities, Outreach, Portfolio, Finances and Settings
  load when first opened.

## Editors page: working
- **Editors** in the navigation: one square per editor with its 5-hour and weekly plan limits (percent
  used, a bar that turns amber at 80% and red at the limit, and when each resets), plus a square to
  add an editor. The card menu checks limits, opens the editor's settings, signs in or out and removes it.
- ChatGPT limits come from Codex's official app-server (`account/rateLimits/read`), use no allowance,
  and refresh when the page opens and every five minutes while it is open, and after each Codex edit.
- Claude limits come from the `rate_limit_event` Claude Code prints during every edit, so they update
  as you work. Limits from earlier edits are read back from history. **Check** on a Claude card sends
  one tiny Haiku prompt (a sliver of the 5-hour allowance) to read them now. No tokens are read.
- Tests: `tests/usage.test.ts` (8), `node tests/e2e/editors.mjs` 5/5 (`--live` adds the Claude
  check: 6/6). No console errors.

## Improvements: working
- **Timeline editing.** Clips with plain `data-start`/`data-duration` can be dragged to move, trimmed
  from the right edge and nudged with Alt+←/→ (Shift: ten frames). Snapping to the playhead, markers,
  the selection and other clips (Alt turns it off); whole frames always. A checkpoint before and after
  every change, and Undo in the confirmation. Clips timed in code say so in their tooltip.
- **Limits where you choose.** The editor picker, the "Who edits" list and the agent panel show each
  editor's plan limits. At 90% the panel suggests the signed-in editor with the most room. ChatGPT
  editors now show their plan and email; their limits are read once shortly after start-up.
- **Invoice PDFs.** Save any invoice as an A4 PDF (business address, payment details and footer from
  Settings › Business). Printed in a hidden, script-free window in its own session.
- **Settings** has a section list with a filter on wide windows.
- Toasts sit bottom centre, clear of the agent composer; the composer's note is one line.
- Tests: `tests/improvements.test.ts` (11); `node tests/e2e/improvements.mjs` (run after smoke.mjs).

## Edit quality: working
- **Review frames after an edit.** After an editor changes the video, Made Studio runs
  `hyperframes snapshot --review` itself and shows the contact sheets (scenes, every cut, phone width)
  under the report; click one to see it large. If Claude did not run its own review, or the editor is
  ChatGPT (whose sandbox cannot take snapshots), the frames go back to the same conversation once to fix
  what fails, then are taken again. **Send back to fix** sends another round on demand. Setting:
  Automation › "Send a fix round when an editor skips its review" (on by default).
- **Beat map.** The longest audio clip of 5s or more is the music. Its beats, downbeats and tempo are
  measured locally (`hyperframes audio`, never the cloud), honour the clip's trim, are cached in
  `.studio/beats.json` until the file or clip changes, show as a lane along the ruler, are snap
  targets for moving and trimming clips, and are listed in PROJECT_CONTEXT.md ("Music beats").
- **Platform checks.** The composition check uses the project's platform for safe areas (TikTok,
  Reels, Shorts, otherwise title-safe) and samples at transitions (capped at 24). Render verification
  adds loudness (target −14 LUFS, warns outside −16…−12), true peak (warns above −1 dBTP) and
  single-frame flashes; all three are warnings only. The QA tab lists every result of the latest render.
- Tests: `tests/quality.test.ts` (18, including the real CLI on a trimmed music clip);
  `node tests/e2e/quality.mjs` 4/4 (review sheets, beat lane, a real render's loudness and flash rows
  in QA, the setting); `--live` adds one real ChatGPT edit: 5/5 on 6 December 2026 (frames taken,
  fix round sent with the three sheets attached, frames taken again, check run).
- Known: the in-app render of the same test project measured −15.1 and −11.5 LUFS on two runs, so the
  loudness warning can come and go near the edge of the range.

## Editing page: working
- **Footage log.** Imported video and audio is logged on this machine: a word-timed transcript
  (`hyperframes transcribe`, Parakeet then Whisper, never HeyGen), shots (`measure cuts`) and an
  overview sheet (`measure frames`). Cached in `.studio/footage` until a file changes, written to
  `studio/FOOTAGE.md`, summarised in PROJECT_CONTEXT.md with the speech placed on the timeline in film
  time. Runs after import and rescan, when a project opens with unlogged footage, and an editor run
  waits up to three minutes for it. Asset rows show a log icon; the log dialog shows the sheet,
  transcript and shots, and picked lines become a paper edit.
- **Stronger editors.** New instructions (older projects holding the previous text unchanged are
  upgraded) add editing craft: pacing and dead air, where to cut, best takes, covering jump cuts,
  captions, the audio mix (−14 LUFS, ducking, fades), colour matching, framing and transitions, and
  a plan before big builds. Editors may now run `transcribe`, `measure`, `inspect`, `media-treatment`,
  `normalize-audio`, `grade-compare` and `compare`; cloud options (`--engine heygen`, `--describe`)
  are denied and never offered for approval.
- **Pointing at a moment.** A request with a time or range gets frames captured at that moment
  (start, middle and end of a range) and the words spoken then; Codex gets the frames as images.
- **Path and quick edits.** The editor panel shows six steps from analysis to fixing review notes
  with the next one a click away; quick edits above the composer (whole video, or the selected
  moment) and on a clip's right-click menu fill the composer with a full brief. Nothing sends itself.
- **Undo and redo** with `Ctrl+Z` / `Ctrl+Shift+Z` walk the checkpoints (about 1.5s each).
- Tests: `tests/editing.test.ts` (12, including a real clip logged through the CLI);
  `node tests/e2e/editing.mjs` 7/7 (path, quick edits, clip menu, undo/redo, a real clip logged with
  its transcript and a paper edit, light theme, no console errors). `node tests/e2e/improvements.mjs`
  4/5: the settings index check fails the same way on the code before this change.

## Outreach and business: working
- **Proposals** are a new record kind (`src/shared/proposals.ts`) with a page under Outreach.
  - Options come from the rate card (`settings.rateCard`, default Starter £150, Launch £450,
    Campaign £1200, 50% deposit, valid 14 days).
  - They print to an A4 PDF in a hidden, script-free window, the same way invoices do, and copy as
    plain text.
  - `ai.proposal` asks ChatGPT for the words only. Prices, names and the number of options are kept
    by `readProposal`.
  - Accepting (`Business.acceptProposal`) reuses or makes the client through the lead, writes one
    draft deposit invoice (MBO series, now in `src/shared/invoice.ts`), and marks the lead and the job
    listing won. Running it again changes nothing.
- **Growth maths** (`src/shared/growth.ts`):
  - The goal plan turns the profit gap into projects, conversations and messages a week. It uses your
    own reply and win rates after 20 sent and 5 replies.
  - The message check, What is working, and past-client check-ins (21+ days quiet → next video;
    finished with no testimonial → ask for one) with a short note to copy.
- **Today:** the goal strip, proposals to chase, Draft all (the editor you choose, or the template when none is
  signed in) and past clients. The lead detail shows the message check and Write/Open proposal.
- All AI here runs through `Asker` on the editor chosen for it. Nothing is sent or contacted automatically.
- Tests: `tests/growth.test.ts` (13, including the accept flow on a real database);
  `node tests/e2e/proposals.mjs` 9/9:
  - the goal plan, the message check, a proposal from a reply, the PDF written, sending logged on the
    lead, a yes making the client and a £600 draft deposit invoice, the rate card saved, and Draft
    all from the template with ChatGPT switched off.
  - `outreach.mjs` 9/9 and `phase3.mjs` 9/9 still pass.

## Upgrades U, V and W (December 2026): working
Full detail per item is in `docs/UPGRADE_LOG.md`; plans are in `docs/UPGRADE_PLAN*.md`.
- **U (editing and business):** check errors sent back to the editor, footage log rules, house quality
  bar, rough assembly from the footage log (no AI), starter templates, accepted proposal becomes a
  briefed project, delivery offers the balance invoice, client notes and revision rounds, calmer
  layout at 1100x700, a timeline lane per track, safety and start-up (U16-U20).
- **V (delivery):** loudness finish, caption files, cover picker, delivery pack, offline client review
  page, compare two renders, find any spoken moment.
- **W:** burnt-in word-timed captions in three looks (W1), platform versions made by an editor and
  delivered together (W2), hook variants for A/B tests kept in history (W3), storage tidy and archive
  (W4), a 30-day bin for business records (W5), results and case-study pages (W6), capacity check
  before saying yes (W7).
- Tests: type check passes; unit tests 277/277 (14 files) on 11 December 2026.
- **Not yet proven with a live editor:** the W2 reflow quality and the W3 hook rewrites were tested
  with a stand-in editor only. Try them on one real project and judge the output.
- The timeline gaps listed below (no manual split, add or delete) still apply.

## Not built
- Writing to Google Sheets, email sending, or any automatic outreach (intentionally manual).
- Tax calculations (profit is before tax).

Gaps inside built areas:
- Template media parameters are chosen in the editor's Parameters tab, not in New video (the
  footage is not imported yet at that point).
- Changing a clip's start or length does not move the animations inside it; an editor can do that.
- Timeline: move and trim only (no splitting, adding or deleting clips by hand; right-click a clip to
  ask an editor). No preview quality control.
- Not yet tried with a real editor run: the new instructions and request frames were checked by tests
  and prompts, not by a live Claude or ChatGPT edit. The same goes for `ai.proposal` and Draft all
  with ChatGPT: the prompt and the reading of its answer are tested, but no live ChatGPT call was made.
- HyperFrames is a pinned dependency, so there is no setting for its path.
- No `.exe` installer. No official API integrations.

## Known issues
- Signing a *separate* account all the way in has not been tested end to end (it needs your own
  login). The sign-in pages open correctly. If Google sign-in refuses the private window, use "Use my
  browser instead" (Claude) or "Choose another browser" (ChatGPT).
- Codex's Windows sandbox cannot start the render browser or FFprobe, so Codex only lints. Made
  Studio runs the full check after it finishes. Unknown whether a separate ChatGPT editor needs the
  sandbox set up again.
- Claude is blocked from shell scripts and compound commands; an occasional blocked call is expected.
- Preview relies on a header adjustment described in `docs/ARCHITECTURE.md`; re-test after upgrading
  HyperFrames.
- Hand edits in HyperFrames Studio need "Reload preview" and "Save checkpoint".

## Blockers
None.

## Tests
- Type check: pass. Unit tests: 277/277 (11 December 2026; 96/96 at the end of Phase 4).
- `node tests/e2e/phase4.mjs` against the built app: 10/10. Parameters edited in place with
  checkpoints, a bad value blocked, template parameters renamed and switched off, New video writing
  template values and `studio/BRIEF.md`, numbered frame notes in the instruction, automation and
  notification settings, Back up now, a changed shortcut working in the editor and refusing a clash,
  the Google Sheets dialog, on-demand pages and the light theme. No console errors.
- `node tests/e2e/phase3.mjs`: 9/9 after the Phase 4 changes. `node tests/e2e/smoke.mjs`: passes.
- `node tests/e2e/phase3.mjs --live` against the built app: 10/10, including a real Haiku read of a
  pasted listing and a drafted reply. Clients, brand kit into a new video, CSV import without
  duplicates, portfolio permission, finance figures and Home all checked. No console errors.
- `node tests/e2e/phase2.mjs --live` against the built app: 12/12 in one run, including a real Haiku
  edit as a chosen editor, both sign-in windows (opened and cancelled), storyboard, QA sign-off,
  templates, components, registry and assets. No console errors.
- Phase 1 and 2 end-to-end results are unchanged from the previous report.

## Next
1. Enter real clients, invoices and payments so December's profit reflects reality.
2. Save one finished client video as a template and start the next one from it with new values.
3. Sign in a second Claude or ChatGPT account and make one real client video with it.
