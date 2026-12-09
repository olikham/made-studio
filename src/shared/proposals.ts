/**
 * Proposals: the step between "they replied" and "they paid". A short page with the client's goal, how
 * the editor will get there and three packages (good, better, best) with one marked as recommended,
 * a deposit and how long the offer stands. Accepting one makes the client, a draft deposit invoice and
 * the first video. Pure, so it is tested directly and shared by both processes.
 */
import { z } from 'zod'

const text = (max = 20_000) => z.string().trim().max(max).default('')
const date = z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, 'Use a date like 2026-12-01').default('')

export const packageSchema = z.object({
  name: z.string().trim().min(1, 'Name the package').max(60),
  summary: text(400),
  deliverables: z.array(z.string().trim().min(1).max(200)).max(12).default([]),
  /** Working days from the brief and footage to the first cut. */
  turnaround: z.number().int().min(0).max(365).default(5),
  revisions: z.number().int().min(0).max(20).default(2),
  price: z.number().min(0).max(1_000_000)
})
export type Package = z.infer<typeof packageSchema>

export const PROPOSAL_STATUSES = ['draft', 'sent', 'accepted', 'declined'] as const
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number]
export const PROPOSAL_LABELS: Record<ProposalStatus, string> = { draft: 'Draft', sent: 'Sent', accepted: 'Accepted', declined: 'Declined' }

export const proposalInput = z.object({
  title: z.string().trim().min(1, 'Give the proposal a title').max(160),
  /** Who it is for, as it should read on the page. */
  recipient: text(200),
  prospectId: z.string().max(40).default(''),
  clientId: z.string().max(40).default(''),
  opportunityId: z.string().max(40).default(''),
  /** Their goal, in their words: what the video has to do for them. */
  goal: text(2000),
  /** How the editor will get there, in a few plain sentences. */
  approach: text(3000),
  packages: z.array(packageSchema).min(1, 'Add at least one package').max(4),
  /** Portfolio pieces whose case studies follow the proposal (W6), at most three. */
  caseStudies: z.array(z.string().max(40)).max(3).default([]),
  /** Index of the package shown as recommended. */
  recommended: z.number().int().min(0).max(3).default(1),
  /** Percent paid up front before work starts. */
  deposit: z.number().min(0).max(100).default(50),
  validUntil: date,
  currency: z.string().regex(/^[A-Z]{3}$/).default('GBP'),
  status: z.enum(PROPOSAL_STATUSES).default('draft'),
  sentAt: date,
  /** The package they chose, or -1. */
  chosen: z.number().int().min(-1).max(3).default(-1),
  decidedAt: date,
  invoiceId: z.string().max(40).default(''),
  projectId: z.string().max(40).default(''),
  notes: text(4000)
})
export type ProposalInput = z.infer<typeof proposalInput>
export interface Proposal extends ProposalInput { id: string; createdAt: string; updatedAt: string }

/** The editor's standard packages and terms, kept in the playbook. */
export interface RateCard { packages: Package[]; deposit: number; validDays: number }

export const DEFAULT_RATE_CARD: RateCard = {
  deposit: 50,
  validDays: 14,
  packages: [
    { name: 'Starter', summary: 'One short ad to test the water.', deliverables: ['One 15s vertical ad', 'Captions and music', 'Exported for one platform'], turnaround: 3, revisions: 1, price: 150 },
    { name: 'Launch', summary: 'A small set of ads to test hooks against each other.', deliverables: ['Three 15–30s ads with different hooks', 'Captions, music and sound design', 'Vertical and square versions'], turnaround: 5, revisions: 2, price: 450 },
    { name: 'Campaign', summary: 'A hero video and the cutdowns for a full launch.', deliverables: ['One 30–60s hero video', 'Five 15s cutdowns', 'Captions, music and sound design', 'Every platform size'], turnaround: 10, revisions: 3, price: 1200 }
  ]
}

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/** A fresh proposal from the rate card, for a lead, a client or a job listing. */
export function newProposal(o: { recipient: string; goal?: string; card: RateCard; today: string; prospectId?: string; clientId?: string; opportunityId?: string; firstPrice?: number }): ProposalInput {
  const packages = o.card.packages.length ? o.card.packages.map((p) => ({ ...p, deliverables: [...p.deliverables] })) : DEFAULT_RATE_CARD.packages
  return proposalInput.parse({
    title: `Video for ${o.recipient || 'you'}`, recipient: o.recipient, goal: o.goal ?? '', approach: '',
    packages, recommended: Math.min(1, packages.length - 1), deposit: o.card.deposit, validUntil: addDays(o.today, o.card.validDays || 14),
    prospectId: o.prospectId ?? '', clientId: o.clientId ?? '', opportunityId: o.opportunityId ?? ''
  })
}

/** Money for one package: the deposit up front and the balance on delivery. */
export function split(price: number, deposit: number): { deposit: number; balance: number } {
  const up = Math.round(price * (deposit / 100) * 100) / 100
  return { deposit: up, balance: Math.round((price - up) * 100) / 100 }
}

/** A date some working days (Monday to Friday) after another. */
export function addWorkingDays(date: string, n: number): string {
  let t = Date.parse(`${date}T00:00:00Z`)
  for (let left = n; left > 0;) {
    t += 86_400_000
    const day = new Date(t).getUTCDay()
    if (day !== 0 && day !== 6) left--
  }
  return new Date(t).toISOString().slice(0, 10)
}

/** The first length in seconds a deliverable names ("15s", "30–60s", "a 20 second ad"), or null. */
export function deliverableSeconds(text: string): number | null {
  const m = text.match(/(\d+(?:\.\d+)?)\s*(?:[–-]\s*\d+\s*)?(?:s\b|sec|second)/i)
  return m ? Number(m[1]) : null
}

/** The fields of a New video form filled from an accepted proposal and the package they chose. */
export interface ProjectFromProposal { name: string; client: string; clientId: string; type: string; price: number; deadline: string; duration: number | null; brief: string; description: string }

export function projectFromProposal(p: Pick<ProposalInput, 'title' | 'recipient' | 'clientId' | 'goal' | 'approach' | 'packages' | 'chosen' | 'recommended' | 'currency'>, today: string): ProjectFromProposal {
  const pkg = p.packages[p.chosen >= 0 ? p.chosen : p.recommended] ?? p.packages[0]
  const brief = [
    p.goal.trim() && `Their goal: ${p.goal.trim()}`,
    p.approach.trim() && `How we agreed to make it: ${p.approach.trim()}`,
    pkg && `Package: ${pkg.name} (${pkg.price} ${p.currency})${pkg.summary ? `. ${pkg.summary}` : ''}`,
    pkg?.deliverables.length && `Deliverables:\n${pkg.deliverables.map((d) => `- ${d}`).join('\n')}`,
    pkg && `Revision rounds included: ${pkg.revisions}. First cut due in ${pkg.turnaround} working days.`
  ].filter(Boolean).join('\n\n')
  return {
    name: p.title.trim(), client: p.recipient.trim(), clientId: p.clientId, type: pkg?.name ?? '', price: pkg?.price ?? 0,
    deadline: pkg ? addWorkingDays(today, pkg.turnaround) : '',
    duration: pkg?.deliverables.map(deliverableSeconds).find((n) => n !== null) ?? null,
    brief, description: pkg?.summary ?? ''
  }
}

/** What an open proposal is worth if accepted: the recommended package. */
export const proposalValue = (p: Pick<ProposalInput, 'packages' | 'recommended' | 'chosen'>) =>
  (p.packages[p.chosen >= 0 ? p.chosen : p.recommended] ?? p.packages[0])?.price ?? 0

/** A proposal is stale once its date has passed without a decision. */
export const expired = (p: Pick<ProposalInput, 'status' | 'validUntil'>, today: string) => p.status === 'sent' && !!p.validUntil && p.validUntil < today

/** Problems to fix before the proposal goes out. Empty means ready. */
export function proposalProblems(p: ProposalInput): string[] {
  const out: string[] = []
  if (!p.recipient.trim()) out.push('Say who it is for.')
  if (!p.goal.trim()) out.push('Write their goal in a sentence: what the video has to do for them.')
  if (p.packages.some((x) => !x.price)) out.push('Every package needs a price.')
  if (p.packages.some((x) => !x.deliverables.length)) out.push('List what each package includes.')
  const prices = p.packages.map((x) => x.price)
  if (prices.some((x, i) => i > 0 && x < prices[i - 1])) out.push('Order the packages from smallest to largest.')
  if (/\[[^\]]*\]/.test(`${p.goal} ${p.approach}`)) out.push('Fill in the [placeholders].')
  return out
}

// ---------------------------------------------------------------- the printable page

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const lines = (s: string) => escape(s.trim()).replace(/\r?\n/g, '<br>')
const fmt = (n: number, currency: string) => {
  try { return new Intl.NumberFormat('en-GB', { style: 'currency', currency, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n) } catch { return `${n} ${currency}` }
}
const longDate = (iso: string) => (iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '')

export interface ProposalBusiness { name: string; email: string; website: string; proof: string }

export function proposalFileName(p: Pick<ProposalInput, 'title' | 'recipient'>): string {
  return `${`Proposal - ${p.recipient || p.title}`.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120)}.pdf`
}

/** A self-contained A4 page (no scripts, no remote resources), printed to PDF in the main process. */
export function proposalHtml(p: ProposalInput, b: ProposalBusiness, today: string): string {
  const contact = [b.email, b.website].filter(Boolean).map(escape).join(' &nbsp;·&nbsp; ')
  const cards = p.packages.map((x, i) => {
    const money = split(x.price, p.deposit)
    return `<div class="pkg${i === p.recommended ? ' rec' : ''}">
  ${i === p.recommended ? '<p class="tag">Recommended</p>' : ''}
  <h3>${escape(x.name)}</h3>
  <p class="price">${fmt(x.price, p.currency)}</p>
  ${x.summary ? `<p class="sum">${escape(x.summary)}</p>` : ''}
  <ul>${x.deliverables.map((d) => `<li>${escape(d)}</li>`).join('')}</ul>
  <p class="meta">First cut in ${x.turnaround} working ${x.turnaround === 1 ? 'day' : 'days'} · ${x.revisions} ${x.revisions === 1 ? 'round' : 'rounds'} of changes</p>
  ${p.deposit > 0 && p.deposit < 100 ? `<p class="meta">${fmt(money.deposit, p.currency)} to start, ${fmt(money.balance, p.currency)} on delivery</p>` : ''}
</div>`
  }).join('\n')
  return `<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${escape(p.title)}</title>
<style>
  @page { size: A4; margin: 0 }
  * { box-sizing: border-box }
  body { margin: 0; font: 10.5pt/1.5 "Segoe UI", system-ui, sans-serif; color: #1b1d22; }
  .page { padding: 20mm 18mm; }
  header { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1px solid #e2e4e8; padding-bottom: 6mm; }
  .from { font-weight: 600; font-size: 12pt; }
  .contact, .muted { color: #6b707a; font-size: 9pt; }
  h1 { font-size: 22pt; letter-spacing: -0.02em; margin: 10mm 0 1mm; font-weight: 650; }
  h2 { font-size: 10pt; text-transform: uppercase; letter-spacing: 0.06em; color: #6b707a; margin: 8mm 0 2mm; font-weight: 600; }
  p { margin: 0 0 2mm; }
  .grid { display: grid; grid-template-columns: repeat(${p.packages.length}, 1fr); gap: 4mm; margin-top: 3mm; }
  .pkg { border: 1px solid #e2e4e8; border-radius: 3mm; padding: 5mm; break-inside: avoid; }
  .pkg.rec { border: 1.5px solid #1b1d22; }
  .tag { font-size: 8pt; text-transform: uppercase; letter-spacing: 0.08em; font-weight: 600; margin-bottom: 2mm; }
  h3 { margin: 0; font-size: 12pt; }
  .price { font-size: 18pt; font-weight: 650; margin: 1mm 0 2mm; font-variant-numeric: tabular-nums; }
  .sum { color: #3d414a; }
  ul { margin: 2mm 0 3mm; padding-left: 4.5mm; }
  li { margin-bottom: 1mm; }
  .meta { color: #6b707a; font-size: 8.5pt; margin: 0 0 1mm; }
  .terms li { color: #3d414a; }
  footer { margin-top: 10mm; padding-top: 4mm; border-top: 1px solid #e2e4e8; }
</style></head>
<body><div class="page">
<header><div><div class="from">${escape(b.name || 'Video editing')}</div><div class="contact">${contact}</div></div><div class="muted">${longDate(today)}</div></header>
<h1>${escape(p.title)}</h1>
<p class="muted">Prepared for ${escape(p.recipient || 'you')}</p>
${p.goal.trim() ? `<h2>What the video needs to do</h2><p>${lines(p.goal)}</p>` : ''}
${p.approach.trim() ? `<h2>How I will make it</h2><p>${lines(p.approach)}</p>` : ''}
<h2>Options</h2>
<div class="grid">
${cards}
</div>
<h2>Terms</h2>
<ul class="terms">
  ${p.deposit > 0 ? `<li>${p.deposit === 100 ? 'Paid in full' : `${p.deposit}% deposit`} before work starts${p.deposit < 100 ? ', the rest on delivery' : ''}.</li>` : '<li>Paid on delivery.</li>'}
  <li>The timeline starts when the brief, footage and brand files arrive.</li>
  <li>Changes beyond the included rounds, or new scope, are quoted before any work.</li>
  ${p.validUntil ? `<li>This proposal stands until ${longDate(p.validUntil)}.</li>` : ''}
</ul>
${b.proof.trim() ? `<h2>Recent work</h2><p>${lines(b.proof)}</p>` : ''}
<footer class="muted">To go ahead, reply with the option you would like and I will send the deposit invoice and a short brief form.</footer>
</div></body></html>`
}

/** The proposal as plain text, for pasting into an email or a DM when a PDF is too formal. */
export function proposalText(p: ProposalInput, b: Pick<ProposalBusiness, 'name'>): string {
  const money = (n: number) => fmt(n, p.currency)
  const out = [p.title, `For ${p.recipient || 'you'}`, '']
  if (p.goal.trim()) out.push('What the video needs to do', p.goal.trim(), '')
  if (p.approach.trim()) out.push('How I will make it', p.approach.trim(), '')
  out.push('Options')
  p.packages.forEach((x, i) => {
    out.push('', `${x.name}: ${money(x.price)}${i === p.recommended ? ' (recommended)' : ''}`)
    if (x.summary) out.push(x.summary)
    out.push(...x.deliverables.map((d) => `- ${d}`), `- First cut in ${x.turnaround} working ${x.turnaround === 1 ? 'day' : 'days'}, ${x.revisions} ${x.revisions === 1 ? 'round' : 'rounds'} of changes`)
  })
  out.push('', p.deposit > 0 && p.deposit < 100 ? `${p.deposit}% to start, the rest on delivery.` : p.deposit >= 100 ? 'Paid in full before work starts.' : 'Paid on delivery.')
  if (p.validUntil) out.push(`This stands until ${longDate(p.validUntil)}.`)
  out.push('', 'Reply with the option you would like and I will send the deposit invoice and a short brief form.', '', b.name)
  return out.join('\n').trim()
}
