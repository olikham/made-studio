# Setup and dependencies

## Start
Double-click **`Made Studio.vbs`**. The first run installs and builds; later runs open straight away,
and rebuild only if the source changed. For a desktop shortcut:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\create-shortcut.ps1
```

Manual setup, with visible output:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1
```

## Needed on the computer
| Tool | Version used | Install |
|---|---|---|
| Node.js (22+) | 24.19.0 | `winget install OpenJS.NodeJS` |
| Git | 2.56.0 | `winget install Git.Git` |
| FFmpeg and FFprobe | 9.0.2 | `winget install Gyan.FFmpeg` |
| Claude Code (for Claude) | 2.1.317 | Anthropic installer, then `claude auth login` |
| Codex CLI (for Codex) | 0.163.0 | `npm install -g @openai/codex`, then `codex login` |

HyperFrames 0.9.106 and its player are pinned npm dependencies. The headless render browser is stored
by HyperFrames in `%USERPROFILE%\.cache\hyperframes`.

## Where things live (same drive as the app, `E:` here)
| What | Default |
|---|---|
| Projects | `E:\Made Studio Projects` |
| Deliveries | `E:\Made Studio Exports` |
| Database, logs, backups, checkpoints, caches, temp | `E:\Made Studio Data` |
| Portfolio thumbnails and copies | `E:\Made Studio Data\portfolio` |

Projects and export folders can be changed in Settings. Set `MADE_STUDIO_DATA_DIR` before launch to
move application data.

**Back up** `Made Studio Projects` (footage and compositions) and `Made Studio Data` (database and
checkpoint history). The automatic daily backup covers the database only and sits on the same drive.

## Agents and billing
- Made Studio runs the official `claude` and `codex` command-line tools with your existing sign-ins.
  It never reads, stores or copies their tokens.
- API-key environment variables are removed from agent processes. A Claude run that reports an API
  key source is stopped. Codex is refused if it is signed in with an API key.
- Claude runs load project settings only (not your global plugins or hooks). Codex runs ignore your
  global `config.toml`, so your global model choice and MCP servers do not apply; pick the model in
  the app.
- Anthropic has said that subscription-backed `claude -p` use currently draws from plan limits and
  that it will announce changes in advance. Its terms do not allow third parties to offer Claude
  sign-in in their products, so treat Made Studio as your own personal tool; do not distribute it to
  others with a promise of subscription access.
  See <https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan>.
- ChatGPT Business: sign in to the Codex CLI with that workspace (`codex login`) to use it. This was
  not tested here.
- Official API integrations are not implemented.

## Developing
```powershell
npm run dev
```
```powershell
npm test
```
```powershell
npm run typecheck
```
```powershell
node tests/e2e/smoke.mjs
```

`node tests/e2e/phase4.mjs` checks parameters, templates, annotations and settings.

`node tests/e2e/phase3.mjs` checks the business pages (add `--live` for one real editor question).

`node tests/e2e/acceptance.mjs core` then `failures` runs the full end-to-end workflow. It uses a
little real Claude and Codex plan usage. Build first with `npm run build`.
