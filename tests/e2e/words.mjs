/**
 * The app shows, it does not explain. Counts the words a person sees on each simple screen and fails when one
 * grows past its limit, so wordiness cannot creep back. A person's own names (marked data-own) do not count.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { goTo, launch, newVideo, openSettings, words, work } from './harness.mjs'

/** The most words each screen may show. Raising one is a design decision, not a fix. */
const LIMITS = { 'Home, empty': 20, Home: 20, Start: 12, Compose: 40, Export: 15, Media: 20, Animations: 25, Templates: 25, Styles: 25, Exports: 20, 'AI accounts': 20, Settings: 20, 'A place in Settings': 60 }

const media = join(work, 'media-words')
rmSync(join(work, 'words'), { recursive: true, force: true })
const s = await launch('words', {}, { asNew: true })
const { page } = s
let failed = 0
const check = async (screen, within = 'body', name = screen) => {
  const found = await words(page, within), ok = found.length <= LIMITS[screen]
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${found.length} words, limit ${LIMITS[screen]}${ok ? '' : ` (${found.join(' ')})`}`)
}
try {
  await s.size(1600, 940)
  await page.waitForTimeout(3000)
  await check('Home, empty')
  await newVideo(page, { name: 'A video with a very long name of its own', look: (what) => (what === 'shapes' ? check('Start', '[data-testid="start"]') : null) })
  await goTo(page, 'Home'); await newVideo(page, { name: 'Composed', compose: true })
  const composed = (await s.call('projects.list')).find((p) => p.name === 'Composed')
  for (const ask of ['A big number', 'Our name lands']) await s.call('compose.do', { projectId: composed.id, op: { do: 'add', ask } })
  await page.getByTestId('scenes').getByRole('listitem').nth(1).getByRole('button').click(); await page.waitForTimeout(1500)
  await check('Compose')
  await page.getByRole('button', { name: 'Export', exact: true }).click(); await page.getByTestId('export').getByTestId('shape').first().waitFor(); await page.waitForTimeout(800)
  await check('Export', '[data-testid="export"]')
  await page.keyboard.press('Escape')
  await goTo(page, 'Home'); await page.waitForTimeout(1500)
  await check('Home')
  // Media and Styles with something in them: nothing on them is worth counting while they are empty.
  mkdirSync(media, { recursive: true })
  for (const [i, colour] of ['c8512a', '2a6b52', 'e0b64a', '24384f', '8c3b5e'].entries()) execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', `color=0x${colour}:size=${i % 2 ? '640x900' : '1280x720'}`, '-frames:v', '1', join(media, `picture-${i}.png`)])
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=2', join(media, 'tone.wav')])
  await s.call('library.import', { paths: [0, 1, 2, 3, 4].map((i) => join(media, `picture-${i}.png`)).concat(join(media, 'tone.wav')) })
  for (const name of ['Warm and quick', 'Quiet documentary']) await s.call('records.save', { kind: 'styles', id: null, data: { name } })
  for (const name of ['Media', 'Animations', 'Styles']) { await goTo(page, name); await page.waitForTimeout(1500); await s.shot(`words-${name.toLowerCase()}`); await check(name, 'main') }
  await page.getByRole('radio', { name: 'Templates' }).click(); await page.locator('[data-template]').first().waitFor(); await page.waitForTimeout(1200); await s.shot('words-templates'); await check('Templates', 'main')
  await s.call('render.enqueue', { projectId: composed.id, settings: { preset: 'tiktok', format: 'mp4', quality: 'draft', fps: 30, resolution: 'native', gpu: false } })
  await goTo(page, 'Home'); await page.getByRole('button', { name: 'Exports', exact: true }).click(); await page.getByTestId('exports').locator('[data-status="completed"]').waitFor({ timeout: 240_000 }); await page.waitForTimeout(600); await s.shot('words-exports')
  await check('Exports', '[data-testid="exports"]'); await page.keyboard.press('Escape'); await page.getByTestId('exports').waitFor({ state: 'detached' })
  await page.getByRole('button', { name: 'AI accounts' }).click(); await page.waitForTimeout(700); await check('AI accounts', '[data-testid="allowance"]'); await page.keyboard.press('Escape')
  await goTo(page, 'Settings'); await page.waitForTimeout(1200); await s.shot('words-settings'); await check('Settings', 'main')
  for (const theme of ['dark', 'light']) {
    await s.call('settings.set', { theme }); await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
    for (const place of ['You', 'Look', 'AI', 'Export', 'Automation', 'Folders', 'Skills', 'Tools', 'Shortcuts', 'Storage', 'Backups', 'Bin', 'Health', 'About']) {
      await openSettings(page, place); await page.waitForTimeout(1200); await s.shot(`words-settings-${place.toLowerCase()}-${theme}`)
      if (theme === 'dark') await check('A place in Settings', 'main', `Settings, ${place}`)
    }
  }
  if (s.errors.length) { failed++; console.log(`console errors: ${s.errors.slice(0, 5).join(' | ')}`) }
} catch (error) { failed++; console.log(`FAIL ${error.message}`); await s.shot('words-fail') } finally { await s.app.close() }
process.exitCode = failed ? 1 : 0
