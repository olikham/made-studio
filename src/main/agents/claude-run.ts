/** One-off Claude runs outside a project: looking at pictures, or building one scene in its own folder. */
import type { ChildProcess } from 'node:child_process'
import type { Settings } from '@shared/types'
import { log } from '../env'
import { childEnv, killTree, run } from '../proc'
import { claudeArgs, claudeParser } from './adapters'
import { claudeCommand } from './detect'
import type { Editors } from './editors'
import { readLimitsEvent } from './usage'

/** look: can open files in its folder. none: no tools. build: can also write there and run the safe HyperFrames commands, apart from check. */
export type RunMode = 'look' | 'none' | 'build'
export interface AskRun { cwd: string; mode: RunMode; timeoutMs?: number; onSpawn: (child: ChildProcess) => void; onTool: (count: number) => void }
export type Ask = (prompt: string, o: AskRun) => Promise<string>

/** The plan's allowance ran out. Not a failure of the work: it can carry on after `resetsAt` (seconds). */
export class LimitReached extends Error {
  constructor(public resetsAt: number | null) {
    super(`Claude’s limit is reached. ${resetsAt ? `Try again after ${new Date(resetsAt * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.` : 'Try again after it resets.'}`)
  }
}

/** Pure: whether a run failed because a limit is spent. `now` is in milliseconds. */
export function limitFrom(windows: { used: number; resetsAt: number }[], failed: boolean, now: number, text = ''): LimitReached | null {
  if (!failed) return null
  const spent = windows.filter((w) => w.used >= 1 && w.resetsAt * 1000 > now)
  if (spent.length) return new LimitReached(Math.max(...spent.map((w) => w.resetsAt)))
  return /(usage|rate|session|weekly|5-hour|your) limit|limit reached/i.test(text) ? new LimitReached(null) : null
}

/** Pure: what Claude may do in each kind of run. */
export function runArgs(o: { model: string; effort: string; mode: RunMode }): string[] {
  // `check` is the app's job here. Run by Claude it also leaves a process behind, which holds the folder for five minutes.
  if (o.mode === 'build') return [...claudeArgs({ model: o.model, effort: o.effort, resume: null, allowed: [] }), 'Bash(hyperframes check *)', 'PowerShell(hyperframes check *)']
  return [
    '-p', '--output-format', 'stream-json', '--verbose', '--no-session-persistence',
    '--setting-sources', 'project,local', '--strict-mcp-config', '--permission-prompts', 'none',
    ...(o.model ? ['--model', o.model] : []),
    ...(o.effort ? ['--effort', o.effort] : []),
    '--tools', o.mode === 'look' ? 'Read' : ''
  ]
}

/** Finds a signed-in Claude editor and returns a way to ask it. Throws when there is none. `what` opens the reason, such as "Styles are trained". */
export async function claudeFor(editors: Editors, settings: Settings, what: string): Promise<Ask> {
  const row = await editors.signedIn('claude')
  if (!row) throw new Error(`${what} by Claude. Add a Claude editor in Editors.`)
  if (!settings.consent.claude) throw new Error('Claude has not been allowed to receive your content yet. Allow it in Settings › Agent tools.')
  if (!(await editors.signIn(row)).ok) throw new Error(`${row.name} is not signed in. Sign it in from Settings › Editors.`)
  const command = claudeCommand(settings)
  if (!command) throw new Error('The Claude Code program was not found.')
  const { env } = editors.resolve(row.id)
  return async (prompt, o) => {
    let answer = '', failure = '', tools = 0, child: ChildProcess | null = null
    let windows: { used: number; resetsAt: number }[] = []
    const timeoutMs = o.timeoutMs ?? 30 * 60_000
    const parser = claudeParser((event) => {
      if (event.t === 'tool' && event.status === 'running') o.onTool(++tools)
      if (event.t === 'error') failure = event.text
      if (event.t === 'limits') {
        windows = event.windows
        try { editors.recordUsage(row.id, readLimitsEvent(event.windows), 'edit') } catch (error) { log('error', 'record limits', error) }
      }
    })
    const result = await run(command.file, [...command.prefix, ...runArgs({ model: row.model, effort: row.effort, mode: o.mode })], {
      cwd: o.cwd, env: childEnv(env), input: prompt, timeoutMs,
      onSpawn: (c) => { child = c; o.onSpawn(c) },
      onLine: (text, stream) => {
        if (stream === 'stderr') return
        parser.line(text)
        if (parser.state.billingBlocked && child) killTree(child)
        if (text.includes('"type":"result"')) try { answer = String((JSON.parse(text) as { result?: string }).result ?? '') } catch { /* not the result line */ }
      }
    })
    if (result.timedOut) throw new Error(`Claude worked for ${Math.round(timeoutMs / 60_000)} minutes and was stopped. Try again, with less at once if you can.`)
    if (parser.state.failed || result.code !== 0 || !answer) {
      const text = failure || result.stderr.trim().split('\n').slice(-3).join(' ').slice(0, 400)
      throw (parser.state.billingBlocked ? null : limitFrom(windows, true, Date.now(), text)) ?? new Error(text || 'Claude stopped without an answer.')
    }
    return answer
  }
}
