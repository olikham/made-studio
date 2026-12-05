import { useEffect, useState, type ReactNode } from 'react'
import { Bell, Bot, Clapperboard, Palette, Plus, Upload } from 'lucide-react'
import type { Reminder } from '@shared/business'
import type { Project } from '@shared/types'
import { ago, api, attempt, cx, daysUntil, deadlineText, useApp, type Page as PageId } from '../lib'
import { Button, Empty, Page, Progress, Status } from '../ui'
import { importFootage } from './actions'
import { shortDate, useRecords } from './business-ui'
import { Meter, useNow } from './editors'

const Section = ({ title, count, action, children }: { title: string; count?: number; action?: ReactNode; children: ReactNode }) => (
  <section className="min-w-0">
    <h2 className="flex h-8 items-center gap-2 border-b border-line px-4 text-xs font-semibold text-fg-2">
      <span className="flex-1">{title}{count !== undefined && <span className="tnum ml-2 font-normal text-fg-4">{count}</span>}</span>{action}
    </h2>
    {children}
  </section>
)
const More = ({ page, label = 'Open' }: { page: PageId; label?: string }) => (
  <button type="button" className="text-2xs font-normal text-fg-3 hover:text-fg" onClick={() => useApp.getState().go(page)}>{label}</button>
)
const Note = ({ children }: { children: ReactNode }) => <p className="border-b border-line px-4 py-3 text-xs text-fg-3">{children}</p>

function ProjectRow({ project, note }: { project: Project; note?: string }) {
  const due = deadlineText(project.deadline)
  return (
    <button type="button" onClick={() => useApp.getState().go('workspace', project.id)}
      className="grid h-9 w-full grid-cols-[minmax(0,1fr)_minmax(0,0.6fr)_8.5rem_6.5rem] items-center gap-3 border-b border-line px-4 text-left hover:bg-hover">
      <span className="truncate font-medium">{project.name}</span>
      <span className="truncate text-xs text-fg-3">{note ?? (project.client || 'No client')}</span>
      <Status status={project.status} />
      <span className={cx('tnum text-right text-xs', due.tone)}>{due.text}</span>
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
    <button type="button" onClick={open} data-reminder={r.kind} className="grid h-9 w-full grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,0.8fr)_4.5rem] items-center gap-3 border-b border-line px-4 text-left hover:bg-hover">
      <span className="text-2xs text-fg-3">{REMINDER_LABEL[r.kind]}</span>
      <span className="truncate font-medium">{r.title}</span>
      <span className="truncate text-xs text-fg-3">{r.detail}</span>
      <span className={cx('tnum text-right text-xs', r.overdue ? 'text-bad' : 'text-fg-2')}>{r.overdue ? 'Overdue' : shortDate(r.date) || 'Soon'}</span>
    </button>
  )
}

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

  return (
    <Page title="Home" actions={<span className="text-xs text-fg-3">{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</span>}>
      <div className="flex flex-wrap gap-2 border-b border-line px-4 py-2.5">
        <Button variant="primary" icon={Plus} onClick={() => useApp.setState({ newProject: true })}>Create a video</Button>
        {last && <Button icon={Clapperboard} onClick={() => useApp.getState().go('workspace', last.id)}>Continue {last.name}</Button>}
        {last && <Button icon={Upload} onClick={() => void importFootage(last.id)}>Import footage</Button>}
      </div>

      <div className="grid xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="min-w-0 xl:border-r xl:border-line">
          <Section title="Needs you" count={reminders.length + attention.length}>
            {attention.map(({ p, note }) => <ProjectRow key={p.id} project={p} note={note} />)}
            {reminders.map((r) => <ReminderRow key={`${r.kind}-${r.id}`} r={r} />)}
            {!attention.length && !reminders.length && <Note><Bell size={12} className="mr-1.5 inline text-fg-4" />Nothing due in the next seven days.</Note>}
          </Section>
          <Section title="Active projects" count={active.length} action={<More page="projects" label="All projects" />}>
            {active.length ? [...active].sort((a, b) => (a.deadline || '9').localeCompare(b.deadline || '9')).slice(0, 10).map((p) => <ProjectRow key={p.id} project={p} />)
              : <Empty icon={Clapperboard} title="No active projects" action={<Button variant="primary" icon={Plus} onClick={() => useApp.setState({ newProject: true })}>Create a video</Button>}>
                  A project holds the brief, footage, the editor's work, checkpoints and renders.
                </Empty>}
          </Section>
        </div>

        <div className="min-w-0">
          <Section title="Styles" count={styles?.length} action={<More page="styles" label={styles?.length ? 'Open' : 'Make one'} />}>
            {styles?.length ? styles.slice(0, 5).map((st) => (
              <button key={st.id} type="button" onClick={() => { useApp.setState({ focus: st.id }); useApp.getState().go('styles') }}
                className="flex h-9 w-full items-center gap-3 border-b border-line px-4 text-left hover:bg-hover">
                <Palette size={13} className="shrink-0 text-fg-4" />
                <span className="min-w-0 flex-1 truncate font-medium">{st.name}</span>
                <span className="tnum text-2xs text-fg-3">{st.examples.length} example{st.examples.length === 1 ? '' : 's'}</span>
              </button>
            )) : styles && <Note>Save how you like videos cut, with example edits, and every editor follows it.</Note>}
          </Section>

          <Section title="Editors" count={editors?.length} action={<More page="editors" label="Manage" />}>
            {editors?.length ? editors.map((e) => (
              <button key={e.id} type="button" onClick={() => useApp.getState().go('editors')} className="grid w-full grid-cols-[minmax(0,1fr)_7.5rem] items-center gap-4 border-b border-line px-4 py-2 text-left hover:bg-hover">
                <span className="min-w-0">
                  <span className="flex items-center gap-2 font-medium">
                    <span aria-hidden className={cx('size-1.5 shrink-0 rounded-full', !e.signedIn ? 'bg-fg-4' : e.working.length ? 'bg-accent' : 'bg-ok')} />
                    <span className="truncate">{e.name}</span>
                  </span>
                  <span className="block truncate pl-3.5 text-2xs text-fg-3">
                    {!e.signedIn ? 'Not signed in' : e.working.length ? `Editing ${projects.find((p) => p.id === e.working[0])?.name ?? 'a project'}` : 'Ready'}
                  </span>
                </span>
                {e.signedIn ? <Meter label="5 hours" window={e.usage.fiveHour} now={now} editor={e.name} /> : <span />}
              </button>
            )) : editors && (
              <Empty icon={Bot} title="No editors yet" action={<Button icon={Plus} onClick={() => useApp.setState({ editorsDialog: true })}>Add an editor</Button>}>
                An editor is one Claude or ChatGPT account that does the editing.
              </Empty>
            )}
          </Section>

          {(running.length > 0 || recent.length > 0) && (
            <Section title="Renders" action={<More page="renders" />}>
              {[...running, ...recent].map((r) => (
                <button key={r.id} type="button" onClick={() => useApp.getState().go('renders')} className="flex w-full flex-col gap-1.5 border-b border-line px-4 py-2 text-left hover:bg-hover">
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
            </Section>
          )}
        </div>
      </div>
    </Page>
  )
}
