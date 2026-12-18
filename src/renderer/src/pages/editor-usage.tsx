/** Plan limits as rings, and the shared clock. Used by the title bar and by the accounts in Settings. */
import { useEffect, useState } from 'react'
import NumberFlow from '@number-flow/react'
import type { EditorUsage, UsageWindow } from '@shared/types'
import { resetText } from '@shared/limits'
import { api, cx, useApp } from '../lib'

/** Re-render every half minute so reset countdowns stay current. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t) }, [])
  return now
}

export const SOURCE: Record<NonNullable<EditorUsage['source']>, string> = { live: 'from ChatGPT', edit: 'from the last edit', check: 'via Check' }

/** ChatGPT's limits cost nothing to read, so they are kept fresh while they are on screen. */
export function useFreshLimits() {
  useEffect(() => {
    const asked = new Set<string>()
    const refresh = () => {
      for (const e of useApp.getState().editors ?? []) {
        const age = e.usage.checkedAt ? Date.now() - new Date(e.usage.checkedAt).getTime() : Infinity
        if (e.provider !== 'codex' || !e.signedIn || age < 2 * 60_000 || asked.has(e.id)) continue
        asked.add(e.id)
        void api('editors.checkUsage', { id: e.id }).catch(() => null).finally(() => asked.delete(e.id))
      }
    }
    refresh()
    // The accounts may still be loading when this is first shown.
    const off = useApp.subscribe((now, before) => { if (now.editors && !before.editors) refresh() })
    const t = setInterval(refresh, 5 * 60_000)
    return () => { off(); clearInterval(t) }
  }, [])
}

/** A plan limit as a lit ring: the arc fills as the allowance is used, the figure sits in the middle. */
export function Ring({ label, window, now, editor, size = 112, read }: {
  label: string; window: UsageWindow | null; now: number; editor: string; size?: number; /** Where the figure is from. It shows on hover, with when the limit starts again. */ read: string
}) {
  const expired = !!window?.resetsAt && window.resetsAt * 1000 <= now
  const used = window && !expired ? Math.min(window.used, 1) : 0
  const pct = window ? Math.round(Math.min(window.used, 1) * 100) : 0
  const full = !!window && !expired && window.used >= 1
  const color = !window || expired ? 'var(--fg-4)' : full ? 'var(--bad)' : window.used >= 0.8 ? 'var(--warn)' : 'var(--accent)'
  const r = size / 2 - 7, c = 2 * Math.PI * r
  return (
    <div className="flex flex-col items-center gap-2" title={[window ? resetText(window.resetsAt, now) : 'Not read yet', read].filter(Boolean).join(' · ')}>
      <div role="meter" aria-label={`${editor} ${label} limit used`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={window ? pct : undefined}
        aria-valuetext={window ? `${pct}% used` : 'Not known yet'} className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90" aria-hidden>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line-strong)" strokeWidth={5} />
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={5} strokeLinecap="round"
            strokeDasharray={c} strokeDashoffset={c * (1 - Math.max(used, window ? 0.015 : 0))}
            style={{ filter: `drop-shadow(0 0 6px ${color})`, transition: 'stroke-dashoffset 600ms var(--ease-out-strong)' }} />
        </svg>
        <span className="absolute inset-0 flex flex-col items-center justify-center">
          <span style={{ fontSize: Math.round(size * 0.23) }} className={cx('tnum leading-none font-semibold tracking-[-0.04em]', !window || expired ? 'text-fg-4' : full ? 'text-bad' : 'text-fg')}>
            {window ? <NumberFlow value={pct} suffix="%" /> : '—'}
          </span>
          <span className={cx('text-fg-3', size < 90 ? 'text-[10px]' : 'mt-1 text-2xs')}>{label}</span>
        </span>
      </div>
      {full && <span className="tnum max-w-full truncate text-2xs text-bad">{resetText(window.resetsAt, now)}</span>}
    </div>
  )
}

export const AURA: Record<string, string> = { claude: 'oklch(0.7 0.14 40)', codex: 'oklch(0.74 0.1 170)' }
