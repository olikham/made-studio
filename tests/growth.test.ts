import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import * as B from '../src/shared/business'
import * as P from '../src/shared/proposals'
import * as G from '../src/shared/growth'
import { DEFAULT_PROFILE } from '../src/shared/outreach'
import { nextInvoiceNumber } from '../src/shared/invoice'

const sandbox = vi.hoisted(() => {
  const dir = `${process.env.TEMP ?? '/tmp'}/made-studio-growth-${process.pid}`
  process.env.MADE_STUDIO_DATA_DIR = `${dir}/data`
  return dir
})
vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), setPath: () => {} }, shell: { trashItem: async () => {} } }))
const { proposalPrompt, readProposal } = await import('../src/main/agents/ask')
const { Business } = await import('../src/main/business')
const { Database } = await import('../src/main/db')
const { SettingsStore } = await import('../src/main/settings')
afterAll(() => rmSync(sandbox, { recursive: true, force: true }))

const stamp = { createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z' }
const lead = (patch: Record<string, unknown> = {}): B.Prospect => ({ ...B.prospectInput.parse({ company: 'Acme', ...patch }), id: crypto.randomUUID(), ...stamp })
const out = (at = '2026-11-20') => ({ id: crypto.randomUUID(), at, channel: 'Email', summary: 'Hi', direction: 'out' as const })
const reply = { id: 'r', at: '2026-11-22', channel: 'Email', summary: 'Sounds good, what would it cost?', direction: 'in' as const }

describe('balance on delivery', async () => {
  const { balanceToInvoice } = await import('../src/shared/invoice')
  const inv = (id: string, amount: number, extra: Record<string, unknown> = {}) => ({ id, projectId: 'p', amount, status: 'sent' as const, rate: 1, ...extra })
  it('is the price less what was raised, drafts counted, void ignored', () => {
    expect(balanceToInvoice(1200, 'p', [inv('a', 600)])).toBe(600)
    expect(balanceToInvoice(1200, 'p', [inv('a', 600), inv('b', 600, { status: 'draft' })])).toBeNull()
    expect(balanceToInvoice(1200, 'p', [inv('a', 600, { status: 'void' })])).toBe(1200)
    expect(balanceToInvoice(1200, 'p', [inv('d', 600, { projectId: '' })], ['d'])).toBe(600)
    expect(balanceToInvoice(1200, 'p', [inv('x', 600, { projectId: 'other' })])).toBe(1200)
    expect(balanceToInvoice(100, 'p', [inv('a', 100, { currency: 'USD', rate: 0.8 })])).toBe(20)
    expect(balanceToInvoice(0, 'p', [])).toBeNull()
  })
})

describe('proposal to project', () => {
  it('fills the price, a working-day deadline, the length and the brief from the chosen package', () => {
    const p = { ...P.newProposal({ recipient: 'Brewbox', goal: 'Sell the January subscription', card: P.DEFAULT_RATE_CARD, today: '2026-12-07' }), chosen: 2, approach: 'Three hooks for Meta.' }
    const f = P.projectFromProposal(p, '2026-12-07')
    expect(f.price).toBe(1200)
    expect(f.type).toBe('Campaign')
    expect(f.deadline).toBe('2026-12-21')
    expect(f.duration).toBe(30)
    expect(f.brief).toContain('Their goal: Sell the January subscription')
    expect(f.brief).toContain('- Five 15s cutdowns')
    expect(f.brief).toContain('Revision rounds included: 3')
    expect(P.projectFromProposal({ ...p, chosen: -1 }, '2026-12-07').price).toBe(450)
  })
  it('counts working days and reads lengths', () => {
    expect(P.addWorkingDays('2026-12-11', 1)).toBe('2026-12-14')
    expect(P.addWorkingDays('2026-12-07', 0)).toBe('2026-12-07')
    expect(P.deliverableSeconds('One 15s vertical ad')).toBe(15)
    expect(P.deliverableSeconds('Three 15–30s ads')).toBe(15)
    expect(P.deliverableSeconds('a 20 second ad')).toBe(20)
    expect(P.deliverableSeconds('Captions and music')).toBeNull()
    expect(P.deliverableSeconds('5 cutdowns')).toBeNull()
  })
})

describe('proposals', () => {
  const base = P.newProposal({ recipient: 'Acme', card: P.DEFAULT_RATE_CARD, today: '2026-12-06', prospectId: 'lead-1' })

  it('starts from the rate card with the middle option recommended and a date it stands until', () => {
    expect(base.packages.map((p) => p.name)).toEqual(['Starter', 'Launch', 'Campaign'])
    expect(base).toMatchObject({ recommended: 1, deposit: 50, validUntil: '2026-12-20', status: 'draft', chosen: -1, prospectId: 'lead-1' })
    expect(P.proposalValue(base)).toBe(450)
    expect(P.proposalValue({ ...base, chosen: 2 })).toBe(1200)
    expect(P.split(450, 50)).toEqual({ deposit: 225, balance: 225 })
    expect(P.split(99.99, 33)).toEqual({ deposit: 33, balance: 66.99 })
  })

  it('says what to fix before it goes out', () => {
    expect(P.proposalProblems(base)).toEqual(['Write their goal in a sentence: what the video has to do for them.'])
    const bad = { ...base, recipient: '', goal: 'Launch [product]', packages: [{ ...base.packages[2] }, { ...base.packages[0], price: 0, deliverables: [] }] }
    const problems = P.proposalProblems(bad)
    expect(problems).toContain('Say who it is for.')
    expect(problems).toContain('Every package needs a price.')
    expect(problems).toContain('List what each package includes.')
    expect(problems).toContain('Order the packages from smallest to largest.')
    expect(problems).toContain('Fill in the [placeholders].')
  })

  it('knows when a sent proposal has expired and when to chase it', () => {
    expect(P.expired({ status: 'sent', validUntil: '2026-12-01' }, '2026-12-06')).toBe(true)
    expect(P.expired({ status: 'draft', validUntil: '2026-12-01' }, '2026-12-06')).toBe(false)
    expect(G.proposalFollowUp('2026-12-01', '2026-12-20')).toBe('2026-12-04')
    expect(G.proposalFollowUp('2026-12-01', '2026-12-02')).toBe('2026-12-02')
  })

  it('prints a safe, self-contained page and a plain-text version', () => {
    const p = { ...base, title: 'Ads <for> Acme', goal: 'Launch the app\non TikTok', approach: '<script>alert(1)</script>' }
    const html = P.proposalHtml(p, { name: 'Made by Ollie', email: 'a@b.c', website: '', proof: '' }, '2026-12-06')
    expect(html).toContain("default-src 'none'")
    expect(html).toContain('Ads &lt;for&gt; Acme')
    expect(html).not.toContain('<script>')
    expect(html).toContain('Launch the app<br>on TikTok')
    expect(html).toContain('Recommended')
    expect(html).toContain('£225 to start, £225 on delivery')
    expect(html).toContain('20 December 2026')
    const text = P.proposalText(p, { name: 'Made by Ollie' })
    expect(text).toContain('Launch: £450 (recommended)')
    expect(text).toContain('50% to start, the rest on delivery.')
    expect(P.proposalFileName({ title: 'x', recipient: 'Acme / Co' })).toBe('Proposal - Acme - Co.pdf')
  })

  it('asks ChatGPT for words only: prices, names and the number of options stay', () => {
    const prompt = proposalPrompt(base, { prospect: lead({ history: [reply] }) }, DEFAULT_PROFILE, { name: 'Made by Ollie', website: '' })
    expect(prompt).toContain('never change a price')
    expect(prompt).toContain('Sounds good, what would it cost?')
    expect(prompt).toContain('Launch — £450')
    const answer = JSON.stringify({
      title: 'Launch ads for Acme', goal: 'Get installs.', approach: 'Three hooks.', recommended: 2,
      packages: [{ summary: 'Test', deliverables: ['One ad'] }, { summary: 'Most', deliverables: ['Three ads', 7] }, { summary: 'All', deliverables: [], price: 1 }, { summary: 'extra' }]
    })
    const next = readProposal(base, `Here you go:\n\`\`\`json\n${answer}\n\`\`\``)
    expect(next).toMatchObject({ title: 'Launch ads for Acme', goal: 'Get installs.', approach: 'Three hooks.', recommended: 2 })
    expect(next.packages).toHaveLength(3)
    expect(next.packages.map((p) => p.price)).toEqual([150, 450, 1200])
    expect(next.packages[1].deliverables).toEqual(['Three ads'])
    expect(next.packages[2].deliverables).toEqual(base.packages[2].deliverables)
    expect(readProposal(base, JSON.stringify({ recommended: 9 })).recommended).toBe(1)
    expect(() => readProposal(base, 'no json here')).toThrow()
  })

  it('numbers invoices in the series', () => {
    expect(nextInvoiceNumber([], 2026)).toBe('MBO-2026-001')
    expect(nextInvoiceNumber([{ number: 'MBO-2026-009' }, { number: 'MBO-2025-044' }, { number: 'other' }], 2026)).toBe('MBO-2026-010')
  })
})

describe('goal plan', () => {
  it('turns the profit gap into projects, conversations and messages a week', () => {
    const plan = G.goalPlan({ goal: 2000, profit: 500, booked: 300, dealSize: 400, today: '2026-12-06', prospects: [] })
    expect(plan).toMatchObject({ secured: 800, remaining: 1200, deals: 3, conversations: 12, messages: 100, daysLeft: 26 })
    expect(plan.rates.own).toEqual({ reply: false, win: false })
    expect(plan.perWeek).toBe(Math.ceil(100 / (26 / 7)))
    expect(plan.stretch).toBe(false)
    expect(G.goalPlan({ goal: 2000, profit: 2500, booked: 0, dealSize: 400, today: '2026-12-31', prospects: [] })).toMatchObject({ remaining: 0, deals: 0, messages: 0, daysLeft: 1 })
    // Unpaid money is revenue, not profit: it counts at the share that has been profit so far.
    expect(G.goalPlan({ goal: 2000, profit: 142, booked: 290, dealSize: 400, today: '2026-12-06', prospects: [] }).secured).toBe(432)
    expect(G.goalPlan({ goal: 2000, profit: 142, booked: 290, dealSize: 400, today: '2026-12-06', prospects: [], marginRate: 0.5 }).secured).toBe(287)
    expect(G.marginRate([])).toBe(1)
    expect(G.marginRate([{ received: 160, profit: 142 }])).toBeCloseTo(0.8875)
    expect(G.marginRate([{ received: 100, profit: -50 }])).toBe(0.5)
  })

  it('uses your own rates once there is enough history', () => {
    const contacted = Array.from({ length: 20 }, (_, i) => lead({ status: i < 6 ? 'replied' : 'contacted', history: i < 6 ? [out(), reply] : [out()] }))
    const r = G.rates(contacted)
    expect(r.reply).toBeCloseTo(0.3)
    expect(r.own).toEqual({ reply: true, win: true })
    expect(r.win).toBe(0.05)
    expect(G.typicalDeal({ won: [300, 500], firstPrice: 150 })).toBe(400)
    expect(G.typicalDeal({ won: [500], firstPrice: 150 })).toBe(150)
    expect(G.typicalDeal({ won: [], firstPrice: 0 })).toBe(300)
  })
})

describe('message check', () => {
  it('flags what would stop a reply', () => {
    const notes = G.checkMessage('Hi, I hope this finds you well. My name is Ollie. I make videos. I would love to help. Here is [link]', 'first')
    const text = notes.map((n) => n.text).join('\n')
    expect(notes.filter((n) => n.level === 'warn').map((n) => n.text)).toEqual(['Replace [link] before sending.', 'No question. End with one easy yes-or-no ask.'])
    expect(text).toContain('I hope this finds you well')
    expect(text).toContain('My name is')
    expect(text).toContain('Most sentences start with “I”')
    expect(text).toContain('subject line')
  })

  it('passes a short, specific message with one ask', () => {
    expect(G.checkMessage('Subject: Your launch video\n\nSaw the new Acme app launched on Product Hunt on Tuesday. The demo is great but runs 90s before the first feature. Want a 15s cut for paid social to try?', 'first')).toEqual([])
    const long = `Subject: x\n\n${'word '.repeat(90)}ok?`
    expect(G.checkMessage(long, 'follow-up').map((n) => n.text)[0]).toMatch(/^91 words/)
    expect(G.checkMessage('', 'first')).toEqual([])
  })
})

describe('what is working and past clients', () => {
  it('counts replies by play, type and source', () => {
    const list = [
      lead({ play: 'spec', segment: 'saas', source: 'Product Hunt', history: [out(), reply], status: 'replied' }),
      lead({ play: 'spec', segment: 'saas', source: 'Product Hunt · launch', history: [out()], status: 'contacted' }),
      lead({ play: 'spec', segment: 'ecommerce', source: 'Instagram', history: [out()], status: 'won' }),
      lead({ play: 'teardown', segment: 'saas', source: '', history: [out()] }),
      lead({ play: 'teardown', status: 'research' })
    ]
    const w = G.whatsWorking(list)
    expect(w.contacted).toBe(4)
    expect(w.plays[0]).toMatchObject({ key: 'spec', contacted: 3, replied: 2, won: 1, replyRate: 67 })
    expect(w.plays[1]).toMatchObject({ key: 'teardown', contacted: 1, replyRate: null })
    expect(w.sources.find((s) => s.key === 'Product Hunt')).toMatchObject({ contacted: 2, replied: 1 })
    expect(w.sources.some((s) => s.label === 'No source recorded')).toBe(true)
  })

  it('finds past clients worth a note, and leaves the ones being pitched alone', () => {
    const client = (patch: Record<string, unknown>): B.Client => ({ ...B.clientInput.parse({ name: 'Sam Lee', ...patch }), id: crypto.randomUUID(), ...stamp })
    const quiet = client({ company: 'Quiet Co' })
    const fresh = client({ company: 'Fresh Co' })
    const happy = client({ company: 'Happy Co', testimonials: 'Great work' })
    const pitched = client({ company: 'Pitched Co' })
    const busy = client({ company: 'Busy Co' })
    const pr = (clientId: string, status: string, updatedAt: string) => ({ clientId, status, updatedAt, name: 'Launch ad' })
    const list = G.checkIns({
      today: '2026-12-06',
      clients: [quiet, fresh, happy, pitched, busy],
      projects: [pr(quiet.id, 'delivered', '2026-11-01T10:00:00Z'), pr(fresh.id, 'approved', '2026-12-01T10:00:00Z'), pr(happy.id, 'delivered', '2026-12-01T10:00:00Z'),
        pr(pitched.id, 'delivered', '2026-10-01T00:00:00Z'), pr(busy.id, 'delivered', '2026-10-01T00:00:00Z'), pr(busy.id, 'editing', '2026-12-05T00:00:00Z')],
      prospects: [lead({ clientId: pitched.id, status: 'contacted' })]
    })
    expect(list.map((c) => [c.client.company, c.kind])).toEqual([['Quiet Co', 'repeat'], ['Fresh Co', 'testimonial']])
    expect(list[0].why).toContain('35 days')
    const note = G.checkInMessage(list[0], { sender: 'Ollie', offer: 'One 15s launch ad', lastVideo: 'Launch ad' })
    expect(note).toMatch(/^Hi Sam,/)
    expect(note).toContain('“Launch ad”')
    expect(note).toContain('?')
    expect(G.checkMessage(note, 'first').filter((n) => n.level === 'warn')).toEqual([])
    expect(G.checkInMessage(list[1], { sender: 'Ollie', offer: '', lastVideo: '' })).toContain('two or three sentences')
  })
})

describe('accepting a proposal', () => {
  it('makes the client from the lead, a draft deposit invoice, and marks the lead won, once', () => {
    const db = new Database(join(mkdtempSync(join(tmpdir(), 'msg-')), 'db.sqlite'))
    const settings = new SettingsStore(db)
    expect(settings.get().rateCard).toEqual(P.DEFAULT_RATE_CARD)
    // A saved outreach profile from before the rate card existed still loads.
    settings.set({ outreach: { ...DEFAULT_PROFILE, offer: 'Ads' } })
    expect(settings.get().outreach.offer).toBe('Ads')
    const projects = { list: () => [], get: () => { throw new Error('none') } } as never
    const business = new Business(db, projects, settings, { listTemplates: () => [] } as never)
    const l = business.save('prospects', null, { company: 'Acme', name: 'Jo Bloggs', email: 'jo@acme.com', status: 'proposal' })
    const listing = business.save('opportunities', null, { title: 'Ads for Acme' })
    const proposal = business.save('proposals', null, { ...P.newProposal({ recipient: 'Acme', card: settings.get().rateCard, today: '2026-12-06', prospectId: l.id, opportunityId: listing.id }), status: 'sent' })
    expect(() => business.acceptProposal(proposal.id, 7)).toThrow('Pick the package')
    const first = business.acceptProposal(proposal.id, 2, '2026-12-06')
    expect(first.proposal).toMatchObject({ status: 'accepted', chosen: 2, decidedAt: '2026-12-06', clientId: first.clientId, invoiceId: first.invoiceId })
    expect(business.get('clients', first.clientId)).toMatchObject({ name: 'Jo Bloggs', company: 'Acme', email: 'jo@acme.com' })
    expect(business.get('invoices', first.invoiceId)).toMatchObject({ clientId: first.clientId, amount: 600, status: 'draft', number: 'MBO-2026-001' })
    expect(business.get('prospects', l.id)).toMatchObject({ status: 'won', clientId: first.clientId })
    expect(business.get('opportunities', listing.id).status).toBe('won')
    const again = business.acceptProposal(proposal.id, 2, '2026-12-06')
    expect(again).toMatchObject({ clientId: first.clientId, invoiceId: first.invoiceId })
    expect(business.list('clients')).toHaveLength(1)
    expect(business.list('invoices')).toHaveLength(1)
    // Someone new: a client is made from the name on the proposal.
    const other = business.save('proposals', null, P.newProposal({ recipient: 'Beta Ltd', card: { ...P.DEFAULT_RATE_CARD, deposit: 0 }, today: '2026-12-06' }))
    const r = business.acceptProposal(other.id, 0, '2026-12-06')
    expect(business.get('clients', r.clientId).name).toBe('Beta Ltd')
    expect(business.get('invoices', r.invoiceId)).toMatchObject({ amount: 150, number: 'MBO-2026-002' })
  })

  it('delivery drafts the balance once, counting the proposal deposit', () => {
    const db = new Database(join(mkdtempSync(join(tmpdir(), 'msg-')), 'db.sqlite'))
    const settings = new SettingsStore(db)
    const project = { id: 'proj-1', name: 'Brewbox launch', price: 1200, clientId: '' }
    const projects = { list: () => [project], get: (id: string) => { if (id !== project.id) throw new Error('none'); return project } } as never
    const business = new Business(db, projects, settings, { listTemplates: () => [] } as never)
    const proposal = business.save('proposals', null, { ...P.newProposal({ recipient: 'Brewbox', card: settings.get().rateCard, today: '2026-12-06' }), status: 'sent' })
    const accepted = business.acceptProposal(proposal.id, 2, '2026-12-06')
    project.clientId = accepted.clientId
    business.save('proposals', proposal.id, { ...business.get('proposals', proposal.id), projectId: project.id })
    expect(business.balanceFor(project.id)).toEqual({ amount: 600, currency: 'GBP', projectName: 'Brewbox launch' })
    const draft = business.draftBalanceInvoice(project.id, '2026-12-20')!
    expect(draft).toMatchObject({ amount: 600, status: 'draft', projectId: 'proj-1', clientId: accepted.clientId, dueAt: '2027-01-03', number: 'MBO-2026-002' })
    expect(draft.note).toContain('Balance on delivery')
    expect(business.draftBalanceInvoice(project.id, '2026-12-20')).toBeNull()
    expect(business.balanceFor(project.id)).toBeNull()
    expect(business.list('invoices')).toHaveLength(2)
  })
})
