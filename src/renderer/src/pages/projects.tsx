import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Archive, Columns3, FileArchive, Copy, Ellipsis, FolderOpen, LayoutGrid, List, Pencil, Plus, Trash2, FolderInput, Clapperboard } from 'lucide-react'
import { statusLabel } from '@shared/mode'
import { PROJECT_STATUSES, type Project, type ProjectStatus } from '@shared/types'
import { ago, api, attempt, cx, deadlineText, money, useApp, useBusiness } from '../lib'
import { Button, ContextMenu, Dialog, Empty, Input, Menu, Page, Segmented, Select, Status, StatusDot, statusOptions, type MenuEntry } from '../ui'
import { useAssets } from './assets'
import { ARCHIVABLE, formatBytes } from '@shared/storage'

type View = 'list' | 'grid' | 'board'

/** A project as a poster: its first picture set in the video's own frame shape, lit from behind by itself. */
function Poster({ project: p, more }: { project: Project; more: React.ReactNode }) {
  const business = useBusiness()
  const { assets } = useAssets(p.id)
  const still = assets?.find((a) => a.thumbUrl && !a.missing)?.thumbUrl
  const due = deadlineText(p.deadline)
  const wide = p.width >= p.height
  return (
    <div className="lit-hover group relative isolate overflow-hidden rounded-[20px] glass">
      <div className="relative flex h-56 items-center justify-center overflow-hidden">
        <div aria-hidden className="absolute inset-0 -z-10">
          {still ? <img src={still} alt="" className="size-full scale-150 object-cover opacity-45 blur-2xl saturate-150" />
            : <div className="size-full" style={{ background: 'radial-gradient(55% 65% at 50% 55%, color-mix(in oklab, var(--accent) 16%, transparent), transparent 75%)' }} />}
        </div>
        <div className="relative overflow-hidden rounded-lg border border-accent/25 bg-[linear-gradient(160deg,color-mix(in_oklab,var(--accent)_14%,var(--stage)),var(--stage)_65%)] shadow-[0_24px_50px_-16px_oklch(0_0_0/80%),0_0_60px_-24px_var(--accent)] transition-transform duration-500 ease-out-strong group-hover:scale-[1.04]"
          style={{ aspectRatio: `${p.width}/${p.height}`, ...(wide ? { width: '72%' } : { height: '82%' }) }}>
          {still ? <img src={still} alt="" className="absolute inset-0 size-full object-cover" />
            : <span className="tnum absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-2xs text-fg-4"><Clapperboard size={20} strokeWidth={1.3} className="text-accent/70" />{p.width}×{p.height}</span>}
          <span aria-hidden className="absolute inset-0 bg-[linear-gradient(115deg,oklch(1_0_0/10%),transparent_35%)]" />
        </div>
        <span className="glass absolute top-3 left-3 rounded-full px-2.5 py-0.5"><Status status={p.status} /></span>
        <span className="glass absolute top-2.5 right-2.5 rounded-[9px]">{more}</span>
      </div>
      <div className="flex items-end gap-3 border-t border-[var(--glass-edge)] px-5 pt-3.5 pb-4">
        <div className="min-w-0 flex-1">
          <div className="truncate font-display text-[23px] leading-tight">{p.name}</div>
          <div className="tnum truncate text-xs text-fg-3">{business && `${p.client || 'No client'} · `}{p.duration}s · {p.fps} fps</div>
        </div>
        <span className={cx('tnum shrink-0 text-xs', due.tone || 'text-fg-4')}>{due.text}</span>
      </div>
    </div>
  )
}

export function Projects() {
  const { projects } = useApp()
  const business = useBusiness()
  const [view, setView] = useState<View>((localStorage.getItem('project-view') as View) || 'grid')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'open' | 'all' | ProjectStatus>('open')
  const [renaming, setRenaming] = useState<Project | null>(null)
  const [removing, setRemoving] = useState<Project | null>(null)
  const [zipping, setZipping] = useState<Project | null>(null)
  const [zipBusy, setZipBusy] = useState(false)
  const [name, setName] = useState('')
  const reload = () => useApp.getState().loadProjects()

  const shown = useMemo(() => projects.filter((p) =>
    (filter === 'all' || (filter === 'open' ? p.status !== 'archived' : p.status === filter)) &&
    `${p.name} ${business ? p.client : ''} ${p.type}`.toLowerCase().includes(query.trim().toLowerCase())), [projects, query, filter, business])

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
    ...(ARCHIVABLE.includes(p.status) ? [{ label: 'Archive to a zip…', icon: FileArchive, onSelect: () => setZipping(p) } as MenuEntry] : []),
    'separator',
    { label: 'Delete', icon: Trash2, danger: true, onSelect: () => setRemoving(p) }
  ]
  const more = (p: Project) => <span onClick={(e) => e.stopPropagation()}><Menu items={menu(p)} trigger={<button type="button" aria-label={`Actions for ${p.name}`} className="inline-flex size-6 items-center justify-center rounded-sm text-fg-3 hover:bg-raised hover:text-fg"><Ellipsis size={15} /></button>} /></span>
  const open = (p: Project) => ({
    role: 'button', tabIndex: 0, onClick: () => useApp.getState().go('workspace', p.id),
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' && e.target === e.currentTarget) useApp.getState().go('workspace', p.id) }
  })
  const columns = business ? 'grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)_9rem_12rem_6.5rem_5rem_5rem_1.5rem]' : 'grid-cols-[minmax(0,1fr)_9rem_12rem_6.5rem_5rem_1.5rem]'
  const format = (p: Project) => `${p.width}×${p.height} · ${p.fps} fps · ${p.duration}s`

  const card = (p: Project, compact = false) => !compact ? (
    <ContextMenu key={p.id} items={menu(p)}>
      <div {...open(p)}><Poster project={p} more={more(p)} /></div>
    </ContextMenu>
  ) : (
    <ContextMenu key={p.id} items={menu(p)}>
      <div {...open(p)} draggable={compact} onDragStart={(e) => e.dataTransfer.setData('text/project', p.id)}
        className="group rounded-lg glass p-3 transition-colors duration-100 hover:border-line-strong">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium">{p.name}</div>
            {business && <div className="truncate text-xs text-fg-3">{p.client || 'No client'}</div>}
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
    <Page title="Projects" bare={view === 'grid'} actions={<>
      <Input aria-label="Search projects" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} className="w-48" />
      <Select label="Filter by status" className="w-36" value={filter} onChange={setFilter}
        options={[{ value: 'open', label: 'Not archived' }, { value: 'all', label: 'All projects' }, ...statusOptions(business)]} />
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
          <div className={cx('grid h-7 items-center gap-3 border-b border-line px-4 text-2xs text-fg-3', columns)}>
            <span>Name</span>{business && <span>Client</span>}<span>Status</span><span>Format</span><span>Deadline</span>{business && <span className="text-right">Price</span>}<span className="text-right">Edited</span>
          </div>
          {shown.map((p) => (
            <ContextMenu key={p.id} items={menu(p)}>
              <div {...open(p)} className={cx('grid h-9 items-center gap-3 border-b border-line px-4 [content-visibility:auto] hover:bg-hover', columns)}>
                <span className="truncate font-medium">{p.name}</span>
                {business && <span className="truncate text-xs text-fg-3">{p.client || '—'}</span>}
                <Status status={p.status} />
                <span className="tnum truncate text-xs text-fg-3">{format(p)}</span>
                <span className={cx('tnum text-xs', deadlineText(p.deadline).tone)}>{p.deadline ? deadlineText(p.deadline).text : '—'}</span>
                {business && <span className="tnum text-right text-xs text-fg-2">{p.price ? money(p.price) : '—'}</span>}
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
              <h2 className="flex h-8 items-center gap-2 border-b border-line px-3 text-xs font-semibold text-fg-2"><StatusDot status={status} />{statusLabel(status, business)}<span className="tnum font-normal text-fg-4">{shown.filter((p) => p.status === status).length}</span></h2>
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
      <Dialog open={!!zipping} onClose={() => { if (!zipBusy) setZipping(null) }} title={`Archive ${zipping?.name ?? 'project'} to a zip?`}
        description="Its files, checkpoint history, conversations and render list go into one zip in the archive folder. The zip is checked, then the project folder moves to the Recycle Bin and the project leaves this list. Restore it any time from Settings → Storage."
        footer={<>
          <Button variant="ghost" disabled={zipBusy} onClick={() => setZipping(null)}>Cancel</Button>
          <Button variant="primary" busy={zipBusy} onClick={async () => {
            const p = zipping!
            setZipBusy(true)
            const info = await attempt(() => api('storage.archive', { id: p.id }), 'Not archived')
            setZipBusy(false)
            if (!info) return
            setZipping(null)
            if (useApp.getState().projectId === p.id) useApp.setState({ projectId: null })
            await reload()
            toast.success(`${p.name} archived`, { description: `${formatBytes(info.size)} · ${info.path}` })
          }}>Archive</Button>
        </>}>
        <p className="text-xs text-fg-3">Installed packages and caches are left out; they are rebuilt when the project is restored.</p>
      </Dialog>
    </Page>
  )
}
