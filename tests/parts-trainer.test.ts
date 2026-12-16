import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExampleStatus } from '../src/shared/parts'
import type { BuildTools } from '../src/main/parts/build'

const sandbox = vi.hoisted(() => {
  const dir = `${process.env.TEMP ?? '/tmp'}/made-studio-trainer-${process.pid}`
  process.env.MADE_STUDIO_DATA_DIR = `${dir}/data`
  return dir
})
vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), setPath: () => {} } }))
const { dirs } = await import('../src/main/env')
const { PartsStore } = await import('../src/main/parts/store')
const { PartsTrainer } = await import('../src/main/parts/trainer')
const { CannotAsk, LimitReached } = await import('../src/main/agents/editor-run')
afterAll(() => rmSync(sandbox, { recursive: true, force: true }))

const LEARNT = JSON.stringify({ always: ['A box arrives'], options: [], ranges: [] })
let store: InstanceType<typeof PartsStore>, trainer: InstanceType<typeof PartsTrainer>
let partId: string, ids: Record<string, string>, log: string[], fail: Record<string, Error | undefined>, hold: string, time: number, blocked: string, measuredTimes: number, letGo: () => void, faults: string, renders: number, onRender: (n: number) => void
/** Which editor was asked each time, and the editors that cannot answer. */
let askedOn: string[], out: Record<string, Error | undefined>

const nameOf = (cwd: string) => Object.keys(ids).find((k) => cwd.includes(ids[k])) ?? 'learn'
const make = () => new PartsTrainer(store, async (editorId) => {
  if (blocked) throw new CannotAsk(blocked)
  const tools: BuildTools = {
    ask: async (prompt, o) => {
      const who = nameOf(o.cwd)
      if (askedOn.at(-1) !== editorId) askedOn.push(editorId)
      if (out[editorId]) throw out[editorId]
      if (prompt.includes('First choose what to measure') || prompt.includes('Work out what makes it')) log.push(`${who}+`)
      if (hold === who) await new Promise<void>((r) => { letGo = r })
      if (fail[who]) throw fail[who]
      if (who === 'learn') return prompt.includes('Work out what makes it') ? LEARNT : '{"name":"S","idea":"I","faults":[]}'
      if (o.mode === 'build') writeFileSync(join(o.cwd, 'rebuild', 'index.html'), who)
      return `{"moves":[],"faults":${faults}}`
    },
    check: async () => [], render: async (_d, out) => { onRender(++renders); writeFileSync(out, 'video') }, diff: async () => ({ pass: true, mean: 0.95, worst: [], missing: [] }),
    pairs: async () => ['pairs-1.jpg'], sheet: async () => ['sheet-1.jpg'], track: async () => {}, signature: async () => ({ motion: [], detail: [] })
  }
  return tools
}, { done: (f) => existsSync(join(f, 'measure.json')), clip: async (f) => { measuredTimes++; mkdirSync(join(f, 'study'), { recursive: true }); writeFileSync(join(f, 'measure.json'), '{}') } }, () => {}, () => time)

const add = (name: string, status: ExampleStatus = 'waiting') => {
  ids[name] = crypto.randomUUID()
  store.addExample(partId, { id: ids[name], from: name, what: 'Typing', duration: 3, width: 1920, height: 1080, fps: 30, status, reason: '', score: null, moves: [], fontNote: '', acceptedAt: `2020-12-${10 + Object.keys(ids).length}` })
  writeFileSync(join(store.exampleFolder(partId, ids[name]), 'clip.mp4'), 'clip')
}
const at = (name: string) => store.get(partId).examples.find((e) => e.id === ids[name])!
const running = (name: string) => vi.waitFor(() => expect(log).toContain(`${name}+`))

beforeEach(() => {
  rmSync(dirs.parts, { recursive: true, force: true })
  store = new PartsStore(async (p) => rmSync(p, { recursive: true, force: true }), () => {})
  ids = {}; log = []; fail = {}; hold = ''; time = 0; blocked = ''; measuredTimes = 0; letGo = () => {}; faults = '[]'; renders = 0; onRender = () => {}; askedOn = []; out = {}
  partId = store.create('AI prompting', 'Interface').id
  trainer = make()
})

describe('the parts queue', () => {
  it('does nothing, even after a restart, until the user presses Learn on that part', async () => {
    add('a', 'rebuilding'); const other = store.create('Other', 'Text').id
    trainer.pump(); trainer.recover(); await trainer.idle()
    expect(log).toEqual([]); expect(at('a').status).toBe('waiting')
    trainer.learn(other); await trainer.idle(); expect(log).toEqual([])
    trainer.learn(partId); await trainer.idle()
    expect(log).toEqual(['a+', 'learn+']); expect(store.get(partId).learnAt).toBe('')
  })

  it('references added later wait for the next Learn, and what was being learnt is kept', async () => {
    add('a', 'good'); hold = 'learn'; trainer.learn(partId); await running('learn')
    add('b'); store.patchExample(partId, ids.b, { acceptedAt: '2999-01-01' }); hold = ''; letGo(); await trainer.idle()
    expect(log).toEqual(['learn+']); expect(at('b').status).toBe('waiting')
    expect(store.get(partId)).toMatchObject({ stale: true, learnAt: '', draft: { exampleIds: [ids.a] } })
    store.patchExample(partId, ids.b, { acceptedAt: '2020-12-20' }); trainer.learn(partId); await trainer.idle()
    expect(log).toEqual(['learn+', 'b+', 'learn+']); expect(store.get(partId)).toMatchObject({ stale: false, draft: { exampleIds: [ids.a, ids.b] } })
  })

  it('stopping one part leaves it waiting for Learn', async () => {
    add('a'); hold = 'a'; trainer.learn(partId); await running('a')
    const gone = trainer.unlearn(partId); letGo(); await gone; await trainer.idle()
    expect(at('a').status).toBe('waiting'); expect(store.get(partId).learnAt).toBe(''); expect(log).toEqual(['a+'])
  })

  it('pressing Learn carries on a queue the user had paused, but not one at a limit', async () => {
    add('a'); store.setQueue({ paused: true, stuck: [{ editorId: 'c', reason: 'limit', resumeAt: new Date(9_000_000).toISOString(), message: '' }] }); trainer.learn(partId, 'c'); await trainer.idle(); expect(log).toEqual([])
    store.setQueue({ paused: true, stuck: [] }); trainer.learn(partId); await trainer.idle(); expect(at('a').status).toBe('good')
  })

  it('asks for nothing more once every example has failed', async () => {
    add('a'); fail.a = new Error('Boom'); trainer.learn(partId); await trainer.idle()
    expect(store.get(partId).learnAt).toBe('')
  })

  it('does one example at a time, then learns once', async () => {
    add('a'); add('b'); add('c')
    trainer.learn(partId); trainer.pump(); await trainer.idle()
    expect(log).toEqual(['a+', 'b+', 'c+', 'learn+'])
    expect(store.get(partId)).toMatchObject({ stale: false, error: '', draft: { learnt: { always: ['A box arrives'] }, samples: [{ name: 'S' }, { name: 'S' }] } })
    expect(at('a')).toMatchObject({ status: 'good', score: 0.95 })
    expect(existsSync(join(store.exampleFolder(partId, ids.a), 'compare'))).toBe(false)
  })

  it('a failure marks that example and carries on', async () => {
    add('a'); add('b'); fail.a = new Error('Boom')
    trainer.learn(partId); await trainer.idle()
    expect(at('a')).toMatchObject({ status: 'failed', reason: 'Boom' }); expect(at('b').status).toBe('good')
    expect(log.at(-1)).toBe('learn+')
  })

  it('work left over from a crash goes back to waiting, and is measured only once', async () => {
    add('a', 'rebuilding'); writeFileSync(join(store.exampleFolder(partId, ids.a), 'measure.json'), '{}')
    const left = join(store.folder(partId), 'versions', crypto.randomUUID()); mkdirSync(left, { recursive: true })
    store.patch(partId, { learnAt: '2021-01-01' }); trainer.recover()
    expect(existsSync(left)).toBe(false)
    await trainer.idle()
    expect(at('a').status).toBe('good'); expect(measuredTimes).toBe(0)
  })

  it('stays paused after a restart', async () => {
    add('a', 'measuring'); store.patch(partId, { learnAt: '2021-01-01' }); store.setQueue({ paused: true, stuck: [] })
    trainer.recover(); await trainer.idle()
    expect(at('a').status).toBe('waiting'); expect(log).toEqual([])
    trainer.resume(); await trainer.idle(); expect(at('a').status).toBe('good')
  })

  it('at a limit it stops, keeps the example and carries on after the reset', async () => {
    add('a'); add('b'); fail.a = new LimitReached(5000)
    trainer.learn(partId); await trainer.idle()
    expect(store.queue()).toMatchObject({ paused: false, stuck: [{ editorId: '', reason: 'limit', resumeAt: new Date(5_000_000).toISOString() }] })
    expect(at('a').status).toBe('waiting'); expect(log).toEqual(['a+'])
    fail = {}; trainer.pump(); await trainer.idle(); expect(log).toEqual(['a+'])
    time = 5_000_001; trainer.pump(); await trainer.idle()
    expect(at('a').status).toBe('good'); expect(store.queue().stuck).toEqual([])
  })

  it('a limit while learning keeps the part waiting to learn', async () => {
    add('a', 'good'); fail.learn = new LimitReached(null)
    trainer.learn(partId); await trainer.idle()
    expect(store.get(partId)).toMatchObject({ stale: true, error: '' }); expect(store.queue().stuck).toMatchObject([{ reason: 'limit', resumeAt: null }])
  })

  it('with an editor that cannot be asked, the queue waits with the reason instead of failing every example', async () => {
    add('a'); add('b'); blocked = 'claude 1 is not signed in.'
    trainer.learn(partId); await trainer.idle()
    expect(store.queue()).toMatchObject({ stuck: [{ reason: 'editor', message: 'claude 1 is not signed in.' }] })
    expect([at('a').status, at('b').status]).toEqual(['waiting', 'waiting'])
  })

  it('pausing stops Claude and the example waits', async () => {
    add('a'); hold = 'a'; trainer.learn(partId); await running('a')
    expect(trainer.running()).toMatchObject({ partId, exampleId: ids.a, phase: 'rebuilding' })
    const paused = trainer.pause(); letGo(); await paused
    expect(at('a').status).toBe('waiting'); expect(trainer.running()).toBeNull(); expect(store.queue()).toEqual({ paused: true, stuck: [] })
  })

  it('pausing during the last render leaves the example waiting, not weaker', async () => {
    add('a'); faults = '["Too slow"]'
    let paused: Promise<void> | undefined
    onRender = (n) => { if (n === 4) paused = trainer.pause() }
    trainer.learn(partId); await trainer.idle(); await paused
    expect(renders).toBe(4); expect(at('a').status).toBe('waiting')
  })

  it('trying a weaker example again never loses it when the new try fails', async () => {
    add('a'); faults = '["Too slow"]'; trainer.learn(partId); await trainer.idle()
    const code = join(store.exampleFolder(partId, ids.a), 'rebuild', 'index.html'), first = readFileSync(code, 'utf8')
    expect(at('a').status).toBe('weak')
    onRender = () => { throw new Error('Broken') }
    trainer.retry(partId, ids.a); await trainer.idle()
    expect(at('a')).toMatchObject({ status: 'weak', reason: expect.stringMatching(/earlier rebuild was kept.*Broken/i) })
    expect(readFileSync(code, 'utf8')).toBe(first)
    expect(existsSync(join(store.exampleFolder(partId, ids.a), 'before'))).toBe(false)
  })

  it('deleting the example being worked on stops it, writes nothing and carries on', async () => {
    add('a'); add('b'); hold = 'a'; trainer.learn(partId); await running('a')
    const gone = trainer.change(partId, ids.a, () => store.removeExample(partId, ids.a)); letGo(); await gone; await trainer.idle()
    expect(existsSync(store.exampleFolder(partId, ids.a))).toBe(false)
    expect(at('b').status).toBe('good'); expect(log).toEqual(['a+', 'b+', 'learn+'])
  })

  it('deleting the part being learnt does not bring it back', async () => {
    add('a', 'good'); hold = 'learn'; trainer.learn(partId); await running('learn')
    const gone = trainer.change(partId, null, () => store.remove(partId)); letGo(); await gone; await trainer.idle()
    expect(existsSync(store.folder(partId))).toBe(false)
  })

  it('a failed learn waits for Try again and never loops', async () => {
    add('a', 'good'); fail.learn = new Error('No answer'); trainer.learn(partId); await trainer.idle()
    expect(log).toEqual(['learn+']); expect(store.get(partId)).toMatchObject({ error: 'No answer', stale: true, draft: null })
    fail = {}; trainer.retry(partId, null); await trainer.idle()
    expect(store.get(partId).draft).not.toBeNull()
  })

  it('a note written while it learns makes it learn again', async () => {
    add('a', 'good'); hold = 'learn'; trainer.learn(partId); await running('learn')
    store.addNote(partId, 'Slower'); hold = ''; letGo(); await trainer.idle()
    expect(log).toEqual(['learn+', 'learn+']); expect(store.get(partId).stale).toBe(false)
  })

  it('a failed example can be tried again', async () => {
    add('a'); fail.a = new Error('Boom'); trainer.learn(partId); await trainer.idle()
    fail = {}; trainer.retry(partId, ids.a); await trainer.idle()
    expect(at('a')).toMatchObject({ status: 'good', reason: '' })
  })
})

describe('parts on different editors', () => {
  let other: string
  const second = () => { other = store.create('Logo', 'Text').id; const id = crypto.randomUUID(); ids.z = id; store.addExample(other, { id, from: 'z', what: 'Logo', duration: 3, width: 1920, height: 1080, fps: 30, status: 'waiting', reason: '', score: null, moves: [], fontNote: '', acceptedAt: '2020-12-01' }); writeFileSync(join(store.exampleFolder(other, id), 'clip.mp4'), 'clip') }
  const done = (id: string) => !!store.get(id).draft

  it('each part uses the editor it was started with, after a restart too', async () => {
    add('a'); second(); store.setQueue({ paused: true, stuck: [] })
    store.patch(partId, { learnAt: '2021-01-01', editorId: 'g' }); store.patch(other, { learnAt: '2021-01-02', editorId: 'c' })
    trainer = make(); trainer.recover(); trainer.resume(); await trainer.idle()
    expect(askedOn).toEqual(['g', 'c']); expect([done(partId), done(other)]).toEqual([true, true])
  })

  it('a limit on one editor holds only its own parts, and never moves them', async () => {
    add('a'); second(); out.c = new LimitReached(5000)
    trainer.learn(partId, 'c'); await trainer.idle(); trainer.learn(other, 'g'); await trainer.idle()
    expect(askedOn).toEqual(['c', 'g']); expect([done(partId), done(other)]).toEqual([false, true])
    expect(store.get(partId)).toMatchObject({ editorId: 'c', learnAt: expect.stringMatching(/^20/) })
  })

  it('with both editors out it stops, instead of asking each in turn', async () => {
    add('a'); second(); out = { c: new LimitReached(5000), g: new LimitReached(null) }
    trainer.learn(partId, 'c'); trainer.learn(other, 'g'); await trainer.idle()
    expect(askedOn).toEqual(['c', 'g']); expect(store.queue().stuck.map((x) => x.editorId)).toEqual(['c', 'g'])
    trainer.pump(); await trainer.idle(); expect(askedOn).toEqual(['c', 'g'])
  })

  it('another editor takes over only when the user says so', async () => {
    add('a'); out.c = new LimitReached(5000); trainer.learn(partId, 'c'); await trainer.idle()
    trainer.carryOn('c', 'g'); await trainer.idle()
    expect(askedOn).toEqual(['c', 'g']); expect(done(partId)).toBe(true); expect(store.get(partId).editorId).toBe('g'); expect(store.queue().stuck).toEqual([])
  })

  it('Carry on with the same editor asks it again', async () => {
    add('a'); out.c = new LimitReached(null); trainer.learn(partId, 'c'); await trainer.idle()
    out = {}; trainer.carryOn('c', 'c'); await trainer.idle(); expect(done(partId)).toBe(true)
  })

  it('an editor that was signed out is asked again when Learn is pressed', async () => {
    add('a'); blocked = 'Claude is not signed in.'; trainer.learn(partId, 'c'); await trainer.idle()
    blocked = ''; trainer.learn(partId, 'c'); await trainer.idle(); expect(done(partId)).toBe(true)
  })

  it('says which editor is working, so it is not removed meanwhile', async () => {
    add('a'); hold = 'a'; trainer.learn(partId, 'g'); await running('a')
    expect(trainer.using()).toBe('g'); const stop = trainer.pause(); letGo(); await stop; expect(trainer.using()).toBeNull()
  })
})
