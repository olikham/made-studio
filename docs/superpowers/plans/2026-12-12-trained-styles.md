# Trained styles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A style is trained from reference videos into one lasting, editable guide that every editor follows.

**Architecture:** Pure logic (schema, guide file, prompts, answer reading, merging) in `src/shared/style.ts`. `src/main/style-training.ts` measures references and runs Claude with the Read tool only, in the style's own folder. `Business` stores the record and its versions. The Styles page is rebuilt around Train, Questions, Changes and the guide.

**Tech Stack:** Electron, React 19, zod, vitest, HyperFrames CLI (`hf()`), Claude Code CLI, Playwright-core E2E.

**Spec:** `docs/superpowers/specs/2026-12-12-trained-styles-design.md`

## Global Constraints
- Training uses Claude, never ChatGPT. It runs only from the Train button (or answering its questions).
- Measuring is local only: never `--quality best`, `--describe` or a cloud engine.
- At most 5 questions, 2 to 4 options each, all skippable, plus a typed answer.
- Locked parts are enforced in code, not only asked for in the prompt.
- Existing style records must keep loading (new fields all have defaults).

## Review Focus
- Claude's answer is not valid JSON, or misses parts: training fails with a clear message and the style is untouched.
- The user edits or adds a video while training runs: neither is lost when it finishes.
- A reference was deleted from disk, or is a still or a silent clip: it is skipped or measured without failing the rest.
- The app closes with questions or changes waiting: they are still there on return.
- The style is deleted while training: training stops, and the folder moves to the bin.

---

### Task 1: The style record, guide file and training logic (pure)
**Files:** create `src/shared/style.ts`; modify `src/shared/business.ts` (re-export, drop old code); test `tests/style.test.ts`.

**Produces:** `STYLE_PARTS`, `StylePart`, `StyleGuide`, `styleInput`, `Style`, `StyleExample`, `StyleProposal`, `StyleQuestion`, `StyleVersion`, `TrainingProgress`; `guideOf(s)`, `mergeGuide(current, proposed, locked)`, `guideChanges(before, after)`, `styleFile(style, folder?)`, `studyPrompt(...)`, `answersPrompt(...)`, `readTraining(answer, {questions})`, `referenceFacts(raw)`, `untrained(style)`.

- [x] Tests: old records parse; a locked part never changes; changes list only real differences; `readTraining` rejects junk, trims, drops bad questions and caps at 5; `styleFile` carries rules, decisions, measurements and frames; prompts name locked parts, past decisions and which references are new.
- [x] Implement until `npx vitest run tests/style.test.ts` passes.

### Task 2: Storing, versions and what editors receive
**Files:** modify `src/main/business.ts`, `src/main/context.ts`; test `tests/style.test.ts`.

**Produces on `Business`:** `editStyle(id, patch: StylePatch)`, `setProposal(id, proposal | null)`, `applyTraining(id, proposal)`, `styleVersions(id)`, `restoreStyleVersion(id, versionId)`; `addStyleExamples` / `removeStyleExample` kept.
Versions are files in `styles/<id>/versions/`; `styles/<id>/STYLE.md` is rewritten on every change.

- [x] Tests against a real database: editing locks and versions; applying respects a part edited since; restoring brings back guide, locks, decisions and which videos were learnt; `prepareStyle` copies frames, not videos, once studied.

### Task 3: Training with Claude
**Files:** create `src/main/style-training.ts`; modify `src/main/agents/editors.ts` (`signedIn(provider)`), `src/main/ipc.ts`, `src/main/ipc-input.ts`, `src/main/index.ts`, `src/shared/types.ts`; test `tests/style.test.ts`, `tests/ipc.test.ts`.

**Produces:** channels `styles.train|stop|running|answer|decide|edit|versions|restore`; event `{type:'style-training', styleId, progress: TrainingProgress | null, error?}`.

- [x] Tests with a stand-in CLI: first training applies; questions wait and survive; retraining waits for a decision; a bad answer leaves the style alone; stop works.

### Task 4: The Styles page
**Files:** rewrite `src/renderer/src/pages/styles.tsx`; create `src/renderer/src/pages/style-training.tsx`; modify `src/renderer/src/ui.tsx` (page line), `docs/USER_GUIDE.md`, `docs/ARCHITECTURE.md`; rewrite `tests/e2e/styles.mjs` with a stand-in Claude.

- [x] E2E: make, add, train, answer, edit and lock, retrain, keep changes, go back, use in a video.
- [x] Screenshots in both themes; typecheck; full unit suite; one real training with Claude.
