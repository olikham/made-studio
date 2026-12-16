# Editor for every action: implementation plan

> Carried out in one session with superpowers:executing-plans, as the user asked ("Yes, build it").

**Goal:** Every AI action runs on a Claude or ChatGPT editor the user picks, and remembers it.

**Architecture:** One runner, `askOn(editors, settings, editorId)`, replaces the Claude-only `claudeFor` and the
separate ChatGPT path in `Asker`. Callers name the pictures and notes a prompt refers to; Claude opens them, Codex gets
them attached. Choices live in `settings.editorFor`; parts and uploads store `editorId`.

**Spec:** docs/superpowers/specs/2026-12-16-editor-for-every-action-design.md

## Global constraints

- No real Claude or ChatGPT jobs. `E:/Made Studio Data` is read-only. Do not merge or push.
- Failing test first. Plain sentence-case wording. Saved data from before must load.

## Review focus

1. Claude is out, a part is started on ChatGPT: it runs now, and the Claude part still waits. (Task 3)
2. Both editors are out: the queue stops instead of asking each in turn for ever. (Task 3)
3. A queue saved as `reason: "limit"` or `"claude"` before this change still loads and still waits. (Task 3)
4. A picture named in a prompt is missing, or there are hundreds: Codex still starts. (Task 1)
5. The chosen editor was removed: nothing else is used in its place. (Tasks 2, 3)

## Tasks

- [ ] **1. Run on either plan.** `src/main/agents/editor-run.ts` (was claude-run.ts): `RunMode = 'look'|'none'|'web'|'build'`;
  `AskRun` gains `pictures?`, `notes?`; `claudeRunArgs(o)`, `codexRunArgs(o & {dir, images, windows})`,
  `forCodex(prompt, {mode, cwd, pictures, notes}) → {prompt, images}`; `LimitReached(resetsAt, editor)`,
  `CannotAsk`; `askOn(editors, settings, editorId): Promise<Ask>`. `Asker.ask(prompt, {editorId, web})` uses it.
  Tests: tests/editor-run.test.ts, with a fake CLI for each provider.
- [ ] **2. Remember choices.** `src/shared/routing.ts`: `EDITOR_ACTIONS`, `actionEditorId(editors, saved, prefer, fallback?)`.
  `settings.editorFor`. `editorId` on `ai.*`, `styles.train/answer`, `parts.upload/uploadRetry/learn/retry/note/resume`.
- [ ] **3. Training keeps its editor.** `editorId` on parts and uploads; `PartsQueue = {paused, stuck: [{editorId, reason,
  resumeAt, message}]}` read from the old shape too; `PartsTrainer.carryOn(from, to)`; `Editors.busyWith`.
- [ ] **4. Pickers.** `useActionEditor(action)` and `ActionEditor`; one consent dialog for every action.
- [ ] **5. Guide, STATUS, ARCHITECTURE; e2e with stand-ins for both plans; review; commit.**
