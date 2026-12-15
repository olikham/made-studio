import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import * as S from '../src/shared/style'

const stamp = { createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' }
const example = (patch: Partial<S.StyleExample> = {}): S.StyleExample => ({ id: crypto.randomUUID(), path: 'E:/x/a.mp4', name: 'a', facts: '', frames: [], motion: null, learnt: false, ...patch })
const style = (patch: Partial<S.Style> = {}): S.Style => ({ ...S.styleInput.parse({ name: 'Kinetic ad' }), id: 'style-1', ...stamp, ...patch })
const guide = (patch: Partial<S.StyleGuide> = {}): S.StyleGuide => ({ ...S.guideOf(style()), summary: 'Fast ad', pacing: 'A cut every 0.8s', typography: 'Bold sans', colour: 'Off-white', motion: 'Snappy', ...patch })
const answer = (o: object) => `Here it is:\n\`\`\`json\n${JSON.stringify(o)}\n\`\`\``

describe('the style guide', () => {
  it('loads a style saved before training existed', () => {
    const old = S.styleInput.parse({ name: 'Old', pacing: 'Slow', examples: [{ id: '1', path: 'E:/a.mp4', name: 'a', link: '', note: 'the hook' }] })
    expect(old).toMatchObject({ pacing: 'Slow', locked: [], decisions: [], proposal: null, trainedAt: '' })
    expect(old.examples[0]).toMatchObject({ learnt: false, frames: [], facts: '' })
  })

  it('never changes a locked part, and keeps a part Claude left empty', () => {
    const merged = S.mergeGuide(guide(), guide({ pacing: 'Slow', colour: '', motion: 'Springy' }), ['pacing'])
    expect(merged).toMatchObject({ pacing: 'A cut every 0.8s', colour: 'Off-white', motion: 'Springy' })
  })

  it('lists only the parts that really change', () => {
    expect(S.guideChanges(guide(), guide({ motion: ' Snappy ', sound: 'Whooshes' })).map((c) => c.part)).toEqual(['sound'])
  })

  it('writes rules, decisions, measurements and key frames for the editors', () => {
    const text = S.styleFile(style({
      ...guide(), decisions: [{ id: 'q', part: 'sound', question: 'What music?', answer: 'House, 124 bpm', at: stamp.createdAt }],
      examples: [example({ name: 'launch', facts: '15.0s, 1080×1920. 18 shots.', frames: ['study/e1/sheet-1.jpg'], learnt: true })]
    }), (f) => `studio/style/${f.split('/').slice(1).join('-')}`)
    for (const part of ['Editing style: Kinetic ad', 'A cut every 0.8s', 'What music? House, 124 bpm', '18 shots', 'studio/style/e1-sheet-1.jpg']) expect(text).toContain(part)
  })

  it('is usable while questions wait, and says how much to move', () => {
    const waiting = style({ proposal: { stage: 'questions', at: stamp.createdAt, guide: guide({ motion: 'Orbits and wipes' }), why: {}, questions: [], exampleIds: [] }, examples: [example({ motion: { move: 0.11, big: 0.39, still: 0 } })] })
    expect(S.usable(waiting)).toBe(true)
    expect(S.workingGuide(waiting).motion).toBe('Orbits and wipes')
    expect(S.usable(style())).toBe(false)
    expect(S.workingGuide(style({ ...guide(), proposal: waiting.proposal })).motion).toBe('Snappy')
    expect(S.styleFile({ ...waiting, ...S.workingGuide(waiting) })).toMatch(/Orbits and wipes[\s\S]*11% of the picture/)
  })

  it('shares the key frames out between references, up to a limit', () => {
    const many = Array.from({ length: 10 }, (_, i) => example({ id: String(i), frames: ['1', '2', '3', '4'].map((n) => `study/${i}/${n}.jpg`) }))
    const picked = S.keyFrames(many, 12)
    expect([...picked.values()].flat()).toHaveLength(12)
    expect([...picked.values()].every((f) => f.length >= 1)).toBe(true)
  })
})

describe('what Made Studio measures', () => {
  it('turns shots, sound and speech into plain facts', () => {
    const facts = S.referenceFacts({
      duration: 10, width: 1080, height: 1920, kind: 'video', bpm: 124, changes: 8, words: 25,
      shots: [{ start: 0, end: 1 }, { start: 1, end: 1.5 }, { start: 1.5, end: 10 }], look: { luma: 200, contrast: 40, saturation: 0.2, warmth: 12 }
    })
    for (const part of ['10.0s', '1080×1920', '3 shots', 'first cut at 1.00s', 'about 124 bpm', '2.5 words a second', 'every 1.25s']) expect(facts).toContain(part)
  })
  it('copes with a still and a silent clip', () => {
    expect(S.referenceFacts({ duration: null, width: 800, height: 600, kind: 'image', bpm: null, changes: 0, words: 0, shots: [], look: null })).toBe('Still image, 800×600.')
    expect(S.referenceFacts({ duration: 4, width: null, height: null, kind: 'video', bpm: null, changes: 0, words: 0, shots: [], look: null })).toContain('4.0s')
  })
})

describe('reading what Claude wrote', () => {
  it('reads the guide, the reasons and the questions', () => {
    const r = S.readTraining(answer({
      guide: { ...guide(), dos: ['End on the logo', 'Use one accent'] }, changes: [{ part: 'pacing', why: 'The new ads are faster' }],
      questions: [{ part: 'sound', question: 'What music?', options: ['House', ' House ', 'Hip hop', ''] }, { question: '' }, { question: 'Any font you always use?' }]
    }))
    expect(r.guide.dos).toBe('- End on the logo\n- Use one accent')
    expect(r.why).toEqual({ pacing: 'The new ads are faster' })
    expect(r.questions).toMatchObject([{ part: 'sound', options: ['House', 'Hip hop'] }, { part: null, options: [] }])
  })
  it('asks five questions at most, and none when told not to', () => {
    const many = answer({ guide: guide(), questions: Array.from({ length: 9 }, (_, i) => ({ question: `Q${i}?`, options: ['a', 'b', 'c', 'd', 'e'] })) })
    expect(S.readTraining(many).questions).toHaveLength(5)
    expect(S.readTraining(many).questions[0].options).toHaveLength(4)
    expect(S.readTraining(many, { questions: false }).questions).toEqual([])
  })
  it('refuses an answer without a real guide', () => {
    for (const bad of ['Sorry, I could not.', '{"guide":{}}', answer({ guide: { pacing: 'fast' } }), '{"guide": {"pacing": "x"']) expect(() => S.readTraining(bad)).toThrow(/guide/i)
  })
})

describe('what Claude is asked', () => {
  const refs = [
    { name: 'old', facts: '10s', frames: ['study/1/a.jpg'], details: 'study/1/details.md', isNew: false },
    { name: 'new one', facts: '12s', frames: ['study/2/a.jpg', 'study/2/b.jpg'], details: 'study/2/details.md', isNew: true }
  ]
  it('a first training asks for a whole guide', () => {
    const p = S.studyPrompt(style(), refs)
    expect(p).toContain('study/2/b.jpg')
    expect(p).not.toContain('## The style so far')
  })
  it('a retraining says what is fixed, decided and new', () => {
    const p = S.studyPrompt(style({ ...guide(), trainedAt: stamp.createdAt, locked: ['pacing'], decisions: [{ id: 'q', part: 'sound', question: 'What music?', answer: 'House', at: '' }] }), refs)
    for (const part of ['## The style so far', 'pacing', 'What music?', 'House', 'NEW']) expect(p).toContain(part)
    expect(p).toMatch(/never average/i)
  })
  it('answers are passed with their questions, and skipped ones are said to be skipped', () => {
    const p = S.answersPrompt(style(), guide(), [
      { id: '1', part: 'sound', question: 'What music?', options: [], answer: 'House' }, { id: '2', part: null, question: 'End card?', options: [], answer: null }])
    expect(p).toMatch(/What music\?[\s\S]*House/)
    expect(p).toMatch(/End card\?[\s\S]*skipped/i)
  })
})

// ---------------------------------------------------------------- on disk

const sandbox = vi.hoisted(() => {
  const dir = `${process.env.TEMP ?? '/tmp'}/made-studio-style-${process.pid}`
  process.env.MADE_STUDIO_DATA_DIR = `${dir}/data`
  return dir
})
vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), setPath: () => {} }, shell: { trashItem: async () => {} } }))
const { Business } = await import('../src/main/business')
const { Database } = await import('../src/main/db')
const { SettingsStore } = await import('../src/main/settings')
const { dirs } = await import('../src/main/env')
const open: { sql: { close(): void } }[] = []
afterAll(() => { for (const db of open) db.sql.close(); rmSync(sandbox, { recursive: true, force: true }) })

function studio(name: string) {
  mkdirSync(join(sandbox, name), { recursive: true })
  const db = new Database(join(sandbox, name, 'x.db'))
  open.push(db)
  const settings = new SettingsStore(db)
  const business = new Business(db, { list: () => [], get: () => { throw new Error('none') } } as never, settings, { listTemplates: () => [] } as never)
  const media = join(sandbox, name, 'media')
  mkdirSync(media, { recursive: true })
  const clip = (file: string) => { const path = join(media, file); writeFileSync(path, `video ${file}`); return path }
  return { db, settings, business, clip }
}
const proposal = (patch: Partial<S.StyleProposal> = {}): S.StyleProposal => ({ stage: 'review', at: stamp.createdAt, guide: guide(), why: {}, questions: [], exampleIds: [], ...patch })

describe('a style on disk', () => {
  it('an edit locks the part and keeps a version, and training leaves it alone', () => {
    const { business } = studio('edit')
    const s = business.save('styles', null, { name: 'Ad' })
    business.applyTraining(s.id, proposal())
    const edited = business.editStyle(s.id, { part: 'pacing', text: 'One take' })
    expect(edited).toMatchObject({ pacing: 'One take', locked: ['pacing'] })
    expect(business.applyTraining(s.id, proposal({ guide: guide({ pacing: 'Fast', motion: 'Springs' }) }))).toMatchObject({ pacing: 'One take', motion: 'Springs' })
    expect(business.editStyle(s.id, { part: 'pacing', locked: false }).locked).toEqual([])
    expect(business.styleVersions(s.id).map((v) => v.label)).toEqual(['Trained on 0 references', 'Edited Pacing and structure', 'Trained on 0 references'])
    expect(readFileSync(join(dirs.styles, s.id, 'STYLE.md'), 'utf8')).toContain('Springs')
  })

  it('going back restores the guide, locks, decisions and which references were learnt', () => {
    const { business, clip } = studio('back')
    const s = business.save('styles', null, { name: 'Ad' })
    const one = business.addStyleExamples(s.id, [clip('one.mp4')]).examples[0]
    business.applyTraining(s.id, proposal({ exampleIds: [one.id], questions: [{ id: 'q', part: 'sound', question: 'Music?', options: [], answer: 'House' }] }))
    const first = business.styleVersions(s.id)[0]
    const two = business.addStyleExamples(s.id, [clip('two.mp4')]).examples[1]
    business.applyTraining(s.id, proposal({ guide: guide({ colour: 'Black' }), exampleIds: [one.id, two.id] }))
    business.editStyle(s.id, { part: 'motion', text: 'None' })
    const back = business.restoreStyleVersion(s.id, first.id)
    expect(back).toMatchObject({ colour: 'Off-white', motion: 'Snappy', locked: [], decisions: [{ answer: 'House' }] })
    expect(back.examples.map((e) => e.learnt)).toEqual([true, false])
    expect(business.styleVersions(s.id)).toHaveLength(4)
    expect(business.styleVersions(s.id)[0].label).toBe('Went back to: Trained on 1 reference')
  })

  it('keeps what was written by hand before versions existed', () => {
    const { business } = studio('old')
    const s = business.save('styles', null, { name: 'Ad', pacing: 'By hand' })
    business.applyTraining(s.id, proposal())
    expect(business.styleVersions(s.id).map((v) => [v.label, v.guide.pacing])).toEqual([['Trained on 0 references', 'A cut every 0.8s'], ['Before training', 'By hand']])
  })

  it('only keeps files inside its own folder, and stores them so the data folder can move', () => {
    const { business, clip, db } = studio('paths')
    const s = business.save('styles', null, { name: 'Ad' })
    const added = business.addStyleExamples(s.id, [clip('one.mp4')])
    const saved = business.save('styles', s.id, { ...added, examples: [{ ...added.examples[0], frames: ['study/a/b.jpg', '../../x.jpg'] }, { id: 'x', path: 'C:\\Windows\\win.ini', name: 'sneaky' }] })
    expect(saved.examples).toHaveLength(1)
    expect(saved.examples[0].frames).toEqual(['study/a/b.jpg'])
    expect(JSON.parse(db.get<{ data: string }>("SELECT data FROM records WHERE kind = 'styles'")!.data).examples[0].path).toMatch(/^styles\//)
    expect(existsSync(saved.examples[0].path)).toBe(true)
  })

  it('gives a project key frames once studied, the file itself before that, and never an unlearnt reference after training', () => {
    const { business, clip } = studio('project')
    const s = business.save('styles', null, { name: 'Ad' })
    const one = business.addStyleExamples(s.id, [clip('one.mp4')]).examples[0]
    const project = { id: 'p', dir: join(sandbox, 'project', 'p'), styleId: s.id } as never
    const given = () => { business.prepareStyle(project); return readdirSync(join(sandbox, 'project', 'p', 'studio', 'style')) }
    expect(given()).toEqual([expect.stringMatching(/one\.mp4$/)])
    mkdirSync(join(dirs.styles, s.id, 'study', one.id), { recursive: true })
    writeFileSync(join(dirs.styles, s.id, 'study', one.id, 'sheet-1.jpg'), 'x')
    business.setExampleStudy(s.id, one.id, { facts: '5.0s.', frames: [`study/${one.id}/sheet-1.jpg`], motion: null })
    business.applyTraining(s.id, proposal({ exampleIds: [one.id] }))
    business.addStyleExamples(s.id, [clip('two.mp4')])
    expect(given()).toEqual([`${one.id}-sheet-1.jpg`])
    const md = readFileSync(join(sandbox, 'project', 'p', 'studio', 'STYLE.md'), 'utf8')
    expect(md).toContain(`studio/style/${one.id}-sheet-1.jpg`)
    expect(md).not.toContain('two')
  })
})

// ---------------------------------------------------------------- training

const { StyleTrainer, trainingArgs } = await import('../src/main/style-training')

/** A trainer whose Claude gives the next prepared answer, and whose measuring is instant. */
function school(name: string, replies: (string | Error | (() => Promise<string>))[]) {
  const s = studio(name)
  const events: { progress: unknown; outcome?: string; error?: string }[] = []
  const prompts: string[] = []
  const trainer = new StyleTrainer(s.business, (e) => { if (e.type === 'style-training') events.push(e) },
    async () => async (prompt) => {
      prompts.push(prompt)
      const next = replies.shift()
      if (next instanceof Error) throw next
      return typeof next === 'function' ? next() : next ?? ''
    },
    async (_folder, e) => (e.name.startsWith('broken') ? { facts: '', frames: [], motion: null } : { facts: `${e.name} facts.`, frames: [`study/${e.id}/sheet-1.jpg`], motion: { move: 0.1, big: 0.3, still: 0 } }))
  const style = s.business.save('styles', null, { name: 'Ad' })
  const now = () => s.business.get('styles', style.id)
  const over = () => vi.waitFor(() => { const last = events.at(-1); if (!last || last.progress) throw new Error('still going'); return last })
  const train = async () => { await trainer.train(style.id); return over() }
  return { ...s, trainer, style, now, over, train, events, prompts }
}
const reply = (g: Partial<S.StyleGuide> = {}, rest: object = {}) => answer({ guide: guide(g), ...rest })
const asks = { questions: [{ part: 'sound', question: 'What music?', options: ['House', 'Hip hop'] }, { part: 'dos', question: 'Always a logo?', options: ['Yes', 'No'] }] }

describe('training a style', () => {
  it('a first training becomes the style at once', async () => {
    const t = school('first', [reply()])
    t.business.addStyleExamples(t.style.id, [t.clip('one.mp4'), t.clip('broken.mp4')])
    expect(await t.train()).toMatchObject({ outcome: 'ready' })
    expect(t.now()).toMatchObject({ pacing: 'A cut every 0.8s', proposal: null })
    // A file that could not be read teaches nothing, and says so by staying unlearnt.
    expect(t.now().examples.map((e) => e.learnt)).toEqual([true, false])
    expect(t.prompts[0]).toContain('one facts.')
  })

  it('questions wait, survive a restart, and the answers become decisions', async () => {
    const t = school('ask', [reply({}, asks), reply({ sound: 'House at 124 bpm' })])
    t.business.addStyleExamples(t.style.id, [t.clip('one.mp4')])
    expect(await t.train()).toMatchObject({ outcome: 'questions' })
    expect(t.now()).toMatchObject({ pacing: '', proposal: { stage: 'questions' } })
    const [music] = t.now().proposal!.questions
    await t.trainer.answer(t.style.id, { [music.id]: 'House' })
    expect(await t.over()).toMatchObject({ outcome: 'ready' })
    expect(t.now()).toMatchObject({ sound: 'House at 124 bpm', decisions: [{ question: 'What music?', answer: 'House' }], proposal: null })
    expect(t.now().decisions).toHaveLength(1)
    // A change of mind: the decision goes, and the version before it is still there.
    expect(t.business.editStyle(t.style.id, { forget: t.now().decisions[0].id }).decisions).toEqual([])
    expect(t.business.styleVersions(t.style.id)[1].decisions).toHaveLength(1)
  })

  it('skipping every question needs no second run', async () => {
    const t = school('skip', [reply({}, asks)])
    t.business.addStyleExamples(t.style.id, [t.clip('one.mp4')])
    await t.train()
    await t.trainer.answer(t.style.id, {})
    expect(t.events.at(-1)).toMatchObject({ outcome: 'ready' })
    expect(t.prompts).toHaveLength(1)
  })

  it('a retraining waits to be kept, and discarding it changes nothing', async () => {
    const t = school('again', [reply(), reply({ motion: 'Springs' }), reply({ motion: 'Springs' }), reply({ motion: 'Springs' })])
    t.business.addStyleExamples(t.style.id, [t.clip('one.mp4')])
    await t.train()
    t.business.addStyleExamples(t.style.id, [t.clip('two.mp4')])
    expect(await t.train()).toMatchObject({ outcome: 'review' })
    expect(t.prompts[1]).toMatch(/NEW: two[\s\S]*already learnt: one/)
    expect(t.trainer.decide(t.style.id, false)).toMatchObject({ motion: 'Snappy', proposal: null })
    expect(t.now().examples[1].learnt).toBe(false)
    await t.train()
    expect(t.trainer.decide(t.style.id, true)).toMatchObject({ motion: 'Springs', proposal: null })
    expect(t.now().examples.every((e) => e.learnt)).toBe(true)
    // Nothing left to change: no decision to make.
    expect(await t.train()).toMatchObject({ outcome: 'same' })
  })

  it('a bad answer or a failed run leaves the style as it was', async () => {
    const t = school('bad', [reply(), 'I cannot do that.', new Error('Limit reached')])
    t.business.addStyleExamples(t.style.id, [t.clip('one.mp4')])
    await t.train()
    const before = t.now()
    expect((await t.train()).error).toMatch(/complete style guide/)
    expect((await t.train()).error).toBe('Limit reached')
    expect(S.guideOf(t.now())).toEqual(S.guideOf(before))
    expect(t.now().proposal).toBeNull()
  })

  it('keeps answers when finishing fails, so they can be sent again', async () => {
    const t = school('retry', [reply({}, asks), new Error('Offline'), reply({ sound: 'House' })])
    t.business.addStyleExamples(t.style.id, [t.clip('one.mp4')])
    await t.train()
    const id = t.now().proposal!.questions[0].id
    await t.trainer.answer(t.style.id, { [id]: 'House' })
    expect((await t.over()).error).toBe('Offline')
    expect(t.now().proposal).toMatchObject({ stage: 'questions', questions: [{ answer: 'House' }, { answer: null }] })
    await t.trainer.answer(t.style.id, { [id]: 'House' })
    expect(await t.over()).toMatchObject({ outcome: 'ready' })
  })

  it('keeps what the user edits or adds while it runs', async () => {
    let go = () => {}
    const t = school('during', [reply(), () => new Promise((r) => { go = () => r(reply({ pacing: 'Slow', motion: 'Springs' })) })])
    t.business.addStyleExamples(t.style.id, [t.clip('one.mp4')])
    await t.train()
    await t.trainer.train(t.style.id)
    await vi.waitFor(() => expect(t.prompts).toHaveLength(2))
    t.business.editStyle(t.style.id, { part: 'pacing', text: 'Mine' })
    t.business.addStyleExamples(t.style.id, [t.clip('late.mp4')])
    go()
    expect(await t.over()).toMatchObject({ outcome: 'review' })
    expect(t.trainer.decide(t.style.id, true)).toMatchObject({ pacing: 'Mine', motion: 'Springs' })
    expect(t.now().examples.map((e) => e.learnt)).toEqual([true, false])
  })

  it('stops without an error, and will not train twice at once or with nothing to study', async () => {
    let go = () => {}
    const t = school('stop', [() => new Promise((r) => { go = () => r(reply()) })])
    await expect(t.trainer.train(t.style.id)).rejects.toThrow(/at least one/)
    t.business.addStyleExamples(t.style.id, [t.clip('one.mp4')])
    await t.trainer.train(t.style.id)
    await expect(t.trainer.train(t.style.id)).rejects.toThrow(/already training/)
    await vi.waitFor(() => expect(t.prompts).toHaveLength(1))
    const stopped = t.trainer.stop(t.style.id)
    go()
    await stopped
    expect(t.events.at(-1)).toEqual({ type: 'style-training', styleId: t.style.id, progress: null })
    expect(S.hasGuide(t.now())).toBe(false)
    expect(t.trainer.running()).toEqual({})
  })

  it('Claude can only look at files, or use no tools at all', () => {
    const tools = (look: boolean) => { const a = trainingArgs({ model: '', effort: '', look }); return a.slice(a.indexOf('--tools')) }
    expect(tools(true)).toEqual(['--tools', 'Read'])
    expect(tools(false)).toEqual(['--tools', ''])
  })
})
