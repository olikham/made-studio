/**
 * Works through the parts the user asked to have learnt, and no others: rebuild each example, then learn the
 * part and make its samples. One job at a time. What to do next is always read from what is saved, so closing the
 * app, a crash or a spent limit loses at most the job in hand. Each part is worked on by the editor the user
 * chose for it, so when one editor is stuck only its parts wait.
 */
import type { ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { nextJob, toRebuild, usable, type Job, type Part, type PartsProgress, type StuckEditor } from '@shared/parts'
import type { StudioEvent } from '@shared/types'
import { CannotAsk, LimitReached } from '../agents/editor-run'
import { log } from '../env'
import { killTree } from '../proc'
import { bringBack, learnPart, makeSamples, rebuildExample, type BuildTools } from './build'
import type { PartsStore } from './store'

class Stopped extends Error {}
interface Active { job: Job; progress: PartsProgress; child: ChildProcess | null; stopped: boolean; done: Promise<void> }
export interface Measuring { done(folder: string): boolean; clip(folder: string): Promise<unknown> }
const wipe = (path: string) => { try { rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch (error) { log('error', 'parts cleaning up', error) } }

export class PartsTrainer {
  private active: Active | null = null
  private held = 0
  private timer: NodeJS.Timeout | null = null
  constructor(
    private store: PartsStore, private tools: (editorId: string, onSpawn: (child: ChildProcess) => void) => Promise<BuildTools>,
    private measuring: Measuring, private send: (event: StudioEvent) => void, private now: () => number = Date.now
  ) {}

  running(): PartsProgress | null { return this.active?.progress ?? null }
  /** The editor at work now. */
  using(): string | null { return this.active?.progress.editorId ?? null }

  /** After a start: whatever was half done waits again, and work carries on unless it was paused. */
  recover(): void {
    for (const part of this.store.list()) {
      for (const e of part.examples) if (e.status === 'measuring' || e.status === 'rebuilding') this.store.patchExample(part.id, e.id, { status: 'waiting' })
      const versions = join(this.store.folder(part.id), 'versions')
      if (existsSync(versions)) for (const id of readdirSync(versions)) if (id !== part.approved?.id && id !== part.draft?.id) wipe(join(versions, id))
    }
    this.pump()
  }

  /** Starts the next job when nothing is running. Safe to call at any time. */
  pump(): void {
    if (this.active || this.held) return
    const { paused, stuck: all } = this.store.queue()
    if (paused) return
    const left = (s: StuckEditor) => s.reason === 'limit' && s.resumeAt ? Date.parse(s.resumeAt) - this.now() : Infinity
    const stuck = all.filter((s) => left(s) > 0), next = Math.min(...stuck.map(left))
    if (stuck.length < all.length) this.store.setQueue({ paused, stuck })
    if (Number.isFinite(next)) this.later(next)
    const free = this.store.list().filter((p) => !stuck.some((s) => s.editorId === p.editorId)), job = nextJob(free)
    // Nothing is left to do for these, such as when every example failed or was removed.
    if (!job) { for (const p of free) if (p.learnAt) this.store.patch(p.id, { learnAt: '' }); return }
    const editorId = free.find((p) => p.id === job.partId)!.editorId
    const active: Active = { job, child: null, stopped: false, done: Promise.resolve(), progress: { partId: job.partId, editorId, exampleId: job.kind === 'example' ? job.exampleId : null, phase: job.kind === 'example' ? 'measuring' : 'learning', round: 0, detail: '', waiting: this.waiting() } }
    this.active = active
    active.done = (job.kind === 'example' ? this.example(active, job) : this.teach(active, job)).catch((error) => log('error', 'parts queue', error)).finally(() => {
      this.active = null
      this.send({ type: 'parts-progress', progress: null })
      this.pump()
    })
    this.tell(active, {})
  }

  /** Resolves once nothing is running and nothing more can start. */
  async idle(): Promise<void> { while (this.active) await this.active.done }

  async pause(): Promise<void> { this.store.setQueue({ ...this.store.queue(), paused: true }); await this.stop() }
  resume(): void { this.store.setQueue({ paused: false, stuck: [] }); this.pump() }
  /** The user's answer when an editor is stuck: its parts go on with the editor given, which may be the same one. */
  carryOn(from: string, to: string): void {
    for (const p of this.store.list()) if (p.learnAt && p.editorId === from) this.store.patch(p.id, { editorId: to })
    this.store.setQueue({ paused: false, stuck: this.store.queue().stuck.filter((s) => s.editorId !== from && s.editorId !== to) })
    this.pump()
  }
  /**
   * The user asks for a part to learn from what it has now, with the editor given or the one it had. A queue
   * they paused carries on, and an editor that could not be asked is tried again. One at its limit still waits.
   */
  learn(partId: string, editorId = this.store.get(partId).editorId): void {
    this.store.patch(partId, { error: '', stale: true, learnAt: new Date().toISOString(), editorId })
    this.store.setQueue({ paused: false, stuck: this.store.queue().stuck.filter((s) => s.reason === 'limit' || s.editorId !== editorId) })
    this.pump()
  }
  /** Takes that back. Examples that are already rebuilt are kept for next time. */
  async unlearn(partId: string): Promise<void> { await this.change(partId, null, () => this.store.patch(partId, { learnAt: '' })) }
  retry(partId: string, exampleId: string | null, editorId?: string): void {
    if (exampleId) this.store.patchExample(partId, exampleId, { status: 'waiting', reason: '' })
    this.learn(partId, editorId)
  }

  /** Makes a change that work in hand must not see half done: that job stops first, then the queue carries on. */
  async change<T>(partId: string, exampleId: string | null, work: () => T | Promise<T>): Promise<T> {
    this.held++
    try {
      const job = this.active?.job
      if (job?.partId === partId && (!exampleId || job.kind === 'learn' || job.exampleId === exampleId)) await this.stop()
      return await work()
    } finally { this.held--; this.pump() }
  }

  async stopAll(): Promise<void> {
    this.held++
    if (this.timer) clearTimeout(this.timer)
    await Promise.race([this.stop(), new Promise((r) => setTimeout(r, 4000))])
  }

  // ---- Inside -------------------------------------------------------------------------------
  private async stop(): Promise<void> {
    const active = this.active
    if (!active) return
    active.stopped = true
    if (active.child) killTree(active.child)
    await active.done
  }
  private hold(stuck: StuckEditor) { const q = this.store.queue(); this.store.setQueue({ ...q, stuck: [...q.stuck.filter((s) => s.editorId !== stuck.editorId), stuck] }) }
  private later(ms: number) {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => this.pump(), Math.min(ms + 1000, 2 ** 31 - 1))
    this.timer.unref?.()
  }
  private waiting() { return this.store.list().reduce((n, p) => n + toRebuild(p).length, 0) }
  private tell(a: Active, change: Partial<PartsProgress>) {
    a.progress = { ...a.progress, ...change }
    this.send({ type: 'parts-progress', progress: a.progress })
  }

  /** The tools for one job. Each use first checks that the job has not been stopped. */
  private async toolsFor(a: Active): Promise<BuildTools> {
    const tools = await this.tools(a.progress.editorId, (child) => { a.child = child; if (a.stopped) killTree(child) })
    return Object.fromEntries(Object.entries(tools).map(([name, use]) => [name, async (...args: unknown[]) => {
      this.check(a)
      const result = await (use as (...x: unknown[]) => unknown).apply(tools, args)
      this.check(a)
      return result
    }])) as unknown as BuildTools
  }
  private check(a: Active) { if (a.stopped) throw new Stopped() }

  /** True when the job should simply wait: it was stopped, or its editor cannot go on for now. */
  private waits(a: Active, error: unknown): boolean {
    if (a.stopped) return true
    if (error instanceof LimitReached) {
      this.hold({ editorId: a.progress.editorId, reason: 'limit', resumeAt: error.resetsAt ? new Date(error.resetsAt * 1000).toISOString() : null, message: '' })
      return true
    }
    if (error instanceof CannotAsk) { this.hold({ editorId: a.progress.editorId, reason: 'editor', resumeAt: null, message: error.message.slice(0, 500) }); return true }
    return false
  }

  private async example(a: Active, job: Extract<Job, { kind: 'example' }>): Promise<void> {
    const { partId, exampleId } = job, folder = this.store.exampleFolder(partId, exampleId)
    const save = (change: Parameters<PartsStore['patchExample']>[2]) => this.store.patchExample(partId, exampleId, change)
    try {
      const tools = await this.toolsFor(a)
      save({ status: 'measuring', reason: '' })
      if (!this.measuring.done(folder)) await this.measuring.clip(folder)
      this.check(a)
      const example = save({ status: 'rebuilding' })?.examples.find((e) => e.id === exampleId)
      if (!example) return
      this.tell(a, { phase: 'rebuilding' })
      const result = await rebuildExample(folder, example, tools, (round, detail) => this.tell(a, { phase: detail.startsWith('Comparing') ? 'comparing' : 'rebuilding', round, detail }))
      // A stop during the last render looks like a scene that would not render, so it is asked once more here.
      this.check(a)
      save(result)
      this.store.patch(partId, { stale: true, error: '' })
      wipe(join(folder, 'compare'))
    } catch (error) {
      if (this.waits(a, error)) { save({ status: 'waiting' }); return }
      log('error', 'parts rebuild', error)
      const reason = (error as Error).message, kept = bringBack(folder)
      save(kept ? { status: 'weak', reason: `Trying again did not work, so the earlier rebuild was kept. ${reason}`.slice(0, 2000) } : { status: 'failed', reason: reason.slice(0, 2000) })
    }
  }

  private async teach(a: Active, job: Extract<Job, { kind: 'learn' }>): Promise<void> {
    const { partId } = job, versionId = randomUUID(), version = this.store.versionFolder(partId, versionId)
    // What it is learning from. If this is different at the end, it has to learn again. Examples added meanwhile do not count.
    const source = (p: Part) => JSON.stringify([p.examples.filter(usable).map((e) => [e.id, e.status]), p.notes.map((n) => n.at + n.text)])
    let kept = false
    try {
      const part = this.store.get(partId), folders = { version, example: (id: string) => this.store.exampleFolder(partId, id) }, tools = await this.toolsFor(a)
      this.tell(a, { detail: 'Comparing the examples' })
      const learnt = await learnPart(part, folders, tools)
      const samples = await makeSamples(part, learnt, folders, tools, (n, detail) => this.tell(a, { phase: 'samples', round: n, detail }))
      this.check(a)
      const now = this.store.list().find((p) => p.id === partId)
      if (!now) return
      const fresh = source(now) === source(part)
      if (fresh) kept = !!this.store.setDraft(partId, { id: versionId, at: new Date().toISOString(), learnt, exampleIds: part.examples.filter((e) => e.status === 'good' || e.status === 'weak').map((e) => e.id), samples })
      const more = now.examples.some((e) => !usable(e) && e.status !== 'failed')
      // Asked again while it learnt, so that still has to be done.
      const again = !fresh || now.learnAt !== part.learnAt
      this.store.patch(partId, { stale: again || more, error: '', learnAt: again ? now.learnAt : '' })
    } catch (error) {
      if (this.waits(a, error)) return
      log('error', 'parts learning', error)
      this.store.patch(partId, { error: (error as Error).message.slice(0, 1000), learnAt: '' })
    } finally { if (!kept) wipe(version) }
  }
}
