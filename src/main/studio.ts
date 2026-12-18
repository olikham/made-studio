/** Storyboard and QA workflow, stored as plain files in the project's studio folder. */
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { QA_MANUAL, SCENE_STATUSES, type Project, type QaState, type Storyboard, type ValidationReport } from '@shared/types'
import { appendQa, parseQa, qaBlockers, parseStoryboard, serializeStoryboard, setQaDone } from '@shared/formats'
import { noteSource } from '@shared/mode'
import { parseClientNotes } from '@shared/client-notes'
import type { Assets } from './assets'
import type { Checkpoints } from './checkpoints'
import type { Database } from './db'
import type { Projects } from './projects'
import type { RenderQueue } from './render'
import { writeFileAtomic } from './paths'

const sceneSchema = z.object({
  id: z.string().max(40), title: z.string().max(200), start: z.number().min(0).max(36_000), end: z.number().min(0).max(36_000),
  status: z.enum(SCENE_STATUSES),
  dialogue: z.string().max(8000), visuals: z.string().max(8000), animation: z.string().max(8000), sound: z.string().max(8000),
  transition: z.string().max(4000), assets: z.string().max(4000), notes: z.string().max(8000)
})
const boardSchema = z.object({ title: z.string().max(200), intro: z.string().max(8000), scenes: z.array(sceneSchema).max(200) })

const readText = (path: string) => (existsSync(path) ? readFileSync(path, 'utf8') : '')

export class Studio {
  private validations = new Map<string, ValidationReport>()
  constructor(
    private db: Database, private projects: Projects, private assets: Assets, private checkpoints: Checkpoints,
    private renders: RenderQueue
  ) {}

  private file(project: Project, name: 'STORYBOARD.md' | 'QA.md') { return join(project.dir, 'studio', name) }

  storyboard(projectId: string): Storyboard {
    const project = this.projects.require(projectId)
    const path = this.file(project, 'STORYBOARD.md')
    if (!existsSync(path)) return { exists: false, title: project.name, intro: '', scenes: [], updatedAt: null }
    return { exists: true, ...parseStoryboard(readText(path)), updatedAt: statSync(path).mtime.toISOString() }
  }

  saveStoryboard(projectId: string, raw: Omit<Storyboard, 'exists' | 'updatedAt'>): Storyboard {
    const board = boardSchema.parse(raw)
    const project = this.projects.require(projectId)
    mkdirSync(join(project.dir, 'studio'), { recursive: true })
    writeFileAtomic(this.file(project, 'STORYBOARD.md'), serializeStoryboard(board))
    return this.storyboard(projectId)
  }

  recordValidation(projectId: string, report: ValidationReport): ValidationReport {
    this.validations.set(projectId, report)
    return report
  }

  private lastValidation(projectId: string): QaState['validation'] {
    const memory = this.validations.get(projectId)
    const row = this.db.get<{ data: string; startedAt: string }>(
      `SELECT e.data, s.startedAt FROM events e JOIN sessions s ON s.id = e.sessionId
       WHERE s.projectId = ? AND e.data LIKE '{"t":"validation"%' ORDER BY e.seq DESC LIMIT 1`, projectId)
    const agent = row ? { ...(JSON.parse(row.data) as { ok: boolean; errors: number; warnings: number }), ranAt: row.startedAt } : null
    const mine = memory ? { ok: memory.ok, errors: memory.failure ? Math.max(1, memory.errorCount) : memory.errorCount, warnings: memory.warningCount, ranAt: memory.ranAt } : null
    if (mine && agent) return mine.ranAt >= agent.ranAt ? mine : { ok: agent.ok, errors: agent.errors, warnings: agent.warnings, ranAt: agent.ranAt }
    return mine ?? (agent && { ok: agent.ok, errors: agent.errors, warnings: agent.warnings, ranAt: agent.ranAt })
  }

  qa(projectId: string): QaState {
    const project = this.projects.require(projectId)
    const issues = parseQa(readText(this.file(project, 'QA.md')))
    const saved = new Map(this.db.all<{ item: string; status: 'pass' | 'fail' | 'open'; note: string }>('SELECT item, status, note FROM qa_manual WHERE projectId = ?', projectId).map((r) => [r.item, r]))
    const job = this.renders.list().find((r) => r.projectId === projectId && !r.settings.shape && ['completed', 'failed'].includes(r.status))
    const board = existsSync(this.file(project, 'STORYBOARD.md')) ? parseStoryboard(readText(this.file(project, 'STORYBOARD.md'))) : null
    return {
      issues,
      manual: QA_MANUAL.map((item) => ({ item, status: saved.get(item)?.status ?? 'open', note: saved.get(item)?.note ?? '' })),
      validation: this.lastValidation(projectId),
      render: job ? { status: job.status, failed: job.qa.filter((q) => q.status === 'fail').length, warned: job.qa.filter((q) => q.status === 'warn').length, at: job.finishedAt ?? job.createdAt, items: job.qa } : null,
      missingAssets: this.assets.list(projectId).filter((a) => a.missing).length,
      scenesOpen: board ? board.scenes.filter((s) => s.status !== 'approved').length : 0,
      signedOff: this.db.get<{ at: string }>('SELECT at FROM qa_signoff WHERE projectId = ?', projectId)?.at ?? null,
      rounds: this.rounds(project).length
    }
  }

  setIssue(projectId: string, id: string, done: boolean): QaState {
    const project = this.projects.require(projectId)
    const path = this.file(project, 'QA.md')
    writeFileAtomic(path, setQaDone(readText(path), z.string().max(40).parse(id), done))
    return this.qa(projectId)
  }

  addIssue(projectId: string, text: string, time: number | null): QaState {
    const project = this.projects.require(projectId)
    const clean = z.string().trim().min(1, 'Describe the problem').max(600).parse(text)
    mkdirSync(join(project.dir, 'studio'), { recursive: true })
    const path = this.file(project, 'QA.md')
    writeFileAtomic(path, appendQa(readText(path), clean, time === null ? null : z.number().min(0).parse(time)))
    this.clearSignOff(projectId)
    return this.qa(projectId)
  }

  private roundsPath(project: Project) { return join(project.dir, '.studio', 'revisions.json') }
  private rounds(project: Project): { at: string; notes: number }[] {
    try {
      const data = JSON.parse(readText(this.roundsPath(project)) || '[]') as unknown
      return Array.isArray(data) ? data.filter((r): r is { at: string; notes: number } => typeof r?.at === 'string') : []
    } catch { return [] }
  }

  /**
   * A client's notes, pasted as they sent them: each line becomes a QA issue (with its time when it has
   * one, marked as from the client), and the paste counts as one revision round.
   */
  addClientNotes(projectId: string, text: string, business = true): QaState {
    const project = this.projects.require(projectId)
    const notes = parseClientNotes(z.string().max(20_000).parse(text))
    if (!notes.length) throw new Error(business ? 'Paste the client’s notes first.' : 'Paste the feedback first.')
    mkdirSync(join(project.dir, 'studio'), { recursive: true })
    const path = this.file(project, 'QA.md')
    let markdown = readText(path)
    for (const n of notes) markdown = appendQa(markdown, `${noteSource(business)}: ${n.text}`, n.time)
    writeFileAtomic(path, markdown)
    mkdirSync(join(project.dir, '.studio'), { recursive: true })
    writeFileAtomic(this.roundsPath(project), JSON.stringify([...this.rounds(project), { at: new Date().toISOString(), notes: notes.length }]))
    this.clearSignOff(projectId)
    if (['client-review', 'delivered', 'approved'].includes(project.status)) this.projects.update(projectId, { status: 'revisions' })
    return this.qa(projectId)
  }

  setManual(projectId: string, item: string, status: 'pass' | 'fail' | 'open', note = ''): QaState {
    if (!(QA_MANUAL as readonly string[]).includes(item)) throw new Error('Unknown checklist item.')
    this.db.run(
      `INSERT INTO qa_manual(projectId, item, status, note, updatedAt) VALUES(?,?,?,?,?)
       ON CONFLICT(projectId, item) DO UPDATE SET status = excluded.status, note = excluded.note, updatedAt = excluded.updatedAt`,
      projectId, item, z.enum(['pass', 'fail', 'open']).parse(status), String(note).slice(0, 600), new Date().toISOString())
    if (status !== 'pass') this.clearSignOff(projectId)
    return this.qa(projectId)
  }

  async signOff(projectId: string): Promise<QaState> {
    const project = this.projects.require(projectId)
    const blockers = qaBlockers(this.qa(projectId))
    if (blockers.length) throw new Error(`Not ready: ${blockers.join(', ')}.`)
    const version = await this.checkpoints.save(projectId, project.dir, 'Internal QA passed')
    this.db.run('INSERT INTO qa_signoff(projectId, at, version) VALUES(?,?,?) ON CONFLICT(projectId) DO UPDATE SET at = excluded.at, version = excluded.version',
      projectId, new Date().toISOString(), version)
    if (['brief', 'planning', 'generating', 'editing', 'internal-review', 'revisions'].includes(project.status)) this.projects.update(projectId, { status: 'client-review' })
    return this.qa(projectId)
  }

  clearSignOff(projectId: string): void { this.db.run('DELETE FROM qa_signoff WHERE projectId = ?', projectId) }
}
