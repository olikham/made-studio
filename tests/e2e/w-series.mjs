/**
 * Upgrade set W against the built app. Grows with each item: the bin (W5) first.
 * Uses its own copy of .e2e/smoke; never the real data folders. Nothing is sent anywhere.
 */
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { goTo, launch, work } from './harness.mjs'
import { makeTalk } from './make-talk.mjs'

const name = 'w-series'
rmSync(join(work, name), { recursive: true, force: true })
cpSync(join(work, 'smoke'), join(work, name), { recursive: true })
const db = new DatabaseSync(join(work, name, 'data', 'made-studio.db'))
const project = db.prepare('SELECT id, dir FROM projects LIMIT 1').get()
const smokeRoot = join(work, 'smoke', 'projects')
if (project.dir.toLowerCase().startsWith(smokeRoot.toLowerCase())) {
  project.dir = join(work, name, 'projects', project.dir.slice(smokeRoot.length + 1))
  db.prepare('UPDATE projects SET dir = ? WHERE id = ?').run(project.dir, project.id)
}
// W4: two old draft renders that were never delivered, and a newer one that a tidy must keep.
const tag = `w4-${process.pid}`
const seeded = []
mkdirSync(join(project.dir, 'renders'), { recursive: true })
for (const [n, size, finishedAt] of [['old-a', 300_000, '2026-09-01T10:00:00.000Z'], ['old-b', 200_000, '2026-09-02T10:00:00.000Z'], ['newest', 100_000, '2026-09-03T10:00:00.000Z']]) {
  const output = join(project.dir, 'renders', `${tag}-${n}.mp4`)
  writeFileSync(output, Buffer.alloc(size, 1))
  const id = crypto.randomUUID()
  seeded.push({ id, n, size, output })
  const data = { id, projectId: project.id, projectName: 'Smoke', settings: { preset: 'custom', format: 'mp4', quality: 'draft', fps: 30, resolution: 'native', gpu: false },
    status: 'completed', progress: 1, stage: 'Done', output, error: null, createdAt: finishedAt, startedAt: finishedAt, finishedAt, size, qa: [], url: null, delivered: null }
  db.prepare('INSERT INTO renders(id, projectId, status, data, createdAt) VALUES(?,?,?,?,?)').run(id, project.id, 'completed', JSON.stringify(data), finishedAt)
}
// W6: a delivery ten days ago with no results yet.
{
  const at = new Date(Date.now() - 10 * 86_400_000).toISOString()
  const output = join(project.dir, 'renders', `${tag}-delivered.mp4`)
  writeFileSync(output, Buffer.alloc(50_000, 2))
  const id = crypto.randomUUID()
  const data = { id, projectId: project.id, projectName: 'Smoke', settings: { preset: 'custom', format: 'mp4', quality: 'delivery', fps: 30, resolution: 'native', gpu: false },
    status: 'completed', progress: 1, stage: 'Done', output, error: null, createdAt: '2026-08-01T10:00:00.000Z', startedAt: '2026-08-01T10:00:00.000Z', finishedAt: '2026-08-01T10:05:00.000Z', size: 50_000, qa: [], url: null, delivered: join(work, name, 'exports', 'v1'), deliveredAt: at }
  db.prepare('INSERT INTO renders(id, projectId, status, data, createdAt) VALUES(?,?,?,?,?)').run(id, project.id, 'completed', JSON.stringify(data), '2026-08-01T10:00:00.000Z')
}
db.close()
/** Names in the Windows Recycle Bin (every drive). */
const recycled = () => execFileSync('powershell.exe', ['-NoProfile', '-Command', '(New-Object -ComObject Shell.Application).NameSpace(10).Items() | ForEach-Object { $_.Name }'], { encoding: 'utf8' })

const media = join(work, name, 'media')
mkdirSync(media, { recursive: true })
copyFileSync(makeTalk(join(work, 'media', 'talk.mp4')), join(media, 'talk.mp4'))

const s = await launch(name, { MADE_STUDIO_PROJECTS_ROOT: join(work, name, 'projects') })
const { page, app } = s
const results = []
const check = async (title, fn) => {
  const started = Date.now()
  try { await fn(); results.push({ name: title, ok: true }); console.log(`ok   ${title} (${((Date.now() - started) / 1000).toFixed(1)}s)`) }
  catch (error) { results.push({ name: title, ok: false, error: error.message }); console.log(`FAIL ${title}: ${error.message.split('\n')[0]}`); await s.shot(`w-fail-${results.length}`); await page.keyboard.press('Escape').catch(() => {}) }
}
const assert = (cond, message) => { if (!cond) throw new Error(message) }
const nav = (label) => goTo(page, label)

try {
  // ------------------------------------------------------------------ W5 bin
  await check('W5: deleting a client offers Undo, and Undo brings it back', async () => {
    const client = await s.call('records.save', { kind: 'clients', id: null, data: { name: 'Bin Test Ltd' } })
    await nav('Clients')
    await page.getByText('Bin Test Ltd').first().click()
    await page.getByRole('button', { name: 'Delete client' }).click()
    const toast = page.locator('[data-sonner-toast]').filter({ hasText: 'Client moved to the bin' })
    await toast.waitFor({ timeout: 5000 })
    assert(!(await s.call('records.list', { kind: 'clients' })).some((c) => c.id === client.id), 'client still listed after delete')
    await toast.getByRole('button', { name: 'Undo' }).click()
    await page.waitForFunction(async (id) => (await window.studio.invoke('records.list', { kind: 'clients' })).some((c) => c.id === id), client.id, { timeout: 5000 })
    await s.shot('w5-01-undo')
  })

  await check('W5: Settings → Bin restores a deleted invoice and relinks its payment', async () => {
    const invoice = await s.call('records.save', { kind: 'invoices', id: null, data: { number: 'BIN-1', amount: 240, status: 'sent', issuedAt: '2026-12-01', dueAt: '2026-12-20' } })
    const payment = await s.call('records.save', { kind: 'payments', id: null, data: { amount: 40, receivedAt: '2026-12-02', invoiceId: invoice.id } })
    await s.call('records.remove', { kind: 'invoices', id: invoice.id })
    assert((await s.call('records.list', { kind: 'payments' })).find((p) => p.id === payment.id).invoiceId === '', 'payment kept its link while binned')
    await nav('Settings')
    const bin = page.locator('[data-settings-section="Bin"]')
    await bin.scrollIntoViewIfNeeded()
    const row = bin.getByTestId('bin-list').locator('li').filter({ hasText: 'Invoice BIN-1' })
    await row.waitFor({ timeout: 5000 })
    assert(/gone for good/.test(await row.textContent()), 'no purge date shown')
    await s.shot('w5-02-bin')
    await row.getByRole('button', { name: 'Restore' }).click()
    await row.waitFor({ state: 'detached', timeout: 5000 })
    assert((await s.call('records.list', { kind: 'payments' })).find((p) => p.id === payment.id).invoiceId === invoice.id, 'payment not relinked')
  })

  await check('W5: Delete for good asks first, then removes it from the bin', async () => {
    const piece = await s.call('records.save', { kind: 'expenses', id: null, data: { description: 'Old plugin', amount: 9, spentAt: '2026-12-01' } })
    await s.call('records.remove', { kind: 'expenses', id: piece.id })
    await nav('Projects'); await nav('Settings')
    const row = page.getByTestId('bin-list').locator('li').filter({ hasText: 'Old plugin' })
    await row.scrollIntoViewIfNeeded()
    await row.getByRole('button', { name: 'Delete for good' }).click()
    const dialog = page.getByRole('dialog', { name: 'Delete for good?' })
    await dialog.waitFor()
    assert(/cannot be undone/.test(await dialog.textContent()), 'no warning in the question')
    await dialog.getByRole('button', { name: 'Delete for good' }).click()
    await row.waitFor({ state: 'detached', timeout: 5000 })
    assert(!(await s.call('records.bin')).some((e) => e.id === piece.id), 'still in the bin')
  })

  // ------------------------------------------------------------------ W4 storage
  await s.call('settings.set', { projectsRoot: join(work, name, 'projects'), archiveDir: join(work, name, 'archive') })

  await check('W4: Storage measures each project and the caches', async () => {
    await nav('Settings')
    const group = page.locator('[data-settings-section="Storage"]')
    await group.scrollIntoViewIfNeeded()
    await group.getByRole('button', { name: 'Measure', exact: true }).click()
    const usage = group.getByTestId('storage-usage')
    await usage.waitFor({ timeout: 15000 })
    const text = await usage.textContent()
    assert(/in total/.test(text) && /Preview frames/.test(text), `usage reads: ${text.slice(0, 120)}`)
    const u = await s.call('storage.usage')
    const p = u.projects.find((x) => x.id === project.id)
    assert(p && p.renders >= 600_000, `renders measured as ${p?.renders}`)
    await s.shot('w4-01-usage')
  })

  await check('W4: Tidy moves the old drafts to the Recycle Bin and keeps the newest', async () => {
    const group = page.locator('[data-settings-section="Storage"]')
    await group.getByRole('button', { name: 'Tidy…' }).click()
    const dialog = page.getByRole('dialog', { name: 'Tidy storage' })
    const list = dialog.getByTestId('tidy-list')
    await list.waitFor({ timeout: 10000 })
    const rows = await list.locator('li').allTextContents()
    assert(rows.filter((r) => /draft render/.test(r)).length === 2, `render rows: ${rows.join(' | ')}`)
    // Keep the caches out of it, so the freed bytes are exactly the two renders.
    for (const box of await list.locator('li').filter({ hasNotText: 'draft render' }).getByRole('checkbox').all()) await box.uncheck()
    const go = dialog.getByRole('button', { name: 'Move 2 to the Recycle Bin (488 KB)', exact: true })
    await s.shot('w4-02-tidy')
    await go.click()
    await page.locator('[data-sonner-toast]').filter({ hasText: 'moved to the Recycle Bin' }).first().waitFor({ timeout: 10000 })
    const [a, b, newest] = seeded
    assert(!existsSync(a.output) && !existsSync(b.output), 'old drafts still on disk')
    assert(existsSync(newest.output), 'newest render was removed')
    const bin = recycled()
    assert(bin.includes(`${tag}-old-a`) && bin.includes(`${tag}-old-b`), 'old drafts are not in the Recycle Bin')
    const ids = (await s.call('render.list')).map((j) => j.id)
    assert(!ids.includes(a.id) && ids.includes(newest.id), 'render queue not updated')
  })

  let archivePath = ''
  await check('W4: a delivered project archives to one zip and leaves the list', async () => {
    await s.call('projects.update', { id: project.id, patch: { status: 'delivered' } })
    // The window reads the project list when it starts; a status set through the API needs a reload.
    await page.reload()
    await page.getByRole('navigation', { name: 'Main' }).waitFor()
    await nav('Projects')
    const title = (await s.call('projects.list')).find((p) => p.id === project.id).name
    await page.getByRole('button', { name: `Actions for ${title}`, exact: true }).first().click()
    await page.getByRole('menuitem', { name: 'Archive to a zip…' }).click()
    const dialog = page.getByRole('dialog', { name: /^Archive .* to a zip\?$/ })
    await dialog.waitFor()
    await dialog.getByRole('button', { name: 'Archive', exact: true }).click()
    await page.locator('[data-sonner-toast]').filter({ hasText: 'archived' }).first().waitFor({ timeout: 60000 })
    const archives = await s.call('storage.archives')
    assert(archives.length === 1 && !archives[0].restored, `archives: ${JSON.stringify(archives)}`)
    archivePath = archives[0].path
    assert(existsSync(archivePath), 'zip missing')
    assert(!existsSync(project.dir), 'project folder still there')
    assert(!(await s.call('projects.list')).some((p) => p.id === project.id), 'project still listed')
  })

  await check('W4: Restore brings it back and it passes the check', async () => {
    await nav('Settings')
    const list = page.getByTestId('archive-list')
    await list.scrollIntoViewIfNeeded()
    await s.shot('w4-03-archives')
    await list.locator('li').first().getByRole('button', { name: 'Restore' }).click()
    await list.getByText('In Made Studio').waitFor({ timeout: 60000 })
    const back = (await s.call('projects.list')).find((p) => p.id === project.id)
    assert(back && back.status === 'delivered', 'project not back')
    assert(existsSync(join(back.dir, 'index.html')), 'files not restored')
    const report = await s.call('validate.run', { projectId: project.id })
    assert(report.ok && !report.failure, `check: ${report.failure ?? report.errorCount + ' errors'}`)
  })

  // ------------------------------------------------------------------ W1 captions on the video
  const dirOf = async () => (await s.call('projects.list')).find((p) => p.id === project.id).dir
  await check('W1: the talk is logged and assembled', async () => {
    await s.call('assets.import', { projectId: project.id, paths: [join(media, 'talk.mp4')] })
    let footage
    for (let i = 0; i < 240; i++) {
      footage = await s.call('footage.get', { projectId: project.id })
      if (!footage.running && footage.logs.length === 1 && !footage.pending) break
      await page.waitForTimeout(1000)
    }
    assert(footage.logs[0]?.speech && footage.logs[0].wordsFile, 'talk not logged')
    await s.call('assembly.build', { projectId: project.id })
  })

  await check('W1: Captions on the path opens the looks, and Bold pop goes on the top track', async () => {
    const title = (await s.call('projects.list')).find((p) => p.id === project.id).name
    await nav('Projects')
    await page.getByText(title, { exact: true }).first().click()
    const button = page.getByTestId('path-captions')
    await button.waitFor({ timeout: 15000 })
    await button.click()
    const dialog = page.getByRole('dialog', { name: 'Add captions to the video' })
    await dialog.waitFor()
    await dialog.getByRole('radio', { name: /Bold pop/ }).click()
    await s.shot('w1-01-looks')
    await dialog.getByRole('button', { name: 'Add to the video' }).click()
    await page.locator('[data-sonner-toast]').filter({ hasText: 'Captions on the video' }).first().waitFor({ timeout: 30000 })
    const dir = await dirOf()
    const index = readFileSync(join(dir, 'index.html'), 'utf8')
    assert(/data-studio-captions[^>]*data-composition-src="compositions\/captions.html"/.test(index), 'no captions host in index.html')
    const scene = readFileSync(join(dir, 'compositions', 'captions.html'), 'utf8')
    const cues = scene.match(/class="clip captions-cue"/g)?.length ?? 0
    assert(cues > 5 && /text-transform:uppercase/.test(scene), `scene has ${cues} cues`)
    await button.waitFor({ state: 'detached', timeout: 10000 })
  })

  await check('W1: the check passes with the platform safe zone', async () => {
    const report = await s.call('validate.run', { projectId: project.id })
    assert(report.ok && !report.failure, `check: ${report.failure ?? report.findings.filter((f) => f.severity === 'error').map((f) => f.message).slice(0, 3).join(' | ')}`)
    const unsafe = report.findings.filter((f) => /safe/i.test(`${f.code} ${f.message}`) && /captions/i.test(`${f.selector} ${f.message}`))
    assert(!unsafe.length, `safe zone: ${unsafe.map((f) => f.message).join(' | ')}`)
    await s.shot('w1-02-editor')
  })

  await check('W1: a draft render with the captions passes QA', async () => {
    let job = await s.call('render.enqueue', { projectId: project.id, settings: { preset: 'custom', format: 'mp4', quality: 'draft', fps: 30, resolution: 'native', gpu: false } })
    for (let i = 0; i < 600 && !['completed', 'failed', 'cancelled'].includes(job.status); i++) {
      await page.waitForTimeout(1000)
      job = (await s.call('render.list')).find((j) => j.id === job.id)
    }
    assert(job.status === 'completed', `render ${job.status}: ${job.error ?? ''}`)
    const failed = job.qa.filter((q) => q.status === 'fail')
    assert(!failed.length, `QA: ${failed.map((q) => `${q.label}: ${q.detail ?? ''}`).join(' | ')}`)
  })

  await check('W1: Ctrl+Z takes the captions off', async () => {
    await page.locator('body').click({ position: { x: 5, y: 300 } }).catch(() => {})
    await page.keyboard.press('Control+z')
    const dir = await dirOf()
    for (let i = 0; i < 40 && readFileSync(join(dir, 'index.html'), 'utf8').includes('data-studio-captions'); i++) await page.waitForTimeout(250)
    assert(!readFileSync(join(dir, 'index.html'), 'utf8').includes('data-studio-captions'), 'captions still in index.html after undo')
    await page.getByTestId('path-captions').waitFor({ timeout: 10000 })
  })

  // ------------------------------------------------------------------ W6 results and case studies
  const pages = (file) => (readFileSync(file).toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length
  await check('W6: Home asks for results a week after delivery, and recording them clears it', async () => {
    await nav('Home')
    await page.getByRole('button', { name: /^Needs you/ }).click()
    const reminder = page.locator('[data-reminder="results"]')
    await reminder.waitFor({ timeout: 10000 })
    await reminder.click()
    const dialog = page.getByRole('dialog', { name: /^Results · / })
    await dialog.waitFor()
    await dialog.getByRole('button', { name: 'Add result' }).click()
    await dialog.getByLabel('Views').fill('12,400')
    await dialog.getByLabel('Watched (%)').fill('61')
    await dialog.getByLabel('Clicks').fill('38')
    await s.shot('w6-01-results')
    await dialog.getByRole('button', { name: 'Save result' }).click()
    await dialog.getByText('12,400 views · 61% watched · 38 clicks on TikTok').waitFor({ timeout: 5000 })
    await page.keyboard.press('Escape')
    await reminder.waitFor({ state: 'detached', timeout: 10000 })
  })

  const casePdf = join(work, name, 'case-study.pdf')
  const proposalPdf = join(work, name, 'proposal.pdf')
  const plainPdf = join(work, name, 'proposal-plain.pdf')
  await check('W6: the portfolio piece shows its best result and saves a one-page case study', async () => {
    const piece = await s.call('portfolio.fromProject', { projectId: project.id })
    globalThis.pieceId = piece.id
    await s.call('records.save', { kind: 'portfolio', id: piece.id, data: { ...piece, kind: 'client', permission: 'granted', caseBrief: 'A launch short that had to stop the scroll in a second.', quote: 'Our best launch yet.', quoteBy: 'Ana, Northwind' } })
    await nav('Home'); await nav('Portfolio')
    const card = page.locator(`[data-piece="${piece.title}"]`)
    await card.waitFor({ timeout: 10000 })
    assert(/12,400 views/.test(await card.getByTestId('best-result').textContent()), 'best result not on the card')
    await card.click()
    const detail = page.getByTestId('piece-detail')
    await detail.getByRole('heading', { name: 'Case study' }).scrollIntoViewIfNeeded()
    await s.shot('w6-02-case-study')
    await app.evaluate(({ dialog }, path) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: path }) }, casePdf)
    await detail.getByRole('button', { name: 'Save PDF' }).click()
    await page.locator('[data-sonner-toast]').filter({ hasText: 'Case study saved' }).first().waitFor({ timeout: 20000 })
    assert(readFileSync(casePdf).subarray(0, 4).toString() === '%PDF', 'no PDF')
    assert(pages(casePdf) === 1, `case study has ${pages(casePdf)} pages`)
  })

  await check('W6: a proposal prints its attached case study after the options', async () => {
    const base = { title: 'Launch films for Acme', recipient: 'Acme', packages: [{ name: 'One', price: 400 }, { name: 'Two', price: 800 }] }
    const plain = await s.call('records.save', { kind: 'proposals', id: null, data: base })
    const withCase = await s.call('records.save', { kind: 'proposals', id: null, data: { ...base, caseStudies: [globalThis.pieceId] } })
    await app.evaluate(({ dialog }, path) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: path }) }, plainPdf)
    await s.call('proposals.pdf', { id: plain.id })
    await app.evaluate(({ dialog }, path) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: path }) }, proposalPdf)
    await s.call('proposals.pdf', { id: withCase.id })
    assert(pages(proposalPdf) === pages(plainPdf) + 1, `pages: ${pages(plainPdf)} without, ${pages(proposalPdf)} with`)
    await nav('Outreach')
  })

  // ------------------------------------------------------------------ W7 capacity
  await check('W7: Home shows the coming weeks against the weekly hours', async () => {
    await s.call('settings.set', { weeklyHours: 5, defaultJobHours: 20 })
    await page.reload()
    await nav('Home')
    await page.getByRole('button', { name: /^Needs you/ }).click()
    await page.getByTestId('capacity').first().waitFor({ timeout: 15000 })
    assert(await page.getByTestId('capacity').first().locator('[data-week]').count() === 6, 'not six weeks')
    assert(/your 5 hours/.test(await page.getByTestId('capacity').first().textContent()), 'weekly hours not shown')
  })

  await check('W7: saying yes to a job that does not fit warns and suggests a later deadline, without blocking', async () => {
    const p = await s.call('records.save', { kind: 'proposals', id: null, data: { title: 'Capacity test film', recipient: 'Acme', packages: [{ name: 'Quick', price: 300, turnaround: 2 }] } })
    if (!(await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Outreach', exact: true }).count())) await nav('Business')
    await nav('Outreach')
    await page.getByRole('heading', { name: 'Outreach', level: 1 }).waitFor()
    await page.getByRole('radio', { name: 'Proposals' }).click()
    await page.getByText(p.title).first().click()
    await page.getByTestId('proposal-detail').getByRole('button', { name: 'They said yes' }).click()
    const dialog = page.getByRole('dialog', { name: 'They said yes' })
    const note = dialog.getByTestId('landing')
    await note.waitFor({ timeout: 10000 })
    assert(await note.getAttribute('data-fits') === 'false', 'a 20h job in 2 days at 5h a week should not fit')
    const text = await note.textContent()
    assert(/About 20h \(a starting guess/.test(text) && /push you over/.test(text), `note: ${text}`)
    const suggested = await note.getByTestId('suggested').textContent()
    assert(/\w{3} \d{1,2} \w{3}/.test(suggested), `suggested: ${suggested}`)
    await s.shot('w7-01-landing')
    assert(await dialog.getByRole('button', { name: 'Accept Quick' }).isEnabled(), 'accepting is blocked')
    await dialog.getByRole('button', { name: 'Accept Quick' }).click()
    await dialog.waitFor({ state: 'detached' })
    assert((await s.call('records.list', { kind: 'proposals' })).find((x) => x.id === p.id)?.status === 'accepted', 'not accepted')
  })

  await check('W7: a won listing shows where it lands, and the suggested date can be used', async () => {
    const o = await s.call('records.save', { kind: 'opportunities', id: null, data: { title: 'Weekly shorts for a gym', style: 'Talking head', status: 'won' } })
    await nav('Opportunities')
    await page.getByLabel('Show').click()
    await page.getByRole('option', { name: 'All' }).click()
    await page.getByText(o.title).first().click()
    const note = page.getByTestId('opportunity-detail').getByTestId('landing')
    await note.waitFor({ timeout: 10000 })
    assert(await note.getAttribute('data-fits') === 'false', 'should not fit')
    await note.getByRole('button', { name: /^Use / }).click()
    await page.getByTestId('opportunity-detail').locator('[data-testid="landing"][data-fits="true"]').waitFor({ timeout: 10000 })
    await s.shot('w7-02-won-listing')
    await s.call('settings.set', { weeklyHours: 30, defaultJobHours: 8 })
  })

  // ------------------------------------------------------------------ W2 platform versions
  const fake = fileURLToPath(new URL('./fake-codex-editor.js', import.meta.url))
  let version
  /** The stand-in does every edit here, never an editor of this computer. */
  const useFake = async (dialog, action) => {
    const fakeName = (await s.call('editors.list')).find((e) => e.provider === 'codex').name
    await dialog.getByRole('button', { name: new RegExp(`^Editor for ${action}`) }).click()
    await page.getByRole('menuitem').filter({ hasText: fakeName }).click()
    await dialog.getByRole('button', { name: `Editor for ${action}: ${fakeName}`, exact: true }).waitFor()
  }
  await check('W2: Versions makes a linked square copy and sends the reflow brief to the editor', async () => {
    const settings = await s.call('settings.get')
    await s.call('settings.set', { codexPath: fake, defaultEditor: '', consent: { ...settings.consent, codex: true }, automation: { ...settings.automation, checkAfterEdit: true, reviewRound: false } })
    let editor
    for (let i = 0; i < 20 && !editor?.signedIn; i++) {
      editor = (await s.call('editors.list')).find((e) => e.provider === 'codex')
      if (!editor?.signedIn) await page.waitForTimeout(1500)
    }
    assert(editor?.signedIn, 'fake Codex editor not signed in')
    await s.call('settings.set', { defaultEditor: editor.id })
    await page.reload()
    const title = (await s.call('projects.list')).find((p) => p.id === project.id).name
    await nav('Projects')
    await page.getByText(title, { exact: true }).first().click()
    await page.getByTestId('versions').click()
    await page.getByRole('menuitem', { name: 'Make a version at Square 1:1…' }).click()
    const dialog = page.getByRole('dialog', { name: 'Make a Square 1:1 version' })
    await dialog.waitFor()
    assert(/1080×1080/.test(await dialog.textContent()), 'size not shown')
    await useFake(dialog, 'this version')
    await s.shot('w2-01-version-dialog')
    await dialog.getByRole('button', { name: 'Make the version' }).click()
    await dialog.waitFor({ state: 'detached', timeout: 30000 })
    for (let i = 0; i < 40 && !version; i++) { version = (await s.call('projects.list')).find((p) => p.versionOf === project.id); if (!version) await page.waitForTimeout(250) }
    assert(version && version.width === 1080 && version.height === 1080 && / – 1x1$/.test(version.name), `version: ${JSON.stringify(version)?.slice(0, 200)}`)
    assert(/data-height="1080"/.test(readFileSync(join(version.dir, 'index.html'), 'utf8')), 'canvas not resized')
    await page.getByRole('heading', { name: version.name }).waitFor({ timeout: 15000 })
    let session
    for (let i = 0; i < 600; i++) {
      session = (await s.call('agent.history', { projectId: version.id })).at(-1)
      if (session && session.status !== 'running') break
      await page.waitForTimeout(250)
    }
    assert(session?.status === 'completed', `editor run: ${session?.status ?? 'never started'}`)
    assert(/safe zone/.test(session.prompt) && /Never crop through a face/.test(session.prompt), 'the brief did not reach the editor')
    assert(session.events.some((e) => e.t === 'validation'), 'no check after the edit')
    const menu = page.getByTestId('versions')
    assert(/Versions · 2/.test(await menu.textContent()), 'versions count not shown')
    await s.shot('w2-02-version-edited')
  })

  await check('W2: rendering the original also renders the version, and delivery puts each size in its own folder', async () => {
    const original = (await s.call('projects.list')).find((p) => p.id === project.id)
    await page.getByTestId('versions').click()
    await page.getByRole('menuitem', { name: /^Original/ }).click()
    await page.getByRole('heading', { name: original.name }).waitFor({ timeout: 15000 })
    const before = new Set((await s.call('render.list')).map((j) => j.id))
    await page.getByRole('button', { name: 'Render', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Render' })
    await dialog.waitFor()
    await dialog.getByLabel('Quality').click()
    await page.getByRole('option', { name: 'Draft (fast)' }).click()
    assert(await dialog.getByRole('switch', { name: /Also render the version/ }).isChecked(), 'versions switch off')
    await dialog.getByRole('button', { name: 'Add to queue' }).click()
    await dialog.waitFor({ state: 'detached' })
    let jobs = []
    for (let i = 0; i < 900; i++) {
      jobs = (await s.call('render.list')).filter((j) => !before.has(j.id))
      if (jobs.length === 2 && jobs.every((j) => ['completed', 'failed', 'cancelled'].includes(j.status))) break
      await page.waitForTimeout(1000)
    }
    assert(jobs.length === 2, `${jobs.length} renders queued`)
    for (const j of jobs) assert(j.status === 'completed' && !j.qa.some((q) => q.status === 'fail'), `${j.projectName}: ${j.status} ${j.error ?? ''} ${j.qa.filter((q) => q.status === 'fail').map((q) => q.label).join(',')}`)
    const main = jobs.find((j) => j.projectId === project.id)
    await page.reload()
    await nav('Render queue')
    const row = page.locator(`[data-job="${main.id}"]`)
    await row.waitFor({ timeout: 15000 })
    await row.getByRole('button', { name: 'Deliver' }).click()
    const deliver = page.getByRole('dialog', { name: 'Deliver this render' })
    await deliver.waitFor()
    assert(/Include the version, one folder per size/.test(await deliver.getByTestId('deliver-versions').textContent()), 'versions switch missing in delivery')
    await s.shot('w2-03-deliver')
    await page.keyboard.press('Escape')
    const folder = await s.call('render.deliver', { id: main.id, includeSource: false, zip: false, versions: true })
    const files = readdirSync(join(folder, '1x1'))
    assert(files.length === 1 && files[0].endsWith('-1x1.mp4'), `1x1 folder: ${files}`)
    const info = JSON.parse(readFileSync(join(folder, 'delivery.json'), 'utf8'))
    assert(info.versions?.[0]?.size === '1x1', 'delivery.json has no versions')
    assert(/Other sizes/.test(readFileSync(join(folder, 'README.txt'), 'utf8')), 'README does not list the sizes')
    const vjob = (await s.call('render.list')).find((j) => j.projectId === version.id && j.status === 'completed')
    assert(vjob.delivered, 'the version render is not marked delivered')
  })

  // ------------------------------------------------------------------ W3 hook variants
  let original
  await check('W3: Try other hooks makes three variants from the same start and leaves the original in place', async () => {
    original = readFileSync(join(project.dir, 'index.html'), 'utf8')
    const title = (await s.call('projects.list')).find((p) => p.id === project.id).name
    await nav('Projects')
    await page.getByText(title, { exact: true }).first().click()
    await page.getByRole('heading', { name: title }).waitFor({ timeout: 15000 })
    await page.getByRole('button', { name: 'Project actions' }).click()
    await page.getByRole('menuitem', { name: 'Try other hooks…' }).click()
    const dialog = page.getByRole('dialog', { name: 'Try other hooks' })
    await dialog.waitFor()
    const ideas = ['Open on the finished launch with the line “Shipped in a day.”', 'A question on screen: “Still editing every video yourself?”', 'The product close-up with the strongest line from the talk.']
    for (const [i, idea] of ideas.entries()) await dialog.getByLabel(`Hook ${'ABC'[i]}`).fill(idea)
    await dialog.getByText(/Each idea becomes its own version of the opening \(0\.0–\d\.\ds/).waitFor({ timeout: 10000 })
    await useFake(dialog, 'making the variants')
    await s.shot('w3-01-ideas')
    await dialog.getByRole('button', { name: 'Make 3 variants' }).click()
    let state
    for (let i = 0; i < 900; i++) {
      state = await s.call('hooks.state', { projectId: project.id })
      if (!state.running && state.variants.length) break
      await page.waitForTimeout(1000)
    }
    assert(!state.running && !state.error, `still running or failed: ${state.error}`)
    assert(state.variants.map((v) => v.name).join() === 'hook-a,hook-b,hook-c', `variants: ${state.variants.map((v) => `${v.name}:${v.status}`)}`)
    assert(state.variants[1].idea === ideas[1], 'idea not recorded')
    const sessions = (await s.call('agent.history', { projectId: project.id })).slice(-3)
    assert(sessions.every((x) => /rewrite only the opening hook/.test(x.prompt) && x.status === 'completed'), 'the runs were not scoped hook edits')
    assert(readFileSync(join(project.dir, 'index.html'), 'utf8') === original, 'the project did not go back to the original')
    await dialog.getByTestId('hook-variants').waitFor({ timeout: 10000 })
    await s.shot('w3-02-variants')
  })

  await check('W3: switching to a variant restores its files, and each variant is different', async () => {
    const dialog = page.getByRole('dialog', { name: 'Try other hooks' })
    const files = {}
    for (const name of ['hook-a', 'hook-b', 'hook-c']) {
      await dialog.locator(`[data-hook="${name}"]`).getByRole('button', { name: 'Use this one' }).click()
      await page.locator('[data-sonner-toast]').filter({ hasText: `${'Hook ' + name.slice(-1).toUpperCase()} is in the project now` }).first().waitFor({ timeout: 15000 })
      files[name] = readFileSync(join(project.dir, 'index.html'), 'utf8')
    }
    const set = new Set([original, ...Object.values(files)])
    assert(set.size === 4, 'variants are not distinct from each other and the original')
    await s.call('hooks.use', { projectId: project.id, name: 'hook-b' })
    assert(readFileSync(join(project.dir, 'index.html'), 'utf8') === files['hook-b'], 'switching back to B did not restore B')
  })

  await check('W3: the variants render as drafts and deliver as hook-a, hook-b and hook-c', async () => {
    const dialog = page.getByRole('dialog', { name: 'Try other hooks' })
    const before = new Set((await s.call('render.list')).map((j) => j.id))
    const present = readFileSync(join(project.dir, 'index.html'), 'utf8')
    await dialog.getByRole('button', { name: 'Render all as drafts' }).click()
    let jobs = []
    for (let i = 0; i < 900; i++) {
      jobs = (await s.call('render.list')).filter((j) => !before.has(j.id))
      if (jobs.length === 3 && jobs.every((j) => ['completed', 'failed', 'cancelled'].includes(j.status))) break
      await page.waitForTimeout(1000)
    }
    assert(jobs.length === 3 && jobs.every((j) => j.status === 'completed' && !j.qa.some((q) => q.status === 'fail')), `renders: ${jobs.map((j) => `${j.settings.variant}:${j.status} ${j.error ?? ''}`)}`)
    assert(jobs.map((j) => j.settings.variant).sort().join() === 'hook-a,hook-b,hook-c', 'not one render per variant')
    // A render is reported as completed just before its files are swapped back, while the project is still held.
    const isBack = () => readFileSync(join(project.dir, 'index.html'), 'utf8') === present
    for (let i = 0; i < 60 && !isBack(); i++) await page.waitForTimeout(250)
    assert(isBack(), 'the project files were not put back after the variant renders')
    await page.keyboard.press('Escape')
    const main = (await s.call('render.list')).find((j) => j.projectId === project.id && !j.settings.variant && j.status === 'completed')
    await nav('Render queue')
    const row = page.locator(`[data-job="${main.id}"]`)
    await row.waitFor({ timeout: 15000 })
    await row.getByRole('button', { name: 'Deliver' }).click()
    const deliver = page.getByRole('dialog', { name: 'Deliver this render' })
    await deliver.getByTestId('deliver-hooks').waitFor({ timeout: 5000 })
    assert(/Include the 3 hook variants/.test(await deliver.getByTestId('deliver-hooks').textContent()), 'hooks switch missing')
    await s.shot('w3-03-deliver')
    await page.keyboard.press('Escape')
    const folder = await s.call('render.deliver', { id: main.id, includeSource: false, zip: false, hooks: true })
    const files = readdirSync(folder).filter((f) => /-hook-[abc]\.mp4$/.test(f)).sort()
    assert(files.length === 3 && files[0].endsWith('-hook-a.mp4') && files[2].endsWith('-hook-c.mp4'), `delivery: ${readdirSync(folder)}`)
    const info = JSON.parse(readFileSync(join(folder, 'delivery.json'), 'utf8'))
    assert(info.hooks?.length === 3, 'delivery.json has no hooks')
    assert(/Hook variants for testing/.test(readFileSync(join(folder, 'README.txt'), 'utf8')), 'README does not explain the hooks')
  })

  const bad = s.errors.filter((e) => !/favicon|ResizeObserver/.test(e))
  await check('no console errors', async () => assert(!bad.length, bad.slice(0, 3).join(' | ')))
} finally {
  console.log(`${results.filter((r) => r.ok).length}/${results.length} passed`)
  await s.app.close()
}
process.exit(results.every((r) => r.ok) ? 0 : 1)
