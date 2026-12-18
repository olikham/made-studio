import { useEffect, useState, type ReactNode } from 'react'
import type { SpokenHit } from '@shared/transcript-search'
import { Command } from 'cmdk'
import { Dialog } from '@base-ui/react/dialog'
import { Popover } from '@base-ui/react/popover'
import {
  AudioLines, Bot, Briefcase, ChevronDown, Clapperboard, Film, FolderKanban, FolderOpen, House, Images, LayoutTemplate, Moon, Network, Palette,
  Clock, FileText, Plus, PoundSterling, Radar, Receipt, RotateCw, Scan, Scissors, Search, Send, Settings, Shapes, ShieldCheck, Sun, Upload, UserPlus, Users, type LucideIcon
} from 'lucide-react'
import { keyLabel } from '@shared/shortcuts'
import { ago, api, attempt, cx, openSettings, openTemplates, restart, roughAssembly, useApp, useBusiness, useShortcuts, type Page } from './lib'
import { NEAR_LIMIT, peakUse } from '@shared/limits'
import { Button, Tip } from './ui'
import { Monogram, preferredEditor } from './editors'
import { Ring, SOURCE, useFreshLimits, useNow } from './pages/editor-usage'
import { startNewStyle } from './style-choice'
import { importFootage } from './pages/actions'
import { zoomToSelection } from './workspace/timeline'
import { FOOTAGE_FOCUS, footageFocus } from './workspace/footage'
import { openDialog } from './pages/money'
import { importProject } from './pages/project-actions'
import { useRecords } from './pages/business-ui'

export const Mark = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
    <rect width="18" height="18" rx="4" className="fill-accent" />
    <path d="M4 13V5.2l3.4 4.1L9 7.4l1.6 1.9L14 5.2V13" fill="none" className="stroke-on-accent" strokeWidth="1.7" strokeLinejoin="round" />
  </svg>
)

/** A small arc of light round an icon: how far along, or how much is used. */
function Arc({ value, tone = 'var(--accent)', children }: { value: number | null; tone?: string; children: ReactNode }) {
  const r = 12.5, c = 2 * Math.PI * r
  return (
    <span className="relative flex size-7 items-center justify-center">
      <svg width="28" height="28" aria-hidden className="absolute inset-0 -rotate-90">
        <circle cx="14" cy="14" r={r} fill="none" stroke="var(--line)" strokeWidth="2" />
        {value !== null && <circle cx="14" cy="14" r={r} fill="none" stroke={tone} strokeWidth="2" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - Math.max(0.02, Math.min(1, value)))}
          style={{ filter: `drop-shadow(0 0 4px ${tone})`, transition: 'stroke-dashoffset 600ms var(--ease-out-strong)' }} />}
      </svg>
      {children}
    </span>
  )
}
const corner = 'no-drag inline-flex size-8 items-center justify-center rounded-full text-fg-3 transition-colors duration-100 hover:bg-hover hover:text-fg aria-[current=page]:text-accent'

/** Every account with what is left of its 5-hour and weekly limits. */
function Allowance() {
  const editors = useApp((s) => s.editors) ?? [], now = useNow()
  useFreshLimits()
  return (
    <div data-testid="allowance" className="flex flex-col gap-1 p-2">
      {editors.map((e) => {
        const read = e.usage.checkedAt ? `Read ${ago(e.usage.checkedAt)} ${e.usage.source ? SOURCE[e.usage.source] : ''}`.trim() : ''
        return (
          <div key={e.id} className="flex items-center gap-3 rounded-xl p-2">
            <Monogram editor={e} size={30} />
            <span data-own className="min-w-0 flex-1 truncate font-medium">{e.name}</span>
            {e.signedIn ? <><Ring size={62} label="5-hour" window={e.usage.fiveHour} now={now} editor={e.name} read={read} /><Ring size={62} label="Weekly" window={e.usage.week} now={now} editor={e.name} read={read} /></>
              : <Button size="sm" onClick={() => openSettings('AI')}>Sign in</Button>}
          </div>
        )
      })}
      <Popover.Close render={<Button variant="ghost" icon={editors.length ? Settings : Plus} onClick={() => openSettings('AI')}>{editors.length ? 'Manage' : 'Add account'}</Button>} />
    </div>
  )
}

/** What is happening now, at a glance: files being made, and how much AI allowance is used. */
function Corner() {
  const { renders, exportsOpen, editors, settings } = useApp()
  const sc = useShortcuts()
  const [limits, setLimits] = useState(false)
  const active = renders.filter((r) => r.status === 'queued' || r.status === 'rendering')
  const now = active.find((r) => r.status === 'rendering')
  const editor = editors?.find((e) => e.id === preferredEditor(editors, null, settings?.defaultEditor ?? ''))
  const used = editor?.signedIn ? peakUse(editor.usage, Date.now()) : null
  const exporting = now ? `Exporting ${now.projectName}, ${Math.round(now.progress)}%` : active.length ? `${active.length} waiting` : 'Exports'
  const allowance = !editor ? 'AI accounts' : !editor.signedIn ? `${editor.name} is not signed in` : used === null ? editor.name : `${editor.name}, ${Math.round(used * 100)}% used`
  return (
    <div className="flex items-center gap-1">
      <Tip label="Search" keys={keyLabel(sc.palette)}>
        <button type="button" aria-label="Search" className={corner} onClick={() => useApp.setState({ palette: true })}><Search size={15} /></button>
      </Tip>
      {renders.length > 0 && <Tip label={exporting}>
        <button type="button" aria-label="Exports" aria-expanded={exportsOpen} className={cx(corner, active.length > 0 && '!text-accent')} onClick={() => useApp.setState({ exportsOpen: true })}>
          <Arc value={now ? now.progress / 100 : null}><Film size={13} /></Arc>
        </button>
      </Tip>}
      <Popover.Root open={limits} onOpenChange={setLimits}>
        <Tip label={allowance}>
          <Popover.Trigger aria-label="AI accounts" className={corner}>
            <Arc value={used} tone={used !== null && used >= NEAR_LIMIT ? 'var(--bad)' : used !== null && used >= 0.8 ? 'var(--warn)' : undefined}>
              <Bot size={14} />
              {editor && !editor.signedIn && <span className="absolute -right-px -bottom-px size-2 rounded-full bg-warn" />}
            </Arc>
          </Popover.Trigger>
        </Tip>
        <Popover.Portal>
          <Popover.Positioner sideOffset={8} align="end" className="z-50">
            <Popover.Popup aria-label="AI accounts" className="pop w-[340px] rounded-2xl border border-[var(--glass-edge)] bg-panel shadow-(--shadow) outline-none"><Allowance /></Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  )
}

export function TitleBar() {
  const updateReady = useApp((s) => s.updateReady)
  return (
    // Right padding leaves room for the native window controls.
    <header className="drag flex h-11 shrink-0 items-center gap-2.5 pr-36 pl-4">
      <span className="drop-shadow-[0_0_10px_var(--accent)]"><Mark /></span>
      <span className="font-display text-[21px] leading-none tracking-[-0.01em]">Made <em className="text-fg-2">Studio</em></span>
      <span className="flex-1" />
      {updateReady && <Button size="sm" icon={RotateCw} className="no-drag" onClick={restart}>Restart to update</Button>}
      <Corner />
    </header>
  )
}

interface NavItem { page: Page; label: string; icon: LucideIcon; /** Pages that belong to this one, so it stays lit on them. */ within?: Page[]; /** Other words that find it. */ find?: string[] }

/** The three places you need. Everything else is one press of Ctrl+K away, or opens from what it belongs to. */
const RAIL: NavItem[] = [
  { page: 'home', label: 'Home', icon: House, within: ['projects'] },
  { page: 'templates', label: 'Animations', icon: Shapes, within: ['styles'] },
  { page: 'assets', label: 'Media', icon: Images }
]
const SETTINGS: NavItem = { page: 'settings', label: 'Settings', icon: Settings }
const BUSINESS: NavItem[] = [
  { page: 'clients', label: 'Clients', icon: Users },
  { page: 'opportunities', label: 'Opportunities', icon: Radar },
  { page: 'outreach', label: 'Outreach', icon: Send },
  { page: 'portfolio', label: 'Portfolio', icon: Briefcase },
  { page: 'finances', label: 'Finances', icon: PoundSterling }
]
/** Every page, for the command menu. */
const pagesFor = (business: boolean): NavItem[] => [
  RAIL[0], { page: 'projects', label: 'Projects', icon: FolderKanban }, ...RAIL.slice(1), { page: 'styles', label: 'Styles', icon: Palette },
  { page: 'editors', label: 'AI accounts', icon: Bot, find: ['editors', 'claude', 'chatgpt', 'limits'] }, { page: 'renders', label: 'Exports', icon: Film, find: ['render queue'] }, { page: 'graph', label: 'Graph', icon: Network },
  ...(business ? BUSINESS : []), SETTINGS
]

export const toggleSidebar = () => {
  const collapsed = !useApp.getState().navCollapsed
  localStorage.setItem('nav-collapsed', collapsed ? '1' : '0')
  useApp.setState({ navCollapsed: collapsed })
}

export function Sidebar() {
  const sc = useShortcuts()
  const { page, navCollapsed } = useApp()
  // The editor needs every pixel: the labels go there.
  const bare = navCollapsed || page === 'workspace'
  const business = useBusiness()
  const onBusiness = BUSINESS.some((b) => b.page === page)
  const [businessOpen, setBusinessOpen] = useState(() => localStorage.getItem('business-open') === '1')
  const showBusiness = business && (businessOpen || onBusiness)
  const keys: Partial<Record<Page, string>> = { home: sc.home, settings: sc.settings }

  const look = (current: boolean) => cx('group relative flex w-full flex-col items-center justify-center gap-1 rounded-xl text-[10.5px] leading-none font-medium transition-colors duration-150', bare ? 'h-10' : 'h-14',
    current ? 'text-accent [background:radial-gradient(90%_120%_at_50%_0%,color-mix(in_oklab,var(--accent)_24%,transparent),transparent_75%)]' : 'text-fg-3 hover:bg-raised/60 hover:text-fg')
  const icon = (Icon: LucideIcon, current: boolean) => (
    <Icon size={19} strokeWidth={1.6} className={cx('transition-transform duration-300 ease-out-strong group-hover:-translate-y-0.5 group-hover:scale-110', current && 'drop-shadow-[0_0_8px_var(--accent)]')} />
  )
  const row = (item: NavItem) => {
    const current = page === item.page || !!item.within?.includes(page)
    const button = (
      <button type="button" aria-label={item.label} aria-current={page === item.page ? 'page' : undefined} onClick={() => useApp.getState().go(item.page)} className={look(current)}>
        {current && <span aria-hidden className="absolute top-1/2 -left-2 h-6 w-[3px] -translate-y-1/2 rounded-r-full bg-accent shadow-[0_0_14px_2px_var(--accent)]" />}
        {icon(item.icon, current)}
        {!bare && <span className="max-w-full truncate">{item.label}</span>}
      </button>
    )
    return <li key={item.page}>{bare ? <Tip label={item.label} keys={keys[item.page] && keyLabel(keys[item.page]!)} side="right">{button}</Tip> : button}</li>
  }

  return (
    <nav aria-label="Main" className={cx('glass mb-2 ml-2 flex shrink-0 flex-col overflow-hidden rounded-[20px] p-2', bare ? 'w-14' : 'w-[84px]')}>
      <Tip label="New video" keys={keyLabel(sc.newProject)} side="right">
        <button type="button" onClick={() => useApp.setState({ newProject: true })} aria-label="New video"
          className="halo group mx-auto mt-1 mb-3 flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent shadow-[inset_0_1px_0_oklch(1_0_0/30%),0_8px_28px_-8px_var(--accent)] transition-[transform,box-shadow] duration-200 ease-out-strong hover:shadow-[inset_0_1px_0_oklch(1_0_0/30%),0_10px_36px_-4px_var(--accent)] active:scale-[0.96]">
          <Plus size={19} strokeWidth={2.4} className="transition-transform duration-500 ease-out-strong group-hover:rotate-90" />
        </button>
      </Tip>
      {/* Only the page list scrolls: New video and Settings stay in view in a short window. */}
      <div className="no-scrollbar -mx-2 min-h-0 flex-1 overflow-y-auto px-2">
        <ul className="flex flex-col gap-1">
          {RAIL.map(row)}
          {business && <li>
            <button type="button" aria-expanded={showBusiness} aria-label="Business" disabled={onBusiness} className={look(false)}
              onClick={() => { localStorage.setItem('business-open', businessOpen ? '0' : '1'); setBusinessOpen(!businessOpen) }}>
              {icon(Briefcase, false)}
              {!bare && <span className="flex items-center gap-0.5">Business<ChevronDown size={10} className={cx('transition-transform duration-150 ease-out-strong', showBusiness && 'rotate-180')} /></span>}
            </button>
          </li>}
          {showBusiness && BUSINESS.map(row)}
        </ul>
      </div>
      <ul className="shrink-0 pt-1">{row(SETTINGS)}</ul>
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
  const entry = (label: string, icon: LucideIcon, work: () => unknown, hint?: string, value = label, find?: string[]) => {
    const Icon = icon
    return (
      <Command.Item key={value} value={value} keywords={find} onSelect={run(work)}>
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
                {current && entry(`Export ${current.name}`, Film, () => { app().go('workspace', current.id); setTimeout(() => window.dispatchEvent(new Event('studio:render')), 50) }, undefined, 'render start export')}
                {current && entry(`Import footage into ${current.name}`, Upload, () => importFootage(current.id))}
                {current && entry('Zoom the timeline to the selection', Scan, () => { app().go('workspace', current.id); setTimeout(zoomToSelection, 50) }, keyLabel(sc.zoomSelection), 'zoom timeline fit selection range clip')}
                {current && entry(`Rough assembly of ${current.name}`, Scissors, () => roughAssembly(current.id), undefined, 'rough assembly cut silences pauses fillers talking head first cut')}
                {entry('Import an existing HyperFrames project', FolderOpen, importProject)}
                {entry('Make a new style', Palette, startNewStyle, undefined, 'style new create editing look examples training')}
                {entry('Add or manage AI accounts', Users, () => app().go('editors'), undefined, 'editors accounts sign in claude chatgpt codex usage limits')}
                {business && <>
                {entry('Create a client', UserPlus, () => openDialog('client'), undefined, 'new client customer')}
                {entry('Add a job listing', Radar, () => openDialog('opportunity'), undefined, 'add opportunity discord job listing')}
                {entry('Add a prospect', Send, () => openDialog('prospect'), undefined, 'new prospect outreach lead')}
                {entry('Record a payment', PoundSterling, () => openDialog('payment'), undefined, 'record payment received money')}
                {entry('Record an invoice', FileText, () => openDialog('invoice'), undefined, 'invoice bill')}
                {entry('Record an expense', Receipt, () => openDialog('expense'), undefined, 'expense cost subscription')}
                {entry('Log time', Clock, () => openDialog('time', current ? { projectId: current.id } : undefined), undefined, 'log time hours tracking')}
                </>}
                {entry('Start a video from a template', LayoutTemplate, openTemplates)}
                {entry('Run system health check', ShieldCheck, () => openSettings('Health'))}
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
                {pagesFor(business).map((n) => entry(n.label, n.icon, () => app().go(n.page), undefined, `go ${n.label}`, n.find))}
              </Command.Group>
            </Command.List>
          </Command>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
