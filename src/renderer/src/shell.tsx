import { useEffect, useState } from 'react'
import type { SpokenHit } from '@shared/transcript-search'
import { Command } from 'cmdk'
import { Dialog } from '@base-ui/react/dialog'
import {
  AudioLines, Bot, Briefcase, ChevronRight, Clapperboard, Film, FolderKanban, FolderOpen, House, Images, LayoutTemplate, ListVideo, Moon, Network, Palette,
  PanelLeft, Clock, FileText, Plus, PoundSterling, Radar, Receipt, RotateCw, Scan, Scissors, Search, Send, Settings, ShieldCheck, Sun, Upload, UserPlus, Users, type LucideIcon
} from 'lucide-react'
import { keyLabel } from '@shared/shortcuts'
import { api, attempt, cx, restart, roughAssembly, useApp, useBusiness, useShortcuts, type Page } from './lib'
import { Button, IconButton, Kbd, Tip } from './ui'
import { startNewStyle } from './style-choice'
import { importFootage } from './pages/actions'
import { zoomToSelection } from './workspace/timeline'
import { FOOTAGE_FOCUS, footageFocus } from './workspace/footage'
import { openDialog } from './pages/money'
import { useRecords } from './pages/business-ui'

export const Mark = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
    <rect width="18" height="18" rx="4" className="fill-accent" />
    <path d="M4 13V5.2l3.4 4.1L9 7.4l1.6 1.9L14 5.2V13" fill="none" className="stroke-on-accent" strokeWidth="1.7" strokeLinejoin="round" />
  </svg>
)

export function TitleBar() {
  const sc = useShortcuts()
  const { projects, projectId, page, updateReady } = useApp()
  const project = projects.find((p) => p.id === projectId)
  return (
    // Right padding leaves room for the native window controls.
    <header className="drag flex h-11 shrink-0 items-center gap-2.5 pr-36 pl-4">
      <span className="drop-shadow-[0_0_10px_var(--accent)]"><Mark /></span>
      <span className="font-display text-[21px] leading-none tracking-[-0.01em]">Made <em className="text-fg-2">Studio</em></span>
      <button
        type="button" onClick={() => useApp.setState({ palette: true })}
        className="glass no-drag absolute left-1/2 flex h-8 w-[min(420px,32vw)] -translate-x-1/2 items-center gap-2 rounded-full px-3.5 text-xs text-fg-3 transition-colors duration-100 hover:text-fg-2">
        <Search size={13} /><span className="flex-1 text-left">Search or run a command</span><Kbd>{keyLabel(sc.palette)}</Kbd>
      </button>
      {updateReady && <Button size="sm" icon={RotateCw} className="no-drag ml-auto" onClick={restart}>Restart to update</Button>}
    </header>
  )
}

interface NavItem { page: Page; label: string; icon: LucideIcon }
interface NavGroup { title: string | null; items: NavItem[] }

const GRAPH: NavItem = { page: 'graph', label: 'Graph', icon: Network }

/** The making side of the app. Business pages sit in their own group below, closed until needed. */
const GROUPS: NavGroup[] = [
  { title: null, items: [
    { page: 'home', label: 'Home', icon: House },
    { page: 'projects', label: 'Projects', icon: FolderKanban },
    { page: 'workspace', label: 'Editor', icon: Clapperboard }
  ] },
  { title: 'Make', items: [
    { page: 'styles', label: 'Styles', icon: Palette },
    { page: 'assets', label: 'Assets', icon: Images },
    { page: 'templates', label: 'Library', icon: LayoutTemplate }
  ] },
  { title: 'Team', items: [
    { page: 'editors', label: 'Editors', icon: Bot },
    { page: 'renders', label: 'Render queue', icon: ListVideo }
  ] }
]
const BUSINESS: NavItem[] = [
  { page: 'clients', label: 'Clients', icon: Users },
  { page: 'opportunities', label: 'Opportunities', icon: Radar },
  { page: 'outreach', label: 'Outreach', icon: Send },
  { page: 'portfolio', label: 'Portfolio', icon: Briefcase },
  { page: 'finances', label: 'Finances', icon: PoundSterling },
  GRAPH
]
/** With business off its group is gone, and the graph, which every editor has, sits under Make. */
const groupsFor = (business: boolean): NavGroup[] => business ? GROUPS : GROUPS.map((g) => (g.title === 'Make' ? { ...g, items: [...g.items, GRAPH] } : g))
const navFor = (business: boolean): NavItem[] => [...groupsFor(business).flatMap((g) => g.items), ...(business ? BUSINESS : [])]

export const toggleSidebar = () => {
  const collapsed = !useApp.getState().navCollapsed
  localStorage.setItem('nav-collapsed', collapsed ? '1' : '0')
  useApp.setState({ navCollapsed: collapsed })
}

export function Sidebar() {
  const sc = useShortcuts()
  const { page, navCollapsed, renders, projectId } = useApp()
  // The editor needs every pixel: the nav shrinks to its icon rail there.
  const forced = page === 'workspace'
  const collapsed = navCollapsed || forced
  const business = useBusiness()
  const onBusiness = BUSINESS.some((b) => b.page === page)
  const [businessOpen, setBusinessOpen] = useState(() => localStorage.getItem('business-open') === '1')
  const showBusiness = business && (businessOpen || onBusiness)
  const active = renders.filter((r) => r.status === 'queued' || r.status === 'rendering').length
  const keys: Partial<Record<Page, string>> = { home: sc.home, projects: sc.projects, workspace: sc.editor, graph: sc.graph, settings: sc.settings }

  const row = (item: NavItem, indent = false) => {
    const disabled = item.page === 'workspace' && !projectId
    const current = page === item.page
    const button = (
      <button
        type="button" disabled={disabled} aria-label={item.label} aria-current={current ? 'page' : undefined}
        onClick={() => useApp.getState().go(item.page)}
        className={cx('relative flex h-8.5 w-full items-center gap-3 rounded-lg px-2.5 text-[13.5px] transition-colors duration-150 disabled:opacity-35',
          collapsed ? 'justify-center' : indent && 'pl-3',
          current
            ? 'font-medium text-fg [background:linear-gradient(90deg,color-mix(in_oklab,var(--accent)_17%,transparent),color-mix(in_oklab,var(--accent)_3%,transparent))] shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--accent)_18%,transparent)] before:absolute before:top-2 before:bottom-2 before:-left-2 before:w-[3px] before:rounded-r-full before:bg-accent before:shadow-[0_0_14px_2px_var(--accent)]'
            : 'text-fg-2 hover:bg-raised/70 hover:text-fg')}>
        <item.icon size={16} strokeWidth={current ? 2 : 1.75} className={current ? 'text-accent drop-shadow-[0_0_6px_var(--accent)]' : 'text-fg-3'} />
        {!collapsed && <span className="flex-1 truncate text-left">{item.label}</span>}
        {item.page === 'renders' && active > 0 && (collapsed
          ? <span className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-accent" />
          : <span className="tnum rounded-full bg-accent-soft px-1.5 text-2xs text-accent">{active}</span>)}
      </button>
    )
    return (
      <li key={item.page} className="relative">
        {collapsed ? <Tip label={item.label} keys={keys[item.page] && keyLabel(keys[item.page]!)} side="right">{button}</Tip> : button}
      </li>
    )
  }
  const heading = (title: string) => collapsed
    ? <li key={title} aria-hidden className="mx-2 my-2 h-px bg-line" />
    : <li key={title} className="flex items-center gap-2 px-2.5 pt-5 pb-2 text-2xs font-medium tracking-[0.06em] text-fg-4 uppercase">{title}<span className="h-px flex-1 bg-gradient-to-r from-line to-transparent" /></li>

  return (
    <nav aria-label="Main" className={cx('glass mb-2 ml-2 flex shrink-0 flex-col overflow-hidden rounded-[20px] p-2.5', collapsed ? 'w-16' : 'w-60')}>
      <button type="button" onClick={() => useApp.setState({ newProject: true })} aria-label="New video"
        className={cx('halo group relative mb-4 flex h-10 shrink-0 items-center gap-2.5 rounded-xl bg-accent font-semibold text-on-accent shadow-[inset_0_1px_0_oklch(1_0_0/30%),0_8px_28px_-8px_var(--accent)] transition-[transform,box-shadow] duration-200 ease-out-strong hover:shadow-[inset_0_1px_0_oklch(1_0_0/30%),0_10px_36px_-6px_var(--accent)] active:scale-[0.98]',
          collapsed ? 'justify-center' : 'px-3')}>
        {/* A slow sheen crosses the button on hover. */}
        <span aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
          <span className="absolute inset-y-0 -left-1/2 w-1/2 -skew-x-12 bg-[linear-gradient(90deg,transparent,oklch(1_0_0/35%),transparent)] opacity-0 transition-[transform,opacity] duration-700 ease-out-strong group-hover:translate-x-[320%] group-hover:opacity-100" />
        </span>
        <Plus size={17} strokeWidth={2.5} />
        {!collapsed && <><span className="flex-1 text-left">New video</span><kbd className="rounded-sm bg-on-accent/12 px-1 font-sans text-2xs font-medium">{keyLabel(sc.newProject)}</kbd></>}
      </button>
      {/* Only the page list scrolls: New video and Settings stay in view in a short window. */}
      <div className="no-scrollbar -mx-1 min-h-0 flex-1 overflow-y-auto px-1">
      <ul className="flex flex-col gap-px">
        {groupsFor(business).map((g) => [g.title && heading(g.title), ...g.items.map((i) => row(i))])}
        {business && collapsed && <li aria-hidden className="mx-2 my-2 h-px bg-line" />}
        {business && <li className={collapsed ? '' : 'pt-3'}>
          <button type="button" aria-expanded={showBusiness} onClick={() => { localStorage.setItem('business-open', businessOpen ? '0' : '1'); setBusinessOpen(!businessOpen) }}
            aria-label="Business" disabled={onBusiness}
            className={cx('group flex w-full items-center gap-1 rounded-md transition-colors duration-100 disabled:hover:bg-transparent',
              collapsed ? 'h-8.5 justify-center hover:bg-raised/70' : 'h-7 px-2.5 text-2xs font-medium tracking-[0.06em] text-fg-4 uppercase hover:text-fg-2')}>
            {collapsed
              ? <Briefcase size={16} strokeWidth={1.75} className="text-fg-3" />
              : <><span className="text-left">Business</span><ChevronRight size={12} className={cx('opacity-70 transition-[transform,opacity] duration-150 ease-out-strong group-hover:opacity-100', showBusiness && 'rotate-90')} /><span className="h-px flex-1 bg-gradient-to-r from-line to-transparent" /></>}
          </button>
        </li>}
        {showBusiness && BUSINESS.map((i) => row(i))}
      </ul>
      </div>
      <ul className="shrink-0 pt-1">{row({ page: 'settings', label: 'Settings', icon: Settings })}</ul>
      <div className={cx('mt-1 flex', collapsed ? 'justify-center' : 'justify-end', forced && 'hidden')}>
        <IconButton label={collapsed ? 'Expand the sidebar' : 'Collapse the sidebar'} keys={keyLabel(sc.toggleNav)} icon={PanelLeft} side="right" onClick={toggleSidebar} />
      </div>
    </nav>
  )
}

export function CommandMenu() {
  const sc = useShortcuts()
  const { palette, projects, projectId, settings } = useApp()
  const close = () => useApp.setState({ palette: false })
  const run = (work: () => unknown) => () => { close(); void work() }
  const app = useApp.getState
  const current = projects.find((p) => p.id === projectId)
  const business = useBusiness()
  const saved = useRecords('clients').items ?? []
  const clients = business ? saved : []
  // Spoken moments in every project's footage (V7), asked for once typing pauses.
  const [search, setSearch] = useState('')
  const [said, setSaid] = useState<{ query: string; hits: SpokenHit[] }>({ query: '', hits: [] })
  useEffect(() => { if (!palette) setSearch('') }, [palette])
  useEffect(() => {
    const query = search.trim()
    if (query.length < 3) { setSaid({ query, hits: [] }); return }
    const timer = setTimeout(() => void api('transcripts.search', { query, projectId: projectId ?? null }).then((hits) => setSaid({ query, hits }), () => setSaid({ query, hits: [] })), 150)
    return () => clearTimeout(timer)
  }, [search, projectId])
  const openMoment = (hit: SpokenHit) => {
    footageFocus.current = { projectId: hit.projectId, relPath: hit.relPath, lineIndex: hit.lineIndex }
    app().go('workspace', hit.projectId)
    setTimeout(() => window.dispatchEvent(new Event(FOOTAGE_FOCUS)), 60)
  }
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
            <Command.Input autoFocus value={search} onValueChange={setSearch} placeholder="Search projects, commands and what was said in footage" className="h-11 w-full border-b border-line bg-transparent px-4 text-base outline-none placeholder:text-fg-3" />
            <Command.List className="max-h-[52vh] overflow-auto p-1.5">
              <Command.Empty className="px-3 py-8 text-center text-xs text-fg-3">No matching command, project or spoken words.</Command.Empty>
              <Command.Group heading="Actions">
                {entry('Create a video', Plus, () => useApp.setState({ newProject: true }), 'Ctrl N')}
                {current && entry(`Continue ${current.name}`, Clapperboard, () => app().go('workspace', current.id), 'Ctrl 3')}
                {current && entry('References and style', Images, () => { sessionStorage.setItem('open-references', current.id); app().go('workspace', current.id); window.dispatchEvent(new Event('studio:references')) }, undefined, 'look inspiration')}
                {current && entry(`Render ${current.name}`, Film, () => { app().go('workspace', current.id); setTimeout(() => window.dispatchEvent(new Event('studio:render')), 50) }, undefined, 'render start export')}
                {current && entry(`Import footage into ${current.name}`, Upload, () => importFootage(current.id))}
                {current && entry('Zoom the timeline to the selection', Scan, () => { app().go('workspace', current.id); setTimeout(zoomToSelection, 50) }, keyLabel(sc.zoomSelection), 'zoom timeline fit selection range clip')}
                {current && entry(`Rough assembly of ${current.name}`, Scissors, () => roughAssembly(current.id), undefined, 'rough assembly cut silences pauses fillers talking head first cut')}
                {entry('Import an existing HyperFrames project', FolderOpen, async () => {
                  const dir = await api('dialog.folder', { title: 'Choose a HyperFrames project folder' })
                  if (!dir) return
                  const project = await attempt(() => api('projects.import', { dir }), 'Import failed')
                  if (project) { await app().loadProjects(); app().go('workspace', project.id) }
                })}
                {entry('Make a new style', Palette, startNewStyle, undefined, 'style new create editing look examples training')}
                {entry('Add or manage editors', Users, () => app().go('editors'), undefined, 'editors accounts sign in claude chatgpt codex usage limits')}
                {business && <>
                {entry('Create a client', UserPlus, () => openDialog('client'), undefined, 'new client customer')}
                {entry('Add a job listing', Radar, () => openDialog('opportunity'), undefined, 'add opportunity discord job listing')}
                {entry('Add a prospect', Send, () => openDialog('prospect'), undefined, 'new prospect outreach lead')}
                {entry('Record a payment', PoundSterling, () => openDialog('payment'), undefined, 'record payment received money')}
                {entry('Record an invoice', FileText, () => openDialog('invoice'), undefined, 'invoice bill')}
                {entry('Record an expense', Receipt, () => openDialog('expense'), undefined, 'expense cost subscription')}
                {entry('Log time', Clock, () => openDialog('time', current ? { projectId: current.id } : undefined), undefined, 'log time hours tracking')}
                </>}
                {entry('Start a video from a template', LayoutTemplate, () => { localStorage.setItem('library-tab', 'templates'); app().go('templates') })}
                {entry('Run system health check', ShieldCheck, () => app().go('settings'))}
                {entry(settings?.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme', settings?.theme === 'dark' ? Sun : Moon,
                  () => app().saveSettings({ theme: settings?.theme === 'dark' ? 'light' : 'dark' }))}
              </Command.Group>
              {projects.length > 0 && (
                <Command.Group heading="Projects">
                  {projects.map((p) => entry(p.name, Clapperboard, () => app().go('workspace', p.id), business ? p.client : undefined, `${p.name} ${business ? p.client : ''} ${p.id}`))}
                </Command.Group>
              )}
              {clients.length > 0 && (
                <Command.Group heading="Clients">
                  {clients.map((c) => entry(c.name, Users, () => { useApp.setState({ focus: c.id }); app().go('clients') }, c.company, `client ${c.name} ${c.company} ${c.id}`))}
                </Command.Group>
              )}
              {said.hits.length > 0 && said.query === search.trim() && (
                <Command.Group heading="Said in footage">
                  {said.hits.map((h) => (
                    <Command.Item key={`${h.projectId}|${h.relPath}|${h.time}`} value={`${search} said ${h.projectName} ${h.relPath} ${h.time}`} onSelect={run(() => openMoment(h))} data-testid="said-hit">
                      <AudioLines size={14} strokeWidth={1.75} className="shrink-0 text-fg-3" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{h.highlight ? <>{h.line.slice(0, h.highlight[0])}<mark className="rounded-[3px] bg-accent-soft px-0.5 text-fg">{h.line.slice(h.highlight[0], h.highlight[1])}</mark>{h.line.slice(h.highlight[1])}</> : h.line}</span>
                        <span className="block truncate text-2xs text-fg-3">{h.projectName} · {h.relPath.split('/').pop()}</span>
                      </span>
                      <span className="tnum shrink-0 font-mono text-2xs text-fg-3">{Math.floor(h.time / 60)}:{(h.time % 60).toFixed(1).padStart(4, '0')}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              <Command.Group heading="Go to">
                {[...navFor(business).filter((n) => n.page !== 'workspace'), { page: 'settings' as Page, label: 'Settings', icon: Settings }]
                  .map((n) => entry(n.label, n.icon, () => app().go(n.page), undefined, `go ${n.label}`))}
              </Command.Group>
            </Command.List>
          </Command>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
