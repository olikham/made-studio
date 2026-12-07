/**
 * House skills and edit routing against the built app. A temporary home folder holds one HyperFrames skill
 * and one After Effects skill, so nothing in your own skills folder is read. No editor usage.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, work } from './harness.mjs'

const name = 'skills'
rmSync(join(work, name), { recursive: true, force: true })
const home = join(work, name, 'home')
const skill = (id, body) => {
  mkdirSync(join(home, '.claude', 'skills', id), { recursive: true })
  writeFileSync(join(home, '.claude', 'skills', id, 'SKILL.md'), `---\nname: ${id}\ndescription: ${id} taste\n---\n${body}\n`)
}
skill('mograph', 'Kinetic type, built in HyperFrames.')
skill('podcast-ae', 'Build the comp in After Effects with ExtendScript and render with aerender.')

const s = await launch(name, { USERPROFILE: home, HOME: home })
const { page } = s
const fail = []
const check = async (title, run) => { try { await run(); console.log(`ok   ${title}`) } catch (e) { fail.push(title); console.log(`FAIL ${title}: ${e.message.split('\n')[0]}`); await s.shot(`k-fail-${fail.length}`) } }
const assert = (cond, message) => { if (!cond) throw new Error(message) }
try {
  await s.size(1600, 940)
  await check('skills: Made Studio\'s own talking-head skill is on, the Adobe one is flagged and off', async () => {
    const skills = await s.call('skills.list')
    const byName = Object.fromEntries(skills.map((k) => [k.name, k]))
    assert(byName['talking-head']?.bundled && byName['talking-head'].on, `talking-head: ${JSON.stringify(byName['talking-head'])}`)
    assert(byName['podcast-ae']?.adobe && !byName['podcast-ae'].on, `podcast-ae: ${JSON.stringify(byName['podcast-ae'])}`)
    assert(byName.mograph?.on && !byName.mograph.adobe, 'mograph should be on')
    await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Settings', exact: true }).click()
    const list = page.getByTestId('house-skills')
    await list.waitFor({ timeout: 15_000 })
    await list.getByText('talking-head · Made Studio · made for HyperFrames').waitFor({ timeout: 5000 })
    if (await list.locator('details').count()) await list.locator('summary').click()
    await list.getByText('podcast-ae · needs Adobe').waitFor({ timeout: 5000 })
    await list.getByText('talking-head · Made Studio').scrollIntoViewIfNeeded()
    await s.shot('k-01-house-skills')
  })
  await check('switching a Made Studio skill off is remembered', async () => {
    const list = page.getByTestId('house-skills')
    await list.getByRole('switch', { name: /talking-head/ }).click()
    await page.waitForTimeout(400)
    const settings = await s.call('settings.get')
    assert(settings.houseSkills.includes('-talking-head') && settings.houseSkills.includes('mograph'), `saved: ${JSON.stringify(settings.houseSkills)}`)
    assert(!(await s.call('skills.list')).find((k) => k.name === 'talking-head').on, 'still on')
  })
  await check('no console errors', async () => assert(!s.errors.length, s.errors.join(' | ')))
} finally {
  await s.app.close()
}
console.log(fail.length ? `${fail.length} failed` : 'all passed')
process.exit(fail.length ? 1 : 0)
