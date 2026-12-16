import { randomUUID } from 'node:crypto'
import type { ChildProcess } from 'node:child_process'
import { z } from 'zod'
import { QA_FORMAT, STORYBOARD_FORMAT } from '@shared/formats'
import { EDIT_ROLES, mergeEvent, ROLES, type AgentEvent, type AgentRequest, type AgentSession, type Project, type RoleId, type StudioEvent, type Timeline, type ValidationReport } from '@shared/types'
import type { Assets } from '../assets'
import type { Checkpoints } from '../checkpoints'
import { writeContext } from '../context'
import { beatMap, cachedBeatMap } from '../beats'
import { cachedFootage, logFootage, needsLogging } from '../footage'
import { spokenDuring, type FilmLine } from '@shared/footage'
import { syncHouseSkills } from '../skills'
import { needsStudy, referenceNotes, studyReferences } from '../reference-study'
import { editMotion } from '../motion'
import { MOTION_FPS, quietSeconds, summariseMotion, type MotionTarget } from '@shared/motion'
import { AGENT_INSTRUCTIONS, LEGACY_INSTRUCTIONS } from '../instructions'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Database } from '../db'
import { log } from '../env'
import { framesAt, reviewSnapshot, timeline, validate } from '../hyperframes'
import { MAX_ATTACHMENTS, MAX_FOLDER_FILES, MAX_FOLDERS } from '@shared/attachments'
import { decideRound, finalStatus, isCompositionEdit, isImage, motionGap, motionMatters, reviewedByEditor, reviewPrompt } from '@shared/review'
import type { Locks } from '../locks'
import { insideOnly, within } from '../paths'
import { childEnv, killTree, run } from '../proc'
import type { Projects } from '../projects'
import type { SettingsStore } from '../settings'
import { authHint, claudeArgs, claudeParser, codexArgs, codexParser } from './adapters'
import { claudeCommand, codexCommand } from './detect'
import type { Editors } from './editors'
import { readLimitsEvent } from './usage'

/** Images handed to Codex directly. The prompt lists every attachment, so it opens the rest itself. */
const MAX_SENT_IMAGES = 8

export const agentRequest = z.object({
  projectId: z.string().uuid(),
  agent: z.enum(['claude', 'codex', 'manual']),
  editorId: z.string().uuid().nullable().default(null),
  model: z.string().max(80).regex(/^[\w.\-\[\]]*$/),
  effort: z.string().max(20).regex(/^[a-z]*$/),
  role: z.enum(Object.keys(ROLES) as [RoleId, ...RoleId[]]),
  text: z.string().trim().min(1, 'Write an instruction first').max(20_000),
  time: z.number().min(0).nullable(),
  range: z.tuple([z.number().min(0), z.number().min(0)]).nullable(),
  attachments: z.array(z.string().max(400)).max(MAX_ATTACHMENTS),
  folders: z.array(z.object({
    name: z.string().min(1).max(260),
    files: z.array(z.object({ relPath: z.string().max(400), from: z.string().max(1000) })).min(1).max(MAX_FOLDER_FILES)
  })).max(MAX_FOLDERS).default([]),
  resume: z.boolean(),
  /** This request is itself a review round (Send back to fix): no automatic round follows it. */
  review: z.boolean().default(false)
})

export const timecode = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(3).padStart(6, '0')}`

/** Roles that change the composition, and so must check their work by eye before replying. */
const EDITS: RoleId[] = EDIT_ROLES

/** Instructions a project still holds word for word from an older version are replaced; edited ones are left alone. */
function upgradeInstructions(dir: string): void {
  const plain = (text: string) => text.replace(/\r\n/g, '\n').trim()
  for (const file of ['CLAUDE.md', 'AGENTS.md']) {
    const path = join(dir, file)
    if (existsSync(path) && LEGACY_INSTRUCTIONS.some((old) => plain(old) === plain(readFileSync(path, 'utf8')))) writeFileSync(path, AGENT_INSTRUCTIONS)
  }
}

/** What Made Studio adds to a request: frames of the moment it points at and the words spoken then. */
export interface PromptExtras { frames?: string[]; speech?: FilmLine[] }

/** The moments worth showing the editor for a request: the time itself, or the start, middle and end of a range. */
export function momentsOf(req: Pick<AgentRequest, 'time' | 'range'>): number[] {
  if (req.range) {
    const [a, b] = req.range
    const pad = Math.min(0.15, (b - a) / 4)
    return [a + pad, (a + b) / 2, b - pad].map((t) => Math.round(t * 1000) / 1000)
  }
  return req.time !== null ? [req.time] : []
}

export function composePrompt(req: AgentRequest, line: Timeline | null, extras: PromptExtras = {}): string {
  const role = ROLES[req.role]
  const parts = [
    `You are working in a Made Studio project as the ${role.label.toLowerCase()}. ${role.brief}`,
    'Read PROJECT_CONTEXT.md and CLAUDE.md / AGENTS.md first, then the hyperframes skill if you have not.'
  ]
  const describe = (from: number, to: number) =>
    (line?.tracks.flatMap((t) => t.clips) ?? [])
      .filter((c) => c.start <= to && c.end > from)
      .map((c) => `  - ${c.label} [${c.kind}] ${c.start.toFixed(2)}–${c.end.toFixed(2)}s in ${c.file}${c.ref ? ` (${c.ref})` : ''}`)
      .join('\n') || '  - nothing listed on the timeline'
  if (req.range) {
    const [a, b] = req.range
    parts.push(`The request applies to the range ${timecode(a)} to ${timecode(b)} (${a.toFixed(3)}s–${b.toFixed(3)}s). On screen during it:\n${describe(a, b)}\nLeave the rest of the video unchanged unless the change requires it.`)
  } else if (req.time !== null) {
    parts.push(`The request refers to ${timecode(req.time)} (${req.time.toFixed(3)}s). On screen at that moment:\n${describe(req.time, req.time)}`)
  }
  const moment = req.range ?? (req.time !== null ? [req.time, req.time] as [number, number] : null)
  const said = moment && extras.speech ? spokenDuring(extras.speech, moment[0], moment[1]) : []
  if (said.length) parts.push(`Spoken then (film time):\n${said.slice(0, 12).map((l) => `  - ${l.start.toFixed(2)}–${l.end.toFixed(2)}s: "${l.text}"`).join('\n')}`)
  if (extras.frames?.length) {
    parts.push(`Made Studio captured ${extras.frames.length === 1 ? 'the frame' : 'frames'} the user is pointing at${req.agent === 'codex' ? ' (attached as images)' : ''}. Look at ${extras.frames.length === 1 ? 'it' : 'them'} before you change anything:\n${extras.frames.map((f) => `  - ${f}`).join('\n')}`)
  }
  if (req.attachments.length) {
    parts.push(`Attached files (project-relative, open and look at them):\n${req.attachments.map((a) => `  - ${a}`).join('\n')}`)
  }
  for (const folder of req.folders ?? []) {
    parts.push(`The user attached the whole folder “${folder.name}” (${folder.files.length} ${folder.files.length === 1 ? 'file' : 'files'}, copied into the project; the place in the original folder is in brackets). Go through all of it before you decide what to use:\n${folder.files.map((f) => `  - ${f.relPath} (${f.from})`).join('\n')}`)
  }
  if (req.role === 'storyboard' || (req.role !== 'qa' && req.text.includes('studio/STORYBOARD.md') && /\b(write|draft)\b/i.test(req.text))) parts.push(`Storyboard file format (studio/STORYBOARD.md). ${STORYBOARD_FORMAT}`)
  if (req.role === 'qa') parts.push(QA_FORMAT)
  if (req.agent === 'codex') {
    parts.push('Your sandbox cannot start the headless browser or FFprobe: run `hyperframes lint` only. Made Studio runs `hyperframes check` after you finish and reports any errors.')
  }
  parts.push(`Request:\n${req.text}`)
  // The one habit that most separates a finished edit from a first draft: looking at the frames before replying.
  if (EDITS.includes(req.role)) {
    parts.push(req.agent === 'codex'
      ? 'When you have finished, follow "After you edit" in AGENTS.md. Review your HTML and CSS against the quality bar line by line before you reply, since you cannot take snapshots.'
      : 'When you have finished, follow "After you edit" in CLAUDE.md in full. Do not reply until you have run `hyperframes snapshot --review`, looked at every review image, and fixed what fails the quality bar.')
  }
  return parts.join('\n\n')
}

interface Running { sessionId: string; editorId: string | null; child: ChildProcess | null; cancelled: boolean; done: Promise<void> }

export interface RunFinished { projectId: string; editor: string; status: 'completed' | 'failed' | 'cancelled'; edited: boolean; checked: boolean | null }

export class AgentRunner {
  private running = new Map<string, Running>()
  /** Runs someone is waiting on (W3), until they end. */
  private waiting = new Map<string, Promise<void>>()
  /** Set by the services: what happens after a run (notifications, a draft render). */
  onFinished: (info: RunFinished) => void = () => {}
  constructor(
    private db: Database, private projects: Projects, private assets: Assets, private checkpoints: Checkpoints,
    private settings: SettingsStore, private locks: Locks, private send: (event: StudioEvent) => void,
    private editors: () => Editors
  ) {}

  /** Project id to the editor working on it now. */
  working(): Map<string, string> {
    return new Map([...this.running.entries()].filter(([, r]) => r.editorId).map(([projectId, r]) => [projectId, r.editorId!]))
  }

  recover(): void {
    for (const row of this.db.all<{ id: string }>("SELECT id FROM sessions WHERE status = 'running'")) {
      this.db.run("UPDATE sessions SET status = 'interrupted' WHERE id = ?", row.id)
      this.store(row.id, { t: 'end', status: 'interrupted', durationMs: 0 })
    }
  }

  history(projectId: string): AgentSession[] {
    return this.db.all<Omit<AgentSession, 'events'>>('SELECT * FROM sessions WHERE projectId = ? ORDER BY startedAt DESC LIMIT 40', projectId)
      .reverse()
      .map((s) => ({ ...s, events: this.db.all<{ data: string }>('SELECT data FROM events WHERE sessionId = ? ORDER BY seq', s.id).reduce<AgentEvent[]>((all, r) => mergeEvent(all, JSON.parse(r.data) as AgentEvent), []) }))
  }

  allow(projectId: string, rule: string): void {
    // Only rules that were actually offered for a blocked call in this project can be granted.
    const offered = this.db.all<{ data: string }>('SELECT e.data FROM events e JOIN sessions s ON s.id = e.sessionId WHERE s.projectId = ?', projectId)
      .some((r) => { const e = JSON.parse(r.data) as AgentEvent; return e.t === 'denied' && e.rule === rule })
    if (!offered) throw new Error('That permission was never requested.')
    this.db.run('INSERT OR IGNORE INTO allowed_tools(projectId, rule) VALUES(?, ?)', projectId, rule)
  }

  private store(sessionId: string, event: AgentEvent): void {
    this.db.run('INSERT INTO events(sessionId, data) VALUES(?, ?)', sessionId, JSON.stringify(event))
  }

  /** Logs the project's footage in the background and tells the window when it starts and ends. */
  logFootage(projectId: string) {
    const project = this.projects.require(projectId)
    const assets = this.assets.list(projectId)
    if (!needsLogging(project.dir, assets)) return Promise.resolve(cachedFootage(project.dir, assets))
    this.send({ type: 'footage', projectId, running: true })
    return timeline(project.dir).catch(() => null)
      .then((line) => logFootage(project.dir, assets, line))
      .finally(() => this.send({ type: 'footage', projectId, running: false }))
  }

  /** Writes the project's saved style into its folder and returns the style's name. Set by the IPC layer. */
  prepareStyle: (project: Project) => string | null = () => null

  /** How much the project's saved style moves. Set by the IPC layer. */
  styleMotion: (project: Project) => MotionTarget | null = () => null

  /** Studies the project's references in the background, so the next request does not wait for it. */
  studyReferences(projectId: string): void {
    const { dir } = this.projects.require(projectId)
    void studyReferences(dir).catch((error) => log('error', 'study references', error))
  }

  /** What the edit should move like: its own references first, then its saved style. */
  private motionWanted(project: Project): MotionTarget | null {
    return referenceNotes(project.dir).motion ?? this.styleMotion(project)
  }

  /** The latest finished edit's own report and the latest check, for the next editor to start from. */
  private lastOutcome(projectId: string): { lastReport: { editor: string; at: string; text: string } | null; lastCheck: { ok: boolean; errors: number; warnings: number } | null } {
    let lastReport = null, lastCheck = null
    try {
      const row = this.db.get<{ data: string; editor: string; startedAt: string }>(
        `SELECT e.data, COALESCE(ed.name, s.agent) AS editor, s.startedAt FROM events e JOIN sessions s ON s.id = e.sessionId LEFT JOIN editors ed ON ed.id = s.editorId
         WHERE s.projectId = ? AND s.status = 'completed' AND e.data LIKE '{"t":"text"%' ORDER BY e.seq DESC LIMIT 1`, projectId)
      if (row) {
        const event = JSON.parse(row.data) as { text?: string }
        if (event.text?.trim()) lastReport = { editor: row.editor, at: row.startedAt, text: event.text }
      }
      const check = this.db.get<{ data: string }>(
        `SELECT e.data FROM events e JOIN sessions s ON s.id = e.sessionId WHERE s.projectId = ? AND e.data LIKE '{"t":"validation"%' ORDER BY e.seq DESC LIMIT 1`, projectId)
      if (check) {
        const v = JSON.parse(check.data) as { ok: boolean; errors: number; warnings: number }
        lastCheck = { ok: !!v.ok, errors: Number(v.errors) || 0, warnings: Number(v.warnings) || 0 }
      }
    } catch (error) { log('error', 'read the last edit report', error) }
    return { lastReport, lastCheck }
  }

  private async refreshContext(projectId: string): Promise<Timeline | null> {
    const project = this.projects.require(projectId)
    const line = await timeline(project.dir).catch(() => null)
    let style: string | null = null
    try { style = this.prepareStyle(project) } catch (error) { log('error', `Could not prepare the style for ${project.name}`, error) }
    try { upgradeInstructions(project.dir) } catch (error) { log('error', `Could not update the instructions in ${project.name}`, error) }
    let skills: { name: string; description: string }[] = []
    try { skills = syncHouseSkills(project.dir, this.settings.get().houseSkills) } catch (error) { log('error', `Could not copy house skills into ${project.name}`, error) }
    // Measure in the background so the next request has the beats.
    void beatMap(project.dir, line).catch((error: Error) => log('error', `Could not measure the beats in ${project.name}`, error))
    const assets = this.assets.list(projectId)
    const footage = cachedFootage(project.dir, assets)
    writeContext({
      project, business: this.settings.get().businessTools, timeline: line, assets, footage: footage.logs, speech: footage.film, style, skills, references: referenceNotes(project.dir).notes, motion: this.motionWanted(project),
      // Never wait for a measurement here: an editor must start at once. Unmeasured beats arrive next time.
      beats: cachedBeatMap(project.dir, line),
      history: this.db.all<{ agent: string; role: string; prompt: string; status: string }>(
        'SELECT COALESCE(e.name, s.agent) AS agent, s.role, s.prompt, s.status FROM sessions s LEFT JOIN editors e ON e.id = s.editorId WHERE s.projectId = ? ORDER BY s.startedAt DESC LIMIT 15', projectId).reverse(),
      ...this.lastOutcome(projectId),
      version: await this.checkpoints.head(projectId, project.dir)
    })
    return line
  }

  async handoff(raw: AgentRequest): Promise<{ prompt: string }> {
    const req = agentRequest.parse(raw)
    const project = this.projects.require(req.projectId)
    const line = await this.refreshContext(req.projectId)
    await this.checkpoints.save(req.projectId, project.dir, 'Before manual handoff')
    return { prompt: `Project folder: ${project.dir}\n\n${composePrompt(req, line)}` }
  }

  async start(raw: AgentRequest): Promise<{ sessionId: string }> {
    const req = agentRequest.parse(raw)
    if (req.agent === 'manual') throw new Error('Manual handoff does not run inside Made Studio.')
    if (!req.editorId) throw new Error('Choose an editor first.')
    const editor = this.editors().resolve(req.editorId).editor
    const agent = editor.provider
    const project = this.projects.require(req.projectId)
    const settings = this.settings.get()
    if (!settings.consent[agent]) throw new Error(`Allow project content to be sent to ${agent === 'claude' ? 'Anthropic' : 'OpenAI'} before using ${agent}.`)
    for (const path of [...req.attachments, ...req.folders.flatMap((f) => f.files.map((x) => x.relPath))]) within(project.dir, path)

    const release = this.locks.acquire(project.id, 'agent')
    const sessionId = randomUUID()
    const started = Date.now()
    const entry: Running = { sessionId, editorId: editor.id, child: null, cancelled: false, done: Promise.resolve() }
    this.running.set(project.id, entry)
    try {
      this.db.run(
        'INSERT INTO sessions(id,projectId,agent,editorId,model,effort,role,prompt,status,startedAt) VALUES(?,?,?,?,?,?,?,?,?,?)',
        sessionId, project.id, agent, editor.id, req.model, req.effort, req.role, req.text, 'running', new Date().toISOString())
    } catch (error) {
      // Nothing has started: free the project so it is not stuck as busy.
      if (this.running.get(project.id) === entry) this.running.delete(project.id)
      release()
      throw error
    }
    this.send({ type: 'editors-changed' })
    const emit = (event: AgentEvent, live = false) => {
      if (!live) this.store(sessionId, event)
      if (event.t === 'limits') {
        try { this.editors().recordUsage(editor.id, readLimitsEvent(event.windows), 'edit') } catch (error) { log('error', 'record limits', error) }
      }
      this.send({ type: 'agent', projectId: project.id, sessionId, event })
    }
    emit({ t: 'user', text: req.text, time: req.time, range: req.range, attachments: req.attachments, folders: req.folders, role: req.role })
    entry.done = this.execute({ ...req, agent }, agent, project.dir, entry, emit, started, release)
      .catch((error: Error) => {
        log('error', 'agent run', error)
        emit({ t: 'error', text: error.message, hint: authHint(agent, error.message) })
        this.finish(sessionId, 'failed', started, emit)
      })
      .finally(() => {
        // Codex does not print its limits while it works; ask it once the edit is over (free).
        if (agent === 'codex') this.editors().checkUsage(editor.id).catch(() => null)
        // The lock may have been let go before the final check, and a new run may have started since.
        if (this.running.get(project.id) === entry) this.running.delete(project.id)
        release()
        this.projects.touch(project.id)
        this.send({ type: 'project-changed', projectId: project.id })
        this.send({ type: 'editors-changed' })
      })
    this.waiting.set(sessionId, entry.done)
    void entry.done.finally(() => this.waiting.delete(sessionId))
    return { sessionId }
  }

  /** Start an edit and wait until it is over, with its check and any review round (W3). */
  async runToEnd(raw: AgentRequest): Promise<{ sessionId: string; status: string }> {
    const { sessionId } = await this.start(raw)
    await this.waiting.get(sessionId)?.catch(() => {})
    return { sessionId, status: this.db.get<{ status: string }>('SELECT status FROM sessions WHERE id = ?', sessionId)?.status ?? 'failed' }
  }

  private finish(sessionId: string, status: 'completed' | 'failed' | 'cancelled', started: number, emit: (e: AgentEvent) => void) {
    const durationMs = Date.now() - started
    this.db.run('UPDATE sessions SET status = ?, durationMs = ? WHERE id = ?', status, durationMs, sessionId)
    emit({ t: 'end', status, durationMs })
  }

  /**
   * `unlock` lets go of the project before the read-only work at the end (the final check and the
   * context refresh), so you can render, restore or move a clip while the check runs.
   */
  private async execute(req: AgentRequest, agent: 'claude' | 'codex', dir: string, entry: Running, emit: (e: AgentEvent, live?: boolean) => void, started: number, unlock: () => void = () => {}) {
    const settings = this.settings.get()
    const { editor, env: home } = this.editors().resolve(entry.editorId!)
    emit({ t: 'status', text: `Checking ${editor.name}’s sign-in` })
    const auth = await this.editors().signIn(editor, true)
    if (!auth.ok) throw new Error(`${editor.name} is not ready: ${auth.detail}. Sign it in from Settings › Editors.`)

    // An editor that has not seen the footage cuts blind: give the log a moment to finish first.
    const project = this.projects.require(req.projectId)
    if (needsLogging(dir, this.assets.list(req.projectId))) {
      emit({ t: 'status', text: 'Logging the footage: transcripts, shots and overview sheets' })
      await Promise.race([this.logFootage(req.projectId).catch(() => null), new Promise((r) => setTimeout(r, 180_000))])
      if (entry.cancelled) return this.finish(entry.sessionId, 'cancelled', started, emit)
    }
    // Without this an editor sees a few stills of a reference at best, and cannot copy how it moves.
    if (needsStudy(dir)) {
      emit({ t: 'status', text: 'Studying how your references look and move' })
      const study = studyReferences(dir, (name, n, total) => emit({ t: 'status', text: `Studying reference ${n} of ${total}: ${name}` })).catch((error) => log('error', 'study references', error))
      await Promise.race([study, new Promise((r) => setTimeout(r, 600_000))])
      if (entry.cancelled) return this.finish(entry.sessionId, 'cancelled', started, emit)
    }
    emit({ t: 'status', text: 'Saving a checkpoint and updating project context' })
    const line = await this.refreshContext(req.projectId)
    // The moment the user points at, as frames the editor can see (unless they attached their own picture).
    const moments = req.attachments.some(isImage) ? [] : momentsOf(req)
    let frames: string[] = []
    if (moments.length) {
      emit({ t: 'status', text: 'Capturing the frames you pointed at' })
      frames = await framesAt(dir, moments).catch((error: Error) => { log('error', 'request frames', error); return [] })
    }
    const extras: PromptExtras = { frames, speech: cachedFootage(project.dir, this.assets.list(req.projectId)).film }
    const before = await this.checkpoints.save(req.projectId, dir, `Before: ${req.text}`)
    this.db.run('UPDATE sessions SET beforeSha = ? WHERE id = ?', before, entry.sessionId)
    if (entry.cancelled) return this.finish(entry.sessionId, 'cancelled', started, emit)

    const previous = req.resume
      // A conversation lives in one account's sign-in folder, so only that editor can continue it.
      ? this.db.get<{ nativeId: string }>(
          'SELECT nativeId FROM sessions WHERE projectId = ? AND agent = ? AND (editorId = ? OR (editorId IS NULL AND ?)) AND nativeId IS NOT NULL AND id != ? ORDER BY startedAt DESC LIMIT 1',
          req.projectId, agent, editor.id, editor.managed ? 0 : 1, entry.sessionId)?.nativeId ?? null
      : null
    const command = agent === 'claude' ? claudeCommand(settings)! : codexCommand(settings)!
    const allowed = this.db.all<{ rule: string }>('SELECT rule FROM allowed_tools WHERE projectId = ?', req.projectId).map((r) => r.rule)
    // Everything this run emits, so the review step can tell whether the editor looked at its own frames.
    const seen: AgentEvent[] = []
    const record = (event: AgentEvent, live?: boolean) => { if (!live) seen.push(event); emit(event, live) }
    const invoke = async (input: string, resume: string | null, images: string[]) => {
      const parser = agent === 'claude' ? claudeParser(record) : codexParser(record)
      const args = agent === 'claude'
        ? claudeArgs({ model: req.model, effort: req.effort, resume, allowed })
        : codexArgs({ model: req.model, effort: req.effort, resume, dir, windows: process.platform === 'win32', images })
      const result = await run(command.file, [...command.prefix, ...args], {
        cwd: dir, env: childEnv(home), input, timeoutMs: 45 * 60_000,
        onSpawn: (child) => { entry.child = child; if (entry.cancelled) killTree(child) },
        onLine: (text, stream) => {
          if (stream === 'stderr') { if (/error|fail|warn/i.test(text)) emit({ t: 'log', text: text.slice(0, 600) }); return }
          parser.line(text)
          if (parser.state.billingBlocked && entry.child) killTree(entry.child)
        }
      })
      if (parser.state.nativeId) this.db.run('UPDATE sessions SET nativeId = ? WHERE id = ?', parser.state.nativeId, entry.sessionId)
      let outcome: 'completed' | 'failed' | 'cancelled' = entry.cancelled ? 'cancelled' : parser.state.failed || result.code !== 0 ? 'failed' : 'completed'
      if (outcome === 'failed' && !parser.state.failed) {
        const text = result.timedOut ? 'The agent ran for 45 minutes and was stopped.' : result.stderr.trim().slice(-800) || `The agent exited with code ${result.code}.`
        emit({ t: 'error', text, hint: authHint(agent, text) })
      }
      return { outcome, nativeId: parser.state.nativeId }
    }
    const saveAfter = async (from: string, label: string) => {
      const after = await this.checkpoints.save(req.projectId, dir, label)
      this.db.run('UPDATE sessions SET afterSha = ? WHERE id = ?', after, entry.sessionId)
      const files = (await this.checkpoints.changes(req.projectId, dir, from, after)).filter((f) => f.path !== 'PROJECT_CONTEXT.md')
      emit({ t: 'files', files, before: from, after })
      return { after, files }
    }

    const first = await invoke(composePrompt(req, line, extras), previous,
      [...req.attachments.filter(isImage).slice(0, MAX_SENT_IMAGES), ...frames].map((a) => within(dir, a)))
    let status = first.outcome
    const { after, files } = await saveAfter(before, `${editor.name}${status === 'completed' ? '' : ` (${status})`}: ${req.text}`)
    const edited = status === 'completed' && files.some((f) => isCompositionEdit(f.path))
    if (edited && ['brief', 'planning', 'generating'].includes(this.projects.get(req.projectId).status)) {
      this.projects.update(req.projectId, { status: 'editing' })
    }
    // From here Made Studio only reads the files (the check, the frames), unless a review round may still
    // send the editor back in. Without one possible, the project is free again now.
    const roundPossible = edited && EDITS.includes(req.role) && settings.automation.reviewRound && !req.review
    if (!roundPossible) unlock()

    // Review: Made Studio checks the edit and takes the frames itself, and sends them back once if the
    // editor did not look or the check found errors.
    const platform = this.projects.get(req.projectId).platform
    let report: ValidationReport | null = null
    let roundSent = false
    if (edited && EDITS.includes(req.role) && !entry.cancelled) {
      if (settings.automation.checkAfterEdit) {
        emit({ t: 'status', text: 'Checking the edit with hyperframes check' })
        report = await validate(dir, platform).catch(() => null)
      }
      const checkErrors = report && !report.failure ? report.findings.filter((f) => f.severity === 'error').length : 0
      emit({ t: 'status', text: 'Taking the review frames' })
      const shot = await reviewSnapshot(dir, entry.sessionId, 1).catch((error: Error) => ({ images: [] as string[], error: error.message }))
      const reviewed = agent === 'claude' && reviewedByEditor(seen)
      const lines = (await this.checkpoints.changedLines(req.projectId, dir, before, after).catch(() => [])).filter((f) => isCompositionEdit(f.path)).reduce((n, f) => n + f.lines, 0)
      const gap = motionMatters(req.text, lines) ? await this.measureEdit(req.projectId, entry, emit) : { gap: null, shown: {} }
      const sent = decideRound({ agent, reviewed, enabled: settings.automation.reviewRound, images: shot.images, cancelled: entry.cancelled, requested: req.review, checkErrors, weakMotion: !!gap.gap })
      roundSent = sent
      if (!sent) unlock()
      emit({ t: 'review', round: 1, images: shot.images, reviewedByEditor: reviewed, sent, ...(checkErrors ? { checkErrors } : {}), ...gap.shown, ...(shot.error ? { error: shot.error } : {}) })
      if (sent) {
        emit({ t: 'status', text: `Sending a review round to ${editor.name}` })
        // Without the editor's conversation id the round starts a new conversation: tell it what was asked.
        const round = await invoke(reviewPrompt(shot.images, agent, first.nativeId ? undefined : req.text, checkErrors ? report!.findings : [], gap.gap), first.nativeId, insideOnly(dir, shot.images))
        if (round.outcome !== 'completed') status = round.outcome
        await saveAfter(after, `${editor.name} review round${round.outcome === 'completed' ? '' : ` (${round.outcome})`}: ${req.text}`)
        unlock()
        if (round.outcome === 'completed') {
          emit({ t: 'status', text: 'Taking the frames after the review round' })
          const again = await reviewSnapshot(dir, entry.sessionId, 2).catch((error: Error) => ({ images: [] as string[], error: error.message }))
          emit({ t: 'review', round: 2, images: again.images, reviewedByEditor: true, ...(gap.gap ? (await this.measureEdit(req.projectId, entry, emit)).shown : {}), ...(again.error ? { error: again.error } : {}) })
        }
      }
    }

    // Stop pressed while the frames were being taken still ends the run as stopped.
    status = finalStatus(status, entry.cancelled)
    let checked: boolean | null = null
    if (edited && status === 'completed' && settings.automation.checkAfterEdit) {
      // The check before the round still describes the files when no round changed them.
      if (!report || roundSent) {
        // The check only reads the files: the project is free again while it runs.
        unlock()
        emit({ t: 'status', text: 'Validating the composition with hyperframes check' })
        report = await validate(dir, platform)
      }
      // A run that started while this check ran has changed the files: its own check will report.
      if (this.running.get(req.projectId) === entry || !this.running.has(req.projectId)) {
        checked = report.ok
        emit({ t: 'validation', ok: report.ok, errors: report.failure ? Math.max(1, report.errorCount) : report.errorCount, warnings: report.warningCount })
      }
    }
    unlock()
    this.finish(entry.sessionId, status, started, emit)
    try { this.onFinished({ projectId: req.projectId, editor: editor.name, status, edited, checked }) } catch (error) { log('error', 'after run', error) }
    await this.refreshContext(req.projectId).catch(() => null)
  }

  /** Measures how much the edit moves beside what it should match. Long videos are left out: the render would take too long. */
  private async measureEdit(projectId: string, entry: Running, emit: (e: AgentEvent) => void) {
    const project = this.projects.require(projectId)
    const target = this.motionWanted(project)
    if (!target || target.low < 0.02 || project.duration > 60 || entry.cancelled) return { gap: null, shown: {} }
    emit({ t: 'status', text: 'Measuring the motion against your references' })
    const steps = await editMotion(project.dir).catch((error: Error) => { log('error', 'measure the edit', error); return [] })
    const edit = summariseMotion(steps)
    const gap = motionGap(edit, target, quietSeconds(steps, MOTION_FPS, target.low * 0.5))
    return { gap, shown: edit ? { motion: { move: edit.move, low: target.low, weak: !!gap } } : {} }
  }

  stop(projectId: string): void {
    const entry = this.running.get(projectId)
    if (!entry) return
    entry.cancelled = true
    if (entry.child) killTree(entry.child)
  }
  async stopAll(): Promise<void> {
    const entries = [...this.running.entries()]
    for (const [projectId] of entries) this.stop(projectId)
    await Promise.race([Promise.all(entries.map(([, e]) => e.done)), new Promise((r) => setTimeout(r, 4000))])
  }
}
