import { create } from 'zustand'
import { pageFor } from '@shared/mode'
import { comboOf, resolveShortcuts, SHORTCUTS, type ShortcutId } from '@shared/shortcuts'
import { toast } from 'sonner'
import type { AgentInfo, Bridge, Editor, Project, RenderJob, Settings, StudioEvent } from '@shared/types'
import type { TrainingProgress } from '@shared/style'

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
  | 'clients' | 'opportunities' | 'outreach' | 'portfolio' | 'finances' | 'settings' | 'styles'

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
  /** Style preselected when the New video dialog opens. */
  styleChoice: string | null
  /** An accepted proposal whose price, deadline and brief fill the New video dialog. */
  proposalChoice: string | null
  /** A quick-add dialog for business records, with optional preset fields. */
  businessDialog: { kind: BusinessDialog; preset?: Record<string, unknown> } | null
  /** The open video is in Compose, not in the full editor. */
  composing: boolean
  /** A record to select when its page opens. */
  focus: string | null
  /** The list of exports is open, over whatever is on screen. */
  exportsOpen: boolean
  /** Where Settings is open. Empty is its five tiles. */
  settingsAt: string
  /** Which wall the Library shows. Styles are a page of their own behind the same header. */
  libraryAt: 'parts' | 'templates'
  navCollapsed: boolean
  /** Made Studio was rebuilt while open, so this window runs older code than the one on disk. */
  updateReady: boolean
  /** Styles being trained now, by id. */
  training: Record<string, TrainingProgress>
  /** The item the graph highlights and describes. */
  selected: Ref | null
  /** `at` is the place within Settings or the Library. A page change may happen a moment later, so it goes along with it. */
  go(page: Page, projectId?: string, at?: string): void
  select(ref: Ref | null): void
  loadProjects(): Promise<void>
  loadRenders(): Promise<void>
  loadAgents(): Promise<void>
  loadEditors(): Promise<void>
  saveSettings(patch: Partial<Settings>): Promise<void>
  upsertRender(job: RenderJob): void
}

const lastProject = () => localStorage.getItem('last-project')
export const useApp = create<AppState>((set, get) => ({
  page: 'home',
  projectId: lastProject(),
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
  styleChoice: null,
  proposalChoice: null,
  businessDialog: null,
  composing: false,
  focus: null,
  exportsOpen: false,
  settingsAt: '',
  libraryAt: 'parts',
  navCollapsed: localStorage.getItem('nav-collapsed') === '1',
  updateReady: false,
  training: {},
  selected: null,
  go(page, projectId, at) {
    // Exports open over the screen you are on, and accounts are kept in Settings.
    if (page === 'renders') return set({ exportsOpen: true, palette: false })
    if (projectId) localStorage.setItem('last-project', projectId)
    const accounts = page === 'editors'
    set({ page: accounts ? 'settings' : pageFor(page, get().settings?.businessTools ?? false), settingsAt: accounts ? 'AI' : page === 'settings' ? at ?? '' : '', libraryAt: page === 'templates' && at === 'templates' ? at : 'parts', exportsOpen: false, palette: false, ...(projectId ? { projectId } : {}) })
  },
  select(ref) { set({ selected: ref }) },
  async loadProjects() { await attempt(async () => set({ projects: await api('projects.list') }), 'Could not load projects') },
  async loadRenders() { await attempt(async () => set({ renders: await api('render.list') }), 'Could not load renders') },
  async loadAgents() { await attempt(async () => set({ agents: await api('agents.info') }), 'Could not check the agents') },
  async loadEditors() { await attempt(async () => set({ editors: await api('editors.list') }), 'Could not check the editors') },
  async saveSettings(patch) {
    const settings = await attempt(() => api('settings.set', patch), 'Setting not saved')
    if (!settings) return
    // Turned off: nothing about business may stay chosen or open.
    set(settings.businessTools ? { settings } : { settings, page: pageFor(get().page, false), businessDialog: null, clientChoice: null, proposalChoice: null })
  },
  upsertRender(job) {
    const rest = get().renders.filter((r) => r.id !== job.id)
    set({ renders: [job, ...rest].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) })
  }
}))

/** Opens one place in Settings. */
export const openSettings = (at: string) => { useApp.getState().go('settings', undefined, at) }

export const openTemplates = () => { useApp.getState().go('templates', undefined, 'templates') }

/** Whether the business side is switched on. */
export const useBusiness = () => useApp((s) => s.settings?.businessTools ?? false)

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

export const restart = () => void attempt(() => api('app.restart'), 'Could not restart')

/** Says once that an update is waiting; the title bar keeps the button until the restart. */
export function onUpdateReady(): void {
  if (useApp.getState().updateReady) return
  useApp.setState({ updateReady: true })
  toast('Made Studio was updated', { description: 'Restart to use the new version. Your projects are saved.', duration: 12_000, action: { label: 'Restart', onClick: restart } })
}

const TRAINED = {
  questions: ['There are a few questions', 'Answer or skip them to finish the style.'],
  review: ['There are changes to look over', 'Keep or discard what the training suggests.'],
  ready: ['Your style is ready', 'Every video that uses it follows the new guide.'],
  same: ['Nothing to change', 'The references already match the style.']
} as const

/** Follows a style's training from any page, and says how it ended. */
export function onStyleTraining(event: Extract<StudioEvent, { type: 'style-training' }>): void {
  const { [event.styleId]: _, ...rest } = useApp.getState().training
  useApp.setState({ training: event.progress ? { ...rest, [event.styleId]: event.progress } : rest })
  if (event.progress) return
  window.dispatchEvent(new CustomEvent('studio:records', { detail: 'styles' }))
  if (event.error) toast.error('Training did not finish', { description: event.error, duration: 12_000 })
  else if (event.outcome) {
    const [title, description] = TRAINED[event.outcome]
    const away = useApp.getState().page !== 'styles'
    toast.success(title, { description, ...(away ? { duration: 12_000, action: { label: 'Open', onClick: () => { useApp.setState({ focus: event.styleId }); useApp.getState().go('styles') } } } : {}) })
  }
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

/** Builds the rough assembly from the footage log (no AI), with an Undo back to the checkpoint before it. */
export async function roughAssembly(projectId: string): Promise<boolean> {
  const done = await attempt(() => api('assembly.build', { projectId }), 'Rough assembly failed')
  if (!done) return false
  toast.success(`Rough assembly: ${done.clips} pieces, ${done.total.toFixed(1)}s`, {
    description: `${done.cut.toFixed(1)}s of pauses, fillers and retakes cut${done.music ? ', music underneath' : ''}. Cuts are listed in studio/ASSEMBLY.md.`,
    action: done.before ? { label: 'Undo', onClick: () => void attempt(() => api('checkpoints.restore', { projectId, sha: done.before! }), 'Undo failed') } : undefined
  })
  return true
}
