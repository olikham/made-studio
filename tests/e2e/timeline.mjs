/**
 * Timeline readability (U21) against the built app: one named lane per HyperFrames track index, clips too
 * narrow to label show no text but keep their name for tooltips and screen readers, and Shift+Z (or the
 * playback menu) zooms the timeline to the selected clip or range. Uses its own copy of .e2e/smoke with a
 * six-lane composition written in before launch.
 */
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { launch, work } from './harness.mjs'

const name = 'timeline'
rmSync(join(work, name), { recursive: true, force: true })
cpSync(join(work, 'smoke'), join(work, name), { recursive: true })
const db = new DatabaseSync(join(work, name, 'data', 'made-studio.db'))
const project = db.prepare('SELECT id, dir FROM projects LIMIT 1').get()
const smokeRoot = join(work, 'smoke', 'projects')
if (project.dir.toLowerCase().startsWith(smokeRoot.toLowerCase())) {
  project.dir = join(work, name, 'projects', project.dir.slice(smokeRoot.length + 1))
  db.prepare('UPDATE projects SET dir = ? WHERE id = ?').run(project.dir, project.id)
}
db.close()

// Six graphics lanes: a title, three caption rows, a lower third and a tiny flash frame (0.05 s).
const index = join(project.dir, 'index.html')
const clips = [
  '<h1 id="title" class="clip" data-start="0" data-duration="6" data-track-index="0">Aurora launch short</h1>',
  ...[0, 1, 2, 3, 4, 5].map((n) => `<p id="cap-${n}" class="clip cap" data-start="${n}" data-duration="0.9" data-track-index="1">Caption ${n + 1}</p>`),
  ...[0, 1, 2].map((n) => `<p id="cap2-${n}" class="clip cap" data-start="${n * 2}" data-duration="1.5" data-track-index="2">Second line ${n + 1}</p>`),
  '<p id="kicker" class="clip cap" data-start="1" data-duration="3" data-track-index="3">Kicker</p>',
  '<div id="lower-third" class="clip cap" data-start="2" data-duration="3" data-track-index="4">Lower third</div>',
  '<div id="flash" class="clip cap" data-start="3" data-duration="0.05" data-track-index="5">Flash</div>'
].join('\n      ')
writeFileSync(index, readFileSync(index, 'utf8')
  .replace(/<h1 id="title"[^\n]*<\/h1>/, clips)
  .replace('</style>', '  .cap { position: absolute; left: 120px; color: #fff; font-size: 40px; }\n    </style>'))

const s = await launch(name, { MADE_STUDIO_PROJECTS_ROOT: join(work, name, 'projects') })
const { page } = s
const results = []
const check = async (title, fn) => {
  const started = Date.now()
  try { await fn(); results.push({ name: title, ok: true }); console.log(`ok   ${title} (${((Date.now() - started) / 1000).toFixed(1)}s)`) }
  catch (error) { results.push({ name: title, ok: false, error: error.message }); console.log(`FAIL ${title}: ${error.message.split('\n')[0]}`); await s.shot(`t-fail-${results.length}`); await page.keyboard.press('Escape') }
}
const assert = (cond, message) => { if (!cond) throw new Error(message) }
const clipBox = (label) => page.locator(`[data-clip="${label}"]`).first().boundingBox()

try {
  await s.size(1280, 800)
  await page.evaluate((id) => localStorage.setItem('last-project', id), project.id)
  await page.reload()
  await page.getByRole('navigation', { name: 'Main' }).waitFor()
  await page.waitForTimeout(800)
  await page.keyboard.press('Control+3')
  await page.getByTestId('timeline').waitFor({ timeout: 30_000 })
  await page.locator('[data-clip="flash"], [data-clip="Flash"]').first().waitFor({ timeout: 30_000 })
  // The preview loads this composition too (Play becomes available).
  await page.waitForFunction(() => !document.querySelector('button[aria-label="Play"]')?.disabled, null, { timeout: 60_000 })

  await check('each track index gets its own named lane', async () => {
    const lanes = await page.getByTestId('lane').evaluateAll((els) => els.map((e) => e.getAttribute('data-lane')))
    assert(lanes.length === 6, `lanes: ${JSON.stringify(lanes)}`)
    assert(lanes.every((l, i) => l === `graphics ${i + 1}`), `lane names: ${JSON.stringify(lanes)}`)
    // The header text is visible per lane.
    const headers = await page.getByTestId('lane').evaluateAll((els) => els.map((e) => {
      const label = e.firstElementChild.querySelector('[title]')
      const clipped = [...label.querySelectorAll('span')].some((sp) => sp.scrollWidth > sp.clientWidth + 1)
      return { text: label.innerText.replace(/\s+/g, ' ').trim(), clipped }
    }))
    assert(headers[5].text.toLowerCase() === 'graphics 6', `headers ${JSON.stringify(headers)}`)
    assert(headers.every((h) => !h.clipped), `clipped lane names ${JSON.stringify(headers)}`)
    await s.shot('t-lanes')
  })

  await check('a clip too narrow to label shows no text but keeps its name', async () => {
    const flash = page.locator('[data-clip][data-narrow]').first()
    assert(await flash.count() === 1, 'no narrow clip found')
    const info = await flash.evaluate((b) => ({ text: b.textContent.trim(), title: b.getAttribute('title'), aria: b.getAttribute('aria-label'), width: b.getBoundingClientRect().width }))
    assert(info.width < 28, `narrow clip is ${info.width}px`)
    assert(info.text === '', `narrow clip shows "${info.text}"`)
    assert(/Flash|flash/.test(info.title ?? '') && /Flash|flash/.test(info.aria ?? ''), `narrow clip name: ${JSON.stringify(info)}`)
    // Wide clips keep their label.
    const wide = await page.locator('[data-clip]:not([data-narrow])').first().evaluate((b) => b.textContent.trim())
    assert(wide.length > 0, 'a wide clip lost its label')
  })

  await check('with nothing selected, zoom to selection says what to do', async () => {
    await page.getByTestId('timeline').click({ position: { x: 5, y: 5 } }).catch(() => {})
    await page.locator('body').press('Shift+Z')
    await page.getByText('Select a clip or a range first').waitFor({ timeout: 5000 })
  })

  await check('Shift+Z fits the selected clip to the timeline', async () => {
    const before = await clipBox('lower-third') ?? await clipBox('Lower third')
    const lowerThird = page.locator('[data-clip="lower-third"], [data-clip="Lower third"]').first()
    await lowerThird.click()
    await page.keyboard.press('Shift+Z')
    await page.waitForTimeout(300)
    const after = await lowerThird.boundingBox()
    const view = await page.getByTestId('timeline').boundingBox()
    assert(after.width > before.width * 1.5, `clip width ${before.width} → ${after.width}`)
    // The clip is in view and fills most of the lane.
    assert(after.x >= view.x && after.x + after.width <= view.x + view.width + 1, `clip ${JSON.stringify(after)} outside ${JSON.stringify(view)}`)
    assert(after.width > (view.width - 140) * 0.7, `clip fills ${after.width} of ${view.width}`)
    await s.shot('t-zoomed')
  })

  await check('the playback menu offers zoom to selection with its key', async () => {
    await page.getByRole('button', { name: 'Zoom out' }).click()
    await page.getByRole('button', { name: 'Playback options' }).click()
    const item = page.getByRole('menuitem', { name: /Zoom to selection/ })
    await item.waitFor()
    assert(/Shift/.test(await item.textContent()), 'no shortcut shown')
    await page.keyboard.press('Escape')
  })

  const bad = s.errors.filter((e) => !/favicon|ResizeObserver/.test(e))
  await check('no console errors', async () => assert(!bad.length, bad.slice(0, 3).join(' | ')))
} finally {
  console.log(`${results.filter((r) => r.ok).length}/${results.length} passed`)
  await s.app.close()
}
process.exit(results.every((r) => r.ok) ? 0 : 1)
