/** Pure maths for moving and trimming timeline clips: frame rounding, snapping and limits. */
import type { TimelineClip, TimelineTrack } from './types'

export interface ClipTiming { start: number; end: number; localStart: number }
export interface DragOptions {
  /** Absolute times worth snapping to: 0, the playhead, other clips' edges, markers. */
  points: number[]
  /** How close (in seconds) a point must be to catch an edge. */
  threshold: number
  fps: number
  snap: boolean
}

const roundTo = (t: number, fps: number) => Math.round(t * fps) / fps

/** The nearest point within the threshold, or null. */
export function nearest(t: number, points: number[], threshold: number): number | null {
  let best: number | null = null
  for (const p of points) if (Math.abs(p - t) <= threshold && (best === null || Math.abs(p - t) < Math.abs(best - t))) best = p
  return best
}

/**
 * Where a clip lands after dragging by `dt` seconds. Moving keeps its length and snaps whichever edge
 * is closer to a point; trimming moves only the end. Results are whole frames and never put a clip
 * before the start of its parent composition or below one frame long.
 */
export function dragResult(clip: ClipTiming, mode: 'move' | 'trim', dt: number, o: DragOptions): { start: number; end: number } {
  const frame = 1 / o.fps
  const length = clip.end - clip.start
  const earliest = clip.start - clip.localStart
  if (mode === 'trim') {
    let end = clip.end + dt
    const hit = o.snap ? nearest(end, o.points, o.threshold) : null
    end = hit ?? roundTo(end, o.fps)
    return { start: clip.start, end: Math.max(end, clip.start + frame) }
  }
  let start = clip.start + dt
  if (o.snap) {
    const a = nearest(start, o.points, o.threshold)
    const b = nearest(start + length, o.points, o.threshold)
    if (a !== null && (b === null || Math.abs(a - start) <= Math.abs(b - (start + length)))) start = a
    else if (b !== null) start = b - length
    else start = roundTo(start, o.fps)
  } else start = roundTo(start, o.fps)
  start = Math.max(start, earliest)
  return { start, end: start + length }
}

/** What to write back: the new local `data-start` and/or `data-duration`, only for what changed. */
export function timingChange(clip: ClipTiming, next: { start: number; end: number }): { start?: number; duration?: number } {
  const out: { start?: number; duration?: number } = {}
  if (Math.abs(next.start - clip.start) > 1e-6) out.start = Math.max(0, clip.localStart + (next.start - clip.start))
  if (Math.abs(next.end - next.start - (clip.end - clip.start)) > 1e-6) out.duration = next.end - next.start
  return out
}

/** Everything a dragged clip may snap to: the ends, the playhead, markers, the selection, other clips and the music's beats. */
export function snapTargets(o: { total: number; time: number; markers: number[]; range: [number, number] | null; clips: { id: string; start: number; end: number }[]; skip: string; beats: number[] }): number[] {
  return [0, o.total, o.time, ...o.markers, ...(o.range ?? []), ...o.clips.filter((c) => c.id !== o.skip).flatMap((c) => [c.start, c.end]), ...o.beats]
}

/**
 * One lane per HyperFrames track index ("Graphics 1", "Graphics 2"…), and inside each lane, overlapping
 * clips stacked into sub-rows so nothing hides.
 */
export function lanesOf(track: TimelineTrack): { label: string; number: number | null; index: number; rows: TimelineClip[][] }[] {
  const byIndex = new Map<number, TimelineClip[]>()
  for (const clip of track.clips) {
    const index = Number.isFinite(clip.trackIndex) ? clip.trackIndex : 0
    byIndex.set(index, [...(byIndex.get(index) ?? []), clip])
  }
  const indexes = [...byIndex.keys()].sort((a, b) => a - b)
  return indexes.map((index, n) => {
    const rows: TimelineClip[][] = []
    for (const clip of [...byIndex.get(index)!].sort((a, b) => a.start - b.start)) {
      const row = rows.find((r) => r[r.length - 1].end <= clip.start + 0.001)
      if (row) row.push(clip); else rows.push([clip])
    }
    const number = indexes.length > 1 ? n + 1 : null
    return { label: number ? `${track.kind} ${number}` : track.kind, number, index, rows }
  })
}
