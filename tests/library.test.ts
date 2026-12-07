import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { LibraryItem } from '@shared/library'

const sandbox = vi.hoisted(() => {
  const dir = `${process.env.TEMP ?? '/tmp'}/made-studio-lib-${process.pid}`
  process.env.MADE_STUDIO_DATA_DIR = `${dir}/data`
  return dir
})
vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), setPath: () => {} }, shell: { trashItem: async () => {} } }))

const { detectCategory, recategorisedPath, safeName, filterItems, folderList, tagCounts, fileKind, fits } = await import('../src/shared/library')
const { Database } = await import('../src/main/db')
const { SettingsStore } = await import('../src/main/settings')
const { AssetLibrary } = await import('../src/main/asset-library')

afterAll(() => rmSync(sandbox, { recursive: true, force: true }))

describe('library categories', () => {
  it('files each type where an editor would look for it', () => {
    expect(detectCategory('Inter-Bold.ttf')).toBe('font')
    expect(detectCategory('logo.svg')).toBe('image')
    expect(detectCategory('apple-ad-ref.mp4')).toBe('reference')
    expect(detectCategory('city b-roll 4k.mov')).toBe('footage')
    expect(detectCategory('whoosh_03.wav')).toBe('sfx')
    expect(detectCategory('upbeat-track.mp3')).toBe('music')
    expect(detectCategory('project.aep')).toBe('other')
  })
  it('tells music from sound effects by length when the name says nothing', () => {
    expect(detectCategory('a1.wav', 2.5)).toBe('sfx')
    expect(detectCategory('a1.wav', 95)).toBe('music')
    expect(detectCategory('a1.wav', null)).toBe('music')
  })
  it('trusts the folder a file sits in, when the file fits it', () => {
    expect(detectCategory('Sound effects/a1.wav', 200)).toBe('sfx')
    expect(detectCategory('Footage/Cities/a.mp4')).toBe('footage')
    expect(detectCategory('SFX/ui/click.mp3')).toBe('sfx')
    expect(detectCategory('Music/a.png')).toBe('image')
    expect(detectCategory('Client kits/Northwind/logo.png')).toBe('image')
  })
  it('only moves files that live in a category folder', () => {
    expect(recategorisedPath('Reference videos/x/a.mp4', 'reference', 'footage')).toBe('Footage/x/a.mp4')
    expect(recategorisedPath('My stuff/a.mp4', 'reference', 'footage')).toBeNull()
    expect(recategorisedPath('Music/a.wav', 'music', 'music')).toBeNull()
  })
  it('knows which files fit which category', () => {
    expect(fits('audio', 'sfx')).toBe(true)
    expect(fits('audio', 'font')).toBe(false)
    expect(fits('document', 'other')).toBe(true)
    expect(fileKind('A.WOFF2')).toBe('font')
    expect(safeName('My Logo (final) v2.PNG')).toBe('My-Logo-final-v2.png')
  })
})

describe('library browsing', () => {
  const item = (name: string, patch: Partial<LibraryItem> = {}): LibraryItem => ({
    id: name, name, kind: fileKind(name), category: detectCategory(name), relPath: name, folder: '', path: name, size: 1, width: null, height: null,
    duration: null, fingerprint: name, favourite: false, tags: [], licence: '', sourcePath: '', createdAt: '', missing: false, url: null, thumbUrl: null, ...patch
  })
  const items = [
    item('Inter.ttf', { folder: 'Fonts' }), item('whoosh.wav', { folder: 'Sound effects/Transitions', tags: ['fast'] }),
    item('logo.png', { folder: 'Client kits/Northwind', tags: ['northwind', 'fast'], favourite: true }), item('ref.mp4', { folder: 'Reference videos' })
  ]
  it('filters by category, favourites, folder, tag and every search word', () => {
    expect(filterItems(items, { category: 'sfx', query: '', folder: null, tag: null }).map((i) => i.name)).toEqual(['whoosh.wav'])
    expect(filterItems(items, { category: 'favourites', query: '', folder: null, tag: null }).map((i) => i.name)).toEqual(['logo.png'])
    expect(filterItems(items, { category: 'all', query: '', folder: 'Client kits', tag: null }).map((i) => i.name)).toEqual(['logo.png'])
    expect(filterItems(items, { category: 'all', query: '', folder: null, tag: 'fast' })).toHaveLength(2)
    expect(filterItems(items, { category: 'all', query: 'northwind logo', folder: null, tag: null })).toHaveLength(1)
    expect(filterItems(items, { category: 'all', query: 'sound effects', folder: null, tag: null }).map((i) => i.name)).toEqual(['whoosh.wav'])
  })
  it('lists the user’s own folders, not the category folders', () => {
    expect(folderList(items)).toEqual(['Client kits', 'Client kits/Northwind', 'Sound effects/Transitions'])
    expect(tagCounts(items)).toEqual([['fast', 2], ['northwind', 1]])
  })
})

describe('the asset library on disk', () => {
  const base = mkdtempSync(join(tmpdir(), 'mslib-'))
  const root = join(base, 'Library')
  const src = join(base, 'incoming')
  mkdirSync(src)
  const file = (name: string, text: string) => { writeFileSync(join(src, name), text); return join(src, name) }
  const db = new Database(join(base, 'db.sqlite'))
  const settings = new SettingsStore(db)
  settings.set({ libraryDir: root })
  const events: unknown[] = []
  const library = new AssetLibrary(db, settings, (e) => events.push(e))
  afterAll(() => library.close())

  it('copies files in, filed by category, and skips ones it already has', async () => {
    const result = await library.import([file('Brand Font.ttf', 'font'), file('whoosh.wav', 'sfx'), file('logo.png', 'png'), file('ref.mp4', 'video')])
    expect(result.added).toBe(4)
    expect(existsSync(join(root, 'Fonts', 'Brand-Font.ttf'))).toBe(true)
    expect(existsSync(join(root, 'Sound effects', 'whoosh.wav'))).toBe(true)
    expect(existsSync(join(root, 'Images', 'logo.png'))).toBe(true)
    expect(existsSync(join(root, 'Reference videos', 'ref.mp4'))).toBe(true)
    // Every category folder exists, ready to drop files into from File Explorer.
    expect(existsSync(join(root, 'Music'))).toBe(true)
    const again = await library.import([join(src, 'logo.png')])
    expect(again.added).toBe(0)
    expect(again.skipped[0]).toMatch(/already in the library/)
    expect(library.list()).toHaveLength(4)
    expect(events).toContainEqual({ type: 'library-changed' })
  })

  it('honours a chosen category on import, when the file fits it', async () => {
    const result = await library.import([file('song.wav', 'music-ish')], 'music')
    expect(library.get(result.ids[0])).toMatchObject({ category: 'music', relPath: 'Music/song.wav' })
  })

  it('moves a file when its category changes, and keeps its tags', async () => {
    const ref = library.list().find((i) => i.name === 'ref.mp4')!
    library.update(ref.id, { tags: ['Apple', 'kinetic'], favourite: true })
    const moved = library.update(ref.id, { category: 'footage' })
    expect(moved).toMatchObject({ category: 'footage', relPath: 'Footage/ref.mp4', tags: ['apple', 'kinetic'], favourite: true })
    expect(existsSync(join(root, 'Footage', 'ref.mp4'))).toBe(true)
    expect(existsSync(join(root, 'Reference videos', 'ref.mp4'))).toBe(false)
    expect(() => library.update(ref.id, { category: 'font' })).toThrow(/cannot go in Fonts/)
  })

  it('picks up files added, moved and deleted in File Explorer', async () => {
    mkdirSync(join(root, 'Client kits'))
    writeFileSync(join(root, 'Client kits', 'northwind.png'), 'png2')
    await library.scan()
    const added = library.list().find((i) => i.name === 'northwind.png')!
    expect(added).toMatchObject({ category: 'image', folder: 'Client kits' })

    const ref = library.list().find((i) => i.name === 'ref.mp4')!
    mkdirSync(join(root, 'Footage', 'Kinetic'))
    renameSync(join(root, 'Footage', 'ref.mp4'), join(root, 'Footage', 'Kinetic', 'renamed.mp4'))
    await library.scan()
    const after = library.get(ref.id)
    expect(after).toMatchObject({ name: 'renamed.mp4', relPath: 'Footage/Kinetic/renamed.mp4', tags: ['apple', 'kinetic'] })

    unlinkSync(join(root, 'Client kits', 'northwind.png'))
    await library.scan()
    expect(library.list().some((i) => i.id === added.id)).toBe(false)
  })

  it('adds and removes one tag across several assets', () => {
    const ids = library.list().slice(0, 2).map((i) => i.id)
    library.tag(ids, 'Pitch', true)
    expect(ids.every((id) => library.get(id).tags.includes('pitch'))).toBe(true)
    library.tag(ids, 'pitch', false)
    expect(ids.some((id) => library.get(id).tags.includes('pitch'))).toBe(false)
  })

  it('refuses paths outside the library', () => {
    db.run("UPDATE library_items SET relPath = '../escape.png' WHERE name = 'logo.png'")
    const logo = library.list().find((i) => i.name === 'logo.png')!
    expect(() => library.path(logo.id)).toThrow()
  })

  it('brings every project asset into the library once, with tags and collections', async () => {
    const dir = join(base, 'project')
    mkdirSync(join(dir, 'assets', 'audio'), { recursive: true })
    writeFileSync(join(dir, 'assets', 'audio', 'theme.mp3'), 'theme music')
    writeFileSync(join(dir, 'assets', 'audio', 'dupe.wav'), 'sfx') // the same bytes as whoosh.wav
    db.run("INSERT INTO projects(id, dir, status, data, createdAt, updatedAt) VALUES('p', ?, 'brief', '{}', '', '')", dir)
    db.run("INSERT INTO assets(id,projectId,name,kind,relPath,sourcePath,size,fingerprint,createdAt,tags,favourite) VALUES('a1','p','theme.mp3','audio','assets/audio/theme.mp3','',11,'x','','score',1)")
    db.run("INSERT INTO assets(id,projectId,name,kind,relPath,sourcePath,size,fingerprint,createdAt,tags) VALUES('a2','p','dupe.wav','audio','assets/audio/dupe.wav','',3,'y','','')")
    db.run("INSERT INTO collections(id, name, createdAt) VALUES('c', 'Northwind kit', '')")
    db.run("INSERT INTO collection_items(collectionId, assetId) VALUES('c', 'a1')")
    const first = await library.migrateProjects()
    expect(first.added).toBe(1)
    const theme = library.list().find((i) => i.name === 'theme.mp3')!
    expect(theme).toMatchObject({ category: 'music', favourite: true })
    expect(theme.tags).toEqual(['score', 'northwind kit'])
    // The project keeps its own copy.
    expect(existsSync(join(dir, 'assets', 'audio', 'theme.mp3'))).toBe(true)
    expect((await library.migrateProjects()).added).toBe(0)
  })
})

describe('starter templates', async () => {
  const { Library, bundledTemplates } = await import('../src/main/library')
  const { dirs } = await import('../src/main/env')
  const { houseLint } = await import('../src/shared/house-lint')
  const { readFileSync, readdirSync } = await import('node:fs')

  it('are seeded once, with parameters, and a removed one stays removed', () => {
    const library = new Library()
    const first = library.seedBundled()
    expect(first).toHaveLength(3)
    const list = library.listTemplates().filter((t) => t.bundled)
    expect(list.map((t) => t.name).sort()).toEqual(['SaaS launch, 15s', 'Talking head, captioned', 'Testimonial, 20s'])
    const saas = list.find((t) => t.name === 'SaaS launch, 15s')!
    const enabled = saas.params.filter((p) => p.enabled).map((p) => p.label)
    expect(enabled).toEqual(expect.arrayContaining(['Hook', 'Brand name', 'Tagline', 'Accent', 'Font display']))
    expect(saas.params.find((p) => p.group === 'Timing')?.enabled).toBe(false)
    expect(saas.thumbUrl).toBeTruthy()
    expect(library.seedBundled()).toEqual([])
    rmSync(join(dirs.templates, saas.id), { recursive: true, force: true })
    expect(library.seedBundled()).toEqual([])
    expect(library.listTemplates().some((t) => t.id === saas.id)).toBe(false)
  })

  it('pass the house quality bar with no errors and no placeholder copy', () => {
    for (const slug of readdirSync(bundledTemplates())) {
      const html = readFileSync(join(bundledTemplates(), slug, 'files', 'index.html'), 'utf8')
      const findings = houseLint(html)
      expect(findings.filter((f) => f.severity === 'error'), slug).toEqual([])
      expect(findings.map((f) => f.code), slug).not.toContain('house_short_hold')
    }
  })
})
