/**
 * Edit quality against the built app: review frames in the conversation, the review-round setting, the
 * beat lane and render findings in QA. Runs on a copy of the smoke project (run smoke.mjs first). No
 * editor usage: sessions and renders are written into the database before the app starts.
 */
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { execFileSync } from 'node:child_process'
import { launch, work } from './harness.mjs'

const name = 'quality'
rmSync(join(work, name), { recursive: true, force: true })
cpSync(join(work, 'smoke'), join(work, name), { recursive: true })

// Seed: one finished editor session whose review round was sent, with three real images.
const db = new DatabaseSync(join(work, name, 'data', 'made-studio.db'))
const project = db.prepare('SELECT id, dir FROM projects LIMIT 1').get()
const sessionId = randomUUID()
const reviewDir = join(project.dir, '.studio', 'review', sessionId, '1')
mkdirSync(reviewDir, { recursive: true })
const images = ['review-beats.jpg', 'review-seam-01.jpg', 'review-phone.jpg'].map((file, i) => {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${['red', 'green', 'blue'][i]}:s=320x180`, '-frames:v', '1', join(reviewDir, file)])
  return `.studio/review/${sessionId}/1/${file}`
})
db.prepare('INSERT INTO sessions(id,projectId,agent,model,effort,role,prompt,status,startedAt,durationMs) VALUES(?,?,?,?,?,?,?,?,?,?)')
  .run(sessionId, project.id, 'codex', '', '', 'editor', 'Make the headline larger', 'completed', new Date().toISOString(), 61_000)
const addEvent = (data) => db.prepare('INSERT INTO events(sessionId, data) VALUES(?, ?)').run(sessionId, JSON.stringify(data))
addEvent({ t: 'user', text: 'Make the headline larger', time: null, range: null, attachments: [], role: 'editor' })
addEvent({ t: 'files', files: [{ path: 'index.html', change: 'modified' }], before: 'a', after: 'b' })
addEvent({ t: 'review', round: 1, images, reviewedByEditor: false })
addEvent({ t: 'end', status: 'completed', durationMs: 61_000 })
db.close()

// Seed: a six-second click track at 120 bpm as the project's music.
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=1000:duration=0.05,apad=pad_dur=0.45', '-t', '0.5', join(project.dir, 'click.wav')])
mkdirSync(join(project.dir, 'assets', 'audio'), { recursive: true })
execFileSync('ffmpeg', ['-v', 'error', '-y', '-stream_loop', '15', '-i', join(project.dir, 'click.wav'), '-t', '8', join(project.dir, 'assets', 'audio', 'music.wav')])
rmSync(join(project.dir, 'click.wav'))
const indexHtml = join(project.dir, 'index.html')
writeFileSync(indexHtml, readFileSync(indexHtml, 'utf8').replace(/(<h1 id="title")/, '<audio id="music" src="assets/audio/music.wav" data-start="0" data-duration="6" data-track-index="3"></audio>\n      $1'))

const s = await launch(name, { MADE_STUDIO_PROJECTS_ROOT: join(work, name, 'projects') })
const { page } = s
const results = []
const check = async (title, fn) => {
  const started = Date.now()
  try { await fn(); results.push({ name: title, ok: true }); console.log(`ok   ${title} (${((Date.now() - started) / 1000).toFixed(1)}s)`) }
  catch (error) { results.push({ name: title, ok: false, error: error.message }); console.log(`FAIL ${title}: ${error.message.split('\n')[0]}`); await s.shot(`q-fail-${results.length}`); await page.keyboard.press('Escape') }
}
const assert = (cond, message) => { if (!cond) throw new Error(message) }
const nav = (label) => page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: label, exact: true }).click()

try {
  await s.size(1600, 940)
  await page.evaluate((id) => localStorage.setItem('last-project', id), project.id)

  await check('review sheets show under the report, with send back to fix', async () => {
    await nav('Editor')
    const sheets = page.getByTestId('review-sheets')
    await sheets.waitFor({ timeout: 60_000 })
    const thumbs = page.getByTestId('review-sheet')
    assert(await thumbs.count() === 3, `expected 3 sheets, got ${await thumbs.count()}`)
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="review-sheet"] img')].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 15_000 })
    assert(await page.getByText('Review round sent: the editor had not looked at its frames').count() === 1, 'round label missing')
    assert(await page.getByTestId('review-fix').isEnabled(), 'send back to fix is disabled')
    await thumbs.first().click()
    await page.getByRole('dialog').getByRole('img').waitFor({ timeout: 5000 })
    await s.shot('q-01-review-sheets')
    await page.keyboard.press('Escape')
  })

  await check('the music beats show along the ruler, downbeats stronger', async () => {
    const lane = page.getByTestId('beat-lane')
    await lane.waitFor({ timeout: 90_000 })
    const count = await page.getByTestId('beat').count()
    const down = await page.locator('[data-testid="beat"][data-downbeat="true"]').count()
    assert(count >= 10 && count <= 13, `expected about 12 beats in 6s at 120 bpm, got ${count}`)
    assert(down >= 2 && down < count, `expected some downbeats, got ${down} of ${count}`)
    await s.shot('q-02-beat-lane')
  })

  await check('the review round setting is on by default and stays changed', async () => {
    await nav('Settings')
    const toggle = page.getByRole('switch', { name: 'Send a fix round when an editor skips its review' })
    await toggle.waitFor({ timeout: 10_000 })
    assert(await toggle.isChecked(), 'not on by default')
    await toggle.click()
    await page.waitForTimeout(400)
    await page.reload()
    await page.getByRole('navigation', { name: 'Main' }).waitFor()
    await nav('Settings')
    const again = page.getByRole('switch', { name: 'Send a fix round when an editor skips its review' })
    await again.waitFor()
    assert(!(await again.isChecked()), 'change did not persist')
    await again.click()
  })

  assert(!s.errors.length, `console errors: ${s.errors.join(' | ')}`)
} catch (error) {
  results.push({ name: 'run', ok: false, error: error.message })
  console.log(`FAIL run: ${error.message}`)
} finally {
  writeFileSync(join(work, 'results-quality.json'), JSON.stringify(results, null, 2))
  await s.app.close()
}
const failed = results.filter((r) => !r.ok).length
console.log(`${results.length - failed}/${results.length} passed`)
process.exit(failed ? 1 : 0)
