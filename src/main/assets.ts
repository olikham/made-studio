import { createHash, randomUUID } from 'node:crypto'
import { constants, existsSync, mkdirSync } from 'node:fs'
import { copyFile, link, open, readdir, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import type { Asset } from '@shared/types'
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

async function expand(paths: string[], depth = 0): Promise<string[]> {
  const files: string[] = []
  for (const path of paths) {
    const info = await stat(path).catch(() => null)
    if (!info) continue
    if (info.isFile()) files.push(path)
    else if (info.isDirectory() && depth < 4) {
      const entries = await readdir(path)
      files.push(...(await expand(entries.filter((e) => !e.startsWith('.')).map((e) => join(path, e)), depth + 1)))
    }
    if (files.length > 500) throw new Error('That folder holds more than 500 files. Import a smaller selection.')
  }
  return files
}

type Row = Omit<Asset, 'favourite' | 'missing' | 'thumbUrl' | 'url'> & { favourite: number; dir: string }

export class Assets {
  constructor(private db: Database, private projects: Projects, private settings: SettingsStore) {}

  private thumbPath = (print: string) => join(dirs.cache, `thumb-${print.slice(0, 32)}.jpg`)

  list(projectId: string | null): Asset[] {
    const rows = this.db.all<Row>(
      `SELECT a.*, p.dir FROM assets a JOIN projects p ON p.id = a.projectId
       WHERE (? IS NULL OR a.projectId = ?) ORDER BY a.createdAt DESC`, projectId, projectId)
    return rows.map(({ dir, favourite, ...row }) => {
      const path = join(dir, row.relPath)
      const missing = !existsSync(path)
      const thumb = this.thumbPath(row.fingerprint)
      return { ...row, favourite: !!favourite, missing, url: missing ? null : mediaUrl(path), thumbUrl: existsSync(thumb) ? mediaUrl(thumb) : null }
    })
  }

  async import(projectId: string, paths: string[]): Promise<{ added: number; skipped: string[] }> {
    const project = this.projects.require(projectId)
    const skipped: string[] = []
    let added = 0
    for (const source of await expand(paths)) {
      const name = basename(source)
      const kind = kindOf(source)
      if (kind === 'other') { skipped.push(`${name}: unsupported file type`); continue }
      const info = await stat(source)
      const print = await fingerprint(source, info.size)
      if (this.db.get('SELECT 1 FROM assets WHERE projectId = ? AND fingerprint = ?', projectId, print)) {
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
      added++
    }
    this.projects.touch(projectId)
    this.projects.writeManifest(this.projects.get(projectId))
    return { added, skipped }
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
