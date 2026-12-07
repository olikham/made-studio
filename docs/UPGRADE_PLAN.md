# Made Studio — Upgrade plan (audit of 7 December 2026)

Branch audited: `upgrade/major-2026-12` at `9d30cd4`. The app was built (`npm run build`) and driven with
Playwright through `tests/e2e/harness.mjs` against isolated `.e2e/<name>` data folders only. No live
Claude or ChatGPT prompts were sent, and nothing was sent, published or bought.

Owner's rules that every item respects: Claude does the video editing; ChatGPT (Codex) does other AI
work (lead finding, research, drafts); no Adobe (no After Effects or Premiere); no new paid services;
nothing sends, publishes or buys on its own.

---

## 1. How the app is today

**Short version.** The base is solid and fast. Tests pass, pages switch quickly, a 454-clip timeline
stays smooth, and the business pages already cover the whole loop from lead to invoice. What holds back
client quality is the step between "footage imported" and "a good first cut". The footage is only cut
when an AI run happens. The footage log misses the short pauses and filler words the instructions tell
Claude to remove. The `hyperframes check` result is never sent back to the editor to fix. What holds
back money is that proposals, projects, delivery and invoices are not joined up: an accepted proposal
does not become a briefed project, and delivery does not raise the balance invoice. The look (sky,
glass, serif titles) is the owner's deliberate choice. It has a few real defects, listed below, but it
does not need to be replaced.

### Evidence: checks run

| Check | Result |
|---|---|
| `npm run build` | 5.7 s. Renderer main chunk `index-*.js` **2.38 MB**, `runtime-inline-*.js` 834 KB, CSS 127 KB. Vite warns that `pages/editors.tsx` is imported both statically and dynamically. |
| `npx vitest run` | 177/177 passed in 11.2 s |
| `npx tsc -p tsconfig.json` | passes in 2.0 s |
| `node tests/e2e/smoke.mjs` | passed (68 s), no console errors |
| `node tests/e2e/phase3.mjs` | 9/9 (86 s) |
| `node tests/e2e/proposals.mjs` | 9/9 (21 s) |

### Evidence: timings (built app, Ryzen 5 7600X / RTX 4060 Ti)

| What | Time |
|---|---|
| Launch to usable sidebar (includes Playwright) | 2.6–2.9 s |
| Page switch, click to `<h1>` visible | 55–120 ms when cached; 350–850 ms on a lazy page's first visit (Library, Render queue, Settings, Styles) |
| **Page view-transition until settled** | **749 ms** (three 700 ms animations; they also run for keyboard shortcuts) |
| Editor open, then preview playable | 0.2 s, then 1.35–1.4 s |
| Import a 28 s 1080×1920 clip, a 30 s WAV and a PNG | 1.5 s |
| Footage log (local Parakeet transcript, shots, sheets) for those files | 10.6 s |
| `hyperframes check` (`validate.run`) | 9.3 s on the 28 s project; **17.1 s** on a 120 s, 454-clip project |
| `timeline.get` on 454 clips | 0.36–0.39 s |
| 454-clip editor: timeline drawn / zoom ×8 / playback | 1.18 s / 62 fps, 0 ms long tasks / 75 fps; 2,223 DOM nodes |
| Drag one clip, through to the checkpoint being saved | 1.45 s, and the preview goes blank ("Loading composition") meanwhile |
| Idle CPU (Home with sky and constellation / editor) | GPU 4.3 % + renderer 1.8 % / GPU 1.9 % + renderer 1.3 % |
| Memory, idle | ~1.0 GB working set across all processes (GPU 307 MB, renderer 294 MB) |

### Evidence: bugs and defects found while driving the app

| # | What happened | Where seen |
|---|---|---|
| B1 | Page titles are captured mid-"scramble" with the wrong letters: "Financem", "OpportunitieD", "SettingQ", "LibrarL", "Editore" | `12-finances`, `09-opportunities`, `14-settings`, `05-library`, `06-editors` |
| B2 | Each page change plays a 700 ms blur plus circular reveal (749 ms measured), also on Ctrl+1 and other shortcuts | audit3 timings |
| B3 | `projects.import` called without `dir` crashes in main with `TypeError: The "paths[0]" argument must be of type string` (no Zod check on that handler) | `.e2e/audit/data/logs` |
| B4 | Portfolio thumbnail is a broken image (msmedia 403) once the data folder is moved or copied: records keep absolute paths such as `E:\…\.e2e\phase3\data\portfolio\…\thumb.png` | `11-portfolio`; console 403 |
| B5 | The same December goal reads **£432 of £2,000 "profit secured"** on Outreach but **£142 of £2,000** on Finances: `goalPlan` adds booked *revenue* to *profit* | `10-outreach-today` vs `12-finances` |
| B6 | A `hyperframes/dist/warmCheck.js … 300000` process stayed alive after the app closed | process list after the audit run |
| B7 | A 28 s talking clip and a 30 s music bed sit in Assets. The timeline still shows only the placeholder `title` clip until an AI run builds the cut | `41-light-editor`, `51-editor-footage` |
| B8 | Footage log says "7 lines · **0 pauses**" for a clip with "Um, so…" and short gaps. `PAUSE = 0.7` s in `src/shared/footage.ts`, but the instructions tell editors to cut every pause of **0.3 s** or more | `71-footage-log` |
| B9 | At 1100×700: left tab "Parameters" cut to "Pa", editor name "Ch…", path "Next: a…", sidebar "New video" button clipped at the top. At 1600 wide the quick-edit chips are clipped ("Smoother transiti") with no scroll hint | `31-narrow-editor`, `30-narrow-home`, `54-moment`, `76-after-drag` |
| B10 | After a timeline drag, the toast sits over the timeline clips being edited | `76-after-drag` |
| B11 | The preview blanks for ~1.4 s after every timeline move or trim (full reload) | `76-after-drag` |
| B12 | A lead who replied asking for a price is labelled "38 · Long shot" | `10-outreach-pipeline` |
| B13 | With Claude not detected (isolated test profile), New video and the agent panel quietly default to ChatGPT for editing, against the owner's rule, with no warning | `16-new-video`, `20-editor` |
| B14 | `tests/e2e/editing.mjs` defaults `SAMPLE_CLIP` to `E:/cryothum/real video 6.mp4`, a file outside the repo | source |
| B15 | STATUS.md says outreach research is "Claude only", but `src/main/agents/ask.ts` sends every non-editing request to ChatGPT | docs vs code |
| B16 | The QA tab at 1600×940 squeezes the checklist into a ~110 px column, so labels wrap to three lines | `22-bottom-qa` |
| B17 | Text over the sky is hard to read: "AI help uses ChatGPT", the Portfolio "Spec" filter, the Settings "Find a setting" placeholder | `10-outreach-today`, `11-portfolio`, `14-settings` |

### Against the made-studio-design checklist
- **Passes:** tokens with OKLCH ramps, one accent per theme, Sonner, cmdk with shortcuts (Ctrl+K), Base UI
  primitives, tabular numbers on timecode and money, 0 unnamed buttons, reduced-motion CSS present,
  the timeline and preview are calm and dense.
- **Fails:**
  - Motion over 300 ms on navigation, and motion on keyboard actions (B2).
  - A showcase effect (heading scramble) on every page (B1).
  - 18 elements use `backdrop-filter` glass, and the sky bleeds into the editor's top bar, where
    footage should be judged against neutral grey.
  - Some text over the sky falls below AA contrast (B17).
  - 17 Sparkle icons on AI actions.
  - 56 px display headings on working pages.
  - 7 buttons under 24 px.
- The sky and serif look were chosen on purpose (commits `90a8df8`, `dea7e00`). The plan keeps them on
  Home and makes the working surfaces calm and readable (U13, U14).

### Main-process reliability review (`src/main`)
- **Good:**
  - Single-instance lock.
  - Forward-only migrations in a transaction, refusing a newer schema.
  - WAL with a busy timeout.
  - One-writer project locks.
  - Argument-array spawns with a scrubbed environment.
  - Interrupted runs and renders recovered on start.
  - Global `uncaughtException` and `unhandledRejection` logging.
- **Risks:**
  - The daily backup runs only at start-up (`index.ts:168`), so an app left open for days takes no
    backups.
  - 47 `writeFileSync` calls and no atomic write: STORYBOARD.md, QA.md, BRIEF.md and
    PROJECT_CONTEXT.md can be truncated by a crash mid-write.
  - Inconsistent IPC input validation (B3).
  - `AgentRunner.start` takes the lock before the `INSERT INTO sessions` with no `try`, so a failed
    insert leaks the lock until restart.
  - `render-process-gone` reloads without limit, so a crash loop is possible.
  - The render log uses `appendFileSync` per output line on the main thread.
  - The project lock is held through the 9–17 s post-edit check.
  - Records store absolute paths (B4).
  - The warm-check process outlives the app (B6).

---

## 2. Ranked upgrades

Ordered by how much each one helps deliver better client videos and earn money. Sizes: **S** < ½ day,
**M** ½–2 days, **L** 2–4 days. Each item fits in one commit and can be checked without live AI unless
it says **not verifiable offline**.

### U1. Send `hyperframes check` failures back to the editor in the review round
- **Area:** editing quality (review loop).
- **Why:**
  - Today the check runs *after* the review round (`runner.ts`, "Validating the composition…"), and
    its errors only show in the panel. A run can finish "completed" with layout or contrast errors
    that nobody asked Claude to fix.
  - Errors left unfixed become client revision rounds, which are unpaid time.
- **Evidence:** in `src/main/agents/runner.ts` (`execute`), `decideRound` only looks at whether Claude
  ran `snapshot --review`. `validate()` runs after it, and `reviewPrompt()` (`src/shared/review.ts`)
  has no check findings.
- **Files:** `src/main/agents/runner.ts`, `src/shared/review.ts`, `tests/quality.test.ts`.
- **Change:**
  1. When `settings.automation.checkAfterEdit` is on, run `validate(dir, platform)` right after the
     first `saveAfter`, before the review snapshot.
  2. Extend `decideRound` with `checkErrors: number`, so a round is sent when
     `agent === 'codex' || !reviewed || checkErrors > 0` (still one round only, never when
     `requested`).
  3. Add a `findings?: Finding[]` argument to `reviewPrompt` that appends up to 12 error lines:
     ``- [category] message at 00:03.200 (selector)``.
  4. Keep the final validation after the round, as now.
- **Verify:**
  - New cases in `tests/quality.test.ts`: `decideRound({agent:'claude', reviewed:true, checkErrors:2…})`
    returns true; `reviewPrompt` lists the findings; nothing changes when `checkErrors` is 0.
  - `npx vitest run tests/quality.test.ts`; `node tests/e2e/quality.mjs` still 4/4.
  - The full loop with a real edit is **not verifiable offline** (`quality.mjs --live`).
- **Size:** M.

### U2. Footage log that matches the editing rules: 0.3 s pauses, filler words, retakes and word timings
- **Area:** editing quality (context given to agents).
- **Why:** CLAUDE.md says "cut every pause of 0.3s or more … trim breaths, um, false starts and
  repeated takes". The log only records pauses of 0.7 s or more and no fillers, so Claude has to guess
  or re-transcribe. Tight talking-head pacing is the main thing short-form clients pay for.
- **Evidence:** B8. `PAUSE = 0.7` in `src/shared/footage.ts`. The test clip's log shows "0 pauses"
  despite "Um, so…". The editor's "Analyse" path prompt says "for video, use ffprobe and snapshots"
  and never mentions `studio/FOOTAGE.md`.
- **Files:** `src/shared/footage.ts`, `src/main/footage.ts`, `src/renderer/src/workspace/agent.tsx`
  (path step texts), `src/renderer/src/workspace/left.tsx` (`FootageDialog`), `tests/editing.test.ts`,
  `tests/e2e/editing.mjs`.
- **Change:**
  1. Split the threshold: `CUT_PAUSE = 0.3` for `pauses` and keep `PAUSE = 0.7` for line breaks.
  2. Add `fillers: {word, start, end}[]` matched against
     `/^(um+|uh+|erm|ah|like|you know|i mean|sort of|kind of)[,.]?$/i`.
  3. Add `retakes: [{a: Line, b: Line}]`: consecutive lines whose first five words match after
     normalising case and punctuation.
  4. Write the full word list to `.studio/footage/<key>.words.json` and give its path in FOOTAGE.md.
  5. `footageSection` lists the counts ("12 cuttable pauses, 4 fillers, 1 retake").
  6. Change the Analyse and First cut path prompts to "read studio/FOOTAGE.md and open the overview
     sheets".
  7. Show fillers and pauses as badges in the transcript dialog.
  8. In `tests/e2e/editing.mjs`, replace the `E:/cryothum/...` default (B14) with a clip generated at
     test time: Windows SAPI (`System.Speech`) speech muxed over `testsrc2`. This audit did that and
     Parakeet transcribed it locally in 10.6 s.
- **Verify:**
  - Unit tests in `tests/editing.test.ts` for `findPauses` (0.3 s), `findFillers` and `findRetakes`
    on fixed word arrays.
  - `node tests/e2e/editing.mjs` passes with no file outside the repo, and the dialog shows "Um" as a
    filler.
  - Screenshot of the footage log.
- **Size:** M.

### U3. Proposal → project: an accepted proposal becomes a briefed, priced, dated project
- **Area:** business → delivery.
- **Why:** the yes is the moment money is agreed. Today "Start the video" only preselects the client,
  so the price, deadline, deliverables and the client's goal are retyped by hand or lost. Booked
  revenue on Finances then depends on that retyping.
- **Evidence:** `src/renderer/src/pages/proposals.tsx` lines 173 and 222 call
  `useApp.setState({ clientChoice, newProject: true })` and nothing else. `projectInput`
  (`src/main/projects.ts`) already has `price`, `deadline`, `brief` and `type`.
- **Files:** `src/renderer/src/lib.ts` (add `proposalChoice`), `src/renderer/src/pages/proposals.tsx`,
  `src/renderer/src/pages/new-project.tsx`, `src/shared/proposals.ts` (pure `projectFromProposal`),
  `src/main/business.ts` (store `projectId` on the proposal once created), `tests/growth.test.ts`,
  `tests/e2e/proposals.mjs`.
- **Change:** a pure `projectFromProposal(p, chosen, today)` returns:
  - `name: p.title`;
  - `client`/`clientId`;
  - `price: package.price`;
  - `deadline: today + package.turnaround` days;
  - `type` from the package name;
  - `brief`: their goal, the approach, the deliverables as a list, and "Revision rounds included: N";
  - `duration` parsed from the first deliverable ("15s" → 15, "30–60s" → 30), falling back to the
    settings default.

  New video opens prefilled from it, and after creation the proposal records `projectId` (shown as
  "Open project").
- **Verify:**
  - `tests/growth.test.ts`: `projectFromProposal` on the default rate card's Campaign package gives
    price 1200, deadline today + 10 days and duration 30.
  - `proposals.mjs` gains a check: "They said yes" → "Start the video" → the form shows the price and
    deadline → Create → `projects.list` has the price, and the proposal has `projectId`.
- **Size:** M.

### U4. Delivery raises the balance invoice
- **Area:** business (getting paid).
- **Why:** the 50 % balance is the half that gets forgotten. Delivery is the natural trigger, and
  nothing links them today.
- **Evidence:** `RenderQueue.deliver` (`src/main/render.ts:255`) writes `delivery.json` only.
  `split(price, deposit)` exists in `src/shared/proposals.ts:83` but is used only for the deposit.
- **Files:** `src/shared/invoice.ts` (pure `balanceInvoice(project, invoices, payments, today)`),
  `src/main/business.ts`, `src/main/ipc.ts` (`render.deliver` returns `{folder, invoiceDraft}`), the
  deliver dialog in `src/renderer/src/workspace/index.tsx`, `tests/growth.test.ts`.
- **Change:**
  1. Compute: balance = project price − sum of non-void invoices already raised for the project.
  2. If it is above 0 and no draft balance invoice exists, the Deliver dialog offers a ticked
     checkbox "Create a draft balance invoice of £X (due in 14 days)".
  3. Confirming writes one **draft** invoice in the MBO series, linked to the project and client.
     It is never sent.
  4. Running it again creates nothing new.
- **Verify:**
  - Unit tests: price 1200 with a 600 deposit invoice → 600; a second call → null; a voided deposit
    is ignored.
  - Extend `tests/e2e/phase3.mjs` (it already renders and has a priced client project) to deliver and
    assert one draft invoice.
- **Size:** M.

### U5. Bounded "rough assembly" from the footage log (no AI)
- **Area:** editing quality and speed.
- **Why:**
  - Every video starts from a placeholder title (B7). Claude spends its first, most expensive run
    laying clips on a timeline and cutting silences, which code can do exactly.
  - A deterministic assembly gives Claude a correct, editable base to improve (hook, captions,
    B-roll, motion), saves plan usage, and gets the first cut to the client sooner.
- **Evidence:** B7. The log already has word timings (U2), shots and durations. Timeline move and trim
  already write `data-start`/`data-duration` (`timeline.edit`, `src/shared/params.ts`).
- **Files:** new `src/shared/assembly.ts` (pure: words + pauses + fillers → kept segments → HTML
  fragment), `src/main/assembly.ts` (writes `index.html` under a checkpoint and the `checkpoint` lock),
  `src/main/ipc.ts` (`assembly.build`), a "Rough assembly" button in the editor's path step 4 and the
  command menu, `tests/editing.test.ts`, new `tests/e2e/assembly.mjs`.
- **Change:**
  1. For the longest speech clip, keep word spans and drop pauses of 0.3 s or more and filler words,
     with 0.08 s handles.
  2. Emit one `<video class="clip" data-start data-duration data-media-start …>` per kept segment on
     track 0, following the HyperFrames render contract.
  3. Lay the longest music clip on track 1 at `data-volume` −18 dB, with 10 ms fades on every audio
     cut, as the CLAUDE.md audio rules say.
  4. Set the root `data-duration` to the new length.
  5. Write `studio/ASSEMBLY.md` listing every cut (old time → new time).
  6. Leave the title clip as is. Leave captions to Claude.
- **Verify:**
  - Unit test: a fixed word list gives the expected segments and total length.
  - `tests/e2e/assembly.mjs` generates the SAPI clip, imports it, clicks Rough assembly, then asserts:
    `timeline.get` shows N video clips plus one audio clip; `validate.run` has 0 errors; a draft
    render passes "Export integrity" and "Duration".
  - Screenshot of the timeline.
- **Size:** L.

### U6. Deterministic house-quality lint added to the check and the review round
- **Area:** editing quality.
- **Why:** the quality bar in `src/main/instructions.ts` has measurable rules (headline ≥ 64 px,
  support text ≥ 40 px, ≤ 7 words on screen, holds ≥ 1 s, end card ≥ 1.5 s, no `ease: "none"` or
  `linear` entrances). Today they are only enforced by the model "looking". A cheap static check
  catches the misses before the client does.
- **Evidence:** `validate()` in `src/main/hyperframes.ts` reports only HyperFrames' own categories
  (`lint`, `runtime`, `layout`, `motion`, `contrast`, `craft`, `audio`).
- **Files:** new `src/shared/house-lint.ts` (string-pattern parser in the style of
  `src/shared/params.ts`), `src/main/hyperframes.ts` (merge into the `ValidationReport` as category
  `house`, warnings only), `src/renderer/src/workspace/qa.tsx` (show them under "Automatic"),
  `tests/quality.test.ts`.
- **Change:** parse the composition HTML and CSS for:
  - `font-size` under 40 px on text clips, scaled to a 1080-wide equivalent;
  - text clips with more than 7 words;
  - text clips with `data-duration` under `max(1, 0.3 × words)`;
  - a last clip ending before the root duration minus 1.5 s with no element in it, meaning no end
    card;
  - GSAP `ease:"none"` or `"linear"` on `from`/`fromTo` tweens.

  Each finding becomes `{category:'house', severity:'warning', time, message}`. U1 then feeds the
  findings to the review round.
- **Verify:**
  - Unit tests on `tests/fixtures` HTML snippets (one failing and one passing case for each rule).
  - `examples/made-by-ollie-ident` gives no house errors.
  - `node tests/e2e/quality.mjs` shows a "House style" row in QA (screenshot).
- **Size:** M.

### U7. Claude edits, ChatGPT helps: enforce the routing and the no-Adobe rule in the editor and skills
- **Area:** editing quality (agents and skills).
- **Why:**
  - Video edits should go to Claude, the editor the owner trusts for client work. Today a missing
    Claude sign-in silently switches new videos to ChatGPT (B13).
  - House skills that target After Effects (`~/.claude/skills/podcast-edit` mentions After Effects or
    Premiere 5 times) would push an editor toward tools the owner does not have. The podcast taste in
    that skill is valuable but cannot be used as it stands.
- **Evidence:** B13. `preferredEditor()` in `src/renderer/src/editors.tsx:46` falls back to "any
  signed-in". `listSkills()` in `src/main/skills.ts` marks skills `video` only by the word
  "hyperframes" and has no Adobe check.
- **Files:** `src/renderer/src/editors.tsx`, `src/renderer/src/pages/new-project.tsx`,
  `src/renderer/src/workspace/agent.tsx`, `src/main/skills.ts`, `src/shared/types.ts` (`HouseSkill.adobe`),
  `src/renderer/src/pages/settings.tsx` (House style section), new
  `resources/skills/talking-head-hf/SKILL.md` (a HyperFrames-only port of the podcast-edit workflow:
  9:16 default, dead-air rules, speaker punch-ins with CSS `transform: scale`, split screens and
  captions as HyperFrames elements), `tests/library.test.ts`.
- **Change:**
  1. `preferredEditor` prefers a signed-in Claude editor for projects.
  2. When the chosen editor is ChatGPT and a role in `EDITS` is chosen, the agent panel shows one line:
     "Video edits are set to go to Claude. Using ChatGPT for this edit." It does not block.
  3. `listSkills` sets `adobe: /after effects|premiere|\.aep|extendscript/i.test(text)`. Adobe skills
     are never auto-enabled and show "Uses Adobe tools you don't have" in Settings.
  4. Bundled skills from `resources/skills/*` are listed and synced like the user's own, marked
     "Made Studio".
- **Verify:**
  - Unit tests: `preferredEditor` with a signed-in Claude and ChatGPT picks Claude; `listSkills` on a
    temp `HOME` with an "After Effects" SKILL.md gives `adobe: true, on: false`; the bundled skill is
    listed.
  - `node tests/e2e/styles.mjs` passes. Settings › House style screenshot.
  - Edit quality with the new skill is **not verifiable offline**.
- **Size:** M.

### U8. Starter templates so a new client video starts from a proven structure
- **Area:** editing quality and speed.
- **Why:** Library › Templates is empty on a fresh install (`05-library`). The rate card sells three
  repeatable products (15 s launch ad, three-hook set, hero plus cutdowns). A template per product,
  following the owner's `mograph` timings, turns each sale into a fill-in-the-blanks build that Claude
  refines.
- **Evidence:** `05-library` shows "No templates yet". `library.saveTemplate` and template parameters
  already work (STATUS, Phase 4).
- **Files:** new `resources/templates/{saas-launch-15s,talking-head-captions-9x16,testimonial-20s}/`
  (HyperFrames HTML with `data-param` text, CSS variables for brand colours and fonts, vendored GSAP),
  `src/main/library.ts` (seed bundled templates once, read-only, "Made Studio" badge),
  `tests/library.test.ts`, `tests/e2e/phase4.mjs`.
- **Change:**
  1. Seed the three templates on first run and keep them out of the user's own list counts.
  2. Expose their parameters (headline, CTA, brand colours, font, logo source).
  3. Each passes `hyperframes check` with no errors and U6's house lint.
- **Verify:**
  - Unit test: seeding is idempotent.
  - e2e: New video → template "SaaS launch 15s" → brand values → Create → `validate.run` gives 0
    errors → draft render passes verification.
  - Library screenshot.
- **Size:** M.

### U9. Client revision notes in, rounds counted
- **Area:** editing quality and business (scope control).
- **Why:**
  - Clients send notes like "0:04 logo bigger, 0:12 cut the um". Turning them into timestamped QA
    issues and one well-formed editor brief speeds every revision.
  - Counting rounds against the proposal's "Rounds" protects margin and flags when to quote extra.
- **Evidence:** QA issues already support times (`studio.addIssue` in `src/main/studio.ts`). Proposals
  store `revisions` per package. Nothing parses pasted notes or counts rounds.
- **Files:** new `src/shared/client-notes.ts` (pure parser for `m:ss`, `mm:ss`, `0:04-0:07`, "at 4s"),
  `src/renderer/src/workspace/qa.tsx` ("Paste client notes" dialog), `src/main/studio.ts` (rounds
  stored in the project data), `src/renderer/src/workspace/index.tsx` (header chip "Round 2 of 2"),
  `tests/editing.test.ts`.
- **Change:**
  1. Pasting creates one QA issue per timestamped line and bumps `revisionRound`.
  2. Over the agreed rounds, the chip turns amber: "Extra round: consider quoting".
  3. "Send open issues to editor" already exists and stays as the next step.
- **Verify:**
  - Parser unit tests (eight formats, untimed lines kept as general notes).
  - An e2e step in `tests/e2e/phase2.mjs` (QA section): paste three notes → three issues at the right
    times. Screenshot.
- **Size:** M.

### U10. Release the project lock before the post-edit check; run the check off the critical path
- **Area:** speed and reliability.
- **Why:** the project stays locked ("Editor at work") for the whole 9–17 s check plus a second
  `refreshContext`. The owner cannot render, restore or move a clip in that time, and the check is
  read-only.
- **Evidence:**
  - `validate.run`: 9.3 s on 28 s, 17.1 s on 120 s.
  - In `runner.ts` the lock `release()` runs in the `finally` of `start()`, after `execute()` has
    finished its validation and `refreshContext`.
- **Files:** `src/main/agents/runner.ts`, `src/main/locks.ts` (no change in behaviour),
  `tests/quality.test.ts` (runner with an injected fake `run`).
- **Change:**
  1. Split `execute` into the edit phase (under the lock) and the after phase.
  2. The after phase runs the check and the final `refreshContext` after `release()`. It emits the
     `validation` event when done and is skipped if another run starts meanwhile.
  3. With U1 the pre-round check stays inside the lock. Only the *final* check moves out.
- **Verify:**
  - Unit test with a fake `validate` that waits 2 s: `locks.get(projectId)` is `null` before it
    resolves.
  - The full edit is **not verifiable offline**.
- **Size:** S.

### U11. Carry the last edit report into PROJECT_CONTEXT.md
- **Area:** editing quality (context).
- **Why:** each run starts from the context file. A new conversation, a switch to another editor or a
  review round without a native id knows the last 15 prompts but not what was *done* or what is still
  open. Editors re-discover the same problems.
- **Evidence:** `buildContext` in `src/main/context.ts` shows history as
  `[agent/role] status: prompt…` only. The editor's final text (the report CLAUDE.md asks for) is in
  the `events` table but never reused.
- **Files:** `src/main/agents/runner.ts` (`refreshContext` query), `src/main/context.ts`,
  `tests/unit.test.ts`.
- **Change:**
  1. Add `lastReport?: {editor, at, text}`: the last assistant text event of the latest completed run,
     capped at 1,500 characters.
  2. Render it as `## Last edit report` above "Completed requests".
  3. Also add the latest validation counts ("Last check: 2 errors, 3 warnings").
- **Verify:** unit test on `buildContext` with a report, and check the capping. Also run
  `node tests/e2e/quality.mjs`: it seeds sessions, so check PROJECT_CONTEXT.md contains "Last edit
  report".
- **Size:** S.

### U12. Honest money numbers and smarter lead labels
- **Area:** business pages.
- **Why:** the goal plan drives how many messages to send. Counting booked revenue as profit
  understates the gap, so the owner reaches out less. A warm lead marked "Long shot" can be ignored.
  A listing that needs After Effects is a job the owner cannot take.
- **Evidence:**
  - B5: `goalPlan` in `src/shared/growth.ts:60` uses `secured = profit + booked`.
  - B12: `fitScore` in `src/shared/outreach.ts:57` ignores `status`.
  - Listing skills include "After Effects" (the prompt example in `ask.ts`), with no fit flag.
- **Files:** `src/shared/growth.ts`, `src/renderer/src/pages/growth-ui.tsx`, `src/shared/outreach.ts`,
  `src/renderer/src/pages/outreach.tsx`, `src/shared/business.ts` (analysis),
  `src/renderer/src/pages/opportunities.tsx`, `tests/growth.test.ts`, `tests/phase3.test.ts`.
- **Change:**
  1. `secured = profit + booked × marginRate`, where `marginRate` = this year's profit ÷ received,
     clamped between 0.5 and 1 (1 with no history). Show "£142 profit + £290 invoiced (unpaid)" in
     the goal strip.
  2. Leads with status `replied` or `proposal` show a stage label ("Warm: replied") instead of the fit
     label. The score stays for sorting cold leads.
  3. Listings whose `skills` match `/after effects|premiere|\bae\b|\bpr\b/i` show "Needs Adobe" and
     sort last in Analysis "best matches".
  4. Fix the STATUS.md research line (B15).
- **Verify:**
  - Unit tests: `goalPlan` with profit 142, booked 290 and no history gives secured 432, and with a
    50 % margin gives 287. A replied lead gives "Warm". An "After Effects" listing gives the
    `needsAdobe` flag.
  - `node tests/e2e/proposals.mjs` and `phase3.mjs` pass. Screenshot of Today and Pipeline.
- **Size:** S.

### U13. Calm working surfaces: page motion within 200 ms, no heading scramble, neutral editor, readable text over the sky
- **Area:** UI and UX (made-studio-design §6, §8 and §10).
- **Why:** the 749 ms transition on every page change, also on keyboard shortcuts, makes the app feel
  slower than its 60 ms real switch time. Scrambled titles look broken (B1). Glass and sky behind the
  editor tint the footage the owner is grading.
- **Evidence:**
  - B1 and B2. `src/renderer/src/styles.css:311-315` (700 ms `vt-old`/`vt-new`);
    `src/renderer/src/fx.tsx` `installTransitions` (no keyboard check);
    `src/renderer/src/ui.tsx:340` (`<Scramble>` in every `Page`).
  - B17 low contrast. `Aurora` renders behind every page (`main.tsx:121`), including the workspace.
- **Files:** `src/renderer/src/styles.css`, `src/renderer/src/fx.tsx`, `src/renderer/src/ui.tsx`,
  `src/renderer/src/main.tsx`, `src/renderer/src/aurora.tsx`, `tests/e2e/design.mjs`.
- **Change:**
  1. View transition becomes a 180 ms `opacity` crossfade with `--ease-out-strong` (no blur, no
     clip-path wave). Skip it when the last input was a key press (record `lastInput` in `fx.tsx` on
     `keydown`/`pointerdown`) and when reduced motion is set.
  2. Remove `<Scramble>` from `Page`. Keep it only on Home's greeting if wanted.
  3. On `page === 'workspace'`, stop the Aurora animation and render a flat `--canvas` background.
     On other non-Home pages, dim the Aurora to 35 % behind a `--panel` overlay.
  4. Raise the "AI help uses ChatGPT", segmented-inactive and placeholder text to the `fg-3` token
     (≥ 3:1) on an opaque surface.
  5. Replace the 17 `Sparkle` icons with `Wand2` or a text label.
- **Verify:**
  - Extend `tests/e2e/design.mjs` with the audit's measurement: after clicking Projects,
    `document.getAnimations()` on `::view-transition` settles in under 250 ms; after a Ctrl+1 key
    press, 0 view-transition animations; each page's `h1` `textContent` equals its title right after
    navigation.
  - Screenshots of Finances, Settings and Editor in both themes.
- **Size:** M.

### U14. Editor layout fixes at real window sizes
- **Area:** timeline, preview and UI.
- **Why:** the owner works in this screen all day. Clipped tabs, covered clips and a cramped QA
  column cost time on every revision.
- **Evidence:** B9, B10, B16. Toaster `position="bottom-center"` in `src/renderer/src/main.tsx:166`.
- **Files:** `src/renderer/src/main.tsx`, `src/renderer/src/workspace/left.tsx`,
  `src/renderer/src/workspace/agent.tsx`, `src/renderer/src/workspace/qa.tsx`,
  `src/renderer/src/shell.tsx`, `tests/e2e/design.mjs`.
- **Change:**
  1. In the workspace, toasts go `top-center` with an offset below the header, or `bottom-right`
     inside the agent column. Elsewhere they stay bottom-centre.
  2. Left tabs: below 1280 px, use icons with tooltips (Assets, Scenes, Brief, Parameters).
  3. Quick-edit chips: a horizontal scroll area with fade edges, plus a "More…" menu after 4 chips.
  4. Agent header: editor name `min-w-[6ch]`, and the model label hides first.
  5. QA: below 1400 px, the three columns become two (Automatic + Issues; Checklist under them).
  6. Sidebar: the New video button sits outside the scroll region, so it never clips at 700 px
     height.
- **Verify:** `design.mjs` takes screenshots at 1100×700, 1280×800 and 1600×940 and asserts:
  - the Parameters tab is fully visible (`boundingBox` width ≥ text width) or has an `aria-label`;
  - no `[data-sonner-toast]` overlaps `[data-testid="timeline"]` after a clip move;
  - the New video button's top is at least 0 inside the sidebar.
- **Size:** M.

### U15. Keep the last frame on screen while the preview reloads after a timeline edit
- **Area:** timeline and preview.
- **Why:** every move or trim blanks the preview for ~1.4 s (B11), so the owner loses the frame they
  were judging.
- **Evidence:** `76-after-drag` shows "Loading composition" on a black stage.
- **Files:** `src/renderer/src/workspace/preview.tsx`.
- **Change:**
  1. Before reloading, draw the current player frame into an `<img>` overlay. Use the player's
     `currentTime` and the existing `frames.capture` channel, or a cached poster of the last capture.
  2. Keep the overlay until the player emits ready.
  3. Restore `currentTime` after reload.
- **Verify:** e2e step in `tests/e2e/improvements.mjs`: drag a clip, then within 300 ms assert the
  overlay `img` is visible and the stage is not blank (sample the screenshot's centre pixel ≠ the
  stage colour). After ready, the player time equals the time before.
- **Size:** S.

### U16. Atomic file writes and a backup that runs while the app stays open
- **Area:** reliability.
- **Why:** a crash or power cut mid-write can empty STORYBOARD.md, QA.md or a composition written by
  Parameters. An app left open for a week makes one backup.
- **Evidence:** 47 `writeFileSync` calls in `src/main`, no temp-and-rename. The backup runs only at
  start (`src/main/index.ts:168`).
- **Files:** `src/main/paths.ts` (add `writeFileAtomic(path, data)`: write `path.tmp-<pid>`, `fsync`,
  `renameSync`), `src/main/studio.ts`, `src/main/context.ts`, `src/main/parameters.ts`,
  `src/main/projects.ts`, `src/main/business.ts`, `src/main/index.ts`, `tests/unit.test.ts`.
- **Change:**
  1. Replace `writeFileSync` with `writeFileAtomic` for every project or user document.
  2. Logs and caches stay as they are.
  3. Add `setInterval(() => db.backup(dirs.backups, keep), 60 * 60_000)` next to the reminders timer.
     `backup` is already idempotent per day.
- **Verify:**
  - Unit test: `writeFileAtomic` leaves the old content when the write throws (mock `writeFileSync`
    to throw after `open`).
  - `node tests/e2e/phase4.mjs` "Back up now" still passes.
  - Code check: `grep -n writeFileSync src/main/studio.ts` gives 0.
- **Size:** S.

### U17. Validate every IPC input with Zod
- **Area:** reliability and security.
- **Why:** ARCHITECTURE.md says inputs are validated, but some handlers trust the renderer (B3). A bad
  call becomes an unclear `TypeError` in the log instead of a clear message.
- **Evidence:** B3. `'projects.import': ({ dir }) => projects.import(dir)`, and similar
  `({ projectId })` handlers in `src/main/ipc.ts` that pass straight to services.
- **Files:** `src/main/ipc.ts`, `src/shared/types.ts` (export the schemas), new `tests/ipc.test.ts`.
- **Change:**
  1. Wrap each handler in `handle(schema, fn)`, so `projectId` is `z.string().uuid()`, paths are
     `z.string().min(1).max(1000)` and so on.
  2. The `studio:invoke` wrapper already turns `ZodError` into a message.
- **Verify:** `tests/ipc.test.ts` builds the handler map with stub services and calls every channel
  with `{}`. Each must reject with a ZodError or a handled error, never a `TypeError`.
- **Size:** M.

### U18. Store data-folder paths relatively; never show a broken image
- **Area:** reliability (moving drives, restoring backups).
- **Why:** the owner keeps data on `E:`. A restore or a drive change breaks every portfolio thumbnail
  (B4), and portfolio pieces are what win replies.
- **Evidence:** a record holds `"thumbnail":"E:\\Made Studio\\.e2e\\phase3\\data\\portfolio\\…\\thumb.png"`;
  the msmedia handler returns 403.
- **Files:** `src/main/business.ts` (save relative to `dirs.data`, resolve on read; migrate absolute
  paths inside the data dir on load), `src/renderer/src/pages/portfolio.tsx` (an `onError` fallback
  to the cover style used for empty pieces), `tests/phase3.test.ts`.
- **Change:**
  1. `portfolio.thumbnail` and `preview` are stored as `portfolio/<id>/thumb.png`.
  2. Reading resolves against the current data dir.
  3. Old absolute values under any `…\data\portfolio\` segment are rewritten once.
- **Verify:**
  - Unit test: save, move the temp data dir, read again, and the URL resolves.
  - Rerun this audit's copy-the-data-folder step: no 403 in the console, and the Portfolio screenshot
    shows the cover.
- **Size:** S.

### U19. Small main-process hardening
- **Area:** reliability.
- **Why:** each of these can leave the app stuck or busy.
- **Evidence:** see "Main-process reliability review" above and B6.
- **Files:** `src/main/agents/runner.ts`, `src/main/index.ts`, `src/main/render.ts`,
  `src/main/hyperframes.ts`, `tests/unit.test.ts`.
- **Change:**
  1. In `AgentRunner.start`, wrap everything after `locks.acquire` in `try { … } catch (e) { release(); this.running.delete(id); throw e }`.
  2. `render-process-gone`: reload at most 3 times in 60 s, then show a native dialog.
  3. Render log: one `createWriteStream` per job instead of `appendFileSync` per line. Throttle
     `save()` progress writes to one every 250 ms.
  4. On `before-quit`, end HyperFrames warm-check daemons started under our environment, by reading
     the warm directory's pid files under `%LOCALAPPDATA%\hyperframes\warm` (confirm the file format
     against `node_modules/hyperframes/dist/chunk-6MGOGMA5.js`). If that is not possible, pass
     `--no-warm` to the last check before quit.
- **Verify:**
  - Unit test: `start()` with a DB whose `run` throws leaves `locks.get(projectId) === null`.
  - Unit test: the render progress throttle.
  - After `node tests/e2e/smoke.mjs`, no `warmCheck.js` process tied to `.e2e` remains (PowerShell
    `Get-CimInstance Win32_Process`).
- **Size:** S.

### U20. Faster start: split the 2.38 MB main chunk
- **Area:** speed.
- **Why:** the main chunk carries the player, the graph (d3-force), the Home constellation and the
  business dialogs on every start. Start-up is fine today (~2.6 s) but grows with each feature.
- **Evidence:** build output `index-*.js 2,375.93 kB`. Vite's warning that `pages/editors.tsx` is
  both static and dynamic. `import '@hyperframes/player'` at the top of `src/renderer/src/main.tsx`.
- **Files:** `src/renderer/src/main.tsx`, `src/renderer/src/pages/home.tsx`,
  `src/renderer/src/workspace/preview.tsx`, `electron.vite.config.ts`.
- **Change:**
  1. Import the player inside `preview.tsx` via `await import('@hyperframes/player')`.
  2. Lazy-load `GraphView`, `Constellation` and `BusinessDialogs`.
  3. Import `EditorsPage` only dynamically: move the shared bits to `editors.tsx`.
  4. Add `build.rollupOptions.output.manualChunks` for `d3-force` and `gsap`.
- **Verify:**
  - `npm run build`: main chunk under 1.2 MB and no mixed-import warning.
  - `node tests/e2e/startup.mjs`: report before and after.
  - `node tests/e2e/smoke.mjs` passes.
- **Size:** M.

### U21. Timeline readability with many tracks
- **Area:** timeline.
- **Why:** on longer client videos (podcast cutdowns, hero plus cutdowns) all rows sit under one
  "Graphics" header, and clips at the fit-to-window zoom are unlabelled slivers (`74-many-clips`). It
  is hard to point at "the third caption on track 2".
- **Evidence:** a 454-clip, 6-track composition shows a single "Graphics" lane label for 6 rows.
  Performance is fine (62–75 fps), so this is only about labels and layout.
- **Files:** `src/renderer/src/workspace/timeline.tsx`, `src/shared/types.ts`
  (`TimelineClip.trackIndex` is already there).
- **Change:**
  1. Group rows by `trackIndex` and give each row its own header: "Graphics 1…n", "Video",
     "Audio".
  2. Clips narrower than 28 px show no text but get a `title` tooltip.
  3. Add "Zoom to selection" (`Shift+Z`) to the timeline menu and the command menu.
- **Verify:**
  - Rerun the audit's 454-clip import (`.e2e/audit-many`) in `tests/e2e/improvements.mjs`: 6 row
    headers present, and zoom-to-selection changes the ruler span.
  - fps during zoom stays ≥ 55 using the audit's `requestAnimationFrame` counter.
- **Size:** M.

---

## 3. Suggested order of work
1. **Quality loop:** U2 → U1 → U6 → U11 → U7. These change what Claude knows and what gets fixed
   before you see it.
2. **Money:** U3 → U4 → U12 → U9.
3. **Production speed:** U5 → U8 → U10.
4. **Daily feel:** U13 → U14 → U15 → U21.
5. **Safety:** U16 → U18 → U19 → U17 → U20.

## 4. Not verifiable offline (needs a live Claude or ChatGPT run)
- The end-to-end effect of U1, U2, U5, U6, U7 and U11 on the quality of a real Claude edit. Their
  parsers, prompts and decisions are unit-tested, but the edit itself needs `quality.mjs --live` or a
  real client video.
- No item needs a paid service.

## 5. How the audit was run (to repeat it)
- Data: copies of `.e2e/phase3` into `.e2e/audit`, with project folders repointed.
- Media generated locally:
  - Windows SAPI speech muxed over `testsrc2` (28 s, 1080×1920);
  - a 120 bpm `aevalsrc` bed;
  - a 454-clip, 6-track, 120 s composition built from `examples/made-by-ollie-ident`.
- Drivers (throwaway, kept outside the repo):
  - `audit.mjs`: every page at 1600×940, 1100×700 and in the light theme;
  - `audit2.mjs`: page timings, editor with footage, path, annotate;
  - `audit3.mjs`: view-transition cost, idle CPU, footage log, 454-clip timeline, drag, check timings.
- All three import `tests/e2e/harness.mjs` by absolute path.
- Screenshots looked at:
  - `.e2e/shots/03-workspace.png` and `04-home.png`;
  - the scratchpad `shots/` folder, files `01`–`17`, `20`–`23`, `30`–`35`, `40`–`42`, `50`–`57`
    and `70`–`76`.
