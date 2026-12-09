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

describe('W4 storage', async () => {
  const S = await import('../src/shared/storage')
  const Z = await import('../src/main/zip')
  const { Storage } = await import('../src/main/storage')
  const { Projects } = await import('../src/main/projects')
  const { readFileSync } = await import('node:fs')
  const { writeFile } = await import('node:fs/promises')

  const job = (p: Partial<import('../src/shared/types').RenderJob> & { quality?: 'draft' | 'looks' | 'delivery' }) => ({
    id: crypto.randomUUID(), projectId: 'p1', projectName: 'P', status: 'completed', progress: 1, stage: '', output: 'x.mp4', error: null,
    createdAt: '2026-10-01T00:00:00Z', startedAt: null, finishedAt: '2026-10-01T00:10:00Z', size: 1, qa: [], url: null, delivered: null,
    ...p, settings: { preset: 'shorts', format: 'mp4', quality: p.quality ?? 'draft', fps: 30, resolution: 'native', gpu: false }
  }) as import('../src/shared/types').RenderJob

  it('tidies only old, undelivered draft or review renders, never the newest of a project', () => {
    const now = new Date('2026-12-09T00:00:00Z')
    const old = job({})
    const delivered = job({ delivered: 'C:/x' })
    const best = job({ quality: 'delivery' })
    const recent = job({ finishedAt: '2026-12-08T00:00:00Z' })
    const newest = job({ projectId: 'p2', finishedAt: '2026-11-01T00:00:00Z' })
    const running = job({ status: 'rendering', finishedAt: null })
    const failed = job({ status: 'failed', quality: 'looks' })
    const out = S.removableRenders([old, delivered, best, recent, newest, running, failed], now, 30).map((j) => j.id)
    expect(out.sort()).toEqual([old.id, failed.id].sort())
  })

  it('leaves packages and caches out of an archive and reads sizes plainly', () => {
    expect(['node_modules/a.js', '.hyperframes/x', 'assets/clip.mp4', 'renders/v1.mp4', '.studio/footage/a.json'].map(S.archiveSkips)).toEqual([true, true, false, false, false])
    expect([0, 1023, 1536, 5 * 1024 ** 3].map(S.formatBytes)).toEqual(['0 B', '1023 B', '1.5 KB', '5.0 GB'])
  })

  it('reads back its own zips, refuses unsafe names and spots damage', async () => {
    const root = mkdtempSync(join(tmpdir(), 'msz-'))
    mkdirSync(join(root, 'in', 'sub'), { recursive: true })
    writeFileSync(join(root, 'in', 'a.txt'), 'alpha')
    writeFileSync(join(root, 'in', 'sub', 'b.bin'), Buffer.alloc(3 << 20, 7))
    const zip = join(root, 'out.zip')
    expect(await Z.zipFolder(join(root, 'in'), zip)).toBe(2)
    expect((await Z.readZip(zip)).map((i) => i.name)).toEqual(['a.txt', 'sub/b.bin'])
    expect(await Z.verifyZip(zip)).toBe(2)
    expect(await Z.unzipTo(zip, join(root, 'back'), (n) => join(root, 'back', ...n.split('/')))).toBe(2)
    expect(readFileSync(join(root, 'back', 'sub', 'b.bin')).equals(Buffer.alloc(3 << 20, 7))).toBe(true)
    await expect(Z.unzipTo(zip, join(root, 'back2'), () => join(root, 'elsewhere.txt'))).rejects.toThrow('outside')
    expect(['../x', 'a/../../x', 'C:/x', '/x', 'a\\b', 'ok/fine.txt'].map(Z.safeEntryName)).toEqual([false, false, false, false, false, true])
    const bytes = readFileSync(zip)
    bytes[37] ^= 0xff // inside a.txt's data (header 30 + name 5)
    await writeFile(zip, bytes)
    await expect(Z.verifyZip(zip)).rejects.toThrow('checksum')
  })

  const setup = () => {
    const base = mkdtempSync(join(tmpdir(), 'msa-'))
    const { db } = store()
    const settings = new SettingsStore(db)
    settings.set({ projectsRoot: join(base, 'projects'), archiveDir: join(base, 'archive'), exportsDir: join(base, 'exports') } as never)
    const checkpoints = { gitDir: (id: string) => join(base, 'checkpoints', `${id}.git`), save: async () => 'sha' }
    const projects = new Projects(db, settings, checkpoints as never)
    const trashed: string[] = []
    const trash = async (path: string) => { trashed.push(path); const { rmSync } = await import('node:fs'); rmSync(path, { recursive: true, force: true }) }
    const renderRows = () => db.all<{ data: string }>('SELECT data FROM renders').map((r) => JSON.parse(r.data))
    const renders = { all: () => renderRows(), forget: (id: string) => db.run('DELETE FROM renders WHERE id = ?', id) }
    const locks = { acquire: () => () => {} }
    return { base, db, settings, projects, checkpoints, trashed, storage: new Storage(db, projects, renders as never, checkpoints as never, settings, locks as never, trash) }
  }
  const addProject = (db: InstanceType<typeof Database>, dir: string, status = 'delivered') => {
    const id = crypto.randomUUID()
    mkdirSync(join(dir, 'assets'), { recursive: true }); mkdirSync(join(dir, 'renders'), { recursive: true }); mkdirSync(join(dir, 'node_modules', 'x'), { recursive: true })
    writeFileSync(join(dir, 'index.html'), '<div data-composition-id="main"></div>')
    writeFileSync(join(dir, 'assets', 'clip.mp4'), 'footage')
    writeFileSync(join(dir, 'node_modules', 'x', 'index.js'), 'package')
    const now = new Date().toISOString()
    db.run('INSERT INTO projects(id, dir, status, data, createdAt, updatedAt) VALUES(?,?,?,?,?,?)', id, dir, status, JSON.stringify({ name: 'Spring Launch', client: 'Northwind', type: '', description: '', brief: '', direction: '', brand: '', platform: 'shorts', width: 1080, height: 1920, fps: 30, duration: 10, deadline: '', price: 0, clientId: '', styleId: '' }), now, now)
    db.run('INSERT INTO markers(id, projectId, time, label) VALUES(?,?,?,?)', crypto.randomUUID(), id, 2.5, 'Logo')
    return id
  }

  it('archives a delivered project into one checked zip and restores it with its records and history', async () => {
    const { base, db, projects, checkpoints, trashed, storage } = setup()
    const dir = join(base, 'projects', 'spring-launch')
    const id = addProject(db, dir)
    const output = join(dir, 'renders', 'final.mp4')
    writeFileSync(output, 'video')
    db.run('INSERT INTO renders(id, projectId, status, data, createdAt) VALUES(?,?,?,?,?)', 'r1', id, 'completed', JSON.stringify({ ...job({ id: 'r1', projectId: id, quality: 'delivery' }), output }), '2026-12-01')
    mkdirSync(join(checkpoints.gitDir(id), 'objects'), { recursive: true })
    writeFileSync(join(checkpoints.gitDir(id), 'HEAD'), 'ref: refs/heads/main')

    await expect(storage.archive(addProject(db, join(base, 'projects', 'busy'), 'editing'))).rejects.toThrow('delivered')
    const info = await storage.archive(id)
    expect(info.path.startsWith(join(base, 'archive'))).toBe(true)
    const names = (await Z.readZip(info.path)).map((i) => i.name)
    expect(names).toContain('assets/clip.mp4')
    expect(names).toContain('_made-studio/history.git/HEAD')
    expect(names.some((n) => n.startsWith('node_modules/'))).toBe(false)
    expect(trashed).toEqual([dir, checkpoints.gitDir(id)])
    expect(() => projects.get(id)).toThrow()
    expect((await storage.archives()).map((a) => [a.name, a.restored])).toEqual([['Spring Launch', false]])

    const back = await storage.restore(info.path)
    expect(back).toMatchObject({ id, name: 'Spring Launch', status: 'delivered' })
    expect(readFileSync(join(back.dir, 'assets', 'clip.mp4'), 'utf8')).toBe('footage')
    expect(existsSync(join(checkpoints.gitDir(id), 'HEAD'))).toBe(true)
    expect(db.all('SELECT label FROM markers WHERE projectId = ?', id)).toEqual([{ label: 'Logo' }])
    const restoredJob = JSON.parse(db.get<{ data: string }>('SELECT data FROM renders WHERE id = ?', 'r1')!.data)
    expect(restoredJob.output).toBe(join(back.dir, 'renders', 'final.mp4'))
    await expect(storage.restore(info.path)).rejects.toThrow('already')
    await expect(storage.restore(join(base, 'elsewhere.zip'))).rejects.toThrow('archive folder')
  })

  it('a tidy moves only what the plan lists, and keeps the newest render', async () => {
    const { base, db, trashed, storage } = setup()
    const dir = join(base, 'projects', 'p')
    const id = addProject(db, dir, 'editing')
    const file = (n: string) => { const f = join(dir, 'renders', n); writeFileSync(f, 'v'.repeat(100)); return f }
    const add = (rid: string, output: string, finishedAt: string) => db.run('INSERT INTO renders(id, projectId, status, data, createdAt) VALUES(?,?,?,?,?)', rid, id, 'completed', JSON.stringify({ ...job({ id: rid, projectId: id, finishedAt }), output }), finishedAt)
    add('old', file('old.mp4'), '2026-09-01T00:00:00Z')
    add('new', file('new.mp4'), '2026-09-02T00:00:00Z')
    add('footage', join(dir, 'assets', 'clip.mp4'), '2026-08-01T00:00:00Z')
    const plan = await storage.tidyPlan(30)
    const renderKeys = plan.items.filter((i) => i.kind === 'render').map((i) => i.key)
    expect(renderKeys).toEqual(['render:old'])
    const result = await storage.tidy(30, ['render:old', 'render:new', `cache:${join(dir, 'assets')}`])
    expect(result.count).toBe(1)
    expect(trashed).toEqual([join(dir, 'renders', 'old.mp4')])
    expect(existsSync(join(dir, 'assets', 'clip.mp4'))).toBe(true)
    expect(db.all('SELECT id FROM renders ORDER BY id')).toEqual([{ id: 'footage' }, { id: 'new' }])
  })
})
