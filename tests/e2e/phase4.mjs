/**
 * Phase 4 end-to-end: parameters in the editor, templates with parameters, New video template values,
 * numbered frame notes, automation and notification settings, editable shortcuts, backups and the
 * Google Sheets dialog. Driven through the built app with an isolated data folder. Makes no AI requests
 * and no requests to Google.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, root, work } from './harness.mjs'

rmSync(join(work, 'phase4'), { recursive: true, force: true })
mkdirSync(join(work, 'phase4'), { recursive: true })
const source = join(work, 'phase4', 'ident')
cpSync(join(root, 'examples', 'made-by-ollie-ident'), source, { recursive: true })

const results = []
const s = await launch('phase4')
const { page, call } = s
const reset = async () => { for (let i = 0; i < 3; i++) await page.keyboard.press('Escape').catch(() => {}) }
const check = async (name, fn) => {
  const started = Date.now()
  try { await fn(); results.push({ name, ok: true }); console.log(`ok   ${name} (${((Date.now() - started) / 1000).toFixed(1)}s)`) }
  catch (error) { results.push({ name, ok: false, error: error.message }); console.log(`FAIL ${name}: ${error.message.split('\n')[0]}`); await s.shot(`p4-fail-${results.length}`); await reset() }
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
const openProject = async (name) => {
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder(/^Search projects, commands/).fill(name)
  await page.keyboard.press('Enter')
  await page.getByTestId('agent-panel').waitFor({ timeout: 60_000 })
}
page.on('dialog', (d) => d.accept())

try {
  await s.size(1600, 960)
  const project = await call('projects.import', { dir: source })
  await page.reload()
  await page.getByRole('navigation', { name: 'Main' }).waitFor()

  await check('the Parameters tab edits text and colour in place, with checkpoints', async () => {
    await openProject(project.name)
    await page.getByRole('radio', { name: 'Parameters' }).click()
    await page.getByTestId('params-panel').waitFor()
    for (const group of ['Text', 'Colours', 'Typography', 'Timing']) await page.locator(`[data-param-group="${group}"]`).waitFor()
    await page.getByLabel('Kicker', { exact: true }).fill('Made by Sam')
    await page.getByRole('textbox', { name: 'Accent', exact: true }).fill('#3a86ff')
    await page.getByText('2 unsaved changes').waitFor()
    await s.shot('p4-01-parameters')
    await page.getByTestId('params-panel').getByRole('button', { name: 'Apply' }).click()
    await page.getByText(/Changed 2 values/).waitFor({ timeout: 30_000 })
    const html = readFileSync(join(source, 'index.html'), 'utf8')
    assert(html.includes('<p id="kicker">Made by Sam</p>') && html.includes('--accent: #3a86ff;'), 'file not changed')
    const labels = (await call('checkpoints.list', { projectId: project.id })).map((c) => c.label ?? c.message ?? '')
    // A "before" checkpoint is only saved when files changed since the last one.
    assert(labels[0] === 'Changed 2 parameters', `checkpoints: ${labels.slice(0, 4).join(' | ')}`)
  })

  await check('a bad value blocks Apply and says why', async () => {
    await page.getByRole('textbox', { name: 'Accent', exact: true }).fill('red; }')
    await page.getByText('Not a colour.').waitFor()
    assert(await page.getByTestId('params-panel').getByRole('button', { name: 'Apply' }).isDisabled(), 'Apply should be disabled')
    await page.getByTestId('params-panel').getByRole('button', { name: 'Reset' }).click()
  })

  let template
  await check('a template keeps parameters you can rename and switch off', async () => {
    template = await call('templates.save', { projectId: project.id, name: 'Ident', description: 'Six-second studio ident', tags: ['ident'], includeMedia: false })
    assert(template.params.length >= 8, `only ${template.params.length} parameters`)
    await nav('Library')
    await page.getByRole('radio', { name: 'Templates' }).click()
    await page.locator(`[data-template="Ident"]`).waitFor()
    await page.getByRole('button', { name: 'Ident actions' }).click()
    await page.getByRole('menuitem', { name: 'Edit details' }).click()
    await page.getByTestId('template-params').waitFor()
    await dialog().getByLabel('Category').fill('Logo animation')
    await dialog().getByRole('checkbox', { name: 'Ask for Muted' }).uncheck()
    const label = dialog().getByTestId('template-params').getByLabel('Label').first()
    await label.fill('Small line above the headline')
    await s.shot('p4-02-template-params')
    await dialog().getByRole('button', { name: 'Save' }).click()
    await page.waitForTimeout(400)
    const saved = (await call('templates.list')).find((t) => t.id === template.id)
    assert(saved.version === 2 && saved.category === 'Logo animation', `version ${saved.version}, category ${saved.category}`)
    assert(!saved.params.find((p) => p.label === 'Muted').enabled, 'Muted should be off')
    template = saved
  })

  let fresh
  await check('New video from the template asks for its values and writes them', async () => {
    await page.getByRole('button', { name: 'New video from Ident' }).click()
    await dialog().getByLabel('Project name').fill('Ident for Northwind')
    await dialog().getByRole('button', { name: 'Continue' }).click()
    await page.getByTestId('template-values').waitFor()
    assert(!(await dialog().getByLabel('Muted', { exact: true }).count()), 'a switched-off parameter is still asked for')
    const first = template.params.find((p) => p.enabled && p.type === 'text')
    await dialog().getByLabel(first.label, { exact: true }).fill('Northwind presents')
    await dialog().getByLabel('Client brief and script').fill('Studio ident for Northwind.')
    await s.shot('p4-03-template-values')
    await dialog().getByRole('button', { name: 'Create project' }).click()
    await page.getByTestId('agent-panel').waitFor({ timeout: 120_000 })
    fresh = (await call('projects.list')).find((p) => p.name === 'Ident for Northwind')
    const html = readFileSync(join(fresh.dir, 'index.html'), 'utf8')
    assert(html.includes('Northwind presents'), 'template value not written')
    assert(html.includes('Made by Sam') || first.label !== 'Small line above the headline', 'other values should come from the template')
    const brief = readFileSync(join(fresh.dir, 'studio', 'BRIEF.md'), 'utf8')
    assert(brief.includes('# Brief: Ident for Northwind') && brief.includes('Studio ident for Northwind.'), brief.slice(0, 200))
    assert((await call('templates.list')).find((t) => t.id === template.id).lastUsedAt, 'last used not recorded')
  })

  await check('numbered frame notes go into the instruction with the marked frame', async () => {
    await page.locator('button[aria-label="Draw on this frame for the editor"]:not([disabled])').click({ timeout: 120_000 })
    const canvas = page.getByTestId('annotate-canvas')
    await canvas.waitFor({ timeout: 60_000 })
    const box = await canvas.boundingBox()
    // Placing a note focuses its field, so typing continues straight into it.
    const note = async (x, y, n, text) => {
      await canvas.click({ position: { x: box.width * x, y: box.height * y } })
      await page.waitForFunction((label) => document.activeElement?.getAttribute('aria-label') === label, `Note ${n}`)
      await page.keyboard.type(text)
    }
    await note(0.2, 0.15, 1, 'Make this line larger')
    await note(0.8, 0.85, 2, 'Move the logo here')
    await page.getByRole('radio', { name: 'Box' }).click()
    await canvas.dragTo(canvas, { sourcePosition: { x: box.width * 0.3, y: box.height * 0.4 }, targetPosition: { x: box.width * 0.6, y: box.height * 0.55 } })
    await page.getByRole('radio', { name: 'Yellow' }).click()
    await s.shot('p4-04-annotate')
    await dialog().getByRole('button', { name: 'Undo', exact: true }).click()
    await dialog().getByRole('button', { name: 'Redo', exact: true }).click()
    await page.getByRole('button', { name: 'Attach to prompt' }).click()
    await page.waitForFunction(() => document.querySelector('textarea[aria-label="Instruction for the agent"]')?.value.includes('Notes on the annotated frame'), null, { timeout: 30_000 })
    const draft = await page.getByLabel('Instruction for the agent').inputValue()
    assert(/Notes on the annotated frame annotated-\w+\.png at [\d:.]+ \(numbers match the marks\):\n1\. \(top left\) Make this line larger\n2\. \(bottom right\) Move the logo here/.test(draft), draft)
    await s.shot('p4-05-notes-in-prompt')
  })

  await check('Settings: automation, notifications, backups and policy', async () => {
    await nav('Settings')
    await page.getByTestId('automation-policy').waitFor()
    await page.getByRole('switch', { name: 'Queue a draft render after a successful edit' }).click()
    await page.getByRole('switch', { name: /When an editor finishes/ }).click()
    await page.waitForTimeout(300)
    const settings = await call('settings.get')
    assert(settings.automation.draftRender === true && settings.notifyAgents === false, JSON.stringify(settings.automation))
    await page.getByRole('button', { name: 'Back up now' }).click()
    await page.getByText(/kept · latest/).waitFor()
    const info = await call('app.backups')
    assert(info.count >= 2, `backups: ${info.count}`)
    await page.getByRole('heading', { name: 'Automation' }).scrollIntoViewIfNeeded()
    await s.shot('p4-06-automation')
  })

  await check('a changed shortcut works in the editor and refuses clashes', async () => {
    await page.getByRole('button', { name: 'Change the keys for Add marker' }).click()
    await page.keyboard.press('k')
    await page.locator('[data-shortcut="marker"] [role="alert"]').getByText(/Pause/).waitFor()
    await page.keyboard.press('b')
    await page.waitForTimeout(300)
    assert((await call('settings.get')).shortcuts.marker === 'B', 'shortcut not saved')
    await page.locator('[data-shortcut="marker"]').scrollIntoViewIfNeeded()
    await s.shot('p4-07-shortcuts')
    await openProject('Ident for Northwind')
    await page.getByTestId('agent-panel').click({ position: { x: 5, y: 5 } }).catch(() => {})
    await page.locator('body').click({ position: { x: 800, y: 300 } })
    const before = (await call('markers.list', { projectId: fresh.id })).length
    await page.keyboard.press('m')
    await page.waitForTimeout(300)
    assert((await call('markers.list', { projectId: fresh.id })).length === before, 'old key still adds a marker')
    await page.keyboard.press('b')
    await page.waitForTimeout(600)
    assert((await call('markers.list', { projectId: fresh.id })).length === before + 1, 'new key did not add a marker')
    await call('settings.set', { shortcuts: {} })
  })

  await check('Google Sheets dialog accepts only Sheets links and explains publishing', async () => {
    await nav('Outreach')
    await page.getByRole('button', { name: 'Import and export' }).click()
    await page.getByRole('menuitem', { name: 'Read Google Sheets' }).click()
    const read = dialog().getByRole('button', { name: 'Read sheet' })
    await dialog().getByLabel('Sheet link').fill('https://example.com/not-a-sheet')
    await dialog().getByText('Paste a docs.google.com/spreadsheets link.').waitFor()
    assert(await read.isDisabled(), 'a non-Sheets link must not be read')
    await dialog().getByLabel('Sheet link').fill('https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#gid=0')
    assert(await read.isEnabled(), 'a Sheets link should be accepted')
    await s.shot('p4-08-sheets')
    await dialog().getByRole('button', { name: 'Cancel' }).click()
  })

  await check('a starter template makes a video that passes the check and renders', async () => {
    await page.evaluate(() => localStorage.setItem('library-tab', 'templates'))
    await nav('Library')
    await page.locator('[data-template="SaaS launch, 15s"]').waitFor({ timeout: 15_000 })
    assert(await page.getByTestId('starter-badge').count() === 3, 'expected three starter templates')
    await page.waitForTimeout(1200)
    await s.shot('p4-03b-starter-templates')
    await page.getByRole('button', { name: 'New video from SaaS launch, 15s' }).click()
    await dialog().getByLabel('Project name').fill('Lumen launch')
    await dialog().getByRole('button', { name: 'Continue' }).click()
    await page.getByTestId('template-values').waitFor()
    await dialog().getByLabel('Hook', { exact: true }).fill('Every launch starts in a spreadsheet.')
    await dialog().getByLabel('Brand name', { exact: true }).fill('Lumen')
    await s.shot('p4-03c-starter-values')
    await dialog().getByRole('button', { name: 'Create project' }).click()
    await page.getByTestId('agent-panel').waitFor({ timeout: 120_000 })
    const made = (await call('projects.list')).find((p) => p.name === 'Lumen launch')
    assert(made.width === 1920 && made.height === 1080 && made.duration === 15, `size ${made.width}x${made.height} ${made.duration}s`)
    const html = readFileSync(join(made.dir, 'index.html'), 'utf8')
    assert(html.includes('Every launch starts in a spreadsheet.') && html.includes('>Lumen<'), 'values not written')
    const report = await call('validate.run', { projectId: made.id })
    assert(!report.failure && report.errorCount === 0, `check: ${JSON.stringify(report.findings.filter((f) => f.severity === 'error')).slice(0, 400)}`)
    let job = await call('render.enqueue', { projectId: made.id, settings: { preset: 'youtube', format: 'mp4', quality: 'draft', fps: 30, resolution: 'native', gpu: false } })
    for (let i = 0; i < 300 && !['completed', 'failed'].includes(job.status); i++) {
      await page.waitForTimeout(1000)
      job = (await call('render.list')).find((j) => j.id === job.id)
    }
    assert(job.status === 'completed', `render ${job.status}: ${job.error ?? ''}`)
    const failed = job.qa.filter((q) => q.status === 'fail')
    assert(!failed.length, `render QA: ${JSON.stringify(failed)}`)
  })

  await check('pages that load on demand open without errors', async () => {
    for (const name of ['Render queue', 'Library', 'Opportunities', 'Outreach', 'Portfolio', 'Finances', 'Settings']) {
      await nav(name)
      await page.getByRole('heading', { level: 1 }).first().waitFor()
    }
    assert(!s.errors.length, s.errors.join(' | '))
  })

  await check('light theme', async () => {
    await call('settings.set', { theme: 'light' })
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    await openProject(project.name)
    await page.getByRole('radio', { name: 'Parameters' }).click()
    await page.getByTestId('params-panel').waitFor()
    await s.shot('p4-09-parameters-light')
    await call('settings.set', { theme: 'dark' })
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  })
} finally {
  console.log('console errors:', JSON.stringify(s.errors.slice(0, 10), null, 1))
  writeFileSync(join(work, 'results-phase4.json'), JSON.stringify(results, null, 2))
  await s.app.close()
  const failed = results.filter((r) => !r.ok).length
  console.log(`${results.length - failed}/${results.length} passed`)
  process.exitCode = failed ? 1 : 0
}
