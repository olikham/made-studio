# Status — 29 November 2026

## Phase 1: working
Desktop app, design system (dark and light, five accents), SQLite with migrations and daily backup,
projects (list, grid, board; create, import, rename, duplicate, archive, delete to Recycle Bin),
asset import with duplicate and missing-file detection, HyperFrames creation, preview and embedded
Studio, inspection timeline with waveforms, markers and ranges, `hyperframes check`, Claude and Codex
agents with live activity, permission requests, stop, retry and continue, timestamp, range and
annotated-frame feedback, checkpoints with undo and restore, manual handoff, settings, health checks,
command menu, Windows launcher.

## Brought forward from later phases
Render queue with real progress, cancel, retry, logs, output verification and delivery folders.
Agent role presets and prompt presets. Analysis, direction and storyboard as agent prompts that write
Markdown files (there is no storyboard editor).

## Not built
Templates, clients, opportunities and job analysis, outreach, portfolio, finances, invoices, payments
and time tracking (Home shows booked project value and the December target only).

Gaps inside built areas:
- Assets: no global library, collections, tags, usage tracking or asset-folder setting.
- Settings: no editable shortcuts, automation page, backup options or HyperFrames path.
- Timeline: inspection only. No preview quality control and no render time-remaining estimate.
- Reminders appear on Home only; notifications cover finished renders.
- No `.exe` installer. No official API integrations.
- shadcn/ui, Beautiful UI, AI Elements, Magic UI and Context7 were not used. A full motion review with
  the animation skills was not run.

## Known issues
- Codex's Windows sandbox cannot start the render browser or FFprobe, so Codex only lints. Made
  Studio runs the full check after it finishes.
- Claude is blocked from shell scripts and compound commands; an occasional blocked call is expected.
- Preview relies on a header adjustment described in `docs/ARCHITECTURE.md`; re-test after upgrading
  HyperFrames.
- Claude usage limits shown are the last ones the CLI reported. Codex reports tokens, not limits.
- Hand edits in HyperFrames Studio need "Reload preview" and "Save checkpoint".
- ChatGPT Business sign-in has not been tested.

## Blockers
None.

## Tests
- Type check: pass. Unit tests: 25/25.
- End-to-end, driving the built app with live Claude, Codex and rendering: all 18 acceptance steps,
  the Codex handoff and return, and 9 failure cases have each passed. They passed across several runs
  while bugs were being fixed, not in one uninterrupted run.
- Final build: launch check, immediate reopen (three times, about 0.5 s to a usable window, 344 MB
  idle), Codex handoff and return, render and FFprobe, annotation and sign-in failure all passed. The
  9 failure cases passed on the build before the last one-line shutdown fix.
- `tests/e2e/results-*.json` copies are kept locally in `.e2e/` (not committed).
- Output verified with FFprobe: H.264, 1080×1920, 30 fps, 6.00 s, with audio.
- Launch through `Made Studio.vbs`: window opened and closed cleanly.

## Next
1. Make one real client video and note what slows you down.
2. Templates and reusable components.
3. Payments and expenses, so Home can show December profit.
4. Clients and the opportunity tracker.
