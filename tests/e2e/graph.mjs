/** Seeds a small studio and screenshots the Obsidian-style shell: graph, explorer, tabs and linked panel. */
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { launch, work } from './harness.mjs'

rmSync(join(work, 'graph'), { recursive: true, force: true })
const media = join(work, 'media-graph')
mkdirSync(media, { recursive: true })
const files = ['hero-pour', 'beans-macro', 'logo-lockup', 'end-card', 'team-shot', 'app-screen', 'gym-floor', 'podcast-cam'].map((name, i) => {
  const file = join(media, `${name}.png`)
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', `color=c=0x${(0x203040 + i * 0x101808).toString(16)}:s=320x180:d=1`, '-frames:v', '1', file])
  return file
})

const s = await launch('graph')
const { page } = s
const fail = []
const check = async (name, work) => { try { await work(); console.log(`ok  ${name}`) } catch (e) { fail.push(name); console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`) } }
try {
  await s.size(1600, 940)
  const client = (name, company, brands) => s.call('records.save', { kind: 'clients', id: null, data: { name, company, brands: brands.map((b, i) => ({ id: `b${i}`, name: b })) } })
  const northwind = await client('Northwind Coffee', 'Northwind Coffee Ltd', ['Main', 'Seasonal'])
  const lumen = await client('Lumen Fitness', 'Lumen', ['Lumen'])
  const atlas = await client('Atlas Studio', 'Atlas', [])
  const base = { type: 'Ad', description: '', brief: 'Test brief', direction: '', platform: 'tiktok', width: 1080, height: 1920, fps: 30, duration: 6, deadline: '', price: 0 }
  const make = (name, c, brand = '') => s.call('projects.create', { ...base, name, client: c.name, clientId: c.id, brand })
  const projects = [
    await make('Spring launch', northwind, 'Main'), await make('Holiday ad', northwind, 'Seasonal'), await make('Brand reel', northwind, 'Main'),
    await make('App promo 30s', lumen, 'Lumen'), await make('Member stories', lumen),
    await make('Podcast clips', atlas), await make('Product teaser', atlas),
    await s.call('projects.create', { ...base, name: 'Spec ad', client: '', clientId: '', brand: '' })
  ]
  for (const [i, p] of projects.entries()) await s.call('assets.import', { projectId: p.id, paths: [files[i % files.length], files[(i + 3) % files.length]] })
  await s.call('records.save', { kind: 'invoices', id: null, data: { clientId: northwind.id, projectId: projects[0].id, number: 'INV-0042', amount: 1200, currency: 'GBP', rate: 1, issuedAt: '2026-11-20', dueAt: '2026-12-20', status: 'sent', note: '' } })
  await s.call('records.save', { kind: 'invoices', id: null, data: { clientId: lumen.id, projectId: projects[3].id, number: 'INV-0047', amount: 800, currency: 'GBP', rate: 1, issuedAt: '2026-11-28', dueAt: '2026-12-28', status: 'sent', note: '' } })
  await page.reload()
  await page.getByRole('navigation', { name: 'Main' }).waitFor()

  await check('graph opens from the ribbon and draws', async () => {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Graph', exact: true }).click()
    await page.getByTestId('graph-view').waitFor()
    await page.waitForTimeout(2500)
    await s.shot('g-01-graph')
  })
  await check('explorer lists clients and their projects', async () => {
    const explorer = page.getByRole('complementary', { name: 'Explorer' })
    await explorer.getByRole('button', { name: 'Expand Northwind Coffee' }).click()
    await explorer.getByRole('button', { name: 'Spring launch' }).waitFor()
  })
  await check('selecting a client highlights it and fills the linked panel', async () => {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Graph', exact: true }).click()
    const linked = page.getByRole('complementary', { name: 'Linked items' })
    // Find the client in the explorer; opening it selects it, then the graph highlights it.
    await page.getByRole('complementary', { name: 'Explorer' }).getByPlaceholder('Find').fill('Northwind')
    await page.getByRole('complementary', { name: 'Explorer' }).getByRole('button', { name: /Northwind Coffee/ }).first().click()
    await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Graph', exact: true }).click()
    await linked.getByText('Projects · 3').waitFor()
    await page.waitForTimeout(1200)
    await s.shot('g-02-selected')
    await page.getByRole('radio', { name: 'Around selection' }).click()
    await page.waitForTimeout(1500)
    await s.shot('g-03-local')
    await page.getByRole('radio', { name: 'Whole studio' }).click()
  })
  await check('tabs: ctrl-click opens a second tab, closing returns', async () => {
    const before = await page.getByRole('tab').count()
    await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Finances', exact: true }).click({ modifiers: ['Control'] })
    await page.getByRole('heading', { name: 'Finances', level: 1 }).waitFor()
    if ((await page.getByRole('tab').count()) !== before + 1) throw new Error('no new tab')
    await s.shot('g-04-finances-tab')
    await page.getByRole('button', { name: 'Close Finances' }).click()
    if ((await page.getByRole('tab').count()) !== before) throw new Error('tab not closed')
  })
  await check('home and clients still render in the new shell', async () => {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Home', exact: true }).click()
    await page.waitForTimeout(800); await s.shot('g-05-home')
    await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Clients', exact: true }).click()
    await page.getByRole('heading', { name: 'Clients', level: 1 }).waitFor()
    await s.shot('g-06-clients')
  })
  await check('light theme graph', async () => {
    await s.call('settings.set', { theme: 'light' }); await page.reload(); await page.getByRole('navigation', { name: 'Main' }).waitFor()
    await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Graph', exact: true }).click()
    await page.waitForTimeout(2000); await s.shot('g-07-graph-light')
    await s.call('settings.set', { theme: 'dark' })
  })
  if (s.errors.length) console.log('console errors:\n' + s.errors.slice(0, 10).join('\n'))
} finally {
  await s.app.close()
}
if (fail.length) { console.log(`${fail.length} failed`); process.exit(1) }
