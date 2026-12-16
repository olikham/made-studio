/** Business growth end to end: the goal plan, drafting the day's messages, the message check, a proposal from a reply to a PDF, and a yes that becomes a client and a deposit invoice. */
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { launch, work } from './harness.mjs'

rmSync(join(work, 'proposals'), { recursive: true, force: true })
let s = await launch('proposals')
let { page, call, app } = s
const fail = []
const check = async (name, run) => {
  try { await run(); console.log(`ok   ${name}`) }
  catch (e) { fail.push(name); console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`); await s.shot(`p-fail-${fail.length}`); for (let i = 0; i < 3; i++) await page.keyboard.press('Escape').catch(() => {}) }
}
const assert = (cond, message) => { if (!cond) throw new Error(message) }
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const main = page.getByRole('navigation', { name: 'Main' })
const list = (kind) => s.call('records.list', { kind })
const pdfPath = join(work, 'proposals', 'proposal.pdf')
page.on('dialog', (d) => d.accept())

try {
  await s.size(1600, 1000)
  const save = (data) => call('records.save', { kind: 'prospects', id: null, data })
  await call('settings.set', { outreach: { idealClient: 'SaaS founders', segments: ['saas', 'app'], offer: '15–30s product ads', firstProject: 'One 15s launch ad', price: 350, proof: 'Cut the Fitly launch ad', weeklyTarget: 15 } })
  const brew = await save({ company: 'Brewbox', name: 'Alex Brewer', email: 'alex@brewbox.test', segment: 'ecommerce', size: 'small', status: 'replied', followUp: day(0),
    history: [{ id: 'h1', at: day(-5), channel: 'Email', summary: 'First message', direction: 'out' }, { id: 'h2', at: day(-1), channel: 'Email', summary: 'We launch a new coffee subscription in January and need ads for Meta. What would it cost?', direction: 'in' }] })
  await save({ company: 'Fitly', name: 'Jo', email: 'jo@fitly.test', segment: 'app', size: 'small', signals: ['running-ads', 'weak-video', 'founder'], status: 'ready', notes: 'Their Meta ad runs 40s before the product shows' })
  await save({ company: 'Pixelpay', name: 'Sam', email: 'sam@pixelpay.test', segment: 'saas', size: 'small', signals: ['launch', 'founder'], status: 'ready', notes: 'Launched on Product Hunt this week' })
  await main.getByRole('button', { name: 'Business', exact: true }).click()
  await main.getByRole('button', { name: 'Outreach', exact: true }).click()
  await page.getByRole('heading', { name: 'Outreach', level: 1 }).waitFor()
  await page.getByRole('radio', { name: 'Today' }).click()
  const signedIn = (await call('editors.list')).some((e) => e.signedIn)

  await check('today turns the profit goal into outreach numbers', async () => {
    const plan = page.getByTestId('goal-plan')
    await plan.waitFor()
    const text = await plan.innerText()
    assert(/£[\d,.]+ profit.*· goal £[\d,]+/.test(text), text)
    assert(/new leads to message/.test(text) && /a week/.test(text), text)
    await s.shot('p-01-goal-plan')
  })

  await check('the message check flags placeholders, clichés and a missing ask', async () => {
    await page.getByTestId('today-Replies to answer').getByText('Brewbox').click()
    const detail = page.getByTestId('prospect-detail')
    await detail.waitFor()
    await detail.getByLabel('Draft message').fill('Hi [name], I hope this finds you well. I would love to help with your ads.')
    const notes = detail.getByTestId('message-check')
    await notes.getByText('Replace [name] before sending.').waitFor()
    await notes.getByText(/No question/).waitFor()
    await notes.getByText(/finds you well/).waitFor()
    await detail.getByLabel('Draft message').fill('Thanks Alex. For a January launch on Meta I would suggest three short hooks to test. Shall I send three options with prices?')
    await notes.waitFor({ state: 'detached' })
    await s.shot('p-03-message-check')
  })

  await check('a proposal starts from the rate card with their goal already in it', async () => {
    await page.getByTestId('prospect-detail').getByRole('button', { name: 'Write proposal' }).click()
    const detail = page.getByTestId('proposal-detail')
    await detail.waitFor()
    assert(await page.getByRole('radio', { name: 'Proposals' }).getAttribute('aria-checked') === 'true', 'proposals view not shown')
    assert((await detail.getByLabel('Proposal title').inputValue()) === 'Video for Brewbox', 'title')
    assert((await detail.getByLabel('Their goal').inputValue()).includes('coffee subscription'), 'goal from their reply')
    assert((await detail.getByTestId('package').count()) === 3, 'three options')
    assert(!(await page.getByTestId('proposal-problems').count()), 'ready to send')
    await detail.getByLabel('Approach').fill('Three 15s hooks for Meta, cut from your product footage, captioned for sound-off viewing.')
    await detail.getByTestId('package').nth(1).getByLabel('Price (GBP)').fill('500')
    await page.waitForTimeout(900)
    const [p] = await list('proposals')
    assert(p.prospectId === brew.id && p.packages[1].price === 500 && p.approach.startsWith('Three'), JSON.stringify(p).slice(0, 300))
    await page.getByTestId('proposal-stats').waitFor()
    await s.shot('p-04-proposal')
  })

  await check('the proposal saves as a PDF', async () => {
    await app.evaluate(({ dialog }, path) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: path }) }, pdfPath)
    await page.getByTestId('proposal-detail').getByRole('button', { name: 'Save PDF' }).click()
    await page.getByText('Proposal saved').waitFor({ timeout: 20_000 })
    assert(existsSync(pdfPath) && readFileSync(pdfPath).subarray(0, 4).toString() === '%PDF', 'no PDF written')
  })

  await check('sending it logs it on the lead and sets a follow-up', async () => {
    await page.getByTestId('proposal-detail').getByRole('button', { name: 'I sent it' }).click()
    await page.getByText('Marked as sent').waitFor()
    await page.waitForTimeout(900)
    const lead = (await list('prospects')).find((p) => p.id === brew.id)
    assert(lead.status === 'proposal' && lead.followUp === day(3), `${lead.status} ${lead.followUp}`)
    assert(lead.history.at(-1).summary.includes('Sent the proposal'), 'history')
    const [p] = await list('proposals')
    assert(p.status === 'sent' && p.sentAt === day(0), p.status)
  })

  await check('a yes makes the client and a draft deposit invoice', async () => {
    await page.getByTestId('proposal-detail').getByRole('button', { name: 'They said yes' }).click()
    const dialog = page.getByRole('dialog', { name: 'They said yes' })
    await dialog.getByRole('radio', { name: /Campaign/ }).click()
    await dialog.getByText('Draft invoice: £600 (50% deposit).', { exact: false }).waitFor()
    await s.shot('p-05-accept')
    await dialog.getByRole('button', { name: 'Accept Campaign' }).click()
    await page.getByText('Brewbox accepted').waitFor()
    const [p] = await list('proposals')
    assert(p.status === 'accepted' && p.chosen === 2 && p.clientId && p.invoiceId, JSON.stringify(p).slice(0, 200))
    const client = (await list('clients')).find((c) => c.id === p.clientId)
    assert(client?.company === 'Brewbox', 'client')
    const invoice = (await list('invoices')).find((i) => i.id === p.invoiceId)
    assert(invoice?.amount === 600 && invoice.status === 'draft' && invoice.clientId === client.id, JSON.stringify(invoice))
    assert((await list('prospects')).find((x) => x.id === brew.id).status === 'won', 'lead won')
    await page.getByTestId('proposal-detail').getByRole('button', { name: 'Start the video' }).waitFor()
    await s.shot('p-06-accepted')
  })

  await check('starting the video carries the price, deadline and brief, and links the project', async () => {
    await page.getByTestId('proposal-detail').getByRole('button', { name: 'Start the video' }).click()
    const name = page.getByLabel('Project name')
    await name.waitFor()
    const [p] = await list('proposals')
    assert((await name.inputValue()) === p.title, `name: ${await name.inputValue()}`)
    await page.getByRole('button', { name: 'Continue' }).click()
    const brief = await page.getByLabel('Client brief and script').inputValue()
    assert(brief.includes('Revision rounds included: 3') && brief.includes('Five 15s cutdowns'), `brief: ${brief.slice(0, 200)}`)
    assert((await page.getByLabel('Project price (£)').inputValue()) === '1200', 'price not filled')
    const deadline = await page.getByLabel('Deadline').inputValue()
    assert(/^\d{4}-\d{2}-\d{2}$/.test(deadline) && deadline > new Date().toISOString().slice(0, 10), `deadline: ${deadline}`)
    await s.shot('p-06b-new-video-from-proposal')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Create project' }).click()
    await page.getByTestId('agent-panel').waitFor({ timeout: 120_000 })
    const projects = await s.call('projects.list')
    const made = projects.find((x) => x.name === p.title)
    assert(made && made.price === 1200 && made.deadline === deadline && made.clientId === p.clientId, `project: ${JSON.stringify(made).slice(0, 300)}`)
    const [linked] = await list('proposals')
    assert(linked.projectId === made.id, 'proposal not linked to the project')
    if (!(await main.getByRole('button', { name: 'Outreach', exact: true }).count())) await main.getByRole('button', { name: 'Business', exact: true }).click()
    await main.getByRole('button', { name: 'Outreach', exact: true }).click()
    await page.getByRole('heading', { name: 'Outreach', level: 1 }).waitFor()
    await page.evaluate((id) => window.__app?.setState?.({ focus: id }), linked.id)
    await page.getByRole('radio', { name: 'Proposals' }).click()
    await page.getByLabel('Show').click().catch(() => {})
    await page.getByRole('option', { name: 'All' }).click().catch(() => {})
    await page.getByText(linked.title).first().click()
    await page.getByTestId('proposal-detail').getByRole('button', { name: 'Open project' }).waitFor({ timeout: 10_000 })
    await s.shot('p-06c-open-project')
  })

  await check('the playbook keeps the rate card and shows what is working', async () => {
    await page.getByRole('radio', { name: 'Playbook' }).click()
    const card = page.getByTestId('rate-card')
    await card.waitFor()
    await card.getByLabel('Price (£)').first().fill('200')
    await page.waitForTimeout(900)
    const saved = (await call('settings.get')).rateCard
    assert(saved.packages[0].price === 200 && saved.packages.length === 3, JSON.stringify(saved).slice(0, 200))
    await page.getByRole('heading', { name: 'What is working' }).waitFor()
    await page.getByRole('heading', { name: 'Rate card' }).scrollIntoViewIfNeeded()
    await s.shot('p-07-rate-card')
  })

  // Without a signed-in editor, Draft all fills each message from the template. Point both programs somewhere empty and start again.
  if (signedIn) {
    await call('settings.set', { codexPath: join(work, 'proposals', 'missing', 'codex.exe'), claudePath: join(work, 'proposals', 'missing', 'claude.exe') })
    await app.close()
    s = await launch('proposals');
    ({ page, call, app } = s)
    await s.size(1600, 1000)
    const nav = page.getByRole('navigation', { name: 'Main' })
    if (!(await nav.getByRole('button', { name: 'Outreach', exact: true }).isVisible())) await nav.getByRole('button', { name: 'Business', exact: true }).click()
    await nav.getByRole('button', { name: 'Outreach', exact: true }).click()
    await page.getByRole('radio', { name: 'Today' }).click()
  }
  await check('draft all writes every first message waiting today', async () => {
    const bar = page.getByTestId('draft-all')
    await bar.getByText('2 messages to write today.').waitFor()
    await bar.getByRole('button', { name: 'Draft all' }).click()
    await page.getByText('Drafted 2 messages').waitFor({ timeout: 15_000 })
    const drafted = (await list('prospects')).filter((p) => p.status === 'ready' && p.draft.includes('One 15s launch ad'))
    assert(drafted.length === 2, `drafted ${drafted.length}`)
    await page.getByText('drafted, check and send').first().waitFor()
    await s.shot('p-02-drafted')
  })

  await check('no errors in the console', async () => {
    const real = s.errors.filter((e) => !/Autofill|devtools|ERR_FILE_NOT_FOUND/i.test(e))
    assert(!real.length, real.slice(0, 3).join(' | '))
  })
} finally {
  await app.close().catch(() => {})
}
console.log(fail.length ? `\n${fail.length} failed` : '\nall passed')
process.exit(fail.length ? 1 : 0)
