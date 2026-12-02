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
