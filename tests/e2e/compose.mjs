/** Compose: a video made from animations, with a stand-in Claude. Mounting, checking, rendering and stills are real. */
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { launch, newVideo, root, words, work } from './harness.mjs'
import { fill } from './scene-fixtures.js'

rmSync(join(work, 'c'), { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
const media = join(work, 'media-compose'), log = join(work, 'claude-scenes.jsonl'), spent = join(work, 'claude-scenes-spent'), logo = join(media, 'mark.svg')
mkdirSync(media, { recursive: true })
for (const f of [log, spent]) rmSync(f, { force: true })
writeFileSync(logo, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M5 1 9 9 5 7 1 9Z" fill="#e2543a"/></svg>')

// The library: three animations that are taught and approved, one waiting for approval and one untaught.
await build({ entryPoints: [join(root, 'src/shared/compose.ts')], bundle: true, format: 'esm', platform: 'node', outfile: join(media, 'compose.mjs'), logLevel: 'error' })
const { scenePage, LOOKS } = await import(pathToFileURL(join(media, 'compose.mjs')).href)
const learnt = { always: ['One thing at a time'], options: [], quality: ['Motion blur'], ranges: [], slots: [{ name: 'Headline', kind: 'text', min: 1, max: 24 }], length: { low: 2, high: 4 }, starts: [], ends: [] }
const parts = [['Kinetic words', 'words', 1, true], ['Number count', 'number', 3, true], ['Prompt box', 'prompt', 5, true], ['Quiet words', 'words', 4, false]].map(([name, kind, look, approved], i) => {
  const at = join(media, `${kind}-${look}`)
  if (!existsSync(join(at, 'sample.mp4'))) {
    mkdirSync(join(at, 'assets', 'fonts'), { recursive: true })
    const page = fill(scenePage({ width: 1920, height: 1080, fps: 30, duration: 3, look: LOOKS[look].look }), kind)
    for (const [, f] of page.matchAll(/assets\/fonts\/([\w-]+\.woff2)/g)) copyFileSync(join(root, 'resources/fonts', f), join(at, 'assets/fonts', f))
    copyFileSync(join(root, 'node_modules/gsap/dist/gsap.min.js'), join(at, 'assets/gsap.min.js'))
    writeFileSync(join(at, 'index.html'), page)
    execFileSync(process.execPath, [join(root, 'node_modules/hyperframes/dist/cli.js'), 'render', '--quality', 'draft', '--output', join(at, 'sample.mp4')], { cwd: at, stdio: 'ignore' })
  }
  const id = crypto.randomUUID(), version = crypto.randomUUID(), folder = join(work, 'c', 'data', 'library', 'parts', 'items', id)
  const to = join(folder, 'versions', version, 'samples', '1')
  mkdirSync(to, { recursive: true })
  for (const f of ['index.html', 'sample.mp4']) copyFileSync(join(at, f), join(to, f))
  const v = { id: version, at: '2026-12-01T00:00:00.000Z', learnt, exampleIds: [], samples: [{ name: 'One', idea: 'Words rise', close: null }] }
  writeFileSync(join(folder, 'part.json'), JSON.stringify({ id, name, category: 'Uncategorised', createdAt: `2026-12-0${9 - i}T00:00:00.000Z`, examples: [], notes: [], approved: approved ? v : null, draft: approved ? null : v }))
  return { id, name }
})

const s = await launch('c', { FAKE_CLAUDE_LOG: log, FAKE_CLAUDE_SPENT: spent }, { asNew: true }), { page } = s, fail = []
const assert = (ok, why) => { if (!ok) throw new Error(why) }
const check = async (name, run) => { try { await run(); console.log(`ok   ${name}`) } catch (e) { fail.push(name); console.log(`FAIL ${name}: ${e.message.split('\n').slice(0, 4).join(' ')}`); await s.shot(`compose-fail-${fail.length}`) } }
const asked = () => existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []
let project
const get = () => s.call('compose.get', { projectId: project.id })
const until = async (what, test, ms = 420_000) => { const end = Date.now() + ms; for (;;) { const v = await get(); if (test(v)) return v; if (Date.now() > end) throw new Error(`${what} never happened: ${JSON.stringify(v).slice(0, 600)}`); await page.waitForTimeout(400) } }
const scenes = page.getByTestId('scenes').getByRole('listitem'), tray = page.getByTestId('tray'), bar = page.getByTestId('scene-bar')
const settled = () => until('every still', (v) => v.scenes.every((x) => x.still && !x.making))

try {
  await s.size(1600, 940)
  await s.call('settings.set', { nameAsked: true, claudePath: join(import.meta.dirname, 'claude-scenes-stand-in.js'), consent: { claude: true, codex: false } })
  for (let i = 0; i < 30 && !(await s.call('editors.list')).some((e) => e.provider === 'claude' && e.signedIn); i++) await page.waitForTimeout(500)
  await page.reload(); await page.locator('nav[aria-label="Main"]').waitFor()

  await check('a shape opens straight into Compose, on the sky, with the animations ready', async () => {
    project = await newVideo(page, { name: 'Harbour', shape: 'Wide', compose: true })
    await tray.getByRole('button', { name: 'Add Kinetic words' }).waitFor()
    assert(await page.getByTestId('backdrop').getAttribute('data-flat') === 'false', 'the background is off')
    await page.waitForTimeout(3500); await s.shot('compose-01-empty')
  })
  await check('clicking an animation shows it at once, then this video’s own version replaces it', async () => {
    await page.getByLabel('What’s it about?').fill('A calendar that plans itself'); await page.keyboard.press('Enter')
    await tray.getByRole('button', { name: 'Add Kinetic words' }).click()
    await scenes.first().waitFor({ timeout: 5000 })
    assert((await get()).scenes[0].takes[0].standIn, 'no stand-in')
    await page.waitForTimeout(1200); await s.shot('compose-02-making')
    const v = await until('the scene', (x) => x.scenes[0].takes.length === 2 && !x.scenes[0].making)
    assert(v.scenes[0].takes[1].words.map((w) => w.value).join('|') === 'Your day,|sorted', JSON.stringify(v.scenes[0].takes[1].words))
    assert(asked()[0].prompt.includes('A calendar that plans itself'), 'the brief was not sent')
  })
  await check('more scenes follow, one is described, and each has a still and no fault', async () => {
    await tray.getByRole('button', { name: 'Add Number count' }).click(); await scenes.nth(1).waitFor()
    await tray.getByRole('button', { name: 'Add Prompt box' }).click(); await scenes.nth(2).waitFor()
    await page.getByRole('button', { name: 'New scene' }).click()
    await page.getByRole('textbox', { name: 'What happens?' }).fill('Our name lands softly'); await page.getByRole('button', { name: 'Add', exact: true }).click()
    await scenes.nth(3).waitFor(); await page.waitForTimeout(900); await s.shot('compose-03-four')
    const v = await settled()
    await page.waitForTimeout(12_000)
    const after = await get()
    assert(after.scenes.map((x) => x.name).join('|') === 'Kinetic words|Number count|Prompt box|Our name lands softly', after.scenes.map((x) => x.name).join('|'))
    assert(!after.scenes.some((x) => x.problem), `faults: ${after.scenes.map((x) => x.problem).filter(Boolean).join(' | ')}`)
    assert(v.duration === 12, `lasts ${v.duration}`)
  })
  await check('scenes clicked quickly one after another keep the order they were clicked in', async () => {
    const names = ['Kinetic words', 'Number count', 'Prompt box'], had = (await get()).scenes
    await page.evaluate((names) => { for (const n of names) document.querySelector(`[aria-label="Add ${n}"]`).click() }, names)
    const v = await until('the three scenes', (x) => x.scenes.length === had.length + 3)
    const on = had.findIndex((x) => x.name === 'Our name lands softly')
    assert(v.scenes.slice(on + 1, on + 4).map((x) => x.name).join('|') === names.join('|'), v.scenes.map((x) => x.name).join('|'))
    await page.waitForFunction(() => document.querySelector('[data-testid=scenes] [aria-pressed=true]')?.getAttribute('aria-label')?.includes('Prompt box'))
    for (const x of v.scenes.filter((x) => !had.some((h) => h.id === x.id))) await s.call('compose.do', { projectId: project.id, op: { do: 'remove', sceneId: x.id } })
    await until('them gone', (x) => x.scenes.length === had.length); await settled()
  })
  await check('words are changed on the picture itself, without asking the editor', async () => {
    const before = asked().length
    await scenes.nth(0).getByRole('button').click()
    const spot = page.getByTestId('spots').getByRole('button', { name: 'Change “sorted”' })
    await spot.waitFor({ timeout: 20_000 }); await page.waitForTimeout(400); await s.shot('compose-04-selected')
    await spot.click(); await page.getByTestId('spots').getByRole('textbox').fill('done'); await s.shot('compose-05-typing'); await page.keyboard.press('Enter')
    await until('the word', (x) => x.scenes[0].words.ending === 'done')
    await page.getByTestId('spots').getByRole('button', { name: 'Change “done”' }).waitFor({ timeout: 20_000 })
    await bar.getByRole('textbox', { name: 'Headline' }).fill('All of it,'); await page.keyboard.press('Enter')
    await until('the other word', (x) => x.scenes[0].words.headline === 'All of it,')
    assert(asked().length === before, 'the editor was asked')
  })
  await check('a look changes every scene at once', async () => {
    await page.getByTestId('look').getByRole('button', { name: 'Looks' }).click(); await page.waitForTimeout(500); await s.shot('compose-06-looks')
    await page.getByRole('button', { name: 'Forest' }).click(); await page.keyboard.press('Escape')
    const v = await until('the look', (x) => x.look.background === '#0c2b22'); assert(v.scenes.length === 4, 'scenes lost')
    await settled(); await page.waitForTimeout(1200); await s.shot('compose-07-forest')
    await page.getByTestId('look').getByRole('button', { name: 'Fonts' }).click(); await page.waitForTimeout(700); await s.shot('compose-08-fonts')
    await page.getByRole('radiogroup', { name: 'Heading font' }).getByRole('radio', { name: 'Playfair Display' }).click(); await page.keyboard.press('Escape')
    await until('the font', (x) => x.look.heading === 'Playfair Display')
    await s.chooses([logo]); await page.getByRole('button', { name: 'Add a logo' }).click()
    const l = await until('the logo', (x) => x.logo); assert(existsSync(join(project.dir, l.look.logo)), 'no logo file')
  })
  await check('dragging moves a scene, and dragging its edge changes its length', async () => {
    const box = async (i) => scenes.nth(i).boundingBox(), a = await box(0), b = await box(1)
    await page.mouse.move(a.x + 40, a.y + 50); await page.mouse.down(); await page.mouse.move(a.x + 120, a.y + 50, { steps: 5 }); await page.mouse.move(b.x + b.width, b.y + 50, { steps: 8 }); await page.waitForTimeout(300); await s.shot('compose-09-drag'); await page.mouse.up()
    await until('the move', (x) => x.scenes[1].name === 'Kinetic words')
    await page.waitForTimeout(600)
    const e = await page.getByTestId('scene-edge').nth(0).boundingBox(), first = (await get()).scenes[0]
    await page.mouse.move(e.x + 8, e.y + 48); await page.mouse.down(); await page.mouse.move(e.x - 40, e.y + 48, { steps: 6 }); await page.mouse.up()
    const v = await until('the length', (x) => x.scenes[0].length !== null); assert(v.scenes[0].id === first.id && v.scenes[0].length < 3, `${v.scenes[0].length}`)
  })
  await check('another version is kept beside the first, and a change starts from the one in use', async () => {
    await scenes.nth(1).getByRole('button').click()
    await bar.getByRole('button', { name: 'Another version' }).click()
    await until('the version', (x) => x.scenes[1].takes.length === 3 && !x.scenes[1].making)
    await bar.getByRole('radio', { name: 'Version 1' }).waitFor(); await page.waitForTimeout(400); await s.shot('compose-10-versions'); await bar.getByRole('radio', { name: 'Version 1' }).click()
    await until('the first version', (x) => x.scenes[1].take === x.scenes[1].takes[1].id)
    await bar.getByRole('button', { name: 'Change it' }).click(); await page.getByRole('textbox', { name: 'Change it' }).fill('Slower'); await page.waitForTimeout(250); await s.shot('compose-11-change'); await page.keyboard.press('Enter')
    const v = await until('the change', (x) => x.scenes[1].takes.length === 4 && !x.scenes[1].making)
    assert(readFileSync(join(project.dir, 'compositions', `${v.scenes[1].id}.html`), 'utf8').includes('/* changed */'), 'not changed')
  })
  await check('removing a scene can be undone, from the message and with Ctrl+Z', async () => {
    await scenes.nth(3).getByRole('button').click(); await bar.getByRole('button', { name: 'Remove' }).click()
    await until('the removal', (x) => x.scenes.length === 3)
    await page.getByRole('button', { name: 'Undo' }).click(); await until('the return', (x) => x.scenes.length === 4)
    await scenes.nth(3).getByRole('button').focus(); await page.keyboard.press('Delete'); await until('the second removal', (x) => x.scenes.length === 3)
    await page.waitForTimeout(800); await page.locator('body').click({ position: { x: 700, y: 12 } }).catch(() => {}); await page.keyboard.press('Control+z'); await until('the undo', (x) => x.scenes.length === 4)
  })
  await check('samples waiting are approved without leaving the video', async () => {
    await tray.getByRole('button', { name: 'Approve Quiet words' }).click(); await page.waitForTimeout(1200); await s.shot('compose-12-approve')
    await page.getByRole('button', { name: 'Approve', exact: true }).click(); await tray.getByRole('button', { name: 'Add Quiet words' }).waitFor()
  })
  await check('a spent limit is one short line, and the scene waits with its stand-in', async () => {
    writeFileSync(spent, '')
    await tray.getByRole('button', { name: 'Add Quiet words' }).click()
    await page.getByTestId('compose-stuck').waitFor({ timeout: 60_000 }); await page.waitForTimeout(500); await s.shot('compose-13-limit')
    rmSync(spent); await page.getByRole('button', { name: 'Carry on' }).click()
    await until('carrying on', (x) => !x.stuck && x.scenes.every((y) => !y.making))
  })
  await check('Fine-tune opens the full editor and Compose comes back', async () => {
    await page.getByRole('button', { name: 'Fine-tune' }).click(); await page.getByTestId('agent-panel').waitFor(); await page.waitForTimeout(2500); await s.shot('compose-14-fine-tune')
    await page.getByRole('button', { name: 'Compose', exact: true }).click(); await page.getByTestId('compose').waitFor()
  })
  await check('each scene joins the next, and how is picked from pictures', async () => {
    const badges = page.getByTestId('join'), n = (await get()).scenes.length, before = asked().length
    assert(await badges.count() === n - 1, `${await badges.count()} joins for ${n} scenes`)
    const length = (await get()).duration
    await badges.nth(0).click(); const panel = page.getByTestId('joins'); await panel.waitFor(); await page.waitForTimeout(700); await s.shot('compose-15-joins')
    assert(await panel.getByRole('radio').count() === 6, 'not six ways')
    assert(await panel.getByRole('radio', { name: 'Slide' }).getAttribute('aria-checked') === 'true', 'a new scene does not slide')
    for (const [i, name] of ['Zoom', 'Sweep', 'Circle'].entries()) {
      if (i) { await page.keyboard.press('Escape'); await panel.waitFor({ state: 'detached' }); await badges.nth(i).click(); await panel.waitFor() }
      await panel.getByRole('radio', { name }).click(); await until(name, (x) => x.scenes[i + 1].join === name.toLowerCase())
    }
    // The moment just chosen plays by itself, then stops.
    const v = await get(), at = v.scenes.slice(0, 3).reduce((t, x) => t + (x.length ?? x.takes.find((k) => k.id === x.take).duration), 0)
    await page.waitForFunction((at) => { const p = document.querySelector('hyperframes-player'); return p && p.paused && p.currentTime > at + 0.5 }, at, { timeout: 30_000 })
    assert(v.duration === length, `the video went from ${length}s to ${v.duration}s`); assert(asked().length === before, 'the editor was asked')
    await page.keyboard.press('Escape')
    await until('every still', (x) => x.scenes.every((y) => y.still))
    for (const [i, name] of [[0, 'zoom'], [1, 'sweep'], [2, 'circle']]) {
      const start = v.scenes.slice(0, i + 1).reduce((t, x) => t + (x.length ?? x.takes.find((k) => k.id === x.take).duration), 0)
      await page.evaluate((t) => document.querySelector('hyperframes-player').seek(t), start + 0.2); await page.waitForTimeout(500); await s.shot(`compose-16-${name}`)
    }
    const file = JSON.parse(execFileSync(process.execPath, [join(root, 'node_modules/hyperframes/dist/cli.js'), 'check', '--json'], { cwd: project.dir, maxBuffer: 1 << 28 }).toString().replace(/^[^{]*/, ''))
    writeFileSync(join(work, 'compose-check.json'), JSON.stringify(file))
    assert((await get()).scenes.every((x) => !x.problem), (await get()).scenes.map((x) => x.problem).filter(Boolean).join(' | '))
  })
  const screen = page.getByTestId('export'), tile = (key) => screen.locator(`[data-shape="${key}"]`), shapes = () => s.call('compose.shapes', { projectId: project.id })
  await check('Export shows the video in every shape, and one can be arranged for it', async () => {
    const index = readFileSync(join(project.dir, 'index.html'), 'utf8')
    await page.getByRole('button', { name: 'Export', exact: true }).click(); await tile('own').waitFor(); await page.waitForTimeout(900); await s.shot('compose-17-export')
    assert(await screen.getByTestId('shape').count() === 3, 'not three shapes')
    assert(await screen.getByRole('checkbox', { name: 'Wide' }).getAttribute('aria-checked') === 'true', 'its own shape is not ticked')
    assert(await screen.getByRole('checkbox', { name: 'Tall' }).getAttribute('aria-checked') === 'false', 'another shape is ticked')
    const found = await words(page, '[data-testid="export"]'); assert(found.length <= 15, `${found.length} words: ${found.join(' ')}`)
    await screen.getByRole('checkbox', { name: 'Tall' }).click(); await screen.getByRole('checkbox', { name: 'Square' }).click()
    await tile('9:16').getByRole('button', { name: /^Arrange/ }).click()
    await tile('9:16').getByRole('button', { name: 'Stop arranging Tall' }).waitFor(); await page.waitForTimeout(600); await s.shot('compose-18-arranging')
    assert(await screen.getByRole('button', { name: 'Export', exact: true }).isDisabled(), 'can export half arranged')
    for (const end = Date.now() + 420_000; ;) {
      const v = (await shapes()).shapes.find((x) => x.shape === '9:16'); assert(!v.failed, v.failed)
      if (!v.making && !v.todo && v.scenes.every((x) => x.made && x.still)) break
      if (Date.now() > end) throw new Error(`never arranged: ${JSON.stringify(v).slice(0, 500)}`)
      await page.waitForTimeout(500)
    }
    await page.waitForTimeout(900); await s.shot('compose-19-arranged')
    assert(readFileSync(join(project.dir, 'index.html'), 'utf8') === index, 'the video itself was changed')
  })
  await check('one button exports every ticked shape, each the right size and length', async () => {
    const v = await get(), had = new Set((await s.call('render.list')).map((r) => r.id))
    await screen.getByRole('button', { name: 'Options' }).click(); await page.getByRole('combobox', { name: 'Quality' }).click(); await page.getByRole('option', { name: 'Quick draft' }).click(); await page.waitForTimeout(300); await s.shot('compose-20-options'); await page.keyboard.press('Escape')
    await screen.getByRole('button', { name: 'Export', exact: true }).click()
    await screen.getByRole('progressbar').first().waitFor(); await page.waitForTimeout(2500); await s.shot('compose-21-exporting')
    let jobs; for (let i = 0; i < 900; i++) { jobs = (await s.call('render.list')).filter((r) => !had.has(r.id)); if (jobs.length === 3 && jobs.every((r) => !['queued', 'rendering'].includes(r.status))) break; await page.waitForTimeout(500) }
    for (const job of jobs) {
      assert(job.status === 'completed', JSON.stringify(job).slice(0, 500)); assert(!job.qa.some((q) => q.status === 'fail'), JSON.stringify(job.qa))
      const [w, h, seconds] = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width,height:format=duration', '-of', 'csv=p=0', job.output]).toString().trim().split(/[,\s]+/).map(Number)
      const key = job.settings.shape ?? 'own', want = { own: [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080] }[key]
      assert(w === want[0] && h === want[1], `${key} is ${w}×${h}`); assert(Math.abs(seconds - v.duration) < 0.15, `${key}: ${seconds}s, not ${v.duration}s`)
      execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', job.output, '-vf', `fps=2,scale=-1:200,tile=8x4`, '-frames:v', '1', join(work, 'shots', `compose-22-${key.replace(':', 'x')}.png`)])
    }
    await screen.getByRole('button', { name: 'Show files' }).waitFor(); await page.waitForTimeout(1500); await s.shot('compose-23-exported')
    await page.keyboard.press('Escape'); await screen.waitFor({ state: 'detached' })
  })
  await s.size(1100, 680); await page.waitForTimeout(1500); await s.shot('compose-24-small'); await page.getByRole('button', { name: 'Export', exact: true }).click(); await page.waitForTimeout(1500); await s.shot('compose-25-small-export'); await page.keyboard.press('Escape')
  await s.call('settings.set', { theme: 'light' }); await page.reload(); await page.locator('nav[aria-label="Main"]').waitFor(); await s.size(1600, 940); await page.keyboard.press('Control+3'); await page.waitForTimeout(6000); await s.shot('compose-26-light'); await page.getByRole('button', { name: 'Export', exact: true }).click(); await page.waitForTimeout(1500); await s.shot('compose-27-light-export'); await page.keyboard.press('Escape'); await page.waitForTimeout(400); await page.getByTestId('join').first().click(); await page.waitForTimeout(700); await s.shot('compose-28-light-joins'); await page.keyboard.press('Escape')
  await check('nothing went wrong in the window', async () => assert(!s.errors.length, s.errors.slice(0, 4).join(' | ')))
} catch (e) { fail.push('run'); console.log('FAIL', e.message); await s.shot('compose-fail') } finally { await s.app.close() }
console.log(fail.length ? `${fail.length} failed` : 'all passed')
process.exitCode = fail.length ? 1 : 0
