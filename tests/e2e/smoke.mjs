/** Quick launch check: creates a project through the UI and screenshots every main screen. No agent usage. */
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { launch, work } from './harness.mjs'

rmSync(join(work, 'smoke'), { recursive: true, force: true })
mkdirSync(join(work, 'media'), { recursive: true })
const image = join(work, 'media', 'product.png')
execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'gradients=s=900x900:c0=0x1d3557:c1=0xe9c46a:d=1', '-frames:v', '1', image])

const s = await launch('smoke')
const { page } = s
try {
  await s.size(1600, 940)
  await s.shot('01-home-empty')
  await s.chooses([image])
  await page.getByRole('button', { name: 'New video' }).first().click()
  await page.getByLabel('Project name').fill('Aurora launch short')
  await page.getByLabel('Client name', { exact: true }).fill('Northwind Audio')
  await page.getByLabel('Target length (seconds)').fill('6')
  await s.shot('02-new-video')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('Client brief and script').fill('Six second vertical teaser for the Aurora speaker. Headline: Hear the room.')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: 'Choose files' }).click()
  await page.getByRole('button', { name: 'Create project' }).click()
  await page.getByTestId('agent-panel').waitFor({ timeout: 120_000 })
  await page.getByRole('button', { name: 'Play', exact: true }).and(page.locator(':not([disabled])')).waitFor({ timeout: 90_000 })
  await page.getByTestId('timeline').waitFor({ timeout: 60_000 })
  await page.waitForTimeout(2500)
  await s.shot('03-workspace')
  for (const [name, file] of [['Home', '04-home'], ['Projects', '05-projects'], ['Assets', '06-assets'], ['Render queue', '07-renders'], ['Finances', '08-unavailable'], ['Settings', '09-settings']]) {
    const main = page.getByRole('navigation', { name: 'Main' })
    if (!(await main.getByRole('button', { name, exact: true }).count())) await main.getByRole('button', { name: 'Business', exact: true }).click()
    await main.getByRole('button', { name, exact: true }).click()
    await page.waitForTimeout(name === 'Settings' ? 15_000 : 700)
    await s.shot(file)
  }
  await page.keyboard.press('Control+k')
  await page.waitForTimeout(300)
  await s.shot('10-command-menu')
} catch (error) {
  console.log('SMOKE FAILED:', error.message)
  await s.shot('99-failure')
  process.exitCode = 1
} finally {
  console.log('console errors:', JSON.stringify(s.errors.slice(0, 10), null, 1))
  await s.app.close()
}
