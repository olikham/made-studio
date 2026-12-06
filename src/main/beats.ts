/** Beat maps for a project's music, measured on this machine and cached in .studio/beats.json. */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { beatKey, fileKey, musicClip, parseAudioBeats, readPlacement, type BeatMap } from '@shared/beats'
import type { Timeline } from '@shared/types'
import { hf } from './hyperframes'
import { extractJson } from './proc'
import { isInside } from './paths'

/** The file's beats in file time (slow to measure), and the film-time map for one placement of the clip. */
interface Cache { fileKey: string; raw: unknown; key: string; map: BeatMap | null }

const cachePath = (dir: string) => join(dir, '.studio', 'beats.json')
/** One measurement per project and clip placement at a time: the timeline and the context both ask after an edit. */
const pending = new Map<string, Promise<BeatMap | null>>()

export function beatMap(dir: string, t: Timeline | null): Promise<BeatMap | null> {
  const m = music(dir, t)
  if (!m) return Promise.resolve(null)
  const id = `${resolve(dir).toLowerCase()}|${m.key}`
  const running = pending.get(id)
  if (running) return running
  const work = measure(dir, m).finally(() => pending.delete(id))
  pending.set(id, work)
  return work
}

type Music = NonNullable<ReturnType<typeof music>>

/** The music clip, its file and its cache keys; null when there is no music to measure. */
function music(dir: string, t: Timeline | null) {
  const clip = t ? musicClip(t) : null
  if (!clip?.src) return null
  const file = resolve(dir, clip.src)
  // Only the project's own files are measured.
  if (!isInside(dir, file) || !existsSync(file)) return null
  const stat = statSync(file)
  const composition = resolve(dir, clip.file)
  const compositionMtime = isInside(dir, composition) && existsSync(composition) ? statSync(composition).mtimeMs : 0
  return { clip, src: clip.src, file, fileKey: fileKey(clip.src, stat), key: beatKey(clip, stat, compositionMtime) }
}

function readCache(dir: string): Partial<Cache> | null {
  try { return JSON.parse(readFileSync(cachePath(dir), 'utf8')) as Partial<Cache> } catch { return null }
}

/** What is already measured, without measuring: for places that must not wait, such as an editor starting. */
export function cachedBeatMap(dir: string, t: Timeline | null): BeatMap | null {
  const m = music(dir, t)
  const cached = m ? readCache(dir) : null
  return m && cached?.key === m.key ? cached.map ?? null : null
}

async function measure(dir: string, m: Music): Promise<BeatMap | null> {
  const { clip, src, file, key } = m
  const cached = readCache(dir)
  if (cached?.key === key && cached.fileKey === m.fileKey) return cached.map ?? null

  // The whole file's beats, measured once per file: a short window is too short for a steady beat.
  let raw = cached?.fileKey === m.fileKey ? cached.raw : undefined
  if (raw === undefined) {
    const result = await hf(['audio', file, '--only', 'beats,downbeats,bpm', '--quality', 'local', '--json'], { cwd: dir, timeoutMs: 300_000 })
    const json = extractJson<{ items?: { error?: unknown }[] }>(result.stdout)
    // A failed or timed-out measurement is not an answer: leave the cache alone so it is tried again.
    if (result.code !== 0 || result.timedOut || !json?.items?.length || json.items[0].error) return null
    raw = json.items[0]
  }

  // Where the clip sits now (trim and speed): quick, so asked again whenever the composition changed.
  const ref = clip.ref ?? (clip.elementId ? `#${clip.elementId}` : null)
  const place = ref
    ? readPlacement(extractJson((await hf(['audio', '--dir', dir, '--element', ref, '--only', 'kind', '--quality', 'local', '--json'], { cwd: dir, timeoutMs: 60_000 })).stdout))
    : null
  const placement = place ?? { start: clip.start, end: clip.end, mediaStart: 0, playbackRate: 1 }
  const parsed = parseAudioBeats({ items: [raw] }, placement)
  const map = parsed ? { file: src, ...parsed } : null
  mkdirSync(dirname(cachePath(dir)), { recursive: true })
  // A placement that could not be read is a guess: keep the file's beats, but ask again next time.
  writeFileSync(cachePath(dir), JSON.stringify({ fileKey: m.fileKey, raw, key: ref && !place ? '' : key, map } satisfies Cache))
  return map
}
