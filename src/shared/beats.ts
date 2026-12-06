/** The beat map of a project's music: which clip is the music, and its beats in film time. Pure. */
import type { Timeline, TimelineClip } from './types'

export interface BeatMap { file: string; bpm: number | null; beats: number[]; downbeats: number[] }
export interface Placement { start: number; end: number; mediaStart: number; playbackRate: number }

const MAX_LISTED = 200
const round = (t: number) => Math.round(t * 1000) / 1000

/** The longest audio clip of at least five seconds; short sounds are effects, not music. */
export function musicClip(t: Timeline): TimelineClip | null {
  const audio = t.tracks.flatMap((track) => track.clips).filter((c) => c.tag === 'audio' && c.src && c.end - c.start >= 5)
  return audio.sort((a, b) => (b.end - b.start) - (a.end - a.start))[0] ?? null
}

/** Where the clip sits in the film, from `hyperframes audio --dir … --element … --json`. */
export function readPlacement(json: unknown): Placement | null {
  const p = (json as { items?: { placement?: Record<string, unknown> }[] } | null)?.items?.[0]?.placement
  if (!p || typeof p.start !== 'number' || typeof p.end !== 'number') return null
  return { start: p.start, end: p.end, mediaStart: typeof p.mediaStart === 'number' ? p.mediaStart : 0, playbackRate: typeof p.playbackRate === 'number' && p.playbackRate > 0 ? p.playbackRate : 1 }
}

/** Beats of the whole file (`hyperframes audio <file> --json`) moved into film time and cut to the clip. */
export function parseAudioBeats(json: unknown, place: Placement): Omit<BeatMap, 'file'> | null {
  const item = (json as { items?: Record<string, any>[] } | null)?.items?.[0]
  const toFilm = (times: unknown) => (Array.isArray(times) ? times : [])
    .filter((t): t is number => typeof t === 'number')
    .map((t) => round(place.start + (t - place.mediaStart) / place.playbackRate))
    .filter((t) => t >= place.start && t <= place.end)
  const beats = toFilm(item?.beats?.times)
  if (!beats.length) return null
  const bpm = typeof item?.bpm?.value === 'number' ? item.bpm.value : null
  return { bpm, beats, downbeats: toFilm(item?.downbeats?.times) }
}

export function beatsSection(map: BeatMap | null): string {
  if (!map) return ''
  const list = (times: number[]) => times.slice(0, MAX_LISTED).map((t) => t.toFixed(2)).join(', ') || 'none found'
  return `## Music beats
Measured by Made Studio from the music track. Cut, land words and start moves on these times.
- File: ${map.file}
- Tempo: ${map.bpm ? `${Math.round(map.bpm)} bpm` : 'unknown'}
- Downbeats (s): ${list(map.downbeats)}
- Beats (s): ${list(map.beats)}${map.beats.length > MAX_LISTED ? ` (first ${MAX_LISTED} of ${map.beats.length})` : ''}

`
}

/** Changes whenever the music file changes: its beats in file time stay valid until then. */
export function fileKey(src: string, stat: { size: number; mtimeMs: number }): string {
  return `${src}|${stat.size}|${stat.mtimeMs}`
}

/**
 * Changes whenever the music file or the clip's place in the film changes. Trim and speed live in the
 * composition file's markup, so that file's own change time is part of the key.
 */
export function beatKey(clip: TimelineClip, stat: { size: number; mtimeMs: number }, compositionMtimeMs = 0): string {
  return `${fileKey(clip.src ?? '', stat)}|${clip.start}|${clip.end}|${compositionMtimeMs}`
}
