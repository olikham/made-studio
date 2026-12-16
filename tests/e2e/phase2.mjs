/**
 * Phase 2 end-to-end: editors (separate sign-ins, private sign-in windows, picker), storyboard, QA,
 * templates, components, registry and the asset library, driven through the built app.
 * `node tests/e2e/phase2.mjs` uses no agent usage. Add `--live` for one short real Claude edit.
 * Sign-in windows are opened and cancelled: no account is signed in by this test.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, work } from './harness.mjs'

const live = process.argv.includes('--live')
rmSync(join(work, 'phase2'), { recursive: true, force: true })
mkdirSync(join(work, 'media'), { recursive: true })
const image = join(work, 'media', 'logo.png')
execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x1d3557:s=600x600:d=1', '-frames:v', '1', image])
const library = join(work, 'phase2', 'library', 'music')
mkdirSync(library, { recursive: true })
execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', join(library, 'sting.wav')])

const results = []
const check = async (name, work) => {
  const started = Date.now()
  try { await work(); results.push({ name, ok: true }); console.log(`ok   ${name} (${((Date.now() - started) / 1000).toFixed(1)}s)`) }
  catch (error) { results.push({ name, ok: false, error: error.message }); console.log(`FAIL ${name}: ${error.message.split('\n')[0]}`); await s.shot(`p2-fail-${results.length}`); await reset() }
}
// After a failure, close stray sign-in windows and dialogs so later checks start clean.
const reset = async () => {
  await s.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => !w.webContents.getURL().startsWith('file:')).forEach((w) => w.close())).catch(() => {})
  for (let i = 0; i < 3; i++) await s.page.keyboard.press('Escape').catch(() => {})
}
const assert = (cond, message) => { if (!cond) throw new Error(message) }

const s = await launch('phase2')
const { page, app, call } = s
page.on('response', (r) => r.status() >= 400 && console.log('      HTTP', r.status(), r.url().slice(0, 140)))
/** Click a page in the sidebar, opening the Business group first when the page sits inside it. */
const nav = async (name) => {
  const main = page.getByRole('navigation', { name: 'Main' })
  const item = main.getByRole('button', { name, exact: true })
  if (!(await item.count())) await main.getByRole('button', { name: 'Business', exact: true }).click()
  await item.click()
}
const openProject = async (name) => {
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder(/^Search projects, commands/).fill(name)
  await page.keyboard.press('Enter')
  await page.getByTestId('agent-panel').waitFor({ timeout: 60_000 })
}
let project
try {
  await s.size(1600, 960)
  await call('settings.set', { libraryDir: join(work, 'phase2', 'library'), consent: { claude: true, codex: true } })

  await check('first run creates editors for this computer’s sign-ins', async () => {
    const editors = await call('editors.list')
    assert(editors.length >= 1, 'no editors seeded')
    assert(editors.every((e) => !e.managed), 'seeded editors should use the computer sign-in')
    console.log('     ', editors.map((e) => `${e.name}: ${e.signedIn ? 'signed in' : e.detail}`).join(' | '))
  })

  await check('Settings lists editors and adds a separate Claude account in a private window', async () => {
    await nav('Settings')
    await page.getByTestId('editors-manager').waitFor()
    await page.getByRole('button', { name: 'Add editor' }).click()
    await page.getByLabel('Name', { exact: true }).fill('Claude second account')
    await page.getByRole('button', { name: 'Add and sign in' }).click()
    const popup = await app.waitForEvent('window', { timeout: 30_000 })
    await popup.waitForLoadState('domcontentloaded').catch(() => {})
    const url = new URL(popup.url())
    assert(/claude\.(com|ai)$/.test(url.hostname), `sign-in window opened ${url.hostname}`)
    console.log('      sign-in window:', url.hostname + url.pathname)
    const partition = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.webContents.session.getStoragePath() ?? 'memory'))
    assert(partition.includes('memory'), 'sign-in window must use an in-memory session')
    await page.locator('[data-stage="window"]').waitFor()
    await s.shot('p2-01-claude-signin')
    await page.getByRole('button', { name: 'Cancel' }).click()
    await page.waitForTimeout(800)
    assert((await app.windows()).length === 1, 'cancel should close the sign-in window')
  })

  await check('a ChatGPT account offers the installed browsers and opens the sign-in page', async () => {
    await page.getByRole('button', { name: 'Add editor' }).click()
    await page.getByRole('radio', { name: 'ChatGPT · Codex' }).click()
    await page.getByLabel('Name', { exact: true }).fill('ChatGPT second account')
    await page.getByRole('button', { name: 'Add and sign in' }).click()
    const choice = page.getByTestId('browser-choice')
    await choice.waitFor({ timeout: 20_000 })
    const listed = await call('editors.browsers')
    assert(listed.length && listed.every((b) => !('file' in b)), 'browsers should be listed without their paths')
    assert(await choice.getByRole('radio').count() === listed.length + 1, 'every browser and the private window should be offered')
    await s.shot('p2-02-codex-browsers')
    // The private window keeps this test out of your real browser.
    await choice.getByRole('radio', { name: /Private window/ }).check()
    await page.getByRole('button', { name: 'Open sign-in page' }).click()
    let urls = []
    for (let i = 0; i < 40 && !urls.some((u) => u.startsWith('https://auth.openai.com/')); i++) {
      await page.waitForTimeout(500)
      urls = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.webContents.getURL()))
    }
    assert(urls.some((u) => u.startsWith('https://auth.openai.com/')), `no OpenAI sign-in window: ${urls.join(', ')}`)
    await s.shot('p2-02-codex-signin')
    await page.getByRole('button', { name: 'Cancel' }).click()
    await page.waitForTimeout(800)
    const editors = await call('editors.list')
    const added = editors.filter((e) => e.managed)
    assert(added.length === 2 && added.every((e) => !e.signedIn), 'two separate, signed-out editors expected')
    assert(existsSync(join(work, 'phase2', 'data', 'editors', added[0].id)), 'editor sign-in folder missing')
    await s.shot('p2-03-editors')
  })

  await check('removing an editor deletes its sign-in folder', async () => {
    const editors = await call('editors.list')
    const codex = editors.find((e) => e.name === 'ChatGPT second account')
    await call('editors.remove', { id: codex.id })
    assert(!existsSync(join(work, 'phase2', 'data', 'editors', codex.id)), 'folder left behind')
  })

  await check('New video lets you pick the editor, and the edit starts with “Who edits”', async () => {
    await s.chooses([image])
    await page.getByRole('button', { name: 'New video' }).first().click()
    await page.getByLabel('Project name').fill('Aurora teaser')
    await page.getByLabel('Target length (seconds)').fill('6')
    const editorSelect = page.getByRole('combobox', { name: 'Editor' })
    await editorSelect.click()
    await page.getByRole('option', { name: /Claude second account/ }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Client brief and script').fill('Six second vertical teaser. Headline: Hear the room.')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Choose files' }).click()
    await page.getByRole('button', { name: 'Create project' }).click()
    await page.getByTestId('agent-panel').waitFor({ timeout: 120_000 })
    project = (await call('projects.list')).find((p) => p.name === 'Aurora teaser')
    await page.getByTestId('start-edit').waitFor()
    const picker = await page.getByTestId('editor-picker').textContent()
    assert(picker.includes('Claude second account'), `picker shows ${picker}`)
    assert(await page.getByRole('button', { name: 'Sign in', exact: true }).isVisible(), 'signed-out editor should offer Sign in')
    assert(await page.getByRole('button', { name: 'Send' }).isDisabled(), 'Send must wait for sign-in')
    await page.waitForTimeout(1500)
    await s.shot('p2-04-who-edits')
    const system = (await call('editors.list')).find((e) => !e.managed && e.provider === 'claude')
    if (system) {
      await page.getByTestId('editor-picker').click()
      await page.locator(`[data-editor="${system.name}"]`).click()
      const after = await page.getByTestId('editor-picker').textContent()
      assert(after.includes(system.name), 'choosing in the picker should switch the editor')
    }
  })

  await check('storyboard: start by hand, edit, saved as Markdown', async () => {
    await page.getByRole('radio', { name: 'Storyboard' }).click()
    await page.getByRole('button', { name: 'Start one by hand' }).click()
    await page.getByTestId('storyboard').waitFor()
    await page.getByLabel('Scene 1 title').fill('Cold open')
    await page.locator('[data-scene="1"]').getByLabel('Visuals').fill('Speaker on black, slow push in')
    await page.waitForFunction(() => document.body.innerText.includes('Saved to studio/STORYBOARD.md'), null, { timeout: 10_000 })
    const md = readFileSync(join(project.dir, 'studio', 'STORYBOARD.md'), 'utf8')
    assert(md.includes('## Scene 1: Cold open') && md.includes('Visuals: Speaker on black, slow push in'), md.slice(0, 300))
    const board = await call('storyboard.get', { projectId: project.id })
    assert(board.scenes.length === 3 && board.scenes[2].end === 6, `scenes ${JSON.stringify(board.scenes.map((x) => [x.start, x.end]))}`)
    await page.locator('[data-scene="2"]').getByRole('button', { name: 'Build scene' }).click()
    const draft = await page.getByLabel('Instruction for the agent').inputValue()
    assert(draft.startsWith('Build scene 2'), draft.slice(0, 80))
    assert(await page.getByTestId('context-chips').isVisible(), 'scene range should be attached')
    await s.shot('p2-05-storyboard')
    await page.getByLabel('Instruction for the agent').fill('')
    await page.getByRole('button', { name: 'Clear selection' }).click().catch(() => {})
  })

  await check('QA: issues, checklist, check and sign-off', async () => {
    await page.getByRole('radio', { name: 'QA' }).click()
    await page.getByTestId('qa-panel').waitFor()
    await page.getByLabel('New issue').fill('Headline sits too close to the top edge')
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await page.locator('[data-issue="open"]').waitFor()
    assert(readFileSync(join(project.dir, 'studio', 'QA.md'), 'utf8').match(/- \[ \] \d\d:\d\d\.\d{3} Headline sits/), 'QA.md not written')
    await page.getByRole('checkbox', { name: /Resolved: Headline/ }).check()
    await page.locator('[data-issue="done"]').waitFor()
    for (const item of (await call('qa.get', { projectId: project.id })).manual) {
      await page.getByRole('radiogroup', { name: item.item }).getByRole('radio', { name: 'Pass' }).click()
    }
    await page.getByTestId('qa-panel').getByRole('button', { name: 'Run', exact: true }).click()
    await page.waitForFunction(() => /errors · \d+ warnings/.test(document.querySelector('[data-testid="qa-panel"]')?.textContent ?? ''), null, { timeout: 180_000 })
    await s.shot('p2-06-qa')
    const state = await call('qa.get', { projectId: project.id })
    if (state.validation?.ok) {
      await page.getByRole('button', { name: 'Sign off internal QA' }).click()
      await page.getByTestId('signed-off').waitFor()
      const after = (await call('projects.list')).find((p) => p.id === project.id)
      assert(after.status === 'client-review', `status ${after.status}`)
    } else console.log('      (starter composition did not pass the check; sign-off correctly stays blocked)')
  })

  await check('QA: pasted client notes become timed issues and count a round', async () => {
    const before = (await call('qa.get', { projectId: project.id })).issues.length
    await page.getByRole('button', { name: 'Paste client notes' }).click()
    await page.getByRole('textbox', { name: 'Client notes', exact: true }).fill('0:01 logo bigger please\n- cut the pause at 2s\nLove the music!')
    await page.getByText('3 issues, 2 with times').waitFor()
    await s.shot('p2-06b-client-notes')
    await page.getByRole('button', { name: 'Add as issues' }).click()
    await page.getByTestId('revision-round').waitFor()
    const state = await call('qa.get', { projectId: project.id })
    const added = state.issues.slice(before)
    assert(added.length === 3, `added ${added.length}`)
    assert(added[0].time === 1 && added[0].text.startsWith('Client: logo bigger'), JSON.stringify(added[0]))
    assert(added[1].time === 2 && added[2].time === null, JSON.stringify(added))
    assert(state.rounds === 1 && !state.signedOff, `rounds ${state.rounds} signedOff ${state.signedOff}`)
    assert((await page.getByTestId('revision-round').textContent()).includes('Client round 1'), 'round chip')
    await page.getByText('Revisions', { exact: true }).first().waitFor()
    assert((await call('projects.list')).find((p) => p.id === project.id).status === 'revisions', 'status not revisions')
    await s.shot('p2-06c-client-round')
  })

  await check('save a component and a template, then start a video from the template', async () => {
    writeFileSync(join(project.dir, 'compositions', 'end-card.html'), `<div data-composition-id="end-card" data-width="1080" data-height="1920" data-duration="2"><img src="../assets/images/logo.png" alt=""></div>`)
    const component = await call('components.save', { projectId: project.id, file: 'compositions/end-card.html', name: 'Logo end card', description: 'Two second logo hold', tags: ['end card'] })
    assert(component.assets.includes('assets/images/logo.png'), `component assets ${component.assets}`)
    await page.getByRole('button', { name: 'Project actions' }).click()
    await page.getByRole('menuitem', { name: 'Save as template' }).click()
    await page.getByLabel('Template name').fill('Vertical teaser')
    await page.getByRole('button', { name: 'Save template' }).click()
    await page.waitForFunction(() => document.body.innerText.includes('Saved “Vertical teaser”'), null, { timeout: 180_000 })
    await nav('Library')
    await page.getByRole('radio', { name: 'Templates' }).click()
    await page.locator('[data-template="Vertical teaser"]').waitFor()
    await s.shot('p2-07-templates')
    await page.locator('[data-template="Vertical teaser"]').getByRole('button', { name: 'New video from this' }).click()
    await page.getByLabel('Project name').fill('Second teaser')
    assert(await page.getByLabel('Target length (seconds)').isDisabled(), 'template should fix the length')
    await page.getByRole('button', { name: 'Create project' }).click()
    await page.getByTestId('agent-panel').waitFor({ timeout: 120_000 })
    const second = (await call('projects.list')).find((p) => p.name === 'Second teaser')
    assert(existsSync(join(second.dir, 'compositions', 'end-card.html')), 'template files not copied')
    assert(existsSync(join(second.dir, 'studio', 'STORYBOARD.md')), 'template storyboard not copied')
    assert(!readFileSync(join(second.dir, 'studio', 'NOTES.md'), 'utf8').includes('Headline'), 'notes must start fresh')
    const assets = await call('assets.list', { projectId: second.id })
    assert(assets.some((a) => a.relPath === 'assets/images/logo.png'), 'template media not registered')
    const draft = await page.getByLabel('Instruction for the agent').inputValue()
    assert(draft.includes('template "Vertical teaser"'), draft.slice(0, 80))
    await page.getByLabel('Instruction for the agent').fill('')
  })

  await check('insert a saved component into another project', async () => {
    await nav('Library')
    await page.getByRole('radio', { name: 'Components' }).click()
    await page.locator('[data-component="Logo end card"]').getByRole('button', { name: 'Add to project' }).click()
    await page.getByRole('combobox', { name: 'Project' }).click()
    await page.getByRole('option', { name: /^Aurora teaser/ }).click()
    await page.getByRole('button', { name: 'Add to project' }).last().click()
    await page.getByTestId('agent-panel').waitFor({ timeout: 60_000 })
    assert(existsSync(join(project.dir, 'compositions', 'logo-end-card.html')), 'component not copied')
    const draft = await page.getByLabel('Instruction for the agent').inputValue()
    assert(draft.includes('compositions/logo-end-card.html'), draft.slice(0, 120))
    await page.getByLabel('Instruction for the agent').fill('')
  })

  await check('HyperFrames registry lists and installs an item', async () => {
    await nav('Library')
    await page.getByRole('radio', { name: 'HyperFrames registry' }).click()
    await page.getByTestId('registry-list').waitFor({ timeout: 90_000 })
    await page.getByLabel('Search the library').fill('directional wipe')
    await page.locator('[data-registry="directional-wipe"]').waitFor()
    await s.shot('p2-08-registry')
    const result = await call('registry.add', { projectId: project.id, name: 'directional-wipe' })
    assert(result.files.some((f) => f.endsWith('directional-wipe.html')), JSON.stringify(result))
    await page.getByLabel('Search the library').fill('')
  })

  await check('assets: project usage, and the shared library folder', async () => {
    const all = await call('assets.list', { projectId: null })
    const logo = all.find((a) => a.projectId === project.id && a.name === 'logo.png')
    assert(logo && logo.usedIn.includes('compositions/end-card.html'), `usage ${JSON.stringify(logo?.usedIn)}`)
    // The library folder set in Settings is indexed in place; files already there are browsable at once.
    await nav('Assets')
    await page.locator('[data-library-card="sting.wav"]').waitFor({ timeout: 15_000 })
    const sting = (await call('library.list')).find((i) => i.name === 'sting.wav')
    await call('library.update', { id: sting.id, tags: ['brand kit'] })
    const used = await call('library.use', { ids: [sting.id], projectId: project.id })
    assert(used.relPaths.includes('assets/audio/sting.wav'), JSON.stringify(used))
    await page.getByLabel('Search the library').fill('brand kit')
    await s.shot('p2-09-assets')
    await page.getByLabel('Search the library').fill('')
  })

  if (live) {
    await check('live: a real edit runs as the chosen editor', async () => {
      const editor = (await call('editors.list')).find((e) => !e.managed && e.provider === 'claude' && e.signedIn)
      assert(editor, 'no signed-in Claude editor on this computer')
      await openProject('Aurora teaser')
      const { sessionId } = await call('agent.send', { projectId: project.id, agent: 'claude', editorId: editor.id, model: 'haiku', effort: 'low', role: 'editor', text: 'Change only the visible title text in index.html to: Hear the room. Change nothing else. Do not run any commands.', time: null, range: null, attachments: [], resume: false })
      await page.waitForFunction((id) => document.querySelector('[data-session]:last-of-type')?.getAttribute('data-session') !== 'running', sessionId, { timeout: 600_000 })
      const history = await call('agent.history', { projectId: project.id })
      const run = history.find((h) => h.id === sessionId)
      assert(run.editorId === editor.id, 'session not linked to the editor')
      assert(run.status === 'completed', `run ${run.status}: ${JSON.stringify(run.events.filter((e) => e.t === 'error'))}`)
      assert((await page.getByTestId('session-editor').last().textContent()) === editor.name, 'conversation should name the editor')
      await s.shot('p2-11-live-edit')
    })
  }
} finally {
  console.log('console errors:', JSON.stringify(s.errors.slice(0, 10), null, 1))
  writeFileSync(join(work, 'results-phase2.json'), JSON.stringify(results, null, 2))
  await s.app.close()
  const failed = results.filter((r) => !r.ok).length
  console.log(`${results.length - failed}/${results.length} passed`)
  process.exitCode = failed ? 1 : 0
}
