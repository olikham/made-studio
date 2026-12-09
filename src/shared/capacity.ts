/**
 * Capacity before you say yes (W7). Pure: what a kind of video usually takes, how the booked work
 * spreads over the coming weeks, and where a new job would land. It informs; it never blocks.
 */

/** Hours a job is assumed to take until three finished jobs of its kind have been measured. */
export const DEFAULT_JOB_HOURS = 8
export const MIN_SAMPLES = 3
export const SAMPLE_SIZE = 10
export const LOAD_WEEKS = 6

/** One finished job's measured effort. */
export interface JobSample { type: string; finishedAt: string; minutes: number; agentMs: number }
/** Work already booked. */
export interface BookedJob { id: string; name: string; type: string; deadline: string; loggedMinutes: number }
export interface Typical { hours: number; samples: number; measured: boolean }
export interface WeekLoad { week: string; hours: number; capacity: number; over: boolean; jobs: { id: string; name: string; hours: number }[] }

const round1 = (n: number) => Math.round(n * 10) / 10
const DAY = 86_400_000
const t = (d: string) => Date.parse(`${d}T00:00:00Z`)
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const isWorkday = (ms: number) => { const d = new Date(ms).getUTCDay(); return d !== 0 && d !== 6 }

/** The Monday of a date's week. */
export function weekOf(date: string): string {
  const ms = t(date)
  const day = (new Date(ms).getUTCDay() + 6) % 7
  return iso(ms - day * DAY)
}

export function median(values: number[]): number {
  if (!values.length) return 0
  const s = [...values].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/**
 * The effort of one job: the hours logged, or the editors' working time when nothing was logged
 * (someone watched and reviewed every agent turn).
 */
export const sampleHours = (s: JobSample) => (s.minutes > 0 ? s.minutes / 60 : s.agentMs / 3_600_000)

/** Median of the last ten measured jobs of this type ('' = any type); the default below three. */
export function typicalHours(samples: JobSample[], type: string, fallback = DEFAULT_JOB_HOURS): Typical {
  const key = type.trim().toLowerCase()
  const usable = samples.filter((s) => sampleHours(s) > 0 && (!key || s.type.trim().toLowerCase() === key))
    .sort((a, b) => b.finishedAt.localeCompare(a.finishedAt)).slice(0, SAMPLE_SIZE)
  if (usable.length < MIN_SAMPLES) return { hours: fallback, samples: usable.length, measured: false }
  return { hours: round1(median(usable.map(sampleHours))), samples: usable.length, measured: true }
}

/** Working days from `from` to `to` inclusive; the single nearest working day when there are none. */
export function workdays(from: string, to: string): string[] {
  const out: string[] = []
  for (let ms = t(from); ms <= t(to); ms += DAY) if (isWorkday(ms)) out.push(iso(ms))
  if (out.length) return out
  let ms = Math.max(t(from), t(to))
  while (!isWorkday(ms)) ms += DAY
  return [iso(ms)]
}

/** Hours spread evenly over the working days from today to the deadline (an overdue job sits on today). */
export function spread(hours: number, today: string, deadline: string): Map<string, number> {
  const days = workdays(today, deadline && deadline >= today ? deadline : today)
  const per = hours / days.length
  return new Map(days.map((d) => [d, per]))
}

/** Booked hours per week for the next weeks against the weekly hours. */
export function weekLoads(jobs: { id: string; name: string; hours: number; deadline: string }[], today: string, weeklyHours: number, weeks = LOAD_WEEKS): WeekLoad[] {
  const first = t(weekOf(today))
  const out: WeekLoad[] = Array.from({ length: weeks }, (_, i) => ({ week: iso(first + i * 7 * DAY), hours: 0, capacity: weeklyHours, over: false, jobs: [] }))
  // This week only has the days that are left in it.
  const left = workdays(today, iso(first + 4 * DAY)).filter((d) => d >= today).length
  out[0].capacity = round1((weeklyHours * Math.min(5, left)) / 5)
  for (const job of jobs) {
    if (job.hours <= 0) continue
    const perWeek = new Map<string, number>()
    for (const [day, h] of spread(job.hours, today, job.deadline)) perWeek.set(weekOf(day), (perWeek.get(weekOf(day)) ?? 0) + h)
    for (const [week, h] of perWeek) {
      const w = out.find((x) => x.week === week)
      if (!w) continue
      w.hours += h
      w.jobs.push({ id: job.id, name: job.name, hours: round1(h) })
    }
  }
  for (const w of out) { w.hours = round1(w.hours); w.over = w.hours > w.capacity + 0.05 }
  return out
}

/** Hours still to do on booked work: its typical effort less what has been logged. */
export function bookedHours(jobs: BookedJob[], samples: JobSample[], fallback = DEFAULT_JOB_HOURS) {
  return jobs.filter((j) => j.deadline).map((j) => ({
    id: j.id, name: j.name, deadline: j.deadline,
    hours: round1(Math.max(0, typicalHours(samples, j.type, fallback).hours - j.loggedMinutes / 60))
  }))
}

export interface Landing {
  hours: number
  typical: Typical
  deadline: string
  /** The coming weeks with the job added, spread evenly to its deadline. */
  weeks: WeekLoad[]
  /** Free hours between today and the deadline, after the booked work. */
  free: number
  fits: boolean
  /** Weeks the job touches that go over (only when it does not fit). */
  over: string[]
  /** The earliest deadline with enough free hours; '' when nothing in 12 weeks fits or it already fits. */
  suggested: string
}

/** Free hours per working day from today, after booked work spread to its deadlines. */
export function freeByDay(booked: { hours: number; deadline: string }[], today: string, weeklyHours: number, days = 84): [string, number][] {
  const used = new Map<string, number>()
  for (const job of booked) for (const [d, h] of spread(job.hours, today, job.deadline)) used.set(d, (used.get(d) ?? 0) + h)
  const daily = weeklyHours / 5
  return workdays(today, iso(t(today) + days * DAY)).map((d) => [d, Math.max(0, daily - (used.get(d) ?? 0))])
}

/** Where a new job of `hours` due on `deadline` lands, and the earliest deadline that fits. */
export function landing(booked: { id: string; name: string; hours: number; deadline: string }[], job: { name: string; hours: number; deadline: string; typical: Typical }, today: string, weeklyHours: number): Landing {
  const deadline = job.deadline && job.deadline >= today ? job.deadline : today
  const free = freeByDay(booked, today, weeklyHours)
  const freeUntil = round1(free.filter(([d]) => d <= deadline).reduce((n, [, h]) => n + h, 0))
  const fits = freeUntil + 0.05 >= job.hours
  const weeks = weekLoads([...booked, { id: 'new', name: job.name, hours: job.hours, deadline }], today, weeklyHours)
  let suggested = ''
  if (!fits) {
    let sum = 0
    for (const [d, h] of free) { sum += h; if (sum + 0.05 >= job.hours) { suggested = d; break } }
  }
  return {
    hours: job.hours, typical: job.typical, deadline, weeks, free: freeUntil, fits,
    over: fits ? [] : weeks.filter((w) => w.over && w.jobs.some((j) => j.id === 'new')).map((w) => w.week), suggested
  }
}
