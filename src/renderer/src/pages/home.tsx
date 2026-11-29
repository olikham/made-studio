import { useEffect, useState, type ReactNode } from 'react'
import NumberFlow from '@number-flow/react'
import { Clapperboard, Plus, Upload, Film, UserPlus, Radar, PoundSterling, type LucideIcon } from 'lucide-react'
import type { DashboardData, Project } from '@shared/types'
import { ago, api, attempt, cx, daysUntil, deadlineText, duration, money, useApp } from '../lib'
import { Button, Empty, Page, Status, Tip } from '../ui'
import { importFootage } from './actions'

const Section = ({ title, count, children }: { title: string; count?: number; children: ReactNode }) => (
  <section className="min-w-0">
    <h2 className="flex h-8 items-center gap-2 border-b border-line px-4 text-xs font-semibold text-fg-2">
      {title}{count !== undefined && <span className="tnum font-normal text-fg-4">{count}</span>}
    </h2>
    {children}
  </section>
)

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

export function Home() {
  const { projects, renders, settings } = useApp()
  const [sessions, setSessions] = useState<DashboardData['sessions']>([])
  useEffect(() => { void attempt(async () => setSessions((await api('dashboard.get')).sessions), 'Could not load recent activity') }, [])

  const active = projects.filter((p) => !['delivered', 'archived'].includes(p.status))
  const attention = active
    .map((p) => {
      const d = daysUntil(p.deadline)
      const note = p.status === 'revisions' ? 'Revisions to make' : p.status === 'client-review' ? 'Waiting on the client'
        : p.status === 'approved' ? 'Ready to deliver' : d !== null && d <= 3 ? 'Deadline close' : null
      return note ? { p, note, order: d ?? 99 } : null
    })
    .filter((x) => !!x).sort((a, b) => a.order - b.order)
  const month = '2026-12'
  const booked = projects.filter((p) => p.deadline.startsWith(month) && p.status !== 'archived').reduce((n, p) => n + p.price, 0)
  const target = settings?.decemberProfitTarget ?? 2000
  const last = projects.find((p) => p.status !== 'archived')

  const quick: { label: string; icon: LucideIcon; run?: () => void; why?: string; primary?: boolean }[] = [
    { label: 'Create a video', icon: Plus, run: () => useApp.setState({ newProject: true }), primary: true },
    { label: 'Continue last project', icon: Clapperboard, run: last && (() => useApp.getState().go('workspace', last.id)), why: 'No projects yet' },
    { label: 'Import footage', icon: Upload, run: last && (() => void importFootage(last.id)), why: 'Create a project first' },
    { label: 'Start render', icon: Film, run: last && (() => { useApp.getState().go('workspace', last.id); setTimeout(() => window.dispatchEvent(new Event('studio:render')), 50) }), why: 'Create a project first' },
    { label: 'Create client', icon: UserPlus, why: 'Clients arrive in phase 3' },
    { label: 'Add opportunity', icon: Radar, why: 'Opportunities arrive in phase 3' },
    { label: 'Record payment', icon: PoundSterling, why: 'Finances arrive in phase 3' }
  ]

  return (
    <Page title="Home" actions={<span className="text-xs text-fg-3">{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</span>}>
      <div className="flex flex-wrap gap-2 border-b border-line px-4 py-2.5">
        {quick.map((q) => {
          const button = <Button key={q.label} icon={q.icon} variant={q.primary ? 'primary' : 'secondary'} disabled={!q.run} onClick={q.run}>{q.label}</Button>
          return q.run ? button : <Tip key={q.label} label={q.why!}><span>{button}</span></Tip>
        })}
      </div>

      <div className="grid grid-cols-2 border-b border-line xl:grid-cols-4">
        {[
          ['Active projects', active.length, ''],
          ['Awaiting revisions', active.filter((p) => p.status === 'revisions').length, ''],
          ['Booked, due December', booked, 'money'],
          ['December profit target', target, 'money']
        ].map(([label, value, kind]) => (
          <div key={label as string} className="border-r border-line px-4 py-3 last:border-r-0">
            <div className="text-xs text-fg-3">{label}</div>
            <div className="tnum mt-1 text-2xl font-medium tracking-[-0.02em]">
              <NumberFlow value={value as number} locales="en-GB" format={kind === 'money' ? { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 } : undefined} />
            </div>
            <div className="text-2xs text-fg-4">
              {label === 'Booked, due December' ? 'Project prices. Not money received.' : label === 'December profit target' ? <button type="button" className="underline hover:text-fg-2" onClick={() => useApp.getState().go('settings')}>Change in settings</button> : ' '}
            </div>
          </div>
        ))}
      </div>

      <div className="grid xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="min-w-0 xl:border-r xl:border-line">
          <Section title="Needs attention today" count={attention.length}>
            {attention.length ? attention.map(({ p, note }) => <ProjectRow key={p.id} project={p} note={note} />)
              : <p className="border-b border-line px-4 py-3 text-xs text-fg-3">No revisions, reviews or deadlines in the next three days.</p>}
          </Section>
          <Section title="Active projects" count={active.length}>
            {active.length ? [...active].sort((a, b) => (a.deadline || '9').localeCompare(b.deadline || '9')).slice(0, 10).map((p) => <ProjectRow key={p.id} project={p} />)
              : <Empty icon={Clapperboard} title="No active projects" action={<Button variant="primary" icon={Plus} onClick={() => useApp.setState({ newProject: true })}>Create a video</Button>}>
                  A project holds the brief, footage, agent conversation, checkpoints and renders.
                </Empty>}
          </Section>
        </div>
        <div className="min-w-0">
          <Section title="Recent renders">
            {renders.length ? renders.slice(0, 5).map((r) => (
              <button key={r.id} type="button" onClick={() => useApp.getState().go('renders')} className="flex h-9 w-full items-center gap-3 border-b border-line px-4 text-left hover:bg-hover">
                <span className="min-w-0 flex-1 truncate">{r.projectName}</span>
                <span className={cx('text-xs capitalize', r.status === 'failed' ? 'text-bad' : r.status === 'completed' ? 'text-ok' : 'text-fg-3')}>{r.status}</span>
                <span className="w-16 text-right text-2xs text-fg-4">{ago(r.createdAt)}</span>
              </button>
            )) : <p className="border-b border-line px-4 py-3 text-xs text-fg-3">Nothing rendered yet.</p>}
          </Section>
          <Section title="Recent agent sessions">
            {sessions.length ? sessions.map((s) => (
              <button key={s.id} type="button" onClick={() => useApp.getState().go('workspace', s.projectId)} className="flex w-full flex-col border-b border-line px-4 py-1.5 text-left hover:bg-hover">
                <span className="truncate">{s.prompt}</span>
                <span className="text-2xs text-fg-3"><span className="capitalize">{s.agent}</span> · {s.status} · {duration(s.durationMs)} · {ago(s.startedAt)}</span>
              </button>
            )) : <p className="border-b border-line px-4 py-3 text-xs text-fg-3">No agent sessions yet.</p>}
          </Section>
          <Section title="Money">
            <p className="px-4 py-3 text-xs text-fg-3">Revenue, expenses, invoices and profit are not tracked yet (phase 3), so none are shown. Booked value above comes from project prices ({money(booked)}).</p>
          </Section>
        </div>
      </div>
    </Page>
  )
}
