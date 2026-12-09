/** Capacity before you say yes (W7): the coming weeks' load, and where a new job would land. */
import { useEffect, useState } from 'react'
import { AlertTriangle, CircleCheck } from 'lucide-react'
import type { Landing, WeekLoad } from '@shared/capacity'
import { api, attempt, cx, useApp } from '../lib'

const weekLabel = (week: string) => new Date(`${week}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
export const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const hrs = (n: number) => `${Math.round(n * 10) / 10}h`

/** Bars for the next six weeks: booked hours against the weekly hours. */
export function WeekBars({ weeks, highlight }: { weeks: WeekLoad[]; highlight?: string }) {
  const top = Math.max(...weeks.map((w) => Math.max(w.hours, w.capacity)), 1)
  return (
    <ol className="grid grid-cols-6 gap-2" aria-label="Booked hours by week">
      {weeks.map((w) => {
        const mine = highlight ? w.jobs.find((j) => j.id === highlight)?.hours ?? 0 : 0
        return (
          <li key={w.week} className="flex min-w-0 flex-col gap-1" data-week={w.week} data-over={w.over || undefined}
            title={`Week of ${weekLabel(w.week)}: ${hrs(w.hours)} of ${hrs(w.capacity)}${w.jobs.length ? `\n${w.jobs.map((j) => `${j.name} ${hrs(j.hours)}`).join('\n')}` : ''}`}>
            <span className="relative h-16 overflow-hidden rounded-md border border-line bg-raised/40">
              <span aria-hidden className="absolute inset-x-0 border-t border-dashed border-fg-4/60" style={{ bottom: `${(w.capacity / top) * 100}%` }} />
              <span aria-hidden className={cx('absolute inset-x-0 bottom-0', w.over ? 'bg-warn/50' : 'bg-accent/40')} style={{ height: `${(Math.min(w.hours, top) / top) * 100}%` }} />
              {mine > 0 && <span aria-hidden className={cx('absolute inset-x-0 bottom-0 border-t-2', w.over ? 'border-warn bg-warn/30' : 'border-accent bg-accent/30')} style={{ height: `${(mine / top) * 100}%` }} />}
            </span>
            <span className={cx('tnum truncate text-2xs', w.over ? 'text-warn' : 'text-fg-3')}>{hrs(w.hours)} / {hrs(w.capacity)}</span>
            <span className="truncate text-2xs text-fg-4">{weekLabel(w.week)}</span>
          </li>
        )
      })}
    </ol>
  )
}

/** The coming weeks for Home and Finances. Refreshes when projects or time records change. */
export function Capacity() {
  const projects = useApp((s) => s.projects)
  const weekly = useApp((s) => s.settings?.weeklyHours)
  const [weeks, setWeeks] = useState<WeekLoad[] | null>(null)
  useEffect(() => {
    const load = () => void attempt(() => api('capacity.weeks')).then((x) => x && setWeeks(x))
    load()
    const on = (e: Event) => { if ((e as CustomEvent).detail === 'time') load() }
    window.addEventListener('studio:records', on)
    return () => window.removeEventListener('studio:records', on)
  }, [projects, weekly])
  if (!weeks) return null
  const over = weeks.filter((w) => w.over).length
  return (
    <div className="flex flex-col gap-2" data-testid="capacity">
      <WeekBars weeks={weeks} />
      <p className="text-2xs text-fg-3">{over ? `${over} ${over === 1 ? 'week goes' : 'weeks go'} over your ${weekly} hours.` : `Booked work fits your ${weekly} hours a week.`} Each job counts what its kind usually takes, less the time logged, spread to its deadline.</p>
    </div>
  )
}

/** Where a new job lands. Shown before saying yes; it warns, never blocks. */
export function LandingNote({ name, type, deadline, onSuggest }: { name: string; type: string; deadline: string; onSuggest?: (date: string) => void }) {
  const [l, setL] = useState<Landing | null>(null)
  useEffect(() => {
    let live = true
    void attempt(() => api('capacity.landing', { name, type, deadline })).then((x) => live && x && setL(x))
    return () => { live = false }
  }, [name, type, deadline])
  if (!l) return null
  const basis = l.typical.measured ? `the median of your last ${l.typical.samples}${type ? ` ${type}` : ''} jobs` : `a starting guess until three${type ? ` ${type}` : ''} jobs are measured`
  return (
    <div className={cx('flex flex-col gap-2 rounded-md border px-3 py-2.5', l.fits ? 'border-line' : 'border-warn/40 bg-warn/5')} data-testid="landing" data-fits={l.fits}>
      <p className="flex items-start gap-2 text-xs">
        {l.fits ? <CircleCheck size={14} className="mt-px shrink-0 text-ok" /> : <AlertTriangle size={14} className="mt-px shrink-0 text-warn" />}
        <span>
          About {hrs(l.hours)} ({basis}), due {dayLabel(l.deadline)}.{' '}
          {l.fits ? `It fits: ${hrs(l.free)} free before then.` : `Only ${hrs(l.free)} free before then, so it would push you over.`}
          {!l.fits && (l.suggested
            ? <> Earliest deadline that fits: <b data-testid="suggested">{dayLabel(l.suggested)}</b>.</>
            : ' Nothing in the next twelve weeks has room.')}
        </span>
      </p>
      <WeekBars weeks={l.weeks} highlight="new" />
      {!l.fits && l.suggested && onSuggest && <button type="button" className="self-start text-2xs text-accent hover:underline" onClick={() => onSuggest(l.suggested)}>Use {dayLabel(l.suggested)}</button>}
    </div>
  )
}
