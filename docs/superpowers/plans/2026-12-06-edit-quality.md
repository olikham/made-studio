# Edit quality (review loop, beat map, platform checks) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fewer weak edits reach Ollie: Made Studio shows each edit's review frames and sends one fix round when the editor skipped its review; music beats appear on the timeline and in the context; checks follow the project's platform and renders are checked for loudness and single-frame flashes.

**Architecture:** Pure logic (parsers, decisions, copy) lives in `src/shared/` and is unit-tested against real CLI output captured in `tests/fixtures/hf/`. `src/main/` wraps the HyperFrames CLI (`snapshot --review`, `audio`, `measure cuts`, `check` flags) and wires results into the agent runner, IPC and render verification. The renderer shows review sheets in the agent panel, a beat lane on the timeline and render findings in the QA tab.

**Tech Stack:** Electron + React 19 + zustand, TypeScript, zod, vitest, HyperFrames CLI 0.9.106 (pinned, run via `hf()` in `src/main/hyperframes.ts`), Playwright-core E2E scripts in `tests/e2e/`.

**Spec:** `docs/superpowers/specs/2026-12-06-edit-quality-design.md`

## Global Constraints
- Never call `hyperframes audio` with `--quality best` (uploads to HeyGen). Always `--quality local`.
- At most one automatic review round per run. Setting `automation.reviewRound`, default `true`.
- Loudness target −14 LUFS integrated, warn outside −16…−12; true peak warns above −1 dBTP.
- Loudness, true peak and flash findings are `warn`, never `fail` (a `fail` blocks delivery).
- Music clip = longest audio clip on the timeline with length ≥ 5 s.
- `check` flags: `--safe-zone=<tiktok|reels|shorts>` for those platforms, else `--safe-zone=standard`; plus `--at-transitions --max-transition-samples=24`.
- Beat times in PROJECT_CONTEXT.md: at most 200, two decimals.
- Review output folder: `.studio/review/<sessionId>/<round>` inside the project. Paths stored project-relative with `/`.
- UI follows the `made-studio-design` skill; copy is plain British English, sentence case.

## Review Focus
1. **Settings saved before this change** (an `automation` row without `reviewRound`) must still load, with `reviewRound: true`, and must not reset the other automation switches. Test in Task 2.
2. **Snapshot fails** (no browser, timeout, empty contact sheet list) → a `review` event with `error`, no round, run still ends `completed`. Test in Task 1 (parser on a failed envelope) and Task 2 (`decideRound` with no images).
3. **User presses Stop during the review round** → the round is killed and the session ends `cancelled`, not `failed`. Test in Task 2.
4. **Project with no audio, or only short sound effects** → no beat map, no lane, no context section, no error toast. Test in Task 4.
5. **Music file replaced or clip moved** → the cached beat map is recomputed, not served stale. Test in Task 4.

---

### Task 1: Review-loop logic (pure)

**Files:**
- Create: `src/shared/review.ts`
- Modify: `src/shared/types.ts` (AgentEvent union, line ~148)
- Test: `tests/quality.test.ts` (new; same `vi.mock('electron')` header as `tests/improvements.test.ts`)

**Interfaces:**
- Produces:
  - `AgentEvent` gains `| { t: 'review'; round: number; images: string[]; reviewedByEditor: boolean; error?: string }`
  - `parseReview(json: unknown, projectDir: string): { images: string[]; error: string | null }` — images = `contactSheets` made project-relative with `/`; `ok !== true` or no sheets → `error` set, `images: []`.
  - `reviewedByEditor(events: AgentEvent[]): boolean` — true iff a `tool` event with `name` `Bash` or `PowerShell`, `status: 'ok'`, and `summary` containing both `hyperframes snapshot` and `--review`.
  - `decideRound(o: { agent: 'claude' | 'codex'; reviewed: boolean; enabled: boolean; images: string[]; cancelled: boolean }): boolean` — true iff `enabled && !cancelled && images.length > 0 && (agent === 'codex' || !reviewed)`.
  - `reviewPrompt(images: string[], agent: 'claude' | 'codex'): string` — fixed copy below; for `claude` it lists the images as files to open; for `codex` it says the images are attached.

Fixed copy for `reviewPrompt` (claude variant shown; codex replaces the file list with "The review images are attached."):
```
Made Studio took the review frames of your edit. Open each image below and study it against the quality bar in CLAUDE.md / AGENTS.md, PROJECT_CONTEXT.md and studio/DIRECTION.md: hook, hierarchy, readability and hold time, safe areas, clipping and overlap, contrast, motion, the ending. Fix what fails with the smallest change that fully solves it. If nothing fails, change nothing and say so. Reply with what you checked and what you changed.
Review images (project-relative):
  - <path>
```

- [ ] **Step 1: Write failing tests** in `tests/quality.test.ts`, `describe('review loop')`:
  - `parseReview(fixture('snapshot-review.json'), <its outputDir's parent>)` → `images` has 3 entries ending `review-beats.jpg`, `review-seam-01.jpg`, `review-phone.jpg`, none containing `\`, `error === null`. (Load with `readFileSync('tests/fixtures/hf/snapshot-review.json')`; use `dirname(json.outputDir)` as `projectDir`, so images start with `ident-review/`.)
  - `parseReview({ ok: false, error: 'Chrome not found' }, 'X')` → `{ images: [], error: 'Chrome not found' }`; `parseReview(null, 'X').error` is a non-empty string.
  - `reviewedByEditor` true for `{ t:'tool', id:'1', name:'Bash', summary:'hyperframes snapshot --review', status:'ok' }`; false when status `error`, false for `hyperframes snapshot --frames 5`, false for `Read` of `review-beats.jpg` alone.
  - `decideRound` table: claude reviewed → false; claude skipped → true; codex reviewed → true; enabled false → false; images empty → false; cancelled → false.
  - `reviewPrompt(['a/b.jpg'], 'claude')` contains `  - a/b.jpg` and `If nothing fails, change nothing`; codex variant contains `attached` and not `a/b.jpg`.
- [ ] **Step 2: Run** `npx vitest run tests/quality.test.ts` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `src/shared/review.ts` with the four functions and add the `review` member to `AgentEvent`. `mergeEvent` needs no change (review events have no `id`).
- [ ] **Step 4: Run** `npx vitest run tests/quality.test.ts` and `npm run typecheck` — Expected: PASS, no type errors.
- [ ] **Step 5: Commit** `feat: review-loop decisions and parsers`

### Task 2: Review loop in the agent runner

**Files:**
- Modify: `src/main/hyperframes.ts` (add `reviewSnapshot`)
- Modify: `src/main/agents/runner.ts` (`execute`, lines ~212–281)
- Modify: `src/shared/types.ts` (`Automation`: add `reviewRound: boolean`)
- Modify: `src/main/settings.ts:57` (schema) and `:104` (default)
- Test: `tests/quality.test.ts`

**Interfaces:**
- Consumes: `parseReview`, `reviewedByEditor`, `decideRound`, `reviewPrompt` (Task 1).
- Produces:
  - `reviewSnapshot(dir: string, sessionId: string, round: number): Promise<{ images: string[]; error: string | null }>` — runs `hf(['snapshot', dir, '--review', '--json', '--output', <dir>/.studio/review/<sessionId>/<round>], { timeoutMs: 300_000 })`, `extractJson`, `parseReview`.
  - `Automation.reviewRound: boolean`; settings schema field `reviewRound: z.boolean().default(true)`.

Runner flow inside `execute`, after the first `run(...)` and its after-checkpoint/`files` event, only when `edited && EDITS.includes(req.role)`:
1. Collect the run's events (wrap `emit` at the top of `execute` to push non-live events into a local array).
2. `emit({ t:'status', text:'Taking the review frames' })`; `r = await reviewSnapshot(dir, sessionId, 1)`; `reviewed = agent === 'claude' && reviewedByEditor(events)`; emit `{ t:'review', round:1, images:r.images, reviewedByEditor: reviewed, error: r.error ?? undefined }`.
3. If `decideRound({ agent, reviewed, enabled: settings.automation.reviewRound, images: r.images, cancelled: entry.cancelled })`: emit status `Sending a review round to <editor>`, run the same command again with `resume = parser.state.nativeId`, a fresh parser on the same `emit`, input `reviewPrompt(r.images, agent)`, Codex `images` = the sheets via `within(dir, …)`. Then checkpoint `"<editor> review round: <req.text>"`, emit `files`, take frames again as round 2 and emit its `review` event (`reviewedByEditor: true`).
4. Round failure sets `status = 'failed'` only if the first run had completed and the round's parser failed; `entry.cancelled` → `'cancelled'`.
5. Existing check-after-edit runs last, unchanged in position.

- [ ] **Step 1: Write failing tests** (`describe('settings migration')`): build a `SettingsStore` on an in-memory test DB the way `tests/improvements.test.ts` / `tests/unit.test.ts` construct one; insert row `automation` = `{"checkAfterEdit":false,"draftRender":true,"briefFile":true,"reminders":true}`; expect `get().automation` to equal that object plus `reviewRound: true` (so `checkAfterEdit` stays `false`).
- [ ] **Step 2: Run** `npx vitest run tests/quality.test.ts` — Expected: FAIL (`reviewRound` undefined, or whole object reset).
- [ ] **Step 3: Implement** the schema default, `Automation` field, default value, and `reviewSnapshot`.
- [ ] **Step 4: Run** the tests — Expected: PASS.
- [ ] **Step 5: Implement** the runner flow above. Factor the existing single `run(command…)` call into a local `invoke(input: string, resume: string | null, images: string[])` returning `{ result, parser }` so both passes share it; the Stop button keeps working because `invoke` sets `entry.child` in `onSpawn`.
- [ ] **Step 6: Live check (manual, one run).** `npm run build`, start the app, import `examples/made-by-ollie-ident`, ask a ChatGPT editor (role Editor) to "make the headline 10% larger". Expected in the conversation: status "Taking the review frames", a review event with 3 images, status "Sending a review round", a second files list, a round-2 review event, then validation. Press Stop during a second test's round → session shows Cancelled. Record the outcome in STATUS.md in Task 7.
- [ ] **Step 7: Run** `npm run typecheck && npx vitest run` — Expected: all pass.
- [ ] **Step 8: Commit** `feat: review frames and a fix round after edits`

### Task 3: Review frames in the agent panel, and the setting

**Files:**
- Modify: `src/renderer/src/workspace/agent.tsx` (session event list ~line 82–120; `fixIssues` neighbour ~236)
- Modify: `src/renderer/src/pages/settings.tsx:105` (new Switch after "Check the composition…")
- Test: `tests/e2e/quality.mjs` (new; follow `tests/e2e/improvements.mjs` harness usage)

**Interfaces:**
- Consumes: `review` AgentEvent (Task 1), `reviewPrompt` (Task 1), `Automation.reviewRound` (Task 2).
- Produces: `data-testid="review-sheets"` container; each thumbnail `data-testid="review-sheet"`; button "Send back to fix" `data-testid="review-fix"`.

UI: render a `review` event as a labelled row — "Editor reviewed its frames" / "Review round sent: the editor had not looked at its frames" / round 2: "Frames after the review round" / error: "Review frames could not be taken: <error>" — and a strip of thumbnails (`mediaUrl` via the existing project file URL helper used for attachments' `url`), click opens the image large in the existing image preview/dialog component used for attachments (reuse, do not add a new lightbox). "Send back to fix" only on the latest review event of the latest session, disabled while busy; it calls `submit(request(reviewPrompt(images, agent), { role:'revision', resume:true, time:null, range:null, attachments: images }), false)`.

Setting: `<Switch checked={s.automation.reviewRound} … label="Send a fix round when an editor skips its review" hint="Made Studio always takes the review frames after an edit. When Claude did not look at its own, or the editor is ChatGPT, it sends them back once to fix." />`

- [ ] **Step 1: Write failing E2E** `tests/e2e/quality.mjs` test "review sheets render": seed a session row with events `[user, files, { t:'review', round:1, images:[3 real jpgs copied into the project's .studio/review/x/1], reviewedByEditor:false }, end]` the way `improvements.mjs` seeds data (direct DB insert through the harness), open the project, expect 3 `review-sheet` images loaded (`naturalWidth > 0`), the "Review round sent" label, and `review-fix` enabled. Second test: Settings › Automation shows the new switch, toggling it persists across reload.
- [ ] **Step 2: Run** `npm run build && node tests/e2e/quality.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement** the event row, button and Switch.
- [ ] **Step 4: Run** `npm run build && node tests/e2e/quality.mjs` — Expected: PASS, no console errors.
- [ ] **Step 5: Commit** `feat: review frames in the conversation, with send back to fix`

### Task 4: Beat map (detection, cache, IPC, context)

**Files:**
- Create: `src/shared/beats.ts`, `src/main/beats.ts`
- Modify: `src/shared/types.ts` (Api map: `'beats.get'`), `src/main/ipc.ts` (handler), `src/main/context.ts` (section), `src/main/agents/runner.ts` (`refreshContext` passes `beats`)
- Test: `tests/quality.test.ts`

**Interfaces:**
- Produces:
  - `interface BeatMap { file: string; bpm: number | null; beats: number[]; downbeats: number[] }` (in `src/shared/beats.ts`, exported via types if the Api map needs it)
  - `musicClip(t: Timeline): TimelineClip | null` — clips with `tag === 'audio'`, `src` set, `end - start >= 5`; longest wins.
  - `parseAudioBeats(json: unknown, offset: number): Omit<BeatMap,'file'> | null` — reads `items[0].beats.times`, `items[0].downbeats.times`, `items[0].bpm.value`; adds `offset` to every time; rounds to 3 decimals; null when no beats.
  - `beatsSection(map: BeatMap | null): string` — `''` for null; else `## Music beats\n- File: …\n- Tempo: 120 bpm\n- Downbeats (s): 0.51, 2.51, …\n- Beats (s): …` with beats capped at 200 and two decimals.
  - `beatKey(clip: TimelineClip, stat: { size: number; mtimeMs: number }): string` — `${src}|${size}|${mtimeMs}|${start}|${end}`.
  - main: `beatMap(dir: string, t: Timeline | null): Promise<BeatMap | null>` — `musicClip`; resolve `src` against `dir`; read `.studio/beats.json` `{ key, map }`, return `map` when key matches; else run `hf(['audio', file, '--only', 'beats,downbeats,bpm', '--quality', 'local', '--json'])`, `parseAudioBeats(json, clip.start)` (file-time + clip start; first verify in Step 3 whether the clip has a trim offset attribute such as `data-media-start` and subtract it if present), write the cache, return.
  - IPC `'beats.get': [{ projectId: string }, BeatMap | null]`.
  - `ContextInput.beats?: BeatMap | null`, rendered after "Current scene structure".

- [ ] **Step 1: Write failing tests** (`describe('beat map')`):
  - `parseAudioBeats(fixture('audio-click.json'), 2)` → `bpm 120`, `beats[0] === 2.055`, `downbeats` equal `[2.505, 4.505, 6.505, 8.505]`.
  - `parseAudioBeats({ items: [{ beats: { times: [] } }] }, 0)` → null.
  - `musicClip`: timeline with a 1.2 s audio sfx and a 12 s audio track → the 12 s one; only the sfx → null; no audio → null.
  - `beatsSection(null) === ''`; with 250 beats → exactly 200 listed; contains `Tempo: 120 bpm`.
  - `beatKey` differs when `mtimeMs` or `start` changes.
- [ ] **Step 2: Run** `npx vitest run tests/quality.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `src/shared/beats.ts`, then `src/main/beats.ts`, IPC handler, context section and runner wiring (`refreshContext` awaits `beatMap(project.dir, line).catch(() => null)`).
- [ ] **Step 4: Run** tests and typecheck — Expected: PASS.
- [ ] **Step 5: Live check:** copy `examples/made-by-ollie-ident` to the scratchpad, add the 8 s click track (`ffmpeg … beat.wav` as in the fixture) as an `<audio>` clip at `data-start="1"`, call `beatMap` through a tiny `node --import tsx` script or the built app's `beats.get` → beats start near 1.055. Then touch the wav (new mtime) → recomputed.
- [ ] **Step 6: Commit** `feat: beat map for music, cached, in project context`

### Task 5: Beat lane and beat snapping on the timeline

**Files:**
- Modify: `src/renderer/src/workspace/store.ts` (state `beats: BeatMap | null`, loaded in `refresh()` next to `markers.list`)
- Modify: `src/renderer/src/workspace/timeline.tsx` (lane near the markers render ~line 173; `snapPoints` ~line 111)
- Test: `tests/e2e/quality.mjs`

**Interfaces:**
- Consumes: IPC `beats.get`, `BeatMap` (Task 4).
- Produces: lane `data-testid="beat-lane"`, ticks `data-testid="beat"` with `data-downbeat="true|false"`.

Lane: a 6 px strip under the ruler; beat ticks 1 px wide at 35% opacity, downbeats full height at 70%, `pointer-events: none`, `aria-hidden`; the lane has a `Tip` "Music: <bpm> bpm, <n> beats (<file name>)". No lane when `beats` is null. `snapPoints` appends `beats.beats` (downbeats are a subset). Loading is fire-and-forget like markers; a failure is silent (logged in main), never a toast.

- [ ] **Step 1: Write failing E2E** "beat lane": project fixture with the click track at `data-start="1"` → `beat-lane` visible, 16 `beat` ticks, 4 with `data-downbeat="true"`; dragging an editable clip's start to ~1.5 s with snapping on lands on 1.505 (read the clip's new start from the confirmation/undo toast or the timeline). Second: the example project without audio → no `beat-lane`, no error toast.
- [ ] **Step 2: Run** `npm run build && node tests/e2e/quality.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement** store field, lane and snapping.
- [ ] **Step 4: Run** — Expected: PASS, no console errors.
- [ ] **Step 5: Commit** `feat: beat lane and beat snapping on the timeline`

### Task 6: Platform-aware check and render loudness/flash checks

**Files:**
- Create: `src/shared/platform-checks.ts`
- Modify: `src/main/hyperframes.ts` (`validate(dir, platform)`), callers `src/main/agents/runner.ts:271`, `src/main/ipc.ts:223`
- Modify: `src/main/render.ts` (`verify`, `qualityChecks` call)
- Test: `tests/quality.test.ts`

**Interfaces:**
- Produces:
  - `checkArgs(platform: FormatId): string[]` → `['--safe-zone=tiktok' | 'reels' | 'shorts' | 'standard', '--at-transitions', '--max-transition-samples=24']`
  - `validate(dir: string, platform: FormatId): Promise<ValidationReport>` — appends `checkArgs(platform)`.
  - `loudnessItems(json: unknown): QaItem[] | null` — from `items[0].loudness`: `Loudness` (`lufsIntegrated`, warn outside −16…−12, detail `"-14.2 LUFS (target -14)"`), `True peak` (`truePeakDb`, warn above −1, detail `"-0.4 dBTP (limit -1)"`); null when loudness missing.
  - `flashItems(json: unknown): QaItem[] | null` — times from `not_cuts` with `kind === 'flash'` plus inner shots with `seconds < 2 / fps`; one item `Flashes`: `pass` "No single-frame flashes" or `warn` "Single-frame flash at 2.00s" (list up to 4 times); null when `ok !== true`.
  - In `verify`: run `hf(['audio', output, '--only', 'loudness', '--quality', 'local', '--json'])` and `hf(['measure', 'cuts', output, '--json'])` (each `.catch(() => null)`); when `loudnessItems` returns items, drop the volumedetect `Audio clipping` item and add them; append `flashItems` when non-null.

- [ ] **Step 1: Write failing tests** (`describe('platform checks')`):
  - `checkArgs('tiktok')[0] === '--safe-zone=tiktok'`; `checkArgs('youtube')[0] === '--safe-zone=standard'`; `custom` → standard; always includes `--max-transition-samples=24`.
  - `loudnessItems(fixture('audio-click.json'))` → Loudness `warn` (−30.1), True peak `pass` (−18.1); with `lufsIntegrated: -14.5, truePeakDb: -0.5` → Loudness `pass`, True peak `warn`; no item is ever `fail`.
  - `flashItems(fixture('measure-cuts-flash.json'))` → one `warn` whose detail contains `2.00s`; `{ ok:true, fps:30, not_cuts:[], shots:[{start:0,end:4,seconds:4}] }` → `pass`; `{ ok:false }` → null.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** `platform-checks.ts`, the `validate` signature with both callers passing `project.platform`, and `verify`.
- [ ] **Step 4: Run** `npx vitest run && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Live check:** render the example project at draft quality from the app; the render's QA list shows Loudness, True peak and Flashes rows. Run the check on a TikTok project and confirm the command line in the log includes `--safe-zone=tiktok`.
- [ ] **Step 6: Commit** `feat: platform safe zones in the check, loudness and flash checks on renders`

### Task 7: Render findings in the QA tab, docs, full verification

**Files:**
- Modify: `src/renderer/src/workspace/qa.tsx` (under "Latest render verification" row); the `qa.get` payload (`QaState.render`) gains `items: QaItem[]` (warn and fail only) — find where it is built with `grep -n "render:" src/main/studio.ts`
- Modify: `STATUS.md`, `docs/USER_GUIDE.md`
- Test: `tests/e2e/quality.mjs`

- [ ] **Step 1: Write failing E2E** "QA lists render findings": seed a completed render job whose `qa` has a `Loudness` warn, open QA tab → text "Loudness" and its detail visible under the render row.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the payload field and the list (small rows, warn icon colour as existing `Row`).
- [ ] **Step 4: Run** `npm run typecheck && npx vitest run && npm run build && node tests/e2e/quality.mjs && node tests/e2e/smoke.mjs && node tests/e2e/improvements.mjs` — Expected: all pass, no console errors.
- [ ] **Step 5: Docs:** STATUS.md new section "Edit quality: working" (review frames and fix round, beat map, platform checks, tests and the live-check results from Tasks 2, 4, 6); USER_GUIDE short sections for each; the setting in the Automation list.
- [ ] **Step 6: Commit** `feat: render findings in QA; docs for edit quality`
