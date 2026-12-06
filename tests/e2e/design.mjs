/** Design review captures: both themes, small window, dialogs, keyboard focus. No agent usage. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, work } from './harness.mjs'

const { projectId } = JSON.parse(readFileSync(join(work, 'accept-state.json'), 'utf8'))
const s = await launch('accept')
const { page } = s
/** Click a page in the sidebar, opening the Business group first when the page sits inside it. */
const nav = async (name) => {
  const main = page.getByRole('navigation', { name: 'Main' })
  const item = main.getByRole('button', { name, exact: true })
  if (!(await item.count())) await main.getByRole('button', { name: 'Business', exact: true }).click()
  await item.click()
}
const ready = () => page.locator('button[aria-label="Play"]:not([disabled])').waitFor({ timeout: 120_000 })
const wait = (ms) => page.waitForTimeout(ms)
const findings = []
try {
  await s.size(1600, 940)
  await s.call('projects.update', { id: projectId, patch: { status: 'revisions', deadline: '2026-12-02', price: 350 } })
  await nav('Projects'); await wait(400); await s.shot('d-projects-list')
  await page.getByRole('radio', { name: 'Grid' }).click(); await wait(300); await s.shot('d-projects-grid')
  await page.getByRole('radio', { name: 'Board' }).click(); await wait(300); await s.shot('d-projects-board')
  await page.getByRole('radio', { name: 'List' }).click()
  await nav('Home'); await wait(1200); await s.shot('d-home')
  await nav('Assets'); await wait(700); await s.shot('d-assets')
  await nav('Editor'); await ready(); await wait(1500)
  await page.getByTestId('timecode').click(); await page.keyboard.press('Home')
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('i'); await page.keyboard.press('Shift+ArrowRight'); await page.keyboard.press('o'); await page.keyboard.press('m')
  await wait(1500); await s.shot('d-editor-dark')
  await page.getByRole('radio', { name: 'Scenes' }).click(); await page.getByRole('button', { name: 'More preview options' }).click(); await page.getByRole('menuitem', { name: 'TikTok safe area' }).click(); await wait(600); await s.shot('d-editor-guides')
  await page.getByRole('button', { name: 'Render', exact: true }).click(); await wait(400); await s.shot('d-render-dialog'); await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'More preview options' }).click(); await page.getByRole('menuitem', { name: 'Open HyperFrames Studio' }).click(); await wait(12000); await s.shot('d-hyperframes-studio')
  await page.getByRole('button', { name: 'Back to preview' }).click(); await ready()
  for (const [w, h] of [[1280, 720], [1100, 680]]) { await s.size(w, h); await wait(1200); await s.shot(`d-editor-${w}`)
    findings.push({ w, overflow: await page.evaluate(() => [...document.querySelectorAll('[data-testid="agent-panel"] button, header button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1 }).map((b) => b.getAttribute('aria-label') || b.textContent)) }) }
  await s.size(1600, 940)
  await s.call('settings.set', { theme: 'light' }); await page.reload(); await page.getByRole('navigation', { name: 'Main' }).waitFor(); await nav('Editor'); await ready(); await wait(1500); await s.shot('d-editor-light')
  await nav('Home'); await wait(800); await s.shot('d-home-light')
  await s.call('settings.set', { theme: 'dark' }); await page.reload(); await page.getByRole('navigation', { name: 'Main' }).waitFor()
  await nav('Editor'); await ready()
  const order = []
  await page.getByRole('button', { name: 'Back to projects' }).focus()
  for (let i = 0; i < 14; i++) { await page.keyboard.press('Tab'); order.push(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent?.trim().slice(0, 30) || document.activeElement?.tagName)) }
  await s.shot('d-keyboard-focus')
  findings.push({ tabOrder: order })
  findings.push({ unnamedButtons: await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => !(b.getAttribute('aria-label') || b.textContent?.trim() || b.title)).length) })
  await page.keyboard.press('Control+k'); await page.keyboard.type('aur'); await wait(300); await s.shot('d-command-menu')
} finally {
  console.log(JSON.stringify(findings)); console.log('console errors:', JSON.stringify(s.errors.slice(0, 6)))
  await s.app.close()
}
