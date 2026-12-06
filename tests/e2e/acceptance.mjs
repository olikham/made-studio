/**
 * End-to-end acceptance run against the built app, with real HyperFrames, agents and rendering.
 *   node tests/e2e/acceptance.mjs core      (uses a small amount of Claude and Codex plan usage)
 *   node tests/e2e/acceptance.mjs failures  (needs a completed core run)
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import assert from 'node:assert/strict'
import { launch, work } from './harness.mjs'

const phase = process.argv[2] ?? 'core'
const results = []
const stateFile = join(work, 'accept-state.json')
let s

async function step(id, title, work_) {
  const started = Date.now()
  try {
    const detail = await work_()
    results.push({ id, title, pass: true, seconds: Math.round((Date.now() - started) / 1000), detail: detail ?? '' })
    console.log(`PASS ${id} ${title} ${detail ? `— ${detail}` : ''}`)
    return true
  } catch (error) {
    results.push({ id, title, pass: false, seconds: Math.round((Date.now() - started) / 1000), detail: error.message.split('\n')[0] })
    console.log(`FAIL ${id} ${title} — ${error.message.split('\n').slice(0, 6).join(' | ')}`)
    await s?.shot(`fail-${id}`).catch(() => {})
    await s?.page.keyboard.press('Escape').catch(() => {})
    return false
  }
}
const until = async (check, what, timeout = 120_000) => {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    const value = await check()
    if (value) return value
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`Timed out waiting for ${what}`)
}
const compositionHash = (dir) => {
  const hash = createHash('sha256')
  const walk = (folder) => {
    for (const e of readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (['assets', 'renders', 'studio', '.studio', '.hyperframes', '.claude', '.agents', 'node_modules'].includes(e.name)) continue
      const path = join(folder, e.name)
      if (e.isDirectory()) walk(path)
      else if (/\.(html|css|js)$/.test(e.name)) hash.update(e.name).update(readFileSync(path))
    }
  }
  walk(dir)
  return hash.digest('hex').slice(0, 16)
}
const button = (name, exact = true) => s.page.getByRole('button', { name, exact })
/** Click a page in the sidebar, opening the Business group first when the page sits inside it. */
const nav = async (name) => {
  const main = s.page.getByRole('navigation', { name: 'Main' })
  const item = main.getByRole('button', { name, exact: true })
  if (!(await item.count())) await main.getByRole('button', { name: 'Business', exact: true }).click()
  await item.click()
}
const playable = () => s.page.locator('button[aria-label="Play"]:not([disabled])').waitFor({ timeout: 120_000 })
const sessions = (id) => s.call('agent.history', { projectId: id })
async function finished(id, count, timeout = 900_000) {
  return until(async () => {
    const list = await sessions(id)
    return list.length >= count && list.at(-1).status !== 'running' ? list.at(-1) : null
  }, 'the agent to finish', timeout)
}
async function ask(text, agent) {
  if (agent) await s.page.getByRole('radio', { name: agent }).click()
  await s.page.getByLabel('Instruction for the agent').fill(text)
  await button('Send').click()
  const consent = button('Allow and send')
  if (await consent.isVisible({ timeout: 1500 }).catch(() => false) || await consent.waitFor({ timeout: 2000 }).then(() => true, () => false)) await consent.click()
}
const errorsOf = (session) => session.events.filter((e) => e.t === 'error').map((e) => e.text).join(' ')

async function core() {
  rmSync(join(work, 'accept'), { recursive: true, force: true })
  const media = join(work, 'media')
  mkdirSync(media, { recursive: true })
  const image = join(media, 'aurora-speaker.png')
  const tone = join(media, 'soft-pad.wav')
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x14161a:s=900x900:d=1', '-vf',
    'drawbox=x=270:y=140:w=360:h=620:color=0x2b2f36:t=fill,drawbox=x=330:y=220:w=240:h=240:color=0xe9a23b:t=fill,drawbox=x=360:y=520:w=180:h=180:color=0x8d939d:t=fill', '-frames:v', '1', image])
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=6', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=6', '-filter_complex', 'amix=inputs=2,volume=0.5,afade=t=in:d=0.5,afade=t=out:st=5:d=1', tone])
  let project, beforeHash, afterHash, revision

  await step('01', 'Launch Made Studio', async () => { s = await launch('accept'); await s.size(1600, 940) })
  if (!s) return
  await step('02-04', 'Create a 1080×1920 project and import assets', async () => {
    await s.chooses([image, tone])
    await button('New video').first().click()
    await s.page.getByLabel('Project name').fill('Aurora teaser')
    await s.page.getByLabel('Client name', { exact: true }).fill('Northwind Audio')
    await s.page.getByLabel('Target length (seconds)').fill('6')
    await button('Continue').click()
    await s.page.getByLabel('Client brief and script').fill('Six second vertical teaser for the Aurora speaker. Headline: "Hear the room". Subline: "Aurora speaker". Show the product image. Calm, premium, near-black background with a warm amber accent.')
    await button('Continue').click()
    await button('Choose files').click()
    await button('Create project').click()
    await s.page.getByTestId('agent-panel').waitFor({ timeout: 180_000 })
    project = (await s.call('projects.list'))[0]
    assert.equal(`${project.width}x${project.height}`, '1080x1920')
    const assets = await until(async () => { const a = await s.call('assets.list', { projectId: project.id }); return a.length === 2 && a }, 'assets')
    assert(existsSync(join(project.dir, 'index.html')))
    assert(existsSync(join(project.dir, '.claude', 'skills', 'hyperframes', 'SKILL.md')))
    writeFileSync(stateFile, JSON.stringify({ projectId: project.id }))
    return `${assets.map((a) => a.relPath).join(', ')}`
  })
  if (!project) return
  await step('05-06', 'Claude builds a real HyperFrames composition from the brief', async () => {
    const before = compositionHash(project.dir)
    await s.page.getByTestId('model-menu').click()
    await s.page.getByRole('menuitem', { name: 'Effort: low' }).click()
    await ask('Build the 6 second teaser from the brief. Give the headline element id="headline" and the subline id="subline". Use assets/images/aurora-speaker.png and play assets/audio/soft-pad.wav as quiet background audio. Keep it to index.html. Run hyperframes check and fix every error.', 'Claude')
    const session = await finished(project.id, 1)
    assert.equal(session.status, 'completed', errorsOf(session))
    assert.notEqual(compositionHash(project.dir), before)
    const html = readFileSync(join(project.dir, 'index.html'), 'utf8')
    assert(html.includes('id="headline"') && html.includes('aurora-speaker.png') && html.includes('soft-pad.wav'))
    const tools = session.events.filter((e) => e.t === 'tool').length
    await s.shot('20-after-first-cut')
    return `${tools} real tool events, ${Math.round(session.durationMs / 1000)}s`
  })
  await step('07', 'Validate the composition', async () => {
    await button(/^Check/).click()
    const result = s.page.getByTestId('validation-result')
    await result.waitFor({ timeout: 300_000 }).catch(async () => { await button('Run again').click(); await result.waitFor({ timeout: 300_000 }) })
    await s.shot('21-validation')
    const report = await s.call('validate.run', { projectId: project.id })
    await s.page.keyboard.press('Escape')
    assert.equal(report.ok, true, report.failure ?? report.findings.filter((f) => f.severity === 'error').map((f) => f.message).join(' '))
    return `0 errors, ${report.warningCount} warnings`
  })
  await step('08', 'Preview plays inside Made Studio', async () => {
    await playable()
    await button('Play').click()
    await s.page.waitForTimeout(2200)
    const mid = await s.page.evaluate(() => document.querySelector('hyperframes-player').currentTime)
    await button('Pause').click()
    assert(mid > 0.8, `playhead only reached ${mid}`)
    return `played to ${mid.toFixed(2)}s`
  })
  await step('09', 'Pause at a specific timestamp', async () => {
    await s.page.getByTestId('timecode').click()
    await s.page.keyboard.press('Home')
    for (let i = 0; i < 2; i++) await s.page.keyboard.press('Shift+ArrowRight')
    for (let i = 0; i < 15; i++) await s.page.keyboard.press('ArrowRight')
    await until(async () => (await s.page.getByTestId('timecode').innerText()).startsWith('00:02.500'), 'timecode 00:02.500', 8000)
    const chip = await s.page.getByTestId('context-chips').innerText().catch(() => '')
    if (!chip.includes('00:02.500')) await button('Reference the current timestamp').click()
    assert((await s.page.getByTestId('context-chips').innerText()).includes('00:02.500'))
    await s.page.waitForTimeout(600)
    await s.shot('22-paused-at-timestamp')
    return '00:02.500 attached to the prompt'
  })
  await step('10-12', 'Revision with timestamp is applied and the preview refreshes', async () => {
    beforeHash = compositionHash(project.dir)
    const src = await s.page.evaluate(() => document.querySelector('hyperframes-player').getAttribute('src'))
    await ask('At this moment, make the headline clearly larger and change its colour to #ffd166. Change nothing else.')
    const session = await finished(project.id, 2)
    assert.equal(session.status, 'completed', errorsOf(session))
    afterHash = compositionHash(project.dir)
    assert.equal(session.events.find((e) => e.t === 'user').time, 2.5)
    assert.notEqual(afterHash, beforeHash)
    assert(/ffd166/i.test(readFileSync(join(project.dir, 'index.html'), 'utf8')))
    await until(async () => (await s.page.evaluate(() => document.querySelector('hyperframes-player')?.getAttribute('src'))) !== src, 'preview reload')
    await playable()
    revision = session
    await s.page.waitForTimeout(1200)
    await s.shot('23-revision-applied')
    return session.events.find((e) => e.t === 'files').files.map((f) => `${f.change} ${f.path}`).join(', ')
  })
  await step('13', 'Restore the previous checkpoint (Undo revision)', async () => {
    await button('Undo revision').click()
    await until(() => compositionHash(project.dir) === beforeHash, 'the files to match the pre-revision state', 60_000)
    await playable()
    await s.shot('24-after-undo')
  })
  await step('14', 'Reapply the revision from history', async () => {
    await s.page.getByRole('radio', { name: 'Revisions' }).click()
    const row = s.page.locator('[data-checkpoint^="Claude: At this moment"]').first()
    await row.getByRole('button', { name: 'Restore' }).click()
    await s.page.getByRole('dialog').getByRole('button', { name: 'Restore', exact: true }).click()
    await until(() => compositionHash(project.dir) === afterHash, 'the files to match the revised state', 60_000)
    await s.shot('25-revisions')
    await s.page.getByRole('radio', { name: 'Timeline' }).click()
    assert(revision)
  })
  await step('H1', 'Hand off to Codex on the same project', async () => {
    await s.page.getByTestId('editor-picker').click()
    await s.page.locator('[data-editor]').filter({ hasText: /ChatGPT|Codex/ }).first().click()
    await s.page.getByTestId('model-menu').click()
    await s.page.getByRole('menuitem', { name: 'Effort: low' }).click()
    const count = (await sessions(project.id)).length
    await ask('Change only the subline text to "Aurora One". Do nothing else.')
    const session = await finished(project.id, count + 1)
    assert.equal(session.status, 'completed', errorsOf(session))
    assert(readFileSync(join(project.dir, 'index.html'), 'utf8').includes('Aurora One'))
    assert(/ffd166/i.test(readFileSync(join(project.dir, 'index.html'), 'utf8')), 'Claude’s change was lost')
    assert(readFileSync(join(project.dir, 'PROJECT_CONTEXT.md'), 'utf8').includes('[claude/'))
    await s.shot('26-codex-handoff')
    return `${session.model}, ${Math.round(session.durationMs / 1000)}s`
  })
  await step('H2', 'Switch back to Claude without losing context', async () => {
    await s.page.getByRole('radio', { name: 'Claude' }).click()
    const count = (await sessions(project.id)).length
    await ask('Without editing any file: read PROJECT_CONTEXT.md and tell me in one sentence what Codex was asked to change.')
    const session = await finished(project.id, count + 1)
    assert.equal(session.status, 'completed', errorsOf(session))
    const reply = session.events.filter((e) => e.t === 'text').map((e) => e.text).join(' ')
    assert(/Aurora One|subline/i.test(reply), reply)
    return reply.slice(0, 160)
  })
  await step('15', 'Render a real MP4 through the queue', async () => {
    await button('Render').click()
    await s.page.getByRole('dialog').getByRole('button', { name: 'Add to queue' }).click()
    await nav('Render queue')
    await s.page.waitForTimeout(4000)
    await s.shot('27-rendering')
    const job = await until(async () => { const j = (await s.call('render.list'))[0]; return j && !['queued', 'rendering'].includes(j.status) ? j : null }, 'the render', 600_000)
    assert.equal(job.status, 'completed', job.error)
    writeFileSync(stateFile, JSON.stringify({ projectId: project.id, output: job.output }))
    await s.page.waitForTimeout(800)
    await s.page.locator('summary', { hasText: 'automated checks' }).first().click()
    await s.shot('28-rendered')
    return `${job.size} bytes · ${job.qa.map((q) => `${q.label}:${q.status}`).join(' ')}`
  })
  await step('16', 'Verify the MP4 with FFprobe', async () => {
    const { output } = JSON.parse(readFileSync(stateFile, 'utf8'))
    const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', output]).toString())
    const video = probe.streams.find((x) => x.codec_type === 'video')
    const audio = probe.streams.find((x) => x.codec_type === 'audio')
    assert.equal(video.width, 1080); assert.equal(video.height, 1920); assert.equal(video.r_frame_rate, '30/1')
    assert(Math.abs(Number(probe.format.duration) - 6) < 0.2, probe.format.duration)
    assert(audio, 'no audio stream')
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-ss', '2.5', '-i', output, '-frames:v', '1', join(work, 'shots', '29-rendered-frame.png')])
    return `${video.codec_name} ${video.width}×${video.height} ${video.r_frame_rate} ${Number(probe.format.duration).toFixed(2)}s, audio ${audio.codec_name}`
  })
  await step('17', 'Open the output folder and create a delivery', async () => {
    await s.app.evaluate(({ shell }) => { globalThis.__opened = []; shell.openPath = async (p) => { globalThis.__opened.push(p); return '' } })
    await button('Open output folder').first().click()
    const opened = await until(() => s.app.evaluate(() => globalThis.__opened.at(-1)), 'folder open', 8000)
    assert(opened.endsWith('renders'), opened)
    await button('Deliver').first().click()
    for (const box of await s.page.getByRole('dialog').getByRole('checkbox').all()) await box.check()
    await button('Create delivery folder').click()
    const job = await until(async () => { const j = (await s.call('render.list'))[0]; return j.delivered ? j : null }, 'delivery', 60_000)
    assert(readdirSync(job.delivered).some((f) => f.endsWith('.mp4')) && existsSync(join(job.delivered, 'delivery.json')))
    return job.delivered
  })
  await step('18', 'Restart and confirm data persists', async () => {
    const count = (await sessions(project.id)).length
    await s.app.close()
    s = await launch('accept')
    await s.size(1600, 940)
    const [again] = await s.call('projects.list')
    assert.equal(again.id, project.id)
    assert.equal((await sessions(project.id)).length, count)
    assert.equal((await s.call('render.list'))[0].status, 'completed')
    await nav('Editor')
    await playable()
    await s.page.locator('[data-session]').first().waitFor()
    await s.page.waitForTimeout(1500)
    await s.shot('30-after-restart')
    return `${count} agent sessions and render history restored`
  })
}

async function failures() {
  const { projectId } = JSON.parse(readFileSync(stateFile, 'utf8'))
  s = await launch('accept')
  await s.size(1600, 940)
  const project = (await s.call('projects.list')).find((p) => p.id === projectId)
  const index = join(project.dir, 'index.html')
  const good = readFileSync(index, 'utf8')
  await nav('Projects')
  await s.page.getByText(project.name).first().click()
  await playable()
  const render = async () => {
    const job = await s.call('render.enqueue', { projectId, settings: { preset: 'shorts', format: 'mp4', quality: 'draft', fps: 30, resolution: 'native', gpu: false } })
    return { job, done: () => until(async () => { const j = (await s.call('render.list')).find((x) => x.id === job.id); return !['queued', 'rendering'].includes(j.status) ? j : null }, 'render', 400_000) }
  }

  await step('F1', 'Missing asset is detected', async () => {
    const file = join(project.dir, 'assets', 'images', 'aurora-speaker.png')
    renameSync(file, `${file}.moved`)
    try {
      const asset = (await s.call('assets.list', { projectId })).find((a) => a.name === 'aurora-speaker.png')
      assert.equal(asset.missing, true)
      const report = await s.call('validate.run', { projectId })
      assert.equal(report.ok, false)
      const found = report.findings.find((f) => f.severity === 'error' && /aurora-speaker|not found|missing|404/i.test(f.message))
      assert(found, report.findings.map((f) => f.message).join(' | '))
      return found.message.slice(0, 140)
    } finally { renameSync(`${file}.moved`, file) }
  })
  await step('F2', 'Invalid composition fails validation', async () => {
    writeFileSync(index, good.replace(/data-composition-id="[^"]*"/, ''))
    await button(/^Check/).click()
    await button('Run again').click()
    await s.page.locator('[data-testid="validation-result"][data-ok="false"]').waitFor({ timeout: 300_000 })
    await s.shot('40-invalid-composition')
    await s.page.keyboard.press('Escape')
  })
  await step('F3', 'Render failure is reported with a reason and can be retried', async () => {
    writeFileSync(index, '<!doctype html><html><body><p>no composition here</p></body></html>')
    const job = await (await render()).done()
    assert.equal(job.status, 'failed', job.status)
    assert(job.error?.length > 10)
    assert((await s.call('render.log', { id: job.id })).includes('render'))
    await nav('Render queue')
    await s.shot('41-render-failed')
    writeFileSync(index, good)
    const retry = await s.call('render.retry', { id: job.id })
    const second = await until(async () => { const j = (await s.call('render.list')).find((x) => x.id === retry.id); return !['queued', 'rendering'].includes(j.status) ? j : null }, 'retry', 400_000)
    assert.equal(second.status, 'completed', second.error)
    return job.error.split('\n')[0].slice(0, 140)
  })
  writeFileSync(index, good)
  await step('F4', 'Cancel a running render', async () => {
    const { job, done } = await render()
    await until(async () => (await s.call('render.list')).find((x) => x.id === job.id).status === 'rendering', 'start', 30_000)
    await s.page.waitForTimeout(2500)
    await s.call('render.cancel', { id: job.id })
    const finished_ = await done()
    assert.equal(finished_.status, 'cancelled')
    assert(!existsSync(finished_.output))
  })
  await step('F5', 'Cancel a running generation', async () => {
    await nav('Editor')
    await playable()
    await s.page.getByRole('radio', { name: 'Claude' }).click()
    const count = (await sessions(projectId)).length
    await ask('Read every file in this project and every HyperFrames skill reference, then write a very long detailed critique to studio/CRITIQUE.md.')
    await button('Stop').waitFor()
    await s.page.waitForTimeout(6000)
    await button('Stop').click()
    const session = await finished(projectId, count + 1, 90_000)
    assert.equal(session.status, 'cancelled')
    await until(async () => (await s.call('projects.get', { id: projectId })).busy === null, 'lock release', 30_000)
    await s.shot('42-cancelled')
  })
  await step('F6', 'Agent authentication failure is explained', async () => {
    const fake = join(work, 'fake-codex.js')
    writeFileSync(fake, "console.error('Not logged in'); process.exit(1)\n")
    await s.call('settings.set', { codexPath: fake })
    try {
      await s.page.getByRole('radio', { name: 'Codex' }).click()
      const count = (await sessions(projectId)).length
      const { sessionId } = await s.call('agent.send', { projectId, agent: 'codex', model: '', effort: 'low', role: 'editor', text: 'Anything', time: null, range: null, attachments: [], resume: false })
      assert(sessionId)
      const session = await finished(projectId, count + 1, 60_000)
      assert.equal(session.status, 'failed')
      const error = session.events.find((e) => e.t === 'error')
      assert(/not signed in|authentication/i.test(error.text), error.text)
      await s.page.waitForTimeout(500)
      await s.shot('43-auth-failure')
      return error.text
    } finally { await s.call('settings.set', { codexPath: '' }) }
  })
  await step('F7', 'Agents cannot run before consent is given', async () => {
    const { consent } = await s.call('settings.get')
    await s.call('settings.set', { consent: { claude: false, codex: false } })
    try {
      await assert.rejects(s.call('agent.send', { projectId, agent: 'claude', model: '', effort: '', role: 'editor', text: 'Anything', time: null, range: null, attachments: [], resume: false }), /Allow project content/)
    } finally { await s.call('settings.set', { consent }) }
  })
  await step('F8', 'The interface cannot reach outside managed folders', async () => {
    await assert.rejects(s.call('shell.openPath', { path: 'C:\\Windows' }), /not available/)
    const status = await s.page.evaluate(async () => (await fetch(`msmedia://file/?p=${encodeURIComponent('C:\\Windows\\Web\\Wallpaper\\Windows\\img0.jpg')}`)).status)
    assert.equal(status, 403)
  })
  await s.app.close()
  await step('F9', 'Missing dependency is reported with a fix', async () => {
    const pathKey = Object.keys(process.env).find((k) => k.toLowerCase() === 'path')
    const trimmed = process.env[pathKey].split(delimiter).filter((d) => d && !existsSync(join(d, 'ffmpeg.exe')) && !existsSync(join(d, 'ffprobe.exe'))).join(delimiter)
    s = await launch('nodeps', { [pathKey]: trimmed })
    await nav('Settings')
    const row = s.page.locator('[data-health="ffmpeg"][data-state="fail"]')
    await row.waitFor({ timeout: 120_000 })
    await row.scrollIntoViewIfNeeded()
    await s.shot('44-missing-dependency')
    return (await row.innerText()).replace(/\s+/g, ' ')
  })
}

try {
  await (phase === 'failures' ? failures() : core())
} finally {
  writeFileSync(join(work, `results-${phase}.json`), JSON.stringify({ ranAt: new Date().toISOString(), results, consoleErrors: s?.errors ?? [] }, null, 2))
  console.log(`\n${results.filter((r) => r.pass).length}/${results.length} passed`)
  console.log('console errors:', JSON.stringify((s?.errors ?? []).slice(0, 8)))
  await s?.app.close().catch(() => {})
  process.exitCode = results.every((r) => r.pass) && results.length ? 0 : 1
}
