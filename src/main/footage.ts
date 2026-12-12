/**
 * Logs a project's footage on this machine (never the cloud): speech with word timings, shots and an
 * overview sheet per clip. Cached in .studio/footage until a file changes, and written to
 * studio/FOOTAGE.md for the editors.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { readPlacement } from '@shared/beats'
import {
  findFillers, findPauses, findRetakes, footageMarkdown, groupLines, hasSpeech, overviewEvery, parseSheets, parseShots, parseWords, placeLines,
  type FilmLine, type FootageLog
} from '@shared/footage'
import type { Asset, Timeline } from '@shared/types'
import { hf } from './hyperframes'
import { log as writeLog } from './env'
import { extractJson } from './proc'

interface Index { logs: Record<string, FootageLog>; film: FilmLine[] }

const root = (dir: string) => join(dir, '.studio', 'footage')
const indexPath = (dir: string) => join(root(dir), 'index.json')
/** Clips longer than this are not transcribed: the editor would not read it all anyway. */
const MAX_TRANSCRIBE = 90 * 60

const keyOf = (relPath: string, file: string) => { const s = statSync(file); return `${relPath}|${s.size}|${s.mtimeMs}` }
const slug = (relPath: string) => relPath.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(-80) || 'clip'
const rel = (dir: string, path: string) => {
  const base = resolve(dir).replaceAll('\\', '/').toLowerCase()
  const full = resolve(path).replaceAll('\\', '/')
  return full.toLowerCase().startsWith(`${base}/`) ? full.slice(base.length + 1) : full
}

function readIndex(dir: string): Index {
  try {
    const data = JSON.parse(readFileSync(indexPath(dir), 'utf8')) as Partial<Index>
    return { logs: data.logs ?? {}, film: Array.isArray(data.film) ? data.film : [] }
  } catch { return { logs: {}, film: [] } }
}

/** The clips worth logging: imported video and audio that exist and last at least a second and a half. */
export function loggable(dir: string, assets: Asset[]): Asset[] {
  return assets.filter((a) => (a.kind === 'video' || a.kind === 'audio') && !a.missing && (a.duration ?? 2) >= 1.5 && existsSync(join(dir, a.relPath)))
}

/** What is logged already, for places that must not wait. Stale entries (changed files) are left out. */
export function cachedFootage(dir: string, assets: Asset[]): { logs: FootageLog[]; film: FilmLine[] } {
  const index = readIndex(dir)
  const logs = loggable(dir, assets).flatMap((a) => {
    const entry = index.logs[a.relPath]
    try { return entry && entry.key === keyOf(a.relPath, join(dir, a.relPath)) ? [upgrade(dir, entry)] : [] } catch { return [] }
  })
  return { logs, film: index.film }
}

/** True when some footage has not been logged since it last changed. */
export function needsLogging(dir: string, assets: Asset[]): boolean {
  return cachedFootage(dir, assets).logs.length < loggable(dir, assets).length
}

/** Words spoken in a file, by local engines only: Parakeet when installed, then Whisper if its runtime is already present. Never the cloud. */
export async function transcribe(file: string, folder: string, cwd: string): Promise<{ words: ReturnType<typeof parseWords>; ran: boolean }> {
  const out = join(folder, 'transcript.json')
  for (const engine of ['parakeet', 'whisper']) {
    const result = await hf(['transcribe', file, '--json', '--engine', engine, '--dir', folder, '--no-runtime-install'], { cwd, timeoutMs: 1_800_000 })
    if (result.code === 0 && existsSync(out)) {
      try { return { words: parseWords(JSON.parse(readFileSync(out, 'utf8'))), ran: true } } catch { /* unreadable: try the next engine */ }
    }
  }
  return { words: [], ran: existsSync(out) }
}

async function logOne(dir: string, asset: Asset): Promise<FootageLog> {
  const file = join(dir, asset.relPath)
  const folder = join(root(dir), slug(asset.relPath))
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  const notes: string[] = []
  const kind = asset.kind === 'video' ? 'video' : 'audio'

  let shots: FootageLog['shots'] = []
  let sheets: string[] = []
  if (kind === 'video') {
    const cuts = await hf(['measure', 'cuts', file, '--json'], { cwd: dir, timeoutMs: 600_000 })
    shots = parseShots(extractJson(cuts.stdout))
    if (!shots.length) notes.push('Shots could not be measured.')
    const frames = await hf(['measure', 'frames', file, '--every', String(overviewEvery(asset.duration)), '--out', folder, '--json'], { cwd: dir, timeoutMs: 600_000 })
    sheets = parseSheets(extractJson(frames.stdout)).slice(0, 4).map((p) => rel(dir, p))
    if (!sheets.length) notes.push('No overview sheet could be made.')
  }

  let words: ReturnType<typeof parseWords> = []
  if ((asset.duration ?? 0) > MAX_TRANSCRIBE) notes.push('Too long to transcribe here.')
  else {
    const heard = await transcribe(file, folder, dir)
    words = heard.words
    if (!heard.ran) notes.push('No local speech model is installed (run "hyperframes models install parakeet").')
  }
  const speech = hasSpeech(words, asset.duration)
  return {
    relPath: asset.relPath, kind, duration: asset.duration, key: keyOf(asset.relPath, file),
    ...speechFacts(dir, folder, words, speech),
    shots, sheets, notes, loggedAt: new Date().toISOString()
  }
}

/** Lines, cuttable pauses, fillers, retakes and the word file, from the words of one clip. */
function speechFacts(dir: string, folder: string, words: ReturnType<typeof parseWords>, speech: boolean) {
  if (!speech) return { lines: [], pauses: [], fillers: [], retakes: [], speech }
  const lines = groupLines(words)
  const wordsPath = join(folder, 'words.json')
  writeFileSync(wordsPath, JSON.stringify(words))
  return { lines, pauses: findPauses(words), fillers: findFillers(words), retakes: findRetakes(lines), speech, wordsFile: rel(dir, wordsPath) }
}

/**
 * Logs made before fillers and 0.3s pauses were found are brought up to date from the transcript they
 * already saved, without transcribing again.
 */
function upgrade(dir: string, entry: FootageLog): FootageLog {
  if (entry.fillers || !entry.speech) return entry
  const transcript = join(root(dir), slug(entry.relPath), 'transcript.json')
  try {
    const words = parseWords(JSON.parse(readFileSync(transcript, 'utf8')))
    return { ...entry, ...speechFacts(dir, join(root(dir), slug(entry.relPath)), words, true) }
  } catch { return entry }
}

/** Speech of every logged clip placed on the timeline, in film time. */
export interface Placement { start: number; end: number; mediaStart: number; playbackRate: number }

/**
 * Where each logged speech clip plays on the timeline: its film start and end, the point in the file it
 * starts from and its speed (asked of HyperFrames; plain start and end when it cannot say).
 */
export async function speechPlacements(dir: string, t: Timeline | null, logs: FootageLog[], limit = 12): Promise<{ log: FootageLog; place: Placement }[]> {
  if (!t) return []
  const bySrc = new Map(logs.filter((l) => l.speech).map((l) => [l.relPath.toLowerCase(), l]))
  const clips = t.tracks.flatMap((track) => track.clips)
    .filter((c) => c.src && (c.tag === 'video' || c.tag === 'audio') && bySrc.has(c.src.replace(/^\.\//, '').toLowerCase()))
    .slice(0, limit)
  const out: { log: FootageLog; place: Placement }[] = []
  for (const clip of clips) {
    const log = bySrc.get(clip.src!.replace(/^\.\//, '').toLowerCase())!
    const ref = clip.ref ?? (clip.elementId ? `#${clip.elementId}` : null)
    const place = ref
      ? readPlacement(extractJson((await hf(['audio', '--dir', dir, '--element', ref, '--only', 'kind', '--quality', 'local', '--json'], { cwd: dir, timeoutMs: 60_000 })).stdout))
      : null
    out.push({ log, place: place ?? { start: clip.start, end: clip.end, mediaStart: 0, playbackRate: 1 } })
  }
  return out
}

/** Every word of a logged clip with its time in the file, or none when the word file is missing. */
export function wordsOf(dir: string, log: FootageLog): ReturnType<typeof parseWords> {
  const file = log.wordsFile ? join(dir, log.wordsFile) : join(root(dir), slug(log.relPath), 'transcript.json')
  try { return parseWords(JSON.parse(readFileSync(file, 'utf8'))) } catch { return [] }
}

async function placeSpeech(dir: string, t: Timeline | null, logs: FootageLog[]): Promise<FilmLine[]> {
  const lines = (await speechPlacements(dir, t, logs)).flatMap(({ log, place }) => placeLines(log.lines, log.relPath, place))
  return lines.sort((a, b) => a.start - b.start)
}

const pending = new Map<string, Promise<{ logs: FootageLog[]; film: FilmLine[] }>>()

/**
 * Logs whatever changed, places the speech on the timeline and writes studio/FOOTAGE.md. One run per
 * project at a time; a second call while one runs waits for it.
 */
export function logFootage(dir: string, assets: Asset[], t: Timeline | null): Promise<{ logs: FootageLog[]; film: FilmLine[] }> {
  const id = resolve(dir).toLowerCase()
  const running = pending.get(id)
  if (running) return running
  const work = (async () => {
    const index = readIndex(dir)
    const clips = loggable(dir, assets)
    const logs: FootageLog[] = []
    for (const asset of clips) {
      let entry = index.logs[asset.relPath]
      try {
        if (!entry || entry.key !== keyOf(asset.relPath, join(dir, asset.relPath))) {
          entry = await logOne(dir, asset)
          index.logs[asset.relPath] = entry
          // Saved after each clip, so a long batch is not lost if the app closes.
          mkdirSync(root(dir), { recursive: true })
          writeFileSync(indexPath(dir), JSON.stringify(index))
        } else if (!entry.fillers && entry.speech) index.logs[asset.relPath] = entry = upgrade(dir, entry)
        logs.push(entry)
      } catch (error) { writeLog('error', `Could not log ${asset.relPath}`, error) }
    }
    for (const key of Object.keys(index.logs)) if (!clips.some((c) => c.relPath === key)) delete index.logs[key]
    index.film = await placeSpeech(dir, t, logs).catch(() => [])
    mkdirSync(root(dir), { recursive: true })
    writeFileSync(indexPath(dir), JSON.stringify(index))
    if (logs.length) {
      mkdirSync(join(dir, 'studio'), { recursive: true })
      writeFileSync(join(dir, 'studio', 'FOOTAGE.md'), footageMarkdown(logs, index.film))
    }
    return { logs, film: index.film }
  })().finally(() => pending.delete(id))
  pending.set(id, work)
  return work
}

export const footageRunning = (dir: string) => pending.has(resolve(dir).toLowerCase())
