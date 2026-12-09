/** Upgrade set W: bin, storage, burnt-in captions, results and case studies, capacity, versions, hooks. */
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.hoisted(() => { process.env.MADE_STUDIO_DATA_DIR = `${process.env.TEMP ?? '/tmp'}/made-studio-w-${process.pid}/data` })
vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), setPath: () => {} }, shell: { trashItem: async () => {} } }))

const B = await import('../src/shared/business')
const { Business } = await import('../src/main/business')
const { Database } = await import('../src/main/db')
const { SettingsStore } = await import('../src/main/settings')
const { dirs } = await import('../src/main/env')

const store = () => {
  const db = new Database(join(mkdtempSync(join(tmpdir(), 'msw-')), 'db.sqlite'))
  const settings = new SettingsStore(db)
  const projects = { list: () => [], get: () => { throw new Error('none') } } as never
  return { db, business: new Business(db, projects, settings, { listTemplates: () => [] } as never) }
}

describe('W5 bin for business records', () => {
  it('a deleted invoice leaves lists and figures, and Restore relinks its payments', () => {
    const { business } = store()
    const invoice = business.save('invoices', null, { number: 'MBO-7', amount: 300, status: 'sent', issuedAt: '2026-12-01', dueAt: '2026-12-15' })
    const payment = business.save('payments', null, { amount: 100, receivedAt: '2026-12-03', invoiceId: invoice.id })
    business.remove('invoices', invoice.id)
    expect(business.list('invoices')).toEqual([])
    expect(() => business.get('invoices', invoice.id)).toThrow()
    expect(business.get('payments', payment.id).invoiceId).toBe('')
    const [entry] = business.bin()
    expect(entry).toMatchObject({ kind: 'invoices', id: invoice.id, label: 'Invoice MBO-7 · £300.00' })
    expect(new Date(entry.purgeAt).getTime() - new Date(entry.deletedAt).getTime()).toBe(30 * 86_400_000)
    business.restore('invoices', invoice.id)
    expect(business.list('invoices').map((i) => i.id)).toEqual([invoice.id])
    expect(business.get('payments', payment.id).invoiceId).toBe(invoice.id)
    expect(business.bin()).toEqual([])
  })

  it('a deleted record cannot be edited, and Delete for good only works from the bin', () => {
    const { business } = store()
    const client = business.save('clients', null, { name: 'Northwind' })
    expect(() => business.purge('clients', client.id)).toThrow('not in the bin')
    business.remove('clients', client.id)
    expect(() => business.save('clients', client.id, { name: 'Edited' })).toThrow()
    business.purge('clients', client.id)
    expect(business.bin()).toEqual([])
    expect(() => business.restore('clients', client.id)).toThrow()
  })

  it('a portfolio piece keeps its files in the bin and gets them back', () => {
    const { business } = store()
    const piece = business.save('portfolio', null, { title: 'Spring launch' })
    const folder = join(dirs.portfolio, piece.id)
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'thumb.png'), 'png')
    business.remove('portfolio', piece.id)
    expect(existsSync(folder)).toBe(false)
    business.restore('portfolio', piece.id)
    expect(existsSync(join(folder, 'thumb.png'))).toBe(true)
  })

  it('removes records binned more than 30 days ago, and only those', () => {
    const { business, db } = store()
    const old = business.save('expenses', null, { description: 'Old plan', amount: 10, spentAt: '2026-10-01' })
    const recent = business.save('expenses', null, { description: 'New plan', amount: 12, spentAt: '2026-12-01' })
    business.remove('expenses', old.id)
    business.remove('expenses', recent.id)
    db.run('UPDATE records SET deletedAt = ? WHERE id = ?', '2026-10-01T00:00:00.000Z', old.id)
    expect(business.purgeExpired(new Date('2026-12-09T00:00:00Z'))).toBe(1)
    expect(business.bin().map((e) => e.id)).toEqual([recent.id])
  })

  it('names records for the bin and the Undo toast', () => {
    expect(B.recordLabel('clients', { name: 'Northwind' })).toBe('Northwind')
    expect(B.recordLabel('time', { minutes: 90, note: 'Grade' })).toBe('90 min · Grade')
    expect(B.recordLabel('payments', { amount: 50, date: '' })).toBe('Payment · £50.00')
    expect(B.recordLabel('proposals', {})).toBe('Proposal')
  })
})
