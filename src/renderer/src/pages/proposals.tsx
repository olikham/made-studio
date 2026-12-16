/**
 * Proposals: their goal, how you will get there and three priced options, saved as a PDF or copied as text.
 * Accepting one makes the client and a draft deposit invoice. Nothing is sent from here: the user sends it.
 */
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { ArrowRight, Check, Clapperboard, Copy, FileDown, FileText, Plus, ReceiptText, RotateCcw, Send, Wand, Star, Trash2, X } from 'lucide-react'
import { canPublish, type Prospect } from '@shared/business'
import { bestResult, resultLine, resultsFor } from '@shared/case-study'
import { LandingNote } from './capacity'
import {
  DEFAULT_RATE_CARD, PROPOSAL_LABELS, PROPOSAL_STATUSES, addWorkingDays, expired, newProposal, proposalProblems, proposalText, proposalValue, split,
  type Package, type Proposal, type ProposalInput, type RateCard
} from '@shared/proposals'
import { proposalFollowUp } from '@shared/growth'
import { api, attempt, cx, useApp } from '../lib'
import { Button, Dialog, Empty, Field, IconButton, Input, Select, Textarea, Tip } from '../ui'
import { ActionEditor, useActionEditor } from '../editors'
import { ListRow, MasterDetail, NumberField, SaveState, Section, TextField, copy, shortDate, today, useAutosave, useRecords } from './business-ui'

const OPEN_STATES = ['draft', 'sent'] as const
/** Whole amounts without pence, like the rest of the business pages; any currency. */
const money = (n: number, currency: string) => {
  try { return new Intl.NumberFormat('en-GB', { style: 'currency', currency, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n) } catch { return `${n} ${currency}` }
}
const STATUS_TONE: Record<Proposal['status'], string> = { draft: 'text-fg-3', sent: 'text-accent', accepted: 'text-ok', declined: 'text-fg-4' }

/** Makes a proposal from the rate card for a lead and returns it, or the one already open for that lead. */
export async function proposalForLead(p: Prospect, card: RateCard | undefined, existing: Proposal[]): Promise<Proposal | null> {
  const open = existing.find((x) => x.prospectId === p.id && (OPEN_STATES as readonly string[]).includes(x.status))
  if (open) return open
  const goal = p.history.filter((h) => h.direction === 'in').at(-1)?.summary ?? ''
  const data = newProposal({ recipient: p.company, goal: goal.slice(0, 2000), card: card ?? DEFAULT_RATE_CARD, today: today(), prospectId: p.id, clientId: p.clientId })
  const record = (await attempt(() => api('records.save', { kind: 'proposals', id: null, data }), 'Could not start the proposal')) as Proposal | undefined
  if (record) window.dispatchEvent(new CustomEvent('studio:records', { detail: 'proposals' }))
  return record ?? null
}

/** Sent proposals that need a nudge today: three days after sending, then on the day they expire. */
export const proposalsToChase = (list: Proposal[], on: string) =>
  list.filter((p) => p.status === 'sent' && p.sentAt && proposalFollowUp(p.sentAt, p.validUntil) <= on)

// ---------------------------------------------------------------- one package

function PackageEditor({ pkg, index, recommended, count, onChange, onRecommend, onRemove, deposit, currency }: {
  pkg: Package; index: number; recommended: boolean; count: number; deposit: number; currency: string
  onChange: (p: Partial<Package>) => void; onRecommend: () => void; onRemove: () => void
}) {
  const [items, setItems] = useState(pkg.deliverables.join('\n'))
  useEffect(() => { setItems(pkg.deliverables.join('\n')) }, [pkg.deliverables.join('\n')])
  const money2 = split(pkg.price, deposit)
  return (
    <div data-testid="package" className={cx('flex min-w-0 flex-col gap-2.5 rounded-md border p-3', recommended ? 'border-accent/50' : 'border-line')}>
      <div className="flex items-center gap-2">
        <Input aria-label={`Package ${index + 1} name`} className="font-medium" value={pkg.name} onChange={(e) => onChange({ name: e.target.value })} />
        <Tip label={recommended ? 'Shown as recommended' : 'Show as recommended'}>
          <IconButton label={`Recommend ${pkg.name}`} icon={Star} onClick={onRecommend} className={recommended ? 'text-accent' : undefined} aria-pressed={recommended} />
        </Tip>
        {count > 1 && <IconButton label={`Remove ${pkg.name}`} icon={X} onClick={onRemove} />}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <NumberField label={`Price (${currency})`} value={pkg.price} onChange={(v) => onChange({ price: v ?? 0 })} />
        <NumberField label="Days to first cut" step="1" value={pkg.turnaround} onChange={(v) => onChange({ turnaround: Math.round(v ?? 0) })} />
        <NumberField label="Rounds" step="1" value={pkg.revisions} onChange={(v) => onChange({ revisions: Math.round(v ?? 0) })} />
      </div>
      <TextField label="Who it suits" value={pkg.summary} onChange={(summary) => onChange({ summary })} />
      <Field label="What is included" hint="One item per line.">
        <Textarea rows={4} value={items} onChange={(e) => { setItems(e.target.value); onChange({ deliverables: e.target.value.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 12) }) }} />
      </Field>
      {deposit > 0 && deposit < 100 && pkg.price > 0 && <p className="tnum text-2xs text-fg-3">{money(money2.deposit, currency)} to start · {money(money2.balance, currency)} on delivery</p>}
    </div>
  )
}

// ---------------------------------------------------------------- accepting

function AcceptDialog({ p, open, onClose, onDone }: { p: Proposal; open: boolean; onClose: () => void; onDone: (r: { clientId: string; invoiceId: string }) => void }) {
  // A proposal trimmed to fewer options can still name a recommended one that is gone.
  const initial = () => Math.max(0, Math.min(p.chosen >= 0 ? p.chosen : p.recommended, p.packages.length - 1))
  const [chosen, setChosen] = useState(initial)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) setChosen(initial()) }, [open])
  const pkg = p.packages[chosen]
  const run = async () => {
    setBusy(true)
    const result = await attempt(() => api('proposals.accept', { id: p.id, chosen }), 'Could not record the decision')
    setBusy(false)
    if (!result) return
    for (const kind of ['proposals', 'clients', 'invoices', 'prospects', 'opportunities']) window.dispatchEvent(new CustomEvent('studio:records', { detail: kind }))
    onDone(result)
    onClose()
  }
  return (
    <Dialog open={open} onClose={() => !busy && onClose()} width={520} title="They said yes"
      description="Pick the option they chose. Made Studio makes the client and a draft deposit invoice for you to check and send."
      footer={<><Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" icon={Check} busy={busy} disabled={!pkg} onClick={() => void run()}>Accept {pkg?.name}</Button></>}>
      <div role="radiogroup" aria-label="Chosen option" className="flex flex-col gap-1.5">
        {p.packages.map((x, i) => (
          <button key={i} type="button" role="radio" aria-checked={chosen === i} onClick={() => setChosen(i)}
            className={cx('flex items-center gap-3 rounded-md border px-3 py-2 text-left transition-colors duration-100', chosen === i ? 'border-accent/50 bg-accent-soft' : 'border-line hover:border-line-strong')}>
            <span className="min-w-0 flex-1"><span className="block font-medium">{x.name}</span><span className="block truncate text-2xs text-fg-3">{x.summary || x.deliverables.join(', ')}</span></span>
            <span className="tnum text-sm">{money(x.price, p.currency)}</span>
          </button>
        ))}
      </div>
      {pkg && open && <div className="mt-3"><LandingNote name={p.title} type="" deadline={addWorkingDays(today(), pkg.turnaround)} /></div>}
      {pkg && <p className="tnum mt-3 text-xs text-fg-2">{p.deposit > 0 ? `Draft invoice: ${money(split(pkg.price, p.deposit).deposit, p.currency)} (${p.deposit}% deposit).` : `Draft invoice: ${money(pkg.price, p.currency)}.`} Nothing is sent.</p>}
    </Dialog>
  )
}

// ---------------------------------------------------------------- one proposal

function ProposalDetail({ p, save, remove, lead }: { p: Proposal; save: (id: string, data: Proposal) => Promise<unknown>; remove: () => void; lead: Prospect | null }) {
  const { draft, change, state, flush } = useAutosave(p, save)
  const { put } = useRecords('proposals')
  const prospects = useRecords('prospects')
  const settings = useApp((s) => s.settings)
  const [busy, setBusy] = useState<'draft' | 'pdf' | null>(null)
  const [accepting, setAccepting] = useState(false)
  const choice = useActionEditor('proposal')
  if (!draft) return null
  const problems = proposalProblems(draft)
  const card = settings?.rateCard ?? DEFAULT_RATE_CARD
  const setPackage = (i: number, patch: Partial<Package>) => change({ packages: draft.packages.map((x, j) => (j === i ? { ...x, ...patch } : x)) })
  const removePackage = (i: number) => change({ packages: draft.packages.filter((_, j) => j !== i), recommended: Math.max(0, Math.min(draft.recommended > i ? draft.recommended - 1 : draft.recommended, draft.packages.length - 2)) })
  const closed = draft.status === 'accepted' || draft.status === 'declined'

  const ai = async () => {
    const editorId = await choice.start()
    if (!editorId) return
    await flush()
    setBusy('draft')
    const result = await attempt(() => api('ai.proposal', { id: p.id, editorId }), 'The draft did not finish')
    setBusy(null)
    if (result) { put(result.record); toast.success(`${result.editor} drafted the proposal`, { description: 'Prices and terms are unchanged. Read every line before sending.' }) }
  }
  const pdf = async () => {
    await flush()
    setBusy('pdf')
    const path = await attempt(() => api('proposals.pdf', { id: p.id }), 'Could not save the PDF')
    setBusy(null)
    if (path) toast.success('Proposal saved', { description: path })
  }
  const markSent = async () => {
    const on = today()
    change({ status: 'sent', sentAt: on })
    if (lead && !['won', 'lost'].includes(lead.status)) {
      await prospects.save(lead.id, {
        ...lead, status: 'proposal', followUp: proposalFollowUp(on, draft.validUntil),
        history: [...lead.history, { id: crypto.randomUUID(), at: on, channel: lead.email ? 'Email' : 'Other', summary: `Sent the proposal “${draft.title}” (${money(proposalValue(draft), draft.currency)} recommended).`, direction: 'out' }]
      })
    }
    toast.success('Marked as sent', { description: `Follow up on ${shortDate(proposalFollowUp(on, draft.validUntil))} if they have not answered.` })
  }
  const declined = async () => {
    change({ status: 'declined', decidedAt: today() })
    if (lead && !['won', 'lost'].includes(lead.status)) await prospects.save(lead.id, { ...lead, status: 'lost', followUp: '' })
  }

  return (
    <div data-testid="proposal-detail">
      <header className="flex items-center gap-3 border-b border-line px-6 py-3">
        <div className="min-w-0 flex-1">
          <Input aria-label="Proposal title" className="!h-8 border-transparent bg-transparent px-0 text-base font-semibold tracking-[-0.01em] hover:border-line focus:border-line" value={draft.title} onChange={(e) => change({ title: e.target.value })} />
          <p className="truncate text-2xs text-fg-3">{[draft.recipient && `For ${draft.recipient}`, lead && `Lead: ${lead.company}`, draft.sentAt && `Sent ${shortDate(draft.sentAt)}`, draft.decidedAt && `${PROPOSAL_LABELS[draft.status]} ${shortDate(draft.decidedAt)}`].filter(Boolean).join(' · ')}</p>
        </div>
        <SaveState state={state} />
        <Select label="Status" className="w-32" value={draft.status} onChange={(status) => change({ status })} options={PROPOSAL_STATUSES.map((s) => ({ value: s, label: PROPOSAL_LABELS[s] }))} />
        <IconButton label="Delete proposal" icon={Trash2} onClick={remove} />
      </header>

      <div className="flex flex-wrap items-center gap-2 border-b border-line px-6 py-3">
        {!closed && <ActionEditor choice={choice} />}
        <Button icon={Wand} busy={busy === 'draft'} disabled={!choice.ready || closed} onClick={() => void ai()}>{draft.approach ? 'Redraft words' : 'Draft the words'}</Button>
        <Button icon={FileDown} busy={busy === 'pdf'} onClick={() => void pdf()}>Save PDF</Button>
        <Button icon={Copy} onClick={() => void copy(proposalText(draft, { name: settings?.businessName ?? '' }), 'Proposal copied as text')}>Copy as text</Button>
        <span className="flex-1" />
        {draft.status === 'draft' && <Tip label={problems.length ? problems[0] : 'Logs it on the lead and sets a follow-up'}><span><Button icon={Send} disabled={problems.length > 0} onClick={() => void markSent()}>I sent it</Button></span></Tip>}
        {!closed && <Button variant="ghost" onClick={() => void declined()}>Declined</Button>}
        {draft.status !== 'accepted' && <Button variant="primary" icon={Check} onClick={() => { void flush(); setAccepting(true) }}>They said yes</Button>}
        {draft.status === 'accepted' && <>
          {draft.projectId && useApp.getState().projects.some((x) => x.id === draft.projectId)
            ? <Button icon={Clapperboard} onClick={() => useApp.getState().go('workspace', draft.projectId)}>Open project</Button>
            : <Button icon={Clapperboard} onClick={() => useApp.setState({ clientChoice: draft.clientId, proposalChoice: draft.id, newProject: true })}>Start the video</Button>}
          {draft.invoiceId && <Button variant="ghost" icon={ReceiptText} onClick={() => { useApp.setState({ focus: draft.invoiceId }); useApp.getState().go('finances') }}>Open invoice</Button>}
        </>}
      </div>
      {problems.length > 0 && draft.status === 'draft' && (
        <ul className="border-b border-line px-6 py-2.5 text-2xs text-warn" data-testid="proposal-problems">
          {problems.map((x) => <li key={x}>{x}</li>)}
        </ul>
      )}
      {expired(draft, today()) && <p className="border-b border-line px-6 py-2.5 text-2xs text-warn">This passed its date on {shortDate(draft.validUntil)}. Follow up once, then mark it declined or extend the date.</p>}

      <div className="grid xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="xl:border-r xl:border-line">
          <Section title="Their goal">
            <Textarea aria-label="Their goal" rows={3} value={draft.goal} placeholder="What the video has to do for them, in their words: launch the app, lower ad costs, explain the product in 20 seconds." onChange={(e) => change({ goal: e.target.value })} />
          </Section>
          <Section title="How you will make it">
            <Textarea aria-label="Approach" rows={5} value={draft.approach} placeholder="The hook, the format, the platforms, and what they need to send you." onChange={(e) => change({ approach: e.target.value })} />
          </Section>
        </div>
        <div>
          <Section title="For">
            <div className="grid grid-cols-2 gap-3">
              <TextField label="Who it is for" value={draft.recipient} onChange={(recipient) => change({ recipient })} />
              <TextField label="Stands until" type="date" value={draft.validUntil} onChange={(validUntil) => change({ validUntil })} />
              <NumberField label="Deposit (%)" step="5" value={draft.deposit} onChange={(v) => change({ deposit: Math.max(0, Math.min(100, v ?? 0)) })} />
              <Field label="Currency"><Select label="Currency" value={draft.currency} onChange={(currency) => change({ currency })} options={['GBP', 'USD', 'EUR', 'CAD', 'AUD'].map((c) => ({ value: c, label: c }))} /></Field>
            </div>
          </Section>
          <CaseStudyPicker value={draft.caseStudies ?? []} disabled={closed} onChange={(caseStudies) => change({ caseStudies })} />
          <Section title="Private notes">
            <Textarea aria-label="Private notes" rows={3} value={draft.notes} placeholder="Never printed: what they said on the call, budget hints, objections." onChange={(e) => change({ notes: e.target.value })} />
          </Section>
        </div>
      </div>
      <Section title="Options" action={<div className="flex gap-1.5">
        <Tip label="Replace the options with your rate card"><Button size="sm" variant="ghost" icon={RotateCcw} disabled={closed} onClick={() => change({ packages: card.packages.map((x) => ({ ...x, deliverables: [...x.deliverables] })), recommended: Math.min(1, card.packages.length - 1) })}>Rate card</Button></Tip>
        <Button size="sm" icon={Plus} disabled={draft.packages.length >= 4 || closed} onClick={() => change({ packages: [...draft.packages, { name: 'Custom', summary: '', deliverables: [], turnaround: 5, revisions: 2, price: 0 }] })}>Option</Button>
      </div>}>
        <p className="mb-3 text-2xs text-fg-3">Three options with the middle one recommended is the usual shape: most people pick it, and the top one makes it look fair.</p>
        <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${Math.min(draft.packages.length, 3)}, minmax(0, 1fr))` }}>
          {draft.packages.map((x, i) => (
            <PackageEditor key={i} pkg={x} index={i} count={draft.packages.length} recommended={i === draft.recommended} deposit={draft.deposit} currency={draft.currency}
              onChange={(patch) => setPackage(i, patch)} onRecommend={() => change({ recommended: i })} onRemove={() => removePackage(i)} />
          ))}
        </div>
      </Section>
      <AcceptDialog p={draft} open={accepting} onClose={() => setAccepting(false)} onDone={(r) => {
        toast.success(`${draft.recipient || 'They'} accepted`, {
          description: r.invoiceId ? 'A draft deposit invoice is ready in Finances. Check it, then send it yourself.' : undefined,
          action: { label: 'Start the video', onClick: () => useApp.setState({ clientChoice: r.clientId, proposalChoice: draft.id, newProject: true }) }
        })
      }} />
    </div>
  )
}

// ---------------------------------------------------------------- list

/** Up to three portfolio pieces whose case studies print after the proposal (W6). Client work needs permission. */
function CaseStudyPicker({ value, onChange, disabled }: { value: string[]; onChange: (ids: string[]) => void; disabled: boolean }) {
  const pieces = useRecords('portfolio').items ?? []
  const results = useRecords('results').items ?? []
  const usable = pieces.filter((p) => canPublish(p))
  return (
    <Section title="Case studies">
      {!usable.length ? <p className="text-xs text-fg-3">Portfolio pieces you may show (spec work, or client work with permission) can follow the proposal as one-page case studies.</p> : (
        <ul className="flex flex-col gap-1" data-testid="case-study-picker">
          {usable.slice(0, 30).map((p) => {
            const on = value.includes(p.id)
            const best = bestResult(resultsFor(results, p))
            return (
              <li key={p.id}>
                <label className={cx('flex items-center gap-2 text-xs', !on && value.length >= 3 && 'opacity-50')}>
                  <input type="checkbox" checked={on} disabled={disabled || (!on && value.length >= 3)} onChange={(e) => onChange(e.target.checked ? [...value, p.id] : value.filter((x) => x !== p.id))} />
                  <span className="min-w-0 flex-1 truncate">{p.title}</span>
                  {best && <span className="shrink-0 truncate text-2xs text-fg-3">{resultLine(best)}</span>}
                </label>
              </li>
            )
          })}
        </ul>
      )}
      {value.length >= 3 && <p className="mt-2 text-2xs text-fg-3">Three is the most that print.</p>}
    </Section>
  )
}

export function Proposals({ focus, onFocused }: { focus: string | null; onFocused: () => void }) {
  const { items, save, remove } = useRecords('proposals')
  const leads = useRecords('prospects').items
  const settings = useApp((s) => s.settings)
  const [selected, setSelected] = useState<string | null>(null)
  const [filter, setFilter] = useState<'open' | 'all'>('open')
  const [creating, setCreating] = useState(false)
  useEffect(() => { if (focus) { setSelected(focus); setFilter('all'); onFocused() } }, [focus])
  const shown = useMemo(() => (items ?? []).filter((p) => filter === 'all' || (OPEN_STATES as readonly string[]).includes(p.status))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), [items, filter])
  useEffect(() => { if (shown.length && !items?.some((p) => p.id === selected)) setSelected(shown[0].id) }, [shown])
  const current = items?.find((p) => p.id === selected) ?? null
  const open = (items ?? []).filter((p) => p.status === 'sent')
  const decided = (items ?? []).filter((p) => p.status === 'accepted' || p.status === 'declined')
  const winRate = decided.length >= 3 ? Math.round((decided.filter((p) => p.status === 'accepted').length / decided.length) * 100) : null

  if (!items) return null
  if (!items.length) return (
    <>
      <Empty icon={FileText} title="No proposals yet" action={<Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>New proposal</Button>}>
        When a lead says “sounds good, what would it cost?”, send three clear options instead of a number. Start one from a lead’s Next step, or here.
      </Empty>
      <NewProposal open={creating} onClose={() => setCreating(false)} onMade={(id) => setSelected(id)} />
    </>
  )
  return (
    <>
      <MasterDetail
        list={<>
          <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3">
            <Select label="Show" className="!h-6 w-28 text-xs" value={filter} onChange={setFilter} options={[{ value: 'open', label: 'Open' }, { value: 'all', label: 'All' }]} />
            <span className="flex-1" />
            <Button size="sm" icon={Plus} onClick={() => setCreating(true)}>New</Button>
          </div>
          <div className="tnum shrink-0 border-b border-line px-4 py-1.5 text-2xs text-fg-3" data-testid="proposal-stats">
            {money(open.reduce((n, p) => n + proposalValue(p), 0), 'GBP')} waiting on {open.length} sent{winRate !== null && <> · {winRate}% accepted</>}
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            {shown.map((p) => (
              <ListRow key={p.id} testId="proposal-row" selected={p.id === selected} onClick={() => setSelected(p.id)}
                title={p.title}
                meta={<><span className={STATUS_TONE[p.status]}>{expired(p, today()) ? 'Expired' : PROPOSAL_LABELS[p.status]}</span>{p.recipient && ` · ${p.recipient}`}</>}
                aside={<span className="tnum">{money(proposalValue(p), p.currency)}</span>} />
            ))}
            {!shown.length && <p className="p-4 text-xs text-fg-3">No open proposals.</p>}
          </div>
        </>}
        detail={current && <ProposalDetail key={current.id} p={current} lead={(leads ?? []).find((l) => l.id === current.prospectId) ?? null}
          save={(id, data) => save(id, data)} remove={() => void remove(current.id)} />} />
      <NewProposal open={creating} onClose={() => setCreating(false)} onMade={(id) => { setSelected(id); setFilter('all') }} card={settings?.rateCard} />
    </>
  )
}

/** A proposal for a lead, a client or someone new. */
function NewProposal({ open, onClose, onMade, card }: { open: boolean; onClose: () => void; onMade: (id: string) => void; card?: RateCard }) {
  const leads = useRecords('prospects').items ?? []
  const clients = useRecords('clients').items ?? []
  const [who, setWho] = useState('')
  const [name, setName] = useState('')
  useEffect(() => { if (open) { setWho(''); setName('') } }, [open])
  const options = [{ value: '', label: 'Someone new' },
    ...leads.filter((l) => !['won', 'lost'].includes(l.status)).map((l) => ({ value: `lead:${l.id}`, label: `Lead · ${l.company}` })),
    ...clients.map((c) => ({ value: `client:${c.id}`, label: `Client · ${c.company || c.name}` }))]
  const make = async () => {
    const [kind, id] = who.split(':')
    const lead = kind === 'lead' ? leads.find((l) => l.id === id) : undefined
    const client = kind === 'client' ? clients.find((c) => c.id === id) : undefined
    const data: ProposalInput = newProposal({
      recipient: lead?.company ?? (client ? client.company || client.name : name.trim()), card: card ?? DEFAULT_RATE_CARD, today: today(),
      prospectId: lead?.id, clientId: lead?.clientId || client?.id || ''
    })
    const record = (await attempt(() => api('records.save', { kind: 'proposals', id: null, data }), 'Could not start the proposal')) as Proposal | undefined
    if (!record) return
    window.dispatchEvent(new CustomEvent('studio:records', { detail: 'proposals' }))
    onMade(record.id)
    onClose()
  }
  return (
    <Dialog open={open} onClose={onClose} width={480} title="New proposal" description="Starts from your rate card. You can change every option."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" icon={ArrowRight} disabled={!who && !name.trim()} onClick={() => void make()}>Start</Button></>}>
      <div className="flex flex-col gap-3">
        <Field label="For"><Select label="For" value={who} onChange={setWho} options={options} /></Field>
        {!who && <Field label="Name or company"><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) void make() }} /></Field>}
      </div>
    </Dialog>
  )
}
