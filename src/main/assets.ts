import { createHash, randomUUID } from 'node:crypto'
import { constants, existsSync, mkdirSync, readdirSync, readFileSync, type Dirent } from 'node:fs'
import { copyFile, link, open, readdir, stat } from 'node:fs/promises'
import { basename, extname, join, relative, sep } from 'node:path'
import { z } from 'zod'
import { MAX_FOLDER_FILES } from '@shared/attachments'
import type { Asset, Collection, ImportResult } from '@shared/types'
import type { Database } from './db'
import { dirs } from './env'
import { kindOf, probe, thumbnail } from './media'
import { mediaUrl, within } from './paths'
import type { Projects } from './projects'
import type { SettingsStore } from './settings'

const FOLDERS = { video: 'video', image: 'images', audio: 'audio', font: 'fonts', document: 'documents', other: 'other' } as const
const LARGE = 200 * 1024 * 1024

/** Size plus the first and last megabyte: fast on huge footage, reliable for spotting duplicates. */
export async function fingerprint(path: string, size: number): Promise<string> {
  const hash = createHash('sha256').update(String(size))
  const file = await open(path, 'r')
  try {
    const chunk = Buffer.alloc(Math.min(size, 1024 * 1024))
    await file.read(chunk, 0, chunk.length, 0)
    hash.update(chunk)
    if (size > chunk.length) {
      await file.read(chunk, 0, chunk.length, size - chunk.length)
      hash.update(chunk)
    }
  } finally {
    await file.close()
  }
  return hash.digest('hex')
}

const TOO_MANY = `That folder holds more than ${MAX_FOLDER_FILES} files. Import a smaller selection.`

export async function expand(paths: string[], depth = 0): Promise<string[]> {
  const files: string[] = []
  for (const path of paths) {
    const info = await stat(path).catch(() => null)
    if (!info) continue
    if (info.isFile()) files.push(path)
    else if (info.isDirectory() && depth < 4) {
      const entries = await readdir(path)
      files.push(...(await expand(entries.filter((e) => !e.startsWith('.')).map((e) => join(path, e)), depth + 1)))
    }
    if (files.length > MAX_FOLDER_FILES) throw new Error(TOO_MANY)
  }
  return files
}

type Row = Omit<Asset, 'favourite' | 'missing' | 'thumbUrl' | 'url' | 'tags' | 'collections' | 'usedIn'> & { favourite: number; dir: string; tags: string }

const tagList = (text: string) => text.split(',').map((t) => t.trim()).filter(Boolean)
const tagSchema = z.array(z.string().trim().min(1).max(30).regex(/^[^,]+$/, 'Tags cannot contain commas')).max(16)
const ids = z.array(z.string().uuid()).max(500)
const SKIP_DIRS = new Set(['node_modules', '.git', '.studio', '.hyperframes', 'renders', '.claude', '.agents', 'vendor', 'studio'])

/** Every text file a composition could reference media from, joined with file markers. */
export function compositionText(dir: string): string {
  const files: string[] = []
  const visit = (rel: string, depth: number) => {
    let entries: Dirent[] = []
    try { entries = readdirSync(join(dir, rel), { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const path = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) { if (depth < 4 && !SKIP_DIRS.has(e.name)) visit(path, depth + 1) }
      else if (/\.(html|css|js|json)$/i.test(e.name) && path !== 'hyperframes.json') files.push(path)
    }
  }
  visit('', 0)
  return files.map((f) => { try { return `\n@@${f}\n${readFileSync(join(dir, f), 'utf8')}` } catch { return '' } }).join('')
}

/** Pure: which files in a compositionText() dump mention this asset. */
export function usage(text: string, relPath: string): string[] {
  const used: string[] = []
  for (const chunk of text.split('\n@@').slice(1)) {
    const newline = chunk.indexOf('\n')
    const body = chunk.slice(newline + 1)
    if (body.includes(relPath) || body.includes(encodeURI(relPath))) used.push(chunk.slice(0, newline))
  }
  return used
}

export class Assets {
  constructor(private db: Database, private projects: Projects, private settings: SettingsStore) {}

  private thumbPath = (print: string) => join(dirs.cache, `thumb-${print.slice(0, 32)}.jpg`)

  list(projectId: string | null, withUsage = false): Asset[] {
    const rows = this.db.all<Row>(
      `SELECT a.*, p.dir FROM assets a JOIN projects p ON p.id = a.projectId
       WHERE (? IS NULL OR a.projectId = ?) ORDER BY a.createdAt DESC`, projectId, projectId)
    const memberships = new Map<string, string[]>()
    for (const r of this.db.all<{ assetId: string; collectionId: string }>('SELECT assetId, collectionId FROM collection_items')) {
      memberships.set(r.assetId, [...(memberships.get(r.assetId) ?? []), r.collectionId])
    }
    const texts = new Map<string, string>()
    return rows.map(({ dir, favourite, tags, ...row }) => {
      const path = join(dir, row.relPath)
      const missing = !existsSync(path)
      const thumb = this.thumbPath(row.fingerprint)
      if (withUsage && !texts.has(dir)) texts.set(dir, compositionText(dir))
      return {
        ...row, favourite: !!favourite, missing, url: missing ? null : mediaUrl(path), thumbUrl: existsSync(thumb) ? mediaUrl(thumb) : null,
        tags: tagList(tags ?? ''), collections: memberships.get(row.id) ?? [], usedIn: withUsage ? usage(texts.get(dir)!, row.relPath) : null
      }
    })
  }

  setTags(assetIds: string[], tags: string[]): void {
    const clean = [...new Set(tagSchema.parse(tags).map((t) => t.toLowerCase()))].join(',')
    for (const id of ids.parse(assetIds)) this.db.run('UPDATE assets SET tags = ? WHERE id = ?', clean, id)
  }

  /** Copy assets into another project. Tags come along; files already there are skipped. */
  async copyTo(assetIds: string[], projectId: string): Promise<{ added: number; skipped: string[] }> {
    const sources = ids.parse(assetIds).map((id) => ({ id, ...this.locate(id) }))
    const result = await this.import(projectId, sources.map((s) => s.path))
    for (const s of sources) {
      const row = this.db.get<{ tags: string; fingerprint: string }>('SELECT tags, fingerprint FROM assets WHERE id = ?', s.id)
      if (row?.tags) this.db.run("UPDATE assets SET tags = ? WHERE projectId = ? AND fingerprint = ? AND tags = ''", row.tags, projectId, row.fingerprint)
    }
    return result
  }

  /** Register media in the project's asset folders that Made Studio does not know yet (added by an agent, template or by hand). */
  async rescan(projectId: string): Promise<{ added: number }> {
    const project = this.projects.require(projectId)
    const known = new Set(this.db.all<{ relPath: string }>('SELECT relPath FROM assets WHERE projectId = ?', projectId).map((r) => r.relPath))
    let added = 0
    for (const folder of new Set(Object.values(FOLDERS))) {
      const root = join(project.dir, 'assets', folder)
      if (!existsSync(root)) continue
      for (const file of await expand([root])) {
        const relPath = relative(project.dir, file).split(sep).join('/')
        const kind = kindOf(file)
        if (known.has(relPath) || kind === 'other') continue
        const info = await stat(file)
        const print = await fingerprint(file, info.size)
        const meta = ['video', 'audio', 'image'].includes(kind) ? await probe(file).catch(() => null) : null
        if (kind === 'video' || kind === 'image') await thumbnail(file, this.thumbPath(print), kind === 'video' ? Math.min(1, (meta?.duration ?? 0) / 3) : 0)
        this.db.run(
          'INSERT INTO assets(id,projectId,name,kind,relPath,sourcePath,size,width,height,duration,fingerprint,createdAt) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
          randomUUID(), projectId, basename(file), kind, relPath, file, info.size, meta?.width ?? null, meta?.height ?? null,
          kind === 'image' ? null : meta?.duration ?? null, print, new Date().toISOString())
        added++
      }
    }
    if (added) this.projects.writeManifest(this.projects.get(projectId))
    return { added }
  }

  collections(): Collection[] {
    return this.db.all<Collection>('SELECT c.id, c.name, COUNT(i.assetId) AS count FROM collections c LEFT JOIN collection_items i ON i.collectionId = c.id GROUP BY c.id ORDER BY c.name')
  }
  createCollection(name: string): Collection {
    const id = randomUUID()
    this.db.run('INSERT INTO collections(id, name, createdAt) VALUES(?,?,?)', id, z.string().trim().min(1, 'Name the collection').max(60).parse(name), new Date().toISOString())
    return this.collections().find((c) => c.id === id)!
  }
  addToCollection(id: string, assetIds: string[]): void {
    for (const a of ids.parse(assetIds)) this.db.run('INSERT OR IGNORE INTO collection_items(collectionId, assetId) VALUES(?,?)', id, a)
  }
  removeFromCollection(id: string, assetIds: string[]): void {
    for (const a of ids.parse(assetIds)) this.db.run('DELETE FROM collection_items WHERE collectionId = ? AND assetId = ?', id, a)
  }
  removeCollection(id: string): void { this.db.run('DELETE FROM collections WHERE id = ?', id) }

  async import(projectId: string, paths: string[]): Promise<ImportResult> {
    const project = this.projects.require(projectId)
    const skipped: string[] = []
    let added = 0
    // Which chosen path each file came from, so a folder can be attached to an instruction as one thing.
    const sources: ImportResult['sources'] = []
    const queue: { source: string; into: ImportResult['sources'][number]; from: string }[] = []
    for (const path of paths) {
      const folder = (await stat(path).catch(() => null))?.isDirectory() ? basename(path) || path : null
      const into: ImportResult['sources'][number] = { folder, files: [] }
      sources.push(into)
      for (const source of await expand([path])) {
        queue.push({ source, into, from: folder === null ? basename(source) : relative(path, source).split(sep).join('/') })
      }
      if (queue.length > MAX_FOLDER_FILES) throw new Error(TOO_MANY)
    }
    // Identical files share one copy, but each is still named, or the editor would think one was missing.
    const note = (item: (typeof queue)[number], relPath: string) => { item.into.files.push({ relPath, from: item.from }) }
    for (const item of queue) {
      const { source } = item
      const name = basename(source)
      const kind = kindOf(source)
      if (kind === 'other') { skipped.push(`${name}: unsupported file type`); continue }
      const info = await stat(source)
      const print = await fingerprint(source, info.size)
      const known = this.db.all<{ relPath: string }>('SELECT relPath FROM assets WHERE projectId = ? AND fingerprint = ?', projectId, print)
      if (known.length) {
        const here = known.find((k) => existsSync(join(project.dir, k.relPath)))
        if (here) note(item, here.relPath)
        skipped.push(`${name}: already in this project`)
        continue
      }
      const folder = `assets/${FOLDERS[kind]}`
      mkdirSync(join(project.dir, folder), { recursive: true })
      // File names end up inside HTML attributes, so keep them simple.
      const ext = extname(name).toLowerCase()
      const stem = name.slice(0, -ext.length).replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'asset'
      let relPath = `${folder}/${stem}${ext}`
      for (let n = 2; existsSync(join(project.dir, relPath)); n++) relPath = `${folder}/${stem}-${n}${ext}`
      const target = within(project.dir, relPath)
      let linked = false
      if (this.settings.get().linkLargeMedia && info.size > LARGE) {
        linked = await link(source, target).then(() => true, () => false)
      }
      if (!linked) await copyFile(source, target, constants.COPYFILE_EXCL)
      const meta = ['video', 'audio', 'image'].includes(kind) ? await probe(target).catch(() => null) : null
      if (kind === 'video' || kind === 'image') await thumbnail(target, this.thumbPath(print), kind === 'video' ? Math.min(1, (meta?.duration ?? 0) / 3) : 0)
      this.db.run(
        'INSERT INTO assets(id,projectId,name,kind,relPath,sourcePath,size,width,height,duration,fingerprint,createdAt) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
        randomUUID(), projectId, name, kind, relPath, source, info.size, meta?.width ?? null, meta?.height ?? null,
        kind === 'image' ? null : meta?.duration ?? null, print, new Date().toISOString())
      note(item, relPath)
      added++
    }
    this.projects.touch(projectId)
    this.projects.writeManifest(this.projects.get(projectId))
    return { added, skipped, sources }
  }

  update(id: string, patch: { favourite?: boolean; licence?: string }): void {
    if (patch.favourite !== undefined) this.db.run('UPDATE assets SET favourite = ? WHERE id = ?', patch.favourite ? 1 : 0, id)
    if (patch.licence !== undefined) this.db.run('UPDATE assets SET licence = ? WHERE id = ?', patch.licence.slice(0, 2000), id)
  }

  locate(id: string): { projectId: string; path: string } {
    const row = this.db.get<{ projectId: string; relPath: string; dir: string }>(
      'SELECT a.projectId, a.relPath, p.dir FROM assets a JOIN projects p ON p.id = a.projectId WHERE a.id = ?', id)
    if (!row) throw new Error('That asset no longer exists.')
    return { projectId: row.projectId, path: within(row.dir, row.relPath) }
  }

  forget(id: string): void {
    this.db.run('DELETE FROM assets WHERE id = ?', id)
  }
}
