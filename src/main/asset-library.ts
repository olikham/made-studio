import { randomUUID } from 'node:crypto'
import { constants, existsSync, mkdirSync, readFileSync, renameSync, watch, writeFileSync, type Dirent, type FSWatcher } from 'node:fs'
import { copyFile, link, readdir, stat } from 'node:fs/promises'
import { basename, dirname, join, relative, sep } from 'node:path'
import { z } from 'zod'
import { CATEGORIES, CATEGORY_IDS, categoryOf, detectCategory, fileKind, fits, recategorisedPath, safeName, type LibraryCategory, type LibraryItem } from '@shared/library'
import type { Database } from './db'
import { dirs, log } from './env'
import { expand, fingerprint } from './assets'
import { probe, thumbnail, waveform } from './media'
import { isInside, mediaUrl, within } from './paths'
import type { SettingsStore } from './settings'

type Row = {
  id: string; relPath: string; name: string; kind: LibraryItem['kind']; category: LibraryCategory; categorySet: number
  size: number; mtime: number; width: number | null; height: number | null; duration: number | null; fingerprint: string
  probed: number; favourite: number; tags: string; licence: string; sourcePath: string; createdAt: string
}

const LARGE = 200 * 1024 * 1024
const MAX_FILES = 5000
const tagSchema = z.array(z.string().trim().min(1).max(30).regex(/^[^,]+$/, 'Tags cannot contain commas')).max(16)
const ids = z.array(z.string().uuid()).min(1).max(500)
const toRel = (root: string, path: string) => relative(root, path).split(sep).join('/')
const tagText = (tags: string[]) => [...new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean))].join(',')

/**
 * The one asset library every project draws from. Its files are ordinary files in the library folder
 * (Settings › Asset library folder), filed in a folder per category so they are just as easy to find in
 * File Explorer. Anything put there by hand is picked up. A project gets its own copy when an asset is
 * used, so renders never depend on the library staying put.
 */
export class AssetLibrary {
  private watcher: FSWatcher | null = null
  private watching = ''
  private timer: NodeJS.Timeout | null = null
  private scanning: Promise<void> | null = null
  private again = false
  private enriching = false
  private peakQueue: Promise<unknown> = Promise.resolve()

  constructor(private db: Database, private settings: SettingsStore, private send: (event: unknown) => void = () => {}) {}

  root(): string { return this.settings.get().libraryDir }

  /** Create the category folders so they are there to drop files into from File Explorer. */
  ensureFolders(): string {
    const root = this.root()
    if (!root) throw new Error('Choose an asset library folder in Settings first.')
    for (const c of CATEGORIES) mkdirSync(join(root, c.folder), { recursive: true })
    return root
  }

  private thumbPath = (print: string) => join(dirs.cache, `thumb-${print.slice(0, 32)}.jpg`)

  private toItem(row: Row, root: string): LibraryItem {
    const path = join(root, ...row.relPath.split('/'))
    const missing = !existsSync(path)
    const thumb = this.thumbPath(row.fingerprint)
    const folder = row.relPath.includes('/') ? row.relPath.slice(0, row.relPath.lastIndexOf('/')) : ''
    return {
      id: row.id, name: row.name, kind: row.kind, category: row.category, relPath: row.relPath, folder, path,
      size: row.size, width: row.width, height: row.height, duration: row.duration, fingerprint: row.fingerprint,
      favourite: !!row.favourite, tags: row.tags ? row.tags.split(',') : [], licence: row.licence, sourcePath: row.sourcePath,
      createdAt: row.createdAt, missing, url: missing ? null : mediaUrl(path),
      thumbUrl: existsSync(thumb) ? mediaUrl(thumb) : !missing && row.kind === 'image' ? mediaUrl(path) : null
    }
  }

  list(): LibraryItem[] {
    const root = this.root()
    return this.db.all<Row>('SELECT * FROM library_items ORDER BY createdAt DESC, name').map((r) => this.toItem(r, root))
  }

  get(id: string): LibraryItem {
    const row = this.db.get<Row>('SELECT * FROM library_items WHERE id = ?', z.string().uuid().parse(id))
    if (!row) throw new Error('That asset is no longer in the library.')
    return this.toItem(row, this.root())
  }

  /** The file on disk, refusing anything outside the library folder. */
  path(id: string): string {
    const item = this.get(id)
    if (item.missing) throw new Error(`${item.name} is missing from the library folder.`)
    return within(this.root(), item.relPath)
  }

  /** Bring the table in line with the folder: new files are added, moved files keep their tags, deleted files go. */
  scan(): Promise<void> {
    if (this.scanning) { this.again = true; return this.scanning }
    this.scanning = this.reconcile().finally(() => {
      this.scanning = null
      if (this.again) { this.again = false; void this.scan() }
    })
    return this.scanning
  }

  private async reconcile(): Promise<void> {
    const root = this.root()
    if (!root || !existsSync(root)) return
    this.watch(root)
    const files: { path: string; relPath: string }[] = []
    const visit = async (dir: string, depth: number) => {
      for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [] as Dirent[])) {
        if (files.length >= MAX_FILES || entry.name.startsWith('.') || /^(desktop\.ini|thumbs\.db)$/i.test(entry.name)) continue
        const path = join(dir, entry.name)
        if (entry.isDirectory()) { if (depth < 8) await visit(path, depth + 1) }
        else if (entry.isFile()) files.push({ path, relPath: toRel(root, path) })
      }
    }
    await visit(root, 0)
    const rows = this.db.all<Row>('SELECT * FROM library_items')
    const known = new Map(rows.map((r) => [r.relPath, r]))
    const seen = new Set<string>()
    const gone = new Map<string, Row>()
    for (const r of rows) if (!existsSync(join(root, ...r.relPath.split('/')))) gone.set(r.fingerprint, r)
    let changed = 0
    for (const f of files) {
      seen.add(f.relPath)
      const row = known.get(f.relPath)
      const info = await stat(f.path).catch(() => null)
      if (!info) continue
      if (row && row.size === info.size) continue
      const print = await fingerprint(f.path, info.size).catch(() => null)
      if (!print) continue
      if (row) {
        // Replaced in place: keep its tags, look at it again.
        this.db.run('UPDATE library_items SET size = ?, mtime = ?, fingerprint = ?, probed = 0 WHERE id = ?', info.size, info.mtimeMs, print, row.id)
      } else if (gone.has(print)) {
        // Moved or renamed in File Explorer: the same file, so it keeps its tags and favourite.
        const moved = gone.get(print)!
        gone.delete(print)
        const category = moved.categorySet ? moved.category : detectCategory(f.relPath, moved.duration)
        this.db.run('UPDATE library_items SET relPath = ?, name = ?, category = ? WHERE id = ?', f.relPath, basename(f.path), fits(moved.kind, category) ? category : 'other', moved.id)
        seen.add(moved.relPath)
      } else {
        this.insert(f.relPath, info.size, info.mtimeMs, print, '')
      }
      changed++
    }
    for (const r of rows) {
      if (!seen.has(r.relPath) && !existsSync(join(root, ...r.relPath.split('/')))) { this.db.run('DELETE FROM library_items WHERE id = ?', r.id); changed++ }
    }
    if (changed) this.send({ type: 'library-changed' })
    void this.enrich()
  }

  private insert(relPath: string, size: number, mtime: number, print: string, sourcePath: string, category?: LibraryCategory): string {
    const name = relPath.split('/').pop()!
    // A folder scan may have registered the file a moment earlier; then it is the same asset.
    this.db.run(
      'INSERT INTO library_items(id,relPath,name,kind,category,categorySet,size,mtime,fingerprint,sourcePath,createdAt) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(relPath) DO NOTHING',
      randomUUID(), relPath, name, fileKind(name), category ?? detectCategory(relPath), category ? 1 : 0, size, mtime, print, sourcePath, new Date().toISOString())
    if (category) this.db.run('UPDATE library_items SET category = ?, categorySet = 1 WHERE relPath = ?', category, relPath)
    if (sourcePath) this.db.run('UPDATE library_items SET sourcePath = ? WHERE relPath = ?', sourcePath, relPath)
    return this.db.get<{ id: string }>('SELECT id FROM library_items WHERE relPath = ?', relPath)!.id
  }

  /** Thumbnails, sizes and lengths, worked out in the background so a big folder shows at once. */
  private async enrich(): Promise<void> {
    if (this.enriching) return
    this.enriching = true
    try {
      let done = 0
      for (;;) {
        const row = this.db.get<Row>('SELECT * FROM library_items WHERE probed = 0 LIMIT 1')
        if (!row) break
        const path = join(this.root(), ...row.relPath.split('/'))
        const media = ['video', 'audio', 'image'].includes(row.kind)
        const meta = media && existsSync(path) ? await probe(path).catch(() => null) : null
        if ((row.kind === 'video' || row.kind === 'image') && !existsSync(this.thumbPath(row.fingerprint)) && existsSync(path)) {
          await thumbnail(path, this.thumbPath(row.fingerprint), row.kind === 'video' ? Math.min(1, (meta?.duration ?? 0) / 3) : 0).catch(() => false)
        }
        const duration = row.kind === 'image' ? null : meta?.duration ?? null
        const category = row.categorySet ? row.category : detectCategory(row.relPath, duration)
        this.db.run('UPDATE library_items SET width = ?, height = ?, duration = ?, category = ?, probed = 1 WHERE id = ?',
          meta?.width ?? null, meta?.height ?? null, duration, category, row.id)
        if (++done % 12 === 0) this.send({ type: 'library-changed' })
      }
      if (done % 12) this.send({ type: 'library-changed' })
    } catch (error) {
      log('error', 'library enrich', error)
    } finally {
      this.enriching = false
    }
  }

  /** Copy files into the library, filed under their category. Files already in the library are skipped. */
  async import(paths: string[], category?: LibraryCategory): Promise<{ added: number; skipped: string[]; ids: string[] }> {
    const root = this.ensureFolders()
    const forced = category === undefined ? undefined : z.enum(CATEGORY_IDS).parse(category)
    const skipped: string[] = []
    const added: string[] = []
    for (const source of await expand(z.array(z.string()).max(500).parse(paths))) {
      const name = basename(source)
      if (/^(desktop\.ini|thumbs\.db)$/i.test(name) || name.startsWith('.')) continue
      if (isInside(root, source)) { skipped.push(`${name}: already in the library folder`); continue }
      const info = await stat(source)
      const print = await fingerprint(source, info.size)
      if (this.db.get('SELECT 1 FROM library_items WHERE fingerprint = ?', print)) { skipped.push(`${name}: already in the library`); continue }
      const kind = fileKind(name)
      const target = forced && fits(kind, forced) ? forced : detectCategory(name)
      const folder = categoryOf(target).folder
      const clean = safeName(name)
      const dot = clean.lastIndexOf('.')
      const [stem, ext] = dot > 0 ? [clean.slice(0, dot), clean.slice(dot)] : [clean, '']
      let relPath = `${folder}/${clean}`
      for (let n = 2; existsSync(join(root, ...relPath.split('/'))); n++) relPath = `${folder}/${stem}-${n}${ext}`
      const dest = within(root, relPath)
      let linked = false
      if (this.settings.get().linkLargeMedia && info.size > LARGE) linked = await link(source, dest).then(() => true, () => false)
      if (!linked) await copyFile(source, dest, constants.COPYFILE_EXCL)
      added.push(this.insert(relPath, info.size, info.mtimeMs, print, source, forced && fits(kind, forced) ? forced : undefined))
    }
    if (added.length) { this.send({ type: 'library-changed' }); void this.enrich() }
    return { added: added.length, skipped, ids: added }
  }

  /**
   * Change an asset's category, name details, tags or favourite. A file filed in a category folder moves
   * to the new category's folder; files the user arranged elsewhere stay where they are.
   */
  update(id: string, patch: { category?: LibraryCategory; favourite?: boolean; tags?: string[]; licence?: string }): LibraryItem {
    const item = this.get(id)
    if (patch.category !== undefined && patch.category !== item.category) {
      const to = z.enum(CATEGORY_IDS).parse(patch.category)
      if (!fits(item.kind, to)) throw new Error(`${item.name} cannot go in ${categoryOf(to).label}.`)
      let relPath = item.relPath
      const next = recategorisedPath(item.relPath, item.category, to)
      if (next && !item.missing) {
        const root = this.root()
        const dot = next.lastIndexOf('.') > next.lastIndexOf('/') ? next.lastIndexOf('.') : next.length
        let target = next
        for (let n = 2; existsSync(join(root, ...target.split('/'))); n++) target = `${next.slice(0, dot)}-${n}${next.slice(dot)}`
        const dest = within(root, target)
        mkdirSync(dirname(dest), { recursive: true })
        renameSync(within(root, item.relPath), dest)
        relPath = target
      }
      this.db.run('UPDATE library_items SET category = ?, categorySet = 1, relPath = ?, name = ? WHERE id = ?', to, relPath, relPath.split('/').pop()!, item.id)
    }
    if (patch.favourite !== undefined) this.db.run('UPDATE library_items SET favourite = ? WHERE id = ?', patch.favourite ? 1 : 0, item.id)
    if (patch.tags !== undefined) this.db.run('UPDATE library_items SET tags = ? WHERE id = ?', tagText(tagSchema.parse(patch.tags)), item.id)
    if (patch.licence !== undefined) this.db.run('UPDATE library_items SET licence = ? WHERE id = ?', z.string().max(2000).parse(patch.licence), item.id)
    return this.get(item.id)
  }

  /** Add or remove one tag on several assets at once. */
  tag(assetIds: string[], tag: string, on: boolean): void {
    const clean = tagSchema.parse([tag])[0].toLowerCase()
    for (const aid of ids.parse(assetIds)) {
      const row = this.db.get<{ tags: string }>('SELECT tags FROM library_items WHERE id = ?', aid)
      if (!row) continue
      const tags = row.tags ? row.tags.split(',') : []
      this.db.run('UPDATE library_items SET tags = ? WHERE id = ?', tagText(on ? [...tags, clean] : tags.filter((t) => t !== clean)), aid)
    }
  }

  forget(id: string): void { this.db.run('DELETE FROM library_items WHERE id = ?', id) }

  /** Library files for a project to copy in. */
  paths(assetIds: string[]): string[] { return ids.parse(assetIds).map((aid) => this.path(aid)) }

  /** Loudest sample per bucket, cached beside the thumbnails, one file at a time. */
  peaks(id: string): Promise<number[]> {
    const item = this.get(id)
    const cache = join(dirs.cache, `peaks-${item.fingerprint.slice(0, 32)}.json`)
    if (existsSync(cache)) { try { return Promise.resolve(JSON.parse(readFileSync(cache, 'utf8')) as number[]) } catch { /* remake it */ } }
    const job = this.peakQueue.then(async () => {
      const peaks = await waveform(this.path(id), 96)
      writeFileSync(cache, JSON.stringify(peaks))
      return peaks
    })
    this.peakQueue = job.catch(() => null)
    return job
  }

  /**
   * Once, the first time the library opens: copy every project's assets in so nothing is lost when
   * assets stop being kept per project. Projects keep their own copies. Collections become tags.
   */
  async migrateProjects(): Promise<{ added: number }> {
    if (this.db.get("SELECT 1 FROM settings WHERE key = 'libraryMigrated'")) return { added: 0 }
    const rows = this.db.all<{ id: string; relPath: string; dir: string; tags: string; favourite: number; licence: string }>(
      'SELECT a.id, a.relPath, p.dir, a.tags, a.favourite, a.licence FROM assets a JOIN projects p ON p.id = a.projectId')
    const collections = new Map<string, string[]>()
    for (const r of this.db.all<{ assetId: string; name: string }>('SELECT i.assetId, c.name FROM collection_items i JOIN collections c ON c.id = i.collectionId')) {
      collections.set(r.assetId, [...(collections.get(r.assetId) ?? []), r.name.slice(0, 30).replaceAll(',', ' ')])
    }
    let added = 0
    for (const r of rows) {
      const path = join(r.dir, ...r.relPath.split('/'))
      if (!existsSync(path)) continue
      try {
        const result = await this.import([path])
        const target = result.ids[0] ?? (() => {
          // Already in the library (the same file in two projects): merge its tags in.
          const print = this.db.get<{ fingerprint: string }>('SELECT fingerprint FROM assets WHERE id = ?', r.id)?.fingerprint
          return print ? this.db.get<{ id: string }>('SELECT id FROM library_items WHERE fingerprint = ?', print)?.id : undefined
        })()
        if (!target) continue
        added += result.added
        const current = this.db.get<{ tags: string }>('SELECT tags FROM library_items WHERE id = ?', target)!.tags
        const tags = [...(current ? current.split(',') : []), ...(r.tags ? r.tags.split(',') : []), ...(collections.get(r.id) ?? [])]
        this.db.run('UPDATE library_items SET tags = ?, favourite = MAX(favourite, ?), licence = CASE WHEN licence = \'\' THEN ? ELSE licence END WHERE id = ?',
          tagText(tags).split(',').slice(0, 16).join(','), r.favourite, r.licence, target)
      } catch (error) {
        log('error', `library migrate ${path}`, error)
      }
    }
    this.db.run("INSERT INTO settings(key, value) VALUES('libraryMigrated', ?) ON CONFLICT(key) DO NOTHING", JSON.stringify(new Date().toISOString()))
    return { added }
  }

  /** Watch the folder so files added in File Explorer appear without a refresh. */
  private watch(root: string): void {
    if (this.watching === root) return
    this.watcher?.close()
    this.watcher = null
    this.watching = root
    try {
      this.watcher = watch(root, { recursive: true }, () => {
        if (this.timer) clearTimeout(this.timer)
        this.timer = setTimeout(() => void this.scan(), 900)
      })
      this.watcher.on('error', () => { this.watcher?.close(); this.watcher = null; this.watching = '' })
    } catch {
      this.watching = ''
    }
  }

  close(): void { this.watcher?.close(); this.watcher = null; this.watching = ''; if (this.timer) clearTimeout(this.timer) }
}
