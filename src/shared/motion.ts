/**
 * How much a video moves, as numbers an editor can aim for: what share of the picture changes from one
 * moment to the next (1/15s apart). Measured the same way in references and in edits, so the two compare
 * whatever their shape. Pure: the frames are read in src/main/motion.ts.
 */
export const MOTION_FPS = 15

/** One step between two small grey frames. */
export interface Step { /** Share of pixels that changed. */ share: number; /** Average change, 0–255. */ change: number }
export interface Motion {
  /** Average share of the picture that changes per step, cuts left out. */
  move: number
  /** Share of the time when more than 8% of the picture is moving: camera moves, morphs, wipes, oversized type. */
  big: number
  /** Share of the time when nothing moves. */
  still: number
}

const VISIBLE = 6, BIG = 0.08, STILL = 0.002
const isCut = (s: Step) => s.share > 0.5 && s.change > 25
const round = (n: number) => Math.round(n * 1000) / 1000

export function motionShare(before: Uint8Array, after: Uint8Array): Step {
  let moved = 0, sum = 0
  for (let i = 0; i < after.length; i++) {
    const d = Math.abs(after[i] - before[i])
    sum += d
    if (d > VISIBLE) moved++
  }
  return { share: moved / after.length, change: sum / after.length }
}

export function summariseMotion(steps: Step[]): Motion | null {
  const kept = steps.filter((s) => !isCut(s))
  if (!kept.length) return null
  const part = (test: (s: Step) => boolean) => round(kept.filter(test).length / kept.length)
  return { move: round(kept.reduce((n, s) => n + s.share, 0) / kept.length), big: part((s) => s.share > BIG), still: part((s) => s.share < STILL) }
}

/** What the references do: the calmest and the liveliest of them. */
export interface MotionTarget { low: number; high: number; big: number }
export function motionTarget(list: (Motion | null | undefined)[]): MotionTarget | null {
  const known = list.filter((m): m is Motion => !!m)
  if (!known.length) return null
  return { low: Math.min(...known.map((m) => m.move)), high: Math.max(...known.map((m) => m.move)), big: Math.min(...known.map((m) => m.big)) }
}

/** Clearly calmer than even the calmest reference. References that barely move ask for nothing. */
export const motionTooWeak = (edit: Motion, target: MotionTarget): boolean => target.low >= 0.02 && edit.move < target.low * 0.7

/** The whole seconds whose motion is under `below`, joined into ranges such as "1–3s". */
export function quietSeconds(steps: Step[], fps: number, below: number): string[] {
  const ranges: [number, number][] = []
  for (let s = 0; s * fps < steps.length; s++) {
    const second = steps.slice(s * fps, (s + 1) * fps)
    if (second.length < fps / 2 || second.reduce((n, x) => n + x.share, 0) / second.length >= below) continue
    const last = ranges.at(-1)
    if (last && last[1] === s) last[1] = s + 1
    else ranges.push([s, s + 1])
  }
  return ranges.map(([a, b]) => `${a}–${b}s`)
}

/** The windows where the most moves, back in time order: the ones worth showing as motion strips. */
export function strongestWindows<T extends { start: number; end: number }>(windows: T[], steps: Step[], fps: number, count: number): T[] {
  const strength = (w: T) => {
    const part = steps.slice(Math.floor(w.start * fps), Math.max(Math.floor(w.start * fps) + 1, Math.ceil(w.end * fps))).filter((s) => !isCut(s))
    return part.length ? part.reduce((n, s) => n + s.share, 0) / part.length : 0
  }
  return windows.map((w) => ({ w, s: strength(w) })).sort((a, b) => b.s - a.s).slice(0, count).map((x) => x.w).sort((a, b) => a.start - b.start)
}

export const percent = (n: number) => `${n > 0 && n < 0.1 ? (n * 100).toFixed(1).replace(/\.0$/, '') : Math.round(n * 100)}%`
export const motionFacts = (m: Motion) => `Motion: ${percent(m.move)} of the picture changes from one moment to the next on average, with big full-frame moves ${percent(m.big)} of the time.`

export const targetWords = (t: MotionTarget) => `${t.low === t.high ? percent(t.low) : `${percent(t.low)} to ${percent(t.high)}`} of the picture changing from one moment to the next on average, with big full-frame moves at least ${percent(t.big)} of the time`
