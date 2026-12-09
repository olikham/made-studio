/**
 * Upgrade set W against the built app. Grows with each item: the bin (W5) first.
 * Uses its own copy of .e2e/smoke; never the real data folders. Nothing is sent anywhere.
 */
import { cpSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { launch, work } from './harness.mjs'

const name = 'w-series'
rmSync(join(work, name), { recursive: true, force: true })
cpSync(join(work, 'smoke'), join(work, name), { recursive: true })
const db = new DatabaseSync(join(work, name, 'data', 'made-studio.db'))
const project = db.prepare('SELECT id, dir FROM projects LIMIT 1').get()
const smokeRoot = join(work, 'smoke', 'projects')
if (project.dir.toLowerCase().startsWith(smokeRoot.toLowerCase())) {
  project.dir = join(work, name, 'projects', project.dir.slice(smokeRoot.length + 1))
  db.prepare('UPDATE projects SET dir = ? WHERE id = ?').run(project.dir, project.id)
}
db.close()

const s = await launch(name, { MADE_STUDIO_PROJECTS_ROOT: join(work, name, 'projects') })
const { page } = s
const results = []
const check = async (title, fn) => {
  const started = Date.now()
  try { await fn(); results.push({ name: title, ok: true }); console.log(`ok   ${title} (${((Date.now() - started) / 1000).toFixed(1)}s)`) }
  catch (error) { results.push({ name: title, ok: false, error: error.message }); console.log(`FAIL ${title}: ${error.message.split('\n')[0]}`); await s.shot(`w-fail-${results.length}`); await page.keyboard.press('Escape').catch(() => {}) }
}
const assert = (cond, message) => { if (!cond) throw new Error(message) }
const nav = (label) => page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: label, exact: true }).click()

try {
  // ------------------------------------------------------------------ W5 bin
  await check('W5: deleting a client offers Undo, and Undo brings it back', async () => {
    const client = await s.call('records.save', { kind: 'clients', id: null, data: { name: 'Bin Test Ltd' } })
    await nav('Clients')
    await page.getByText('Bin Test Ltd').first().click()
    await page.getByRole('button', { name: 'Delete client' }).click()
    const toast = page.locator('[data-sonner-toast]').filter({ hasText: 'Client moved to the bin' })
    await toast.waitFor({ timeout: 5000 })
    assert(!(await s.call('records.list', { kind: 'clients' })).some((c) => c.id === client.id), 'client still listed after delete')
    await toast.getByRole('button', { name: 'Undo' }).click()
    await page.waitForFunction(async (id) => (await window.studio.invoke('records.list', { kind: 'clients' })).some((c) => c.id === id), client.id, { timeout: 5000 })
    await s.shot('w5-01-undo')
  })

  await check('W5: Settings → Bin restores a deleted invoice and relinks its payment', async () => {
    const invoice = await s.call('records.save', { kind: 'invoices', id: null, data: { number: 'BIN-1', amount: 240, status: 'sent', issuedAt: '2026-12-01', dueAt: '2026-12-20' } })
    const payment = await s.call('records.save', { kind: 'payments', id: null, data: { amount: 40, receivedAt: '2026-12-02', invoiceId: invoice.id } })
    await s.call('records.remove', { kind: 'invoices', id: invoice.id })
    assert((await s.call('records.list', { kind: 'payments' })).find((p) => p.id === payment.id).invoiceId === '', 'payment kept its link while binned')
    await nav('Settings')
    const bin = page.locator('[data-settings-section="Bin"]')
    await bin.scrollIntoViewIfNeeded()
    const row = bin.getByTestId('bin-list').locator('li').filter({ hasText: 'Invoice BIN-1' })
    await row.waitFor({ timeout: 5000 })
    assert(/gone for good/.test(await row.textContent()), 'no purge date shown')
    await s.shot('w5-02-bin')
    await row.getByRole('button', { name: 'Restore' }).click()
    await row.waitFor({ state: 'detached', timeout: 5000 })
    assert((await s.call('records.list', { kind: 'payments' })).find((p) => p.id === payment.id).invoiceId === invoice.id, 'payment not relinked')
  })

  await check('W5: Delete for good asks first, then removes it from the bin', async () => {
    const piece = await s.call('records.save', { kind: 'expenses', id: null, data: { description: 'Old plugin', amount: 9, spentAt: '2026-12-01' } })
    await s.call('records.remove', { kind: 'expenses', id: piece.id })
    await nav('Projects'); await nav('Settings')
    const row = page.getByTestId('bin-list').locator('li').filter({ hasText: 'Old plugin' })
    await row.scrollIntoViewIfNeeded()
    await row.getByRole('button', { name: 'Delete for good' }).click()
    const dialog = page.getByRole('dialog', { name: 'Delete for good?' })
    await dialog.waitFor()
    assert(/cannot be undone/.test(await dialog.textContent()), 'no warning in the question')
    await dialog.getByRole('button', { name: 'Delete for good' }).click()
    await row.waitFor({ state: 'detached', timeout: 5000 })
    assert(!(await s.call('records.bin')).some((e) => e.id === piece.id), 'still in the bin')
  })

  const bad = s.errors.filter((e) => !/favicon|ResizeObserver/.test(e))
  await check('no console errors', async () => assert(!bad.length, bad.slice(0, 3).join(' | ')))
} finally {
  console.log(`${results.filter((r) => r.ok).length}/${results.length} passed`)
  await s.app.close()
}
process.exit(results.every((r) => r.ok) ? 0 : 1)
