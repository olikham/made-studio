/**
 * The footage log: what a professional editor knows about the rushes before cutting. Made Studio
 * transcribes speech, finds the shots and makes an overview sheet of each clip on this machine, and
 * the editors read the result. Pure helpers; the measuring lives in src/main/footage.ts.
 */

export interface Word { text: string; start: number; end: number }
/** One spoken line, in the file's own time (or film time once placed). */
export interface Line { start: number; end: number; text: string }
export interface Shot { start: number; end: number }

export interface FootageLog {
  relPath: string
  kind: 'video' | 'audio'
  duration: number | null
  /** Changes whenever the file changes. */
  key: string
  /** Spoken lines, or empty when there is no speech. */
  lines: Line[]
  /** Pauses of at least PAUSE seconds inside the speech: the dead air an editor cuts. */
  pauses: [number, number][]
  /** True when the clip has a voice worth listening to (not music or silence). */
  speech: boolean
  shots: Shot[]
  /** Overview contact sheets, project-relative. */
  sheets: string[]
  /** What could not be measured, in words. */
  notes: string[]
  loggedAt: string
}

/** A spoken line placed on the film's timeline. */
export interface FilmLine extends Line { file: string }

export const PAUSE = 0.7
const MAX_WORDS = 14
const round = (t: number) => Math.round(t * 100) / 100

/** Words from `hyperframes transcribe` (transcript.json): an array of { text, start, end }. */
export function parseWords(json: unknown): Word[] {
  const list = Array.isArray(json) ? json : Array.isArray((json as { words?: unknown })?.words) ? (json as { words: unknown[] }).words : []
  return list.flatMap((w) => {
    const word = w as Partial<Word>
    return typeof word?.text === 'string' && typeof word.start === 'number' && typeof word.end === 'number' && word.text.trim()
      ? [{ text: word.text.trim(), start: word.start, end: Math.max(word.start, word.end) }] : []
  })
}

/** Words into readable lines: a line ends at a sentence end, a pause, or after fourteen words. */
export function groupLines(words: Word[]): Line[] {
  const lines: Line[] = []
  let current: Word[] = []
  const flush = () => {
    if (current.length) lines.push({ start: round(current[0].start), end: round(current[current.length - 1].end), text: current.map((w) => w.text).join(' ') })
    current = []
  }
  words.forEach((word, i) => {
    const previous = words[i - 1]
    if (previous && word.start - previous.end >= PAUSE) flush()
    current.push(word)
    if (/[.!?]["')\]]?$/.test(word.text) || current.length >= MAX_WORDS) flush()
  })
  flush()
  return lines
}

/** Gaps of at least PAUSE seconds between words. */
export function findPauses(words: Word[]): [number, number][] {
  const out: [number, number][] = []
  for (let i = 1; i < words.length; i++) if (words[i].start - words[i - 1].end >= PAUSE) out.push([round(words[i - 1].end), round(words[i].start)])
  return out
}

/** A voice talks at well over one word a second; music and noise give a few stray words. */
export function hasSpeech(words: Word[], duration: number | null): boolean {
  if (words.length < 4) return false
  const span = duration && duration > 0 ? duration : words[words.length - 1].end - words[0].start
  return span <= 0 || words.length / span >= 0.6
}

/** Shots from `hyperframes measure cuts --json`. */
export function parseShots(json: unknown): Shot[] {
  const shots = (json as { shots?: unknown } | null)?.shots
  return (Array.isArray(shots) ? shots : []).flatMap((s) => {
    const shot = s as Partial<Shot>
    return typeof shot?.start === 'number' && typeof shot.end === 'number' ? [{ start: round(shot.start), end: round(shot.end) }] : []
  })
}

/** Contact sheet paths from `hyperframes measure frames --json`. */
export function parseSheets(json: unknown): string[] {
  const sheets = (json as { sheets?: unknown } | null)?.sheets
  return Array.isArray(sheets) ? sheets.filter((p): p is string => typeof p === 'string') : []
}

/** One overview frame every N seconds, so a clip fits on about one sheet of 24. */
export const overviewEvery = (duration: number | null) => Math.max(1, Math.ceil((duration ?? 24) / 24))

/** Moves lines from file time into film time for one placement of the clip, keeping only what plays. */
export function placeLines(lines: Line[], file: string, p: { start: number; end: number; mediaStart: number; playbackRate: number }): FilmLine[] {
  const rate = p.playbackRate > 0 ? p.playbackRate : 1
  return lines.flatMap((l) => {
    const start = round(p.start + (l.start - p.mediaStart) / rate)
    const end = round(p.start + (l.end - p.mediaStart) / rate)
    return end > p.start && start < p.end ? [{ file, text: l.text, start: Math.max(start, p.start), end: Math.min(end, p.end) }] : []
  })
}

/** The spoken lines that overlap a moment or range of the film. */
export const spokenDuring = (lines: FilmLine[], from: number, to: number): FilmLine[] => lines.filter((l) => l.start <= to + 0.05 && l.end >= from - 0.05)

const t = (s: number) => s.toFixed(2)
const MAX_CONTEXT_LINES = 60

/** The footage section of PROJECT_CONTEXT.md: short; the full log is in studio/FOOTAGE.md. */
export function footageSection(logs: FootageLog[], film: FilmLine[]): string {
  if (!logs.length && !film.length) return ''
  const parts = ['## Footage log', 'Made Studio logged the footage on this machine. Read studio/FOOTAGE.md for every line and shot, and open the overview sheets to see each clip before choosing shots.']
  for (const log of logs) {
    const facts = [log.kind, log.duration ? `${log.duration.toFixed(1)}s` : null,
      log.kind === 'video' ? `${log.shots.length} ${log.shots.length === 1 ? 'shot' : 'shots'}` : null,
      log.speech ? `${log.lines.length} spoken lines, ${log.pauses.length} pauses of ${PAUSE}s or more` : 'no speech'].filter(Boolean).join(', ')
    parts.push(`- ${log.relPath}: ${facts}${log.sheets.length ? `. Overview: ${log.sheets.join(', ')}` : ''}${log.notes.length ? `. Note: ${log.notes.join(' ')}` : ''}`)
  }
  if (film.length) {
    parts.push('', '### Speech on the timeline (film time)', 'Use these times to cut dead air, land captions and cut on the end of a sentence.')
    parts.push(...film.slice(0, MAX_CONTEXT_LINES).map((l) => `- ${t(l.start)}–${t(l.end)}s: "${l.text}"`))
    if (film.length > MAX_CONTEXT_LINES) parts.push(`- … ${film.length - MAX_CONTEXT_LINES} more lines in studio/FOOTAGE.md`)
  }
  return `${parts.join('\n')}\n\n`
}

/** studio/FOOTAGE.md: the whole log, in file time per clip, and the speech placed on the timeline. */
export function footageMarkdown(logs: FootageLog[], film: FilmLine[]): string {
  const out = ['# Footage log', '', 'Written by Made Studio from the imported media. Times are seconds in each file unless marked as film time. Do not edit: it is rewritten when the media changes.', '']
  for (const log of logs) {
    out.push(`## ${log.relPath}`, '', `- Kind: ${log.kind}${log.duration ? `, ${log.duration.toFixed(2)}s` : ''}`)
    if (log.sheets.length) out.push(`- Overview sheets (open them to see the clip): ${log.sheets.join(', ')}`)
    if (log.notes.length) out.push(`- Notes: ${log.notes.join(' ')}`)
    if (log.kind === 'video') out.push('', '### Shots', ...(log.shots.length ? log.shots.map((s, i) => `${i + 1}. ${t(s.start)}–${t(s.end)}s (${(s.end - s.start).toFixed(1)}s)`) : ['- Not measured.']))
    if (log.speech) {
      out.push('', '### Transcript', ...log.lines.map((l) => `- ${t(l.start)}–${t(l.end)}: ${l.text}`))
      if (log.pauses.length) out.push('', '### Pauses (dead air to tighten)', log.pauses.map(([a, b]) => `${t(a)}–${t(b)}`).join(', '))
    } else out.push('', 'No speech found.')
    out.push('')
  }
  if (film.length) out.push('## Speech on the timeline (film time)', '', ...film.map((l) => `- ${t(l.start)}–${t(l.end)}s (${l.file}): ${l.text}`), '')
  return out.join('\n')
}
