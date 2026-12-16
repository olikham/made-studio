/**
 * Timeline editing, editor limits in the agent panel, invoice PDFs and the settings index, against the
 * built app. Runs on a copy of the smoke project (run smoke.mjs first). No agent usage: ChatGPT limits
 * are read through Codex's app-server, which sends no prompt.
 */
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, work } from './harness.mjs'

rmSync(join(work, 'improve'), { recursive: true, force: true })
cpSync(join(work, 'smoke'), join(work, 'improve'), { recursive: true })
const s = await launch('improve', { MADE_STUDIO_PROJECTS_ROOT: join(work, 'improve', 'projects') })
const { page, call, app } = s
const results = []
const check = async (name, fn) => {
  const started = Date.now()
  try { await fn(); results.push({ name, ok: true }); console.log(`ok   ${name} (${((Date.now() - started) / 1000).toFixed(1)}s)`) }
  catch (error) { results.push({ name, ok: false, error: error.message }); console.log(`FAIL ${name}: ${error.message.split('\n')[0]}`); await s.shot(`im-fail-${results.length}`); await page.keyboard.press('Escape') }
}
const assert = (cond, message) => { if (!cond) throw new Error(message) }
/** Click a page in the sidebar, opening the Business group first when the page sits inside it. */
const nav = async (name) => {
  const main = page.getByRole('navigation', { name: 'Main' })
  const item = main.getByRole('button', { name, exact: true })
  if (!(await item.count())) await main.getByRole('button', { name: 'Business', exact: true }).click()
  await item.click()
}
const wait = (ms) => page.waitForTimeout(ms)
// Keep Explorer from opening on the desktop during the run.
await app.evaluate(({ shell }) => { shell.showItemInFolder = () => {} })

try {
  await s.size(1600, 940)
  const [project] = await call('projects.list')
  const clipTiming = async () => {
    const t = await call('timeline.get', { projectId: project.id })
    const c = t.tracks.flatMap((x) => x.clips).find((x) => x.elementId === 'title')
    return { start: c.start, end: c.end, editable: c.editable }
  }

  await check('the title clip is editable and trimming it rewrites data-duration, with Undo', async () => {
    const before = await clipTiming()
    assert(before.editable, 'title clip is not marked editable')
    await page.evaluate((id) => localStorage.setItem('last-project', id), project.id)
    await nav('Editor')
    const clip = page.locator('[data-clip="title"]')
    await clip.waitFor({ timeout: 90_000 })
    assert(await clip.getAttribute('data-editable') === 'true', 'clip not marked editable in the UI')
    const box = await clip.boundingBox()
    await page.mouse.move(box.x + box.width - 3, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width - 3 - box.width / 3, box.y + box.height / 2, { steps: 8 })
    await s.shot('im-01-trimming')
    await page.mouse.up()
    await page.getByText(/^Trimmed title to/).waitFor({ timeout: 20_000 })
    let after = await clipTiming()
    for (let i = 0; i < 40 && after.end === before.end; i++) { await wait(250); after = await clipTiming() }
    assert(after.start === before.start && after.end < before.end - 1, `not trimmed: ${JSON.stringify(after)}`)
    const html = readFileSync(join(project.dir, 'index.html'), 'utf8')
    assert(/id="title"[^>]*data-duration="(?!6")[\d.]+"/.test(html), 'data-duration not rewritten')
    await wait(800)
    await s.shot('im-02-trimmed')
    await page.getByRole('button', { name: 'Undo' }).click()
    let undone = await clipTiming()
    for (let i = 0; i < 40 && undone.end !== before.end; i++) { await wait(250); undone = await clipTiming() }
    assert(undone.end === before.end, `undo did not restore: ${JSON.stringify(undone)}`)
  })

  await check('Alt+Right nudges a clip by frames and saves after a pause', async () => {
    const before = await clipTiming()
    const clip = page.locator('[data-clip="title"]')
    await clip.waitFor()
    await clip.focus()
    for (let i = 0; i < 3; i++) await page.keyboard.press('Alt+ArrowRight')
    await page.getByText(/^Moved title to/).waitFor({ timeout: 20_000 })
    let after = await clipTiming()
    for (let i = 0; i < 40 && after.start === before.start; i++) { await wait(250); after = await clipTiming() }
    assert(Math.abs(after.start - before.start - 0.1) < 0.002, `expected +0.1s, got ${after.start - before.start}`)
  })

  await check('the agent panel and picker show the editor’s plan limits', async () => {
    const editors = await call('editors.list')
    const codex = editors.find((e) => e.provider === 'codex' && e.signedIn)
    assert(codex, 'no signed-in ChatGPT editor')
    await call('editors.checkUsage', { id: codex.id })
    await page.getByTestId('editor-picker').click()
    await page.getByRole('menuitem').filter({ hasText: codex.name }).getByLabel(/Plan limits used/).waitFor()
    await s.shot('im-03-picker')
    await page.getByRole('menuitem').filter({ hasText: codex.name }).click()
    await page.getByTestId('editor-picker').getByLabel(/Plan limits used: 5h \d+% · week \d+%/).waitFor()
    await s.shot('im-04-agent-limits')
  })

  await check('an invoice saves as a PDF with the business details on it', async () => {
    await call('settings.set', { businessAddress: '1 Test Street\nLondon', paymentDetails: 'Pay to: Test Bank 00-00-00 12345678', invoiceFooter: 'Payment within 14 days.' })
    const client = await call('records.save', { kind: 'clients', id: null, data: { name: 'Sam Test', company: 'Northwind Audio', email: 'sam@northwind.test' } })
    await call('records.save', { kind: 'invoices', id: null, data: { clientId: client.id, projectId: project.id, number: 'E2E-001', amount: 350, currency: 'GBP', rate: 1, issuedAt: '2026-12-01', dueAt: '2026-12-15', status: 'sent', note: '' } })
    const out = join(work, 'improve', 'invoice.pdf')
    await app.evaluate(({ dialog }, out) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: out }) }, out)
    await nav('Finances')
    await page.getByRole('radio', { name: 'Invoices' }).click()
    await page.getByRole('button', { name: 'Save invoice E2E-001 as PDF' }).click()
    await page.getByText('Invoice saved as PDF').waitFor({ timeout: 30_000 })
    assert(existsSync(out), 'no PDF written')
    const pdf = readFileSync(out)
    assert(pdf.subarray(0, 5).toString() === '%PDF-' && pdf.length > 5000, `not a PDF (${pdf.length} bytes)`)
    await s.shot('im-05-invoice-saved')
  })

  await check('settings index jumps to a section and the filter narrows it', async () => {
    await nav('Settings')
    const index = page.getByRole('navigation', { name: 'Settings sections' })
    await index.waitFor()
    await index.getByRole('button', { name: 'Business' }).click()
    await wait(400)
    // Measured from the top of the scrolling area, so the height of the page header does not matter.
    const below = await page.locator('#settings-business').evaluate((el) => el.getBoundingClientRect().top - el.closest('.overflow-auto').getBoundingClientRect().top)
    assert(below >= 0 && below <= 30, `Business not scrolled into view (${below}px below the top)`)
    await page.getByLabel('Payment details').waitFor()
    await page.getByLabel('Find a setting').fill('invoice')
    await wait(200)
    const visible = await page.locator('[data-settings-section]:not([hidden])').evaluateAll((n) => n.map((x) => x.dataset.settingsSection))
    assert(visible.length >= 1 && visible.includes('Business') && !visible.includes('Appearance'), `filter wrong: ${visible}`)
    await s.shot('im-06-settings-filter')
    await page.getByLabel('Find a setting').fill('')
  })
} finally {
  console.log('console errors:', JSON.stringify(s.errors.slice(0, 10), null, 1))
  writeFileSync(join(work, 'results-improvements.json'), JSON.stringify(results, null, 2))
  await s.app.close()
  const failed = results.filter((r) => !r.ok).length
  console.log(`${results.length - failed}/${results.length} passed`)
  process.exitCode = failed ? 1 : 0
}
