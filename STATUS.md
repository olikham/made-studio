# Status — 29 November 2026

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
  or a one-time device code (ChatGPT) and keeps its sign-in in its own folder under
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

## Not built
Clients, opportunities and job analysis, outreach, portfolio, finances, invoices, payments and time
tracking (Home shows booked project value and the December target only).

Gaps inside built areas:
- Settings: no editable shortcuts, automation page, backup options or HyperFrames path.
- Timeline: inspection only. No preview quality control and no render time-remaining estimate.
- Reminders appear on Home only; notifications cover finished renders.
- No `.exe` installer. No official API integrations.

## Known issues
- Signing a *separate* account all the way in has not been tested end to end (it needs your own
  login). The sign-in windows and device code open correctly. If Google sign-in refuses the private
  window, use "Use my browser instead".
- ChatGPT device sign-in may need "device code authorisation for Codex" turned on in ChatGPT's
  security settings; the dialog says so.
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
- Type check: pass. Unit tests: 42/42.
- `node tests/e2e/phase2.mjs --live` against the built app: 12/12 in one run, including a real Haiku
  edit as a chosen editor, both sign-in windows (opened and cancelled), storyboard, QA sign-off,
  templates, components, registry and assets. No console errors.
- Phase 1 end-to-end results are unchanged from the previous report.

## Next
1. Sign in a second Claude or ChatGPT account and make one real client video with it.
2. Payments and expenses, so Home can show December profit.
3. Clients and the opportunity tracker.
