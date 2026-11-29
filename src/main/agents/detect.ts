import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AgentInfo, Settings } from '@shared/types'
import { findExecutable, nodeBin, run } from '../proc'

export interface Command { file: string; prefix: string[] }

export function claudeCommand(settings: Settings): Command | null {
  const file = findExecutable(settings.claudePath || 'claude')
  return file ? { file, prefix: [] } : null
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

export async function claudeStatus(settings: Settings): Promise<{ ok: boolean; detail: string }> {
  const command = claudeCommand(settings)
  if (!command) return { ok: false, detail: 'Claude Code is not installed or the configured path is wrong.' }
  const result = await run(command.file, ['auth', 'status'], { timeoutMs: 30_000 }).catch((e: Error) => ({ code: 1, stdout: '', stderr: e.message }))
  try {
    const status = JSON.parse(result.stdout) as { loggedIn: boolean; authMethod?: string; subscriptionType?: string }
    if (!status.loggedIn) return { ok: false, detail: 'Not signed in. Run "claude auth login".' }
    if (status.authMethod !== 'claude.ai') return { ok: false, detail: `Signed in with ${status.authMethod}, which may bill per use. Sign in with your Claude plan.` }
    return { ok: true, detail: `Signed in · Claude ${status.subscriptionType ?? 'plan'}` }
  } catch {
    return { ok: false, detail: result.stderr.trim().slice(0, 300) || 'Could not read the Claude sign-in status.' }
  }
}

export async function codexStatus(settings: Settings): Promise<{ ok: boolean; detail: string }> {
  const command = codexCommand(settings)
  if (!command) return { ok: false, detail: 'Codex CLI is not installed. Install with "npm install -g @openai/codex".' }
  const result = await run(command.file, [...command.prefix, 'login', 'status'], { timeoutMs: 30_000 }).catch((e: Error) => ({ code: 1, stdout: '', stderr: e.message }))
  const text = `${result.stdout}\n${result.stderr}`
  if (/using ChatGPT/i.test(text)) return { ok: true, detail: 'Signed in with ChatGPT' }
  if (/API key/i.test(text)) return { ok: false, detail: 'Signed in with an API key, which bills per use. Run "codex login" and choose ChatGPT.' }
  return { ok: false, detail: 'Not signed in. Run "codex login".' }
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

export async function agentInfo(settings: Settings): Promise<AgentInfo[]> {
  const [claude, codex, models] = await Promise.all([claudeStatus(settings), codexStatus(settings), codexModels(settings)])
  return [
    { id: 'claude', label: 'Claude', available: claude.ok, detail: claude.detail, models: claudeModels },
    { id: 'codex', label: 'Codex', available: codex.ok, detail: codex.detail, models },
    { id: 'manual', label: 'Manual handoff', available: true, detail: 'Copy a prepared prompt into any tool.', models: [] }
  ]
}
