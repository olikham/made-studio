# Made Studio — Upgrade plan W (9 December 2026)

U made edits better before you see them; V finished the last mile to the client (loudness, captions,
covers, delivery pack, review page, compare, spoken search). W is about **getting more out of each
video and each week**: more output from one edit, proof that the work performs, a workspace that stays
tidy, and never saying yes to more than fits.

Owner's rules every item keeps: Claude does the video editing; ChatGPT (Codex) does other AI work
(drafts, research); no Adobe; no new paid services; no cloud uploads of footage; nothing sends,
publishes, buys or deletes for good on its own.

**Before W starts:** the V-series and U16–U20 are still uncommitted. W0 commits them.

---

## W0. Commit what is built (do first)
- **State:** typecheck clean, 243/243 unit tests, build clean (main chunk 0.99 MB), e2e: smoke,
  phase2 12/12, phase3 11/11, phase4 11/11, delivery 11/11. The rest of the regression run (layout,
  editing, assembly, timeline) is running now.
- **Change:** commit in groups: U16–U20; V1–V4 (delivery chain); V5–V6 (review and compare); V7
  (spoken search); docs. Some files carry hunks from more than one item, so the groups are by file
  and each commit message names what it holds.
- **Size:** S.

## W1. Burnt-in captions from the V2 cues (no AI)
- **Why:** V2 made captions *files*. Most social clients also want captions *on* the video, word-timed
  and on brand, and today that takes an editor run every time.
- **Change:**
  1. "Add captions to the video" (project menu and the guided path) writes
     `compositions/captions.html`: one sub-composition with a group per cue, timed with
     `data-start`/`data-duration`, the active word highlighted, styled from the client's brand kit
     (font, colours) with a house default.
  2. Placed in the platform's caption-safe zone (above TikTok/Reels/Shorts controls), the same zones
     the check already uses.
  3. Inserted into `index.html` as a top track, like rough assembly (U5) inserts clips. A checkpoint
     first, so Undo removes it; running it again replaces it.
  4. Three looks to choose from: **Clean** (white, soft shadow), **Bold pop** (accent word box),
     **Minimal lower** (small, bottom third).
- **Files:** new `src/shared/caption-track.ts` (pure HTML builder), `src/main/captions.ts`, `ipc.ts`,
  `types.ts`, workspace menu and path.
- **Verify:** unit tests (timing, escaping, safe-zone position per platform, brand fallback);
  e2e: add to the assembled talk → `hyperframes check` 0 errors, safe-zone lint clean, draft render
  passes QA, Undo removes the track.
- **Size:** M.

## W2. Platform versions (an editor run, guided)
- **Why:** one client video usually needs 9:16, 1:1 and 16:9. A composition is laid out for one
  size, so this is an editing job: Made Studio should set it up and check it, Claude should do it.
- **Change:**
  1. "Make a version at…" (1:1, 16:9, 9:16, 4:5) duplicates the project as
     `<name> – 1x1` at the new size, linked to the original (a `versionOf` field).
  2. Sends the editor a fixed instruction: reflow every scene for the new frame, keep timing, keep
     brand, move text into the new platform's safe zone, never crop faces. Then the usual check and
     review round.
  3. The original's page lists its versions; rendering or delivering the original offers "also the
     versions" (one queue entry each, one delivery folder with a subfolder per size).
- **Files:** `src/main/projects.ts` (duplicate at size, link), `src/shared/quick-edits.ts` (the
  instruction), `types.ts`, `ipc.ts`, `workspace/index.tsx`, `renders.tsx`, `render.ts` (deliver set).
- **Verify:** unit tests (size maths, link kept on duplicate, instruction text names the safe zone);
  e2e with the fake Codex editor (U10's kit): version created at 1080×1080, linked, check runs,
  delivery set writes both sizes. The quality of the reflow itself needs a live Claude run.
- **Size:** M–L.

## W3. Hook variants for testing
- **Why:** for ads, the first two seconds decide most of the result. Clients pay more for "three
  hooks to test" when it is quick to make.
- **Change:**
  1. "Try other hooks" asks for 2–3 hook ideas (typed, or drafted by ChatGPT from the brief per the
     routing rule) and makes one checkpointed variant each on its own branch of the project's history:
     the editor rewrites only the first scene.
  2. Each variant renders as a draft; the V6 Compare view opens on any two.
  3. Delivery can include the variants as `hook-a`, `hook-b`, `hook-c` files in one folder.
- **Files:** `src/main/checkpoints.ts` (named variants), `src/main/agents/runner.ts` (scoped
  edit), `src/shared/quick-edits.ts`, `ipc.ts`, `types.ts`, workspace UI, `renders.tsx`, `render.ts`.
- **Verify:** unit tests (variant naming, scene-1 range from the storyboard); e2e with the fake
  editor: three variants exist, switching between them restores the right files, delivery has three
  videos.
- **Size:** L.

## W4. Storage: see it, tidy it, archive finished projects
- **Why:** renders, frame caches, cover frames, footage logs and checkpoints grow without limit, and
  the data lives on one drive.
- **Change:**
  1. Settings → **Storage**: space used per project (footage, renders, logs, history) and by app
     caches, measured on demand.
  2. **Tidy:** remove draft and review renders older than N days that were never delivered, the frame
     and cover caches, and orphaned review folders. Shows exactly what goes and how much it frees;
     files go to the **Recycle Bin**, never deleted outright.
  3. **Archive project:** a delivered project becomes one zip in an archive folder (media included,
     caches left out) and leaves the project list; **Restore** unpacks it and re-registers it.
- **Files:** new `src/main/storage.ts`, `src/main/zip.ts` (add a reader for restore), `ipc.ts`,
  `types.ts`, `pages/settings.tsx`, `pages/projects.tsx`.
- **Verify:** unit tests (what counts as removable: never delivered renders, never the latest,
  never source footage); e2e: tidy frees the expected bytes and the files are in the Recycle Bin
  (checked with `Shell.Application`); archive then restore gives a project that passes the check.
- **Size:** M.

## W5. A bin for business records
- **Why:** deleting a client, invoice or proposal is permanent today (`DELETE FROM records`), and a
  deleted invoice changes the money figures.
- **Change:** delete moves the record to a bin (a `deletedAt` column; every list and figure leaves
  binned records out). A toast offers **Undo**; Settings → **Bin** lists everything for 30 days with
  Restore and "Delete for good" (which asks first). Invoice→payment links are restored with the
  invoice. Portfolio and style files move to a bin folder instead of being removed.
- **Files:** `src/main/db.ts` (migration), `src/main/business.ts`, `src/shared/business.ts`,
  `ipc.ts`, `types.ts`, `pages/settings.tsx`, the delete buttons in the business pages.
- **Verify:** unit tests (binned records out of `financeSummary`, restore relinks payments, purge
  after 30 days); e2e: delete an invoice → Finances changes → Undo → figures back.
- **Size:** M.

## W6. Results and case studies
- **Why:** proposals and outreach win on proof. Made Studio knows what was delivered but not how it
  performed.
- **Change:**
  1. Each delivered video can record **results** (platform, link, views, watch time or retention,
     clicks or sales, date measured), typed in or pasted as numbers. Nothing is fetched from any
     platform.
  2. Portfolio pieces show their best result; Home shows "results waiting" for deliveries 7 days old
     with none recorded (a reminder, never automatic).
  3. **Case study:** a one-page HTML/PDF per piece (cover, brief, what was made, the result,
     a client quote if given) in the house invoice/proposal style. The words are yours, or a ChatGPT
     draft you edit (routing rule). Proposals can attach up to three.
- **Files:** `src/shared/business.ts` (results schema), new `src/shared/case-study.ts`, `business.ts`,
  `ipc.ts`, `pages/portfolio.tsx`, `pages/proposals.tsx`, `pages/home.tsx`.
- **Verify:** unit tests (schema, best-result choice, HTML escaping); e2e: record results, the
  case-study PDF exists and shows them, a proposal attaches it.
- **Size:** M.

## W7. Capacity before you say yes
- **Why:** taking a job that does not fit the week costs revision quality and late delivery.
- **Change:**
  1. From time logs and agent time per project type, the typical hours each kind of video takes
     (median of the last ten; a stated default until there are three).
  2. A week-by-week load view (Home and Finances): booked hours from projects with deadlines against
     your weekly hours setting.
  3. Accepting a proposal (U3) or marking an opportunity won shows where the new job lands and warns
     when a week goes over, suggesting the earliest deadline that fits. It never blocks.
- **Files:** new `src/shared/capacity.ts` (pure), `settings.ts` (weekly hours), `ipc.ts`,
  `pages/home.tsx`, `pages/proposals.tsx`, `pages/opportunities.tsx`.
- **Verify:** unit tests (medians, spreading hours across days to the deadline, over-capacity
  weeks, earliest fitting date); e2e: accept a proposal into a full week and see the warning and the
  suggested date.
- **Size:** M.

---

## Order of work
1. **W0** — commit.
2. **W5 → W4** — safety first: nothing is lost, the drive stays tidy.
3. **W1** — the biggest no-AI editing win.
4. **W6 → W7** — money: proof that sells, and work that fits.
5. **W2 → W3** — editor-driven output multipliers (largest; their end quality needs a live Claude run).

Each item: implement → unit tests → typecheck → its e2e → UPGRADE_LOG entry → commit. At the end:
full unit suite, typecheck, build, and the e2e suites touched.

## Not verifiable offline
The reflow quality of W2 and the hook rewrites of W3 need a real Claude edit. Their setup, checks,
history and delivery are tested with the fake editor.
