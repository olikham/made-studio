/** Library: project templates, saved components and the official HyperFrames registry. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Blocks, Component, Ellipsis, LayoutTemplate, Pencil, Plus, Search, Trash2, Video } from 'lucide-react'
import type { LibraryComponent, Project, RegistryItem, Template } from '@shared/types'
import { api, attempt, bytes, cx, draftFor, useApp } from '../lib'
import { Button, Dialog, Empty, Field, Input, Menu, Page, Segmented, Select, Textarea } from '../ui'
import { parseTags, SaveComponentDialog, SaveTemplateDialog } from './library-dialogs'

type Tab = 'templates' | 'components' | 'registry'
const size = (w: number | null, h: number | null) => (w && h ? `${w}×${h}` : null)
const secs = (d: number | null) => (d ? `${Math.round(d * 10) / 10}s` : null)
const Tags = ({ tags }: { tags: string[] }) => tags.length ? <span className="flex flex-wrap gap-1">{tags.map((t) => <span key={t} className="rounded-sm bg-hover px-1.5 text-2xs text-fg-3">{t}</span>)}</span> : null

function useOpenProjects(): Project[] { return useApp((s) => s.projects).filter((p) => p.status !== 'archived') }

/** Choose which project a component or registry item goes into. */
function IntoProject({ title, open, onClose, onPick, busy }: { title: string; open: boolean; onClose: () => void; onPick: (projectId: string) => void; busy: boolean }) {
  const projects = useOpenProjects()
  const current = useApp((s) => s.projectId)
  const [target, setTarget] = useState('')
  useEffect(() => { if (open) setTarget(projects.find((p) => p.id === current)?.id ?? projects[0]?.id ?? '') }, [open])
  return (
    <Dialog open={open} onClose={onClose} title={title} description="Files are copied into the project and a checkpoint is saved. The editor is then asked to place it."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} disabled={!target} onClick={() => onPick(target)}>Add to project</Button></>}>
      {projects.length ? <Field label="Project"><Select label="Project" value={target} onChange={setTarget} options={projects.map((p) => ({ value: p.id, label: `${p.name} · ${p.width}×${p.height}` }))} /></Field>
        : <p className="text-fg-3">Create a project first.</p>}
    </Dialog>
  )
}

function TemplateGrid({ query }: { query: string }) {
  const [list, setList] = useState<Template[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState<Template | null>(null)
  const load = useCallback(async () => setList((await attempt(() => api('templates.list'), 'Could not list templates')) ?? []), [])
  useEffect(() => { void load() }, [load])
  const shown = (list ?? []).filter((t) => `${t.name} ${t.description} ${t.tags.join(' ')} ${t.source}`.toLowerCase().includes(query.toLowerCase()))
  const start = (t: Template) => useApp.setState({ templateChoice: t.id, newProject: true })
  return (
    <>
      <div className="flex items-center justify-between px-4 pt-3">
        <p className="text-xs text-fg-3">Start a new video from a finished one: same canvas, compositions, styles and notes.</p>
        <Button icon={Plus} onClick={() => setSaving(true)}>Save a project as template</Button>
      </div>
      {list === null ? <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3 p-4">{Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton h-48 rounded-md" />)}</div>
        : !shown.length ? <Empty icon={LayoutTemplate} title={list.length ? 'No templates match' : 'No templates yet'} action={!list.length && <Button icon={Plus} onClick={() => setSaving(true)}>Save a project as template</Button>}>
            {list.length ? 'Try another search.' : 'Finish a video you like, then save it as a template. New videos can then start from it.'}
          </Empty>
        : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3 p-4" data-testid="template-grid">
            {shown.map((t) => (
              <article key={t.id} data-template={t.name} className="flex flex-col overflow-hidden rounded-md border border-line bg-raised">
                <button type="button" onClick={() => start(t)} aria-label={`New video from ${t.name}`} className="flex h-36 items-center justify-center bg-stage">
                  {t.thumbUrl ? <img src={t.thumbUrl} alt="" className="h-full w-full object-contain" /> : <LayoutTemplate size={22} strokeWidth={1.5} className="text-fg-4" />}
                </button>
                <div className="flex flex-1 flex-col gap-1.5 px-2.5 py-2">
                  <div className="flex items-start gap-1">
                    <span className="min-w-0 flex-1"><span className="block truncate font-medium">{t.name}</span>
                      <span className="tnum block truncate text-2xs text-fg-3">{t.width}×{t.height} · {t.fps} fps · {t.duration}s · {bytes(t.size)}</span></span>
                    <Menu trigger={<button type="button" aria-label={`${t.name} actions`} className="inline-flex size-6 items-center justify-center rounded-sm text-fg-3 hover:bg-hover hover:text-fg"><Ellipsis size={14} /></button>}
                      items={[
                        { label: 'New video from template', icon: Video, onSelect: () => start(t) },
                        { label: 'Edit details', icon: Pencil, onSelect: () => setEditing(t) },
                        'separator',
                        { label: 'Move to Recycle Bin', icon: Trash2, danger: true, onSelect: () => { if (confirm(`Move the template “${t.name}” to the Recycle Bin? Projects made from it are not affected.`)) void attempt(() => api('templates.remove', { id: t.id }), 'Not removed').then(load) } }
                      ]} />
                  </div>
                  {t.description && <p className="line-clamp-2 text-xs text-fg-2">{t.description}</p>}
                  <Tags tags={t.tags} />
                  <span className="flex-1" />
                  <Button size="sm" onClick={() => start(t)}>New video from this</Button>
                </div>
              </article>
            ))}
          </div>
        )}
      <SaveTemplateDialog open={saving} onClose={() => setSaving(false)} onSaved={load} />
      <EditTemplate template={editing} onClose={() => setEditing(null)} onSaved={load} />
    </>
  )
}

function EditTemplate({ template, onClose, onSaved }: { template: Template | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [tags, setTags] = useState('')
  useEffect(() => { if (template) { setName(template.name); setDescription(template.description); setTags(template.tags.join(', ')) } }, [template])
  return (
    <Dialog open={!!template} onClose={onClose} title="Template details"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!name.trim()} onClick={async () => {
        if (await attempt(() => api('templates.update', { id: template!.id, name, description, tags: parseTags(tags) }), 'Not saved')) { onClose(); onSaved() }
      }}>Save</Button></>}>
      <div className="flex flex-col gap-3">
        <Field label="Name"><Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="What it is for"><Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <Field label="Tags" hint="Separate with commas."><Input value={tags} onChange={(e) => setTags(e.target.value)} /></Field>
      </div>
    </Dialog>
  )
}

function Components({ query }: { query: string }) {
  const [list, setList] = useState<LibraryComponent[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [inserting, setInserting] = useState<LibraryComponent | null>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => setList((await attempt(() => api('components.list'), 'Could not list components')) ?? []), [])
  useEffect(() => { void load() }, [load])
  const shown = (list ?? []).filter((c) => `${c.name} ${c.description} ${c.tags.join(' ')} ${c.source}`.toLowerCase().includes(query.toLowerCase()))
  const insert = async (projectId: string) => {
    const c = inserting!
    setBusy(true)
    const result = await attempt(() => api('components.insert', { id: c.id, projectId }), 'Component not added')
    setBusy(false)
    if (!result) return
    setInserting(null)
    toast.success(`Added ${result.file}`)
    draftFor(projectId, `I added the saved component "${c.name}" as ${result.file}${c.description ? ` (${c.description})` : ''}. Include it in index.html where it fits best${c.duration ? ` (it runs ${c.duration}s)` : ''}, adapting its size and timing to this video. Keep its look. Then run hyperframes check.`, 'motion')
  }
  return (
    <>
      <div className="flex items-center justify-between px-4 pt-3">
        <p className="text-xs text-fg-3">Sub-compositions you saved from your projects: end cards, lower thirds, transitions, logo stings.</p>
        <Button icon={Plus} onClick={() => setSaving(true)}>Save a component</Button>
      </div>
      {list === null ? <div className="space-y-1 p-4">{Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton h-12 rounded-sm" />)}</div>
        : !shown.length ? <Empty icon={Component} title={list.length ? 'No components match' : 'No components yet'} action={!list.length && <Button icon={Plus} onClick={() => setSaving(true)}>Save a component</Button>}>
            {list.length ? 'Try another search.' : 'Save a file from a project’s compositions folder to reuse it in other videos.'}
          </Empty>
        : (
          <ul className="p-4" data-testid="component-list">
            {shown.map((c) => (
              <li key={c.id} data-component={c.name} className="flex items-center gap-3 border-b border-line py-2">
                <Component size={15} className="shrink-0 text-fg-3" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{c.name}</p>
                  <p className="tnum truncate text-2xs text-fg-3">{[c.file, size(c.width, c.height), secs(c.duration), c.assets.length ? `${c.assets.length} assets` : null, `from ${c.source}`].filter(Boolean).join(' · ')}</p>
                  {c.description && <p className="truncate text-xs text-fg-2">{c.description}</p>}
                </div>
                <Tags tags={c.tags} />
                <Button size="sm" onClick={() => setInserting(c)}>Add to project</Button>
                <Button size="sm" variant="ghost" icon={Trash2} aria-label={`Remove ${c.name}`} onClick={() => { if (confirm(`Move the component “${c.name}” to the Recycle Bin?`)) void attempt(() => api('components.remove', { id: c.id }), 'Not removed').then(load) }} />
              </li>
            ))}
          </ul>
        )}
      <SaveComponentDialog open={saving} onClose={() => setSaving(false)} onSaved={load} />
      <IntoProject title={`Add “${inserting?.name ?? ''}”`} open={!!inserting} busy={busy} onClose={() => setInserting(null)} onPick={(id) => void insert(id)} />
    </>
  )
}

function Registry({ query }: { query: string }) {
  const [all, setAll] = useState<RegistryItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [type, setType] = useState<'all' | 'block' | 'component'>('all')
  const [adding, setAdding] = useState<RegistryItem | null>(null)
  const [busy, setBusy] = useState(false)
  const [limit, setLimit] = useState(60)
  useEffect(() => { void api('registry.list', { query: '' }).then(setAll, (e: Error) => setError(e.message)) }, [])
  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    return (all ?? []).filter((i) => (type === 'all' || i.type === type) && words.every((w) => `${i.name} ${i.title} ${i.description} ${i.tags.join(' ')}`.toLowerCase().includes(w)))
  }, [all, query, type])
  const add = async (projectId: string) => {
    const item = adding!
    setBusy(true)
    const result = await attempt(() => api('registry.add', { projectId, name: item.name }), 'Not installed')
    setBusy(false)
    if (!result) return
    setAdding(null)
    toast.success(`Installed ${item.title}`, { description: result.files.join(', ') })
    draftFor(projectId, `I installed the HyperFrames registry ${item.type} "${item.name}" (${result.files.join(', ')}). ${item.description.slice(0, 240)}\nUse it in this video where it fits, following its usage notes and adapting text, colours and timing to the brief. Then run hyperframes check.`, 'motion')
  }
  return (
    <>
      <div className="flex items-center justify-between gap-3 px-4 pt-3">
        <p className="text-xs text-fg-3">The official HyperFrames catalogue. Installing needs an internet connection; nothing is uploaded.</p>
        <Segmented label="Registry type" value={type} onChange={setType} options={[{ value: 'all', label: 'All' }, { value: 'block', label: 'Blocks' }, { value: 'component', label: 'Components' }]} />
      </div>
      {error ? <Empty icon={Blocks} title="The registry could not be listed">{error}</Empty>
        : all === null ? <div className="space-y-1 p-4">{Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton h-12 rounded-sm" />)}</div>
        : !shown.length ? <Empty icon={Search} title="Nothing matches">Try “transition”, “caption”, “chart” or “logo”.</Empty>
        : (
          <ul className="p-4" data-testid="registry-list">
            {shown.slice(0, limit).map((i) => (
              <li key={i.name} data-registry={i.name} className="flex items-center gap-3 border-b border-line py-2">
                <Blocks size={15} className={cx('shrink-0', i.type === 'block' ? 'text-fg-3' : 'text-fg-4')} />
                <div className="min-w-0 flex-1">
                  <p className="truncate"><span className="font-medium">{i.title}</span> <span className="font-mono text-2xs text-fg-4">{i.name}</span></p>
                  <p className="truncate text-xs text-fg-3" title={i.description}>{[i.type === 'block' ? 'Block' : 'Component', size(i.width, i.height), secs(i.duration)].filter(Boolean).join(' · ')} — {i.description}</p>
                </div>
                <Button size="sm" onClick={() => setAdding(i)}>Add to project</Button>
              </li>
            ))}
            {shown.length > limit && <li className="flex justify-center pt-3"><Button onClick={() => setLimit(limit + 60)}>Show more ({shown.length - limit})</Button></li>}
          </ul>
        )}
      <IntoProject title={`Add “${adding?.title ?? ''}”`} open={!!adding} busy={busy} onClose={() => setAdding(null)} onPick={(id) => void add(id)} />
    </>
  )
}

export function Templates() {
  const [tab, setTab] = useState<Tab>((localStorage.getItem('library-tab') as Tab) || 'templates')
  const [query, setQuery] = useState('')
  return (
    <Page title="Library" actions={<>
      <Input aria-label="Search the library" placeholder="Search" className="w-56" value={query} onChange={(e) => setQuery(e.target.value)} />
      <Segmented label="Library section" value={tab} onChange={(t) => { setTab(t); localStorage.setItem('library-tab', t) }}
        options={[{ value: 'templates', label: 'Templates' }, { value: 'components', label: 'Components' }, { value: 'registry', label: 'HyperFrames registry' }]} />
    </>}>
      {tab === 'templates' ? <TemplateGrid query={query} /> : tab === 'components' ? <Components query={query} /> : <Registry query={query} />}
    </Page>
  )
}
