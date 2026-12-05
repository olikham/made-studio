/** Outreach: prospects, research, drafted first messages and contact history. Nothing is ever sent from here. */
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Copy, Download, Globe, Plus, Search, Send, Sheet, Sparkles, Trash2, Upload } from 'lucide-react'
import { sheetCsvUrl } from '@shared/sheets'
import { PROSPECT_LABELS, PROSPECT_STATUSES, type Contact, type Prospect, type ProspectStatus } from '@shared/business'
import { api, attempt, money, useApp } from '../lib'
import { Button, Dialog, Empty, Field, IconButton, Input, Page, Select, Spinner, Switch, Textarea, Tip } from '../ui'
import {
  AskEditorSelect, ListRow, MasterDetail, NumberField, SaveState, Section, TextField,
  copy, shortDate, today, useAskEditor, useAutosave, useRecords
} from './business-ui'
import { openDialog } from './money'

const addDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const OPEN: ProspectStatus[] = ['research', 'ready', 'contacted', 'replied', 'call', 'proposal']

function History({ history, onChange }: { history: Contact[]; onChange: (h: Contact[]) => void }) {
  const [entry, setEntry] = useState({ at: today(), channel: 'Email', summary: '' })
  return (
    <div>
      {[...history].reverse().map((h) => (
        <div key={h.id} className="flex items-start gap-3 border-b border-line py-1.5 text-xs">
          <span className="tnum w-14 shrink-0 text-fg-3">{shortDate(h.at)}</span>
          <span className="w-16 shrink-0 text-fg-3">{h.channel}</span>
          <span className="selectable min-w-0 flex-1">{h.summary}</span>
          <IconButton label="Remove entry" icon={Trash2} onClick={() => onChange(history.filter((x) => x.id !== h.id))} />
        </div>
      ))}
      {!history.length && <p className="pb-2 text-xs text-fg-3">No contact yet.</p>}
      <form className="mt-2 flex items-center gap-1.5" onSubmit={(e) => {
        e.preventDefault()
        if (!entry.summary.trim()) return
        onChange([...history, { id: crypto.randomUUID(), ...entry, summary: entry.summary.trim() }])
        setEntry({ ...entry, summary: '' })
      }}>
        <Input type="date" aria-label="Contact date" className="!w-34" value={entry.at} onChange={(e) => setEntry({ ...entry, at: e.target.value })} />
        <Select label="Channel" className="w-28" value={entry.channel} onChange={(channel) => setEntry({ ...entry, channel })}
          options={['Email', 'LinkedIn', 'Instagram', 'X', 'Call', 'Meeting', 'Other'].map((c) => ({ value: c, label: c }))} />
        <Input aria-label="What happened" placeholder="What happened" value={entry.summary} onChange={(e) => setEntry({ ...entry, summary: e.target.value })} />
        <Button type="submit" icon={Plus} disabled={!entry.summary.trim()}>Log</Button>
      </form>
    </div>
  )
}

function Detail({ p, save, remove, editorId }: { p: Prospect; save: (id: string, data: Prospect) => Promise<unknown>; remove: () => void; editorId: string }) {
  const { draft, change, state, flush } = useAutosave(p, save)
  const { put } = useRecords('prospects')
  const editors = useApp((s) => s.editors) ?? []
  const [busy, setBusy] = useState<'research' | 'draft' | null>(null)
  const canBrowse = editors.find((e) => e.id === editorId)?.provider === 'claude'
  const [web, setWeb] = useState(true)
  if (!draft) return null
  const bind = <K extends keyof Prospect>(k: K) => ({ value: String(draft[k] ?? ''), onChange: (v: string) => change({ [k]: v } as Partial<Prospect>) })
  const ask = async (kind: 'research' | 'draft') => {
    await flush()
    setBusy(kind)
    const result = kind === 'research'
      ? await attempt(() => api('ai.research', { id: p.id, editorId, web: canBrowse && web }), 'Research did not finish')
      : await attempt(() => api('ai.outreach', { id: p.id, editorId }), 'The draft did not finish')
    setBusy(null)
    if (result) { put(result.record); toast.success(kind === 'research' ? `${result.editor} summarised ${p.company}` : `${result.editor} drafted a message`) }
  }
  return (
    <div data-testid="prospect-detail">
      <header className="flex items-center gap-2 border-b border-line px-5 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold tracking-[-0.01em]">{draft.company}</h2>
          <p className="text-2xs text-fg-3">{[draft.industry, draft.name && `${draft.name}${draft.role ? `, ${draft.role}` : ''}`, draft.value ? `${money(draft.value)} estimated` : ''].filter(Boolean).join(' · ')}</p>
        </div>
        <SaveState state={state} />
        <Select label="Status" className="w-40" value={draft.status} onChange={(status) => change({ status })} options={PROSPECT_STATUSES.map((s) => ({ value: s, label: PROSPECT_LABELS[s] }))} />
        <IconButton label="Delete prospect" icon={Trash2} onClick={remove} />
      </header>
      <div className="grid xl:grid-cols-2">
        <div className="xl:border-r xl:border-line">
          <Section title="Details">
            <div className="grid grid-cols-2 gap-3">
              <TextField label="Company" {...bind('company')} />
              <TextField label="Industry" {...bind('industry')} />
              <TextField label="Website" {...bind('website')} />
              <TextField label="Lead source" {...bind('source')} />
              <TextField label="Contact name" {...bind('name')} />
              <TextField label="Role" {...bind('role')} />
              <TextField label="Email" type="email" {...bind('email')} />
              <TextField label="Phone" {...bind('phone')} />
              <NumberField label="Estimated value (£)" value={draft.value} onChange={(v) => change({ value: v ?? 0 })} />
              <TextField label="Follow up on" type="date" {...bind('followUp')} />
              <TextField className="col-span-2" label="Personalisation notes" multiline rows={4} placeholder="What you noticed about them, who to speak to, a recent video" {...bind('notes')} />
            </div>
          </Section>
          <Section title="Contact history"><History history={draft.history} onChange={(history) => change({ history })} /></Section>
        </div>
        <div>
          <Section title="Research" action={<div className="flex items-center gap-2">
            {canBrowse && <Tip label="Lets Claude search the web and read their site for this summary"><span><Switch checked={web} onChange={setWeb} label="Use the web" /></span></Tip>}
            <Button size="sm" icon={canBrowse && web ? Globe : Sparkles} busy={busy === 'research'} disabled={!editorId} onClick={() => void ask('research')}>{draft.research ? 'Research again' : 'Research'}</Button>
          </div>}>
            {!canBrowse && <p className="mb-2 text-2xs text-fg-3">This editor has no web access, so it works from your notes only. Pick a Claude editor to let it read their website.</p>}
            <Textarea aria-label="Research summary" rows={9} value={draft.research} placeholder="A short summary of what they do and where editing could help." onChange={(e) => change({ research: e.target.value })} />
          </Section>
          <Section title="First message" action={<Button size="sm" icon={Sparkles} busy={busy === 'draft'} disabled={!editorId} onClick={() => void ask('draft')}>{draft.draft ? 'Redraft' : 'Draft a message'}</Button>}>
            <p className="mb-2 text-2xs text-fg-3">Review and send it yourself from your own email or account. Made Studio never sends messages.</p>
            <Textarea aria-label="Draft message" rows={10} value={draft.draft} onChange={(e) => change({ draft: e.target.value })} />
            <div className="mt-2 flex gap-2">
              <Button icon={Copy} disabled={!draft.draft.trim()} onClick={() => void copy(draft.draft.trim(), 'Message copied')}>Copy message</Button>
              <Tip label="Adds an entry to the contact history and sets a follow-up in five days">
                <Button icon={Send} disabled={!draft.draft.trim()} onClick={() => change({
                  history: [...draft.history, { id: crypto.randomUUID(), at: today(), channel: 'Email', summary: `Sent: ${draft.draft.split('\n')[0].replace(/^Subject:\s*/i, '').slice(0, 120)}` }],
                  status: ['research', 'ready'].includes(draft.status) ? 'contacted' : draft.status, followUp: addDays(5)
                })}>I sent it</Button>
              </Tip>
            </div>
          </Section>
        </div>
      </div>
    </div>
  )
}

export function Outreach() {
  const { items, save, remove, reload } = useRecords('prospects')
  const focus = useApp((s) => s.focus)
  const [editorId, setEditorId] = useAskEditor()
  const [selected, setSelected] = useState<string | null>(null)
  const [filter, setFilter] = useState<'open' | 'all' | 'due' | ProspectStatus>('open')
  const [query, setQuery] = useState('')
  useEffect(() => { if (focus) { setSelected(focus); setFilter('all'); useApp.setState({ focus: null }) } }, [focus])
  const shown = useMemo(() => (items ?? [])
    .filter((p) => filter === 'all' ? true : filter === 'open' ? OPEN.includes(p.status) : filter === 'due' ? !!p.followUp && p.followUp <= today() && OPEN.includes(p.status) : p.status === filter)
    .filter((p) => `${p.company} ${p.name} ${p.industry} ${p.email} ${p.notes}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => (a.followUp || '9').localeCompare(b.followUp || '9') || a.company.localeCompare(b.company)), [items, filter, query])
  useEffect(() => { if (shown.length && !items?.some((p) => p.id === selected)) setSelected(shown[0].id) }, [shown])
  const current = items?.find((p) => p.id === selected) ?? null
  const importCsv = async () => {
    const result = await attempt(() => api('outreach.import'), 'Import failed')
    if (!result) return
    await reload()
    toast.success(`Imported ${result.added} prospects`, {
      description: [result.duplicates && `${result.duplicates} already here were left unchanged`, result.skipped && `${result.skipped} rows had no company`, result.unmapped.length && `Ignored columns: ${result.unmapped.slice(0, 5).join(', ')}`].filter(Boolean).join('. ') || undefined
    })
  }
  const [sheetOpen, setSheetOpen] = useState(false)
  const exportCsv = async () => {
    const path = await attempt(() => api('outreach.export'), 'Export failed')
    if (path) toast.success('Prospects exported', { description: path })
  }
  const pipeline = (items ?? []).filter((p) => OPEN.includes(p.status)).reduce((n, p) => n + p.value, 0)

  return (
    <Page title="Outreach" actions={<>
      <AskEditorSelect value={editorId} onChange={setEditorId} />
      <Tip label="Adds new prospects from a CSV. Existing ones are never overwritten."><Button icon={Upload} onClick={() => void importCsv()}>Import CSV</Button></Tip>
      <Tip label="Reads your Google Sheets CRM and adds new prospects. The sheet is never changed."><Button icon={Sheet} onClick={() => setSheetOpen(true)}>Google Sheets</Button></Tip>
      <Tip label="Columns match a typical outreach sheet, so you can paste it into Google Sheets as a new tab"><Button icon={Download} disabled={!items?.length} onClick={() => void exportCsv()}>Export CSV</Button></Tip>
      <Button variant="primary" icon={Plus} onClick={() => openDialog('prospect')}>New prospect</Button>
    </>}>
      {!items ? <Spinner label="Loading prospects" /> : !items.length ? (
        <Empty big icon={Send} title="No prospects yet" action={<><Button variant="primary" icon={Plus} onClick={() => openDialog('prospect')}>New prospect</Button><Button icon={Upload} onClick={() => void importCsv()}>Import CSV</Button></>}>
          Companies you want to work with. Import a CSV or read your Google Sheets CRM; the sheet is never changed.
        </Empty>
      ) : (
        <MasterDetail
          list={<>
            <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3">
              <Search size={14} className="text-fg-4" />
              <input aria-label="Search prospects" className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-fg-4" placeholder="Search prospects" value={query} onChange={(e) => setQuery(e.target.value)} />
              <Select label="Show" className="!h-6 w-36 text-xs" value={filter} onChange={setFilter}
                options={[{ value: 'open', label: 'Open' }, { value: 'due', label: 'Follow-up due' }, { value: 'all', label: 'All' }, ...PROSPECT_STATUSES.map((s) => ({ value: s, label: PROSPECT_LABELS[s] }))]} />
            </div>
            <div className="tnum shrink-0 border-b border-line px-4 py-1.5 text-2xs text-fg-3">{items.length} prospects · {money(pipeline)} open pipeline</div>
            <div className="min-h-0 flex-1 overflow-auto">
              {shown.map((p) => (
                <ListRow key={p.id} testId="prospect-row" selected={p.id === selected} onClick={() => setSelected(p.id)} title={p.company}
                  meta={[PROSPECT_LABELS[p.status], p.industry, p.name].filter(Boolean).join(' · ')}
                  aside={p.followUp ? <span className={p.followUp <= today() && OPEN.includes(p.status) ? 'text-warn' : ''}>{shortDate(p.followUp)}</span> : null} />
              ))}
              {!shown.length && <p className="p-4 text-xs text-fg-3">No prospects match.</p>}
            </div>
          </>}
          detail={current && <Detail key={current.id} p={current} editorId={editorId} save={(id, data) => save(id, data)}
            remove={() => { if (confirm(`Delete ${current.company}?`)) void remove(current.id) }} />} />
      )}
      <SheetImport open={sheetOpen} onClose={() => setSheetOpen(false)} onDone={reload} />
    </Page>
  )
}

/** Read-only import from a Google Sheets link: new rows become prospects, existing prospects are left alone. */
function SheetImport({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => Promise<void> | void }) {
  const saved = useApp((s) => s.settings?.sheetsUrl ?? '')
  const [url, setUrl] = useState(saved)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) setUrl(saved) }, [open])
  const valid = sheetCsvUrl(url) !== null
  const run = async () => {
    setBusy(true)
    const result = await attempt(() => api('outreach.importSheet', { url }), 'Could not read the sheet')
    setBusy(false)
    if (!result) return
    await onDone()
    void useApp.getState().saveSettings({ sheetsUrl: url.trim() })
    onClose()
    toast.success(result.added ? `Added ${result.added} new prospects` : 'No new prospects', {
      description: [result.duplicates && `${result.duplicates} already here were left unchanged`, result.skipped && `${result.skipped} rows had no company`, result.unmapped.length && `Ignored columns: ${result.unmapped.slice(0, 5).join(', ')}`].filter(Boolean).join('. ') || undefined
    })
  }
  return (
    <Dialog open={open} onClose={onClose} width={560} title="Read from Google Sheets"
      description="Adds rows that are not already here. Nothing in Made Studio is overwritten and the sheet is never changed."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} disabled={!valid} onClick={() => void run()}>{saved && saved === url ? 'Read again' : 'Read sheet'}</Button></>}>
      <div className="flex flex-col gap-3">
        <Field label="Sheet link" hint={url && !valid ? 'Paste a docs.google.com/spreadsheets link.' : 'The link is remembered so you can read the sheet again later.'}>
          <Input autoFocus value={url} placeholder="https://docs.google.com/spreadsheets/d/…" onChange={(e) => setUrl(e.target.value)} />
        </Field>
        <ol className="list-decimal space-y-1 pl-4 text-xs text-fg-2">
          <li>In Google Sheets, choose <span className="text-fg">File › Share › Publish to web</span>.</li>
          <li>Pick the outreach tab and <span className="text-fg">Comma-separated values (.csv)</span>, then Publish.</li>
          <li>Paste that link here. A sheet shared as “Anyone with the link can view” also works.</li>
        </ol>
        <p className="text-2xs text-fg-3">Columns are matched by name, the same way as CSV import. Made Studio does not sign in to Google.</p>
      </div>
    </Dialog>
  )
}
