import { describe, expect, it } from 'vitest'
import { animationChoices, canLearn, clampPiece, groupPieces, howFar, level, nameFor, nextJob, partSchema, rangesFrom, shapes, uploadSchema, type ExampleStatus, type Move, type Part, type PartExample, type Piece } from '../src/shared/parts'

const ID = '11111111-1111-4111-8111-111111111111'
const piece = (patch: Partial<Piece> = {}): Piece => ({ id: ID, start: 0, end: 2, what: 'Typing', partId: null, newPart: null, state: 'open', ...patch })
const m = (name: string, value: number, unit: Move['unit'] = 's'): Move => ({ name, value, unit })
const ex = (id: string, status: ExampleStatus, moves: Move[] = [], acceptedAt = '2026-12-01', size = [1920, 1080]): PartExample =>
  ({ id, from: 'ad', what: 'Typing', duration: 3, width: size[0], height: size[1], fps: 30, status, reason: '', score: null, moves, fontNote: '', acceptedAt })
const part = (patch: Partial<Part> = {}): Part => ({ ...partSchema.parse({ id: ID, name: 'AI prompting' }), ...patch })
const partWith = (n: number, status: ExampleStatus) => part({ examples: Array.from({ length: n }, (_, i) => ex(String(i), status)) })

describe('parts', () => {
  describe('sorting what was kept', () => {
    const saved = [{ id: 'p1', name: 'Logo reveal', category: 'Text' }]
    it('puts clips of one animation together, and joins one the user already has, however its name is written', () => {
      const groups = groupPieces([
        piece({ id: 'a', newPart: { name: 'Bar grow', category: 'Text' } }), piece({ id: 'b', newPart: { name: 'logo REVEAL', category: 'Text' } }),
        piece({ id: 'c', newPart: { name: 'bar grow', category: 'Text' } }), piece({ id: 'd', partId: 'p1' }), piece({ id: 'e', newPart: { name: 'Logo reveal', category: 'Interface' } })
      ], saved)
      expect(groups.map((g) => [g.name, g.part?.id ?? null, g.pieces.map((p) => p.id)])).toEqual([['Bar grow', null, ['a', 'c']], ['Logo reveal', 'p1', ['b', 'd']], ['Logo reveal', null, ['e']]])
      expect(groups[1].patch).toEqual({ partId: 'p1', newPart: null })
      expect(groupPieces([piece({ id: 'x', ...groups[0].patch })], saved)[0].key).toBe(groups[0].key)
    })
    it('a clip of an animation that has been deleted stands alone, under what it shows', () => {
      expect(groupPieces([piece({ partId: 'gone' })], saved)).toMatchObject([{ name: 'Typing', part: null }])
    })
  })

  it('learning only ever moves forward, and is not full until it is done', () => {
    const at = '2026-12-02', run = (phase: 'measuring' | 'rebuilding' | 'comparing' | 'learning' | 'samples', round = 0) => ({ partId: ID, editorId: 'e', exampleId: null, phase, round, detail: '', waiting: 0 })
    const of = (a: ExampleStatus, b: ExampleStatus) => part({ learnAt: at, examples: [ex('a', a), ex('b', b), ex('later', 'waiting', [], '2026-12-03')] })
    const steps = [howFar(of('waiting', 'waiting'), null), howFar(of('measuring', 'waiting'), run('measuring')), howFar(of('rebuilding', 'waiting'), run('rebuilding')), howFar(of('rebuilding', 'waiting'), run('comparing')), howFar(of('good', 'waiting'), null),
      howFar(of('good', 'failed'), null), howFar(of('good', 'failed'), run('learning')), howFar(of('good', 'failed'), run('samples', 1)), howFar(of('good', 'failed'), run('samples', 2))]
    expect(steps).toEqual([...steps].sort((a, b) => a - b))
    expect(new Set(steps).size).toBe(steps.length)
    expect(steps[0]).toBe(0)
    expect(steps.at(-1)).toBeLessThan(1)
    expect(howFar(part({ examples: [ex('a', 'good')] }), null)).toBe(0)
  })

  describe('choosing what animation a piece is', () => {
    const CATS = ['Text', 'Interface', 'Logo and endings']
    const names = (c: ReturnType<typeof animationChoices>) => Object.fromEntries(c.map((g) => [g.title, g.choices.map((x) => x.name)]))

    it('offers saved parts, then names used in this video, then common animations', () => {
      const here = piece({ id: 'a', newPart: { name: 'Box slide', category: 'Text' } }), other = piece({ id: 'b', newPart: { name: 'Bar grow', category: 'Text' } })
      const groups = animationChoices(here, [here, other], [part({ id: 'p1', name: 'Search bar', category: 'Interface' })], CATS)
      expect(groups.map((g) => g.title)).toEqual(['Your animations', 'In this video', 'Common animations'])
      expect(names(groups)).toMatchObject({ 'Your animations': ['Search bar'], 'In this video': ['Bar grow', 'Box slide'], 'Common animations': expect.arrayContaining(['AI prompting', 'Logo reveal']) })
      expect(groups.flatMap((g) => g.choices).filter((c) => c.chosen).map((c) => c.name)).toEqual(['Box slide'])
      expect(groups[0].choices[0].patch).toEqual({ partId: 'p1' })
      expect(groups[1].choices[0].patch).toEqual({ newPart: { name: 'Bar grow', category: 'Text' } })
    })

    it('never offers one name twice, however it is written', () => {
      const here = piece({ id: 'a', newPart: { name: 'logo reveal', category: 'Text' } }), other = piece({ id: 'b', newPart: { name: 'ai PROMPTING', category: 'Interface' } })
      const all = animationChoices(here, [here, other], [part({ id: 'p1', name: 'AI prompting', category: 'Interface' })], CATS).flatMap((g) => g.choices.map((c) => c.name.toLowerCase()))
      expect(new Set(all).size).toBe(all.length)
    })

    it('keeps the piece’s own name and the same name in another category apart, so the tick is always right', () => {
      const here = piece({ id: 'a', newPart: { name: 'AI prompting', category: 'Text' } })
      const groups = animationChoices(here, [here], [part({ id: 'p1', name: 'AI prompting', category: 'Interface' })], CATS)
      expect(groups.flatMap((g) => g.choices).filter((c) => c.chosen)).toMatchObject([{ name: 'AI prompting', category: 'Text' }])
    })

    it('ticks a saved part, and leaves out a group with nothing in it', () => {
      const here = piece({ partId: 'p1' })
      expect(animationChoices(here, [here], [part({ id: 'p1' })], CATS).map((g) => [g.title, g.choices.filter((c) => c.chosen).length])).toEqual([['Your animations', 1], ['Common animations', 0]])
    })

    it('a typed name joins the animation that already has it, and otherwise keeps the category', () => {
      const here = piece({ id: 'a', newPart: { name: 'Typing', category: 'Text' } }), other = piece({ id: 'b', newPart: { name: 'Bar grow', category: 'Interface' } }), saved = [part({ id: 'p1', name: 'Search bar', category: 'Interface' })]
      expect(nameFor(' search BAR ', here, [here, other], saved, CATS)).toEqual({ partId: 'p1' })
      expect(nameFor('bar grow', here, [here, other], saved, CATS)).toEqual({ newPart: { name: 'Bar grow', category: 'Interface' } })
      expect(nameFor('Swoosh', here, [here, other], saved, CATS)).toEqual({ newPart: { name: 'Swoosh', category: 'Text' } })
      expect(nameFor('Swoosh', piece({ partId: 'p1' }), [], saved, CATS)).toEqual({ newPart: { name: 'Swoosh', category: 'Interface' } })
    })

    it('puts a common animation under Uncategorised when its category was deleted', () => {
      const common = animationChoices(piece(), [], [], ['Text']).at(-1)!.choices
      expect(common.find((c) => c.name === 'Logo reveal')).toMatchObject({ category: 'Uncategorised' })
      expect(common.find((c) => c.name === 'Text reveal')).toMatchObject({ category: 'Text' })
    })
  })

  it('snaps a piece to frames inside the clip, and refuses one under 0.5s, over 20s or without real times', () => {
    expect(clampPiece(piece({ start: 1.01, end: 4.99 }), 4.5, 30)).toMatchObject({ start: 1, end: 4.5 })
    for (const bad of [{ start: 1, end: 1.3 }, { start: 0, end: 25 }, { start: NaN, end: 2 }, { start: 3, end: 1 }]) expect(clampPiece(piece(bad), 30, 30)).toBeNull()
  })

  it('takes ranges from the examples’ own numbers, and a weak example never widens one', () => {
    const examples = [ex('a', 'good', [m('settle', 0.5)]), ex('b', 'good', [m('settling', 0.8)]), ex('c', 'weak', [m('settle', 3)])]
    expect(rangesFrom(examples, { 'Camera settle': [{ exampleId: 'a', name: 'settle' }, { exampleId: 'b', name: 'settling' }, { exampleId: 'c', name: 'settle' }, { exampleId: 'zz', name: 'x' }] }))
      .toEqual([{ name: 'Camera settle', unit: 's', low: 0.5, high: 0.8, typical: 0.65 }])
    expect(rangesFrom(examples, { Invented: [{ exampleId: 'zz', name: 'x' }] })).toEqual([])
  })

  it('a weak example sets a range only when no good one has it, and units are never mixed', () => {
    const examples = [ex('a', 'good', [m('arrive', 0.2)]), ex('b', 'good', [m('arrive', 6, 'frames')]), ex('c', 'weak', [m('hold', 2)])]
    const from = (name: string) => ['a', 'b', 'c'].map((exampleId) => ({ exampleId, name }))
    expect(rangesFrom(examples, { Arrival: from('arrive'), Hold: from('hold') })).toEqual([
      { name: 'Arrival', unit: 's', low: 0.2, high: 0.2, typical: 0.2 }, { name: 'Hold', unit: 's', low: 2, high: 2, typical: 2 }])
  })

  it('says how well trained a part is, counting only good examples', () => {
    expect([0, 1, 2, 4, 5].map((n) => level(partWith(n, 'good')).label)).toEqual(['Nothing learnt yet', 'Close to its only example', 'Starting to vary', 'Starting to vary', 'Well trained'])
    expect(level(partWith(6, 'weak'))).toEqual({ count: 0, label: 'Only weaker examples' })
  })

  const asked = (over: Partial<Part>) => part({ stale: true, learnAt: '2026-12-10', ...over })
  it('does waiting examples oldest first, and learns once none of that part are left', () => {
    expect(nextJob([asked({ examples: [ex('late', 'waiting', [], '2026-12-02'), ex('early', 'waiting', [], '2026-12-01')] })])).toMatchObject({ kind: 'example', exampleId: 'early' })
    expect(nextJob([asked({ examples: [ex('a', 'good')] })])).toMatchObject({ kind: 'learn' })
    expect(nextJob([asked({ examples: [ex('a', 'failed')] })])).toBeNull()
    expect(nextJob([asked({ error: 'No answer', examples: [ex('a', 'good')] })])).toBeNull()
    expect(nextJob([asked({ stale: false, examples: [ex('a', 'good')] })])).toBeNull()
  })

  it('only works on parts the user asked for, with the examples they had then', () => {
    expect(nextJob([part({ stale: true, examples: [ex('a', 'waiting'), ex('b', 'good')] })])).toBeNull()
    expect(nextJob([asked({ examples: [ex('a', 'good', [], '2026-12-01'), ex('new', 'waiting', [], '2026-12-11')] })])).toMatchObject({ kind: 'learn' })
  })

  it('finishes the part asked for first before starting the next', () => {
    const second = asked({ id: 'b', learnAt: '2026-12-12', examples: [ex('x', 'waiting', [], '2026-12-01')] })
    expect(nextJob([second, asked({ id: 'a', examples: [ex('y', 'waiting', [], '2026-12-05')] })])).toMatchObject({ partId: 'a' })
    expect(nextJob([second, asked({ id: 'a', examples: [ex('a', 'good')] })])).toEqual({ kind: 'learn', partId: 'a' })
  })

  it('offers Learn when there is something new to learn, and it has not been asked for', () => {
    const can = (over: Partial<Part>) => canLearn(part({ stale: true, ...over }))
    expect(can({ examples: [ex('a', 'waiting')] })).toBe(true); expect(can({ examples: [ex('a', 'good')] })).toBe(true)
    expect(can({ examples: [] })).toBe(false); expect(can({ examples: [ex('a', 'failed')] })).toBe(false)
    expect(can({ stale: false, examples: [ex('a', 'good')] })).toBe(false); expect(can({ learnAt: '2026-12-10', examples: [ex('a', 'waiting')] })).toBe(false)
  })

  it('knows which shapes a part has been learnt in', () => {
    expect(shapes(part({ examples: [ex('a', 'good'), ex('b', 'weak', [], '', [1080, 1920]), ex('c', 'failed', [], '', [1000, 1000])] }))).toEqual(['landscape', 'portrait'])
  })

  it('loads records saved with fields missing', () => {
    expect(partSchema.parse({ id: ID, name: 'X' })).toMatchObject({ category: 'Uncategorised', examples: [], approved: null, draft: null, stale: false })
    expect(uploadSchema.parse({ id: ID, name: 'ad' })).toMatchObject({ status: 'failed', pieces: [] })
  })
})
