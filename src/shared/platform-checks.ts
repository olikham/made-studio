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

/** What FFmpeg's `loudnorm` measured on its first pass (it prints these as strings). */
export interface LoudnormMeasure { input_i: string; input_tp: string; input_lra: string; input_thresh: string; target_offset: string }

/** The loudnorm filter: measuring only (no values) or applying the first pass's values as one linear gain. */
export function loudnormFilter(m?: LoudnormMeasure): string {
  const base = `loudnorm=I=${LOUDNESS_TARGET}:TP=${TRUE_PEAK_LIMIT}:LRA=11`
  if (!m) return `${base}:print_format=json`
  return `${base}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true:print_format=summary`
}

/** The JSON block loudnorm prints at the end of its first pass, or null when there is none. */
export function parseLoudnorm(stderr: string): LoudnormMeasure | null {
  const start = stderr.lastIndexOf('{')
  const end = stderr.lastIndexOf('}')
  if (start < 0 || end < start) return null
  try {
    const data = JSON.parse(stderr.slice(start, end + 1)) as Record<string, unknown>
    const keys = ['input_i', 'input_tp', 'input_lra', 'input_thresh', 'target_offset'] as const
    if (!keys.every((k) => typeof data[k] === 'string' && Number.isFinite(Number(data[k])))) return null
    return Object.fromEntries(keys.map((k) => [k, data[k]])) as unknown as LoudnormMeasure
  } catch { return null }
}

/**
 * Whether the measured mix needs the finish, and by how much. Silence (or near silence) is left alone,
 * so a quiet ambient bed is never pushed up 40 dB; a mix already within half a unit with a safe peak too.
 */
export function loudnessPlan(m: LoudnormMeasure): { apply: boolean; gain: number; reason: string } {
  const i = Number(m.input_i)
  const tp = Number(m.input_tp)
  const gain = Math.round((LOUDNESS_TARGET - i) * 10) / 10
  if (i < -50) return { apply: false, gain: 0, reason: `Too quiet to measure reliably (${i.toFixed(1)} LUFS); left as mixed` }
  if (Math.abs(gain) < 0.5 && tp <= TRUE_PEAK_LIMIT) return { apply: false, gain: 0, reason: `Already at ${i.toFixed(1)} LUFS; left as mixed` }
  return { apply: true, gain, reason: `${gain > 0 ? 'Raised' : 'Lowered'} ${Math.abs(gain).toFixed(1)} dB from ${i.toFixed(1)} to ${LOUDNESS_TARGET} LUFS, peaks held under ${TRUE_PEAK_LIMIT} dBTP` }
}

/** FFmpeg arguments for the applying pass: the picture is copied untouched, only the audio is re-encoded. */
export function loudnormArgs(input: string, output: string, format: 'mp4' | 'webm' | 'mov', m: LoudnormMeasure): string[] {
  const audio = format === 'webm' ? ['-c:a', 'libopus', '-b:a', '192k'] : format === 'mov' ? ['-c:a', 'pcm_s16le'] : ['-c:a', 'aac', '-b:a', '256k']
  return [
    '-hide_banner', '-nostdin', '-y', '-i', input, '-map', '0:v?', '-map', '0:a:0', '-c:v', 'copy',
    '-af', loudnormFilter(m), '-ar', '48000', ...audio, ...(format === 'webm' ? [] : ['-movflags', '+faststart']), output
  ]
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
