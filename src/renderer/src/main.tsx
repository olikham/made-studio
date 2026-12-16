import { Component, lazy, StrictMode, Suspense, useEffect, useLayoutEffect, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Tooltip } from '@base-ui/react/tooltip'
import { Toaster } from 'sonner'
import './styles.css'
import { api, attempt, cx, shortcutFor, useApp, onStyleTraining, onUpdateReady, restart } from './lib'
import { Button, Spinner } from './ui'
import { CommandMenu, Sidebar, TitleBar, toggleSidebar } from './shell'
import { Aurora } from './aurora'
import { Intro } from './intro'
import { Fx, installTransitions } from './fx'
import { Home } from './pages/home'
import { Projects } from './pages/projects'
import { NewProject } from './pages/new-project'
import { AssetsPage } from './pages/assets'
import { Workspace } from './workspace'
import { EditorsDialog } from './editors'
import { Clients } from './pages/clients'
import { BusinessDialogs } from './pages/money'
import { Welcome } from './pages/welcome'

// Pages used less often load on first visit, so the editor and Home open sooner.
const lazyPage = <K extends string>(load: () => Promise<Record<K, () => ReactNode>>, name: K) => lazy(() => load().then((m) => ({ default: m[name] })))
const Renders = lazyPage(() => import('./pages/renders'), 'Renders')
const SettingsPage = lazyPage(() => import('./pages/settings'), 'SettingsPage')
const Templates = lazyPage(() => import('./pages/templates'), 'Templates')
const Opportunities = lazyPage(() => import('./pages/opportunities'), 'Opportunities')
const Outreach = lazyPage(() => import('./pages/outreach'), 'Outreach')
const Portfolio = lazyPage(() => import('./pages/portfolio'), 'Portfolio')
const Finances = lazyPage(() => import('./pages/finances'), 'Finances')
const EditorsPage = lazyPage(() => import('./pages/editors'), 'EditorsPage')
const Styles = lazyPage(() => import('./pages/styles'), 'Styles')
const GraphView = lazyPage(() => import('./graph'), 'GraphView')

class Boundary extends Component<{ children: ReactNode; page: string }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidUpdate(previous: { page: string }) { if (previous.page !== this.props.page && this.state.error) this.setState({ error: null }) }
  render() {
    if (!this.state.error) return this.props.children
    // Rebuilt while open: this page's file has been replaced on disk, so trying again can never work.
    if (/dynamically imported module/.test(this.state.error.message)) return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-panel p-8 text-center">
        <p className="font-semibold">Made Studio was updated while it was open.</p>
        <p className="text-xs text-fg-3">Restart it to open this page. Your projects are saved.</p>
        <Button variant="primary" onClick={restart}>Restart</Button>
      </div>
    )
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-panel p-8 text-center">
        <p className="font-semibold">This screen hit an error. Your files are safe.</p>
        <p className="selectable max-w-lg font-mono text-xs text-fg-3">{this.state.error.message}</p>
        <Button onClick={() => this.setState({ error: null })}>Try again</Button>
      </div>
    )
  }
}

function App() {
  const { page, projectId, settings } = useApp()

  useEffect(() => {
    const app = useApp.getState()
    void attempt(async () => useApp.setState({ settings: await api('settings.get') }), 'Could not load settings')
    void app.loadProjects()
    void app.loadRenders()
    void app.loadAgents()
    void app.loadEditors()
    void api('styles.running').then((training) => useApp.setState({ training }), () => {})
    return window.studio.onEvent((event) => {
      if (event.type === 'render') useApp.getState().upsertRender(event.job)
      if (event.type === 'project-changed') void useApp.getState().loadProjects()
      if (event.type === 'editors-changed') void useApp.getState().loadEditors()
      if (event.type === 'update-ready') onUpdateReady()
      if (event.type === 'style-training') onStyleTraining(event)
    })
  }, [])

  // Before any child effect runs, so the sky reads the new theme's colours, not the old ones.
  useLayoutEffect(() => {
    if (!settings) return
    document.documentElement.dataset.theme = settings.theme
    document.documentElement.dataset.accent = settings.accent
  }, [settings?.theme, settings?.accent])

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      // A shortcut being recorded in Settings must not also run.
      if ((e.target as HTMLElement).closest?.('[data-recording]')) return
      const id = shortcutFor(e, 'global')
      if (!id) return
      const state = useApp.getState()
      e.preventDefault()
      if (id === 'palette') useApp.setState({ palette: !state.palette })
      else if (id === 'newProject') useApp.setState({ newProject: true })
      else if (id === 'toggleNav') toggleSidebar()
      else if (id === 'graph') state.go('graph')
      else if (id === 'settings') state.go('settings')
      else if (id === 'home') state.go('home')
      else if (id === 'projects') state.go('projects')
      else if (id === 'editor' && state.projectId) state.go('workspace')
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [])

  // Cards marked lit-hover follow the pointer: a spotlight under it and a slight tilt toward it.
  useEffect(() => {
    let current: HTMLElement | null = null
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const move = (e: PointerEvent) => {
      const el = (e.target as HTMLElement).closest?.<HTMLElement>('.lit-hover') ?? null
      if (current && current !== el) { current.style.setProperty('--rx', '0deg'); current.style.setProperty('--ry', '0deg') }
      current = el
      if (!el) return
      const r = el.getBoundingClientRect()
      const x = e.clientX - r.left, y = e.clientY - r.top
      el.style.setProperty('--mx', `${x}px`); el.style.setProperty('--my', `${y}px`)
      el.style.setProperty('--px', `${(x / r.width) * 100}%`); el.style.setProperty('--py', `${(y / r.height) * 100}%`)
      if (!still) {
        el.style.setProperty('--ry', `${((x / r.width) - 0.5) * 7}deg`)
        el.style.setProperty('--rx', `${(0.5 - (y / r.height)) * 7}deg`)
      }
    }
    window.addEventListener('pointermove', move, { passive: true })
    return () => window.removeEventListener('pointermove', move)
  }, [])

  if (!settings) return <Spinner label="Opening Made Studio" />
  return (
    <div className="flex h-full flex-col">
      {/* The sky is for Home. Behind other pages it is dimmed so text stays readable, and the editor sits on
          flat neutral grey so it never tints the footage being judged (and costs no GPU). */}
      {page !== 'workspace' && <Aurora theme={settings.theme} accent={settings.accent} />}
      {page !== 'home' && <div aria-hidden data-testid="backdrop" data-flat={page === 'workspace'} className="pointer-events-none fixed inset-0 -z-10"
        style={{ background: page === 'workspace' ? 'var(--chrome)' : 'color-mix(in oklab, var(--chrome) 62%, transparent)' }} />}
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main style={{ animationDelay: `${Math.max(0, 1250 - performance.now())}ms` }} className={cx('app-in min-w-0 flex-1 overflow-hidden', page === 'workspace' && 'mr-2 mb-2')}>
            <Boundary page={page}>
              <Suspense fallback={<Spinner label="Opening" />}>
              <div key={page} className="h-full">
              {page === 'home' && <Home />}
              {page === 'graph' && <GraphView />}
              {page === 'projects' && <Projects />}
              {page === 'workspace' && (projectId ? <Workspace key={projectId} projectId={projectId} /> : <Projects />)}
              {page === 'assets' && <AssetsPage />}
              {page === 'renders' && <Renders />}
              {page === 'settings' && <SettingsPage />}
              {page === 'templates' && <Templates />}
              {page === 'clients' && <Clients />}
              {page === 'opportunities' && <Opportunities />}
              {page === 'outreach' && <Outreach />}
              {page === 'portfolio' && <Portfolio />}
              {page === 'finances' && <Finances />}
              {page === 'editors' && <EditorsPage />}
              {page === 'styles' && <Styles />}
              </div>
              </Suspense>
            </Boundary>
        </main>
      </div>
      <CommandMenu />
      <NewProject />
      <EditorsDialog />
      {settings.businessTools && <BusinessDialogs />}
      <Welcome />
    </div>
  )
}

installTransitions()

/**
 * Bottom centre keeps toasts off the agent composer elsewhere; in the editor they would cover the timeline,
 * so there they sit at the top, just under the project header.
 */
function Toasts() {
  const editing = useApp((s) => s.page === 'workspace')
  return <Toaster position={editing ? 'top-center' : 'bottom-center'} visibleToasts={3} offset={editing ? 96 : 16} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Tooltip.Provider delay={450} closeDelay={0}>
      <App />
      <Intro />
      <Fx />
      <Toasts />
    </Tooltip.Provider>
  </StrictMode>
)
