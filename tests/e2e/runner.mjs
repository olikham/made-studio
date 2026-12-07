/**
 * The edit runner against the built app, with a fake Codex (tests/e2e/fake-codex-editor.js) so no AI
 * runs: an edit lands, the project is freed while the final check runs (you can save a checkpoint
 * meanwhile), and the check still reports. Uses its own copy of .e2e/smoke.
 */
import { cpSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { launch, work } from './harness.mjs'

const name = 'runner'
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
const fake = fileURLToPath(new URL('./fake-codex-editor.js', import.meta.url))

const s = await launch(name, { MADE_STUDIO_PROJECTS_ROOT: join(work, name, 'projects') })
const { page } = s
const results = []
const check = async (title, fn) => {
  const started = Date.now()
  try { await fn(); results.push({ name: title, ok: true }); console.log(`ok   ${title} (${((Date.now() - started) / 1000).toFixed(1)}s)`) }
  catch (error) { results.push({ name: title, ok: false, error: error.message }); console.log(`FAIL ${title}: ${error.message.split('\n')[0]}`); await s.shot(`r-fail-${results.length}`) }
}
const assert = (cond, message) => { if (!cond) throw new Error(message) }

try {
  const settings = await s.call('settings.get')
  await s.call('settings.set', { codexPath: fake, consent: { ...settings.consent, codex: true }, automation: { ...settings.automation, checkAfterEdit: true, reviewRound: false } })
  let editor
  await check('the fake Codex editor is signed in', async () => {
    for (let i = 0; i < 20 && !editor?.signedIn; i++) {
      editor = (await s.call('editors.list')).find((e) => e.provider === 'codex')
      if (!editor?.signedIn) await page.waitForTimeout(1600)
    }
    assert(editor?.signedIn, `codex editor: ${JSON.stringify(editor)}`)
  })

  await check('the project is free while the final check runs, and the check still reports', async () => {
    const before = readFileSync(join(project.dir, 'index.html'), 'utf8')
    const { sessionId } = await s.call('agent.send', { projectId: project.id, agent: 'codex', editorId: editor.id, model: '', effort: '', role: 'editor', text: 'Change the title.', time: null, range: null, attachments: [], resume: false })
    let freedDuringCheck = false, savedDuringCheck = false, session
    for (let i = 0; i < 600; i++) {
      session = (await s.call('agent.history', { projectId: project.id })).find((x) => x.id === sessionId)
      const checking = session?.status === 'running' && session.events.some((e) => e.t === 'status' && /Checking the edit|Validating/.test(e.text)) && !session.events.some((e) => e.t === 'validation')
      if (checking && !savedDuringCheck) {
        const { busy } = await s.call('projects.get', { id: project.id })
        freedDuringCheck = busy === null
        // Something that needs the project to itself: a checkpoint.
        if (freedDuringCheck) savedDuringCheck = !!(await s.call('checkpoints.create', { projectId: project.id, label: 'Saved while the check ran' }))
      }
      if (session && session.status !== 'running') break
      await page.waitForTimeout(150)
    }
    assert(session?.status === 'completed', `session ${session?.status}: ${JSON.stringify(session?.events.filter((e) => e.t === 'error'))}`)
    assert(readFileSync(join(project.dir, 'index.html'), 'utf8') !== before, 'the fake edit did not land')
    assert(freedDuringCheck, 'the project was still locked while the check ran')
    assert(savedDuringCheck, 'a checkpoint could not be saved while the check ran')
    assert(session.events.some((e) => e.t === 'validation'), 'no validation reported')
    assert((await s.call('projects.get', { id: project.id })).busy === null, 'project still busy after the run')
  })

  await check('a second edit can start straight after', async () => {
    const { sessionId } = await s.call('agent.send', { projectId: project.id, agent: 'codex', editorId: editor.id, model: '', effort: '', role: 'editor', text: 'Change the title again.', time: null, range: null, attachments: [], resume: false })
    let session
    for (let i = 0; i < 600; i++) {
      session = (await s.call('agent.history', { projectId: project.id })).find((x) => x.id === sessionId)
      if (session && session.status !== 'running') break
      await page.waitForTimeout(200)
    }
    assert(session?.status === 'completed', `second run ${session?.status}`)
  })

  await check('with a review round, the project is free once the round is saved', async () => {
    const now = await s.call('settings.get')
    await s.call('settings.set', { automation: { ...now.automation, reviewRound: true } })
    const { sessionId } = await s.call('agent.send', { projectId: project.id, agent: 'codex', editorId: editor.id, model: '', effort: '', role: 'editor', text: 'Change the title once more.', time: null, range: null, attachments: [], resume: false })
    let lockedDuringRound = false, freedDuringCheck = false, session
    for (let i = 0; i < 900; i++) {
      session = (await s.call('agent.history', { projectId: project.id })).find((x) => x.id === sessionId)
      const ev = session?.events ?? []
      const has = (re) => ev.some((e) => e.t === 'status' && re.test(e.text))
      if (session?.status === 'running') {
        const { busy } = await s.call('projects.get', { id: project.id })
        if (has(/Sending a review round/) && !ev.some((e) => e.t === 'files' && ev.indexOf(e) > ev.findIndex((x) => x.t === 'status' && /Sending a review round/.test(x.text)))) lockedDuringRound ||= busy === 'agent'
        if (has(/Validating/) && !ev.some((e) => e.t === 'validation')) freedDuringCheck ||= busy === null
      }
      if (session && session.status !== 'running') break
      await page.waitForTimeout(150)
    }
    assert(session?.status === 'completed', `session ${session?.status}`)
    assert(session.events.some((e) => e.t === 'review' && e.sent), 'no review round was sent')
    assert(lockedDuringRound, 'the project was not locked while the editor worked on the round')
    assert(freedDuringCheck, 'the project was still locked during the final check')
    assert(session.events.some((e) => e.t === 'validation'), 'no validation reported')
  })

  const bad = s.errors.filter((e) => !/favicon|ResizeObserver/.test(e))
  await check('no console errors', async () => assert(!bad.length, bad.slice(0, 3).join(' | ')))
} finally {
  console.log(`${results.filter((r) => r.ok).length}/${results.length} passed`)
  await s.app.close()
}
process.exit(results.every((r) => r.ok) ? 0 : 1)
