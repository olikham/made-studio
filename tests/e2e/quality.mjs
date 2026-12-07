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
// The copied database still points at the smoke project: point it at this copy, so the seeding below
// never piles up in the smoke project other tests start from.
const smokeRoot = join(work, 'smoke', 'projects')
if (project.dir.toLowerCase().startsWith(smokeRoot.toLowerCase())) {
  project.dir = join(work, name, 'projects', project.dir.slice(smokeRoot.length + 1))
  db.prepare('UPDATE projects SET dir = ? WHERE id = ?').run(project.dir, project.id)
}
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
addEvent({ t: 'text', id: 'r1', text: 'Made the headline 96px and held it 1.4s.\nStill open: the logo file is low resolution.' })
addEvent({ t: 'validation', ok: false, errors: 1, warnings: 2 })
addEvent({ t: 'end', status: 'completed', durationMs: 61_000 })
// An older run whose frames were cleared to save space.
const oldId = randomUUID()
db.prepare('INSERT INTO sessions(id,projectId,agent,model,effort,role,prompt,status,startedAt,durationMs) VALUES(?,?,?,?,?,?,?,?,?,?)')
  .run(oldId, project.id, 'codex', '', '', 'editor', 'Tighten the opening', 'completed', new Date(Date.now() - 3600_000).toISOString(), 30_000)
for (const data of [
  { t: 'user', text: 'Tighten the opening', time: null, range: null, attachments: [], role: 'editor' },
  { t: 'review', round: 1, images: [`.studio/review/${oldId}/1/review-beats.jpg`], reviewedByEditor: false, sent: false },
  { t: 'end', status: 'completed', durationMs: 30_000 }
]) db.prepare('INSERT INTO events(sessionId, data) VALUES(?, ?)').run(oldId, JSON.stringify(data))
db.close()

// Seed: a six-second click track at 120 bpm as the project's music.
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=1000:duration=0.05,apad=pad_dur=0.45', '-t', '0.5', join(project.dir, 'click.wav')])
mkdirSync(join(project.dir, 'assets', 'audio'), { recursive: true })
execFileSync('ffmpeg', ['-v', 'error', '-y', '-stream_loop', '15', '-i', join(project.dir, 'click.wav'), '-t', '8', join(project.dir, 'assets', 'audio', 'music.wav')])
rmSync(join(project.dir, 'click.wav'))
const indexHtml = join(project.dir, 'index.html')
writeFileSync(indexHtml, readFileSync(indexHtml, 'utf8').replace(/(<h1 id="title")/, '<audio id="beat-track" src="assets/audio/music.wav" data-start="0" data-duration="6" data-track-index="3"></audio>\n      $1'))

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
    const sheets = page.getByTestId('review-sheets').last()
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

  await check('an older run whose frames were cleared says so instead of showing broken images', async () => {
    await page.getByText('frames cleared to save space').waitFor({ timeout: 15_000 })
    assert(await page.getByTestId('review-sheet').count() === 3, 'cleared frames still shown')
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

  await check('a render is checked for loudness and flashes, and QA lists what it found', async () => {
    let job = await s.call('render.enqueue', { projectId: project.id, settings: { preset: 'tiktok', format: 'mp4', quality: 'draft', fps: 30, resolution: 'native', gpu: false } })
    for (let i = 0; i < 300 && !['completed', 'failed'].includes(job.status); i++) {
      await page.waitForTimeout(1000)
      job = (await s.call('render.list')).find((j) => j.id === job.id)
    }
    assert(job.status === 'completed', `render ${job.status}: ${job.error ?? ''}`)
    const labels = job.qa.map((q) => q.label)
    assert(labels.includes('Loudness') && labels.includes('True peak') && labels.includes('Flashes'), `QA rows: ${labels.join(', ')}`)
    assert(!labels.includes('Audio clipping'), 'old clipping row still there')
    const loud = job.qa.find((q) => q.label === 'Loudness')
    assert(loud.status !== 'fail' && /LUFS \(target -14\)/.test(loud.detail), `loudness: ${JSON.stringify(loud)}`)
    await nav('Editor')
    await page.getByRole('radio', { name: 'QA' }).click()
    const list = page.getByTestId('render-findings')
    await list.waitFor({ timeout: 15_000 })
    const text = await list.textContent()
    assert(text.includes('Loudness') && text.includes(loud.detail), `loudness not listed in QA: ${text}`)
    await s.shot('q-03-qa-render-findings')
  })

  await check('the check adds the house quality bar, and QA shows it', async () => {
    await page.getByRole('radio', { name: 'QA' }).click()
    await page.getByTestId('qa-panel').getByRole('button', { name: 'Run', exact: true }).click()
    const row = page.getByTestId('house-row')
    await row.waitFor({ timeout: 120_000 })
    await s.shot('q-04-qa-house-style')
    const file = join(project.dir, 'index.html')
    const original = readFileSync(file, 'utf8')
    try {
      writeFileSync(file, original.replace(/(<div[^>]*data-composition-id[^>]*>)/, '$1<p class="clip" data-start="0" data-duration="2" data-track-index="9">Lorem ipsum dolor</p>'))
      const report = await s.call('validate.run', { projectId: project.id })
      const placeholder = report.findings.find((f) => f.code === 'house_placeholder')
      assert(placeholder?.severity === 'error' && !report.ok, `placeholder not caught: ${JSON.stringify(report.findings.filter((f) => f.category === 'house'))}`)
    } finally { writeFileSync(file, original) }
  })

  await check('the next editor starts from the last edit report and check', async () => {
    await s.call('agent.handoff', { projectId: project.id, agent: 'manual', role: 'editor', text: 'Next change', model: '', effort: 'medium', attachments: [], time: null, range: null, resume: false })
    const ctx = readFileSync(join(project.dir, 'PROJECT_CONTEXT.md'), 'utf8')
    assert(ctx.includes('## Last edit report') && ctx.includes('Still open: the logo file is low resolution.'), 'no last edit report in PROJECT_CONTEXT.md')
    assert(ctx.includes('Last check: failed, 1 error, 2 warnings.'), 'no last check line')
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

  // --live: one real ChatGPT edit with this computer's Codex sign-in (uses a little of its allowance).
  if (process.argv.includes('--live')) await check('a ChatGPT edit gets the review frames and one fix round', async () => {
    const editor = (await s.call('editors.list')).find((e) => e.provider === 'codex' && !e.managed)
      ?? await s.call('editors.create', { provider: 'codex', name: 'ChatGPT (this computer)', managed: false })
    await s.call('settings.set', { consent: { claude: false, codex: true } })
    const { sessionId: id } = await s.call('agent.send', {
      projectId: project.id, agent: 'codex', editorId: editor.id, model: '', effort: '', role: 'editor',
      text: 'Make the title text 10% larger. Change nothing else.', time: null, range: null, attachments: [], resume: false
    })
    let session
    for (let i = 0; i < 1200; i++) {
      await page.waitForTimeout(1000)
      session = (await s.call('agent.history', { projectId: project.id })).find((x) => x.id === id)
      if (session && session.status !== 'running') break
    }
    const reviews = session.events.filter((e) => e.t === 'review')
    const statuses = session.events.filter((e) => e.t === 'status').map((e) => e.text)
    console.log(`  status ${session.status}; reviews ${JSON.stringify(reviews)}; statuses ${statuses.join(' > ')}`)
    assert(session.status === 'completed', `session ${session.status}`)
    assert(reviews[0]?.round === 1 && reviews[0].images.length > 0 && reviews[0].reviewedByEditor === false, 'no round-1 review frames')
    assert(statuses.some((t) => t.startsWith('Sending a review round')), 'no review round sent')
    assert(reviews[1]?.round === 2, 'no frames after the round')
    await nav('Editor')
    await page.getByTestId('review-sheets').last().waitFor({ timeout: 30_000 })
    await s.shot('q-04-live-review')
  })

  // The cleared frame of the older run is a 404 by design.
  const errors = s.errors.filter((e) => !/status of 404/.test(e))
  assert(!errors.length, `console errors: ${errors.join(' | ')}`)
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
