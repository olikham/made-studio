/**
 * Rough assembly against the built app: a generated talking-head clip (fillers, pauses, a retake) and
 * a music bed are imported and logged, then "Rough assembly" cuts the clip to its words without AI.
 * Checks the timeline, the composition check, ASSEMBLY.md, Undo, and a draft render of the result.
 * Uses its own copy of .e2e/smoke; never the real data folders.
 */
import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { launch, work } from './harness.mjs'
import { makeTalk } from './make-talk.mjs'

const name = 'assembly'
const talk = makeTalk(join(work, 'media', 'talk.mp4'))
rmSync(join(work, name), { recursive: true, force: true })
cpSync(join(work, 'smoke'), join(work, name), { recursive: true })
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
copyFileSync(talk, join(media, 'talk.mp4'))
// A 40 second music-like bed with no voice: a chord with a pulse on every beat at 120 bpm.
execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i',
  'aevalsrc=0.2*(sin(2*PI*220*t)+sin(2*PI*277*t)+sin(2*PI*330*t))*(0.5+0.5*exp(-8*mod(t\\,0.5))):s=44100:d=40', '-c:a', 'pcm_s16le', join(media, 'bed.wav')])

const s = await launch(name, { MADE_STUDIO_PROJECTS_ROOT: join(work, name, 'projects') })
const { page } = s
const results = []
const check = async (title, fn) => {
  const started = Date.now()
  try { await fn(); results.push({ name: title, ok: true }); console.log(`ok   ${title} (${((Date.now() - started) / 1000).toFixed(1)}s)`) }
  catch (error) { results.push({ name: title, ok: false, error: error.message }); console.log(`FAIL ${title}: ${error.message.split('\n')[0]}`); await s.shot(`a-fail-${results.length}`); await page.keyboard.press('Escape') }
}
const assert = (cond, message) => { if (!cond) throw new Error(message) }
const nav = (label) => page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: label, exact: true }).click()

try {
  await s.size(1600, 940)
  await page.evaluate((id) => localStorage.setItem('last-project', id), project.id)
  let footage

  await check('the clip and the music are logged', async () => {
    await s.call('assets.import', { projectId: project.id, paths: [join(media, 'talk.mp4'), join(media, 'bed.wav')] })
    for (let i = 0; i < 240; i++) {
      footage = await s.call('footage.get', { projectId: project.id })
      if (!footage.running && footage.logs.length === 2 && !footage.pending) break
      await page.waitForTimeout(1000)
    }
    const talkLog = footage.logs.find((l) => l.kind === 'video')
    const bedLog = footage.logs.find((l) => l.kind === 'audio')
    assert(talkLog?.speech && talkLog.wordsFile, `talk not logged with words: ${JSON.stringify(talkLog)?.slice(0, 200)}`)
    assert(bedLog && !bedLog.speech, `bed: ${JSON.stringify(bedLog)?.slice(0, 200)}`)
  })

  await check('Rough assembly cuts the talk to its words, with music under', async () => {
    await nav('Editor')
    const button = page.getByTestId('rough-assembly')
    await button.waitFor({ timeout: 30_000 })
    await s.shot('a-01-path-button')
    await button.click()
    await page.getByText(/Rough assembly: \d+ pieces/).waitFor({ timeout: 30_000 })
    await s.shot('a-02-assembled-toast')
    const html = readFileSync(join(project.dir, 'index.html'), 'utf8')
    const videos = html.match(/<video [^>]*data-assembly[^>]*>/g) ?? []
    assert(videos.length >= 4, `expected several pieces, got ${videos.length}`)
    assert(/<audio id="assembly-music"[^>]*data-volume="0.126"/.test(html), 'music bed missing')
    const talkLog = footage.logs.find((l) => l.kind === 'video')
    const total = Number(/data-composition-id="[^"]*"[^>]*data-duration="([\d.]+)"|data-duration="([\d.]+)"[^>]*data-composition-id/.exec(html)?.slice(1).find(Boolean))
    assert(total > 5 && total < talkLog.duration - 2, `length ${total}s from ${talkLog.duration}s`)
    const md = readFileSync(join(project.dir, 'studio', 'ASSEMBLY.md'), 'utf8')
    assert(/earlier take/.test(md) && /filler/.test(md), `ASSEMBLY.md does not list the retake and fillers:\n${md.slice(0, 600)}`)
    const tl = await s.call('timeline.get', { projectId: project.id })
    const clips = tl.tracks.flatMap((t) => t.clips)
    assert(clips.filter((c) => /#assembly-\d+@/.test(c.id)).length === videos.length, `timeline clips: ${clips.map((c) => c.id).join(', ')}`)
    assert(clips.some((c) => c.id.includes('#assembly-music@')), 'music not on the timeline')
    await page.getByRole('radio', { name: 'Timeline' }).click().catch(() => {})
    await page.waitForTimeout(1500)
    await s.shot('a-03-timeline')
  })

  await check('the assembled composition passes the check', async () => {
    const report = await s.call('validate.run', { projectId: project.id })
    const errors = report.findings.filter((f) => f.severity === 'error')
    assert(!report.failure && report.errorCount === 0, `check: ${JSON.stringify(errors.length ? errors : report).slice(0, 600)}`)
    console.log(`      warnings: ${report.findings.filter((f) => f.severity === 'warning').map((f) => f.code).join(', ') || 'none'}`)
  })

  await check('a draft render of the assembly passes its own checks', async () => {
    let job = await s.call('render.enqueue', { projectId: project.id, settings: { preset: 'tiktok', format: 'mp4', quality: 'draft', fps: 30, resolution: 'native', gpu: false } })
    for (let i = 0; i < 400 && !['completed', 'failed'].includes(job.status); i++) {
      await page.waitForTimeout(1000)
      job = (await s.call('render.list')).find((j) => j.id === job.id)
    }
    assert(job.status === 'completed', `render ${job.status}: ${job.error ?? ''}`)
    const failed = job.qa.filter((q) => q.status === 'fail')
    assert(!failed.length, `render QA failed: ${JSON.stringify(failed)}`)
    const duration = job.qa.find((q) => q.label === 'Duration')
    assert(duration && duration.status !== 'fail', `duration row: ${JSON.stringify(job.qa.map((q) => q.label))}`)
  })

  await check('Undo puts the composition back', async () => {
    const restoreTo = (await s.call('checkpoints.list', { projectId: project.id })).find((c) => c.label === 'Before rough assembly')
    assert(restoreTo, 'no "Before rough assembly" checkpoint')
    await s.call('checkpoints.restore', { projectId: project.id, sha: restoreTo.sha })
    assert(!readFileSync(join(project.dir, 'index.html'), 'utf8').includes('data-assembly'), 'assembly still in index.html')
    assert(existsSync(join(project.dir, 'index.html')), 'index.html gone')
  })
  const bad = s.errors.filter((e) => !/favicon|ResizeObserver/.test(e))
  await check('no console errors', async () => assert(!bad.length, bad.slice(0, 3).join(' | ')))
} finally {
  console.log(`${results.filter((r) => r.ok).length}/${results.length} passed`)
  await s.app.close()
}
process.exit(results.every((r) => r.ok) ? 0 : 1)
