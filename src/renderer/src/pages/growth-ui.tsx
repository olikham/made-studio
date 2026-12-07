/** The money side of outreach: the plan to reach the goal, past clients to get back to, the rate card and what is working. */
import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowRight, Copy, Info, Plus, X } from 'lucide-react'
import type { FinanceSummary, Prospect } from '@shared/business'
import { checkIns, checkInMessage, goalPlan, marginRate, typicalDeal, whatsWorking, type MessageNote, type WorkingRow } from '@shared/growth'
import { DEFAULT_RATE_CARD, proposalValue, type Package, type Proposal, type RateCard } from '@shared/proposals'
import { api, attempt, cx, money, useApp } from '../lib'
import { Button, Field, IconButton, Textarea, Tip } from '../ui'
import { NumberField, Section, TextField, copy, thisMonth, today, useRecords } from './business-ui'

// ---------------------------------------------------------------- goal plan

/** This month's profit goal turned into outreach: how many projects, conversations and messages it takes. */
export function GoalStrip({ prospects, proposals, onSetGoal }: { prospects: Prospect[]; proposals: Proposal[]; onSetGoal: () => void }) {
  const settings = useApp((s) => s.settings)
  const [summary, setSummary] = useState<FinanceSummary | null>(null)
  useEffect(() => { void attempt(() => api('business.finance', { month: thisMonth() }), 'Could not total the figures').then((x) => x && setSummary(x)) }, [settings?.monthlyProfitGoal, settings?.decemberProfitTarget])
  if (!summary) return null
  const goal = summary.goal.profit
  if (!goal) return (
    <div className="flex items-center gap-3 border-b border-line px-6 py-3 text-xs">
      <span className="flex-1 text-fg-2">Set a monthly profit goal and this page works out how much outreach it takes.</span>
      <Button size="sm" onClick={onSetGoal}>Set a goal</Button>
    </div>
  )
  const won = [...proposals.filter((p) => p.status === 'accepted').map(proposalValue), ...summary.projects.map((p) => p.price)]
  const dealSize = typicalDeal({ won, firstPrice: settings?.outreach.price ?? 0 })
  const unpaid = summary.booked + summary.outstanding
  const plan = goalPlan({ goal, profit: summary.profit, booked: unpaid, dealSize, today: today(), prospects, marginRate: marginRate(summary.months) })
  const pct = Math.min(100, Math.round((plan.secured / goal) * 100))
  const waiting = proposals.filter((p) => p.status === 'sent').reduce((n, p) => n + proposalValue(p), 0)
  const own = plan.rates.own.reply ? 'your reply rate' : 'a typical reply rate'
  return (
    <section className="border-b border-line px-6 py-4" data-testid="goal-plan" aria-label="Plan to reach the goal">
      <div className="flex items-baseline gap-3">
        <h3 className="text-sm font-semibold">This month</h3>
        <span className="tnum text-xs text-fg-2" data-testid="goal-secured" title={unpaid > 0 ? `Unpaid money counts at ${Math.round(marginRate(summary.months) * 100)}%, the share that has been profit so far.` : undefined}>
          {money(summary.profit)} profit{unpaid > 0 ? ` + ${money(unpaid)} invoiced or agreed, not yet paid` : ''} · goal {money(goal)}
        </span>
        {waiting > 0 && <span className="tnum text-2xs text-fg-3">· {money(waiting)} in proposals waiting</span>}
        <span className="flex-1" />
        <span className="tnum text-2xs text-fg-3">{plan.daysLeft} {plan.daysLeft === 1 ? 'day' : 'days'} left</span>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Profit goal">
        <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
      </div>
      {plan.remaining > 0 ? (
        <div className="mt-3 flex items-start gap-6">
          {[[plan.deals, plan.deals === 1 ? 'project' : 'projects', `at about ${money(plan.dealSize)}`], [plan.conversations, 'conversations', `${Math.round(plan.rates.win * 100)}% become work`], [plan.messages, 'new leads to message', `at ${own} (${Math.round(plan.rates.reply * 100)}%)`], [plan.perWeek, 'a week', 'first messages']].map(([n, label, hint]) => (
            <div key={String(label)} className="min-w-0">
              <p className="tnum text-lg leading-none font-semibold tracking-[-0.02em]">{n}</p>
              <p className="mt-1 text-2xs text-fg-2">{label}</p>
              <p className="text-2xs text-fg-4">{hint}</p>
            </div>
          ))}
        </div>
      ) : <p className="mt-2 text-xs text-ok">The goal is covered. Keep the follow-ups going so next month starts full.</p>}
      {plan.remaining > 0 && (plan.stretch || plan.daysLeft < 10) && (
        <p className="mt-3 flex items-start gap-1.5 text-2xs text-fg-3"><Info size={12} className="mt-px shrink-0" />
          {plan.stretch ? 'That pace is more than one person can send well. Lean on past clients, referrals and the proposals already out: they convert far better than cold messages.' : 'New leads rarely pay inside ten days. Chase the proposals and past clients below first; first messages now fill next month.'}
        </p>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- past clients

export function CheckIns({ prospects }: { prospects: Prospect[] }) {
  const clients = useRecords('clients').items ?? []
  const projects = useApp((s) => s.projects)
  const settings = useApp((s) => s.settings)
  const list = checkIns({ clients, projects, prospects, today: today() }).slice(0, 5)
  if (!list.length) return null
  return (
    <section className="border-b border-line" data-testid="today-check-ins">
      <h3 className="flex items-baseline gap-2 px-6 pt-5 pb-1 text-sm font-semibold">Past clients<span className="tnum text-2xs font-normal text-fg-4">{list.length}</span></h3>
      <p className="px-6 pb-2 text-2xs text-fg-3">The easiest work to win. Copy a short note, make it personal, send it yourself.</p>
      {list.map((c) => {
        const last = projects.filter((p) => p.clientId === c.client.id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
        const message = checkInMessage(c, { sender: settings?.businessName ?? '', offer: settings?.outreach.firstProject ?? '', lastVideo: last?.name ?? '' })
        return (
          <div key={c.client.id} className="flex items-center gap-4 border-b border-line px-6 py-2.5 last:border-0" data-testid="check-in">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{c.client.company || c.client.name}</span>
              <span className="block truncate text-2xs text-fg-3">{c.kind === 'repeat' ? 'Next video' : 'Testimonial and intro'} · {c.why}</span>
            </span>
            <Button size="sm" icon={Copy} onClick={() => void copy(message, 'Note copied')}>Copy note</Button>
            <IconButton label={`Open ${c.client.name}`} icon={ArrowRight} onClick={() => { useApp.setState({ focus: c.client.id }); useApp.getState().go('clients') }} />
          </div>
        )
      })}
    </section>
  )
}

// ---------------------------------------------------------------- message check

export function MessageCheck({ notes }: { notes: MessageNote[] }) {
  if (!notes.length) return null
  return (
    <ul className="mt-2 flex flex-col gap-1" data-testid="message-check" aria-label="Message check">
      {notes.map((n) => (
        <li key={n.text} className={cx('flex items-start gap-1.5 text-2xs', n.level === 'warn' ? 'text-warn' : 'text-fg-3')}>
          {n.level === 'warn' ? <AlertTriangle size={12} className="mt-px shrink-0" /> : <Info size={12} className="mt-px shrink-0" />}{n.text}
        </li>
      ))}
    </ul>
  )
}

// ---------------------------------------------------------------- rate card

export function RateCardSection() {
  const saved = useApp((s) => s.settings?.rateCard) ?? DEFAULT_RATE_CARD
  const [card, setCard] = useState<RateCard>(saved)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const set = (patch: Partial<RateCard>) => {
    const next = { ...card, ...patch }
    setCard(next)
    if (timer.current) clearTimeout(timer.current)
    // Saved only when every package has a name: the settings check refuses a nameless one.
    if (next.packages.every((p) => p.name.trim())) timer.current = setTimeout(() => void useApp.getState().saveSettings({ rateCard: next }), 500)
  }
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const setPkg = (i: number, patch: Partial<Package>) => set({ packages: card.packages.map((p, j) => (j === i ? { ...p, ...patch } : p)) })
  return (
    <Section title="Rate card" action={<Button size="sm" icon={Plus} disabled={card.packages.length >= 4} onClick={() => set({ packages: [...card.packages, { name: 'New option', summary: '', deliverables: [], turnaround: 5, revisions: 2, price: 0 }] })}>Option</Button>}>
      <p className="mb-3 text-2xs text-fg-3">Every new proposal starts from these. Price the middle option for the client you want most.</p>
      <div className="flex flex-col gap-3" data-testid="rate-card">
        {card.packages.map((p, i) => (
          <div key={i} className="grid grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,0.8fr))_auto] items-end gap-2 border-b border-line pb-3 last:border-0">
            <TextField label="Option" value={p.name} onChange={(name) => setPkg(i, { name })} />
            <NumberField label="Price (£)" value={p.price} onChange={(v) => setPkg(i, { price: v ?? 0 })} />
            <NumberField label="Days" step="1" value={p.turnaround} onChange={(v) => setPkg(i, { turnaround: Math.round(v ?? 0) })} />
            <NumberField label="Rounds" step="1" value={p.revisions} onChange={(v) => setPkg(i, { revisions: Math.round(v ?? 0) })} />
            <IconButton label={`Remove ${p.name}`} icon={X} disabled={card.packages.length < 2} onClick={() => set({ packages: card.packages.filter((_, j) => j !== i) })} />
            <Field label="Includes" className="col-span-5" hint="One item per line.">
              <Textarea rows={2} value={p.deliverables.join('\n')} onChange={(e) => setPkg(i, { deliverables: e.target.value.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 12) })} />
            </Field>
          </div>
        ))}
        <div className="grid grid-cols-2 gap-3">
          <NumberField label="Deposit (%)" step="5" value={card.deposit} onChange={(v) => set({ deposit: Math.max(0, Math.min(100, v ?? 0)) })} />
          <NumberField label="Proposals stand for (days)" step="1" value={card.validDays} onChange={(v) => set({ validDays: Math.max(1, Math.round(v ?? 14)) })} />
        </div>
      </div>
    </Section>
  )
}

// ---------------------------------------------------------------- what is working

function WorkingTable({ title, rows }: { title: string; rows: WorkingRow[] }) {
  if (!rows.length) return null
  return (
    <div className="mb-4 last:mb-0">
      <p className="mb-1 text-2xs font-medium text-fg-3">{title}</p>
      <table className="w-full text-xs">
        <tbody>
          {rows.slice(0, 6).map((r) => (
            <tr key={r.key} className="border-b border-line last:border-0">
              <td className="py-1.5 pr-2">{r.label}</td>
              <td className="tnum w-20 py-1.5 text-right text-fg-3">{r.contacted} sent</td>
              <td className="tnum w-20 py-1.5 text-right text-fg-3">{r.replied} replied</td>
              <td className="tnum w-14 py-1.5 text-right">{r.replyRate === null ? <Tip label="Shown after three messages"><span className="text-fg-4">–</span></Tip> : `${r.replyRate}%`}</td>
              <td className="tnum w-14 py-1.5 text-right text-fg-3">{r.won} won</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Working({ prospects }: { prospects: Prospect[] }) {
  const w = whatsWorking(prospects)
  return (
    <Section title="What is working">
      {w.contacted < 5 ? <p className="text-xs text-fg-3">After a few more messages this shows which plays, types of business and lead sources get replies, so you can do more of what works.</p> : (
        <div data-testid="whats-working">
          <WorkingTable title="By play" rows={w.plays} />
          <WorkingTable title="By type of business" rows={w.segments} />
          <WorkingTable title="By lead source" rows={w.sources} />
        </div>
      )}
    </Section>
  )
}
