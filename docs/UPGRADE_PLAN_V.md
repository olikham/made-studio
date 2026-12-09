# Made Studio — Upgrade plan V (8 December 2026)

The U-series (U1–U21) made edits better before you see them, joined proposals to invoices, and made the
editor calmer. This set is about **the last mile to the client**: what leaves the app, how the client
reviews it, and how fast you find the moment you need.

Owner's rules every item keeps: Claude does the video editing; ChatGPT (Codex) does other AI work; no
Adobe; no new paid services; no cloud uploads of footage; nothing sends, publishes or buys on its own.
None of the items below calls an AI at all: they are deterministic and fully testable offline.

---

## V0. Land the unfinished U16–U20 (do first)
The last session left U16–U20 written but uncommitted: atomic writes (`writeFileAtomic`), an hourly
backup, Zod checks on every IPC call (`src/main/ipc-input.ts`), relative portfolio paths, crash-loop
guard, ending warm-check daemons on quit, and lazy-loaded graph/player/editors page.
- **State now:** typecheck passes, 224/224 unit tests pass.
- **Still to do:** `npm run build` (main chunk under 1.2 MB, no mixed-import warning), e2e `smoke`,
  `phase3`, `phase4`; fix anything they find; finish the UPGRADE_LOG entries; commit as one commit per
  item (U16, U17, U18, U19, U20).
- **Size:** S.

## V1. Loudness finish on every delivery render
- **Why:** render QA already *measures* loudness against the platform target and fails a render that
  misses it, but nothing *fixes* it; a mix that lands at -19 LUFS means another Claude round.
- **Change:**
  1. New render setting `loudness: 'off' | 'platform'` (default `platform` for `delivery` quality).
  2. After the HyperFrames render, when the video has audio: two-pass FFmpeg `loudnorm`
     (pass 1 measures, pass 2 applies linear gain to the platform target, e.g. -14 LUFS / -1 dBTP for
     social, -14 for YouTube), video stream copied untouched, written atomically over the output.
  3. QA then measures the finished file, so the check reflects what is delivered. A note in QA says
     how much gain was applied.
  4. Target table in `src/shared/platform-checks.ts` (one place for measure and fix).
- **Files:** `src/shared/types.ts`, `src/shared/platform-checks.ts`, `src/main/render.ts`, render
  dialog in `src/renderer/src/pages/renders.tsx` / workspace render button.
- **Verify:** unit tests for the loudnorm argument builder and parsing of pass-1 JSON; e2e: render a
  quiet fixture (a -28 LUFS tone) and QA reports within ±1 LU of target.
- **Size:** S–M.

## V2. Captions files (SRT and VTT) from the timeline
- **Why:** platforms and clients ask for a captions file; burnt-in captions alone don't satisfy
  accessibility or YouTube uploads. The words and times already exist in the footage log.
- **Change:**
  1. Pure function `captionsFromTimeline(timeline, logs)` in new `src/shared/captions.ts`: for each
     video/audio clip on the timeline whose source is a logged clip, take the transcript words inside
     the clip's source range (`data-media-start` offset, else 0) and place them on the timeline.
     Overlaps resolve to the top track. Filler words the log marks are dropped.
  2. Group by the house rule: 2–5 words per cue, break on pauses ≥ 0.3 s and sentence ends, max 42
     characters a line, min 0.7 s on screen.
  3. Serialise to SRT and WebVTT.
  4. "Export captions" in the workspace (Check/Render area) and captions written into the delivery
     folder automatically (V4).
  5. Stated limit: words come from the source footage; voiceover generated inside the composition is
     not included.
- **Files:** `src/shared/captions.ts` (new), `src/main/hyperframes.ts` (read media offset into
  `TimelineClip.mediaStart`), `src/main/ipc.ts`, `src/shared/types.ts`, workspace UI.
- **Verify:** unit tests (offsets, trims, two clips, fillers, grouping limits, SRT/VTT format);
  e2e on the `make-talk` fixture: file exists and first cue matches the first spoken words.
- **Size:** M.

## V3. Cover picker (thumbnails)
- **Why:** every delivery and portfolio piece needs a cover; today it is a manual screenshot.
- **Change:**
  1. After a render completes, extract candidate frames with FFmpeg: one at each scene start from the
     storyboard plus every 2 s, skipping near-black and near-duplicate frames (a cheap luma/histogram
     check), capped at 24.
  2. A "Choose cover" sheet on the render shows them as a contact sheet; pick one, or scrub to any
     time and take that frame.
  3. Saves `cover.png` (render size) and `cover-1280.jpg` beside the render; the chosen cover becomes
     the portfolio thumbnail when the piece is made from the project.
- **Files:** `src/main/render.ts` (or new `src/main/covers.ts`), `src/shared/types.ts`, `ipc.ts`,
  `src/renderer/src/pages/renders.tsx`, `src/main/business.ts` (portfolio uses the cover).
- **Verify:** unit test for the duplicate/black filter on synthetic frames; e2e: render, open the
  picker, choose the 3rd frame, cover files exist, Portfolio shows it.
- **Size:** M.

## V4. Delivery pack
- **Why:** delivery today copies the video and writes `delivery.json`. A client wants one tidy folder.
- **Change:** "Deliver" writes:
  - `<Client> – <Project> – v<N>.mp4` (as now),
  - `captions.srt` and `captions.vtt` (V2, when the project has logged speech),
  - `cover.png` / `cover-1280.jpg` (V3, when chosen),
  - `README.txt`: plain-English delivery note — duration, size, format, loudness, platform, version,
    what changed since the last delivered version (from the revision round's QA notes),
  - `delivery.json` as now, plus a checkbox "Also make a .zip" (built-in, no new dependency: Node's
    zlib + a minimal zip writer, or PowerShell `Compress-Archive` with argument arrays).
  Nothing is sent: the folder opens in Explorer, ready for you to attach.
- **Files:** `src/main/render.ts`, `src/renderer/src/pages/renders.tsx`.
- **Verify:** e2e: deliver → all files present, README figures match the job's QA; zip opens.
- **Size:** S.

## V5. Offline client review page
- **Why:** revision notes arrive as vague messages ("the bit near the end"). U9 already turns pasted
  timed notes into QA issues; this gives the client a way to write timed notes in the first place.
- **Change:**
  1. "Make review page" on a completed draft render creates `review/` with the video and a single
     self-contained `review.html` (no network, no scripts from elsewhere, strict CSP meta tag).
  2. The client plays the video, presses **N** or "Note at this moment", types the note; notes list
     with times, click to jump, edit or delete; notes are kept in the page's localStorage.
  3. "Copy notes" copies text in exactly the format `qa.clientNotes` parses
     (`00:03.2 Make the logo bigger`), and "Download notes" saves `notes.txt`.
  4. You send the folder (or zip) yourself, paste the notes back into QA → timed issues → the U9
     revision round.
  5. Branded with the Made by Ollie name and the project title only.
- **Files:** new `src/main/review-page.ts` (HTML template string, escaped values), `ipc.ts`,
  `types.ts`, `renders.tsx`; test that its output round-trips through `src/shared/client-notes.ts`.
- **Verify:** unit test: generated notes text → `parseClientNotes` gives the same times/texts; e2e
  (Playwright on the generated file): add two notes, copy, paste into QA, two issues appear.
- **Size:** M.

## V6. Compare two versions side by side
- **Why:** checking a revision means opening two files and scrubbing both.
- **Change:** in Renders, select two completed renders of the same project → Compare view: both
  videos synced to one transport (play, scrub, frame step, J/K/L), with **Side by side** and **Wipe**
  (drag a divider) modes, and the QA issues of the newer round shown as markers on the scrub bar.
  Renderer only; no new main-process work beyond listing.
- **Files:** new `src/renderer/src/pages/compare.tsx`, `renders.tsx`, shortcut entries in
  `src/shared/shortcuts.ts`, `docs/SHORTCUTS.md`.
- **Verify:** e2e: two renders, compare opens, seeking A moves B (within one frame), wipe divider
  drags; layout holds at 1100×700.
- **Size:** M.

## V7. Find any spoken moment
- **Why:** with many clips and projects, "where did they say 'pricing'?" means opening logs one by
  one. The transcripts are already on disk.
- **Change:**
  1. Main-process search over every project's footage logs (word-level, case- and
     punctuation-insensitive, phrase match), cached in memory and refreshed when a log changes.
  2. Command menu (Ctrl+K): typing 3+ characters adds a "Said in footage" group — clip, project,
     time and the line with the match highlighted.
  3. Choosing one opens the project, the Footage tab at that clip, and selects the line (ready for a
     paper edit); in the current project it also seeks the preview when the clip is on the timeline.
- **Files:** new `src/main/transcript-search.ts`, `src/shared/footage.ts` (normalise helper),
  `ipc.ts`, `types.ts`, `src/renderer/src/shell.tsx` (command menu), `workspace/footage.tsx`.
- **Verify:** unit tests (phrase across word boundaries, punctuation, ranking); e2e on two fixture
  projects: search finds the phrase in the right one and lands on its line; 1,000 logged minutes
  searched in < 50 ms.
- **Size:** M.

---

## Order of work
1. **V0** — land and commit what is already written.
2. **V1 → V2 → V3 → V4** — the delivery chain (each feeds the pack).
3. **V5 → V6** — client review and revision checking.
4. **V7** — finding moments.

Each item: implement → unit tests → typecheck → its e2e → UPGRADE_LOG entry → one commit.
At the end: full unit suite, typecheck, build, and the e2e suites touched (smoke, phase3, phase4,
layout, plus the new ones).

## Not in this set (on purpose)
- Automatic reframing to other aspect ratios: a HyperFrames composition is laid out for one size, so
  this needs an editor run per format, not a mechanical step. Better as a later Claude quick edit.
- Hosting the review page: would need a paid or third-party service and would publish client work.
