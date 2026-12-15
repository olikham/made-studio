/** The editor's layout and the reference picker: choose from the library, the computer and saved styles, view full size, cancel, and remove. */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { launch, work } from './harness.mjs'

const name = 'references'
rmSync(join(work, name), { recursive: true, force: true })
const src = join(work, name, 'incoming')
mkdirSync(src, { recursive: true })
const clip = (file, source, size, seconds) => {
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', `${source}=size=${size}:rate=25`, '-f', 'lavfi', '-i', 'sine=frequency=330', '-t', String(seconds), '-pix_fmt', 'yuv420p', join(src, file)])
  return join(src, file)
}
const library = [clip('tall-hook.mp4', 'testsrc2', '540x960', 3), clip('wide-launch.mp4', 'mandelbrot', '960x540', 2), clip('square-ad.mp4', 'smptehdbars', '640x640', 2), clip('tall-podcast.mp4', 'mandelbrot', '540x960', 2), clip('wide-demo.mp4', 'testsrc2', '960x540', 2)]
const extra = clip('from-desktop.mp4', 'testsrc2', '540x960', 1)
const still = join(src, 'caption-look.png')
execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=600x900', '-frames:v', '1', still])

const s = await launch(name)
const { page, call } = s
const fail = []
const check = async (title, run) => {
  try { await run(); console.log(`ok   ${title}`) }
  catch (e) { fail.push(title); console.log(`FAIL ${title}: ${e.message.split('\n')[0]}`); await s.shot(`r-fail-${fail.length}`); for (let i = 0; i < 3; i++) await page.keyboard.press('Escape').catch(() => {}) }
}
const assert = (cond, message) => { if (!cond) throw new Error(message) }
const until = async (read, what, ms = 15_000) => {
  const end = Date.now() + ms
  for (;;) { const v = await read(); if (v) return v; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await page.waitForTimeout(150) }
}
const picker = page.getByTestId('reference-picker')
const tile = (n) => picker.locator(`[data-reference="${n}"]`).getByRole('button', { name: n, exact: true })
const closed = () => picker.waitFor({ state: 'detached' })
const base = { client: '', clientId: '', type: 'Ad', description: '', brief: 'Launch teaser', direction: '', brand: '', platform: 'tiktok', width: 1080, height: 1920, fps: 30, duration: 6, deadline: '', price: 0 }
const open = async (id) => {
  await page.evaluate((id) => localStorage.setItem('last-project', id), id)
  await page.reload()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Editor', exact: true }).click()
  await page.getByTestId('agent-panel').waitFor({ timeout: 60_000 })
}

try {
  await s.size(1600, 940)
  const project = await call('projects.create', { ...base, name: 'Reference teaser' })
  const onDisk = () => { const dir = join(project.dir, 'studio', 'references'); return existsSync(dir) ? readdirSync(dir).sort() : [] }
  await call('library.import', { paths: library, category: 'reference' })
  await until(async () => (await call('library.list')).every((i) => i.thumbUrl && i.width), 'library thumbnails', 60_000)
  const style = await call('records.save', { kind: 'styles', id: null, data: { name: 'Clean SaaS', summary: 'Soft light, word by word type, calm camera.' } })
  await call('styles.addExamples', { id: style.id, paths: [library[0], library[3], still] })
  await open(project.id)

  await check('the video has the whole right side, the conversation is in the middle, the timeline is beside the video', async () => {
    const box = async (id) => page.getByTestId(id).boundingBox()
    await page.getByTestId('timeline').waitFor({ timeout: 60_000 })
    const [stage, talk, assets, line] = [await box('stage'), await box('agent-panel'), await box('left-tabs'), await box('timeline')]
    assert(assets.x < talk.x && talk.x + talk.width <= stage.x + 2, `order ${JSON.stringify([assets, talk, stage])}`)
    assert(line.x + line.width <= stage.x + 2, 'the timeline runs under the video')
    assert(stage.height > 800, `the video is ${stage.height}px tall`)
    await page.getByText(/Show the editor the look you want/).waitFor()
    await page.waitForTimeout(1500)
    await s.shot('r-01-editor-empty')
    const list = await box('agent-panel'), add = await page.getByRole('button', { name: 'Add references' }).boundingBox(), first = await page.getByTestId('start-edit').getByRole('button', { name: 'No style' }).boundingBox()
    const prompt = await box('prompt-box')
    assert(first.y > list.y + 60 && add.y + add.height < prompt.y, `the style cards and Add references should both be in sight: ${JSON.stringify([first, add, prompt])}`)
  })

  await check('a style is chosen on the start board with one click, and cleared the same way', async () => {
    const saved = async () => (await call('projects.get', { id: project.id })).project.styleId
    const board = page.getByTestId('start-edit')
    await board.getByRole('button', { name: 'Clean SaaS style' }).click()
    await until(async () => (await saved()) === style.id, 'the style to be saved')
    await board.getByRole('button', { name: 'Clean SaaS style', pressed: true }).waitFor()
    await s.shot('r-01b-style-chosen')
    await board.getByRole('button', { name: 'No style' }).click()
    await until(async () => !(await saved()), 'the style to be cleared')
  })

  await check('the picker covers most of the screen with large tiles in their own shapes', async () => {
    await page.getByRole('button', { name: 'Add references' }).click()
    await tile('wide-demo.mp4').waitFor()
    await page.waitForTimeout(500)
    const [w, h] = await page.evaluate(() => [innerWidth, innerHeight])
    const p = await picker.boundingBox()
    assert(p.width * p.height > w * h * 0.8, `covers ${Math.round(p.width * p.height / (w * h) * 100)}%`)
    const tall = await tile('tall-hook.mp4').boundingBox(), wide = await tile('wide-demo.mp4').boundingBox()
    assert(tall.height >= 260 && wide.height >= 260, `heights ${tall.height} ${wide.height}`)
    assert(Math.abs(tall.width / tall.height - 9 / 16) < 0.02 && Math.abs(wide.width / wide.height - 16 / 9) < 0.02, 'a tile is cropped')
    await s.shot('r-02-picker')
  })

  await check('hovering plays a clip', async () => {
    await tile('tall-hook.mp4').hover()
    await page.waitForFunction(() => { const v = document.querySelector('[data-testid="reference-picker"] [data-reference="tall-hook.mp4"] video'); return v && !v.paused && v.currentTime > 0.2 }, null, { timeout: 8000 })
  })

  await check('full size view steps, chooses, and Escape goes back before it closes', async () => {
    await picker.getByRole('button', { name: 'View tall-hook.mp4 full size' }).click()
    const viewer = page.getByTestId('reference-viewer')
    await viewer.waitFor()
    await page.waitForTimeout(400)
    await s.shot('r-03-full-size')
    await viewer.getByRole('button', { name: 'Choose this' }).click()
    await viewer.getByRole('button', { name: 'Chosen' }).waitFor()
    await page.keyboard.press('Escape')
    await viewer.waitFor({ state: 'detached' })
    assert(await picker.isVisible(), 'Escape closed the whole picker')
    assert(await tile('tall-hook.mp4').getAttribute('aria-pressed') === 'true', 'not chosen')
  })

  await check('cancel changes nothing', async () => {
    await tile('wide-demo.mp4').click()
    await picker.getByRole('button', { name: 'Cancel' }).click()
    await closed()
    assert(!onDisk().length, `files ${onDisk()}`)
  })

  await check('library, computer and style are applied together', async () => {
    await page.getByRole('button', { name: 'Add references' }).click()
    await tile('tall-hook.mp4').click()
    await tile('wide-launch.mp4').click()
    await page.getByTestId('reference-files').setInputFiles([still])
    await picker.getByRole('region', { name: 'From your computer' }).waitFor()
    assert(await tile('caption-look.png').getAttribute('aria-pressed') === 'true', 'an added file should be chosen')
    // Previewed before anything is copied in, a clip as well as an image.
    await page.getByTestId('reference-files').setInputFiles([extra])
    await page.waitForFunction(() => document.querySelector('[data-reference="caption-look.png"] img')?.naturalWidth === 600 && document.querySelector('[data-reference="from-desktop.mp4"] video')?.videoWidth === 540, null, { timeout: 8000 })
    await tile('from-desktop.mp4').click()
    await picker.getByRole('radio', { name: 'Styles' }).click()
    await picker.locator('[data-style="Clean SaaS"]').click()
    await page.waitForTimeout(400)
    await s.shot('r-04-styles')
    await picker.getByRole('radio', { name: 'Everything' }).click()
    await page.waitForTimeout(400)
    await s.shot('r-05-chosen')
    await picker.getByRole('button', { name: 'Use 3 references' }).click()
    await closed()
    assert(JSON.stringify(onDisk()) === JSON.stringify(['caption-look.png', 'tall-hook.mp4', 'wide-launch.mp4']), `files ${onDisk()}`)
    assert((await call('projects.get', { id: project.id })).project.styleId === style.id, 'style not saved')
    assert((await call('library.list')).length === 5, 'a computer file went into the library')
    await page.waitForTimeout(800)
    await s.shot('r-06-board')
  })

  await check('a library file already in the video shows once; unticking removes it from the video only', async () => {
    await page.getByRole('button', { name: 'Change references', exact: true }).click()
    await tile('tall-hook.mp4').waitFor()
    await tile('tall-podcast.mp4').waitFor()
    assert(await picker.locator('[data-reference="tall-hook.mp4"]').count() === 1, 'shown twice')
    await picker.getByRole('textbox', { name: 'Search references' }).fill('podcast')
    await tile('tall-hook.mp4').waitFor({ state: 'detached' })
    await picker.getByRole('textbox', { name: 'Search references' }).fill('')
    await tile('tall-hook.mp4').click()
    await picker.getByRole('button', { name: 'Use 2 references' }).click()
    await closed()
    assert(!onDisk().includes('tall-hook.mp4'), 'still in the video')
    assert((await call('library.list')).some((i) => i.name === 'tall-hook.mp4' && !i.missing), 'gone from the library')
  })

  await check('once there is a conversation the references stay above the message box', async () => {
    const db = new DatabaseSync(join(work, name, 'data', 'made-studio.db'))
    const at = new Date().toISOString()
    db.prepare("INSERT INTO sessions(id,projectId,agent,editorId,model,effort,role,prompt,status,startedAt) VALUES('talk',?,'claude','','sonnet','medium','editor','Make the first cut','completed',?)").run(project.id, at)
    const say = (e) => db.prepare("INSERT INTO events(sessionId, data) VALUES('talk', ?)").run(JSON.stringify(e))
    say({ t: 'user', at, role: 'editor', text: 'Make the first cut. Match the references.', time: null, range: null, attachments: [] })
    say({ t: 'text', id: 'a', text: 'The first cut opens on the finished result, then cuts on the beat every second.' })
    db.close()
    await open(project.id)
    const strip = page.getByTestId('reference-strip')
    await strip.waitFor()
    const a = await strip.boundingBox(), b = await page.getByTestId('prompt-box').boundingBox()
    assert(a.y + a.height <= b.y, 'the strip is not above the message box')
    await page.waitForTimeout(2500)
    await s.shot('r-07-conversation')
    // The style can be changed there too, without opening anything else.
    const saved = async () => (await call('projects.get', { id: project.id })).project.styleId
    await strip.getByRole('button', { name: 'Style: Clean SaaS' }).click()
    await page.waitForTimeout(200)
    await s.shot('r-07b-style-menu')
    await page.getByRole('menuitem', { name: 'No style' }).click()
    await until(async () => !(await saved()), 'the style to be cleared')
    await strip.getByRole('button', { name: 'Style: none' }).click()
    await page.getByRole('menuitem', { name: 'Clean SaaS' }).click()
    await until(async () => (await saved()) === style.id, 'the style to be saved')
    await strip.getByRole('button', { name: 'References', exact: true }).click()
    await picker.waitFor()
    await page.keyboard.press('Escape')
    await closed()
  })

  await check('it opens from the command menu on another page', async () => {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Projects', exact: true }).click()
    await page.keyboard.press('Control+k')
    await page.getByRole('option', { name: /References and style/ }).click()
    await picker.waitFor()
    await page.keyboard.press('Escape')
    await closed()
  })

  await check('a landscape video gets a wider side, and a small window still fits', async () => {
    const wide = await call('projects.create', { ...base, name: 'Wide teaser', platform: 'youtube', width: 1920, height: 1080 })
    await open(wide.id)
    await page.waitForTimeout(3000)
    await s.shot('r-08-landscape')
    const stage = await page.getByTestId('stage').boundingBox()
    assert(stage.width > 580, `video side ${stage.width}px`)
    await s.size(1100, 700)
    await page.getByRole('button', { name: 'Add references' }).click()
    await tile('wide-demo.mp4').waitFor()
    await page.waitForTimeout(500)
    const spill = await picker.evaluate((el) => [...el.querySelectorAll('header button, header input:not([hidden]), footer button')].filter((b) => b.getBoundingClientRect().right > el.getBoundingClientRect().right).length)
    assert(!spill, `${spill} controls spill out`)
    await s.shot('r-09-small-picker')
    await page.keyboard.press('Escape')
    await closed()
    await s.shot('r-10-small-editor')
  })

  const bad = s.errors.filter((e) => !/favicon|ResizeObserver/.test(e))
  await check('no console errors', async () => assert(!bad.length, bad.slice(0, 3).join(' | ')))
} finally {
  console.log(fail.length ? `${fail.length} failed` : 'all passed')
  await s.app.close()
}
process.exit(fail.length ? 1 : 0)
