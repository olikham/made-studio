/**
 * Upgrade set V against the built app: the loudness finish, captions, the cover picker, the delivery pack,
 * the offline review page (opened in a real browser window), comparing two renders and finding a spoken
 * moment from the command menu. A generated talking-head clip is imported, logged and roughly assembled.
 * Uses its own copy of .e2e/smoke; never the real data folders. Nothing is sent anywhere.
 */
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { launch, work } from './harness.mjs'
import { makeTalk } from './make-talk.mjs'

const name = 'delivery'
const talk = makeTalk(join(work, 'media', 'talk.mp4'))
rmSync(join(work, name), { recursive: true, force: true })
cpSync(join(work, 'smoke'), join(work, name), { recursive: true })
const db = new DatabaseSync(join(work, name, 'data', 'made-studio.db'))
const project = db.prepare('SELECT id, dir FROM projects LIMIT 1').get()
const smokeRoot = join(work, 'smoke', 'projects')
if (project.dir.toLowerCase().startsWith(smokeRoot.toLowerCase())) {
  project.dir = join(work, name, 'projects', project.dir.slice(smokeRoot.length + 1))
  db.prepare('UPDATE projects SET dir = ? WHERE id = ?').run(project.dir, project.id)
}
db.prepare('DELETE FROM renders').run()
db.close()
const media = join(work, name, 'media')
mkdirSync(media, { recursive: true })
copyFileSync(talk, join(media, 'talk.mp4'))

const s = await launch(name, { MADE_STUDIO_PROJECTS_ROOT: join(work, name, 'projects') })
const { page, app } = s
const results = []
const check = async (title, fn) => {
  const started = Date.now()
  try { await fn(); results.push({ name: title, ok: true }); console.log(`ok   ${title} (${((Date.now() - started) / 1000).toFixed(1)}s)`) }
  catch (error) { results.push({ name: title, ok: false, error: error.message }); console.log(`FAIL ${title}: ${error.message.split('\n')[0]}`); await s.shot(`v-fail-${results.length}`); await page.keyboard.press('Escape').catch(() => {}) }
}
const assert = (cond, message) => { if (!cond) throw new Error(message) }
const nav = (label) => page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: label, exact: true }).click()
const renderOf = async (settings) => {
  let job = await s.call('render.enqueue', { projectId: project.id, settings: { preset: 'tiktok', format: 'mp4', fps: 30, resolution: 'native', gpu: false, ...settings } })
  for (let i = 0; i < 600 && !['completed', 'failed', 'cancelled'].includes(job.status); i++) {
    await page.waitForTimeout(1000)
    job = (await s.call('render.list')).find((j) => j.id === job.id)
  }
  assert(job.status === 'completed', `render ${job.status}: ${job.error ?? ''}`)
  return job
}

try {
  await s.size(1600, 940)
  await page.evaluate((id) => localStorage.setItem('last-project', id), project.id)
  let first
  let second

  await check('the talk is logged and roughly assembled onto the timeline', async () => {
    await s.call('assets.import', { projectId: project.id, paths: [join(media, 'talk.mp4')] })
    let footage
    for (let i = 0; i < 240; i++) {
      footage = await s.call('footage.get', { projectId: project.id })
      if (!footage.running && footage.logs.length === 1 && !footage.pending) break
      await page.waitForTimeout(1000)
    }
    assert(footage.logs[0]?.speech && footage.logs[0].wordsFile, `not logged: ${JSON.stringify(footage.logs[0])?.slice(0, 200)}`)
    await s.call('assembly.build', { projectId: project.id })
  })

  await check('V2 captions: SRT and VTT from the words as placed on the timeline, fillers left out', async () => {
    const made = await s.call('captions.export', { projectId: project.id })
    assert(made && made.cues > 5, `captions: ${JSON.stringify(made)}`)
    const srt = readFileSync(made.srt, 'utf8')
    assert(srt.startsWith('1\r\n00:00:0'), `srt start: ${srt.slice(0, 60)}`)
    assert(/everyone/i.test(srt.split('\r\n\r\n')[0]), `first cue: ${srt.split('\r\n\r\n')[0]}`)
    assert(!/\b(um|uh)\b/i.test(srt), 'a filler word reached the captions')
    const vtt = readFileSync(made.vtt, 'utf8')
    assert(vtt.startsWith('WEBVTT\n\n00:00:0'), `vtt: ${vtt.slice(0, 40)}`)
    assert(srt.split('\r\n\r\n').every((cue) => (cue.split('\r\n')[2] ?? '').split(' ').length <= 5), 'a cue has more than five words')
  })

  await check('V1 a delivery render is finished to the platform loudness', async () => {
    first = await renderOf({ quality: 'draft', loudness: 'platform' })
    const finish = first.qa.find((q) => q.label === 'Loudness finish')
    const loud = first.qa.find((q) => q.label === 'Loudness')
    assert(finish?.status === 'pass', `finish: ${JSON.stringify(finish)}`)
    assert(loud?.status === 'pass', `loudness after the finish: ${JSON.stringify(loud)}`)
    console.log(`      ${finish.detail} · measured ${loud.detail}`)
    assert(!readdirSync(join(project.dir, 'renders')).some((f) => f.includes('loudness-tmp')), 'temporary file left behind')
  })

  await check('V3 cover: the picker offers frames and saves the chosen one', async () => {
    await nav('Render queue')
    await page.getByTestId('render-more').first().click()
    await page.getByRole('menuitem', { name: /Choose cover/ }).click()
    const options = page.getByTestId('cover-option')
    await options.first().waitFor({ timeout: 60_000 })
    const count = await options.count()
    assert(count >= 3, `only ${count} cover options`)
    await s.shot('v-01-cover-picker')
    await options.nth(2).click()
    await page.getByRole('button', { name: 'Use as cover' }).click()
    await page.getByText('Cover saved').waitFor({ timeout: 30_000 })
    first = (await s.call('render.list')).find((j) => j.id === first.id)
    assert(first.cover && existsSync(first.cover) && existsSync(first.cover.replace(/-cover\.png$/, '-cover-1280.jpg')), `cover files: ${first.cover}`)
  })

  await check('V4 delivery pack: video, captions, cover, README, record and zip', async () => {
    const folder = await s.call('render.deliver', { id: first.id, includeSource: false, zip: true })
    const files = readdirSync(folder)
    for (const f of ['captions.srt', 'captions.vtt', 'cover.png', 'cover-1280.jpg', 'README.txt', 'delivery.json']) assert(files.includes(f), `${f} missing from ${files.join(', ')}`)
    assert(files.some((f) => f.endsWith('.mp4')), 'video missing')
    const readme = readFileSync(join(folder, 'README.txt'), 'utf8')
    assert(/1080×1920, 30 fps/.test(readme) && /captions\.srt/.test(readme) && /cover\.png/.test(readme), readme.slice(0, 400))
    const zips = readdirSync(join(folder, '..')).filter((f) => f.endsWith('.zip'))
    assert(zips.length === 1, `zip: ${zips.join(', ')}`)
  })

  await check('V5 review page: notes made in a browser come back as timed QA issues', async () => {
    await nav('Render queue')
    await page.getByTestId('render-more').first().click()
    await page.getByRole('menuitem', { name: /review page/ }).click()
    await page.getByRole('button', { name: 'Make review page' }).click()
    await page.getByText('Review page ready').waitFor({ timeout: 60_000 })
    const exports = (await s.call('settings.get')).exportsDir
    const find = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((d) => d.isDirectory() ? find(join(dir, d.name)) : d.name === 'review.html' ? [join(dir, d.name)] : [])
    const pagePath = find(exports)[0]
    assert(pagePath, `no review.html under ${exports}`)
    const mainId = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].id)
    await app.evaluate(({ BrowserWindow }, url) => { const w = new BrowserWindow({ width: 1200, height: 800, show: true }); void w.loadURL(url) }, pathToFileURL(pagePath).href)
    let review
    for (let i = 0; i < 50 && !review; i++) { review = app.windows().find((w) => w.url().endsWith('review.html')); if (!review) await page.waitForTimeout(200) }
    assert(review, 'review window did not open')
    const errors = []
    review.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    await review.waitForLoadState('domcontentloaded')
    await review.waitForFunction(() => document.getElementById('video').readyState >= 1, null, { timeout: 15_000 })
    await review.evaluate(() => { document.getElementById('video').currentTime = 2.5 })
    await review.waitForFunction(() => document.getElementById('at').textContent === '0:02.5')
    await review.fill('#draft', 'Make the logo bigger')
    await review.click('#add')
    await review.evaluate(() => { document.getElementById('video').currentTime = 6 })
    await review.waitForFunction(() => document.getElementById('at').textContent === '0:06.0')
    await review.fill('#draft', 'Cut this pause')
    await review.click('#add')
    await review.fill('#draft', 'Love the pace overall')
    await review.click('#general')
    await page.screenshot({ path: join(work, 'shots', 'v-02-review-app.png') }).catch(() => {})
    await review.screenshot({ path: join(work, 'shots', 'v-03-review-page.png') })
    await review.click('#copy')
    await review.waitForFunction(() => /copied/.test(document.getElementById('status').textContent))
    // Windows keeps clipboard text with CRLF line ends.
    const text = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n')
    assert(text === '0:02.5 Make the logo bigger\n0:06.0 Cut this pause\nLove the pace overall', `clipboard: ${JSON.stringify(text)}`)
    assert(!errors.length, `review page errors: ${errors.join(' | ')}`)
    // Close the review window and give the app its focus back, as the client's browser would not have it.
    await app.evaluate(({ BrowserWindow }, id) => { for (const w of BrowserWindow.getAllWindows()) if (w.id !== id) w.destroy(); BrowserWindow.fromId(id).focus() }, mainId)
    const qa = await s.call('qa.clientNotes', { projectId: project.id, text })
    const timed = qa.issues.filter((i) => i.time !== null).map((i) => i.time)
    assert(timed.includes(2.5) && timed.includes(6), `QA issues: ${JSON.stringify(qa.issues.map((i) => [i.time, i.text]))}`)
  })

  await check('V4 a second delivery lists what was fixed since the first', async () => {
    const qa = await s.call('qa.get', { projectId: project.id })
    const logo = qa.issues.find((i) => /logo bigger/.test(i.text))
    await s.call('qa.issue', { projectId: project.id, id: logo.id, done: true })
    const folder = await s.call('render.deliver', { id: first.id, includeSource: false })
    const readme = readFileSync(join(folder, 'README.txt'), 'utf8')
    assert(/version 2/.test(readme) && /Changed since the last version\r\n- .*logo bigger/i.test(readme), readme)
  })

  await check('V6 compare: two renders play as one, side by side and with a wipe', async () => {
    second = await renderOf({ quality: 'draft', loudness: 'off' })
    assert(!second.qa.some((q) => q.label === 'Loudness finish'), 'finish ran with loudness off')
    await nav('Render queue')
    await page.getByTestId('render-more').first().click()
    await page.getByRole('menuitem', { name: /Compare with/ }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Compare versions' })
    await dialog.waitFor()
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid^="compare-"]')].filter((v) => v.tagName === 'VIDEO').every((v) => v.readyState >= 1), null, { timeout: 15_000 })
    await dialog.getByRole('slider', { name: 'Position' }).fill('3')
    await page.waitForTimeout(400)
    const times = await page.evaluate(() => ['older', 'newer'].map((w) => document.querySelector(`[data-testid="compare-${w}"]`).currentTime))
    assert(Math.abs(times[0] - 3) < 0.05 && Math.abs(times[1] - 3) < 0.05, `positions ${times}`)
    await dialog.getByRole('button', { name: 'Play', exact: true }).click()
    await page.waitForTimeout(1200)
    await dialog.getByRole('button', { name: 'Pause', exact: true }).click()
    const after = await page.evaluate(() => ['older', 'newer'].map((w) => document.querySelector(`[data-testid="compare-${w}"]`).currentTime))
    assert(after[1] > 3.5 && Math.abs(after[0] - after[1]) <= 1 / 30 + 0.01, `after playing: ${after}`)
    await s.shot('v-04-compare-side')
    await dialog.getByRole('button', { name: 'Wipe' }).click()
    await page.getByTestId('compare-wipe').waitFor()
    const box = await page.getByRole('slider', { name: 'Wipe position' }).boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x - 150, box.y + box.height / 2, { steps: 5 })
    await page.mouse.up()
    const wipe = Number(await page.getByRole('slider', { name: 'Wipe position' }).getAttribute('aria-valuenow'))
    assert(wipe < 45, `wipe stayed at ${wipe}`)
    await s.shot('v-05-compare-wipe')
    await page.keyboard.press('Escape')
  })

  await check('V7 Ctrl+K finds a spoken phrase and opens the clip at that line', async () => {
    await nav('Home')
    await page.keyboard.press('Control+k')
    await page.getByPlaceholder(/what was said in footage/).fill('thousand quiet')
    const hit = page.getByTestId('said-hit').first()
    await hit.waitFor({ timeout: 10_000 })
    assert(/thousand quiet/i.test(await hit.textContent()), await hit.textContent())
    await s.shot('v-06-said-search')
    await hit.click()
    const log = page.getByTestId('footage-log')
    await log.waitFor({ timeout: 30_000 })
    const picked = page.locator('[data-testid="footage-log"] button[aria-pressed="true"]')
    await picked.first().waitFor({ timeout: 10_000 })
    assert(/thousand quiet/i.test(await picked.first().textContent()), `picked: ${await picked.first().textContent()}`)
    await s.shot('v-07-said-landed')
    await page.keyboard.press('Escape')
  })

  await check('the Renders row holds at 1100×700', async () => {
    await s.size(1100, 700)
    await nav('Render queue')
    await page.waitForTimeout(400)
    const more = await page.getByTestId('render-more').first().boundingBox()
    assert(more && more.x + more.width <= 1100, `More button at ${JSON.stringify(more)}`)
    await s.shot('v-08-renders-1100')
  })

  const bad = s.errors.filter((e) => !/favicon|ResizeObserver/.test(e))
  await check('no console errors', async () => assert(!bad.length, bad.slice(0, 3).join(' | ')))
} finally {
  console.log(`${results.filter((r) => r.ok).length}/${results.length} passed`)
  await s.app.close()
}
process.exit(results.every((r) => r.ok) ? 0 : 1)
