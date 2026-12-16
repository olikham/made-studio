# Business mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** A Business tools switch that hides or shows the whole business side at once, a Home about editing, and the
user's own name where "Made by Ollie" was.

**Architecture:** `settings.businessTools` is the only state. Pure rules live in `src/shared/mode.ts`; the window reads
them through `useBusiness()`, the main process through `settings.get()`. A migration marks existing data.

**Tech Stack:** Electron, React, Zustand, Zod, node:sqlite, Vitest, Playwright.

**Spec:** docs/superpowers/specs/2026-12-16-business-mode-design.md

## Global Constraints

- With business on, the app behaves as before. Nothing is deleted by switching.
- Very few words on screen. Tokens only.
- App tests use isolated `.e2e` folders. No real Claude or ChatGPT jobs.

## Review Focus

- Switching off while a business record is focused or its dialog is open: no business page can be reached.
- A binned invoice older than 30 days when business comes back on: still there, with a fresh 30 days.
- A saved empty name in existing data: stays empty, and is not asked for.
- A project with a client, exported while off: same folder and next version number, no client in the note.
- A name with `<` or `&` on the review page: escaped.

### Task 1: Settings, migration and rules
Files: `src/shared/mode.ts` (new), `types.ts`, `main/db.ts`, `main/settings.ts`; test `tests/mode.test.ts`.
Produces: `Settings.businessTools: boolean`, `Settings.nameAsked: boolean`; `BUSINESS_PAGES`, `pageFor(page, business)`,
`statusLabel(status, business)`, `BUSINESS_KINDS`, `askName(settings)`.
- [ ] Tests: fresh database is off, unnamed, asked; a v6 database with a project is on, named, not asked; saved values win.
- [ ] Fail, implement, pass, commit.

### Task 2: Name, folders and notes in the main process
Files: `shared/delivery.ts`, `main/review-page.ts`, `main/render.ts`, `main/storage.ts`, `main/projects.ts`,
`main/context.ts`, `main/agents/ask.ts`, two bundled templates.
Produces: `deliveryNote({ by })`, `reviewPageHtml({ by })`, `exportFolder(exportsDir, project, business)`.
- [ ] Tests: name shown, name absent, escaping, folder kept once made, brief and context without client or price.
- [ ] Fail, implement, pass, commit.

### Task 3: Reminders and the bin
Files: `main/business.ts`, `main/ipc.ts`, `main/studio.ts`.
Produces: `Business.resumeBin()`; `reminders()`, `bin()` and `purgeExpired()` follow the switch.
- [ ] Tests: deadlines only when off; old business records survive off, and a fresh 30 days on; styles still expire.
- [ ] Fail, implement, pass, commit.

### Task 4: Home, Settings and the name question
Files: `pages/home.tsx`, `pages/settings.tsx`, `pages/welcome.tsx` (new), `lib.ts`, `main.tsx`, `shell.tsx`.

### Task 5: Hide business everywhere else
Files: `studio-graph.ts`, `graph.tsx`, `projects.tsx`, `new-project.tsx`, `renders.tsx`, `workspace/*`, `ui.tsx`,
`shared/quick-edits.ts`.

### Task 6: App tests
Files: `tests/e2e/business-mode.mjs` (new), `tests/e2e/harness.mjs` (other tests run with business on and the name asked).
- [ ] Off from new, on, off, on: pages, commands, search, wording on every screen, data back. Screenshots at 1600×940 and
  1100×680 in both themes.

### Task 7: Guides and commit
