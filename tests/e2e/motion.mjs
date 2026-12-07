/**
 * Calm working surfaces (U13) against the built app: page changes crossfade quickly and not at all from
 * the keyboard, page titles are plain text at once, the editor sits on flat grey with no sky behind it,
 * and AI buttons carry no sparkle icon. Screenshots of Finances, Settings and the editor in both themes.
 * Uses its own copy of .e2e/smoke.
 */
import { cpSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { launch, work } from './harness.mjs'

const name = 'motion'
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

const s = await launch(name, { MADE_STUDIO_PROJECTS_ROOT: join(work, name, 'projects') })
const { page } = s
const results = []
const check = async (title, fn) => {
  const started = Date.now()
  try { await fn(); results.push({ name: title, ok: true }); console.log(`ok   ${title} (${((Date.now() - started) / 1000).toFixed(1)}s)`) }
  catch (error) { results.push({ name: title, ok: false, error: error.message }); console.log(`FAIL ${title}: ${error.message.split('\n')[0]}`); await s.shot(`m-fail-${results.length}`) }
}
const assert = (cond, message) => { if (!cond) throw new Error(message) }
const nav = async (label) => {
  const main = page.getByRole('navigation', { name: 'Main' })
  const item = main.getByRole('button', { name: label, exact: true })
  if (!(await item.count())) await main.getByRole('button', { name: 'Business', exact: true }).click()
  await item.click()
}
const transitions = () => page.evaluate(() => document.getAnimations()
  .filter((a) => String(a.effect?.pseudoElement ?? '').startsWith('::view-transition'))
  .map((a) => Number(a.effect.getComputedTiming().endTime)))

try {
  await s.size(1600, 940)
  await page.evaluate((id) => localStorage.setItem('last-project', id), project.id)

  await check('a click changes page with a crossfade of 250 ms or less', async () => {
    await nav('Home')
    await page.waitForTimeout(600)
    await nav('Projects')
    // The transition starts a frame or two after the click.
    let ends = []
    for (let i = 0; i < 20 && !ends.length; i++) { ends = await transitions(); if (!ends.length) await page.waitForTimeout(10) }
    assert(ends.length > 0, 'no view transition ran on a click')
    assert(Math.max(...ends) <= 250, `transition lasts ${Math.max(...ends)} ms`)
    await page.waitForTimeout(260)
    assert((await transitions()).length === 0, 'still animating after 260 ms')
  })

  await check('a keyboard shortcut changes page with no transition', async () => {
    await page.waitForTimeout(300)
    await page.keyboard.press('Control+1')
    assert((await transitions()).length === 0, 'a view transition ran on a key press')
    await page.getByRole('heading', { level: 1 }).first().waitFor()
  })

  await check('page titles read as plain text straight away', async () => {
    for (const label of ['Projects', 'Assets', 'Library', 'Finances', 'Settings']) {
      const before = await page.getByRole('heading', { level: 1 }).first().textContent()
      await nav(label)
      // The first text the new page's title shows must already be the title (no scrambled letters).
      const text = await page.waitForFunction((old) => { const t = document.querySelector('main h1')?.textContent; return t && t !== old ? t : null }, before, { polling: 'raf', timeout: 5000 }).then((h) => h.jsonValue())
      assert(text === label, `${label} title read "${text}" right after opening`)
    }
  })

  await check('the editor sits on flat grey, with no sky behind it', async () => {
    await nav('Editor')
    await page.getByTestId('agent-panel').waitFor({ timeout: 30_000 })
    const back = page.getByTestId('backdrop')
    assert(await back.getAttribute('data-flat') === 'true', 'editor backdrop is not flat')
    const canvases = await page.evaluate(() => [...document.querySelectorAll('canvas')].filter((c) => c.classList.contains('-z-10')).length)
    assert(canvases === 0, 'the aurora still renders behind the editor')
    await page.waitForTimeout(800)
    await s.shot('m-editor-dark')
    await nav('Home')
    await page.waitForTimeout(300)
    assert(await page.getByTestId('backdrop').count() === 0, 'Home should show the full sky')
  })

  await check('AI buttons use a plain wand, never sparkles', async () => {
    await nav('Editor')
    await page.getByRole('radio', { name: 'QA' }).click()
    await page.getByTestId('qa-panel').waitFor()
    const sparkles = await page.locator('svg.lucide-sparkles, svg.lucide-wand-sparkles').count()
    assert(sparkles === 0, `${sparkles} sparkle icons on screen`)
    assert(await page.locator('svg.lucide-wand').count() > 0, 'no wand icon on the QA review button')
  })

  await check('screens in both themes', async () => {
    for (const theme of ['dark', 'light']) {
      await s.call('settings.set', { theme })
      await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
      for (const label of ['Finances', 'Settings']) { await nav(label); await page.waitForTimeout(700); await s.shot(`m-${label.toLowerCase()}-${theme}`) }
      await nav('Editor'); await page.getByTestId('agent-panel').waitFor(); await page.waitForTimeout(900); await s.shot(`m-editor-${theme}-2`)
    }
    await s.call('settings.set', { theme: 'dark' })
  })

  const bad = s.errors.filter((e) => !/favicon|ResizeObserver/.test(e))
  await check('no console errors', async () => assert(!bad.length, bad.slice(0, 3).join(' | ')))
} finally {
  console.log(`${results.filter((r) => r.ok).length}/${results.length} passed`)
  await s.app.close()
}
process.exit(results.every((r) => r.ok) ? 0 : 1)
