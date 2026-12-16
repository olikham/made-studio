/**
 * Phase 3 end-to-end: clients and brand kits, listings with AI reading and replies, analysis, outreach CSV,
 * portfolio, finances and Home, driven through the built app with an isolated data folder.
 * `node tests/e2e/phase3.mjs` makes no AI requests. `--live` adds a short Claude reading and reply draft (Haiku).
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, work } from './harness.mjs'

const live = process.argv.includes('--live')
rmSync(join(work, 'phase3'), { recursive: true, force: true })
mkdirSync(join(work, 'phase3'), { recursive: true })
const csvIn = join(work, 'phase3', 'crm.csv')
writeFileSync(csvIn, 'Company,Contact Name,Email,Website,Stage,Deal value,Next follow-up\nAcme Studios,Jo Bloggs,jo@acme.test,acme.test,Emailed,"£1,500",01/12/2026\nBeta Labs,,hello@beta.test,,To research,800,\n')
const csvOut = join(work, 'phase3', 'export.csv')

const results = []
const s = await launch('phase3')
const { page, app, call } = s
const reset = async () => { for (let i = 0; i < 3; i++) await page.keyboard.press('Escape').catch(() => {}) }
const check = async (name, fn) => {
  const started = Date.now()
  try { await fn(); results.push({ name, ok: true }); console.log(`ok   ${name} (${((Date.now() - started) / 1000).toFixed(1)}s)`) }
  catch (error) { results.push({ name, ok: false, error: error.message }); console.log(`FAIL ${name}: ${error.message.split('\n')[0]}`); await s.shot(`p3-fail-${results.length}`); await reset() }
}
const assert = (cond, message) => { if (!cond) throw new Error(message) }
/** Click a page in the sidebar, opening the Business group first when the page sits inside it. */
const nav = async (name) => {
  const main = page.getByRole('navigation', { name: 'Main' })
  const item = main.getByRole('button', { name, exact: true })
  if (!(await item.count())) await main.getByRole('button', { name: 'Business', exact: true }).click()
  await item.click()
}
const dialog = () => page.getByRole('dialog')
page.on('dialog', (d) => d.accept())

try {
  await s.size(1600, 960)
  await call('settings.set', { consent: { claude: true, codex: true }, monthlyProfitGoal: 500 })
  const claude = (await call('editors.list')).find((e) => e.provider === 'claude' && e.signedIn)
  if (claude) await call('editors.update', { id: claude.id, model: 'haiku', effort: 'low' })

  await check('nav shows every business page without phase markers', async () => {
    for (const name of ['Clients', 'Opportunities', 'Outreach', 'Portfolio', 'Finances']) {
      await nav(name)
      await page.getByRole('heading', { name, level: 1 }).waitFor()
    }
    assert(!(await page.getByText('P3').count()), 'phase marker still shown')
  })

  let client
  await check('create a client and fill in the brand kit', async () => {
    await nav('Clients')
    await page.getByRole('button', { name: 'New client' }).first().click()
    await dialog().getByLabel('Name', { exact: true }).fill('Northwind')
    await dialog().getByLabel('Company').fill('Northwind Audio')
    await dialog().getByRole('button', { name: 'Add client' }).click()
    await page.getByTestId('client-detail').waitFor()
    await page.getByLabel('Brand guidelines').fill('Navy and amber. Logo bottom right, never stretched.')
    await page.getByLabel('Preferred editing style').fill('Calm, large type, no zoom transitions')
    await page.getByRole('button', { name: 'Add a brand' }).click()
    await page.getByLabel('Brand name').fill('Aurora')
    await page.getByLabel('Colours').fill('#0B1F3A, #F4B23C')
    await page.getByRole('switch', { name: /Recurring client/ }).click()
    await page.getByLabel('Monthly retainer (£)').fill('300')
    await page.waitForFunction(() => document.querySelector('[data-testid="client-detail"] [role="status"]')?.textContent === 'Saved', null, { timeout: 5000 })
    await page.waitForTimeout(300)
    client = (await call('records.list', { kind: 'clients' }))[0]
    assert(client.brands[0].name === 'Aurora' && client.recurring && client.retainerMonthly === 300, JSON.stringify(client).slice(0, 200))
    await s.shot('p3-01-client')
  })

  let project
  await check('a new video for the client starts from its brand kit', async () => {
    await page.getByTestId('client-detail').getByRole('button', { name: 'New video' }).first().click()
    await dialog().getByLabel('Project name').fill('Northwind spring short')
    await page.waitForTimeout(300)
    await dialog().getByRole('combobox', { name: 'Client' }).click()
    await page.getByRole('option', { name: 'Northwind › Aurora' }).click()
    await dialog().getByLabel('Project type').fill('Product ad')
    await dialog().getByRole('button', { name: 'Continue' }).click()
    const brand = await dialog().getByLabel('Brand guidelines').inputValue()
    assert(brand.includes('Navy and amber') && brand.includes('Brand: Aurora') && brand.includes('Calm, large type'), brand)
    await dialog().getByLabel('Project price (£)').fill('450')
    await dialog().getByRole('button', { name: 'Create project' }).click()
    await page.getByTestId('agent-panel').waitFor({ timeout: 120_000 })
    project = (await call('projects.list')).find((p) => p.name === 'Northwind spring short')
    assert(project.clientId === client.id, 'project not linked to the client')
    assert(project.brand.includes('Navy and amber') && project.client === 'Northwind · Aurora', 'brand kit not saved on the project')
  })

  await check('money: invoice, part payment, expense and time feed Finances and Home', async () => {
    await nav('Finances')
    await page.getByTestId('finances').waitFor()
    await page.getByRole('button', { name: 'Invoice', exact: true }).click()
    await dialog().getByRole('combobox', { name: 'Project' }).click()
    await page.getByRole('option', { name: 'Northwind spring short' }).click()
    await page.waitForTimeout(200)
    assert(await dialog().getByRole('spinbutton', { name: 'Amount' }).inputValue() === '450', 'invoice should take the project price')
    await dialog().getByRole('button', { name: 'Save invoice' }).click()
    await page.getByRole('button', { name: 'Record payment' }).click()
    await dialog().getByRole('combobox', { name: 'For invoice' }).click()
    await page.getByRole('option', { name: /MBO-\d{4}-001/ }).click()
    await dialog().getByRole('spinbutton', { name: 'Amount received' }).fill('200')
    await dialog().getByRole('combobox', { name: 'Currency' }).click()
    await page.getByRole('option', { name: 'USD' }).click()
    await dialog().getByRole('spinbutton', { name: /Exchange rate/ }).fill('0.8')
    await dialog().getByRole('button', { name: 'Record payment' }).click()
    await page.getByRole('button', { name: 'Expense', exact: true }).click()
    await dialog().getByLabel('Description').fill('Claude Pro')
    await dialog().getByRole('spinbutton', { name: 'Amount' }).fill('18')
    await dialog().getByRole('switch', { name: /Repeats monthly/ }).click()
    await dialog().getByRole('button', { name: 'Save expense' }).click()
    await page.getByRole('button', { name: 'Log time' }).click()
    await dialog().getByRole('spinbutton', { name: 'Hours' }).fill('2')
    await dialog().getByRole('button', { name: 'Log time' }).click()
    await page.waitForTimeout(800)
    const month = new Date().toISOString().slice(0, 7)
    const f = await call('business.finance', { month })
    assert(f.received === 160 && f.expenses === 18 && f.profit === 142, `figures ${f.received} ${f.expenses} ${f.profit}`)
    assert(f.outstanding === 290, `outstanding ${f.outstanding}`)
    assert(f.recurringMonthly === 300, `recurring ${f.recurringMonthly}`)
    const row = f.projects.find((p) => p.id === project.id)
    assert(row.minutes === 120 && row.hourly === 80, `project row ${JSON.stringify(row)}`)
    await page.waitForTimeout(1200)
    await s.shot('p3-02-finances')
    await page.getByRole('radio', { name: 'Projects' }).click()
    await page.locator('[data-row="project"]').first().waitFor()
    await s.shot('p3-03-finances-projects')
    await nav('Home')
    await page.getByRole('heading', { name: /^Good (morning|afternoon|evening)$/, level: 1 }).waitFor()
    await page.waitForTimeout(1200)
    await s.shot('p3-04-home')
  })

  await check('delivering a render offers the balance as one draft invoice', async () => {
    // The project is now worth more than the 450 already invoiced, so 550 is left at delivery.
    await call('projects.update', { id: project.id, patch: { price: 1000 } })
    let job = await call('render.enqueue', { projectId: project.id, settings: { preset: 'tiktok', format: 'mp4', quality: 'draft', fps: 30, resolution: 'native', gpu: false } })
    for (let i = 0; i < 300 && !['completed', 'failed'].includes(job.status); i++) {
      await page.waitForTimeout(1000)
      job = (await call('render.list')).find((j) => j.id === job.id)
    }
    assert(job.status === 'completed', `render ${job.status}: ${job.error ?? ''}`)
    await nav('Render queue')
    await page.getByRole('button', { name: 'Deliver' }).first().click()
    const box = page.getByTestId('balance-invoice')
    await box.waitFor({ timeout: 10_000 })
    assert((await box.textContent()).includes('£550.00'), `balance: ${await box.textContent()}`)
    for (const c of await page.getByRole('dialog').getByRole('checkbox').all()) await c.check()
    await s.shot('p3-05b-deliver-balance')
    await page.getByRole('button', { name: 'Create delivery folder' }).click()
    await page.getByText(/Draft invoice MBO-\d{4}-002 for £550\.00/).waitFor({ timeout: 15_000 })
    const invoices = await call('records.list', { kind: 'invoices' })
    const drafts = invoices.filter((i) => i.projectId === project.id && i.status === 'draft')
    assert(drafts.length === 1 && drafts[0].amount === 550, JSON.stringify(drafts))
    assert(await call('invoices.balance', { projectId: project.id }) === null, 'balance still offered')
    // Put things back for the steps that follow.
    await call('records.remove', { kind: 'invoices', id: drafts[0].id })
    await call('projects.update', { id: project.id, patch: { price: 450 } })
  })

  let listing
  await check('add a pasted listing and analyse listings', async () => {
    const add = (data) => call('records.save', { kind: 'opportunities', id: null, data })
    await add({ title: 'Podcast clipper', source: 'Discord · #jobs', style: 'Podcast clips', niche: 'Podcast', budgetMin: 40, budgetMax: 60, currency: 'USD', skills: ['Captions'], recurring: 'yes', client: 'TalkCo' })
    await add({ title: 'Podcast shorts', source: 'Discord · #jobs', style: 'podcast clips', niche: 'Podcast', budgetMax: 50, currency: 'GBP', client: 'TalkCo', inferred: ['style'] })
    await add({ title: 'Brand ad', source: 'Discord · #hiring', style: 'Motion graphics', niche: 'SaaS', budgetMin: 300, budgetMax: 500, currency: 'GBP' })
    await nav('Opportunities')
    await page.getByRole('button', { name: 'Add listing' }).click()
    await dialog().getByLabel('Original message').fill('Hiring: editor for weekly talking head YouTube videos for our fitness channel. $150-200 per video, ongoing work. Must know Premiere and captions. Reference: https://www.youtube.com/watch?v=abc123')
    await dialog().getByLabel('Where you saw it').fill('Discord · #jobs')
    const reading = dialog().getByRole('switch', { name: /Read it and fill in the details/ })
    if (await reading.count() && await reading.isChecked() && !live) await reading.click()
    await dialog().getByRole('button', { name: 'Add listing' }).click()
    await page.getByTestId('opportunity-detail').waitFor()
    listing = (await call('records.list', { kind: 'opportunities' })).find((o) => o.message.includes('fitness channel'))
    assert(listing, 'listing not saved')
    if (live) {
      await page.waitForFunction(() => document.querySelectorAll('[data-testid="opportunity-detail"] [data-inferred]').length > 2, null, { timeout: 240_000 })
      listing = (await call('records.list', { kind: 'opportunities' })).find((o) => o.id === listing.id)
      console.log('      read:', JSON.stringify({ style: listing.style, niche: listing.niche, min: listing.budgetMin, max: listing.budgetMax, cur: listing.currency, rec: listing.recurring, inferred: listing.inferred }))
      assert(listing.budgetMin === 150 && listing.budgetMax === 200 && listing.currency === 'USD', 'budget misread')
      assert(listing.inferred.includes('budgetMin'), 'AI values must be marked')
      await s.shot('p3-05-listing-read')
      // Editing a field confirms it.
      await page.getByTestId('opportunity-detail').getByLabel('Niche').fill('Fitness')
      await page.waitForTimeout(1200)
      listing = (await call('records.list', { kind: 'opportunities' })).find((o) => o.id === listing.id)
      assert(!listing.inferred.includes('niche'), 'editing should confirm the field')
    }
    await page.getByRole('radio', { name: 'Analysis' }).click()
    await page.getByTestId('analysis').waitFor()
    const styles = await page.getByTestId('styles').textContent()
    assert(/Podcast clips/.test(styles), styles)
    await page.getByLabel('Pounds per USD').fill('0.8')
    await page.getByLabel('Pounds per USD').blur()
    await page.waitForTimeout(800)
    const a = await call('business.analysis')
    assert(a.budget.skipped.length === 0 && a.budget.count >= 3, JSON.stringify(a.budget))
    assert(a.coverage.score === 0, 'no portfolio yet, so no coverage')
    await s.shot('p3-06-analysis')
    await page.getByRole('radio', { name: 'Listings' }).click()
  })

  await check('outreach goal shows profit and unpaid money apart, matching Finances', async () => {
    const seeded = await call('records.save', { kind: 'prospects', id: null, data: { company: 'Goalcheck Ltd', name: 'Pat', email: 'pat@goalcheck.test', status: 'ready' } })
    await nav('Home')
    await nav('Outreach')
    await page.getByRole('radio', { name: 'Today' }).click()
    const secured = page.getByTestId('goal-secured')
    await secured.waitFor({ timeout: 10_000 })
    const text = await secured.innerText()
    assert(text.startsWith('£142 profit') && text.includes('£290 invoiced or agreed, not yet paid'), text)
    await s.shot('p3-05c-goal-strip')
    await call('records.remove', { kind: 'prospects', id: seeded.id })
  })

  await check('portfolio piece from the project raises coverage', async () => {
    await nav('Portfolio')
    await page.getByRole('button', { name: 'Add piece' }).first().click()
    await page.getByRole('menuitem', { name: /From “Northwind spring short”/ }).click()
    await page.getByTestId('piece-detail').waitFor({ timeout: 120_000 })
    const piece = (await call('records.list', { kind: 'portfolio' }))[0]
    assert(piece.kind === 'client' && piece.permission === 'not-asked' && piece.aspect === '9:16', JSON.stringify(piece).slice(0, 200))
    assert(piece.thumbUrl, 'no poster frame')
    // Publishing client work without permission is refused, by the interface and by the main process.
    const published = await page.evaluate((p) => window.studio.invoke('records.save', { kind: 'portfolio', id: p.id, data: { ...p, publication: 'published' } }).then(() => 'saved', (e) => e.message), piece)
    assert(/permission/.test(published), `published without permission: ${published}`)
    await page.getByTestId('piece-detail').getByLabel('Editing style').fill('Podcast clips')
    await page.getByRole('combobox', { name: 'Client permission' }).click()
    await page.getByRole('option', { name: 'Granted' }).click()
    await page.getByRole('combobox', { name: 'Publication' }).click()
    await page.getByRole('option', { name: 'Ready to use in applications' }).click()
    await page.waitForTimeout(1200)
    await s.shot('p3-07-portfolio')
    const a = await call('business.analysis')
    assert(a.coverage.score > 0 && a.coverage.covered.some((c) => c.label === 'Podcast clips'), JSON.stringify(a.coverage))
  })

  if (live) {
    await check('live: an editor drafts a reply using a real portfolio piece', async () => {
      await nav('Opportunities')
      await page.locator('[data-testid="opportunity-row"]', { hasText: 'Podcast clipper' }).click()
      await page.getByTestId('opportunity-detail').getByRole('button', { name: 'Draft a reply' }).click()
      await page.waitForFunction(() => (document.querySelector('[aria-label="Reply"]')?.value ?? '').length > 40, null, { timeout: 240_000 })
      const o = (await call('records.list', { kind: 'opportunities' })).find((x) => x.title === 'Podcast clipper')
      const pieces = (await call('records.list', { kind: 'portfolio' })).map((p) => p.id)
      assert(o.portfolioIds.every((id) => pieces.includes(id)), 'reply chose a piece that does not exist')
      assert(o.status === 'interested' || o.status === 'new', 'drafting must not change the status')
      await s.shot('p3-08-reply')
    })
  }

  await check('outreach: CSV import never overwrites, export opens in a spreadsheet', async () => {
    await call('records.save', { kind: 'prospects', id: null, data: { company: 'Acme Studios Ltd', email: 'JO@acme.test', notes: 'Keep this note' } })
    await nav('Outreach')
    await s.chooses([csvIn])
    await page.getByRole('button', { name: 'Import and export' }).click()
    await page.getByRole('menuitem', { name: 'Import CSV' }).click()
    await page.getByText('Imported 1 prospects').waitFor()
    const list = await call('records.list', { kind: 'prospects' })
    assert(list.length === 2 && list.find((p) => p.company === 'Acme Studios Ltd').notes === 'Keep this note', 'existing prospect changed')
    const beta = list.find((p) => p.company === 'Beta Labs')
    assert(beta.value === 800 && beta.status === 'research', JSON.stringify(beta))
    await app.evaluate(({ dialog }, path) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: path }) }, csvOut)
    await page.getByRole('button', { name: 'Import and export' }).click()
    await page.getByRole('menuitem', { name: 'Export CSV' }).click()
    await page.getByText('Prospects exported').waitFor()
    const out = readFileSync(csvOut, 'utf8')
    assert(out.startsWith('﻿Company,Contact name') && out.includes('Beta Labs'), out.slice(0, 120))
    await page.getByRole('radio', { name: 'Pipeline' }).click()
    await page.locator('[data-testid="prospect-row"]', { hasText: 'Beta Labs' }).click()
    await page.getByLabel('Draft message').fill('Subject: Short-form edits for Beta\n\nHi there, …')
    await page.getByRole('button', { name: 'I sent it' }).click()
    await page.waitForTimeout(1200)
    const after = (await call('records.list', { kind: 'prospects' })).find((p) => p.company === 'Beta Labs')
    assert(after.status === 'contacted' && after.history.length === 1 && after.followUp, JSON.stringify(after.history))
    await s.shot('p3-09-outreach')
  })

  await check('reminders: overdue invoice and follow-ups reach Today’s tasks', async () => {
    const inv = (await call('records.list', { kind: 'invoices' }))[0]
    await call('records.save', { kind: 'invoices', id: inv.id, data: { ...inv, dueAt: '2026-01-01' } })
    await call('records.save', { kind: 'opportunities', id: listing.id, data: { ...listing, status: 'applied', followUp: new Date().toISOString().slice(0, 10) } })
    await nav('Finances')
    await nav('Home')
    await page.locator('[data-reminder="invoice"]').waitFor()
    await page.locator('[data-reminder="opportunity"]').waitFor()
    await page.locator('[data-reminder="opportunity"]').click()
    await page.getByTestId('opportunity-detail').waitFor()
  })

  await check('light theme', async () => {
    await call('settings.set', { theme: 'light' })
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    await nav('Finances')
    await page.getByTestId('finances').waitFor()
    await s.shot('p3-10-finances-light')
    await nav('Clients')
    await s.shot('p3-11-clients-light')
    await call('settings.set', { theme: 'dark' })
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  })
} finally {
  console.log('console errors:', JSON.stringify(s.errors.slice(0, 10), null, 1))
  writeFileSync(join(work, 'results-phase3.json'), JSON.stringify(results, null, 2))
  await s.app.close()
  const failed = results.filter((r) => !r.ok).length
  console.log(`${results.length - failed}/${results.length} passed`)
  process.exitCode = failed ? 1 : 0
}
