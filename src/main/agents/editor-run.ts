/**
 * One-off runs outside a project, on the editor the user chose: answering a question, looking at pictures, or
 * building one scene in its own folder. Claude and ChatGPT (Codex) get the same job under the same limits.
 */
import type { ChildProcess } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Provider, Settings } from '@shared/types'
import { log } from '../env'
import { childEnv, killTree, run } from '../proc'
import { claudeArgs, claudeParser, CODEX_NO_APPROVALS, codexParser, signInFailure } from './adapters'
import { claudeCommand, codexCommand, type Command } from './detect'
import type { Editors } from './editors'
import { readLimitsEvent } from './usage'

/**
 * look: can see files in its folder. none: no tools. web: can search and read the web, and no files.
 * build: can also write in its folder and run the safe HyperFrames commands, apart from check.
 */
export type RunMode = 'look' | 'none' | 'web' | 'build'
/** Files the prompt tells it to open, as paths in `cwd`. Claude opens them itself; Codex is handed them. */
export interface Shown { pictures?: string[]; notes?: string[] }
export interface AskRun extends Shown { cwd: string; mode: RunMode; timeoutMs?: number; onSpawn: (child: ChildProcess) => void; onTool: (count: number) => void }
export type Ask = (prompt: string, o: AskRun) => Promise<string>

/** The plan's allowance ran out. Not a failure of the work: it can carry on after `resetsAt` (seconds). */
export class LimitReached extends Error {
  constructor(public resetsAt: number | null, editor = 'This editor') {
    const far = !!resetsAt && resetsAt * 1000 - Date.now() > 20 * 3600_000
    super(`${editor}’s limit is reached. ${resetsAt ? `It resets at ${new Date(resetsAt * 1000).toLocaleString('en-GB', { ...(far ? { weekday: 'long' } : {}), hour: '2-digit', minute: '2-digit' })}.` : 'Try again after it resets.'} You can also choose another editor.`)
  }
}
/** The chosen editor cannot be asked at all: removed, signed out, not allowed or not installed. Nothing else is asked instead. */
export class CannotAsk extends Error {}

const SPENT = /(usage|rate|session|weekly|5-hour|your) limit|limit reached/i
/** Pure: whether a failed run failed because a limit is spent. `now` is in milliseconds. */
export function limitFrom(windows: { used: number; resetsAt: number | null }[], editor: string, now: number, text = ''): LimitReached | null {
  const spent = windows.flatMap((w) => w.used >= 1 && w.resetsAt && w.resetsAt * 1000 > now ? [w.resetsAt] : [])
  if (spent.length) return new LimitReached(Math.max(...spent), editor)
  return SPENT.test(text) ? new LimitReached(null, editor) : null
}

// ---------------------------------------------------------------- what each run may do (pure)

export function claudeRunArgs(o: { model: string; effort: string; mode: RunMode }): string[] {
  // `check` is the app's job here. Run by Claude it also leaves a process behind, which holds the folder for five minutes.
  if (o.mode === 'build') return [...claudeArgs({ model: o.model, effort: o.effort, resume: null, allowed: [] }), 'Bash(hyperframes check *)', 'PowerShell(hyperframes check *)']
  return [
    '-p', '--output-format', 'stream-json', '--verbose', '--no-session-persistence',
    '--setting-sources', 'project,local', '--strict-mcp-config', '--permission-prompts', 'none',
    ...(o.model ? ['--model', o.model] : []),
    ...(o.effort ? ['--effort', o.effort] : []),
    '--tools', ...(o.mode === 'look' ? ['Read'] : o.mode === 'web' ? ['WebSearch,WebFetch', '--allowedTools', 'WebSearch', 'WebFetch'] : [''])
  ]
}

/** How Codex opens files. On Windows its sandbox cannot limit reading to one folder, so a run that only looks has neither. */
const FILE_TOOLS = ['shell_tool', 'view_image']
/** Parts of Codex that reach accounts, other programs or more of the plan than one answer needs. */
const EXTRAS = ['apps', 'plugins', 'multi_agent', 'image_generation', 'goals', 'sleep_tool', 'browser_use', 'computer_use', 'tool_suggest']

/** What to switch off, from `codex features list`. Codex refuses to start when told to switch off something it does not know. */
export function offSwitches(features: string): string[] {
  const known = new Set(features.split('\n').map((l) => l.trim().split(/\s+/)[0]))
  if (!known.has('shell_tool')) throw new CannotAsk('This version of Codex cannot be kept away from your files. Update Codex and Made Studio, or choose another editor.')
  return [...FILE_TOOLS, ...EXTRAS].filter((f) => known.has(f))
}

export function codexRunArgs(o: { model: string; effort: string; mode: RunMode; dir: string; images: string[]; off: string[]; windows: boolean }): string[] {
  const build = o.mode === 'build'
  return [
    // Live web search is a top-level flag.
    ...(o.mode === 'web' ? ['--search'] : []),
    'exec', '--json', '--skip-git-repo-check', '--ignore-user-config', ...(build ? [] : ['--ephemeral']),
    '--sandbox', build ? 'workspace-write' : 'read-only', '-C', o.dir, ...CODEX_NO_APPROVALS,
    ...(build && o.windows ? ['-c', 'windows.sandbox="elevated"'] : []),
    ...o.off.filter((f) => !build || !FILE_TOOLS.includes(f)).flatMap((f) => ['--disable', f]),
    ...(o.mode === 'web' ? [] : ['-c', 'web_search="disabled"']),
    ...(o.effort ? ['-c', `model_reasoning_effort="${o.effort}"`] : []),
    ...(o.model ? ['-m', o.model] : []),
    // The "=" form takes exactly one value, so it cannot swallow the trailing "-", which reads the prompt from stdin.
    ...o.images.map((path) => `--image=${path}`), '-'
  ]
}

/** Windows allows about 32,000 characters in one command, and each picture is a path in it. */
const MOST_PICTURES = 80, PATHS_ROOM = 18_000, NOTES_ROOM = 300_000

/** Codex cannot open the files a prompt names when it only looks, or start a browser when it builds. This hands it the files and says so. */
export function forCodex(prompt: string, o: Pick<AskRun, 'cwd' | 'mode'> & Shown): { prompt: string; images: string[] } {
  const there = (o.pictures ?? []).filter((p) => existsSync(join(o.cwd, p)))
  const longest = Math.max(1, ...there.map((p) => join(o.cwd, p).length + 12)), most = Math.min(MOST_PICTURES, Math.floor(PATHS_ROOM / longest))
  // Too many to send: an even spread says more than the first few.
  const shown = there.length <= most ? there : Array.from({ length: most }, (_, i) => there[Math.floor((i * there.length) / most)])
  const files = o.mode === 'build' ? [] : (o.notes ?? []).filter((n) => existsSync(join(o.cwd, n))), room = Math.floor(NOTES_ROOM / Math.max(1, files.length))
  const notes = files.map((name) => {
    const text = readFileSync(join(o.cwd, name), 'utf8')
    return `<file name="${name}"${text.length > room ? ' shortened="true"' : ''}>\n${text.slice(0, room)}\n</file>`
  })
  const pictures = shown.length ? `Attached pictures, in this order:\n${shown.map((p, i) => `${i + 1}. ${p}`).join('\n')}` : ''
  const before = o.mode === 'build'
    ? ['## How this run works\nYour sandbox cannot start a browser, so `hyperframes snapshot` does not work here. Where you are told to look at your own snapshots, run `hyperframes lint <folder>` and read your code against the measurements instead. Made Studio renders the scene when you finish and shows you the result.', pictures && `${pictures}\nYou do not need to open these again.`]
    : shown.length || notes.length
      ? [`## How this run works\nYou cannot open files or run commands here. Everything you can use is in this message. Where you are told to open a file, look at the attached picture or read the text below with that name. ${there.length > shown.length ? 'Only some of the pictures named could be attached. ' : ''}If something named is not here, work from what is.`, pictures, ...notes]
      : []
  return { prompt: before.length ? [...before.filter(Boolean), '## The task', prompt].join('\n\n') : prompt, images: shown.map((p) => join(o.cwd, p)) }
}

// ---------------------------------------------------------------- running

const COMPANY: Record<Provider, string> = { claude: 'Claude', codex: 'ChatGPT' }
const PROGRAM: Record<Provider, string> = { claude: 'Claude Code', codex: 'Codex' }

/** Asked before each Codex run, so an update to Codex is noticed. It is quick and uses no allowance. */
const switchesOf = async (command: Command, env: Record<string, string>) =>
  offSwitches((await run(command.file, [...command.prefix, 'features', 'list'], { env: childEnv(env), timeoutMs: 30_000 })).stdout)

/** A way to ask one editor. Throws CannotAsk when it cannot be used now; another is never used in its place. */
export async function askOn(editors: Editors, settings: Settings, editorId: string): Promise<Ask> {
  if (!editorId) throw new CannotAsk('Choose an editor for this first.')
  const row = editors.find(editorId)
  if (!row) throw new CannotAsk('The editor chosen for this has been removed. Choose another one.')
  const { provider, name } = row
  if (!settings.consent[provider]) throw new CannotAsk(`${COMPANY[provider]} has not been allowed to receive your content yet. Allow it in Settings › Agent tools.`)
  const signedOut = `${name} is not signed in. Sign it in from Settings › Editors, or choose another editor.`
  if (!(await editors.signIn(row)).ok) throw new CannotAsk(signedOut)
  const command = provider === 'claude' ? claudeCommand(settings) : codexCommand(settings)
  if (!command) throw new CannotAsk(`The ${PROGRAM[provider]} program was not found.`)
  const { env } = editors.resolve(row.id), off = provider === 'codex' ? await switchesOf(command, env) : []

  return async (prompt, o) => {
    const codex = provider === 'codex' ? forCodex(prompt, o) : null
    const args = codex ? codexRunArgs({ model: row.model, effort: row.effort, mode: o.mode, dir: o.cwd, images: codex.images, off, windows: process.platform === 'win32' })
      : claudeRunArgs({ model: row.model, effort: row.effort, mode: o.mode })
    let answer = '', failure = '', tools = 0, child: ChildProcess | null = null, strayed = false
    let windows: { used: number; resetsAt: number | null }[] = []
    const timeoutMs = o.timeoutMs ?? 30 * 60_000
    const parser = (codex ? codexParser : claudeParser)((event, live) => {
      if (event.t === 'tool' && event.status === 'running') o.onTool(++tools)
      if (event.t === 'error') failure = event.text
      if (event.t === 'limits') {
        windows = event.windows
        try { editors.recordUsage(row.id, readLimitsEvent(event.windows), 'edit') } catch (error) { log('error', 'record limits', error) }
      }
      if (!codex) return
      // Codex's last message is its answer.
      if (event.t === 'text' && !live) answer = event.text
      // Its file tools are switched off, so this should never happen. If it does, what it read must not be used.
      if (event.t === 'tool' && event.name === 'Command' && o.mode !== 'build') { strayed = true; if (child) killTree(child) }
    })
    const result = await run(command.file, [...command.prefix, ...args], {
      cwd: o.cwd, env: childEnv(env), input: codex?.prompt ?? prompt, timeoutMs,
      // Its pictures come with the message, so they have all been seen from the start.
      onSpawn: (c) => { child = c; o.onSpawn(c); if (codex?.images.length) o.onTool(tools = codex.images.length) },
      onLine: (text, stream) => {
        if (stream === 'stderr') return
        parser.line(text)
        if (parser.state.billingBlocked && child) killTree(child)
        if (!codex && text.includes('"type":"result"')) try { answer = String((JSON.parse(text) as { result?: string }).result ?? '') } catch { /* not the result line */ }
      }
    })
    if (strayed) throw new Error(`${name} tried to run a command where it may only answer, so it was stopped. Try again, or choose another editor.`)
    if (result.timedOut) throw new Error(`${name} worked for ${Math.round(timeoutMs / 60_000)} minutes and was stopped. Try again, with less at once if you can.`)
    if (parser.state.failed || result.code !== 0 || !answer.trim()) {
      const text = failure || result.stderr.trim().split('\n').slice(-3).join(' ').slice(0, 400)
      if (parser.state.billingBlocked) throw new Error(text)
      // Codex does not report its limits while it works. Reading them is free and says when they reset.
      if (codex && SPENT.test(text)) { const u = await editors.checkUsage(row.id).catch(() => null); windows = [u?.fiveHour, u?.week].flatMap((w) => w ?? []) }
      throw limitFrom(windows, name, Date.now(), text) ?? (signInFailure(text) ? new CannotAsk(signedOut) : new Error(text || `${name} stopped without an answer.`))
    }
    return answer
  }
}
