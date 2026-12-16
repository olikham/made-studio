/** Drives the real built application with Playwright. All data goes to an isolated .e2e folder. */
import { _electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const root = resolve(import.meta.dirname, '../..')
export const work = join(root, '.e2e')
export const shots = join(work, 'shots')
const electron = createRequire(import.meta.url)('electron')

/** Most checks cover the whole app, so a new install starts with business on; `asNew` leaves it as a first-time user sees it. */
export async function launch(name = 'main', env = {}, { asNew = false } = {}) {
  mkdirSync(shots, { recursive: true })
  const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'ELECTRON_RUN_AS_NODE'))
  const app = await _electron.launch({
    executablePath: electron,
    // Keep painting while other windows cover the app, or screenshots and clicks stall.
    args: [root, '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion'],
    cwd: root,
    env: { ...base, MADE_STUDIO_DATA_DIR: join(work, name, 'data'), MADE_STUDIO_PROJECTS_ROOT: join(work, name, 'projects'), ...env }
  })
  const page = await app.firstWindow()
  // Keep frames coming even if the window is minimised while the test runs.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.webContents.setBackgroundThrottling(false)))
  const errors = []
  page.on('console', (m) => m.type() === 'error' && errors.push(/Failed to load resource/.test(m.text()) ? `${m.text()} ${m.location().url}` : m.text()))
  page.on('pageerror', (e) => errors.push(e.message))
  // Found by selector, since an open dialog hides the rest of the page from roles.
  const ready = () => page.locator('nav[aria-label="Main"]').waitFor({ timeout: 30_000 })
  await ready()
  if (!asNew && await page.evaluate(async () => {
    if ((await window.studio.invoke('settings.get')).nameAsked) return false
    await window.studio.invoke('settings.set', { nameAsked: true, businessTools: true })
    return true
  })) { await page.reload(); await ready() }
  return {
    app, page, errors,
    call: (channel, input) => page.evaluate(([c, i]) => window.studio.invoke(c, i), [channel, input]),
    // Screenshots are evidence, not the thing under test: a covered window must not fail a check.
    shot: (file) => page.screenshot({ path: join(shots, `${file}.png`), timeout: 10_000 })
      .catch((e) => console.log(`  (screenshot ${file} skipped: ${e.message.split('\n')[0]})`)),
    size: (w, h) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [w, h]),
    /** Native dialogs cannot be clicked by automation; answer them with a fixed choice. */
    chooses: (paths) => app.evaluate(({ dialog }, paths) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: paths }) }, paths)
  }
}
