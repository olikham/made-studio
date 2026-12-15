/** The review loop: what Made Studio does with the frames it takes after an edit. Pure. */
import { motionTooWeak, percent, targetWords, type Motion, type MotionTarget } from './motion'
import type { AgentEvent, Finding } from './types'

const relativeTo = (base: string, path: string): string => {
  const norm = (p: string) => p.replaceAll('\\', '/').replace(/\/+$/, '')
  const root = norm(base)
  const full = norm(path)
  return full.toLowerCase().startsWith(`${root.toLowerCase()}/`) ? full.slice(root.length + 1) : full
}

/** The contact sheets from `hyperframes snapshot --review --json`, relative to the project. */
export function parseReview(json: unknown, projectDir: string): { images: string[]; error: string | null } {
  const data = json as { ok?: boolean; error?: unknown; contactSheets?: unknown } | null
  if (!data || typeof data !== 'object') return { images: [], error: 'The review frames could not be read.' }
  if (data.ok !== true) return { images: [], error: typeof data.error === 'string' && data.error ? data.error : 'The review frames could not be taken.' }
  const sheets = Array.isArray(data.contactSheets) ? data.contactSheets.filter((p): p is string => typeof p === 'string') : []
  if (!sheets.length) return { images: [], error: 'The review produced no contact sheets.' }
  return { images: sheets.map((p) => relativeTo(projectDir, p)), error: null }
}

/** Whether the editor ran its own review: a finished `hyperframes snapshot … --review` call. */
export function reviewedByEditor(events: AgentEvent[]): boolean {
  return events.some((e) => e.t === 'tool' && (e.name === 'Bash' || e.name === 'PowerShell') && e.status === 'ok'
    && e.summary.includes('hyperframes snapshot') && e.summary.includes('--review'))
}

/**
 * One automatic round, when the editor did not look at its own frames or when `hyperframes check` found
 * errors in the edit, or when it moves much less than the references it should match (those are sent back to
 * be fixed before the owner ever sees them).
 */
export function decideRound(o: { agent: 'claude' | 'codex'; reviewed: boolean; enabled: boolean; images: string[]; cancelled: boolean; requested?: boolean; checkErrors?: number; weakMotion?: boolean }): boolean {
  if (!o.enabled || o.cancelled || o.requested) return false
  return (o.checkErrors ?? 0) > 0 || !!o.weakMotion || (o.images.length > 0 && (o.agent === 'codex' || !o.reviewed))
}

const MAX_FINDINGS = 12
const clock = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(3).padStart(6, '0')}`

/** The check's errors as lines an editor can act on, most useful first; warnings only when there is room. */
export function findingLines(findings: Finding[]): string[] {
  const ordered = [...findings.filter((f) => f.severity === 'error'), ...findings.filter((f) => f.severity === 'warning')]
  return ordered.slice(0, MAX_FINDINGS).map((f) => `- [${f.severity === 'error' ? '' : 'warning, '}${f.category}] ${f.message.replace(/\s+/g, ' ').trim()}${f.time != null ? ` at ${clock(f.time)}` : ''}${f.selector ? ` (${f.selector})` : ''}${f.fix ? ` Fix: ${f.fix}` : ''}`)
}

/** What the edit measured against its references, for the editor to act on. */
export interface MotionGap { edit: Motion; target: MotionTarget; quiet: string[] }
export const motionGap = (edit: Motion | null, target: MotionTarget | null, quiet: string[]): MotionGap | null => (edit && target && motionTooWeak(edit, target) ? { edit, target, quiet } : null)

/**
 * Whether the motion of this edit is worth measuring. A small change that says nothing about motion is
 * left alone: asking for a bigger title must never come back as a rebuilt video.
 */
const ABOUT_MOTION = /\b(motion|movement|animat\w*|fluid\w*|dynamic\w*|energ\w*|lively|lifeless|static|boring|crazy|references?|mograph)\b/i
export const motionMatters = (request: string, linesChanged: number): boolean => linesChanged >= 40 || ABOUT_MOTION.test(request)

const motionBrief = (g: MotionGap) => `

**The motion is far weaker than the references.** Your edit measures ${percent(g.edit.move)} of the picture changing from one moment to the next, with big moves ${percent(g.edit.big)} of the time. The references measure ${targetWords(g.target)}.${g.quiet.length ? ` The quietest parts are ${g.quiet.slice(0, 8).join(', ')}.` : ''}
This is the main thing to fix, and small tweaks will not do it: rebuild the quiet scenes. Open the motion strips listed in PROJECT_CONTEXT.md or studio/STYLE.md again, choose specific moves from them, and make the whole scene travel: camera moves that carry one scene into the next, shapes that morph or wipe across the full frame, words and objects big enough to run off the edges, objects orbiting or flying in depth, with real motion blur. Keep text readable and keep what already works. Never use shake, flicker or noise to raise the number.`

/** `request` is given when the round starts a new conversation, which has not seen what was asked. */
export function reviewPrompt(images: string[], agent: 'claude' | 'codex', request?: string, findings: Finding[] = [], motion: MotionGap | null = null): string {
  const head = `Made Studio took the review frames of your edit. Open each image below and study it against the quality bar in CLAUDE.md / AGENTS.md, PROJECT_CONTEXT.md and studio/DIRECTION.md: hook, hierarchy, readability and hold time, safe areas, clipping and overlap, contrast, motion, the ending. ${motion ? 'Fix what fails.' : 'Fix what fails with the smallest change that fully solves it. If nothing fails, change nothing and say so.'} Start your reply with one line per image saying what it shows and what, if anything, fails; then say what you changed.`
  const asked = request?.trim() ? `\n\nYour edit answered this request:\n${request.trim().split('\n').map((l) => `> ${l}`).join('\n')}` : ''
  const errors = findings.filter((f) => f.severity === 'error').length
  const checked = errors ? `\n\nhyperframes check found ${errors} ${errors === 1 ? 'error' : 'errors'} in your edit. Fix every error (warnings only if they are real problems), then run the check again:\n${findingLines(findings).join('\n')}` : ''
  const moving = motion ? motionBrief(motion) : ''
  if (!images.length && !errors) return `Made Studio measured your edit.${moving}${asked}`
  if (!images.length) return `Made Studio ran hyperframes check on your edit and it failed. Fix the errors with the smallest change that fully solves each one, keep everything that works, then say what you changed.${moving}${asked}${checked}`
  return agent === 'codex'
    ? `${head.replace('Open each image below', 'Look at each image')}${moving}${asked}${checked}\nThe review images are attached.`
    : `${head}${moving}${asked}${checked}\nReview images (project-relative):\n${images.map((p) => `  - ${p}`).join('\n')}`
}

/** A project file as a URL the app's own media protocol serves; an absolute path is used as it is. */
export function projectFileUrl(dir: string, path: string): string {
  const absolute = /^([a-zA-Z]:[\\/]|[\\/])/.test(path)
  return `msmedia://file/?p=${encodeURIComponent(absolute ? path : `${dir.replace(/[\\/]+$/, '')}/${path}`)}`
}

/** A run stopped at any point, the review frames included, ends cancelled. */
export function finalStatus(status: 'completed' | 'failed' | 'cancelled', cancelled: boolean): 'completed' | 'failed' | 'cancelled' {
  return cancelled ? 'cancelled' : status
}

/** A changed file that is part of the composition (not Made Studio's own notes). */
export const isCompositionEdit = (path: string): boolean => /\.(html|css|js|json)$/i.test(path) && !path.startsWith('studio/')
export const isImage = (path: string): boolean => /\.(png|jpe?g|webp)$/i.test(path)

export function reviewLabel(e: Extract<AgentEvent, { t: 'review' }>): string {
  if (e.error) return `Review frames could not be taken: ${e.error}`
  if (e.round > 1) return `Frames after the review round${e.motion ? `. Motion ${percent(e.motion.move)}, references ${percent(e.motion.low)} or more` : ''}`
  if (e.sent && e.checkErrors) return `Review round sent: the check found ${e.checkErrors} ${e.checkErrors === 1 ? 'error' : 'errors'} to fix`
  if (e.sent && e.motion?.weak) return `Review round sent: the motion was too weak next to your references (${percent(e.motion.move)} against ${percent(e.motion.low)} or more)`
  if (e.motion?.weak) return `Moves less than your references (${percent(e.motion.move)} against ${percent(e.motion.low)} or more)`
  if (e.reviewedByEditor) return 'Editor reviewed its frames'
  return e.sent === false ? 'The editor did not look at its frames; no round was sent' : 'Review round sent: the editor had not looked at its frames'
}
