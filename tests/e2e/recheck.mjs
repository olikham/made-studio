/** Re-checks what failed: editor responsiveness after a restore, Codex handoff, render, annotation, auth and media guard. */
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, work } from './harness.mjs'

const { projectId } = JSON.parse(readFileSync(join(work, 'accept-state.json'), 'utf8'))
const results = []
const s = await launch('accept')
const { page } = s
const button = (name) => page.getByRole('button', { name, exact: true })
/** Click a page in the sidebar, opening the Business group first when the page sits inside it. */
const nav = async (name) => {
  const main = page.getByRole('navigation', { name: 'Main' })
  const item = main.getByRole('button', { name, exact: true })
  if (!(await item.count())) await main.getByRole('button', { name: 'Business', exact: true }).click()
  await item.click()
}
const radio = (name) => page.getByRole('radio', { name, exact: true }).click()
const until = async (check, what, timeout = 600_000) => { const end = Date.now() + timeout; while (Date.now() < end) { const v = await check(); if (v) return v; await new Promise((r) => setTimeout(r, 500)) } throw new Error(`Timed out: ${what}`) }
const sessions = () => s.call('agent.history', { projectId })
const finished = (n) => until(async () => { const l = await sessions(); return l.length >= n && l.at(-1).status !== 'running' ? l.at(-1) : null }, 'agent')
const frames = () => page.evaluate(() => new Promise((done) => { let n = 0; const start = performance.now(); const tick = () => { n++; performance.now() - start < 1000 ? requestAnimationFrame(tick) : done({ fps: n, visible: document.visibilityState }) }; requestAnimationFrame(tick); setTimeout(() => done({ fps: n, visible: document.visibilityState, stalled: true }), 3000) }))
async function step(id, title, run) {
  if (process.argv[2] && !process.argv[2].split(',').includes(id)) return
  try { const detail = await run(); results.push({ id, title, pass: true, detail }); console.log(`PASS ${id} ${title} — ${detail ?? ''}`) }
  catch (e) { results.push({ id, title, pass: false, detail: e.message.split('\n')[0] }); console.log(`FAIL ${id} ${title} — ${e.message.split('\n').slice(0, 5).join(' | ')}`); await s.shot(`fail-${id}`).catch(() => {}); await page.keyboard.press('Escape') }
}
const ask = async (text) => { await page.getByLabel('Instruction for the agent').fill(text); await button('Send').click(); await button('Allow and send').click({ timeout: 3000 }).catch(() => {}) }

try {
  await s.size(1600, 940)
  await s.call('settings.set', { consent: { claude: true, codex: false } })
  const project = (await s.call('projects.list')).find((p) => p.id === projectId)
  await nav('Projects'); await page.getByText(project.name).first().click()
  await page.locator('button[aria-label="Play"]:not([disabled])').waitFor({ timeout: 120_000 })

  await step('R1', 'Editor stays responsive after restoring a checkpoint', async () => {
    const before = await frames()
    await radio('Revisions')
    await page.locator('[data-checkpoint] button:not([disabled])', { hasText: 'Restore' }).first().click()
    await page.getByRole('dialog').getByRole('button', { name: 'Restore', exact: true }).click()
    await page.getByRole('dialog').waitFor({ state: 'hidden', timeout: 30_000 })
    await radio('Timeline')
    await page.waitForTimeout(4000)
    const after = await frames()
    assert(!after.stalled && after.fps > 20, `${JSON.stringify(before)} -> ${JSON.stringify(after)}`)
    assert.equal(await page.locator('[data-session]:not([data-session="running"]) [data-state="running"]').count(), 0, 'stored tool rows still spinning')
    return `${before.fps} -> ${after.fps} frames per second`
  })
  await step('H1', 'Hand off to Codex on the same project, with consent asked first', async () => {
    await page.getByTestId('editor-picker').click()
    await page.locator('[data-editor]').filter({ hasText: /ChatGPT|Codex/ }).first().click()
    await page.getByTestId('model-menu').click({ timeout: 15_000 })
    await page.getByRole('menuitem', { name: 'Effort: low', exact: true }).click()
    const count = (await sessions()).length
    const colour = /ffd166/i.test(readFileSync(join(project.dir, 'index.html'), 'utf8'))
    await page.getByLabel('Instruction for the agent').fill('Change only the subline text to "Aurora One". Do nothing else.')
    await button('Send').click()
    await page.getByRole('dialog', { name: /OpenAI/ }).waitFor({ timeout: 5000 })
    await s.shot('45-consent')
    await button('Allow and send').click()
    const session = await finished(count + 1)
    assert.equal(session.status, 'completed', session.events.filter((e) => e.t === 'error').map((e) => e.text).join(' '))
    const html = readFileSync(join(project.dir, 'index.html'), 'utf8')
    assert(html.includes('Aurora One'))
    assert.equal(/ffd166/i.test(html), colour, 'an earlier change was lost')
    await page.waitForTimeout(1500)
    await s.shot('26-codex-handoff')
    return `${session.model}, ${Math.round(session.durationMs / 1000)}s`
  })
  await step('H2', 'Switch back to Claude without losing context', async () => {
    await radio('Claude')
    const count = (await sessions()).length
    await ask('Without editing any file: read PROJECT_CONTEXT.md and tell me in one sentence what Codex was asked to change.')
    const session = await finished(count + 1)
    const reply = session.events.filter((e) => e.t === 'text').map((e) => e.text).join(' ')
    assert(/Aurora One|subline/i.test(reply), reply)
    return reply.slice(0, 150)
  })
  await step('15-16', 'Render from the editor, then verify with FFprobe', async () => {
    const count = (await s.call('render.list')).length
    await button('Render').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Add to queue' }).click()
    await nav('Render queue')
    await page.locator('[data-status="rendering"]').waitFor({ timeout: 30_000 })
    await page.waitForTimeout(5000)
    await s.shot('27-rendering')
    const job = await until(async () => { const l = await s.call('render.list'); return l.length > count && !['queued', 'rendering'].includes(l[0].status) ? l[0] : null }, 'render')
    assert.equal(job.status, 'completed', job.error)
    const { execFileSync } = await import('node:child_process')
    const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', job.output]).toString())
    const video = probe.streams.find((x) => x.codec_type === 'video')
    assert.equal(`${video.width}x${video.height} ${video.r_frame_rate}`, '1080x1920 30/1')
    assert(probe.streams.some((x) => x.codec_type === 'audio'))
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-ss', '2.5', '-i', job.output, '-frames:v', '1', join(work, 'shots', '29-rendered-frame.png')])
    await page.locator('summary', { hasText: 'automated checks' }).first().click()
    await s.shot('28-rendered')
    await button('Preview').first().click(); await page.waitForTimeout(1500); await s.shot('28b-render-preview'); await page.keyboard.press('Escape')
    writeFileSync(join(work, 'accept-state.json'), JSON.stringify({ projectId, output: job.output }))
    return `${video.codec_name} ${video.width}×${video.height}, ${Number(probe.format.duration).toFixed(2)}s, ${job.qa.map((q) => `${q.label}:${q.status}`).join(' ')}`
  })
  await step('A1', 'Capture, annotate and attach a frame', async () => {
    await nav('Editor')
    await page.locator('button[aria-label="Annotate this frame"]:not([disabled])').click({ timeout: 120_000 })
    const canvas = page.getByRole('dialog').locator('canvas')
    await canvas.waitFor({ timeout: 180_000 })
    const box = await canvas.boundingBox()
    await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.45); await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.65, { steps: 6 }); await page.mouse.up()
    await s.shot('46-annotate')
    await button('Attach to prompt').click()
    const chips = page.getByTestId('context-chips')
    await chips.getByText(/annotated-/).waitFor({ timeout: 15_000 })
    await s.shot('47-attached')
    return (await chips.innerText()).replace(/\s+/g, ' ')
  })
  await step('F6', 'Agent authentication failure is explained', async () => {
    const fake = join(work, 'fake-codex.js')
    writeFileSync(fake, "console.error('Not logged in'); process.exit(1)\n")
    await s.call('settings.set', { codexPath: fake, consent: { claude: true, codex: true } })
    try {
      const count = (await sessions()).length
      await s.call('agent.send', { projectId, agent: 'codex', model: '', effort: 'low', role: 'editor', text: 'Anything', time: null, range: null, attachments: [], resume: false })
      const session = await finished(count + 1)
      assert.equal(session.status, 'failed')
      const error = session.events.find((e) => e.t === 'error')
      assert(/not signed in/i.test(error.text), error.text)
      await page.waitForTimeout(800); await s.shot('43-auth-failure')
      return `${error.text} Hint: ${error.hint}`
    } finally { await s.call('settings.set', { codexPath: '' }) }
  })
  await step('F8', 'The interface cannot reach outside managed folders', async () => {
    await assert.rejects(s.call('shell.openPath', { path: 'C:\\Windows' }), /not available/)
    const status = await page.evaluate(async () => (await fetch(`msmedia://file/?p=${encodeURIComponent('C:\\Windows\\Web\\Wallpaper\\Windows\\img0.jpg')}`)).status)
    assert.equal(status, 403)
    await assert.rejects(s.call('settings.set', { codexPath: 'C:\\Windows\\System32\\cmd.exe' }), /must point to the codex/)
    return 'blocked: folder open, media read, arbitrary program path'
  })
} finally {
  writeFileSync(join(work, 'results-recheck.json'), JSON.stringify({ ranAt: new Date().toISOString(), results, consoleErrors: s.errors }, null, 2))
  console.log(`${results.filter((r) => r.pass).length}/${results.length} passed`)
  console.log('console errors:', JSON.stringify(s.errors.slice(0, 8)))
  await s.app.close()
}
