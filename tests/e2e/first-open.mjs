/** The first time Made Studio opens: nothing is asked, and included animations make a first video with one press. */
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { launch, root, words, work } from './harness.mjs'
import { fill } from './scene-fixtures.js'

const media = join(work, 'media-first'), taught = join(media, 'taught'), included = join(media, 'included'), log = join(media, 'claude.jsonl')
for (const d of ['fo', 'fo-none', 'media-first/taught', 'media-first/included', 'media-first/claude.jsonl']) rmSync(join(work, d), { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
mkdirSync(media, { recursive: true })
const fail = [], assert = (ok, why) => { if (!ok) throw new Error(why) }
let s
const check = async (name, run) => { try { await run(); console.log(`ok   ${name}`) } catch (e) { fail.push(name); console.log(`FAIL ${name}: ${e.message.split('\n').slice(0, 4).join(' ')}`); await s?.shot(`first-fail-${fail.length}`) } }

// A library with three approved animations and one that is not, as it is on the computer they were taught on.
await build({ entryPoints: [join(root, 'src/shared/compose.ts')], bundle: true, format: 'esm', platform: 'node', outfile: join(media, 'compose.mjs'), logLevel: 'error' })
const { scenePage, LOOKS } = await import(pathToFileURL(join(media, 'compose.mjs')).href)
const learnt = { always: ['One thing at a time'], options: [], quality: [], ranges: [], slots: [], length: { low: 2, high: 4 }, starts: [], ends: [] }
for (const [name, kind, look, category, approved] of [['Kinetic words', 'words', 1, 'Text', true], ['Number count', 'number', 3, 'Motion graphics', true], ['Prompt box', 'prompt', 5, 'Interface', true], ['Quiet words', 'words', 4, 'Text', false]]) {
  const at = join(media, `${kind}-${look}`)
  if (!existsSync(join(at, 'sample.mp4'))) {
    mkdirSync(join(at, 'assets', 'fonts'), { recursive: true })
    const page = fill(scenePage({ width: 1920, height: 1080, fps: 30, duration: 3, look: LOOKS[look].look }), kind)
    for (const [, f] of page.matchAll(/assets\/fonts\/([\w-]+\.woff2)/g)) copyFileSync(join(root, 'resources/fonts', f), join(at, 'assets/fonts', f))
    copyFileSync(join(root, 'node_modules/gsap/dist/gsap.min.js'), join(at, 'assets/gsap.min.js'))
    writeFileSync(join(at, 'index.html'), page)
    execFileSync(process.execPath, [join(root, 'node_modules/hyperframes/dist/cli.js'), 'render', '--quality', 'draft', '--output', join(at, 'sample.mp4')], { cwd: at, stdio: 'ignore' })
  }
  const id = crypto.randomUUID(), version = crypto.randomUUID(), folder = join(taught, 'library', 'parts', 'items', id), to = join(folder, 'versions', version, 'samples', '1')
  mkdirSync(to, { recursive: true }); mkdirSync(join(folder, 'examples', 'x'), { recursive: true }); writeFileSync(join(folder, 'examples', 'x', 'clip.mp4'), 'a reference')
  for (const f of ['index.html', 'sample.mp4']) copyFileSync(join(at, f), join(to, f))
  const v = { id: version, at: '2026-12-01T00:00:00.000Z', learnt, exampleIds: [crypto.randomUUID()], samples: [{ name: 'One', idea: 'Words rise', close: null }] }
  writeFileSync(join(folder, 'part.json'), JSON.stringify({ id, name, category, createdAt: '2026-12-01T00:00:00.000Z', examples: [], notes: [{ at: '', text: 'a private note' }], approved: approved ? v : null, draft: approved ? null : v }))
}
const include = (...names) => execFileSync(process.execPath, [join(root, 'scripts/include-animations.mjs'), ...names], { env: { ...process.env, MADE_STUDIO_DATA_DIR: taught, MADE_STUDIO_ANIMATIONS: included }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })

try {
  await check('only approved animations can be included, and nothing they were learnt from goes with them', async () => {
    const listed = include()
    assert(/Kinetic words/.test(listed) && !/Quiet words/.test(listed), listed)
    include('Kinetic words', 'Number count', 'Prompt box')
    const files = readdirSync(included, { recursive: true }).map(String)
    assert(readdirSync(included).length === 3 && !files.some((f) => /clip|examples/.test(f)), files.join())
    for (const id of readdirSync(included)) assert(!/private note/.test(readFileSync(join(included, id, 'part.json'), 'utf8')), 'a note was included')
  })

  s = await launch('fo-none', { MADE_STUDIO_ANIMATIONS: join(media, 'nowhere') }, { asNew: true })
  await check('with none included, Home opens on New and asks nothing', async () => {
    await s.size(1600, 940)
    await s.page.getByRole('button', { name: 'New', exact: true }).waitFor()
    await s.page.waitForTimeout(3000)
    assert(!(await s.page.getByRole('button', { name: 'Make your first video' }).count()), 'a first video is offered with nothing to make it from')
    assert(!(await s.page.getByRole('dialog').count()), 'something is asked')
    await s.shot('first-01-none')
  })
  await s.app.close()

  // An editor that would write down being asked: it must not be.
  s = await launch('fo', { MADE_STUDIO_ANIMATIONS: included, FAKE_CLAUDE_LOG: log }, { asNew: true })
  const { page } = s
  await s.size(1600, 940)
  await s.call('settings.set', { claudePath: join(import.meta.dirname, 'claude-scenes-stand-in.js'), consent: { claude: true, codex: false } })
  const offer = page.getByRole('button', { name: 'Make your first video' })
  await check('included animations play on Home as a first video', async () => {
    await offer.waitFor()
    await page.waitForTimeout(3000)
    assert(await offer.locator('video').count() === 3, 'not every animation is in it')
    assert(await offer.locator('video').evaluateAll((all) => all.some((v) => !v.paused && v.currentTime > 0)), 'nothing plays')
    const n = (await words(page, 'body')).length
    assert(n <= 20, `${n} words on the first screen`)
    await s.shot('first-02-home')
    await s.size(1100, 700); await page.waitForTimeout(700); await s.shot('first-03-home-small'); await s.size(1600, 940)
  })
  await check('one press makes a video of them, with no AI, and opens it', async () => {
    await offer.click()
    await page.getByTestId('compose').waitFor({ timeout: 60_000 })
    await page.getByTestId('scenes').getByRole('listitem').nth(2).waitFor({ timeout: 30_000 })
    const [project] = await s.call('projects.list'), view = await s.call('compose.get', { projectId: project.id })
    assert(view.scenes.map((x) => x.name).join() === 'Number count,Kinetic words,Prompt box', view.scenes.map((x) => x.name).join())
    assert(project.width === 1920 && !view.scenes.some((x) => x.making), 'it is being made by an editor')
    await page.getByRole('button', { name: 'Play', exact: true }).and(page.locator(':not([disabled])')).waitFor({ timeout: 90_000 })
    await page.waitForTimeout(2500); await s.shot('first-04-compose')
    assert(!existsSync(log) || !readFileSync(log, 'utf8').trim(), 'an editor was asked')
  })
  await check('the offer is gone once there is a video, and a deleted animation stays deleted', async () => {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Home', exact: true }).click()
    await page.locator('[data-cover="My first video"]').waitFor()
    await page.waitForTimeout(800)
    assert(!(await offer.count()), 'still offered')
    const { parts } = await s.call('parts.list')
    await s.call('parts.remove', { id: parts.find((p) => p.name === 'Prompt box').id })
    await s.app.close()
    s = await launch('fo', { MADE_STUDIO_ANIMATIONS: included }, { asNew: true })
    const names = (await s.call('parts.list')).parts.map((p) => p.name).sort().join()
    assert(names === 'Kinetic words,Number count', names)
  })
  await check('nothing was logged as an error', async () => assert(!s.errors.length, s.errors.slice(0, 4).join(' | ')))
} finally { await s?.app.close().catch(() => {}) }
console.log(fail.length ? `${fail.length} FAILED` : 'ALL PASSED')
process.exitCode = fail.length ? 1 : 0
