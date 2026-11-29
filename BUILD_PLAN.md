# Made Studio — Build plan

## Verified environment (29 Nov 2026)
Windows 11, Ryzen 5 7600X, RTX 4060 Ti, 32 GB. Node 24.19, npm 11, Git 2.56, FFmpeg/FFprobe 9.0.2,
Claude Code 2.1.317 (signed in, Claude Pro), Codex CLI 0.163.0 (signed in with ChatGPT).

## Architecture decisions
| Area | Choice | Why |
|---|---|---|
| Shell | Electron 45 + React 19 + TypeScript + electron-vite + Tailwind 4 | Needs local processes, files and media |
| Database | `node:sqlite` (built into Electron's Node 24) | No native module to compile; the project path contains a space |
| Primitives | Base UI + cmdk + Sonner + NumberFlow, restyled to our tokens | Per the Made Studio design standard |
| Video engine | `hyperframes` 0.9.106 (pinned), CLI only | Official, stable command surface |
| Preview | `@hyperframes/player` over a loopback `hyperframes preview` server | Official player; the official Studio is also embeddable |
| Claude | Installed `claude -p --output-format stream-json` | Uses the Claude plan; no tokens handled by the app |
| Codex | Installed `codex exec --json` | Uses the ChatGPT sign-in; no tokens handled by the app |
| Checkpoints | Git commits per project (media excluded) | Reversible, inspectable |

Billing safety: API-key environment variables are removed from every agent process, and a Claude run is
stopped if it reports an API key source.

## Phases
1. **Core** — shell, design system, database, projects, HyperFrames, preview, timeline, Claude + Codex,
   timestamp feedback, checkpoints, asset import, render/export, settings, health. *(done)*
2. **Efficiency** — templates, reusable components, storyboard workflow, advanced assets, QA workflow. *(done)*
3. **Business** — clients, opportunities, analysis, outreach, portfolio, finances. *(done)*
4. **Advanced** — richer annotations, template parameters, integrations, automation. *(done)*

Every section in the app is built. Nothing is simulated: figures come from recorded data.
