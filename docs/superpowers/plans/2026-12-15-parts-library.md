# Parts Library (Stage 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Parts tab in Library where Ollie uploads references, keeps the pieces he wants, and Claude learns a reusable part from them that Ollie approves from two samples.

**Architecture:** Parts are folders of files under `library/parts`, like components; nothing is added to the database. Pure logic (records, prompts, answer reading, tracking maths, likeness) lives in `src/shared`. `src/main/parts/` holds the disk store, the upload step, measuring in a worker thread, a build loop (Claude writes, the app renders and compares, Claude corrects) and one persistent queue.

**Tech Stack:** Electron 45, electron-vite 6 (`?nodeWorker`), React 19, zod 4, vitest, HyperFrames CLI 0.9.106 through `hf()`, Claude Code CLI, FFmpeg, Playwright-core E2E.

**Spec:** `docs/superpowers/specs/2026-12-15-animation-library-storyboard-design.md`. This plan covers step 1 only: "Part 1", "Keeping it original", and their constraints and failures. The storyboard, shared look and fitting get their own plans. Working examples from the tests: `E:\Made Studio Data\parts-test` (`PART.md`, `like.py`, `A/`, `B/`, `codex-rebuild/`, `examples/`).

## Before Task 1
The repo holds a large set of uncommitted work that is not part of this plan. With Ollie's yes, commit it first, then work on a branch `parts-library`. Do not mix the two. Run `npm run typecheck` and `npm test` and record the result as the starting point.

## Global Constraints
- Splitting, rebuilding, learning and sample making use **Claude**, through a signed-in Claude editor and only with `settings.consent.claude`. Never ChatGPT.
- Measuring is local: no Python, no `--describe`, no cloud engine, no HeyGen "reverse".
- The section starts empty. The app never supplies parts or examples. Nothing becomes an example until Ollie accepts it.
- Up to **three** correction rounds per rebuild. Pass mark: `hyperframes diff` mean 0.92, p05 0.85, cell 0.75. The score alone never marks a rebuild good.
- One job at a time. The queue can be paused and stopped, survives a restart, and stops cleanly at a plan limit.
- Categories start as: Motion graphics, Text, Interface, Logo and endings, Backgrounds, Transitions. Deleting one moves its parts to **Uncategorised**.
- Deleting a part, example or upload goes to the Recycle Bin.
- References' photos, logos and wording stay with the example and never reach a sample.
- Example counts: 1 = "Close to its only example"; 2 to 4 = "Starting to vary"; 5 or more = "Well trained". Weaker examples do not count towards these numbers (planner's call).
- Files are written with `writeFileAtomic`; every id is a uuid checked with zod; every path goes through `within()`.
- Screens follow the `made-studio-design` skill. Copy is plain British English, with no jargon such as SSIM, easing or composition.

## Review Focus
1. **Claude's answer is junk, or names times outside the clip or a part that does not exist.** The upload, example or part stays as it was, with a clear reason and Try again. (Tasks 1, 4)
2. **The app closes, crashes or hits a plan limit mid-rebuild.** On return the example is waiting again, finished ones are kept, and the queue says when it will carry on. (Task 7)
3. **An odd source: HEVC, portrait, 60 fps, variable frame rate, no movement, or a 0.3s piece.** It plays in review and measures without crashing, or is refused with a reason. (Tasks 1, 3, 4)
4. **Ollie deletes or moves an example or part while it is being worked on.** The job stops, nothing is recreated on disk, and the next job starts. (Tasks 2, 7)
5. **New examples, or a note, on an approved part.** The approved version stays usable until the new samples are approved. (Task 2)

## File structure
| File | Responsibility |
|---|---|
| `src/shared/parts.ts` | Record types and schemas, levels, ranges, next-job choice |
| `src/shared/parts-prompts.ts` | Prompts and reading of Claude's answers |
| `src/shared/track.ts` | Pure maths: frame-to-frame camera, following a patch, sharpness |
| `src/shared/likeness.ts` | Pure: signature of a clip, how close two are |
| `src/main/agents/claude-run.ts` | One-off Claude runs: look only, or build in one folder |
| `src/main/parts/store.ts` | Everything on disk under `library/parts` |
| `src/main/parts/intake.ts` | Upload, working copy, pieces, accepting |
| `src/main/parts/measure.ts`, `measure-worker.ts` | Measuring one clip |
| `src/main/parts/build.ts` | Rebuild, learn, sample and compare |
| `src/main/parts/trainer.ts` | The queue |
| `src/renderer/src/pages/parts.tsx`, `part-detail.tsx`, `part-review.tsx` | The three screens |

On disk:
```
library/parts/
  library.json     categories, queue { paused, reason, resumeAt }
  uploads/<id>/    upload.json  source.mp4  study/
  items/<id>/      part.json
    examples/<id>/ clip.mp4  poster.jpg  measure.json  study/  rebuild/  compare/
    versions/<id>/ learnt.json  LEARNT.md  samples/1/  samples/2/   (each: index.html, assets/, sample.mp4)
```

---

### Task 1: Records, levels and ranges (pure)
**Files:** Create `src/shared/parts.ts`; Test `tests/parts.test.ts`

**Interfaces — Produces:**
```ts
export const START_CATEGORIES: string[]; export const UNCATEGORISED = 'Uncategorised'
export interface Box { x: number; y: number; w: number; h: number }  // source pixels
export interface Piece { id: string; start: number; end: number; what: string; partId: string | null; newPart: { name: string; category: string } | null; state: 'open' | 'accepted' | 'rejected' }
export interface Upload { id: string; name: string; at: string; status: 'reading' | 'review' | 'failed'; error: string; duration: number; width: number; height: number; fps: number; pieces: Piece[] }
export type ExampleStatus = 'waiting' | 'measuring' | 'rebuilding' | 'good' | 'weak' | 'failed'
export interface Move { name: string; value: number; unit: 's' | 'frames' | 'x' | 'px' | '%' | 'chars/s' | 'deg' }
export interface PartExample { id: string; from: string; what: string; duration: number; width: number; height: number; fps: number; status: ExampleStatus; reason: string; score: number | null; moves: Move[]; fontNote: string; acceptedAt: string }
export interface Range { name: string; unit: Move['unit']; low: number; high: number; typical: number }
export interface Learnt { always: string[]; options: { moment: string; ways: string[] }[]; quality: string[]; ranges: Range[]; slots: { name: string; kind: 'text' | 'image' | 'logo'; min: number; max: number }[]; length: { low: number; high: number }; starts: string[]; ends: string[] }
export interface PartVersion { id: string; at: string; learnt: Learnt; exampleIds: string[]; samples: { name: string; idea: string; close: string | null }[] }
export interface Part { id: string; name: string; category: string; createdAt: string; examples: PartExample[]; notes: { at: string; text: string }[]; approved: PartVersion | null; draft: PartVersion | null; stale: boolean; error: string }
export interface PartsQueue { paused: boolean; reason: '' | 'user' | 'limit'; resumeAt: string | null }
export type Job = { kind: 'example'; partId: string; exampleId: string } | { kind: 'learn'; partId: string }
```
Also `pieceSchema`, `partSchema`, `uploadSchema` (every field has a default, so older files keep loading) and:
- `clampPiece(p: Piece, duration: number, fps: number): Piece | null`
- `rangesFrom(examples: PartExample[], sources: Record<string, { exampleId: string; name: string }[]>): Range[]`
- `level(part: Part): { count: number; label: string }`
- `nextJob(parts: Part[]): Job | null`
- `shapes(part: Part): ('landscape' | 'square' | 'portrait')[]`

`stale` means "learn again". It is set when an example finishes or is removed, and when a note is added.

- [ ] **Step 1: Write the failing tests**
```ts
it('snaps a piece to frames inside the clip, and refuses one under 0.5s, over 20s or without real times', () => {
  expect(clampPiece(piece({ start: 1.01, end: 4.99 }), 4.5, 30)).toMatchObject({ start: 1, end: 4.5 })
  for (const bad of [{ start: 1, end: 1.3 }, { start: 0, end: 25 }, { start: NaN, end: 2 }]) expect(clampPiece(piece(bad), 30, 30)).toBeNull()
})
it('takes ranges from the examples’ own numbers, and a weak example never widens one', () => {
  const examples = [ex('a', 'good', [m('settle', 0.5)]), ex('b', 'good', [m('settling', 0.8)]), ex('c', 'weak', [m('settle', 3)])]
  expect(rangesFrom(examples, { 'Camera settle': [{ exampleId: 'a', name: 'settle' }, { exampleId: 'b', name: 'settling' }, { exampleId: 'c', name: 'settle' }, { exampleId: 'zz', name: 'x' }] }))
    .toEqual([{ name: 'Camera settle', unit: 's', low: 0.5, high: 0.8, typical: 0.65 }])
  expect(rangesFrom(examples, { Invented: [{ exampleId: 'zz', name: 'x' }] })).toEqual([])
})
it('says how well trained a part is, counting only good examples', () => {
  expect([0, 1, 2, 4, 5].map((n) => level(partWith(n, 'good')).label)).toEqual(['Nothing learnt yet', 'Close to its only example', 'Starting to vary', 'Starting to vary', 'Well trained'])
  expect(level(partWith(6, 'weak')).count).toBe(0)
})
it('does waiting examples oldest first, and learns once none of that part are left', () => {
  expect(nextJob([part({ stale: true, examples: [ex('late', 'waiting', [], '2026-12-02'), ex('early', 'waiting', [], '2026-12-01')] })])).toMatchObject({ kind: 'example', exampleId: 'early' })
  expect(nextJob([part({ stale: true, examples: [ex('a', 'good')] })])).toMatchObject({ kind: 'learn' })
  expect(nextJob([part({ stale: true, examples: [ex('a', 'failed')] })])).toBeNull()
  expect(nextJob([part({ stale: true, error: 'No answer', examples: [ex('a', 'good')] })])).toBeNull()
})
it('loads a part saved with fields missing', () => expect(partSchema.parse({ id: ID, name: 'X' })).toMatchObject({ category: 'Uncategorised', examples: [], approved: null, stale: false }))
```
- [ ] **Step 2:** `npx vitest run tests/parts.test.ts` → FAIL, module not found.
- [ ] **Step 3:** Implement `src/shared/parts.ts`. In `rangesFrom`, a range uses the first good example's unit and drops values in other units; weak examples set a range only when there is no good one; `typical` is the median.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** Commit `feat(parts): records, ranges and what to do next`.

### Task 2: Parts on disk
**Files:** Create `src/main/parts/store.ts`; Modify `src/main/env.ts` (`parts: join(dataDir, 'library', 'parts')` in `dirs`), `src/main/index.ts` (`dirs.parts` in the `serveMedia` roots); Test `tests/parts-store.test.ts` (sandbox set up as in `tests/style.test.ts`)

**Interfaces — Consumes:** Task 1 types. **Produces:** `class PartsStore(trash: (path: string) => Promise<void>, changed: () => void)` with
- `categories(): string[]`, `setCategories(next: { from: string | null; to: string | null }): string[]` (from null adds, to null deletes)
- `queue(): PartsQueue`, `setQueue(q: PartsQueue): void`
- `list(): Part[]`, `get(id): Part`, `create(name, category): Part`, `update(id, patch: { name?: string; category?: string }): Part`, `remove(id): Promise<void>`
- `patch(id, change: Partial<Part>): Part | null`, `addExample(partId, e: PartExample): Part`, `patchExample(partId, exampleId, change: Partial<PartExample>): Part | null` (both patches return null when it is gone)
- `moveExample(exampleId, from, to): void`, `removeExample(partId, exampleId): Promise<Part>`
- `addNote(id, text): Part`, `setDraft(id, v: PartVersion): Part | null`, `approve(id): Part`
- `uploads(): Upload[]`, `upload(id): Upload`, `writeUpload(u: Upload): void`, `removeUpload(id): Promise<void>`
- `folder(partId)`, `exampleFolder(partId, exampleId)`, `versionFolder(partId, versionId)`, `uploadFolder(id)`: all `string`

- [ ] **Step 1: Write the failing tests**
```ts
it('renaming a category carries its parts, deleting it makes them Uncategorised', () => {
  const p = store.create('Kinetic line', 'Text')
  store.setCategories({ from: 'Text', to: 'Type' }); expect(store.get(p.id).category).toBe('Type')
  store.setCategories({ from: 'Type', to: null }); expect(store.get(p.id).category).toBe('Uncategorised')
  expect(() => store.setCategories({ from: 'Uncategorised', to: null })).toThrow()
})
it('keeps the approved version while a new draft is made', () => {
  store.setDraft(id, version('v1')); store.approve(id)
  store.addNote(id, 'Quicker cursor')
  expect(store.get(id)).toMatchObject({ approved: { id: 'v1' }, draft: null, stale: true })
  store.setDraft(id, version('v2')); expect(store.get(id).approved!.id).toBe('v1')
  expect(store.approve(id)).toMatchObject({ approved: { id: 'v2' }, draft: null })
  expect(() => store.approve(id)).toThrow(/no samples to approve/i)
})
it('a result for something deleted meanwhile writes nothing', async () => {
  await store.removeExample(id, exampleId)
  expect(store.patchExample(id, exampleId, { status: 'good' })).toBeNull()
  expect(existsSync(store.exampleFolder(id, exampleId))).toBe(false)
})
it('moving an example takes its files and asks both parts to learn again', () => {
  store.moveExample(exampleId, a, b)
  expect(existsSync(join(store.exampleFolder(b, exampleId), 'clip.mp4'))).toBe(true)
  expect([store.get(a).stale, store.get(b).stale]).toEqual([true, true])
})
it('skips a damaged part and still lists the rest', () => { writeFileSync(join(store.folder(a), 'part.json'), '{"id"'); expect(store.list().map((p) => p.id)).toEqual([b]) })
it('refuses an id that leaves the folder', () => expect(() => store.get('../x')).toThrow())
```
- [ ] **Step 2:** `npx vitest run tests/parts-store.test.ts` → FAIL.
- [ ] **Step 3:** Implement. A second part with the same name in a category is refused: "You already have a part called “X” in Y." The example folder and record move together; if the folder cannot move, the record does not change. An approved version that is replaced goes to the Recycle Bin.
- [ ] **Step 4:** Same command → PASS. **Step 5:** Commit `feat(parts): keep parts, examples and uploads on disk`.

### Task 3: Measuring a clip
**Files:** Create `src/shared/track.ts`, `src/main/parts/measure-worker.ts`, `src/main/parts/measure.ts`; Test `tests/track.test.ts`

**Interfaces — Produces:**
```ts
// shared/track.ts. Grey = one byte per pixel.
export interface Grey { w: number; h: number; data: Uint8Array }
export interface Shift { dx: number; dy: number; scale: number; share: number }  // share = blocks that agree
export function cameraStep(a: Grey, b: Grey): { main: Shift; second: Shift | null }  // second = another layer moving differently
export function followPatch(frame: Grey, patch: Grey, near: { x: number; y: number; scale: number }): { x: number; y: number; scale: number; match: number }
export function sharpness(a: Grey): number
export function describeCamera(steps: Shift[], fps: number): { start: number; end: number; what: string; peak: number }[]
// main/parts/measure.ts
export interface Track { name: string; frame: number; box: Box }
export interface ClipMeasure { fps: number; frames: number; camera: { main: Shift[]; second: (Shift | null)[] }; sharp: number[]; moves: ReturnType<typeof describeCamera>; tracks: { name: string; points: { x: number; y: number; scale: number; match: number }[] }[] }
export function measureClip(folder: string): Promise<ClipMeasure>                 // reads clip.mp4, writes measure.json and study/
export function trackMore(folder: string, tracks: Track[]): Promise<ClipMeasure>  // adds tracks to measure.json
```
`study/` is what Claude looks at: `frames/0001.png…` (every frame, longest side 1280), `sheet-N.jpg` (every frame, numbered, 24 to a sheet) and `details.md` (the numbers in words and tables, in seconds and source pixels, such as "1.30–1.43s: pushes in 1.6x").

- [ ] **Step 1: Write the failing tests.** `view(scale, dx, dy)` samples a seeded noise texture at 320×180; `layers(a, b)` puts a panel 40% wide over it, each with its own shift.
```ts
it('reads a zoom and a slide', () => {
  const s = cameraStep(view(1, 0, 0), view(1.04, 6, -3)).main
  expect(s.scale).toBeCloseTo(1.04, 2); expect(Math.abs(s.dx - 6)).toBeLessThan(0.5); expect(Math.abs(s.dy + 3)).toBeLessThan(0.5)
})
it('tells two layers apart', () => {
  const s = cameraStep(layers(0, 0), layers(2, 10))
  expect(Math.abs(s.main.dx - 2)).toBeLessThan(0.5); expect(Math.abs(s.second!.dx - 10)).toBeLessThan(0.5)
})
it('flat or identical frames are no movement, never NaN', () => {
  expect(cameraStep(flat(), flat()).main).toEqual({ dx: 0, dy: 0, scale: 1, share: 0 })
  expect(cameraStep(view(1, 0, 0), view(1, 0, 0)).main).toMatchObject({ dx: 0, dy: 0, scale: 1 })
})
it('follows a patch as it moves and grows, and says when it has gone', () => {
  expect(followPatch(withPatch(108, 64, 1.05), patch, { x: 100, y: 60, scale: 1 })).toMatchObject({ match: expect.toSatisfy((n: number) => n > 0.8) })
  expect(followPatch(view(1, 0, 0), patch, { x: 100, y: 60, scale: 1 }).match).toBeLessThan(0.5)
})
it('a blurred frame is less sharp', () => expect(sharpness(blurred(view(1, 0, 0)))).toBeLessThan(sharpness(view(1, 0, 0)) * 0.7))
it('puts a push-in into words with its times', () => expect(describeCamera([...still(30), ...push(4, 1.12), ...still(30)], 30)).toMatchObject([{ start: 1, what: expect.stringMatching(/pushes in 1\.6x/) }]))
```
- [ ] **Step 2:** `npx vitest run tests/track.test.ts` → FAIL.
- [ ] **Step 3:** Implement `track.ts`. `cameraStep`: match 16px blocks within ±24px, ignoring flat blocks; fit scale and shift by repeated least squares, dropping blocks over 1.5px out; fit the dropped blocks again for `second` when they are at least 12% of all blocks. `followPatch`: normalised cross-correlation over nearby positions and scales 0.9 to 1.1 of the last, coarse then fine.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** Implement the worker (`import createWorker from './measure-worker?nodeWorker'`, with the `electron-vite/node` type reference) and `measure.ts`. FFmpeg pipes 320-wide grey frames as `motion.ts` does, one frame in memory at a time. No pixel maths runs on the main thread. A worker that fails rejects with its message.
- [ ] **Step 6:** Check against a known answer: run `measureClip` on `parts-test/examples/codex.mp4`. The camera must show a fast push-in between 1.3s and 1.43s and a sudden change at 2.5s. Then run a 0.5s clip, a still clip and a portrait 60 fps clip: no error, finite numbers only. Put the printed results in the commit message.
- [ ] **Step 7:** `npm run typecheck && npm run build` → clean. Commit `feat(parts): measure every frame of a clip on this machine`.

### Task 4: Claude runs, uploading and splitting
**Files:** Create `src/main/agents/claude-run.ts`, `src/main/parts/intake.ts`, `src/shared/parts-prompts.ts`; Modify `src/main/style-training.ts` (use `claude-run.ts`, behaviour unchanged); Test `tests/parts-prompts.test.ts`

**Interfaces — Produces:**
```ts
// claude-run.ts. The code of claudeForTraining moves here; style-training keeps exporting trainingArgs.
export interface AskRun { cwd: string; mode: 'look' | 'none' | 'build'; timeoutMs?: number; onSpawn: (c: ChildProcess) => void; onTool: (count: number) => void }
export type Ask = (prompt: string, o: AskRun) => Promise<string>
export class LimitReached extends Error { constructor(public resetsAt: number | null) }
export function claudeFor(editors: Editors, settings: Settings, what: string): Promise<Ask>    // what: 'Styles are trained' | 'Parts are learnt'
export function runArgs(o: { model: string; effort: string; mode: AskRun['mode'] }): string[]  // build = claudeArgs({ model, effort, resume: null, allowed: [] })
export function limitFrom(windows: { used: number; resetsAt: number }[], failed: boolean, now: number): LimitReached | null
// parts-prompts.ts
export function splitPrompt(o: { name: string; duration: number; sheets: string[]; details: string; parts: { id: string; name: string; category: string }[]; categories: string[] }): string
export function readPieces(text: string, o: { duration: number; fps: number; partIds: string[]; categories: string[] }): Piece[]
// intake.ts
export class Intake {
  constructor(store: PartsStore, ask: () => Promise<Ask>, accepted: () => void)
  add(paths: string[]): Promise<Upload[]>; retry(id: string): void; stop(id: string): Promise<void>
  edit(id: string, pieceId: string, patch: Partial<Piece>): Upload; join(id: string, pieceId: string): Upload; addPiece(id: string, start: number, end: number): Upload
  accept(id: string, pieceIds: string[]): Promise<Part[]>; recover(): void }
```

- [ ] **Step 1: Write the failing tests**
```ts
it('reads pieces and drops the unusable ones', () => {
  const got = readPieces(answer({ pieces: [{ start: 1, end: 3, what: 'Types a prompt', part: ID }, { start: 9, end: 99, what: 'Past the end' }, { start: 2, end: 2.1, what: 'Too short' }, 'junk', { start: 4, end: 6, what: 'Logo lands', newPart: { name: 'Logo ending', category: 'Nope' } }] }), { duration: 10, fps: 30, partIds: [ID], categories: ['Text'] })
  expect(got.map((p) => p.what)).toEqual(['Types a prompt', 'Past the end', 'Logo lands'])   // 9–10s is a usable second
  expect(got[0]).toMatchObject({ partId: ID, newPart: null, state: 'open' })
  expect(got[2]).toMatchObject({ partId: null, newPart: { name: 'Logo ending', category: 'Uncategorised' } })
})
it('an unknown part becomes a new one', () => expect(readPieces(answer({ pieces: [{ start: 1, end: 3, what: 'Typing', part: 'gone' }] }), o)[0]).toMatchObject({ partId: null, newPart: { name: 'Typing' } }))
it('says so when there is nothing usable', () => { for (const bad of ['Sorry', '{"pieces":[]}', '{"pieces":']) expect(() => readPieces(bad, o)).toThrow(/could not find any animations/i) })
it('tells Claude which parts exist and to use them', () => { const p = splitPrompt(asked); expect(p).toContain(ID); expect(p).toMatch(/only suggest a new part when none of these fit/i) })
it('a build run stays in its folder, and cannot render, publish or use the web', () => {
  const a = runArgs({ model: '', effort: '', mode: 'build' })
  for (const part of ['acceptEdits', '--strict-mcp-config', 'WebFetch', 'Bash(hyperframes render *)', 'Bash(hyperframes publish *)']) expect(a).toContain(part)
  expect(runArgs({ model: '', effort: '', mode: 'look' }).slice(-2)).toEqual(['--tools', 'Read'])
})
it('knows a spent limit from an ordinary failure', () => {
  expect(limitFrom([{ used: 1, resetsAt: 2000 }], true, 1_000_000)?.resetsAt).toBe(2000)
  expect(limitFrom([{ used: 0.4, resetsAt: 2000 }], true, 1_000_000)).toBeNull()
  expect(limitFrom([{ used: 1, resetsAt: 2000 }], false, 1_000_000)).toBeNull()
})
```
- [ ] **Step 2:** `npx vitest run tests/parts-prompts.test.ts` → FAIL. **Step 3:** Implement `claude-run.ts`, the prompt and the reader. **Step 4:** PASS, and `npx vitest run tests/style.test.ts tests/reference-picker.test.ts` still passes.
- [ ] **Step 5:** Implement `Intake`.
  - `add` makes `source.mp4`: H.264, yuv420p, constant frame rate at the source's rate up to 60, longest side up to 1920, even sizes, no sound. This plays in review whatever the original was. Over 10 minutes is refused: "References can be up to 10 minutes. Trim this one to the part you want first."
  - It then measures with the existing `measureReference` and asks Claude in `look` mode from the upload's folder. Uploads are read one at a time.
  - `accept` cuts `clip.mp4` (re-encoded, so it starts on the exact frame) and `poster.jpg`, makes a new part once per name when several pieces share it, and adds each example as `waiting`. When no piece is `open`, the upload goes to the Recycle Bin.
  - `recover` sends an upload left `reading` through again.
- [ ] **Step 6:** Run it on a portrait 60 fps video and an HEVC one made with FFmpeg. Both must open in Chromium and have the right frame count. Commit `feat(parts): split a reference into pieces to keep`.

### Task 5: Too close to an example
**Files:** Create `src/shared/likeness.ts`, `tests/fixtures/parts/signatures.json`; Modify `src/main/parts/measure.ts`, `measure-worker.ts`; Test `tests/likeness.test.ts`

**Interfaces — Consumes:** `Grey` (Task 3). **Produces:** `interface Signature { motion: number[]; detail: number[][] }`, `signatureOf(frames: Grey[]): Signature`, `likeness(a: Signature, b: Signature): { movement: number; layout: number }`, `tooClose(l: { movement: number; layout: number }): boolean`, `closest(own: Signature, others: { name: string; signature: Signature }[]): { name: string; movement: number; layout: number; close: boolean } | null`; in `measure.ts`, `signatureOfVideo(path: string): Promise<Signature>`.

The method is the one proved in `parts-test/like.py`: 15 frames a second, 160×90 grey, stretched to fit. `motion` is the square root of the share of pixels changing by more than 6, resampled to 48 points. `detail` is edge strength on a 16×9 grid at 10 even moments, each normalised. Movement is the correlation, floored at 0. Layout is the mean correlation, floored at 0. `tooClose` = (movement ≥ 0.7 **and** layout ≥ 0.5) **or** layout ≥ 0.8.

- [ ] **Step 1: Write the failing tests**
```ts
it('catches a rebuild, and a copy with new words and colours', () => { for (const k of ['rebuilt', 'rebranded']) expect(closest(S[k], examples)).toMatchObject({ name: 'codex', close: true }) })
it('lets new versions through', () => { for (const k of ['A', 'B']) expect(closest(S[k], examples)!.close).toBe(false) })
it('does not mix up the examples', () => { for (const a of examples) expect(closest(a.signature, examples.filter((b) => b !== a))!.close).toBe(false) })
it('still clips give 0, not NaN', () => expect(likeness(signatureOf([flat(), flat()]), S.A)).toEqual({ movement: 0, layout: 0 }))
```
- [ ] **Step 2:** `npx vitest run tests/likeness.test.ts` → FAIL. **Step 3:** Implement, then write `signatures.json` from `parts-test` with `signatureOfVideo`: `codex`, `grok`, `gradient`, `gemini`, `portfolio`, `claudehook`, `rebuilt`, `rebranded`, `A`, `B`. Only numbers are committed, never the videos.
- [ ] **Step 4:** PASS. Print the scores: they should be close to 0.92/0.94 for the rebuild and 0.88/0.66 for the rebrand, and at most 0.27/0.33 for A and B. If any is more than 0.1 out, fix the port and leave the limits alone.
- [ ] **Step 5:** Commit `feat(parts): notice a scene that is too close to an example`.

### Task 6: Rebuild, learn and make samples
**Files:** Create `src/main/parts/build.ts`; Modify `src/shared/parts-prompts.ts`; Test `tests/parts-build.test.ts`, `tests/parts-prompts.test.ts`

**Interfaces — Consumes:** `Ask`, `LimitReached`, `trackMore`, `signatureOfVideo`, `closest`, `rangesFrom`. **Produces:**
```ts
export interface DiffScore { pass: boolean; mean: number; worst: number[]; missing: string[] }
export interface BuildTools {
  ask: Ask; check(dir: string): Promise<string[]>; render(dir: string, out: string, fps: number): Promise<void>
  diff(original: string, mine: string, out: string): Promise<DiffScore>; pairs(original: string, mine: string, worst: number[], out: string): Promise<string[]>
  sheet(video: string, out: string): Promise<string[]>; track(folder: string, tracks: Track[]): Promise<void>; signature(video: string): Promise<Signature> }
export function realTools(ask: Ask, onSpawn: (c: ChildProcess) => void): BuildTools
export interface Rebuilt { status: 'good' | 'weak'; reason: string; score: number | null; moves: Move[]; fontNote: string }
export function rebuildExample(folder: string, e: PartExample, t: BuildTools, on: (round: number, what: string) => void): Promise<Rebuilt>
export function learnPart(part: Part, folders: { version: string; example: (id: string) => string }, t: BuildTools): Promise<Learnt>
export function makeSamples(part: Part, learnt: Learnt, folders: { version: string; example: (id: string) => string }, t: BuildTools, on: (n: number, what: string) => void): Promise<PartVersion['samples']>
```
Prompts in `parts-prompts.ts`: `tracksPrompt`, `rebuildPrompt`, `correctPrompt`, `learnPrompt`, `samplePrompt`, `sampleFixPrompt`. Readers: `readTracks`, `readRebuild`, `readLearnt`.

**Rebuild**
1. Claude looks at the sheets and names up to 8 things to follow, such as the cursor, a box and the heading. `track` measures them.
2. Claude builds `rebuild/index.html` and writes `rebuild/notes.json`: `{ moves, fontNote, faults }`.
3. The app checks, renders, scores, and makes paired frames: original above, rebuild below, at the 4 worst moments and 12 even ones.
4. Claude looks at the pairs and, in the same run, lists the faults and corrects them, or declares `faults: []`. After the third correction it only looks and lists.

`good` needs the pass mark **and** no faults declared on the last look. After three corrections the best-scoring round is kept as `weak`, with its faults in words as the reason.

**Learn:** Claude reads every example's notes, rebuild and sheets, plus Ollie's notes, and returns `Learnt`. It gives no range numbers: each range lists `{ exampleId, name }` sources, and `rangesFrom` fills them in. `LEARNT.md` says the same in plain words.

**Samples:** two, with made-up brands and words, in a plain test look. They take different options for at least two moments, and the second is told what the first did. Each is checked, rendered, shown back to Claude as a sheet, and corrected up to twice. `closest` runs against every example and the other sample. If too close, Claude makes it again, up to twice, told which one it matched and how. Still close: keep it, with `close` naming the match. With one example, do not remake; set `close` to it.

**Every build prompt carries these rules, all learnt from the tests:**
- GSAP from `assets/gsap.min.js`; fonts are local files in `assets/`.
- `data-motion-blur="on"` on the root, with `data-motion-blur-events="on"` when drawing from a callback. Move with x, y, scale and rotation, never width or left, or blur is lost.
- Background, interface and cursor move on separate layers. The camera never fully stops. The background reaches past the frame at every zoom.
- Letters appear on whole frames. Nothing starts or stops together.
- Text has at least 3:1 contrast. The last line holds for 2 seconds.
- Samples never use an example's words, logos, photos or brand names.

- [ ] **Step 1: Write the failing tests** with fake `BuildTools` that record calls:
```ts
it('a first try that passes with no faults is good', async () => expect(await rebuild({ scores: [0.95], faults: [[]] })).toMatchObject({ status: 'good', score: 0.95, reason: '' }))
it('a pass mark with faults declared is corrected, not accepted', async () => { const r = await rebuild({ scores: [0.95, 0.96], faults: [['Cursor too slow'], []] }); expect(r.status).toBe('good'); expect(r.corrections).toBe(1) })
it('after three corrections keeps the best round as weaker, with its faults as the reason', async () => {
  const r = await rebuild({ scores: [0.80, 0.90, 0.88, 0.85], faults: [['a'], ['Blur missing'], ['c'], ['d']] })
  expect(r).toMatchObject({ status: 'weak', score: 0.90, reason: expect.stringContaining('Blur missing'), corrections: 3 }); expect(r.html).toContain('round 2')
})
it('a failed check goes back to Claude without rendering', async () => { const r = await rebuild({ checks: [['Text is cut off'], []], scores: [0.95], faults: [[]] }); expect(r.renders).toBe(1); expect(r.prompts[2]).toContain('Text is cut off') })
it('a sample that matches an example is made again, and marked when it still does', async () => { expect((await samples({ close: ['codex', null] }))[0].close).toBeNull(); expect((await samples({ close: ['codex', 'codex', 'codex'] }))[0].close).toBe('codex') })
it('with one example, samples are marked close to it and not remade', async () => { const s = await samples({ examples: 1 }); expect(s.map((x) => x.close)).toEqual(['only', 'only']); expect(s.remakes).toBe(0) })
it('a spent limit is passed on, never saved as a weak result', async () => await expect(rebuild({ askThrows: new LimitReached(5) })).rejects.toBeInstanceOf(LimitReached))
it('an answer that cannot be read keeps its reason plain', () => { for (const bad of ['Sorry', '{}']) expect(() => readLearnt(bad, examples)).toThrow(/did not say what it learnt/i) })
it('every build prompt carries the rules', () => { for (const p of allBuildPrompts) for (const rule of ['data-motion-blur="on"', 'never width or left', '2 seconds', '3:1']) expect(p).toContain(rule) })
```
- [ ] **Step 2:** `npx vitest run tests/parts-build.test.ts tests/parts-prompts.test.ts` → FAIL.
- [ ] **Step 3:** Implement. Before Claude starts, copy `gsapFile` and the Inter and JetBrains Mono variable fonts from `node_modules/@fontsource-variable` into `assets/`. Keep each round's files until the best is chosen. Renders use `--fps` of the clip and `--quality high`.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5: The real proof.** With Ollie's yes to use his limit, run `rebuildExample` on `parts-test/examples/codex.mp4` with real Claude and watch it beside the original. Record time, rounds, score and share of the 5-hour limit in `STATUS.md`. If it ends `weak`, improve the prompts and measurements before going on, and tell Ollie: the whole feature rests on this step.
- [ ] **Step 6:** Commit `feat(parts): rebuild an example, learn a part and make samples`.

### Task 7: The queue
**Files:** Create `src/main/parts/trainer.ts`; Modify `src/main/ipc.ts` (`createServices`), `src/main/index.ts` (`recover()` at start, `stopAll()` on quit, part folders passed to `stopWarmChecks`), `src/shared/types.ts`; Test `tests/parts-trainer.test.ts`

**Interfaces — Produces:**
```ts
export interface PartsProgress { partId: string; exampleId: string | null; phase: 'measuring' | 'rebuilding' | 'comparing' | 'learning' | 'samples'; round: number; detail: string; waiting: number }  // in shared/parts.ts
export class PartsTrainer {
  constructor(store: PartsStore, tools: () => Promise<BuildTools>, measure: (folder: string) => Promise<ClipMeasure>, send: (e: StudioEvent) => void, now?: () => number)
  recover(): void; pump(): void; running(): PartsProgress | null; pause(): Promise<void>; resume(): void
  retry(partId: string, exampleId: string | null): void; dropped(partId: string, exampleId?: string): Promise<void>; stopAll(): Promise<void>; idle(): Promise<void> }
```
`StudioEvent` gains `{ type: 'parts-changed' }` and `{ type: 'parts-progress'; progress: PartsProgress | null }`.

- [ ] **Step 1: Write the failing tests** with fake tools; `log` records each job's start and end:
```ts
it('does one example at a time, then learns once', async () => { await t.idle(); expect(log).toEqual(['a+', 'a-', 'b+', 'b-', 'c+', 'c-', 'learn+', 'learn-']) })
it('a failure marks that example and carries on', async () => { failOn('a'); await t.idle(); expect(status('a')).toMatchObject({ status: 'failed', reason: 'Boom' }); expect(status('b').status).toBe('good') })
it('work left over from a crash goes back to waiting, and starts unless paused', () => { set('a', 'rebuilding'); store.setQueue({ paused: true, reason: 'user', resumeAt: null }); t.recover(); expect(status('a').status).toBe('waiting'); expect(log).toEqual([]) })
it('at a limit it stops, keeps the example and carries on after the reset', async () => {
  limitOn('a', 5000); await t.idle()
  expect(store.queue()).toMatchObject({ paused: true, reason: 'limit' }); expect(status('a').status).toBe('waiting')
  clock(5001); t.pump(); await t.idle(); expect(status('a').status).toBe('good')
})
it('pausing stops Claude and the example waits', async () => { start('a'); await t.pause(); expect(killed).toBe(1); expect(status('a').status).toBe('waiting') })
it('deleting the example being worked on stops it and writes nothing', async () => { start('a'); await t.dropped(part, 'a'); await store.removeExample(part, 'a'); await t.idle(); expect(existsSync(store.exampleFolder(part, 'a'))).toBe(false); expect(status('b').status).toBe('good') })
it('a failed learn waits for Try again and never loops', async () => { failOn('learn'); await t.idle(); expect(count('learn+')).toBe(1); t.retry(part, null); await t.idle(); expect(count('learn+')).toBe(2) })
```
- [ ] **Step 2:** `npx vitest run tests/parts-trainer.test.ts` → FAIL.
- [ ] **Step 3:** Implement. `measure.json` already on disk is reused after a restart; a rebuild starts again from round 1. A limit with no reset time waits for Carry on. While paused by a limit, a timer pumps at `resumeAt`.
- [ ] **Step 4:** Same command → PASS. **Step 5:** Commit `feat(parts): a queue that survives restarts and limits`.

### Task 8: Connecting it to the window
**Files:** Modify `src/shared/types.ts` (`Api`), `src/main/ipc.ts`, `src/main/ipc-input.ts` (`REQUIRED`), `src/main/parts/store.ts` (`view`, `uploadView`); Test `tests/ipc.test.ts`

**Interfaces — Produces:** `PartView` and `UploadView` are the records plus `msmedia` addresses for clips, posters, rebuilds, samples and sources.

| Channel | Input | Returns |
|---|---|---|
| `parts.list` | none | `{ parts: PartView[]; uploads: UploadView[]; categories: string[]; queue: PartsQueue; progress: PartsProgress \| null }` |
| `parts.create` / `parts.update` | `{ name; category }` / `{ id; patch }` | `PartView` |
| `parts.remove`, `parts.retry` | `{ id; exampleId? }` | `void` |
| `parts.approve` / `parts.note` | `{ id }` / `{ id; note }` | `PartView` |
| `parts.categories` | `{ from; to }` | `string[]` |
| `parts.upload` | `{ paths? }`, opens a picker (mp4, mov, webm, m4v) without them | `UploadView[] \| null` |
| `parts.uploadRetry`, `parts.uploadRemove` | `{ id }` | `void` |
| `parts.piece` / `parts.pieceJoin` / `parts.pieceAdd` | `{ id; pieceId; patch }` / `{ id; pieceId }` / `{ id; start; duration }` | `UploadView` |
| `parts.accept` | `{ id; ids }` | `PartView[]` |
| `parts.exampleMove` / `parts.exampleRemove` | `{ id; exampleId; to }` / `{ id; exampleId }` | `void` |
| `parts.pause`, `parts.resume` | none | `void` |

- [ ] **Step 1:** Extend `tests/ipc.test.ts`: `checkInput('parts.approve', {})` throws /id is missing/; `checkInput('parts.accept', { id: ID, ids: 'x' })` throws; `checkInput('parts.exampleMove', { id: ID, exampleId: ID })` throws /to is missing/; `checkInput('parts.list', undefined)` passes.
- [ ] **Step 2:** `npx vitest run tests/ipc.test.ts` → FAIL. **Step 3:** Implement. Add `pieceId` to `FIELDS` as a `ref`, and `note`, `from` and `to` as text. Notes are 1 to 1,000 characters. Remove and move call `trainer.dropped` first. **Step 4:** Same command and `npm run typecheck` → PASS. **Step 5:** Commit `feat(parts): connect the library to the window`.

### Task 9: The Parts screens
**Files:** Create `src/renderer/src/pages/parts.tsx`, `part-detail.tsx`, `part-review.tsx`; Modify `src/renderer/src/pages/templates.tsx` (first tab `parts`, also the default), and `tests/e2e/phase2.mjs` only if it assumes Templates opens first. Load the `made-studio-design` skill before starting.

**Grid.** Tiles play the approved sample on hover (the first example before that), with name, category, "5 examples · Well trained", and one status: Learning, Samples ready, Needs attention, or none. Category filter with add, rename and delete. The page's search box filters. **Add references**, or drop files anywhere on the page. A slim strip shows what is being worked on, how many wait, and Pause or Carry on. At a limit: "Claude's limit is reached. Carries on at 18:40." Empty: "Teach Made Studio an animation. Add a few videos that do it well, keep the moments you like, and use it in any video."

**Review**, opened from an upload that is ready. The piece plays on a loop, large. Below it, each piece has its time, what happens, and its part, changeable to any part or a new one with a category. Keep, Skip, Join with next, trim handles on a filmstrip, and Add a piece. Keys: K, S, J, Space, and arrows to trim by a frame. "Keep 4 pieces" accepts; nothing is kept before that.

**Part.** When samples wait, both play side by side with **Approve**, and **Send back** with a note. Then what it learnt: Always there, How it varies, Typical timings, What makes it good. Then its examples, each playing beside its rebuild, marked "Weaker example" with the reason and any font note, with Try again, Move and Remove. A failed example gives its reason with Try again and Remove. Then notes. With `close` set: "Close to its only example. Add more to get variety."

- [ ] **Step 1:** Build the grid, queue strip and category menu, refreshed by `parts-changed` and `parts-progress`.
- [ ] **Step 2:** Build the review screen. **Step 3:** Build the part screen.
- [ ] **Step 4:** `npm run typecheck && npm run build`. Open the real app at 1600×940 and 1100×680, dark and light, and look at every state: empty, reading, review, learning, samples waiting, approved, weaker, failed, paused, limit. Use it by keyboard only, and with reduced motion (press to play instead of hover).
- [ ] **Step 5:** Commit `feat(parts): the Parts section of the Library`.

### Task 10: End to end, then the real thing
**Files:** Create `tests/e2e/parts.mjs`, `tests/e2e/claude-parts-stand-in.js`; Modify `docs/USER_GUIDE.md` ("Parts", after "Styles"), `STATUS.md`

- [ ] **Step 1:** The stand-in answers by prompt: pieces, tracks, a simple rebuild that moves like the test clip, what it learnt, samples. The test: add a video → review shows 3 pieces → trim one, skip one, keep two into one new part → both rebuild → samples appear → send back with a note → new samples → approve → the tile plays → quit mid-rebuild and reopen → it carries on → delete a category → delete the part. No console errors.
- [ ] **Step 2:** `node tests/e2e/parts.mjs`, `styles.mjs`, `phase2.mjs`, `phase4.mjs`, then `npm test` and `npm run typecheck` → all pass, or match the starting point with the difference explained.
- [ ] **Step 3: With Ollie and real Claude.** He adds his own references and trains "AI prompting" on about five examples. It is done when he approves the samples and cannot match either to one example. Note time and limit used per example.
- [ ] **Step 4:** Write the guide section and status. Commit `docs: how to teach Made Studio a part`.

## Left for later plans, on purpose
Using a part in a video, stand-ins, takes, the shared look, described scenes and Fit together belong to steps 2 to 4. `slots`, `length`, `starts` and `ends` are learnt and stored now, so those steps need no retraining.
