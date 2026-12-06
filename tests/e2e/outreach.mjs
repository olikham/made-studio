/** Outreach end to end: playbook, today's queue, qualifying, a templated message, the cadence, a reply and a win that becomes a client. */
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { launch, work } from './harness.mjs'

rmSync(join(work, 'outreach'), { recursive: true, force: true })
const s = await launch('outreach')
const { page, call } = s
const fail = []
const check = async (name, run) => {
  try { await run(); console.log(`ok   ${name}`) }
  catch (e) { fail.push(name); console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`); await s.shot(`o-fail-${fail.length}`); for (let i = 0; i < 3; i++) await page.keyboard.press('Escape').catch(() => {}) }
}
const assert = (cond, message) => { if (!cond) throw new Error(message) }
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const prospects = () => call('records.list', { kind: 'prospects' })
const main = page.getByRole('navigation', { name: 'Main' })
const detail = () => page.getByTestId('prospect-detail')
page.on('dialog', (d) => d.accept())

try {
  await s.size(1600, 960)
  await main.getByRole('button', { name: 'Business', exact: true }).click()
  await main.getByRole('button', { name: 'Outreach', exact: true }).click()
  await page.getByRole('heading', { name: 'Outreach', level: 1 }).waitFor()

  await check('an empty outreach page points at the next step', async () => {
    await page.getByText('No leads yet').waitFor()
    // AI help outside editing is always ChatGPT: there is no editor to choose.
    assert(!(await page.getByRole('combobox', { name: 'Editor for AI help' }).count()), 'editor picker still shown')
    await page.getByText(/AI help uses ChatGPT|Sign in ChatGPT to use AI help/).first().waitFor()
    await s.shot('o-01-empty')
  })

  await check('the playbook saves who you help and your first offer', async () => {
    await page.getByRole('radio', { name: 'Playbook' }).click()
    const book = page.getByTestId('playbook')
    await book.getByLabel('Ideal client').fill('SaaS and app founders with 3–50 people')
    await book.getByLabel('What you make').fill('15–30s kinetic product ads')
    await book.getByLabel('Small paid first project').fill('One 15s launch ad')
    await book.getByLabel('Its price (£)').fill('350')
    await book.getByRole('button', { name: 'SaaS', exact: true }).click()
    await book.getByRole('button', { name: 'App', exact: true }).click()
    await page.waitForTimeout(900)
    const saved = (await call('settings.get')).outreach
    assert(saved.offer === '15–30s kinetic product ads' && saved.price === 350 && saved.segments.join() === 'saas,app', JSON.stringify(saved))
    await book.getByText('Product Hunt launches').waitFor()
    await s.shot('o-02-playbook')
  })

  await check('today puts replies and due follow-ups first, then only leads that fit', async () => {
    const save = (data) => call('records.save', { kind: 'prospects', id: null, data })
    await save({ company: 'Fitly', name: 'Jo Smith', email: 'jo@fitly.test', segment: 'app', size: 'small', signals: ['running-ads', 'weak-video', 'founder'], status: 'ready', play: 'teardown', notes: 'Their launch ad on Meta runs 40 seconds before the product shows' })
    await save({ company: 'MegaCorp', email: 'press@mega.test', segment: 'saas', size: 'large', signals: ['in-house'], status: 'ready' })
    await save({ company: 'Ledgerly', email: 'sam@ledgerly.test', segment: 'saas', size: 'small', status: 'contacted', followUp: day(-1), history: [{ id: 'h1', at: day(-4), channel: 'Email', summary: 'First message', direction: 'out' }] })
    await save({ company: 'Brewbox', email: 'hi@brewbox.test', segment: 'ecommerce', status: 'replied', followUp: day(0) })
    // Records saved straight through the bridge reach the page when it next loads.
    await main.getByRole('button', { name: 'Clients', exact: true }).click()
    await main.getByRole('button', { name: 'Outreach', exact: true }).click()
    await page.getByRole('radio', { name: 'Today' }).click()
    const groups = page.locator('[data-testid^="today-"]').filter({ has: page.getByRole('heading') })
    await page.getByTestId('today-Replies to answer').getByText('Brewbox').waitFor()
    await page.getByTestId('today-Follow-ups due').getByText('Ledgerly').waitFor()
    const next = page.getByTestId('today-Contact next').getByTestId('today-row')
    assert((await next.first().innerText()).includes('Fitly'), 'the strong lead should come first')
    assert(!(await page.getByTestId('today-row').filter({ hasText: 'MegaCorp' }).count()), 'a poor fit should stay off the daily list')
    const titles = await groups.locator('h3').allInnerTexts()
    assert(titles[0].startsWith('Replies') && titles[1].startsWith('Follow-ups'), titles.join(' | '))
    await s.shot('o-03-today')
  })

  await check('qualifying moves the fit score and explains it', async () => {
    await page.getByTestId('today-Contact next').getByText('Fitly').click()
    await detail().waitFor()
    const score = async () => Number(await detail().getByTestId('fit').locator('p').first().innerText())
    const before = await score()
    assert(before >= 65, `strong lead scored ${before}`)
    await detail().getByRole('button', { name: 'Has an in-house video team' }).click()
    const after = await score()
    assert(after < before, `red flag did not lower the score (${before} → ${after})`)
    await detail().getByText('Has an in-house video team', { exact: true }).last().waitFor()
    await detail().getByRole('button', { name: 'Has an in-house video team' }).click()
    assert(await score() === before, 'score did not come back')
    await s.shot('o-04-qualify')
  })

  await check('a template message uses the facts and the offer, and sending schedules the follow-up', async () => {
    await detail().getByRole('button', { name: 'Template' }).click()
    const text = await detail().getByLabel('Draft message').inputValue()
    assert(text.startsWith('Subject: Quick ideas on your ad') && text.includes('Hi Jo') && text.includes('runs 40 seconds'), text)
    await s.shot('o-05-message')
    await detail().getByRole('button', { name: 'I sent it' }).click()
    await page.waitForTimeout(1200)
    const fitly = (await prospects()).find((p) => p.company === 'Fitly')
    assert(fitly.status === 'contacted' && fitly.history.length === 1 && fitly.history[0].direction === 'out' && fitly.followUp === day(3), JSON.stringify({ ...fitly, research: undefined }))
    assert(fitly.draft === '', 'draft should clear for the next step')
    await detail().getByRole('heading', { name: 'Follow-up 1 of 4' }).waitFor()
    await detail().getByTestId('cadence-note').waitFor()
  })

  await check('a logged reply moves the lead into conversation', async () => {
    await detail().getByRole('button', { name: 'They replied' }).click()
    await detail().getByLabel('Their reply').fill('Interesting, what would a recut cost?')
    await detail().getByRole('button', { name: 'Log reply' }).click()
    await page.waitForTimeout(1200)
    const fitly = (await prospects()).find((p) => p.company === 'Fitly')
    assert(fitly.status === 'replied' && fitly.history.at(-1).direction === 'in', JSON.stringify(fitly.history))
    await detail().getByRole('heading', { name: 'In conversation' }).waitFor()
    await s.shot('o-06-replied')
  })

  await check('winning a lead makes one client and offers to start a video', async () => {
    await detail().getByRole('button', { name: 'Won: make a client' }).click()
    await page.getByText('Fitly is now a client').waitFor()
    const fitly = (await prospects()).find((p) => p.company === 'Fitly')
    const clients = await call('records.list', { kind: 'clients' })
    assert(fitly.status === 'won' && clients.length === 1 && clients[0].id === fitly.clientId && clients[0].email === 'jo@fitly.test', JSON.stringify(clients))
    await detail().getByRole('button', { name: 'Start a video' }).click()
    await page.getByRole('dialog').waitFor()
    await s.shot('o-07-won')
    await page.keyboard.press('Escape')
    await page.getByRole('dialog').waitFor({ state: 'detached' })
  })

  await check('pipeline sorts by fit and suggested leads are added once', async () => {
    const result = await call('outreach.addLeads', { leads: [{ company: 'Shotly', website: 'shotly.app', segment: 'app', size: 'small', facts: 'Launched on Product Hunt this week', source: 'producthunt.com', signals: ['launch'] }, { company: 'Fitly', website: '', segment: 'app', size: 'small', facts: '', source: '', signals: [] }] })
    assert(result.added === 1 && result.duplicates === 1, JSON.stringify(result))
    await main.getByRole('button', { name: 'Clients', exact: true }).click()
    await main.getByRole('button', { name: 'Outreach', exact: true }).click()
    await page.getByRole('radio', { name: 'Pipeline' }).click()
    await page.getByRole('combobox', { name: 'Sort' }).click()
    await page.getByRole('option', { name: 'Best fit' }).click()
    await page.getByRole('combobox', { name: 'Show' }).click()
    await page.getByRole('option', { name: 'All', exact: true }).click()
    const rows = await page.getByTestId('prospect-row').allInnerTexts()
    assert(rows.at(-1).includes('MegaCorp'), rows.join(' | '))
    const editorReady = await page.getByRole('button', { name: 'Find leads' }).first().isEnabled()
    await s.shot('o-08-pipeline')
    if (editorReady) {
      await page.getByRole('button', { name: 'Find leads' }).first().click()
      await page.getByRole('dialog').getByLabel('Focus').waitFor()
      await s.shot('o-09-find')
      await page.keyboard.press('Escape')
    }
  })

  await check('no errors in the console', async () => { assert(!s.errors.length, s.errors.join('\n')) })
} finally {
  await s.app.close()
}
console.log(fail.length ? `\n${fail.length} failed` : '\nall passed')
process.exit(fail.length ? 1 : 0)
