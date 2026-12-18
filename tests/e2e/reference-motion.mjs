/**
 * An edit much calmer than its references is measured and sent back once, with the references studied
 * first. The editor is a stand-in; the study, the renders and the measuring are real. Give a folder of
 * videos as the argument to use those as the references.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { launch, work } from './harness.mjs'

const name = 'reference-motion'
rmSync(join(work, name), { recursive: true, force: true })
const src = join(work, name, 'incoming')
mkdirSync(src, { recursive: true })
let clips
if (process.argv[2]) clips = readdirSync(process.argv[2]).filter((f) => f.endsWith('.mp4')).map((f) => join(process.argv[2], f))
else {
  const file = join(src, 'full-frame moves.mp4')
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=540x960:rate=30', '-vf', "scroll=horizontal=0.02", '-t', '4', '-pix_fmt', 'yuv420p', file])
  clips = [file]
}
const asked = join(work, name, 'asked.jsonl')
const s = await launch(name, { FAKE_CLAUDE_LOG: asked })
const { page, call } = s
let failed = false
const assert = (cond, message) => { if (!cond) throw new Error(message) }
try {
  await s.size(1600, 940)
  await call('settings.set', { claudePath: join(import.meta.dirname, 'claude-editor-stand-in.js'), consent: { claude: true, codex: false } })
  const project = await call('projects.create', { client: '', clientId: '', type: 'Ad', description: '', brief: 'Launch teaser', direction: '', brand: '', platform: 'tiktok', width: 1080, height: 1920, fps: 30, duration: 6, deadline: '', price: 0, name: 'Bold teaser' })
  await call('references.add', { projectId: project.id, paths: clips })
  await page.evaluate((id) => localStorage.setItem('last-project', id), project.id)
  await page.reload()
  await page.getByRole('navigation', { name: 'Main' }).waitFor()
  await page.waitForTimeout(800)
  await page.keyboard.press('Control+3')
  await page.getByTestId('agent-panel').waitFor({ timeout: 60_000 })
  // Sent straight away, while the references are still being studied.
  await page.getByPlaceholder('Tell the editor what to do').fill('Make the first cut like my references')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.getByText(/Studying/).first().waitFor({ timeout: 60_000 })
  await s.shot('rm-01-studying')
  await page.getByText(/Frames after the review round\. Motion/).waitFor({ timeout: 600_000 })
  await page.getByRole('button', { name: 'Stop', exact: true }).waitFor({ state: 'detached', timeout: 120_000 })
  await page.waitForTimeout(1500)
  await s.shot('rm-02-sent-back')

  const runs = readFileSync(asked, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  assert(runs.length === 2, `the editor ran ${runs.length} times`)
  const { context } = runs[0]
  for (const part of ['## References', 'They win over the house style', '## How much it must move', 'motion-1.jpg', 'Motion: ']) assert(context.includes(part), `the editor was not told: ${part}`)
  const pictures = [...context.matchAll(/\.studio\/references\/study\/\S+?\.jpg/g)].map((m) => m[0])
  assert(pictures.length >= clips.length * 2 && pictures.every((p) => existsSync(join(project.dir, p))), `pictures ${pictures}`)
  assert(runs[1].prompt.includes('far weaker than the references'), 'the review did not say why')
  console.log(context.slice(context.indexOf('## References'), context.indexOf('What raises it')))
  console.log(runs[1].prompt.split('\n').find((l) => l.includes('far weaker')))
  console.log(await page.getByText(/Review round sent: the motion/).first().innerText())
  console.log(await page.getByText(/Frames after the review round/).first().innerText())
  const left = readdirSync(join(work, name, 'data', 'temp')).filter((f) => f.startsWith('study-'))
  assert(!left.length, `left behind ${left}`)
  console.log('all passed')
} catch (e) { failed = true; console.log(`FAIL ${e.message.split('\n')[0]}`); await s.shot('rm-fail') } finally {
  // HyperFrames keeps a warm checker alive for minutes, which would hold this process open too.
  await Promise.race([s.app.close(), new Promise((r) => setTimeout(r, 15_000))])
}
process.exit(failed ? 1 : 0)
