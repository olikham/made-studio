/** Portfolio: publish-ready pieces, client permission, and what listings they cover. The website is never changed. */
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { BarChart3, Briefcase, Copy, FileDown, Film, ImageIcon, Plus, Trash2, Wand } from 'lucide-react'
import { PERMISSION_LABELS, canPublish, type PortfolioPiece } from '@shared/business'
import { api, attempt, cx, useApp } from '../lib'
import { Button, Cover, Empty, Field, IconButton, Menu, Page, Segmented, Select, Spinner } from '../ui'
import { ActionEditor, useActionEditor } from '../editors'
import { ListField, NumberField, SaveState, Section, TextField, copy, useAutosave, useRecords } from './business-ui'
import { bestResult, resultLine, resultsFor } from '@shared/case-study'
import { ResultsPanel } from './results'

const PUBLICATION = { draft: 'Draft', ready: 'Ready to use', published: 'Published' } as const

/** A thumbnail that falls back to the piece's cover if the file cannot be shown, never a broken image. */
function Thumb({ p }: { p: PortfolioPiece }) {
  const [failed, setFailed] = useState<string | null>(null)
  if (!p.thumbUrl || failed === p.thumbUrl) return <Cover name={p.title} className="aspect-video"><Film size={20} className="relative opacity-70" /></Cover>
  return <span className="flex aspect-video items-center justify-center bg-chrome"><img src={p.thumbUrl} alt="" onError={() => setFailed(p.thumbUrl)} className="h-full w-full object-contain" /></span>
}

function Card({ p, selected, onClick }: { p: PortfolioPiece; selected: boolean; onClick: () => void }) {
  const results = useRecords('results').items
  const best = useMemo(() => bestResult(resultsFor(results ?? [], p)), [results, p])
  return (
    <button type="button" onClick={onClick} aria-current={selected || undefined} data-piece={p.title}
      className={cx('lit-hover glass group flex flex-col overflow-hidden rounded-[16px] text-left transition-colors duration-150', selected ? '!border-accent/70 shadow-[0_0_0_1px_var(--accent),0_20px_50px_-24px_var(--accent)]' : 'hover:!border-line-strong')}>
      <Thumb p={p} />
      <span className="flex flex-col gap-0.5 p-2.5">
        <span className="truncate font-medium">{p.title}</span>
        <span className="truncate text-2xs text-fg-3">{[p.style, p.industry, p.aspect].filter(Boolean).join(' · ') || 'No style set'}</span>
        {best && <span className="flex items-center gap-1 truncate text-2xs text-fg-2" data-testid="best-result"><BarChart3 size={11} className="shrink-0 text-accent" />{resultLine(best)}</span>}
        <span className="mt-1 flex flex-wrap gap-1 text-2xs">
          <span className="rounded-sm bg-hover px-1.5 text-fg-2">{p.kind === 'client' ? 'Client work' : 'Spec work'}</span>
          <span className={cx('rounded-sm px-1.5', p.publication === 'draft' ? 'bg-hover text-fg-3' : 'bg-accent-soft text-accent')}>{PUBLICATION[p.publication]}</span>
          {p.kind === 'client' && p.permission !== 'granted' && <span className="rounded-sm bg-hover px-1.5 text-warn">Permission: {PERMISSION_LABELS[p.permission].toLowerCase()}</span>}
        </span>
      </span>
    </button>
  )
}

function Detail({ p, save, remove }: { p: PortfolioPiece; save: (id: string, data: PortfolioPiece) => Promise<unknown>; remove: () => void }) {
  const { draft, change, state, flush } = useAutosave(p, save)
  const { put } = useRecords('portfolio')
  const choice = useActionEditor('caseStudy')
  const [busy, setBusy] = useState<'draft' | 'pdf' | null>(null)
  if (!draft) return null
  const bind = <K extends keyof PortfolioPiece>(k: K) => ({ value: String(draft[k] ?? ''), onChange: (v: string) => change({ [k]: v } as Partial<PortfolioPiece>) })
  const attach = async (field: 'thumbnail' | 'preview') => {
    await flush()
    const next = await attempt(() => api('portfolio.attach', { id: p.id, field }), 'File not added')
    if (next) put(next)
  }
  const publishable = canPublish(draft)
  return (
    <div data-testid="piece-detail">
      <header className="flex items-center gap-2 border-b border-line px-4 py-3">
        <h2 className="min-w-0 flex-1 truncate text-base font-semibold tracking-[-0.01em]">{draft.title}</h2>
        <SaveState state={state} />
        <IconButton label="Copy details" icon={Copy} onClick={() => void copy([`${draft.title}`, [draft.style, draft.industry, draft.aspect, draft.duration ? `${Math.round(draft.duration)}s` : ''].filter(Boolean).join(' · '), draft.description, draft.skills.length ? `Skills: ${draft.skills.join(', ')}` : '', draft.link].filter(Boolean).join('\n'), 'Details copied')} />
        <IconButton label="Delete piece" icon={Trash2} onClick={remove} />
      </header>
      {p.previewUrl
        ? <video src={p.previewUrl} poster={p.thumbUrl ?? undefined} controls className="aspect-video w-full bg-black" />
        : p.thumbUrl ? <img key={p.thumbUrl} src={p.thumbUrl} alt="" onError={(e) => { e.currentTarget.hidden = true }} className="aspect-video w-full bg-chrome object-contain" /> : null}
      <div className="flex gap-2 border-b border-line px-4 py-2">
        <Button size="sm" icon={ImageIcon} onClick={() => void attach('thumbnail')}>{p.thumbUrl ? 'Change thumbnail' : 'Add thumbnail'}</Button>
        <Button size="sm" icon={Film} onClick={() => void attach('preview')}>{p.previewUrl ? 'Change preview' : 'Add preview video'}</Button>
      </div>
      <Section title="Status">
        <div className="flex flex-col gap-3">
          <Segmented label="Kind of work" value={draft.kind} onChange={(kind) => change({ kind, permission: kind === 'spec' ? 'not-needed' : draft.permission === 'not-needed' ? 'not-asked' : draft.permission })}
            options={[{ value: 'client', label: 'Client work' }, { value: 'spec', label: 'Spec work' }]} />
          {draft.kind === 'client' && (
            <Field label="Client permission">
              <Select label="Client permission" value={draft.permission} onChange={(permission) => change({ permission, publication: permission !== 'granted' && draft.publication === 'published' ? 'ready' : draft.publication })}
                options={(['not-asked', 'requested', 'granted', 'refused'] as const).map((v) => ({ value: v, label: PERMISSION_LABELS[v] }))} />
            </Field>
          )}
          <Field label="Publication" hint={publishable ? undefined : 'Client work can be marked published once the client has given permission.'}>
            <Select label="Publication" value={draft.publication} onChange={(publication) => change({ publication })}
              options={[{ value: 'draft', label: 'Draft' }, { value: 'ready', label: 'Ready to use in applications' }, { value: 'published', label: 'Published', disabled: !publishable }]} />
          </Field>
          <TextField label="Public link" placeholder="Where it is hosted: YouTube, Vimeo, your site" {...bind('link')} />
        </div>
      </Section>
      <Section title="Details">
        <div className="grid grid-cols-2 gap-3">
          <TextField className="col-span-2" label="Title" {...bind('title')} />
          <TextField label="Editing style" placeholder="Talking head" {...bind('style')} />
          <TextField label="Industry" {...bind('industry')} />
          <NumberField label="Duration (seconds)" value={draft.duration} onChange={(v) => change({ duration: v ?? 0 })} />
          <TextField label="Aspect ratio" {...bind('aspect')} />
          <TextField className="col-span-2" label="Description" multiline rows={3} {...bind('description')} />
          <ListField label="Skills shown" value={draft.skills} onChange={(skills) => change({ skills })} />
          <TextField label="Target client type" {...bind('targetClient')} />
          <ListField label="Portfolio categories" value={draft.categories} onChange={(categories) => change({ categories })} />
          <ListField label="Job categories it fits" value={draft.jobCategories} onChange={(jobCategories) => change({ jobCategories })} hint="Styles or niches from listings, e.g. podcast, gaming." />
        </div>
      </Section>
      <Section title="Results">
        <ResultsPanel projectId={draft.projectId} pieceId={draft.id} />
      </Section>
      <Section title="Case study" action={<div className="flex min-w-0 items-center gap-2">
        <ActionEditor choice={choice} disabled={!!busy} />
        <Button size="sm" icon={Wand} busy={busy === 'draft'} disabled={!choice.ready || !!busy} onClick={async () => {
          const editorId = await choice.start()
          if (!editorId) return
          await flush(); setBusy('draft')
          const result = await attempt(() => api('ai.caseStudy', { id: p.id, editorId }), 'The draft did not finish')
          setBusy(null)
          if (result) { put(result.record); toast.success(`${result.editor} drafted the case study`, { description: 'Numbers and the quote are only ever what you recorded. Read it before using it.' }) }
        }}>{draft.caseBrief || draft.caseMade ? 'Redraft' : 'Draft'}</Button>
        <Button size="sm" icon={FileDown} busy={busy === 'pdf'} disabled={!publishable || !!busy} title={publishable ? undefined : 'Client work needs the client’s permission first'} onClick={async () => {
          await flush(); setBusy('pdf')
          const path = await attempt(() => api('portfolio.caseStudyPdf', { id: p.id }), 'Could not save the PDF')
          setBusy(null)
          if (path) toast.success('Case study saved', { description: path })
        }}>Save PDF</Button>
      </div>}>
        <div className="grid grid-cols-2 gap-3">
          <TextField className="col-span-2" label="The brief" multiline rows={3} placeholder="Who it was for and what the video had to do" {...bind('caseBrief')} />
          <TextField className="col-span-2" label="What I made" multiline rows={4} placeholder="Leave empty to use the description" {...bind('caseMade')} />
          <TextField className="col-span-2" label="Client quote" multiline rows={2} placeholder="Only words the client actually said or wrote" {...bind('quote')} />
          <TextField label="Quote by" placeholder="Name, role" {...bind('quoteBy')} />
        </div>
        {!publishable && <p className="mt-2 text-2xs text-warn">Client work: record the client’s permission above before a case study can be saved or attached to a proposal.</p>}
      </Section>
    </div>
  )
}

export function Portfolio() {
  const { items, save, remove, put } = useRecords('portfolio')
  const projects = useApp((s) => s.projects)
  const focus = useApp((s) => s.focus)
  const [selected, setSelected] = useState<string | null>(null)
  const [kind, setKind] = useState<'all' | 'client' | 'spec'>('all')
  const [category, setCategory] = useState('')
  const [adding, setAdding] = useState(false)
  useEffect(() => { if (focus) { setSelected(focus); useApp.setState({ focus: null }) } }, [focus])
  const categories = useMemo(() => [...new Set((items ?? []).flatMap((p) => p.categories))].sort(), [items])
  const shown = (items ?? []).filter((p) => (kind === 'all' || p.kind === kind) && (!category || p.categories.includes(category)))
  const current = items?.find((p) => p.id === selected) ?? null
  const used = new Set((items ?? []).map((p) => p.projectId))
  const candidates = projects.filter((p) => !used.has(p.id)).sort((a, b) => Number(['approved', 'delivered'].includes(b.status)) - Number(['approved', 'delivered'].includes(a.status)))

  const fromProject = async (projectId: string) => {
    setAdding(true)
    const piece = await attempt(() => api('portfolio.fromProject', { projectId }), 'Could not add the project')
    setAdding(false)
    if (piece) { put(piece); setSelected(piece.id); toast.success('Added to portfolio', { description: piece.preview ? 'Uses the latest render as the preview.' : 'Render the project to add a preview video.' }) }
  }
  const blank = async () => { const piece = await save(null, { title: 'New piece' }); if (piece) setSelected(piece.id) }

  const add = (
    <Menu align="end" trigger={<Button variant="primary" icon={Plus} busy={adding}>Add piece</Button>} items={[
      ...candidates.slice(0, 12).map((p) => ({ label: `From “${p.name}”`, icon: Film, onSelect: () => void fromProject(p.id) })),
      ...(candidates.length ? ['separator' as const] : []),
      { label: 'Blank piece (work made elsewhere)', icon: Plus, onSelect: () => void blank() }
    ]} />
  )
  return (
    <Page title="Portfolio" actions={<>
      {categories.length > 0 && <Select label="Category" className="w-40" value={category || '__all'} onChange={(v) => setCategory(v === '__all' ? '' : v)} options={[{ value: '__all', label: 'All categories' }, ...categories.map((c) => ({ value: c, label: c }))]} />}
      <Segmented label="Kind" value={kind} onChange={setKind} options={[{ value: 'all', label: 'All' }, { value: 'client', label: 'Client' }, { value: 'spec', label: 'Spec' }]} />
      {add}
    </>}>
      {!items ? <Spinner label="Loading portfolio" /> : !items.length ? (
        <Empty big icon={Briefcase} title="No portfolio pieces yet" action={add}>
          Add finished projects or work made elsewhere. Ready pieces are used when drafting replies, and the opportunity analysis shows which styles you still need.
        </Empty>
      ) : (
        <div className="grid h-full min-h-0" style={{ gridTemplateColumns: current ? 'minmax(0,1fr) 440px' : 'minmax(0,1fr)' }}>
          <div className="min-h-0 overflow-auto p-4">
            <p className="mb-3 text-2xs text-fg-3">Your website is not changed from here. Use “Copy details” or the public link when you update it.</p>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
              {shown.map((p) => <Card key={p.id} p={p} selected={p.id === selected} onClick={() => setSelected(p.id === selected ? null : p.id)} />)}
            </div>
            {!shown.length && <p className="text-xs text-fg-3">Nothing matches this filter.</p>}
          </div>
          {current && (
            <div className="min-h-0 overflow-auto border-l border-line">
              <Detail key={current.id} p={current} save={(id, data) => save(id, data, 'Not saved')}
                remove={() => { void remove(current.id); setSelected(null) }} />
            </div>
          )}
        </div>
      )}
    </Page>
  )
}

