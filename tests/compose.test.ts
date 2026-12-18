import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { adopt, compositionSchema, dressed, foresee, LOOKS, mountable, placed, readWords, sceneFaults, scenePage, standalone, totalOf, videoPage, writeVideo, type Composition, type Scene } from '../src/shared/compose'
import { fontFiles } from '../src/shared/fonts'
import { scenePrompt, type SceneInput } from '../src/shared/scene-prompts'
import { PartsStore } from '../src/main/parts/store'
import type { BuildTools } from '../src/main/parts/build'
import type { Project } from '../src/shared/types'

const sandbox = vi.hoisted(() => {
  const dir = `${process.env.TEMP ?? '/tmp'}/made-studio-compose-${process.pid}`
  process.env.MADE_STUDIO_DATA_DIR = `${dir}/data`
  return dir
})
vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), setPath: () => {} } }))
const { Composer } = await import('../src/main/compose/composer')
const { LimitReached } = await import('../src/main/agents/editor-run')
const { Locks } = await import('../src/main/locks')
afterAll(() => rmSync(sandbox, { recursive: true, force: true }))

const look = LOOKS[0].look, SIZE = { width: 1080, height: 1920, fps: 30 }
/** A scene as an editor would hand it back. */
const made = (words: Record<string, string>, duration = 3) => {
  const page = scenePage({ ...SIZE, duration, look }), vars = Object.entries(words).map(([id, value]) => ({ id, type: 'string', label: id, default: value, maxLength: 30 }))
  return page.replace(/\]'>/, `,${JSON.stringify(vars).slice(1, -1).replace(/'/g, '&#39;')}]'>`)
    .replace('<!-- your layers -->', Object.keys(words).map((id) => `<div class="w" data-word="${id}"></div>`).join(''))
    .replace('// your animation', Object.keys(words).map((id) => `document.querySelector('[data-word="${id}"]').textContent = v['${id}']`).join('\n  '))
}
const scene = (id: string, o: Partial<Scene> = {}): Scene => ({ id, name: 'Intro', partId: null, ask: '', words: {}, length: null, take: 's0000000a', takes: [{ id: 's0000000a', at: '', idea: '', duration: 3, width: 1080, height: 1920, words: [{ id: 'headline', label: 'Headline', value: 'Hello', max: 30 }], standIn: false, sample: null, close: null }], ...o })
const comp = (scenes: Scene[]): Composition => ({ ...compositionSchema.parse({}), scenes })

describe('a scene', () => {
  it('declares its words, with quotes and apostrophes kept', () => {
    expect(readWords(made({ headline: `It's "here"`, sub: 'Today' }))).toEqual([{ id: 'headline', label: 'headline', value: `It's "here"`, max: 30 }, { id: 'sub', label: 'sub', value: 'Today', max: 30 }])
    expect(readWords(scenePage({ ...SIZE, duration: 3, look }))).toEqual([])
  })
  it('is sent back when its words or look could not be changed later', () => {
    expect(sceneFaults(made({ headline: 'Hello there' }), true)).toEqual([])
    expect(sceneFaults(scenePage({ ...SIZE, duration: 3, look }), true).join()).toMatch(/No text on screen/)
    expect(sceneFaults(made({ headline: 'Hello there' }).replace('<div class="w"', '<b>Hello there</b><div class="w"'), true).join()).toMatch(/written straight into/)
    expect(sceneFaults(made({ headline: 'Hello there' }).replace(/data-word="headline"/g, 'data-x=""'), true).join()).toMatch(/data-word/)
    expect(sceneFaults(made({ headline: 'Hello there' }).replace(/data-composition-variables/, 'data-gone'), true).join()).toMatch(/has lost/)
  })
  it('goes into a video under its own name, and comes back out as a page', () => {
    const html = made({ headline: 'Hello' }), mounted = mountable(html, 's12345678')
    expect(mounted).toContain('data-composition-id="s12345678"'); expect(mounted).toContain('__timelines["s12345678"]')
    expect(mounted).not.toMatch(/gsap\.min\.js|data-fonts|"main"/)
    const back = standalone(mounted, 's12345678', look)
    expect(mountable(back, 's12345678')).toBe(mounted)
    expect(readWords(back)).toEqual(readWords(html))
  })
})

describe('a version older than the look', () => {
  it('is dressed in the look the video has now, with its own words and animation kept', () => {
    const other = { ...LOOKS[3].look, logo: 'assets/logo-1.svg' }, was = made({ headline: 'Tom & “Jo’s” \'day\'' }), now = dressed(was, other)
    expect(readWords(now)).toEqual(readWords(was))
    for (const v of [other.background, other.accent, other.heading, other.body, other.logo]) expect(now).toContain(v)
    const fonts = (s: string) => [...s.matchAll(/assets\/fonts\/([\w-]+\.woff2)/g)].map((m) => m[1])
    expect(fonts(now).sort()).toEqual(fontFiles([other.heading, other.body]).sort())
    expect(dressed(now, other)).toBe(now)
    expect(now.slice(now.indexOf('<body>'))).toBe(was.slice(was.indexOf('<body>')))
  })
})

describe('the video', () => {
  const page = videoPage({ ...SIZE, duration: 10 })
  const write = (c: Composition, html = page) => writeVideo(html, c, { ...SIZE, code: '' })
  it('plays the scenes one after another on whole frames', () => {
    const list = [scene('s00000001', { length: 1.01 }), scene('s00000002')]
    expect(placed(list, 30).map((p) => [p.start, p.length])).toEqual([[0, 1], [1, 3]])
    expect(totalOf(list, 30)).toBe(4)
    const html = write(comp(list))
    expect(html).toContain('data-composition-src="compositions/s00000002.html" data-start="1" data-duration="3"')
    expect(html).toMatch(/data-composition-id="main"[^>]*data-duration="4"/)
  })
  it('gives every scene the look and its own words, safely', () => {
    const html = write(comp([scene('s00000001', { words: { headline: `A "b" <i> & it's` } })]))
    expect(html).toContain('&quot;headline&quot;:&quot;A \\&quot;b\\&quot; &lt;i> &amp; it&#39;s&quot;'); expect(html).toContain('&quot;look-accent&quot;:&quot;#ff9d42&quot;')
    expect(html).toContain('assets/fonts/outfit-700.woff2')
  })
  it('keeps what was added in the full editor, and refuses when its own marks are gone', () => {
    const music = write(comp([scene('s00000001')])).replace('<script>\nconst tl', '<audio id="music" src="a.mp3"></audio>\n<script>\nconst tl')
    expect(write(comp([scene('s00000002')]), music)).toContain('id="music"')
    expect(write(comp([scene('s00000002')]), music)).not.toContain('s00000001')
    expect(() => write(comp([]), '<html></html>')).toThrow(/rewritten in the editor/)
  })
  it('takes in lengths and words changed in the full editor', () => {
    const c = comp([scene('s00000001')]), html = write(c).replace('data-start="0" data-duration="3" data-track', 'data-start="0" data-duration="2" data-track').replace('&quot;Hello&quot;', '&quot;Hi&quot;')
    expect(adopt(c, html, 30).scenes[0]).toMatchObject({ length: 2, words: { headline: 'Hi' } })
    expect(adopt(c, write(c), 30).scenes[0]).toMatchObject({ length: null, words: {} })
  })
  it('shows a stand-in of another shape whole, in the middle', () => {
    const s = scene('s00000001'); s.takes[0] = { ...s.takes[0], width: 1920, height: 1080 }
    expect(write(comp([s]))).toContain('left:0px;top:656.25px;width:1920px;height:1080px;transform:scale(0.56250)')
  })
})

describe('what the screen shows at once', () => {
  const view = (c: Composition) => ({ look: c.look, logo: null, stuck: null, duration: totalOf(c.scenes, 30), scenes: c.scenes.map((s) => ({ ...s, still: 'a.png', clip: null, problem: null, making: null })) })
  it('is what the change will lead to', () => {
    const v = view(comp([scene('s00000001'), scene('s00000002')])), ids = (op: Parameters<typeof foresee>[1]) => foresee(v, op, 30, { name: 'New', clip: 'a.mp4', length: 3 }).scenes.map((s) => s.id)
    expect(ids({ do: 'add', partId: 'p', index: 1 })).toEqual(['s00000001', 's00000000', 's00000002'])
    expect(ids({ do: 'move', sceneId: 's00000001', to: 1 })).toEqual(['s00000002', 's00000001'])
    expect(ids({ do: 'remove', sceneId: 's00000001' })).toEqual(['s00000002'])
    expect(foresee(v, { do: 'length', sceneId: 's00000001', seconds: 1 }, 30).duration).toBe(4)
    expect(foresee(v, { do: 'words', sceneId: 's00000001', words: { headline: 'Now' } }, 30).scenes[0].words).toEqual({ headline: 'Now' })
  })
})

describe('what the editor is asked', () => {
  const input: SceneInput = { ...SIZE, look, about: 'A calendar app', style: '', ask: 'A clock spins', part: null, order: [{ name: 'Intro', here: false, words: ['Hello'] }, { name: 'Clock', here: true, words: [] }], before: 'study/before.png', after: null, words: [{ id: 'headline', label: 'Headline', value: 'Mine', max: null }], kind: 'first', note: '', earlier: '', tooClose: false }
  it('gives the place in the video, the brief and the words already written', () => {
    const p = scenePrompt(input)
    for (const t of ['A calendar app', 'A clock spins', '2. Clock  ← this scene', 'study/before.png', 'headline = “Mine”', 'Every colour comes from var(--look-background)', 'tall, for a phone']) expect(p).toContain(t)
  })
  it('a change says only what to change', () => {
    const p = scenePrompt({ ...input, kind: 'change', note: 'Make it slower' })
    expect(p).toContain('Make it slower'); expect(p).not.toContain('A clock spins')
  })
})

// ---------------------------------------------------------------- the engine, with a stand-in editor
let n = 0
function studio(ask?: (dir: string, prompt: string) => void | Promise<void>) {
  const dir = join(sandbox, `p${n++}`), id = crypto.randomUUID(), events: string[] = [], labels: string[] = [], held: string[] = [], checks: string[][] = []
  mkdirSync(join(dir, 'studio'), { recursive: true })
  const project = { id, dir, name: 'Test', brief: 'A calendar app', platform: 'tiktok', duration: 10, ...SIZE } as unknown as Project
  const projects = { get: () => project, require: () => project, list: () => [project], update: (_: string, p: Partial<Project>) => Object.assign(project, p), touch: () => {} }
  const tools: BuildTools = {
    ask: async (prompt, o) => { if (ask) await ask(o.cwd, prompt); else writeFileSync(join(o.cwd, 'index.html'), made({ headline: 'Made for you' }, 4)); return '{"name":"A","idea":"It slides","faults":[]}' },
    check: async () => checks.shift() ?? [], render: async (_d, out) => writeFileSync(out, 'v'), sheet: async () => ['sheet-1.jpg'],
    diff: async () => { throw new Error() }, pairs: async () => [], track: async () => {}, signature: async () => ({ motion: [], detail: [] })
  }
  const parts = new PartsStore(async () => {}, () => {}), locks = new Locks()
  const composer = new Composer({
    projects: projects as never, parts, checkpoints: { save: async (_i: string, _d: string, label: string, taken: () => void) => { await new Promise((r) => setTimeout(r, 30)); labels.push(label); held.push(JSON.parse(readFileSync(join(dir, 'studio', 'compose.json'), 'utf8')).scenes.map((x: Scene) => x.name).join()); taken(); await new Promise((r) => setTimeout(r, 30)) } } as never, locks, send: (e) => events.push(e.type), tools: async () => tools,
    style: () => '', frames: async () => [], check: async () => ({ ok: true, errorCount: 0, warningCount: 0, findings: [], ranAt: '', failure: null })
  })
  composer.begin(dir, { ...SIZE, duration: 10 })
  const idle = async () => { for (let i = 0; i < 400 && composer.using(); i++) await new Promise((r) => setTimeout(r, 10)) }
  return { dir, id, project, composer, locks, events, labels, held, checks, idle, index: () => readFileSync(join(dir, 'index.html'), 'utf8'), file: () => JSON.parse(readFileSync(join(dir, 'studio', 'compose.json'), 'utf8')) as Composition }
}

describe('composing', () => {
  it('a described scene shows at once and is replaced by the made one', async () => {
    const s = studio(), v = await s.composer.do(s.id, { do: 'add', ask: 'A clock spins fast', editorId: 'e1' })
    expect(v.scenes[0]).toMatchObject({ name: 'A clock spins fast', takes: [{ standIn: true, words: [] }] })
    expect(s.index()).toContain(`compositions/${v.scenes[0].id}.html`)
    await s.idle()
    const done = s.composer.view(s.id).scenes[0]
    expect(done).toMatchObject({ making: null, takes: [{ standIn: true }, { standIn: false, duration: 4, idea: 'It slides', words: [{ id: 'headline', value: 'Made for you' }] }] })
    await s.composer.settled(s.id)
    expect(s.project.duration).toBe(4)
    expect(readFileSync(join(s.dir, 'compositions', `${done.id}.html`), 'utf8')).toContain('Made for you')
    await s.composer.settled(s.id)
    expect(s.labels).toEqual(['Added A clock spins fast', 'Made A clock spins fast'])
  })

  it('quick changes are each held by their own undo step', async () => {
    const s = studio(), [a] = (await s.composer.do(s.id, { do: 'add', ask: 'One' })).scenes
    const { still: _s, clip: _c, problem: _p, making: _m, ...scene } = a
    void s.composer.do(s.id, { do: 'add', ask: 'Two' })
    void s.composer.do(s.id, { do: 'remove', sceneId: a.id })
    void s.composer.do(s.id, { do: 'restore', scene, index: 0 })
    void s.composer.do(s.id, { do: 'remove', sceneId: a.id })
    await s.composer.settled(s.id)
    expect(s.held).toEqual(['One', 'One,Two', 'Two', 'One,Two', 'Two'])
  })

  it('a new video has the fonts it names before its first scene', () => {
    const s = studio(), named = [...s.index().matchAll(/assets\/fonts\/[\w-]+\.woff2/g)].map((m) => m[0])
    expect(named.length).toBeGreaterThan(0)
    for (const f of named) expect(existsSync(join(s.dir, f)), f).toBe(true)
  })

  it('words, length, order, versions and removing change the video without an editor', async () => {
    const s = studio()
    await s.composer.do(s.id, { do: 'add', ask: 'One', editorId: 'e1' }); await s.idle()
    const b = (await s.composer.do(s.id, { do: 'add', ask: 'Two' })).scenes
    await s.composer.do(s.id, { do: 'words', sceneId: b[0].id, words: { headline: 'Mine', other: 'x' } })
    expect(s.file().scenes[0].words).toEqual({ headline: 'Mine' }); expect(s.index()).toContain('&quot;Mine&quot;')
    expect((await s.composer.do(s.id, { do: 'length', sceneId: b[0].id, seconds: 2 })).duration).toBe(4.5)
    expect((await s.composer.do(s.id, { do: 'move', sceneId: b[1].id, to: 0 })).scenes.map((x) => x.name)).toEqual(['Two', 'One'])
    const gone = await s.composer.do(s.id, { do: 'remove', sceneId: b[0].id })
    expect(gone.scenes).toHaveLength(1); expect(existsSync(join(s.dir, 'compositions', `${b[0].id}.html`))).toBe(false)
    const { still: _s, problem: _p, making: _m, clip: _c, ...kept } = b[0]
    expect((await s.composer.do(s.id, { do: 'restore', scene: kept, index: 1 })).scenes[1].id).toBe(b[0].id)
    const stand = b[0].takes[0].id
    expect((await s.composer.do(s.id, { do: 'take', sceneId: b[0].id, takeId: stand })).scenes[1].take).toBe(stand)
  })

  it('a scene changed inside the video keeps that change through later composing', async () => {
    const s = studio()
    await s.composer.do(s.id, { do: 'add', ask: 'One', editorId: 'e1' }); await s.idle()
    const { id } = s.composer.view(s.id).scenes[0], at = join(s.dir, 'compositions', `${id}.html`)
    writeFileSync(at, readFileSync(at, 'utf8').replace('/* your styles */', '.mine{top:1px}'))
    await s.composer.do(s.id, { do: 'look', look: LOOKS[1].look })
    expect(readFileSync(at, 'utf8')).toContain('.mine{top:1px}'); expect(s.index()).toContain('playfair-display-700.woff2')
    expect(existsSync(join(s.dir, 'assets', 'fonts', 'playfair-display-700.woff2'))).toBe(true)
  })

  it('never writes while something else is writing the video, and a finished scene waits for it', async () => {
    const s = studio(), release = s.locks.acquire(s.id, 'render')
    await expect(s.composer.do(s.id, { do: 'add', ask: 'One' })).rejects.toThrow(/rendering/)
    release()
    await s.composer.do(s.id, { do: 'add', ask: 'One', editorId: 'e1' })
    const again = s.locks.acquire(s.id, 'render')
    await new Promise((r) => setTimeout(r, 300))
    expect(s.file().scenes[0].takes).toHaveLength(1)
    again(); await s.idle()
    expect(s.file().scenes[0].takes).toHaveLength(2)
  })

  it('a scene that cannot be made keeps its stand-in and says why; stopping leaves nothing waiting', async () => {
    const s = studio(() => { throw new Error('It broke') })
    await s.composer.do(s.id, { do: 'add', ask: 'One', editorId: 'e1' }); await s.idle()
    expect(s.composer.view(s.id).scenes[0]).toMatchObject({ making: { state: 'failed', detail: 'It broke' }, takes: [{ standIn: true }] })
    await s.composer.do(s.id, { do: 'stop', sceneId: s.composer.view(s.id).scenes[0].id })
    expect(s.composer.view(s.id).scenes[0].making).toBeNull()
  })

  it('a failure that cannot be written down is never asked again', async () => {
    let asks = 0
    const s = studio(() => { asks++; chmodSync(join(s.dir, '.studio', 'making.json'), 0o444); throw new Error('It broke') })
    await s.composer.do(s.id, { do: 'add', ask: 'One', editorId: 'e1' }); await s.idle()
    for (let i = 0; i < 3; i++) { s.composer.pump(); await s.idle() }
    chmodSync(join(s.dir, '.studio', 'making.json'), 0o666)
    expect(asks).toBe(1)
  })

  it('a spent limit keeps the scene waiting, and another editor can carry on', async () => {
    let spent = true
    const s = studio((dir) => { if (spent) throw new LimitReached(Date.now() / 1000 + 3600, 'Claude'); writeFileSync(join(dir, 'index.html'), made({ headline: 'Later' })) })
    await s.composer.do(s.id, { do: 'add', ask: 'One', editorId: 'e1' }); await s.idle()
    expect(s.composer.view(s.id)).toMatchObject({ stuck: { limit: true }, scenes: [{ making: { state: 'waiting' } }] })
    spent = false
    await s.composer.do(s.id, { do: 'carryOn', editorId: 'e2' }); await s.idle()
    expect(s.composer.view(s.id)).toMatchObject({ stuck: null, scenes: [{ making: null, takes: [{}, { standIn: false }] }] })
  })

  it('a change starts from the version in use', async () => {
    const seen: string[] = []
    const s = studio((dir, prompt) => { seen.push(prompt, readFileSync(join(dir, 'index.html'), 'utf8')); writeFileSync(join(dir, 'index.html'), made({ headline: 'First words' })) })
    await s.composer.do(s.id, { do: 'add', ask: 'One', editorId: 'e1' }); await s.idle()
    seen.length = 0
    await s.composer.do(s.id, { do: 'make', sceneId: s.composer.view(s.id).scenes[0].id, kind: 'change', note: 'Slower', editorId: 'e1' }); await s.idle()
    expect(seen[0]).toContain('Slower'); expect(seen[1]).toContain('First words')
  })

  it('a scene removed while it is made is not brought back', async () => {
    const s = studio(async (dir) => { await new Promise((r) => setTimeout(r, 60)); writeFileSync(join(dir, 'index.html'), made({ headline: 'Late' })) })
    const v = await s.composer.do(s.id, { do: 'add', ask: 'One', editorId: 'e1' })
    await s.composer.do(s.id, { do: 'remove', sceneId: v.scenes[0].id }); await s.idle()
    expect(s.file().scenes).toEqual([])
  })
})
