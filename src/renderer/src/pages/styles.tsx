/**
 * Styles: add reference videos, press Train, and the editor you choose writes the guide every video in the style
 * follows. Any part of the guide can be changed, and more references can be trained in at any time.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Clapperboard, Ellipsis, FolderOpen, GraduationCap, History, ImageOff, Lock, Palette, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { hasGuide, STYLE_PARTS, untrained, usable, workingGuide, type Style, type StyleExample, type StylePart, type StylePatch } from '@shared/style'
import { ActionEditor, useActionEditor } from '../editors'
import { api, attempt, cx, useApp } from '../lib'
import { standing, UNNAMED } from '../style-choice'
import { Button, Cover, Dialog, Empty, Field, IconButton, Input, Menu, Page, Spinner, Status, Textarea, Tip } from '../ui'
import { droppedPaths } from './actions'
import { MasterDetail, Section, useRecords } from './business-ui'
import { ChangesPanel, GuideText, HistoryDialog, QuestionsPanel, TrainingPanel } from './style-training'

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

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
        {style.locked.includes(part) && <Tip label="You wrote this, so training never changes it. Click to let training update it.">
          <button type="button" aria-label={`Let training update ${label}`} onClick={() => void edit({ part, locked: false })} className="flex h-6 items-center gap-1 rounded-sm bg-hover px-1.5 text-2xs text-fg-2 hover:text-fg"><Lock size={10} />Yours</button>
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

/** The name, in a field that looks like one. It saves itself while you type, and says so. */
function StyleName({ style, save }: { style: Style; save: (name: string) => Promise<boolean> }) {
  const unnamed = style.name === UNNAMED
  const [name, setName] = useState(unnamed ? '' : style.name)
  const [state, setState] = useState<'' | 'saving' | 'saved'>('')
  const focused = useRef(false)
  const latest = useRef({ name, saved: style.name, save })
  latest.current = { name, saved: style.name, save }
  useEffect(() => { if (!focused.current) setName(style.name === UNNAMED ? '' : style.name) }, [style.name])
  const commit = async () => {
    const { name, saved, save } = latest.current
    if (!name.trim() || name.trim() === saved) return
    setState('saving')
    setState((await save(name.trim())) ? 'saved' : '')
  }
  useEffect(() => {
    if (!name.trim() || name.trim() === style.name) return
    const timer = setTimeout(() => void commit(), 600)
    return () => clearTimeout(timer)
  }, [name, style.name])
  // Leaving the page while the last letters wait to be saved must not lose them.
  useEffect(() => () => { const { name, saved, save } = latest.current; if (name.trim() && name.trim() !== saved) void save(name.trim()) }, [])
  return (
    <div className="max-w-xl">
      <label className="block">
        <span className="mb-1 flex h-4 items-center justify-between text-xs font-medium text-fg-2">Style name</span>
        <Input aria-label="Style name" maxLength={120} value={name} placeholder="Type a name for this style" onChange={(e) => { setName(e.target.value); setState('') }}
          onFocus={() => { focused.current = true }} onBlur={() => { focused.current = false; if (name.trim()) void commit(); else setName(unnamed ? '' : style.name) }}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setName(unnamed ? '' : style.name) }}
          className={cx('!h-11 !px-3 !text-xl font-semibold tracking-[-0.01em]', unnamed && '!border-accent')} />
      </label>
      <p role="status" className="mt-1 flex h-4 items-center gap-1 text-xs text-fg-3">
        {state === 'saved' ? <><Check size={13} className="text-ok" />Saved</> : state === 'saving' ? 'Saving' : unnamed ? <span className="text-accent">Name this style so you can pick it when you start a video.</span> : 'Saves as you type.'}
      </p>
    </div>
  )
}

/** A new style starts with its name, so it can be recognised wherever styles are chosen. */
function NameDialog({ onClose, onCreate }: { onClose: () => void; onCreate: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const create = async () => {
    if (!name.trim() || busy) return
    setBusy(true)
    if (await onCreate(name.trim())) onClose()
    else setBusy(false)
  }
  return (
    <Dialog open onClose={onClose} title="New style" description="You pick it by this name when you start a video." footer={<>
      <Button size="lg" variant="ghost" onClick={onClose}>Cancel</Button>
      <Button size="lg" variant="primary" disabled={!name.trim()} busy={busy} onClick={() => void create()}>Create style</Button>
    </>}>
      <form onSubmit={(e) => { e.preventDefault(); void create() }}>
        <Field label="Name"><Input autoFocus maxLength={120} className="!h-10 !text-lg" placeholder="Fluid mograph" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      </form>
    </Dialog>
  )
}

function StyleDetail({ style, put, remove }: { style: Style; put: (s: Style) => void; remove: () => void }) {
  const progress = useApp((s) => s.training[style.id])
  const projects = useApp((s) => s.projects).filter((p) => p.styleId === style.id)
  const [busy, setBusy] = useState<'add' | 'train' | null>(null)
  const [over, setOver] = useState(false)
  const [history, setHistory] = useState(false)
  const [byHand, setByHand] = useState(false)
  const choice = useActionEditor('style')

  const edit = async (patch: StylePatch) => {
    const next = await attempt(() => api('styles.edit', { id: style.id, patch }), 'Not saved')
    if (next) put(next)
    return !!next
  }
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
    const editorId = await choice.start()
    if (!editorId) return
    setBusy('train')
    await attempt(() => api('styles.train', { id: style.id, editorId }), 'Training did not start')
    setBusy(null)
  }
  const fresh = untrained(style).length
  const trained = !!style.trainedAt
  const written = hasGuide(style)
  const waiting = !!style.proposal && !progress
  // Studied before Made Studio measured motion, or only partly read: one more training teaches the rest.
  const unmeasured = style.examples.filter((e) => e.kind === 'video' && !e.motion && (e.learnt || style.proposal?.exampleIds.includes(e.id))).length
  const relearn = !progress && unmeasured > 0 && (trained || waiting)

  return (
    <div data-testid="style-detail">
      <header className="flex items-start gap-3 border-b border-line px-6 py-5">
        <div className="min-w-0 flex-1">
          <StyleName style={style} save={(name) => edit({ name })} />
          <p className="mt-2 text-sm text-fg-2" data-testid="style-standing">{standing(style, progress)}</p>
        </div>
        <Button size="lg" className="mt-5" variant={usable(style) && !progress ? 'primary' : 'secondary'} icon={Clapperboard} onClick={() => useApp.setState({ styleChoice: style.id, newProject: true })}>New video in this style</Button>
        <Menu trigger={<button type="button" aria-label="More for this style" className="mt-5 inline-flex size-8 items-center justify-center rounded-[8px] text-fg-3 hover:bg-hover hover:text-fg"><Ellipsis size={16} /></button>}
          items={[
            { label: 'History…', icon: History, onSelect: () => setHistory(true) },
            { label: 'Show the guide file', icon: FolderOpen, disabled: !written, onSelect: () => void attempt(() => api('styles.reveal', { id: style.id }), 'Could not show it') },
            'separator',
            { label: 'Delete style', icon: Trash2, danger: true, onSelect: remove }
          ]} />
      </header>

      <div className="mx-auto max-w-[1080px]">
        {relearn && <div data-testid="style-relearn" className="px-6 pt-5">
          <div className="flex flex-wrap items-center gap-4 rounded-lg border border-accent/60 bg-accent-soft px-5 py-4">
            <div className="min-w-60 flex-1">
              <p className="text-sm font-semibold">The guide does not cover how {unmeasured === 1 ? 'one of these videos moves' : `${unmeasured} of these videos move`}</p>
              <p className="mt-0.5 text-xs text-fg-2">Train again to add their motion.{waiting ? ' It replaces the waiting questions.' : ''}</p>
            </div>
            <ActionEditor choice={choice} label="Train with" />
            <Button size="lg" variant="primary" icon={GraduationCap} disabled={!choice.ready} busy={busy === 'train'} onClick={() => void train()}>Train again</Button>
          </div>
        </div>}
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
          {!progress && !waiting && !relearn && <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button size="lg" variant={fresh || !trained ? 'primary' : 'secondary'} icon={GraduationCap} disabled={!choice.ready || !style.examples.some((e) => e.kind !== 'missing')} busy={busy === 'train'} onClick={() => void train()}>
              {!trained ? 'Train' : fresh ? `Train on ${count(fresh, 'new reference')}` : 'Train again'}
            </Button>
            <ActionEditor choice={choice} label="with" />
            <p className="text-xs text-fg-3">{trained ? 'You see every change before it is kept.' : 'It studies them and writes your style guide. It may ask a few questions.'}</p>
          </div>}
        </Section>

        <Section title="The guide">
          {written || byHand ? (
            <>
              <p className="-mt-2 mb-2 text-xs text-fg-3">Every video that uses the style follows this. Click any part to change it.</p>
              {STYLE_PARTS.map(([part, label, covers]) => <GuidePart key={part} style={style} part={part} label={label} covers={covers} edit={edit} />)}
              {style.decisions.length > 0 && <div data-testid="style-decisions" className="mt-4">
                <h4 className="mb-1.5 font-medium">Your decisions</h4>
                <ul className="flex flex-col">
                  {style.decisions.map((d) => (
                    <li key={d.id} className="group flex items-start gap-2 py-1">
                      <span className="min-w-0 flex-1"><span className="text-fg-3">{d.question}</span> <span className="text-fg-2">{d.answer}</span></span>
                      <IconButton label="Remove this decision, so training can ask again" icon={X} className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" onClick={() => void edit({ forget: d.id })} />
                    </li>
                  ))}
                </ul>
              </div>}
            </>
          ) : style.proposal && usable(style) ? (
            <div data-testid="first-guide">
              <p className="-mt-2 mb-2 text-sm text-fg-2">The first guide. Videos can use it now, and your answers above finish it.</p>
              {STYLE_PARTS.filter(([part]) => workingGuide(style)[part].trim()).map(([part, label]) => (
                <div key={part} className="grid gap-x-6 gap-y-1.5 border-b border-line py-3.5 last:border-0 lg:grid-cols-[180px_minmax(0,1fr)]">
                  <h4 className="font-medium">{label}</h4><GuideText text={workingGuide(style)[part]} className="text-fg-2" />
                </div>
              ))}
            </div>
          ) : (
            <p className="text-fg-2">This is written when you train the style.{' '}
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
  const [naming, setNaming] = useState(false)
  const [query, setQuery] = useState('')
  const create = async (name: string) => {
    const style = await save(null, { name }, 'Could not create the style')
    if (style) { setQuery(''); setSelected(style.id) }
    return !!style
  }
  // "Make a new style" in the command menu lands here; a style picked on Home opens selected.
  useEffect(() => {
    const ask = () => { if (sessionStorage.getItem('new-style')) { sessionStorage.removeItem('new-style'); setNaming(true) } }
    ask()
    window.addEventListener('studio:new-style', ask)
    return () => window.removeEventListener('studio:new-style', ask)
  }, [])
  const focus = useApp((s) => s.focus)
  useEffect(() => { if (focus) { setSelected(focus); useApp.setState({ focus: null }) } }, [focus])
  useEffect(() => { if (items?.length && !items.some((s) => s.id === selected)) setSelected(items[0].id) }, [items])
  const shown = useMemo(() => (items ?? []).filter((s) => `${s.name} ${s.summary}`.toLowerCase().includes(query.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name)), [items, query])
  const style = items?.find((s) => s.id === selected) ?? null
  const newButton = <Button variant="primary" icon={Plus} onClick={() => setNaming(true)}>New style</Button>

  return (
    <Page title="Styles" actions={newButton}>
      {!items ? <Spinner label="Loading styles" /> : !items.length ? (
        <Empty big icon={Palette} title="No styles yet" action={newButton}>
          Add a few videos you love and press Train. Made Studio learns the style, writes it down, and follows it in every video you use it for.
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
          detail={style && <StyleDetail key={style.id} style={style} put={put} remove={() => void remove(style.id)} />} />
      )}
      {naming && <NameDialog onClose={() => setNaming(false)} onCreate={create} />}
    </Page>
  )
}
