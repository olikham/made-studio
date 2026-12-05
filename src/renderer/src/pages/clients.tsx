/** Clients: a light CRM for editing clients, with brand kits that feed new projects. */
import { useEffect, useMemo, useState } from 'react'
import { Clapperboard, FileText, Plus, PoundSterling, Search, Trash2, Users } from 'lucide-react'
import { gbp, invoiceStates, type Brand, type Client } from '@shared/business'
import type { Project } from '@shared/types'
import { money, useApp } from '../lib'
import { Button, Empty, IconButton, Input, Page, Spinner, Status, Switch } from '../ui'
import { ListRow, MasterDetail, NumberField, SaveState, Section, TextField, shortDate, today, useAutosave, useRecords } from './business-ui'
import { openDialog } from './money'

/** Projects for a client: linked by record, or (older projects) by the same client name. */
export const projectsOf = (client: Pick<Client, 'id' | 'name'>, projects: Project[]) =>
  projects.filter((p) => p.clientId === client.id || (!p.clientId && p.client.trim().toLowerCase() === client.name.trim().toLowerCase()))

/** The text a new project gets in its brand guidelines from a client and, optionally, one of its brands. */
export function brandKit(client: Client, brand?: Brand): string {
  return [
    client.brandGuidelines.trim(),
    brand && [`Brand: ${brand.name}`, brand.guidelines.trim(), brand.colours.trim() && `Colours: ${brand.colours.trim()}`, brand.fonts.trim() && `Fonts: ${brand.fonts.trim()}`].filter(Boolean).join('\n'),
    client.style.trim() && `Preferred editing style: ${client.style.trim()}`
  ].filter(Boolean).join('\n\n')
}

function Brands({ brands, onChange }: { brands: Brand[]; onChange: (b: Brand[]) => void }) {
  const set = (i: number, patch: Partial<Brand>) => onChange(brands.map((b, j) => (j === i ? { ...b, ...patch } : b)))
  return (
    <div className="flex flex-col gap-3">
      {brands.map((b, i) => (
        <div key={b.id} className="rounded-md border border-line p-3" data-brand={b.name}>
          <div className="mb-2 flex items-center gap-2">
            <Input aria-label="Brand name" className="!h-6 flex-1 font-medium" value={b.name} placeholder="Brand name" onChange={(e) => set(i, { name: e.target.value })} />
            <IconButton label={`Remove ${b.name || 'brand'}`} icon={Trash2} onClick={() => onChange(brands.filter((_, j) => j !== i))} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <TextField label="Colours" value={b.colours} placeholder="#0E1116, #F4B23C" onChange={(colours) => set(i, { colours })} />
            <TextField label="Fonts" value={b.fonts} placeholder="Söhne, Inter" onChange={(fonts) => set(i, { fonts })} />
            <TextField className="col-span-2" label="Guidelines" multiline rows={3} value={b.guidelines} onChange={(guidelines) => set(i, { guidelines })} />
          </div>
        </div>
      ))}
      <Button size="sm" icon={Plus} className="self-start" onClick={() => onChange([...brands, { id: crypto.randomUUID(), name: '', guidelines: '', colours: '', fonts: '' }])}>Add a brand</Button>
    </div>
  )
}

function ClientDetail({ client, save, remove }: { client: Client; save: (id: string, data: Client) => Promise<unknown>; remove: () => void }) {
  const { draft, change, state } = useAutosave(client, save)
  const projects = useApp((s) => s.projects)
  const invoices = useRecords('invoices').items ?? []
  const payments = useRecords('payments').items ?? []
  if (!draft) return null
  const own = projectsOf(draft, projects)
  const active = own.filter((p) => !['delivered', 'archived'].includes(p.status))
  const done = own.filter((p) => ['delivered', 'archived'].includes(p.status))
  const states = invoiceStates(invoices.filter((i) => i.clientId === client.id), payments, today()).filter((s) => s.invoice.status !== 'void')
  const paid = payments.filter((p) => p.clientId === client.id)
  const outstanding = states.filter((s) => s.invoice.status === 'sent').reduce((n, s) => n + s.due, 0)
  const bind = <K extends keyof Client>(k: K) => ({ value: String(draft[k] ?? ''), onChange: (v: string) => change({ [k]: v } as Partial<Client>) })
  const projectRow = (p: Project) => (
    <button key={p.id} type="button" onClick={() => useApp.getState().go('workspace', p.id)} className="flex h-8 w-full items-center gap-3 border-b border-line text-left last:border-0 hover:bg-hover">
      <span className="min-w-0 flex-1 truncate">{p.name}</span><Status status={p.status} /><span className="tnum w-16 text-right text-xs text-fg-3">{p.price ? money(p.price) : ''}</span>
    </button>
  )

  return (
    <div data-testid="client-detail">
      <header className="flex items-center gap-3 border-b border-line px-5 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold tracking-[-0.01em]">{draft.name || 'Unnamed client'}</h2>
          <p className="text-2xs text-fg-3">{[draft.company, draft.recurring ? 'Recurring' : 'One-off', draft.retainerMonthly ? `${money(draft.retainerMonthly)} a month` : ''].filter(Boolean).join(' · ')}</p>
        </div>
        <SaveState state={state} />
        <Button icon={Clapperboard} onClick={() => useApp.setState({ clientChoice: client.id, newProject: true })}>New video</Button>
        <Button icon={FileText} onClick={() => openDialog('invoice', { clientId: client.id })}>Invoice</Button>
        <Button icon={PoundSterling} onClick={() => openDialog('payment', { clientId: client.id })}>Record payment</Button>
        <IconButton label="Delete client" icon={Trash2} onClick={remove} />
      </header>

      <div className="grid grid-cols-4 border-b border-line">
        {[['Active projects', String(active.length)], ['Completed', String(done.length)], ['Outstanding', money(outstanding)], ['Received in total', money(paid.reduce((n, p) => n + gbp(p), 0))]].map(([label, value]) => (
          <div key={label} className="border-r border-line px-5 py-2.5 last:border-r-0"><div className="text-2xs text-fg-3">{label}</div><div className="tnum text-lg font-medium">{value}</div></div>
        ))}
      </div>

      <div className="grid xl:grid-cols-2">
        <div className="xl:border-r xl:border-line">
          <Section title="Contact">
            <div className="grid grid-cols-2 gap-3">
              <TextField label="Name" {...bind('name')} />
              <TextField label="Company" {...bind('company')} />
              <TextField label="Email" type="email" {...bind('email')} />
              <TextField label="Phone" {...bind('phone')} />
              <TextField label="Website" {...bind('website')} />
              <TextField label="Social media" placeholder="@handle, links" {...bind('socials')} />
            </div>
          </Section>
          <Section title="Agreement">
            <div className="flex flex-col gap-3">
              <Switch checked={draft.recurring} onChange={(recurring) => change({ recurring })} label="Recurring client" hint="Recurring clients with a retainer count toward recurring monthly revenue." />
              <div className="grid grid-cols-2 gap-3">
                <NumberField label="Monthly retainer (£)" value={draft.retainerMonthly} onChange={(v) => change({ retainerMonthly: v ?? 0 })} />
                <TextField label="Retainer details" {...bind('retainerNotes')} />
              </div>
              <TextField label="Pricing agreement" multiline rows={2} placeholder="£150 per short, two revision rounds" {...bind('pricing')} />
            </div>
          </Section>
          <Section title="Notes">
            <div className="flex flex-col gap-3">
              <TextField label="Communication notes" multiline rows={4} {...bind('notes')} />
              <TextField label="Testimonials" multiline rows={3} hint="Quotes you have permission to use." {...bind('testimonials')} />
            </div>
          </Section>
        </div>
        <div>
          <Section title="Brand kit">
            <p className="mb-3 text-2xs text-fg-3">New videos for this client start with this in their brand guidelines, so every editor sees it.</p>
            <div className="flex flex-col gap-3">
              <TextField label="Brand guidelines" multiline rows={4} placeholder="Logo use, tone, colours, fonts, do and don't" {...bind('brandGuidelines')} />
              <TextField label="Preferred editing style" multiline rows={2} placeholder="Fast cuts, bold captions, no zoom transitions" {...bind('style')} />
              <Brands brands={draft.brands} onChange={(brands) => change({ brands })} />
            </div>
          </Section>
          <Section title={`Projects · ${own.length}`} action={<Button size="sm" icon={Plus} onClick={() => useApp.setState({ clientChoice: client.id, newProject: true })}>New video</Button>}>
            {own.length ? <>{active.map(projectRow)}{done.length > 0 && <><p className="label mt-3 mb-1">Completed</p>{done.map(projectRow)}</>}</>
              : <p className="text-xs text-fg-3">No projects yet.</p>}
          </Section>
          <Section title="Invoices and payments">
            {!states.length && !paid.length && <p className="text-xs text-fg-3">Nothing recorded yet.</p>}
            {states.map((s) => (
              <div key={s.invoice.id} className="flex h-8 items-center gap-3 border-b border-line text-xs">
                <span className="w-28 font-mono text-2xs">{s.invoice.number}</span>
                <span className="flex-1 text-fg-3">due {shortDate(s.invoice.dueAt) || '—'}</span>
                <span className={s.overdue ? 'text-bad' : s.settled ? 'text-ok' : s.invoice.status === 'draft' ? 'text-fg-3' : 'text-warn'}>
                  {s.settled ? 'Paid' : s.invoice.status === 'draft' ? 'Draft' : s.overdue ? 'Overdue' : 'Unpaid'}
                </span>
                <span className="tnum w-20 text-right">{money(gbp(s.invoice))}</span>
              </div>
            ))}
            {paid.map((p) => (
              <div key={p.id} className="flex h-8 items-center gap-3 border-b border-line text-xs">
                <span className="w-28 text-fg-3">{shortDate(p.receivedAt)}</span>
                <span className="flex-1 truncate text-fg-3">{p.method || 'Payment'}{p.currency !== 'GBP' ? ` · ${p.amount} ${p.currency}` : ''}</span>
                <span className="text-ok">Received</span>
                <span className="tnum w-20 text-right">{money(gbp(p))}</span>
              </div>
            ))}
          </Section>
        </div>
      </div>
    </div>
  )
}

export function Clients() {
  const { items, save, remove } = useRecords('clients')
  const projects = useApp((s) => s.projects)
  const focus = useApp((s) => s.focus)
  const [selected, setSelected] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  useEffect(() => { if (focus) { setSelected(focus); useApp.setState({ focus: null }) } }, [focus])
  useEffect(() => { if (items?.length && !items.some((c) => c.id === selected)) setSelected(items[0].id) }, [items])
  const shown = useMemo(() => (items ?? []).filter((c) => `${c.name} ${c.company} ${c.email}`.toLowerCase().includes(query.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name)), [items, query])
  const client = items?.find((c) => c.id === selected) ?? null

  return (
    <Page title="Clients" actions={<Button variant="primary" icon={Plus} onClick={() => openDialog('client')}>New client</Button>}>
      {!items ? <Spinner label="Loading clients" /> : !items.length ? (
        <Empty big icon={Users} title="No clients yet" action={<Button variant="primary" icon={Plus} onClick={() => openDialog('client')}>New client</Button>}>
          A client holds contact details, pricing, a brand kit that new videos start from, and what they owe you.
        </Empty>
      ) : (
        <MasterDetail
          list={<>
            <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3">
              <Search size={14} className="text-fg-4" />
              <input aria-label="Search clients" className="h-full flex-1 bg-transparent text-sm outline-none placeholder:text-fg-4" placeholder="Search clients" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              {shown.map((c) => {
                const own = projectsOf(c, projects)
                const live = own.filter((p) => !['delivered', 'archived'].includes(p.status)).length
                return <ListRow key={c.id} testId="client-row" selected={c.id === selected} onClick={() => setSelected(c.id)} title={c.name}
                  meta={[c.company, `${live} active`, c.recurring ? 'recurring' : ''].filter(Boolean).join(' · ')} />
              })}
            </div>
          </>}
          detail={client && <ClientDetail key={client.id} client={client} save={(id, data) => save(id, data)}
            remove={() => { if (confirm(`Delete ${client.name}? Their projects, invoices and payments are kept.`)) void remove(client.id) }} />} />
      )}
    </Page>
  )
}
