/**
 * The editor at real window sizes (U14): every left tab reachable and named, toasts clear of the
 * timeline, the QA columns readable, the New video button never clipped. Screenshots at 1100×700,
 * 1280×800 and 1600×940. Uses its own copy of .e2e/smoke.
 */
import { cpSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { launch, work } from './harness.mjs'

const name = 'layout'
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
  catch (error) { results.push({ name: title, ok: false, error: error.message }); console.log(`FAIL ${title}: ${error.message.split('\n')[0]}`); await s.shot(`l-fail-${results.length}`); await page.keyboard.press('Escape') }
}
const assert = (cond, message) => { if (!cond) throw new Error(message) }
const nav = (label) => page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: label, exact: true }).click()
const overlaps = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

try {
  await page.evaluate((id) => localStorage.setItem('last-project', id), project.id)
  // The copied fixture has new file times, so Git re-reads every file on the first checkpoint (about 15 s).
  // Pay that once here, not inside the toast check.
  await s.call('checkpoints.create', { projectId: project.id, label: 'Warm up history' })
  for (const [w, h] of [[1100, 700], [1280, 800], [1600, 940]]) {
    await check(`${w}×${h}: left tabs, header, QA and sidebar fit`, async () => {
      await s.size(w, h)
      await nav('Editor')
      await page.getByTestId('agent-panel').waitFor({ timeout: 30_000 })
      await page.waitForTimeout(700)
      // Every left tab is either fully visible or an icon with a name.
      const tabs = await page.evaluate(() => [...document.querySelectorAll('[data-testid="left-tabs"] [role="radio"], [data-testid="left-tabs"] button')].map((b) => {
        const r = b.getBoundingClientRect(), parent = b.closest('[data-testid="left-tabs"]').getBoundingClientRect()
        return { label: b.getAttribute('aria-label') || b.textContent.trim(), clipped: r.right > parent.right + 0.5 || b.scrollWidth > b.clientWidth + 1, named: !!(b.getAttribute('aria-label') || b.textContent.trim()) }
      }))
      assert(tabs.length >= 4, `left tabs: ${JSON.stringify(tabs)}`)
      const bad = tabs.filter((t) => t.clipped || !t.named)
      assert(!bad.length, `clipped or unnamed tabs: ${JSON.stringify(bad)}`)
      // The editor's name in the agent header is never squeezed away.
      const nameBox = await page.getByTestId('editor-name').boundingBox()
      assert(nameBox && nameBox.width >= 40, `editor name ${JSON.stringify(nameBox)}`)
      // The New video button is fully inside the sidebar.
      const nb = await page.getByRole('button', { name: /New video/ }).first().boundingBox()
      assert(nb && nb.y >= 0 && nb.y + nb.height <= h, `New video button ${JSON.stringify(nb)}`)
      await s.shot(`l-${w}-editor`)
      await page.getByRole('radio', { name: 'QA' }).click()
      await page.getByTestId('qa-panel').waitFor()
      await page.waitForTimeout(300)
      // QA columns are wide enough to read a checklist line (no column under 260 px).
      const cols = await page.evaluate(() => [...document.querySelectorAll('[data-testid="qa-panel"] > section')].map((sct) => Math.round(sct.getBoundingClientRect().width)))
      assert(cols.length === 3 && Math.min(...cols) >= 260, `QA column widths ${cols}`)
      await s.shot(`l-${w}-qa`)
      await page.getByRole('radio', { name: 'Timeline' }).click()
    })
  }

  await check('a toast in the editor never covers the timeline', async () => {
    await s.size(1280, 800)
    await page.getByTestId('timeline').waitFor()
    // Move a clip on the timeline: the move confirms itself with a toast (and an Undo).
    const clip = page.locator('[data-clip][data-editable]').first()
    await clip.waitFor({ timeout: 30_000 })
    const box = await clip.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2, { steps: 8 })
    await page.mouse.up()
    await page.locator('[data-sonner-toast]').first().waitFor({ timeout: 15_000 })
    await page.waitForTimeout(500)
    const toast = await page.locator('[data-sonner-toast]').first().boundingBox()
    const line = await page.getByTestId('timeline').boundingBox()
    assert(!overlaps(toast, line), `toast ${JSON.stringify(toast)} covers timeline ${JSON.stringify(line)}`)
    await s.shot('l-toast')
  })

  await check('reloading the preview keeps the last frame on screen until the new one is ready (U15)', async () => {
    await page.waitForFunction(() => !document.querySelector('[data-testid="stage"] [role="status"]'), null, { timeout: 30_000 })
    await page.getByTestId('stage').hover()
    await page.evaluate(() => {
      const stage = document.querySelector('[data-testid="stage"]')
      const before = stage.querySelector('hyperframes-player')
      window.__staleSeen = null
      const watch = new MutationObserver(() => {
        const stale = stage.querySelector('[data-testid="stale-frame"]')
        if (!stale || window.__staleSeen) return
        window.__staleSeen = { stale: true, players: stage.querySelectorAll('hyperframes-player').length, sameElement: stale.querySelector('hyperframes-player') === before }
        watch.disconnect()
      })
      watch.observe(stage, { childList: true, subtree: true })
    })
    await page.getByRole('button', { name: 'More preview options' }).click({ timeout: 5000 })
    await page.getByRole('menuitem', { name: 'Reload preview' }).click({ timeout: 5000 })
    // Straight after the reload the old player is still there, drawn underneath the loading one. The
    // swap can be quick, so watch the DOM rather than poll for it.
    const seen = await page.evaluate(() => window.__staleSeen)
    assert(seen?.stale, 'the old frame was not kept during the reload')
    assert(seen.players === 2 && seen.sameElement, `during the reload: ${JSON.stringify(seen)}`)
    await page.getByTestId('stale-frame').waitFor({ state: 'detached', timeout: 30_000 })
    assert(await page.locator('[data-testid="stage"] hyperframes-player').count() === 1, 'the old player was not removed')
    // The live player drives the playhead: playing still works after the swap.
    await page.getByRole('button', { name: 'Play', exact: true }).click({ timeout: 5000 })
    await page.waitForTimeout(800)
    await page.getByRole('button', { name: 'Pause', exact: true }).click({ timeout: 5000 })
    const t = await page.evaluate(() => document.querySelector('[data-testid="stage"] hyperframes-player').currentTime)
    assert(t > 0.2, `playback after the reload reached ${t}s`)
  })

  const bad = s.errors.filter((e) => !/favicon|ResizeObserver/.test(e))
  await check('no console errors', async () => assert(!bad.length, bad.slice(0, 3).join(' | ')))
} finally {
  console.log(`${results.filter((r) => r.ok).length}/${results.length} passed`)
  await s.app.close()
}
process.exit(results.every((r) => r.ok) ? 0 : 1)
