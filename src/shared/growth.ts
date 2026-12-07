/**
 * Turning outreach into money: how much outreach the profit goal needs, a check on each message before it
 * goes, what has worked so far, and the clients worth getting back in touch with. Pure.
 */
import type { Client, Prospect } from './business'
import { PLAY_INFO, SEGMENT_LABELS, outbound, type Play, type Segment } from './outreach'

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)

// ---------------------------------------------------------------- goal plan

/** Typical rates for well-targeted, personal outreach, used until there is enough history of your own. */
export const BENCHMARK = { reply: 0.12, win: 0.25 }
const ENOUGH_SENT = 20
const ENOUGH_REPLIES = 5

export interface Rates { reply: number; win: number; own: { reply: boolean; win: boolean } }

/** Your own reply and win rates once there is enough history, otherwise the benchmark. */
export function rates(prospects: Prospect[]): Rates {
  const contacted = prospects.filter((p) => outbound(p).length > 0)
  const replied = contacted.filter(answered)
  const won = prospects.filter((p) => p.status === 'won')
  const ownReply = contacted.length >= ENOUGH_SENT
  const ownWin = replied.length >= ENOUGH_REPLIES
  return {
    reply: ownReply ? Math.max(0.02, replied.length / contacted.length) : BENCHMARK.reply,
    win: ownWin ? Math.max(0.05, Math.min(1, won.length / replied.length)) : BENCHMARK.win,
    own: { reply: ownReply, win: ownWin }
  }
}

const answered = (p: Prospect) => p.history.some((h) => h.direction === 'in') || ['replied', 'call', 'proposal', 'won'].includes(p.status)

export interface GoalPlan {
  goal: number
  /** Profit so far this month plus agreed work still to be paid. */
  secured: number
  remaining: number
  dealSize: number
  deals: number
  conversations: number
  /** New leads to message to get there. */
  messages: number
  perWeek: number
  daysLeft: number
  rates: Rates
  /** True when the weekly pace needed is above what one person can send well (about 60 a week). */
  stretch: boolean
}

/**
 * How much outreach the month's profit goal needs: the gap, divided into projects of your usual size,
 * the conversations those need at your win rate and the messages at your reply rate, spread over what
 * is left of the month. Outreach started now mostly pays next month: the plan says so.
 */
export function goalPlan(o: { goal: number; profit: number; booked: number; dealSize: number; today: string; prospects: Prospect[]; marginRate?: number }): GoalPlan {
  const r = rates(o.prospects)
  // Booked and invoiced money is revenue, not profit: count it at the share that has been profit so far.
  const margin = Math.min(1, Math.max(0, o.marginRate ?? 1))
  const secured = Math.round((o.profit + o.booked * margin) * 100) / 100
  const remaining = Math.max(0, Math.round((o.goal - secured) * 100) / 100)
  const dealSize = Math.max(50, o.dealSize)
  const deals = remaining ? Math.ceil(remaining / dealSize) : 0
  const conversations = Math.ceil(deals / r.win)
  const messages = Math.ceil(conversations / r.reply)
  const [y, m] = o.today.split('-').map(Number)
  const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
  const daysLeft = Math.max(1, daysBetween(o.today, end) + 1)
  const perWeek = Math.ceil(messages / Math.max(1, daysLeft / 7))
  return { goal: o.goal, secured, remaining, dealSize, deals, conversations, messages, perWeek, daysLeft, rates: r, stretch: perWeek > 60 }
}

/**
 * The share of money received that ended as profit, from the months on record, kept between half and
 * all of it. With no history every pound counts (1).
 */
export function marginRate(months: { received: number; profit: number }[]): number {
  const received = months.reduce((n, m) => n + m.received, 0)
  if (received <= 0) return 1
  const profit = months.reduce((n, m) => n + m.profit, 0)
  return Math.min(1, Math.max(0.5, profit / received))
}

/** The usual project size: the average of won proposals and paid project prices, or the first project's price. */
export function typicalDeal(o: { won: number[]; firstPrice: number }): number {
  const values = o.won.filter((v) => v > 0)
  if (values.length >= 2) return Math.round(values.reduce((n, v) => n + v, 0) / values.length)
  return o.firstPrice > 0 ? o.firstPrice : values[0] ?? 300
}

// ---------------------------------------------------------------- message check

export interface MessageNote { level: 'warn' | 'tip'; text: string }

const CLICHES: [RegExp, string][] = [
  [/\bI hope (this|you|all)\b/i, '“I hope this finds you well” wastes the first line. Open with something about them.'],
  [/\bmy name is\b/i, 'Skip “My name is”: they can see who it is from. Lead with them.'],
  [/\b(I wanted to|just) (reach|reaching) out\b/i, '“Reaching out” says nothing. Say why you are writing.'],
  [/\bdear (sir|madam|team)\b/i, '“Dear Sir/Madam” reads like a mass mailing. Use their name.'],
  [/\b(synerg|leverage|game[- ]?chang|cutting[- ]edge|world[- ]class|revolutionar)/i, 'Buzzwords make it sound like a template. Use plain words.'],
  [/\bguarantee/i, 'Avoid guarantees you cannot back up.']
]

/** Checks a draft the way a good sales editor would, before it is copied and sent. */
export function checkMessage(message: string, stage: 'first' | 'follow-up' | 'reply' | 'done' | 'closed'): MessageNote[] {
  const notes: MessageNote[] = []
  const text = message.trim()
  if (!text) return notes
  const body = text.replace(/^subject:.*\n+/i, '')
  const words = body.split(/\s+/).filter(Boolean).length
  const limit = stage === 'follow-up' ? 80 : 120
  const placeholders = text.match(/\[[^\]\n]{1,40}\]/g)
  if (placeholders) notes.push({ level: 'warn', text: `Replace ${[...new Set(placeholders)].join(', ')} before sending.` })
  if (words > limit) notes.push({ level: 'warn', text: `${words} words. Under ${limit} gets more replies: cut to one point and one ask.` })
  if (!/\?/.test(body)) notes.push({ level: 'warn', text: 'No question. End with one easy yes-or-no ask.' })
  if ((body.match(/\?/g) ?? []).length > 2) notes.push({ level: 'tip', text: 'Several questions. One clear ask is easier to answer.' })
  for (const [pattern, advice] of CLICHES) if (pattern.test(body)) notes.push({ level: 'tip', text: advice })
  const links = body.match(/https?:\/\/\S+/g) ?? []
  if (links.length > 2) notes.push({ level: 'tip', text: 'More than two links. Keep the one that proves your point.' })
  const sentences = body.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 3)
  const aboutMe = sentences.filter((s) => /^(I|I'm|I've|I'd|My|We)\b/.test(s.trim())).length
  if (sentences.length >= 3 && aboutMe / sentences.length > 0.5) notes.push({ level: 'tip', text: 'Most sentences start with “I”. Make it about them.' })
  if ((body.match(/!/g) ?? []).length > 1) notes.push({ level: 'tip', text: 'Several exclamation marks read as hype. Keep at most one.' })
  if (stage === 'first' && !/^subject:/im.test(text)) notes.push({ level: 'tip', text: 'For email, add a short subject line (“Subject: …”).' })
  return notes
}

// ---------------------------------------------------------------- what is working

export interface WorkingRow { key: string; label: string; contacted: number; replied: number; won: number; replyRate: number | null }
export interface Working { plays: WorkingRow[]; segments: WorkingRow[]; sources: WorkingRow[]; contacted: number }

/** Reply and win counts by play, type of business and lead source, best first. Rates only with three or more contacted. */
export function whatsWorking(prospects: Prospect[]): Working {
  const contacted = prospects.filter((p) => outbound(p).length > 0)
  const group = (keyOf: (p: Prospect) => string, labelOf: (k: string) => string): WorkingRow[] => {
    const map = new Map<string, WorkingRow>()
    for (const p of contacted) {
      const key = keyOf(p) || 'unknown'
      const row = map.get(key) ?? { key, label: labelOf(key), contacted: 0, replied: 0, won: 0, replyRate: null }
      row.contacted++
      if (answered(p)) row.replied++
      if (p.status === 'won') row.won++
      map.set(key, row)
    }
    return [...map.values()].map((r) => ({ ...r, replyRate: r.contacted >= 3 ? Math.round((r.replied / r.contacted) * 100) : null }))
      .sort((a, b) => (b.replyRate ?? -1) - (a.replyRate ?? -1) || b.contacted - a.contacted)
  }
  const sourceOf = (p: Prospect) => (p.source.startsWith('Suggested by an editor') ? 'Find leads (ChatGPT)' : p.source.split(/[·,(]/)[0].trim())
  return {
    plays: group((p) => p.play, (k) => PLAY_INFO[k as Play]?.label ?? k),
    segments: group((p) => p.segment, (k) => SEGMENT_LABELS[k as Segment] ?? k),
    sources: group(sourceOf, (k) => (k === 'unknown' ? 'No source recorded' : k)),
    contacted: contacted.length
  }
}

// ---------------------------------------------------------------- clients to get back to

export interface CheckIn { client: Client; kind: 'repeat' | 'testimonial'; why: string }
interface ProjectLike { clientId: string; status: string; updatedAt: string; name: string }

const DONE = ['approved', 'delivered', 'archived']
const QUIET_DAYS = 21

/**
 * Past clients are the cheapest work there is. A client whose last video finished three weeks ago with
 * nothing new under way is due a pitch for the next one; a happy client with no testimonial yet is asked
 * for one (and for a referral). Clients already being pitched are left alone.
 */
export function checkIns(o: { clients: Client[]; projects: ProjectLike[]; prospects: Prospect[]; today: string }): CheckIn[] {
  const out: CheckIn[] = []
  const pitching = new Set(o.prospects.filter((p) => p.clientId && !['won', 'lost', 'paused'].includes(p.status)).map((p) => p.clientId))
  for (const client of o.clients) {
    if (pitching.has(client.id)) continue
    const theirs = o.projects.filter((p) => p.clientId === client.id)
    const finished = theirs.filter((p) => DONE.includes(p.status))
    if (!finished.length) continue
    const active = theirs.some((p) => !DONE.includes(p.status))
    const last = finished.map((p) => p.updatedAt.slice(0, 10)).sort().at(-1)!
    const quiet = daysBetween(last, o.today)
    if (!active && quiet >= QUIET_DAYS && !client.recurring) {
      out.push({ client, kind: 'repeat', why: `Last video finished ${quiet} days ago and nothing is under way. Pitch the next one.` })
    } else if (!client.testimonials.trim() && quiet >= 2 && quiet <= 60) {
      out.push({ client, kind: 'testimonial', why: 'Their video is done. Ask for a short testimonial and one introduction.' })
    }
  }
  return out.sort((a, b) => Number(b.kind === 'repeat') - Number(a.kind === 'repeat'))
}

/** The follow-up date for a proposal that has been sent: three days later, then on its expiry. */
export const proposalFollowUp = (sentAt: string, validUntil: string) => {
  const nudge = addDays(sentAt, 3)
  return validUntil && validUntil < nudge ? validUntil : nudge
}

/** A short, personal message for a past client: the next video, or a testimonial and an introduction. */
export function checkInMessage(c: CheckIn, o: { sender: string; offer: string; lastVideo: string }): string {
  const first = c.client.name.trim().split(/\s+/)[0] || 'there'
  if (c.kind === 'repeat') {
    return [`Hi ${first},`, '',
      `Hope ${o.lastVideo ? `“${o.lastVideo}”` : 'the last video'} has been doing its job. I have some space coming up and thought of you.`,
      o.offer.trim() ? `If a new one would help — ${o.offer.trim().replace(/\.$/, '')} — I can turn it round quickly, building on what we already made.` : 'If a new video would help with what is coming up, I can turn it round quickly, building on what we already made.',
      '', 'Is anything coming up this month that could use one?', '', o.sender].join('\n').trim()
  }
  return [`Hi ${first},`, '',
    `Thanks again for working with me on ${o.lastVideo ? `“${o.lastVideo}”` : 'the video'}.`,
    'Would you be happy to write two or three sentences about how it went? It helps a lot with new clients.',
    'And if you know anyone else who needs video, I would be grateful for an introduction.',
    '', 'Would that be OK?', '', o.sender].join('\n').trim()
}
