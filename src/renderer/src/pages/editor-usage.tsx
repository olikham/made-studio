/** Plan-limit meters and the shared clock, used by the Editors page and Home. Kept apart so Home stays light. */
import { useEffect, useState } from 'react'
import NumberFlow from '@number-flow/react'
import type { EditorUsage, UsageWindow } from '@shared/types'
import { resetText } from '@shared/limits'
import { cx } from '../lib'

/** Re-render every half minute so reset countdowns stay current. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t) }, [])
  return now
}

export const SOURCE: Record<NonNullable<EditorUsage['source']>, string> = { live: 'from ChatGPT', edit: 'from the last edit', check: 'via Check' }

export function Meter({ label, window, now, editor }: { label: string; window: UsageWindow | null; now: number; editor: string }) {
  const expired = !!window?.resetsAt && window.resetsAt * 1000 <= now
  const pct = window ? Math.round(Math.min(window.used, 1) * 100) : 0
  const full = !!window && !expired && window.used >= 1
  const tone = !window || expired ? 'bg-fg-4' : full ? 'bg-bad' : window.used >= 0.8 ? 'bg-warn' : 'bg-accent'
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-fg-2">{label}</span>
        <span className={cx('tnum font-medium', !window || expired ? 'text-fg-4' : full ? 'text-bad' : 'text-fg')}>
          {window ? <><NumberFlow value={pct} suffix="%" /><span className="sr-only"> used</span></> : '—'}
        </span>
      </div>
      <div role="meter" aria-label={`${editor} ${label} limit used`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={window ? pct : undefined}
        aria-valuetext={window ? `${pct}% used` : 'Not known yet'} className="h-1.5 overflow-hidden rounded-full bg-hover">
        <div className={cx('h-full origin-left rounded-full transition-transform duration-300 ease-out-strong', tone)} style={{ transform: `scaleX(${window ? Math.min(window.used, 1) : 0})` }} />
      </div>
      <span className={cx('tnum truncate text-2xs', full ? 'text-bad' : 'text-fg-3')}>
        {!window ? 'Not read yet' : full ? `Limit reached · ${resetText(window.resetsAt, now).replace('Resets', 'resets')}` : resetText(window.resetsAt, now)}
      </span>
    </div>
  )
}

/** A plan limit as a lit ring: the arc fills as the allowance is used, the figure sits in the middle. */
export function Ring({ label, window, now, editor, size = 112 }: { label: string; window: UsageWindow | null; now: number; editor: string; size?: number }) {
  const expired = !!window?.resetsAt && window.resetsAt * 1000 <= now
  const used = window && !expired ? Math.min(window.used, 1) : 0
  const pct = window ? Math.round(Math.min(window.used, 1) * 100) : 0
  const full = !!window && !expired && window.used >= 1
  const color = !window || expired ? 'var(--fg-4)' : full ? 'var(--bad)' : window.used >= 0.8 ? 'var(--warn)' : 'var(--accent)'
  const r = size / 2 - 7, c = 2 * Math.PI * r
  return (
    <div className="flex flex-col items-center gap-2">
      <div role="meter" aria-label={`${editor} ${label} limit used`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={window ? pct : undefined}
        aria-valuetext={window ? `${pct}% used` : 'Not known yet'} className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90" aria-hidden>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line-strong)" strokeWidth={5} />
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={5} strokeLinecap="round"
            strokeDasharray={c} strokeDashoffset={c * (1 - Math.max(used, window ? 0.015 : 0))}
            style={{ filter: `drop-shadow(0 0 6px ${color})`, transition: 'stroke-dashoffset 600ms var(--ease-out-strong)' }} />
        </svg>
        <span className="absolute inset-0 flex flex-col items-center justify-center">
          <span className={cx('tnum text-[26px] leading-none font-semibold tracking-[-0.04em]', !window || expired ? 'text-fg-4' : full ? 'text-bad' : 'text-fg')}>
            {window ? <NumberFlow value={pct} suffix="%" /> : '—'}
          </span>
          <span className="mt-1 text-2xs text-fg-3">{label}</span>
        </span>
      </div>
      <span className={cx('tnum max-w-full truncate text-2xs', full ? 'text-bad' : 'text-fg-3')}>
        {!window ? 'Not read yet' : full ? `Limit reached · ${resetText(window.resetsAt, now).replace('Resets', 'resets')}` : resetText(window.resetsAt, now)}
      </span>
    </div>
  )
}

export const AURA: Record<string, string> = { claude: 'oklch(0.7 0.14 40)', codex: 'oklch(0.74 0.1 170)' }
