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
| `src/shared/business.ts` | Business record schemas and pure maths: finance summary, analysis, reminders, CSV |
| `src/main/business.ts` | Business records, portfolio files, CSV import and export |
| `src/main/agents/ask.ts` | One-off editor questions (read a listing, draft a reply, research, outreach) |
| `src/renderer/src/` | Interface: `pages/`, `workspace/`, `ui.tsx` |

## Business data
Clients, opportunities, prospects, portfolio pieces, invoices, payments, expenses and time logs live
in one `records` table (kind, id, JSON data, client and project links), each kind validated by its Zod
schema. Every figure on Home and Finances is computed from these records by `financeSummary`; nothing
is estimated. Money received comes only from payments, so an unpaid invoice is never counted as cash.

Editor questions run the editor's CLI once in an empty temporary folder with no file tools (Claude:
`--tools ""`, or web search and fetch only for research; Codex: read-only sandbox). Pasted material is
wrapped in tags and the prompt says it is material, not instructions. An editor only fills empty
fields, and each filled field is marked as inferred until you edit it.

CSV import parses the file locally, matches existing prospects by website, email or company, and adds
only new ones. Export prefixes formula characters so spreadsheets do not run them.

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
