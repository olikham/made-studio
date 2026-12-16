import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const sandbox = vi.hoisted(() => {
  const dir = `${process.env.TEMP ?? '/tmp'}/made-studio-intake-${process.pid}`
  process.env.MADE_STUDIO_DATA_DIR = `${dir}/data`
  return dir
})
vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), setPath: () => {} } }))
const { dirs } = await import('../src/main/env')
const { PartsStore } = await import('../src/main/parts/store')
const { Intake } = await import('../src/main/parts/intake')
const { LimitReached } = await import('../src/main/agents/editor-run')
afterAll(() => rmSync(sandbox, { recursive: true, force: true }))

const clip = join(sandbox, 'ad.mov')
const PIECES = JSON.stringify({ pieces: [{ start: 0, end: 2, what: 'Typing', newPart: { name: 'AI prompting', category: 'Interface' } }, { start: 2, end: 4, what: 'Sending', newPart: { name: 'ai prompting', category: 'Interface' } }, { start: 5, end: 7, what: 'Logo', newPart: { name: 'Logo', category: 'Text' } }] })
let store: InstanceType<typeof PartsStore>, reply: () => Promise<string>, asked: number, duration: number, cutFails: boolean
let askedOn: string[] = []
const make = () => new Intake(store, async (editorId) => async () => { asked++; askedOn.push(editorId); return reply() }, {
  check: async () => ({ duration, width: 1920, height: 1080, fps: 30 }),
  prepare: async (_from, to) => { writeFileSync(to, 'video'); return { duration, width: 1920, height: 1080, fps: 30 } },
  study: async () => ({ sheets: ['study/sheet-1.jpg'], cuts: [] }),
  cut: async (_s, folder) => { if (cutFails) throw new Error('No space left'); mkdirSync(folder, { recursive: true }); writeFileSync(join(folder, 'clip.mp4'), 'clip') }
}, 20)
beforeEach(() => {
  rmSync(dirs.parts, { recursive: true, force: true })
  writeFileSync(clip, 'video')
  store = new PartsStore(async (p) => rmSync(p, { recursive: true, force: true }), () => {})
  asked = 0; askedOn = []; duration = 10; cutFails = false; reply = async () => PIECES
})
const ready = async () => { const intake = make(); const [u] = await intake.add([clip]); await intake.idle(); return { intake, u: store.upload(u.id) } }

describe('adding a reference', () => {
  it('reads it and waits for a decision, keeping nothing yet', async () => {
    const { u } = await ready()
    expect(u).toMatchObject({ name: 'ad', status: 'review', pieces: [{ what: 'Typing' }, { what: 'Sending' }, { what: 'Logo' }] })
    expect(store.list()).toEqual([])
  })

  it('refuses one that is too long, with the reason, and still reads the others', async () => {
    duration = 700
    const { u } = await ready()
    expect(u).toMatchObject({ status: 'failed', error: 'References can be up to 10 minutes. Trim this one to the part you want first.' })
    expect(asked).toBe(0)
  })

  it('keeps only the chosen pieces, making one part for one name', async () => {
    const { intake, u } = await ready()
    await intake.accept(u.id, [u.pieces[0].id, u.pieces[1].id])
    const [part, ...rest] = store.list()
    expect(rest).toEqual([])
    expect(part).toMatchObject({ name: 'AI prompting', category: 'Interface', stale: true, learnAt: '', examples: [{ what: 'Typing', status: 'waiting', from: 'ad', duration: 2 }, { what: 'Sending' }] })
    expect(existsSync(join(store.exampleFolder(part.id, part.examples[0].id), 'clip.mp4'))).toBe(true)
    expect(store.upload(u.id).pieces.map((p) => p.state)).toEqual(['accepted', 'accepted', 'open'])
    intake.edit(u.id, u.pieces[2].id, { state: 'rejected' })
    await intake.accept(u.id, [])
    expect(store.uploads()).toEqual([])
  })

  it('a reference added to one part is split for that part, whatever Claude calls the pieces', async () => {
    const id = store.create('Kinetic line', 'Text').id, intake = make(), [first] = await intake.add([clip], id)
    await intake.idle()
    const u = store.upload(first.id)
    expect(u.partId).toBe(id); expect(u.pieces.map((p) => [p.partId, p.newPart])).toEqual([[id, null], [id, null], [id, null]])
    expect(intake.addPiece(u.id, 8, 9).pieces.at(-1)).toMatchObject({ partId: id, newPart: null })
    await intake.accept(u.id, [u.pieces[2].id])
    expect(store.list()).toMatchObject([{ id, stale: true, learnAt: '', examples: [{ what: 'Logo', status: 'waiting' }] }])
    await expect(intake.add([clip], crypto.randomUUID())).rejects.toThrow()
  })

  it('when that part is deleted meanwhile, the pieces keep the names Claude gave them', async () => {
    const id = store.create('Kinetic line', 'Text').id, intake = make()
    reply = async () => { await store.remove(id); return PIECES }
    const [u] = await intake.add([clip], id); await intake.idle()
    expect(store.upload(u.id).pieces[0]).toMatchObject({ partId: null, newPart: { name: 'AI prompting' } })
  })

  it('a clip that cannot be cut adds nothing', async () => {
    const { intake, u } = await ready()
    cutFails = true
    await expect(intake.accept(u.id, [u.pieces[0].id])).rejects.toThrow('No space left')
    expect(store.list()).toEqual([]); expect(store.upload(u.id).pieces[0].state).toBe('open')
  })

  it('keeps the pieces even when the finished reference cannot be recycled yet, and recycles it later', async () => {
    const { intake, u } = await ready()
    let locked = 1
    const recycle = store.removeUpload.bind(store)
    store.removeUpload = async (id) => { if (locked-- > 0) throw new Error('In use'); await recycle(id) }
    expect(await intake.accept(u.id, u.pieces.map((p) => p.id))).toHaveLength(2)
    await vi.waitFor(() => expect(store.uploads()).toEqual([]))
  })

  it('a finished reference left behind is recycled at the next start', async () => {
    const { u } = await ready()
    store.writeUpload({ ...u, pieces: u.pieces.map((p) => ({ ...p, state: 'accepted' as const })) })
    make().recover()
    await vi.waitFor(() => expect(store.uploads()).toEqual([]))
  })

  it('refuses more pieces than a reference can hold, instead of losing it', async () => {
    const { intake, u } = await ready()
    store.writeUpload({ ...u, pieces: Array.from({ length: 60 }, (_, i) => ({ ...u.pieces[0], id: `p${i}` })) })
    expect(() => intake.addPiece(u.id, 8, 9)).toThrow(/up to 60 pieces/)
    expect(store.uploads()).toHaveLength(1)
  })

  it('trims, joins and adds pieces within the limits', async () => {
    const { intake, u } = await ready()
    expect(intake.edit(u.id, u.pieces[0].id, { end: 1.51 }).pieces[0].end).toBe(1.5)
    expect(() => intake.edit(u.id, u.pieces[0].id, { end: 0.2 })).toThrow(/between 0.5 and 20 seconds/)
    expect(intake.join(u.id, u.pieces[0].id).pieces).toMatchObject([{ start: 0, end: 4 }, { start: 5 }])
    expect(intake.addPiece(u.id, 8, 9).pieces).toHaveLength(3)
    expect(() => intake.join(u.id, store.upload(u.id).pieces[2].id)).toThrow(/no piece after/i)
  })

  it('an unreadable answer gives a reason, and Try again reads it again', async () => {
    reply = async () => 'Sorry'
    const { intake, u } = await ready()
    expect(u).toMatchObject({ status: 'failed', error: expect.stringMatching(/no animations were found/i) })
    reply = async () => PIECES
    intake.retry(u.id); await intake.idle()
    expect(store.upload(u.id)).toMatchObject({ status: 'review', error: '' })
  })

  it('a spent limit says when to try again', async () => {
    reply = async () => { throw new LimitReached(Date.now() / 1000 + 3600, 'Claude') }
    expect((await ready()).u.error).toMatch(/Claude’s limit is reached\. It resets at \d\d:\d\d.*another editor/)
  })

  it('is split by the editor that was picked, after a restart too, and by another only when asked', async () => {
    reply = async () => 'Sorry'
    const intake = make(), [u] = await intake.add([clip], null, 'g'); await intake.idle()
    expect(store.upload(u.id)).toMatchObject({ editorId: 'g', status: 'failed' })
    store.writeUpload({ ...store.upload(u.id), status: 'reading' }); const again = make(); again.recover(); await again.idle()
    reply = async () => PIECES; again.retry(u.id, 'c'); await again.idle()
    expect(askedOn).toEqual(['g', 'g', 'c']); expect(store.upload(u.id)).toMatchObject({ editorId: 'c', status: 'review' })
  })

  it('reading carries on after a restart', async () => {
    const { u } = await ready()
    store.writeUpload({ ...u, status: 'reading', pieces: [] })
    const again = make(); again.recover(); await again.idle()
    expect(store.upload(u.id)).toMatchObject({ status: 'review' })
  })

  it('removing one while it is read does not bring it back', async () => {
    let go = () => {}
    reply = () => new Promise((r) => { go = () => r(PIECES) })
    const intake = make(), [u] = await intake.add([clip])
    await vi.waitFor(() => expect(asked).toBe(1))
    const gone = intake.remove(u.id); go(); await gone; await intake.idle()
    expect(store.uploads()).toEqual([]); expect(existsSync(store.uploadFolder(u.id))).toBe(false)
  })
})
