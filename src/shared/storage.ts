/**
 * Storage rules (W4), pure so they can be tested: which renders a tidy may move to the Recycle Bin,
 * what an archive leaves out, and how sizes read.
 */
import type { ProjectStatus, RenderJob } from './types'

export const TIDY_DAYS = [14, 30, 60, 90] as const

/** Statuses a project can be archived from. */
export const ARCHIVABLE: ProjectStatus[] = ['delivered', 'archived']

/** Top-level folders an archive leaves out: installed packages and caches that are rebuilt on demand. */
export const ARCHIVE_SKIP = ['node_modules', '.hyperframes', '.git']
export const archiveSkips = (rel: string): boolean => ARCHIVE_SKIP.includes(rel.split('/')[0])

/** The folder inside an archive that holds Made Studio's own records and history. */
export const ARCHIVE_META = '_made-studio/'

/**
 * Renders a tidy may remove: draft or review quality, finished (or failed or cancelled), never delivered,
 * older than `days`, and never the newest finished render of its project in each shape. Delivery-quality renders and
 * anything still queued or rendering are always kept.
 */
export function removableRenders(jobs: RenderJob[], now: Date, days: number): RenderJob[] {
  const when = (j: RenderJob) => j.finishedAt ?? j.createdAt
  // Shapes are exported together, so the newest of each is kept.
  const newest = new Map<string, string>(), of = (j: RenderJob) => `${j.projectId} ${j.settings.shape ?? ''}`
  for (const j of jobs) {
    if (j.status !== 'completed') continue
    const best = newest.get(of(j))
    if (!best || when(j) > when(jobs.find((x) => x.id === best)!)) newest.set(of(j), j.id)
  }
  const cutoff = now.getTime() - days * 86_400_000
  return jobs.filter((j) =>
    (j.status === 'completed' || j.status === 'failed' || j.status === 'cancelled' || j.status === 'interrupted') &&
    j.settings.quality !== 'delivery' && !j.delivered && newest.get(of(j)) !== j.id &&
    new Date(when(j)).getTime() < cutoff)
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = n / 1024, u = 0
  while (v >= 1024 && u < units.length - 1) { v /= 1024; u++ }
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ${units[u]}`
}

export interface ProjectUsage { id: string; name: string; status: ProjectStatus; footage: number; renders: number; logs: number; history: number; other: number; total: number }
export interface StorageUsage { projects: ProjectUsage[]; caches: { label: string; path: string; size: number }[]; total: number; measuredAt: string }
export interface TidyItem { key: string; kind: 'render' | 'cache' | 'review'; label: string; detail: string; path: string; size: number }
export interface TidyPlan { days: number; items: TidyItem[]; total: number }
export interface ArchiveInfo { path: string; projectId: string; name: string; client: string; archivedAt: string; size: number; restored: boolean }
