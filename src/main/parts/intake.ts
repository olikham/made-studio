/**
 * Takes in the user's references: a working copy of each, then a suggestion of where the separate
 * animations are, from the editor the user chose for splitting. Nothing becomes an example until the user keeps it.
 */
import type { ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { clampPiece, MAX_PIECE, MAX_PIECES, MAX_REFERENCE, MIN_PIECE, pieceSchema, uploadSchema, type Part, type Piece, type Upload } from '@shared/parts'
import { readPieces, splitPrompt } from '@shared/parts-prompts'
import type { Ask } from '../agents/editor-run'
import { log } from '../env'
import { renameWithRetry } from '../paths'
import { killTree } from '../proc'
import type { PartsStore } from './store'

export interface SourceInfo { duration: number; width: number; height: number; fps: number }
type Spawned = (child: ChildProcess) => void
/** The video work, kept apart so the rules here can be tested without a video. */
export interface SourceTools {
  check(path: string): Promise<SourceInfo>
  prepare(from: string, to: string, onSpawn: Spawned): Promise<SourceInfo>
  study(folder: string, onSpawn: Spawned): Promise<{ sheets: string[]; cuts: number[] }>
  cut(source: string, folder: string, piece: { start: number; end: number; fps: number }): Promise<void>
}
const LENGTH = `A piece must be between ${MIN_PIECE} and ${MAX_PIECE} seconds.`
class Stopped extends Error {}

export class Intake {
  private line: Promise<void> = Promise.resolve()
  private now: { id: string; child: ChildProcess | null; done: Promise<void> } | null = null
  private stopped = new Set<string>()
  private accepting = new Set<string>()
  constructor(private store: PartsStore, private ask: (editorId: string) => Promise<Ask>, private tools: SourceTools, private again = 3000) {}

  /** Returns at once; reading goes on behind, one reference at a time. With a part, what is found is meant for it. */
  async add(paths: string[], partId: string | null = null, editorId = ''): Promise<Upload[]> {
    if (partId) this.store.get(partId)
    const added = paths.map((path) => uploadSchema.parse({ id: randomUUID(), name: basename(path, extname(path)).slice(0, 300), path, at: new Date().toISOString(), status: 'reading', partId, editorId }))
    for (const u of added) { this.store.writeUpload(u); this.queue(u.id) }
    return added
  }
  retry(id: string, editorId?: string): void {
    const upload = this.store.upload(id)
    this.store.writeUpload({ ...upload, status: 'reading', error: '', editorId: editorId ?? upload.editorId })
    this.queue(id)
  }
  /** The editors with a reference still to split. */
  using(): string[] { return this.store.uploads().flatMap((u) => u.status === 'reading' ? [u.editorId] : []) }
  recover(): void {
    for (const u of this.store.uploads().reverse()) {
      if (u.status === 'reading') this.queue(u.id)
      else if (u.pieces.some((p) => p.state === 'accepted')) void this.finish(u.id)
    }
  }
  /** Resolves when nothing is being read. */
  idle(): Promise<void> { return this.line }

  async remove(id: string): Promise<void> {
    this.stopped.add(id)
    if (this.now?.id === id) { if (this.now.child) killTree(this.now.child); await this.now.done }
    await this.store.removeUpload(id)
  }
  stopAll(): void {
    for (const u of this.store.uploads()) this.stopped.add(u.id)
    if (this.now?.child) killTree(this.now.child)
  }

  /**
   * Recycles a reference with nothing left to decide. The window may still have its video open, and Windows
   * then refuses, so it is tried a few times. What was kept is safe either way.
   */
  private async finish(id: string, tries = 5): Promise<void> {
    const u = this.store.uploads().find((x) => x.id === id)
    if (!u || u.pieces.some((p) => p.state === 'open')) return
    try { await this.store.removeUpload(id) } catch (error) {
      if (tries <= 1) return log('error', 'parts recycle', error)
      setTimeout(() => void this.finish(id, tries - 1), this.again).unref?.()
    }
  }

  private queue(id: string) { this.stopped.delete(id); this.line = this.line.then(() => this.read(id)).catch((error) => log('error', 'parts reading', error)) }
  private still(id: string): Upload {
    if (this.stopped.has(id)) throw new Stopped()
    return this.store.upload(id)
  }

  private read(id: string): Promise<void> {
    if (this.stopped.has(id) || !this.store.uploads().some((u) => u.id === id)) return Promise.resolve()
    const now = this.now = { id, child: null as ChildProcess | null, done: Promise.resolve() }
    return now.done = this.study(id, now).finally(() => { this.now = null })
  }
  private async study(id: string, now: { child: ChildProcess | null }): Promise<void> {
    const onSpawn: Spawned = (child) => { now.child = child; if (this.stopped.has(id)) killTree(child) }
    try {
      let upload = this.still(id)
      const folder = this.store.uploadFolder(id), source = join(folder, 'source.mp4')
      if (!existsSync(source) || !upload.duration) {
        if (!existsSync(upload.path)) throw new Error('The file is no longer where it was. Add it again.')
        const found = await this.tools.check(upload.path)
        if (found.duration > MAX_REFERENCE) throw new Error('References can be up to 10 minutes. Trim this one to the part you want first.')
        const info = await this.tools.prepare(upload.path, source, onSpawn)
        upload = { ...this.still(id), ...info }
        this.store.writeUpload(upload)
      }
      const { sheets, cuts } = await this.tools.study(folder, onSpawn)
      this.still(id)
      const ask = await this.ask(upload.editorId), parts = this.store.list(), categories = this.store.categories()
      const answer = await ask(splitPrompt({ name: upload.name, duration: upload.duration, sheets, details: 'study/details.md', parts, categories }), { cwd: folder, mode: 'look', pictures: sheets, notes: ['study/details.md'], onSpawn, onTool: () => {} })
      const pieces = readPieces(answer, { duration: upload.duration, fps: upload.fps, partIds: parts.map((p) => p.id), categories, cuts })
      const now = this.still(id), partId = this.target(now)
      this.store.writeUpload({ ...now, status: 'review', error: '', pieces: partId ? pieces.map((p) => ({ ...p, partId, newPart: null })) : pieces })
    } catch (error) {
      if (error instanceof Stopped || this.stopped.has(id)) return
      log('error', 'parts reading', error)
      if (this.store.uploads().some((u) => u.id === id)) this.store.writeUpload({ ...this.store.upload(id), status: 'failed', error: (error as Error).message.slice(0, 1000) })
    }
  }

  /** The part it was added for, unless that has been deleted. */
  private target(u: Upload): string | null { return this.store.list().some((p) => p.id === u.partId) ? u.partId : null }

  // ---- Deciding -----------------------------------------------------------------------------
  private change(id: string, pieceId: string, to: (p: Piece, u: Upload) => Piece[]): Upload {
    const u = this.store.upload(id), piece = u.pieces.find((p) => p.id === pieceId)
    if (!piece) throw new Error('That piece no longer exists.')
    if (piece.state === 'accepted') throw new Error('That piece has been kept already.')
    const next = { ...u, pieces: to(piece, u).sort((a, b) => a.start - b.start || a.end - b.end) }
    this.store.writeUpload(next)
    return next
  }
  private fitted(p: Piece, u: Upload): Piece {
    const kept = clampPiece(p, u.duration, u.fps)
    if (!kept) throw new Error(LENGTH)
    return kept
  }

  edit(id: string, pieceId: string, patch: Partial<Piece>): Upload {
    return this.change(id, pieceId, (piece, u) => {
      const { id: _id, state, ...rest } = patch
      const next = pieceSchema.parse({ ...piece, ...rest, state: state === 'rejected' ? 'rejected' : state ? 'open' : piece.state })
      if (patch.partId) { this.store.get(patch.partId); next.newPart = null } else if (patch.newPart) next.partId = null
      return u.pieces.map((p) => p.id === pieceId ? this.fitted(next, u) : p)
    })
  }
  /** Joins a piece with the one after it. */
  join(id: string, pieceId: string): Upload {
    return this.change(id, pieceId, (piece, u) => {
      const next = u.pieces.filter((p) => p.state !== 'accepted')[u.pieces.filter((p) => p.state !== 'accepted').indexOf(piece) + 1]
      if (!next) throw new Error('There is no piece after this one.')
      const joined = this.fitted({ ...piece, end: Math.max(piece.end, next.end), what: `${piece.what}, then ${next.what}`.slice(0, 300) }, u)
      return u.pieces.filter((p) => p.id !== next.id).map((p) => p.id === pieceId ? joined : p)
    })
  }
  addPiece(id: string, start: number, end: number): Upload {
    const u = this.store.upload(id)
    if (u.pieces.length >= MAX_PIECES) throw new Error(`A reference can have up to ${MAX_PIECES} pieces. Join some first.`)
    const partId = this.target(u), piece = this.fitted(pieceSchema.parse({ id: randomUUID(), start, end, what: 'Added by you', partId, newPart: partId ? null : { name: 'New part', category: this.store.categories()[0] ?? 'Uncategorised' } }), u)
    const next = { ...u, status: 'review' as const, error: '', pieces: [...u.pieces, piece].sort((a, b) => a.start - b.start || a.end - b.end) }
    this.store.writeUpload(next)
    return next
  }

  /** Turns the chosen pieces into examples. Every clip is cut before anything is added, so a failure adds nothing. */
  async accept(id: string, pieceIds: string[]): Promise<Part[]> {
    if (this.accepting.has(id)) throw new Error('These pieces are already being kept.')
    this.accepting.add(id)
    const folder = this.store.uploadFolder(id), cuts = join(folder, 'cuts'), touched = new Map<string, Part>()
    try {
      const u = this.store.upload(id), chosen = u.pieces.filter((p) => pieceIds.includes(p.id) && p.state !== 'accepted')
      for (const p of chosen) if (p.partId && !this.store.list().some((x) => x.id === p.partId)) throw new Error(`The animation chosen for “${p.what}” no longer exists. Choose another.`)
      const ready: { piece: Piece; exampleId: string; from: string }[] = []
      for (const piece of chosen) {
        const exampleId = randomUUID(), from = join(cuts, exampleId)
        await this.tools.cut(join(folder, 'source.mp4'), from, { start: piece.start, end: piece.end, fps: u.fps })
        ready.push({ piece, exampleId, from })
      }
      for (const { piece, exampleId, from } of ready) {
        const partId = piece.partId ?? this.partNamed(piece.newPart ?? { name: piece.what, category: 'Uncategorised' })
        const to = this.store.exampleFolder(partId, exampleId)
        mkdirSync(dirname(to), { recursive: true })
        renameWithRetry(from, to)
        touched.set(partId, this.store.addExample(partId, {
          id: exampleId, from: u.name, what: piece.what, duration: piece.end - piece.start, width: u.width, height: u.height, fps: u.fps,
          status: 'waiting', reason: '', score: null, moves: [], fontNote: '', acceptedAt: new Date().toISOString()
        }))
        const now = this.store.upload(id)
        this.store.writeUpload({ ...now, pieces: now.pieces.map((p) => p.id === piece.id ? { ...p, partId, newPart: null, state: 'accepted' } : p) })
      }
      await this.finish(id)
      return [...touched.values()]
    } finally {
      this.accepting.delete(id)
      rmSync(cuts, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    }
  }
  private partNamed(wanted: { name: string; category: string }): string {
    const category = this.store.categories().includes(wanted.category) ? wanted.category : 'Uncategorised'
    const same = this.store.list().find((p) => p.category === category && p.name.toLowerCase() === wanted.name.trim().toLowerCase())
    return (same ?? this.store.create(wanted.name, category)).id
  }
}
