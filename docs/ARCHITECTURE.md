# Architecture and security

```
renderer (React, sandboxed, CSP)  ──  preload: invoke / onEvent / pathForFile
        │                                          │
        │ <hyperframes-player> iframe              ▼
        ▼                               main process (src/main)
hyperframes preview server   ◄──────    projects · assets · checkpoints · render · agents
(127.0.0.1, spawned per project)        node:sqlite · hyperframes CLI · claude · codex · ffmpeg · git
```

| Path | Responsibility |
|---|---|
| `src/shared/types.ts` | The typed contract between processes |
| `src/main/ipc.ts` | Every request the interface can make |
| `src/main/agents/` | CLI adapters (pure parsers), sign-in detection, session runner |
| `src/main/hyperframes.ts` | CLI wrapper, timeline and check parsing, preview servers |
| `src/main/render.ts` | Queue, progress, verification, delivery |
| `src/main/checkpoints.ts` | Git history stored outside the project |
| `src/shared/params.ts` | Composition parameters: detect and write values in HTML and CSS, with validation |
| `src/main/parameters.ts` | Parameters across a project's composition files; all or nothing writes |
| `src/shared/shortcuts.ts` | Shortcut actions, default keys, key-press names and clash checks |
| `src/shared/sheets.ts` | Google Sheets links to CSV download addresses (read only) |
| `src/shared/business.ts` | Business record schemas and pure maths: finance summary, analysis, reminders, CSV |
| `src/main/business.ts` | Business records, portfolio files, CSV import and export |
| `src/main/agents/ask.ts` | One-off editor questions (read a listing, draft a reply, research, outreach) |
| `src/renderer/src/` | Interface: `pages/`, `workspace/`, `ui.tsx` |

## Business data
Clients, opportunities, prospects, portfolio pieces, invoices, payments, expenses and time logs live
in one `records` table (kind, id, JSON data, client and project links), each kind validated by its Zod
schema. `settings.businessTools` decides whether any of it is shown; the rules are in `src/shared/mode.ts`. Every figure on Home and Finances is computed from these records by `financeSummary`; nothing
is estimated. Money received comes only from payments, so an unpaid invoice is never counted as cash.

Editor questions run the editor's CLI once in an empty temporary folder with no file tools (see Running an
editor). Pasted material is
wrapped in tags and the prompt says it is material, not instructions. An editor only fills empty
fields, and each filled field is marked as inferred until you edit it.

CSV import parses the file locally, matches existing prospects by website, email or company, and adds
only new ones. Export prefixes formula characters so spreadsheets do not run them.

## Running an editor outside a project
`src/main/agents/editor-run.ts` is the only way to run an editor outside a project edit. `askOn(editors, settings, id)`
checks that the editor still exists, has consent, is signed in and is installed, and throws `CannotAsk` otherwise. It
never tries another one. A spent limit throws `LimitReached` with the reset time when it is known.

| Mode | Used for | Claude | Codex |
| --- | --- | --- | --- |
| `none` | questions about records | no tools | no file tools, no web search |
| `web` | research, leads | web search and fetch | web search, no file tools |
| `look` | splitting, learning, styles | Read, in its folder | no file tools, no web search; pictures attached and notes put in the message |
| `build` | rebuilding, samples | the project allow-list without `check` | workspace-write in its folder, no web search |

Codex's Windows sandbox cannot limit reading to one folder, so anything short of `build` has its shell and image tools
switched off. The switches are checked against `codex features list` first: Codex refuses unknown ones, and a Codex without
the shell switch is not used. A command that appears anyway stops the run and its answer is thrown away.

The interface picks the editor with `useActionEditor(action)`: the choice saved in `settings.editorFor`, else the default in
`EDITOR_ACTIONS` (`src/shared/routing.ts`). The id goes with every call; the main process never picks one. A part and an upload
store their `editorId`. Work saved before that existed is given to the signed-in Claude editor when the app starts. In the
parts queue `stuck` lists editors that cannot go on; only their parts wait, and `parts.carryOn` moves them when the user asks.

## Styles
`src/shared/style.ts` holds the style's schema, guide file, prompts and answer reading (pure).
`src/main/style-training.ts` measures each reference with the local HyperFrames tools into
`styles/<id>/study/<reference>/`, then runs the chosen editor in that style's folder, only to look, and
checks its JSON answer. A bad answer or a stopped run changes nothing. Parts the user edited are locked
in `mergeGuide`, not only in the prompt. Open questions and suggested changes are stored on the record, so
they survive a restart. `styles/<id>/versions/` keeps every state, and `styles/<id>/STYLE.md` is the guide
as plain text. `Business.prepareStyle` writes the guide and up to 24 key frames into a project before each edit.

## Parameters
Parameters are found with string patterns, never by running the composition: CSS custom properties
and `font-family` in style blocks and style attributes, text-only elements with an `id` or
`data-param` (outside scripts), media `src`, and `data-start`/`data-duration` on clips. A key is
`file|kind:target`, so it stays valid while ids and property names stay the same. Values are
validated by type (colours and fonts cannot contain `;{}<>"`, text is escaped, media paths must stay
inside the project) and a change to several files is written only when every value is valid.

## Google Sheets
`outreach.importSheet` turns a Sheets link into its CSV export address, fetches it without cookies,
checks that the final host is Google's, refuses anything that is not CSV (a private sheet returns a
sign-in page), and passes the text to the same add-only import as CSV files.

## Security model
- Context isolation and sandbox on, Node integration off. One IPC channel, checked to come from the
  app's own top frame, with a fixed handler list. Agent, project, render and settings inputs are
  validated with Zod.
- Subprocesses are always started with argument arrays and no shell. Model and effort strings are
  restricted so they cannot become extra options.
- Media is served through `msmedia://`, limited to media file types inside project, export and cache
  folders. "Open folder" is limited to managed locations.
- One writer per project: agent, render and restore hold an exclusive lock.
- The database is migrated forward only and refuses a newer schema.

### The one HyperFrames adjustment
The preview server serves other origins a restricted, sandboxed page without a timeline, and refuses
to be framed. Made Studio starts these servers itself, so for those loopback origins only it marks
**its own window's** preview frames as same-origin and adds the app to `frame-ancestors`
(`hostPreviewFrames` in `src/main/index.ts`). Other requests are untouched. The composition still
runs in a cross-origin frame without access to the app. Re-test the preview when upgrading
HyperFrames.

### Limits
- Preview servers listen on 127.0.0.1 only, but other programs on this computer could reach them
  while they run.
- Compositions are HTML and JavaScript. Only import projects you trust.
- Agent instructions reduce, but cannot rule out, a model following text hidden in client material.
  The protection is the tool allow-list (Claude) and sandbox (Codex), plus checkpoints.

## Not used
shadcn/ui, Beautiful UI, AI Elements and Magic UI source was not installed. Components are written
directly on Base UI, cmdk, Sonner and NumberFlow in `ui.tsx` and `workspace/agent.tsx`.
