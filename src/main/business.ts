/** Phase 3 records in SQLite, plus the finance, analysis and reminder views built from them. */
import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, relative, sep } from 'node:path'
import {
  RECORDS, analyse, canPublish, purgeAt, recordLabel, financeSummary, goalFor, invoiceStates, prospectKeys, prospectsFromCsv, prospectsToCsv, reminders,
  type Analysis, type BinEntry, type FinanceSummary, type PortfolioPiece, type RecordKind, type RecordTypes, type Reminder
} from '@shared/business'
import {
  guideOf, hasGuide, keyFrames, mergeGuide, partLabel, styleFile, stylePatch, styleMotion, taught, workingGuide,
  type Style, type StyleExample, type StyleInput, type StylePatch, type StyleProposal, type StyleVersion
} from '@shared/style'
import { isBusinessKind } from '@shared/mode'
import type { MotionTarget } from '@shared/motion'
import { clientFromProspect, prospectFromLead, type LeadSuggestion } from '@shared/outreach'
import { balanceToInvoice, nextInvoiceNumber } from '@shared/invoice'
import { split } from '@shared/proposals'
import { bestResult, resultsFor, resultsWaiting, type CaseStudyInput, type Delivery } from '@shared/case-study'
import type { Project } from '@shared/types'
import type { Database } from './db'
import { dataDir, dirs } from './env'
import { snapshot } from './hyperframes'
import type { Library } from './library'
import { isInside, mediaUrl, writeFileAtomic } from './paths'
import type { Projects } from './projects'
import type { SettingsStore } from './settings'

interface Row { kind: RecordKind; id: string; data: string; createdAt: string; updatedAt: string }
const today = () => new Date().toISOString().slice(0, 10)
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const VIDEO = ['.mp4', '.mov', '.webm', '.m4v']
const IMAGE = ['.png', '.jpg', '.jpeg', '.webp']

/**
 * Portfolio files live in the data folder. They are stored relative to it ("portfolio/<id>/thumb.png"),
 * so a data folder that moves drive or comes back from a backup still finds them. Paths outside the data
 * folder (a render in a project) stay absolute.
 */
export function storeDataPath(path: string, root = dataDir): string {
  if (!path || !isAbsolute(path) || !isInside(root, path)) return path
  return relative(root, path).split(sep).join('/')
}

/** The file a stored portfolio path means today. An absolute path from an older data folder is found again by its portfolio/… tail. */
export function resolveDataPath(stored: string, root = dataDir): string {
  if (!stored) return ''
  if (!isAbsolute(stored)) return join(root, ...stored.split('/'))
  if (isInside(root, stored)) return stored
  const tail = /[\\/]portfolio[\\/](.+)$/.exec(stored)
  if (tail) {
    const moved = join(root, 'portfolio', ...tail[1].split(/[\\/]/))
    if (existsSync(moved)) return moved
  }
  return stored
}

/** What the interface needs to show an example: a playable or viewable address, and what it is. */
function decorateExample(e: StyleExample): StyleExample {
  const path = resolveDataPath(e.path)
  if (!path || !existsSync(path)) return { ...e, path, url: null, kind: 'missing' }
  return { ...e, path, url: mediaUrl(path), kind: VIDEO.includes(extname(path).toLowerCase()) ? 'video' : 'image' }
}

export class Business {
  constructor(private db: Database, private projects: Projects, private settings: SettingsStore, private library: Library) {
    this.relativisePortfolio()
    // The bin keeps deleted records for 30 days; older ones go for good, once per start.
    try { this.purgeExpired() } catch { /* never block start-up */ }
  }

  /** Once per start: rewrite portfolio paths that are absolute (older records, or a moved data folder) as data-relative. */
  private relativisePortfolio(): void {
    for (const row of this.db.all<Row>("SELECT * FROM records WHERE kind = 'portfolio'")) {
      try {
        const data = JSON.parse(row.data) as Record<string, unknown>
        let changed = false
        for (const field of ['thumbnail', 'preview']) {
          const value = data[field]
          if (typeof value !== 'string' || !value) continue
          const next = storeDataPath(resolveDataPath(value))
          if (next !== value) { data[field] = next; changed = true }
        }
        if (changed) this.db.run('UPDATE records SET data = ? WHERE kind = ? AND id = ?', JSON.stringify(data), 'portfolio', row.id)
      } catch { /* a record that does not parse is left as it is */ }
    }
  }

  private decorate<K extends RecordKind>(kind: K, row: Row): RecordTypes[K] {
    const record = { ...RECORDS[kind].parse(JSON.parse(row.data)), id: row.id, createdAt: row.createdAt, updatedAt: row.updatedAt }
    if (kind === 'styles') {
      const s = record as unknown as Style
      return { ...s, examples: s.examples.map((e) => decorateExample(e)) } as RecordTypes[K]
    }
    if (kind !== 'portfolio') return record as RecordTypes[K]
    const p = record as unknown as PortfolioPiece
    const thumbnail = resolveDataPath(p.thumbnail), preview = resolveDataPath(p.preview)
    const url = (path: string) => (path && existsSync(path) ? mediaUrl(path) : null)
    return { ...p, thumbnail, preview, thumbUrl: url(thumbnail), previewUrl: url(preview) } as RecordTypes[K]
  }

  list<K extends RecordKind>(kind: K): RecordTypes[K][] {
    return this.db.all<Row>('SELECT * FROM records WHERE kind = ? AND deletedAt IS NULL ORDER BY updatedAt DESC', kind).flatMap((row) => {
      // A record that no longer fits its schema is skipped rather than breaking the page.
      try { return [this.decorate(kind, row)] } catch { return [] }
    })
  }

  get<K extends RecordKind>(kind: K, id: string): RecordTypes[K] {
    const row = this.db.get<Row>('SELECT * FROM records WHERE kind = ? AND id = ? AND deletedAt IS NULL', kind, id)
    if (!row) throw new Error('That record no longer exists.')
    return this.decorate(kind, row)
  }

  save<K extends RecordKind>(kind: K, id: string | null, input: unknown): RecordTypes[K] {
    const data = RECORDS[kind].parse(input) as Record<string, unknown>
    if (kind === 'portfolio') for (const field of ['thumbnail', 'preview']) if (typeof data[field] === 'string') data[field] = storeDataPath(resolveDataPath(data[field] as string))
    // Example files are only ever copies Made Studio made itself, so a style cannot point anywhere else on disk.
    if (kind === 'styles') {
      data.examples = (data as StyleInput).examples.filter((e) => e.path && isInside(dirs.styles, resolveDataPath(e.path)))
        .map((e) => ({ ...e, path: storeDataPath(resolveDataPath(e.path)), frames: e.frames.filter((f) => /^study\/[\w-]+\/[\w-][\w.-]*$/.test(f)) }))
    }
    const now = new Date().toISOString()
    const clientId = String(data.clientId ?? '')
    const projectId = String(data.projectId ?? '')
    if (id) {
      if (!this.db.get('SELECT 1 FROM records WHERE kind = ? AND id = ? AND deletedAt IS NULL', kind, id)) throw new Error('That record no longer exists.')
      this.db.run('UPDATE records SET data = ?, clientId = ?, projectId = ?, updatedAt = ? WHERE kind = ? AND id = ?', JSON.stringify(data), clientId, projectId, now, kind, id)
      return this.get(kind, id)
    }
    const fresh = randomUUID()
    this.db.run('INSERT INTO records(kind, id, data, clientId, projectId, createdAt, updatedAt) VALUES(?,?,?,?,?,?,?)', kind, fresh, JSON.stringify(data), clientId, projectId, now, now)
    return this.get(kind, fresh)
  }

  /**
   * Moves a record to the bin (W5): it leaves every list and figure at once, and can be restored for
   * BIN_DAYS. A portfolio piece's or style's files move to the bin folder with it. Payments that pointed
   * at a binned invoice count as plain money received until it is restored, when they are linked again.
   */
  remove(kind: RecordKind, id: string): void {
    this.get(kind, id)
    const note: { payments?: string[] } = {}
    if (kind === 'invoices') {
      const linked = this.list('payments').filter((x) => x.invoiceId === id)
      for (const p of linked) this.save('payments', p.id, { ...p, invoiceId: '' })
      note.payments = linked.map((p) => p.id)
    }
    const folder = this.recordFolder(kind, id)
    if (folder && existsSync(folder)) {
      mkdirSync(dirs.deleted, { recursive: true })
      rmSync(this.binFolder(kind, id), { recursive: true, force: true })
      renameSync(folder, this.binFolder(kind, id))
    }
    this.db.run('UPDATE records SET deletedAt = ?, binNote = ? WHERE kind = ? AND id = ?', new Date().toISOString(), JSON.stringify(note), kind, id)
  }

  private recordFolder = (kind: RecordKind, id: string) => (kind === 'portfolio' ? join(dirs.portfolio, id) : kind === 'styles' ? join(dirs.styles, id) : null)
  private binFolder = (kind: RecordKind, id: string) => join(dirs.deleted, `${kind}-${id.replace(/[^a-z0-9-]/gi, '')}`)

  /** Everything in the bin, newest first. */
  bin(): BinEntry[] {
    return this.db.all<Row & { deletedAt: string }>('SELECT * FROM records WHERE deletedAt IS NOT NULL ORDER BY deletedAt DESC').map((row) => {
      const kind = row.kind as RecordKind
      let data: Record<string, unknown> = {}
      try { data = JSON.parse(row.data) as Record<string, unknown> } catch { /* still listed, by kind */ }
      return { kind, id: row.id, label: recordLabel(kind, data), deletedAt: row.deletedAt, purgeAt: purgeAt(row.deletedAt) }
    })
  }

  /** Puts a binned record back, with its files and its payment links. */
  restore(kind: RecordKind, id: string): void {
    const row = this.db.get<Row & { binNote: string }>('SELECT * FROM records WHERE kind = ? AND id = ? AND deletedAt IS NOT NULL', kind, id)
    if (!row) throw new Error('That record is not in the bin.')
    const folder = this.recordFolder(kind, id)
    if (folder && existsSync(this.binFolder(kind, id)) && !existsSync(folder)) renameSync(this.binFolder(kind, id), folder)
    this.db.run('UPDATE records SET deletedAt = NULL, binNote = ? WHERE kind = ? AND id = ?', '', kind, id)
    let note: { payments?: string[] } = {}
    try { note = JSON.parse(row.binNote || '{}') } catch { /* nothing to relink */ }
    for (const pid of note.payments ?? []) {
      try {
        const p = this.get('payments', pid)
        if (!p.invoiceId) this.save('payments', pid, { ...p, invoiceId: id })
      } catch { /* that payment was deleted since */ }
    }
  }

  /** Removes a binned record for good, with its files. */
  purge(kind: RecordKind, id: string): void {
    if (!this.db.get('SELECT 1 FROM records WHERE kind = ? AND id = ? AND deletedAt IS NOT NULL', kind, id)) throw new Error('That record is not in the bin.')
    this.db.run('DELETE FROM records WHERE kind = ? AND id = ?', kind, id)
    rmSync(this.binFolder(kind, id), { recursive: true, force: true })
  }

  /** When business comes back on, what was deleted before gets its full time in the bin again: it could not be seen. */
  resumeBin(now = new Date()): void {
    this.db.run("UPDATE records SET deletedAt = ? WHERE deletedAt IS NOT NULL AND kind <> 'styles'", now.toISOString())
  }

  /** Records binned more than BIN_DAYS ago are removed for good (once per start), but never ones hidden because business is off. Returns how many. */
  purgeExpired(now = new Date()): number {
    const business = this.settings.get().businessTools
    const old = this.bin().filter((e) => e.purgeAt <= now.toISOString() && (business || !isBusinessKind(e.kind)))
    for (const e of old) this.purge(e.kind, e.id)
    return old.length
  }

  // ------------------------------------------------------------ styles

  styleFolder = (id: string) => join(dirs.styles, id)
  private versionsFolder = (id: string) => join(this.styleFolder(id), 'versions')

  /**
   * Save a style and the guide file beside its references, so the style can be read without this app.
   * With a label, the new state is also kept as a version. Versions are never removed.
   */
  private keepStyle(id: string, next: StyleInput, label: string | null): Style {
    const before = this.get('styles', id)
    if (label && !existsSync(this.versionsFolder(id)) && hasGuide(before)) this.writeVersion(before, 'Before training', before.updatedAt)
    const style = this.save('styles', id, next)
    mkdirSync(this.styleFolder(id), { recursive: true })
    writeFileAtomic(join(this.styleFolder(id), 'STYLE.md'), styleFile(style))
    if (label) this.writeVersion(style, label)
    return style
  }

  private writeVersion(s: Style, label: string, at = new Date().toISOString()): void {
    const version: StyleVersion = {
      id: `${Date.now()}-${randomUUID().slice(0, 8)}`, at, label, guide: guideOf(s), locked: s.locked, decisions: s.decisions,
      learnt: s.examples.filter((e) => e.learnt).map((e) => e.id), trainedAt: s.trainedAt
    }
    mkdirSync(this.versionsFolder(s.id), { recursive: true })
    writeFileAtomic(join(this.versionsFolder(s.id), `${version.id}.json`), JSON.stringify(version, null, 2))
  }

  /** Every kept state of a style, newest first. */
  styleVersions(id: string): StyleVersion[] {
    const folder = this.versionsFolder(this.get('styles', id).id)
    if (!existsSync(folder)) return []
    return readdirSync(folder).filter((f) => f.endsWith('.json')).flatMap((f) => {
      try { return [JSON.parse(readFileSync(join(folder, f), 'utf8')) as StyleVersion] } catch { return [] }
    }).reverse().sort((a, b) => b.at.localeCompare(a.at))
  }

  /** Put an earlier version back, as a new version, so nothing is lost by going back. */
  restoreStyleVersion(id: string, versionId: string): Style {
    const style = this.get('styles', id)
    const v = this.styleVersions(id).find((x) => x.id === versionId)
    if (!v) throw new Error('That version no longer exists.')
    const back = 'Went back to: '
    return this.keepStyle(id, {
      ...style, ...v.guide, locked: v.locked, decisions: v.decisions, trainedAt: v.trainedAt, proposal: null,
      examples: style.examples.map((e) => ({ ...e, learnt: v.learnt.includes(e.id) }))
    }, back + (v.label.startsWith(back) ? v.label.slice(back.length) : v.label))
  }

  /** Rename, rewrite one part (which locks it, so training leaves it alone), lock and unlock a part, or drop a decision. */
  editStyle(id: string, raw: StylePatch): Style {
    const patch = stylePatch.parse(raw)
    const style = this.get('styles', id)
    const next = { ...style, name: patch.name ?? style.name }
    const changed = !!patch.part && patch.text !== undefined && patch.text.trim() !== style[patch.part].trim()
    if (patch.part) {
      if (changed) next[patch.part] = patch.text!.trim()
      if (changed || patch.locked !== undefined) next.locked = [...style.locked.filter((p) => p !== patch.part), ...((patch.locked ?? true) ? [patch.part] : [])]
    }
    const forgotten = !!patch.forget && style.decisions.some((d) => d.id === patch.forget)
    if (forgotten) next.decisions = style.decisions.filter((d) => d.id !== patch.forget)
    return this.keepStyle(id, next, changed ? `Edited ${partLabel(patch.part!)}` : forgotten ? 'Removed a decision' : null)
  }

  /** What was measured in one reference. A reference removed meanwhile is left out. */
  setExampleStudy(id: string, exampleId: string, study: Pick<StyleExample, 'facts' | 'frames' | 'motion'>): Style {
    const style = this.get('styles', id)
    return this.save('styles', id, { ...style, examples: style.examples.map((e) => (e.id === exampleId ? { ...e, ...study } : e)) })
  }

  setProposal(id: string, proposal: StyleProposal | null): Style {
    return this.save('styles', id, { ...this.get('styles', id), proposal })
  }

  /** Make a finished training the style. Parts locked since it started keep the user's words. */
  applyTraining(id: string, proposal: StyleProposal): Style {
    const style = this.get('styles', id)
    const at = new Date().toISOString()
    const decided = proposal.questions.filter((q) => q.answer?.trim()).map((q) => ({ id: q.id, part: q.part, question: q.question, answer: q.answer!.trim(), at }))
    const examples = style.examples.map((e) => (proposal.exampleIds.includes(e.id) ? { ...e, learnt: true } : e))
    const n = examples.filter((e) => e.learnt).length
    return this.keepStyle(id, {
      ...style, ...mergeGuide(guideOf(style), proposal.guide, style.locked), examples,
      decisions: [...style.decisions, ...decided].slice(-200), trainedAt: at, proposal: null
    }, `Trained on ${n} ${n === 1 ? 'reference' : 'references'}`)
  }

  /** Copy chosen videos and images into the style's own folder and add them as examples. */
  addStyleExamples(id: string, sources: string[]): Style {
    const style = this.get('styles', id)
    const folder = this.styleFolder(id)
    for (const source of sources) {
      if (![...VIDEO, ...IMAGE, '.gif'].includes(extname(source).toLowerCase())) throw new Error(`${basename(source)} is not a video or image.`)
      if (statSync(source).size > 4e9) throw new Error(`${basename(source)} is over 4 GB.`)
    }
    if (style.examples.length + sources.length > 60) throw new Error('A style holds up to 60 references. Remove some first.')
    mkdirSync(folder, { recursive: true })
    const added: StyleExample[] = sources.map((source) => {
      const exampleId = randomUUID()
      const target = join(folder, `${exampleId.slice(0, 8)}-${basename(source).replace(/[^\w.-]+/g, '-').slice(-80)}`)
      copyFileSync(source, target)
      return { id: exampleId, path: target, name: basename(source, extname(source)).slice(0, 300), facts: '', frames: [], motion: null, learnt: false }
    })
    return this.save('styles', id, { ...style, examples: [...style.examples, ...added] })
  }

  /** Remove an example, its copied file and what was measured in it. The guide keeps what it taught. */
  removeStyleExample(id: string, exampleId: string): Style {
    const style = this.get('styles', id)
    const gone = style.examples.find((e) => e.id === exampleId)
    if (gone?.path && isInside(dirs.styles, gone.path)) rmSync(gone.path, { force: true })
    if (gone) rmSync(join(this.styleFolder(id), 'study', gone.id), { recursive: true, force: true })
    return this.save('styles', id, { ...style, examples: style.examples.filter((e) => e.id !== exampleId) })
  }

  /** How much the project's style moves, as measured in its references. */
  motionOf(project: Project): MotionTarget | null {
    const style = project.styleId ? this.list('styles').find((s) => s.id === project.styleId) : undefined
    return style ? styleMotion(style) : null
  }

  /**
   * Write the project's style as studio/STYLE.md with its key frames in studio/style/. A reference that
   * has never been studied has no frames yet, so its file is copied instead. Media never enters
   * checkpoints. Returns the style's name, or null.
   */
  prepareStyle(project: Project): string | null {
    const file = join(project.dir, 'studio', 'STYLE.md')
    const style = project.styleId ? this.list('styles').find((s) => s.id === project.styleId) : undefined
    if (!style) { rmSync(file, { force: true }); return null }
    const folder = join(project.dir, 'studio', 'style')
    mkdirSync(folder, { recursive: true })
    const flat = (stored: string) => stored.replace(/^study\//, '').replaceAll('/', '-')
    const examples = style.examples.map((e) => ({ ...e, frames: e.frames.filter((f) => existsSync(join(this.styleFolder(style.id), f))) }))
      .filter((e) => e.frames.length || existsSync(e.path))
    const sources = taught({ ...style, examples }).filter((e) => !e.frames.length).map((e) => ({ from: e.path, name: basename(e.path) }))
    for (const frames of keyFrames(taught({ ...style, examples })).values()) for (const f of frames) sources.push({ from: join(this.styleFolder(style.id), f), name: flat(f) })
    for (const { from, name } of sources) {
      const target = join(folder, name)
      if (!existsSync(target) || statSync(target).size !== statSync(from).size) copyFileSync(from, target)
    }
    // Files removed from the style, or left by a style the project no longer uses, go too.
    const wanted = new Set(sources.map((s) => s.name))
    for (const name of readdirSync(folder)) if (!wanted.has(name)) rmSync(join(folder, name), { force: true })
    writeFileAtomic(file, styleFile({ ...style, ...workingGuide(style), examples }, (f) => `studio/style/${flat(f)}`))
    return style.name
  }

  // ------------------------------------------------------------ portfolio

  /** A portfolio piece from a finished project: its latest completed render and a poster frame. */
  async fromProject(projectId: string, renders: { projectId: string; status: string; output: string; finishedAt: string | null; cover?: string | null; settings?: { shape?: string } }[]): Promise<PortfolioPiece> {
    const project = this.projects.get(projectId)
    const render = renders.filter((r) => r.projectId === projectId && r.status === 'completed' && existsSync(r.output))
      // The video in its own shape comes before the other shapes exported with it.
      .sort((a, b) => Number(!!a.settings?.shape) - Number(!!b.settings?.shape) || (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''))[0]
    const client = project.clientId ? this.list('clients').find((c) => c.id === project.clientId) : undefined
    const piece = this.save('portfolio', null, {
      projectId, title: project.name, style: project.type, industry: '', duration: project.duration,
      aspect: aspect(project.width, project.height), preview: render?.output ?? '', description: project.description,
      targetClient: client?.company || '', kind: project.client || project.clientId ? 'client' : 'spec',
      permission: project.client || project.clientId ? 'not-asked' : 'not-needed', publication: 'draft'
    })
    const folder = join(dirs.portfolio, piece.id)
    mkdirSync(folder, { recursive: true })
    const thumb = join(folder, 'thumb.png')
    try {
      // The cover chosen for the render wins; otherwise a frame 40% of the way in.
      if (render?.cover && existsSync(render.cover)) { copyFileSync(render.cover, thumb); return this.save('portfolio', piece.id, { ...piece, thumbnail: thumb }) }
      const frame = await snapshot(project.dir, Math.max(0, project.duration * 0.4))
      copyFileSync(join(project.dir, frame), thumb)
      rmSync(dirname(join(project.dir, frame)), { recursive: true, force: true })
    } catch { /* a piece without a poster is still useful */ }
    return existsSync(thumb) ? this.save('portfolio', piece.id, { ...piece, thumbnail: thumb }) : piece
  }

  /** Copy a chosen thumbnail or preview file into the piece's own folder, so it survives the original moving. */
  attach(id: string, field: 'thumbnail' | 'preview', source: string): PortfolioPiece {
    const piece = this.get('portfolio', id)
    const ext = extname(source).toLowerCase()
    if (!(field === 'thumbnail' ? IMAGE : VIDEO).includes(ext)) throw new Error(field === 'thumbnail' ? 'Choose a PNG, JPEG or WebP image.' : 'Choose an MP4, MOV or WebM video.')
    if (field === 'preview' && statSync(source).size > 4e9) throw new Error('That video is over 4 GB.')
    const folder = join(dirs.portfolio, id)
    mkdirSync(folder, { recursive: true })
    const target = join(folder, `${field}${ext}`)
    copyFileSync(source, target)
    return this.save('portfolio', id, { ...piece, [field]: target })
  }

  // ------------------------------------------------------------ views

  finance(month: string, durations: { projectId: string; agentMs: number; renderMs: number }[]): FinanceSummary {
    return financeSummary({
      month, today: today(),
      projects: this.projects.list(), clients: this.list('clients'),
      invoices: this.list('invoices'), payments: this.list('payments'), expenses: this.list('expenses'), time: this.list('time'),
      durations, goal: goalFor(month, this.settings.get())
    })
  }

  analysis(): Analysis {
    return analyse({
      opportunities: this.list('opportunities'), portfolio: this.list('portfolio'),
      templates: this.library.listTemplates().map((t) => ({ name: t.name, tags: t.tags, description: t.description })),
      rates: this.settings.get().rates
    })
  }

  /** Delivered videos (set from the render queue), for the results reminder (W6). */
  deliveries: () => Delivery[] = () => []

  reminders(days = 7): Reminder[] {
    const now = today()
    if (!this.settings.get().businessTools) {
      return reminders({ today: now, horizon: addDays(now, days), projects: this.projects.list(), states: [], opportunities: [], prospects: [], clients: [] })
        .map((r) => ({ ...r, detail: 'Deadline' }))
    }
    const base = reminders({
      today: now, horizon: addDays(now, days), projects: this.projects.list(),
      states: invoiceStates(this.list('invoices'), this.list('payments'), now),
      opportunities: this.list('opportunities'), prospects: this.list('prospects'), clients: this.list('clients')
    })
    // A nudge, never red and never automatic: numbers a week after delivery make the next proposal.
    const waiting = resultsWaiting(this.deliveries(), this.list('results'), now).map((d): Reminder => ({
      kind: 'results', id: d.projectId, title: d.name, detail: `${d.client || 'No client'} · add views and results`, date: d.due, overdue: false
    }))
    return [...base, ...waiting].sort((a, b) => (a.date || '9').localeCompare(b.date || '9'))
  }

  // ------------------------------------------------------------ case studies (W6)

  /** What a case study page shows for a piece. Client work needs the client's permission first. */
  caseStudy(pieceId: string): CaseStudyInput {
    const p = this.get('portfolio', pieceId)
    if (!canPublish(p)) throw new Error('This is client work without the client’s permission yet. Record their permission on the piece before making a case study.')
    let project: Project | null = null
    if (p.projectId) try { project = this.projects.get(p.projectId) } catch { /* the project was removed */ }
    let cover: string | null = null
    const ext = extname(p.thumbnail).toLowerCase()
    if (p.thumbnail && existsSync(p.thumbnail) && ['.png', '.jpg', '.jpeg'].includes(ext) && statSync(p.thumbnail).size < 8_000_000) {
      cover = `data:image/${ext === '.png' ? 'png' : 'jpeg'};base64,${readFileSync(p.thumbnail).toString('base64')}`
    }
    return {
      title: p.title,
      client: p.kind === 'client' ? project?.client || '' : 'Spec piece',
      facts: [p.style, p.industry, p.duration ? `${Math.round(p.duration)}s` : '', p.aspect].filter(Boolean).join(' · '),
      brief: p.caseBrief, made: p.caseMade || p.description, quote: p.quote, quoteBy: p.quoteBy, link: p.link,
      result: bestResult(resultsFor(this.list('results'), p)), cover
    }
  }

  // ------------------------------------------------------------ outreach CSV

  /** Adds new prospects only. Existing ones are never overwritten: a match is reported and skipped. */
  importProspects(csv: string): { added: number; duplicates: number; skipped: number; unmapped: string[] } {
    const parsed = prospectsFromCsv(csv)
    const known = new Set(this.list('prospects').flatMap(prospectKeys))
    let added = 0
    let duplicates = 0
    for (const row of parsed.rows) {
      const keys = prospectKeys(row)
      if (keys.some((k) => known.has(k))) { duplicates++; continue }
      for (const k of keys) known.add(k)
      this.save('prospects', null, row)
      added++
    }
    return { added, duplicates, skipped: parsed.skipped, unmapped: parsed.unmapped }
  }

  exportProspects(): string { return prospectsToCsv(this.list('prospects')) }

  /** Suggested leads the user chose. Ones already in the list are skipped, never overwritten. */
  addLeads(leads: LeadSuggestion[]): { added: number; duplicates: number } {
    const known = new Set(this.list('prospects').flatMap(prospectKeys))
    let added = 0
    let duplicates = 0
    for (const lead of leads) {
      const row = { ...prospectFromLead(lead), email: '' }
      const keys = prospectKeys(row)
      if (keys.some((k) => known.has(k))) { duplicates++; continue }
      for (const k of keys) known.add(k)
      this.save('prospects', null, row)
      added++
    }
    return { added, duplicates }
  }

  /** A won lead becomes a client, once: winning it again keeps the same client. */
  winProspect(id: string): { prospect: RecordTypes['prospects']; clientId: string } {
    const p = this.get('prospects', id)
    const existing = p.clientId ? this.list('clients').find((c) => c.id === p.clientId) : undefined
    const clientId = existing?.id ?? this.save('clients', null, clientFromProspect(p)).id
    const prospect = this.save('prospects', id, { ...p, status: 'won', clientId, followUp: '' })
    return { prospect, clientId }
  }

  /** The balance still to invoice for a project, counting its proposal's deposit invoice. */
  balanceFor(projectId: string): { amount: number; currency: 'GBP'; projectName: string } | null {
    const project = this.projects.get(projectId)
    if (!project) return null
    const linked = this.list('proposals').filter((p) => p.projectId === projectId && p.invoiceId).map((p) => p.invoiceId)
    const amount = balanceToInvoice(project.price, projectId, this.list('invoices'), linked)
    return amount === null ? null : { amount, currency: 'GBP', projectName: project.name }
  }

  /**
   * Delivery: one draft invoice for what is left of the project's price, due in 14 days. Never sent;
   * running it again makes nothing new, because the draft itself now counts as raised.
   */
  draftBalanceInvoice(projectId: string, on = today()): RecordTypes['invoices'] | null {
    const balance = this.balanceFor(projectId)
    if (!balance) return null
    const project = this.projects.get(projectId)!
    const deposit = this.list('proposals').some((p) => p.projectId === projectId && p.invoiceId)
    const due = new Date(Date.parse(`${on}T00:00:00Z`) + 14 * 86_400_000).toISOString().slice(0, 10)
    return this.save('invoices', null, {
      clientId: project.clientId ?? '', projectId, number: nextInvoiceNumber(this.list('invoices'), Number(on.slice(0, 4))),
      amount: balance.amount, currency: 'GBP', rate: 1, issuedAt: on, dueAt: due, status: 'draft',
      note: `${deposit ? 'Balance on delivery' : 'On delivery'}: ${project.name}`
    })
  }

  /**
   * They said yes to one package: the proposal is marked accepted, the client is made (or reused, through
   * the lead when there is one), a draft deposit invoice is written for the user to check and send, and
   * the lead and job listing are marked won. Running it twice reuses what the first run made.
   */
  acceptProposal(id: string, chosen: number, on = today()): { proposal: RecordTypes['proposals']; clientId: string; invoiceId: string } {
    const p = this.get('proposals', id)
    const pkg = p.packages[chosen]
    if (!pkg) throw new Error('Pick the package they chose.')
    let clientId = p.clientId && this.list('clients').some((c) => c.id === p.clientId) ? p.clientId : ''
    if (!clientId && p.prospectId && this.list('prospects').some((x) => x.id === p.prospectId)) clientId = this.winProspect(p.prospectId).clientId
    if (!clientId) clientId = this.save('clients', null, { name: p.recipient || p.title, notes: `From the proposal “${p.title}”.` }).id
    if (p.prospectId) {
      const lead = this.list('prospects').find((x) => x.id === p.prospectId)
      if (lead && lead.status !== 'won') this.save('prospects', lead.id, { ...lead, status: 'won', clientId, followUp: '' })
    }
    if (p.opportunityId) {
      const listing = this.list('opportunities').find((x) => x.id === p.opportunityId)
      if (listing && listing.status !== 'won') this.save('opportunities', listing.id, { ...listing, status: 'won', followUp: '' })
    }
    let invoiceId = p.invoiceId && this.list('invoices').some((i) => i.id === p.invoiceId) ? p.invoiceId : ''
    const due = p.deposit > 0 ? split(pkg.price, p.deposit).deposit : pkg.price
    if (!invoiceId && due > 0) {
      const invoices = this.list('invoices')
      invoiceId = this.save('invoices', null, {
        clientId, number: nextInvoiceNumber(invoices, Number(on.slice(0, 4))), amount: due, currency: p.currency, rate: p.currency === 'GBP' ? 1 : this.settings.get().rates[p.currency] ?? 1,
        issuedAt: on, dueAt: on, status: 'draft',
        note: p.deposit > 0 && p.deposit < 100 ? `${p.deposit}% deposit for ${pkg.name}: ${p.title}` : `${pkg.name}: ${p.title}`
      }).id
    }
    const proposal = this.save('proposals', id, { ...p, status: 'accepted', chosen, decidedAt: on, clientId, invoiceId })
    return { proposal, clientId, invoiceId }
  }
}

export function aspect(w: number, h: number): string {
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
  const g = gcd(w, h) || 1
  const known: Record<string, string> = { '9:16': '9:16', '16:9': '16:9', '1:1': '1:1', '4:5': '4:5', '4:3': '4:3' }
  return known[`${w / g}:${h / g}`] ?? `${w}×${h}`
}
