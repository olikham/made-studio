import { Component, lazy, StrictMode, Suspense, useEffect, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Tooltip } from '@base-ui/react/tooltip'
import { Toaster } from 'sonner'
import '@hyperframes/player'
import './styles.css'
import { api, attempt, shortcutFor, useApp } from './lib'
import { Button, Spinner } from './ui'
import { CommandMenu, Explorer, LinkedPanel, Ribbon, StatusBar, TabBar, TitleBar, toggleExplorer, toggleLinked, useExplorerShown } from './shell'
import { GraphView } from './graph'
import { Home } from './pages/home'
import { Projects } from './pages/projects'
import { NewProject } from './pages/new-project'
import { AssetsPage } from './pages/assets'
import { Workspace } from './workspace'
import { EditorsDialog } from './editors'
import { Clients } from './pages/clients'
import { BusinessDialogs } from './pages/money'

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

class Boundary extends Component<{ children: ReactNode; page: string }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidUpdate(previous: { page: string }) { if (previous.page !== this.props.page && this.state.error) this.setState({ error: null }) }
  render() {
    if (!this.state.error) return this.props.children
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
  const { page, projectId, settings, linkedOpen } = useApp()
  const explorer = useExplorerShown()

  useEffect(() => {
    const app = useApp.getState()
    void attempt(async () => useApp.setState({ settings: await api('settings.get') }), 'Could not load settings')
    void app.loadProjects()
    void app.loadRenders()
    void app.loadAgents()
    void app.loadEditors()
    return window.studio.onEvent((event) => {
      if (event.type === 'render') useApp.getState().upsertRender(event.job)
      if (event.type === 'project-changed') void useApp.getState().loadProjects()
      if (event.type === 'editors-changed') void useApp.getState().loadEditors()
    })
  }, [])

  useEffect(() => {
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
      else if (id === 'toggleNav') toggleExplorer()
      else if (id === 'toggleLinked') toggleLinked()
      else if (id === 'graph') state.go('graph')
      else if (id === 'newTab') state.go('home', undefined, { newTab: true })
      else if (id === 'settings') state.go('settings')
      else if (id === 'home') state.go('home')
      else if (id === 'projects') state.go('projects')
      else if (id === 'editor' && state.projectId) state.go('workspace')
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [])

  if (!settings) return <Spinner label="Opening Made Studio" />
  return (
    <div className="flex h-full flex-col">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Ribbon />
        {explorer && <Explorer />}
        <div className="flex min-w-0 flex-1 flex-col border-t border-l border-line">
          <TabBar />
          <main className="min-h-0 flex-1">
            <Boundary page={page}>
              <Suspense fallback={<Spinner label="Opening" />}>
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
              </Suspense>
            </Boundary>
          </main>
        </div>
        {linkedOpen && page !== 'workspace' && <LinkedPanel />}
      </div>
      <StatusBar />
      <CommandMenu />
      <NewProject />
      <EditorsDialog />
      <BusinessDialogs />
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Tooltip.Provider delay={450} closeDelay={0}>
      <App />
      {/* Bottom centre keeps toasts off the agent composer, which sits bottom right in the editor. */}
      <Toaster position="bottom-center" visibleToasts={3} offset={16} />
    </Tooltip.Provider>
  </StrictMode>
)
