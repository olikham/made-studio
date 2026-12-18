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
  settings.set({ businessTools: true })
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
  it('keeps the newest of every shape that was exported together', () => {
    const shaped = (shape: '1:1' | undefined, finishedAt: string) => { const j = job({ finishedAt }); return { ...j, settings: { ...j.settings, shape } } }
    const own = shaped(undefined, '2026-10-02T00:00:00Z'), square = shaped('1:1', '2026-10-02T00:05:00Z'), older = shaped('1:1', '2026-10-01T00:00:00Z')
    expect(S.removableRenders([own, square, older], new Date('2026-12-09T00:00:00Z'), 30).map((j) => j.id)).toEqual([older.id])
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

  it('restores beside a folder that has taken the old name, and finds its files there', async () => {
    const { base, db, storage } = setup()
    const dir = join(base, 'projects', 'spring-launch'), id = addProject(db, dir), info = await storage.archive(id)
    mkdirSync(join(dir, 'someone-elses'), { recursive: true })
    const back = await storage.restore(info.path)
    expect(back.dir).not.toBe(dir)
    expect(readFileSync(join(back.dir, 'assets', 'clip.mp4'), 'utf8')).toBe('footage')
    expect(db.get<{ dir: string }>('SELECT dir FROM projects WHERE id = ?', id)!.dir).toBe(back.dir)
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

describe('W1 captions on the video', async () => {
  const C = await import('../src/shared/caption-track')
  const { captionGroups } = await import('../src/shared/captions')
  const words = [
    { text: 'Hello', start: 0.2, end: 0.5 }, { text: 'there,', start: 0.55, end: 0.9 },
    { text: 'Tom', start: 1.4, end: 1.7 }, { text: '<b>&co', start: 1.75, end: 2.1 }
  ]
  const groups = captionGroups(words)
  const input = { groups, look: 'clean' as const, brand: C.HOUSE_BRAND, platform: 'shorts' as const, width: 1080, height: 1920 }

  it('times each group and lights each word until the next one starts', () => {
    expect(groups.map((g) => g.text)).toEqual(['Hello there,', 'Tom <b>&co'])
    expect(C.wordSpans(groups[0])).toEqual([{ start: 0.2, end: 0.55 }, { start: 0.55, end: 0.9 }])
    const html = C.captionScene(input)
    expect(html).toContain('id="captions-1" class="clip captions-cue" data-start="0.2" data-duration="0.7"')
    expect(html).toContain('tl.set("#captions-1-1", {"color":"#FFD23F"}, 0.2);')
    expect(html).toContain('tl.set("#captions-1-1", {"color":"#FFFFFF"}, 0.55);')
    expect(html).toContain('window.__timelines["captions"] = tl;')
    expect(html.startsWith('<template>')).toBe(true)
  })

  it('escapes spoken text', () => {
    const html = C.captionScene(input)
    expect(html).toContain('&lt;b&gt;&amp;co')
    expect(html).not.toContain('<b>&co')
  })

  it('keeps captions inside each platform safe area', () => {
    expect(C.captionBox('shorts', 1080, 1920)).toEqual({ top: 0.15, bottom: 0.65, left: 48 / 1080, right: 888 / 1080 })
    expect(C.captionBox('tiktok', 1080, 1920).right).toBeCloseTo(0.722, 3)
    expect(C.captionBox('reels', 1080, 1920).bottom).toBe(0.65)
    expect(C.captionBox('shorts', 1920, 1080)).toEqual({ top: 0.1, bottom: 0.9, left: 0.1, right: 0.9 })
    // Bottom of the cue sits 3% above the band's lower edge.
    expect(C.captionScene(input)).toMatch(/bottom: 38%/)
    expect(C.captionScene({ ...input, platform: 'youtube' as never, width: 1920, height: 1080 })).toMatch(/left: 10%; right: 10%; bottom: 13%/)
  })

  it('takes the font and the most colourful kit colour, or the house look', () => {
    expect(C.captionBrand('')).toEqual(C.HOUSE_BRAND)
    expect(C.captionBrand('Brand: Aurora\nColours: #0E1116, #ffffff, #F4B23C, #3a6\nFonts: Söhne, Inter')).toMatchObject({ font: 'Söhne', accent: '#F4B23C' })
    expect(C.captionBrand('Colours: #111, #EEE\nFonts: "Evil"; } body{')).toMatchObject({ font: 'Evil  body', accent: C.HOUSE_BRAND.accent })
    expect(C.onAccent('#FFD23F')).toBe('#111111')
    expect(C.onAccent('#1C3FAA')).toBe('#FFFFFF')
  })

  it('mounts the scene as the top track for the whole film, replacing its own earlier one', () => {
    const page = '<html><head>\n  </head><body>\n    <div id="root" data-composition-id="main" data-duration="12.5" data-width="1080" data-height="1920">\n      <video data-track-index="1"></video><audio data-track-index="2"></audio>\n    </div></body></html>'
    const once = C.withCaptionTrack(page)
    expect(once).toContain('data-composition-src="compositions/captions.html" data-start="0" data-duration="12.5" data-track-index="3" data-track-kind="captions" data-width="1080" data-height="1920"')
    expect(C.hasCaptionTrack(once)).toBe(true)
    const twice = C.withCaptionTrack(once)
    expect(twice.match(/data-studio-captions/g)).toHaveLength(2) // one host and one style
    expect(twice).toContain('data-track-index="3"')
    expect(() => C.withCaptionTrack('<div data-composition-id="main"></div>')).toThrow('no length')
  })
})

describe('W1 captions in the timeline', async () => {
  const { parseTimeline } = await import('../src/main/hyperframes')
  it('puts a caption scene’s cues in the captions lane and drops summary children', () => {
    const row = (id: string, extra: Record<string, unknown> = {}) => ({ id, label: null, kind: 'div', trackKind: 'graphics', absStart: 0, absEnd: 1, file: 'index.html', trackIndex: 0, src: null, ref: `#${id}`, children: [], ...extra })
    const t = parseTimeline({ timeline: { duration: 10, tracks: [
      { kind: 'graphics', rows: [row('title'), row('captions-1', { file: 'compositions/captions.html', host: 'captions' })] as never },
      { kind: 'captions', rows: [row('captions', { trackKind: 'captions', trackIndex: 3, absEnd: 10, children: [{ kind: 'graphics', index: 1 }] })] as never }
    ] } })
    expect(t.tracks[0].clips.map((c) => c.label)).toEqual(['title'])
    expect(t.tracks[1].clips.map((c) => [c.label, c.kind, c.trackIndex, c.nested])).toEqual([['captions', 'captions', 3, false], ['captions-1', 'captions', 3, true]])
  })
})

describe('W6 results and case studies', async () => {
  const CS = await import('../src/shared/case-study')
  const { readCaseStudy, caseStudyPrompt } = await import('../src/main/agents/ask')
  const r = (p: Partial<import('../src/shared/case-study').ResultInput>) => CS.resultInput.parse({ measuredAt: '2026-12-01', projectId: 'p1', ...p })

  it('checks the numbers and needs the date they were read', () => {
    expect(() => CS.resultInput.parse({ views: 10 })).toThrow()
    expect(() => r({ retention: 120 })).toThrow()
    expect(() => r({ views: -1 })).toThrow()
    expect(r({ views: 5 })).toMatchObject({ platform: 'other', clicks: 0, note: '' })
  })

  it('picks the best result and reads it plainly', () => {
    const a = r({ views: 900, retention: 70 }), b = r({ views: 12_400, retention: 61, clicks: 38, platform: 'tiktok' }), c = r({ views: 12_400, clicks: 2 })
    expect(CS.bestResult([a, c, b])).toBe(b)
    expect(CS.bestResult([])).toBeNull()
    expect(CS.resultLine(b)).toBe('12,400 views · 61% watched · 38 clicks on TikTok')
    expect(CS.resultLine(r({ sales: 1 }))).toBe('1 sale')
    expect(CS.resultLine(r({}))).toBe('')
    expect(CS.resultsFor([r({ projectId: 'p1' }), r({ projectId: '', pieceId: 'x' }), r({ projectId: 'p2' })], { id: 'x', projectId: 'p1' })).toHaveLength(2)
  })

  it('asks for results from 7 to 45 days after the latest delivery, until one is recorded', () => {
    const d = (projectId: string, at: string) => ({ projectId, name: projectId, client: 'C', at })
    const deliveries = [d('a', '2026-12-01T10:00:00Z'), d('b', '2026-11-20T10:00:00Z'), d('b', '2026-12-05T10:00:00Z'), d('c', '2026-10-01T10:00:00Z'), d('e', '2026-11-25T10:00:00Z')]
    const out = CS.resultsWaiting(deliveries, [{ projectId: 'e' }], '2026-12-09')
    expect(out.map((x) => [x.projectId, x.due])).toEqual([['a', '2026-12-08']])
  })

  const study = { title: 'Launch <ad>', client: 'Acme & Co', facts: 'Talking head · 30s', brief: 'Line one\nline two', made: 'Cut tight', quote: 'Best "ROI"', quoteBy: 'Sam, CMO', link: 'https://example.com/v?a=1', result: r({ views: 1200, retention: 55, platform: 'reels' }), cover: 'data:image/png;base64,iVBORw0KGgo=' }
  const me = { name: 'Made by O', email: '', website: 'made.example' }

  it('builds a safe one-page case study with the result and the quote', () => {
    const html = CS.caseStudyHtml(study, me)
    expect(html).toContain("img-src data:")
    expect(html).toContain('<h1>Launch &lt;ad&gt;</h1>')
    expect(html).toContain('Acme &amp; Co')
    expect(html).toContain('Line one<br>line two')
    expect(html).toContain('<b>1,200</b>')
    expect(html).toContain('Instagram Reels, measured 2026-12-01')
    expect(html).toContain('“Best &quot;ROI&quot;”')
    expect(html).toContain('src="data:image/png;base64,iVBORw0KGgo="')
    const hostile = CS.caseStudyHtml({ ...study, cover: 'data:image/svg+xml;base64,PHN2Zz4=', link: 'javascript:alert(1)', result: null, quote: '' }, me)
    expect(hostile).not.toContain('<img')
    expect(hostile).not.toContain('javascript:')
    expect(hostile).not.toContain('The result')
    expect(hostile).not.toContain('<blockquote')
    expect(CS.caseStudyFileName('Launch <ad> for Acme!')).toBe('case-study-launch-ad-for-acme.pdf')
  })

  it('drafts only the words, never numbers or quotes, and reads the answer', () => {
    const piece = { ...B.portfolioInput.parse({ title: 'Spring', description: 'A 30s ad' }), id: 'x', createdAt: '', updatedAt: '', thumbUrl: null, previewUrl: null }
    const prompt = caseStudyPrompt(piece, null, [study.result!], me)
    expect(prompt).toContain('Never invent a number, a result, a client name or a quote')
    expect(prompt).toContain('1,200 views · 55% watched on Instagram Reels')
    expect(readCaseStudy(piece, '```json\n{"brief":"For a launch.","made":"Cut to the beat.","quote":"invented"}\n```')).toMatchObject({ caseBrief: 'For a launch.', caseMade: 'Cut to the beat.', quote: '' })
    expect(() => readCaseStudy(piece, 'no json')).toThrow()
  })

  it('refuses a case study of client work without permission, and reminds about results', () => {
    const { business } = store()
    const client = business.save('portfolio', null, { title: 'Client cut', kind: 'client', permission: 'requested' })
    expect(() => business.caseStudy(client.id)).toThrow('permission')
    const spec = business.save('portfolio', null, { title: 'Spec cut', kind: 'spec', description: 'Made for fun' })
    business.save('results', null, { pieceId: spec.id, views: 300, measuredAt: '2026-12-02' })
    expect(business.caseStudy(spec.id)).toMatchObject({ client: 'Spec piece', made: 'Made for fun', result: { views: 300 } })
    const delivered = new Date(Date.now() - 8 * 86_400_000).toISOString()
    business.deliveries = () => [{ projectId: 'p9', name: 'Promo', client: 'Acme', at: delivered }]
    expect(business.reminders().filter((x) => x.kind === 'results')).toMatchObject([{ id: 'p9', title: 'Promo', overdue: false }])
    business.save('results', null, { projectId: 'p9', views: 10, measuredAt: '2026-12-09' })
    expect(business.reminders().some((x) => x.kind === 'results')).toBe(false)
  })
})

describe('W7 capacity', async () => {
  const C = await import('../src/shared/capacity')
  const sample = (type: string, finishedAt: string, minutes: number, agentMs = 0) => ({ type, finishedAt, minutes, agentMs })

  it('takes the median of the last ten measured jobs of a kind, or the default below three', () => {
    expect(C.median([5, 1, 3])).toBe(3)
    expect(C.median([1, 2, 3, 10])).toBe(2.5)
    const two = [sample('Ad', '2026-11-01', 300), sample('ad', '2026-11-02', 360)]
    expect(C.typicalHours(two, 'Ad')).toEqual({ hours: 8, samples: 2, measured: false })
    expect(C.typicalHours(two, 'Ad', 5).hours).toBe(5)
    const many = [...Array.from({ length: 12 }, (_, i) => sample('Ad', `2026-10-${String(i + 1).padStart(2, '0')}`, i < 2 ? 6000 : 240)), sample('Podcast', '2026-11-05', 60), sample('Ad', '2026-11-09', 0)]
    // The two oldest (100h) fall outside the last ten; the unmeasured one is ignored.
    expect(C.typicalHours(many, 'ad')).toEqual({ hours: 4, samples: 10, measured: true })
    // With nothing logged, the editors' time stands in.
    expect(C.typicalHours([sample('X', '1', 0, 2 * 3_600_000), sample('X', '2', 0, 3_600_000), sample('X', '3', 180)], 'X').hours).toBe(2)
    expect(C.typicalHours(many, '').samples).toBe(10)
  })

  it('spreads hours over working days to the deadline; overdue work sits on today', () => {
    // Wed 9 Dec 2026 → Tue 15 Dec: Wed, Thu, Fri, Mon, Tue.
    expect([...C.spread(10, '2026-12-09', '2026-12-15')]).toEqual([['2026-12-09', 2], ['2026-12-10', 2], ['2026-12-11', 2], ['2026-12-14', 2], ['2026-12-15', 2]])
    expect([...C.spread(4, '2026-12-09', '2026-12-01')]).toEqual([['2026-12-09', 4]])
    // A weekend today moves to Monday.
    expect([...C.spread(3, '2026-12-12', '2026-12-13')]).toEqual([['2026-12-14', 3]])
    expect(C.weekOf('2026-12-13')).toBe('2026-12-07')
  })

  it('totals each week against the hours, with only the days left this week', () => {
    const weeks = C.weekLoads([{ id: 'a', name: 'A', hours: 30, deadline: '2026-12-11' }, { id: 'b', name: 'B', hours: 10, deadline: '2026-12-22' }], '2026-12-09', 30)
    expect(weeks).toHaveLength(6)
    expect(weeks[0]).toMatchObject({ week: '2026-12-07', capacity: 18, over: true })
    expect(weeks[0].hours).toBe(33)
    expect(weeks[1]).toMatchObject({ week: '2026-12-14', hours: 5, over: false })
    expect(C.bookedHours([{ id: 'a', name: 'A', type: 'Ad', deadline: '2026-12-20', loggedMinutes: 120 }, { id: 'n', name: 'N', type: '', deadline: '', loggedMinutes: 0 }], [], 8)).toEqual([{ id: 'a', name: 'A', deadline: '2026-12-20', hours: 6 }])
  })

  it('warns when a job does not fit and suggests the earliest deadline that does', () => {
    const typical = { hours: 12, samples: 0, measured: false }
    const full = [{ id: 'a', name: 'Busy', hours: 27, deadline: '2026-12-18' }]
    // 30h a week = 6h a day. Wed 9 → Fri 18 is 8 days = 48h, 27 booked, 21 free.
    const ok = C.landing(full, { name: 'New', hours: 12, deadline: '2026-12-18', typical }, '2026-12-09', 30)
    expect(ok).toMatchObject({ fits: true, over: [], suggested: '', free: 21 })
    // 27h over 8 days leaves 2.625h free a day: 7.9h by Fri 11 Dec, and 12h first by Tue 15 Dec.
    const tight = C.landing(full, { name: 'New', hours: 12, deadline: '2026-12-11', typical }, '2026-12-09', 30)
    expect(tight).toMatchObject({ fits: false, free: 7.9, suggested: '2026-12-15' })
    expect(tight.over).toEqual(['2026-12-07'])
    expect(tight.weeks[0].jobs.some((j) => j.id === 'new')).toBe(true)
    // Nothing fits in twelve weeks.
    expect(C.landing([], { name: 'Huge', hours: 10_000, deadline: '2026-12-10', typical }, '2026-12-09', 30).suggested).toBe('')
  })
})

describe('W2 platform versions', async () => {
  const V = await import('../src/shared/versions')
  const { Projects } = await import('../src/main/projects')
  const { readFileSync } = await import('node:fs')

  it('keeps the short side and sets the long side from the shape', () => {
    expect(V.versionSize('1:1', { width: 1080, height: 1920 })).toEqual({ width: 1080, height: 1080 })
    expect(V.versionSize('16:9', { width: 1080, height: 1920 })).toEqual({ width: 1920, height: 1080 })
    expect(V.versionSize('4:5', { width: 1920, height: 1080 })).toEqual({ width: 1080, height: 1350 })
    expect(V.versionSize('9:16', { width: 3840, height: 2160 })).toEqual({ width: 2160, height: 3840 })
    expect(V.versionSize('9:16', { width: 720, height: 720 })).toEqual({ width: 720, height: 1280 })
    expect(V.aspectOf(1080, 1920)).toBe('9:16')
    expect(V.aspectOf(1080, 1350)).toBe('4:5')
    expect(V.aspectOf(1000, 700)).toBeNull()
    expect(V.versionName('Spring Launch', '1:1')).toBe('Spring Launch – 1x1')
    expect(V.versionName('Spring Launch – 1x1', '16:9')).toBe('Spring Launch – 16x9')
  })

  it('resizes the root and the scenes on the old frame, and nothing else', () => {
    const html = '<meta name="viewport" content="width=1080, height=1920"><style>html, body { margin: 0; width: 1080px; height: 1920px; }</style><div data-composition-id="main" data-width="1080" data-height="1920"><div data-composition-id="s1" data-width="1080" data-height="1920"></div><img data-width="400"></div>'
    const out = V.resizeComposition(html, { width: 1080, height: 1920 }, { width: 1080, height: 1080 })
    expect(out).toContain('content="width=1080, height=1080"')
    expect(out).toContain('width: 1080px; height: 1080px;')
    expect(out.match(/data-height="1080"/g)).toHaveLength(2)
    expect(out).toContain('data-width="400"')
  })

  it('briefs the editor with the safe zone, the timing and the faces', () => {
    const text = V.versionInstruction({ name: 'Spring Launch', aspect: '9:16', from: { width: 1920, height: 1080 }, to: { width: 1080, height: 1920 } })
    expect(text).toContain('1080×1920 (it was 1920×1080)')
    expect(text).toContain('safe zone: 11%–72% across and 44%–66% down')
    expect(text).toMatch(/Keep every scene's timing/)
    expect(text).toMatch(/Never crop through a face/)
    expect(V.versionInstruction({ name: 'X', aspect: '1:1', from: { width: 1080, height: 1920 }, to: { width: 1080, height: 1080 } })).toContain('10%–90% across and 10%–90% down')
  })

  it('makes a linked copy at the new size, refuses duplicates, and links a version of a version to the original', async () => {
    const base = mkdtempSync(join(tmpdir(), 'msv-'))
    const db = new Database(join(base, 'db.sqlite'))
    const settings = new SettingsStore(db)
    settings.set({ projectsRoot: join(base, 'projects') } as never)
    const labels: string[] = []
    const projects = new Projects(db, settings, { save: async (_i: string, _d: string, label: string) => { labels.push(label); return 'sha' } } as never)
    const dir = join(base, 'projects', 'spring')
    mkdirSync(join(dir, 'compositions'), { recursive: true })
    writeFileSync(join(dir, 'index.html'), '<div data-composition-id="main" data-width="1080" data-height="1920"><div data-composition-src="compositions/a.html" data-width="1080" data-height="1920"></div></div>')
    writeFileSync(join(dir, 'compositions', 'a.html'), '<template><div data-composition-id="a" data-width="1080" data-height="1920"></div></template>')
    const now = new Date().toISOString()
    const id = crypto.randomUUID()
    db.run('INSERT INTO projects(id, dir, status, data, createdAt, updatedAt) VALUES(?,?,?,?,?,?)', id, dir, 'editing', JSON.stringify({ name: 'Spring', client: 'Northwind', type: 'Ad', description: '', brief: '', direction: '', brand: '', platform: 'tiktok', width: 1080, height: 1920, fps: 30, duration: 10, deadline: '', price: 400, clientId: '', styleId: '' }), now, now)

    await expect(projects.makeVersion(id, '9:16')).rejects.toThrow('already Vertical 9:16')
    const { project, instruction } = await projects.makeVersion(id, '1:1')
    expect(project).toMatchObject({ name: 'Spring – 1x1', versionOf: id, width: 1080, height: 1080, platform: 'square', status: 'planning', client: 'Northwind' })
    expect(readFileSync(join(project.dir, 'index.html'), 'utf8')).not.toContain('1920')
    expect(readFileSync(join(project.dir, 'compositions', 'a.html'), 'utf8')).toContain('data-height="1080"')
    expect(readFileSync(join(dir, 'index.html'), 'utf8')).toContain('data-height="1920"')
    expect(instruction).toContain('Square 1:1 version of “Spring”')
    expect(labels).toContain('Square 1:1 version of Spring')
    await expect(projects.makeVersion(id, '1:1')).rejects.toThrow('already a Square 1:1 version: Spring – 1x1')
    const wide = await projects.makeVersion(project.id, '16:9')
    expect(wide.project).toMatchObject({ versionOf: id, name: 'Spring – 16x9', width: 1920, height: 1080, platform: 'youtube' })
    // A plain duplicate is not a version.
    expect((await projects.duplicate(project.id)).versionOf).toBe('')
  })
})

describe('W3 hook variants', async () => {
  const H = await import('../src/shared/hooks')
  const { readHookIdeas, hookIdeasPrompt } = await import('../src/main/agents/ask')
  const { Checkpoints } = await import('../src/main/checkpoints')
  const { HookVariants } = await import('../src/main/hooks')
  const { readFileSync } = await import('node:fs')

  it('takes the first short scene as the hook, else the first three seconds', () => {
    expect(H.hookRange([{ start: 2.4, end: 8, title: 'Two' }, { start: 0, end: 2.4, title: 'Open' }], 20)).toEqual({ start: 0, end: 2.4, scene: 'Open' })
    expect(H.hookRange([{ start: 0, end: 9, title: 'Long' }], 20)).toEqual({ start: 0, end: 3, scene: '' })
    expect(H.hookRange([], 2)).toEqual({ start: 0, end: 2, scene: '' })
    expect(H.hookLabel('hook-b')).toBe('Hook B')
    expect(H.cleanIdeas([' a ', '', 'b', 'c', 'd'])).toEqual(['a', 'b', 'c'])
  })

  it('scopes the brief to the opening and keeps the rest untouched', () => {
    const text = H.hookInstruction('Open on the result.', { start: 0, end: 2.4, scene: 'Open' }, 'hook-b')
    expect(text).toMatch(/^Hook B for an A\/B test: rewrite only the opening hook \(0\.0–2\.4s, scene 1 “Open”\)/)
    expect(text).toContain('Everything after 2.4s stays exactly as it is')
    expect(text).toContain('Keep the total duration')
  })

  it('asks ChatGPT for three ideas without inventing facts, and reads the answer', () => {
    const project = { name: 'Spring', client: 'Acme', type: 'Ad', platform: 'tiktok', duration: 20, brief: 'Launch the app', direction: '' } as never
    expect(hookIdeasPrompt(project, 'Logo reveal', '')).toContain('no invented facts')
    expect(readHookIdeas('```json\n{"hooks":["A","  B ",3,""]}\n```')).toEqual(['A', 'B'])
    expect(() => readHookIdeas('{"hooks":[]}')).toThrow()
  })

  it('makes each variant from the same start, names it in the history, and goes back to the original', async () => {
    const base = mkdtempSync(join(tmpdir(), 'msh-'))
    const dir = join(base, 'p')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'index.html'), '<h1>Original</h1><p>Body</p>')
    const pid = crypto.randomUUID()
    const checkpoints = new Checkpoints()
    await checkpoints.save(pid, dir, 'Created')
    const project = { id: pid, dir, duration: 10 }
    const projects = { require: () => project, get: () => project }
    const seen: string[] = []
    const agents = {
      runToEnd: async (req: { text: string; range: [number, number] }) => {
        const html = readFileSync(join(dir, 'index.html'), 'utf8')
        seen.push(html)
        const idea = /\n(.*)\n/.exec(req.text)![1]
        if (idea === 'fail') return { sessionId: 's', status: 'failed' }
        writeFileSync(join(dir, 'index.html'), html.replace('Original', idea))
        await checkpoints.save(pid, dir, `Editor: ${idea}`)
        return { sessionId: 's', status: 'completed' }
      }
    }
    const held = new Map<string, string>()
    const locks = { acquire: (id: string, kind: string) => { if (held.has(id)) throw new Error('busy'); held.set(id, kind); return () => held.delete(id) } }
    const events: unknown[] = []
    const hooks = new HookVariants(projects as never, checkpoints, agents as never, locks as never, () => ({ scenes: [{ start: 0, end: 2, title: 'Open' }] }) as never, (e) => events.push(e))
    expect(() => hooks.start({ projectId: pid, ideas: ['only one'], agent: 'codex', editorId: 'e', model: '', effort: '' })).toThrow('at least two')
    hooks.start({ projectId: pid, ideas: ['Question first', 'fail', 'Result first'], agent: 'codex', editorId: 'e', model: '', effort: '' })
    expect(() => hooks.start({ projectId: pid, ideas: ['a', 'b'], agent: 'codex', editorId: 'e', model: '', effort: '' })).toThrow('already')
    for (let i = 0; i < 1200 && (await hooks.state(pid)).running; i++) await new Promise((r) => setTimeout(r, 50))
    const state = await hooks.state(pid)
    // Every run started from the original opening.
    expect(seen).toEqual(Array(3).fill('<h1>Original</h1><p>Body</p>'))
    expect(state.variants.map((v) => [v.name, v.idea])).toEqual([['hook-a', 'Question first'], ['hook-c', 'Result first']])
    expect(state.range).toEqual({ start: 0, end: 2, scene: 'Open' })
    expect(readFileSync(join(dir, 'index.html'), 'utf8')).toContain('Original')
    // Switching restores the right files; swapping for a render puts the present state back afterwards.
    await hooks.use(pid, 'hook-c')
    expect(readFileSync(join(dir, 'index.html'), 'utf8')).toBe('<h1>Result first</h1><p>Body</p>')
    const back = await hooks.swapIn(pid, dir, 'hook-a')
    expect(readFileSync(join(dir, 'index.html'), 'utf8')).toBe('<h1>Question first</h1><p>Body</p>')
    await back()
    expect(readFileSync(join(dir, 'index.html'), 'utf8')).toBe('<h1>Result first</h1><p>Body</p>')
    await expect(hooks.swapIn(pid, dir, 'hook-b')).rejects.toThrow('Hook B no longer exists')
    expect(held.size).toBe(0)
  }, 90_000)
})
