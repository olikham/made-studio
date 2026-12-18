/**
 * The app shows, it does not explain. Counts the words a person sees on each simple screen and fails when one
 * grows past its limit, so wordiness cannot creep back. A person's own names (marked data-own) do not count.
 */
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { goTo, launch, newVideo, work } from './harness.mjs'

/** The most words each screen may show. Raising one is a design decision, not a fix. */
const LIMITS = { 'Home, empty': 20, Home: 20, Start: 12, Compose: 40, Media: 40, Animations: 25 }

rmSync(join(work, 'words'), { recursive: true, force: true })
const s = await launch('words', {}, { asNew: true })
const { page } = s
let failed = 0
const words = (within) => page.evaluate((within) => {
  const root = document.querySelector(within)
  const seen = (e) => {
    const b = e.getBoundingClientRect(), c = getComputedStyle(e)
    return b.width > 1 && b.height > 1 && c.visibility !== 'hidden' && !e.closest('[data-own],[data-sonner-toaster],[data-base-ui-inert] [role=dialog]')
  }
  const found = []
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let line = null
  while (walk.nextNode()) {
    const box = walk.currentNode.parentElement
    if (['SCRIPT', 'STYLE'].includes(box.tagName) || !seen(box)) continue
    // A word animated letter by letter is one word.
    const letters = box.closest('.letter-in')?.parentElement
    if (letters && letters === line && walk.currentNode.textContent.trim().length === 1) { found[found.length - 1] += walk.currentNode.textContent; continue }
    line = letters
    found.push(...(walk.currentNode.textContent.match(/[\p{L}][\p{L}'’]+|\p{L}(?=$)/gu) ?? []))
  }
  root.querySelectorAll('input[placeholder],textarea[placeholder]').forEach((e) => { if (!e.value && seen(e)) found.push(...e.placeholder.split(/\s+/)) })
  return found
}, within)
const check = async (screen, within = 'body') => {
  const found = await words(within), ok = found.length <= LIMITS[screen]
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${screen}: ${found.length} words, limit ${LIMITS[screen]}${ok ? '' : ` (${found.join(' ')})`}`)
}
try {
  await s.size(1600, 940)
  await s.call('settings.set', { nameAsked: true })
  await page.reload()
  await page.locator('nav[aria-label="Main"]').waitFor()
  await page.waitForTimeout(3000)
  await check('Home, empty')
  await newVideo(page, { name: 'A video with a very long name of its own', look: (what) => (what === 'shapes' ? check('Start', '[data-testid="start"]') : null) })
  await goTo(page, 'Home'); await newVideo(page, { name: 'Composed', compose: true })
  const composed = (await s.call('projects.list')).find((p) => p.name === 'Composed')
  for (const ask of ['A big number', 'Our name lands']) await s.call('compose.do', { projectId: composed.id, op: { do: 'add', ask } })
  await page.getByTestId('scenes').getByRole('listitem').nth(1).getByRole('button').click(); await page.waitForTimeout(1500)
  await check('Compose')
  await goTo(page, 'Home'); await page.waitForTimeout(1500)
  await check('Home')
  for (const name of ['Media', 'Animations']) { await goTo(page, name); await page.waitForTimeout(1000); await check(name, 'main') }
  if (s.errors.length) { failed++; console.log(`console errors: ${s.errors.slice(0, 5).join(' | ')}`) }
} catch (error) { failed++; console.log(`FAIL ${error.message}`); await s.shot('words-fail') } finally { await s.app.close() }
process.exitCode = failed ? 1 : 0
