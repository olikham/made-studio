/** Attaching to an instruction: a whole folder, and more than eight files, reach the editor complete. */
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, work } from './harness.mjs'

const name = 'attach'
rmSync(join(work, name), { recursive: true, force: true })
const letters = join(work, name, 'Letters')
// Each has its own size, so no two are the same file.
const png = (dir, i, side) => execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', `testsrc=size=${side + i * 2}x64`, '-frames:v', '1', join(letters, dir, `${String(i).padStart(2, '0')}.png`)])
for (const [dir, side] of [['aligned', 64], ['cropped', 128]]) { mkdirSync(join(letters, dir), { recursive: true }); for (let i = 1; i <= 13; i++) png(dir, i, side) }
writeFileSync(join(letters, 'positions.json'), '{}')

const s = await launch(name)
const { page, call } = s
const fail = []
const check = async (title, run) => {
  try { await run(); console.log(`ok   ${title}`) }
  catch (e) { fail.push(title); console.log(`FAIL ${title}: ${e.message.split('\n')[0]}`); await s.shot(`at-fail-${fail.length}`) }
}
const assert = (cond, message) => { if (!cond) throw new Error(message) }
const chips = page.getByTestId('context-chips')

try {
  await s.size(1600, 940)
  const project = await call('projects.create', { name: 'Letters ident', client: '', clientId: '', type: 'Ad', description: '', brief: 'Ident', direction: '', brand: '', platform: 'tiktok', width: 1080, height: 1920, fps: 30, duration: 6, deadline: '', price: 0 })
  await page.evaluate((id) => { localStorage.setItem('last-project', id); localStorage.setItem(`editor:${id}`, 'manual') }, project.id)
  await page.reload()
  await page.getByRole('navigation', { name: 'Main' }).waitFor()
  await page.waitForTimeout(800)
  await page.keyboard.press('Control+3')
  await page.getByTestId('agent-panel').waitFor({ timeout: 60_000 })

  await check('the folder button attaches a whole folder as one chip', async () => {
    await s.chooses([letters])
    await page.getByRole('button', { name: 'Attach a folder' }).click()
    await chips.getByText('Letters (27 files)').waitFor({ timeout: 60_000 })
    await s.shot('at-01-folder')
  })

  await check('the editor is told about every file in it', async () => {
    await page.getByLabel('Instruction for the agent').fill('Animate the letters')
    await page.getByRole('button', { name: 'Prepare handoff' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.waitFor()
    const text = await dialog.evaluate((d) => [d.innerText, ...[...d.querySelectorAll('textarea')].map((t) => t.value)].join('\n'))
    assert(text.includes('“Letters” (27 files'), 'the folder is not in the prompt')
    for (let i = 1; i <= 13; i++) for (const dir of ['aligned', 'cropped']) assert(text.includes(`(${dir}/${String(i).padStart(2, '0')}.png)`), `${dir}/${i} is missing`)
    await page.keyboard.press('Escape')
  })

  await check('the folder can be taken off again', async () => {
    await page.getByRole('button', { name: 'Remove Letters (27 files)' }).click()
    await chips.waitFor({ state: 'detached' })
  })

  await check('thirteen files picked one by one all stay attached', async () => {
    await s.chooses(Array.from({ length: 13 }, (_, i) => join(letters, 'aligned', `${String(i + 1).padStart(2, '0')}.png`)))
    await page.getByRole('button', { name: 'Attach project files' }).click()
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="context-chips"] > span').length === 13, null, { timeout: 60_000 })
    await s.shot('at-02-files')
  })

  await check('no console errors', async () => assert(!s.errors.length, s.errors.join(' | ')))
} finally { await s.app.close() }
console.log(fail.length ? `${fail.length} failed` : 'all passed')
process.exit(fail.length ? 1 : 0)
