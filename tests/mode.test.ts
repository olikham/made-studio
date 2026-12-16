import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, describe, expect, it, vi } from 'vitest'

const sandbox = vi.hoisted(() => {
  const dir = `${process.env.TEMP ?? '/tmp'}/made-studio-mode-${process.pid}`
  process.env.MADE_STUDIO_DATA_DIR = `${dir}/data`
  return dir
})
vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), setPath: () => {} }, shell: { trashItem: async () => {} } }))

const M = await import('../src/shared/mode')
const { Database, MIGRATIONS } = await import('../src/main/db')
const { SettingsStore } = await import('../src/main/settings')
const { Business } = await import('../src/main/business')
const { deliveryNote } = await import('../src/shared/delivery')
const { reviewPageHtml } = await import('../src/main/review-page')
const { exportFolder } = await import('../src/main/paths')
const { briefFile } = await import('../src/main/projects')
const { buildContext } = await import('../src/main/context')
const { outreachPrompt, applicationPrompt } = await import('../src/main/agents/ask')
const { DEFAULT_PROFILE } = await import('../src/shared/outreach')
const { prospectInput, opportunityInput } = await import('../src/shared/business')
afterAll(() => rmSync(sandbox, { recursive: true, force: true }))

const temp = () => mkdtempSync(join(tmpdir(), 'ms-mode-'))
const BEFORE = 6 // the migrations that existed before business could be switched off
/** A database as an earlier version left it. */
function older(fill: (db: DatabaseSync) => void): string {
  const path = join(temp(), 'old.db')
  const db = new DatabaseSync(path)
  for (const m of MIGRATIONS.slice(0, BEFORE)) db.exec(m)
  db.exec(`PRAGMA user_version = ${BEFORE}`)
  fill(db)
  db.close()
  return path
}
const open = (path: string) => new SettingsStore(new Database(path)).get()
const addProject = (db: DatabaseSync) => db.exec("INSERT INTO projects VALUES('p', 'C:/x', 'editing', '{}', '2026-01-01', '2026-01-01')")

describe('who starts with business on', () => {
  it('is off, unnamed and not yet asked in a new install', () => {
    const s = open(join(temp(), 'new.db'))
    expect(s).toMatchObject({ businessTools: false, businessName: '', nameAsked: false })
    expect(M.askName(s)).toBe(true)
  })
  it('stays off when a new install is opened again after being used', () => {
    const path = join(temp(), 'new.db')
    const db = new Database(path)
    new SettingsStore(db).set({ theme: 'light' })
    addProject(db.sql)
    db.sql.close()
    expect(open(path).businessTools).toBe(false)
  })
  it.each([
    ['a project', addProject],
    ['a record', (db: DatabaseSync) => db.exec("INSERT INTO records(kind, id, data, createdAt, updatedAt) VALUES('clients', 'c', '{}', '', '')")],
    ['an editor', (db: DatabaseSync) => db.exec("INSERT INTO editors(id, provider, name, managed, createdAt) VALUES('e', 'claude', 'Claude', 0, '')")],
    ['a setting', (db: DatabaseSync) => db.exec("INSERT INTO settings VALUES('theme', '\"light\"')")]
  ])('is on, keeps its name and is not asked when the data already had %s', (_what, fill) => {
    const s = open(older(fill))
    expect(s).toMatchObject({ businessTools: true, businessName: 'Made by Ollie', nameAsked: true })
    expect(M.askName(s)).toBe(false)
  })
  it('keeps a name that was already saved, an empty one included', () => {
    expect(open(older((db) => db.exec("INSERT INTO settings VALUES('businessName', '\"Northwind\"')"))).businessName).toBe('Northwind')
    const blank = open(older((db) => db.exec("INSERT INTO settings VALUES('businessName', '\"\"')")))
    expect(blank.businessName).toBe('')
    expect(M.askName(blank)).toBe(false)
  })
})

describe('what the switch decides', () => {
  it('sends every business page Home when off, and nothing else', () => {
    for (const page of ['clients', 'opportunities', 'outreach', 'portfolio', 'finances']) {
      expect(M.pageFor(page, false)).toBe('home')
      expect(M.pageFor(page, true)).toBe(page)
    }
    for (const page of ['home', 'projects', 'workspace', 'graph', 'styles', 'settings']) expect(M.pageFor(page, false)).toBe(page)
  })
  it('names project stages without clients when off', () => {
    expect(M.statusLabel('client-review', true)).toBe('Client review')
    expect(M.statusLabel('client-review', false)).toBe('Out for review')
    expect(M.statusLabel('brief', false)).toBe('Brief')
    expect(M.statusLabel('editing', false)).toBe('Editing')
  })
  it('asks for the name once', () => {
    expect(M.askName({ nameAsked: true, businessName: '' })).toBe(false)
    expect(M.askName({ nameAsked: false, businessName: 'Sam' })).toBe(false)
  })
})

const note: import('../src/shared/delivery').DeliveryNoteInput = { by: '', project: 'Spring', client: '', version: 1, file: 'a.mp4', job: { settings: { preset: 'reels', format: 'mp4', quality: 'delivery', fps: 30, resolution: 'native', gpu: false }, qa: [], size: 1 }, width: 1, height: 1, duration: 1, captions: false, cover: false, sourceIncluded: false, fixed: [], deliveredAt: new Date('2026-12-08T12:00:00Z') }
const page = { title: 'T', client: '', version: 1, video: 'a.mp4', storageKey: 'k' }

describe('the name on what is handed over', () => {
  it('is the one the user gave', () => {
    expect(deliveryNote({ ...note, fixed: [], by: 'Sam Cuts' })).toContain('Delivered 8 December 2026 by Sam Cuts\r\n')
    expect(reviewPageHtml({ ...page, by: 'Sam & <Co>' })).toContain('Version 1 for review · Sam &amp; &lt;Co&gt;</p>')
  })
  it('is left out when they skipped it', () => {
    expect(deliveryNote({ ...note, fixed: [], by: ' ' })).toContain('Delivered 8 December 2026\r\n')
    expect(reviewPageHtml({ ...page, by: '' })).toContain('Version 1 for review</p>')
  })
  it('leaves no hole in what an editor is asked to write', () => {
    const p = { ...prospectInput.parse({ company: 'Acme' }), id: 'p', createdAt: '', updatedAt: '' }
    const o = { ...opportunityInput.parse({ title: 'Job' }), id: 'o', createdAt: '', updatedAt: '' }
    expect(outreachPrompt(p, [], { name: '', website: '' }, DEFAULT_PROFILE)).toContain('a freelance video editor to a small business')
    expect(applicationPrompt(o, [], { name: '', website: 'sam.tv' })).toContain('a freelance video editor (sam.tv) reply')
  })
})

describe('project files', () => {
  const p = { name: 'Spring', client: 'Acme', type: 'Ad', description: '', brief: 'Show it', direction: '', brand: '', width: 1, height: 1, fps: 30, duration: 5, deadline: '', price: 200 }
  it('says nothing of clients or price in the brief and context when off', () => {
    for (const text of [briefFile(p as never, false), buildContext({ project: { ...p, status: 'client-review' } as never, timeline: null, assets: [], history: [], version: null, business: false }, '')]) {
      expect(text).toContain('Show it')
      expect(text).not.toMatch(/client|Acme|price|£/i)
    }
    expect(briefFile(p as never, true)).toContain('- **Client:** Acme')
    expect(buildContext({ project: { ...p, status: 'editing' } as never, timeline: null, assets: [], history: [], version: null }, '')).toContain('- Client: Acme')
  })
  it('keeps exporting to the folder a project already has', () => {
    const root = temp()
    expect(exportFolder(root, { name: 'Spring', client: 'Acme' }, false)).toBe(join(root, 'acme', 'spring'))
    expect(exportFolder(root, { name: 'Spring', client: '' }, true)).toBe(join(root, 'no-client', 'spring'))
    expect(exportFolder(root, { name: 'Spring', client: '' }, false)).toBe(join(root, 'videos', 'spring'))
    mkdirSync(join(root, 'no-client', 'spring'), { recursive: true })
    expect(exportFolder(root, { name: 'Spring', client: '' }, false)).toBe(join(root, 'no-client', 'spring'))
    mkdirSync(join(root, 'videos', 'autumn'), { recursive: true })
    expect(exportFolder(root, { name: 'Autumn', client: '' }, true)).toBe(join(root, 'videos', 'autumn'))
  })
})

describe('business data while it is off', () => {
  const store = () => {
    const db = new Database(join(temp(), 'db.sqlite'))
    const settings = new SettingsStore(db)
    settings.set({ businessTools: true })
    const due = { id: 'p', name: 'Teaser', client: 'Acme', clientId: '', type: '', price: 0, status: 'editing', deadline: '2026-01-01' }
    const business = new Business(db, { list: () => [due], get: () => due } as never, settings, { listTemplates: () => [] } as never)
    return { db, settings, business }
  }
  it('reminds about deadlines only, without the client', () => {
    const { settings, business } = store()
    business.save('invoices', null, { number: 'INV-1', amount: 50, status: 'sent', dueAt: '2026-01-02' })
    business.save('prospects', null, { company: 'Beta', followUp: '2026-01-03' })
    expect(business.reminders(0).map((r) => r.kind)).toEqual(['deadline', 'invoice', 'prospect'])
    settings.set({ businessTools: false })
    expect(business.reminders(0)).toEqual([{ kind: 'deadline', id: 'p', title: 'Teaser', detail: 'Deadline', date: '2026-01-01', overdue: true }])
    settings.set({ businessTools: true })
    expect(business.reminders(0)).toHaveLength(3)
  })
  it('never empties business records from the bin, and gives them a fresh 30 days afterwards', () => {
    const { db, settings, business } = store()
    const client = business.save('clients', null, { name: 'Acme' })
    const style = business.save('styles', null, { name: 'Fast' })
    business.remove('clients', client.id)
    business.remove('styles', style.id)
    db.run("UPDATE records SET deletedAt = '2026-01-01T00:00:00.000Z'")
    settings.set({ businessTools: false })
    expect(business.purgeExpired(new Date('2026-06-01T00:00:00Z'))).toBe(1)
    expect(business.bin().map((e) => e.kind)).toEqual(['clients'])
    settings.set({ businessTools: true })
    business.resumeBin(new Date('2026-06-01T00:00:00Z'))
    expect(business.purgeExpired(new Date('2026-06-30T00:00:00Z'))).toBe(0)
    business.restore('clients', client.id)
    expect(business.list('clients').map((c) => c.name)).toEqual(['Acme'])
  })
})

describe('words the editor offers', async () => {
  const { quickEdits } = await import('../src/shared/quick-edits')
  const { roundStatus } = await import('../src/shared/client-notes')
  const everything = { built: true, music: true, speech: true, footage: true }
  it('never mention a client with business off', () => {
    for (const moment of [true, false]) for (const q of quickEdits({ ...everything, moment, business: false })) expect(`${q.label} ${q.hint} ${q.text}`).not.toMatch(/client/i)
    expect(M.plainPrompt('Review the current video as a demanding client and a senior motion designer would.', false)).toBe('Review the current video as a demanding viewer and a senior motion designer would.')
  })
  it('are as they were with business on', () => {
    expect(quickEdits({ ...everything, moment: false, business: true }).find((q) => q.id === 'finish')!.hint).toBe('Everything a client would notice')
    expect(M.plainPrompt('a demanding client', true)).toBe('a demanding client')
  })
  it('call a round of notes a round, not a client round', () => {
    expect(roundStatus(1, null, false).label).toBe('Round 1')
    expect(roundStatus(1, null, true).label).toBe('Client round 1')
  })
})
