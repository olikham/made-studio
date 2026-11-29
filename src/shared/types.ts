/** Types shared by the main process, preload and renderer. */

export const PROJECT_STATUSES = [
  'brief', 'planning', 'generating', 'editing', 'internal-review',
  'client-review', 'revisions', 'approved', 'delivered', 'archived'
] as const
export type ProjectStatus = (typeof PROJECT_STATUSES)[number]

export const STATUS_LABELS: Record<ProjectStatus, string> = {
  brief: 'Brief received', planning: 'Planning', generating: 'Generating', editing: 'Editing',
  'internal-review': 'Internal review', 'client-review': 'Client review', revisions: 'Revisions',
  approved: 'Approved', delivered: 'Delivered', archived: 'Archived'
}

export const FORMATS = {
  'tiktok': { label: 'TikTok', width: 1080, height: 1920 },
  'reels': { label: 'Instagram Reels', width: 1080, height: 1920 },
  'shorts': { label: 'YouTube Shorts', width: 1080, height: 1920 },
  'youtube': { label: 'YouTube', width: 1920, height: 1080 },
  'youtube-4k': { label: 'YouTube 4K', width: 3840, height: 2160 },
  'square': { label: 'Square social', width: 1080, height: 1080 },
  'custom': { label: 'Custom', width: 1920, height: 1080 }
} as const
export type FormatId = keyof typeof FORMATS

export interface ProjectInput {
  name: string
  client: string
  type: string
  description: string
  brief: string
  direction: string
  brand: string
  platform: FormatId
  width: number
  height: number
  fps: number
  duration: number
  deadline: string
  price: number
}

export interface Project extends ProjectInput {
  id: string
  dir: string
  status: ProjectStatus
  createdAt: string
  updatedAt: string
}

export type AssetKind = 'video' | 'image' | 'audio' | 'font' | 'document' | 'other'

export interface Asset {
  id: string
  projectId: string
  name: string
  kind: AssetKind
  /** Path relative to the project folder, forward slashes. */
  relPath: string
  sourcePath: string
  size: number
  width: number | null
  height: number | null
  duration: number | null
  fingerprint: string
  favourite: boolean
  licence: string
  createdAt: string
  missing: boolean
  thumbUrl: string | null
  url: string | null
}

export interface TimelineClip {
  id: string
  label: string
  tag: string
  kind: string
  start: number
  end: number
  file: string
  trackIndex: number
  src: string | null
  ref: string | null
  nested: boolean
  warnings: string[]
}
export interface TimelineTrack { kind: string; clips: TimelineClip[] }
export interface Timeline { duration: number; tracks: TimelineTrack[] }

export interface Marker { id: string; projectId: string; time: number; label: string }

export interface Finding {
  severity: 'error' | 'warning' | 'info'
  category: string
  code: string
  message: string
  time: number | null
  selector: string | null
  file: string | null
  fix: string | null
}
export interface ValidationReport {
  ok: boolean
  errorCount: number
  warningCount: number
  findings: Finding[]
  ranAt: string
  /** Set when the validator itself could not run. */
  failure: string | null
}

export interface Checkpoint { sha: string; label: string; createdAt: string; current: boolean }

export type AgentId = 'claude' | 'codex' | 'manual'

export const ROLES = {
  editor: { label: 'Video editor', brief: 'Edit pacing, structure and timing. Keep changes tight and intentional.' },
  director: { label: 'Creative director', brief: 'Decide the creative direction first: hook, hierarchy, motion principles, palette and pacing. Record decisions in studio/NOTES.md.' },
  scriptwriter: { label: 'Scriptwriter', brief: 'Write or refine on-screen copy and voiceover scripts. Save scripts under studio/.' },
  storyboard: { label: 'Storyboard artist', brief: 'Write a scene-by-scene storyboard to studio/STORYBOARD.md (start, end, dialogue, visuals, animation, sound, transition, assets). Do not build the composition unless asked.' },
  motion: { label: 'Motion designer', brief: 'Build premium motion graphics: confident easing, clear hierarchy, no filler effects.' },
  sound: { label: 'Sound designer', brief: 'Improve audio: placement, levels, synchronisation with visible actions. Use only assets present in the project or licensed registry items.' },
  qa: { label: 'QA reviewer', brief: 'Review only. Run checks and snapshots, report problems by timestamp, and do not edit composition files.' },
  revision: { label: 'Revision specialist', brief: 'Apply exactly the requested client revision with the smallest correct change. Do not restyle anything else.' }
} as const
export type RoleId = keyof typeof ROLES

export type AgentEvent =
  | { t: 'user'; text: string; time: number | null; range: [number, number] | null; attachments: string[]; role: RoleId }
  | { t: 'status'; text: string }
  | { t: 'text'; id: string; text: string }
  | { t: 'thinking'; id: string; text: string }
  | { t: 'tool'; id: string; name: string; summary: string; status: 'running' | 'ok' | 'error' | 'denied'; output?: string }
  | { t: 'denied'; id: string; tool: string; detail: string; rule: string }
  | { t: 'files'; files: { path: string; change: string }[]; before: string; after: string }
  | { t: 'validation'; ok: boolean; errors: number; warnings: number }
  | { t: 'usage'; input: number; output: number; cached: number }
  | { t: 'limits'; windows: { label: string; used: number; resetsAt: number }[] }
  | { t: 'error'; text: string; hint?: string }
  | { t: 'log'; text: string }
  | { t: 'end'; status: 'completed' | 'failed' | 'cancelled' | 'interrupted'; durationMs: number }

/** Replace an earlier event with the same id (a tool finishing, text growing), otherwise append. */
export function mergeEvent(events: AgentEvent[], next: AgentEvent): AgentEvent[] {
  if ('id' in next) {
    const index = events.findIndex((e) => 'id' in e && e.id === next.id && e.t === next.t)
    if (index >= 0) return events.map((e, i) => (i === index ? next : e))
  }
  return [...events, next]
}

export interface AgentSession {
  id: string
  projectId: string
  agent: AgentId
  model: string
  effort: string
  role: RoleId
  prompt: string
  status: 'running' | 'completed' | 'failed' | 'cancelled' | 'interrupted'
  startedAt: string
  durationMs: number
  beforeSha: string | null
  afterSha: string | null
  events: AgentEvent[]
}

export interface AgentRequest {
  projectId: string
  agent: AgentId
  model: string
  effort: string
  role: RoleId
  text: string
  time: number | null
  range: [number, number] | null
  attachments: string[]
  /** Continue the agent's previous conversation for this project. */
  resume: boolean
}

export interface AgentInfo {
  id: AgentId
  label: string
  available: boolean
  detail: string
  models: { id: string; label: string; efforts: string[] }[]
}

export type RenderStatus = 'queued' | 'rendering' | 'completed' | 'failed' | 'cancelled' | 'interrupted'
export interface RenderSettings {
  preset: FormatId
  format: 'mp4' | 'webm' | 'mov'
  quality: 'draft' | 'looks' | 'delivery'
  fps: number
  resolution: 'native' | 'double'
  gpu: boolean
}
export interface QaItem { label: string; status: 'pass' | 'warn' | 'fail'; detail: string }
export interface RenderJob {
  id: string
  projectId: string
  projectName: string
  settings: RenderSettings
  status: RenderStatus
  progress: number
  stage: string
  output: string
  error: string | null
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  size: number | null
  qa: QaItem[]
  url: string | null
  delivered: string | null
}

export interface Settings {
  projectsRoot: string
  exportsDir: string
  claudePath: string
  codexPath: string
  defaultAgent: AgentId
  claudeModel: string
  claudeEffort: string
  codexModel: string
  codexEffort: string
  defaultFormat: FormatId
  defaultFps: number
  defaultDuration: number
  renderQuality: RenderSettings['quality']
  renderGpu: boolean
  renderConcurrency: number
  theme: 'dark' | 'light'
  accent: 'amber' | 'azure' | 'jade' | 'coral' | 'steel'
  businessName: string
  decemberProfitTarget: number
  linkLargeMedia: boolean
  notifications: boolean
  /** Providers the user has agreed may receive project content. */
  consent: { claude: boolean; codex: boolean }
}

export interface HealthCheck {
  id: string
  label: string
  status: 'ok' | 'warn' | 'fail'
  detail: string
  fix: string | null
}

export interface PromptPreset { id: string; title: string; text: string }

export interface DashboardData {
  projects: Project[]
  renders: RenderJob[]
  sessions: Omit<AgentSession, 'events'>[]
}

export interface ProjectDetail {
  project: Project
  busy: 'agent' | 'render' | 'checkpoint' | null
}

export type StudioEvent =
  | { type: 'agent'; projectId: string; sessionId: string; event: AgentEvent }
  | { type: 'busy'; projectId: string; busy: ProjectDetail['busy'] }
  | { type: 'project-changed'; projectId: string }
  | { type: 'render'; job: RenderJob }

export interface Api {
  'app.info': [void, { version: string; hyperframes: string; electron: string; dataDir: string }]
  'app.health': [void, HealthCheck[]]
  'settings.get': [void, Settings]
  'settings.set': [Partial<Settings>, Settings]
  'dialog.folder': [{ title: string }, string | null]
  'dialog.files': [{ title: string }, string[]]
  'shell.openPath': [{ path: string }, void]
  'shell.reveal': [{ path: string }, void]
  'dashboard.get': [void, DashboardData]
  'projects.list': [void, Project[]]
  'projects.get': [{ id: string }, ProjectDetail]
  'projects.create': [ProjectInput, Project]
  'projects.import': [{ dir: string }, Project]
  'projects.update': [{ id: string; patch: Partial<ProjectInput> & { status?: ProjectStatus } }, Project]
  'projects.duplicate': [{ id: string }, Project]
  'projects.remove': [{ id: string; deleteFiles: boolean }, void]
  'assets.list': [{ projectId: string | null }, Asset[]]
  'assets.import': [{ projectId: string; paths: string[] }, { added: number; skipped: string[] }]
  'assets.update': [{ id: string; favourite?: boolean; licence?: string }, void]
  'assets.remove': [{ id: string }, void]
  'assets.peaks': [{ projectId: string; src: string }, number[]]
  'preview.start': [{ projectId: string }, { playerUrl: string; studioUrl: string }]
  'timeline.get': [{ projectId: string }, Timeline]
  'validate.run': [{ projectId: string }, ValidationReport]
  'frames.capture': [{ projectId: string; time: number }, { relPath: string; url: string }]
  'frames.save': [{ projectId: string; dataUrl: string }, { relPath: string; url: string }]
  'checkpoints.list': [{ projectId: string }, Checkpoint[]]
  'checkpoints.create': [{ projectId: string; label: string }, Checkpoint | null]
  'checkpoints.restore': [{ projectId: string; sha: string }, void]
  'markers.list': [{ projectId: string }, Marker[]]
  'markers.add': [{ projectId: string; time: number; label: string }, Marker]
  'markers.remove': [{ id: string }, void]
  'agents.info': [void, AgentInfo[]]
  'agent.send': [AgentRequest, { sessionId: string }]
  'agent.stop': [{ projectId: string }, void]
  'agent.history': [{ projectId: string }, AgentSession[]]
  'agent.handoff': [AgentRequest, { prompt: string }]
  'agent.allow': [{ projectId: string; rule: string }, void]
  'presets.list': [void, PromptPreset[]]
  'presets.save': [{ title: string; text: string }, PromptPreset]
  'presets.remove': [{ id: string }, void]
  'render.enqueue': [{ projectId: string; settings: RenderSettings }, RenderJob]
  'render.list': [void, RenderJob[]]
  'render.cancel': [{ id: string }, void]
  'render.retry': [{ id: string }, RenderJob]
  'render.log': [{ id: string }, string]
  'render.deliver': [{ id: string; includeSource: boolean }, string]
}
export type Channel = keyof Api

export interface Bridge {
  invoke<C extends Channel>(channel: C, ...args: Api[C][0] extends void ? [] : [Api[C][0]]): Promise<Api[C][1]>
  onEvent(listener: (event: StudioEvent) => void): () => void
  pathForFile(file: File): string
}
