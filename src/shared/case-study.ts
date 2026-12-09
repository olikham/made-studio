/**
 * Results and case studies (W6). How a delivered video performed, typed in by you (nothing is fetched
 * from any platform), the best result of a piece, a nudge a week after delivery, and a one-page case
 * study in the house invoice and proposal style. Pure, so both processes share it and tests run it.
 */
import { z } from 'zod'

const text = (max = 20_000) => z.string().trim().max(max).default('')
const count = z.number().int().min(0).max(10_000_000_000).default(0)

export const RESULT_PLATFORMS = ['tiktok', 'reels', 'shorts', 'youtube', 'linkedin', 'x', 'facebook', 'website', 'ad', 'other'] as const
export type ResultPlatform = (typeof RESULT_PLATFORMS)[number]
export const RESULT_PLATFORM_LABELS: Record<ResultPlatform, string> = {
  tiktok: 'TikTok', reels: 'Instagram Reels', shorts: 'YouTube Shorts', youtube: 'YouTube', linkedin: 'LinkedIn', x: 'X',
  facebook: 'Facebook', website: 'Website', ad: 'Paid ad', other: 'Other'
}

export const resultInput = z.object({
  /** The video it belongs to: a project, or a portfolio piece made outside Made Studio. */
  projectId: z.string().max(40).default(''),
  pieceId: z.string().max(40).default(''),
  platform: z.enum(RESULT_PLATFORMS).default('other'),
  link: text(600),
  views: count,
  /** Average watch time in seconds. */
  watchSeconds: z.number().min(0).max(36_000).default(0),
  /** Percent of the video watched on average (retention). */
  retention: z.number().min(0).max(100).default(0),
  clicks: count,
  sales: count,
  measuredAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Give the date you read the numbers, like 2026-12-01'),
  note: text(400)
})
export type ResultInput = z.infer<typeof resultInput>
export interface Result extends ResultInput { id: string; createdAt: string; updatedAt: string }

/** The result that sells the piece best: most views, then most clicks and sales, then retention. */
export function bestResult<T extends ResultInput>(results: T[]): T | null {
  return [...results].sort((a, b) => b.views - a.views || (b.clicks + b.sales) - (a.clicks + a.sales) || b.retention - a.retention)[0] ?? null
}

const n = (x: number) => x.toLocaleString('en-GB')
/** "12,400 views · 61% watched · 38 clicks on TikTok". Empty parts are left out. */
export function resultLine(r: ResultInput): string {
  const parts = [
    r.views ? `${n(r.views)} ${r.views === 1 ? 'view' : 'views'}` : '',
    r.retention ? `${Math.round(r.retention)}% watched` : '',
    r.watchSeconds ? `${Math.round(r.watchSeconds)}s average watch` : '',
    r.clicks ? `${n(r.clicks)} ${r.clicks === 1 ? 'click' : 'clicks'}` : '',
    r.sales ? `${n(r.sales)} ${r.sales === 1 ? 'sale' : 'sales'}` : ''
  ].filter(Boolean)
  if (!parts.length) return ''
  return `${parts.join(' · ')}${r.platform !== 'other' ? ` on ${RESULT_PLATFORM_LABELS[r.platform]}` : ''}`
}

/** Results belonging to a portfolio piece: its own, and its project's. */
export const resultsFor = <T extends ResultInput>(results: T[], piece: { id: string; projectId: string }): T[] =>
  results.filter((r) => r.pieceId === piece.id || (!!piece.projectId && r.projectId === piece.projectId))

export const RESULTS_AFTER_DAYS = 7
export const RESULTS_UNTIL_DAYS = 45

export interface Delivery { projectId: string; name: string; client: string; at: string }

/**
 * Deliveries old enough for numbers to mean something (7 days) and still recent (45 days) that have no
 * result yet. One per project, its latest delivery. A reminder only: nothing is fetched or sent.
 */
export function resultsWaiting(deliveries: Delivery[], results: Pick<ResultInput, 'projectId'>[], today: string): (Delivery & { due: string })[] {
  const latest = new Map<string, Delivery>()
  for (const d of deliveries) if (!latest.has(d.projectId) || latest.get(d.projectId)!.at < d.at) latest.set(d.projectId, d)
  const day = (iso: string, add: number) => new Date(new Date(iso.slice(0, 10)).getTime() + add * 86_400_000).toISOString().slice(0, 10)
  return [...latest.values()]
    .filter((d) => !results.some((r) => r.projectId === d.projectId))
    .map((d) => ({ ...d, due: day(d.at, RESULTS_AFTER_DAYS) }))
    .filter((d) => d.due <= today && day(d.at, RESULTS_UNTIL_DAYS) >= today)
    .sort((a, b) => a.due.localeCompare(b.due))
}

// ---------------------------------------------------------------- case study page

export interface CaseStudyInput {
  title: string
  client: string
  /** Style, industry, length and shape, as one line. */
  facts: string
  brief: string
  made: string
  quote: string
  quoteBy: string
  link: string
  result: ResultInput | null
  /** A data: URL of the cover (PNG or JPEG), or null. */
  cover: string | null
}
export interface CaseStudyBusiness { name: string; email: string; website: string }

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const lines = (s: string) => escape(s.trim()).replace(/\r?\n/g, '<br>')
const safeCover = (c: string | null) => (c && /^data:image\/(png|jpeg);base64,[a-z0-9+/=]+$/i.test(c) ? c : null)
const safeLink = (l: string) => (/^https?:\/\/[^\s"<>]+$/i.test(l.trim()) ? l.trim() : '')

export const CASE_STUDY_STYLE = `
  .cs { padding: 20mm 18mm; break-before: page; }
  .cs:first-child { break-before: auto; }
  .cs header { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1px solid #e2e4e8; padding-bottom: 6mm; }
  .cs .from { font-weight: 600; font-size: 12pt; }
  .cs .muted { color: #6b707a; font-size: 9pt; }
  .cs .kicker { margin: 9mm 0 1mm; font-size: 9pt; text-transform: uppercase; letter-spacing: 0.08em; color: #6b707a; font-weight: 600; }
  .cs h1 { font-size: 22pt; letter-spacing: -0.02em; margin: 0 0 1mm; font-weight: 650; }
  .cs h2 { font-size: 10pt; text-transform: uppercase; letter-spacing: 0.06em; color: #6b707a; margin: 7mm 0 2mm; font-weight: 600; }
  .cs p { margin: 0 0 2mm; }
  .cs .cover { margin-top: 6mm; max-height: 80mm; max-width: 100%; border-radius: 3mm; display: block; }
  .cs .numbers { display: flex; gap: 4mm; flex-wrap: wrap; margin-top: 2mm; }
  .cs .num { border: 1px solid #e2e4e8; border-radius: 3mm; padding: 4mm 5mm; min-width: 34mm; }
  .cs .num b { display: block; font-size: 18pt; font-weight: 650; font-variant-numeric: tabular-nums; }
  .cs blockquote { margin: 7mm 0 0; padding: 4mm 6mm; border-left: 2px solid #1b1d22; font-size: 12pt; }
  .cs blockquote footer { margin: 2mm 0 0; padding: 0; border: 0; font-size: 9pt; color: #6b707a; }
  .cs a { color: inherit; }
`

/** One case study as a page section, ready to stand alone or follow a proposal. */
export function caseStudyPage(c: CaseStudyInput, b: CaseStudyBusiness): string {
  const r = c.result
  const numbers = r ? [
    r.views ? [n(r.views), r.views === 1 ? 'view' : 'views'] : null,
    r.retention ? [`${Math.round(r.retention)}%`, 'watched on average'] : null,
    r.watchSeconds ? [`${Math.round(r.watchSeconds)}s`, 'average watch time'] : null,
    r.clicks ? [n(r.clicks), r.clicks === 1 ? 'click' : 'clicks'] : null,
    r.sales ? [n(r.sales), r.sales === 1 ? 'sale' : 'sales'] : null
  ].filter((x): x is string[] => !!x) : []
  const cover = safeCover(c.cover)
  const link = safeLink(c.link)
  const contact = [b.email, b.website].filter(Boolean).map(escape).join(' &nbsp;·&nbsp; ')
  return `<section class="cs">
<header><div><div class="from">${escape(b.name || 'Video editing')}</div><div class="muted">${contact}</div></div><div class="muted">Case study</div></header>
<p class="kicker">${escape(c.client || 'Selected work')}</p>
<h1>${escape(c.title)}</h1>
${c.facts ? `<p class="muted">${escape(c.facts)}</p>` : ''}
${cover ? `<img class="cover" src="${cover}" alt="">` : ''}
${c.brief.trim() ? `<h2>The brief</h2><p>${lines(c.brief)}</p>` : ''}
${c.made.trim() ? `<h2>What I made</h2><p>${lines(c.made)}</p>` : ''}
${numbers.length ? `<h2>The result</h2><div class="numbers">${numbers.map(([v, l]) => `<div class="num"><b>${escape(v)}</b><span class="muted">${escape(l)}</span></div>`).join('')}</div>
<p class="muted" style="margin-top:2mm">${r!.platform !== 'other' ? `${escape(RESULT_PLATFORM_LABELS[r!.platform])}, ` : ''}measured ${escape(r!.measuredAt)}${r!.note.trim() ? ` · ${escape(r!.note)}` : ''}</p>` : ''}
${c.quote.trim() ? `<blockquote>“${lines(c.quote)}”${c.quoteBy.trim() ? `<footer>${escape(c.quoteBy)}</footer>` : ''}</blockquote>` : ''}
${link ? `<p class="muted" style="margin-top:6mm">Watch: <a href="${escape(link)}">${escape(link)}</a></p>` : ''}
</section>`
}

/** A one-page PDF document for a case study. Images only from the embedded cover; nothing loads from outside. */
export function caseStudyHtml(c: CaseStudyInput, b: CaseStudyBusiness): string {
  return `<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<title>${escape(c.title)}</title>
<style>
  @page { size: A4; margin: 0 }
  * { box-sizing: border-box }
  body { margin: 0; font: 10.5pt/1.5 "Segoe UI", system-ui, sans-serif; color: #1b1d22; }
${CASE_STUDY_STYLE}
</style></head>
<body>${caseStudyPage(c, b)}</body></html>`
}

export const caseStudyFileName = (title: string) => `case-study-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'video'}.pdf`
