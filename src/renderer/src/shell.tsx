import { useSyncExternalStore } from 'react'
import { Command } from 'cmdk'
import { Dialog } from '@base-ui/react/dialog'
import {
  Bot, Briefcase, Clapperboard, Film, FolderKanban, FolderOpen, House, Images, LayoutTemplate, ListVideo, Moon, PanelLeft,
  Clock, FileText, Plus, PoundSterling, Radar, Receipt, Search, Send, Settings, ShieldCheck, Sun, Upload, UserPlus, Users, type LucideIcon
} from 'lucide-react'
import { keyLabel } from '@shared/shortcuts'
import { api, attempt, cx, useApp, useShortcuts, type Page } from './lib'
import { IconButton, Kbd, Tip } from './ui'
import { importFootage } from './pages/actions'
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

function useNarrow(query: string) {
  return useSyncExternalStore(
    (changed) => { const media = matchMedia(query); media.addEventListener('change', changed); return () => media.removeEventListener('change', changed) },
    () => matchMedia(query).matches)
}

export function Sidebar() {
  const sc = useShortcuts()
  const { page, navCollapsed, renders, projectId } = useApp()
  const narrow = useNarrow('(max-width: 1439px)')
  const forced = narrow && page === 'workspace'
  const collapsed = navCollapsed || forced
  const active = renders.filter((r) => r.status === 'queued' || r.status === 'rendering').length
  const row = (item: (typeof NAV)[number]) => {
    const disabled = item.page === 'workspace' && !projectId
    const button = (
      <button
        type="button" disabled={disabled} aria-label={item.label} aria-current={page === item.page ? 'page' : undefined}
        onClick={() => useApp.getState().go(item.page)}
        className={cx('flex h-7 w-full items-center gap-2.5 rounded-sm px-2 transition-colors duration-100 disabled:opacity-35',
          collapsed && 'justify-center', page === item.page ? 'bg-hover font-medium text-fg' : item.phase ? 'text-fg-4 hover:bg-hover hover:text-fg-2' : 'text-fg-2 hover:bg-hover hover:text-fg')}>
        <item.icon size={15} strokeWidth={1.75} className={page === item.page ? 'text-accent' : ''} />
        {!collapsed && <span className="flex-1 truncate text-left">{item.label}</span>}
        {!collapsed && item.page === 'renders' && active > 0 && <span className="tnum rounded-full bg-accent-soft px-1.5 text-2xs text-accent">{active}</span>}
        {!collapsed && item.phase && <span className="text-2xs text-fg-4">P{item.phase}</span>}
      </button>
    )
    return (
      <div key={item.page} className={item.gap ? 'mt-3 border-t border-line pt-3' : ''}>
        {collapsed ? <Tip label={item.phase ? `${item.label} (not yet built)` : item.label} side="right">{button}</Tip> : button}
      </div>
    )
  }
  return (
    <nav aria-label="Main" className={cx('flex shrink-0 flex-col gap-px overflow-auto px-2 pt-1 pb-2', collapsed ? 'w-12' : 'w-48')}>
      <button type="button" onClick={() => useApp.setState({ newProject: true })} aria-label="New video"
        className="mb-2 flex h-7 items-center justify-center gap-1.5 rounded-sm border border-line-strong bg-raised font-medium transition-[background-color,transform] duration-100 hover:bg-hover active:scale-[0.97]">
        <Plus size={14} />{!collapsed && 'New video'}
      </button>
      {NAV.map(row)}
      <div className="flex-1" />
      {row({ page: 'settings', label: 'Settings', icon: Settings })}
      <div className={cx('flex', collapsed ? 'justify-center' : 'justify-end', forced && 'hidden')}>
        <IconButton label={collapsed ? 'Expand navigation' : 'Collapse navigation'} keys={keyLabel(sc.toggleNav)} icon={PanelLeft} side="right"
          onClick={() => { localStorage.setItem('nav-collapsed', collapsed ? '0' : '1'); useApp.setState({ navCollapsed: !collapsed }) }} />
      </div>
    </nav>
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
