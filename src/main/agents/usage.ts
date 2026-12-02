/**
 * Plan limits per editor: how much of the 5-hour and weekly allowance each account has used.
 * Nothing here reads a token. Codex answers through its official app-server; Claude Code reports
 * its limits in the `rate_limit_event` it prints while it works.
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { EditorUsage, UsageWindow } from '@shared/types'
import { dirs } from '../env'
import { childEnv, killTree, run } from '../proc'
import type { Command, Home } from './detect'

export const NO_USAGE: EditorUsage = { fiveHour: null, week: null, checkedAt: null, source: null, plan: null, account: null }

type Windows = Pick<EditorUsage, 'fiveHour' | 'week'>

const fraction = (n: unknown): number | null => (typeof n === 'number' && Number.isFinite(n) ? Math.min(Math.max(n, 0), 1.5) : null)
const seconds = (n: unknown): number | null => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.round(n) : null)
const toWindow = (used: number | null, resetsAt: unknown): UsageWindow | null => (used === null ? null : { used, resetsAt: seconds(resetsAt) })

/** Pure: Claude Code's `rate_limit_event` line, or null if the line is something else. */
export function readClaudeLimits(line: string): Windows | null {
  let data: any
  try { data = JSON.parse(line) } catch { return null }
  if (data?.type !== 'rate_limit_event') return null
  const w = data.rate_limit_info?.unifiedWindows
  if (!w) return null
  const fiveHour = toWindow(fraction(w.five_hour?.utilization), w.five_hour?.resetsAt)
  const week = toWindow(fraction(w.seven_day?.utilization), w.seven_day?.resetsAt)
  return fiveHour || week ? { fiveHour, week } : null
}

/** Pure: the windows the agent panel stored as a `limits` event (older events have labels only). */
export function readLimitsEvent(windows: { label: string; used: number; resetsAt: number; key?: string }[]): Windows {
  const find = (key: string, label: string) => windows.find((w) => w.key === key || w.label === label)
  const pick = (w: (typeof windows)[number] | undefined) => (w ? toWindow(fraction(w.used), w.resetsAt) : null)
  return { fiveHour: pick(find('five_hour', '5-hour')), week: pick(find('seven_day', 'Weekly')) }
}

interface CodexWindow { usedPercent?: number; windowDurationMins?: number; resetsAt?: number }

/** Pure: Codex's `account/rateLimits/read` result. Windows are matched by length, not position. */
export function readCodexLimits(result: any): Windows & { plan: string | null } {
  const limits = result?.rateLimits ?? {}
  const all = [limits.primary, limits.secondary].filter(Boolean) as CodexWindow[]
  const pick = (minutes: number) => {
    const w = all.find((x) => x.windowDurationMins === minutes)
    return w ? toWindow(fraction((w.usedPercent ?? 0) / 100), w.resetsAt) : null
  }
  const plan = typeof limits.planType === 'string' && limits.planType ? limits.planType : null
  return { fiveHour: pick(300), week: pick(10080), plan }
}

export const planLabel = (plan: string | null) => (plan ? plan[0].toUpperCase() + plan.slice(1) : null)

/** Ask Codex's app-server for one account's limits. Free: it sends no prompt. */
export function codexUsage(command: Command, home: Home): Promise<Omit<EditorUsage, 'checkedAt' | 'source'>> {
  return new Promise((resolve, reject) => {
    const child = spawn(command.file, [...command.prefix, 'app-server'], { env: childEnv(home), windowsHide: true, shell: false, cwd: dirs.temp })
    let buffer = ''
    let account: string | null = null
    let settled = false
    const finish = (error: Error | null, value?: Omit<EditorUsage, 'checkedAt' | 'source'>) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      killTree(child)
      if (error) reject(error)
      else resolve(value!)
    }
    const timer = setTimeout(() => finish(new Error('Codex did not report its limits in time.')), 20_000)
    const send = (message: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
    child.on('error', (error) => finish(error))
    child.on('close', () => finish(new Error('Codex closed before reporting its limits.')))
    child.stdin.on('error', () => {})
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        let message: any
        try { message = JSON.parse(line) } catch { continue }
        if (message.id === 1) {
          send({ method: 'initialized' })
          send({ id: 2, method: 'account/read', params: {} })
        } else if (message.id === 2) {
          account = typeof message.result?.account?.email === 'string' ? message.result.account.email : null
          send({ id: 3, method: 'account/rateLimits/read' })
        } else if (message.id === 3) {
          if (message.error) return finish(new Error(String(message.error.message ?? 'Codex could not read its limits.')))
          const { plan, ...windows } = readCodexLimits(message.result)
          finish(null, { ...windows, plan, account })
        }
      }
    })
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'made-studio', version: '0.1.0' } } })
  })
}

/** Pure: the arguments for the smallest Claude prompt that still reports the account's limits. */
export const claudeCheckArgs = () => [
  '-p', '--output-format', 'stream-json', '--verbose', '--model', 'haiku', '--max-turns', '1',
  '--setting-sources', 'project,local', '--strict-mcp-config', '--no-session-persistence', '--tools', ''
]

/** Send Claude one tiny prompt (a sliver of the 5-hour allowance) and read the limits it reports. */
export async function claudeUsage(command: Command, home: Home): Promise<Windows> {
  const dir = mkdtempSync(join(dirs.ask, 'usage-'))
  let found: Windows | null = null
  let billed = false
  try {
    const result = await run(command.file, [...command.prefix, ...claudeCheckArgs()], {
      cwd: dir, env: childEnv(home), input: 'Reply with the single word: ok', timeoutMs: 90_000,
      onLine: (line, stream) => {
        if (stream !== 'stdout') return
        if (line.includes('"subtype":"init"') && /"apiKeySource":"(?!none")/.test(line)) billed = true
        found = readClaudeLimits(line) ?? found
      }
    })
    if (billed) throw new Error('Claude Code is using an API key here, so limits do not apply. Sign in with a Claude plan.')
    if (found) return found
    if (result.timedOut) throw new Error('Claude took too long to answer.')
    throw new Error('Claude did not report its limits. Update Claude Code and try again.')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
