/**
 * Made Studio rebuilt while it is open: it says so once, keeps a Restart button in the title bar, asks
 * before stopping work, and really does close and reopen. Watches a stand-in build folder, so the
 * real build is never touched. The watcher looks every 30 seconds, so this takes about two minutes.
 */
import { spawn } from 'node:child_process'
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { launch, root, work } from './harness.mjs'

const name = 'updates'
rmSync(join(work, name), { recursive: true, force: true })
const build = join(work, name, 'build')
for (const [dir, file] of [['main', 'index.js'], ['preload', 'index.cjs'], ['renderer', 'index.html']]) {
  mkdirSync(join(build, dir), { recursive: true })
  cpSync(join(root, 'out', dir, file), join(build, dir, file))
}
const fail = []
const check = async (title, run) => {
  try { await run(); console.log(`ok   ${title}`) } catch (e) { fail.push(title); console.log(`FAIL ${title}: ${e.message.split('\n')[0]}`) }
}
const assert = (cond, message) => { if (!cond) throw new Error(message) }

const s = await launch(name, { MADE_STUDIO_BUILD_DIR: build })
const { page, app } = s
const button = page.getByRole('button', { name: 'Restart to update' })
const toast = page.getByText('Made Studio was updated', { exact: true })
// Count restarts instead of making them; the real one is tested at the end.
await app.evaluate(({ app, dialog }) => {
  globalThis.__quit = app.quit.bind(app)
  globalThis.__restarts = 0; globalThis.__asked = 0
  app.relaunch = () => { globalThis.__restarts++ }; app.quit = () => {}
  dialog.showMessageBox = async () => { globalThis.__asked++; return { response: 1 } }
})
const counts = () => app.evaluate(() => [globalThis.__restarts, globalThis.__asked])

await check('nothing is said while the build has not changed', async () => {
  await page.waitForTimeout(32_000)
  assert(await button.count() === 0 && await toast.count() === 0, 'a notice was shown')
})
await check('a new build is announced, with a button that stays', async () => {
  writeFileSync(join(build, 'renderer', 'index.html'), 'a newer build')
  await button.waitFor({ timeout: 70_000 })
  await toast.waitFor()
  await s.shot('u-01-notice')
})
await check('the title bar still fits at the smallest window', async () => {
  await s.size(1100, 700)
  await page.waitForTimeout(400)
  const b = await button.boundingBox(), search = await page.getByRole('button', { name: /Search or run a command/ }).boundingBox()
  assert(b.x > search.x + search.width && b.x + b.width <= 1100 - 136, JSON.stringify({ b, search }))
  await s.shot('u-02-small')
})
await check('it is said once, not on every check', async () => {
  await toast.waitFor({ state: 'detached', timeout: 20_000 })
  await page.waitForTimeout(32_000)
  assert(await toast.count() === 0 && await button.count() === 1, 'the notice came back')
})
await check('Restart restarts when nothing is running', async () => {
  await button.click()
  await page.waitForTimeout(300)
  assert(String(await counts()) === '1,0', `restarts and questions: ${await counts()}`)
})
await check('with a render going it asks first, and Not yet keeps working', async () => {
  const project = await s.call('projects.create', { client: '', clientId: '', type: 'Ad', description: '', brief: '', direction: '', brand: '', platform: 'tiktok', width: 1080, height: 1920, fps: 30, duration: 6, deadline: '', price: 0, name: 'Busy' })
  const job = await s.call('render.enqueue', { projectId: project.id, settings: { preset: 'tiktok', format: 'mp4', quality: 'draft', fps: 30, resolution: 'native', gpu: false } })
  await button.click()
  await page.waitForTimeout(300)
  const seen = String(await counts())
  await s.call('render.cancel', { id: job.id })
  assert(seen === '1,1', `restarts and questions: ${seen}`)
})
await check('a page replaced by the new build offers a restart instead of an error', async () => {
  // Playwright cannot block file: pages, so the app's own session refuses this one.
  await app.evaluate(({ session }) => session.defaultSession.webRequest.onBeforeRequest({ urls: ['file:///*'] }, (d, done) => done({ cancel: /renders-[^/]*\.js$/.test(d.url) })))
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Render queue' }).click()
  await page.getByText('Made Studio was updated while it was open.').waitFor({ timeout: 10_000 })
  await s.shot('u-03-page')
  await page.getByRole('button', { name: 'Restart', exact: true }).click()
  await page.waitForTimeout(300)
  assert((await counts())[0] === 2, `restarts: ${await counts()}`)
})
await app.evaluate(({ app }) => { app.quit = globalThis.__quit })
await app.close()

await check('the app really closes and reopens', async () => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'ELECTRON_RUN_AS_NODE'))
  const port = 9377
  spawn(createRequire(import.meta.url)('electron'), [root, `--remote-debugging-port=${port}`], {
    cwd: root, stdio: 'ignore', env: { ...env, MADE_STUDIO_DATA_DIR: join(work, name, 'data'), MADE_STUDIO_PROJECTS_ROOT: join(work, name, 'projects') }
  })
  const connect = async (not) => {
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 500))
      try {
        const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
        const page = browser.contexts()[0].pages()[0]
        await page.getByRole('navigation', { name: 'Main' }).waitFor({ timeout: 5_000 })
        const born = await page.evaluate(() => performance.timeOrigin)
        if (born !== not) return { page, born }
        await browser.close()
      } catch { /* not up yet */ }
    }
    throw new Error('the window did not come back')
  }
  const first = await connect()
  await first.page.evaluate(() => void window.studio.invoke('app.restart'))
  const second = await connect(first.born)
  assert(second.born > first.born, 'the same window is still open')
  await second.page.evaluate(() => window.close())
})
console.log(fail.length ? `\n${fail.length} failed` : '\nall passed')
process.exit(fail.length ? 1 : 0)
