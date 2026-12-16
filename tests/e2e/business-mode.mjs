/**
 * Business on and off in the built app: a new install, the name question, every screen searched for business
 * words, switching on and off with data kept, and a delivery made with business off. Screenshots at both
 * sizes and in both themes. Its own .e2e folders; no agent usage and nothing is sent.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { launch, root, work } from './harness.mjs'

for (const name of ['mode', 'mode-skip']) rmSync(join(work, name), { recursive: true, force: true })
mkdirSync(join(work, 'media'), { recursive: true })
const images = [['0x1d3557', '0xe9c46a'], ['0x264653', '0xe76f51'], ['0x2a9d8f', '0x14213d']].map(([a, b], i) => {
  const file = join(work, 'media', `mode-${i}.png`)
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', `gradients=s=900x1600:c0=${a}:c1=${b}:d=1`, '-frames:v', '1', file])
  return file
})

let s = await launch('mode', {}, { asNew: true })
let { page } = s
let failed = 0
const assert = (cond, message) => { if (!cond) throw new Error(message) }
const check = async (title, fn) => {
  try { await fn(); console.log(`ok   ${title}`) }
  catch (error) { failed++; console.log(`FAIL ${title}: ${error.message.split('\n').slice(0, 3).join(' | ')}`); await s.shot(`mode-fail-${failed}`); await page.keyboard.press('Escape').catch(() => {}) }
}
const main = () => page.getByRole('navigation', { name: 'Main' })
const nav = async (label) => { await main().getByRole('button', { name: label, exact: true }).click(); await page.waitForTimeout(600) }
const settings = () => s.call('settings.get')
const businessSwitch = () => page.getByRole('switch', { name: /Business tools/ })

/** Words that only make sense to a business. The switch itself is the one place they belong. */
const WORDS = /\b(clients?|invoices?|prospects?|proposals?|portfolio|finances?|opportunit\w+|outreach|leads?|payments?|paid|revenue|profit|business|case stud\w+|follow-ups?|job listings?)\b|£/gi
/** Everything on screen that a person can read or hear: text, placeholders, labels and tooltips. */
const readable = () => page.evaluate(() => {
  const out = [document.body.innerText]
  for (const el of document.querySelectorAll('[placeholder],[aria-label],[title],textarea,input')) {
    for (const a of ['placeholder', 'aria-label', 'title']) if (el.getAttribute(a)) out.push(el.getAttribute(a))
    if (typeof el.value === 'string') out.push(el.value)
  }
  return out.join('\n')
})
const scan = async (where) => {
  const text = (await readable()).replaceAll(root, '').replaceAll('Business tools', '').replaceAll('Clients, leads, proposals, invoices and money.', '')
  const hits = [...text.matchAll(WORDS)].map((m) => text.slice(Math.max(0, m.index - 30), m.index + 40).replace(/\s+/g, ' '))
  assert(!hits.length, `${where}: ${[...new Set(hits)].slice(0, 6).join(' ¦ ')}`)
}
const search = async (words) => {
  await page.keyboard.press('Control+k')
  const box = page.getByPlaceholder(/Search projects, commands/)
  await box.fill(words)
  await page.waitForTimeout(400)
  const options = await page.getByRole('option').allInnerTexts()
  await page.keyboard.press('Escape')
  await page.waitForTimeout(250)
  return options
}
/** The page named, reloaded in each theme so the sky redraws too; Home is also shown scrolled. */
const both = async (file, label) => {
  for (const theme of ['dark', 'light']) {
    await page.evaluate((t) => window.studio.invoke('settings.set', { theme: t }), theme)
    await reload()
    await nav(label)
    for (const [w, h] of [[1600, 940], [1100, 680]]) {
      await s.size(w, h)
      await page.waitForTimeout(900)
      await s.shot(`mode-${file}-${theme}-${w}`)
      if (label === 'Home') {
        await page.locator('main .overflow-auto').first().evaluate((el) => el.scrollTo(0, 1e5))
        await page.waitForTimeout(500)
        await s.shot(`mode-${file}-${theme}-${w}-end`)
        await page.locator('main .overflow-auto').first().evaluate((el) => el.scrollTo(0, 0))
      }
    }
  }
  await s.size(1600, 940)
}
const reload = async () => { await page.reload(); await main().waitFor(); await page.waitForTimeout(1500) }
const PAGES = ['Home', 'Projects', 'Assets', 'Styles', 'Library', 'Editors', 'Render queue', 'Graph', 'Settings']

try {
  await s.size(1600, 940)
  await check('a new install asks for a name once, and starts with business off', async () => {
    await page.getByRole('dialog', { name: "What's your name or studio?" }).waitFor()
    await page.waitForTimeout(1800)
    await s.shot('mode-name')
    await scan('name question')
    await page.getByRole('textbox', { name: 'Your name or studio' }).fill('Harbour Films')
    await page.keyboard.press('Enter')
    await page.getByRole('dialog').waitFor({ state: 'detached' })
    const now = await settings()
    assert(now.businessName === 'Harbour Films' && now.nameAsked && !now.businessTools, JSON.stringify([now.businessName, now.nameAsked, now.businessTools]))
    await reload()
    assert(!(await page.getByRole('dialog').count()), 'asked again')
  })

  await check('the empty screens have no business in them', async () => {
    assert(!(await main().getByRole('button', { name: 'Business', exact: true }).count()), 'the sidebar has Business')
    for (const p of PAGES) { await nav(p); await scan(`${p}, empty`) }
    await nav('Home')
    await s.shot('mode-home-empty')
  })

  await check('a video is made with no client or price', async () => {
    await s.chooses([images[0]])
    await page.getByRole('button', { name: 'New video' }).first().click()
    await page.getByLabel('Project name').fill('Harbour teaser')
    await page.getByLabel('Target length (seconds)').fill('2')
    await scan('New video, format')
    await s.shot('mode-new-video')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Brief and script').fill('Two second teaser. Headline: Out to sea.')
    await scan('New video, brief')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Choose files' }).click()
    await scan('New video, footage')
    await page.getByRole('button', { name: 'Create project' }).click()
    await page.getByTestId('agent-panel').waitFor({ timeout: 120_000 })
    await page.getByRole('button', { name: 'Play', exact: true }).and(page.locator(':not([disabled])')).waitFor({ timeout: 90_000 })
  })
  const [project] = await s.call('projects.list')

  await check('the workspace has no business in it', async () => {
    await page.waitForTimeout(1500)
    await scan('workspace')
    for (const tab of ['Scenes', 'Brief', 'Parameters', 'Assets']) {
      await page.getByTestId('left-tabs').getByRole('radio', { name: tab }).or(page.getByTestId('left-tabs').getByRole('button', { name: tab })).first().click()
      await page.waitForTimeout(300)
      await scan(`workspace, ${tab}`)
    }
    await page.getByRole('combobox', { name: 'Project status' }).click()
    await page.waitForTimeout(300)
    const options = await page.getByRole('option').allInnerTexts()
    assert(options.includes('Brief') && options.includes('Out for review'), options.join(', '))
    await scan('status menu')
    await page.keyboard.press('Escape')
  })

  await check('pasted feedback becomes issues', async () => {
    await page.getByRole('button', { name: 'QA', exact: true }).or(page.getByRole('radio', { name: 'QA', exact: true })).or(page.getByRole('tab', { name: 'QA', exact: true })).first().click()
    await page.getByTestId('qa-panel').waitFor()
    await scan('QA')
    await page.getByRole('button', { name: 'Paste feedback' }).click()
    await page.getByRole('textbox', { name: 'Feedback' }).fill('0:01 logo bigger')
    await scan('paste feedback')
    await page.getByRole('button', { name: 'Add as issues' }).click()
    await page.getByText('Feedback: logo bigger').waitFor()
    await page.getByText('Round 1', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Ask the editor for a QA review' }).click()
    await page.waitForTimeout(400)
    await scan('QA with feedback')
    await s.shot('mode-qa')
  })

  await check('a delivery carries the name and no client', async () => {
    let job = await s.call('render.enqueue', { projectId: project.id, settings: { preset: 'tiktok', format: 'mp4', fps: 30, resolution: 'native', gpu: false, quality: 'draft' } })
    for (let i = 0; i < 300 && !['completed', 'failed', 'cancelled'].includes(job.status); i++) { await page.waitForTimeout(1000); job = (await s.call('render.list')).find((j) => j.id === job.id) }
    assert(job.status === 'completed', `render ${job.status}: ${job.error ?? ''}`)
    await nav('Render queue')
    await scan('Render queue with a render')
    await page.getByRole('button', { name: 'Deliver', exact: true }).click()
    await page.waitForTimeout(500)
    await scan('Deliver')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(400)
    for (const item of [/Choose cover/, /review page/]) {
      await page.getByTestId('render-more').first().click()
      await page.getByRole('menuitem', { name: item }).click()
      await page.waitForTimeout(500)
      await scan(String(item))
      await page.keyboard.press('Escape')
      await page.waitForTimeout(400)
    }
    const folder = await s.call('render.deliver', { id: job.id, includeSource: false, zip: true })
    const readme = readFileSync(join(folder, 'README.txt'), 'utf8')
    assert(/videos/.test(folder) && !/no-client/.test(folder), folder)
    assert(readme.includes('Harbour Films') && !/client/i.test(readme), readme.slice(0, 300))
    assert(!/client/i.test(readFileSync(join(folder, 'delivery.json'), 'utf8')), 'delivery.json mentions a client')
    const made = await s.call('review.make', { id: job.id, zip: false })
    const html = readFileSync(made.page, 'utf8')
    assert(html.includes('Harbour Films') && !/\bclient\b/i.test(html.replace(/<script[\s\S]*<\/script>/, '')), 'review page')
  })

  // More videos, so Home has recent ones to show.
  for (const [i, name] of ['Night market reel', 'Studio tour', 'Trail shoes launch'].entries()) {
    const p = await s.call('projects.create', { ...project, name, deadline: i === 1 ? new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10) : '', client: '', clientId: '', styleId: '' })
    await s.call('assets.import', { projectId: p.id, paths: [images[(i + 1) % 3]] })
  }
  await reload()

  await check('Home with business off is about the videos', async () => {
    await page.getByText('Recent projects').waitFor()
    await page.getByText('1 video due this week.').waitFor()
    for (const gone of ['Needs you', 'Your weeks', 'Open the graph', 'On the go', 'Editors ready']) assert(!(await page.locator('main').getByText(gone).count()), `${gone} is on Home`)
    await scan('Home')
    await both('home-off', 'Home')
  })

  await check('commands and search have no business in them', async () => {
    await page.keyboard.press('Control+k')
    await page.waitForTimeout(400)
    await scan('command menu')
    await page.keyboard.press('Escape')
    assert((await search('settings')).includes('Settings'), 'search finds nothing at all')
    for (const words of ['client', 'invoice', 'payment', 'expense', 'log time', 'prospect', 'job listing', 'portfolio', 'finances']) {
      const bad = (await search(words)).filter((t) => t.match(WORDS) || /expense|log time/i.test(t))
      assert(!bad.length, `${words}: ${bad.join(', ')}`)
    }
  })

  await check('switching on works at once', async () => {
    await nav('Settings')
    await both('settings-off', 'Settings')
    await businessSwitch().click()
    await main().getByRole('button', { name: 'Business', exact: true }).waitFor({ timeout: 3000 })
    await page.locator('[data-settings-section="Business"]').waitFor({ timeout: 3000 })
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Business', exact: true }).waitFor({ timeout: 3000 })
    await both('settings-on', 'Settings')
    await nav('Home')
    for (const back of ['Needs you', 'Your weeks', 'On the go', 'Editors ready', 'Open the graph']) await page.locator('main').getByText(back).first().waitFor({ timeout: 3000 })
    assert((await search('new client')).some((t) => /Create a client/.test(t)), 'no Create a client command')
  })

  let before
  const saved = async () => JSON.stringify(await Promise.all(['clients', 'invoices', 'prospects'].map((kind) => s.call('records.list', { kind }))))
  await check('with business on, work is kept for a client', async () => {
    const client = await s.call('records.save', { kind: 'clients', id: null, data: { name: 'Northwind Audio' } })
    await s.call('records.save', { kind: 'invoices', id: null, data: { number: 'INV-77', clientId: client.id, amount: 250, status: 'sent', dueAt: '2026-01-02' } })
    await s.call('records.save', { kind: 'prospects', id: null, data: { company: 'Beta Coffee', followUp: '2026-01-03' } })
    await s.call('projects.update', { id: project.id, patch: { client: 'Northwind Audio', clientId: client.id, price: 500 } })
    before = await saved()
    await reload()
    await page.getByText('Northwind Audio').first().waitFor()
    await both('home-on', 'Home')
    const kinds = (await s.call('business.reminders', { days: 7 })).map((r) => r.kind)
    assert(kinds.includes('invoice') && kinds.includes('prospect') && kinds.includes('deadline'), kinds.join())
  })

  await check('switching off hides all of it, everywhere', async () => {
    await nav('Settings')
    await businessSwitch().click()
    await main().getByRole('button', { name: 'Business', exact: true }).waitFor({ state: 'detached', timeout: 3000 })
    const hidden = async (where) => { await scan(where); assert(!/Northwind|INV-77|Beta Coffee/.test(await readable()), `${where} shows saved business data`) }
    for (const p of PAGES) { await nav(p); await hidden(`${p}, with data`) }
    await nav('Projects')
    for (const view of ['List', 'Board', 'Grid']) {
      await page.getByRole('radio', { name: view }).or(page.getByRole('button', { name: view, exact: true })).first().click()
      await page.waitForTimeout(400)
      await hidden(`Projects, ${view}`)
      if (view === 'List') await both('projects-list-off', 'Projects')
    }
    await page.getByText('Harbour teaser').first().click()
    await page.getByTestId('agent-panel').waitFor({ timeout: 60_000 })
    await page.waitForTimeout(2500)
    await hidden('workspace, with data')
    assert(!(await search('Northwind')).some((t) => /Northwind/.test(t)), 'search finds the client')
    assert((await s.call('business.reminders', { days: 7 })).every((r) => r.kind === 'deadline'), 'reminders')
    await nav('Graph')
    await page.waitForTimeout(1500)
    await both('graph-off', 'Graph')
  })

  await check('switching on again brings everything back as it was', async () => {
    assert(await saved() === before, 'records changed while off')
    await nav('Settings')
    await businessSwitch().click()
    await main().getByRole('button', { name: 'Business', exact: true }).waitFor()
    assert(await saved() === before, 'records changed')
    const p = (await s.call('projects.list')).find((x) => x.id === project.id)
    assert(p.client === 'Northwind Audio' && p.price === 500, 'client or price lost')
    await main().getByRole('button', { name: 'Business', exact: true }).click()
    await nav('Clients')
    await page.getByText('Northwind Audio').first().waitFor()
  })

  await check('nothing was logged as an error', async () => { assert(!s.errors.length, s.errors.slice(0, 5).join(' | ')) })
  await s.app.close()

  s = await launch('mode-skip', {}, { asNew: true })
  page = s.page
  await check('skipping the name is remembered', async () => {
    await page.getByRole('dialog', { name: "What's your name or studio?" }).waitFor()
    await page.waitForTimeout(1500)
    await page.getByRole('button', { name: 'Skip' }).click()
    await page.getByRole('dialog').waitFor({ state: 'detached' })
    await reload()
    assert(!(await page.getByRole('dialog').count()), 'asked again')
    const now = await settings()
    assert(now.nameAsked && now.businessName === '', JSON.stringify(now.businessName))
    await nav('Settings')
    assert(await page.getByRole('textbox', { name: 'Your name or studio' }).inputValue() === '', 'a name is shown')
  })
} finally {
  await s.app.close().catch(() => {})
}
assert(existsSync(join(work, 'shots')) && readdirSync(join(work, 'shots')).length, 'no screenshots')
console.log(failed ? `${failed} FAILED` : 'ALL PASSED')
process.exitCode = failed ? 1 : 0
