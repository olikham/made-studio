/** Checks that depend on where the video is going: safe areas, loudness and stray frames. Pure. */
import type { FormatId, QaItem } from './types'

const LOUDNESS_TARGET = -14
const LOUDNESS_TOLERANCE = 2
const TRUE_PEAK_LIMIT = -1

/** Extra `hyperframes check` flags for the project's platform. */
export function checkArgs(platform: FormatId): string[] {
  const zone = platform === 'tiktok' || platform === 'reels' || platform === 'shorts' ? platform : 'standard'
  return [`--safe-zone=${zone}`, '--at-transitions', '--max-transition-samples=24']
}

/** Loudness rows from `hyperframes audio <render> --only loudness --json`. Warnings only, never failures. */
export function loudnessItems(json: unknown): QaItem[] | null {
  const loud = (json as { items?: { loudness?: { lufsIntegrated?: unknown; truePeakDb?: unknown } }[] } | null)?.items?.[0]?.loudness
  if (!loud || typeof loud.lufsIntegrated !== 'number') return null
  const items: QaItem[] = [{
    label: 'Loudness',
    status: Math.abs(loud.lufsIntegrated - LOUDNESS_TARGET) <= LOUDNESS_TOLERANCE ? 'pass' : 'warn',
    detail: `${loud.lufsIntegrated.toFixed(1)} LUFS (target ${LOUDNESS_TARGET})`
  }]
  if (typeof loud.truePeakDb === 'number') items.push({
    label: 'True peak',
    status: loud.truePeakDb > TRUE_PEAK_LIMIT ? 'warn' : 'pass',
    detail: `${loud.truePeakDb.toFixed(1)} dBTP (limit ${TRUE_PEAK_LIMIT})`
  })
  return items
}

/** Single-frame flashes from `hyperframes measure cuts <render> --json`. */
export function flashItems(json: unknown): QaItem[] | null {
  const data = json as { ok?: boolean; fps?: number; not_cuts?: { t?: unknown; kind?: unknown }[]; shots?: { start?: unknown; seconds?: unknown }[] } | null
  if (!data || data.ok !== true) return null
  const frame = 1 / (data.fps && data.fps > 0 ? data.fps : 30)
  const times = (data.not_cuts ?? []).filter((n) => n.kind === 'flash' && typeof n.t === 'number').map((n) => n.t as number)
  const shots = data.shots ?? []
  // A shot shorter than two frames between two cuts; the first and last are where the video starts and ends.
  for (const shot of shots.slice(1, -1)) {
    if (typeof shot.seconds === 'number' && typeof shot.start === 'number' && shot.seconds < 2 * frame) times.push(shot.start)
  }
  const sorted = [...new Set(times.map((t) => Math.round(t * 100) / 100))].sort((a, b) => a - b)
  if (!sorted.length) return [{ label: 'Flashes', status: 'pass', detail: 'No single-frame flashes' }]
  const listed = sorted.slice(0, 4).map((t) => `${t.toFixed(2)}s`).join(', ')
  return [{ label: 'Flashes', status: 'warn', detail: `Single-frame flash${sorted.length > 1 ? 'es' : ''} at ${listed}${sorted.length > 4 ? ` and ${sorted.length - 4} more` : ''}` }]
}
