/**
 * The editing page against the built app: the footage log (a real clip transcribed and logged on this
 * machine), the paper edit, the guided path, quick edits, clip actions on the timeline and undo/redo.
 * Runs on a copy of the smoke project (run smoke.mjs first). Uses no editor allowance: nothing is sent.
 */
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { launch, work } from './harness.mjs'
import { makeTalk } from './make-talk.mjs'

const name = 'editing'
// A real clip can be given with SAMPLE_CLIP; otherwise one is made on this machine (Windows speech).
const sample = process.env.SAMPLE_CLIP ?? makeTalk(join(work, 'media', 'talk.mp4'))
rmSync(join(work, name), { recursive: true, force: true })
cpSync(join(work, 'smoke'), join(work, name), { recursive: true })
// The copied database still points at the smoke project's folder: point it at this copy, so nothing here
// touches the smoke project other tests use.
const db = new DatabaseSync(join(work, name, 'data', 'made-studio.db'))
const project = db.prepare('SELECT id, dir FROM projects LIMIT 1').get()
const smokeRoot = join(work, 'smoke', 'projects')
if (project.dir.toLowerCase().startsWith(smokeRoot.toLowerCase())) {
  project.dir = join(work, name, 'projects', project.dir.slice(smokeRoot.length + 1))
  db.prepare('UPDATE projects SET dir = ? WHERE id = ?').run(project.dir, project.id)
}
db.close()
const media = join(work, name, 'media')
mkdirSync(media, { recursive: true })
if (existsSync(sample)) copyFileSync(sample, join(media, 'talk.mp4'))

const s = await launch(name, { MADE_STUDIO_PROJECTS_ROOT: join(work, name, 'projects') })
const { page } = s
const results = []
const check = async (title, fn) => {
  const started = Date.now()
  try { await fn(); results.push({ name: title, ok: true }); console.log(`ok   ${title} (${((Date.now() - started) / 1000).toFixed(1)}s)`) }
  catch (error) { results.push({ name: title, ok: false, error: error.message }); console.log(`FAIL ${title}: ${error.message.split('\n')[0]}`); await s.shot(`e-fail-${results.length}`); await page.keyboard.press('Escape') }
}
const assert = (cond, message) => { if (!cond) throw new Error(message) }
const nav = (label) => page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: label, exact: true }).click()
const composer = () => page.getByRole('textbox', { name: 'Instruction for the agent' })

try {
  await s.size(1600, 940)
  await page.evaluate((id) => localStorage.setItem('last-project', id), project.id)
  await nav('Editor')
  await page.getByTestId('agent-panel').waitFor({ timeout: 30_000 })

  await check('the path shows where the video is and loads the next step', async () => {
    const path = page.getByTestId('path')
    await path.waitFor({ timeout: 20_000 })
    assert(await path.locator('[data-step]').count() === 6, 'expected six steps')
    await page.getByTestId('path-next').click()
    const text = await composer().inputValue()
    assert(text.length > 100, `next step did not fill the composer: ${text.slice(0, 80)}`)
    assert(await composer().evaluate((el) => el === document.activeElement), 'composer not focused')
    await s.shot('e-01-path')
    await composer().fill('')
  })

  await check('quick edits fill the composer for the whole video, and for a selected moment', async () => {
    const chips = page.getByTestId('quick-edits')
    await chips.waitFor({ timeout: 10_000 })
    await page.locator('[data-quick="hook"]').click()
    assert((await composer().inputValue()).includes('first three seconds'), 'hook text missing')
    await composer().fill('')
    await page.evaluate(() => document.activeElement?.blur())
    await page.keyboard.press('i')
    await page.keyboard.press('Shift+ArrowRight')
    await page.keyboard.press('o')
    await page.locator('[data-quick="m-tighten"]').waitFor({ timeout: 5000 })
    await s.shot('e-02-moment-chips')
    await page.locator('[data-quick="m-tighten"]').click()
    assert((await composer().inputValue()).startsWith('Tighten this part'), 'moment text missing')
    await composer().fill('')
    await page.evaluate(() => document.activeElement?.blur())
    await page.keyboard.press('x')
  })

  await check('right-clicking a clip offers edits aimed at its time range', async () => {
    const clip = page.locator('[data-clip]').first()
    await clip.waitFor({ timeout: 30_000 })
    await clip.click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Tighten this clip' }).waitFor({ timeout: 5000 })
    await s.shot('e-03-clip-menu')
    await page.getByRole('menuitem', { name: 'Tighten this clip' }).click()
    assert((await composer().inputValue()).startsWith('Tighten this part'), 'clip action did not fill the composer')
    assert(await page.getByTestId('range').count() === 1, 'clip range not selected')
    await composer().fill('')
    await page.evaluate(() => document.activeElement?.blur())
    await page.keyboard.press('x')
  })

  await check('Ctrl+Z undoes the last change and Ctrl+Shift+Z redoes it', async () => {
    const file = join(project.dir, 'studio', 'NOTES.md')
    const before = existsSync(file) ? readFileSync(file, 'utf8') : ''
    await s.call('checkpoints.create', { projectId: project.id, label: 'Before the test change' })
    writeFileSync(file, `${before}\n- test change\n`)
    await s.call('checkpoints.create', { projectId: project.id, label: 'Test change' })
    await page.evaluate(() => document.activeElement?.blur())
    let t0 = Date.now()
    await page.keyboard.press('Control+z')
    await page.getByText('Undone: Test change').waitFor({ timeout: 15_000 })
    console.log(`     undo took ${Date.now() - t0}ms`)
    if (readFileSync(file, 'utf8').includes('test change')) {
      const list = await s.call('checkpoints.list', { projectId: project.id })
      throw new Error(`undo did not restore the file: ${list.slice(0, 6).map((c) => `${c.label}${c.current ? '*' : ''}`).join(' | ')}`)
    }
    await page.waitForTimeout(1700)
    t0 = Date.now()
    await page.keyboard.press('Control+Shift+z')
    await page.getByText('Redone: Test change').waitFor({ timeout: 15_000 })
    console.log(`     redo took ${Date.now() - t0}ms`)
    assert(readFileSync(file, 'utf8').includes('test change'), 'redo did not bring the change back')
  })

  if (existsSync(join(media, 'talk.mp4'))) await check('imported footage is logged: transcript, shots, overview, paper edit', async () => {
    await s.call('assets.import', { projectId: project.id, paths: [join(media, 'talk.mp4')] })
    let footage
    for (let i = 0; i < 120; i++) {
      footage = await s.call('footage.get', { projectId: project.id })
      if (!footage.running && footage.logs.length) break
      await page.waitForTimeout(1000)
    }
    const log = footage.logs[0]
    assert(log && log.sheets.length, `not logged: ${JSON.stringify(footage).slice(0, 300)}`)
    assert(log.speech && log.lines.length > 5, `no transcript: ${log.notes.join(' ')}`)
    const md = readFileSync(join(project.dir, 'studio', 'FOOTAGE.md'), 'utf8')
    assert(/everyone wants the moment/i.test(md), 'FOOTAGE.md missing the transcript')
    if (!process.env.SAMPLE_CLIP) {
      assert(log.pauses.length >= 3, `expected 0.3s pauses, got ${log.pauses.length}`)
      assert((log.fillers ?? []).length >= 1, `expected fillers, got ${JSON.stringify(log.fillers)}`)
      assert((log.retakes ?? []).length >= 1, 'expected the repeated "Success looks sudden" line as a retake')
      assert(md.includes('Filler words') && md.includes('words.json'), 'FOOTAGE.md missing fillers or word timings')
      console.log(`     ${log.lines.length} lines, ${log.pauses.length} pauses, ${log.fillers.length} fillers (${log.fillers.map((f) => f.word).join(', ')}), ${log.retakes?.length ?? 0} retakes`)
    }
    const badge = page.getByTestId('footage-badge').first()
    await badge.waitFor({ timeout: 20_000 })
    await badge.click()
    const dialog = page.getByTestId('footage-log')
    await dialog.waitFor({ timeout: 5000 })
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="footage-log"] img')].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 10_000 })
    await dialog.getByRole('button', { name: /everyone wants the moment/i }).first().click()
    await dialog.getByRole('button', { name: /Success looks sudden/i }).first().click()
    if (!process.env.SAMPLE_CLIP) assert(await dialog.getByTestId('filler-badge').count() >= 1, 'no filler badge in the log')
    await s.shot('e-04-footage-log')
    await page.getByTestId('paper-edit').click()
    const text = await composer().inputValue()
    assert(text.startsWith('Paper edit') && /everyone wants the moment/i.test(text) && /Success looks sudden/i.test(text), 'paper edit text wrong')
    assert(await page.locator('[data-quick="captions"]').count() === 0, 'chips should hide while drafting')
    await composer().fill('')
    await page.locator('[data-quick="captions"]').waitFor({ timeout: 5000 })
    await s.shot('e-05-captions-chip')
  })

  await check('a ChatGPT editor doing a video edit is pointed out (Claude edits here)', async () => {
    const picker = await page.getByTestId('editor-picker').textContent()
    const note = page.getByTestId('edit-routing-note')
    if (/ChatGPT|Codex/.test(picker ?? '')) { await note.waitFor({ timeout: 5000 }); await s.shot('e-05b-routing-note') }
    else assert(!(await note.count()), 'note shown for a Claude editor')
  })

  await check('the light theme reads cleanly', async () => {
    await s.call('settings.set', { theme: 'light' })
    await page.waitForTimeout(600)
    await s.shot('e-06-light')
    await s.call('settings.set', { theme: 'dark' })
  })

  const bad = s.errors.filter((e) => !/favicon|ResizeObserver/.test(e))
  await check('no console errors', async () => assert(!bad.length, bad.slice(0, 3).join(' | ')))
} finally {
  writeFileSync(join(work, 'results-editing.json'), JSON.stringify(results, null, 2))
  await s.app.close()
}
const failed = results.filter((r) => !r.ok).length
console.log(`${results.length - failed}/${results.length} passed`)
process.exit(failed ? 1 : 0)
