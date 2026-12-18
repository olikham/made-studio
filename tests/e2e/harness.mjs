/** Drives the real built application with Playwright. All data goes to an isolated .e2e folder. */
import { _electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const root = resolve(import.meta.dirname, '../..')
/** Kept beside the app, or wherever MADE_STUDIO_E2E_DIR says, such as a quicker disk. */
export const work = process.env.MADE_STUDIO_E2E_DIR || join(root, '.e2e')
export const shots = join(work, 'shots')
const electron = createRequire(import.meta.url)('electron')

const BUSINESS = ['Clients', 'Opportunities', 'Outreach', 'Portfolio', 'Finances']
/** Opens a page as a person would: from the sidebar when it is there, else from the command menu. 'Editor' is the open video. */
export async function goTo(page, label) {
  const main = page.getByRole('navigation', { name: 'Main' })
  if (await page.getByTestId('exports').count()) { await page.keyboard.press('Escape'); await page.getByTestId('exports').waitFor({ state: 'detached' }) }
  if (label === 'Editor') return page.keyboard.press('Control+3')
  const item = main.getByRole('button', { name: label, exact: true })
  if (BUSINESS.includes(label) && !(await item.count())) await main.getByRole('button', { name: 'Business', exact: true }).click()
  if (BUSINESS.includes(label) || await item.count()) return item.click()
  await page.keyboard.press('Control+k')
  await page.locator(`[cmdk-item][data-value="go ${label}" i]`).click()
}
/** One place in Settings, opened as a person would: its tile, or the tile it sits behind first. */
export async function openSettings(page, place) {
  await goTo(page, 'Settings')
  await page.getByRole('heading', { name: 'Settings', level: 1 }).waitFor()
  const tile = (name) => page.getByRole('list', { name: 'Settings sections' }).getByRole('button', { name, exact: true })
  if (!['You', 'Look', 'AI', 'Export', 'Business'].includes(place)) await tile('Advanced').click()
  if (place === 'Business') { await tile('You').click(); await page.getByRole('button', { name: 'Business details' }).click() } else await tile(place).click()
  await page.getByRole('heading', { name: place, level: 1 }).waitFor()
}
/** The full editor of the video that is open. A plain video opens in Compose, with the editor behind Fine-tune. */
export async function fullEditor(page) {
  await page.getByTestId('compose').or(page.getByTestId('agent-panel')).first().waitFor({ timeout: 180_000 })
  if (await page.getByTestId('compose').count()) await page.getByRole('button', { name: 'Fine-tune' }).click()
  await page.getByTestId('agent-panel').waitFor({ timeout: 60_000 })
}
/** Makes a video through the Start screen. Anything left out keeps its default. The brief is saved to it afterwards. */
export async function newVideo(page, { name, seconds, editor, client, shape = 'Tall', footage = false, brief, open = true, look, compose = false } = {}) {
  if (open) await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'New video' }).click()
  const start = page.getByTestId('start')
  await start.waitFor()
  if (footage) await start.getByRole('button', { name: 'Add footage' }).click()
  if (name || seconds || editor || client) {
    await start.getByRole('button', { name: 'Options' }).click()
    const options = page.getByTestId('start-options')
    if (name) await options.getByLabel('Name', { exact: true }).fill(name)
    for (const [label, choice] of [['Client', client], ['Editor', editor]]) if (choice) {
      await options.getByRole('combobox', { name: label }).click()
      await page.getByRole('option', { name: choice }).click()
    }
    if (seconds) await options.getByLabel('Seconds').fill(String(seconds))
    if (look) await look('options')
    await start.getByRole('button', { name: 'Options' }).click()
    await options.waitFor({ state: 'detached' })
  }
  if (look) await look('shapes')
  await start.getByRole('button', { name: shape, exact: true }).click()
  // A plain video opens in Compose. Most checks are of the full editor, behind Fine-tune.
  if (compose) await page.getByTestId('compose').waitFor({ timeout: 180_000 })
  else await fullEditor(page)
  await start.waitFor({ state: 'detached' })
  const project = (await page.evaluate(() => window.studio.invoke('projects.list')))[0]
  if (brief) await page.evaluate(([id, brief]) => window.studio.invoke('projects.update', { id, patch: { brief } }), [project.id, brief])
  return project
}

/** The words a person sees inside an element. Their own names (marked data-own) are left out. */
export const words = (page, within) => page.evaluate((within) => {
  const root = document.querySelector(within)
  const seen = (e) => {
    const b = e.getBoundingClientRect(), c = getComputedStyle(e)
    return b.width > 1 && b.height > 1 && c.visibility !== 'hidden' && !e.closest('[data-own],[data-sonner-toaster],[data-base-ui-inert] [role=dialog]')
  }
  const found = []
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let line = null
  while (walk.nextNode()) {
    const box = walk.currentNode.parentElement
    if (['SCRIPT', 'STYLE'].includes(box.tagName) || !seen(box)) continue
    // A word animated letter by letter is one word.
    const letters = box.closest('.letter-in')?.parentElement
    if (letters && letters === line && walk.currentNode.textContent.trim().length === 1) { found[found.length - 1] += walk.currentNode.textContent; continue }
    line = letters
    found.push(...(walk.currentNode.textContent.match(/[\p{L}][\p{L}'’]+|\p{L}(?=$)/gu) ?? []))
  }
  root.querySelectorAll('input[placeholder],textarea[placeholder]').forEach((e) => { if (!e.value && seen(e)) found.push(...e.placeholder.split(/\s+/)) })
  return found
}, within)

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
    if ((await window.studio.invoke('settings.get')).businessTools) return false
    await window.studio.invoke('settings.set', { businessTools: true })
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
