/**
 * Composing: the scenes of a video, kept in studio/compose.json with every version of each in studio/takes. Each
 * change rewrites the video at once. Scenes the user asked for are made one at a time, behind what they are doing.
 */
import type { ChildProcess } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { z } from 'zod'
import {
  adopt, compositionSchema, emptyScene, fitSchema, joinsOf, lengthOf, lookSchema, MAX_SCENES, mountable, nextJoin, orderSchema, placed, readLength, readWords, reshaped, resized, resizedVideo, sceneSchema, shapesFor, standalone, takeOf, totalOf, videoPage, wordsOf, writeVideo,
  type ComposeOp, type ComposeView, type Composition, type Fit, type Order, type Scene, type SceneView, type Shape, type ShapesView, type Take
} from '@shared/compose'
import { fontFiles, fontsIn } from '@shared/fonts'
import type { Project, StudioEvent, ValidationReport } from '@shared/types'
import { CannotAsk, LimitReached } from '../agents/editor-run'
import type { Checkpoints } from '../checkpoints'
import { dirs, fontsDir, gsapFile, log } from '../env'
import type { Locks } from '../locks'
import type { BuildTools } from '../parts/build'
import type { PartsStore } from '../parts/store'
import { mediaUrl, replaceFile } from '../paths'
import { killTree } from '../proc'
import type { Projects } from '../projects'
import { clearAway, makeScene, type Made } from './make-scene'

const newId = () => `s${randomBytes(4).toString('hex')}`
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
const ordersSchema = z.array(orderSchema).catch([]), fitsSchema = z.array(fitSchema).catch([])
const sha = (text: string) => createHash('sha1').update(text).digest('hex').slice(0, 16)
const keyOf = (o: Order) => `${o.sceneId} ${o.shape ?? ''} ${o.at}`
/** What a video's folder holds that is not part of the video. */
const NOT_VIDEO = new Set(['renders', '.studio', '.hyperframes', '.git', 'node_modules', '.claude', '.agents', 'studio', 'index.html', 'CLAUDE.md', 'AGENTS.md', 'PROJECT_CONTEXT.md'])
const slug = (shape: Shape) => shape.replace(':', 'x')
class Stopped extends Error {}
async function patiently<T>(work: () => T): Promise<T> {
  for (let i = 0; ; i++) {
    try { return work() } catch (error) {
      if (i >= 15 || !['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
      await sleep(200)
    }
  }
}

interface Active { projectId: string; order: Order; detail: string; progress: number; child: ChildProcess | null; stopped: boolean; done: Promise<void> }
export interface ComposerDeps {
  projects: Projects; parts: PartsStore; checkpoints: Checkpoints; locks: Locks; send: (event: StudioEvent) => void
  tools: (editorId: string, onSpawn: (child: ChildProcess) => void) => Promise<BuildTools>
  /** The guide of the style chosen for the video, or nothing. */ style: (project: Project) => string
  frames: (dir: string, times: number[]) => Promise<string[]>; check: (project: Project) => Promise<ValidationReport>
}

export class Composer {
  private active: Active | null = null
  private stuck = new Map<string, { message: string; until: number | null }>()
  private closing = false
  /** Every request an editor has finished with. None is ever asked twice, even when its outcome could not be written down. */
  private asked = new Set<string>()
  private timer: NodeJS.Timeout | null = null
  private saves = new Map<string, Promise<unknown>>()
  private looks = new Map<string, NodeJS.Timeout>()
  private inspecting: Promise<unknown> = Promise.resolve()
  /** The scenes of each project as they were last looked at. */
  private looked = new Map<string, string>()
  private problems = new Map<string, string>()
  constructor(private d: ComposerDeps) {}

  // ---- Files --------------------------------------------------------------------------------
  private file = (dir: string) => join(dir, 'studio', 'compose.json')
  private take = (dir: string, takeId: string) => join(dir, 'studio', 'takes', `${takeId}.html`)
  private mounted = (dir: string, sceneId: string) => join(dir, 'compositions', `${sceneId}.html`)
  private work = (takeId: string) => join(dirs.cache, 'scenes', takeId)
  /** Whether a video is composed from scenes. Others open in the full editor. */
  has(projectId: string): boolean { return existsSync(this.file(this.d.projects.get(projectId).dir)) }

  private read(project: Project): Composition {
    const path = this.file(project.dir)
    if (!existsSync(path)) throw new Error('This video was not made from scenes.')
    const c = compositionSchema.parse(JSON.parse(readFileSync(path, 'utf8')))
    return adopt(c, readFileSync(join(project.dir, 'index.html'), 'utf8'), project.fps)
  }
  /** Turns a new project into one that is composed. Run before its first checkpoint. */
  begin(dir: string, o: { width: number; height: number; fps: number; duration: number }): void {
    const empty = compositionSchema.parse({})
    this.bringFonts(dir, [empty.look.heading, empty.look.body])
    replaceFile(join(dir, 'index.html'), writeVideo(videoPage(o), empty, { ...o, code: '' }))
    mkdirSync(join(dir, 'studio', 'takes'), { recursive: true })
    replaceFile(this.file(dir), JSON.stringify(empty, null, 2))
  }

  private bringFonts(dir: string, names: string[]) {
    mkdirSync(join(dir, 'assets', 'fonts'), { recursive: true })
    for (const f of fontFiles([...new Set(names)])) { const to = join(dir, 'assets', 'fonts', f); if (!existsSync(to)) copyFileSync(join(fontsDir, f), to) }
  }

  /** Puts the scenes in the video. Nothing is written when any of it cannot be. */
  private write(project: Project, c: Composition): Composition {
    const { dir } = project, index = join(dir, 'index.html')
    // A scene edited inside the video keeps those edits: they become part of its take.
    for (const [sceneId, takeId] of Object.entries(c.mounted)) {
      const at = this.mounted(dir, sceneId), source = this.take(dir, takeId)
      if (!existsSync(at) || !existsSync(source)) continue
      const now = readFileSync(at, 'utf8')
      if (now !== mountable(readFileSync(source, 'utf8'), sceneId)) replaceFile(source, standalone(now, sceneId, c.look))
    }
    const scenes = c.scenes.flatMap((scene) => { const t = takeOf(scene), path = t && this.take(dir, t.id); return t && path && existsSync(path) ? [{ scene, take: t, html: readFileSync(path, 'utf8') }] : [] })
    const next = { ...c, scenes: scenes.map((x) => ({ ...x.scene, take: x.take.id })), mounted: Object.fromEntries(scenes.map((x) => [x.scene.id, x.take.id])) }
    const code = scenes.map((x) => x.html).join('\n'), html = writeVideo(readFileSync(index, 'utf8'), next, { ...project, code })
    mkdirSync(join(dir, 'compositions'), { recursive: true })
    this.bringFonts(dir, [c.look.heading, c.look.body, ...fontsIn(code)])
    const vendor = join(dir, 'assets', 'vendor', 'gsap.min.js')
    if (!existsSync(vendor)) { mkdirSync(dirname(vendor), { recursive: true }); copyFileSync(gsapFile, vendor) }
    for (const x of scenes) replaceFile(this.mounted(dir, x.scene.id), mountable(x.html, x.scene.id))
    replaceFile(index, html)
    replaceFile(this.file(dir), JSON.stringify(next, null, 2))
    for (const f of readdirSync(join(dir, 'compositions'))) if (/^s[0-9a-f]{8}\.html$/.test(f) && !next.mounted[f.slice(0, -5)]) rmSync(join(dir, 'compositions', f), { force: true })
    return next
  }

  // ---- What the screen shows ----------------------------------------------------------------
  /** Names a scene as it looks now, so its still is taken again when any of it changes. */
  private face(c: Composition, scene: Scene): string {
    return createHash('sha1').update(JSON.stringify([scene.take, wordsOf(scene).map((w) => w.value), c.look, lengthOf(scene)])).digest('hex').slice(0, 16)
  }
  private still = (dir: string, face: string) => join(dir, '.studio', 'stills', `${face}.png`)

  /** The animation's own sample, playing until the first still of this scene is there. */
  private clip(scene: Scene): string | null {
    const take = takeOf(scene), version = take?.sample && scene.partId ? this.d.parts.list().find((p) => p.id === scene.partId)?.approved : null
    const path = version && join(this.d.parts.versionFolder(scene.partId!, version.id), 'samples', String(take!.sample), 'sample.mp4')
    return path && existsSync(path) ? mediaUrl(path) : null
  }
  view(projectId: string): ComposeView { const project = this.d.projects.require(projectId); return this.show(project, this.read(project)) }
  /** The same, for the screen: scenes it has not looked at since the app opened, or since an undo, are looked at now. */
  open(projectId: string): ComposeView {
    const v = this.view(projectId)
    if (this.looked.get(projectId) !== this.faces(projectId) && !this.looks.has(projectId)) this.inspect(projectId)
    return v
  }
  private faces(projectId: string): string { const c = this.read(this.d.projects.require(projectId)); return c.scenes.map((s) => this.face(c, s)).join() }
  private show(project: Project, c: Composition): ComposeView {
    const orders = this.orders(project.dir)
    const scenes = c.scenes.map((scene): SceneView => {
      const order = orders.find((o) => o.sceneId === scene.id && !o.shape), face = this.face(c, scene), still = this.still(project.dir, face)
      const now = this.active?.projectId === project.id && this.active.order.sceneId === scene.id && !this.active.order.shape ? this.active : null
      const making = now ? { state: 'making' as const, detail: now.detail, progress: now.progress } : order ? { state: order.error ? 'failed' as const : 'waiting' as const, detail: order.error, progress: 0 } : null
      return { ...scene, still: existsSync(still) ? mediaUrl(still) : null, clip: this.clip(scene), problem: this.problems.get(face) ?? null, making }
    })
    return { look: c.look, logo: c.look.logo ? mediaUrl(join(project.dir, c.look.logo)) : null, scenes, duration: totalOf(c.scenes, project.fps), stuck: this.held(orders) }
  }
  private held(orders: Order[]): ComposeView['stuck'] {
    const waits = orders.find((o) => !o.error && this.stuck.has(o.editorId)), held = waits && this.stuck.get(waits.editorId)
    return held ? { message: held.message, limit: held.until !== null } : null
  }
  private changed(projectId: string) { this.d.send({ type: 'compose-changed', projectId }) }

  // ---- Changes ------------------------------------------------------------------------------
  /**
   * Changes to one video follow one another. Windows will not replace a file that another program, such as the one
   * keeping the history, is reading; the change is then made again from the start a moment later.
   */
  private turns = new Map<string, Promise<unknown>>()
  /** Resolves once the history has captured the last change, so that each undo step holds its own change and no later one. */
  private taken = new Map<string, Promise<void>>()
  private turn<T>(projectId: string, work: () => T): Promise<T> {
    const next = (this.turns.get(projectId) ?? Promise.resolve()).then(() => this.taken.get(projectId)).then(() => patiently(work))
    this.turns.set(projectId, next.catch(() => null))
    return next
  }
  do(projectId: string, op: ComposeOp): Promise<ComposeView> { return this.turn(projectId, () => this.change(projectId, op)) }

  private change(projectId: string, op: ComposeOp): ComposeView {
    const project = this.d.projects.require(projectId), c = this.read(project)
    const find = (id: string) => { const s = c.scenes.find((x) => x.id === id); if (!s) throw new Error('That scene is no longer in the video.'); return s }
    const swap = (id: string, patch: Partial<Scene>) => { find(id); return { ...c, scenes: c.scenes.map((s) => s.id === id ? { ...s, ...patch } : s) } }
    const at = (index: number | undefined) => Math.min(c.scenes.length, Math.max(0, index ?? c.scenes.length))

    if (op.do === 'make') { const scene = find(op.sceneId); this.order(project, { sceneId: scene.id, shape: null, kind: op.kind, note: op.note ?? '', editorId: op.editorId }); return this.view(projectId) }
    if (op.do === 'stop') { const { id } = find(op.sceneId); this.drop(project, (o) => o.sceneId === id && !o.shape); return this.view(projectId) }
    if (op.do === 'fit') { this.fit(project, c, op.shape, op.editorId); return this.view(projectId) }
    if (op.do === 'unfit') { this.drop(project, (o) => o.shape === op.shape); return this.view(projectId) }
    if (op.do === 'carryOn') { this.carryOn(project, op.editorId); return this.view(projectId) }

    // Everything below writes the video, so it waits for whoever is writing it now.
    const release = this.d.locks.acquire(projectId, 'checkpoint')
    try {
      let next = c, label = ''
      switch (op.do) {
        case 'add': {
          if (c.scenes.length >= MAX_SCENES) throw new Error(`A video can have up to ${MAX_SCENES} scenes.`)
          const scene = this.standIn(project, c, op.partId ?? null, (op.ask ?? '').trim().slice(0, 1000)), scenes = [...c.scenes]
          scenes.splice(at(op.index), 0, scene)
          next = { ...c, scenes }; label = `Added ${scene.name}`
          break
        }
        case 'remove': { const s = find(op.sceneId); this.drop(project, (o) => o.sceneId === s.id); next = { ...c, scenes: c.scenes.filter((x) => x !== s) }; label = `Removed ${s.name}`; break }
        case 'restore': { const scene = sceneSchema.parse(op.scene), scenes = c.scenes.filter((x) => x.id !== scene.id); scenes.splice(at(op.index), 0, scene); next = { ...c, scenes }; label = `Put back ${scene.name}`; break }
        case 'move': { const s = find(op.sceneId), scenes = c.scenes.filter((x) => x !== s); scenes.splice(Math.max(0, op.to), 0, s); next = { ...c, scenes }; label = `Moved ${s.name}`; break }
        case 'words': { const s = find(op.sceneId), known = new Set(wordsOf(s).map((w) => w.id)); next = swap(s.id, { words: { ...s.words, ...Object.fromEntries(Object.entries(op.words).filter(([k]) => known.has(k)).map(([k, v]) => [k, String(v).slice(0, 300)])) } }); label = `Changed the words in ${s.name}`; break }
        case 'length': { const s = find(op.sceneId); next = swap(s.id, { length: op.seconds === null ? null : Math.min(60, Math.max(0.5, op.seconds)) }); label = `Changed how long ${s.name} lasts`; break }
        case 'take': { const s = find(op.sceneId); if (!s.takes.some((t) => t.id === op.takeId)) throw new Error('That version is no longer there.'); next = swap(s.id, { take: op.takeId, length: null }); label = `Chose another version of ${s.name}`; break }
        case 'join': if (op.sceneId !== null) find(op.sceneId); next = { ...c, scenes: c.scenes.map((s) => op.sceneId === null || s.id === op.sceneId ? { ...s, join: op.join } : s) }; label = 'Changed how scenes join'; break
        case 'look': next = { ...c, look: lookSchema.parse(op.look) }; label = 'Changed the look'; break
        case 'logo': {
          if (!op.path) { next = { ...c, look: { ...c.look, logo: '' } }; label = 'Removed the logo'; break }
          const type = extname(op.path).toLowerCase(), name = `assets/logo-${newId().slice(1)}${type}`
          if (!['.svg', '.png', '.webp', '.jpg', '.jpeg'].includes(type)) throw new Error('Use an SVG, PNG, WebP or JPG.')
          mkdirSync(join(project.dir, 'assets'), { recursive: true })
          copyFileSync(op.path, join(project.dir, name))
          next = { ...c, look: { ...c.look, logo: name } }; label = 'Added the logo'; break
        }
      }
      next = this.write(project, next)
      this.after(project, next, label)
      if (op.do === 'add' && op.editorId) { const added = next.scenes.find((s) => !c.scenes.some((x) => x.id === s.id)); if (added) this.order(project, { sceneId: added.id, shape: null, kind: 'first', note: '', editorId: op.editorId }) }
      return this.show(project, next)
    } finally { release() }
  }

  /** What follows every change to the video: its length, its history, its stills and the screen. */
  private after(project: Project, c: Composition, label: string) {
    const duration = totalOf(c.scenes, project.fps), longer = duration >= 0.5 && Math.abs(duration - project.duration) > 0.001
    // Both are slow on a hard disk, so nobody waits for them.
    let taken = () => {}
    this.taken.set(project.id, new Promise((done) => { taken = done }))
    const save = (this.saves.get(project.id) ?? Promise.resolve()).then(() => patiently(() => { if (longer) this.d.projects.update(project.id, { duration }); else this.d.projects.touch(project.id) }))
      .then(() => this.d.checkpoints.save(project.id, project.dir, label, taken)).catch((error) => log('error', 'compose checkpoint', error)).finally(() => taken())
    this.saves.set(project.id, save)
    this.d.send({ type: 'project-changed', projectId: project.id })
    this.changed(project.id)
    this.inspect(project.id)
  }
  /** Resolves once every change so far is in the project's record and its history. */
  async settled(projectId: string): Promise<void> { await this.turns.get(projectId); await this.saves.get(projectId) }

  /** A new scene with something to show at once: the animation's own sample, or what was asked for. */
  private standIn(project: Project, c: Composition, partId: string | null, ask: string): Scene {
    const id = newId(), takeId = newId(), part = partId ? this.d.parts.get(partId) : null, version = part?.approved
    if (part && !version) throw new Error(`“${part.name}” has not been approved yet.`)
    let html = '', sample: number | null = null, width = project.width, height = project.height, name = part?.name ?? (ask.split(/\s+/).slice(0, 4).join(' ') || 'Open scene')
    if (part && version) {
      // Used twice in one video, it starts from its other sample.
      const used = c.scenes.filter((s) => s.partId === part.id).length, order = version.samples.map((_, i) => (i + used) % version.samples.length)
      const file = (i: number) => join(this.d.parts.versionFolder(part.id, version.id), 'samples', String(i + 1), 'index.html'), found = order.find((i) => existsSync(file(i)))
      if (found === undefined) throw new Error(`The samples of “${part.name}” are missing. Teach it again.`)
      html = readFileSync(file(found), 'utf8'); sample = found + 1
      const size = (a: string) => Number(new RegExp(`data-${a}="(\\d+)"`).exec(html)?.[1] ?? 0)
      width = size('width') || width; height = size('height') || height
    } else html = emptyScene({ ...project, look: c.look, duration: 2.5 }, ask)
    mkdirSync(join(project.dir, 'studio', 'takes'), { recursive: true })
    replaceFile(this.take(project.dir, takeId), html)
    const take: Take = { id: takeId, at: new Date().toISOString(), idea: '', duration: readLength(html) || 3, width, height, words: readWords(html), standIn: true, sample, close: null }
    return sceneSchema.parse({ id, name: name.slice(0, 80), partId, ask, takes: [take], take: takeId, join: nextJoin(c.scenes) })
  }

  // ---- Making scenes ------------------------------------------------------------------------
  /** Kept outside the history, so undoing a change never asks an editor for anything. */
  private orders(dir: string): Order[] { try { return ordersSchema.parse(JSON.parse(readFileSync(join(dir, '.studio', 'making.json'), 'utf8'))) } catch { return [] } }
  private setOrders(dir: string, orders: Order[]) { mkdirSync(join(dir, '.studio'), { recursive: true }); replaceFile(join(dir, '.studio', 'making.json'), JSON.stringify(orders, null, 2)) }

  private order(project: Project, o: Omit<Order, 'at' | 'error'>) {
    if (this.active?.projectId === project.id && this.active.order.sceneId === o.sceneId && !this.active.order.shape) throw new Error('This scene is being made. Stop it first to ask for something else.')
    const order = orderSchema.parse({ ...o, at: new Date().toISOString() })
    this.setOrders(project.dir, [...this.orders(project.dir).filter((x) => x.sceneId !== o.sceneId || x.shape !== o.shape), order])
    // Asking again is also the way to try an editor that could not be asked.
    if (this.stuck.get(o.editorId)?.until === null) this.stuck.delete(o.editorId)
    this.changed(project.id)
    this.pump()
  }
  private drop(project: Project, which: (o: Order) => boolean) {
    this.setOrders(project.dir, this.orders(project.dir).filter((o) => !which(o)))
    if (this.active?.projectId === project.id && which(this.active.order)) this.halt()
    this.changed(project.id)
  }
  private carryOn(project: Project, editorId: string) {
    this.setOrders(project.dir, this.orders(project.dir).map((o) => this.stuck.has(o.editorId) ? { ...o, editorId } : o))
    this.stuck.delete(editorId)
    this.changed(project.id)
    this.pump()
  }
  private halt() { const a = this.active; if (!a) return; a.stopped = true; if (a.child) killTree(a.child) }

  /** The editor at work now. */
  using(): string | null { return this.active?.order.editorId ?? null }

  /** Starts the next scene when nothing is being made. Safe to call at any time. */
  pump(): void {
    if (this.active || this.closing) return
    for (const [id, s] of this.stuck) if (s.until !== null && s.until <= Date.now()) this.stuck.delete(id)
    const waiting = this.d.projects.list().filter((p) => !this.away.has(p.id)).flatMap((p) => this.orders(p.dir).filter((o) => !o.error && !this.asked.has(keyOf(o)) && !this.stuck.has(o.editorId)).map((order) => ({ projectId: p.id, order }))).sort((a, b) => a.order.at.localeCompare(b.order.at))
    if (!waiting.length) return
    const active: Active = { ...waiting[0], detail: 'Starting', progress: 0.02, child: null, stopped: false, done: Promise.resolve() }
    this.active = active
    active.done = this.run(active).catch((error) => log('error', 'compose queue', error)).finally(() => { this.active = null; this.changed(active.projectId); this.pump() })
    this.changed(active.projectId)
  }

  private async run(a: Active): Promise<void> {
    const takeId = newId(), dir = this.work(takeId), { order } = a
    const guard = () => { if (a.stopped) throw new Stopped() }
    const done = (project: Project, error = '') => this.setOrders(project.dir, this.orders(project.dir).flatMap((o) => o.sceneId !== order.sceneId || o.shape !== order.shape ? [o] : error ? [{ ...o, error }] : []))
    try {
      const project = this.d.projects.require(a.projectId), c = this.read(project), index = c.scenes.findIndex((s) => s.id === order.sceneId), scene = c.scenes[index]
      if (!scene) return done(project)
      const take = takeOf(scene), raw = await this.d.tools(order.editorId, (child) => { a.child = child; if (a.stopped) killTree(child) })
      guard()
      const tools = Object.fromEntries(Object.entries(raw).map(([name, use]) => [name, async (...args: unknown[]) => { guard(); const r = await (use as (...x: unknown[]) => unknown).apply(raw, args); guard(); return r }])) as unknown as BuildTools
      if (order.shape) {
        await this.arrange(dir, project, c, scene, order.shape, tools, (detail, progress) => { a.detail = detail; a.progress = progress; this.changed(a.projectId) }, (html, made, source) => {
          guard()
          const folder = join(project.dir, '.studio', 'fits')
          mkdirSync(folder, { recursive: true })
          replaceFile(join(folder, `${takeId}.html`), html)
          this.setFits(project.dir, [...this.fits(project.dir).filter((f) => f.of !== source.of || f.shape !== order.shape), { ...source, shape: order.shape!, take: { ...made, id: takeId, at: new Date().toISOString(), standIn: false, sample: null } }])
          done(project)
        })
        this.asked.add(keyOf(order))
        this.inspectShapes(project.id)
        return
      }
      const places = placed(c.scenes, project.fps), joins = joinsOf(c.scenes, project.fps), [before, after] = await this.neighbours(project, places, index)
      const part = scene.partId ? this.d.parts.list().find((p) => p.id === scene.partId) ?? null : null
      if (scene.partId && !part?.approved && order.kind !== 'change') throw new Error('The animation this scene is made from is no longer in your library.')
      const made = await makeScene(dir, {
        width: project.width, height: project.height, fps: project.fps, look: c.look, about: project.brief, style: this.d.style(project), ask: scene.ask, part, example: (id) => this.d.parts.exampleFolder(part!.id, id),
        order: c.scenes.map((s) => ({ name: s.name, here: s.id === scene.id, words: takeOf(s)?.standIn && s.id !== scene.id && !Object.keys(s.words).length ? [] : wordsOf(s).map((w) => w.value).filter((w) => s.id !== scene.id && !!w.trim()) })),
        before, after, joins: { in: joins.find((j) => j.to === scene)?.join ?? 'cut', out: joins.find((j) => j.from === scene)?.join ?? 'cut' }, logo: c.look.logo ? join(project.dir, c.look.logo) : null, words: order.kind === 'change' ? wordsOf(scene) : wordsOf(scene).filter((w) => w.id in scene.words), kind: order.kind as 'first' | 'another' | 'change', note: order.note, earlier: take?.standIn ? '' : take?.idea ?? '',
        code: take ? readFileSync(this.take(project.dir, take.id), 'utf8') : null
      }, tools, (detail, progress) => { a.detail = detail; a.progress = progress; this.changed(a.projectId) })
      guard()
      // The user may be rendering or editing by now. Their work goes first.
      for (;;) {
        while (this.d.locks.get(project.id)) { await sleep(700); guard() }
        if (await this.turn(project.id, () => { guard(); if (this.d.locks.get(project.id)) return false; this.place(a, takeId, scene, made, done); return true })) break
      }
      this.asked.add(keyOf(order))
    } catch (error) {
      if (a.stopped) return
      if (!(error instanceof LimitReached || error instanceof CannotAsk)) this.asked.add(keyOf(order))
      const project = (() => { try { return this.d.projects.require(a.projectId) } catch { return null } })()
      if (error instanceof LimitReached) { const until = error.resetsAt ? error.resetsAt * 1000 : Date.now() + 30 * 60_000; this.stuck.set(order.editorId, { message: error.message, until }); this.later(until - Date.now()) }
      else if (error instanceof CannotAsk) this.stuck.set(order.editorId, { message: error.message, until: null })
      else { log('error', 'compose scene', error); if (project) done(project, (error as Error).message.slice(0, 1000) || 'It could not be made.') }
    } finally { clearAway(dir) }
  }
  /** Puts a finished scene in the video. */
  private place(a: Active, takeId: string, scene: Scene, made: Made, done: (project: Project) => void): void {
    const { order } = a
    const now = this.d.projects.require(a.projectId), latest = this.read(now)
    if (!latest.scenes.some((s) => s.id === scene.id)) return done(now)
    const { html, ...rest } = made
    replaceFile(this.take(now.dir, takeId), html)
    const release = this.d.locks.acquire(now.id, 'checkpoint')
    try {
      const next = this.write(now, { ...latest, scenes: latest.scenes.map((s) => s.id !== scene.id ? s : { ...s, takes: [...s.takes, { ...rest, id: takeId, at: new Date().toISOString(), standIn: false, sample: null }].slice(-60), take: takeId, length: null }) })
      done(now)
      this.after(now, next, `${order.kind === 'change' ? 'Changed' : 'Made'} ${scene.name}`)
    } finally { release() }
  }
  private later(ms: number) { if (this.timer) clearTimeout(this.timer); this.timer = setTimeout(() => this.pump(), Math.min(Math.max(0, ms) + 1000, 2 ** 31 - 1)); this.timer.unref?.() }

  /** How the scene before ends and the one after begins. Only a help, so nothing stops when they cannot be had. */
  private async neighbours(project: Project, places: ReturnType<typeof placed>, index: number): Promise<[string | null, string | null]> {
    const real = (i: number) => places[i] && !takeOf(places[i].scene)?.standIn ? places[i] : null, before = real(index - 1), after = real(index + 1)
    const times = [...(before ? [before.start + before.length - 1.5 / project.fps] : []), ...(after ? [after.start + Math.min(0.5, after.length / 2)] : [])]
    if (!times.length) return [null, null]
    const files = (await this.d.frames(project.dir, times).catch(() => [])).map((f) => join(project.dir, f))
    return files.length < times.length ? [null, null] : [before ? files[0] : null, after ? files.at(-1)! : null]
  }

  // ---- Other shapes -------------------------------------------------------------------------
  /** Scenes arranged for another shape. Kept outside the history: they belong to a version of a scene, so undoing a change never loses them. */
  private fits(dir: string): Fit[] { try { return fitsSchema.parse(JSON.parse(readFileSync(join(dir, '.studio', 'fits', 'fits.json'), 'utf8'))) } catch { return [] } }
  private setFits(dir: string, fits: Fit[]) { mkdirSync(join(dir, '.studio', 'fits'), { recursive: true }); replaceFile(join(dir, '.studio', 'fits', 'fits.json'), JSON.stringify(fits, null, 2)) }
  /** A scene's code as the video plays it now, with anything changed in the full editor. */
  private code(dir: string, c: Composition, scene: Scene): string | null {
    const take = takeOf(scene), source = take && this.take(dir, take.id), at = this.mounted(dir, scene.id)
    if (!source || !existsSync(source)) return null
    const html = readFileSync(source, 'utf8'), now = c.mounted[scene.id] === take.id && existsSync(at) ? readFileSync(at, 'utf8') : null
    return now && now !== mountable(html, scene.id) ? standalone(now, scene.id, c.look) : html
  }
  /** The arrangement of this exact version of a scene, if it was made. */
  private fitted(dir: string, c: Composition, scene: Scene, shape: Shape, fits = this.fits(dir)): Fit | null {
    const take = takeOf(scene), all = take ? fits.filter((f) => f.of === take.id && f.shape === shape) : []
    if (!all.length) return null
    const hash = sha(this.code(dir, c, scene) ?? '')
    return all.find((f) => f.hash === hash && existsSync(join(dir, '.studio', 'fits', `${f.take.id}.html`))) ?? null
  }
  private size(project: Project, shape: Shape) { const s = shapesFor(project).find((x) => x.shape === shape && !x.own); if (!s) throw new Error('The video already has that shape.'); return s }
  /** The scenes an editor could arrange for this shape. Stand-ins wait until they are made. */
  private toFit(project: Project, c: Composition, shape: Shape, fits = this.fits(project.dir)): Scene[] {
    const { width, height } = this.size(project, shape)
    return c.scenes.filter((s) => { const t = takeOf(s); return t && !t.standIn && !(t.width === width && t.height === height) && !this.fitted(project.dir, c, s, shape, fits) })
  }
  private fit(project: Project, c: Composition, shape: Shape, editorId: string) {
    const orders = this.orders(project.dir).filter((o) => o.shape !== shape || !o.error), asked = new Set(orders.filter((o) => o.shape === shape).map((o) => o.sceneId)), at = new Date().toISOString()
    this.setOrders(project.dir, [...orders, ...this.toFit(project, c, shape).filter((s) => !asked.has(s.id)).map((s) => orderSchema.parse({ sceneId: s.id, shape, kind: 'fit', editorId, at }))])
    if (this.stuck.get(editorId)?.until === null) this.stuck.delete(editorId)
    this.changed(project.id)
    this.pump()
  }
  private async arrange(dir: string, project: Project, c: Composition, scene: Scene, shape: Shape, tools: BuildTools, on: (detail: string, progress: number) => void, keep: (html: string, made: Omit<Made, 'html'>, source: { of: string; hash: string }) => void): Promise<void> {
    const take = takeOf(scene), code = this.code(project.dir, c, scene), place = placed(c.scenes, project.fps).find((p) => p.scene === scene)
    if (!take || !code || !place) throw new Error('This scene is no longer there to arrange.')
    const to = this.size(project, shape), from = { width: take.width, height: take.height }
    const [picture] = await this.d.frames(project.dir, [place.start + place.length * 0.72]).catch(() => [])
    const { html, ...made } = await makeScene(dir, {
      width: to.width, height: to.height, fps: project.fps, look: c.look, about: project.brief, style: '', ask: scene.ask, part: null, example: () => '', order: [], before: null, after: null,
      logo: c.look.logo ? join(project.dir, c.look.logo) : null, words: wordsOf(scene), kind: 'fit', note: '', earlier: take.idea, code: resized(code, from, to), was: { ...from, picture: picture ? join(project.dir, picture) : null }
    }, tools, on)
    keep(html, made, { of: take.id, hash: sha(code) })
  }

  /** Writes the video at another shape in a folder of its own, from what it is now. Large files are shared, not copied. */
  private build(project: Project, c: Composition, shape: Shape, name: string): { dir: string; width: number; height: number } {
    const { dir } = project, { width, height } = this.size(project, shape), to = join(dir, '.studio', 'shapes', name), fits = this.fits(dir)
    rmSync(to, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    mkdirSync(join(to, 'compositions'), { recursive: true })
    const share = (from: string, at: string) => { mkdirSync(at, { recursive: true }); for (const e of readdirSync(from, { withFileTypes: true })) { const a = join(from, e.name), b = join(at, e.name); if (e.isDirectory()) share(a, b); else if (e.isFile()) try { linkSync(a, b) } catch { copyFileSync(a, b) } } }
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (NOT_VIDEO.has(e.name) || e.name === 'compositions') continue
      if (e.isDirectory()) share(join(dir, e.name), join(to, e.name)); else if (e.isFile()) copyFileSync(join(dir, e.name), join(to, e.name))
    }
    for (const f of readdirSync(join(dir, 'compositions'))) if (!/^s[0-9a-f]{8}\.html$/.test(f) && statSync(join(dir, 'compositions', f)).isFile()) copyFileSync(join(dir, 'compositions', f), join(to, 'compositions', f))
    const pages: string[] = [], found = new Map(c.scenes.map((s) => [takeOf(s)?.id, this.fitted(dir, c, s, shape, fits)]))
    for (const s of c.scenes) {
      const fit = found.get(takeOf(s)?.id), html = fit ? readFileSync(join(dir, '.studio', 'fits', `${fit.take.id}.html`), 'utf8') : this.code(dir, c, s)
      if (!html) continue
      pages.push(html)
      replaceFile(join(to, 'compositions', `${s.id}.html`), mountable(html, s.id))
    }
    const index = resizedVideo(readFileSync(join(dir, 'index.html'), 'utf8'), project, { width, height })
    replaceFile(join(to, 'index.html'), writeVideo(index, reshaped(c, (t) => found.get(t.id)?.take ?? null), { width, height, fps: project.fps, code: pages.join('\n') }))
    return { dir: to, width, height }
  }
  /** For the render queue, which holds the video meanwhile. */
  forRender(projectId: string, shape: Shape): { dir: string; width: number; height: number } { const project = this.d.projects.require(projectId); return this.build(project, this.read(project), shape, `${slug(shape)}-render`) }

  private shapeFace = (face: string, fit: Fit) => sha(`${face} ${fit.take.id}`)
  /** What Export shows. */
  shapes(projectId: string): ShapesView {
    const project = this.d.projects.require(projectId), c = this.read(project), fits = this.fits(project.dir), orders = this.orders(project.dir), faces = c.scenes.map((s) => this.face(c, s))
    const url = (face: string) => { const path = this.still(project.dir, face); return existsSync(path) ? mediaUrl(path) : null }
    let missing = false
    const shapes = shapesFor(project).map((s) => {
      const { shape } = s
      if (s.own || !shape) return { ...s, scenes: faces.map((f) => ({ still: url(f), made: true })), todo: 0, making: null, failed: '' }
      const scenes = c.scenes.map((scene, i) => {
        const fit = this.fitted(project.dir, c, scene, shape, fits), still = fit && url(this.shapeFace(faces[i], fit))
        if (fit && !still) missing = true
        return { still: still || url(faces[i]), made: !!still }
      })
      const mine = orders.filter((o) => o.shape === shape), open = mine.filter((o) => !o.error), todo = this.toFit(project, c, shape, fits).length
      const now = this.active?.projectId === projectId && this.active.order.shape === shape ? this.active : null, all = c.scenes.filter((x) => !takeOf(x)?.standIn).length
      return { ...s, scenes, todo, making: open.length || now ? { progress: Math.min(1, (all - todo + (now?.progress ?? 0)) / Math.max(1, all)), waiting: !now } : null, failed: open.length ? '' : mine.find((o) => o.error)?.error ?? '' }
    })
    if (missing) this.inspectShapes(projectId)
    return { shapes, background: c.look.background, unmade: c.scenes.filter((s) => takeOf(s)?.standIn).length, stuck: this.held(orders) }
  }
  private shapesLooked = new Set<string>()
  private inspectShapes(projectId: string): void {
    this.inspecting = this.inspecting.then(() => { const done = this.lookAtShapes(projectId).catch((error) => log('error', 'compose shapes', error)).finally(() => { this.seeing = null }); this.seeing = { id: projectId, done }; return done })
  }
  /** A still of each scene arranged for another shape. Each is tried once while the app is open. */
  private async lookAtShapes(projectId: string): Promise<void> {
    if (this.closing || this.away.has(projectId)) return
    const project = this.d.projects.require(projectId), folder = join(project.dir, '.studio', 'stills')
    for (const { shape, own } of shapesFor(project)) {
      if (own || !shape || this.closing) continue
      const c = this.read(project), fits = this.fits(project.dir)
      const missing = placed(c.scenes, project.fps).flatMap((p) => { const fit = this.fitted(project.dir, c, p.scene, shape, fits), face = fit && this.shapeFace(this.face(c, p.scene), fit); return face && !this.shapesLooked.has(face) && !existsSync(this.still(project.dir, face)) ? [{ face, time: p.start + p.length * 0.72 }] : [] })
      if (!missing.length) continue
      for (const m of missing) this.shapesLooked.add(m.face)
      const { dir } = this.build(project, c, shape, slug(shape)), files = await this.d.frames(dir, missing.map((m) => m.time))
      mkdirSync(folder, { recursive: true })
      if (files.length === missing.length) files.forEach((f, i) => { renameSync(join(dir, f), this.still(project.dir, missing[i].face)); this.shapesLooked.delete(missing[i].face) })
      this.changed(projectId)
    }
  }

  // ---- Stills and checks --------------------------------------------------------------------
  /** Once the user pauses: a still of each scene that changed, and a check of the whole video. */
  inspect(projectId: string, wait = 1500): void {
    clearTimeout(this.looks.get(projectId))
    const timer = setTimeout(() => { this.looks.delete(projectId); this.inspecting = this.inspecting.then(() => { const done = this.look(projectId).catch((error) => log('error', 'compose stills', error)).finally(() => { this.seeing = null }); this.seeing = { id: projectId, done }; return done }) }, wait)
    timer.unref?.()
    this.looks.set(projectId, timer)
  }
  /** Videos whose folder is being moved or deleted. Nothing here may write in them. */
  private away = new Set<string>()
  private seeing: { id: string; done: Promise<unknown> } | null = null
  /** Leaves a video's folder alone, once whatever was writing there has finished or been stopped. */
  async leave(projectId: string): Promise<void> {
    this.away.add(projectId)
    clearTimeout(this.looks.get(projectId)); this.looks.delete(projectId)
    const a = this.active?.projectId === projectId ? this.active : null
    if (a) { this.halt(); await a.done }
    await this.settled(projectId)
    if (this.seeing?.id === projectId) await this.seeing.done
  }
  back(projectId: string): void { this.away.delete(projectId); this.pump() }

  private async look(projectId: string): Promise<void> {
    if (this.closing || this.away.has(projectId)) return
    if (this.d.locks.any()) return this.inspect(projectId, 4000)
    const project = this.d.projects.require(projectId), c = this.read(project), list = placed(c.scenes, project.fps).map((p) => ({ ...p, face: this.face(c, p.scene) }))
    const missing = list.filter((p) => !existsSync(this.still(project.dir, p.face))), key = list.map((p) => p.face).join()
    if (this.looked.get(projectId) === key) return
    this.looked.set(projectId, key)
    if (!list.length) return
    const files = !missing.length ? [] : await this.d.frames(project.dir, missing.map((p) => p.start + p.length * 0.72))
    if (missing.length && files.length === missing.length) {
      const folder = join(project.dir, '.studio', 'stills')
      mkdirSync(folder, { recursive: true })
      // Changed again while they were taken: they may show either version, so they are thrown away.
      const still = this.read(project).scenes.map((s) => this.face(c, s)).join() === list.map((p) => p.face).join() && JSON.stringify(this.read(project).look) === JSON.stringify(c.look)
      files.forEach((f, i) => still ? renameSync(join(project.dir, f), this.still(project.dir, missing[i].face)) : rmSync(join(project.dir, f), { force: true }))
      if (files[0]) rmSync(dirname(join(project.dir, files[0])), { recursive: true, force: true })
      const wanted = new Set(list.map((p) => `${p.face}.png`))
      for (const f of readdirSync(folder).filter((f) => !wanted.has(f)).slice(0, -200)) rmSync(join(folder, f), { force: true })
      this.changed(projectId)
      if (!still) return
    }
    if (this.d.locks.any()) return
    const report = await this.d.check(project)
    for (const p of list) {
      const fault = takeOf(p.scene)?.standIn ? undefined : report.findings.find((f) => f.severity === 'error' && f.time !== null && f.time >= p.start && f.time < p.start + p.length)
      if (fault) this.problems.set(p.face, fault.message); else this.problems.delete(p.face)
    }
    this.changed(projectId)
  }

  // ---- The app opening and closing ----------------------------------------------------------
  recover(): void { rmSync(join(dirs.cache, 'scenes'), { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); this.pump() }
  async stopAll(): Promise<void> {
    this.closing = true
    if (this.timer) clearTimeout(this.timer)
    const a = this.active
    this.halt()
    await Promise.race([Promise.all([a?.done, ...[...this.turns.keys()].map((id) => this.settled(id))]), sleep(4000)])
  }
}
