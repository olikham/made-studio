/**
 * Styles: add reference videos, press Train, and Claude writes the guide every video in the style
 * follows. Any part of the guide can be changed, and more references can be trained in at any time.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Clapperboard, Ellipsis, FolderOpen, GraduationCap, History, ImageOff, Lock, Palette, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { hasGuide, STYLE_PARTS, untrained, type Style, type StyleExample, type StylePart, type StylePatch, type TrainingProgress } from '@shared/style'
import { api, attempt, cx, useApp } from '../lib'
import { Button, Cover, Empty, IconButton, Input, Menu, Page, Spinner, Status, Textarea, Tip } from '../ui'
import { droppedPaths } from './actions'
import { MasterDetail, Section, useRecords } from './business-ui'
import { ChangesPanel, GuideText, HistoryDialog, QuestionsPanel, TrainingPanel } from './style-training'

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** Where a style stands, in a few words. */
function standing(s: Style, progress?: TrainingProgress): string {
  if (progress) return 'Training'
  if (s.proposal?.stage === 'questions') return `${count(s.proposal.questions.length, 'question')} waiting`
  if (s.proposal) return 'Changes to look over'
  const learnt = s.examples.filter((e) => e.learnt).length, fresh = untrained(s).length
  if (s.trainedAt) return `Trained on ${count(learnt, 'reference')}${fresh ? ` · ${fresh} new` : ''}`
  return hasGuide(s) ? 'Written by hand' : s.examples.length ? 'Ready to train' : 'Not trained yet'
}

function ReferenceCard({ example, fresh, onRemove }: { example: StyleExample; fresh: boolean; onRemove?: () => void }) {
  return (
    <li data-testid="style-example" title={example.name} className="group relative aspect-[3/4] overflow-hidden rounded-lg bg-stage">
      {example.kind === 'video' && example.url ? (
        <video src={`${example.url}#t=0.5`} muted loop playsInline preload="metadata" aria-label={`Reference video ${example.name}`} className="absolute inset-0 size-full object-cover"
          onMouseEnter={(e) => void e.currentTarget.play().catch(() => null)} onMouseLeave={(e) => e.currentTarget.pause()} />
      ) : example.kind === 'image' && example.url ? <img src={example.url} alt={`Reference ${example.name}`} className="absolute inset-0 size-full object-cover" />
        : <span className="flex size-full flex-col items-center justify-center gap-1 text-2xs text-fg-3"><ImageOff size={16} />File missing</span>}
      {fresh && <span className="absolute bottom-1.5 left-1.5 rounded-sm bg-[oklch(0_0_0/70%)] px-1.5 py-0.5 text-2xs font-medium text-[oklch(0.95_0_0)]">New</span>}
      {onRemove && <button type="button" aria-label={`Remove ${example.name}`} onClick={onRemove}
        className="absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-full bg-[oklch(0_0_0/70%)] text-[oklch(0.95_0_0)] opacity-0 transition-opacity duration-100 group-hover:opacity-100 focus-visible:opacity-100"><X size={13} /></button>}
    </li>
  )
}

/** One part of the guide. Click it to change it; a part you changed is locked so training leaves it alone. */
function GuidePart({ style, part, label, covers, edit }: { style: Style; part: StylePart; label: string; covers: string; edit: (patch: StylePatch) => Promise<boolean> }) {
  const [draft, setDraft] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const same = draft === null || draft.trim() === style[part].trim()
  const save = async () => {
    if (same) return setDraft(null)
    setBusy(true)
    if (await edit({ part, text: draft })) setDraft(null)
    setBusy(false)
  }
  return (
    <div data-testid={`part-${part}`} className="grid gap-x-6 gap-y-1.5 border-b border-line py-3.5 last:border-0 lg:grid-cols-[180px_minmax(0,1fr)]">
      <div className="flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1 self-start">
        <h4 className="font-medium">{label}</h4>
        {style.locked.includes(part) && <Tip label="You wrote this, so training never changes it. Click to let Claude update it.">
          <button type="button" aria-label={`Let Claude update ${label}`} onClick={() => void edit({ part, locked: false })} className="flex h-6 items-center gap-1 rounded-sm bg-hover px-1.5 text-2xs text-fg-2 hover:text-fg"><Lock size={10} />Yours</button>
        </Tip>}
      </div>
      {draft === null ? (
        <button type="button" aria-label={`Edit ${label}`} onClick={() => setDraft(style[part])} className="group -mx-2 flex min-h-6 items-start gap-3 rounded-md px-2 py-0.5 text-left transition-colors duration-100 hover:bg-hover">
          <span className="min-w-0 flex-1">{style[part].trim() ? <GuideText text={style[part]} className="text-fg-2" /> : <span className="text-fg-3">Nothing here yet</span>}</span>
          <Pencil size={13} className="mt-1 shrink-0 text-fg-3 opacity-0 transition-opacity duration-100 group-hover:opacity-100 group-focus-visible:opacity-100" />
        </button>
      ) : (
        <div onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setDraft(null) } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void save() }}>
          <Textarea autoFocus aria-label={label} maxLength={4000} rows={Math.min(16, Math.max(3, draft.split('\n').length + Math.round(draft.length / 110)))} placeholder={`For example: ${covers}`} value={draft} onChange={(e) => setDraft(e.target.value)} />
          <div className="mt-2 flex items-center gap-2">
            <Button size="sm" variant="primary" busy={busy} disabled={same} onClick={() => void save()}>Save</Button>
            <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
            <span className="text-2xs text-fg-3">Training will leave your version alone.</span>
          </div>
        </div>
      )}
    </div>
  )
}

function StyleDetail({ style, put, remove, isNew }: { style: Style; put: (s: Style) => void; remove: () => void; isNew: boolean }) {
  const progress = useApp((s) => s.training[style.id])
  const projects = useApp((s) => s.projects).filter((p) => p.styleId === style.id)
  const [name, setName] = useState(style.name)
  const [busy, setBusy] = useState<'add' | 'train' | null>(null)
  const [over, setOver] = useState(false)
  const [history, setHistory] = useState(false)
  const [byHand, setByHand] = useState(false)
  const nameField = useRef<HTMLInputElement>(null)
  useEffect(() => { if (isNew) nameField.current?.select() }, [isNew])
  useEffect(() => setName(style.name), [style.name])

  const edit = async (patch: StylePatch) => {
    const next = await attempt(() => api('styles.edit', { id: style.id, patch }), 'Not saved')
    if (next) put(next)
    return !!next
  }
  const rename = () => { if (!name.trim()) setName(style.name); else if (name.trim() !== style.name) void edit({ name }) }
  const add = async (paths?: string[]) => {
    if (paths && !paths.length) return
    setBusy('add')
    const next = await attempt(() => api('styles.addExamples', { id: style.id, paths }), 'Could not add them')
    setBusy(null)
    if (next) put(next)
  }
  const removeExample = async (e: StyleExample) => {
    const next = await attempt(() => api('styles.removeExample', { id: style.id, exampleId: e.id }), 'Could not remove it')
    if (next) put(next)
  }
  const train = async () => {
    setBusy('train')
    await attempt(() => api('styles.train', { id: style.id }), 'Training did not start')
    setBusy(null)
  }
  const fresh = untrained(style).length
  const trained = !!style.trainedAt
  const written = hasGuide(style)
  const waiting = !!style.proposal && !progress

  return (
    <div data-testid="style-detail">
      <header className="flex items-start gap-3 border-b border-line px-6 py-5">
        <div className="min-w-0 flex-1">
          <Input ref={nameField} aria-label="Style name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} onBlur={rename}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setName(style.name) }}
            className="!h-11 -ml-2 border-transparent bg-transparent !px-2 font-display !text-[36px] leading-none tracking-[-0.015em] !shadow-none backdrop-blur-none hover:border-line focus:bg-field" />
          <p className="mt-1 text-xs text-fg-3" data-testid="style-standing">{standing(style, progress)}</p>
        </div>
        <Button className="mt-2" variant={trained && !fresh && !waiting && !progress ? 'primary' : 'secondary'} icon={Clapperboard} onClick={() => useApp.setState({ styleChoice: style.id, newProject: true })}>New video in this style</Button>
        <Menu trigger={<button type="button" aria-label="More for this style" className="mt-2 inline-flex size-7 items-center justify-center rounded-[8px] text-fg-3 hover:bg-hover hover:text-fg"><Ellipsis size={16} /></button>}
          items={[
            { label: 'History…', icon: History, onSelect: () => setHistory(true) },
            { label: 'Show the guide file', icon: FolderOpen, disabled: !written, onSelect: () => void attempt(() => api('styles.reveal', { id: style.id }), 'Could not show it') },
            'separator',
            { label: 'Delete style', icon: Trash2, danger: true, onSelect: remove }
          ]} />
      </header>

      <div className="mx-auto max-w-[1080px]">
        {(progress || waiting) && <div className="px-6 pt-5">
          {progress ? <TrainingPanel progress={progress} onStop={() => attempt(() => api('styles.stop', { id: style.id }), 'Could not stop it')} />
            : style.proposal!.stage === 'questions' ? <QuestionsPanel key={style.proposal!.at} style={style} proposal={style.proposal!} />
            : <ChangesPanel style={style} proposal={style.proposal!} onDone={put} />}
        </div>}

        <Section title={`References${style.examples.length ? ` · ${style.examples.length}` : ''}`}>
          <div data-testid="style-references" className={cx('rounded-lg transition-colors duration-100', over && 'bg-accent-soft outline outline-1 outline-accent')}
            onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); void add(droppedPaths(e.dataTransfer.files)) }}>
            {style.examples.length ? (
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-2">
                {style.examples.map((e) => <ReferenceCard key={e.id} example={e} fresh={trained && !e.learnt} onRemove={progress ? undefined : () => void removeExample(e)} />)}
                <li><button type="button" disabled={busy === 'add'} onClick={() => void add()} className="flex aspect-[3/4] w-full flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-line-strong text-xs text-fg-3 transition-colors duration-100 hover:border-fg-4 hover:text-fg"><Plus size={16} />{busy === 'add' ? 'Adding' : 'Add more'}</button></li>
              </ul>
            ) : (
              <button type="button" disabled={busy === 'add'} onClick={() => void add()} className="flex w-full flex-col items-center gap-1.5 rounded-lg border border-dashed border-line-strong px-4 py-10 text-center transition-colors duration-100 hover:border-fg-4">
                <Plus size={18} className="text-fg-3" />
                <span className="font-medium">{busy === 'add' ? 'Adding' : 'Add videos or images'}</span>
                <span className="text-xs text-fg-3">Drop in edits that look the way you want yours to. Three to six is a good start.</span>
              </button>
            )}
          </div>
          {!progress && !waiting && <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button size="lg" variant={fresh || !trained ? 'primary' : 'secondary'} icon={GraduationCap} disabled={!style.examples.some((e) => e.kind !== 'missing')} busy={busy === 'train'} onClick={() => void train()}>
              {!trained ? 'Train Claude' : fresh ? `Train on ${count(fresh, 'new reference')}` : 'Train again'}
            </Button>
            <p className="text-xs text-fg-3">{trained ? 'You see every change before it is kept.' : 'Claude studies them and writes your style guide. It may ask a few questions.'} Uses your Claude plan.</p>
          </div>}
        </Section>

        <Section title="The guide">
          {written || byHand ? (
            <>
              <p className="-mt-2 mb-2 text-xs text-fg-3">Claude follows this in every video that uses the style. Click any part to change it.</p>
              {STYLE_PARTS.map(([part, label, covers]) => <GuidePart key={part} style={style} part={part} label={label} covers={covers} edit={edit} />)}
              {style.decisions.length > 0 && <div data-testid="style-decisions" className="mt-4">
                <h4 className="mb-1.5 font-medium">Your decisions</h4>
                <ul className="flex flex-col">
                  {style.decisions.map((d) => (
                    <li key={d.id} className="group flex items-start gap-2 py-1">
                      <span className="min-w-0 flex-1"><span className="text-fg-3">{d.question}</span> <span className="text-fg-2">{d.answer}</span></span>
                      <IconButton label="Remove this decision, so Claude can ask again" icon={X} className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" onClick={() => void edit({ forget: d.id })} />
                    </li>
                  ))}
                </ul>
              </div>}
            </>
          ) : (
            <p className="text-fg-3">Claude writes this when you train it.{' '}
              <button type="button" className="underline decoration-line-strong underline-offset-2 hover:text-fg" onClick={() => setByHand(true)}>Write it yourself</button>
            </p>
          )}
        </Section>

        {projects.length > 0 && <Section title={`Videos in this style · ${projects.length}`}>
          {projects.map((p) => (
            <button key={p.id} type="button" onClick={() => useApp.getState().go('workspace', p.id)} className="flex h-8 w-full items-center gap-3 border-b border-line text-left last:border-0 hover:bg-hover">
              <span className="min-w-0 flex-1 truncate">{p.name}</span><Status status={p.status} />
            </button>
          ))}
        </Section>}
      </div>
      {history && <HistoryDialog style={style} onClose={() => setHistory(false)} onRestored={put} />}
    </div>
  )
}

function StyleRow({ style, current, onSelect }: { style: Style; current: boolean; onSelect: () => void }) {
  const progress = useApp((s) => s.training[style.id])
  const cover = style.examples.find((e) => e.url)
  return (
    <button type="button" data-testid="style-row" aria-current={current || undefined} onClick={onSelect}
      className={cx('m-2 mb-0 flex w-[calc(100%-1rem)] items-center gap-3 rounded-lg p-2 text-left transition-colors duration-100', current ? 'bg-accent-soft' : 'hover:bg-hover')}>
      <span className="relative flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-md bg-stage">
        {cover?.kind === 'image' ? <img src={cover.url!} alt="" className="absolute inset-0 size-full object-cover" />
          : cover?.kind === 'video' ? <video src={`${cover.url}#t=0.5`} muted preload="metadata" className="absolute inset-0 size-full object-cover" />
          : <Cover name={style.name} className="size-full"><span className="relative font-display text-[22px] leading-none">{style.name.slice(0, 1)}</span></Cover>}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{style.name}</span>
        <span className={cx('tnum block truncate text-2xs', progress || style.proposal ? 'text-accent' : 'text-fg-3')}>{standing(style, progress)}</span>
      </span>
    </button>
  )
}

export function Styles() {
  const { items, save, remove, put } = useRecords('styles')
  const [selected, setSelected] = useState<string | null>(null)
  const [created, setCreated] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const create = async () => {
    const style = await save(null, { name: 'New style' }, 'Could not create the style')
    if (style) { setQuery(''); setSelected(style.id); setCreated(style.id) }
  }
  // "Make a new style" in the command menu lands here; a style picked on Home opens selected.
  useEffect(() => { if (sessionStorage.getItem('new-style')) { sessionStorage.removeItem('new-style'); void create() } }, [])
  const focus = useApp((s) => s.focus)
  useEffect(() => { if (focus) { setSelected(focus); useApp.setState({ focus: null }) } }, [focus])
  useEffect(() => { if (items?.length && !items.some((s) => s.id === selected)) setSelected(items[0].id) }, [items])
  const shown = useMemo(() => (items ?? []).filter((s) => `${s.name} ${s.summary}`.toLowerCase().includes(query.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name)), [items, query])
  const style = items?.find((s) => s.id === selected) ?? null
  const newButton = <Button variant="primary" icon={Plus} onClick={() => void create()}>New style</Button>

  return (
    <Page title="Styles" actions={newButton}>
      {!items ? <Spinner label="Loading styles" /> : !items.length ? (
        <Empty big icon={Palette} title="No styles yet" action={newButton}>
          Add a few videos you love and press Train. Claude learns the style, writes it down, and follows it in every video you use it for.
        </Empty>
      ) : (
        <MasterDetail width={280}
          list={<>
            {items.length > 7 && <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3">
              <Search size={14} className="text-fg-4" />
              <input aria-label="Search styles" className="h-full flex-1 bg-transparent text-sm outline-none placeholder:text-fg-3" placeholder="Search styles" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>}
            <div className="min-h-0 flex-1 overflow-auto pb-2">
              {shown.map((s) => <StyleRow key={s.id} style={s} current={s.id === selected} onSelect={() => setSelected(s.id)} />)}
            </div>
          </>}
          detail={style && <StyleDetail key={style.id} style={style} put={put} isNew={created === style.id} remove={() => void remove(style.id)} />} />
      )}
    </Page>
  )
}
