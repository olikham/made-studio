/** Types shared by the main process, preload and renderer. */
import type { ComposeOp, ComposeView, Shape, ShapesView, Spot } from './compose'
import type { PartsLibrary, PartsProgress, PartView, Piece, UploadView } from './parts'
import type { AttachedFolder, FolderFile } from './attachments'
import type { LibraryCategory, LibraryItem } from './library'
import type { Param } from './params'
import type { Analysis, FinanceSummary, InferableField, Opportunity, PortfolioPiece, Prospect, RecordKind, Reminder } from './business'
import type { Style, StylePatch, StyleVersion, TrainingProgress } from './style'
import type { LeadSuggestion, OutreachProfile } from './outreach'
import type { Proposal, RateCard } from './proposals'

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
  /** The client record this project belongs to; '' for a name typed by hand. */
  clientId: string
  /** The saved editing style the editors follow; '' for none. */
  styleId: string
  /** The original this is a platform version of (W2); '' for an original. */
  versionOf?: string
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
  tags: string[]
  collections: string[]
  /** Project files that reference this asset; null when usage was not computed. */
  usedIn: string[] | null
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
  /** The element's id, when it has one. */
  elementId: string | null
  /** Start relative to its parent composition (what `data-start` holds). */
  localStart: number
  /** True when its start and length are plain `data-start`/`data-duration` values Made Studio can rewrite. */
  editable: boolean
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
/** Roles that change the composition (video edits, which go to Claude). */
export const EDIT_ROLES: RoleId[] = ['editor', 'motion', 'sound', 'revision']
export type RoleId = keyof typeof ROLES

export type AgentEvent =
  | { t: 'user'; text: string; time: number | null; range: [number, number] | null; attachments: string[]; folders?: AttachedFolder[]; role: RoleId }
  | { t: 'status'; text: string }
  | { t: 'text'; id: string; text: string }
  | { t: 'thinking'; id: string; text: string }
  | { t: 'tool'; id: string; name: string; summary: string; status: 'running' | 'ok' | 'error' | 'denied'; output?: string }
  | { t: 'denied'; id: string; tool: string; detail: string; rule: string }
  | { t: 'files'; files: { path: string; change: string }[]; before: string; after: string }
  | { t: 'validation'; ok: boolean; errors: number; warnings: number }
  /** Frames Made Studio took after an edit; round 2 is after the automatic review round. */
  | { t: 'review'; round: number; images: string[]; reviewedByEditor: boolean; sent?: boolean; error?: string; checkErrors?: number; /** How much the edit moves beside its calmest reference. */ motion?: { move: number; low: number; weak: boolean } }
  | { t: 'usage'; input: number; output: number; cached: number }
  | { t: 'limits'; windows: { label: string; used: number; resetsAt: number; key?: string }[] }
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
  editorId: string | null
  prompt: string
  status: 'running' | 'completed' | 'failed' | 'cancelled' | 'interrupted'
  startedAt: string
  durationMs: number
  beforeSha: string | null
  afterSha: string | null
  events: AgentEvent[]
}

/** What an import did. `sources` follows the chosen paths: the project copy of each, including files it already had. */
export interface ImportResult {
  added: number
  skipped: string[]
  sources: { folder: string | null; files: FolderFile[] }[]
}

export interface AgentRequest {
  projectId: string
  agent: AgentId
  /** The signed-in account to run as. Required for Claude and Codex. */
  editorId: string | null
  model: string
  effort: string
  role: RoleId
  text: string
  time: number | null
  range: [number, number] | null
  attachments: string[]
  /** Whole folders, already copied into the project. */
  folders?: AttachedFolder[]
  /** Continue the agent's previous conversation for this project. */
  resume: boolean
  /** A review round you asked for (Send back to fix): no automatic round follows it. */
  review?: boolean
}

export interface AgentInfo {
  id: AgentId
  label: string
  available: boolean
  detail: string
  models: { id: string; label: string; efforts: string[] }[]
}

export type Provider = 'claude' | 'codex'
export const PROVIDER_LABEL: Record<Provider, string> = { claude: 'Claude', codex: 'ChatGPT · Codex' }

/**
 * One signed-in account that can edit videos. Each editor has its own CLI home folder, so any
 * number of Claude and ChatGPT accounts can be signed in at the same time. `managed: false` means
 * the editor uses this computer's normal CLI sign-in (~/.claude or ~/.codex).
 */
export interface Editor {
  id: string
  provider: Provider
  name: string
  managed: boolean
  model: string
  effort: string
  role: RoleId
  createdAt: string
  /** Filled by editors.list: the live sign-in state. */
  signedIn: boolean
  detail: string
  account: string | null
  /** Projects this editor is working on right now. */
  working: string[]
  /** The account's plan limits as last seen. */
  usage: EditorUsage
}

/** One plan-limit window. `used` is a fraction (0–1); `resetsAt` is in Unix seconds. */
export interface UsageWindow { used: number; resetsAt: number | null }
export type UsageSource = 'live' | 'edit' | 'check'
export interface EditorUsage {
  fiveHour: UsageWindow | null
  week: UsageWindow | null
  /** When these figures were read (ISO), or null if never. */
  checkedAt: string | null
  /** live: asked the provider directly; edit: reported during an edit; check: a tiny test prompt. */
  source: UsageSource | null
  plan: string | null
  account: string | null
}
export interface EditorInput { provider: Provider; name: string; managed: boolean; model?: string; effort?: string; role?: RoleId }

/** A browser a ChatGPT sign-in can open in. */
export interface BrowserChoice { id: string; name: string; isDefault: boolean }

export type SignInState =
  | { stage: 'starting' }
  /** A private sign-in window is open on this URL. */
  | { stage: 'window'; url: string }
  /** ChatGPT: the sign-in page was opened in the browser called `name`. */
  | { stage: 'browser'; name: string }
  | { stage: 'done'; account: string | null }
  | { stage: 'failed'; error: string }
  | { stage: 'cancelled' }

export interface Template {
  id: string
  name: string
  description: string
  tags: string[]
  width: number
  height: number
  fps: number
  duration: number
  platform: FormatId
  files: number
  size: number
  createdAt: string
  source: string
  thumbUrl: string | null
  category: string
  /** Goes up by one each time the template's details or parameters change. */
  version: number
  lastUsedAt: string | null
  /** Media the compositions refer to that the template does not include. */
  requiredAssets: string[]
  /** Values a new video can set when it starts from this template. */
  params: TemplateParam[]
  /** One of Made Studio's own starter templates (seeded once; removing it does not bring it back). */
  bundled?: boolean
}
export type TemplateParam = Param & { enabled: boolean }

export interface LibraryComponent {
  id: string
  name: string
  description: string
  tags: string[]
  file: string
  assets: string[]
  width: number | null
  height: number | null
  duration: number | null
  createdAt: string
  source: string
}

export interface RegistryItem {
  name: string
  type: 'block' | 'component'
  title: string
  description: string
  tags: string[]
  width: number | null
  height: number | null
  duration: number | null
}

export const SCENE_FIELDS = ['dialogue', 'visuals', 'animation', 'sound', 'transition', 'assets', 'notes'] as const
export type SceneField = (typeof SCENE_FIELDS)[number]
export const SCENE_STATUSES = ['planned', 'built', 'approved'] as const
export type SceneStatus = (typeof SCENE_STATUSES)[number]
export interface Scene extends Record<SceneField, string> {
  id: string
  title: string
  start: number
  end: number
  status: SceneStatus
}
export interface Storyboard { exists: boolean; title: string; intro: string; scenes: Scene[]; updatedAt: string | null }

export interface QaIssue { id: string; text: string; time: number | null; end: number | null; done: boolean; source: string }
export const QA_MANUAL = [
  'Hook lands in the first second', 'Spelling and on-screen copy are correct', 'Brand colours, fonts and logo are correct',
  'Text sits inside platform safe areas', 'Audio levels are even and synchronised', 'Pacing holds to the end card'
] as const
export interface QaState {
  issues: QaIssue[]
  manual: { item: string; status: 'pass' | 'fail' | 'open'; note: string }[]
  validation: { ok: boolean; errors: number; warnings: number; ranAt: string } | null
  render: { status: string; failed: number; warned: number; at: string; items: QaItem[] } | null
  missingAssets: number
  scenesOpen: number
  signedOff: string | null
  /** Client revision rounds recorded by pasting their notes. */
  rounds: number
}

export interface Collection { id: string; name: string; count: number }

export type RenderStatus = 'queued' | 'rendering' | 'completed' | 'failed' | 'cancelled' | 'interrupted'
export interface RenderSettings {
  preset: FormatId
  format: 'mp4' | 'webm' | 'mov'
  quality: 'draft' | 'looks' | 'delivery'
  fps: number
  resolution: 'native' | 'double'
  gpu: boolean
  /** Bring the mix to the platform loudness after rendering. Defaults to on for delivery quality. */
  loudness?: 'off' | 'platform'
  /** A named hook variant rendered instead of the current files (W3). */
  variant?: 'hook-a' | 'hook-b' | 'hook-c'
  /** Another shape of a video composed from scenes. */
  shape?: Shape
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
  /** When it was last delivered (W6). */
  deliveredAt?: string | null
  /** The chosen cover image beside the render (full size PNG), when one was picked. */
  cover?: string | null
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
  /** Clients, leads, proposals, invoices and money. Off hides all of it and deletes none of it. */
  businessTools: boolean
  /** The user's name or studio, on delivery notes, review pages and invoices. Empty shows no name. */
  businessName: string
  /** The name question was answered or skipped. */
  nameAsked: boolean
  decemberProfitTarget: number
  monthlyProfitGoal: number
  monthlyRevenueGoal: number
  rates: Record<string, number>
  weeklyHours: number
  defaultJobHours: number
  businessEmail: string
  businessWebsite: string
  /** Printed on invoices. */
  businessAddress: string
  paymentDetails: string
  invoiceFooter: string
  sheetsUrl: string
  /** Who you target, what you offer and the weekly outreach goal. */
  outreach: OutreachProfile
  /** Standard packages and terms that new proposals start from. */
  rateCard: RateCard
  linkLargeMedia: boolean
  /** Notify when a render finishes. */
  notifications: boolean
  /** Notify when an editor finishes while Made Studio is in the background. */
  notifyAgents: boolean
  notifyReminders: boolean
  automation: Automation
  backupKeep: number
  shortcuts: Record<string, string>
  remindedOn: Record<string, string>
  /** The app-wide asset library: fonts, reference videos, music and more, filed by category. */
  libraryDir: string
  /** Where archived projects go as one zip each (W4). */
  archiveDir: string
  defaultEditor: string
  /** The editor last chosen for each action, by the names in routing.ts. */
  editorFor: Record<string, string>
  /** Providers the user has agreed may receive project content. */
  consent: { claude: boolean; codex: boolean }
  /** The user's own skills (from ~/.claude/skills) that editors follow. Null until chosen: skills written for HyperFrames. */
  houseSkills: string[] | null
}

/** One of the user's own skills, as offered to editors. */
export interface HouseSkill {
  name: string; description: string; video: boolean; on: boolean
  /** Builds in After Effects or Premiere, which this studio does not have. */
  adobe: boolean
  /** Ships with Made Studio (resources/skills). */
  bundled: boolean
}

/** An image or clip in studio/references that shows the look the user wants. */
export interface Reference {
  name: string; kind: 'image' | 'video' | 'other'; url: string; addedAt: number
  /** Identifies the file by its content, the same way library items are. */
  fingerprint?: string
}

export interface Automation {
  /** Run hyperframes check after an editor changes the composition. */
  checkAfterEdit: boolean
  /** Queue a draft render after an edit that passes the check. */
  draftRender: boolean
  /** Write studio/BRIEF.md when a video is made, and keep it in step until someone edits it. */
  briefFile: boolean
  /** Daily desktop reminders for deadlines, unpaid invoices and follow-ups. */
  reminders: boolean
  /** Send the review frames back once when an editor skipped its own review (always for ChatGPT). */
  reviewRound: boolean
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

/** How far a video has come along the path from brief to delivery, from the files in studio/. */
export interface StudioProgress { analysis: boolean; direction: boolean; storyboard: boolean; reviewed: boolean; openIssues: number; /** Captions drawn on the video (W1). */ captions?: boolean }

export type StudioEvent =
  | { type: 'agent'; projectId: string; sessionId: string; event: AgentEvent }
  | { type: 'busy'; projectId: string; busy: ProjectDetail['busy'] }
  | { type: 'project-changed'; projectId: string }
  | { type: 'render'; job: RenderJob }
  | { type: 'signin'; editorId: string; state: SignInState }
  | { type: 'editors-changed' }
  | { type: 'library-changed' }
  /** A newer build of Made Studio is on disk; sent on every check until the restart. */
  | { type: 'update-ready' }
  /** The footage log of a project started or finished. */
  | { type: 'footage'; projectId: string; running: boolean }
  /** How a style's training is going; null progress when it is over, with how it ended or what went wrong. */
  | { type: 'style-training'; styleId: string; progress: TrainingProgress | null; outcome?: 'questions' | 'review' | 'ready' | 'same'; error?: string }
  /** A part, a reference, a category or the queue changed on disk. */
  | { type: 'parts-changed' }
  /** What the parts queue is doing now; null when it stops. */
  | { type: 'parts-progress'; progress: PartsProgress | null }
  /** The scenes of a composed video changed, or one is further along. */
  | { type: 'compose-changed'; projectId: string }

export interface Api {
  'app.info': [void, { version: string; hyperframes: string; electron: string; dataDir: string }]
  'app.health': [void, HealthCheck[]]
  /** Close and reopen Made Studio. Asks first when work would be stopped. */
  'app.restart': [void, void]
  'app.backups': [void, { count: number; latest: string | null; dir: string }]
  'app.backupNow': [void, { count: number; latest: string | null; dir: string }]
  'settings.get': [void, Settings]
  'settings.set': [Partial<Settings>, Settings]
  'dialog.folder': [{ title: string }, string | null]
  'dialog.files': [{ title: string }, string[]]
  'shell.openPath': [{ path: string }, void]
  'shell.reveal': [{ path: string }, void]
  'dashboard.get': [void, DashboardData]
  'projects.list': [void, Project[]]
  'projects.get': [{ id: string }, ProjectDetail]
  /** A still of the video for Home, or null when there is none. `make` takes a missing or outdated one first, which can take seconds. */
  'projects.poster': [{ id: string; make?: boolean }, string | null]
  'projects.create': [ProjectInput & { templateId?: string; params?: Record<string, string>; /** Starts empty in Compose, to be built from animations. */ compose?: boolean }, Project]
  'projects.import': [{ dir: string }, Project]
  'projects.update': [{ id: string; patch: Partial<ProjectInput> & { status?: ProjectStatus } }, Project]
  'projects.duplicate': [{ id: string }, Project]
  'hooks.state': [{ projectId: string }, import('./hooks').HookState]
  'hooks.make': [{ projectId: string; ideas: string[]; agent: AgentId; editorId: string; model?: string; effort?: string }, { total: number }]
  'hooks.use': [{ projectId: string; name: import('./hooks').HookName }, void]
  'ai.hooks': [{ projectId: string; editorId: string }, { ideas: string[]; editor: string }]
  'projects.version': [{ id: string; aspect: import('./versions').VersionAspect }, { project: Project; instruction: string }]
  'projects.remove': [{ id: string; deleteFiles: boolean }, void]
  'assets.list': [{ projectId: string | null }, Asset[]]
  'assets.import': [{ projectId: string; paths: string[] }, ImportResult]
  'assets.update': [{ id: string; favourite?: boolean; licence?: string }, void]
  'assets.remove': [{ id: string }, void]
  'assets.peaks': [{ projectId: string; src: string }, number[]]
  'preview.start': [{ projectId: string }, { playerUrl: string; studioUrl: string }]
  'timeline.get': [{ projectId: string }, Timeline]
  'invoices.pdf': [{ id: string }, string | null]
  'proposals.pdf': [{ id: string }, string | null]
  'portfolio.caseStudyPdf': [{ id: string }, string | null]
  'ai.caseStudy': [{ id: string; editorId: string }, { record: import('./business').PortfolioPiece; editor: string }]
  'proposals.accept': [{ id: string; chosen: number }, { proposal: Proposal; clientId: string; invoiceId: string }]
  /** What is left to invoice for a project at delivery (its price less invoices already raised). */
  'invoices.balance': [{ projectId: string }, { amount: number; currency: 'GBP'; projectName: string } | null]
  /** Writes that balance as one draft invoice, never sent. Null when nothing is left. */
  'invoices.draftBalance': [{ projectId: string }, { id: string; number: string; amount: number } | null]
  'timeline.edit': [{ projectId: string; file: string; elementId: string; start?: number; duration?: number; label: string }, { before: string; changed: number }]
  'validate.run': [{ projectId: string }, ValidationReport]
  'frames.capture': [{ projectId: string; time: number }, { relPath: string; url: string }]
  'frames.save': [{ projectId: string; dataUrl: string }, { relPath: string; url: string }]
  'checkpoints.list': [{ projectId: string }, Checkpoint[]]
  'checkpoints.create': [{ projectId: string; label: string }, Checkpoint | null]
  'checkpoints.restore': [{ projectId: string; sha: string }, void]
  'markers.list': [{ projectId: string }, Marker[]]
  'beats.get': [{ projectId: string }, import('./beats').BeatMap | null]
  'footage.get': [{ projectId: string }, { logs: import('./footage').FootageLog[]; film: import('./footage').FilmLine[]; running: boolean; pending: number }]
  'assembly.build': [{ projectId: string }, import('../main/assembly').AssemblyResult & { before: string | null }]
  'captions.burn': [{ projectId: string; look: import('./caption-track').CaptionLook }, { cues: number; scene: string; before: string }]
  'captions.export': [{ projectId: string }, { srt: string; vtt: string; cues: number } | null]
  'transcripts.search': [{ query: string; projectId: string | null }, import('./transcript-search').SpokenHit[]]
  'footage.log': [{ projectId: string }, { logs: import('./footage').FootageLog[]; film: import('./footage').FilmLine[] }]
  'studio.progress': [{ projectId: string }, StudioProgress]
  'markers.add': [{ projectId: string; time: number; label: string }, Marker]
  'markers.remove': [{ id: string }, void]
  'agents.info': [void, AgentInfo[]]
  'agent.send': [AgentRequest, { sessionId: string }]
  'agent.stop': [{ projectId: string }, void]
  'agent.history': [{ projectId: string }, AgentSession[]]
  'agent.handoff': [AgentRequest, { prompt: string }]
  'agent.allow': [{ projectId: string; rule: string }, void]
  'presets.list': [void, PromptPreset[]]
  'skills.list': [void, HouseSkill[]]
  'references.list': [{ projectId: string }, Reference[]]
  /** Copies the given files in, or asks for them when none are given. */
  'references.add': [{ projectId: string; paths?: string[] }, Reference[]]
  'references.remove': [{ projectId: string; name: string }, Reference[]]
  'presets.save': [{ title: string; text: string }, PromptPreset]
  'presets.remove': [{ id: string }, void]
  'render.enqueue': [{ projectId: string; settings: RenderSettings }, RenderJob]
  'render.list': [void, RenderJob[]]
  'render.cancel': [{ id: string }, void]
  'render.retry': [{ id: string }, RenderJob]
  'render.log': [{ id: string }, string]
  'covers.candidates': [{ id: string }, { time: number; url: string }[]]
  'covers.choose': [{ id: string; time: number }, RenderJob]
  'review.make': [{ id: string; zip?: boolean }, { folder: string; page: string; zip: string | null }]
  'render.deliver': [{ id: string; includeSource: boolean; zip?: boolean; versions?: boolean; hooks?: boolean }, string]
  'editors.list': [void, Editor[]]
  'editors.create': [EditorInput, Editor]
  'editors.update': [{ id: string; name?: string; model?: string; effort?: string; role?: RoleId }, Editor]
  'editors.remove': [{ id: string }, void]
  'editors.browsers': [void, BrowserChoice[]]
  /** `browser` is an id from editors.browsers; without one the page opens in a private window. */
  'editors.signIn': [{ id: string; browser?: string }, void]
  'editors.signInCancel': [{ id: string }, void]
  'editors.signInExternal': [{ id: string }, void]
  'editors.signOut': [{ id: string }, void]
  'editors.checkUsage': [{ id: string }, EditorUsage]
  'templates.list': [void, Template[]]
  'templates.save': [{ projectId: string; name: string; description: string; tags: string[]; includeMedia: boolean }, Template]
  'templates.update': [{ id: string; name?: string; description?: string; tags?: string[]; category?: string; params?: { key: string; label: string; enabled: boolean }[] }, Template]
  'templates.refreshParams': [{ id: string }, Template]
  'params.list': [{ projectId: string }, Param[]]
  'params.apply': [{ projectId: string; values: Record<string, string> }, { changed: number; missing: string[] }]
  'templates.remove': [{ id: string }, void]
  'components.list': [void, LibraryComponent[]]
  'components.files': [{ projectId: string }, string[]]
  'components.save': [{ projectId: string; file: string; name: string; description: string; tags: string[] }, LibraryComponent]
  'components.insert': [{ id: string; projectId: string }, { file: string }]
  'components.remove': [{ id: string }, void]
  'registry.list': [{ query: string }, RegistryItem[]]
  'registry.add': [{ projectId: string; name: string }, { files: string[]; snippet: string }]
  'storyboard.get': [{ projectId: string }, Storyboard]
  'storyboard.save': [{ projectId: string; storyboard: Omit<Storyboard, 'exists' | 'updatedAt'> }, Storyboard]
  'qa.get': [{ projectId: string }, QaState]
  'qa.issue': [{ projectId: string; id: string; done: boolean }, QaState]
  'qa.addIssue': [{ projectId: string; text: string; time: number | null }, QaState]
  /** Pasted client notes: one issue per line (with its time when it has one), counted as one revision round. */
  'qa.clientNotes': [{ projectId: string; text: string }, QaState]
  'qa.manual': [{ projectId: string; item: string; status: 'pass' | 'fail' | 'open'; note?: string }, QaState]
  'qa.signOff': [{ projectId: string }, QaState]
  'assets.tag': [{ ids: string[]; tags: string[] }, void]
  'assets.copyTo': [{ ids: string[]; projectId: string }, { added: number; skipped: string[] }]
  'assets.rescan': [{ projectId: string }, { added: number }]
  // The app-wide asset library (fonts, reference videos, footage, images, music, sound effects).
  'library.list': [void, LibraryItem[]]
  /** Copies files into the library folder. With no paths, asks for them. */
  'library.import': [{ paths?: string[]; category?: LibraryCategory }, { added: number; skipped: string[]; ids: string[] }]
  'library.update': [{ id: string; category?: LibraryCategory; favourite?: boolean; tags?: string[]; licence?: string }, LibraryItem]
  'library.tag': [{ ids: string[]; tag: string; on: boolean }, void]
  /** Moves the file to the Recycle Bin. */
  'library.remove': [{ ids: string[] }, void]
  'library.scan': [void, void]
  'library.reveal': [{ id?: string }, void]
  'library.peaks': [{ id: string }, number[]]
  /** Starts a native file drag, so an asset can be dropped on the editor, File Explorer or another app. */
  'library.drag': [{ id: string }, void]
  /** Copies library assets into a project's assets folder. */
  'library.use': [{ ids: string[]; projectId: string }, { added: number; skipped: string[]; relPaths: string[] }]
  'collections.list': [void, Collection[]]
  'collections.create': [{ name: string }, Collection]
  'collections.add': [{ id: string; assetIds: string[] }, void]
  'collections.removeItems': [{ id: string; assetIds: string[] }, void]
  'collections.remove': [{ id: string }, void]
  // Phase 3. Records are validated in the main process by the schema for their kind.
  'records.list': [{ kind: RecordKind }, unknown[]]
  'records.save': [{ kind: RecordKind; id: string | null; data: unknown }, unknown]
  'records.remove': [{ kind: RecordKind; id: string }, void]
  'records.bin': [void, import('./business').BinEntry[]]
  'storage.usage': [void, import('./storage').StorageUsage]
  'capacity.weeks': [void, import('./capacity').WeekLoad[]]
  'capacity.landing': [{ name: string; type: string; deadline: string }, import('./capacity').Landing]
  'storage.tidyPlan': [{ days: number }, import('./storage').TidyPlan]
  'storage.tidy': [{ days: number; keys: string[] }, { count: number; bytes: number; failed: string[] }]
  'storage.archive': [{ id: string }, import('./storage').ArchiveInfo]
  'storage.archives': [void, import('./storage').ArchiveInfo[]]
  'storage.restore': [{ path: string }, Project]
  'records.restore': [{ kind: RecordKind; id: string }, void]
  'records.purge': [{ kind: RecordKind; id: string }, void]
  'business.finance': [{ month: string }, FinanceSummary]
  'business.analysis': [void, Analysis]
  'business.reminders': [{ days: number }, Reminder[]]
  'portfolio.fromProject': [{ projectId: string }, PortfolioPiece]
  'portfolio.attach': [{ id: string; field: 'thumbnail' | 'preview' }, PortfolioPiece | null]
  /** Copy videos or images into a style as references, asking for them when none are given. Null when the dialog is cancelled. */
  'styles.addExamples': [{ id: string; paths?: string[] }, Style | null]
  'styles.removeExample': [{ id: string; exampleId: string }, Style]
  /** Rename a style, rewrite one part of its guide (which locks it), or lock and unlock a part. */
  'styles.edit': [{ id: string; patch: StylePatch }, Style]
  /** The editor given studies the references and writes the guide. Progress and the result arrive as `style-training` events. */
  'styles.train': [{ id: string; editorId: string }, void]
  'styles.stop': [{ id: string }, void]
  'styles.running': [void, Record<string, TrainingProgress>]
  /** Answers by question id; questions left out are skipped. */
  'styles.answer': [{ id: string; values: Record<string, string>; editorId: string }, void]
  'styles.decide': [{ id: string; on: boolean }, Style]
  'styles.versions': [{ id: string }, StyleVersion[]]
  'styles.restore': [{ id: string; versionId: string }, Style]
  'styles.reveal': [{ id: string }, void]
  /** The whole Parts library, with addresses for its videos. `parts-changed` says when to read it again. */
  'parts.list': [void, PartsLibrary]
  /** The scenes a video is composed from; null for a video that is not composed. */
  'compose.get': [{ projectId: string }, ComposeView | null]
  'compose.do': [{ projectId: string; op: ComposeOp }, ComposeView]
  /** Where the words on the picture are now, in the player that is open. */
  'compose.shapes': [{ projectId: string }, ShapesView]
  'compose.spots': [{ projectId: string }, Spot[]]
  'parts.create': [{ name: string; category: string }, PartView]
  'parts.update': [{ id: string; patch: { name?: string; category?: string } }, PartView]
  /** To the recycle bin, with its examples. */
  'parts.remove': [{ id: string }, void]
  /** Try a failed or weaker example again, or the learning when no example is given. */
  'parts.retry': [{ id: string; exampleId?: string; editorId: string }, void]
  /** Starts learning from what the part has now, or takes that back. Nothing is learnt without it. */
  'parts.learn': [{ id: string; on: boolean; /** Needed to start it. */ editorId?: string }, void]
  'parts.approve': [{ id: string }, PartView]
  /** Sends the samples back with what should change. */
  'parts.note': [{ id: string; note: string; editorId: string }, PartView]
  /** From nothing adds a category, to nothing deletes it. */
  'parts.categories': [{ from: string | null; to: string | null }, string[]]
  /** Asks for videos when none are given. Null when the user cancelled. With a part, what is found is meant for it. */
  'parts.upload': [{ paths?: string[]; partId?: string; /** The editor that splits them. */ editorId: string }, UploadView[] | null]
  'parts.uploadRetry': [{ id: string; editorId: string }, void]
  'parts.uploadRemove': [{ id: string }, void]
  'parts.piece': [{ id: string; pieceId: string; patch: Partial<Piece> }, UploadView]
  /** Joins a piece with the one after it. */
  'parts.pieceJoin': [{ id: string; pieceId: string }, UploadView]
  'parts.pieceAdd': [{ id: string; start: number; duration: number }, UploadView]
  /** Turns the chosen pieces into examples. Returns the parts they went to. */
  'parts.accept': [{ id: string; ids: string[] }, PartView[]]
  'parts.exampleMove': [{ id: string; exampleId: string; to: string }, void]
  'parts.exampleRemove': [{ id: string; exampleId: string }, void]
  'parts.pause': [void, void]
  'parts.resume': [void, void]
  /** An editor is stuck: its waiting parts go on with the editor given, which may be the same one. */
  'parts.carryOn': [{ from: string; editorId: string }, void]
  'outreach.import': [void, { added: number; duplicates: number; skipped: number; unmapped: string[] } | null]
  'outreach.importSheet': [{ url: string }, { added: number; duplicates: number; skipped: number; unmapped: string[] }]
  'outreach.export': [void, string | null]
  // Everything below runs on the editor given, which the user picked for that action.
  'ai.readListing': [{ id: string; editorId: string }, { record: Opportunity; filled: InferableField[]; editor: string }]
  'ai.application': [{ id: string; editorId: string }, { record: Opportunity; why: string; editor: string }]
  'ai.research': [{ id: string; web: boolean; editorId: string }, { record: Prospect; editor: string }]
  'ai.outreach': [{ id: string; editorId: string }, { record: Prospect; editor: string }]
  'ai.proposal': [{ id: string; editorId: string }, { record: Proposal; editor: string }]
  /** An editor suggests leads that fit the profile. Nothing is saved until the user adds them. */
  'ai.leads': [{ web: boolean; focus: string; editorId: string }, { leads: LeadSuggestion[]; editor: string }]
  /** Add chosen suggestions as prospects. Ones already here are skipped. */
  'outreach.addLeads': [{ leads: LeadSuggestion[] }, { added: number; duplicates: number }]
  /** A won lead becomes a client (once); returns both. */
  'outreach.won': [{ id: string }, { prospect: Prospect; clientId: string }]
}
export type Channel = keyof Api

export interface Bridge {
  invoke<C extends Channel>(channel: C, ...args: Api[C][0] extends void ? [] : [Api[C][0]]): Promise<Api[C][1]>
  onEvent(listener: (event: StudioEvent) => void): () => void
  pathForFile(file: File): string
}
