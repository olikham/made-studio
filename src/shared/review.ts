/** The review loop: what Made Studio does with the frames it takes after an edit. Pure. */
import type { AgentEvent } from './types'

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

/** One automatic round, only when the editor did not look at its own frames. */
export function decideRound(o: { agent: 'claude' | 'codex'; reviewed: boolean; enabled: boolean; images: string[]; cancelled: boolean; requested?: boolean }): boolean {
  return o.enabled && !o.cancelled && !o.requested && o.images.length > 0 && (o.agent === 'codex' || !o.reviewed)
}

/** `request` is given when the round starts a new conversation, which has not seen what was asked. */
export function reviewPrompt(images: string[], agent: 'claude' | 'codex', request?: string): string {
  const head = 'Made Studio took the review frames of your edit. Open each image below and study it against the quality bar in CLAUDE.md / AGENTS.md, PROJECT_CONTEXT.md and studio/DIRECTION.md: hook, hierarchy, readability and hold time, safe areas, clipping and overlap, contrast, motion, the ending. Fix what fails with the smallest change that fully solves it. If nothing fails, change nothing and say so. Start your reply with one line per image saying what it shows and what, if anything, fails; then say what you changed.'
  const asked = request?.trim() ? `\n\nYour edit answered this request:\n${request.trim().split('\n').map((l) => `> ${l}`).join('\n')}` : ''
  return agent === 'codex'
    ? `${head.replace('Open each image below', 'Look at each image')}${asked}\nThe review images are attached.`
    : `${head}${asked}\nReview images (project-relative):\n${images.map((p) => `  - ${p}`).join('\n')}`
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
  if (e.round > 1) return 'Frames after the review round'
  if (e.reviewedByEditor) return 'Editor reviewed its frames'
  return e.sent === false ? 'The editor did not look at its frames; no round was sent' : 'Review round sent: the editor had not looked at its frames'
}
