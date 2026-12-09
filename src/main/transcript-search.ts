/**
 * Spoken-moment search across every project (V7). Each clip's words are read and normalised once and kept
 * in memory until its log changes (the log's key changes with the file), so a search is a scan of arrays.
 */
import type { FootageLog } from '@shared/footage'
import { clipHits, indexClip, queryWords, type ClipIndex, type SpokenHit } from '@shared/transcript-search'
import type { Project } from '@shared/types'
import { wordsOf } from './footage'

const cache = new Map<string, { key: string; clip: ClipIndex }>()

function clipIndex(project: Project, log: FootageLog): ClipIndex {
  const id = `${project.id}|${log.relPath}`
  const hit = cache.get(id)
  if (hit && hit.key === log.key) return hit.clip
  const clip = indexClip(log.relPath, wordsOf(project.dir, log), log.lines)
  cache.set(id, { key: log.key, clip })
  return clip
}

/**
 * Hits for the phrase, the current project first, then the most recently changed projects; within a
 * project, by clip and time. At most `limit`. Queries shorter than three characters find nothing.
 */
export function searchSpoken(projects: Project[], logsOf: (project: Project) => FootageLog[], query: string, current: string | null, limit = 30): SpokenHit[] {
  const words = queryWords(query)
  if (words.join(' ').length < 3) return []
  const order = [...projects].sort((a, b) => Number(b.id === current) - Number(a.id === current) || b.updatedAt.localeCompare(a.updatedAt))
  const hits: SpokenHit[] = []
  for (const project of order) {
    let logs: FootageLog[]
    try { logs = logsOf(project).filter((l) => l.speech) } catch { continue }
    for (const log of logs) {
      hits.push(...clipHits(clipIndex(project, log), words, project))
      if (hits.length >= limit) return hits.slice(0, limit)
    }
  }
  return hits
}
