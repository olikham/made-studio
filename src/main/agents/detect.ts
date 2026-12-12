import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AgentInfo, Settings } from '@shared/types'
import { childEnv, findExecutable, nodeBin, run } from '../proc'

export interface Command { file: string; prefix: string[] }
export interface SignIn { ok: boolean; detail: string; account: string | null }
/** Extra environment that points a CLI at one editor's own sign-in folder ({} = this computer's). */
export type Home = Record<string, string>

export function claudeCommand(settings: Settings): Command | null {
  const file = findExecutable(settings.claudePath || 'claude')
  if (!file) return null
  // An npm install can point at its script, which Node runs.
  return file.endsWith('.js') ? { file: nodeBin(), prefix: [file] } : { file, prefix: [] }
}

/** The npm install of Codex is a script shim; run its JavaScript entry with Node instead of a shell. */
export function codexCommand(settings: Settings): Command | null {
  const direct = findExecutable(settings.codexPath || 'codex')
  if (direct) return direct.endsWith('.js') ? { file: nodeBin(), prefix: [direct] } : { file: direct, prefix: [] }
  if (settings.codexPath) return null
  const roots = [process.env.APPDATA && join(process.env.APPDATA, 'npm'), dirname(nodeBin())].filter(Boolean) as string[]
  for (const root of roots) {
    const entry = join(root, 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
    if (existsSync(entry)) return { file: nodeBin(), prefix: [entry] }
  }
  return null
}

/** Pure: what `claude auth status` means for Made Studio. */
export function readClaudeStatus(stdout: string, stderr = ''): SignIn {
  try {
    const status = JSON.parse(stdout) as { loggedIn: boolean; authMethod?: string; subscriptionType?: string; email?: string }
    if (!status.loggedIn) return { ok: false, detail: 'Not signed in', account: null }
    if (status.authMethod !== 'claude.ai') {
      return { ok: false, detail: `Signed in with ${status.authMethod}, which may bill per use. Sign in again with a Claude plan.`, account: status.email ?? null }
    }
    const plan = status.subscriptionType ? status.subscriptionType[0].toUpperCase() + status.subscriptionType.slice(1) : 'plan'
    return { ok: true, detail: `Claude ${plan}`, account: status.email ?? null }
  } catch {
    return { ok: false, detail: stderr.trim().slice(0, 300) || 'Could not read the Claude sign-in status.', account: null }
  }
}

/** Pure: what `codex login status` means for Made Studio. */
export function readCodexStatus(text: string): SignIn {
  if (/using ChatGPT/i.test(text)) return { ok: true, detail: 'ChatGPT plan', account: null }
  if (/API key/i.test(text)) return { ok: false, detail: 'Signed in with an API key, which bills per use. Sign in again with ChatGPT.', account: null }
  return { ok: false, detail: 'Not signed in', account: null }
}

export async function claudeStatus(settings: Settings, home: Home = {}): Promise<SignIn> {
  const command = claudeCommand(settings)
  if (!command) return { ok: false, detail: 'Claude Code is not installed or the configured path is wrong.', account: null }
  const result = await run(command.file, [...command.prefix, 'auth', 'status'], { timeoutMs: 30_000, env: childEnv(home) })
    .catch((e: Error) => ({ code: 1, stdout: '', stderr: e.message }))
  return readClaudeStatus(result.stdout, result.stderr)
}

export async function codexStatus(settings: Settings, home: Home = {}): Promise<SignIn> {
  const command = codexCommand(settings)
  if (!command) return { ok: false, detail: 'Codex CLI is not installed. Install with "npm install -g @openai/codex".', account: null }
  const result = await run(command.file, [...command.prefix, 'login', 'status'], { timeoutMs: 30_000, env: childEnv(home) })
    .catch((e: Error) => ({ code: 1, stdout: '', stderr: e.message }))
  return readCodexStatus(`${result.stdout}\n${result.stderr}`)
}

interface CatalogModel { slug: string; display_name: string; visibility: string; supported_reasoning_levels?: { effort: string }[] }

export function parseCatalog(text: string): AgentInfo['models'] {
  const data = JSON.parse(text.slice(text.indexOf('{'))) as { models: CatalogModel[] }
  return data.models.filter((m) => m.visibility === 'list')
    .map((m) => ({ id: m.slug, label: m.display_name, efforts: (m.supported_reasoning_levels ?? []).map((l) => l.effort) }))
}

/**
 * Models the installed Codex CLI reports for itself. Its cache file is not used: other Codex apps
 * share it and can list models this CLI version cannot run.
 */
export async function codexModels(settings: Settings): Promise<AgentInfo['models']> {
  const command = codexCommand(settings)
  if (!command) return []
  try {
    const result = await run(command.file, [...command.prefix, 'debug', 'models'], { timeoutMs: 30_000 })
    return parseCatalog(result.stdout)
  } catch {
    return []
  }
}
const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
export const claudeModels: AgentInfo['models'] = [
  { id: 'sonnet', label: 'Sonnet (latest)', efforts: CLAUDE_EFFORTS },
  { id: 'opus', label: 'Opus (latest)', efforts: CLAUDE_EFFORTS },
  { id: 'haiku', label: 'Haiku (latest)', efforts: CLAUDE_EFFORTS },
  { id: 'fable', label: 'Fable (latest)', efforts: CLAUDE_EFFORTS }
]

/** Models per provider. Sign-in now lives on each editor; `available` reports whether the CLI is installed. */
export async function agentInfo(settings: Settings): Promise<AgentInfo[]> {
  const models = await codexModels(settings)
  const claude = claudeCommand(settings)
  const codex = codexCommand(settings)
  return [
    { id: 'claude', label: 'Claude', available: !!claude, detail: claude ? 'Claude Code installed' : 'Claude Code is not installed or the configured path is wrong.', models: claudeModels },
    { id: 'codex', label: 'Codex', available: !!codex, detail: codex ? 'Codex CLI installed' : 'Codex CLI is not installed. Install with "npm install -g @openai/codex".', models },
    { id: 'manual', label: 'Manual handoff', available: true, detail: 'Copy a prepared prompt into any tool.', models: [] }
  ]
}
