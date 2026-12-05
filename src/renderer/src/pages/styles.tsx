/**
 * Styles: how you like videos cut, written down and shown by example. A project that uses a style gets
 * studio/STYLE.md and copies of the examples, so every editor learns the style before it edits.
 */
import { useEffect, useMemo, useState } from 'react'
import { Clapperboard, ImageOff, Link2, Palette, Plus, Search, Trash2, Upload } from 'lucide-react'
import { STYLE_FIELDS, type Style, type StyleExample } from '@shared/business'
import { api, attempt, useApp } from '../lib'
import { Button, Empty, IconButton, Input, Page, Spinner, Status, Textarea } from '../ui'
import { ListRow, MasterDetail, SaveState, Section, TextField, useAutosave, useRecords } from './business-ui'

function ExampleCard({ example, onChange, onRemove }: { example: StyleExample; onChange: (patch: Partial<StyleExample>) => void; onRemove: () => void }) {
  const label = example.name || example.link || 'Example'
  return (
    <li className="flex flex-col overflow-hidden rounded-lg border border-line bg-raised/45 transition-colors duration-100 hover:border-line-strong" data-testid="style-example">
      <div className="relative flex h-44 items-center justify-center overflow-hidden bg-stage">
        {example.kind === 'video' && example.url ? (
          <video src={example.url} muted loop playsInline preload="metadata" aria-label={`Example video ${label}`} className="absolute inset-0 size-full object-contain"
            onMouseEnter={(e) => void e.currentTarget.play().catch(() => null)} onMouseLeave={(e) => e.currentTarget.pause()} />
        ) : example.kind === 'image' && example.url ? (
          <img src={example.url} alt={`Example ${label}`} className="absolute inset-0 size-full object-contain" />
        ) : example.kind === 'missing' ? (
          <span className="flex flex-col items-center gap-1 text-2xs text-fg-3"><ImageOff size={16} />File missing</span>
        ) : (
          <span className="flex w-full flex-col gap-1 p-3">
            <span className="flex items-center gap-1.5 text-2xs text-fg-3"><Link2 size={12} />Link</span>
            <Input aria-label="Example link" value={example.link} placeholder="https://www.tiktok.com/@…" onChange={(e) => onChange({ link: e.target.value })} />
          </span>
        )}
        <IconButton label={`Remove ${label}`} icon={Trash2} onClick={onRemove} className="absolute top-1.5 right-1.5 bg-panel/80" />
      </div>
      <div className="flex flex-col gap-1.5 p-2">
        <Input aria-label="Example name" className="!h-6 border-transparent bg-transparent px-1 font-medium hover:border-line" value={example.name} placeholder="Name" onChange={(e) => onChange({ name: e.target.value })} />
        <Textarea aria-label={`What to take from ${label}`} rows={2} value={example.note} placeholder="What to take from it: the hook, caption look, transitions"
          onChange={(e) => onChange({ note: e.target.value })} />
      </div>
    </li>
  )
}

function StyleDetail({ style, save, put, remove }: { style: Style; save: (id: string, data: Style) => Promise<unknown>; put: (s: Style) => void; remove: () => void }) {
  const { draft, change, state, flush } = useAutosave(style, save)
  const projects = useApp((s) => s.projects).filter((p) => p.styleId === style.id)
  const [busy, setBusy] = useState(false)
  if (!draft) return null
  const setExample = (id: string, patch: Partial<StyleExample>) => change({ examples: draft.examples.map((e) => (e.id === id ? { ...e, ...patch } : e)) })
  // Files are copied by the main process, so save what is typed first and then take its answer.
  const addFiles = async () => {
    await flush()
    setBusy(true)
    const next = await attempt(() => api('styles.addExamples', { id: style.id }), 'Could not add the examples')
    setBusy(false)
    if (next) put(next)
  }
  const removeExample = async (e: StyleExample) => {
    if (!e.path) return change({ examples: draft.examples.filter((x) => x.id !== e.id) })
    await flush()
    const next = await attempt(() => api('styles.removeExample', { id: style.id, exampleId: e.id }), 'Could not remove the example')
    if (next) put(next)
  }
  const [first, ...rest] = STYLE_FIELDS

  return (
    <div data-testid="style-detail">
      <header className="flex items-center gap-3 border-b border-line px-5 py-4">
        <div className="min-w-0 flex-1">
          <Input aria-label="Style name" value={draft.name} onChange={(e) => change({ name: e.target.value })}
            className="!h-9 border-transparent bg-transparent px-1 text-xl font-semibold tracking-[-0.015em] hover:border-line" />
        </div>
        <SaveState state={state} />
        <Button icon={Clapperboard} onClick={() => useApp.setState({ styleChoice: style.id, newProject: true })}>New video in this style</Button>
        <IconButton label="Delete style" icon={Trash2} onClick={remove} />
      </header>

      <Section title={`Examples the editors learn from · ${draft.examples.length}`}
        action={<div className="flex gap-2">
          <Button size="sm" icon={Link2} onClick={() => change({ examples: [...draft.examples, { id: crypto.randomUUID(), path: '', name: '', link: '', note: '', kind: 'link', url: null }] })}>Add a link</Button>
          <Button size="sm" variant="primary" icon={Upload} busy={busy} onClick={() => void addFiles()}>Add videos or images</Button>
        </div>}>
        {draft.examples.length ? (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
            {draft.examples.map((e) => <ExampleCard key={e.id} example={e} onChange={(patch) => setExample(e.id, patch)} onRemove={() => void removeExample(e)} />)}
          </ul>
        ) : (
          <div className="rounded-lg border border-dashed border-line-strong px-4 py-10 text-center">
            <p className="text-fg-2">Add edits you love: your own best work, ads, reels or clips in this style.</p>
            <p className="mt-1 text-xs text-fg-3">Files are copied into Made Studio. A note on each says what to take from it, so editors copy the right thing.</p>
          </div>
        )}
      </Section>

      <Section title="How it should feel">
        <div className="flex flex-col gap-3">
          <TextField label={first[1]} placeholder={first[2]} value={draft[first[0]]} onChange={(v) => change({ [first[0]]: v })} />
          <div className="grid gap-3 xl:grid-cols-2">
            {rest.map(([key, label, hint]) => (
              <TextField key={key} label={label} multiline rows={3} placeholder={hint} value={draft[key]} onChange={(v) => change({ [key]: v })} />
            ))}
          </div>
        </div>
      </Section>

      <Section title={`Videos in this style · ${projects.length}`}>
        {projects.length ? projects.map((p) => (
          <button key={p.id} type="button" onClick={() => useApp.getState().go('workspace', p.id)} className="flex h-8 w-full items-center gap-3 border-b border-line text-left last:border-0 hover:bg-hover">
            <span className="min-w-0 flex-1 truncate">{p.name}</span><Status status={p.status} />
          </button>
        )) : <p className="text-xs text-fg-3">None yet. Choose this style when you create a video, or in a project's Brief.</p>}
      </Section>
    </div>
  )
}

export function Styles() {
  const { items, save, remove, put } = useRecords('styles')
  const [selected, setSelected] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const create = async () => {
    const style = await save(null, { name: 'New style' }, 'Could not create the style')
    if (style) setSelected(style.id)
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
        <Empty icon={Palette} title="No styles yet" action={newButton}>
          A style is how you like videos cut: pacing, type, colour, motion and sound, plus example videos the editors study before they edit.
        </Empty>
      ) : (
        <MasterDetail width={320}
          list={<>
            <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3">
              <Search size={14} className="text-fg-4" />
              <input aria-label="Search styles" className="h-full flex-1 bg-transparent text-sm outline-none placeholder:text-fg-4" placeholder="Search styles" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              {shown.map((s) => (
                <ListRow key={s.id} testId="style-row" selected={s.id === selected} onClick={() => setSelected(s.id)} title={s.name}
                  meta={s.summary || 'No summary yet'} aside={`${s.examples.length} example${s.examples.length === 1 ? '' : 's'}`} />
              ))}
            </div>
          </>}
          detail={style && <StyleDetail key={style.id} style={style} save={(id, data) => save(id, data)} put={put}
            remove={() => { if (confirm(`Delete the style ${style.name} and its example files? Videos that use it keep their own copy.`)) void remove(style.id) }} />} />
      )}
    </Page>
  )
}
