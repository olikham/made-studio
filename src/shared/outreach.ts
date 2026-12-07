/**
 * Outreach that lands paying work for a solo editor: realistic targets, a fit score that favours them,
 * proven plays (spec ad, ad teardown, small paid first project, warm intros, referrals, repeat work) and a
 * tight follow-up cadence. Pure, so it is tested directly and shared by the main process and the interface.
 */
import { z } from 'zod'
import type { Prospect } from './business'

// ---------------------------------------------------------------- who to target

export const SEGMENTS = ['saas', 'app', 'startup', 'ecommerce', 'creator', 'agency', 'local', 'other'] as const
export type Segment = (typeof SEGMENTS)[number]
export const SEGMENT_LABELS: Record<Segment, string> = {
  saas: 'SaaS', app: 'App', startup: 'Startup', ecommerce: 'E-commerce brand', creator: 'Creator or coach',
  agency: 'Small agency', local: 'Local business', other: 'Other'
}
/** Businesses that buy short ads and product videos from freelancers most often score highest. */
const SEGMENT_POINTS: Record<Segment, number> = { saas: 22, app: 22, startup: 20, ecommerce: 18, creator: 14, agency: 14, local: 10, other: 6 }

export const SIZES = ['solo', 'small', 'medium', 'large', 'unknown'] as const
export type Size = (typeof SIZES)[number]
export const SIZE_LABELS: Record<Size, string> = { solo: '1–2 people', small: '3–20 people', medium: '21–200 people', large: 'Over 200', unknown: 'Size unknown' }
/** Large companies buy through agencies and procurement: a cold email from a freelancer rarely lands. */
const SIZE_POINTS: Record<Size, number> = { solo: 12, small: 20, medium: 12, large: -30, unknown: 0 }

export const WARMTH = ['cold', 'semi', 'warm', 'referral'] as const
export type Warmth = (typeof WARMTH)[number]
export const WARMTH_LABELS: Record<Warmth, string> = { cold: 'Cold', semi: 'Semi-warm', warm: 'Warm', referral: 'Referral' }
export const WARMTH_HINTS: Record<Warmth, string> = {
  cold: 'No connection yet',
  semi: 'Mutual connection, or they engaged with your posts',
  warm: 'They know you or your work',
  referral: 'Someone introduced you'
}
const WARMTH_POINTS: Record<Warmth, number> = { cold: 0, semi: 10, warm: 20, referral: 28 }

export const SIGNALS = ['running-ads', 'posts-video', 'weak-video', 'launch', 'growing', 'hiring', 'founder'] as const
export const RED_FLAGS = ['in-house', 'agency', 'no-budget'] as const
export type Signal = (typeof SIGNALS)[number] | (typeof RED_FLAGS)[number]
export const SIGNAL_LABELS: Record<Signal, string> = {
  'running-ads': 'Running paid ads',
  'posts-video': 'Posts video regularly',
  'weak-video': 'Their video could clearly be better',
  launch: 'Launch coming up or just happened',
  growing: 'Recently raised or growing fast',
  hiring: 'Hiring for video or content',
  founder: 'You can reach the founder or decision-maker',
  'in-house': 'Has an in-house video team',
  agency: 'Already uses a video agency',
  'no-budget': 'No sign of a marketing budget'
}
const SIGNAL_POINTS: Record<Signal, number> = {
  'running-ads': 12, 'posts-video': 8, 'weak-video': 12, launch: 10, growing: 8, hiring: 10, founder: 10,
  'in-house': -20, agency: -12, 'no-budget': -15
}

export interface Fit { score: number; label: 'Strong fit' | 'Good fit' | 'Long shot' | 'Poor fit' | 'Warm: replied' | 'Warm: call booked' | 'Warm: proposal out'; tone: 'ok' | 'accent' | 'warn' | 'bad'; reasons: { text: string; points: number }[] }
type FitInput = Pick<Prospect, 'segment' | 'size' | 'warmth' | 'signals' | 'email' | 'phone' | 'website' | 'channel' | 'clientId'> & { status?: Prospect['status'] }

/** A lead in conversation is judged by the conversation, not the profile: these label it warm. */
const WARM: Partial<Record<Prospect['status'], Fit['label']>> = { replied: 'Warm: replied', call: 'Warm: call booked', proposal: 'Warm: proposal out' }

/** 0–100. Rewards realistic buyers (small teams, active marketers, warm paths) and marks big, served or unreachable ones down. */
export function fitScore(p: FitInput): Fit {
  const reasons: Fit['reasons'] = []
  const add = (points: number, text: string) => { if (points) reasons.push({ text, points }) }
  add(SEGMENT_POINTS[p.segment], SEGMENT_LABELS[p.segment])
  add(SIZE_POINTS[p.size], p.size === 'large' ? 'Large company: buys through agencies' : SIZE_LABELS[p.size])
  add(WARMTH_POINTS[p.warmth], `${WARMTH_LABELS[p.warmth]} lead`)
  for (const s of p.signals) add(SIGNAL_POINTS[s], SIGNAL_LABELS[s])
  if (p.clientId) add(25, 'Already a client')
  if (!p.email.trim() && !p.phone.trim() && !p.channel.trim()) add(-10, 'No way to reach them yet')
  const score = Math.max(0, Math.min(100, reasons.reduce((n, r) => n + r.points, 0)))
  const warm = p.status ? WARM[p.status] : undefined
  // The score still sorts cold leads; a warm one is labelled by where the conversation is.
  const [label, tone]: [Fit['label'], Fit['tone']] = warm ? [warm, 'ok'] : score >= 65 ? ['Strong fit', 'ok'] : score >= 45 ? ['Good fit', 'accent'] : score >= 25 ? ['Long shot', 'warn'] : ['Poor fit', 'bad']
  return { score, label, tone, reasons: reasons.sort((a, b) => b.points - a.points) }
}

// ---------------------------------------------------------------- plays

export const PLAYS = ['spec', 'teardown', 'pilot', 'warm', 'referral', 'repeat'] as const
export type Play = (typeof PLAYS)[number]
export interface PlayInfo { label: string; summary: string; steps: string[]; ask: string }
export const PLAY_INFO: Record<Play, PlayInfo> = {
  spec: {
    label: 'Spec ad',
    summary: 'Make a 10–15s ad from their own product or screenshots and send it free.',
    steps: ['Grab their logo, product shots or app screens', 'Cut a 10–15s vertical ad in your house style', 'Send the link with one line on why you made it'],
    ask: 'Want the full version for your next launch?'
  },
  teardown: {
    label: 'Ad teardown',
    summary: 'Record a 60–90s screen video on one of their current ads with three specific fixes.',
    steps: ['Find one of their live ads (Meta Ad Library, TikTok, YouTube)', 'Record 60–90s: what works, three concrete fixes', 'Send it with no pitch beyond an offer to recut it'],
    ask: 'Happy to recut it if that would help.'
  },
  pilot: {
    label: 'Paid first project',
    summary: 'Offer one small, fixed-price video with a fast turnaround so yes is an easy answer.',
    steps: ['Name one specific video they need', 'Give a fixed price and turnaround', 'Make the ask a yes or no'],
    ask: 'Worth trying one?'
  },
  warm: {
    label: 'Warm check-in',
    summary: 'Use the real connection, a genuine comment on their work, then a soft question.',
    steps: ['Mention how you know them or who connects you', 'Say something specific about their recent work', 'Ask a soft question about their video plans'],
    ask: 'Is video something you are planning more of?'
  },
  referral: {
    label: 'Ask for a referral',
    summary: 'Ask a happy client for one introduction to someone like them.',
    steps: ['Thank them for something specific', 'Describe exactly who you help', 'Ask for one name, and offer to write the intro for them'],
    ask: 'Does anyone come to mind?'
  },
  repeat: {
    label: 'Repeat work',
    summary: 'Pitch the next video to an existing client, tied to something on their calendar.',
    steps: ['Find their next launch, event or campaign', 'Suggest one video for it, using the last one as the reference', 'Offer a slot and a price'],
    ask: 'Want me to pencil it in?'
  }
}

/** The play most likely to get a reply from this lead. */
export function suggestPlay(p: Pick<Prospect, 'segment' | 'warmth' | 'signals' | 'clientId'>): Play {
  if (p.clientId) return 'repeat'
  if (p.warmth === 'warm' || p.warmth === 'referral') return 'warm'
  if (p.signals.includes('running-ads')) return 'teardown'
  if (['saas', 'app', 'startup', 'ecommerce'].includes(p.segment) && (p.signals.includes('weak-video') || !p.signals.includes('posts-video'))) return 'spec'
  if (p.warmth === 'semi') return 'warm'
  return 'pilot'
}

// ---------------------------------------------------------------- cadence

/** Days to wait after each message before the next one: first message, then follow-ups on day 3, 7, 14 and 28. */
export const CADENCE = [3, 4, 7, 14] as const
export const MAX_TOUCHES = CADENCE.length + 1
export const FOLLOW_UP_NOTES = [
  'Short bump. Add one new useful thing: a frame from the spec, or a quick idea.',
  'A different angle: a relevant example of your work and the same small ask.',
  'Offer the small paid first project with a fixed price.',
  'Close the loop politely. Last message; leave the door open.'
] as const

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
export const outbound = (p: Pick<Prospect, 'history'>) => p.history.filter((h) => h.direction === 'out')

export interface Cadence {
  sent: number
  /** first: nothing sent yet; follow-up: waiting for a reply; reply: they answered; done: every touch used; closed: won, lost or parked. */
  stage: 'first' | 'follow-up' | 'reply' | 'done' | 'closed'
  label: string
  note: string
}
export function cadence(p: Pick<Prospect, 'history' | 'status'>): Cadence {
  const sent = outbound(p).length
  if (['won', 'lost', 'paused'].includes(p.status)) return { sent, stage: 'closed', label: 'Closed', note: '' }
  if (['replied', 'call', 'proposal'].includes(p.status)) return { sent, stage: 'reply', label: 'In conversation', note: 'Answer within a day and move them to a call or a small paid project.' }
  if (!sent) return { sent, stage: 'first', label: 'First message', note: '' }
  if (sent >= MAX_TOUCHES) return { sent, stage: 'done', label: 'No reply after every follow-up', note: 'Park it for three months, then try a new angle.' }
  return { sent, stage: 'follow-up', label: `Follow-up ${sent} of ${CADENCE.length}`, note: FOLLOW_UP_NOTES[sent - 1] }
}

/** The follow-up date after sending a message on `at`, given how many had been sent before it. Empty when that was the last. */
export function nextFollowUp(sentBefore: number, at: string): string {
  return sentBefore < CADENCE.length ? addDays(at, CADENCE[sentBefore]) : ''
}

// ---------------------------------------------------------------- today

export interface Queue { replies: Prospect[]; due: Prospect[]; ready: Prospect[]; research: Prospect[] }
const OPEN = ['research', 'ready', 'contacted', 'replied', 'call', 'proposal']
const byFit = (a: Prospect, b: Prospect) => fitScore(b).score - fitScore(a).score || a.company.localeCompare(b.company)

/** What to do today, most valuable first: answer replies, send due follow-ups, contact the best ready leads, research the next. */
export function todayQueue(prospects: Prospect[], today: string, daily = 5): Queue {
  const open = prospects.filter((p) => OPEN.includes(p.status))
  return {
    replies: open.filter((p) => ['replied', 'call', 'proposal'].includes(p.status) && (!p.followUp || p.followUp <= today))
      .sort((a, b) => (a.followUp || '').localeCompare(b.followUp || '')),
    due: open.filter((p) => p.status === 'contacted' && !!p.followUp && p.followUp <= today).sort((a, b) => a.followUp.localeCompare(b.followUp)),
    // Poor fits never make the daily list: time goes to leads that can realistically say yes.
    ready: open.filter((p) => p.status === 'ready' && fitScore(p).score >= 25).sort(byFit).slice(0, daily),
    research: open.filter((p) => p.status === 'research' && fitScore(p).score >= 25).sort(byFit).slice(0, daily)
  }
}

export interface Stats { sentWeek: number; target: number; replies: number; sent30: number; replyRate: number | null; won: number; open: number }
export function outreachStats(prospects: Prospect[], today: string, target: number): Stats {
  const week = addDays(today, -6)
  const month = addDays(today, -29)
  const touches = prospects.flatMap((p) => p.history)
  const sent30 = touches.filter((h) => h.direction === 'out' && h.at >= month).length
  const replies = touches.filter((h) => h.direction === 'in' && h.at >= month).length
  return {
    sentWeek: touches.filter((h) => h.direction === 'out' && h.at >= week && h.at <= today).length,
    target, replies, sent30,
    replyRate: sent30 ? Math.round((replies / sent30) * 100) : null,
    won: prospects.filter((p) => p.status === 'won').length,
    open: prospects.filter((p) => OPEN.includes(p.status)).length
  }
}

// ---------------------------------------------------------------- finding leads

export interface LeadSource { title: string; how: string; search: string }
const SOURCES: Record<Segment | 'any', LeadSource[]> = {
  saas: [
    { title: 'Product Hunt launches', how: 'This week’s launches with no demo video, or a weak one, need a launch ad.', search: 'producthunt.com this week' },
    { title: 'Founders posting on X and LinkedIn', how: 'Founders who post about building in public answer their own DMs.', search: '"just launched" SaaS' },
    { title: 'Meta Ad Library', how: 'Search your niche. Small SaaS running static image ads are ready for video.', search: 'facebook.com/ads/library' }
  ],
  app: [
    { title: 'App Store “New” and indie apps', how: 'New indie apps with a screen-recording preview, or none.', search: 'indie app launch TestFlight' },
    { title: 'TikTok Creative Center', how: 'See which apps in a category run ads, and how good they are.', search: 'TikTok Creative Center top ads apps' }
  ],
  startup: [
    { title: 'Recently funded startups', how: 'Seed and Series A rounds mean a marketing budget and a launch to announce.', search: '"raised" seed round announcement' },
    { title: 'Job boards', how: 'Posts for a video editor or content marketer mean the need is already there.', search: '"video editor" startup hiring' }
  ],
  ecommerce: [
    { title: 'Meta Ad Library', how: 'DTC brands running only static ads, or UGC with weak edits.', search: 'facebook.com/ads/library' },
    { title: 'Shopify stores in your niche', how: 'Good products with no product video on the page.', search: '"powered by Shopify" + niche' }
  ],
  creator: [
    { title: 'YouTube channels at 10k–200k', how: 'Posting weekly long-form with few or no Shorts: clips are an easy first project.', search: 'YouTube niche channel' },
    { title: 'Coaches and course creators', how: 'They sell on video and rarely have an editor.', search: 'course launch webinar coach' }
  ],
  agency: [
    { title: 'Small marketing agencies', how: '2–15 people who sell ads but have no video person: white-label overflow work.', search: 'marketing agency "paid social" small team' }
  ],
  local: [
    { title: 'Google Maps', how: 'Busy, well-reviewed businesses with a dated or empty Instagram.', search: 'gyms, clinics, restaurants near you' }
  ],
  other: [],
  any: [
    { title: 'Past and current clients', how: 'Ask each happy client for one referral, and pitch the next video.', search: 'Clients page' },
    { title: 'Your own network', how: 'People who liked or commented on your posts in the last month are semi-warm.', search: 'LinkedIn and X notifications' }
  ]
}

/** Where to look for leads that fit, best channels first. Warm sources always come first. */
export function leadSources(segments: Segment[]): LeadSource[] {
  const chosen = segments.length ? segments : (['saas', 'app', 'ecommerce'] as Segment[])
  const seen = new Set<string>()
  return [...SOURCES.any, ...chosen.flatMap((s) => SOURCES[s])].filter((s) => !seen.has(s.title) && !!seen.add(s.title))
}

/** A lead an editor suggested. Shown for review; it becomes a prospect only when the user adds it. */
export const leadSuggestion = z.object({
  company: z.string().trim().min(1).max(160),
  website: z.string().trim().max(300).default(''),
  segment: z.enum(SEGMENTS).catch('other'),
  size: z.enum(SIZES).catch('unknown'),
  /** Concrete, checkable facts that make them a fit and give the first message its hook. */
  facts: z.string().trim().max(1200).default(''),
  /** Where the facts came from, so the user can check them. */
  source: z.string().trim().max(400).default(''),
  signals: z.array(z.string()).max(20).default([]).transform((xs) => xs.filter((x): x is Signal => x in SIGNAL_POINTS))
})
export type LeadSuggestion = z.output<typeof leadSuggestion>

/** The prospect a suggestion becomes: still to research, its facts as personalisation notes. */
export function prospectFromLead(l: LeadSuggestion) {
  const draft = { segment: l.segment, warmth: 'cold' as Warmth, signals: l.signals, clientId: '' }
  return {
    company: l.company, website: l.website, segment: l.segment, size: l.size, signals: l.signals, notes: l.facts,
    source: l.source ? `Suggested by an editor · ${l.source}` : 'Suggested by an editor', status: 'research' as const, play: suggestPlay(draft)
  }
}

// ---------------------------------------------------------------- profile and messages

export interface OutreachProfile {
  /** Who you help, in one line: "SaaS and app founders with 3–50 people". */
  idealClient: string
  segments: Segment[]
  /** What you make and the result: "15–30s kinetic product ads for launches and paid social". */
  offer: string
  /** The small paid first project and its price. */
  firstProject: string
  price: number
  /** Results, testimonials or links that prove it. */
  proof: string
  /** New conversations to start each week. */
  weeklyTarget: number
}
export const DEFAULT_PROFILE: OutreachProfile = { idealClient: '', segments: [], offer: '', firstProject: '', price: 0, proof: '', weeklyTarget: 15 }

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? ''
const firstLine = (text: string) => text.split('\n').map((l) => l.trim()).find(Boolean) ?? ''

/**
 * A plain message written from the lead's facts and the chosen play, for when no editor is signed in.
 * It only uses what is recorded: no invented results. [link] marks where the spec or teardown goes.
 */
export function templateMessage(p: Pick<Prospect, 'name' | 'company' | 'notes' | 'play' | 'history' | 'status'>, profile: OutreachProfile, sender: string): string {
  const hi = firstName(p.name) ? `Hi ${firstName(p.name)}` : `Hi ${p.company} team`
  const fact = firstLine(p.notes).replace(/\.?$/, '.')
  const noticed = fact.length > 1 ? `${fact} ` : ''
  const sign = sender.trim() ? `\n\n${sender.trim()}` : ''
  const c = cadence(p)
  const offer = profile.offer.trim() || 'short ads and product videos'
  const pilot = `${profile.firstProject.trim() || 'one short ad'}${profile.price ? ` for £${profile.price}` : ''}`
  if (c.stage === 'follow-up') {
    const bodies = [
      `Bumping this in case it got buried. ${PLAY_INFO[p.play].ask}`,
      `One more idea for ${p.company}: I make ${offer}. If a quick example would help, I can send one over.`,
      `If it is easier to try first: I can do ${pilot}, turned around in a few days. ${PLAY_INFO.pilot.ask}`,
      'I will leave it here so I am not filling your inbox. If video moves up the list, I would be glad to help.'
    ]
    return `Subject: Re: ${p.company}\n\n${hi},\n\n${bodies[c.sent - 1]}${sign}`
  }
  const opener: Record<Play, string> = {
    spec: `${noticed}I made a short spec ad for ${p.company} to show what I mean. No strings attached: [link]`,
    teardown: `${noticed}I recorded a quick teardown of one of your ads with three changes I think would lift it: [link]`,
    pilot: `${noticed}I make ${offer}, and I could do ${pilot} so you can see how it works.`,
    warm: `${noticed}I have been making ${offer} lately and thought of ${p.company}.`,
    referral: `Thanks again for working with me. I am looking for one or two more teams like yours who need ${offer}.`,
    repeat: `${noticed}Would a new video help with what is coming up? Happy to build on the last one.`
  }
  const subject: Record<Play, string> = {
    spec: `Made this for ${p.company}`, teardown: 'Quick ideas on your ad', pilot: `A video for ${p.company}`,
    warm: p.company, referral: 'Quick favour', repeat: 'Next video?'
  }
  return `Subject: ${subject[p.play]}\n\n${hi},\n\n${opener[p.play]}\n\n${PLAY_INFO[p.play].ask}${sign}`
}

/** A client record from a won lead: who they are and what was learned while winning them. */
export function clientFromProspect(p: Prospect) {
  return {
    name: p.name.trim() || p.company, company: p.company, email: p.email, phone: p.phone, website: p.website,
    notes: [p.notes.trim() && `From outreach:\n${p.notes.trim()}`, p.research.trim() && `Research:\n${p.research.trim()}`].filter(Boolean).join('\n\n')
  }
}
