/** Beat maps for a project's music, measured on this machine and cached in .studio/beats.json. */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { beatKey, musicClip, parseAudioBeats, readPlacement, type BeatMap } from '@shared/beats'
import type { Timeline } from '@shared/types'
import { hf } from './hyperframes'
import { extractJson } from './proc'
import { isInside } from './paths'

const cachePath = (dir: string) => join(dir, '.studio', 'beats.json')
/** One measurement per project at a time: the timeline and the context both ask after an edit. */
const pending = new Map<string, Promise<BeatMap | null>>()

export function beatMap(dir: string, t: Timeline | null): Promise<BeatMap | null> {
  const key = resolve(dir).toLowerCase()
  const running = pending.get(key)
  if (running) return running
  const work = measure(dir, t).finally(() => pending.delete(key))
  pending.set(key, work)
  return work
}

/** The music clip, its file and its cache key; null when there is no music to measure. */
function music(dir: string, t: Timeline | null) {
  const clip = t ? musicClip(t) : null
  if (!clip?.src) return null
  const file = resolve(dir, clip.src)
  // Only the project's own files are measured.
  if (!isInside(dir, file) || !existsSync(file)) return null
  return { clip, src: clip.src, file, key: beatKey(clip, statSync(file)) }
}

function readCache(dir: string, key: string): { map: BeatMap | null } | null {
  try {
    const cached = JSON.parse(readFileSync(cachePath(dir), 'utf8')) as { key: string; map: BeatMap | null }
    return cached.key === key ? { map: cached.map } : null
  } catch { return null }
}

/** What is already measured, without measuring: for places that must not wait, such as an editor starting. */
export function cachedBeatMap(dir: string, t: Timeline | null): BeatMap | null {
  const m = music(dir, t)
  return m ? readCache(dir, m.key)?.map ?? null : null
}

async function measure(dir: string, t: Timeline | null): Promise<BeatMap | null> {
  const m = music(dir, t)
  if (!m) return null
  const { clip, src, file, key } = m
  const cached = readCache(dir, key)
  if (cached) return cached.map

  // Where the clip sits (trim and speed), then the whole file: a short window is too short for a steady beat.
  const ref = clip.ref ?? (clip.elementId ? `#${clip.elementId}` : null)
  const place = ref
    ? readPlacement(extractJson((await hf(['audio', '--dir', dir, '--element', ref, '--only', 'kind', '--quality', 'local', '--json'], { cwd: dir, timeoutMs: 60_000 })).stdout))
    : null
  const placement = place ?? { start: clip.start, end: clip.end, mediaStart: 0, playbackRate: 1 }
  const result = await hf(['audio', file, '--only', 'beats,downbeats,bpm', '--quality', 'local', '--json'], { cwd: dir, timeoutMs: 300_000 })
  const json = extractJson<{ items?: { error?: unknown }[] }>(result.stdout)
  // A failed or timed-out measurement is not an answer: leave the cache alone so it is tried again.
  if (result.code !== 0 || result.timedOut || !json?.items?.length || json.items[0].error) return null
  const parsed = parseAudioBeats(json, placement)
  const map = parsed ? { file: src, ...parsed } : null
  mkdirSync(dirname(cachePath(dir)), { recursive: true })
  writeFileSync(cachePath(dir), JSON.stringify({ key, map }))
  return map
}
