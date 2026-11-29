import { create } from 'zustand'
import type { HyperframesPlayer } from '@hyperframes/player'
import type { AgentEvent, AgentSession, Checkpoint, Marker, Project, ProjectDetail, StudioEvent, Timeline, ValidationReport } from '@shared/types'
import { api, attempt, useApp } from '../lib'

/** The live player element. Kept outside React state: it is read every animation frame. */
export const player: { current: HyperframesPlayer | null } = { current: null }

interface Workspace {
  projectId: string
  busy: ProjectDetail['busy']
  urls: { playerUrl: string; studioUrl: string } | null
  previewError: string | null
  version: number
  ready: boolean
  duration: number
  time: number
  playing: boolean
  rate: number
  loop: boolean
  range: [number, number] | null
  timeline: Timeline | null
  timelineError: string | null
  markers: Marker[]
  checkpoints: Checkpoint[]
  sessions: AgentSession[] | null
  validation: ValidationReport | null
  checking: boolean
  attachments: { relPath: string; url: string | null }[]
  draft: string
  open(projectId: string): Promise<void>
  startPreview(): Promise<void>
  refresh(): Promise<void>
  loadHistory(): Promise<void>
  check(): Promise<void>
  onEvent(event: StudioEvent): void
  attach(file: { relPath: string; url: string | null }): void
}

const initial = {
  busy: null, urls: null, previewError: null, version: 0, ready: false, duration: 0, time: 0, playing: false, rate: 1, loop: false,
  range: null, timeline: null, timelineError: null, markers: [], checkpoints: [], sessions: null, validation: null, checking: false,
  attachments: [], draft: ''
}

/** Replace a streaming event that has the same id, otherwise append. */
function merge(events: AgentEvent[], next: AgentEvent): AgentEvent[] {
  if ('id' in next) {
    const index = events.findIndex((e) => 'id' in e && e.id === next.id && e.t === next.t)
    if (index >= 0) return events.map((e, i) => (i === index ? next : e))
  }
  return [...events, next]
}

export const useWork = create<Workspace>((set, get) => ({
  projectId: '',
  ...initial,
  async open(projectId) {
    set({ ...initial, projectId, draft: sessionStorage.getItem(`draft:${projectId}`) ?? '' })
    const detail = await attempt(() => api('projects.get', { id: projectId }), 'Could not open the project')
    if (!detail || get().projectId !== projectId) return
    set({ busy: detail.busy })
    void get().startPreview()
    void get().refresh()
    void get().loadHistory()
  },
  async startPreview() {
    const { projectId } = get()
    set({ previewError: null, urls: null, ready: false })
    try {
      const urls = await api('preview.start', { projectId })
      if (get().projectId === projectId) set({ urls })
    } catch (error) {
      if (get().projectId === projectId) set({ previewError: (error as Error).message })
    }
  },
  async refresh() {
    const { projectId } = get()
    const current = () => get().projectId === projectId
    void api('markers.list', { projectId }).then((markers) => current() && set({ markers }))
    void api('checkpoints.list', { projectId }).then((checkpoints) => current() && set({ checkpoints }), () => {})
    try {
      const timeline = await api('timeline.get', { projectId })
      if (current()) set({ timeline, timelineError: null, duration: get().duration || timeline.duration })
    } catch (error) {
      if (current()) set({ timeline: null, timelineError: (error as Error).message })
    }
  },
  async loadHistory() {
    const { projectId } = get()
    const sessions = await attempt(() => api('agent.history', { projectId }), 'Could not load the conversation')
    if (get().projectId === projectId) set({ sessions: sessions ?? [] })
  },
  async check() {
    const { projectId } = get()
    set({ checking: true })
    const validation = await attempt(() => api('validate.run', { projectId }), 'Validation could not run')
    if (get().projectId === projectId) set({ checking: false, validation: validation ?? null })
  },
  onEvent(event) {
    const { projectId, sessions } = get()
    if (event.type === 'render') return
    if (event.projectId !== projectId) return
    if (event.type === 'busy') set({ busy: event.busy })
    if (event.type === 'project-changed') {
      // Reload the player so it shows the new files, keeping the playhead where it was.
      set({ version: get().version + 1, ready: false, validation: null })
      void get().refresh()
      void useApp.getState().loadProjects()
    }
    if (event.type === 'agent') {
      const list = sessions ?? []
      if (!list.some((s) => s.id === event.sessionId)) {
        void get().loadHistory()
        return
      }
      set({ sessions: list.map((s) => s.id !== event.sessionId ? s : {
        ...s, events: merge(s.events, event.event),
        ...(event.event.t === 'end' ? { status: event.event.status, durationMs: event.event.durationMs } : {})
      }) })
      if (event.event.t === 'files') set({ sessions: get().sessions!.map((s) => s.id === event.sessionId && event.event.t === 'files' ? { ...s, beforeSha: event.event.before, afterSha: event.event.after } : s) })
    }
  },
  attach(file) {
    if (!get().attachments.some((a) => a.relPath === file.relPath)) set({ attachments: [...get().attachments, file].slice(-8) })
  }
}))

export const currentProject = (): Project | undefined => useApp.getState().projects.find((p) => p.id === useWork.getState().projectId)
const fps = () => currentProject()?.fps ?? 30

export function seek(time: number) {
  const { duration } = useWork.getState()
  const t = Math.min(Math.max(0, time), Math.max(0, duration - 1 / fps() / 2))
  player.current?.seek(t)
  useWork.setState({ time: t, playing: false })
}
export const step = (frames: number) => seek((Math.round((player.current?.currentTime ?? useWork.getState().time) * fps()) + frames) / fps())
export function toggle() {
  const p = player.current
  if (!p || !useWork.getState().ready) return
  if (p.paused) p.play()
  else p.pause()
}
export function setRate(rate: number) {
  if (player.current) player.current.playbackRate = rate
  useWork.setState({ rate })
}
export async function addMarker() {
  const { projectId, markers } = useWork.getState()
  const time = player.current?.currentTime ?? useWork.getState().time
  const marker = await attempt(() => api('markers.add', { projectId, time, label: `Marker ${markers.length + 1}` }))
  if (marker) useWork.setState({ markers: [...useWork.getState().markers, marker].sort((a, b) => a.time - b.time) })
}
export function mark(edge: 'in' | 'out') {
  const { range, duration } = useWork.getState()
  const t = player.current?.currentTime ?? useWork.getState().time
  const next: [number, number] = edge === 'in' ? [t, range && range[1] > t ? range[1] : duration] : [range && range[0] < t ? range[0] : 0, t]
  if (next[1] - next[0] > 0.01) useWork.setState({ range: next })
}
