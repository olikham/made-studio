import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { adopt, compositionSchema, dressed, foresee, joinsOf, LOOKS, mountable, placed, readWords, reshaped, misfits, resized, resizedVideo, sceneFaults, scenePage, shapesFor, standalone, totalOf, videoPage, writeVideo, type Composition, type Scene } from '../src/shared/compose'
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
const scene = (id: string, o: Partial<Scene> = {}): Scene => ({ id, name: 'Intro', partId: null, ask: '', words: {}, length: null, take: 's0000000a', takes: [{ id: 's0000000a', at: '', idea: '', duration: 3, width: 1080, height: 1920, words: [{ id: 'headline', label: 'Headline', value: 'Hello', max: 30 }], standIn: false, sample: null, close: null }], join: 'cut', ...o })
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

describe('how scenes join', () => {
  const page = videoPage({ ...SIZE, duration: 10 }), write = (c: Composition, html = page) => writeVideo(html, c, { ...SIZE, code: '' })
  const two = (o: Partial<Scene> = {}) => comp([scene('s00000001'), scene('s00000002', { join: 'slide', ...o })])
  it('never changes how long the video is, and holds the earlier scene meanwhile', () => {
    const html = write(two())
    expect(joinsOf(two().scenes, 30)).toMatchObject([{ join: 'slide', at: 3, length: 0.5 }])
    expect(html).toMatch(/data-composition-id="main"[^>]*data-duration="6"/)
    expect(html).toMatch(/id="s00000001"[^>]*data-start="0" data-duration="3.5" data-hold="0.5" data-track-index="1"/)
    expect(html).toMatch(/id="s00000002"[^>]*data-start="3" data-duration="3" data-track-index="40"/)
  })
  it('is short for short scenes, and never longer than the scenes beside it', () => {
    expect(joinsOf([scene('s00000001', { length: 0.5 }), scene('s00000002', { join: 'zoom' })], 30)[0].length).toBe(0.2)
    expect(joinsOf([scene('s00000001', { length: 0.1 }), scene('s00000002', { join: 'zoom' })], 30)).toEqual([])
  })
  it('a held scene still reads back at its own length', () => {
    const c = two(), html = write(c)
    expect(adopt(c, html, 30).scenes.map((s) => s.length)).toEqual([null, null])
    expect(adopt(c, html.replace('data-duration="3.5"', 'data-duration="2.5"'), 30).scenes[0].length).toBe(2)
  })
  it('is written once, and goes when the scenes are cut again', () => {
    const once = write(two()), twice = write(two(), once)
    expect(twice).toBe(once); expect(once.match(/<script data-joins>/g)).toHaveLength(1)
    const cut = write(two({ join: 'cut' }), once)
    expect(cut).not.toContain('data-joins'); expect(cut).not.toContain('data-hold'); expect(cut).toBe(write(two({ join: 'cut' })))
  })
  it('the first scene has nothing to join to, and older videos keep their cuts', () => {
    expect(joinsOf([scene('s00000001', { join: 'zoom' })], 30)).toEqual([])
    const { join: _j, ...old } = scene('s00000001')
    expect(compositionSchema.parse({ scenes: [old] }).scenes[0].join).toBe('cut')
  })
  it('the editor is told the app moves the scene in and out', () => {
    const ask = { ...SIZE, look, about: '', style: '', ask: 'A clock', part: null, order: [], before: null, after: null, words: [], kind: 'first', note: '' } as unknown as SceneInput
    expect(scenePrompt({ ...ask, joins: { in: 'zoom', out: 'slide' } })).toMatch(/growing into place[\s\S]*hold the last frame/)
    expect(scenePrompt({ ...ask, joins: { in: 'cut', out: 'cut' } })).not.toMatch(/The app (brings|also moves)/)
  })
})

describe('the video in another shape', () => {
  it('offers tall, wide and square, the video’s own among them', () => {
    expect(shapesFor(SIZE).map((s) => [s.shape, s.own, s.width, s.height])).toEqual([['9:16', true, 1080, 1920], ['16:9', false, 1920, 1080], ['1:1', false, 1080, 1080]])
    expect(shapesFor({ width: 1000, height: 1700 }).map((s) => s.own)).toEqual([true, false, false, false])
  })
  it('sets the page to the new size and shows what was added whole, leaving phones and people alone', () => {
    const html = resizedVideo(videoPage({ ...SIZE, duration: 3 }).replace('</style>', '.phone{width:1080px}</style>'), SIZE, { width: 1920, height: 1080 })
    expect(html).toMatch(/data-composition-id="main"[^>]*data-width="1920"[^>]*data-height="1080"/)
    expect(html).toContain('.phone{width:1080px}'); expect(html).toContain('translate(656.25px,0px) scale(0.56250)')
  })
  it('sends back a scene of the wrong size or with words missing', () => {
    const html = made({ headline: 'A' }), [word] = readWords(html)
    expect(misfits(html, SIZE, [word])).toEqual([])
    expect(misfits(html, { width: 1920, height: 1080 }, [{ ...word, id: 'sub' }]).join()).toMatch(/must stay 1920×1080.*"sub" is gone/)
  })
  it('uses an arranged scene with the words, length and joins the video has', () => {
    const c = comp([scene('s00000001', { words: { headline: 'Mine' }, length: 2 }), scene('s00000002', { join: 'fade' })]), wide = { ...c.scenes[0].takes[0], id: 's0000000f', width: 1920, height: 1080, duration: 5 }
    const out = reshaped(c, (t) => t === c.scenes[0].takes[0] ? wide : null)
    expect(out.scenes[0]).toMatchObject({ take: 's0000000f', length: 2, words: { headline: 'Mine' } }); expect(out.scenes[1]).toBe(c.scenes[1])
    expect(resized(made({ headline: 'A' }), SIZE, { width: 1920, height: 1080 })).toMatch(/data-width="1920" data-height="1080"/)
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
    expect(foresee(v, { do: 'join', sceneId: 's00000002', join: 'zoom' }, 30).scenes.map((s) => s.join)).toEqual(['cut', 'zoom'])
    expect(foresee(v, { do: 'join', sceneId: null, join: 'fade' }, 30).scenes.map((s) => s.join)).toEqual(['fade', 'fade'])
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

  it('a new scene arrives as the last one did, and how they join can be changed for one or all', async () => {
    const s = studio(), join = async () => s.composer.view(s.id).scenes.map((x) => x.join)
    await s.composer.do(s.id, { do: 'add', ask: 'One' }); await s.composer.do(s.id, { do: 'add', ask: 'Two' })
    expect(await join()).toEqual(['slide', 'slide'])
    await s.composer.do(s.id, { do: 'join', sceneId: s.composer.view(s.id).scenes[1].id, join: 'circle' }); await s.composer.do(s.id, { do: 'add', ask: 'Three' })
    expect(await join()).toEqual(['slide', 'circle', 'circle'])
    await s.composer.do(s.id, { do: 'join', sceneId: null, join: 'cut' })
    expect(await join()).toEqual(['cut', 'cut', 'cut']); expect(s.index()).not.toContain('data-joins')
  })

  it('arranges scenes for another shape, leaves the video alone, and keeps them in step with it', async () => {
    const asked: string[] = []
    const s = studio((dir, prompt) => { asked.push(prompt); const now = readFileSync(join(dir, 'index.html'), 'utf8'); writeFileSync(join(dir, 'index.html'), now.includes('data-width="1920"') ? now.replace('/* your styles */', '.wide{top:1px}') : made({ headline: 'First' })) })
    await s.composer.do(s.id, { do: 'add', ask: 'One', editorId: 'e1' }); await s.idle()
    await s.composer.do(s.id, { do: 'add', ask: 'Two' }); await s.composer.settled(s.id)
    const before = s.index(), file = JSON.stringify(s.file()), wide = () => s.composer.shapes(s.id).shapes.find((x) => x.shape === '16:9')!
    expect(wide()).toMatchObject({ own: false, todo: 1, making: null })
    asked.length = 0
    await s.composer.do(s.id, { do: 'fit', shape: '16:9', editorId: 'e1' }); await s.idle()
    expect(asked.filter((a) => a.includes('is one finished scene'))).toHaveLength(1); expect(asked[0]).toContain('1920×1080')
    expect(s.index()).toBe(before); expect(JSON.stringify(s.file())).toBe(file); expect(wide()).toMatchObject({ todo: 0, failed: '' })
    const [one, two] = s.file().scenes, out = s.composer.forRender(s.id, '16:9'), read = (f: string) => readFileSync(join(out.dir, f), 'utf8')
    expect([out.width, out.height]).toEqual([1920, 1080]); expect(read(`compositions/${one.id}.html`)).toContain('.wide{top:1px}')
    expect(read('index.html')).toMatch(/data-composition-id="main"[^>]*data-width="1920"/); expect(read('index.html')).toContain(`id="${two.id}"`)
    expect(existsSync(join(out.dir, 'assets', 'vendor'))).toBe(existsSync(join(s.dir, 'assets', 'vendor')))
    // New words need no new arrangement; a new version does.
    await s.composer.do(s.id, { do: 'words', sceneId: one.id, words: { headline: 'Mine' } })
    expect(wide().todo).toBe(0); expect(readFileSync(join(s.composer.forRender(s.id, '16:9').dir, 'index.html'), 'utf8')).toContain('&quot;Mine&quot;')
    await s.composer.do(s.id, { do: 'make', sceneId: one.id, kind: 'change', note: 'Slower', editorId: 'e1' }); await s.idle()
    expect(wide().todo).toBe(1)
  })

  it('a scene that cannot be arranged says so on the shape, not on the scene, and can be tried again', async () => {
    let broken = false
    const s = studio((dir) => { if (broken) throw new Error('No room'); const at = join(dir, 'index.html'); if (!readWords(readFileSync(at, 'utf8')).length) writeFileSync(at, made({ headline: 'First' })) }), square = () => s.composer.shapes(s.id).shapes.find((x) => x.shape === '1:1')!
    await s.composer.do(s.id, { do: 'add', ask: 'One', editorId: 'e1' }); await s.idle()
    broken = true
    await s.composer.do(s.id, { do: 'fit', shape: '1:1', editorId: 'e1' }); await s.idle()
    expect(square()).toMatchObject({ failed: 'No room', making: null, todo: 1 }); expect(s.composer.view(s.id).scenes[0].making).toBeNull()
    broken = false
    await s.composer.do(s.id, { do: 'fit', shape: '1:1', editorId: 'e1' }); await s.idle()
    expect(square()).toMatchObject({ failed: '', todo: 0 })
    await expect(s.composer.do(s.id, { do: 'fit', shape: '9:16', editorId: 'e1' })).rejects.toThrow(/already/)
  })

  it('an arranged scene with words cut off is never used', async () => {
    const s = studio((dir, prompt) => { if (!prompt.includes('is one finished scene') && !readFileSync(join(dir, 'index.html'), 'utf8').includes('data-width="1920"')) writeFileSync(join(dir, 'index.html'), made({ headline: 'First' })) }), cut = ['At 1.00s: Text extends outside its nearest visual/container box.']
    await s.composer.do(s.id, { do: 'add', ask: 'One', editorId: 'e1' }); await s.idle()
    s.checks.push(cut, cut, cut, [], cut)
    await s.composer.do(s.id, { do: 'fit', shape: '16:9', editorId: 'e1' }); await s.idle()
    expect(s.composer.shapes(s.id).shapes.find((x) => x.shape === '16:9')).toMatchObject({ todo: 1, making: null, failed: expect.stringMatching(/did not fit/) })
  })
})
