/**
 * Phase 3 business records (clients, opportunities, outreach, portfolio, money, time) and the pure
 * maths over them. Shared so the main process validates with the same schemas the interface uses.
 */
import { z } from 'zod'
import { proposalInput, type Proposal } from './proposals'
import { resultInput, resultLine, type Result } from './case-study'
import { PLAYS, RED_FLAGS, SEGMENTS, SIGNALS, SIZES, WARMTH } from './outreach'

const text = (max = 20_000) => z.string().trim().max(max).default('')
const date = z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, 'Use a date like 2026-12-01').default('')
const list = z.array(z.string().trim().min(1).max(200)).max(60).default([])
const amount = z.number().min(0).max(10_000_000)
const currency = z.string().regex(/^[A-Z]{3}$/, 'Use a three-letter currency code').default('GBP')
/** GBP per one unit of the transaction currency, recorded when the money moved. */
const rate = z.number().positive().max(100_000).default(1)

// ---------------------------------------------------------------- clients

export const brandSchema = z.object({
  id: z.string().max(40),
  name: text(120),
  guidelines: text(),
  colours: text(400),
  fonts: text(400)
})
export type Brand = z.infer<typeof brandSchema>

export const clientInput = z.object({
  name: z.string().trim().min(1, 'Give the client a name').max(120),
  company: text(120),
  email: text(200),
  phone: text(60),
  website: text(300),
  socials: text(1000),
  brandGuidelines: text(),
  style: text(4000),
  pricing: text(4000),
  recurring: z.boolean().default(false),
  /** Monthly retainer in GBP; counts toward recurring monthly revenue. */
  retainerMonthly: amount.default(0),
  retainerNotes: text(4000),
  notes: text(),
  testimonials: text(),
  brands: z.array(brandSchema).max(20).default([])
})
export type ClientInput = z.infer<typeof clientInput>
export interface Client extends ClientInput { id: string; createdAt: string; updatedAt: string }

// ---------------------------------------------------------------- opportunities

export const OPPORTUNITY_STATUSES = ['new', 'interested', 'applied', 'replied', 'trial', 'negotiating', 'won', 'lost', 'archived'] as const
export type OpportunityStatus = (typeof OPPORTUNITY_STATUSES)[number]
export const OPPORTUNITY_LABELS: Record<OpportunityStatus, string> = {
  new: 'New', interested: 'Interested', applied: 'Applied', replied: 'Replied', trial: 'Trial requested',
  negotiating: 'Negotiating', won: 'Won', lost: 'Lost', archived: 'Archived'
}
/** Fields an editor may fill in from the original message. They stay marked until the user edits them. */
export const INFERABLE = ['title', 'client', 'niche', 'style', 'budgetMin', 'budgetMax', 'currency', 'skills', 'references', 'deadline', 'recurring'] as const
export type InferableField = (typeof INFERABLE)[number]

export const opportunityInput = z.object({
  title: z.string().trim().min(1, 'Give the listing a title').max(200),
  source: text(120),
  message: text(),
  link: text(600),
  postedAt: date,
  client: text(200),
  niche: text(120),
  style: text(120),
  budgetMin: amount.nullable().default(null),
  budgetMax: amount.nullable().default(null),
  currency,
  skills: list,
  references: list,
  deadline: date,
  recurring: z.enum(['yes', 'no', 'unknown']).default('unknown'),
  status: z.enum(OPPORTUNITY_STATUSES).default('new'),
  notes: text(),
  followUp: date,
  inferred: z.array(z.enum(INFERABLE)).default([]),
  draft: text(),
  portfolioIds: z.array(z.string().max(40)).max(10).default([])
})
export type OpportunityInput = z.infer<typeof opportunityInput>
export interface Opportunity extends OpportunityInput { id: string; createdAt: string; updatedAt: string }

// ---------------------------------------------------------------- outreach

export const PROSPECT_STATUSES = ['research', 'ready', 'contacted', 'replied', 'call', 'proposal', 'won', 'lost', 'paused'] as const
export type ProspectStatus = (typeof PROSPECT_STATUSES)[number]
export const PROSPECT_LABELS: Record<ProspectStatus, string> = {
  research: 'To research', ready: 'Ready to contact', contacted: 'Contacted', replied: 'Replied', call: 'Call booked',
  proposal: 'Proposal sent', won: 'Won', lost: 'Lost', paused: 'Not now'
}
/** One touch: a message you sent (out), their answer (in), or a note. Older entries were all messages sent. */
export const contactSchema = z.object({
  id: z.string().max(40), at: z.string().max(10), channel: text(60), summary: text(4000),
  direction: z.enum(['out', 'in', 'note']).default('out')
})
export type Contact = z.infer<typeof contactSchema>

export const prospectInput = z.object({
  name: text(120),
  company: z.string().trim().min(1, 'Give the company a name').max(160),
  industry: text(120),
  website: text(300),
  email: text(200),
  phone: text(60),
  role: text(120),
  source: text(160),
  value: amount.default(0),
  notes: text(),
  status: z.enum(PROSPECT_STATUSES).default('research'),
  followUp: date,
  research: text(),
  draft: text(),
  history: z.array(contactSchema).max(500).default([]),
  // Qualifying: who they are, how warm the path is, and what signals they buy video.
  segment: z.enum(SEGMENTS).default('other'),
  size: z.enum(SIZES).default('unknown'),
  warmth: z.enum(WARMTH).default('cold'),
  signals: z.array(z.enum([...SIGNALS, ...RED_FLAGS])).max(20).default([]),
  /** The approach for this lead. */
  play: z.enum(PLAYS).default('pilot'),
  /** Where to reach them besides email: a LinkedIn or X handle, an Instagram, a contact form. */
  channel: text(300),
  /** Set when the lead was won and became a client. */
  clientId: z.string().max(40).default('')
})
export type ProspectInput = z.infer<typeof prospectInput>
export interface Prospect extends ProspectInput { id: string; createdAt: string; updatedAt: string }

// ---------------------------------------------------------------- portfolio

export const portfolioInput = z.object({
  projectId: z.string().max(40).default(''),
  title: z.string().trim().min(1, 'Give the piece a title').max(160),
  style: text(120),
  industry: text(120),
  duration: z.number().min(0).max(36_000).default(0),
  aspect: text(20),
  thumbnail: text(1000),
  preview: text(1000),
  link: text(600),
  description: text(),
  skills: list,
  targetClient: text(200),
  categories: list,
  jobCategories: list,
  kind: z.enum(['client', 'spec']).default('spec'),
  permission: z.enum(['not-needed', 'not-asked', 'requested', 'granted', 'refused']).default('not-needed'),
  publication: z.enum(['draft', 'ready', 'published']).default('draft'),
  // Case study (W6): the words are yours, or a ChatGPT draft you edit.
  caseBrief: text(2000),
  caseMade: text(3000),
  quote: text(600),
  quoteBy: text(160)
})
export type PortfolioInput = z.infer<typeof portfolioInput>
export interface PortfolioPiece extends PortfolioInput { id: string; createdAt: string; updatedAt: string; thumbUrl: string | null; previewUrl: string | null }
export const PERMISSION_LABELS: Record<PortfolioInput['permission'], string> = {
  'not-needed': 'Not needed (own work)', 'not-asked': 'Not asked yet', requested: 'Requested', granted: 'Granted', refused: 'Refused'
}
/** Client work can only be shown once the client has agreed. */
export const canPublish = (p: Pick<PortfolioInput, 'kind' | 'permission'>) => p.kind === 'spec' || p.permission === 'granted'

// ---------------------------------------------------------------- money and time

export const invoiceInput = z.object({
  clientId: z.string().max(40).default(''),
  projectId: z.string().max(40).default(''),
  number: z.string().trim().min(1, 'Give the invoice a number').max(40),
  amount: amount.positive('Enter the invoice amount'),
  currency, rate,
  issuedAt: date,
  dueAt: date,
  status: z.enum(['draft', 'sent', 'void']).default('sent'),
  note: text(2000)
})
export type InvoiceInput = z.infer<typeof invoiceInput>
export interface Invoice extends InvoiceInput { id: string; createdAt: string; updatedAt: string }

export const paymentInput = z.object({
  clientId: z.string().max(40).default(''),
  projectId: z.string().max(40).default(''),
  invoiceId: z.string().max(40).default(''),
  amount: amount.positive('Enter the amount received'),
  currency, rate,
  receivedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the date the money arrived'),
  method: text(60),
  note: text(2000)
})
export type PaymentInput = z.infer<typeof paymentInput>
export interface Payment extends PaymentInput { id: string; createdAt: string; updatedAt: string }

export const EXPENSE_CATEGORIES = ['software', 'api', 'equipment', 'other'] as const
export const EXPENSE_LABELS: Record<(typeof EXPENSE_CATEGORIES)[number], string> = { software: 'Software', api: 'AI and API', equipment: 'Equipment', other: 'Other' }
export const expenseInput = z.object({
  category: z.enum(EXPENSE_CATEGORIES).default('software'),
  description: z.string().trim().min(1, 'Describe the expense').max(200),
  amount: amount.positive('Enter the amount'),
  currency, rate,
  spentAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the date it was paid'),
  /** Repeats every month from its date until `endedAt`. */
  recurring: z.boolean().default(false),
  endedAt: date,
  projectId: z.string().max(40).default(''),
  note: text(2000)
})
export type ExpenseInput = z.infer<typeof expenseInput>
export interface Expense extends ExpenseInput { id: string; createdAt: string; updatedAt: string }

export const timeInput = z.object({
  projectId: z.string().min(1).max(40),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  minutes: z.number().int().min(1).max(24 * 60),
  note: text(400)
})
export type TimeInput = z.infer<typeof timeInput>
export interface TimeEntry extends TimeInput { id: string; createdAt: string; updatedAt: string }

// ---------------------------------------------------------------- editing styles

/** A reference the editors learn a style from: a copied video or image, or a link. */
export const styleExampleSchema = z.object({
  id: z.string().max(40),
  /** A copy of the file inside Made Studio's styles folder, or empty for a link. */
  path: z.string().max(2000).default(''),
  name: text(300),
  link: text(1000),
  /** What to take from it: the pacing, a transition, the caption look. */
  note: text(2000)
})
export type StyleExample = z.infer<typeof styleExampleSchema> & { url?: string | null; kind?: 'video' | 'image' | 'link' | 'missing' }

export const styleInput = z.object({
  name: z.string().trim().min(1, 'Give the style a name').max(120),
  summary: text(600),
  pacing: text(4000),
  typography: text(4000),
  colour: text(4000),
  motion: text(4000),
  sound: text(4000),
  captions: text(4000),
  dos: text(4000),
  donts: text(4000),
  examples: z.array(styleExampleSchema).max(60).default([])
})
export type StyleInput = z.infer<typeof styleInput>
export interface Style extends Omit<StyleInput, 'examples'> { id: string; createdAt: string; updatedAt: string; examples: StyleExample[] }

type StyleText = Exclude<keyof StyleInput, 'name' | 'examples'>
/** The written parts of a style: field, label, and an example of what to write. */
export const STYLE_FIELDS: readonly (readonly [StyleText, string, string])[] = [
  ['summary', 'In one line', 'Fast kinetic SaaS ad on a soft light background, one dark problem beat'],
  ['pacing', 'Pacing and structure', 'Hook in the first second, a cut every 0.5–1s, slower on the payoff'],
  ['typography', 'Type', 'Big bold sans, word-by-word reveals, sentence case'],
  ['colour', 'Colour and look', 'Off-white background, one accent colour, no gradients'],
  ['motion', 'Motion and transitions', 'Snappy ease-out, masks and slides, no spins or bounces'],
  ['sound', 'Music and sound', 'Upbeat minimal track, whooshes on transitions, music ducks under voice'],
  ['captions', 'Captions', 'Two lines at most, the current word highlighted'],
  ['dos', 'Always', 'End on the logo and tagline'],
  ['donts', 'Never', 'Stock-looking transitions, emoji, more than two fonts']
]

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path

/** The style written into a project as studio/STYLE.md, for the editors to follow. */
export function styleFile(s: Pick<Style, 'name' | 'examples'> & Partial<Record<StyleText, string>>, folder = 'studio/style'): string {
  const rules = STYLE_FIELDS.filter(([k]) => (s[k] ?? '').trim()).map(([k, label]) => `## ${label}\n${(s[k] ?? '').trim()}`)
  const examples = s.examples.map((e) => {
    const where = e.path ? `${folder}/${fileName(e.path)}` : e.link.trim()
    const note = e.note.trim().replace(/\s+/g, ' ')
    return `- ${e.name.trim() || where}${where && e.name.trim() ? ` (${where})` : ''}${note ? `: ${note}` : ''}`
  })
  return `# Editing style: ${s.name}

Made Studio writes this file from the saved style. Follow it unless the brief asks for something else.
Study the examples before you edit: they show the style better than words. Copy what each note points
at (pacing, type, motion, sound), never the footage, logos or copy of the examples themselves.

${rules.join('\n\n') || '(No written rules yet: learn the style from the examples.)'}

## Examples
${examples.join('\n') || '- None yet.'}
`
}

// ---------------------------------------------------------------- record kinds

export const RECORDS = {
  clients: clientInput, opportunities: opportunityInput, prospects: prospectInput, portfolio: portfolioInput,
  invoices: invoiceInput, payments: paymentInput, expenses: expenseInput, time: timeInput, styles: styleInput,
  proposals: proposalInput, results: resultInput
} as const
export type RecordKind = keyof typeof RECORDS
export interface RecordTypes {
  clients: Client; opportunities: Opportunity; prospects: Prospect; portfolio: PortfolioPiece
  invoices: Invoice; payments: Payment; expenses: Expense; time: TimeEntry; styles: Style; proposals: Proposal; results: Result
}
export type RecordInput<K extends RecordKind> = z.input<(typeof RECORDS)[K]>

// ---------------------------------------------------------------- finance maths

export const gbp = (x: { amount: number; rate: number }) => Math.round(x.amount * x.rate * 100) / 100
const sum = (xs: number[]) => Math.round(xs.reduce((n, x) => n + x, 0) * 100) / 100
export const monthOf = (iso: string) => iso.slice(0, 7)
export function addMonths(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + by, 1))
  return d.toISOString().slice(0, 7)
}

/** What an expense costs in one month: recurring ones repeat monthly from their start to their end. */
export function expenseIn(e: Expense, month: string): number {
  const start = monthOf(e.spentAt)
  if (!e.recurring) return start === month ? gbp(e) : 0
  if (month < start) return 0
  if (e.endedAt && month > monthOf(e.endedAt)) return 0
  return gbp(e)
}

export interface InvoiceState { invoice: Invoice; paid: number; due: number; overdue: boolean; settled: boolean }
/** Paid comes only from recorded payments, never from the invoice status. */
export function invoiceStates(invoices: Invoice[], payments: Payment[], today: string): InvoiceState[] {
  return invoices.map((invoice) => {
    const paid = sum(payments.filter((p) => p.invoiceId === invoice.id).map(gbp))
    const due = invoice.status === 'void' ? 0 : Math.max(0, Math.round((gbp(invoice) - paid) * 100) / 100)
    const settled = invoice.status !== 'void' && due === 0
    return { invoice, paid, due, settled, overdue: invoice.status === 'sent' && due > 0 && !!invoice.dueAt && invoice.dueAt < today }
  })
}

export interface FinanceProject { id: string; name: string; client: string; clientId: string; type: string; price: number; status: string; deadline: string }
export interface Durations { projectId: string; agentMs: number; renderMs: number }

export interface FinanceSummary {
  month: string
  received: number
  expenses: number
  profit: number
  /** Sent, unpaid invoices. Never counted as received. */
  outstanding: number
  overdue: number
  /** Agreed project prices not yet invoiced or paid. */
  booked: number
  recurringMonthly: number
  goal: { profit: number; revenue: number }
  months: { month: string; received: number; expenses: number; profit: number }[]
  byClient: { name: string; received: number }[]
  byType: { type: string; received: number; expenses: number; profit: number }[]
  byCategory: { category: string; amount: number }[]
  projects: {
    id: string; name: string; client: string; type: string; price: number
    received: number; invoiced: number; expenses: number; profit: number
    minutes: number; agentMs: number; renderMs: number; hourly: number | null
  }[]
}

export function financeSummary(input: {
  month: string; today: string
  projects: FinanceProject[]; clients: Client[]
  invoices: Invoice[]; payments: Payment[]; expenses: Expense[]; time: TimeEntry[]
  durations: Durations[]; goal: { profit: number; revenue: number }
}): FinanceSummary {
  const { month, projects, clients, payments, expenses, time } = input
  const states = invoiceStates(input.invoices, payments, input.today)
  const live = states.filter((s) => s.invoice.status === 'sent')
  const received = sum(payments.filter((p) => monthOf(p.receivedAt) === month).map(gbp))
  const spent = sum(expenses.map((e) => expenseIn(e, month)))
  const clientName = (id: string) => clients.find((c) => c.id === id)?.name

  const perProject = projects.map((p) => {
    const paid = sum(payments.filter((x) => x.projectId === p.id).map(gbp))
    const invoiced = sum(states.filter((s) => s.invoice.projectId === p.id && s.invoice.status !== 'void').map((s) => gbp(s.invoice)))
    // Project costs are one-off: a recurring subscription is a business overhead, not a project cost.
    const cost = sum(expenses.filter((e) => e.projectId === p.id && !e.recurring).map(gbp))
    const minutes = time.filter((t) => t.projectId === p.id).reduce((n, t) => n + t.minutes, 0)
    const d = input.durations.find((x) => x.projectId === p.id)
    return {
      id: p.id, name: p.name, client: clientName(p.clientId) ?? (p.client || 'No client'), type: p.type || 'Untyped', price: p.price,
      received: paid, invoiced, expenses: cost, profit: Math.round((paid - cost) * 100) / 100, minutes,
      agentMs: d?.agentMs ?? 0, renderMs: d?.renderMs ?? 0,
      hourly: minutes >= 15 && paid > 0 ? Math.round((paid / (minutes / 60)) * 100) / 100 : null
    }
  })
  const booked = sum(projects.filter((p) => p.status !== 'archived').map((p) => {
    const row = perProject.find((x) => x.id === p.id)!
    return Math.max(0, p.price - Math.max(row.received, row.invoiced))
  }))

  const months = Array.from({ length: 6 }, (_, i) => addMonths(month, i - 5)).map((m) => {
    const r = sum(payments.filter((p) => monthOf(p.receivedAt) === m).map(gbp))
    const e = sum(expenses.map((x) => expenseIn(x, m)))
    return { month: m, received: r, expenses: e, profit: Math.round((r - e) * 100) / 100 }
  })

  const clientTotals = new Map<string, number>()
  for (const p of payments) {
    const name = clientName(p.clientId) ?? projects.find((x) => x.id === p.projectId)?.client ?? 'No client'
    clientTotals.set(name || 'No client', (clientTotals.get(name || 'No client') ?? 0) + gbp(p))
  }
  const types = new Map<string, { received: number; expenses: number }>()
  for (const p of perProject) {
    const t = types.get(p.type) ?? { received: 0, expenses: 0 }
    types.set(p.type, { received: t.received + p.received, expenses: t.expenses + p.expenses })
  }
  const categories = new Map<string, number>()
  for (const e of expenses) {
    const value = expenseIn(e, month)
    if (value) categories.set(EXPENSE_LABELS[e.category], (categories.get(EXPENSE_LABELS[e.category]) ?? 0) + value)
  }
  const round = (n: number) => Math.round(n * 100) / 100

  return {
    month, received, expenses: spent, profit: round(received - spent),
    outstanding: sum(live.map((s) => s.due)), overdue: sum(live.filter((s) => s.overdue).map((s) => s.due)),
    booked,
    recurringMonthly: sum(clients.filter((c) => c.recurring).map((c) => c.retainerMonthly)),
    goal: input.goal,
    months,
    byClient: [...clientTotals].map(([name, value]) => ({ name, received: round(value) })).sort((a, b) => b.received - a.received),
    byType: [...types].map(([type, t]) => ({ type, received: round(t.received), expenses: round(t.expenses), profit: round(t.received - t.expenses) }))
      .filter((t) => t.received || t.expenses).sort((a, b) => b.profit - a.profit),
    byCategory: [...categories].map(([category, value]) => ({ category, amount: round(value) })).sort((a, b) => b.amount - a.amount),
    projects: perProject
  }
}

/** The profit goal for a month: December 2026 has its own target, other months the monthly goal. */
export const goalFor = (month: string, s: { decemberProfitTarget: number; monthlyProfitGoal: number; monthlyRevenueGoal: number }) =>
  ({ profit: month === '2026-12' ? s.decemberProfitTarget : s.monthlyProfitGoal, revenue: s.monthlyRevenueGoal })

// ---------------------------------------------------------------- opportunity analysis

const norm = (s: string) => s.trim().toLowerCase().replace(/[\s_-]+/g, ' ')
const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export interface Tally { label: string; count: number; share: number; confirmed: number; inferred: number }
function tally(items: { values: string[]; inferred: boolean }[], total: number, label = titleCase): Tally[] {
  const map = new Map<string, Tally>()
  for (const item of items) {
    // Values group case-insensitively; the label keeps the first spelling seen (so "SaaS" stays "SaaS").
    const originals = new Map(item.values.filter((x) => norm(x)).map((x) => [norm(x), x.trim().replace(/[_-]+/g, ' ')]))
    for (const [v, original] of originals) {
      const t = map.get(v) ?? { label: label(original), count: 0, share: 0, confirmed: 0, inferred: 0 }
      t.count++
      if (item.inferred) t.inferred++
      else t.confirmed++
      map.set(v, t)
    }
  }
  return [...map.values()].map((t) => ({ ...t, share: total ? t.count / total : 0 })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
}

export const median = (xs: number[]) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

/** A listing's budget in GBP: the midpoint of what was advertised. Null when there is none or no rate. */
export function budgetGbp(o: Pick<Opportunity, 'budgetMin' | 'budgetMax' | 'currency'>, rates: Record<string, number>): number | null {
  const values = [o.budgetMin, o.budgetMax].filter((v): v is number => v !== null && v > 0)
  if (!values.length) return null
  const rate = o.currency === 'GBP' ? 1 : rates[o.currency]
  if (!rate) return null
  return Math.round(((values.reduce((a, b) => a + b, 0) / values.length) * rate) * 100) / 100
}

export const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' } }

export interface Analysis {
  total: number
  styles: Tally[]
  niches: Tally[]
  skills: Tally[]
  references: Tally[]
  budget: { average: number | null; median: number | null; count: number; byNiche: { niche: string; median: number; count: number }[]; skipped: string[] }
  recurring: { count: number; clients: { name: string; listings: number }[] }
  coverage: { score: number | null; covered: Tally[]; gaps: Tally[] }
  templates: { style: string; share: number; templates: string[] }[]
}

/**
 * Counts come from the listings themselves. A value an editor filled in counts as "inferred" until the user
 * edits it, so the interface can show how much of each figure rests on AI reading.
 */
export function analyse(input: {
  opportunities: Opportunity[]
  portfolio: Pick<PortfolioPiece, 'title' | 'style' | 'categories' | 'jobCategories' | 'publication' | 'kind' | 'permission'>[]
  templates: { name: string; tags: string[]; description: string }[]
  rates: Record<string, number>
}): Analysis {
  const listings = input.opportunities.filter((o) => o.status !== 'archived')
  const total = listings.length
  const inferred = (o: Opportunity, f: InferableField) => o.inferred.includes(f)
  const styles = tally(listings.map((o) => ({ values: [o.style], inferred: inferred(o, 'style') })), total)
  const niches = tally(listings.map((o) => ({ values: [o.niche], inferred: inferred(o, 'niche') })), total)
  const skills = tally(listings.map((o) => ({ values: o.skills, inferred: inferred(o, 'skills') })), total)
  const references = tally(listings.map((o) => ({ values: o.references.map((r) => host(r) || r), inferred: inferred(o, 'references') })), total, (v) => v)

  const priced = listings.map((o) => ({ o, gbp: budgetGbp(o, input.rates) }))
  const values = priced.map((p) => p.gbp).filter((v): v is number => v !== null)
  const skipped = [...new Set(priced.filter((p) => p.gbp === null && (p.o.budgetMin || p.o.budgetMax)).map((p) => p.o.currency))]
  const nicheBudgets = new Map<string, number[]>()
  const nicheLabel = (n: string) => niches.find((t) => norm(t.label) === norm(n))?.label ?? n.trim()
  for (const p of priced) if (p.gbp !== null && p.o.niche.trim()) nicheBudgets.set(nicheLabel(p.o.niche), [...(nicheBudgets.get(nicheLabel(p.o.niche)) ?? []), p.gbp])

  const recurringListings = listings.filter((o) => o.recurring === 'yes')
  const byClient = new Map<string, number>()
  for (const o of listings) if (o.client.trim()) byClient.set(o.client.trim(), (byClient.get(o.client.trim()) ?? 0) + 1)

  // A style or niche is covered by a ready piece you may show (spec work, or client work with permission).
  const ready = input.portfolio.filter((p) => p.publication !== 'draft' && canPublish(p))
  const offered = new Set(ready.flatMap((p) => [p.style, ...p.categories, ...p.jobCategories]).map(norm).filter(Boolean))
  const matches = (o: Opportunity) => [o.style, o.niche].map(norm).some((v) => v && offered.has(v))
  const classified = listings.filter((o) => o.style.trim() || o.niche.trim())

  return {
    total, styles, niches, skills, references,
    budget: {
      average: values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100 : null,
      median: median(values), count: values.length, skipped,
      byNiche: [...nicheBudgets].map(([niche, v]) => ({ niche, median: median(v)!, count: v.length })).sort((a, b) => b.median - a.median)
    },
    recurring: {
      count: recurringListings.length,
      clients: [...byClient].filter(([name, n]) => n > 1 || recurringListings.some((o) => o.client.trim() === name)).map(([name, listings]) => ({ name, listings })).sort((a, b) => b.listings - a.listings)
    },
    coverage: {
      score: classified.length ? Math.round((classified.filter(matches).length / classified.length) * 100) : null,
      covered: styles.filter((s) => offered.has(norm(s.label))),
      gaps: styles.filter((s) => !offered.has(norm(s.label)))
    },
    templates: styles.slice(0, 8).map((s) => ({
      style: s.label, share: s.share,
      templates: input.templates.filter((t) => [t.name, t.description, ...t.tags].some((v) => norm(v).includes(norm(s.label)))).map((t) => t.name)
    }))
  }
}

// ---------------------------------------------------------------- CSV

/** RFC 4180 CSV: quoted fields, doubled quotes, newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const src = text.replace(/^﻿/, '')
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i++ }
      else if (c === '"') quoted = false
      else field += c
    } else if (c === '"' && field === '') quoted = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++
      row.push(field); field = ''
      if (row.some((v) => v.trim())) rows.push(row)
      row = []
    } else field += c
  }
  row.push(field)
  if (row.some((v) => v.trim())) rows.push(row)
  return rows
}

/** Spreadsheets run cells starting with these as formulas; prefix them so exported text stays text. */
const cell = (v: string) => {
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}
export const toCsv = (rows: string[][]) => `${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`

export const PROSPECT_COLUMNS = [
  ['company', 'Company'], ['name', 'Contact name'], ['role', 'Role'], ['email', 'Email'], ['phone', 'Phone'], ['website', 'Website'],
  ['industry', 'Industry'], ['source', 'Lead source'], ['value', 'Estimated value'], ['status', 'Status'], ['followUp', 'Follow-up date'],
  ['notes', 'Personalisation notes'], ['lastContact', 'Last contact']
] as const

const HEADER_ALIASES: Record<string, (typeof PROSPECT_COLUMNS)[number][0]> = {
  company: 'company', organisation: 'company', organization: 'company', business: 'company', brand: 'company',
  name: 'name', contact: 'name', 'contact name': 'name', person: 'name', 'first name': 'name',
  role: 'role', title: 'role', position: 'role', 'job title': 'role',
  email: 'email', 'email address': 'email', 'e mail': 'email',
  phone: 'phone', telephone: 'phone', mobile: 'phone',
  website: 'website', url: 'website', site: 'website', domain: 'website',
  industry: 'industry', sector: 'industry', niche: 'industry',
  source: 'source', 'lead source': 'source',
  value: 'value', 'estimated value': 'value', 'deal value': 'value', 'opportunity value': 'value', 'estimated opportunity value': 'value',
  status: 'status', stage: 'status', 'outreach status': 'status',
  'follow up': 'followUp', 'follow up date': 'followUp', 'next follow up': 'followUp', 'next step date': 'followUp',
  notes: 'notes', 'personalisation notes': 'notes', 'personalization notes': 'notes', personalisation: 'notes'
}

const statusFrom = (raw: string): ProspectStatus | null => {
  const v = norm(raw)
  if (!v) return null
  const exact = PROSPECT_STATUSES.find((s) => s === v || norm(PROSPECT_LABELS[s]) === v)
  if (exact) return exact
  if (/won|closed won|client/.test(v)) return 'won'
  if (/lost|closed lost|no$|declined/.test(v)) return 'lost'
  if (/proposal|quote/.test(v)) return 'proposal'
  if (/call|meeting/.test(v)) return 'call'
  if (/repl|respond/.test(v)) return 'replied'
  if (/contact|sent|emailed|messaged|reached/.test(v)) return 'contacted'
  if (/ready|to contact/.test(v)) return 'ready'
  if (/pause|later|not now/.test(v)) return 'paused'
  return 'research'
}
const dateFrom = (raw: string): string => {
  const v = raw.trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10)
  const m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})$/.exec(v)
  if (m) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` }
  return ''
}

export interface CsvImport { rows: ProspectInput[]; unmapped: string[]; skipped: number }
/** Map a CSV with any reasonable headers onto prospects. UK dates (dd/mm/yyyy) are assumed. */
export function prospectsFromCsv(text: string): CsvImport {
  const [header, ...body] = parseCsv(text)
  if (!header) return { rows: [], unmapped: [], skipped: 0 }
  const keys = header.map((h) => HEADER_ALIASES[norm(h.replace(/[^\w\s-]/g, ''))] ?? null)
  const rows: ProspectInput[] = []
  let skipped = 0
  for (const values of body) {
    const raw: Record<string, string> = {}
    keys.forEach((k, i) => { if (k && values[i]?.trim()) raw[k] = raw[k] ? `${raw[k]} ${values[i].trim()}` : values[i].trim() })
    const company = raw.company || raw.website && host(raw.website.startsWith('http') ? raw.website : `https://${raw.website}`) || ''
    if (!company) { skipped++; continue }
    const parsed = prospectInput.safeParse({
      ...raw, company, value: Number(String(raw.value ?? '').replace(/[^\d.]/g, '')) || 0,
      status: statusFrom(raw.status ?? '') ?? 'research', followUp: dateFrom(raw.followUp ?? '')
    })
    if (parsed.success) rows.push(parsed.data)
    else skipped++
  }
  return { rows, unmapped: header.filter((_, i) => !keys[i]), skipped }
}

export function prospectsToCsv(prospects: Prospect[]): string {
  return toCsv([
    PROSPECT_COLUMNS.map(([, label]) => label),
    ...prospects.map((p) => PROSPECT_COLUMNS.map(([key]) => key === 'lastContact'
      ? p.history.at(-1)?.at ?? ''
      : key === 'status' ? PROSPECT_LABELS[p.status] : String(p[key] ?? '')))
  ])
}

/** Ways to recognise the same company: its website host, a contact email, or its name. */
export function prospectKeys(p: Pick<ProspectInput, 'company' | 'website' | 'email'>): string[] {
  const site = p.website.trim() ? host(p.website.startsWith('http') ? p.website : `https://${p.website}`) : ''
  return [site && `w:${site}`, p.email.trim() && `e:${p.email.trim().toLowerCase()}`, p.company.trim() && `c:${norm(p.company.replace(/\s+(ltd|limited|inc|llc|plc|gmbh)\.?$/i, ''))}`].filter(Boolean) as string[]
}
export const prospectKey = (p: Pick<ProspectInput, 'company' | 'website' | 'email'>) => prospectKeys(p)[0] ?? ''

// ---------------------------------------------------------------- reminders

export interface Reminder { kind: 'deadline' | 'invoice' | 'opportunity' | 'prospect' | 'results'; id: string; title: string; detail: string; date: string; overdue: boolean }
export function reminders(input: {
  today: string; horizon: string
  projects: FinanceProject[]; states: InvoiceState[]; opportunities: Opportunity[]; prospects: Prospect[]; clients: Client[]
}): Reminder[] {
  const { today, horizon } = input
  const soon = (d: string) => !!d && d <= horizon
  const out: Reminder[] = [
    ...input.projects.filter((p) => !['delivered', 'archived'].includes(p.status) && soon(p.deadline))
      .map((p) => ({ kind: 'deadline' as const, id: p.id, title: p.name, detail: p.client || 'No client', date: p.deadline, overdue: p.deadline < today })),
    ...input.states.filter((s) => s.invoice.status === 'sent' && s.due > 0 && (s.overdue || soon(s.invoice.dueAt)))
      .map((s) => ({ kind: 'invoice' as const, id: s.invoice.id, title: `Invoice ${s.invoice.number}`, detail: `${input.clients.find((c) => c.id === s.invoice.clientId)?.name ?? 'No client'} · £${s.due.toFixed(2)} unpaid`, date: s.invoice.dueAt, overdue: s.overdue })),
    ...input.opportunities.filter((o) => !['won', 'lost', 'archived'].includes(o.status) && soon(o.followUp))
      .map((o) => ({ kind: 'opportunity' as const, id: o.id, title: o.title, detail: `Follow up · ${OPPORTUNITY_LABELS[o.status]}`, date: o.followUp, overdue: o.followUp < today })),
    ...input.prospects.filter((p) => !['won', 'lost', 'paused'].includes(p.status) && soon(p.followUp))
      .map((p) => ({ kind: 'prospect' as const, id: p.id, title: p.company, detail: `Follow up · ${PROSPECT_LABELS[p.status]}`, date: p.followUp, overdue: p.followUp < today }))
  ]
  return out.sort((a, b) => (a.date || '9').localeCompare(b.date || '9'))
}

/**
 * A listing that asks for Adobe tools (After Effects, Premiere), which this studio does not use: worth
 * knowing before spending time on a reply. Judged on the listed skills and the title only.
 */
export function needsAdobe(o: Pick<Opportunity, 'skills' | 'title'>): boolean {
  const adobe = /after ?effects|premiere|adobe/i
  return o.skills.some((x) => adobe.test(x) || ['ae', 'pr', 'aep'].includes(x.trim().toLowerCase())) || adobe.test(o.title)
}

// ---------------------------------------------------------------- bin (W5)

export const BIN_DAYS = 30
export const KIND_LABELS: Record<RecordKind, string> = {
  clients: 'Client', opportunities: 'Job listing', prospects: 'Prospect', portfolio: 'Portfolio piece', invoices: 'Invoice',
  payments: 'Payment', expenses: 'Expense', time: 'Time entry', styles: 'Style', proposals: 'Proposal', results: 'Result'
}
export interface BinEntry { kind: RecordKind; id: string; label: string; deletedAt: string; purgeAt: string }

/** A short human name for any record, for the bin and the Undo toast. */
export function recordLabel(kind: RecordKind, data: Record<string, unknown>): string {
  const pick = (...keys: string[]) => keys.map((k) => data[k]).find((v) => typeof v === 'string' && v.trim()) as string | undefined
  const money = typeof data.amount === 'number' ? ` · £${(data.amount as number).toFixed(2)}` : ''
  if (kind === 'invoices') return `Invoice ${pick('number') ?? ''}${money}`.trim()
  if (kind === 'payments') return `Payment${money}${pick('date') ? ` on ${pick('date')}` : ''}`
  if (kind === 'results') return `Result · ${resultLine(data as never) || 'no numbers'}`.slice(0, 160)
  if (kind === 'time') return `${typeof data.minutes === 'number' ? `${data.minutes} min` : 'Time'}${pick('note') ? ` · ${pick('note')}` : ''}`
  return `${pick('name', 'title', 'company', 'description', 'note') ?? KIND_LABELS[kind]}${money}`.slice(0, 160)
}

/** When a binned record is removed for good. */
export const purgeAt = (deletedAt: string, days = BIN_DAYS): string => new Date(new Date(deletedAt).getTime() + days * 86_400_000).toISOString()
