/** Opportunities: job listings pasted from Discord (never read automatically), AI reading, replies and analysis. */
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { BookOpen, Briefcase, Check, Copy, Plus, Radar, Search, Wand, Trash2 } from 'lucide-react'
import {
  OPPORTUNITY_LABELS, OPPORTUNITY_STATUSES, canPublish,
  type Analysis, type InferableField, type Opportunity, type OpportunityStatus, type Tally,
  needsAdobe
} from '@shared/business'
import { api, attempt, cx, money, useApp } from '../lib'
import { Button, Empty, Field, IconButton, Input, Page, Segmented, Select, Spinner, Textarea, Tip } from '../ui'
import {
  Inferred, ListField, ListRow, MasterDetail, NumberField, SaveState, Section, TextField,
  copy, shortDate, useAutosave, useRecords
} from './business-ui'
import { ActionEditor, useActionEditor } from '../editors'
import { openDialog } from './money'
import { LandingNote } from './capacity'
import { addWorkingDays } from '@shared/proposals'

const addDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const budgetText = (o: Pick<Opportunity, 'budgetMin' | 'budgetMax' | 'currency'>) => {
  const fmt = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: o.currency, maximumFractionDigits: 0 }).format(n)
  if (o.budgetMin !== null && o.budgetMax !== null && o.budgetMin !== o.budgetMax) return `${fmt(o.budgetMin)}–${fmt(o.budgetMax)}`
  const one = o.budgetMax ?? o.budgetMin
  return one !== null ? fmt(one) : ''
}
const ACTIVE: OpportunityStatus[] = ['new', 'interested', 'applied', 'replied', 'trial', 'negotiating']

function Detail({ o, save, remove }: { o: Opportunity; save: (id: string, data: Opportunity) => Promise<unknown>; remove: () => void }) {
  const { draft, change, state, flush } = useAutosave(o, save)
  const { put } = useRecords('opportunities')
  const pieces = useRecords('portfolio').items ?? []
  const [busy, setBusy] = useState<'read' | 'reply' | null>(null)
  const [why, setWhy] = useState('')
  const reader = useActionEditor('listing'), writer = useActionEditor('reply')
  if (!draft) return null
  /** Editing a field confirms it: it stops being an AI reading. */
  const confirmed = (field: InferableField, patch: Partial<Opportunity>) => change({ ...patch, inferred: draft.inferred.filter((f) => f !== field) })
  const is = (f: InferableField) => draft.inferred.includes(f)
  const bind = (f: InferableField & keyof Opportunity) => ({ value: String(draft[f] ?? ''), onChange: (v: string) => confirmed(f, { [f]: v } as Partial<Opportunity>), extra: <Inferred show={is(f)} /> })
  const ask = async (kind: 'read' | 'reply') => {
    const editorId = await (kind === 'read' ? reader : writer).start()
    if (!editorId) return
    await flush()
    setBusy(kind)
    const result = kind === 'read'
      ? await attempt(() => api('ai.readListing', { id: o.id, editorId }), 'The editor could not read the listing')
      : await attempt(() => api('ai.application', { id: o.id, editorId }), 'The editor could not draft a reply')
    setBusy(null)
    if (!result) return
    put(result.record)
    if ('filled' in result) toast.success(`${result.editor} read the listing`, { description: result.filled.length ? `${result.filled.length} fields filled in and marked AI.` : 'No empty fields it could fill.' })
    else { setWhy(result.why); toast.success(`${result.editor} drafted a reply`, { description: 'Check it, then copy it into Discord yourself.' }) }
  }
  const chosen = pieces.filter((p) => draft.portfolioIds.includes(p.id))

  return (
    <div data-testid="opportunity-detail">
      <header className="flex items-center gap-2 border-b border-line px-5 py-3">
        <Input aria-label="Listing title" className="!h-8 min-w-0 flex-1 !border-transparent !bg-transparent !px-0 text-base font-semibold hover:!border-line-strong focus:!border-accent focus:!px-2"
          value={draft.title} onChange={(e) => confirmed('title', { title: e.target.value })} />
        <Inferred show={is('title')} />
        {needsAdobe(draft) && <span className="shrink-0 rounded-sm bg-warn-soft px-1.5 py-0.5 text-2xs text-warn" data-testid="needs-adobe" title="It asks for After Effects or Premiere. You edit in HyperFrames: say so in the reply, or skip it.">Needs Adobe</span>}
        <SaveState state={state} />
        <Select label="Status" className="w-40" value={draft.status} onChange={(status) => change({ status })} options={OPPORTUNITY_STATUSES.map((s) => ({ value: s, label: OPPORTUNITY_LABELS[s] }))} />
        <IconButton label="Delete listing" icon={Trash2} onClick={remove} />
      </header>

      <div className="grid xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="xl:border-r xl:border-line">
          <Section title="Original message" action={
            <div className="flex min-w-0 items-center gap-2"><ActionEditor choice={reader} /><Button size="sm" icon={Wand} busy={busy === 'read'} disabled={!reader.ready || !draft.message.trim()} onClick={() => void ask('read')}>Read it</Button></div>}>
            <Textarea aria-label="Original message" rows={9} className="selectable font-mono text-xs" value={draft.message} onChange={(e) => change({ message: e.target.value })} />
            <div className="mt-2 grid grid-cols-[1fr_9rem] gap-2">
              <Field label="Message link">
                <div className="flex gap-1">
                  <Input value={draft.link} onChange={(e) => change({ link: e.target.value })} />
                  {draft.link && <IconButton label="Copy link" icon={Copy} onClick={() => void copy(draft.link, 'Link copied')} />}
                </div>
              </Field>
              <Field label="Posted"><Input type="date" value={draft.postedAt} onChange={(e) => change({ postedAt: e.target.value })} /></Field>
            </div>
            <TextField className="mt-2" label="Source" value={draft.source} onChange={(source) => change({ source })} />
          </Section>
          <Section title="Listing details">
            <p className="mb-3 text-2xs text-fg-3">Fields marked <Inferred show /> were read by an editor and are not confirmed. Edit one to confirm it.</p>
            <div className="grid grid-cols-2 gap-3">
              <TextField label="Client" {...bind('client')} />
              <TextField label="Niche" {...bind('niche')} />
              <TextField label="Editing style" {...bind('style')} />
              <Field label="Recurring work" aside={<Inferred show={is('recurring')} />}>
                <Select label="Recurring work" value={draft.recurring} onChange={(recurring) => confirmed('recurring', { recurring })}
                  options={[{ value: 'unknown', label: 'Not stated' }, { value: 'yes', label: 'Yes, ongoing' }, { value: 'no', label: 'One-off' }]} />
              </Field>
              <div className="col-span-2 grid grid-cols-[1fr_1fr_6rem] gap-2">
                <NumberField label="Budget from" nullable value={draft.budgetMin} onChange={(budgetMin) => confirmed('budgetMin', { budgetMin })} aside={<Inferred show={is('budgetMin')} />} />
                <NumberField label="Budget to" nullable value={draft.budgetMax} onChange={(budgetMax) => confirmed('budgetMax', { budgetMax })} aside={<Inferred show={is('budgetMax')} />} />
                <Field label="Currency" aside={<Inferred show={is('currency')} />}><Input value={draft.currency} maxLength={3} onChange={(e) => confirmed('currency', { currency: e.target.value.toUpperCase() })} /></Field>
              </div>
              <ListField label="Required skills" value={draft.skills} onChange={(skills) => confirmed('skills', { skills })} extra={<Inferred show={is('skills')} />} />
              <TextField label="Deadline" type="date" {...bind('deadline')} />
              <ListField label="Reference videos" value={draft.references} onChange={(references) => confirmed('references', { references })} extra={<Inferred show={is('references')} />} hint="Links, separated by commas." />
              <TextField label="Follow up on" type="date" value={draft.followUp} onChange={(followUp) => change({ followUp })} />
            </div>
          </Section>
        </div>
        <div>
          <Section title="Your reply" action={
            <div className="flex min-w-0 items-center gap-2"><ActionEditor choice={writer} /><Button size="sm" icon={Wand} busy={busy === 'reply'} disabled={!writer.ready} onClick={() => void ask('reply')}>{draft.draft ? 'Redraft' : 'Draft a reply'}</Button></div>}>
            <p className="mb-2 text-2xs text-fg-3">Made Studio never sends anything. Copy the reply into Discord yourself once you are happy with it.</p>
            {why && <p className="mb-2 rounded-sm bg-chrome px-2 py-1.5 text-2xs text-fg-2"><Wand size={10} className="mr-1 inline text-accent" />{why}</p>}
            <Field label="Portfolio pieces to show">
              <div className="flex flex-wrap gap-1.5">
                {pieces.filter((p) => p.publication !== 'draft' && canPublish(p)).map((p) => {
                  const on = draft.portfolioIds.includes(p.id)
                  return (
                    <button key={p.id} type="button" aria-pressed={on} onClick={() => change({ portfolioIds: on ? draft.portfolioIds.filter((x) => x !== p.id) : [...draft.portfolioIds, p.id].slice(0, 10) })}
                      className={cx('inline-flex h-6 items-center gap-1 rounded-sm border px-2 text-xs', on ? 'border-accent text-fg' : 'border-line-strong text-fg-3 hover:text-fg')}>
                      {on && <Check size={11} className="text-accent" />}{p.title}
                    </button>
                  )
                })}
                {!pieces.some((p) => p.publication !== 'draft' && canPublish(p)) && <span className="text-2xs text-fg-3">Mark portfolio pieces as ready to use them here. Client work needs the client’s permission first.</span>}
              </div>
            </Field>
            <Textarea aria-label="Reply" rows={9} className="mt-3" value={draft.draft} placeholder="Write a reply, or ask an editor to draft one." onChange={(e) => change({ draft: e.target.value })} />
            <div className="mt-2 flex gap-2">
              <Button icon={Copy} disabled={!draft.draft.trim()} onClick={() => {
                const links = chosen.filter((p) => p.link && !draft.draft.includes(p.link)).map((p) => p.link)
                void copy([draft.draft.trim(), ...links].join('\n'), 'Reply copied')
              }}>Copy reply</Button>
              {['new', 'interested'].includes(draft.status) && (
                <Button icon={Check} onClick={() => change({ status: 'applied', followUp: draft.followUp || addDays(3) })}>Mark as applied</Button>
              )}
            </div>
          </Section>
          {draft.status === 'won' && (
            <Section title="Where it lands">
              <LandingNote name={draft.title} type={draft.style} deadline={draft.deadline || addWorkingDays(new Date().toISOString().slice(0, 10), 5)} onSuggest={(deadline) => change({ deadline })} />
              {!draft.deadline && <p className="mt-2 text-2xs text-fg-3">No deadline on the listing, so this assumes five working days.</p>}
            </Section>
          )}
          <Section title="Notes"><Textarea aria-label="Notes" rows={5} value={draft.notes} onChange={(e) => change({ notes: e.target.value })} /></Section>
        </div>
      </div>
    </div>
  )
}

function Listings() {
  const { items, save, remove } = useRecords('opportunities')
  const focus = useApp((s) => s.focus)
  const [selected, setSelected] = useState<string | null>(null)
  const [filter, setFilter] = useState<'active' | 'all' | OpportunityStatus>('active')
  const [query, setQuery] = useState('')
  useEffect(() => { if (focus) { setSelected(focus); setFilter('all'); useApp.setState({ focus: null }) } }, [focus])
  const shown = useMemo(() => (items ?? [])
    .filter((o) => filter === 'all' ? true : filter === 'active' ? ACTIVE.includes(o.status) : o.status === filter)
    .filter((o) => `${o.title} ${o.client} ${o.niche} ${o.style} ${o.source} ${o.message}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => (b.postedAt || b.createdAt).localeCompare(a.postedAt || a.createdAt)), [items, filter, query])
  useEffect(() => { if (shown.length && !shown.some((o) => o.id === selected) && !items?.some((o) => o.id === selected)) setSelected(shown[0].id) }, [shown])
  const current = items?.find((o) => o.id === selected) ?? null
  if (!items) return <Spinner label="Loading listings" />
  if (!items.length) {
    return (
      <Empty big icon={Radar} title="No listings yet" action={<Button variant="primary" icon={Plus} onClick={() => openDialog('opportunity')}>Add a listing</Button>}>
        Paste job listings from your Discord servers. An editor can read each one, and the analysis shows what clients ask for most.
      </Empty>
    )
  }
  return (
    <MasterDetail
      list={<>
        <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3">
          <Search size={14} className="text-fg-4" />
          <input aria-label="Search listings" className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-fg-3" placeholder="Search listings" value={query} onChange={(e) => setQuery(e.target.value)} />
          <Select label="Show" className="!h-6 w-32 text-xs" value={filter} onChange={setFilter}
            options={[{ value: 'active', label: 'Open' }, { value: 'all', label: 'All' }, ...OPPORTUNITY_STATUSES.map((s) => ({ value: s, label: OPPORTUNITY_LABELS[s] }))]} />
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {shown.map((o) => (
            <ListRow key={o.id} testId="opportunity-row" selected={o.id === selected} onClick={() => setSelected(o.id)} title={o.title}
              meta={[needsAdobe(o) && 'Needs Adobe', o.source, o.niche, o.style].filter(Boolean).join(' · ') || 'Not read yet'}
              aside={<><span className="tnum block text-fg-2">{budgetText(o)}</span><span>{OPPORTUNITY_LABELS[o.status]}{o.postedAt ? ` · ${shortDate(o.postedAt)}` : ''}</span></>} />
          ))}
          {!shown.length && <p className="p-4 text-xs text-fg-3">No listings match.</p>}
        </div>
      </>}
      detail={current && <Detail key={current.id} o={current} save={(id, data) => save(id, data)}
        remove={() => void remove(current.id)} />} />
  )
}

function Bar({ share }: { share: number }) {
  return <span className="block h-1.5 w-full overflow-hidden rounded-full bg-hover"><span className="block h-full rounded-full bg-fg-3" style={{ width: `${Math.max(2, share * 100)}%` }} /></span>
}

function TallyTable({ title, rows, empty, testId }: { title: string; rows: Tally[]; empty: string; testId?: string }) {
  return (
    <Section title={title}>
      {!rows.length ? <p className="text-xs text-fg-3">{empty}</p> : (
        <table className="w-full text-xs" data-testid={testId}>
          <thead><tr className="text-left text-2xs text-fg-4"><th className="pb-1 font-normal">Value</th><th className="w-24 pb-1 font-normal">Share</th><th className="w-14 pb-1 text-right font-normal">Listings</th><th className="w-20 pb-1 text-right font-normal">From AI</th></tr></thead>
          <tbody>
            {rows.slice(0, 10).map((r) => (
              <tr key={r.label} className="border-t border-line">
                <td className="py-1.5 pr-2">{r.label}</td>
                <td className="pr-2"><Bar share={r.share} /></td>
                <td className="tnum text-right">{r.count} <span className="text-fg-4">({Math.round(r.share * 100)}%)</span></td>
                <td className={cx('tnum text-right', r.inferred ? 'text-accent' : 'text-fg-4')}>{r.inferred || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  )
}

function Rates({ currencies }: { currencies: string[] }) {
  const settings = useApp((s) => s.settings)!
  if (!currencies.length) return null
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-line bg-chrome px-5 py-2 text-xs">
      <span className="text-fg-2">Budgets in other currencies need a rate to be compared:</span>
      {currencies.map((c) => (
        <label key={c} className="flex items-center gap-1.5 text-fg-3">£ per 1 {c}
          <Input type="number" step="0.01" min={0} aria-label={`Pounds per ${c}`} className="tnum !h-6 w-20" defaultValue={settings.rates[c] ?? ''}
            onBlur={(e) => { const v = Number(e.target.value); const rates = { ...settings.rates }; if (v > 0) rates[c] = v; else delete rates[c]; void useApp.getState().saveSettings({ rates }) }} />
        </label>
      ))}
    </div>
  )
}

function AnalysisView() {
  const { items } = useRecords('opportunities')
  const portfolio = useRecords('portfolio').items
  const rates = useApp((s) => s.settings?.rates)
  const [a, setA] = useState<Analysis | null>(null)
  useEffect(() => { void attempt(() => api('business.analysis'), 'Could not analyse listings').then((x) => x && setA(x)) }, [items, portfolio, rates])
  if (!a || !items) return <Spinner label="Analysing listings" />
  if (!a.total) return <Empty icon={BookOpen} title="Nothing to analyse yet">Add a few listings first. Archived listings are left out.</Empty>
  const foreign = [...new Set(items.filter((o) => o.currency !== 'GBP' && (o.budgetMin || o.budgetMax)).map((o) => o.currency))]
  const inferredShare = (() => {
    const fields = items.filter((o) => o.status !== 'archived').flatMap((o) => (['style', 'niche', 'skills', 'budgetMin', 'budgetMax'] as InferableField[]).filter((f) => o.inferred.includes(f)))
    return fields.length
  })()
  return (
    <div data-testid="analysis">
      <Rates currencies={foreign} />
      <div className="grid grid-cols-2 border-b border-line lg:grid-cols-5">
        {[
          ['Listings analysed', String(a.total), 'Archived ones are left out'],
          ['Median budget', a.budget.median !== null ? money(a.budget.median) : '—', `${a.budget.count} listings gave a budget`],
          ['Average budget', a.budget.average !== null ? money(a.budget.average) : '—', a.budget.skipped.length ? `${a.budget.skipped.join(', ')} left out: add a rate` : 'Midpoint of each range, in pounds'],
          ['Recurring work', String(a.recurring.count), 'Listings that say the work is ongoing'],
          ['Portfolio coverage', a.coverage.score !== null ? `${a.coverage.score}%` : '—', 'Listings whose style or niche a ready piece covers']
        ].map(([label, value, hint]) => (
          <div key={label} className="border-r border-b border-line px-5 py-3 lg:border-b-0">
            <div className="text-2xs text-fg-3">{label}</div>
            <div className="tnum text-xl font-medium" data-testid={label === 'Portfolio coverage' ? 'coverage' : undefined}>{value}</div>
            <div className="text-2xs text-fg-4">{hint}</div>
          </div>
        ))}
      </div>
      <p className="border-b border-line px-5 py-2 text-2xs text-fg-3">
        Counts come from the listings. <span className="text-accent">From AI</span> shows how many of them rest on an editor’s reading rather than a value you confirmed{inferredShare ? ` (${inferredShare} unconfirmed values in total)` : ''}.
      </p>
      <div className="grid xl:grid-cols-2">
        <div className="xl:border-r xl:border-line">
          <TallyTable title="Most requested editing styles" rows={a.styles} empty="No styles recorded yet." testId="styles" />
          <TallyTable title="Niches" rows={a.niches} empty="No niches recorded yet." />
          <TallyTable title="Skills asked for" rows={a.skills} empty="No skills recorded yet." />
          <TallyTable title="Reference sources" rows={a.references} empty="No reference videos recorded yet." />
        </div>
        <div>
          <Section title="Portfolio gaps">
            {!a.coverage.gaps.length ? <p className="text-xs text-fg-3">Every requested style has a ready portfolio piece.</p> : (
              <ul className="flex flex-col gap-1.5" data-testid="gaps">
                {a.coverage.gaps.slice(0, 8).map((g) => (
                  <li key={g.label} className="flex items-center gap-3 text-xs">
                    <span className="min-w-0 flex-1"><span className="font-medium">{g.label}</span> <span className="text-fg-3">asked for in {Math.round(g.share * 100)}% of listings</span></span>
                    <Button size="sm" icon={Briefcase} onClick={() => useApp.getState().go('portfolio')}>Make a piece</Button>
                  </li>
                ))}
              </ul>
            )}
            {a.coverage.covered.length > 0 && <p className="mt-3 text-2xs text-fg-3">Covered: {a.coverage.covered.map((c) => `${c.label} (${Math.round(c.share * 100)}%)`).join(', ')}</p>}
          </Section>
          <Section title="Budgets by niche">
            {!a.budget.byNiche.length ? <p className="text-xs text-fg-3">No priced listings with a niche yet.</p> : (
              <table className="w-full text-xs"><tbody>
                {a.budget.byNiche.slice(0, 8).map((n) => (
                  <tr key={n.niche} className="border-t border-line first:border-0"><td className="py-1.5">{n.niche}</td><td className="tnum text-right">{money(n.median)} median</td><td className="tnum w-24 text-right text-fg-3">{n.count} listings</td></tr>
                ))}
              </tbody></table>
            )}
          </Section>
          <Section title="Clients posting more than once">
            {!a.recurring.clients.length ? <p className="text-xs text-fg-3">No repeat or ongoing clients yet.</p>
              : a.recurring.clients.map((c) => <p key={c.name} className="text-xs">{c.name} <span className="text-fg-3">· {c.listings} listings</span></p>)}
          </Section>
          <Section title="Templates for what is asked">
            {a.templates.map((t) => (
              <p key={t.style} className="flex gap-2 py-0.5 text-xs">
                <span className="w-40 shrink-0 truncate">{t.style} <span className="text-fg-4">{Math.round(t.share * 100)}%</span></span>
                <span className={t.templates.length ? 'text-fg-2' : 'text-fg-4'}>{t.templates.length ? t.templates.join(', ') : 'No template yet. Save one from a finished project.'}</span>
              </p>
            ))}
          </Section>
        </div>
      </div>
    </div>
  )
}

export function Opportunities() {
  const [tab, setTab] = useState<'listings' | 'analysis'>(() => (localStorage.getItem('opportunities-tab') as 'analysis') ?? 'listings')
  return (
    <Page title="Opportunities" actions={<>
      <Segmented label="View" value={tab} onChange={(v) => { localStorage.setItem('opportunities-tab', v); setTab(v) }} options={[{ value: 'listings', label: 'Listings' }, { value: 'analysis', label: 'Analysis' }]} />
      <Tip label="Paste a listing you saw on Discord"><Button variant="primary" icon={Plus} onClick={() => openDialog('opportunity')}>Add listing</Button></Tip>
    </>}>
      {tab === 'listings' ? <Listings /> : <AnalysisView />}
    </Page>
  )
}

