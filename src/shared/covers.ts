/**
 * Cover candidates for a render (V3): moments worth offering as a cover, with black frames and
 * near-repeats left out. Pure; src/main/covers.ts pulls the frames with FFmpeg.
 */

/** Candidate times: every `every` seconds from the middle of the first step, plus a moment into each scene. */
export function coverTimes(duration: number, sceneStarts: number[] = [], every = 2, cap = 48): number[] {
  if (!(duration > 0)) return []
  const last = Math.max(0, duration - 0.1)
  const times = new Set<number>()
  for (let t = Math.min(every / 2, last); t <= last && times.size < cap; t += every) times.add(Math.round(t * 100) / 100)
  for (const s of sceneStarts) if (s >= 0 && s + 0.3 <= last) times.add(Math.round((s + 0.3) * 100) / 100)
  return [...times].sort((a, b) => a - b).slice(0, cap)
}

/** Average brightness of a small greyscale frame, 0–255. */
export const meanLuma = (pixels: Uint8Array): number => (pixels.length ? pixels.reduce((s, v) => s + v, 0) / pixels.length : 0)

/** Mean absolute difference between two small greyscale frames of the same size, 0–255. */
export function difference(a: Uint8Array, b: Uint8Array): number {
  if (a.length !== b.length || !a.length) return 255
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i])
  return sum / a.length
}

export const COVER_RULES = { black: 16, repeat: 6, keep: 24, min: 6 }

/**
 * The frames to offer: not near-black, and each different enough from every one already kept
 * (so a held shot is offered once). At most `keep`, spread across the video when there are more.
 */
export function pickCovers<T extends { time: number; pixels: Uint8Array }>(frames: T[], rules = COVER_RULES): T[] {
  const kept: T[] = []
  for (const f of [...frames].sort((a, b) => a.time - b.time)) {
    if (meanLuma(f.pixels) < rules.black) continue
    if (kept.some((k) => difference(k.pixels, f.pixels) < rules.repeat)) continue
    kept.push(f)
  }
  // A held shot still gets a real choice: top up with other bright moments, spread across the video.
  if (kept.length < rules.min) {
    const spare = frames.filter((f) => meanLuma(f.pixels) >= rules.black && !kept.includes(f)).sort((a, b) => a.time - b.time)
    const want = Math.min(rules.min - kept.length, spare.length)
    for (let i = 0; i < want; i++) kept.push(spare[Math.floor((i * spare.length) / want)])
    kept.sort((a, b) => a.time - b.time)
  }
  if (kept.length <= rules.keep) return kept
  const step = kept.length / rules.keep
  return Array.from({ length: rules.keep }, (_, i) => kept[Math.floor(i * step)])
}
