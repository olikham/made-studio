import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Popover } from '@base-ui/react/popover'
import { Archive, ArrowLeft, Bell, Ellipsis, FolderInput, List } from 'lucide-react'
import type { Reminder } from '@shared/business'
import type { Project } from '@shared/types'
import { api, attempt, cx, daysUntil, deadlineText, useApp, useBusiness, type Page as PageId } from '../lib'
import { IconButton, Menu, Status } from '../ui'
import { shortDate, useRecords } from './business-ui'
import { ResultsDialog } from './results'
import { Capacity } from './capacity'
import { NewTile, VideoCover, type Light } from './covers'
import { FirstVideo } from './first-video'
import { importProject, useProjectActions } from './project-actions'

// The 3D constellation and its physics load after Home has drawn.
const Constellation = lazy(() => import('../constellation').then((m) => ({ default: m.Constellation })))

const row = 'w-full border-b border-line text-left transition-colors duration-150 last:border-0 hover:bg-[linear-gradient(90deg,color-mix(in_oklab,var(--accent)_9%,transparent),transparent_70%)]'

function ProjectRow({ project, note }: { project: Project; note: string }) {
  const due = deadlineText(project.deadline)
  return (
    <button type="button" onClick={() => useApp.getState().go('workspace', project.id)} className={cx(row, 'grid h-14 grid-cols-[minmax(0,1fr)_8.5rem_6rem] items-center gap-4 px-5')}>
      <span className="min-w-0">
        <span className="block truncate font-medium">{project.name}</span>
        <span className="block truncate text-xs text-fg-3">{note}</span>
      </span>
      <Status status={project.status} />
      <span className={cx('tnum text-right text-xs', due.tone || 'text-fg-3')}>{project.deadline ? due.text : ''}</span>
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

const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening' }

/** With business on: what is waiting, behind a bell with a count. */
function Waiting() {
  const projects = useApp((s) => s.projects)
  const payments = useRecords('payments').items ?? []
  const invoices = useRecords('invoices').items ?? []
  const opportunities = useRecords('opportunities').items ?? []
  const results = useRecords('results').items ?? []
  const [reminders, setReminders] = useState<Reminder[]>([])
  const [recording, setRecording] = useState<Reminder | null>(null)
  const load = () => void attempt(() => api('business.reminders', { days: 7 })).then((x) => x && setReminders(x))
  // Deadlines, unpaid invoices and follow-ups follow any record saved anywhere in the app.
  useEffect(load, [payments.length, invoices.length, opportunities.length, projects, results.length])
  const attention = projects.flatMap((p) => {
    const note = p.status === 'revisions' ? 'Revisions to make' : p.status === 'client-review' ? 'Waiting on the client' : p.status === 'approved' ? 'Ready to deliver' : null
    return note ? [{ p, note, order: daysUntil(p.deadline) ?? 99 }] : []
  }).sort((a, b) => a.order - b.order)
  const count = attention.length + reminders.length
  const heading = 'px-5 pt-4 pb-2 text-xs font-medium text-fg-3'
  return (
    <>
      <Popover.Root>
        <Popover.Trigger aria-label={count ? `Needs you: ${count}` : 'Nothing needs you'} className={cx('glass relative flex h-9 items-center gap-2 rounded-full px-3 transition-colors duration-100 hover:text-fg', count ? 'text-accent' : 'text-fg-3')}>
          <Bell size={16} />{count > 0 && <span className="tnum text-[13px] font-semibold">{count}</span>}
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner sideOffset={8} align="end" className="z-40">
            <Popover.Popup className="pop max-h-[min(640px,70vh)] w-[min(600px,calc(100vw-120px))] overflow-auto rounded-lg bg-panel shadow-(--shadow) outline-none">
              <Popover.Title className={heading}>Needs you</Popover.Title>
              {attention.map(({ p, note }) => <ProjectRow key={p.id} project={p} note={note} />)}
              {reminders.map((r) => <ReminderRow key={`${r.kind}-${r.id}`} r={r} onResults={setRecording} />)}
              {!count && <p className="px-5 pb-4 text-xs text-fg-3">All clear</p>}
              <h2 className={cx(heading, 'border-t border-line')}>Your weeks</h2>
              <div className="px-5 pb-4"><Capacity /></div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
      {recording && <ResultsDialog projectId={recording.id} title={recording.title} open onClose={() => { setRecording(null); load() }} />}
    </>
  )
}

/** The sky behind the videos: everything saved as a turning constellation, meteors, and light rising behind a planet. */
function Sky({ light }: { light: Light | null }) {
  // The last colour stays where it was while the light fades out.
  const last = useRef<Light | null>(null)
  if (light) last.current = light
  const glow = last.current
  return (
    <>
      <div className="absolute inset-x-0 top-0 h-[620px] overflow-hidden [mask-image:linear-gradient(to_bottom,black_55%,transparent)]">
        {/* The planet's rim sits just above the first row, so its light rises from behind the videos. */}
        <div aria-hidden className="horizon rise absolute top-[206px] left-[8%] aspect-square w-[130%] rounded-full" style={{ '--i': 2 } as CSSProperties} />
        <Suspense fallback={null}><Constellation className="absolute top-0 right-24 left-[34%] h-[290px]" /></Suspense>
        {[[62, 6, 7, 0.5], [84, 2, 9, 3.2], [48, 14, 11, 6], [96, 22, 8, 8.5]].map(([left, top, dur, delay], i) => (
          <span key={i} aria-hidden className="meteor" style={{ left: `${left}%`, top: `${top}%`, '--dur': `${dur}s`, '--delay': `${delay}s` } as CSSProperties} />
        ))}
      </div>
      {glow && <div aria-hidden className="pointer-events-none absolute size-[1300px] -translate-1/2 rounded-full transition-[opacity,left,top] duration-700 ease-out-strong"
        style={{ left: glow.x, top: glow.y, opacity: light ? 0.6 : 0, background: `radial-gradient(closest-side, color-mix(in oklab, ${glow.colour} 75%, transparent), color-mix(in oklab, ${glow.colour} 25%, transparent) 50%, transparent)` }} />}
    </>
  )
}

function Greeting({ children }: { children: ReactNode }) {
  const [good, time] = greeting().split(' ')
  return (
    <header className="pointer-events-none flex items-end gap-2 pt-24 pb-10">
      <h1 aria-label={greeting()} className="font-display text-[clamp(56px,7vw,92px)] leading-[0.9] tracking-[-0.02em]">
        <span aria-hidden>{[...good].map((ch, i) => <span key={i} className="letter-in" style={{ '--i': i, '--d': '150ms' } as CSSProperties}>{ch}</span>)}</span>{' '}
        <em aria-hidden className="letter-in pr-2" style={{ '--i': 6, '--d': '200ms' } as CSSProperties}><span className="shimmer">{time}</span></em>
      </h1>
      <span className="flex-1" />
      <div className="rise pointer-events-auto flex items-center gap-2" style={{ '--i': 6 } as CSSProperties}>{children}</div>
    </header>
  )
}

/** Every video as a picture, newest first, on the living sky. */
export function Home() {
  const { projects, renders, editors } = useApp()
  const business = useBusiness()
  const { menu, dialogs } = useProjectActions()
  const [archived, setArchived] = useState(false)
  const [light, setLight] = useState<Light | null>(null)
  const shown = projects.filter((p) => (p.status === 'archived') === archived)
  return (
    <div className="relative h-full overflow-auto" data-testid="home">
      <div data-sky className="relative isolate min-h-full">
        <div className="absolute inset-0 -z-10 overflow-hidden"><Sky light={light} /></div>
        <div className="px-10 pb-16">
          <Greeting>
            {business && <Waiting />}
            {archived && <IconButton label="Back to your videos" icon={ArrowLeft} onClick={() => setArchived(false)} />}
            <Menu trigger={<button type="button" aria-label="More" className="glass inline-flex size-9 items-center justify-center rounded-full text-fg-3 hover:text-fg"><Ellipsis size={17} /></button>} items={[
              { label: 'Import', icon: FolderInput, onSelect: () => void importProject() },
              { label: archived ? 'Your videos' : 'Archived', icon: Archive, onSelect: () => setArchived(!archived) },
              { label: 'List and board', icon: List, onSelect: () => useApp.getState().go('projects') }
            ]} />
          </Greeting>
          <div data-testid="covers" className="flex flex-wrap gap-x-6 gap-y-8 [--cover:clamp(200px,32vh,340px)] has-[[data-first]]:[--cover:clamp(220px,42vh,460px)]">
            {!archived && !projects.length && <FirstVideo />}
            {!archived && <NewTile />}
            {shown.map((p, i) => {
              const own = renders.filter((r) => r.projectId === p.id)
              const making = own.find((r) => r.status === 'rendering')
              return <VideoCover key={p.id} project={p} index={i + 1} menu={menu(p)} onLight={setLight} working={!!editors?.some((e) => e.working.includes(p.id))}
                render={own.find((r) => r.status === 'completed' && r.url && !r.settings.shape) ?? own.find((r) => r.status === 'completed' && r.url)} progress={making ? making.progress : null} />
            })}
            {/* Takes the room left on the last row, so its covers stay the size of the others. */}
            <span aria-hidden style={{ flex: '1000000 1 0px' }} />
          </div>
        </div>
      </div>
      {dialogs}
    </div>
  )
}
