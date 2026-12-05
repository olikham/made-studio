import { create } from 'zustand'
import { comboOf, resolveShortcuts, SHORTCUTS, type ShortcutId } from '@shared/shortcuts'
import { toast } from 'sonner'
import type { AgentInfo, Bridge, Editor, Project, RenderJob, Settings } from '@shared/types'

declare global { interface Window { studio: Bridge } }

export const api: Bridge['invoke'] = (channel, ...args) => window.studio.invoke(channel, ...args)

/** Run an action and show any failure as a toast. Returns undefined on failure. */
export async function attempt<T>(work: () => Promise<T>, failure = 'That did not work'): Promise<T | undefined> {
  try { return await work() } catch (error) {
    toast.error(failure, { description: (error as Error).message, duration: 9000 })
    return undefined
  }
}

export type Page =
  | 'home' | 'graph' | 'projects' | 'workspace' | 'templates' | 'assets' | 'renders' | 'editors'
  | 'clients' | 'opportunities' | 'outreach' | 'portfolio' | 'finances' | 'settings'

/** One open tab: a page, and for the editor the project it shows. */
export interface Tab { id: string; page: Page; projectId: string | null }
/** Something in the studio graph: a client, project, asset and so on. */
export interface Ref { kind: string; id: string }

export type BusinessDialog = 'payment' | 'invoice' | 'expense' | 'time' | 'client' | 'opportunity' | 'prospect'

interface AppState {
  page: Page
  projectId: string | null
  settings: Settings | null
  projects: Project[]
  renders: RenderJob[]
  agents: AgentInfo[]
  editors: Editor[] | null
  palette: boolean
  newProject: boolean
  editorsDialog: boolean
  /** Template preselected when the New video dialog opens. */
  templateChoice: string | null
  /** Client preselected when the New video dialog opens. */
  clientChoice: string | null
  /** A quick-add dialog for business records, with optional preset fields. */
  businessDialog: { kind: BusinessDialog; preset?: Record<string, unknown> } | null
  /** A record to select when its page opens. */
  focus: string | null
  navCollapsed: boolean
  tabs: Tab[]
  activeTab: string
  /** The item the linked panel describes and the graph highlights. */
  selected: Ref | null
  linkedOpen: boolean
  /** Open a page in the current tab (or the tab already showing it), or in a new tab. */
  go(page: Page, projectId?: string, options?: { newTab?: boolean }): void
  activate(tabId: string): void
  closeTab(tabId: string): void
  select(ref: Ref | null): void
  loadProjects(): Promise<void>
  loadRenders(): Promise<void>
  loadAgents(): Promise<void>
  loadEditors(): Promise<void>
  saveSettings(patch: Partial<Settings>): Promise<void>
  upsertRender(job: RenderJob): void
}

const lastProject = () => localStorage.getItem('last-project')
const tabId = () => Math.random().toString(36).slice(2, 10)
const PAGES = new Set<Page>(['home', 'graph', 'projects', 'workspace', 'templates', 'assets', 'renders', 'editors', 'clients', 'opportunities', 'outreach', 'portfolio', 'finances', 'settings'])

function savedTabs(): { tabs: Tab[]; activeTab: string } {
  try {
    const saved = JSON.parse(localStorage.getItem('tabs') ?? 'null') as { tabs: Tab[]; activeTab: string } | null
    const tabs = (saved?.tabs ?? []).filter((t) => PAGES.has(t.page) && typeof t.id === 'string')
    if (tabs.length) return { tabs, activeTab: tabs.some((t) => t.id === saved!.activeTab) ? saved!.activeTab : tabs[0].id }
  } catch { /* fall through to the default tabs */ }
  const home = { id: tabId(), page: 'home' as Page, projectId: null }
  return { tabs: [home, { id: tabId(), page: 'graph', projectId: null }], activeTab: home.id }
}
const startTabs = savedTabs()
const startTab = startTabs.tabs.find((t) => t.id === startTabs.activeTab)!
const persistTabs = (tabs: Tab[], activeTab: string) => localStorage.setItem('tabs', JSON.stringify({ tabs, activeTab }))
const sameTab = (t: Tab, page: Page, projectId: string | null) => t.page === page && (page !== 'workspace' || t.projectId === projectId)

export const useApp = create<AppState>((set, get) => ({
  page: startTab.page,
  projectId: startTab.projectId ?? lastProject(),
  settings: null,
  projects: [],
  renders: [],
  agents: [],
  editors: null,
  palette: false,
  newProject: false,
  editorsDialog: false,
  templateChoice: null,
  clientChoice: null,
  businessDialog: null,
  focus: null,
  navCollapsed: localStorage.getItem('nav-collapsed') === '1',
  tabs: startTabs.tabs,
  activeTab: startTabs.activeTab,
  selected: null,
  linkedOpen: localStorage.getItem('linked-open') !== '0',
  go(page, projectId, options) {
    if (projectId) localStorage.setItem('last-project', projectId)
    const state = get()
    const project = page === 'workspace' ? projectId ?? state.projectId : null
    let tabs = state.tabs
    let active = tabs.find((t) => sameTab(t, page, project))?.id
    if (options?.newTab || !active) {
      if (options?.newTab || !tabs.length) {
        const tab = { id: tabId(), page, projectId: project }
        tabs = [...tabs, tab]
        active = tab.id
      } else {
        active = state.activeTab
        tabs = tabs.map((t) => (t.id === active ? { ...t, page, projectId: project } : t))
      }
    }
    persistTabs(tabs, active)
    set({ page, palette: false, tabs, activeTab: active, ...(projectId ? { projectId } : project ? { projectId: project } : {}) })
  },
  activate(id) {
    const tab = get().tabs.find((t) => t.id === id)
    if (!tab) return
    persistTabs(get().tabs, id)
    set({ activeTab: id, page: tab.page, ...(tab.projectId ? { projectId: tab.projectId } : {}) })
  },
  closeTab(id) {
    const { tabs, activeTab } = get()
    const index = tabs.findIndex((t) => t.id === id)
    if (index < 0) return
    const rest = tabs.filter((t) => t.id !== id)
    if (!rest.length) {
      const home = { id: tabId(), page: 'home' as Page, projectId: null }
      persistTabs([home], home.id)
      return set({ tabs: [home], activeTab: home.id, page: 'home' })
    }
    set({ tabs: rest })
    if (id === activeTab) get().activate(rest[Math.min(index, rest.length - 1)].id)
    else persistTabs(rest, activeTab)
  },
  select(ref) { set({ selected: ref }) },
  async loadProjects() { await attempt(async () => set({ projects: await api('projects.list') }), 'Could not load projects') },
  async loadRenders() { await attempt(async () => set({ renders: await api('render.list') }), 'Could not load renders') },
  async loadAgents() { await attempt(async () => set({ agents: await api('agents.info') }), 'Could not check the agents') },
  async loadEditors() { await attempt(async () => set({ editors: await api('editors.list') }), 'Could not check the editors') },
  async saveSettings(patch) {
    const settings = await attempt(() => api('settings.set', patch), 'Setting not saved')
    if (settings) set({ settings })
  },
  upsertRender(job) {
    const rest = get().renders.filter((r) => r.id !== job.id)
    set({ renders: [job, ...rest].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) })
  }
}))

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')

export function timecode(seconds: number, millis = true): string {
  const s = Math.max(0, seconds)
  const whole = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`
  return millis ? `${whole}.${String(Math.floor((s % 1) * 1000 + 0.0001)).padStart(3, '0')}` : whole
}
export const bytes = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)
export const duration = (ms: number) => {
  const s = Math.round(ms / 1000)
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}
export const money = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: n % 1 ? 2 : 0 }).format(n)
export function ago(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}
/** Whole days from today to a yyyy-mm-dd date. */
export function daysUntil(date: string): number | null {
  if (!date) return null
  const now = new Date()
  return Math.round((new Date(`${date}T00:00:00`).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86400000)
}
export function deadlineText(date: string): { text: string; tone: string } {
  const d = daysUntil(date)
  if (d === null) return { text: 'No deadline', tone: 'text-fg-4' }
  const text = d < 0 ? `${-d}d overdue` : d === 0 ? 'Due today' : d === 1 ? 'Due tomorrow' : d < 14 ? `Due in ${d}d` : new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  return { text, tone: d < 0 ? 'text-bad' : d <= 2 ? 'text-warn' : 'text-fg-3' }
}

/** Open a project with an instruction ready for its editor (nothing is sent until the user presses Send). */
export function draftFor(projectId: string, text: string, role?: string): void {
  sessionStorage.setItem(`draft:${projectId}`, text)
  if (role) { localStorage.setItem('role', role); window.dispatchEvent(new CustomEvent('studio:role', { detail: role })) }
  window.dispatchEvent(new CustomEvent('studio:draft', { detail: { projectId, text } }))
  useApp.getState().go('workspace', projectId)
}

/** The current key for each shortcut, with the user's changes applied. */
export function useShortcuts(): Record<ShortcutId, string> {
  const overrides = useApp((s) => s.settings?.shortcuts)
  return resolveShortcuts(overrides ?? {})
}
/** The action a key press triggers in a scope, if any. */
export function shortcutFor(e: KeyboardEvent, scope: 'global' | 'editor'): ShortcutId | null {
  const combo = comboOf(e)
  if (!combo) return null
  const map = resolveShortcuts(useApp.getState().settings?.shortcuts ?? {})
  return SHORTCUTS.find((s) => s.scope === scope && map[s.id] === combo)?.id ?? null
}
