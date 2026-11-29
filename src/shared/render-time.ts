/** Render time estimates. */
/**
 * Time left on a render, from its progress so far. Null until there is enough progress to judge
 * (5% and ten seconds), because early frames are slower than the rest.
 */
export function renderRemaining(progress: number, startedAt: string | null, now = Date.now()): number | null {
  if (!startedAt || progress < 5 || progress >= 100) return null
  const elapsed = (now - Date.parse(startedAt)) / 1000
  if (!(elapsed >= 10)) return null
  return Math.max(0, Math.round((elapsed * (100 - progress)) / progress))
}
export function remainingLabel(seconds: number | null): string {
  if (seconds === null) return 'Estimating time'
  if (seconds < 45) return 'Under a minute left'
  if (seconds < 90 * 60) return `About ${Math.max(1, Math.round(seconds / 60))} min left`
  return `About ${Math.round(seconds / 360) / 10} h left`
}
