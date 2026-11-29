import { useEffect, useState, type ReactNode } from 'react'
import NumberFlow from '@number-flow/react'
import { Bell, Clapperboard, Plus, Upload, Film, UserPlus, Radar, PoundSterling, type LucideIcon } from 'lucide-react'
import { OPPORTUNITY_LABELS, gbp, type FinanceSummary, type Reminder } from '@shared/business'
import type { DashboardData, Project, Template } from '@shared/types'
import { ago, api, attempt, cx, daysUntil, deadlineText, duration, money, useApp, type Page as PageId } from '../lib'
import { Button, Empty, Page, Progress, Status } from '../ui'
import { importFootage } from './actions'
import { monthLabel, shortDate, thisMonth, useRecords } from './business-ui'
import { openDialog } from './money'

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
  const { projects, renders, settings } = useApp()
  const [sessions, setSessions] = useState<DashboardData['sessions']>([])
  const [finance, setFinance] = useState<FinanceSummary | null>(null)
  const [reminders, setReminders] = useState<Reminder[]>([])
  const [templates, setTemplates] = useState<Template[]>([])
  const payments = useRecords('payments').items ?? []
  const clients = useRecords('clients').items ?? []
  const opportunities = useRecords('opportunities').items ?? []
  const month = thisMonth()
  useEffect(() => {
    void attempt(async () => setSessions((await api('dashboard.get')).sessions), 'Could not load recent activity')
    void api('templates.list').then(setTemplates, () => setTemplates([]))
  }, [])
  // Money and reminders follow any record saved anywhere in the app.
  useEffect(() => {
    void attempt(() => api('business.finance', { month }), 'Could not total the figures').then((x) => x && setFinance(x))
    void attempt(() => api('business.reminders', { days: 7 })).then((x) => x && setReminders(x))
  }, [payments.length, opportunities.length, projects, settings])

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
  const goal = finance?.goal.profit ?? 0
  const fresh = opportunities.filter((o) => o.status === 'new').slice(0, 5)

  const quick: { label: string; icon: LucideIcon; run?: () => void; primary?: boolean }[] = [
    { label: 'Create a video', icon: Plus, run: () => useApp.setState({ newProject: true }), primary: true },
    { label: 'Continue last project', icon: Clapperboard, run: last && (() => useApp.getState().go('workspace', last.id)) },
    { label: 'Import footage', icon: Upload, run: last && (() => void importFootage(last.id)) },
    { label: 'Start render', icon: Film, run: last && (() => { useApp.getState().go('workspace', last.id); setTimeout(() => window.dispatchEvent(new Event('studio:render')), 50) }) },
    { label: 'Create client', icon: UserPlus, run: () => openDialog('client') },
    { label: 'Add opportunity', icon: Radar, run: () => openDialog('opportunity') },
    { label: 'Record payment', icon: PoundSterling, run: () => openDialog('payment') }
  ]
  const tile = (label: string, value: number, hint: ReactNode, money_ = false, tone?: string) => (
    <div key={label} className="border-r border-line px-4 py-3 last:border-r-0">
      <div className="text-xs text-fg-3">{label}</div>
      <div className={cx('tnum mt-1 text-2xl font-medium tracking-[-0.02em]', tone)}>
        <NumberFlow value={value} locales="en-GB" format={money_ ? { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 } : undefined} />
      </div>
      <div className="text-2xs text-fg-4">{hint}</div>
    </div>
  )

  return (
    <Page title="Home" actions={<span className="text-xs text-fg-3">{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</span>}>
      <div className="flex flex-wrap gap-2 border-b border-line px-4 py-2.5">
        {quick.map((q) => <Button key={q.label} icon={q.icon} variant={q.primary ? 'primary' : 'secondary'} disabled={!q.run} onClick={q.run}>{q.label}</Button>)}
      </div>

      <div className="grid grid-cols-2 border-b border-line xl:grid-cols-5" data-testid="home-figures">
        {tile('Active projects', active.length, `${active.filter((p) => p.status === 'revisions').length} awaiting revisions`)}
        {tile(`Received in ${monthLabel(month).split(' ')[0]}`, finance?.received ?? 0, 'Money in your account', true)}
        {tile('Expenses', finance?.expenses ?? 0, 'This month, with subscriptions', true)}
        {tile('Profit before tax', finance?.profit ?? 0, goal ? (
          <span className="flex items-center gap-2"><span className="w-20"><Progress value={Math.max(0, Math.min(100, ((finance?.profit ?? 0) / goal) * 100))} label="Progress to profit goal" /></span>of {money(goal)} goal</span>
        ) : <button type="button" className="underline hover:text-fg-2" onClick={() => useApp.getState().go('settings')}>Set a monthly goal</button>, true, (finance?.profit ?? 0) < 0 ? 'text-bad' : undefined)}
        {tile('Outstanding invoices', finance?.outstanding ?? 0, finance?.overdue ? `${money(finance.overdue)} overdue · not received` : `${money(finance?.booked ?? 0)} more booked`, true, finance?.overdue ? 'text-warn' : undefined)}
      </div>

      <div className="grid xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="min-w-0 xl:border-r xl:border-line">
          <Section title="Today’s tasks" count={reminders.length + attention.length}>
            {attention.map(({ p, note }) => <ProjectRow key={p.id} project={p} note={note} />)}
            {reminders.map((r) => <ReminderRow key={`${r.kind}-${r.id}`} r={r} />)}
            {!attention.length && !reminders.length && <Note><Bell size={12} className="mr-1.5 inline text-fg-4" />No revisions, deadlines, unpaid invoices or follow-ups due in the next seven days.</Note>}
          </Section>
          <Section title="Active projects" count={active.length} action={<More page="projects" />}>
            {active.length ? [...active].sort((a, b) => (a.deadline || '9').localeCompare(b.deadline || '9')).slice(0, 8).map((p) => <ProjectRow key={p.id} project={p} />)
              : <Empty icon={Clapperboard} title="No active projects" action={<Button variant="primary" icon={Plus} onClick={() => useApp.setState({ newProject: true })}>Create a video</Button>}>
                  A project holds the brief, footage, agent conversation, checkpoints and renders.
                </Empty>}
          </Section>
          <Section title="New opportunities" count={opportunities.filter((o) => o.status === 'new').length} action={<More page="opportunities" />}>
            {fresh.length ? fresh.map((o) => (
              <button key={o.id} type="button" onClick={() => { useApp.setState({ focus: o.id }); useApp.getState().go('opportunities') }} className="flex h-9 w-full items-center gap-3 border-b border-line px-4 text-left hover:bg-hover">
                <span className="min-w-0 flex-1 truncate font-medium">{o.title}</span>
                <span className="w-40 truncate text-xs text-fg-3">{[o.niche, o.style].filter(Boolean).join(' · ') || o.source}</span>
                <span className="w-20 text-right text-2xs text-fg-3">{OPPORTUNITY_LABELS[o.status]}</span>
              </button>
            )) : <Note>No new listings. Paste one with “Add opportunity”.</Note>}
          </Section>
        </div>
        <div className="min-w-0">
          <Section title="Money" action={<More page="finances" />}>
            <div className="grid grid-cols-3 border-b border-line text-xs">
              {[['Revenue', finance?.received ?? 0], ['Expenses', finance?.expenses ?? 0], ['Recurring a month', finance?.recurringMonthly ?? 0]].map(([l, v]) => (
                <div key={l as string} className="border-r border-line px-4 py-2 last:border-r-0"><div className="text-2xs text-fg-3">{l}</div><div className="tnum font-medium">{money(v as number)}</div></div>
              ))}
            </div>
            {payments.slice(0, 4).map((p) => (
              <div key={p.id} className="flex h-8 items-center gap-3 border-b border-line px-4 text-xs">
                <span className="tnum w-14 text-fg-3">{shortDate(p.receivedAt)}</span>
                <span className="min-w-0 flex-1 truncate">{clients.find((c) => c.id === p.clientId)?.name ?? 'Payment'}</span>
                <span className="tnum text-ok">+{money(gbp(p))}</span>
              </div>
            ))}
            {!payments.length && <Note>No payments recorded yet. Booked work is shown separately and never counted as received.</Note>}
          </Section>
          <Section title="Recent renders" action={<More page="renders" />}>
            {renders.length ? renders.slice(0, 4).map((r) => (
              <button key={r.id} type="button" onClick={() => useApp.getState().go('renders')} className="flex h-9 w-full items-center gap-3 border-b border-line px-4 text-left hover:bg-hover">
                <span className="min-w-0 flex-1 truncate">{r.projectName}</span>
                <span className={cx('text-xs capitalize', r.status === 'failed' ? 'text-bad' : r.status === 'completed' ? 'text-ok' : 'text-fg-3')}>{r.status}</span>
                <span className="w-16 text-right text-2xs text-fg-4">{ago(r.createdAt)}</span>
              </button>
            )) : <Note>Nothing rendered yet.</Note>}
          </Section>
          <Section title="Recent agent sessions">
            {sessions.length ? sessions.slice(0, 4).map((s) => (
              <button key={s.id} type="button" onClick={() => useApp.getState().go('workspace', s.projectId)} className="flex w-full flex-col border-b border-line px-4 py-1.5 text-left hover:bg-hover">
                <span className="truncate">{s.prompt}</span>
                <span className="text-2xs text-fg-3"><span className="capitalize">{s.agent}</span> · {s.status} · {duration(s.durationMs)} · {ago(s.startedAt)}</span>
              </button>
            )) : <Note>No agent sessions yet.</Note>}
          </Section>
          <Section title="Templates" count={templates.length} action={<More page="templates" />}>
            {templates.length ? <Note>{templates.slice(0, 4).map((t) => t.name).join(' · ')}</Note> : <Note>No templates yet. Save a finished project as one from its menu.</Note>}
          </Section>
        </div>
      </div>
    </Page>
  )
}
