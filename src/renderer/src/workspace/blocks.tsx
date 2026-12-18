/** Ready-made pieces to add to the open video: the ones you saved, then the HyperFrames catalogue. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Blocks as BlocksIcon, Component, Plus, Save, Trash2, type LucideIcon } from 'lucide-react'
import type { LibraryComponent, Project, RegistryItem } from '@shared/types'
import { api, attempt, draftFor } from '../lib'
import { Button, ContextMenu, Empty, IconButton, Input, Spinner, type MenuEntry } from '../ui'
import { SaveComponentDialog } from '../pages/library-dialogs'

const PAGE = 60
const secs = (d: number | null) => (d ? `${Math.round(d * 10) / 10}s` : null)

function Row({ icon: Icon, name, meta, title, busy, onAdd, menu }: { icon: LucideIcon; name: string; meta: string; title: string; busy: boolean; onAdd: () => void; menu: MenuEntry[] }) {
  return (
    <ContextMenu items={menu}>
      <div title={title} className="group flex h-9 items-center gap-2.5 rounded-[8px] px-2 hover:bg-hover">
        <Icon size={14} strokeWidth={1.6} className="shrink-0 text-fg-3" />
        <span data-own className="min-w-0 flex-1 truncate text-xs">{name}</span>
        <span className="tnum text-2xs text-fg-4">{meta}</span>
        <IconButton label={`Add ${name}`} icon={Plus} disabled={busy} onClick={onAdd} className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" />
      </div>
    </ContextMenu>
  )
}

export function Blocks({ project }: { project: Project }) {
  const [query, setQuery] = useState(''), [limit, setLimit] = useState(PAGE), [busy, setBusy] = useState(false), [saving, setSaving] = useState(false)
  const [own, setOwn] = useState<LibraryComponent[] | null>(null), [catalogue, setCatalogue] = useState<RegistryItem[] | null>(null), [failed, setFailed] = useState('')
  const load = useCallback(async () => setOwn((await attempt(() => api('components.list'), 'Could not list your blocks')) ?? []), [])
  useEffect(() => { void load(); void api('registry.list', { query: '' }).then(setCatalogue, (e: Error) => setFailed(e.message)) }, [load])
  useEffect(() => setLimit(PAGE), [query])
  const [mine, rest] = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean), has = (text: string) => words.every((w) => text.toLowerCase().includes(w))
    return [(own ?? []).filter((c) => has(`${c.name} ${c.description} ${c.tags.join(' ')} ${c.source}`)), (catalogue ?? []).filter((i) => has(`${i.name} ${i.title} ${i.description} ${i.tags.join(' ')}`))]
  }, [own, catalogue, query])

  const insert = async (c: LibraryComponent) => {
    setBusy(true)
    const result = await attempt(() => api('components.insert', { id: c.id, projectId: project.id }), 'Not added')
    setBusy(false)
    if (!result) return
    toast.success(`Added ${c.name}`)
    draftFor(project.id, `I added the saved component "${c.name}" as ${result.file}${c.description ? ` (${c.description})` : ''}. Include it in index.html where it fits best${c.duration ? ` (it runs ${c.duration}s)` : ''}, adapting its size and timing to this video. Keep its look. Then run hyperframes check.`, 'motion')
  }
  const install = async (item: RegistryItem) => {
    setBusy(true)
    const result = await attempt(() => api('registry.add', { projectId: project.id, name: item.name }), 'Not added')
    setBusy(false)
    if (!result) return
    toast.success(`Added ${item.title}`)
    draftFor(project.id, `I installed the HyperFrames registry ${item.type} "${item.name}" (${result.files.join(', ')}). ${item.description.slice(0, 240)}\nUse it in this video where it fits, following its usage notes and adapting text, colours and timing to the brief. Then run hyperframes check.`, 'motion')
  }
  const remove = (c: LibraryComponent) => { if (confirm(`Move “${c.name}” to the Recycle Bin?`)) void attempt(() => api('components.remove', { id: c.id }), 'Not removed').then(load) }

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="blocks">
      <div className="flex shrink-0 items-center gap-1.5 px-3 pb-2">
        <Input type="search" aria-label="Search blocks" placeholder="Search" className="min-w-0 flex-1" value={query} onChange={(e) => setQuery(e.target.value)} />
        <IconButton label="Save a scene as a block" icon={Save} onClick={() => setSaving(true)} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-1.5 pb-2">
        {mine.length > 0 && <ul aria-label="Yours" data-testid="component-list" className="mb-2 border-b border-line pb-2">
          {mine.map((c) => <li key={c.id} data-component={c.name}><Row icon={Component} name={c.name} meta={secs(c.duration) ?? ''} title={[c.description, `from ${c.source}`].filter(Boolean).join(' · ')} busy={busy} onAdd={() => void insert(c)}
            menu={[{ label: 'Add', icon: Plus, onSelect: () => void insert(c) }, { label: 'Move to Recycle Bin', icon: Trash2, danger: true, onSelect: () => remove(c) }]} /></li>)}
        </ul>}
        {failed ? <Empty icon={BlocksIcon} title="The catalogue could not be read">{failed}</Empty> : catalogue === null ? <div className="h-32"><Spinner label="Loading" /></div>
          : !rest.length ? !mine.length && <p className="py-8 text-center text-xs text-fg-3">Nothing here</p> : (
            <ul aria-label="Catalogue" data-testid="registry-list">
              {rest.slice(0, limit).map((i) => <li key={i.name} data-registry={i.name}><Row icon={BlocksIcon} name={i.title} meta={secs(i.duration) ?? ''} title={i.description} busy={busy} onAdd={() => void install(i)} menu={[{ label: 'Add', icon: Plus, onSelect: () => void install(i) }]} /></li>)}
              {rest.length > limit && <li className="flex justify-center pt-2"><Button size="sm" variant="ghost" onClick={() => setLimit(limit + PAGE)}>Show more</Button></li>}
            </ul>
          )}
      </div>
      <SaveComponentDialog open={saving} project={project} onClose={() => setSaving(false)} onSaved={() => void load()} />
    </div>
  )
}
