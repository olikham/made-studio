import { existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PartExample, PartVersion } from '../src/shared/parts'

const sandbox = vi.hoisted(() => {
  const dir = `${process.env.TEMP ?? '/tmp'}/made-studio-parts-${process.pid}`
  process.env.MADE_STUDIO_DATA_DIR = `${dir}/data`
  return dir
})
vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), setPath: () => {} } }))
const { dirs } = await import('../src/main/env')
const { PartsStore } = await import('../src/main/parts/store')

afterAll(() => rmSync(sandbox, { recursive: true, force: true }))

let store: InstanceType<typeof PartsStore>, trashed: string[], changes: number
beforeEach(() => {
  rmSync(dirs.parts, { recursive: true, force: true })
  trashed = []; changes = 0
  store = new PartsStore(async (path) => { trashed.push(path); rmSync(path, { recursive: true, force: true }) }, () => { changes++ })
})

it('refuses more notes or examples than a part can hold, instead of losing it', () => {
  const full = store.create('Full', 'Text').id
  store.patch(full, { notes: Array.from({ length: 100 }, () => ({ at: '', text: 'x' })) })
  expect(() => store.addNote(full, 'One more')).toThrow(/up to 100 notes/)
  store.patch(full, { examples: Array.from({ length: 200 }, example) })
  expect(() => store.addExample(full, example())).toThrow(/up to 200 examples/)
  expect(store.get(full).examples).toHaveLength(200)
})
const example = (): PartExample => ({ id: crypto.randomUUID(), from: 'ad', what: 'Typing', duration: 3, width: 1920, height: 1080, fps: 30, status: 'waiting', reason: '', score: null, moves: [], fontNote: '', acceptedAt: '2026-12-15' })
const version = (): PartVersion => {
  const v = { id: crypto.randomUUID(), at: '2026-12-15', exampleIds: [], samples: [], learnt: { always: [], options: [], quality: [], ranges: [], slots: [], length: { low: 0, high: 0 }, starts: [], ends: [] } }
  return v
}
const withClip = (partId: string) => {
  const e = example()
  store.addExample(partId, e)
  writeFileSync(join(store.exampleFolder(partId, e.id), 'clip.mp4'), 'clip')
  return e.id
}

describe('parts on disk', () => {
  it('starts empty, with the starting categories', () => {
    expect(store.list()).toEqual([])
    expect(store.categories()).toEqual(['Motion graphics', 'Text', 'Interface', 'Logo and endings', 'Backgrounds', 'Transitions'])
  })

  it('renaming a category carries its parts, deleting it makes them Uncategorised', () => {
    const p = store.create('Kinetic line', 'Text')
    store.setCategories({ from: 'Text', to: 'Type' }); expect(store.get(p.id).category).toBe('Type')
    expect(store.setCategories({ from: 'Type', to: null })).not.toContain('Type'); expect(store.get(p.id).category).toBe('Uncategorised')
    expect(() => store.setCategories({ from: 'Uncategorised', to: null })).toThrow()
    expect(store.setCategories({ from: null, to: 'Charts' })).toContain('Charts')
    expect(() => store.setCategories({ from: null, to: ' charts ' })).toThrow(/already/i)
  })

  it('refuses a second part with the same name in a category', () => {
    store.create('Logo', 'Text')
    expect(() => store.create('logo ', 'Text')).toThrow('You already have an animation called “logo” in Text.')
    expect(store.create('Logo', 'Interface').category).toBe('Interface')
  })

  it('keeps the approved version while a new draft is made', () => {
    const { id } = store.create('A', 'Text'), [one, two] = [version(), version()]
    store.setDraft(id, one); mkdirSync(store.versionFolder(id, one.id), { recursive: true }); store.approve(id)
    store.addNote(id, 'Quicker cursor')
    expect(store.get(id)).toMatchObject({ approved: { id: one.id }, draft: null, stale: true, learnAt: expect.stringMatching(/^20/), notes: [{ text: 'Quicker cursor' }] })
    store.setDraft(id, two); expect(store.get(id)).toMatchObject({ approved: { id: one.id }, draft: { id: two.id } })
    expect(store.approve(id)).toMatchObject({ approved: { id: two.id }, draft: null })
    expect(trashed).toEqual([store.versionFolder(id, one.id)])
    expect(() => store.approve(id)).toThrow(/no samples to approve/i)
  })

  it('a note arriving while it learns keeps the part waiting to learn again', () => {
    const { id } = store.create('A', 'Text')
    store.patch(id, { stale: false }); store.addNote(id, 'Slower')
    store.setDraft(id, version())
    expect(store.get(id)).toMatchObject({ stale: true })
  })

  it('a result for something deleted meanwhile writes nothing', async () => {
    const { id } = store.create('A', 'Text'), exampleId = withClip(id)
    await store.removeExample(id, exampleId)
    expect(trashed).toHaveLength(1)
    expect(store.get(id).stale).toBe(true)
    expect(store.patchExample(id, exampleId, { status: 'good' })).toBeNull()
    expect(existsSync(store.exampleFolder(id, exampleId))).toBe(false)
    await store.remove(id)
    expect(store.patch(id, { stale: false })).toBeNull(); expect(store.setDraft(id, version())).toBeNull()
    expect(existsSync(store.folder(id))).toBe(false)
  })

  it('moving an example takes its files and asks both parts to learn again', () => {
    const a = store.create('A', 'Text').id, b = store.create('B', 'Text').id, exampleId = withClip(a)
    store.patch(a, { stale: false })
    store.moveExample(exampleId, a, b)
    expect(existsSync(join(store.exampleFolder(b, exampleId), 'clip.mp4'))).toBe(true)
    expect(store.get(a)).toMatchObject({ examples: [], stale: true })
    expect(store.get(b)).toMatchObject({ examples: [{ id: exampleId }], stale: true })
  })

  it('skips a damaged part and still lists the rest', () => {
    const a = store.create('A', 'Text').id, b = store.create('B', 'Text').id
    writeFileSync(join(store.folder(a), 'part.json'), '{"id"')
    expect(store.list().map((p) => p.id)).toEqual([b])
  })

  it('keeps uploads and the queue, and says when something changed', async () => {
    const id = crypto.randomUUID()
    store.writeUpload({ id, name: 'ad', path: '', at: '2026-12-15', status: 'review', error: '', duration: 5, width: 1, height: 1, fps: 30, pieces: [], partId: null, editorId: '' })
    expect(store.uploads().map((u) => u.id)).toEqual([id])
    await store.removeUpload(id); expect(store.uploads()).toEqual([])
    store.setQueue({ paused: true, stuck: [] }); expect(store.queue()).toEqual({ paused: true, stuck: [] })
    expect(changes).toBeGreaterThanOrEqual(3)
  })

  it('gives the window addresses only for files that are there, new ones when a file changes', () => {
    const p = store.create('Typing', 'Text'), e = withClip(p.id), rebuild = join(store.exampleFolder(p.id, e), 'rebuild.mp4')
    const seen = () => store.view(store.get(p.id)).examples[0]
    expect(seen()).toMatchObject({ clip: expect.stringMatching(/^msmedia:.*clip\.mp4/), poster: null, rebuild: null })
    writeFileSync(rebuild, 'one'); utimesSync(rebuild, 1, 1); const first = seen().rebuild
    utimesSync(rebuild, 2, 2); expect(seen().rebuild).not.toBe(first); expect(first).toContain('rebuild.mp4')
    const v = { ...version(), samples: [{ name: 'S', idea: '', close: null }] }; store.setDraft(p.id, v)
    const at = join(store.versionFolder(p.id, v.id), 'samples', '1'); mkdirSync(at, { recursive: true }); writeFileSync(join(at, 'sample.mp4'), 'x')
    expect(store.view(store.get(p.id)).draft!.samples[0].video).toContain('sample.mp4')
  })

  it('never tells the window where the user’s own file is', () => {
    const id = crypto.randomUUID()
    store.writeUpload({ id, name: 'ad', path: 'C:/private/ad.mp4', at: '', status: 'reading', error: '', duration: 0, width: 0, height: 0, fps: 0, pieces: [], partId: null, editorId: '' })
    expect(JSON.stringify(store.uploadView(store.upload(id)))).not.toContain('private')
  })

  it('refuses an id that leaves the folder', () => { for (const bad of ['../x', '', 'C:/x']) { expect(() => store.get(bad)).toThrow(); expect(() => store.folder(bad)).toThrow() } })
})

describe('records saved before an editor could be chosen', () => {
  const library = (queue: object) => { mkdirSync(dirs.parts, { recursive: true }); writeFileSync(join(dirs.parts, 'library.json'), JSON.stringify({ categories: ['Text'], queue })) }
  it('a paused queue still loads, and still waits for the same reason', () => {
    const store = new PartsStore(async () => {}, () => {}), at = '2026-12-16T18:00:00.000Z'
    library({ paused: true, reason: 'user', resumeAt: null, message: '' }); expect(store.queue()).toEqual({ paused: true, stuck: [] })
    library({ paused: true, reason: 'limit', resumeAt: at, message: '' }); expect(store.queue()).toEqual({ paused: false, stuck: [{ editorId: '', reason: 'limit', resumeAt: at, message: '' }] })
    library({ paused: true, reason: 'claude', resumeAt: null, message: 'Not signed in' }); expect(store.queue()).toEqual({ paused: false, stuck: [{ editorId: '', reason: 'editor', resumeAt: null, message: 'Not signed in' }] })
    library({ paused: false, reason: '', resumeAt: null, message: '' }); expect(store.queue()).toEqual({ paused: false, stuck: [] }); expect(store.categories()).toEqual(['Text'])
  })
  it('work that was already asked for goes on with Claude, and nothing else gets an editor', () => {
    const store = new PartsStore(async () => {}, () => {})
    library({}); const asked = store.create('Asked', 'Text').id, idle = store.create('Idle', 'Text').id, chosen = store.create('Chosen', 'Text').id
    for (const id of [asked, idle, chosen]) { const path = join(store.folder(id), 'part.json'), { editorId: _, ...old } = JSON.parse(readFileSync(path, 'utf8')); writeFileSync(path, JSON.stringify(old)) }
    expect(store.get(asked).editorId).toBe('')
    store.patch(asked, { learnAt: '2026-12-15' }); store.patch(chosen, { learnAt: '2026-12-15', editorId: 'g' }); store.setQueue({ paused: false, stuck: [{ editorId: '', reason: 'limit', resumeAt: null, message: '' }] })
    store.adopt('claude-1')
    expect([asked, idle, chosen].map((id) => store.get(id).editorId)).toEqual(['claude-1', '', 'g']); expect(store.queue().stuck[0].editorId).toBe('claude-1')
  })
})

describe('animations that come with the app', () => {
  const from = join(sandbox, 'included')
  const include = (name: string, category: string, id = crypto.randomUUID()) => {
    const v = { ...version(), samples: [{ name: 'One', idea: 'Words rise', close: null }] }, at = join(from, name)
    mkdirSync(join(at, 'samples', '1'), { recursive: true })
    writeFileSync(join(at, 'samples', '1', 'index.html'), '<div></div>')
    writeFileSync(join(at, 'part.json'), JSON.stringify({ id, name, category, approved: v, examples: [example()], notes: [{ at: '', text: 'private' }], editorId: 'e' }))
    return { id, version: v.id }
  }
  beforeEach(() => rmSync(from, { recursive: true, force: true }))
  it('are ready to use, with their category and nothing of what they were learnt from', () => {
    const a = include('Words', 'Counters')
    expect(store.seedIncluded(from)).toEqual([a.id])
    expect(store.get(a.id)).toMatchObject({ name: 'Words', category: 'Counters', examples: [], notes: [], draft: null, editorId: '', approved: { id: a.version } })
    expect(store.categories()).toContain('Counters')
    expect(existsSync(join(store.versionFolder(a.id, a.version), 'samples', '1', 'index.html'))).toBe(true)
  })
  it('come once: a deleted one stays deleted, a changed one stays changed, and a new one still arrives', async () => {
    const a = include('Words', 'Text'), b = include('Numbers', 'Text')
    store.seedIncluded(from)
    await store.remove(a.id); store.update(b.id, { name: 'Mine' })
    const c = include('Logo', 'Text')
    expect(store.seedIncluded(from)).toEqual([c.id])
    expect(store.list().map((p) => p.name).sort()).toEqual(['Logo', 'Mine'])
  })
  it('one with no sample or a bad record is left out, and the rest still come', () => {
    const bad = include('Broken', 'Text'); rmSync(join(from, 'Broken', 'samples'), { recursive: true })
    mkdirSync(join(from, 'Odd')); writeFileSync(join(from, 'Odd', 'part.json'), '{'); writeFileSync(join(from, 'readme.txt'), '')
    const good = include('Good', 'Text')
    expect(store.seedIncluded(from)).toEqual([good.id]); expect(() => store.get(bad.id)).toThrow()
  })
  it('is nothing when none are included', () => { expect(store.seedIncluded(join(sandbox, 'nowhere'))).toEqual([]); expect(store.list()).toEqual([]) })
})
