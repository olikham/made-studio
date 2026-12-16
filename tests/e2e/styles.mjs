/** The simplified sidebar and Styles: train a style from references with a stand-in Claude, change it, retrain it, and check what the editors get. */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { launch, work } from './harness.mjs'

rmSync(join(work, 'styles'), { recursive: true, force: true })
const media = join(work, 'media-styles')
mkdirSync(media, { recursive: true })
const still = join(media, 'caption-look.png')
const clip = join(media, 'fast-hook.mp4')
execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x1d3557:s=320x568:d=1', '-frames:v', '1', still])
const second = join(media, 'faster.mp4')
/** Three shots of different colours and lengths, with a tone. */
const shots3 = (file, lengths) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...['0x1d3557', '0xf1faee', '0xe63946'].flatMap((c, i) => ['-f', 'lavfi', '-i', `color=c=${c}:s=320x568:d=${lengths[i]}:r=30`]),
  '-f', 'lavfi', '-i', `sine=f=220:d=${lengths.reduce((a, b) => a + b)}`, '-filter_complex', '[0][1][2]concat=n=3:v=1[v]', '-map', '[v]', '-map', '3', '-pix_fmt', 'yuv420p', file])
shots3(clip, [1, 1.5, 1])
shots3(second, [0.6, 0.8, 0.7])

const fake = join(import.meta.dirname, 'claude-stand-in.js')
const claudeLog = join(work, 'claude-asked.jsonl')
rmSync(claudeLog, { force: true })

const s = await launch('styles', { FAKE_CLAUDE_LOG: claudeLog })
const { page } = s
const main = page.getByRole('navigation', { name: 'Main' })
const fail = []
const check = async (name, run) => { try { await run(); console.log(`ok   ${name}`) } catch (e) { fail.push(name); console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`); await s.shot(`s-fail-${fail.length}`) } }
try {
  await s.size(1600, 940)
  await s.call('settings.set', { claudePath: fake, consent: { claude: false, codex: false } })

  await check('sidebar shows the making pages with words, business tucked away', async () => {
    for (const name of ['Home', 'Projects', 'Editor', 'Styles', 'Assets', 'Library', 'Editors', 'Render queue', 'Settings']) {
      if (!(await main.getByRole('button', { name, exact: true }).count())) throw new Error(`${name} missing`)
    }
    if (await main.getByRole('button', { name: 'Finances', exact: true }).count()) throw new Error('business pages should start hidden')
    if (await page.getByRole('tablist', { name: 'Open tabs' }).count()) throw new Error('tab bar still shown')
    await main.getByRole('button', { name: 'Business', exact: true }).click()
    for (const name of ['Clients', 'Opportunities', 'Outreach', 'Portfolio', 'Finances', 'Graph']) await main.getByRole('button', { name, exact: true }).waitFor()
    await main.getByRole('button', { name: 'Business', exact: true }).click()
    await s.shot('s-01-home')
  })

  let styleId
  const detail = page.getByTestId('style-detail')
  const style = async () => (await s.call('records.list', { kind: 'styles' })).find((x) => x.id === styleId)
  const standing = (text) => detail.getByTestId('style-standing').getByText(text).waitFor({ timeout: 120_000 })

  await check('make a style and add references', async () => {
    await main.getByRole('button', { name: 'Styles', exact: true }).click()
    await page.getByRole('heading', { name: 'Styles', level: 1 }).waitFor()
    await s.shot('s-02-none')
    await page.getByRole('button', { name: 'New style' }).first().click()
    // The name is asked for first, and can be changed in its field afterwards, saving as it is typed.
    const dialog = page.getByRole('dialog', { name: 'New style' })
    if (await dialog.getByRole('button', { name: 'Create style' }).isEnabled()) throw new Error('a style could be made without a name')
    await s.shot('s-02-name')
    await dialog.getByLabel('Name').fill('First name')
    await dialog.getByRole('button', { name: 'Create style' }).click()
    await detail.waitFor()
    if (await detail.getByLabel('Style name').inputValue() !== 'First name') throw new Error('the name was not kept')
    await detail.getByLabel('Style name').fill('Kinetic SaaS ad')
    await detail.getByText('Saved', { exact: true }).waitFor({ timeout: 5000 })
    if ((await s.call('records.list', { kind: 'styles' }))[0].name !== 'Kinetic SaaS ad') throw new Error('not saved while typing')
    if (await detail.getByRole('button', { name: 'Train', exact: true }).isEnabled()) throw new Error('can train with nothing to study')
    await s.shot('s-03-new')
    await s.chooses([clip, still])
    await detail.getByRole('button', { name: /Add videos or images/ }).click()
    await page.getByTestId('style-example').nth(1).waitFor()
    const saved = (await s.call('records.list', { kind: 'styles' }))[0]
    styleId = saved.id
    if (saved.name !== 'Kinetic SaaS ad' || saved.examples.length !== 2) throw new Error(`saved ${JSON.stringify(saved).slice(0, 200)}`)
  })

  await check('training needs consent first, and says so', async () => {
    await detail.getByRole('button', { name: 'Train', exact: true }).click()
    const ask = page.getByRole('dialog', { name: 'Send content to Anthropic?' })
    await ask.getByRole('button', { name: 'Cancel' }).click(); await ask.waitFor({ state: 'hidden' })
    if (existsSync(claudeLog)) throw new Error('it was asked without a yes')
  })

  await check('train: measures, studies, asks', async () => {
    await detail.getByRole('button', { name: 'Train', exact: true }).click()
    await page.getByRole('button', { name: 'Allow and continue' }).click()
    await page.getByTestId('style-progress').waitFor()
    await page.getByText(/is studying the references/).waitFor({ timeout: 120_000 })
    await s.shot('s-04-training')
    await standing('2 questions waiting')
    const saved = await style()
    const [video, image] = [saved.examples.find((e) => e.kind === 'video'), saved.examples.find((e) => e.kind === 'image')]
    if (!/3 shots between hard cuts, first cut at 1\.00s/.test(video.facts)) throw new Error(`facts: ${video.facts}`)
    if (!video.frames.length || !image.frames.length) throw new Error('no key frames')
    for (const e of [video, image]) for (const f of e.frames) if (!existsSync(join(work, 'styles', 'data', 'styles', styleId, f))) throw new Error(`missing ${f}`)
    const asked = readFileSync(claudeLog, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).at(-1)
    if (asked.args.at(-1) !== 'Read' || !asked.prompt.includes(video.frames[0])) throw new Error('Claude was not shown the frames with the Read tool only')
  })

  await check('questions are still there after a reload, then answered and skipped', async () => {
    await page.reload(); await main.waitFor()
    await main.getByRole('button', { name: 'Styles', exact: true }).click()
    const q = page.getByTestId('style-questions')
    await q.getByText('What music should these videos use?').waitFor()
    await page.waitForTimeout(3500)
    await s.shot('s-05-question')
    await q.getByRole('button', { name: 'Minimal house' }).click()
    await q.getByText('Should every video end on a logo?').waitFor()
    await q.getByRole('button', { name: 'Skip', exact: true }).click()
    await standing('Trained on 2 references')
    await detail.getByTestId('part-sound').getByText('Minimal house, 120–126 bpm').waitFor()
    await detail.getByTestId('style-decisions').getByText('Minimal house').waitFor()
    await page.waitForTimeout(400)
    await s.shot('s-06-guide')
  })

  await check('change a part, and it is locked', async () => {
    await detail.getByRole('button', { name: 'Edit Motion and transitions' }).click()
    await detail.getByLabel('Motion and transitions', { exact: true }).fill('- Whip pans between scenes')
    await s.shot('s-07-edit')
    await detail.getByTestId('part-motion').getByRole('button', { name: 'Save' }).click()
    await detail.getByRole('button', { name: 'Let training update Motion and transitions' }).waitFor()
  })

  await check('retrain with a new reference: changes wait, and the locked part stays', async () => {
    await s.chooses([second])
    await detail.getByRole('button', { name: 'Add more' }).click()
    await detail.getByRole('button', { name: 'Train on 1 new reference' }).click()
    const changes = page.getByTestId('style-changes')
    await changes.getByText('Training suggests 2 changes').waitFor({ timeout: 120_000 })
    await changes.getByText('The new reference cuts faster').waitFor()
    if (await changes.getByText('Motion and transitions').count()) throw new Error('offered to change a locked part')
    if (!(await style()).pacing.includes('1.0–1.5s')) throw new Error('changed before it was kept')
    await s.shot('s-08-changes')
    await changes.getByRole('button', { name: 'Keep changes' }).click()
    await standing('Trained on 3 references')
    const saved = await style()
    if (!saved.pacing.includes('0.6–0.9s') || saved.motion !== '- Whip pans between scenes') throw new Error(`kept ${saved.pacing} / ${saved.motion}`)
  })

  await check('go back to an earlier version, and forward again', async () => {
    const open = async () => { await detail.getByRole('button', { name: 'More for this style' }).click(); await page.getByRole('menuitem', { name: 'History…' }).click() }
    await open()
    const rows = page.getByTestId('style-versions').getByRole('listitem')
    await rows.nth(2).waitFor()
    await s.shot('s-09-history')
    await rows.nth(1).getByRole('button', { name: 'Go back to this' }).click()
    await standing('Trained on 2 references · 1 new')
    if (!(await style()).pacing.includes('1.0–1.5s')) throw new Error('did not go back')
    await open()
    await rows.nth(1).getByRole('button', { name: 'Go back to this' }).click()
    await standing('Trained on 3 references')
    if (!(await style()).pacing.includes('0.6–0.9s')) throw new Error('did not come forward')
  })

  await check('a style cannot point at files outside its own folder', async () => {
    const before = await style()
    const next = await s.call('records.save', { kind: 'styles', id: styleId, data: { ...before, examples: [...before.examples, { id: crypto.randomUUID(), path: 'C:\\Windows\\win.ini', name: 'sneaky' }] } })
    if (next.examples.length !== before.examples.length) throw new Error('outside path kept')
  })

  await check('a video made in the style gives the editor the guide and its key frames', async () => {
    const base = { client: '', clientId: '', type: 'Ad', description: '', brief: 'Launch teaser', direction: '', brand: '', platform: 'tiktok', width: 1080, height: 1920, fps: 30, duration: 6, deadline: '', price: 0 }
    const project = await s.call('projects.create', { ...base, name: 'Styled teaser', styleId })
    await s.call('agent.handoff', { projectId: project.id, agent: 'manual', editorId: null, model: '', effort: '', role: 'editor', text: 'Build it', time: null, range: null, attachments: [], resume: false })
    const text = readFileSync(join(project.dir, 'studio', 'STYLE.md'), 'utf8')
    for (const part of ['Kinetic SaaS ad', '0.6–0.9s', 'Whip pans', 'What music should these videos use? Minimal house', '3 shots']) if (!text.includes(part)) throw new Error(`STYLE.md is missing ${part}`)
    const given = readdirSync(join(project.dir, 'studio', 'style'))
    if (!given.length || given.some((f) => f.endsWith('.mp4')) || given.some((f) => !text.includes(`studio/style/${f}`))) throw new Error(`given ${given}`)
    if (!readFileSync(join(project.dir, 'PROJECT_CONTEXT.md'), 'utf8').includes('studio/STYLE.md')) throw new Error('context does not point at the style')
    await page.reload(); await main.waitFor()
    await main.getByRole('button', { name: 'Styles', exact: true }).click()
    await detail.getByRole('button', { name: 'Styled teaser' }).waitFor()
    await s.call('settings.set', { theme: 'light' })
    await page.reload(); await main.waitFor()
    await main.getByRole('button', { name: 'Styles', exact: true }).click()
    await detail.getByText('Cut every').first().waitFor()
    await page.waitForTimeout(3500)
    await s.shot('s-10-light')
    await s.call('settings.set', { theme: 'dark' })
    await page.reload(); await main.waitFor()
    await main.getByRole('button', { name: 'Styles', exact: true }).click()
    await detail.waitFor()
  })

  await check('the New video dialog offers saved styles', async () => {
    // Let the opening animation after the reload finish, so the picture shows the dialog.
    await page.waitForTimeout(3500)
    await page.getByTestId('style-detail').getByRole('button', { name: 'New video in this style' }).click()
    const dialog = page.getByRole('dialog', { name: 'New video' })
    const card = dialog.getByRole('button', { name: 'Kinetic SaaS ad style' })
    if (await card.getAttribute('aria-pressed') !== 'true') throw new Error('the style is not chosen')
    await dialog.getByRole('button', { name: 'No style' }).click()
    if (await card.getAttribute('aria-pressed') !== 'false') throw new Error('still chosen')
    await card.click()
    await dialog.getByLabel('Project name').fill('Second styled video')
    await page.waitForTimeout(400)
    await s.shot('s-03-new-video')
    await dialog.getByRole('button', { name: 'Create project' }).click()
    await page.getByTestId('start-edit').waitFor({ timeout: 60_000 })
    const made = (await s.call('projects.list')).find((p) => p.name === 'Second styled video')
    if (made.styleId !== styleId) throw new Error('the project was made without the style')
    await s.shot('s-03-editor')
    await main.getByRole('button', { name: 'Styles', exact: true }).click()
  })

  await check('a style studied before motion was measured offers to train again', async () => {
    if (await detail.getByTestId('style-relearn').count()) throw new Error('offered to a style that has it')
    const now = await style()
    await s.call('records.save', { kind: 'styles', id: styleId, data: { ...now, examples: now.examples.map((e) => ({ ...e, motion: null })) } })
    await page.reload(); await main.waitFor()
    await main.getByRole('button', { name: 'Styles', exact: true }).click()
    await detail.getByTestId('style-relearn').getByRole('button', { name: 'Train again' }).waitFor()
    await page.waitForTimeout(3500)
    await s.shot('s-11-relearn')
    await detail.getByTestId('style-relearn').getByRole('button', { name: 'Train again' }).click()
    await page.getByTestId('style-progress').waitFor()
    await page.getByTestId('style-progress').waitFor({ state: 'detached', timeout: 120_000 })
    if ((await style()).examples.some((e) => e.kind === 'video' && !e.motion)) throw new Error('motion still not measured')
    if (await detail.getByTestId('style-relearn').count()) throw new Error('still offered')
  })

  await check('the graph still opens from Business', async () => {
    await main.getByRole('button', { name: 'Business', exact: true }).click()
    await main.getByRole('button', { name: 'Graph', exact: true }).click()
    await page.getByTestId('graph-view').waitFor()
    await page.waitForTimeout(1500)
    await s.shot('s-04-graph')
  })
  await check('Home shows projects, styles and editors, not money', async () => {
    await main.getByRole('button', { name: 'Home', exact: true }).click()
    await page.getByRole('heading', { name: /^Good (morning|afternoon|evening)$/, level: 1 }).waitFor()
    for (const name of ['Needs you', 'Active projects', 'Styles', 'Editors']) await page.getByRole('heading', { name: new RegExp(`^${name}`), level: 2 }).waitFor()
    if (await page.getByText('Profit before tax').count()) throw new Error('money still on Home')
    await page.getByRole('button', { name: /Kinetic SaaS ad/ }).click()
    await page.getByTestId('style-detail').getByLabel('Style name').waitFor()
    await main.getByRole('button', { name: 'Home', exact: true }).click()
    await page.waitForTimeout(800)
    await s.shot('s-05-home')
  })
  if (s.errors.length) console.log('console errors:\n' + s.errors.slice(0, 10).join('\n'))
} finally {
  await s.app.close()
}
if (fail.length) { console.log(`${fail.length} failed`); process.exit(1) }
