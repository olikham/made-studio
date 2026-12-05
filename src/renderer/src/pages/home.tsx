import { useEffect, useState, type ReactNode } from 'react'
import { ArrowRight, Bell, Bot, Clapperboard, ImageOff, Link2, Palette, Plus, Upload } from 'lucide-react'
import type { Reminder, Style } from '@shared/business'
import type { Project } from '@shared/types'
import { keyLabel } from '@shared/shortcuts'
import { ago, api, attempt, cx, daysUntil, deadlineText, useApp, useShortcuts, type Page as PageId } from '../lib'
import { Button, Empty, Kbd, Progress, Status } from '../ui'
import { importFootage } from './actions'
import { useAssets } from './assets'
import { shortDate, useRecords } from './business-ui'
import { Meter, useNow } from './editors'

/** A titled group on Home: the heading sits above a quiet, framed list. */
function Group({ title, count, action, children, bare }: { title: string; count?: number; action?: ReactNode; children: ReactNode; bare?: boolean }) {
  return (
    <section className="min-w-0">
      <header className="mb-2.5 flex h-6 items-center gap-2">
        <h2 className="text-sm font-semibold tracking-[-0.005em]">{title}{count !== undefined && <span className="tnum ml-2 text-xs font-normal text-fg-4">{count}</span>}</h2>
        <span className="flex-1" />{action}
      </header>
      {bare ? children : <div className="overflow-hidden rounded-lg border border-line bg-raised/45">{children}</div>}
    </section>
  )
}
const More = ({ page, label = 'Open' }: { page: PageId; label?: string }) => (
  <button type="button" className="group inline-flex items-center gap-1 rounded-sm text-xs text-fg-3 transition-colors duration-100 hover:text-fg" onClick={() => useApp.getState().go(page)}>
    {label}<ArrowRight size={12} className="transition-transform duration-150 ease-out-strong group-hover:translate-x-0.5" />
  </button>
)
const Note = ({ icon: Icon, children }: { icon: typeof Bell; children: ReactNode }) => (
  <p className="flex items-center gap-2 px-4 py-3.5 text-xs text-fg-3"><Icon size={13} className="text-fg-4" />{children}</p>
)
const row = 'w-full border-b border-line text-left transition-colors duration-100 last:border-0 hover:bg-hover/60'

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
  const { assets } = useAssets(project.id)
  const still = assets?.find((a) => a.thumbUrl && !a.missing)?.thumbUrl
  const due = deadlineText(project.deadline)
  const open = () => useApp.getState().go('workspace', project.id)
  return (
    <section aria-label="Pick up where you left off" className="grid overflow-hidden rounded-lg border border-line bg-raised/45 sm:grid-cols-[17rem_minmax(0,1fr)]">
      <button type="button" onClick={open} aria-label={`Open ${project.name}`} className="h-44 p-3 sm:h-auto"><Frame project={project} still={still} className="size-full" /></button>
      <div className="flex min-w-0 flex-col gap-4 p-5 sm:pl-2">
        <div className="min-w-0">
          <p className="text-xs text-fg-3">Pick up where you left off</p>
          <p className="mt-1 truncate text-xl font-semibold tracking-[-0.015em]">{project.name}</p>
          <p className="mt-0.5 truncate text-fg-3">{[project.client || 'No client', project.type].filter(Boolean).join(' · ')}</p>
        </div>
        <dl className="grid max-w-md grid-cols-3 gap-4 text-xs">
          <div><dt className="text-fg-4">Status</dt><dd className="mt-1"><Status status={project.status} /></dd></div>
          <div><dt className="text-fg-4">Deadline</dt><dd className={cx('tnum mt-1', due.tone || 'text-fg-2')}>{due.text}</dd></div>
          <div><dt className="text-fg-4">Edited</dt><dd className="mt-1 text-fg-2">{ago(project.updatedAt)}</dd></div>
        </dl>
        <div className="mt-auto flex flex-wrap gap-2">
          <Button variant="primary" icon={Clapperboard} onClick={open}>Continue {project.name}<Kbd>{keyLabel(sc.editor)}</Kbd></Button>
          <Button icon={Upload} onClick={() => void importFootage(project.id)}>Import footage</Button>
        </div>
      </div>
    </section>
  )
}

function ProjectRow({ project, note }: { project: Project; note?: string }) {
  const due = deadlineText(project.deadline)
  return (
    <button type="button" onClick={() => useApp.getState().go('workspace', project.id)}
      className={cx(row, 'grid h-11 grid-cols-[minmax(0,1fr)_minmax(0,0.7fr)_8.5rem_6.5rem] items-center gap-3 px-4')}>
      <span className="truncate font-medium">{project.name}</span>
      <span className="truncate text-xs text-fg-3">{note ?? (project.client || 'No client')}</span>
      <Status status={project.status} />
      <span className={cx('tnum text-right text-xs', due.tone || 'text-fg-3')}>{due.text}</span>
    </button>
  )
}

const REMINDER_PAGE: Record<Reminder['kind'], PageId> = { deadline: 'workspace', invoice: 'finances', opportunity: 'opportunities', prospect: 'outreach' }
const REMINDER_LABEL: Record<Reminder['kind'], string> = { deadline: 'Deadline', invoice: 'Invoice', opportunity: 'Listing', prospect: 'Outreach' }

function ReminderRow({ r }: { r: Reminder }) {
  const open = () => {
    if (r.kind === 'deadline') return useApp.getState().go('workspace', r.id)
    if (r.kind !== 'invoice') useApp.setState({ focus: r.id })
    useApp.getState().go(REMINDER_PAGE[r.kind])
  }
  return (
    <button type="button" onClick={open} data-reminder={r.kind} className={cx(row, 'grid h-11 grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,0.8fr)_4.5rem] items-center gap-3 px-4')}>
      <span className="text-2xs text-fg-3">{REMINDER_LABEL[r.kind]}</span>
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
      className="group flex min-w-0 flex-col overflow-hidden rounded-lg border border-line bg-raised/45 text-left transition-colors duration-100 hover:border-line-strong">
      <span className="grid h-24 grid-cols-3 gap-px bg-line">
        {[0, 1, 2].map((i) => {
          const e = shown[i]
          return (
            <span key={i} className="relative flex items-center justify-center overflow-hidden bg-stage text-fg-4">
              {e?.kind === 'image' && e.url ? <img src={e.url} alt="" className="absolute inset-0 size-full object-cover" />
                : e?.kind === 'video' && e.url ? <video src={`${e.url}#t=0.5`} muted preload="metadata" aria-hidden className="absolute inset-0 size-full object-cover" />
                : e?.kind === 'link' ? <Link2 size={14} />
                : e?.kind === 'missing' ? <ImageOff size={14} />
                : i === 0 ? <Palette size={14} /> : null}
            </span>
          )
        })}
      </span>
      <span className="flex items-center gap-2 px-3 py-2.5">
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{style.name}</span>
          <span className="block truncate text-2xs text-fg-3">{style.summary || 'No summary yet'}</span>
        </span>
        <span className="tnum shrink-0 text-2xs text-fg-4">{style.examples.length}</span>
      </span>
    </button>
  )
}

const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening' }

export function Home() {
  const { projects, renders, editors } = useApp()
  const styles = useRecords('styles').items
  const payments = useRecords('payments').items ?? []
  const invoices = useRecords('invoices').items ?? []
  const opportunities = useRecords('opportunities').items ?? []
  const [reminders, setReminders] = useState<Reminder[]>([])
  const now = useNow()
  // Deadlines, unpaid invoices and follow-ups follow any record saved anywhere in the app.
  useEffect(() => {
    void attempt(() => api('business.reminders', { days: 7 })).then((x) => x && setReminders(x))
  }, [payments.length, invoices.length, opportunities.length, projects])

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
  const running = renders.filter((r) => r.status === 'rendering' || r.status === 'queued')
  const recent = renders.filter((r) => r.status !== 'rendering' && r.status !== 'queued').slice(0, Math.max(0, 3 - running.length))
  const needs = attention.length + reminders.length
  const summary = [
    active.length ? `${active.length} project${active.length === 1 ? '' : 's'} on the go` : 'No projects on the go',
    needs ? `${needs} thing${needs === 1 ? '' : 's'} need${needs === 1 ? 's' : ''} you` : 'nothing due this week'
  ].join(', ')

  return (
    <div className="h-full overflow-auto bg-panel">
      <div className="mx-auto flex max-w-[1200px] flex-col gap-8 px-8 pt-8 pb-14">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs text-fg-3">{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-[-0.02em]">{greeting()}</h1>
            <p className="mt-1 text-fg-3">{summary}.</p>
          </div>
          <Button variant={last ? 'secondary' : 'primary'} icon={Plus} onClick={() => useApp.setState({ newProject: true })}>Create a video</Button>
        </header>

        {last && <Continue project={last} />}

        <div className="grid gap-8 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-8">
            <Group title="Needs you" count={needs}>
              {attention.map(({ p, note }) => <ProjectRow key={p.id} project={p} note={note} />)}
              {reminders.map((r) => <ReminderRow key={`${r.kind}-${r.id}`} r={r} />)}
              {!needs && <Note icon={Bell}>Nothing due in the next seven days.</Note>}
            </Group>
            <Group title="Active projects" count={active.length} action={<More page="projects" label="All projects" />}>
              {active.length ? [...active].sort((a, b) => (a.deadline || '9').localeCompare(b.deadline || '9')).slice(0, 8).map((p) => <ProjectRow key={p.id} project={p} />)
                : <Empty icon={Clapperboard} title="No active projects" action={<Button variant="primary" icon={Plus} onClick={() => useApp.setState({ newProject: true })}>Create a video</Button>}>
                    A project holds the brief, footage, the editor's work, checkpoints and renders.
                  </Empty>}
            </Group>
          </div>

          <div className="flex min-w-0 flex-col gap-8">
            <Group title="Styles" count={styles?.length} bare action={<More page="styles" label={styles?.length ? 'All styles' : 'Make one'} />}>
              {styles?.length ? (
                <div className="grid grid-cols-2 gap-3">{styles.slice(0, 4).map((st) => <StyleTile key={st.id} style={st} />)}</div>
              ) : styles && (
                <div className="rounded-lg border border-dashed border-line-strong px-4 py-5 text-xs text-fg-3">Save how you like videos cut, with example edits, and every editor follows it.</div>
              )}
            </Group>

            <Group title="Editors" count={editors?.length} action={<More page="editors" label="Manage" />}>
              {editors?.length ? editors.map((e) => (
                <button key={e.id} type="button" onClick={() => useApp.getState().go('editors')} className={cx(row, 'grid grid-cols-[minmax(0,1fr)_7.5rem] items-center gap-4 px-4 py-3')}>
                  <span className="flex min-w-0 items-center gap-3">
                    <span aria-hidden className="relative flex size-7 shrink-0 items-center justify-center rounded-full bg-hover text-xs font-semibold text-fg-2">
                      {e.name.slice(0, 1)}
                      <span className={cx('absolute -right-px -bottom-px size-2 rounded-full ring-2 ring-panel', !e.signedIn ? 'bg-fg-4' : e.working.length ? 'bg-accent' : 'bg-ok')} />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{e.name}</span>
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

            {(running.length > 0 || recent.length > 0) && (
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
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
