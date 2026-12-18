import { randomUUID } from 'node:crypto'
import { createWriteStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync, rmSync } from 'node:fs'
import { copyFile, cp } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import type { ChildProcess } from 'node:child_process'
import { z } from 'zod'
import { FORMATS, type FormatId, type Project, type QaItem, type RenderJob, type RenderSettings, type StudioEvent } from '@shared/types'
import { SHAPES, type Shape } from '@shared/compose'
import type { Database } from './db'
import { dirs, hyperframesCli, hyperframesNodeArgs, log } from './env'
import { hf, timeline } from './hyperframes'
import { flashItems, loudnessItems, loudnessPlan, loudnormArgs, loudnormFilter, parseLoudnorm } from '@shared/platform-checks'
import type { Locks } from './locks'
import { audioLevels, probe, thumbnail, type Probe } from './media'
import { exportFolder, mediaUrl, renameWithRetry, slugify, writeFileAtomic } from './paths'
import { coverPaths } from './covers'
import { zipFolder } from './zip'
import { writeReviewPage } from './review-page'
import { deliveryNote } from '@shared/delivery'
import { childEnv, extractJson, findExecutable, killTree, nodeBin, run } from './proc'
import type { Projects } from './projects'
import type { SettingsStore } from './settings'

export const renderSettings = z.object({
  preset: z.enum(Object.keys(FORMATS) as [FormatId, ...FormatId[]]),
  format: z.enum(['mp4', 'webm', 'mov']),
  quality: z.enum(['draft', 'looks', 'delivery']),
  fps: z.number().int().min(1).max(120),
  resolution: z.enum(['native', 'double']),
  gpu: z.boolean(),
  loudness: z.enum(['off', 'platform']).optional(),
  /** A named hook variant to render instead of the current files (W3). */
  variant: z.enum(['hook-a', 'hook-b', 'hook-c']).optional(),
  /** Another shape of a video composed from scenes. */
  shape: z.enum(SHAPES).optional()
})

/** The player renders at the composition's size, or an exact 2x upscale for 4K. */
export function resolveResolution(preset: FormatId, project: { width: number; height: number }): 'native' | 'double' {
  if (preset === 'custom') return 'native'
  const { width, height, label } = FORMATS[preset]
  if (width === project.width && height === project.height) return 'native'
  if (width === project.width * 2 && height === project.height * 2) return 'double'
  throw new Error(`${label} needs ${width}×${height}. This project is ${project.width}×${project.height}.`)
}

export function renderArgs(dir: string, output: string, s: RenderSettings, p: { width: number; height: number }, concurrency: number): string[] {
  const upscale = p.width === p.height ? 'square-4k' : p.width > p.height ? 'landscape-4k' : 'portrait-4k'
  return [
    'render', dir, '--output', output, '--format', s.format, '--quality', s.quality, '--fps', String(s.fps),
    '--frames-cache-dir', dirs.frames,
    ...(s.resolution === 'double' ? ['--resolution', upscale] : []),
    ...(s.gpu && s.format === 'mp4' ? ['--gpu'] : []),
    // Leave the machine usable: two renders at once get four workers each.
    ...(concurrency > 1 ? ['--workers', '4'] : [])
  ]
}

const STAGES: Record<string, string> = {
  compile: 'Compiling composition', extract_video: 'Extracting video frames', process_audio: 'Processing audio',
  start_browsers: 'Starting capture', capture: 'Capturing frames', encode: 'Encoding', assemble: 'Assembling'
}

/**
 * Pure: whether a progress update should be saved and sent. A new stage always is; the percentage within
 * a stage at most once every `ms`, so a fast render does not write the database hundreds of times a second.
 */
export function progressGate(ms = 250): (stageChanged: boolean, now?: number) => boolean {
  let last = -Infinity
  return (stageChanged, now = Date.now()) => {
    if (!stageChanged && now - last < ms) return false
    last = now
    return true
  }
}

export function parseProgress(line: string): { progress: number; stage: string } | null {
  if (!line.startsWith('@hf-progress ')) return null
  try {
    const data = JSON.parse(line.slice(13)) as { code: string; pct: number; done?: number; total?: number }
    const count = data.total && data.done !== undefined && data.code === 'capture' ? ` ${data.done}/${data.total}` : ''
    return { progress: data.pct, stage: (STAGES[data.code] ?? data.code) + count }
  } catch { return null }
}

export function qualityChecks(
  info: Probe, expected: { width: number; height: number; fps: number; duration: number; hasAudio: boolean },
  levels: { max: number; mean: number; silences: [number, number][] } | null, decodeErrors: string
): QaItem[] {
  const items: QaItem[] = []
  const add = (label: string, status: QaItem['status'], detail: string) => items.push({ label, status, detail })
  add('Resolution', info.width === expected.width && info.height === expected.height ? 'pass' : 'fail', `${info.width}×${info.height} (expected ${expected.width}×${expected.height})`)
  add('Frame rate', info.fps && Math.abs(info.fps - expected.fps) < 0.01 ? 'pass' : 'fail', `${info.fps?.toFixed(3) ?? 'unknown'} fps (expected ${expected.fps})`)
  const tolerance = 2 / expected.fps + 0.05
  add('Duration', info.duration && Math.abs(info.duration - expected.duration) <= tolerance ? 'pass' : 'fail', `${info.duration?.toFixed(2) ?? 'unknown'}s (expected ${expected.duration.toFixed(2)}s)`)
  add('Export integrity', decodeErrors.trim() ? 'fail' : 'pass', decodeErrors.trim().slice(0, 300) || 'Every frame decodes cleanly')
  if (!info.audioCodec) add('Audio', expected.hasAudio ? 'fail' : 'warn', expected.hasAudio ? 'The timeline has audio but the file has none' : 'The video is silent: no audio on the timeline')
  else if (levels) {
    add('Audio clipping', levels.max >= -0.1 ? 'warn' : 'pass', `Peak ${levels.max.toFixed(1)} dBFS`)
    const quiet = levels.silences.filter(([a, b]) => b - a >= 1.5)
    add('Silence', quiet.length ? 'warn' : 'pass', quiet.length ? `Silent at ${quiet.slice(0, 4).map(([a, b]) => `${a.toFixed(1)}–${b.toFixed(1)}s`).join(', ')}` : 'No unexpected silence')
  }
  return items
}

interface Row { id: string; data: string }
/** A running job: the render process, and the processes checking its file. */
interface Handle { child: ChildProcess | null; cancelled: boolean; checks: Set<ChildProcess> }

export class RenderQueue {
  private active = new Map<string, Handle>()
  constructor(
    private db: Database, private projects: Projects, private settings: SettingsStore, private locks: Locks,
    private send: (event: StudioEvent) => void, private notify: (job: RenderJob) => void = () => {}
  ) {}

  private logPath = (id: string) => join(dirs.logs, `render-${id}.log`)
  /** Puts a hook variant's files in place for its render and gives back the way home (W3). */
  swapVariant: ((projectId: string, dir: string, name: string) => Promise<() => Promise<void>>) | null = null

  /** Writes a composed video at another shape, for the length of its render. */
  shapeFor: ((projectId: string, shape: Shape) => { dir: string; width: number; height: number }) | null = null

  private read(row: Row): RenderJob {
    const job = JSON.parse(row.data) as RenderJob
    job.url = job.status === 'completed' && existsSync(job.output) ? mediaUrl(job.output) : null
    return job
  }
  list(): RenderJob[] {
    return this.db.all<Row>('SELECT * FROM renders ORDER BY createdAt DESC LIMIT 200').map((r) => this.read(r))
  }
  /** Every job, not only the newest 200 the queue shows (for Storage). */
  all(): RenderJob[] {
    return this.db.all<Row>('SELECT * FROM renders ORDER BY createdAt DESC').map((r) => this.read(r))
  }
  /** Drops a finished job from the queue (its file is handled by the caller). */
  forget(id: string): void {
    if (this.active.has(id)) throw new Error('That render is still running.')
    this.db.run('DELETE FROM renders WHERE id = ?', id)
  }
  get(id: string): RenderJob {
    const row = this.db.get<Row>('SELECT * FROM renders WHERE id = ?', id)
    if (!row) throw new Error('That render no longer exists.')
    return this.read(row)
  }
  private save(job: RenderJob): void {
    this.db.run('UPDATE renders SET status = ?, data = ? WHERE id = ?', job.status, JSON.stringify(job), job.id)
    this.send({ type: 'render', job: { ...job, url: job.status === 'completed' ? mediaUrl(job.output) : null } })
  }

  recover(): void {
    for (const job of this.list()) {
      if (job.status === 'rendering' || job.status === 'queued') {
        this.save({ ...job, status: 'interrupted', error: 'Made Studio closed during this render.' })
      }
    }
  }

  enqueue(projectId: string, raw: RenderSettings): RenderJob {
    const project = this.projects.require(projectId)
    const settings = renderSettings.parse(raw)
    if (settings.shape) settings.preset = 'custom'
    settings.resolution = resolveResolution(settings.preset, project)
    settings.loudness ??= settings.quality === 'delivery' ? 'platform' : 'off'
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
    const id = randomUUID()
    const job: RenderJob = {
      id, projectId, projectName: project.name, settings, status: 'queued', progress: 0, stage: 'Waiting',
      output: join(project.dir, 'renders', `${slugify(project.name)}${settings.variant ? `-${settings.variant}` : ''}${settings.shape ? `-${settings.shape.replace(':', 'x')}` : ''}-${stamp}-${id.slice(0, 4)}.${settings.format}`),
      error: null, createdAt: new Date().toISOString(), startedAt: null, finishedAt: null, size: null, qa: [], url: null, delivered: null
    }
    this.db.run('INSERT INTO renders(id, projectId, status, data, createdAt) VALUES(?,?,?,?,?)', id, projectId, job.status, JSON.stringify(job), job.createdAt)
    this.send({ type: 'render', job })
    queueMicrotask(() => this.pump())
    return job
  }

  /** Start waiting jobs whose project is free. Called when a job ends and when a project lock is released. */
  pump(): void {
    const limit = this.settings.get().renderConcurrency
    for (const job of this.list().filter((j) => j.status === 'queued').reverse()) {
      if (this.active.size >= limit) return
      if (this.active.has(job.id) || this.locks.get(job.projectId)) continue
      const release = this.locks.acquire(job.projectId, 'render')
      const handle: Handle = { child: null, cancelled: false, checks: new Set() }
      this.active.set(job.id, handle)
      this.execute(job, handle, limit)
        .catch((error: Error) => {
          log('error', 'render', error)
          this.save({ ...this.get(job.id), status: 'failed', error: error.message, finishedAt: new Date().toISOString() })
        })
        .finally(() => {
          this.active.delete(job.id)
          release()
          this.notify(this.get(job.id))
          this.pump()
        })
    }
  }

  private async execute(job: RenderJob, handle: Handle, concurrency: number) {
    if (!job.settings.variant) return this.executeNow(job, handle, concurrency)
    // The queue holds the project for the whole render, so nothing else sees or changes the swapped files.
    const project = this.projects.require(job.projectId)
    if (!this.swapVariant) throw new Error('Hook variants are not available.')
    let back: (() => Promise<void>) | null = null
    try {
      back = await this.swapVariant(project.id, project.dir, job.settings.variant)
    } catch (error) {
      return this.save({ ...job, status: 'failed', stage: 'Failed', finishedAt: new Date().toISOString(), error: (error as Error).message })
    }
    try { return await this.executeNow(job, handle, concurrency) } finally { await back().catch((error: Error) => log('error', 'swap back after variant render', error)) }
  }

  private async executeNow(job: RenderJob, handle: Handle, concurrency: number) {
    const source = this.projects.require(job.projectId)
    mkdirSync(join(source.dir, 'renders'), { recursive: true })
    if (job.settings.shape && !this.shapeFor) throw new Error('Other shapes are not available.')
    const project = job.settings.shape ? { ...source, ...this.shapeFor!(source.id, job.settings.shape) } : source
    let current: RenderJob = { ...job, status: 'rendering', stage: 'Starting', progress: 0, error: null, startedAt: new Date().toISOString() }
    this.save(current)
    const args = renderArgs(project.dir, job.output, job.settings, project, concurrency)
    writeFileSync(this.logPath(job.id), `hyperframes ${args.join(' ')}\n\n`)
    // One open stream for the log, not a file open and close for every line HyperFrames prints.
    const logFile = createWriteStream(this.logPath(job.id), { flags: 'a' })
    logFile.on('error', (error) => log('error', 'render log', error))
    const gate = progressGate()
    const result = await run(nodeBin(), [...hyperframesNodeArgs, hyperframesCli, ...args], {
      cwd: project.dir, timeoutMs: 4 * 3600_000,
      env: childEnv(concurrency > 1 ? { HYPERFRAMES_RENDER_LOCK: 'off' } : {}),
      onSpawn: (child) => { handle.child = child; if (handle.cancelled) killTree(child) },
      onLine: (line) => {
        logFile.write(line + '\n')
        const progress = parseProgress(line)
        if (progress && (progress.stage !== current.stage || progress.progress !== current.progress)) {
          const stageChanged = progress.stage !== current.stage
          current = { ...current, ...progress }
          if (gate(stageChanged)) this.save(current)
        }
      }
    }).finally(() => new Promise<void>((done) => logFile.end(done)))
    const finishedAt = new Date().toISOString()
    if (handle.cancelled) {
      rmSync(job.output, { force: true }) // only the partial file this job created
      return this.save({ ...current, status: 'cancelled', stage: 'Cancelled', finishedAt })
    }
    if (result.code !== 0 || !existsSync(job.output) || statSync(job.output).size === 0) {
      const text = `${result.stdout}\n${result.stderr}`
      const reason = text.split('\n').filter((l) => /✗|error|Fix:|failed/i.test(l) && !l.includes('[Render:trace]')).slice(-6).join('\n')
      return this.save({ ...current, status: 'failed', stage: 'Failed', finishedAt, error: reason.slice(0, 1500) || `HyperFrames exited with code ${result.code}. Open the log for details.` })
    }
    let finish: QaItem | null = null
    if (job.settings.loudness === 'platform') {
      this.save((current = { ...current, stage: 'Finishing audio loudness', progress: 99 }))
      finish = await this.finishLoudness(job, handle).catch((error: Error) => {
        log('error', 'loudness finish', error)
        return { label: 'Loudness finish', status: 'warn' as const, detail: `Not applied: ${error.message.slice(0, 200)}` }
      })
    }
    this.save((current = { ...current, stage: 'Verifying output', progress: 99 }))
    const qa = await this.verify(project, job, handle)
    if (finish) qa.push(finish)
    // Cancel pressed while the file was being checked: the run is cancelled, like during the render.
    if (handle.cancelled) {
      rmSync(job.output, { force: true })
      return this.save({ ...current, status: 'cancelled', stage: 'Cancelled', finishedAt: new Date().toISOString() })
    }
    await thumbnail(job.output, join(dirs.cache, `render-${job.id}.jpg`), 0.5)
    this.save({ ...current, status: 'completed', stage: 'Completed', progress: 100, finishedAt, size: statSync(job.output).size, qa })
  }

  /**
   * Bring the rendered mix to the platform loudness: FFmpeg's loudnorm measures the whole file, then applies
   * one linear gain (peaks limited) in a second pass. The picture is stream-copied. The result replaces the
   * render only once it is complete, so a failure or cancel leaves the original. Null for a silent video.
   */
  private async finishLoudness(job: RenderJob, handle: Handle): Promise<QaItem | null> {
    const onSpawn = (child: ChildProcess) => {
      handle.checks.add(child)
      child.once('exit', () => handle.checks.delete(child))
      if (handle.cancelled) killTree(child)
    }
    const info = await probe(job.output)
    if (!info.audioCodec) return null
    const ffmpeg = findExecutable('ffmpeg') ?? 'ffmpeg'
    const pass1 = await run(ffmpeg, ['-hide_banner', '-nostdin', '-i', job.output, '-map', '0:a:0', '-af', loudnormFilter(), '-f', 'null', '-'], { timeoutMs: 1800_000, onSpawn })
    if (handle.cancelled) return null
    const measure = parseLoudnorm(pass1.stderr)
    if (!measure) throw new Error('FFmpeg did not report the loudness')
    const plan = loudnessPlan(measure)
    if (!plan.apply) return { label: 'Loudness finish', status: 'pass', detail: plan.reason }
    const temp = job.output.replace(/(\.[a-z0-9]+)$/i, '.loudness-tmp$1')
    try {
      const pass2 = await run(ffmpeg, loudnormArgs(job.output, temp, job.settings.format, measure), { timeoutMs: 1800_000, onSpawn })
      if (handle.cancelled) return null
      if (pass2.code !== 0 || !existsSync(temp) || statSync(temp).size === 0) {
        throw new Error(pass2.stderr.trim().split('\n').slice(-2).join(' ') || `FFmpeg exited with code ${pass2.code}`)
      }
      renameWithRetry(temp, job.output)
    } finally { rmSync(temp, { force: true }) }
    return { label: 'Loudness finish', status: 'pass', detail: plan.reason }
  }

  /** The checks run side by side; each process is registered so Cancel stops them all. */
  private async verify(project: Project, job: RenderJob, handle: Handle): Promise<QaItem[]> {
    const onSpawn = (child: ChildProcess) => {
      handle.checks.add(child)
      child.once('exit', () => handle.checks.delete(child))
      if (handle.cancelled) killTree(child)
    }
    const scale = job.settings.resolution === 'double' ? 2 : 1
    const info = await probe(job.output)
    // Measured on this machine: loudness against the platform target, and frames that flash for a single frame.
    const measured = async (args: string[]) => extractJson(await hf(args, { cwd: project.dir, timeoutMs: 600_000, onSpawn }).then((r) => r.stdout, () => ''))
    const [line, decode, levels, loudnessJson, cutsJson] = await Promise.all([
      timeline(project.dir).catch(() => null),
      run(findExecutable('ffmpeg') ?? 'ffmpeg', ['-v', 'error', '-i', job.output, '-f', 'null', '-'], { timeoutMs: 1800_000, onSpawn }),
      info.audioCodec ? audioLevels(job.output, onSpawn) : Promise.resolve(null),
      info.audioCodec ? measured(['audio', job.output, '--only', 'loudness', '--quality', 'local', '--json']) : Promise.resolve(null),
      measured(['measure', 'cuts', job.output, '--json'])
    ])
    if (handle.cancelled) return []
    const hasAudio = !!line?.tracks.some((t) => t.clips.some((c) => c.tag === 'audio'))
    const items = qualityChecks(info, {
      width: project.width * scale, height: project.height * scale, fps: job.settings.fps,
      duration: line?.duration ?? project.duration, hasAudio
    }, levels, decode.stderr)
    const loudness = loudnessJson ? loudnessItems(loudnessJson) : null
    const flashes = flashItems(cutsJson)
    return [...(loudness ? items.filter((i) => i.label !== 'Audio clipping') : items), ...(loudness ?? []), ...(flashes ?? [])]
  }

  /**
   * An offline review page for a render (V5) in a new `review-v<N>` folder beside the deliveries:
   * a copy of the video, review.html and a README, optionally zipped. Nothing is sent.
   */
  async reviewPage(id: string, zip: boolean): Promise<{ folder: string; page: string; zip: string | null }> {
    const job = this.get(id)
    if (job.status !== 'completed' || !existsSync(job.output)) throw new Error('Only a completed render can be reviewed.')
    if (job.settings.format === 'mov') throw new Error('Browsers cannot play ProRes MOV. Render an MP4 (a Review quality render is enough) for the review page.')
    const project = this.projects.require(job.projectId)
    const { exportsDir, businessTools, businessName: by } = this.settings.get()
    const root = exportFolder(exportsDir, project, businessTools)
    const client = businessTools ? project.client : ''
    let version = 1
    while (existsSync(join(root, `review-v${version}`))) version++
    const folder = join(root, `review-v${version}`)
    const page = await writeReviewPage(folder, job.output, { title: project.name, client, by, version, key: `${project.id}:${job.id}` })
    const archive = zip ? `${folder}-${slugify(project.name)}.zip` : null
    if (archive) await zipFolder(folder, archive)
    return { folder, page, zip: archive }
  }

  /** Records the cover chosen for a render (the files are written by src/main/covers.ts). */
  setCover(id: string, png: string): RenderJob {
    const job = { ...this.get(id), cover: png }
    this.save(job)
    return this.get(id)
  }

  cancel(id: string): void {
    const handle = this.active.get(id)
    if (handle) {
      handle.cancelled = true
      if (handle.child) killTree(handle.child)
      for (const child of handle.checks) killTree(child)
      return
    }
    const job = this.get(id)
    if (job.status === 'queued') this.save({ ...job, status: 'cancelled', stage: 'Cancelled' })
  }

  retry(id: string): RenderJob {
    const job = this.get(id)
    return this.enqueue(job.projectId, job.settings)
  }

  readLog(id: string): string {
    this.get(id)
    return existsSync(this.logPath(id)) ? readFileSync(this.logPath(id), 'utf8').slice(-60_000) : 'No log was written.'
  }

  /** Copy an approved render into an organised delivery folder. Existing deliveries are never overwritten. */
  /**
   * The delivery pack (V4): the video, captions and cover when there are any, a plain-English README and
   * delivery.json, optionally zipped beside the folder. `extras` gives what the queue does not know itself:
   * the captions writer and the QA issues closed so far. Nothing is sent anywhere.
   */
  async deliver(id: string, includeSource: boolean, extras: {
    zip?: boolean
    captions?: (folder: string) => Promise<unknown | null>
    closedIssues?: () => { id: string; text: string }[]
    /** Platform versions' finished renders (W2), each copied into a subfolder named for its size. */
    versions?: { jobId: string; size: string }[]
    /** Hook variants' finished renders (W3), copied beside the main video as hook-a, hook-b… */
    hooks?: { jobId: string; name: string }[]
  } = {}): Promise<string> {
    const job = this.get(id)
    if (job.status !== 'completed' || !existsSync(job.output)) throw new Error('Only a completed render can be delivered.')
    if (job.qa.some((q) => q.status === 'fail')) throw new Error('This render failed a quality check. Fix it and render again before delivering.')
    const project = this.projects.require(job.projectId)
    const { exportsDir, businessTools, businessName: by } = this.settings.get()
    const root = exportFolder(exportsDir, project, businessTools)
    const client = businessTools ? project.client : ''
    let version = 1
    while (existsSync(join(root, `v${version}`))) version++
    const folder = join(root, `v${version}`)
    mkdirSync(folder, { recursive: true })
    const name = `${slugify(project.name)}-v${version}.${job.settings.format}`
    await copyFile(job.output, join(folder, name))
    if (includeSource) {
      const skip = new Set(['renders', '.hyperframes', '.studio', '.claude', '.agents', 'node_modules', 'studio', 'CLAUDE.md', 'AGENTS.md', 'PROJECT_CONTEXT.md'])
      await cp(project.dir, join(folder, 'source'), { recursive: true, filter: (from) => !skip.has(relative(project.dir, from).split(sep)[0]) })
    }
    const captions = extras.captions ? !!(await extras.captions(folder).catch((error: Error) => { log('error', 'delivery captions', error); return null })) : false
    const covers = job.cover ? coverPaths(job.output) : null
    const cover = !!covers && existsSync(covers.png)
    if (covers && cover) {
      await copyFile(covers.png, join(folder, 'cover.png'))
      if (existsSync(covers.jpg)) await copyFile(covers.jpg, join(folder, 'cover-1280.jpg'))
    }
    // What changed: issues closed now that were still open at the last delivery of this project.
    const closed = extras.closedIssues?.() ?? []
    const before = version > 1 ? (() => {
      // A delivery made before this was recorded says nothing about what was closed: list nothing then.
      try {
        const ids = (JSON.parse(readFileSync(join(root, `v${version - 1}`, 'delivery.json'), 'utf8')) as { closedIssues?: string[] }).closedIssues
        return Array.isArray(ids) ? new Set(ids) : null
      } catch { return null }
    })() : null
    const fixed = before ? closed.filter((i) => !before.has(i.id)).map((i) => i.text) : []
    const info = await probe(join(folder, name)).catch(() => null)
    const deliveredAt = new Date()
    const versions: { size: string; file: string; jobId: string }[] = []
    for (const v of extras.versions ?? []) {
      const vjob = this.get(v.jobId)
      if (vjob.status !== 'completed' || !existsSync(vjob.output) || vjob.qa.some((q) => q.status === 'fail')) continue
      mkdirSync(join(folder, v.size), { recursive: true })
      const file = `${slugify(project.name)}-v${version}-${v.size}.${vjob.settings.format}`
      await copyFile(vjob.output, join(folder, v.size, file))
      versions.push({ size: v.size, file: `${v.size}/${file}`, jobId: vjob.id })
    }
    const hooks: { name: string; file: string; jobId: string }[] = []
    for (const h of extras.hooks ?? []) {
      const hjob = this.get(h.jobId)
      if (hjob.status !== 'completed' || !existsSync(hjob.output) || hjob.qa.some((q) => q.status === 'fail')) continue
      const file = `${slugify(project.name)}-v${version}-${h.name}.${hjob.settings.format}`
      await copyFile(hjob.output, join(folder, file))
      hooks.push({ name: h.name, file, jobId: hjob.id })
    }
    const note = deliveryNote({
      project: project.name, client, by, version, file: name, job,
      width: info?.width ?? project.width, height: info?.height ?? project.height, duration: info?.duration ?? project.duration,
      captions, cover, sourceIncluded: includeSource, fixed, deliveredAt
    })
    const sections = [
      versions.length ? `Other sizes, same edit reflowed for each platform:\n${versions.map((v) => `  ${v.file}`).join('\n')}` : '',
      hooks.length ? `Hook variants for testing (only the opening differs; post each to a similar audience and compare):\n${hooks.map((h) => `  ${h.file}`).join('\n')}` : ''
    ].filter(Boolean)
    writeFileAtomic(join(folder, 'README.txt'), sections.length ? `${note.trimEnd()}\n\n${sections.join('\n\n')}\n` : note)
    writeFileAtomic(join(folder, 'delivery.json'), JSON.stringify({
      project: project.name, ...(businessTools ? { client } : {}), version, file: name, deliveredAt: deliveredAt.toISOString(),
      settings: job.settings, checks: job.qa, sourceIncluded: includeSource, captions, cover,
      closedIssues: closed.map((i) => i.id), versions: versions.map(({ size, file }) => ({ size, file })),
      hooks: hooks.map(({ name, file }) => ({ name, file }))
    }, null, 2))
    if (extras.zip) await zipFolder(folder, `${folder}-${slugify(project.name)}.zip`)
    this.save({ ...job, delivered: folder, deliveredAt: deliveredAt.toISOString() })
    for (const v of versions) this.save({ ...this.get(v.jobId), delivered: join(folder, v.size), deliveredAt: deliveredAt.toISOString() })
    for (const h of hooks) this.save({ ...this.get(h.jobId), delivered: folder, deliveredAt: deliveredAt.toISOString() })
    return folder
  }

  stopAll(): void { for (const id of this.active.keys()) this.cancel(id) }
}
