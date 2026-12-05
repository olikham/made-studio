import { useMemo, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from 'react'
import { Command } from 'cmdk'
import { Dialog } from '@base-ui/react/dialog'
import {
  Bot, Briefcase, ChevronRight, Clapperboard, Film, FolderKanban, FolderOpen, House, Images, LayoutTemplate, ListVideo, Moon, Network,
  PanelLeft, PanelRight, Clock, FileText, Plus, PoundSterling, Radar, Receipt, Search, Send, Settings, ShieldCheck, Sun, Upload, UserPlus, Users, X, type LucideIcon
} from 'lucide-react'
import { keyLabel } from '@shared/shortcuts'
import { STATUS_LABELS } from '@shared/types'
import { api, attempt, cx, useApp, useShortcuts, type Page, type Tab } from './lib'
import { Button, IconButton, Input, Kbd, StatusDot, Tip } from './ui'
import { importFootage } from './pages/actions'
import { openDialog } from './pages/money'
import { useRecords } from './pages/business-ui'
import { KIND_LABEL, KIND_SINGULAR, NODE_KINDS, openNode, refOf, useStudioGraph, type GNode } from './studio-graph'
export const Mark = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
    <rect width="18" height="18" rx="4" className="fill-accent" />
    <path d="M4 13V5.2l3.4 4.1L9 7.4l1.6 1.9L14 5.2V13" fill="none" className="stroke-on-accent" strokeWidth="1.7" strokeLinejoin="round" />
  </svg>
)

export function TitleBar() {
  const sc = useShortcuts()
  const { projects, projectId, page } = useApp()
  const project = projects.find((p) => p.id === projectId)
  return (
    // Right padding leaves room for the native window controls.
    <header className="drag flex h-10 shrink-0 items-center gap-3 pr-36 pl-3.5">
      <Mark />
      <span className="text-xs font-semibold tracking-[-0.005em]">Made Studio</span>
      {page === 'workspace' && project && <span className="truncate text-xs text-fg-3">{project.client ? `${project.client} / ` : ''}{project.name}</span>}
      <button
        type="button" onClick={() => useApp.setState({ palette: true })}
        className="no-drag absolute left-1/2 flex h-6.5 w-[min(360px,30vw)] -translate-x-1/2 items-center gap-2 rounded-sm border border-line bg-panel px-2 text-xs text-fg-3 hover:border-line-strong hover:text-fg-2">
        <Search size={13} /><span className="flex-1 text-left">Search or run a command</span><Kbd>{keyLabel(sc.palette)}</Kbd>
      </button>
    </header>
  )
}

export const NAV: { page: Page; label: string; icon: LucideIcon; phase?: number; gap?: boolean }[] = [
  { page: 'home', label: 'Home', icon: House },
  { page: 'graph', label: 'Graph', icon: Network },
  { page: 'projects', label: 'Projects', icon: FolderKanban },
  { page: 'workspace', label: 'Editor', icon: Clapperboard },
  { page: 'templates', label: 'Library', icon: LayoutTemplate },
  { page: 'assets', label: 'Assets', icon: Images },
  { page: 'renders', label: 'Render queue', icon: ListVideo },
  { page: 'editors', label: 'Editors', icon: Bot },
  { page: 'clients', label: 'Clients', icon: Users, gap: true },
  { page: 'opportunities', label: 'Opportunities', icon: Radar },
  { page: 'outreach', label: 'Outreach', icon: Send },
  { page: 'portfolio', label: 'Portfolio', icon: Briefcase },
  { page: 'finances', label: 'Finances', icon: PoundSterling }
]
const PAGE_INFO = Object.fromEntries([...NAV, { page: 'settings' as Page, label: 'Settings', icon: Settings }].map((n) => [n.page, n])) as Record<Page, (typeof NAV)[number]>

function useNarrow(query: string) {
  return useSyncExternalStore(
    (changed) => { const media = matchMedia(query); media.addEventListener('change', changed); return () => media.removeEventListener('change', changed) },
    () => matchMedia(query).matches)
}

/** The explorer hides by itself in the editor on smaller screens, so the timeline keeps its room. */
export function useExplorerShown() {
  const { page, navCollapsed } = useApp()
  const narrow = useNarrow('(max-width: 1439px)')
  return !navCollapsed && !(narrow && page === 'workspace')
}

export const toggleExplorer = () => {
  const collapsed = !useApp.getState().navCollapsed
  localStorage.setItem('nav-collapsed', collapsed ? '1' : '0')
  useApp.setState({ navCollapsed: collapsed })
}
export const toggleLinked = () => {
  const open = !useApp.getState().linkedOpen
  localStorage.setItem('linked-open', open ? '1' : '0')
  useApp.setState({ linkedOpen: open })
}

/** The ribbon: one icon per page, like Obsidian's. Ctrl-click opens the page in a new tab. */
export function Ribbon() {
  const sc = useShortcuts()
  const { page, renders, projectId } = useApp()
  const shown = useExplorerShown()
  const active = renders.filter((r) => r.status === 'queued' || r.status === 'rendering').length
  const keys: Partial<Record<Page, string>> = { home: sc.home, projects: sc.projects, workspace: sc.editor, graph: sc.graph, settings: sc.settings }
  const row = (item: (typeof NAV)[number]) => {
    const disabled = item.page === 'workspace' && !projectId
    const current = page === item.page
    return (
      <div key={item.page} className={cx('relative', item.gap && 'mt-1.5 border-t border-line pt-1.5')}>
        <Tip label={item.label} keys={keys[item.page] && keyLabel(keys[item.page]!)} side="right">
          <button
            type="button" disabled={disabled} aria-label={item.label} aria-current={current ? 'page' : undefined}
            onClick={(e) => useApp.getState().go(item.page, undefined, { newTab: e.ctrlKey || e.metaKey })}
            className={cx('relative flex size-8 items-center justify-center rounded-md transition-[background-color,color,transform] duration-100 active:scale-[0.94] disabled:opacity-30',
              current ? 'bg-hover text-accent' : 'text-fg-3 hover:bg-hover hover:text-fg')}>
            <item.icon size={17} strokeWidth={1.75} />
            {item.page === 'renders' && active > 0 && <span className="tnum absolute -top-0.5 -right-0.5 min-w-3.5 rounded-full bg-accent px-1 text-center text-[9px] leading-3.5 font-semibold text-on-accent">{active}</span>}
          </button>
        </Tip>
      </div>
    )
  }
  return (
    <nav aria-label="Main" className="flex w-12 shrink-0 flex-col items-center gap-0.5 overflow-auto py-1.5">
      <Tip label="New video" keys={keyLabel(sc.newProject)} side="right">
        <button type="button" onClick={() => useApp.setState({ newProject: true })} aria-label="New video"
          className="mb-1.5 flex size-8 items-center justify-center rounded-md border border-line-strong bg-raised transition-[background-color,transform] duration-100 hover:bg-hover active:scale-[0.94]">
          <Plus size={16} />
        </button>
      </Tip>
      {NAV.map(row)}
      <div className="flex-1" />
      {row({ page: 'settings', label: 'Settings', icon: Settings })}
      <IconButton label={shown ? 'Hide the explorer' : 'Show the explorer'} keys={keyLabel(sc.toggleNav)} icon={PanelLeft} side="right" active={shown} onClick={toggleExplorer} className="mt-1 size-8" />
    </nav>
  )
}

// ---------------------------------------------------------------- explorer

const stored = <T,>(name: string, fallback: T): T => { try { return (JSON.parse(localStorage.getItem(name) ?? 'null') as T) ?? fallback } catch { return fallback } }

/** In the explorer a project shows its status; elsewhere every item shows its graph colour. */
const Dot = ({ node, status }: { node: GNode; status?: boolean }) => status && node.kind === 'project' && node.status
  ? <StatusDot status={node.status} />
  : <span aria-hidden className={cx('size-1.5 shrink-0', node.kind === 'asset' || node.kind === 'invoice' ? 'rounded-[1px]' : 'rounded-full')} style={{ background: `var(--node-${node.kind})` }} />

/** Opens a node; Ctrl-click opens it in a new tab. */
const opener = (node: GNode) => (e: MouseEvent) => openNode(node, e.ctrlKey || e.metaKey)

function TreeRow({ depth, label, open, onToggle, node, meta, current, title }: {
  depth: number; label: ReactNode; open?: boolean; onToggle?: () => void; node?: GNode; meta?: ReactNode; current?: boolean; title?: string
}) {
  const indent = { paddingLeft: 4 + depth * 14 }
  const chevron = onToggle && (
    <button type="button" aria-label={open ? `Collapse ${title}` : `Expand ${title}`} aria-expanded={open} onClick={onToggle}
      className="flex size-5 shrink-0 items-center justify-center rounded-sm text-fg-4 hover:text-fg-2">
      <ChevronRight size={12} className={cx('transition-transform duration-150 ease-out-strong', open && 'rotate-90')} />
    </button>
  )
  return (
    <li className={cx('group flex h-6.5 items-center rounded-sm', current ? 'bg-accent-soft text-fg' : 'text-fg-2 hover:bg-hover hover:text-fg')} style={indent}>
      {chevron ?? <span className="w-5 shrink-0" />}
      {node ? (
        <button type="button" onClick={opener(node)} aria-current={current ? 'true' : undefined} title={node.detail}
          className="flex h-full min-w-0 flex-1 items-center gap-2 pr-2 text-left">
          <Dot node={node} status /><span className="flex-1 truncate">{label}</span>{meta}
        </button>
      ) : (
        <button type="button" onClick={onToggle} className="flex h-full min-w-0 flex-1 items-center gap-2 pr-2 text-left text-xs font-medium text-fg-3 group-hover:text-fg-2">
          <span className="flex-1 truncate">{label}</span>{meta}
        </button>
      )}
    </li>
  )
}

const Count = ({ n }: { n: number }) => <span className="tnum text-2xs text-fg-4">{n}</span>

export function Explorer() {
  const graph = useStudioGraph()
  const { selected, page, projectId } = useApp()
  const [filter, setFilter] = useState('')
  const [open, setOpenState] = useState<Record<string, boolean>>(() => stored('explorer-open', { clients: true, unfiled: true }))
  const toggle = (id: string) => setOpenState((o) => { const next = { ...o, [id]: !o[id] }; localStorage.setItem('explorer-open', JSON.stringify(next)); return next })
  const isCurrent = (n: GNode) => selected?.id === n.id || (!selected && page === 'workspace' && n.kind === 'project' && n.ref === projectId)

  const tree = useMemo(() => {
    const of = (kind: GNode['kind']) => graph.nodes.filter((n) => n.kind === kind).sort((a, b) => a.label.localeCompare(b.label))
    const clients = of('client').map((c) => {
      const near = [...(graph.neighbours.get(c.id) ?? [])].map((id) => graph.byId.get(id)!)
      return { node: c, brands: near.filter((n) => n.kind === 'brand'), projects: near.filter((n) => n.kind === 'project').sort((a, b) => a.label.localeCompare(b.label)) }
    })
    const filed = new Set(clients.flatMap((c) => c.projects.map((p) => p.id)))
    return { clients, unfiled: of('project').filter((p) => !filed.has(p.id)), editors: of('editor'), invoices: of('invoice'), tags: of('tag') }
  }, [graph])

  const q = filter.trim().toLowerCase()
  const matches = q ? graph.nodes.filter((n) => n.label.toLowerCase().includes(q)).slice(0, 80) : []
  const projectRow = (n: GNode, depth: number) => <TreeRow key={n.id} depth={depth} node={n} label={n.label} current={isCurrent(n)} />
  const section = (id: string, label: string, count: number, children: ReactNode) => count > 0 && (
    <>
      <TreeRow depth={0} label={label} title={label} open={!!open[id]} onToggle={() => toggle(id)} meta={<Count n={count} />} />
      {open[id] && children}
    </>
  )

  return (
    <aside aria-label="Explorer" className="flex w-60 shrink-0 flex-col border-t border-line bg-chrome">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-line pr-1.5 pl-2">
        <label className="relative flex min-w-0 flex-1 items-center">
          <span className="sr-only">Find in the explorer</span>
          <Search size={12} className="pointer-events-none absolute left-2 text-fg-4" />
          <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Find" className="h-6 border-transparent bg-transparent pl-6 text-xs hover:border-line focus:bg-panel"
            onKeyDown={(e) => { if (e.key === 'Escape') setFilter('') }} />
        </label>
        <IconButton label="New video" icon={Plus} onClick={() => useApp.setState({ newProject: true })} />
        <IconButton label="New client" icon={UserPlus} onClick={() => openDialog('client')} />
      </div>
      <ul className="min-h-0 flex-1 overflow-auto px-1.5 py-1.5 text-sm" aria-label={q ? 'Matches' : 'Studio'}>
        {q ? (matches.length ? matches.map((n) => (
          <TreeRow key={n.id} depth={0} node={n} label={n.label} current={isCurrent(n)} meta={<span className="text-2xs text-fg-4">{KIND_SINGULAR[n.kind]}</span>} />
        )) : <li className="px-3 py-6 text-center text-xs text-fg-3">Nothing called “{filter}”.</li>) : (
          <>
            {section('clients', 'Clients', tree.clients.length, tree.clients.map(({ node, brands, projects }) => (
              <li key={node.id}>
                <ul>
                  <TreeRow depth={1} node={node} label={node.label} title={node.label} current={isCurrent(node)}
                    open={!!open[node.id]} onToggle={brands.length + projects.length ? () => toggle(node.id) : undefined} meta={<Count n={projects.length} />} />
                  {open[node.id] && <>{brands.map((b) => <TreeRow key={b.id} depth={2} node={b} label={b.label} current={isCurrent(b)} />)}{projects.map((p) => projectRow(p, 2))}</>}
                </ul>
              </li>
            )))}
            {section('unfiled', 'Projects without a client', tree.unfiled.length, tree.unfiled.map((p) => projectRow(p, 1)))}
            {section('editors', 'Editors', tree.editors.length, tree.editors.map((n) => <TreeRow key={n.id} depth={1} node={n} label={n.label} current={isCurrent(n)} />))}
            {section('invoices', 'Invoices', tree.invoices.length, tree.invoices.map((n) => <TreeRow key={n.id} depth={1} node={n} label={n.label} current={isCurrent(n)} />))}
            {section('tags', 'Tags', tree.tags.length, tree.tags.map((n) => <TreeRow key={n.id} depth={1} node={n} label={n.label} current={isCurrent(n)} meta={<Count n={graph.neighbours.get(n.id)?.size ?? 0} />} />))}
            {graph.ready && !graph.nodes.length && <li className="px-3 py-6 text-center text-xs text-fg-3">Clients and projects appear here as you add them.</li>}
          </>
        )}
      </ul>
    </aside>
  )
}

// ---------------------------------------------------------------- tabs

function tabTitle(tab: Tab, projects: { id: string; name: string }[]) {
  if (tab.page === 'workspace') return projects.find((p) => p.id === tab.projectId)?.name ?? 'Editor'
  return PAGE_INFO[tab.page]?.label ?? tab.page
}

export function TabBar() {
  const sc = useShortcuts()
  const { tabs, activeTab, projects, page, linkedOpen } = useApp()
  const app = useApp.getState
  return (
    <div className="flex h-9 shrink-0 items-end border-b border-line bg-chrome pr-1.5">
      <div role="tablist" aria-label="Open tabs" className="flex min-w-0 flex-1 items-end gap-px overflow-x-auto pl-1.5 [scrollbar-width:none]">
        {tabs.map((tab) => {
          const current = tab.id === activeTab
          const Icon = tab.page === 'workspace' ? Clapperboard : PAGE_INFO[tab.page]?.icon ?? House
          const title = tabTitle(tab, projects)
          return (
            <div key={tab.id} onAuxClick={(e) => { if (e.button === 1) app().closeTab(tab.id) }}
              className={cx('group relative -mb-px flex h-7.5 max-w-52 min-w-24 shrink-0 items-center rounded-t-md border border-b-0 pl-2.5',
                current ? 'border-line bg-panel text-fg' : 'border-transparent text-fg-3 hover:bg-hover/60 hover:text-fg-2')}>
              <button type="button" role="tab" aria-selected={current} onClick={() => app().activate(tab.id)} title={title}
                className="flex h-full min-w-0 flex-1 items-center gap-2 pr-1 text-xs">
                <Icon size={13} strokeWidth={1.75} className={cx('shrink-0', current && 'text-accent')} /><span className="truncate">{title}</span>
              </button>
              <button type="button" aria-label={`Close ${title}`} onClick={() => app().closeTab(tab.id)}
                className={cx('mr-1 flex size-5 shrink-0 items-center justify-center rounded-sm text-fg-4 hover:bg-hover hover:text-fg', !current && 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100')}>
                <X size={12} />
              </button>
            </div>
          )
        })}
        <IconButton label="New tab" keys={keyLabel(sc.newTab)} icon={Plus} onClick={() => app().go('home', undefined, { newTab: true })} className="mb-0.5 ml-0.5" />
      </div>
      {page !== 'workspace' && (
        <IconButton label={linkedOpen ? 'Hide linked items' : 'Show linked items'} keys={keyLabel(sc.toggleLinked)} icon={PanelRight} active={linkedOpen} onClick={toggleLinked} className="mb-1" />
      )}
    </div>
  )
}

// ---------------------------------------------------------------- linked panel

export function LinkedPanel() {
  const graph = useStudioGraph()
  const selected = useApp((s) => s.selected)
  const node = selected ? graph.byId.get(selected.id) : undefined
  const near = node ? [...(graph.neighbours.get(node.id) ?? [])].map((id) => graph.byId.get(id)!) : []
  return (
    <aside aria-label="Linked items" className="flex w-72 shrink-0 flex-col border-t border-l border-line bg-chrome">
      <h2 className="flex h-9 shrink-0 items-center border-b border-line px-3 text-xs font-semibold text-fg-2">Linked</h2>
      {!node ? (
        <div className="flex flex-1 flex-col gap-3 p-4 text-xs text-fg-3">
          <p>Select a client, project, asset or editor in the explorer or the graph to see everything linked to it.</p>
          <dl className="grid grid-cols-[1fr_auto] gap-y-1.5">
            {NODE_KINDS.map((k) => {
              const n = graph.nodes.filter((x) => x.kind === k).length
              return n > 0 && <div key={k} className="contents"><dt className="flex items-center gap-2"><span aria-hidden className="size-1.5 rounded-full" style={{ background: `var(--node-${k})` }} />{KIND_LABEL[k]}</dt><dd className="tnum text-right text-fg-2">{n}</dd></div>
            })}
          </dl>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto p-3" aria-live="polite">
          <p className="flex items-center gap-1.5 text-2xs text-fg-3"><Dot node={node} />{KIND_SINGULAR[node.kind]}{node.status && ` · ${STATUS_LABELS[node.status]}`}</p>
          <p className="mt-1 text-lg font-semibold tracking-[-0.01em] break-words">{node.label}</p>
          <p className="truncate text-xs text-fg-3">{node.detail}</p>
          <div className="mt-3 flex gap-2">
            <Button size="sm" variant="primary" onClick={() => openNode(node)}>Open</Button>
            <Button size="sm" onClick={() => { useApp.getState().select(refOf(node)); useApp.getState().go('graph') }}>Show in graph</Button>
          </div>
          {!near.length && <p className="mt-5 text-xs text-fg-3">Nothing links here yet.</p>}
          {NODE_KINDS.map((k) => {
            const list = near.filter((n) => n.kind === k).sort((a, b) => a.label.localeCompare(b.label))
            if (!list.length) return null
            return (
              <section key={k} className="mt-4">
                <h3 className="label mb-1 px-1">{KIND_LABEL[k]} · {list.length}</h3>
                <ul>
                  {list.map((n) => (
                    <li key={n.id}>
                      <button type="button" onClick={opener(n)} title={n.detail}
                        className="flex h-7 w-full items-center gap-2 rounded-sm px-1.5 text-left text-fg-2 hover:bg-hover hover:text-fg">
                        <Dot node={n} /><span className="flex-1 truncate">{n.label}</span>
                        <span className="tnum text-2xs text-fg-4">{(graph.neighbours.get(n.id)?.size ?? 1) - 1 || ''}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
      )}
    </aside>
  )
}

// ---------------------------------------------------------------- status bar

export function StatusBar() {
  const graph = useStudioGraph()
  const { renders, editors } = useApp()
  const running = renders.filter((r) => r.status === 'rendering')
  const queued = renders.filter((r) => r.status === 'queued').length
  const count = (k: GNode['kind']) => graph.nodes.filter((n) => n.kind === k).length
  const signedIn = (editors ?? []).filter((e) => e.signedIn).length
  const working = (editors ?? []).filter((e) => e.working.length).length
  return (
    <footer className="flex h-6 shrink-0 items-center gap-4 border-t border-line px-3 text-2xs text-fg-3">
      <span className="tnum">{count('client')} clients · {count('project')} projects · {count('asset')} assets</span>
      {(running.length > 0 || queued > 0) && (
        <button type="button" onClick={() => useApp.getState().go('renders')} className="tnum flex items-center gap-1.5 hover:text-fg">
          <span aria-hidden className="size-1.5 rounded-full bg-ok" />
          {running.length ? `Rendering ${running[0].projectName} · ${Math.round(running[0].progress)}%` : 'Render queued'}{queued > 0 && ` · ${queued} waiting`}
        </button>
      )}
      <span className="flex-1" />
      {editors && <button type="button" onClick={() => useApp.getState().go('editors')} className="tnum hover:text-fg">{working ? `${working} editor${working === 1 ? '' : 's'} working · ` : ''}{signedIn} of {editors.length} editors signed in</button>}
    </footer>
  )
}

export function CommandMenu() {
  const { palette, projects, projectId, settings } = useApp()
  const close = () => useApp.setState({ palette: false })
  const run = (work: () => unknown) => () => { close(); void work() }
  const app = useApp.getState
  const current = projects.find((p) => p.id === projectId)
  const clients = useRecords('clients').items ?? []
  const entry = (label: string, icon: LucideIcon, work: () => unknown, hint?: string, value = label) => {
    const Icon = icon
    return (
      <Command.Item key={value} value={value} onSelect={run(work)}>
        <Icon size={14} strokeWidth={1.75} className="text-fg-3" /><span className="flex-1 truncate">{label}</span>
        {hint && <span className="text-2xs text-fg-3">{hint}</span>}
      </Command.Item>
    )
  }
  return (
    <Dialog.Root open={palette} onOpenChange={(open) => useApp.setState({ palette: open })}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-[oklch(0_0_0/45%)]" />
        <Dialog.Popup className="fixed top-[14vh] left-1/2 z-50 w-[min(600px,calc(100vw-48px))] -translate-x-1/2 overflow-hidden rounded-lg bg-panel shadow-(--shadow) outline-none">
          <Dialog.Title className="sr-only">Command menu</Dialog.Title>
          <Command label="Command menu" loop>
            <Command.Input autoFocus placeholder="Search projects and commands" className="h-11 w-full border-b border-line bg-transparent px-4 text-base outline-none placeholder:text-fg-4" />
            <Command.List className="max-h-[52vh] overflow-auto p-1.5">
              <Command.Empty className="px-3 py-8 text-center text-xs text-fg-3">No matching command or project.</Command.Empty>
              <Command.Group heading="Actions">
                {entry('Create a video', Plus, () => useApp.setState({ newProject: true }), 'Ctrl N')}
                {current && entry(`Continue ${current.name}`, Clapperboard, () => app().go('workspace', current.id), 'Ctrl 3')}
                {current && entry(`Render ${current.name}`, Film, () => { app().go('workspace', current.id); setTimeout(() => window.dispatchEvent(new Event('studio:render')), 50) }, undefined, 'render start export')}
                {current && entry(`Import footage into ${current.name}`, Upload, () => importFootage(current.id))}
                {entry('Import an existing HyperFrames project', FolderOpen, async () => {
                  const dir = await api('dialog.folder', { title: 'Choose a HyperFrames project folder' })
                  if (!dir) return
                  const project = await attempt(() => api('projects.import', { dir }), 'Import failed')
                  if (project) { await app().loadProjects(); app().go('workspace', project.id) }
                })}
                {entry('Add or manage editors', Users, () => app().go('editors'), undefined, 'editors accounts sign in claude chatgpt codex usage limits')}
                {entry('Create a client', UserPlus, () => openDialog('client'), undefined, 'new client customer')}
                {entry('Add a job listing', Radar, () => openDialog('opportunity'), undefined, 'add opportunity discord job listing')}
                {entry('Add a prospect', Send, () => openDialog('prospect'), undefined, 'new prospect outreach lead')}
                {entry('Record a payment', PoundSterling, () => openDialog('payment'), undefined, 'record payment received money')}
                {entry('Record an invoice', FileText, () => openDialog('invoice'), undefined, 'invoice bill')}
                {entry('Record an expense', Receipt, () => openDialog('expense'), undefined, 'expense cost subscription')}
                {entry('Log time', Clock, () => openDialog('time', current ? { projectId: current.id } : undefined), undefined, 'log time hours tracking')}
                {entry('Start a video from a template', LayoutTemplate, () => { localStorage.setItem('library-tab', 'templates'); app().go('templates') })}
                {entry('Run system health check', ShieldCheck, () => app().go('settings'))}
                {entry(settings?.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme', settings?.theme === 'dark' ? Sun : Moon,
                  () => app().saveSettings({ theme: settings?.theme === 'dark' ? 'light' : 'dark' }))}
              </Command.Group>
              {projects.length > 0 && (
                <Command.Group heading="Projects">
                  {projects.map((p) => entry(p.name, Clapperboard, () => app().go('workspace', p.id), p.client, `${p.name} ${p.client} ${p.id}`))}
                </Command.Group>
              )}
              {clients.length > 0 && (
                <Command.Group heading="Clients">
                  {clients.map((c) => entry(c.name, Users, () => { useApp.setState({ focus: c.id }); app().go('clients') }, c.company, `client ${c.name} ${c.company} ${c.id}`))}
                </Command.Group>
              )}
              <Command.Group heading="Go to">
                {[...NAV.filter((n) => !n.phase && n.page !== 'workspace'), { page: 'settings' as Page, label: 'Settings', icon: Settings }]
                  .map((n) => entry(n.label, n.icon, () => app().go(n.page), undefined, `go ${n.label}`))}
              </Command.Group>
            </Command.List>
          </Command>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
