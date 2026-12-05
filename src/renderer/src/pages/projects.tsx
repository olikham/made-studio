import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Archive, Columns3, Copy, Ellipsis, FolderOpen, LayoutGrid, List, Pencil, Plus, Trash2, FolderInput, Clapperboard } from 'lucide-react'
import { PROJECT_STATUSES, STATUS_LABELS, type Project, type ProjectStatus } from '@shared/types'
import { ago, api, attempt, cx, deadlineText, money, useApp } from '../lib'
import { Button, ContextMenu, Dialog, Empty, Input, Menu, Page, Segmented, Select, Status, StatusDot, STATUS_OPTIONS, type MenuEntry } from '../ui'
import { useAssets } from './assets'

type View = 'list' | 'grid' | 'board'

/** A project as a poster: its first picture set in the video's own frame shape, lit from behind by itself. */
function Poster({ project: p, more }: { project: Project; more: React.ReactNode }) {
  const { assets } = useAssets(p.id)
  const still = assets?.find((a) => a.thumbUrl && !a.missing)?.thumbUrl
  const due = deadlineText(p.deadline)
  const wide = p.width >= p.height
  return (
    <div className="lit-hover group relative isolate overflow-hidden rounded-xl border border-line bg-raised/45">
      <div className="relative flex h-56 items-center justify-center overflow-hidden">
        <div aria-hidden className="absolute inset-0 -z-10">
          {still ? <img src={still} alt="" className="size-full scale-150 object-cover opacity-45 blur-2xl saturate-150" />
            : <div className="size-full" style={{ background: 'radial-gradient(60% 70% at 50% 45%, color-mix(in oklab, var(--accent) 12%, var(--stage)), var(--stage))' }} />}
          <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-panel/80" />
        </div>
        <div className="relative overflow-hidden rounded-md border border-line-strong bg-stage shadow-[0_18px_40px_-12px_oklch(0_0_0/70%)] transition-transform duration-500 ease-out-strong group-hover:scale-[1.04]"
          style={{ aspectRatio: `${p.width}/${p.height}`, ...(wide ? { width: '72%' } : { height: '82%' }) }}>
          {still ? <img src={still} alt="" className="absolute inset-0 size-full object-cover" />
            : <span className="tnum absolute inset-0 flex items-center justify-center text-2xs text-fg-4">{p.width}×{p.height}</span>}
        </div>
        <span className="absolute top-2.5 left-2.5 rounded-full border border-line bg-glass px-2 py-0.5 backdrop-blur-md"><Status status={p.status} /></span>
        <span className="absolute top-2 right-2 rounded-md bg-glass backdrop-blur-md">{more}</span>
      </div>
      <div className="flex items-end gap-3 px-4 pt-3 pb-3.5">
        <div className="min-w-0 flex-1">
          <div className="truncate font-display text-[23px] leading-tight">{p.name}</div>
          <div className="tnum truncate text-xs text-fg-3">{p.client || 'No client'} · {p.duration}s · {p.fps} fps</div>
        </div>
        <span className={cx('tnum shrink-0 text-xs', due.tone || 'text-fg-4')}>{due.text}</span>
      </div>
    </div>
  )
}

export function Projects() {
  const { projects } = useApp()
  const [view, setView] = useState<View>((localStorage.getItem('project-view') as View) || 'grid')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'open' | 'all' | ProjectStatus>('open')
  const [renaming, setRenaming] = useState<Project | null>(null)
  const [removing, setRemoving] = useState<Project | null>(null)
  const [name, setName] = useState('')
  const reload = () => useApp.getState().loadProjects()

  const shown = useMemo(() => projects.filter((p) =>
    (filter === 'all' || (filter === 'open' ? p.status !== 'archived' : p.status === filter)) &&
    `${p.name} ${p.client} ${p.type}`.toLowerCase().includes(query.trim().toLowerCase())), [projects, query, filter])

  const setStatus = async (p: Project, status: ProjectStatus) => {
    await attempt(() => api('projects.update', { id: p.id, patch: { status } }), 'Status not changed')
    await reload()
  }
  const menu = (p: Project): MenuEntry[] => [
    { label: 'Open in editor', icon: Clapperboard, onSelect: () => useApp.getState().go('workspace', p.id) },
    { label: 'Rename', icon: Pencil, onSelect: () => { setName(p.name); setRenaming(p) } },
    { label: 'Duplicate', icon: Copy, onSelect: async () => { if (await attempt(() => api('projects.duplicate', { id: p.id }), 'Could not duplicate')) { toast.success('Project duplicated'); await reload() } } },
    { label: 'Show folder', icon: FolderOpen, onSelect: () => void attempt(() => api('shell.openPath', { path: p.dir })) },
    p.status === 'archived'
      ? { label: 'Unarchive', icon: Archive, onSelect: () => void setStatus(p, 'editing') }
      : { label: 'Archive', icon: Archive, onSelect: () => void setStatus(p, 'archived') },
    'separator',
    { label: 'Delete', icon: Trash2, danger: true, onSelect: () => setRemoving(p) }
  ]
  const more = (p: Project) => <span onClick={(e) => e.stopPropagation()}><Menu items={menu(p)} trigger={<button type="button" aria-label={`Actions for ${p.name}`} className="inline-flex size-6 items-center justify-center rounded-sm text-fg-3 hover:bg-raised hover:text-fg"><Ellipsis size={15} /></button>} /></span>
  const open = (p: Project) => ({
    role: 'button', tabIndex: 0, onClick: () => useApp.getState().go('workspace', p.id),
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' && e.target === e.currentTarget) useApp.getState().go('workspace', p.id) }
  })
  const format = (p: Project) => `${p.width}×${p.height} · ${p.fps} fps · ${p.duration}s`

  const card = (p: Project, compact = false) => !compact ? (
    <ContextMenu key={p.id} items={menu(p)}>
      <div {...open(p)}><Poster project={p} more={more(p)} /></div>
    </ContextMenu>
  ) : (
    <ContextMenu key={p.id} items={menu(p)}>
      <div {...open(p)} draggable={compact} onDragStart={(e) => e.dataTransfer.setData('text/project', p.id)}
        className="group rounded-lg border border-line bg-raised/45 p-3 transition-colors duration-100 hover:border-line-strong">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium">{p.name}</div>
            <div className="truncate text-xs text-fg-3">{p.client || 'No client'}</div>
          </div>
          {more(p)}
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
          {compact ? <span className="text-2xs text-fg-3">{p.duration}s</span> : <Status status={p.status} />}
          <span className={cx('tnum text-2xs', deadlineText(p.deadline).tone)}>{deadlineText(p.deadline).text}</span>
        </div>
      </div>
    </ContextMenu>
  )

  return (
    <Page title="Projects" actions={<>
      <Input aria-label="Search projects" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} className="w-48" />
      <Select label="Filter by status" className="w-36" value={filter} onChange={setFilter}
        options={[{ value: 'open', label: 'Not archived' }, { value: 'all', label: 'All projects' }, ...STATUS_OPTIONS]} />
      <Segmented label="View" value={view} onChange={(v) => { setView(v); localStorage.setItem('project-view', v) }}
        options={[{ value: 'list', label: 'List', icon: List }, { value: 'grid', label: 'Grid', icon: LayoutGrid }, { value: 'board', label: 'Board', icon: Columns3 }]} />
      <Button icon={FolderInput} onClick={async () => {
        const dir = await api('dialog.folder', { title: 'Choose a HyperFrames project folder' })
        if (!dir) return
        const project = await attempt(() => api('projects.import', { dir }), 'Import failed')
        if (project) { await reload(); useApp.getState().go('workspace', project.id) }
      }}>Import</Button>
      <Button variant="primary" icon={Plus} onClick={() => useApp.setState({ newProject: true })}>New video</Button>
    </>}>
      {!shown.length ? (
        <Empty big icon={Clapperboard} title={projects.length ? 'No projects match' : 'No projects yet'}
          action={!projects.length && <Button variant="primary" icon={Plus} onClick={() => useApp.setState({ newProject: true })}>Create a video</Button>}>
          {projects.length ? 'Clear the search or change the status filter.' : 'Create a video, or import a folder that already holds a HyperFrames composition.'}
        </Empty>
      ) : view === 'list' ? (
        <div role="list">
          <div className="grid h-7 grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)_9rem_12rem_6.5rem_5rem_5rem_1.5rem] items-center gap-3 border-b border-line px-4 text-2xs text-fg-3">
            <span>Name</span><span>Client</span><span>Status</span><span>Format</span><span>Deadline</span><span className="text-right">Price</span><span className="text-right">Edited</span>
          </div>
          {shown.map((p) => (
            <ContextMenu key={p.id} items={menu(p)}>
              <div {...open(p)} className="grid h-9 grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)_9rem_12rem_6.5rem_5rem_5rem_1.5rem] items-center gap-3 border-b border-line px-4 [content-visibility:auto] hover:bg-hover">
                <span className="truncate font-medium">{p.name}</span>
                <span className="truncate text-xs text-fg-3">{p.client || '—'}</span>
                <Status status={p.status} />
                <span className="tnum truncate text-xs text-fg-3">{format(p)}</span>
                <span className={cx('tnum text-xs', deadlineText(p.deadline).tone)}>{p.deadline ? deadlineText(p.deadline).text : '—'}</span>
                <span className="tnum text-right text-xs text-fg-2">{p.price ? money(p.price) : '—'}</span>
                <span className="text-right text-2xs text-fg-4">{ago(p.updatedAt)}</span>
                {more(p)}
              </div>
            </ContextMenu>
          ))}
        </div>
      ) : view === 'grid' ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-5 p-8">{shown.map((p) => card(p))}</div>
      ) : (
        <div className="flex h-full min-w-max gap-px bg-line">
          {PROJECT_STATUSES.filter((s) => s !== 'archived' || filter === 'all' || filter === 'archived').map((status) => (
            <div key={status} className="flex w-56 flex-col bg-panel" onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { const p = projects.find((x) => x.id === e.dataTransfer.getData('text/project')); if (p && p.status !== status) void setStatus(p, status) }}>
              <h2 className="flex h-8 items-center gap-2 border-b border-line px-3 text-xs font-semibold text-fg-2"><StatusDot status={status} />{STATUS_LABELS[status]}<span className="tnum font-normal text-fg-4">{shown.filter((p) => p.status === status).length}</span></h2>
              <div className="min-h-0 flex-1 space-y-2 overflow-auto p-2">{shown.filter((p) => p.status === status).map((p) => card(p, true))}</div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={!!renaming} onClose={() => setRenaming(null)} title="Rename project" description="The folder name stays the same."
        footer={<><Button variant="ghost" onClick={() => setRenaming(null)}>Cancel</Button><Button variant="primary" disabled={!name.trim()} onClick={async () => {
          await attempt(() => api('projects.update', { id: renaming!.id, patch: { name } }), 'Not renamed'); setRenaming(null); await reload()
        }}>Rename</Button></>}>
        <Input autoFocus aria-label="Project name" value={name} onChange={(e) => setName(e.target.value)} />
      </Dialog>
      <Dialog open={!!removing} onClose={() => setRemoving(null)} title={`Delete ${removing?.name ?? 'project'}?`}
        description="Removing it from Made Studio deletes its conversation, markers and render history."
        footer={<>
          <Button variant="ghost" onClick={() => setRemoving(null)}>Cancel</Button>
          {[false, true].map((deleteFiles) => (
            <Button key={String(deleteFiles)} variant="danger" onClick={async () => {
              await attempt(() => api('projects.remove', { id: removing!.id, deleteFiles }), 'Not deleted'); setRemoving(null); await reload()
              if (useApp.getState().projectId === removing!.id) useApp.setState({ projectId: null })
            }}>{deleteFiles ? 'Delete and move files to Recycle Bin' : 'Remove, keep files'}</Button>
          ))}
        </>}>
        <p className="selectable font-mono text-xs break-all text-fg-3">{removing?.dir}</p>
      </Dialog>
    </Page>
  )
}
