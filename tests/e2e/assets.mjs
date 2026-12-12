/** The app-wide asset library end to end: add files, browse them visually, recategorise, tag, use them in a project and move old project assets in. */
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { launch, root, work } from './harness.mjs'

const name = 'assets'
rmSync(join(work, name), { recursive: true, force: true })
const src = join(work, name, 'incoming')
mkdirSync(src, { recursive: true })
const ff = (args) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args], { stdio: 'ignore' })
ff(['-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25', '-t', '3', '-pix_fmt', 'yuv420p', join(src, 'apple-ad-ref.mp4')])
ff(['-f', 'lavfi', '-i', 'sine=frequency=880:duration=0.8', join(src, 'whoosh.wav')])
ff(['-f', 'lavfi', '-i', 'sine=frequency=220:duration=20', join(src, 'A1.mp3')])
ff(['-f', 'lavfi', '-i', 'testsrc=size=256x256', '-frames:v', '1', join(src, 'logo.png')])
copyFileSync(join(root, 'node_modules', '@fontsource-variable', 'inter', 'files', 'inter-latin-wght-normal.woff2'), join(src, 'Inter Variable.woff2'))
const files = ['apple-ad-ref.mp4', 'whoosh.wav', 'A1.mp3', 'logo.png', 'Inter Variable.woff2'].map((f) => join(src, f))
const libraryDir = join(work, name, 'Made Studio Library')

let s = await launch(name)
let { page, call, app } = s
const fail = []
const check = async (title, run) => {
  try { await run(); console.log(`ok   ${title}`) }
  catch (e) { fail.push(title); console.log(`FAIL ${title}: ${e.message.split('\n')[0]}`); await s.shot(`a-fail-${fail.length}`); for (let i = 0; i < 3; i++) await page.keyboard.press('Escape').catch(() => {}) }
}
const assert = (cond, message) => { if (!cond) throw new Error(message) }
const until = async (read, what, ms = 10_000) => {
  const end = Date.now() + ms
  for (;;) { const v = await read(); if (v) return v; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await page.waitForTimeout(200) }
}
const items = () => call('library.list')
const main = () => page.getByRole('navigation', { name: 'Main' })
const card = (n) => page.locator(`[data-library-card="${n}"]`)
const base = { client: '', clientId: '', type: 'Ad', description: '', brief: 'Launch teaser', direction: '', brand: '', platform: 'tiktok', width: 1080, height: 1920, fps: 30, duration: 6, deadline: '', price: 0 }
page.on('dialog', (d) => d.accept())

try {
  await s.size(1600, 960)
  await app.evaluate(({ shell, BrowserWindow }) => {
    globalThis.__revealed = []; globalThis.__dragged = []
    shell.showItemInFolder = (p) => globalThis.__revealed.push(p)
    shell.openPath = async (p) => { globalThis.__revealed.push(p); return '' }
    BrowserWindow.getAllWindows()[0].webContents.startDrag = (item) => globalThis.__dragged.push(item.file)
  })
  const project = await call('projects.create', { ...base, name: 'Library teaser' })
  await main().getByRole('button', { name: 'Assets', exact: true }).click()
  await page.getByRole('heading', { name: 'Assets', level: 1 }).waitFor()

  await check('an empty library explains itself and makes the category folders', async () => {
    await page.getByText('Your asset library').waitFor()
    await until(() => existsSync(join(libraryDir, 'Sound effects')) && existsSync(join(libraryDir, 'Fonts')), 'category folders')
    await s.shot('a-01-empty')
  })

  await check('the empty library opens its folder', async () => {
    await page.getByRole('button', { name: 'Open the library folder' }).click()
    await until(async () => (await app.evaluate(() => globalThis.__revealed)).includes(libraryDir), 'the folder to open')
  })

  await check('adding files files them by category', async () => {
    await s.chooses(files)
    await page.getByRole('button', { name: 'Add files' }).first().click()
    await card('whoosh.wav').waitFor()
    const list = await until(async () => { const l = await items(); return l.length === 5 && l.every((i) => i.kind !== 'audio' || i.duration) && l })
    const by = Object.fromEntries(list.map((i) => [i.name, i]))
    assert(by['whoosh.wav'].category === 'sfx' && by['A1.mp3'].category === 'music', 'audio categories')
    assert(by['apple-ad-ref.mp4'].category === 'reference' && by['logo.png'].category === 'image' && by['Inter-Variable.woff2'].category === 'font', JSON.stringify(list.map((i) => [i.name, i.category])))
    assert(existsSync(join(libraryDir, 'Sound effects', 'whoosh.wav')) && existsSync(join(libraryDir, 'Fonts', 'Inter-Variable.woff2')), 'files on disk')
  })

  await check('cards show thumbnails, waveforms and the font itself', async () => {
    await until(async () => (await card('apple-ad-ref.mp4').locator('img').count()) > 0, 'video thumbnail', 20_000)
    await card('logo.png').locator('img').waitFor()
    await until(async () => (await card('A1.mp3').locator('[aria-hidden] > span.rounded-full').count()) > 10, 'waveform', 20_000)
    const font = card('Inter-Variable.woff2')
    await font.getByText('Make it move').waitFor()
    const family = await font.getByText('Make it move').evaluate((el) => getComputedStyle(el).fontFamily)
    assert(family.includes('lib-'), `sample not in the font: ${family}`)
    await page.getByLabel('Font sample text').fill('Northwind 2027')
    await font.getByText('Northwind 2027').waitFor()
    await s.shot('a-02-grid')
  })

  await check('hovering a video scrubs through it', async () => {
    const thumb = card('apple-ad-ref.mp4').locator('.bg-stage').first()
    const box = await thumb.boundingBox()
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2)
    const video = card('apple-ad-ref.mp4').locator('video')
    await video.waitFor()
    await until(() => video.evaluate((v) => v.readyState >= 1), 'video metadata')
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2)
    const at = await until(() => video.evaluate((v) => v.currentTime > 1.5 && v.currentTime), 'scrub')
    assert(at < 3, `scrubbed to ${at}`)
    await s.shot('a-03-scrub')
    await page.mouse.move(5, 5)
  })

  await check('sounds play from the card', async () => {
    await card('whoosh.wav').getByRole('button', { name: 'Play whoosh.wav' }).click()
    await card('whoosh.wav').getByRole('button', { name: 'Stop whoosh.wav' }).waitFor()
    await card('whoosh.wav').getByRole('button', { name: 'Play whoosh.wav' }).waitFor({ timeout: 5000 })
  })

  await check('categories, search and list view narrow the library', async () => {
    const rail = page.getByRole('navigation', { name: 'Library sections' })
    await rail.getByRole('button', { name: /Sound effects/ }).click()
    assert((await page.locator('[data-library-card]').count()) === 1, 'sound effects')
    await rail.getByRole('button', { name: /Everything/ }).click()
    await page.getByLabel('Search the library').fill('logo')
    await until(async () => (await page.locator('[data-library-card]').count()) === 1, 'search')
    await page.getByLabel('Search the library').fill('')
    await page.getByRole('radio', { name: 'List' }).click()
    await until(async () => (await page.locator('[data-library-row]').count()) === 5, 'list rows')
    await s.shot('a-04-list')
    await page.getByRole('radio', { name: 'Grid' }).click()
  })

  await check('details change the category (moving the file) and add tags', async () => {
    await card('apple-ad-ref.mp4').getByRole('button', { name: /apple-ad-ref\.mp4/ }).click()
    const detail = page.getByTestId('library-detail')
    await detail.waitFor()
    await detail.getByRole('combobox', { name: 'Category' }).click()
    await page.getByRole('option', { name: 'Footage' }).click()
    await until(async () => (await items()).find((i) => i.name === 'apple-ad-ref.mp4')?.relPath === 'Footage/apple-ad-ref.mp4', 'moved to Footage')
    assert(existsSync(join(libraryDir, 'Footage', 'apple-ad-ref.mp4')), 'file not moved on disk')
    await detail.getByLabel('Tags').fill('kinetic, apple')
    await detail.getByLabel('Licence and source').click()
    await page.getByRole('navigation', { name: 'Library sections' }).getByRole('button', { name: /kinetic/ }).waitFor()
    await detail.getByRole('button', { name: 'Reveal in File Explorer' }).click()
    const revealed = await until(() => app.evaluate(() => globalThis.__revealed.at(-1)), 'reveal')
    assert(revealed.endsWith('apple-ad-ref.mp4'), revealed)
    await s.shot('a-05-detail')
  })

  await check('use in project copies the file into the project', async () => {
    const detail = page.getByTestId('library-detail')
    await detail.getByRole('button', { name: 'Use', exact: true }).click()
    const assets = await until(async () => { const a = await call('assets.list', { projectId: project.id }); return a.length && a })
    assert(assets[0].relPath === 'assets/video/apple-ad-ref.mp4', assets[0].relPath)
    assert(existsSync(join(project.dir, 'assets', 'video', 'apple-ad-ref.mp4')), 'not copied')
    await detail.getByRole('button', { name: 'Close details' }).click()
  })

  await check('dragging a card hands the real file to Windows', async () => {
    await card('logo.png').dragTo(page.getByRole('heading', { name: 'Assets', level: 1 }))
    const dragged = await until(() => app.evaluate(() => globalThis.__dragged.at(-1)), 'native drag')
    assert(dragged.endsWith(join('Images', 'logo.png')), dragged)
  })

  await check('files put in the folder by hand appear on their own', async () => {
    mkdirSync(join(libraryDir, 'Client kits'), { recursive: true })
    copyFileSync(join(src, 'logo.png'), join(libraryDir, 'Client kits', 'northwind-logo.png'))
    writeFileSync(join(libraryDir, 'Client kits', 'notes.txt'), 'brand notes')
    await card('northwind-logo.png').waitFor({ timeout: 15_000 })
    await page.getByRole('navigation', { name: 'Library sections' }).getByRole('button', { name: /Client kits/ }).click()
    assert((await page.locator('[data-library-card]').count()) === 2, 'folder filter')
    await page.getByRole('navigation', { name: 'Library sections' }).getByRole('button', { name: /Client kits/ }).click()
  })

  await check('the editor has the library beside the project', async () => {
    await main().getByRole('button', { name: 'Projects', exact: true }).click()
    await page.getByText('Library teaser').first().click()
    await page.getByRole('radio', { name: 'Library' }).click()
    const panel = page.getByTestId('library-compact')
    await panel.locator('[data-library-row="whoosh.wav"]').waitFor()
    await panel.locator('[data-library-row="whoosh.wav"]').hover()
    await panel.getByRole('button', { name: 'Add whoosh.wav to this project' }).click()
    await until(async () => (await call('assets.list', { projectId: project.id })).some((a) => a.name === 'whoosh.wav'), 'added from the editor')
    await page.getByTestId('context-chips').getByText('whoosh.wav').waitFor()
    await s.shot('a-06-editor')
  })

  await check('no errors in the console', async () => { assert(!s.errors.length, s.errors.join('\n')) })

  // Assets that used to live only in a project move into the library the first time the new version starts.
  await check('old per-project assets come into the library once', async () => {
    const extra = join(src, 'old-theme.mp3')
    ff(['-f', 'lavfi', '-i', 'sine=frequency=330:duration=30', extra])
    await call('assets.import', { projectId: project.id, paths: [extra] })
    const asset = (await call('assets.list', { projectId: project.id })).find((a) => a.name === 'old-theme.mp3')
    await call('assets.update', { id: asset.id, favourite: true })
    await s.app.close()
    const db = new DatabaseSync(join(work, name, 'data', 'made-studio.db'))
    db.prepare("DELETE FROM settings WHERE key = 'libraryMigrated'").run()
    db.close()
    s = await launch(name)
    ;({ page, call, app } = s)
    const theme = await until(async () => (await call('library.list')).find((i) => i.name === 'old-theme.mp3'), 'migrated asset', 20_000)
    assert(theme.favourite && theme.category === 'music' && theme.relPath === 'Music/old-theme.mp3', JSON.stringify(theme))
    assert(existsSync(join(project.dir, 'assets', 'audio', 'old-theme.mp3')), 'project copy gone')
  })
} finally {
  await s.app.close()
}
console.log(fail.length ? `\n${fail.length} failed` : '\nall passed')
process.exit(fail.length ? 1 : 0)
