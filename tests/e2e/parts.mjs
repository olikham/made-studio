/** Teaching an animation: a video is split, its clips kept or skipped, sorted, rebuilt, learnt and approved with a stand-in ChatGPT and Claude. Rendering and comparing are real. */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { goTo, launch, words, work } from './harness.mjs'

// A short name: Windows cannot recycle paths over 260 characters.
rmSync(join(work, 'p'), { recursive: true, force: true })
const media = join(work, 'media-parts'), reference = join(media, 'shapes.mp4'), log = join(work, 'claude-parts.jsonl'), chatgptLog = join(work, 'chatgpt-parts.jsonl'), spent = join(work, 'claude-spent')
mkdirSync(media, { recursive: true })
for (const f of [log, chatgptLog, spent]) rmSync(f, { force: true })
const V = (c) => ['-f', 'lavfi', '-i', `color=c=${c}:s=640x360:d=2:r=30`]
execFileSync('ffmpeg', ['-y', '-v', 'error', ...V('0x1d3557'), '-f', 'lavfi', '-i', 'color=c=white:s=120x80:d=2:r=30', ...V('0x7b1e28'), '-f', 'lavfi', '-i', 'color=c=0xffd166:s=80x80:d=2:r=30', ...V('0x1f6f5c'), '-f', 'lavfi', '-i', 'color=c=white:s=640x40:d=2:r=30',
  '-filter_complex', "[0][1]overlay=x='60+180*t':y=140[a];[2][3]overlay=x=100:y='20+120*t'[b];[4][5]overlay=x='-640+320*t':y=160[c];[a][b][c]concat=n=3:v=1[v]", '-map', '[v]', '-pix_fmt', 'yuv420p', reference])

const env = { FAKE_CLAUDE_LOG: log, FAKE_CODEX_LOG: chatgptLog, FAKE_CLAUDE_SPENT: spent }, fail = []
let s = await launch('p', env), page = s.page
const asked = (kind, from = log) => existsSync(from) ? readFileSync(from, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => x.kind === kind) : []
const list = () => s.call('parts.list')
const until = async (what, test, ms = 240_000) => { const end = Date.now() + ms; for (;;) { const l = await list(); if (test(l)) return l; if (Date.now() > end) throw new Error(`${what} never happened: ${JSON.stringify(l).slice(0, 700)}`); await new Promise((r) => setTimeout(r, 300)) } }
const assert = (ok, why) => { if (!ok) throw new Error(why) }
const check = async (name, run) => { try { await run(); console.log(`ok   ${name}`) } catch (e) { fail.push(name); console.log(`FAIL ${name}: ${e.message.split('\n').slice(0, 3).join(' ')}`); await s.shot(`parts-fail-${fail.length}`) } }
const open = async () => { await goTo(page, 'Animations'); await page.getByTestId('parts').or(page.getByTestId('part-detail')).waitFor() }
const errors = []
let claude, chatgpt
/** The app shows, it does not explain: no teaching screen may grow wordy. */
const brief = async (screen, within, limit) => { const found = await words(page, within); console.log(`      ${screen}: ${found.length} words, limit ${limit}`); assert(found.length <= limit, `${screen} says too much: ${found.join(' ')}`) }
const openPart = () => page.getByTestId('part-tile').getByRole('button').first().click()
const toAll = () => page.getByRole('button', { name: 'Back to all animations' }).click()
/** Picks an editor for one action, and answers with what the picker then says. */
const pick = async (within, action, editor) => {
  const button = within.getByRole('button', { name: new RegExp(`^Editor for ${action}`) })
  await button.click(); await page.getByRole('menuitem').filter({ hasText: editor.name }).click()
  await page.waitForFunction(([a, n]) => [...document.querySelectorAll('[data-testid=action-editor]')].some((x) => x.getAttribute('aria-label') === `Editor for ${a}: ${n}`), [action, editor.name])
}

try {
  await s.size(1600, 940)
  await s.call('settings.set', { claudePath: join(import.meta.dirname, 'claude-parts-stand-in.js'), codexPath: join(import.meta.dirname, 'codex-parts-stand-in.js'), consent: { claude: true, codex: false } })

  await check('both stand-ins are there as editors', async () => {
    for (let i = 0; i < 30 && !(claude?.signedIn && chatgpt?.signedIn); i++) { const all = await s.call('editors.list'); claude = all.find((e) => e.provider === 'claude'); chatgpt = all.find((e) => e.provider === 'codex'); await page.waitForTimeout(500) }
    assert(claude?.signedIn && chatgpt?.signedIn, `editors: ${JSON.stringify([claude, chatgpt])}`)
    await page.reload(); await page.getByRole('navigation', { name: 'Main' }).waitFor()
  })

  await check('Animations opens empty, asking for videos', async () => {
    await open()
    await page.getByText('Drop videos in').waitFor()
    await page.waitForTimeout(2600); await s.shot('parts-01-empty'); await brief('Empty', 'main', 25)
  })

  let box = page.getByTestId('animation-picker'), strip = box.getByRole('list', { name: 'Animations' }).locator('[data-piece]')
  const view = () => page.getByTestId('animation-view'), showing = (name) => page.getByRole('group', { name, exact: true }).waitFor(), WHITE = 'A white box slides right', YELLOW = 'A yellow box drops'
  await check('a video is split by ChatGPT, which is asked about first, into three clips', async () => {
    await s.call('library.import', { paths: [reference], category: 'reference' })
    await page.getByRole('button', { name: 'Add videos' }).click()
    const picker = page.getByTestId('video-picker')
    await picker.getByRole('button', { name: 'Add', exact: true }).waitFor()
    assert(await picker.getByRole('button', { name: 'Add', exact: true }).isDisabled(), 'nothing is chosen yet')
    await picker.getByRole('button', { name: 'shapes.mp4', exact: true }).click()
    await page.waitForTimeout(400); await s.shot('parts-02-picker')
    await pick(picker, 'splitting videos', chatgpt)
    await picker.getByRole('button', { name: 'Add 1 video' }).click()
    const ask = page.getByRole('dialog', { name: 'Send content to OpenAI?' })
    await ask.waitFor(); await page.waitForTimeout(250); await s.shot('parts-02-consent')
    await ask.getByRole('button', { name: 'Cancel' }).click(); await ask.waitFor({ state: 'hidden' })
    assert(!(await list()).uploads.length, 'it was sent without a yes')
    await picker.getByRole('button', { name: 'Add 1 video' }).click(); await ask.getByRole('button', { name: 'Allow and continue' }).click()
    await picker.waitFor({ state: 'hidden' })
    const tile = page.getByTestId('upload-tile'); await tile.waitFor(); await page.waitForTimeout(500); await s.shot('parts-02-reading')
    await page.getByRole('button', { name: 'shapes, 3 to choose from' }).waitFor({ timeout: 120_000 })
    await page.waitForTimeout(900); await s.shot('parts-02-ready'); await brief('A video to choose from', 'main', 25)
    await page.getByRole('button', { name: 'shapes, 3 to choose from' }).click()
    await strip.nth(2).waitFor()
    assert(await strip.count() === 3, 'not three clips')
    const [split] = asked('split', chatgptLog)
    assert(split && !asked('split').length, 'ChatGPT did not split it alone')
    assert(split.images.length && split.off.includes('shell_tool') && split.off.includes('view_image') && split.args.includes('read-only'), `how it was asked: ${JSON.stringify(split.args).slice(0, 500)}`)
    assert(!(await list()).parts.length, 'something was kept before the user decided')
  })

  await check('one clip plays large, only its own stretch, with next to nothing to read', async () => {
    await showing(WHITE); await page.waitForTimeout(2600)
    const v = await view().locator('video').evaluate((x) => ({ t: x.currentTime, paused: x.paused, w: x.videoWidth }))
    assert(v.t < 2.05 && !v.paused && v.w === 640, `not looping its clip: ${JSON.stringify(v)}`)
    await brief('Keep or skip', '[data-testid=animation-picker]', 12); await s.shot('parts-03-choose')
    await s.size(1100, 680); await page.waitForTimeout(400); await s.shot('parts-03-choose-small'); await s.size(1600, 940)
  })

  await check('Keep moves on to the next clip, and trimming by a frame never jumps back', async () => {
    await box.getByRole('button', { name: 'Keep', exact: true }).click(); await showing(YELLOW)
    const time = () => view().locator('video').evaluate((v) => v.currentTime)
    await page.waitForTimeout(1200); const t = await time(); assert(t >= 1.9 && t < 4.05, `not playing its clip: ${t}`)
    await box.getByRole('button', { name: 'Trim', exact: true }).click()
    await page.evaluate(() => { const seen = window.__ends = []; const look = () => { const v = document.querySelector('[aria-label="End of this animation"]')?.getAttribute('aria-valuenow'); if (v && v !== seen.at(-1)) seen.push(v); requestAnimationFrame(look) }; look() })
    await box.getByRole('slider', { name: 'End of this animation' }).focus()
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft')
    await until('the trim', (l) => Math.abs(l.uploads[0].pieces[1].end - 3.9) < 0.001, 5000)
    await page.waitForTimeout(900); await s.shot('parts-03-trim')
    const ends = (await page.evaluate(() => window.__ends)).map(Number)
    assert(ends.every((v, i) => !i || v < ends[i - 1]), `the handle jumped back: ${ends}`)
    await page.keyboard.press('Escape'); await box.getByRole('button', { name: 'Trim', exact: true }).waitFor(); assert(await box.isVisible(), 'Escape closed everything')
  })

  await check('closing part way loses nothing, and the keyboard decides too', async () => {
    await box.getByRole('button', { name: 'Close' }).click(); await box.waitFor({ state: 'hidden' })
    assert(!(await list()).parts.length, 'something was kept before the end')
    await page.reload(); await page.getByRole('navigation', { name: 'Main' }).waitFor(); await open()
    await page.getByRole('button', { name: /^shapes, / }).click(); await showing(YELLOW)
    assert(await strip.nth(0).getAttribute('data-choice') === 'keep', 'the first choice was forgotten')
    await page.keyboard.press('k'); await page.waitForTimeout(600)
    assert(await strip.nth(1).getAttribute('data-choice') === 'keep', 'K did not keep it')
    await page.keyboard.press('s'); await page.getByTestId('part-sort').waitFor()
  })

  await check('kept clips sort into groups by dragging, and the skipped one is gone', async () => {
    const groups = page.getByTestId('group'), clip = (what) => page.getByTestId('part-sort').locator(`[data-piece="${what}"]`)
    await page.waitForTimeout(900); console.log('     ', await groups.count(), 'groups'); await s.shot('parts-04-sort')
    const drag = async (what, to) => { const a = await clip(what).boundingBox(), b = await to.boundingBox(); await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 }); await s.shot('parts-04-drag'); await page.mouse.up(); await page.waitForTimeout(400) }
    if (await groups.count() === 1) await drag(YELLOW, page.locator('[data-group=new]'))
    assert(await groups.count() === 2, 'dropping on the empty place did not make a group')
    await drag(YELLOW, groups.filter({ has: page.locator(`[data-piece="${WHITE}"]`) }))
    assert(await groups.count() === 1 && await groups.first().locator('[data-piece]').count() === 2, 'dropping on a group did not join it')
    await groups.first().getByRole('button', { name: /^Name: / }).click(); await page.waitForTimeout(250); await s.shot('parts-04-names')
    await page.getByRole('menuitem', { name: 'Type a name…' }).click()
    const dialog = page.getByRole('dialog', { name: 'Name', exact: true })
    await dialog.getByLabel('Name').fill('Crossing shape'); await dialog.getByRole('button', { name: 'Save' }).click(); await dialog.waitFor({ state: 'hidden' })
    await groups.first().getByRole('button', { name: 'Name: Crossing shape' }).waitFor()
    await page.waitForTimeout(400); await brief('Sorting', '[data-testid=part-sort]', 12); await s.shot('parts-05-sorted')
    await s.size(1100, 680); await page.waitForTimeout(400); await s.shot('parts-05-sorted-small'); await s.size(1600, 940)
    await page.getByRole('button', { name: 'Later' }).click()
    await box.waitFor({ state: 'hidden' }); await page.getByTestId('part-tile').waitFor()
    const l = await until('the video to be put away', (x) => !x.uploads.length)
    assert(l.parts.length === 1 && l.parts[0].name === 'Crossing shape' && l.parts[0].examples.length === 2, `kept: ${JSON.stringify(l.parts).slice(0, 300)}`)
  })

  await check('nothing is learnt until Learn is pressed, and Stop takes it back', async () => {
    await page.waitForTimeout(2500)
    const l = await list()
    assert(!l.progress && !l.parts[0].learnAt && !asked('rebuild').length, 'it started by itself')
    const learn = page.getByTestId('part-tile').getByRole('button', { name: 'Learn Crossing shape' })
    await s.shot('parts-05-learn'); await learn.click()
    await until('a rebuild', (x) => x.progress?.phase === 'rebuilding')
    await openPart()
    await page.getByRole('button', { name: 'Stop', exact: true }).click()
    await until('the stop', (x) => !x.progress && !x.parts[0].learnAt); await page.waitForTimeout(400); await s.shot('parts-05-set')
    await page.getByRole('button', { name: 'Learn', exact: true }).click(); await until('it to be asked for', (x) => x.parts[0].learnAt)
    await toAll()
  })

  await check('closing mid-rebuild and opening again carries on', async () => {
    await page.getByTestId('parts-queue').waitFor()
    await until('a rebuild', (l) => l.progress?.phase === 'rebuilding')
    await page.getByRole('button', { name: 'Crossing shape, learning' }).waitFor(); await s.shot('parts-06-learning')
    errors.push(...s.errors)
    await s.app.close()
    s = await launch('p', env); page = s.page; box = page.getByTestId('animation-picker'); strip = box.getByRole('list', { name: 'Animations' }).locator('[data-piece]')
    await s.size(1600, 940); await open()
    const l = await until('both rebuilds', (x) => x.parts[0].examples.every((e) => ['good', 'weak', 'failed'].includes(e.status)))
    const by = Object.fromEntries(l.parts[0].examples.map((e) => [e.what, e]))
    console.log('     ', l.parts[0].examples.map((e) => `${e.what}: ${e.status} ${e.score} ${e.reason}`).join(' | '))
    assert(by['A white box slides right'].status === 'good', 'a faithful rebuild was not accepted')
  })

  await check('it learns and makes two samples that are not copies', async () => {
    const l = await until('samples', (x) => x.parts[0].draft || x.parts[0].error)
    assert(!l.parts[0].error, l.parts[0].error)
    console.log('     ', JSON.stringify(l.parts[0].draft.samples))
    assert(l.parts[0].draft.learnt.ranges[0].low === 1.6 && l.parts[0].draft.learnt.ranges[0].high === 2, `ranges ${JSON.stringify(l.parts[0].draft.learnt.ranges)}`)
    await page.getByRole('button', { name: 'Crossing shape, samples ready' }).waitFor()
    await page.waitForTimeout(400); await s.shot('parts-07-ready')
    await openPart()
    await page.getByTestId('sample').nth(1).waitFor()
    await page.waitForTimeout(1800); await s.shot('parts-08-part'); await brief('One animation', '[data-testid=part-detail]', 12)
    const [a, b] = await Promise.all([0, 1].map((i) => page.getByTestId('sample').nth(i).boundingBox())); assert(Math.abs(a.y - b.y) < 2 && b.x > a.x + a.width, 'the samples are not side by side')
    await s.size(1100, 680); await page.waitForTimeout(500); await s.shot('parts-08-part-small'); await s.size(1600, 940)
    assert(await page.getByTestId('sample').first().locator('video').evaluate((v) => v.videoWidth === 1920 && v.currentTime > 0), 'the sample is not playing')
  })

  await check('sent back with a note, it makes new ones that follow it', async () => {
    const old = (await list()).parts[0].draft.id
    await page.getByLabel('What should change?').fill('Slower please'); await page.waitForTimeout(200); await s.shot('parts-09-note')
    await page.getByRole('button', { name: 'Send back' }).click()
    await until('new samples', (l) => l.parts[0].draft && l.parts[0].draft.id !== old)
    await page.getByRole('button', { name: /^(Pause|Play) Growing circle, slower$/ }).waitFor()
    await page.getByRole('button', { name: 'Options', exact: true }).click(); await page.getByRole('menuitem', { name: 'What it learnt' }).click()
    const learnt = page.getByRole('dialog', { name: 'What it learnt' }); await learnt.getByText('Slower please').waitFor(); await page.waitForTimeout(250); await s.shot('parts-09-learnt')
    await page.keyboard.press('Escape'); await learnt.waitFor({ state: 'hidden' })
    for (const x of [...asked('learn').slice(-1), ...asked('sample').slice(-2), ...asked('fix').slice(-2)]) assert(x.prompt.includes('Slower please'), `the note is missing from ${x.kind}`)
  })

  await check('approve, and the tile plays its sample', async () => {
    await page.getByRole('button', { name: 'Approve' }).click()
    await page.getByRole('button', { name: 'Approve' }).waitFor({ state: 'detached' }); assert(await page.getByTestId('sample').count() === 2, 'its samples went away')
    await s.shot('parts-10-approved')
    await toAll()
    const tile = page.getByTestId('part-tile')
    await tile.evaluate((el) => { const seen = window.__tile = []; for (const t of ['mouseenter', 'mouseleave']) el.addEventListener(t, (e) => seen.push(`${t} ${e.clientX},${e.clientY}`)); const v = el.querySelector('video'); for (const t of ['play', 'playing', 'pause', 'emptied', 'error']) v.addEventListener(t, () => seen.push(t)) })
    await tile.hover(); await page.waitForTimeout(700)
    const state = await tile.locator('video').evaluate((v) => ({ paused: v.paused, src: v.src.slice(-60), seen: window.__tile }))
    console.log(`     ${JSON.stringify(state)}`)
    assert(!state.paused && state.src.includes('sample.mp4'), `the tile does not play the sample: ${JSON.stringify(state)}`)
    assert((await list()).parts[0].approved && !(await list()).parts[0].draft, 'not approved on disk')
  })

  await check('clips added later wait, then Learn again uses them', async () => {
    const old = (await list()).parts[0].approved.id
    await openPart()
    await page.getByRole('button', { name: 'Add videos' }).click()
    const picker = page.getByTestId('video-picker')
    await picker.getByRole('button', { name: 'shapes.mp4', exact: true }).click(); await picker.getByRole('button', { name: 'Add 1 video' }).click(); await picker.waitFor({ state: 'hidden' })
    await page.getByTestId('part-detail').getByRole('button', { name: 'shapes, 3 to choose from' }).click({ timeout: 120_000 })
    await showing(WHITE)
    for (const how of ['Skip', 'Skip', 'Keep']) { await box.getByRole('button', { name: how, exact: true }).click(); await page.waitForTimeout(300) }
    const group = page.getByTestId('group'); await group.getByRole('button', { name: 'Name: Crossing shape' }).waitFor(); assert(await group.count() === 1, 'the clip is not for this animation')
    await page.waitForTimeout(700); await s.shot('parts-15-add-to-set')
    await page.getByRole('button', { name: 'Later' }).click(); await box.waitFor({ state: 'hidden' })
    await page.waitForTimeout(2500); let l = await list()
    assert(l.parts.length === 1 && l.parts[0].examples.length === 3 && !l.progress && l.parts[0].approved.id === old, 'not added quietly to the set')
    await s.shot('parts-16-learn-again'); await s.size(1100, 680); await page.waitForTimeout(400); await s.shot('parts-16-learn-again-small'); await s.size(1600, 940)
    const before = asked('rebuild', chatgptLog).length
    writeFileSync(spent, ''); await page.getByRole('button', { name: 'Learn again' }).click()
    l = await until('the limit', (x) => x.queue.stuck.length && !x.progress)
    assert(l.queue.stuck[0].editorId === claude.id && l.queue.stuck[0].reason === 'limit' && l.parts[0].learnAt, `stuck: ${JSON.stringify(l.queue)}`)
    await page.waitForTimeout(2500); assert(asked('rebuild', chatgptLog).length === before, 'it went to ChatGPT by itself')
    await toAll()
    const row = page.getByTestId('parts-stuck'); await row.getByText(/limit is reached until/).waitFor(); await s.shot('parts-17-stuck')
    await pick(row, 'the waiting animations', chatgpt); await row.getByRole('button', { name: 'Carry on' }).click(); await row.waitFor({ state: 'hidden' })
    await openPart()
    rmSync(spent)
    l = await until('new samples', (x) => x.parts[0].draft || x.parts[0].error)
    assert(l.parts[0].draft?.exampleIds.length === 3 && l.parts[0].approved.id === old && !l.parts[0].learnAt, `not learnt again: ${l.parts[0].error}`)
    assert(asked('learn', chatgptLog).length === 1 && asked('sample', chatgptLog).length === 2, 'ChatGPT did not carry on with it')
    const build = asked('rebuild', chatgptLog).at(-1); assert(build && build.args.includes('workspace-write') && !build.off.includes('shell_tool'), 'the rebuild could not write its scene')
    await page.getByRole('button', { name: 'Approve' }).click(); await until('approval', (x) => !x.parts[0].draft)
    await toAll()
  })

  await check('deleting a category keeps its part', async () => {
    const filter = page.getByRole('button', { name: 'Category', exact: true }), choose = async (name) => { await filter.click(); await page.getByRole('menuitem', { name, exact: true }).click() }
    const from = (await list()).parts[0].category; assert(from !== 'Uncategorised', 'it has no category to delete')
    await choose(from); await page.getByTestId('part-tile').waitFor(); await choose(`Delete ${from}`)
    await until('the category gone', (x) => !x.categories.includes(from)); await page.getByTestId('part-tile').waitFor()
    assert((await list()).parts[0].category === 'Uncategorised', 'the part did not move')
  })

  await check('weaker, failed, paused and at a limit all say so', async () => {
    const items = join(work, 'p', 'data', 'library', 'parts'), file = join(items, 'items', readdirSync(join(items, 'items'))[0], 'part.json'), part = JSON.parse(readFileSync(file, 'utf8')), before = JSON.stringify(part)
    const [a, b] = part.examples
    part.editorId = claude.id
    Object.assign(a, { status: 'weak', reason: 'The cursor arrives late, and the push-in is softer than the original.', fontNote: 'Inter in place of a rounder sans' })
    part.examples = [a, { ...b, status: 'failed', reason: 'Claude could not rebuild this example.' }, { ...b, id: crypto.randomUUID(), status: 'waiting', reason: '' }]
    part.learnAt = new Date().toISOString(); part.stale = true
    writeFileSync(file, JSON.stringify(part))
    const library = join(items, 'library.json'), queue = (q) => writeFileSync(library, JSON.stringify({ ...JSON.parse(readFileSync(library, 'utf8')), queue: q }))
    const reload = async () => { await page.reload(); await page.getByRole('navigation', { name: 'Main' }).waitFor(); await open(); await page.waitForTimeout(2600) }
    const later = new Date(Date.now() + 3 * 3600_000)
    queue({ paused: false, stuck: [{ editorId: claude.id, reason: 'limit', resumeAt: later.toISOString(), message: '' }] }); await reload()
    await page.getByText(`${claude.name}’s limit is reached until`).waitFor(); await page.waitForTimeout(500); await s.shot('parts-11-limit')
    queue({ paused: true, stuck: [] }); await reload(); await page.getByTestId('parts-queue').getByRole('button', { name: 'Carry on' }).waitFor()
    await openPart()
    await page.getByRole('button', { name: /, could not be rebuilt$/ }).waitFor(); await s.shot('parts-12-examples')
    await page.getByRole('button', { name: /, weaker example$/ }).click(); await page.getByText('The cursor arrives late').waitFor(); await page.waitForTimeout(700); await s.shot('parts-12-weak'); await page.keyboard.press('Escape')
    await s.call('settings.set', { theme: 'light' }); await reload(); await page.waitForTimeout(500); await s.shot('parts-13-light')
    await openPart(); await s.size(1100, 680); await page.waitForTimeout(700); await s.shot('parts-14-light-small'); await s.size(1600, 940)
    await s.call('settings.set', { theme: 'dark' })
    writeFileSync(file, before); queue({ paused: false, stuck: [] }); await reload()
  })

  await check('with reduced motion nothing plays until it is pressed', async () => {
    await page.emulateMedia({ reducedMotion: 'reduce' }); await page.reload(); await page.getByRole('navigation', { name: 'Main' }).waitFor(); await open()
    const tile = page.getByTestId('part-tile'), playing = () => tile.locator('video').evaluate((v) => !v.paused)
    await tile.hover(); await page.waitForTimeout(400); assert(!(await playing()), 'it played on hover')
    await tile.getByRole('button', { name: /^Play/ }).click(); await page.waitForTimeout(200); assert(await playing(), 'pressing play did nothing')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
  })

  await check('deleting the animation sends it to the Recycle Bin', async () => {
    await page.reload(); await page.getByRole('navigation', { name: 'Main' }).waitFor(); await open()
    await openPart()
    await page.getByRole('button', { name: 'Options', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Delete' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
    await page.getByText('Drop videos in').waitFor()
    assert(!(await list()).parts.length, 'still listed')
  })
} finally {
  errors.push(...s.errors)
  await s.app.close()
}
if (errors.length) { fail.push('console'); console.log('FAIL console errors:', [...new Set(errors)].slice(0, 8).join('\n')) }
console.log(fail.length ? `\n${fail.length} failed` : '\nAll passed')
process.exit(fail.length ? 1 : 0)
