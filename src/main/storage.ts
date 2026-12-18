/**
 * Storage (W4): how much space each project and cache uses, a tidy that moves old undelivered renders,
 * caches and orphaned review folders to the Recycle Bin (never deleting outright), and archiving a
 * delivered project into one zip that can be restored later with its history and records.
 */
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { lstat, readdir, stat } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import {
  ARCHIVABLE, ARCHIVE_META, archiveSkips, formatBytes, removableRenders,
  type ArchiveInfo, type ProjectUsage, type StorageUsage, type TidyItem, type TidyPlan
} from '@shared/storage'
import type { Project } from '@shared/types'
import type { Checkpoints } from './checkpoints'
import type { Database } from './db'
import { dirs } from './env'
import type { Locks } from './locks'
import { exportFolder, isInside, slugify } from './paths'
import type { Projects } from './projects'
import type { RenderQueue } from './render'
import type { SettingsStore } from './settings'
import { folderEntries, readEntry, readZip, unzipTo, verifyZip, zipEntries } from './zip'

type Row = Record<string, unknown>
type Trash = (path: string) => Promise<void>

/** Bytes under a folder (or one file). Links are not followed; unreadable parts count as nothing. */
export async function du(path: string): Promise<number> {
  try {
    const info = await lstat(path)
    if (info.isSymbolicLink()) return 0
    if (!info.isDirectory()) return info.size
    let total = 0
    for (const entry of await readdir(path, { withFileTypes: true })) total += await du(join(path, entry.name))
    return total
  } catch { return 0 }
}

interface ArchiveMeta {
  schema: 1
  archivedAt: string
  originalDir: string
  project: Row
  /** Rows of every table that belongs to the project, parents first. */
  tables: { table: string; rows: Row[] }[]
}

export class Storage {
  constructor(
    private db: Database, private projects: Projects, private renders: RenderQueue, private checkpoints: Checkpoints,
    private settings: SettingsStore, private locks: Locks, private trash: Trash, private stopPreview: (dir: string) => void = () => {}
  ) {}

  // ------------------------------------------------------------------ usage

  async usage(): Promise<StorageUsage> {
    const projects: ProjectUsage[] = []
    for (const p of this.projects.list()) {
      const [all, footage, renders, logs, history] = await Promise.all([
        du(p.dir), du(join(p.dir, 'assets')), du(join(p.dir, 'renders')), du(join(p.dir, '.studio')), du(this.checkpoints.gitDir(p.id))
      ])
      projects.push({ id: p.id, name: p.name, status: p.status, footage, renders, logs, history, other: Math.max(0, all - footage - renders - logs), total: all + history })
    }
    projects.sort((a, b) => b.total - a.total)
    const caches = await Promise.all(this.cacheFolders().map(async (c) => ({ ...c, size: await du(c.path) })))
    return { projects, caches, total: projects.reduce((n, p) => n + p.total, 0) + caches.reduce((n, c) => n + c.size, 0), measuredAt: new Date().toISOString() }
  }

  /** Caches that are rebuilt on demand, so a tidy may empty them. */
  private cacheFolders() {
    return [
      { label: 'Preview frames', path: dirs.frames },
      { label: 'Cover candidates', path: join(dirs.cache, 'covers') },
      { label: 'Temporary files', path: dirs.temp }
    ]
  }

  // ------------------------------------------------------------------ tidy

  /** What a tidy would move to the Recycle Bin. Nothing is touched. */
  async tidyPlan(days: number, now = new Date()): Promise<TidyPlan> {
    const items: TidyItem[] = []
    const byId = new Map(this.projects.list().map((p) => [p.id, p]))
    for (const job of removableRenders(this.renders.all(), now, days)) {
      const project = byId.get(job.projectId)
      // Only files in the project's own renders folder; never footage or anything else.
      if (!project || !existsSync(job.output) || !isInside(join(project.dir, 'renders'), job.output)) continue
      const age = Math.floor((now.getTime() - new Date(job.finishedAt ?? job.createdAt).getTime()) / 86_400_000)
      items.push({ key: `render:${job.id}`, kind: 'render', label: `${project.name} · ${job.settings.quality === 'draft' ? 'draft' : 'review'} render`, detail: `${age} days old, never delivered`, path: job.output, size: await du(job.output) })
    }
    for (const c of this.cacheFolders()) {
      const size = await du(c.path)
      if (size > 0) items.push({ key: `cache:${c.label}`, kind: 'cache', label: c.label, detail: 'Rebuilt when needed', path: c.path, size })
    }
    for (const folder of this.orphanedReviews()) {
      items.push({ key: `review:${folder}`, kind: 'review', label: `Review page · ${folder.split(sep).slice(-2).join(' / ')}`, detail: 'Its project is no longer in Made Studio', path: folder, size: await du(folder) })
    }
    return { days, items, total: items.reduce((n, i) => n + i.size, 0) }
  }

  /** review-vN folders under the export folder whose project is gone. */
  private orphanedReviews(): string[] {
    const root = this.settings.get().exportsDir
    if (!existsSync(root)) return []
    const live = new Set(this.projects.list().flatMap((p) => [true, false].map((business) => resolve(exportFolder(root, p, business)).toLowerCase())))
    const out: string[] = []
    const dirsIn = (path: string) => { try { return readdirSync(path, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => join(path, d.name)) } catch { return [] } }
    for (const client of dirsIn(root)) {
      for (const project of dirsIn(client)) {
        if (live.has(resolve(project).toLowerCase())) continue
        for (const folder of dirsIn(project)) if (/[\\/]review-v\d+$/.test(folder)) out.push(folder)
      }
    }
    return out
  }

  /**
   * Moves the chosen items to the Recycle Bin. The plan is worked out again here, so only items it still
   * lists can go, whatever the window asked for.
   */
  async tidy(days: number, keys: string[]): Promise<{ count: number; bytes: number; failed: string[] }> {
    const plan = await this.tidyPlan(days)
    const wanted = new Set(keys)
    let count = 0, bytes = 0
    const failed: string[] = []
    for (const item of plan.items.filter((i) => wanted.has(i.key))) {
      try {
        await this.trash(item.path)
        if (item.kind === 'render') {
          const id = item.key.slice('render:'.length)
          for (const side of [`${item.path}.log`]) if (existsSync(side)) await this.trash(side).catch(() => {})
          this.renders.forget(id)
        }
        if (item.kind === 'cache') mkdirSync(item.path, { recursive: true })
        count++; bytes += item.size
      } catch { failed.push(item.label) }
    }
    return { count, bytes, failed }
  }

  // ------------------------------------------------------------------ archive

  private archiveDir(): string { return this.settings.get().archiveDir }

  /** Rows of every table that belongs to the project (through a foreign key), parents before children. */
  private projectRows(projectId: string): { table: string; rows: Row[] }[] {
    const tables = this.db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").map((t) => t.name)
    const keys = (t: string) => this.db.all<{ table: string; from: string; to: string | null }>(`PRAGMA foreign_key_list("${t}")`)
    const out: { table: string; rows: Row[] }[] = []
    const ids = new Map<string, Row[]>([['projects', [{ id: projectId }]]])
    for (let depth = 0; depth < 2; depth++) {
      for (const t of tables) {
        if (out.some((o) => o.table === t) || t === 'projects') continue
        for (const fk of keys(t)) {
          const parents = ids.get(fk.table)
          if (!parents?.length) continue
          const to = fk.to ?? 'id'
          const values = parents.map((r) => r[to]).filter((v) => v !== undefined) as string[]
          const rows = values.length ? this.db.all<Row>(`SELECT * FROM "${t}" WHERE "${fk.from}" IN (${values.map(() => '?').join(',')})`, ...values) : []
          out.push({ table: t, rows })
          ids.set(t, rows)
          break
        }
      }
    }
    return out
  }

  /**
   * A delivered project becomes one zip in the archive folder: its files (installed packages and caches
   * left out), its checkpoint history and its records. The zip is read back and checked before the project
   * folder goes to the Recycle Bin and the project leaves the list.
   */
  async archive(projectId: string): Promise<ArchiveInfo> {
    const project = this.projects.require(projectId)
    if (!ARCHIVABLE.includes(project.status)) throw new Error('Only a delivered project can be archived. Mark it as delivered first.')
    if (this.renders.all().some((j) => j.projectId === projectId && (j.status === 'queued' || j.status === 'rendering'))) throw new Error('This project has renders waiting. Let them finish or cancel them first.')
    const release = this.locks.acquire(projectId, 'checkpoint')
    try {
      await this.checkpoints.save(projectId, project.dir, 'Archived').catch(() => null)
      const row = this.db.get<Row>('SELECT * FROM projects WHERE id = ?', projectId)!
      const meta: ArchiveMeta = { schema: 1, archivedAt: new Date().toISOString(), originalDir: project.dir, project: row, tables: this.projectRows(projectId) }
      const folder = this.archiveDir()
      mkdirSync(folder, { recursive: true })
      const owner = this.settings.get().businessTools ? `${slugify(project.client || 'no-client')}-` : ''
      const base = `${owner}${slugify(project.name)}-${meta.archivedAt.slice(0, 10)}`
      let target = join(folder, `${base}.zip`)
      for (let n = 2; existsSync(target); n++) target = join(folder, `${base}-${n}.zip`)
      mkdirSync(dirs.temp, { recursive: true })
      const metaFile = join(dirs.temp, `archive-${projectId}.json`)
      writeFileSync(metaFile, JSON.stringify(meta))
      try {
        const git = this.checkpoints.gitDir(projectId)
        const entries = [
          ...await folderEntries(project.dir, '', archiveSkips),
          ...(existsSync(git) ? await folderEntries(git, `${ARCHIVE_META}history.git/`) : []),
          { file: metaFile, name: `${ARCHIVE_META}archive.json` }
        ]
        await zipEntries(entries, target, 'This project is over 4 GB, too large to archive as one zip. Move finished renders or unused footage out first.')
        if (await verifyZip(target) !== entries.length) throw new Error('The archive did not read back complete, so the project was left as it is.')
      } catch (error) {
        rmSync(target, { force: true })
        throw error
      } finally { rmSync(metaFile, { force: true }) }
      this.stopPreview(project.dir)
      await this.trash(project.dir)
      const git = this.checkpoints.gitDir(projectId)
      if (existsSync(git)) await this.trash(git).catch(() => rmSync(git, { recursive: true, force: true }))
      this.projects.forget(projectId)
      return { path: target, projectId, name: project.name, client: project.client, archivedAt: meta.archivedAt, size: (await stat(target)).size, restored: false }
    } finally { release() }
  }

  private async readMeta(path: string): Promise<ArchiveMeta> {
    const item = (await readZip(path)).find((i) => i.name === `${ARCHIVE_META}archive.json`)
    if (!item) throw new Error('That zip is not a Made Studio project archive.')
    const meta = JSON.parse((await readEntry(path, item)).toString('utf8')) as ArchiveMeta
    if (meta.schema !== 1 || typeof meta.project?.id !== 'string') throw new Error('That archive was made by a newer Made Studio.')
    return meta
  }

  /** Project archives in the archive folder, newest first. */
  async archives(): Promise<ArchiveInfo[]> {
    const folder = this.archiveDir()
    if (!existsSync(folder)) return []
    const out: ArchiveInfo[] = []
    for (const name of readdirSync(folder).filter((n) => n.toLowerCase().endsWith('.zip'))) {
      const path = join(folder, name)
      try {
        const meta = await this.readMeta(path)
        const data = JSON.parse(String(meta.project.data)) as { name?: string; client?: string }
        const id = String(meta.project.id)
        out.push({ path, projectId: id, name: data.name ?? name, client: data.client ?? '', archivedAt: meta.archivedAt, size: (await stat(path)).size, restored: !!this.db.get('SELECT 1 FROM projects WHERE id = ?', id) })
      } catch { /* not one of ours */ }
    }
    return out.sort((a, b) => b.archivedAt.localeCompare(a.archivedAt))
  }

  /** Unpacks an archive into the projects folder and puts the project, its history and records back. */
  async restore(path: string): Promise<Project> {
    if (!isInside(this.archiveDir(), path)) throw new Error('Restore works on archives in the archive folder.')
    const meta = await this.readMeta(path)
    const id = String(meta.project.id)
    if (this.db.get('SELECT 1 FROM projects WHERE id = ?', id)) throw new Error('That project is already in Made Studio.')
    const data = JSON.parse(String(meta.project.data)) as { name?: string }
    const dir = this.projects.freeDir(this.settings.get().projectsRoot, data.name ?? 'Restored project')
    const git = this.checkpoints.gitDir(id)
    try {
      await unzipTo(path, dir, (name) => (name.startsWith(ARCHIVE_META) ? null : join(dir, ...name.split('/'))))
      if (!existsSync(git)) {
        const prefix = `${ARCHIVE_META}history.git/`
        await unzipTo(path, git, (name) => (name.startsWith(prefix) ? join(git, ...name.slice(prefix.length).split('/')) : null))
      }
    } catch (error) {
      rmSync(dir, { recursive: true, force: true })
      throw error
    }
    // Paths recorded under the old folder (render outputs, for example) now point at the new one.
    const swap = (v: unknown) => {
      if (typeof v !== 'string' || meta.originalDir === dir) return v
      // Only the folder itself, not another whose name starts the same: "launch" is also the start of "launch-2".
      const move = (text: string, old: string, fresh: string) => text.replace(new RegExp(`${old.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[\\\\/"])`, 'g'), () => fresh)
      return move(move(v, JSON.stringify(meta.originalDir).slice(1, -1), JSON.stringify(dir).slice(1, -1)), meta.originalDir, dir)
    }
    const columns = (t: string) => new Set(this.db.all<{ name: string }>(`PRAGMA table_info("${t}")`).map((c) => c.name))
    const insert = (t: string, row: Row) => {
      const have = columns(t)
      const keys = Object.keys(row).filter((k) => have.has(k))
      this.db.run(`INSERT OR IGNORE INTO "${t}"(${keys.map((k) => `"${k}"`).join(',')}) VALUES(${keys.map(() => '?').join(',')})`, ...keys.map((k) => (k === 'dir' && t === 'projects' ? row[k] : swap(row[k])) as never))
    }
    this.db.run('BEGIN')
    try {
      insert('projects', { ...meta.project, dir, updatedAt: new Date().toISOString() })
      for (const { table, rows } of meta.tables) {
        for (const row of rows) {
          // A row that points at something since deleted (a collection, an editor) is left out.
          try { insert(table, row) } catch { /* skipped */ }
        }
      }
      this.db.run('COMMIT')
    } catch (error) {
      this.db.run('ROLLBACK')
      rmSync(dir, { recursive: true, force: true })
      throw error
    }
    const project = this.projects.get(id)
    this.projects.writeManifest(project)
    return project
  }
}

export { formatBytes }
