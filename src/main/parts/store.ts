/** Everything the Parts library keeps on disk, under library/parts. Records are JSON beside their media. */
import { randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { MAX_EXAMPLES, MAX_NOTES, partSchema, queueSchema, START_CATEGORIES, UNCATEGORISED, uploadSchema, type Part, type PartExample, type PartsQueue, type PartVersion, type PartView, type Upload, type UploadView, type VersionView } from '@shared/parts'
import { dirs, log } from '../env'
import { mediaUrl, renameWithRetry, within, writeFileAtomic } from '../paths'

const uuid = z.string().uuid()
const named = (max: number) => z.string().trim().min(1, 'Give it a name').max(max)
const librarySchema = z.object({ categories: z.array(z.string()).default(START_CATEGORIES), queue: queueSchema.default(queueSchema.parse({})) })

/** Animations that come with the app, put there by scripts/include-animations.mjs. */
const includedAnimations = () => process.env.MADE_STUDIO_ANIMATIONS || join(import.meta.dirname, '..', '..', 'resources', 'animations')

/** A record, or null when it is missing or damaged. */
function read<T>(path: string, schema: z.ZodType<T>): T | null {
  if (!existsSync(path)) return null
  try { return schema.parse(JSON.parse(readFileSync(path, 'utf8'))) } catch (error) { log('error', `Could not read ${path}`, error); return null }
}
/** An address the window can play. It changes when the file does, so a new rebuild is never shown as the old one. */
const address = (path: string) => { try { return `${mediaUrl(path)}&v=${Math.round(statSync(path).mtimeMs)}` } catch { return null } }
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

export class PartsStore {
  constructor(private trash: (path: string) => Promise<void>, private changed: () => void) {}

  // ---- Folders ------------------------------------------------------------------------------
  folder(partId: string) { return within(join(dirs.parts, 'items'), uuid.parse(partId)) }
  exampleFolder(partId: string, exampleId: string) { return join(this.folder(partId), 'examples', uuid.parse(exampleId)) }
  versionFolder(partId: string, versionId: string) { return join(this.folder(partId), 'versions', uuid.parse(versionId)) }
  uploadFolder(id: string) { return within(join(dirs.parts, 'uploads'), uuid.parse(id)) }

  private save(path: string, value: unknown) {
    mkdirSync(dirname(path), { recursive: true })
    writeFileAtomic(path, JSON.stringify(value, null, 2))
    this.changed()
  }
  private async bin(path: string) { if (existsSync(path)) await this.trash(path) }
  /** For files nobody is waiting on: the record has already changed. */
  private discard(path: string) { void this.bin(path).catch((error) => log('error', 'parts recycle', error)) }
  private folders(kind: 'items' | 'uploads') {
    const root = join(dirs.parts, kind)
    return existsSync(root) ? readdirSync(root).filter((id) => uuid.safeParse(id).success) : []
  }

  /**
   * Copies the included animations into the library, each of them once: one that was deleted stays deleted, and one
   * that was changed keeps its changes. One that is damaged is left out, and tried again next time.
   */
  seedIncluded(from = includedAnimations()): string[] {
    if (!existsSync(from)) return []
    const marker = join(dirs.parts, 'included.json'), seen = new Set(read(marker, z.array(z.string())) ?? []), added: string[] = []
    for (const entry of readdirSync(from, { withFileTypes: true })) {
      const source = join(from, entry.name), part = entry.isDirectory() ? read(join(source, 'part.json'), partSchema) : null
      if (!part || !uuid.safeParse(part.id).success || !part.approved || seen.has(part.id)) continue
      const samples = part.approved.samples.map((_, i) => join(source, 'samples', String(i + 1)))
      if (!samples.length || !samples.every((s) => existsSync(join(s, 'index.html')))) { log('error', `The included animation in ${source} has no sample`); continue }
      const folder = this.folder(part.id)
      if (!existsSync(folder)) {
        try {
          cpSync(join(source, 'samples'), join(this.versionFolder(part.id, part.approved.id), 'samples'), { recursive: true })
          if (part.category !== UNCATEGORISED && !this.categories().some((c) => same(c, part.category))) this.saveLibrary({ categories: [...this.categories(), part.category] })
          // No examples come with it, so there is nothing of the references it was learnt from.
          this.write({ ...part, examples: [], notes: [], draft: null, stale: false, error: '', learnAt: '', editorId: '' })
        } catch (error) { rmSync(folder, { recursive: true, force: true }); log('error', `adding the included animation ${part.name}`, error); continue }
      }
      seen.add(part.id); added.push(part.id)
    }
    if (added.length) this.save(marker, [...seen])
    return added
  }

  // ---- Categories and queue -----------------------------------------------------------------
  private library() { return read(join(dirs.parts, 'library.json'), librarySchema) ?? librarySchema.parse({}) }
  private saveLibrary(patch: Partial<z.infer<typeof librarySchema>>) { this.save(join(dirs.parts, 'library.json'), { ...this.library(), ...patch }) }

  categories(): string[] { return this.library().categories }

  /** From nothing adds, to nothing deletes. Parts in a deleted category stay, uncategorised. */
  setCategories(next: { from: string | null; to: string | null }): string[] {
    const list = this.categories(), to = next.to === null ? null : named(60).parse(next.to)
    if (next.from !== null && !list.includes(next.from)) throw new Error('That category no longer exists.')
    if (to !== null && [...list, UNCATEGORISED].some((c) => c !== next.from && same(c, to))) throw new Error(`You already have a category called “${to}”.`)
    const changed = next.from === null ? (to ? [...list, to] : list) : to ? list.map((c) => c === next.from ? to : c) : list.filter((c) => c !== next.from)
    if (next.from !== null) for (const p of this.list()) if (p.category === next.from) this.patch(p.id, { category: to ?? UNCATEGORISED })
    this.saveLibrary({ categories: changed })
    return changed
  }

  queue(): PartsQueue { return this.library().queue }
  setQueue(queue: PartsQueue): void { this.saveLibrary({ queue }) }
  /** Work asked for before an editor could be chosen was asked of Claude, so it goes on there. */
  adopt(claudeId: string): void {
    for (const p of this.list()) if (p.learnAt && !p.editorId) this.patch(p.id, { editorId: claudeId })
    for (const u of this.uploads()) if (u.status === 'reading' && !u.editorId) this.writeUpload({ ...u, editorId: claudeId })
    const queue = this.queue()
    if (queue.stuck.some((s) => !s.editorId)) this.setQueue({ ...queue, stuck: queue.stuck.map((s) => s.editorId ? s : { ...s, editorId: claudeId }) })
  }

  // ---- Parts --------------------------------------------------------------------------------
  private find(id: string): Part | null { return read(join(this.folder(id), 'part.json'), partSchema) }
  private write(part: Part): Part { this.save(join(this.folder(part.id), 'part.json'), part); return part }

  list(): Part[] {
    return this.folders('items').flatMap((id) => this.find(id) ?? []).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }
  get(id: string): Part {
    const part = this.find(id)
    if (!part) throw new Error('That animation no longer exists.')
    return part
  }

  private checkName(name: string, category: string, except = '') {
    if (category !== UNCATEGORISED && !this.categories().includes(category)) throw new Error('That category no longer exists.')
    if (this.list().some((p) => p.id !== except && p.category === category && same(p.name, name))) throw new Error(`You already have an animation called “${name}” in ${category}.`)
  }
  create(name: string, category: string): Part {
    const clean = named(80).parse(name)
    this.checkName(clean, category)
    return this.write(partSchema.parse({ id: randomUUID(), name: clean, category, createdAt: new Date().toISOString() }))
  }
  update(id: string, patch: { name?: string; category?: string }): Part {
    const part = this.get(id), next = { name: patch.name === undefined ? part.name : named(80).parse(patch.name), category: patch.category ?? part.category }
    this.checkName(next.name, next.category, id)
    return this.write({ ...part, ...next })
  }
  async remove(id: string): Promise<void> { await this.bin(this.folder(id)); this.changed() }

  /** Null when the part was deleted meanwhile: late results must not bring it back. */
  patch(id: string, change: Partial<Part>): Part | null {
    const part = this.find(id)
    return part && this.write({ ...part, ...change, id })
  }

  /** The part with addresses for its videos. */
  view(part: Part): PartView {
    const version = (v: PartVersion | null): VersionView | null => v && { ...v, samples: v.samples.map((s, i) => ({ ...s, video: address(join(this.versionFolder(part.id, v.id), 'samples', String(i + 1), 'sample.mp4')) })) }
    return {
      ...part, approved: version(part.approved), draft: version(part.draft),
      examples: part.examples.map((e) => { const at = this.exampleFolder(part.id, e.id); return { ...e, clip: address(join(at, 'clip.mp4')) ?? '', poster: address(join(at, 'poster.jpg')), rebuild: address(join(at, 'rebuild.mp4')) } })
    }
  }
  uploadView({ path: _path, ...upload }: Upload): UploadView { return { ...upload, source: upload.duration ? address(join(this.uploadFolder(upload.id), 'source.mp4')) : null } }

  // ---- Examples -----------------------------------------------------------------------------
  addExample(partId: string, example: PartExample): Part {
    const part = this.get(partId)
    if (part.examples.length >= MAX_EXAMPLES) throw new Error(`An animation can have up to ${MAX_EXAMPLES} examples.`)
    mkdirSync(this.exampleFolder(partId, example.id), { recursive: true })
    return this.write({ ...part, examples: [...part.examples, example], stale: true, error: '' })
  }
  patchExample(partId: string, exampleId: string, change: Partial<PartExample>): Part | null {
    const part = this.find(partId)
    if (!part?.examples.some((e) => e.id === exampleId)) return null
    return this.write({ ...part, examples: part.examples.map((e) => e.id === exampleId ? { ...e, ...change, id: e.id } : e) })
  }
  moveExample(exampleId: string, from: string, to: string): void {
    if (from === to) return
    const source = this.get(from), target = this.get(to), example = source.examples.find((e) => e.id === exampleId)
    if (!example) throw new Error('That example no longer exists.')
    if (target.examples.length >= MAX_EXAMPLES) throw new Error(`An animation can have up to ${MAX_EXAMPLES} examples.`)
    const folder = this.exampleFolder(to, exampleId)
    mkdirSync(dirname(folder), { recursive: true })
    // Files first: if they cannot move, neither record changes.
    renameWithRetry(this.exampleFolder(from, exampleId), folder)
    this.write({ ...target, examples: [...target.examples, example], stale: true, error: '' })
    this.write({ ...source, examples: source.examples.filter((e) => e.id !== exampleId), stale: true, error: '' })
  }
  async removeExample(partId: string, exampleId: string): Promise<Part> {
    this.get(partId)
    await this.bin(this.exampleFolder(partId, exampleId))
    const part = this.get(partId)
    return this.write({ ...part, examples: part.examples.filter((e) => e.id !== exampleId), stale: true, error: '' })
  }

  // ---- Notes and versions -------------------------------------------------------------------
  /** Sends the samples back with a note, kept as a rule for every later version. That also asks for new ones. */
  addNote(id: string, text: string): Part {
    const part = this.get(id), note = z.string().trim().min(1, 'Write what should change.').max(1000).parse(text)
    if (part.notes.length >= MAX_NOTES) throw new Error(`An animation can have up to ${MAX_NOTES} notes.`)
    const next = this.write({ ...part, notes: [...part.notes, { at: new Date().toISOString(), text: note }], draft: null, stale: true, error: '', learnAt: new Date().toISOString() })
    if (part.draft) this.discard(this.versionFolder(id, part.draft.id))
    return next
  }
  setDraft(id: string, version: PartVersion): Part | null {
    const part = this.find(id)
    if (!part) return null
    const next = this.write({ ...part, draft: version, error: '' })
    if (part.draft && part.draft.id !== version.id) this.discard(this.versionFolder(id, part.draft.id))
    return next
  }
  approve(id: string): Part {
    const part = this.get(id)
    if (!part.draft) throw new Error('There are no samples to approve yet.')
    const next = this.write({ ...part, approved: part.draft, draft: null })
    if (part.approved) this.discard(this.versionFolder(id, part.approved.id))
    return next
  }

  // ---- Uploads ------------------------------------------------------------------------------
  uploads(): Upload[] {
    return this.folders('uploads').flatMap((id) => read(join(this.uploadFolder(id), 'upload.json'), uploadSchema) ?? []).sort((a, b) => b.at.localeCompare(a.at))
  }
  upload(id: string): Upload {
    const upload = read(join(this.uploadFolder(id), 'upload.json'), uploadSchema)
    if (!upload) throw new Error('That reference no longer exists.')
    return upload
  }
  writeUpload(upload: Upload): void { this.save(join(this.uploadFolder(upload.id), 'upload.json'), upload) }
  async removeUpload(id: string): Promise<void> { await this.bin(this.uploadFolder(id)); this.changed() }
}
