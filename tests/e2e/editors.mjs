/**
 * The AI accounts in Settings against the built app. Uses this computer's own Claude and ChatGPT sign-ins.
 * Reading ChatGPT limits uses no allowance. With --live it also presses Check on the Claude card,
 * which sends one tiny Haiku prompt.
 */
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { goTo, launch, work } from './harness.mjs'

const live = process.argv.includes('--live')
rmSync(join(work, 'editors'), { recursive: true, force: true })
const s = await launch('editors')
const { page, call } = s
const results = []
const check = async (name, fn) => {
  const started = Date.now()
  try { await fn(); results.push({ name, ok: true }); console.log(`ok   ${name} (${((Date.now() - started) / 1000).toFixed(1)}s)`) }
  catch (error) { results.push({ name, ok: false, error: error.message }); console.log(`FAIL ${name}: ${error.message.split('\n')[0]}`); await s.shot(`ed-fail-${results.length}`); await page.keyboard.press('Escape') }
}
const assert = (cond, message) => { if (!cond) throw new Error(message) }
/** Click a page in the sidebar, opening the Business group first when the page sits inside it. */
const nav = (label) => goTo(page, label)
const card = (name) => page.locator(`[data-editor-card="${name}"]`)

try {
  await s.size(1400, 900)
  const editors = await call('editors.list')
  const codex = editors.find((e) => e.provider === 'codex' && e.signedIn)
  const claude = editors.find((e) => e.provider === 'claude' && e.signedIn)

  await check('the accounts are in Settings, one card each plus an add tile', async () => {
    await nav('AI accounts')
    await page.getByTestId('accounts').waitFor()
    for (const e of editors) await card(e.name).waitFor()
    const tile = page.getByRole('button', { name: 'Add account' })
    await tile.waitFor()
    const box = await card(editors[0].name).boundingBox()
    const tbox = await tile.boundingBox()
    assert(box && tbox && Math.abs(tbox.width - box.width) < 2 && Math.abs(tbox.height - box.height) < 2, 'add tile does not match the cards')
  })

  await check('ChatGPT limits load by themselves (5-hour and weekly)', async () => {
    assert(codex, 'no signed-in ChatGPT editor on this computer')
    const meters = card(codex.name).getByRole('meter')
    await page.waitForFunction((name) => {
      const ms = document.querySelectorAll(`[data-editor-card="${name}"] [role=meter]`)
      return ms.length === 2 && [...ms].every((m) => m.getAttribute('aria-valuenow') !== null)
    }, codex.name, { timeout: 40_000 })
    assert(await meters.count() === 2, 'expected two meters')
    assert(/Resets .* from ChatGPT/.test(await card(codex.name).locator('[title*="Resets"]').first().getAttribute('title')), 'when it resets is not on hover')
    const stored = (await call('editors.list')).find((e) => e.id === codex.id).usage
    assert(stored.fiveHour && stored.week && stored.source === 'live', `not stored: ${JSON.stringify(stored)}`)
    await s.shot('ed-01-page')
  })

  if (live) {
    await check('Check on a Claude editor reads both windows (one tiny Haiku prompt)', async () => {
      assert(claude, 'no signed-in Claude editor on this computer')
      await page.getByRole('button', { name: `${claude.name} options` }).click(); await page.getByRole('menuitem', { name: /Check limits/ }).click()
      await card(claude.name).locator('[title*="via Check"]').first().waitFor({ timeout: 90_000 })
      const usage = (await call('editors.list')).find((e) => e.id === claude.id).usage
      assert(usage.fiveHour && usage.week && usage.source === 'check', `not stored: ${JSON.stringify(usage)}`)
      await s.shot('ed-02-claude-checked')
    })
  }

  await check('the plus tile adds an account', async () => {
    await page.getByRole('button', { name: 'Add account' }).click()
    await page.getByRole('dialog', { name: 'Add an editor' }).waitFor()
    await s.shot('ed-03-add')
    await page.getByRole('button', { name: 'Cancel' }).click()
    await page.getByRole('dialog').waitFor({ state: 'detached' })
  })

  await check('the card menu opens its settings', async () => {
    const name = editors[0].name
    await page.getByRole('button', { name: `${name} options` }).click()
    await page.getByRole('menuitem', { name: 'Account settings' }).click()
    await page.getByRole('dialog', { name: `${name} settings` }).waitFor()
    await page.getByLabel(`${name} model`).waitFor()
    await page.keyboard.press('Escape')
    await page.getByRole('dialog').waitFor({ state: 'detached' })
  })

  await check('the ring in the title bar shows every account, and leads to them', async () => {
    await nav('Home')
    await page.getByRole('button', { name: 'AI accounts' }).click()
    const list = page.getByTestId('allowance')
    for (const e of editors) await list.getByText(e.name, { exact: true }).waitFor()
    assert(await list.getByRole('meter').count() === editors.filter((e) => e.signedIn).length * 2, 'a ring is missing')
    await page.waitForTimeout(700); await s.shot('ed-06-ring')
    await list.getByRole('button', { name: 'Manage' }).click()
    await page.getByTestId('accounts').waitFor()
  })

  await check('narrow window and light theme', async () => {
    await s.size(900, 800)
    await page.waitForTimeout(400)
    const overflow = await page.getByTestId('accounts').evaluate((el) => el.scrollWidth > el.clientWidth + 1)
    assert(!overflow, 'page scrolls sideways')
    await s.shot('ed-04-narrow')
    await call('settings.set', { theme: 'light' })
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    await s.size(1400, 900)
    await page.waitForTimeout(400)
    await s.shot('ed-05-light')
    await call('settings.set', { theme: 'dark' })
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  })
} finally {
  console.log('console errors:', JSON.stringify(s.errors.slice(0, 10), null, 1))
  writeFileSync(join(work, 'results-editors.json'), JSON.stringify(results, null, 2))
  await s.app.close()
  const failed = results.filter((r) => !r.ok).length
  console.log(`${results.length - failed}/${results.length} passed`)
  process.exitCode = failed ? 1 : 0
}
