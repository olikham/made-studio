import { randomUUID } from 'node:crypto'
import type { ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { ROLES, type Editor, type EditorInput, type EditorUsage, type Provider, type RoleId, type SignInState, type StudioEvent, type UsageSource } from '@shared/types'
import type { Database } from '../db'
import { openInBrowser, type InstalledBrowser } from '../browsers'
import { dirs, log, signInOpener } from '../env'
import { isInside } from '../paths'
import { childEnv, killTree, run } from '../proc'
import type { SettingsStore } from '../settings'
import { codexSignIn } from './codex-signin'
import { claudeCommand, claudeStatus, codexCommand, codexStatus, type Home, type SignIn } from './detect'
import { claudeUsage, codexUsage, NO_USAGE, planLabel, readLimitsEvent } from './usage'

interface Row { id: string; provider: Provider; name: string; managed: number; model: string; effort: string; role: RoleId; createdAt: string }

const identifier = z.string().max(80).regex(/^[\w.\-\[\]]*$/)
export const editorInput = z.object({
  provider: z.enum(['claude', 'codex']),
  name: z.string().trim().min(1, 'Name the editor').max(60),
  managed: z.boolean(),
  model: identifier.optional(),
  effort: identifier.optional(),
  role: z.enum(Object.keys(ROLES) as [RoleId, ...RoleId[]]).optional()
})
const editorPatch = editorInput.pick({ name: true, model: true, effort: true, role: true }).partial()

/** Pure: the environment that points a CLI at an editor's own sign-in folder. */
export function homeEnv(provider: Provider, home: string | null): Home {
  if (!home) return {}
  return provider === 'claude' ? { CLAUDE_CONFIG_DIR: home } : { CODEX_HOME: home }
}

/** Pure: the sign-in link Claude Code handed to the opener, if it is one we are willing to open. */
export function readSignInUrl(raw: string): string | null {
  const text = raw.trim().replace(/^"+|"+$/g, '').trim()
  try {
    const url = new URL(text)
    const trusted = url.protocol === 'https:' && /(^|\.)(claude\.com|claude\.ai|anthropic\.com)$/.test(url.hostname)
    return trusted ? url.href : null
  } catch {
    return null
  }
}

const ANSI = new RegExp(String.raw`\u001b\[[0-9;]*m`, 'g')

interface Attempt { child: ChildProcess | null; window: Electron.BrowserWindow | null; url: string | null; external: boolean; done: boolean; urlFile: string | null }

export class Editors {
  /** What an editor is doing outside projects, in words, so it is not removed half way. */
  busyWith: (id: string) => string | null = () => null
  private status = new Map<string, { at: number; value: SignIn }>()
  private attempts = new Map<string, Attempt>()
  private checking = new Map<string, Promise<EditorUsage>>()

  constructor(
    private db: Database, private settings: SettingsStore, private send: (event: StudioEvent) => void,
    private working: () => Map<string, string>
  ) {}

  /** The first run gets one editor per installed CLI, using this computer's existing sign-ins. */
  seed(): void {
    if (this.db.get('SELECT 1 FROM editors')) return
    const s = this.settings.get()
    const now = new Date().toISOString()
    const add = (provider: Provider, name: string, model: string, effort: string) =>
      this.db.run('INSERT INTO editors(id,provider,name,managed,model,effort,role,createdAt) VALUES(?,?,?,?,?,?,?,?)', randomUUID(), provider, name, 0, model, effort, 'editor', now)
    if (claudeCommand(s)) add('claude', 'Claude', s.claudeModel, s.claudeEffort)
    if (codexCommand(s)) add('codex', 'ChatGPT', s.codexModel, s.codexEffort)
  }

  private rows(): Row[] { return this.db.all<Row>('SELECT * FROM editors ORDER BY createdAt') }

  private row(id: string): Row {
    const row = this.db.get<Row>('SELECT * FROM editors WHERE id = ?', id)
    if (!row) throw new Error('That editor no longer exists.')
    return row
  }

  home(row: Row): string | null { return row.managed ? join(dirs.editors, row.id) : null }

  /** The editor record plus the environment its CLI must run with. */
  resolve(id: string): { editor: Row; env: Home } {
    const editor = this.row(id)
    const home = this.home(editor)
    if (home) mkdirSync(home, { recursive: true })
    return { editor, env: homeEnv(editor.provider, home) }
  }

  find(id: string): Row | null { return this.db.get<Row>('SELECT * FROM editors WHERE id = ?', id) ?? null }

  /** A signed-in editor of one provider, or its first editor when none is signed in. */
  async signedIn(provider: Provider): Promise<Row | null> {
    const rows = this.rows().filter((r) => r.provider === provider)
    for (const row of rows) if ((await this.signIn(row)).ok) return row
    return rows[0] ?? null
  }

  async signIn(row: Row, fresh = false): Promise<SignIn> {
    const cached = this.status.get(row.id)
    if (!fresh && cached && Date.now() - cached.at < 30_000) return cached.value
    const { env } = this.resolve(row.id)
    const settings = this.settings.get()
    const value = row.provider === 'claude' ? await claudeStatus(settings, env) : await codexStatus(settings, env)
    this.status.set(row.id, { at: Date.now(), value })
    return value
  }

  private async toEditor(row: Row, fresh = false): Promise<Editor> {
    const status = await this.signIn(row, fresh)
    const working = [...this.working().entries()].filter(([, editorId]) => editorId === row.id).map(([projectId]) => projectId)
    const usage = this.usage(row.id)
    // `codex login status` names neither the plan nor the account; the limits read does.
    const detail = status.ok && row.provider === 'codex' && usage.plan ? `ChatGPT ${usage.plan}` : status.detail
    return {
      id: row.id, provider: row.provider, name: row.name, managed: !!row.managed, model: row.model, effort: row.effort, role: row.role,
      createdAt: row.createdAt, signedIn: status.ok, detail, account: status.account ?? (status.ok ? usage.account : null), working, usage
    }
  }

  /** The limits last seen for one editor. Claude edits made before this was stored are read back from history. */
  usage(id: string): EditorUsage {
    const row = this.db.get<{ data: string; checkedAt: string; source: UsageSource }>('SELECT data, checkedAt, source FROM editor_usage WHERE editorId = ?', id)
    if (row) return { ...NO_USAGE, ...(JSON.parse(row.data) as Partial<EditorUsage>), checkedAt: row.checkedAt, source: row.source }
    const past = this.db.get<{ data: string; startedAt: string }>(
      `SELECT e.data, s.startedAt FROM events e JOIN sessions s ON s.id = e.sessionId
       WHERE s.editorId = ? AND e.data LIKE '{"t":"limits"%' ORDER BY e.seq DESC LIMIT 1`, id)
    if (!past) return NO_USAGE
    const event = JSON.parse(past.data) as { windows: { label: string; used: number; resetsAt: number; key?: string }[] }
    return { ...NO_USAGE, ...readLimitsEvent(event.windows), checkedAt: past.startedAt, source: 'edit' }
  }

  /** Store what an account reported. Fields left out keep their last known value. */
  recordUsage(id: string, value: Partial<Omit<EditorUsage, 'checkedAt' | 'source'>>, source: UsageSource): EditorUsage {
    if (!this.db.get('SELECT 1 FROM editors WHERE id = ?', id)) return NO_USAGE
    const previous = this.usage(id)
    const next: EditorUsage = {
      fiveHour: value.fiveHour !== undefined ? value.fiveHour : previous.fiveHour,
      week: value.week !== undefined ? value.week : previous.week,
      plan: value.plan ?? previous.plan, account: value.account ?? previous.account,
      checkedAt: new Date().toISOString(), source
    }
    const { checkedAt, source: _, ...data } = next
    this.db.run('INSERT INTO editor_usage(editorId, data, checkedAt, source) VALUES(?,?,?,?) ON CONFLICT(editorId) DO UPDATE SET data = excluded.data, checkedAt = excluded.checkedAt, source = excluded.source',
      id, JSON.stringify(data), checkedAt, source)
    this.send({ type: 'editors-changed' })
    return next
  }

  /**
   * Read an editor's limits now. ChatGPT editors ask Codex directly (free); Claude editors send one
   * tiny Haiku prompt, which uses a sliver of the 5-hour allowance, because Claude Code only reports
   * its limits while it works.
   */
  checkUsage(id: string): Promise<EditorUsage> {
    const running = this.checking.get(id)
    if (running) return running
    const work = (async () => {
      const row = this.row(id)
      const status = await this.signIn(row)
      if (!status.ok) throw new Error(`${row.name} is not signed in.`)
      const { env } = this.resolve(id)
      const s = this.settings.get()
      if (row.provider === 'codex') {
        const command = codexCommand(s)
        if (!command) throw new Error('The Codex command-line tool is not installed.')
        const value = await codexUsage(command, env)
        return this.recordUsage(id, { ...value, plan: planLabel(value.plan) }, 'live')
      }
      if ([...this.working().values()].includes(id)) throw new Error(`${row.name} is editing right now; its limits update as it works.`)
      const command = claudeCommand(s)
      if (!command) throw new Error('Claude Code is not installed.')
      return this.recordUsage(id, { ...(await claudeUsage(command, env)), plan: status.detail.replace(/^Claude /, '') || null, account: status.account }, 'check')
    })().finally(() => this.checking.delete(id))
    this.checking.set(id, work)
    return work
  }

  list(fresh = false): Promise<Editor[]> { return Promise.all(this.rows().map((r) => this.toEditor(r, fresh))) }
  get(id: string): Promise<Editor> { return this.toEditor(this.row(id)) }

  async create(raw: EditorInput): Promise<Editor> {
    const input = editorInput.parse(raw)
    if (!input.managed && this.rows().some((r) => r.provider === input.provider && !r.managed)) {
      throw new Error(`An editor already uses this computer's ${input.provider === 'claude' ? 'Claude Code' : 'Codex'} sign-in.`)
    }
    const s = this.settings.get()
    const id = randomUUID()
    this.db.run('INSERT INTO editors(id,provider,name,managed,model,effort,role,createdAt) VALUES(?,?,?,?,?,?,?,?)',
      id, input.provider, input.name, input.managed ? 1 : 0,
      input.model ?? (input.provider === 'claude' ? s.claudeModel : s.codexModel),
      input.effort ?? (input.provider === 'claude' ? s.claudeEffort : s.codexEffort),
      input.role ?? 'editor', new Date().toISOString())
    this.send({ type: 'editors-changed' })
    return this.get(id)
  }

  async update(id: string, raw: Partial<Pick<Editor, 'name' | 'model' | 'effort' | 'role'>>): Promise<Editor> {
    const patch = editorPatch.parse(raw)
    this.row(id)
    for (const [key, value] of Object.entries(patch)) {
      if (value !== undefined) this.db.run(`UPDATE editors SET ${key} = ? WHERE id = ?`, value, id)
    }
    this.send({ type: 'editors-changed' })
    return this.get(id)
  }

  async remove(id: string): Promise<void> {
    const row = this.row(id)
    if ([...this.working().values()].includes(id)) throw new Error('This editor is working on a project. Stop it first.')
    const busy = this.busyWith(id)
    if (busy) throw new Error(`This editor is ${busy}. Stop it first.`)
    this.cancel(id)
    const home = this.home(row)
    if (home) {
      await this.signOut(id).catch(() => {})
      // Only ever delete inside Made Studio's own editors folder.
      if (isInside(dirs.editors, home) && home !== dirs.editors && existsSync(home)) {
        // A sign-in cancelled a moment ago may still be letting go of its files.
        await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
      }
    }
    this.db.run('DELETE FROM editors WHERE id = ?', id)
    this.status.delete(id)
    this.send({ type: 'editors-changed' })
  }

  async signOut(id: string): Promise<void> {
    const row = this.row(id)
    if (!row.managed) throw new Error('This editor uses this computer’s own sign-in. Sign out in a terminal if you need to.')
    const { env } = this.resolve(id)
    const s = this.settings.get()
    const command = row.provider === 'claude' ? claudeCommand(s) : codexCommand(s)
    if (!command) throw new Error('The command-line tool is not installed.')
    await run(command.file, [...command.prefix, ...(row.provider === 'claude' ? ['auth', 'logout'] : ['logout'])], { env: childEnv(env), timeoutMs: 30_000 })
    this.status.delete(id)
    this.send({ type: 'editors-changed' })
  }

  private emit(editorId: string, state: SignInState) { this.send({ type: 'signin', editorId, state }) }

  /**
   * Start the official CLI sign-in for one editor. Claude always opens in a private window with its own
   * cookies; ChatGPT opens in `browser`, or in a private window when none is given.
   */
  async startSignIn(id: string, openWindow: (url: string, title: string, onClosed: () => void) => Electron.BrowserWindow, browser: InstalledBrowser | null = null): Promise<void> {
    const row = this.row(id)
    if (!row.managed) throw new Error('This editor uses this computer’s own sign-in. Run "claude auth login" or "codex login" in a terminal to change it.')
    if (this.attempts.has(id)) this.cancel(id)
    const { env } = this.resolve(id)
    const s = this.settings.get()
    const command = row.provider === 'claude' ? claudeCommand(s) : codexCommand(s)
    if (!command) throw new Error('The command-line tool is not installed.')
    const attempt: Attempt = { child: null, window: null, url: null, external: false, done: false, urlFile: null }
    this.attempts.set(id, attempt)
    this.emit(id, { stage: 'starting' })
    const title = `Sign in · ${row.name}`
    const show = (url: string) => {
      attempt.url = url
      if (attempt.done || attempt.external) return
      attempt.window = openWindow(url, title, () => {
        attempt.window = null
        // Closing the window abandons the sign-in, unless it moved to the default browser.
        if (!attempt.done && !attempt.external) this.cancel(id)
      })
    }

    if (row.provider === 'codex') {
      codexSignIn(command, env, (child) => { attempt.child = child }, async (url) => {
        if (attempt.done) return
        attempt.external = !!browser
        if (browser) await openInBrowser(browser, url)
        if (attempt.done) return
        this.emit(id, browser ? { stage: 'browser', name: browser.name } : { stage: 'window', url })
        show(url)
      }).then(async () => {
        const status = await this.signIn(row, true)
        if (!status.ok) throw new Error(status.detail)
        return status
      }).then((status) => this.settle(id, attempt, { stage: 'done', account: status.account }),
        (error: Error) => this.settle(id, attempt, { stage: 'failed', error: error.message.slice(0, 400) }))
      return
    }

    let poll: NodeJS.Timeout | null = null
    attempt.urlFile = join(dirs.temp, `signin-${id}.txt`)
    rmSync(attempt.urlFile, { force: true })
    const extra: Home = { ...env, BROWSER: signInOpener, MS_SIGNIN_URL_FILE: attempt.urlFile }
    poll = setInterval(() => {
      if (!attempt.urlFile || !existsSync(attempt.urlFile)) return
      const url = readSignInUrl(readFileSync(attempt.urlFile, 'utf8'))
      rmSync(attempt.urlFile, { force: true })
      if (!url) return
      if (poll) clearInterval(poll)
      this.emit(id, { stage: 'window', url })
      show(url)
    }, 250)

    run(command.file, [...command.prefix, 'auth', 'login', '--claudeai'], {
      env: childEnv(extra), timeoutMs: 15 * 60_000,
      onSpawn: (child) => { attempt.child = child }
    }).then(async (result) => {
      if (poll) clearInterval(poll)
      if (attempt.done) return
      attempt.done = true
      attempt.window?.close()
      this.attempts.delete(id)
      if (attempt.urlFile) rmSync(attempt.urlFile, { force: true })
      const status = await this.signIn(row, true)
      if (result.code === 0 && status.ok) this.emit(id, { stage: 'done', account: status.account })
      else {
        const text = `${result.stderr}\n${result.stdout}`.replace(ANSI, '').trim().split('\n').filter(Boolean).slice(-3).join(' ')
        this.emit(id, { stage: 'failed', error: result.timedOut ? 'Sign-in timed out after 15 minutes.' : status.ok ? status.detail : text.slice(0, 400) || 'Sign-in did not finish.' })
      }
      this.send({ type: 'editors-changed' })
    }, (error: Error) => {
      if (poll) clearInterval(poll)
      log('error', 'sign-in', error)
      attempt.done = true
      this.attempts.delete(id)
      this.emit(id, { stage: 'failed', error: error.message })
    })
  }

  /** Finish one ChatGPT sign-in, unless it was cancelled or replaced meanwhile. */
  private settle(id: string, attempt: Attempt, state: SignInState): void {
    if (attempt.done) return
    attempt.done = true
    if (this.attempts.get(id) === attempt) this.attempts.delete(id)
    attempt.window?.close()
    this.emit(id, state)
    this.send({ type: 'editors-changed' })
  }

  /** Continue a sign-in in the default browser instead (for providers that block embedded windows). */
  external(id: string, open: (url: string) => void): void {
    const attempt = this.attempts.get(id)
    if (!attempt?.url) throw new Error('The sign-in link is not ready yet.')
    attempt.external = true
    attempt.window?.close()
    open(attempt.url)
  }

  cancel(id: string): void {
    const attempt = this.attempts.get(id)
    if (!attempt) return
    attempt.done = true
    this.attempts.delete(id)
    if (attempt.child) killTree(attempt.child)
    attempt.window?.close()
    if (attempt.urlFile) rmSync(attempt.urlFile, { force: true })
    this.emit(id, { stage: 'cancelled' })
  }

  cancelAll(): void { for (const id of [...this.attempts.keys()]) this.cancel(id) }
}
