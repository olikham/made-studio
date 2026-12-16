/** Quick-add dialogs for business records, opened from Home, the command menu and the business pages. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { EXPENSE_CATEGORIES, EXPENSE_LABELS, invoiceStates, type Invoice, type RecordKind } from '@shared/business'
import { nextInvoiceNumber } from '@shared/invoice'
import { ActionEditor, useActionEditor } from '../editors'
import { api, attempt, money, useApp, type BusinessDialog, type Page } from '../lib'
import { Button, Dialog, Field, Input, Select, Switch, Textarea } from '../ui'
import { SEGMENTS, SEGMENT_LABELS, WARMTH, WARMTH_HINTS, WARMTH_LABELS, suggestPlay, type Segment, type Warmth } from '@shared/outreach'
import { NumberField, today, useRecords } from './business-ui'

const CURRENCIES = ['GBP', 'USD', 'EUR', 'CAD', 'AUD']
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const NONE = '__none'

function Money({ amount, currency, rate, onChange, label = 'Amount', when }: {
  amount: number; currency: string; rate: number; label?: string; when: string
  onChange: (patch: { amount?: number; currency?: string; rate?: number }) => void
}) {
  return (
    <div className="grid grid-cols-[1fr_6rem] gap-2">
      <NumberField label={label} value={amount || null} nullable onChange={(v) => onChange({ amount: v ?? 0 })} />
      <Field label="Currency">
        <Select label="Currency" value={currency} onChange={(c) => onChange({ currency: c, rate: c === 'GBP' ? 1 : rate === 1 ? 0 : rate })}
          options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
      </Field>
      {currency !== 'GBP' && (
        <div className="col-span-2">
          <NumberField label={`Exchange rate: pounds per 1 ${currency}`} value={rate || null} nullable onChange={(v) => onChange({ rate: v ?? 0 })}
            hint={`The rate on ${when || 'the day the money moved'}. ${amount && rate ? `Recorded as ${money(amount * rate)}.` : 'Your bank statement shows it.'}`} />
        </div>
      )}
    </div>
  )
}

function Frame({ title, description, open, busy, disabled, onClose, onSave, saveLabel, children, width }: {
  title: string; description?: string; open: boolean; busy: boolean; disabled?: boolean; onClose: () => void; onSave: () => void; saveLabel: string; children: ReactNode; width?: number
}) {
  return (
    <Dialog open={open} onClose={onClose} title={title} description={description} width={width}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} disabled={disabled} onClick={onSave}>{saveLabel}</Button></>}>
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (!disabled) onSave() }}>
        {children}
        <button type="submit" hidden />
      </form>
    </Dialog>
  )
}

function useClientProject(preset: Record<string, unknown> | undefined) {
  const clients = useRecords('clients').items ?? []
  const projects = useApp((s) => s.projects)
  const [clientId, setClientId] = useState(String(preset?.clientId ?? ''))
  const [projectId, setProjectId] = useState(String(preset?.projectId ?? ''))
  // A project's client fills itself in.
  useEffect(() => {
    const p = projects.find((x) => x.id === projectId)
    if (p?.clientId && !clientId) setClientId(p.clientId)
  }, [projectId])
  const clientOptions = [{ value: NONE, label: 'No client' }, ...clients.map((c) => ({ value: c.id, label: c.company ? `${c.name} · ${c.company}` : c.name }))]
  const projectOptions = [{ value: NONE, label: 'No project' }, ...projects.filter((p) => !clientId || p.clientId === clientId || !p.clientId).map((p) => ({ value: p.id, label: p.name }))]
  const pickers = (
    <div className="grid grid-cols-2 gap-2">
      <Field label="Client"><Select label="Client" value={clientId || NONE} onChange={(v) => setClientId(v === NONE ? '' : v)} options={clientOptions} /></Field>
      <Field label="Project"><Select label="Project" value={projectId || NONE} onChange={(v) => setProjectId(v === NONE ? '' : v)} options={projectOptions} /></Field>
    </div>
  )
  return { clientId, projectId, setProjectId, pickers, projects }
}

function useSave(kind: RecordKind, done: (record: { id: string }) => void, message: string) {
  const [busy, setBusy] = useState(false)
  const run = async (data: unknown) => {
    setBusy(true)
    const record = (await attempt(() => api('records.save', { kind, id: null, data }), 'Not saved')) as { id: string } | undefined
    setBusy(false)
    if (!record) return
    window.dispatchEvent(new CustomEvent('studio:records', { detail: kind }))
    toast.success(message)
    done(record)
  }
  return { busy, run }
}

function PaymentDialog({ preset, onClose }: { preset?: Record<string, unknown>; onClose: () => void }) {
  const { clientId, projectId, pickers } = useClientProject(preset)
  const invoices = useRecords('invoices').items ?? []
  const payments = useRecords('payments').items ?? []
  const open = useMemo(() => invoiceStates(invoices, payments, today()).filter((s) => s.invoice.status === 'sent' && s.due > 0 && (!clientId || s.invoice.clientId === clientId)), [invoices, payments, clientId])
  const [f, setF] = useState({ amount: 0, currency: 'GBP', rate: 1, receivedAt: today(), method: 'Bank transfer', note: '', invoiceId: String(preset?.invoiceId ?? '') })
  useEffect(() => {
    const s = open.find((x) => x.invoice.id === f.invoiceId)
    if (s) setF((x) => ({ ...x, amount: s.invoice.currency === 'GBP' ? s.due : s.invoice.amount, currency: s.invoice.currency, rate: s.invoice.currency === 'GBP' ? 1 : s.invoice.rate }))
  }, [f.invoiceId, open.length])
  const { busy, run } = useSave('payments', onClose, 'Payment recorded')
  const invoice = invoices.find((i) => i.id === f.invoiceId)
  return (
    <Frame open title="Record a payment" description="Money that has arrived in your account. Unpaid invoices are tracked separately." busy={busy}
      disabled={!f.amount || !f.rate} saveLabel="Record payment" onClose={onClose}
      onSave={() => void run({ ...f, clientId: clientId || invoice?.clientId || '', projectId: projectId || invoice?.projectId || '' })}>
      {pickers}
      <Field label="For invoice">
        <Select label="For invoice" value={f.invoiceId || NONE} onChange={(v) => setF({ ...f, invoiceId: v === NONE ? '' : v })}
          options={[{ value: NONE, label: 'Not linked to an invoice' }, ...open.map((s) => ({ value: s.invoice.id, label: `${s.invoice.number} · ${money(s.due)} unpaid` }))]} />
      </Field>
      <Money amount={f.amount} currency={f.currency} rate={f.rate} when={f.receivedAt} label="Amount received" onChange={(p) => setF({ ...f, ...p })} />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Date received"><Input type="date" value={f.receivedAt} onChange={(e) => setF({ ...f, receivedAt: e.target.value })} /></Field>
        <Field label="Method"><Input value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })} /></Field>
      </div>
      <Field label="Note"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
    </Frame>
  )
}

export { nextInvoiceNumber }

function InvoiceDialog({ preset, onClose }: { preset?: Record<string, unknown>; onClose: () => void }) {
  const { clientId, projectId, pickers, projects } = useClientProject(preset)
  const invoices = useRecords('invoices').items
  const [f, setF] = useState({ number: '', amount: 0, currency: 'GBP', rate: 1, issuedAt: today(), dueAt: addDays(today(), 14), status: 'sent' as 'sent' | 'draft', note: '' })
  useEffect(() => { if (invoices && !f.number) setF((x) => ({ ...x, number: nextInvoiceNumber(invoices) })) }, [invoices])
  useEffect(() => { const p = projects.find((x) => x.id === projectId); if (p?.price && !f.amount) setF((x) => ({ ...x, amount: p.price })) }, [projectId])
  const { busy, run } = useSave('invoices', onClose, 'Invoice recorded')
  return (
    <Frame open title="Record an invoice" description="Made Studio keeps track of invoices you send; it does not create or send the invoice document." busy={busy}
      disabled={!f.amount || !f.number.trim() || !f.rate} saveLabel="Save invoice" onClose={onClose} onSave={() => void run({ ...f, clientId, projectId })}>
      {pickers}
      <div className="grid grid-cols-2 gap-2">
        <Field label="Invoice number"><Input value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} /></Field>
        <Field label="Status"><Select label="Status" value={f.status} onChange={(status) => setF({ ...f, status })} options={[{ value: 'sent', label: 'Sent' }, { value: 'draft', label: 'Draft (not sent yet)' }]} /></Field>
      </div>
      <Money amount={f.amount} currency={f.currency} rate={f.rate} when={f.issuedAt} onChange={(p) => setF({ ...f, ...p })} />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Issued"><Input type="date" value={f.issuedAt} onChange={(e) => setF({ ...f, issuedAt: e.target.value })} /></Field>
        <Field label="Due"><Input type="date" value={f.dueAt} onChange={(e) => setF({ ...f, dueAt: e.target.value })} /></Field>
      </div>
      <Field label="Note"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
    </Frame>
  )
}

function ExpenseDialog({ preset, onClose }: { preset?: Record<string, unknown>; onClose: () => void }) {
  const projects = useApp((s) => s.projects)
  const [f, setF] = useState({
    category: (preset?.category as (typeof EXPENSE_CATEGORIES)[number]) ?? 'software', description: '', amount: 0, currency: 'GBP', rate: 1,
    spentAt: today(), recurring: false, endedAt: '', projectId: String(preset?.projectId ?? ''), note: ''
  })
  const { busy, run } = useSave('expenses', onClose, 'Expense recorded')
  return (
    <Frame open title="Record an expense" description="Subscriptions repeat every month until you set an end date." busy={busy}
      disabled={!f.amount || !f.description.trim() || !f.rate} saveLabel="Save expense" onClose={onClose} onSave={() => void run(f)}>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Category"><Select label="Category" value={f.category} onChange={(category) => setF({ ...f, category })} options={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: EXPENSE_LABELS[c] }))} /></Field>
        <Field label="Date paid"><Input type="date" value={f.spentAt} onChange={(e) => setF({ ...f, spentAt: e.target.value })} /></Field>
      </div>
      <Field label="Description"><Input value={f.description} placeholder="Claude Pro" onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      <Money amount={f.amount} currency={f.currency} rate={f.rate} when={f.spentAt} onChange={(p) => setF({ ...f, ...p })} />
      <Switch checked={f.recurring} onChange={(recurring) => setF({ ...f, recurring })} label="Repeats monthly" hint="Counted in every month from this date. A recurring cost is an overhead, not charged to a project." />
      {f.recurring && <Field label="Ended (optional)"><Input type="date" value={f.endedAt} onChange={(e) => setF({ ...f, endedAt: e.target.value })} /></Field>}
      {!f.recurring && (
        <Field label="For project (optional)">
          <Select label="For project" value={f.projectId || NONE} onChange={(v) => setF({ ...f, projectId: v === NONE ? '' : v })} options={[{ value: NONE, label: 'General business cost' }, ...projects.map((p) => ({ value: p.id, label: p.name }))]} />
        </Field>
      )}
    </Frame>
  )
}

function TimeDialog({ preset, onClose }: { preset?: Record<string, unknown>; onClose: () => void }) {
  const projects = useApp((s) => s.projects).filter((p) => p.status !== 'archived')
  const [f, setF] = useState({ projectId: String(preset?.projectId ?? projects[0]?.id ?? ''), date: today(), hours: 1, minutes: 0, note: '' })
  const total = Math.round(f.hours * 60 + f.minutes)
  const { busy, run } = useSave('time', onClose, 'Time logged')
  return (
    <Frame open title="Log time" description="Your own working time. Agent and render time are recorded automatically and shown separately." busy={busy}
      disabled={!f.projectId || total < 1} saveLabel="Log time" onClose={onClose} onSave={() => void run({ projectId: f.projectId, date: f.date, minutes: total, note: f.note })}>
      <Field label="Project"><Select label="Project" value={f.projectId} onChange={(projectId) => setF({ ...f, projectId })} options={projects.map((p) => ({ value: p.id, label: p.name }))} /></Field>
      <div className="grid grid-cols-3 gap-2">
        <Field label="Date"><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <NumberField label="Hours" step="1" value={f.hours} onChange={(v) => setF({ ...f, hours: v ?? 0 })} />
        <NumberField label="Minutes" step="5" value={f.minutes} onChange={(v) => setF({ ...f, minutes: v ?? 0 })} />
      </div>
      <Field label="What you did"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
    </Frame>
  )
}

const goTo = (page: Page, id: string) => { useApp.setState({ focus: id }); useApp.getState().go(page) }

function ClientDialog({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({ name: '', company: '', email: '' })
  const { busy, run } = useSave('clients', (r) => { onClose(); goTo('clients', r.id) }, 'Client added')
  return (
    <Frame open title="New client" description="Add the brand kit, pricing and notes on the client page next." busy={busy} disabled={!f.name.trim()} saveLabel="Add client" onClose={onClose} onSave={() => void run(f)}>
      <Field label="Name"><Input autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="Company"><Input value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} /></Field>
      <Field label="Email"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
    </Frame>
  )
}

function OpportunityDialog({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({ message: '', link: '', source: localStorage.getItem('opportunity-source') ?? '', postedAt: today(), title: '' })
  const choice = useActionEditor('listing'), reader = useRef<string | null>(null)
  const [read, setRead] = useState(true)
  const { busy, run } = useSave('opportunities', async (r) => {
    localStorage.setItem('opportunity-source', f.source)
    onClose()
    goTo('opportunities', r.id)
    const editorId = reader.current
    if (editorId) {
      const result = await attempt(() => api('ai.readListing', { id: r.id, editorId }), 'The editor could not read the listing')
      if (result) {
        window.dispatchEvent(new CustomEvent('studio:records', { detail: 'opportunities' }))
        toast.success(`${result.editor} read the listing`, { description: result.filled.length ? `Filled in ${result.filled.length} fields, marked AI until you confirm them.` : 'Nothing new to fill in.' })
      }
    }
  }, 'Listing added')
  return (
    <Frame open width={560} title="Add a job listing" description="Paste a listing you saw. Made Studio never reads Discord itself." busy={busy}
      disabled={!f.message.trim() && !f.title.trim()} saveLabel="Add listing" onClose={onClose}
      onSave={() => void (async () => {
        reader.current = read && choice.ready && f.message.trim() ? await choice.start() : null
        await run({ ...f, title: f.title.trim() || 'Untitled listing' })
      })()}>
      <Field label="Original message"><Textarea autoFocus rows={8} value={f.message} placeholder="Paste the full listing text" onChange={(e) => setF({ ...f, message: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Where you saw it"><Input value={f.source} placeholder="Discord server and channel" onChange={(e) => setF({ ...f, source: e.target.value })} /></Field>
        <Field label="Date posted"><Input type="date" value={f.postedAt} onChange={(e) => setF({ ...f, postedAt: e.target.value })} /></Field>
      </div>
      <Field label="Message link"><Input value={f.link} placeholder="https://discord.com/channels/…" onChange={(e) => setF({ ...f, link: e.target.value })} /></Field>
      <Field label="Title (optional)"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
      <div className="flex flex-col gap-2 rounded-sm border border-line p-2">
        <Switch checked={read && choice.ready} onChange={(on) => choice.ready && setRead(on)} label="Read it and fill in the details" hint={choice.ready ? 'Fills empty fields from the message. Filled fields are marked AI until you confirm them.' : 'Needs an editor that is signed in.'} />
        <ActionEditor choice={choice} label="Read with" />
      </div>
    </Frame>
  )
}

function ProspectDialog({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState<{ company: string; website: string; name: string; email: string; notes: string; segment: Segment; warmth: Warmth }>({ company: '', website: '', name: '', email: '', notes: '', segment: 'saas', warmth: 'cold' })
  const { busy, run } = useSave('prospects', (r) => { onClose(); goTo('outreach', r.id) }, 'Prospect added')
  return (
    <Frame open title="New prospect" busy={busy} disabled={!f.company.trim()} saveLabel="Add prospect" onClose={onClose}
      onSave={() => void run({ ...f, play: suggestPlay({ ...f, signals: [], clientId: '' }) })}>
      <Field label="Company"><Input autoFocus value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Type"><Select label="Type" value={f.segment} onChange={(segment) => setF({ ...f, segment })} options={SEGMENTS.map((s) => ({ value: s, label: SEGMENT_LABELS[s] }))} /></Field>
        <Field label="Relationship" hint={WARMTH_HINTS[f.warmth]}><Select label="Relationship" value={f.warmth} onChange={(warmth) => setF({ ...f, warmth })} options={WARMTH.map((s) => ({ value: s, label: WARMTH_LABELS[s] }))} /></Field>
        <Field label="Website"><Input value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} /></Field>
        <Field label="Contact name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      </div>
      <Field label="Email"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
      <Field label="Facts to mention" hint="Something concrete you noticed: a launch, a running ad, a recent post."><Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
    </Frame>
  )
}

const DIALOGS: Record<BusinessDialog, (p: { preset?: Record<string, unknown>; onClose: () => void }) => ReactNode> = {
  payment: PaymentDialog, invoice: InvoiceDialog, expense: ExpenseDialog, time: TimeDialog,
  client: ClientDialog, opportunity: OpportunityDialog, prospect: ProspectDialog
}

export function BusinessDialogs() {
  const dialog = useApp((s) => s.businessDialog)
  if (!dialog) return null
  const Body = DIALOGS[dialog.kind]
  // A fresh mount per opening resets the form.
  return <Body key={`${dialog.kind}-${JSON.stringify(dialog.preset ?? {})}`} preset={dialog.preset} onClose={() => useApp.setState({ businessDialog: null })} />
}

export const openDialog = (kind: BusinessDialog, preset?: Record<string, unknown>) => { if (useApp.getState().settings?.businessTools) useApp.setState({ businessDialog: { kind, preset } }) }
