import type { Editor, EditorUsage, UsageWindow } from './types'

/** When a plan-limit window resets, in words. `resetsAt` is Unix seconds; `now` is milliseconds. */
export function resetText(resetsAt: number | null, now: number): string {
  if (!resetsAt) return 'Reset time unknown'
  const s = resetsAt - now / 1000
  if (s <= 0) return 'Has reset since this was read'
  const total = Math.max(1, Math.round(s / 60))
  const h = Math.floor(total / 60)
  const m = total % 60
  if (h < 1) return `Resets in ${m}m`
  if (h < 24) return `Resets in ${h}h${m ? ` ${m}m` : ''}`
  return `Resets ${new Date(resetsAt * 1000).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}`
}

/** A window's share used now: a window that has reset since it was read counts as empty. Null if unknown. */
export function usedNow(w: UsageWindow | null, now: number): number | null {
  if (!w) return null
  if (w.resetsAt && w.resetsAt * 1000 <= now) return 0
  return Math.min(Math.max(w.used, 0), 1)
}

/** The fuller of the two windows, which is the one that stops the account first. */
export function peakUse(u: EditorUsage, now: number): number | null {
  const values = [usedNow(u.fiveHour, now), usedNow(u.week, now)].filter((v): v is number => v !== null)
  return values.length ? Math.max(...values) : null
}

/** "5h 21% · week 30%", or null when nothing has been read yet. */
export function usageSummary(u: EditorUsage, now: number): string | null {
  const part = (label: string, w: UsageWindow | null) => { const v = usedNow(w, now); return v === null ? null : `${label} ${Math.round(v * 100)}%` }
  const parts = [part('5h', u.fiveHour), part('week', u.week)].filter(Boolean)
  return parts.length ? parts.join(' · ') : null
}

export const NEAR_LIMIT = 0.9

/** The signed-in editor with the most room left, other than `current`. Unknown usage ranks after known room. */
export function roomiestEditor(editors: Editor[], current: string | null, now: number): Editor | null {
  const ranked = editors
    .filter((e) => e.signedIn && e.id !== current)
    .map((e) => ({ e, peak: peakUse(e.usage, now) }))
    .filter((x) => x.peak === null || x.peak < NEAR_LIMIT)
    .sort((a, b) => (a.peak ?? 0.75) - (b.peak ?? 0.75))
  return ranked[0]?.e ?? null
}
