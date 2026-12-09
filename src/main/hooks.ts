/**
 * Hook variants for testing (W3). Each idea becomes one editor run that rewrites only the opening,
 * started from the same saved state and kept as a named variant in the project's history
 * (refs/variants/hook-a…). The project goes back to the original afterwards; nothing is lost.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AgentId, Storyboard, StudioEvent } from '@shared/types'
import { HOOK_NAMES, cleanIdeas, hookInstruction, hookLabel, hookRange, isHookName, type HookName, type HookRange, type HookState } from '@shared/hooks'
import type { AgentRunner } from './agents/runner'
import type { Checkpoints } from './checkpoints'
import { dataDir, log } from './env'
import type { Locks } from './locks'
import { writeFileAtomic } from './paths'
import type { Projects } from './projects'

interface Record_ { name: HookName; idea: string; status: string; sessionId: string }

export class HookVariants {
  private running = new Map<string, { done: number; total: number }>()
  private errors = new Map<string, string>()

  constructor(
    private projects: Projects, private checkpoints: Checkpoints, private agents: AgentRunner, private locks: Locks,
    private storyboard: (projectId: string) => Storyboard, private send: (event: StudioEvent) => void
  ) {}

  private file = (projectId: string) => join(dataDir, 'hooks', `${projectId}.json`)
  private records(projectId: string): Record_[] {
    try { return existsSync(this.file(projectId)) ? JSON.parse(readFileSync(this.file(projectId), 'utf8')) as Record_[] : [] } catch { return [] }
  }

  range(projectId: string): HookRange {
    const project = this.projects.get(projectId)
    let scenes: Storyboard['scenes'] = []
    try { scenes = this.storyboard(projectId).scenes } catch { /* no storyboard yet */ }
    return hookRange(scenes, project.duration)
  }

  async state(projectId: string): Promise<HookState> {
    const project = this.projects.require(projectId)
    const records = this.records(projectId)
    const refs = (await this.checkpoints.variants(projectId, project.dir)).filter((v) => isHookName(v.name))
    const variants = refs.map((v) => {
      const r = records.find((x) => x.name === v.name)
      return { name: v.name as HookName, label: hookLabel(v.name), idea: r?.idea ?? '', sha: v.sha, status: r?.status ?? 'completed', createdAt: v.createdAt }
    })
    const run = this.running.get(projectId)
    return { running: !!run, done: run?.done ?? 0, total: run?.total ?? 0, range: this.range(projectId), variants, error: this.errors.get(projectId) ?? '' }
  }

  /** Start making the variants in the background; the editor panel shows each run as it goes. */
  start(req: { projectId: string; ideas: string[]; agent: AgentId; editorId: string; model: string; effort: string }): { total: number } {
    const ideas = cleanIdeas(req.ideas)
    if (ideas.length < 2) throw new Error('Give at least two hook ideas to test against each other.')
    if (this.running.has(req.projectId)) throw new Error('Hook variants are already being made for this project.')
    if (req.agent === 'manual') throw new Error('Choose a signed-in editor: hook variants are made inside Made Studio.')
    this.projects.require(req.projectId)
    this.running.set(req.projectId, { done: 0, total: ideas.length })
    this.errors.delete(req.projectId)
    void this.make(req, ideas)
      .catch((error: Error) => { log('error', 'hook variants', error); this.errors.set(req.projectId, error.message) })
      .finally(() => { this.running.delete(req.projectId); this.send({ type: 'project-changed', projectId: req.projectId }) })
    return { total: ideas.length }
  }

  private async make(req: { projectId: string; agent: AgentId; editorId: string; model: string; effort: string }, ideas: string[]) {
    const project = this.projects.require(req.projectId)
    const range = this.range(req.projectId)
    const records: Record_[] = []
    const release = this.locks.acquire(project.id, 'checkpoint')
    let base: string
    try {
      await this.checkpoints.clearVariants(project.id, project.dir)
      base = await this.checkpoints.save(project.id, project.dir, 'Before hook variants')
    } finally { release() }
    try {
      for (const [i, idea] of ideas.entries()) {
        const name = HOOK_NAMES[i]
        if (i > 0) await this.restore(project.id, project.dir, base)
        const run = await this.agents.runToEnd({
          projectId: project.id, agent: req.agent, editorId: req.editorId, model: req.model, effort: req.effort, role: 'editor',
          text: hookInstruction(idea, range, name), time: null, range: [range.start, range.end], attachments: [], resume: false
        })
        if (run.status === 'completed') {
          const sha = await this.checkpoints.save(project.id, project.dir, `${hookLabel(name)}: ${idea}`)
          await this.checkpoints.setVariant(project.id, project.dir, name, sha)
        }
        records.push({ name, idea, status: run.status, sessionId: run.sessionId })
        this.running.set(project.id, { done: i + 1, total: ideas.length })
        this.save(project.id, records)
        this.send({ type: 'project-changed', projectId: project.id })
      }
    } finally {
      // Back to the original opening, whatever happened.
      await this.restore(project.id, project.dir, base)
      this.save(project.id, records)
    }
  }

  private async restore(projectId: string, dir: string, sha: string) {
    const release = this.locks.acquire(projectId, 'checkpoint')
    try { await this.checkpoints.restore(projectId, dir, sha) } finally { release() }
  }

  private save(projectId: string, records: Record_[]) {
    mkdirSync(join(dataDir, 'hooks'), { recursive: true })
    writeFileAtomic(this.file(projectId), JSON.stringify(records, null, 2))
  }

  /** Put a variant's files in the project (a normal restore: the present state is saved first). */
  async use(projectId: string, name: string): Promise<void> {
    const project = this.projects.require(projectId)
    if (this.running.has(projectId)) throw new Error('Wait until the hook variants are finished.')
    const v = (await this.checkpoints.variants(projectId, project.dir)).find((x) => x.name === name)
    if (!v) throw new Error('That hook variant no longer exists.')
    await this.restore(projectId, project.dir, v.sha)
    this.send({ type: 'project-changed', projectId })
  }

  /** For a render of a variant: its files in place until `back` is called. The caller holds the project. */
  async swapIn(projectId: string, dir: string, name: string): Promise<() => Promise<void>> {
    const v = (await this.checkpoints.variants(projectId, dir)).find((x) => x.name === name)
    if (!v) throw new Error(`${hookLabel(name)} no longer exists. Make the variants again.`)
    const present = await this.checkpoints.save(projectId, dir, `Before rendering ${hookLabel(name)}`)
    await this.checkpoints.swapTo(projectId, dir, v.sha)
    return () => this.checkpoints.swapTo(projectId, dir, present)
  }
}
