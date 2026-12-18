import { create } from 'zustand'
import { MAX_ATTACHMENTS, MAX_FOLDERS, addAttachment, addFolder, type AttachedFolder } from '@shared/attachments'
import type { BeatMap } from '@shared/beats'
import type { Api, RoleId } from '@shared/types'
import { toast } from 'sonner'
import type { HyperframesPlayer } from '@hyperframes/player'
import { mergeEvent, type AgentSession, type Checkpoint, type Marker, type Project, type ProjectDetail, type StudioEvent, type Timeline, type ValidationReport } from '@shared/types'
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
  /** Beats of the music track in film time; null without music. */
  beats: BeatMap | null
  checkpoints: Checkpoint[]
  sessions: AgentSession[] | null
  validation: ValidationReport | null
  checking: boolean
  attachments: { relPath: string; url: string | null }[]
  folders: AttachedFolder[]
  draft: string
  /** The footage log: transcripts, shots and overview sheets of the imported clips. */
  footage: Api['footage.get'][1] | null
  open(projectId: string): Promise<void>
  startPreview(): Promise<void>
  refresh(): Promise<void>
  loadHistory(): Promise<void>
  check(): Promise<void>
  onEvent(event: StudioEvent): void
  attach(file: { relPath: string; url: string | null }): void
  attachFolder(folder: AttachedFolder): void
}

const initial = {
  busy: null, urls: null, previewError: null, version: 0, ready: false, duration: 0, time: 0, playing: false, rate: 1, loop: false,
  range: null, timeline: null, timelineError: null, markers: [], beats: null, checkpoints: [], sessions: null, validation: null, checking: false,
  attachments: [], folders: [], draft: '', footage: null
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
    // Footage imported before logging existed (or while the app was closed) is logged once the project opens.
    void api('footage.get', { projectId }).then((footage) => {
      if (get().projectId === projectId && footage.pending > 0 && !footage.running) void api('footage.log', { projectId }).catch(() => null)
    }, () => {})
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
    // Measured in the background after the timeline; a project without music simply has none.
    void api('beats.get', { projectId }).then((beats) => current() && set({ beats }), () => current() && set({ beats: null }))
    void api('checkpoints.list', { projectId }).then((checkpoints) => current() && set({ checkpoints }), () => {})
    void api('footage.get', { projectId }).then((footage) => current() && set({ footage }), () => {})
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
    if (event.type === 'render' || event.type === 'signin' || event.type === 'editors-changed' || event.type === 'library-changed' || event.type === 'style-training' || event.type === 'update-ready' || event.type === 'parts-changed' || event.type === 'parts-progress' || event.type === 'compose-changed') return
    if (event.projectId !== projectId) return
    if (event.type === 'busy') set({ busy: event.busy })
    if (event.type === 'footage') void api('footage.get', { projectId }).then((footage) => get().projectId === projectId && set({ footage: { ...footage, running: event.running || footage.running } }), () => {})
    if (event.type === 'project-changed') {
      // Reload the player so it shows the new files, keeping the playhead where it was.
      set({ version: get().version + 1, ready: false, validation: null })
      resetUndo()
      window.dispatchEvent(new CustomEvent('studio:project-files', { detail: projectId }))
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
        ...s, events: mergeEvent(s.events, event.event),
        ...(event.event.t === 'end' ? { status: event.event.status, durationMs: event.event.durationMs } : {})
      }) })
      if (event.event.t === 'files') set({ sessions: get().sessions!.map((s) => s.id === event.sessionId && event.event.t === 'files' ? { ...s, beforeSha: event.event.before, afterSha: event.event.after } : s) })
    }
  },
  attach(file) {
    const { attachments } = get()
    const next = addAttachment(attachments, file)
    if (next !== attachments) set({ attachments: next })
    else if (!attachments.some((a) => a.relPath === file.relPath)) toast.warning(`Only ${MAX_ATTACHMENTS} files fit on one instruction`, { id: 'attach-limit', description: 'Attach the folder instead to send them all.' })
  },
  attachFolder(folder) {
    const { folders } = get()
    const next = addFolder(folders, folder)
    if (next !== folders) set({ folders: next })
    else toast.warning(`Only ${MAX_FOLDERS} folders fit on one instruction`, { id: 'attach-limit' })
  }
}))

export const currentProject = (): Project | undefined => useApp.getState().projects.find((p) => p.id === useWork.getState().projectId)
const fps = () => currentProject()?.fps ?? 30

/** The last seek we asked for. The frame reports positions late, so rapid steps must build on this. */
let sought = { time: 0, at: 0 }
const settling = () => performance.now() - sought.at < 600

/** False for a stale position reported while a paused seek is still settling. */
export const trustTime = (time: number) => !(player.current?.paused && settling() && Math.abs(time - sought.time) > 0.5 / fps())

/** The playhead as the user sees it. */
export const now = () => {
  const p = player.current
  if (p && !p.paused) return p.currentTime
  return settling() ? sought.time : useWork.getState().time
}

export function seek(time: number) {
  const { duration } = useWork.getState()
  const t = Math.min(Math.max(0, time), Math.max(0, duration - 1 / fps() / 2))
  sought = { time: t, at: performance.now() }
  player.current?.seek(t)
  useWork.setState({ time: t, playing: false })
}
export const step = (frames: number) => seek((Math.round(now() * fps()) + frames) / fps())
/** Choosing a scene shows its best moment; playing from there starts at the scene's beginning. */
export const peek: { current: { at: number; from: number } | null } = { current: null }
export function toggle() {
  const p = player.current
  if (!p || !useWork.getState().ready) return
  if (p.paused && peek.current && Math.abs(now() - peek.current.at) < 0.02) p.seek(peek.current.from)
  peek.current = null
  sought = { time: 0, at: 0 }
  if (p.paused) p.play()
  else p.pause()
}
export function setRate(rate: number) {
  if (player.current) player.current.playbackRate = rate
  useWork.setState({ rate })
}
export async function addMarker() {
  const { projectId, markers } = useWork.getState()
  const time = now()
  const marker = await attempt(() => api('markers.add', { projectId, time, label: `Marker ${markers.length + 1}` }))
  if (marker) useWork.setState({ markers: [...useWork.getState().markers, marker].sort((a, b) => a.time - b.time) })
}
export function mark(edge: 'in' | 'out') {
  const { range, duration } = useWork.getState()
  const t = now()
  const next: [number, number] = edge === 'in' ? [t, range && range[1] > t ? range[1] : duration] : [range && range[0] < t ? range[0] : 0, t]
  if (next[1] - next[0] > 0.01) useWork.setState({ range: next })
}

// An instruction prepared elsewhere (templates, storyboard, QA) for the project that is open.
window.addEventListener('studio:draft', (e) => {
  const { projectId, text } = (e as CustomEvent<{ projectId: string; text: string }>).detail
  if (useWork.getState().projectId === projectId) useWork.setState({ draft: text })
})

/** Puts an instruction in the composer (and optionally a role and a range) and moves focus there. */
/** The brief waiting for a new version's editor, picked up by the editor panel when the version opens (W2). */
export const VERSION_BRIEF = (projectId: string) => `version-brief:${projectId}`

export function compose(text: string, o: { role?: RoleId; range?: [number, number] | null } = {}) {
  useWork.setState({ draft: text, ...(o.range !== undefined ? { range: o.range } : {}) })
  if (o.role) { localStorage.setItem('role', o.role); window.dispatchEvent(new CustomEvent('studio:role', { detail: o.role })) }
  window.dispatchEvent(new Event('studio:compose'))
}

/**
 * Undo and redo walk the project's checkpoints. The list is frozen at the first undo, so redo can go
 * back up it; any new change (an edit, a run) starts a fresh history.
 */
let undo: { list: { sha: string; label: string }[]; at: number; projectId: string } | null = null
let walking = false
export const resetUndo = () => { if (!walking) undo = null }

export async function stepHistory(direction: -1 | 1) {
  const { projectId, busy } = useWork.getState()
  if (busy || walking) return
  if (!undo || undo.projectId !== projectId) {
    // Read the history fresh: checkpoints saved outside this window (a hand edit, another tool) count too.
    const checkpoints = await attempt(() => api('checkpoints.list', { projectId }), 'Could not read the history')
    if (!checkpoints) return
    // Restores add their own bookkeeping commits; only real states are steps.
    const list = checkpoints.filter((c) => c.label !== 'Before restore' && !c.label.startsWith('Restored:'))
    if (checkpoints[0] && !list.some((c) => c.sha === checkpoints[0].sha)) list.unshift(checkpoints[0])
    undo = { list, at: 0, projectId }
  }
  const next = undo.at + (direction === -1 ? 1 : -1)
  const target = undo.list[next]
  if (!target) return void toast(direction === -1 ? 'Nothing earlier to undo' : 'Nothing to redo')
  walking = true
  try {
    const done = await attempt(() => api('checkpoints.restore', { projectId, sha: target.sha }).then(() => true), direction === -1 ? 'Undo failed' : 'Redo failed')
    if (!done) return
    const left = undo.list[undo.at]
    undo.at = next
    toast(direction === -1 ? `Undone: ${left.label}` : `Redone: ${target.label}`, {
      description: 'Ctrl+Z undoes, Ctrl+Shift+Z redoes. Every state stays in Revisions.',
      action: direction === -1 ? { label: 'Redo', onClick: () => void stepHistory(1) } : undefined
    })
  } finally { setTimeout(() => { walking = false }, 1500) }
}
