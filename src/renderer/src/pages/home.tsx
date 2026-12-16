import { lazy, Suspense, useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { ArrowRight, Bot, CalendarClock, CircleCheck, Clapperboard, Film, ImageOff, Network, Palette, Plus, Upload, Zap, type LucideIcon } from 'lucide-react'
import type { Reminder } from '@shared/business'
import type { Style } from '@shared/style'
import type { Project } from '@shared/types'
import { keyLabel } from '@shared/shortcuts'
import { ago, api, attempt, cx, daysUntil, deadlineText, useApp, useBusiness, useShortcuts, type Page as PageId } from '../lib'
import { Button, Cover, Empty, Kbd, Progress, Status } from '../ui'
import { importFootage } from './actions'
import { useAssets } from './assets'
import { shortDate, useRecords } from './business-ui'
import { ResultsDialog } from './results'
import { Capacity } from './capacity'
import { AURA, Meter, useNow } from './editor-usage'
import { Monogram } from '../editors'

// The 3D constellation and its physics load after Home has drawn.
const Constellation = lazy(() => import('../constellation').then((m) => ({ default: m.Constellation })))

/** A titled group on Home: a serif heading above a frosted panel. */
function Group({ title, count, action, children, bare }: { title: string; count?: number; action?: ReactNode; children: ReactNode; bare?: boolean }) {
  return (
    <section className="min-w-0">
      <header className="mb-3.5 flex items-end gap-3">
        <h2 className="text-[17px] leading-none font-semibold tracking-[-0.015em]">{title}{count !== undefined && <span className="tnum ml-2.5 inline-flex h-5 -translate-y-px items-center rounded-full border border-line-strong bg-raised/60 px-1.5 align-middle font-sans text-2xs text-fg-3">{count}</span>}</h2>
        <span className="flex-1" />{action}
      </header>
      {bare ? children : <div className="overflow-hidden rounded-2xl glass ">{children}</div>}
    </section>
  )
}
const More = ({ page, label = 'Open' }: { page: PageId; label?: string }) => (
  <button type="button" className="group inline-flex items-center gap-1 rounded-full border border-[var(--glass-edge)] bg-[var(--glass)] px-2.5 py-1 text-xs text-fg-2 backdrop-blur-md transition-colors duration-100 hover:text-accent" onClick={() => useApp.getState().go(page)}>
    {label}<ArrowRight size={12} className="transition-transform duration-150 ease-out-strong group-hover:translate-x-0.5" />
  </button>
)
const row = 'w-full border-b border-line text-left transition-colors duration-150 last:border-0 hover:bg-[linear-gradient(90deg,color-mix(in_oklab,var(--accent)_9%,transparent),transparent_70%)]'

/** One number about the studio, set large, that opens the page behind it. */
function Stat({ icon: Icon, value, label, note, page, hot }: { icon: LucideIcon; value: number | string; label: string; note: string; page: PageId; hot?: boolean }) {
  return (
    <button type="button" onClick={() => useApp.getState().go(page)}
      className="lit-hover group flex min-w-0 flex-col rounded-2xl glass p-5 text-left">
      <span className="flex items-center gap-2 text-xs text-fg-3">
        <span className={cx('flex size-7 items-center justify-center rounded-lg border', hot ? 'border-accent/40 bg-accent-soft text-accent' : 'border-line-strong bg-hover/50 text-fg-3')}><Icon size={14} /></span>
        {label}
        <ArrowRight size={12} className="ml-auto opacity-0 transition-[opacity,transform] duration-150 group-hover:translate-x-0.5 group-hover:opacity-100" />
      </span>
      <span className={cx('tnum mt-4 text-[46px] leading-none font-semibold tracking-[-0.045em]', hot && 'text-accent drop-shadow-[0_0_18px_color-mix(in_oklab,var(--accent)_55%,transparent)]')}>{value}</span>
      <span className="mt-2 truncate text-xs text-fg-3">{note}</span>
    </button>
  )
}

/** The project's own frame shape, filled with its first picture when it has one. */
function Frame({ project, still, className }: { project: Project; still?: string | null; className?: string }) {
  const wide = project.width >= project.height
  return (
    <div className={cx('flex items-center justify-center overflow-hidden rounded-md bg-stage', className)}>
      <div className="relative flex items-center justify-center overflow-hidden rounded-[3px] border border-line-strong bg-panel"
        style={{ aspectRatio: `${project.width}/${project.height}`, ...(wide ? { width: '78%' } : { height: '84%' }) }}>
        {still ? <img src={still} alt="" className="absolute inset-0 size-full object-cover" />
          : <span className="tnum text-2xs text-fg-4">{project.width}×{project.height}</span>}
      </div>
    </div>
  )
}

function Continue({ project }: { project: Project }) {
  const sc = useShortcuts()
  const business = useBusiness()
  const { assets } = useAssets(project.id)
  const still = assets?.find((a) => a.thumbUrl && !a.missing)?.thumbUrl
  const due = deadlineText(project.deadline)
  const open = () => useApp.getState().go('workspace', project.id)
  return (
    <section aria-label="Pick up where you left off" className="group/c relative isolate grid min-h-[320px] overflow-hidden rounded-[28px] glass lg:grid-cols-[minmax(0,1fr)_30rem]">
      {/* The project's own picture, blown up and blurred, lights the card like a screen in a dark room. */}
      <div aria-hidden className="absolute inset-0 -z-10">
        {still ? <img src={still} alt="" className="size-full scale-125 object-cover opacity-35 blur-3xl saturate-150" /> : null}
        <div className="absolute inset-0" style={{ background: 'radial-gradient(60% 90% at 82% 50%, color-mix(in oklab, var(--accent) 20%, transparent), transparent 70%), radial-gradient(40% 70% at 0% 100%, var(--ambient-b), transparent 70%)' }} />
        <div className="absolute inset-0 opacity-50 [mask-image:radial-gradient(70%_100%_at_80%_50%,black,transparent)]" style={{ backgroundImage: 'radial-gradient(oklch(1 0 0 / 14%) 1px, transparent 1px)', backgroundSize: '18px 18px' }} />
      </div>
      <div className="flex min-w-0 flex-col p-9">
        <p className="flex items-center gap-2 text-xs font-medium tracking-[0.08em] text-accent uppercase">
          <span className="relative flex size-2"><span className="absolute inset-0 animate-ping rounded-full bg-accent opacity-60" /><span className="relative size-2 rounded-full bg-accent" /></span>
          Pick up where you left off
        </p>
        <p className="mt-4 truncate font-display text-[64px] leading-[0.9] tracking-[-0.02em]">{project.name}</p>
        <p className="mt-2 truncate text-[15px] text-fg-3">{[business && (project.client || 'No client'), project.type, `${project.width}×${project.height}`].filter(Boolean).join(' · ')}</p>
        <dl className="mt-6 flex flex-wrap gap-2 text-xs">
          {[['Status', <Status key="s" status={project.status} />], ...(business || project.deadline ? [['Deadline', <span key="d" className={cx('tnum', due.tone || 'text-fg-2')}>{due.text}</span>]] : []), ['Edited', <span key="e" className="text-fg-2">{ago(project.updatedAt)}</span>]].map(([k, v]) => (
            <div key={k as string} className="flex items-center gap-2 rounded-full border border-line-strong bg-chrome/40 px-3 py-1.5 backdrop-blur-sm"><dt className="text-fg-4">{k}</dt><dd>{v}</dd></div>
          ))}
        </dl>
        <div className="mt-auto flex flex-wrap gap-2 pt-8">
          <Button variant="primary" size="lg" icon={Clapperboard} className="halo" onClick={open}>Continue {project.name}<Kbd>{keyLabel(sc.editor)}</Kbd></Button>
          <Button size="lg" icon={Upload} onClick={() => void importFootage(project.id)}>Import footage</Button>
        </div>
      </div>
      {/* The video itself, standing on a lit floor and turned slightly toward you; it faces you on hover. */}
      <button type="button" onClick={open} aria-label={`Open ${project.name}`} className="relative hidden items-center justify-center [perspective:1200px] lg:flex">
        <div aria-hidden className="absolute bottom-6 left-1/2 h-16 w-[70%] -translate-x-1/2 rounded-[100%] bg-accent/25 blur-2xl" />
        <div className="relative h-[250px] transition-transform duration-700 ease-out-strong [transform:rotateY(-16deg)_rotateX(5deg)] group-hover/c:[transform:rotateY(0deg)_rotateX(0deg)_scale(1.03)]"
          style={{ aspectRatio: `${project.width}/${project.height}`, maxWidth: '24rem' }}>
          <div className="absolute inset-0 overflow-hidden rounded-xl border border-accent/30 bg-stage shadow-[0_0_0_1px_oklch(1_0_0/6%),0_30px_80px_-20px_var(--accent),0_0_120px_-40px_var(--accent)]">
            {still ? <img src={still} alt="" className="size-full object-cover" />
              : <div className="flex size-full flex-col items-center justify-center gap-2 bg-[linear-gradient(160deg,color-mix(in_oklab,var(--accent)_14%,var(--stage)),var(--stage)_60%)]">
                  <Clapperboard size={26} strokeWidth={1.3} className="text-accent/80" /><span className="tnum text-2xs text-fg-4">{project.width}×{project.height}</span>
                </div>}
            <div className="absolute inset-0 bg-[linear-gradient(115deg,oklch(1_0_0/12%),transparent_35%)]" />
          </div>
        </div>
      </button>
    </section>
  )
}

function ProjectRow({ project, note }: { project: Project; note?: string }) {
  const due = deadlineText(project.deadline)
  const wide = project.width >= project.height
  return (
    <button type="button" onClick={() => useApp.getState().go('workspace', project.id)}
      className={cx(row, 'group grid h-16 grid-cols-[2.25rem_minmax(0,1fr)_8.5rem_6.5rem] items-center gap-4 px-5')}>
      <span aria-hidden className="flex h-9 items-center justify-center">
        <span className="rounded-[4px] border border-accent/35 bg-[linear-gradient(160deg,color-mix(in_oklab,var(--accent)_25%,transparent),transparent)] transition-shadow duration-200 group-hover:shadow-[0_0_14px_-2px_var(--accent)]"
          style={wide ? { width: 34, aspectRatio: `${project.width}/${project.height}` } : { height: 34, aspectRatio: `${project.width}/${project.height}` }} />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[14px] font-medium">{project.name}</span>
        <span className="block truncate text-xs text-fg-3">{note ?? (project.client || 'No client')}</span>
      </span>
      <Status status={project.status} />
      <span className={cx('tnum text-right text-xs', due.tone || 'text-fg-3')}>{due.text}</span>
    </button>
  )
}

const REMINDER_PAGE: Record<Reminder['kind'], PageId> = { deadline: 'workspace', invoice: 'finances', opportunity: 'opportunities', prospect: 'outreach', results: 'portfolio' }
const REMINDER_LABEL: Record<Reminder['kind'], string> = { deadline: 'Deadline', invoice: 'Invoice', opportunity: 'Listing', prospect: 'Outreach', results: 'Results' }

function ReminderRow({ r, onResults }: { r: Reminder; onResults: (r: Reminder) => void }) {
  const open = () => {
    if (r.kind === 'results') return onResults(r)
    if (r.kind === 'deadline') return useApp.getState().go('workspace', r.id)
    if (r.kind !== 'invoice') useApp.setState({ focus: r.id })
    useApp.getState().go(REMINDER_PAGE[r.kind])
  }
  return (
    <button type="button" onClick={open} data-reminder={r.kind} className={cx(row, 'grid h-14 grid-cols-[5rem_minmax(0,1fr)_minmax(0,0.8fr)_4.5rem] items-center gap-4 px-5')}>
      <span className={cx('w-fit rounded-full border px-2 py-0.5 text-2xs', r.overdue ? 'border-bad/40 text-bad' : 'border-accent/30 text-accent')}>{REMINDER_LABEL[r.kind]}</span>
      <span className="truncate font-medium">{r.title}</span>
      <span className="truncate text-xs text-fg-3">{r.detail}</span>
      <span className={cx('tnum text-right text-xs', r.overdue ? 'text-bad' : 'text-fg-2')}>{r.overdue ? 'Overdue' : shortDate(r.date) || 'Soon'}</span>
    </button>
  )
}

/** A style shown by its examples: up to three frames side by side. */
function StyleTile({ style }: { style: Style }) {
  const shown = style.examples.slice(0, 3)
  return (
    <button type="button" onClick={() => { useApp.setState({ focus: style.id }); useApp.getState().go('styles') }}
      onMouseEnter={(ev) => ev.currentTarget.querySelectorAll('video').forEach((v) => void v.play().catch(() => null))}
      onMouseLeave={(ev) => ev.currentTarget.querySelectorAll('video').forEach((v) => v.pause())}
      className="lit-hover group flex min-w-0 flex-col overflow-hidden rounded-2xl glass text-left">
      {shown.length === 0 ? (
        <Cover name={style.name} className="h-36"><span className="relative font-display text-[64px] leading-none text-white/80 transition-transform duration-500 ease-out-strong group-hover:scale-110">{style.name.slice(0, 1)}</span></Cover>
      ) : <span className="grid h-36 grid-cols-3 gap-px bg-line">
        {[0, 1, 2].map((i) => {
          const e = shown[i]
          return (
            <span key={i} className="relative flex items-center justify-center overflow-hidden bg-stage text-fg-4">
              {e?.kind === 'image' && e.url ? <img src={e.url} alt="" className="absolute inset-0 size-full object-cover transition-transform duration-500 ease-out-strong group-hover:scale-105" />
                : e?.kind === 'video' && e.url ? <video src={`${e.url}#t=0.5`} muted loop playsInline preload="metadata" aria-hidden className="absolute inset-0 size-full object-cover transition-transform duration-500 ease-out-strong group-hover:scale-105" />
                : e?.kind === 'missing' ? <ImageOff size={14} />
                : i === 0 ? <Palette size={14} /> : null}
            </span>
          )
        })}
      </span>}
      <span className="flex items-center gap-2 px-4 py-3">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold tracking-[-0.01em]">{style.name}</span>
          <span className="block truncate text-2xs text-fg-3">{style.summary || 'No summary yet'}</span>
        </span>
        <span className="tnum shrink-0 text-2xs text-fg-4">{style.examples.length}</span>
      </span>
    </button>
  )
}

const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening' }

/** A turning sky of everything saved, with the greeting set over it. */
function Hero({ summary }: { summary: string | null }) {
  const business = useBusiness()
  return (
    <header className="relative isolate h-[500px] overflow-hidden [mask-image:linear-gradient(to_bottom,black_62%,transparent_98%)]">
      {/* The rim of a planet with light rising behind it, under the turning sky. */}
      <div aria-hidden className="horizon rise absolute top-[80%] left-[8%] aspect-square w-[130%] rounded-full" style={{ '--i': 2 } as CSSProperties} />
      <Suspense fallback={null}><Constellation className="absolute inset-y-0 right-0 left-[26%]" /></Suspense>
      {[[62, 6, 7, 0.5], [84, 2, 9, 3.2], [48, 14, 11, 6], [96, 22, 8, 8.5]].map(([left, top, dur, delay], i) => (
        <span key={i} aria-hidden className="meteor" style={{ left: `${left}%`, top: `${top}%`, '--dur': `${dur}s`, '--delay': `${delay}s` } as CSSProperties} />
      ))}
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-r from-chrome/70 via-chrome/20 to-transparent to-55%" />
      <div className="pointer-events-none relative mx-auto flex h-full max-w-[1200px] flex-col justify-end px-8 pb-28">
        <p className="rise text-xs font-medium tracking-[0.08em] text-fg-3 uppercase">{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <h1 aria-label={greeting()} className="mt-3 font-display text-[92px] leading-[0.88] tracking-[-0.02em]">
          <span aria-hidden>{[...greeting().split(' ')[0]].map((ch, i) => <span key={i} className="letter-in" style={{ '--i': i, '--d': '150ms' } as CSSProperties}>{ch}</span>)}</span>{' '}
          <em aria-hidden className="letter-in pr-2" style={{ '--i': 6, '--d': '200ms' } as CSSProperties}><span className="shimmer">{greeting().split(' ')[1]}</span></em>
        </h1>
        {summary && <p className="rise mt-4 max-w-md text-[15px] text-fg-2" style={{ '--i': 5 } as CSSProperties}>{summary}</p>}
        <div className="rise pointer-events-auto mt-6 flex gap-2" style={{ '--i': 6 } as CSSProperties}>
          <Button variant="primary" size="lg" icon={Plus} className="halo" onClick={() => useApp.setState({ newProject: true })}>Create a video</Button>
          {business && <Button size="lg" variant="ghost" icon={Network} onClick={() => useApp.getState().go('graph')}>Open the graph</Button>}
        </div>
      </div>
    </header>
  )
}

function Styles() {
  const styles = useRecords('styles').items
  return (
    <Group title="Styles" count={styles?.length} bare action={<More page="styles" label={styles?.length ? 'All styles' : 'Make one'} />}>
      {styles?.length ? (
        <div className={cx('grid gap-3', styles.length > 1 && 'grid-cols-2')}>{styles.slice(0, 4).map((st) => <StyleTile key={st.id} style={st} />)}</div>
      ) : styles && (
        <div className="rounded-lg border border-dashed border-line-strong px-4 py-5 text-xs text-fg-3">Save how you like videos cut, with example edits, and every editor follows it.</div>
      )}
    </Group>
  )
}

function Editors() {
  const { projects, editors } = useApp()
  const now = useNow()
  return (
    <Group title="Editors" count={editors?.length} action={<More page="editors" label="Manage" />}>
      {editors?.length ? editors.map((e) => (
        <button key={e.id} type="button" onClick={() => useApp.getState().go('editors')} className={cx(row, 'relative isolate grid grid-cols-[minmax(0,1fr)_8rem] items-center gap-4 px-5 py-4')}>
          <span aria-hidden className="absolute inset-y-0 left-0 -z-10 w-40" style={{ background: `radial-gradient(80% 90% at 0% 50%, color-mix(in oklab, ${AURA[e.provider] ?? 'var(--accent)'} ${e.signedIn ? 16 : 5}%, transparent), transparent)` }} />
          <span className="flex min-w-0 items-center gap-3.5">
            <span className={cx('relative shrink-0 rounded-full', e.working.length > 0 && 'lit')} style={{ filter: `drop-shadow(0 0 8px color-mix(in oklab, ${AURA[e.provider] ?? 'var(--accent)'} 45%, transparent))` }}>
              <Monogram editor={e} size={36} />
              <span className={cx('absolute -right-px -bottom-px size-2.5 rounded-full ring-2 ring-panel', !e.signedIn ? 'bg-fg-4' : e.working.length ? 'bg-accent' : 'bg-ok')} />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-semibold tracking-[-0.01em]">{e.name}</span>
              <span className="block truncate text-2xs text-fg-3">
                {!e.signedIn ? 'Not signed in' : e.working.length ? `Editing ${projects.find((p) => p.id === e.working[0])?.name ?? 'a project'}` : 'Ready'}
              </span>
            </span>
          </span>
          {e.signedIn ? <Meter label="5 hours" window={e.usage.fiveHour} now={now} editor={e.name} /> : <span />}
        </button>
      )) : editors && (
        <Empty icon={Bot} title="No editors yet" action={<Button icon={Plus} onClick={() => useApp.setState({ editorsDialog: true })}>Add an editor</Button>}>
          An editor is one Claude or ChatGPT account that does the editing.
        </Empty>
      )}
    </Group>
  )
}

function Renders() {
  const renders = useApp((s) => s.renders)
  const running = renders.filter((r) => r.status === 'rendering' || r.status === 'queued')
  const recent = renders.filter((r) => r.status !== 'rendering' && r.status !== 'queued').slice(0, Math.max(0, 3 - running.length))
  if (!running.length && !recent.length) return null
  return (
    <Group title="Renders" action={<More page="renders" />}>
      {[...running, ...recent].map((r) => (
        <button key={r.id} type="button" onClick={() => useApp.getState().go('renders')} className={cx(row, 'flex flex-col gap-1.5 px-4 py-2.5')}>
          <span className="flex items-center gap-3">
            <span className="min-w-0 flex-1 truncate">{r.projectName}</span>
            <span className={cx('tnum text-xs', r.status === 'failed' ? 'text-bad' : r.status === 'completed' ? 'text-ok' : 'text-fg-3')}>
              {r.status === 'rendering' ? `${Math.round(r.progress)}%` : r.status === 'completed' ? 'Done' : r.status === 'queued' ? 'Waiting' : r.status === 'failed' ? 'Failed' : 'Cancelled'}
            </span>
            <span className="w-16 text-right text-2xs text-fg-4">{ago(r.createdAt)}</span>
          </span>
          {r.status === 'rendering' && <Progress value={r.progress} label={`Render progress for ${r.projectName}`} />}
        </button>
      ))}
    </Group>
  )
}

/** A recent project as its first picture, with when it is due or was last edited. */
function RecentTile({ project }: { project: Project }) {
  const { assets } = useAssets(project.id)
  const due = deadlineText(project.deadline), open = !['delivered', 'archived'].includes(project.status)
  return (
    <button type="button" onClick={() => useApp.getState().go('workspace', project.id)} className="lit-hover flex min-w-0 flex-col overflow-hidden rounded-2xl glass text-left">
      <Frame project={project} still={assets?.find((a) => a.thumbUrl && !a.missing)?.thumbUrl} className="h-36 w-full rounded-none" />
      <span className="block w-full px-4 py-3">
        <span className="block truncate text-[14px] font-medium">{project.name}</span>
        <span className={cx('tnum block truncate text-xs', project.deadline && open ? due.tone : 'text-fg-3')}>{project.deadline && open ? due.text : ago(project.updatedAt)}</span>
      </span>
    </button>
  )
}

/** Home with business off: the videos, the styles they follow, and who is making them. */
function EditingHome() {
  const projects = useApp((s) => s.projects)
  const [last, ...rest] = projects.filter((p) => p.status !== 'archived')
  const days = projects.filter((p) => !['delivered', 'archived'].includes(p.status)).map((p) => daysUntil(p.deadline) ?? 99)
  const due = days.filter((d) => d >= 0 && d <= 7).length, late = days.filter((d) => d < 0).length
  const count = (n: number, what: string) => (n ? `${n} video${n === 1 ? '' : 's'} ${what}.` : '')
  return (
    <div className="h-full overflow-auto">
      <Hero summary={[count(late, 'overdue'), count(due, 'due this week')].filter(Boolean).join(' ') || null} />
      <div className="relative z-10 mx-auto -mt-20 flex max-w-[1200px] flex-col gap-12 px-8 pb-16">
        {last && <div className="rise" style={{ '--i': 6 } as CSSProperties}><Continue project={last} /></div>}
        {rest.length > 0 && (
          <div className="rise" style={{ '--i': 7 } as CSSProperties}>
            <Group title="Recent projects" bare action={<More page="projects" label="All projects" />}>
              <div className="grid grid-cols-4 gap-3">{rest.slice(0, 4).map((p) => <RecentTile key={p.id} project={p} />)}</div>
            </Group>
          </div>
        )}
        <div className="rise grid grid-cols-2 items-start gap-9" style={{ '--i': 8 } as CSSProperties}>
          <Styles />
          <div className="flex min-w-0 flex-col gap-9"><Editors /><Renders /></div>
        </div>
      </div>
    </div>
  )
}

export const Home = () => (useBusiness() ? <BusinessHome /> : <EditingHome />)

function BusinessHome() {
  const { projects, editors } = useApp()
  const payments = useRecords('payments').items ?? []
  const invoices = useRecords('invoices').items ?? []
  const opportunities = useRecords('opportunities').items ?? []
  const [reminders, setReminders] = useState<Reminder[]>([])
  const [recording, setRecording] = useState<Reminder | null>(null)
  const results = useRecords('results').items ?? []
  // Deadlines, unpaid invoices and follow-ups follow any record saved anywhere in the app.
  useEffect(() => {
    void attempt(() => api('business.reminders', { days: 7 })).then((x) => x && setReminders(x))
  }, [payments.length, invoices.length, opportunities.length, projects, results.length])

  const active = projects.filter((p) => !['delivered', 'archived'].includes(p.status))
  const attention = active
    .map((p) => {
      const d = daysUntil(p.deadline)
      const note = p.status === 'revisions' ? 'Revisions to make' : p.status === 'client-review' ? 'Waiting on the client'
        : p.status === 'approved' ? 'Ready to deliver' : null
      return note ? { p, note, order: d ?? 99 } : null
    })
    .filter((x) => !!x).sort((a, b) => a.order - b.order)
  const last = projects.find((p) => p.status !== 'archived')
  const needs = attention.length + reminders.length
  const dueSoon = active.filter((p) => { const d = daysUntil(p.deadline); return d !== null && d !== undefined && d >= 0 && d <= 7 }).length
  const ready = (editors ?? []).filter((e) => e.signedIn && !e.working.length).length
  const working = (editors ?? []).filter((e) => e.working.length).length
  const summary = [
    active.length ? `${active.length} project${active.length === 1 ? '' : 's'} on the go` : 'No projects on the go',
    needs ? `${needs} thing${needs === 1 ? '' : 's'} need${needs === 1 ? 's' : ''} you` : 'nothing due this week'
  ].join(', ')

  return (
    <div className="h-full overflow-auto">
      <Hero summary={`${summary}.`} />

      <div className="relative z-10 mx-auto -mt-20 flex max-w-[1200px] flex-col gap-12 px-8 pb-16">
        {/* The studio in four numbers, floating over the bottom of the sky. */}
        <div className="rise grid grid-cols-2 gap-3 lg:grid-cols-4" style={{ '--i': 6 } as CSSProperties}>
          <Stat icon={Clapperboard} value={active.length} label="On the go" note={`${projects.filter((p) => p.status === 'delivered').length} delivered so far`} page="projects" />
          <Stat icon={Zap} value={needs} label="Need you" note={needs ? 'Deadlines, reviews and follow-ups' : 'Nothing due this week'} page="projects" hot={needs > 0} />
          <Stat icon={CalendarClock} value={dueSoon} label="Due in 7 days" note={dueSoon ? 'Deadlines coming up' : 'No deadlines this week'} page="projects" />
          <Stat icon={Bot} value={`${ready}/${editors?.length ?? 0}`} label="Editors ready" note={working ? `${working} editing now` : 'Signed in and waiting'} page="editors" hot={working > 0} />
        </div>
        {last && <div className="rise" style={{ '--i': 7 } as CSSProperties}><Continue project={last} /></div>}

        <div className="rise grid gap-9 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]" style={{ '--i': 8 } as CSSProperties}>
          <div className="flex min-w-0 flex-col gap-9">
            <Group title="Needs you" count={needs}>
              {attention.map(({ p, note }) => <ProjectRow key={p.id} project={p} note={note} />)}
              {reminders.map((r) => <ReminderRow key={`${r.kind}-${r.id}`} r={r} onResults={setRecording} />)}
              {!needs && (
                <div className="flex items-center gap-4 px-5 py-5">
                  <span className="flex size-11 items-center justify-center rounded-full border border-ok/30 bg-ok/10 text-ok shadow-[0_0_24px_-6px_var(--ok)]"><CircleCheck size={20} strokeWidth={1.6} /></span>
                  <span><span className="block text-[15px] font-semibold">All clear</span><span className="block text-xs text-fg-3">Nothing due in the next seven days.</span></span>
                </div>
              )}
            </Group>
            <Group title="Active projects" count={active.length} action={<More page="projects" label="All projects" />}>
              {active.length ? [...active].sort((a, b) => (a.deadline || '9').localeCompare(b.deadline || '9')).slice(0, 8).map((p) => <ProjectRow key={p.id} project={p} />)
                : <Empty icon={Clapperboard} title="No active projects" action={<Button variant="primary" icon={Plus} onClick={() => useApp.setState({ newProject: true })}>Create a video</Button>}>
                    A project holds the brief, footage, the editor's work, checkpoints and renders.
                  </Empty>}
            </Group>
          </div>

          <div className="flex min-w-0 flex-col gap-9">
            <Group title="Your weeks" bare action={<More page="finances" label="Finances" />}>
              <div className="rounded-2xl glass px-5 py-4"><Capacity /></div>
            </Group>

            <Styles />

            <Editors />

            <Renders />
          </div>
        </div>
      </div>
      {recording && <ResultsDialog projectId={recording.id} title={recording.title} open onClose={() => { setRecording(null); void attempt(() => api('business.reminders', { days: 7 })).then((x) => x && setReminders(x)) }} />}
    </div>
  )
}
