/** The simplified sidebar and Styles: make a style with examples, use it for a video, and check what the editors get. */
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
execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=320x568:d=2:r=30', '-pix_fmt', 'yuv420p', clip])

const s = await launch('styles')
const { page } = s
const main = page.getByRole('navigation', { name: 'Main' })
const fail = []
const check = async (name, run) => { try { await run(); console.log(`ok   ${name}`) } catch (e) { fail.push(name); console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`); await s.shot(`s-fail-${fail.length}`) } }
try {
  await s.size(1600, 940)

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
  await check('make a style with written rules and example files', async () => {
    await main.getByRole('button', { name: 'Styles', exact: true }).click()
    await page.getByRole('heading', { name: 'Styles', level: 1 }).waitFor()
    await page.getByRole('button', { name: 'New style' }).first().click()
    const detail = page.getByTestId('style-detail')
    await detail.getByLabel('Style name').fill('Kinetic SaaS ad')
    await detail.getByLabel('In one line').fill('Fast kinetic type on a soft light background')
    await detail.getByLabel('Pacing and structure').fill('Hook in the first second, a cut every half second')
    await s.chooses([clip, still])
    await detail.getByRole('button', { name: 'Add videos or images' }).click()
    await page.getByTestId('style-example').nth(1).waitFor()
    await page.getByLabel('What to take from fast-hook').fill('The word-by-word hook')
    await page.waitForTimeout(1200)
    const saved = (await s.call('records.list', { kind: 'styles' }))[0]
    styleId = saved.id
    if (saved.name !== 'Kinetic SaaS ad' || saved.examples.length !== 2) throw new Error(`saved ${JSON.stringify(saved).slice(0, 200)}`)
    if (!saved.examples.some((e) => e.note === 'The word-by-word hook')) throw new Error('note not saved')
    await s.shot('s-02-style')
  })

  await check('a style cannot point at files outside its own folder', async () => {
    const style = (await s.call('records.list', { kind: 'styles' }))[0]
    const next = await s.call('records.save', { kind: 'styles', id: style.id, data: { ...style, examples: [...style.examples, { id: crypto.randomUUID(), path: 'C:\\Windows\\win.ini', name: 'sneaky', link: '', note: '' }] } })
    if (next.examples.some((e) => e.path.endsWith('win.ini'))) throw new Error('outside path kept')
    await s.call('records.save', { kind: 'styles', id: style.id, data: style })
  })

  await check('a video made in the style gives the editor STYLE.md and the examples', async () => {
    const base = { client: '', clientId: '', type: 'Ad', description: '', brief: 'Launch teaser', direction: '', brand: '', platform: 'tiktok', width: 1080, height: 1920, fps: 30, duration: 6, deadline: '', price: 0 }
    const project = await s.call('projects.create', { ...base, name: 'Styled teaser', styleId })
    await s.call('agent.handoff', { projectId: project.id, agent: 'manual', editorId: null, model: '', effort: '', role: 'editor', text: 'Build it', time: null, range: null, attachments: [], resume: false })
    const styleMd = join(project.dir, 'studio', 'STYLE.md')
    if (!existsSync(styleMd)) throw new Error('no STYLE.md')
    const text = readFileSync(styleMd, 'utf8')
    if (!text.includes('Kinetic SaaS ad') || !text.includes('a cut every half second') || !text.includes('The word-by-word hook')) throw new Error('STYLE.md is missing the rules or notes')
    const copied = readdirSync(join(project.dir, 'studio', 'style'))
    if (copied.length !== 2) throw new Error(`expected 2 copied examples, found ${copied.length}`)
    if (!readFileSync(join(project.dir, 'PROJECT_CONTEXT.md'), 'utf8').includes('studio/STYLE.md')) throw new Error('context does not point at the style')
    await page.reload(); await main.waitFor()
    await main.getByRole('button', { name: 'Styles', exact: true }).click()
    await page.getByTestId('style-detail').getByRole('button', { name: 'Styled teaser' }).waitFor()
  })

  await check('the New video dialog offers saved styles', async () => {
    await page.getByTestId('style-detail').getByRole('button', { name: 'New video in this style' }).click()
    await page.getByLabel('Project name').fill('Second styled video')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('combobox', { name: 'Style' }).getByText('Kinetic SaaS ad').waitFor()
    await s.shot('s-03-new-video')
    await page.keyboard.press('Escape')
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
