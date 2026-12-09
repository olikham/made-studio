/**
 * Find a spoken phrase across every project's footage (V7). Pure: words are normalised once per clip
 * (lower case, no punctuation, curly apostrophes made straight) and a phrase is a run of consecutive words.
 */
import type { Line, Word } from './footage'

export interface SpokenHit {
  projectId: string
  projectName: string
  relPath: string
  /** The first matched word, in the clip's own time. */
  time: number
  end: number
  /** The transcript line the match starts in, and its index in the log's lines. */
  line: string
  lineIndex: number
  /** Where the match sits inside `line`, as character offsets (for highlighting), or null when it spans lines. */
  highlight: [number, number] | null
}

export const normaliseWord = (text: string): string =>
  text.toLowerCase().replace(/[’‘`]/g, "'").replace(/[^\p{L}\p{N}']+/gu, '').replace(/^'+|'+$/g, '')

/** The query as normalised words; empty when nothing searchable is left. */
export const queryWords = (query: string): string[] => query.split(/\s+/).map(normaliseWord).filter(Boolean)

export interface ClipIndex { relPath: string; words: string[]; times: Word[]; lines: Line[] }

export function indexClip(relPath: string, words: Word[], lines: Line[]): ClipIndex {
  const kept = words.map((w) => ({ w, n: normaliseWord(w.text) })).filter((x) => x.n)
  return { relPath, words: kept.map((x) => x.n), times: kept.map((x) => x.w), lines }
}

/**
 * Start positions of the phrase in the clip. The last query word may be a prefix (so "pric" finds
 * "pricing" while typing); the others must match whole words.
 */
export function findPhrase(clip: ClipIndex, query: string[]): number[] {
  if (!query.length) return []
  const out: number[] = []
  const last = query.length - 1
  for (let i = 0; i + last < clip.words.length; i++) {
    let ok = true
    for (let j = 0; j <= last && ok; j++) ok = j === last ? clip.words[i + j].startsWith(query[j]) : clip.words[i + j] === query[j]
    if (ok) out.push(i)
  }
  return out
}

/** The line a moment falls in (the last line starting at or before it). */
export function lineAt(lines: Line[], time: number): number {
  let found = -1
  for (let i = 0; i < lines.length; i++) if (lines[i].start <= time + 0.01) found = i; else break
  return Math.max(0, found)
}

/** Character range of the phrase inside the line text, found by its normalised words; null when absent. */
export function highlightIn(text: string, query: string[]): [number, number] | null {
  const tokens = [...text.matchAll(/\S+/g)].map((m) => ({ n: normaliseWord(m[0]), start: m.index!, end: m.index! + m[0].length }))
  const words = tokens.filter((t) => t.n)
  const at = findPhrase({ relPath: '', words: words.map((t) => t.n), times: [], lines: [] }, query)[0]
  return at === undefined ? null : [words[at].start, words[at + query.length - 1].end]
}

/** Every hit of the phrase in one clip, as search results. */
export function clipHits(clip: ClipIndex, query: string[], project: { id: string; name: string }): SpokenHit[] {
  return findPhrase(clip, query).map((i) => {
    const time = clip.times[i].start
    const lineIndex = lineAt(clip.lines, time)
    const line = clip.lines[lineIndex]?.text ?? ''
    return {
      projectId: project.id, projectName: project.name, relPath: clip.relPath,
      time, end: clip.times[i + query.length - 1].end, line, lineIndex, highlight: highlightIn(line, query)
    }
  })
}
