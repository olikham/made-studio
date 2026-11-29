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

## Phase 3: working
- **Clients**: contact details, website and socials, one-off or recurring, retainer, pricing, notes,
  testimonials, and a brand kit (guidelines, style, colours, fonts) with several brands per client.
  New video can start from a client and brand and fills the brand kit in. Each client shows its
  projects, invoices, payments and what is outstanding.
- **Opportunities**: listings are pasted in by hand (no Discord connection, tokens or scraping), with
  every field from the spec and the nine statuses. An editor can read a pasted message and fill the
  empty fields; those values are marked **AI** until you edit them. The application assistant drafts a
  reply using portfolio pieces you may show; you copy it and send it yourself.
- **Analysis**: styles, niches, skills and references (confirmed and AI counts kept apart), average
  and median budgets in GBP using your recorded exchange rates, budgets by niche, recurring clients,
  portfolio coverage and gaps, and matching templates.
- **Outreach**: a prospect CRM with research (optionally with web search, Claude only) and message
  drafts. Nothing is sent: "I sent it" records that you did. CSV import adds new prospects only and
  never overwrites existing ones; CSV export is spreadsheet-safe. Google Sheets is not connected; use
  CSV for now.
- **Portfolio**: client and spec pieces, categories, client permission and publication state. Client
  work cannot be marked published or offered in replies without permission. Pieces can be made from a
  project's latest render. Your website is never touched.
- **Finances**: invoices (draft, sent, void; paid comes only from recorded payments), payments in any
  currency with a recorded rate, one-off and recurring expenses, manual time logs with agent and render
  time shown separately. Received, outstanding, overdue, booked, expenses and profit before tax are
  kept apart; unpaid invoices never count as cash. December 2026 goal of 2,000 GBP profit, monthly
  goals, monthly chart, revenue by client, profit by project type.
- **Home** uses only recorded figures: today's tasks (deadlines, unpaid invoices, follow-ups), new
  opportunities, money this month, goals, and quick actions for client, opportunity and payment.

## Not built
- Google Sheets sync, email sending, or any automatic outreach (intentionally manual).
- Tax calculations (profit is before tax) and invoice PDFs.

Gaps inside built areas:
- Settings: no editable shortcuts, automation page, backup options or HyperFrames path.
- Timeline: inspection only. No preview quality control and no render time-remaining estimate.
- Reminders appear on Home only; notifications cover finished renders.
- AI reading and drafts need a signed-in editor; each question uses a little plan usage.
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
- Type check: pass. Unit tests: 64/64.
- `node tests/e2e/phase3.mjs --live` against the built app: 10/10, including a real Haiku read of a
  pasted listing and a drafted reply. Clients, brand kit into a new video, CSV import without
  duplicates, portfolio permission, finance figures and Home all checked. No console errors.
- `node tests/e2e/phase2.mjs --live` against the built app: 12/12 in one run, including a real Haiku
  edit as a chosen editor, both sign-in windows (opened and cancelled), storyboard, QA sign-off,
  templates, components, registry and assets. No console errors.
- Phase 1 and 2 end-to-end results are unchanged from the previous report.

## Next
1. Enter real clients, invoices and payments so December's profit reflects reality.
2. Sign in a second Claude or ChatGPT account and make one real client video with it.
3. Phase 4: richer annotations, template parameters, integrations (Google Sheets), automation.
