/** Finances: money actually received, kept apart from unpaid invoices, booked work, costs and profit. */
import { useEffect, useMemo, useState } from 'react'
import NumberFlow from '@number-flow/react'
import { ChevronLeft, ChevronRight, Clock, FileDown, FileText, PoundSterling, Receipt, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { EXPENSE_LABELS, addMonths, expenseIn, gbp, invoiceStates, type FinanceSummary } from '@shared/business'
import { api, attempt, cx, duration, money, useApp } from '../lib'
import { Button, IconButton, Page, Progress, Segmented, Spinner, Tip } from '../ui'
import { monthLabel, shortDate, thisMonth, today, useRecords } from './business-ui'
import { openDialog } from './money'

const short = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })
const pounds = (n: number) => <NumberFlow value={n} locales="en-GB" format={{ style: 'currency', currency: 'GBP', maximumFractionDigits: 0 }} />

function Tile({ label, value, hint, tone }: { label: string; value: number; hint: string; tone?: string }) {
  return (
    <div className="lit-hover rounded-xl border border-line bg-raised/40 px-4 pt-3.5 pb-4 backdrop-blur-sm">
      <div className="text-xs text-fg-3">{label}</div>
      <div className={cx('tnum mt-1.5 font-display text-[40px] leading-none tracking-[-0.01em]', tone)}>{pounds(value)}</div>
      <div className="mt-2 text-2xs text-fg-4">{hint}</div>
    </div>
  )
}

/** Received and expenses per month: two series, one axis, a legend, and a hover readout per month. */
function MonthlyChart({ months }: { months: FinanceSummary['months'] }) {
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(1, ...months.flatMap((m) => [m.received, m.expenses]))
  const W = 640, H = 180, pad = 24, slot = (W - pad) / months.length, bar = Math.min(22, slot / 3.2)
  const y = (v: number) => H - pad - (v / max) * (H - pad - 8)
  const ticks = [0, max / 2, max]
  return (
    <figure className="relative">
      <div className="mb-2 flex items-center gap-4 text-2xs text-fg-2" aria-hidden>
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-[2px] bg-(--chart-1)" />Received</span>
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-[2px] bg-(--chart-2)" />Expenses</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Money received and expenses over the last six months" onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad} x2={W} y1={y(t)} y2={y(t)} className="stroke-(--line)" strokeWidth={1} />
            <text x={pad - 4} y={y(t) + 3} textAnchor="end" className="fill-(--fg-4) text-[9px]">{t >= 1000 ? `${Math.round(t / 100) / 10}k` : Math.round(t)}</text>
          </g>
        ))}
        {months.map((m, i) => {
          const x = pad + i * slot + slot / 2
          const rect = (v: number, dx: number, fill: string) => v > 0 && (
            <path d={`M${x + dx},${y(0)} V${y(v) + 4} q0,-4 4,-4 h${bar - 8} q4,0 4,4 V${y(0)} Z`} className={fill} />
          )
          return (
            <g key={m.month} onMouseEnter={() => setHover(i)}>
              <rect x={x - slot / 2} y={0} width={slot} height={H} fill="transparent" />
              {hover === i && <rect x={x - slot / 2 + 4} y={4} width={slot - 8} height={H - pad - 4} rx={4} className="fill-(--hover)" />}
              {rect(m.received, -bar - 1, 'fill-(--chart-1)')}
              {rect(m.expenses, 1, 'fill-(--chart-2)')}
              <text x={x} y={H - 8} textAnchor="middle" className={cx('text-[10px]', i === months.length - 1 ? 'fill-(--fg)' : 'fill-(--fg-3)')}>{short(m.month)}</text>
            </g>
          )
        })}
      </svg>
      {hover !== null && (
        <div role="status" className="pointer-events-none absolute top-6 rounded-md bg-raised px-2.5 py-1.5 text-2xs shadow-(--shadow)"
          style={{ left: `calc(${((24 + hover * ((640 - 24) / months.length) + (640 - 24) / months.length / 2) / 640) * 100}% + ${hover > 3 ? -150 : 14}px)` }}>
          <p className="mb-0.5 font-medium">{monthLabel(months[hover].month)}</p>
          <p className="tnum text-fg-2">Received {money(months[hover].received)}</p>
          <p className="tnum text-fg-2">Expenses {money(months[hover].expenses)}</p>
          <p className="tnum font-medium">Profit {money(months[hover].profit)}</p>
        </div>
      )}
    </figure>
  )
}

function HBars({ rows, empty }: { rows: { label: string; value: number }[]; empty: string }) {
  if (!rows.length) return <p className="text-xs text-fg-3">{empty}</p>
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)))
  return (
    <ul className="flex flex-col gap-1.5">
      {rows.slice(0, 8).map((r) => (
        <li key={r.label} className="grid grid-cols-[8rem_minmax(0,1fr)_5rem] items-center gap-2 text-xs" title={`${r.label}: ${money(r.value)}`}>
          <span className="truncate">{r.label}</span>
          <span className="h-2.5"><span className={cx('block h-full rounded-r-[4px]', r.value < 0 ? 'bg-fg-4' : 'bg-(--chart-1)')} style={{ width: `${Math.max(1, (Math.abs(r.value) / max) * 100)}%` }} /></span>
          <span className={cx('tnum text-right', r.value < 0 && 'text-bad')}>{money(r.value)}</span>
        </li>
      ))}
    </ul>
  )
}

function Goal({ s }: { s: FinanceSummary }) {
  const settings = useApp((x) => x.settings)!
  const set = () => useApp.getState().go('settings')
  const rows = [
    s.goal.profit > 0 && { label: `Profit goal for ${monthLabel(s.month)}`, value: s.profit, goal: s.goal.profit },
    s.goal.revenue > 0 && { label: 'Monthly revenue goal', value: s.received, goal: s.goal.revenue }
  ].filter(Boolean) as { label: string; value: number; goal: number }[]
  if (!rows.length) return <p className="text-xs text-fg-3">No goal for this month. <button type="button" className="underline hover:text-fg-2" onClick={set}>Set monthly goals</button> (December 2026 has its own target: {money(settings.decemberProfitTarget)}).</p>
  return (
    <div className="flex flex-col gap-3" data-testid="goal">
      {rows.map((r) => {
        const pct = Math.max(0, Math.min(100, (r.value / r.goal) * 100))
        return (
          <div key={r.label}>
            <div className="mb-1 flex items-baseline justify-between text-xs"><span>{r.label}</span><span className="tnum text-fg-2">{money(r.value)} of {money(r.goal)} · {Math.round((r.value / r.goal) * 100)}%</span></div>
            <Progress value={pct} label={r.label} />
            {r.value < r.goal && <p className="mt-1 text-2xs text-fg-3">{money(r.goal - r.value)} to go. Only money received counts.</p>}
          </div>
        )
      })}
    </div>
  )
}

type Tab = 'payments' | 'invoices' | 'expenses' | 'time' | 'projects'

function Ledger({ s, month }: { s: FinanceSummary; month: string }) {
  const [tab, setTab] = useState<Tab>('payments')
  const payments = useRecords('payments')
  const invoices = useRecords('invoices')
  const expenses = useRecords('expenses')
  const time = useRecords('time')
  const clients = useRecords('clients').items ?? []
  const projects = useApp((x) => x.projects)
  const name = (clientId: string, projectId: string) => clients.find((c) => c.id === clientId)?.name ?? projects.find((p) => p.id === projectId)?.client ?? ''
  const project = (id: string) => projects.find((p) => p.id === id)?.name ?? ''
  const states = invoiceStates(invoices.items ?? [], payments.items ?? [], today())
  const del = (fn: () => void, what: string) => { if (confirm(`Delete this ${what}? This cannot be undone.`)) fn() }
  const row = 'flex h-9 items-center gap-3 border-b border-line px-4 text-xs'

  const body = {
    payments: (payments.items ?? []).filter((p) => p.receivedAt.startsWith(month)).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)).map((p) => (
      <div key={p.id} className={row} data-row="payment">
        <span className="tnum w-16 text-fg-3">{shortDate(p.receivedAt)}</span>
        <span className="min-w-0 flex-1 truncate">{name(p.clientId, p.projectId) || 'No client'}{p.projectId && <span className="text-fg-3"> · {project(p.projectId)}</span>}</span>
        <span className="w-32 truncate text-fg-3">{p.method}{p.invoiceId ? ` · ${(invoices.items ?? []).find((i) => i.id === p.invoiceId)?.number ?? ''}` : ''}</span>
        <span className="tnum w-28 text-right">{money(gbp(p))}{p.currency !== 'GBP' && <span className="block text-2xs text-fg-4">{p.amount} {p.currency} at {p.rate}</span>}</span>
        <IconButton label="Delete payment" icon={Trash2} onClick={() => del(() => void payments.remove(p.id), 'payment')} />
      </div>
    )),
    invoices: states.sort((a, b) => b.invoice.issuedAt.localeCompare(a.invoice.issuedAt)).map((st) => (
      <div key={st.invoice.id} className={row} data-row="invoice">
        <span className="w-28 font-mono text-2xs">{st.invoice.number}</span>
        <span className="min-w-0 flex-1 truncate">{name(st.invoice.clientId, st.invoice.projectId) || 'No client'}</span>
        <span className="tnum w-24 text-fg-3">due {shortDate(st.invoice.dueAt) || '—'}</span>
        <span className={cx('w-24', st.invoice.status === 'void' ? 'text-fg-4' : st.settled ? 'text-ok' : st.overdue ? 'text-bad' : st.invoice.status === 'draft' ? 'text-fg-3' : 'text-warn')}>
          {st.invoice.status === 'void' ? 'Void' : st.settled ? 'Paid' : st.invoice.status === 'draft' ? 'Draft' : st.overdue ? 'Overdue' : st.paid ? `${money(st.due)} left` : 'Unpaid'}
        </span>
        <span className="tnum w-24 text-right">{money(gbp(st.invoice))}</span>
        <span className="flex w-48 justify-end gap-1">
          <IconButton label={`Save invoice ${st.invoice.number} as PDF`} icon={FileDown} onClick={async () => {
            if (!useApp.getState().settings?.paymentDetails.trim() && st.invoice.status !== 'void' && !st.settled) {
              toast.message('Tip: add your payment details', { description: 'Settings › Business › Payment details are printed on unpaid invoices.' })
            }
            const path = await attempt(() => api('invoices.pdf', { id: st.invoice.id }), 'Invoice PDF not saved')
            if (path) toast.success('Invoice saved as PDF', { description: path })
          }} />
          {st.invoice.status === 'draft' && <Button size="sm" onClick={() => void invoices.save(st.invoice.id, { ...st.invoice, status: 'sent' })}>Mark sent</Button>}
          {st.invoice.status === 'sent' && !st.settled && <Button size="sm" icon={PoundSterling} onClick={() => openDialog('payment', { invoiceId: st.invoice.id, clientId: st.invoice.clientId, projectId: st.invoice.projectId })}>Paid</Button>}
          {st.invoice.status !== 'void' && !st.paid && <Tip label="Cancel this invoice. It stays in the list for your records."><Button size="sm" variant="ghost" onClick={() => void invoices.save(st.invoice.id, { ...st.invoice, status: 'void' })}>Void</Button></Tip>}
          <IconButton label="Delete invoice" icon={Trash2} onClick={() => del(() => void invoices.remove(st.invoice.id), 'invoice')} />
        </span>
      </div>
    )),
    expenses: (expenses.items ?? []).filter((e) => expenseIn(e, month) > 0).sort((a, b) => b.spentAt.localeCompare(a.spentAt)).map((e) => (
      <div key={e.id} className={row} data-row="expense">
        <span className="tnum w-16 text-fg-3">{e.recurring ? 'Monthly' : shortDate(e.spentAt)}</span>
        <span className="min-w-0 flex-1 truncate">{e.description}{e.projectId && <span className="text-fg-3"> · {project(e.projectId)}</span>}</span>
        <span className="w-24 text-fg-3">{EXPENSE_LABELS[e.category]}</span>
        {e.recurring && !e.endedAt && <Tip label="Stop counting it from next month"><Button size="sm" variant="ghost" onClick={() => void expenses.save(e.id, { ...e, endedAt: `${month}-28` })}>Cancel</Button></Tip>}
        <span className="tnum w-24 text-right">{money(gbp(e))}</span>
        <IconButton label="Delete expense" icon={Trash2} onClick={() => del(() => void expenses.remove(e.id), 'expense')} />
      </div>
    )),
    time: (time.items ?? []).filter((t) => t.date.startsWith(month)).sort((a, b) => b.date.localeCompare(a.date)).map((t) => (
      <div key={t.id} className={row} data-row="time">
        <span className="tnum w-16 text-fg-3">{shortDate(t.date)}</span>
        <span className="min-w-0 flex-1 truncate">{project(t.projectId) || 'Deleted project'}<span className="text-fg-3"> · {t.note}</span></span>
        <span className="tnum w-24 text-right">{duration(t.minutes * 60_000)}</span>
        <IconButton label="Delete time entry" icon={Trash2} onClick={() => del(() => void time.remove(t.id), 'time entry')} />
      </div>
    )),
    projects: s.projects.filter((p) => p.received || p.invoiced || p.expenses || p.minutes || p.price).sort((a, b) => b.profit - a.profit).map((p) => (
      <div key={p.id} className={row} data-row="project">
        <span className="min-w-0 flex-1 truncate">{p.name}<span className="text-fg-3"> · {p.client}</span></span>
        <span className="tnum w-20 text-right text-fg-3">{money(p.price)}</span>
        <span className="tnum w-20 text-right">{money(p.received)}</span>
        <span className="tnum w-20 text-right text-fg-3">{money(p.expenses)}</span>
        <span className={cx('tnum w-20 text-right font-medium', p.profit < 0 && 'text-bad')}>{money(p.profit)}</span>
        <span className="tnum w-16 text-right text-fg-3">{p.minutes ? duration(p.minutes * 60_000) : '—'}</span>
        <Tip label={`Agent ${duration(p.agentMs)} · render ${duration(p.renderMs)}. Not counted in your hourly rate.`}><span className="tnum w-24 text-right text-fg-4">{duration(p.agentMs + p.renderMs)}</span></Tip>
        <span className="tnum w-20 text-right">{p.hourly ? `${money(p.hourly)}/h` : '—'}</span>
      </div>
    ))
  }[tab]

  return (
    <section>
      <div className="flex h-10 items-center gap-2 border-b border-line px-4">
        <Segmented label="Records" value={tab} onChange={setTab} options={[
          { value: 'payments', label: 'Payments' }, { value: 'invoices', label: 'Invoices' }, { value: 'expenses', label: 'Expenses' },
          { value: 'time', label: 'Time' }, { value: 'projects', label: 'Projects' }]} />
        <span className="text-2xs text-fg-4">{tab === 'invoices' || tab === 'projects' ? 'All time' : monthLabel(month)}</span>
      </div>
      {tab === 'projects' && (
        <div className="flex h-7 items-center gap-3 border-b border-line px-4 text-2xs text-fg-4">
          <span className="flex-1">Project</span><span className="w-20 text-right">Price</span><span className="w-20 text-right">Received</span><span className="w-20 text-right">Costs</span>
          <span className="w-20 text-right">Profit</span><span className="w-16 text-right">Your time</span><span className="w-24 text-right">Agent + render</span><span className="w-20 text-right">Per hour</span><span className="w-0" />
        </div>
      )}
      {body.length ? body : <p className="px-4 py-3 text-xs text-fg-3">Nothing recorded {tab === 'invoices' || tab === 'projects' ? 'yet' : 'this month'}.</p>}
    </section>
  )
}

export function Finances() {
  const [month, setMonth] = useState(thisMonth())
  const [s, setS] = useState<FinanceSummary | null>(null)
  const [view, setView] = useState<'chart' | 'table'>('chart')
  const settings = useApp((x) => x.settings)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const on = () => setVersion((v) => v + 1)
    window.addEventListener('studio:records', on)
    return () => window.removeEventListener('studio:records', on)
  }, [])
  useEffect(() => { void attempt(() => api('business.finance', { month }), 'Could not total the figures').then((x) => x && setS(x)) }, [month, version, settings])
  const byClient = useMemo(() => s?.byClient.map((c) => ({ label: c.name, value: c.received })) ?? [], [s])
  const byType = useMemo(() => s?.byType.map((t) => ({ label: t.type, value: t.profit })) ?? [], [s])

  return (
    <Page title="Finances" actions={<>
      <div className="flex items-center gap-1">
        <IconButton label="Previous month" icon={ChevronLeft} onClick={() => setMonth(addMonths(month, -1))} />
        <span className="tnum w-32 text-center text-xs font-medium">{monthLabel(month)}</span>
        <IconButton label="Next month" icon={ChevronRight} disabled={month >= thisMonth()} onClick={() => setMonth(addMonths(month, 1))} />
      </div>
      <Button icon={Clock} onClick={() => openDialog('time')}>Log time</Button>
      <Button icon={Receipt} onClick={() => openDialog('expense')}>Expense</Button>
      <Button icon={FileText} onClick={() => openDialog('invoice')}>Invoice</Button>
      <Button variant="primary" icon={PoundSterling} onClick={() => openDialog('payment')}>Record payment</Button>
    </>}>
      {!s ? <Spinner label="Totalling" /> : (
        <div data-testid="finances" className="flex flex-col gap-4 p-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6">
            <Tile label="Money received" value={s.received} hint="Payments that arrived this month" />
            <Tile label="Expenses" value={s.expenses} hint="Including monthly subscriptions" />
            <Tile label="Profit before tax" value={s.profit} hint="Received minus expenses" tone={s.profit < 0 ? 'text-bad' : undefined} />
            <Tile label="Outstanding invoices" value={s.outstanding} hint={s.overdue ? `${money(s.overdue)} overdue · not received` : 'Sent, not yet paid · not received'} tone={s.overdue ? 'text-warn' : undefined} />
            <Tile label="Booked future revenue" value={s.booked} hint="Agreed prices not yet invoiced" />
            <Tile label="Recurring monthly revenue" value={s.recurringMonthly} hint="Retainers of recurring clients" />
          </div>
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <section className="rounded-xl border border-line bg-raised/30 px-5 py-4 backdrop-blur-sm">
              <div className="mb-2 flex items-center justify-between"><h3 className="label">Last six months</h3>
                <Segmented label="Show as" value={view} onChange={setView} options={[{ value: 'chart', label: 'Chart' }, { value: 'table', label: 'Table' }]} /></div>
              {view === 'chart' ? <MonthlyChart months={s.months} /> : (
                <table className="w-full text-xs">
                  <thead><tr className="text-2xs text-fg-4"><th className="py-1 text-left font-normal">Month</th><th className="text-right font-normal">Received</th><th className="text-right font-normal">Expenses</th><th className="text-right font-normal">Profit</th></tr></thead>
                  <tbody>{s.months.map((m) => (
                    <tr key={m.month} className="tnum border-t border-line"><td className="py-1.5">{monthLabel(m.month)}</td><td className="text-right">{money(m.received)}</td><td className="text-right">{money(m.expenses)}</td><td className={cx('text-right font-medium', m.profit < 0 && 'text-bad')}>{money(m.profit)}</td></tr>
                  ))}</tbody>
                </table>
              )}
            </section>
            <section className="flex flex-col gap-4 rounded-xl border border-line bg-raised/30 px-5 py-4 backdrop-blur-sm">
              <div><h3 className="label mb-2">Goal</h3><Goal s={s} /></div>
              {s.byCategory.length > 0 && <div><h3 className="label mb-2">Costs this month</h3>
                <p className="text-xs text-fg-2">{s.byCategory.map((c) => `${c.category} ${money(c.amount)}`).join(' · ')}</p></div>}
            </section>
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            <section className="rounded-xl border border-line bg-raised/30 px-5 py-4 backdrop-blur-sm"><h3 className="label mb-2">Received by client, all time</h3><HBars rows={byClient} empty="No payments recorded yet." /></section>
            <section className="rounded-xl border border-line bg-raised/30 px-5 py-4 backdrop-blur-sm"><h3 className="label mb-2">Profit by project type, all time</h3><HBars rows={byType} empty="No paid projects yet." /></section>
          </div>
          <Ledger s={s} month={month} />
        </div>
      )}
    </Page>
  )
}
