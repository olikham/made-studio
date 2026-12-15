import { describe, expect, it } from 'vitest'
import { clampPiece, level, nextJob, partSchema, rangesFrom, shapes, uploadSchema, type ExampleStatus, type Move, type Part, type PartExample, type Piece } from '../src/shared/parts'

const ID = '11111111-1111-4111-8111-111111111111'
const piece = (patch: Partial<Piece> = {}): Piece => ({ id: ID, start: 0, end: 2, what: 'Typing', partId: null, newPart: null, state: 'open', ...patch })
const m = (name: string, value: number, unit: Move['unit'] = 's'): Move => ({ name, value, unit })
const ex = (id: string, status: ExampleStatus, moves: Move[] = [], acceptedAt = '2026-12-01', size = [1920, 1080]): PartExample =>
  ({ id, from: 'ad', what: 'Typing', duration: 3, width: size[0], height: size[1], fps: 30, status, reason: '', score: null, moves, fontNote: '', acceptedAt })
const part = (patch: Partial<Part> = {}): Part => ({ ...partSchema.parse({ id: ID, name: 'AI prompting' }), ...patch })
const partWith = (n: number, status: ExampleStatus) => part({ examples: Array.from({ length: n }, (_, i) => ex(String(i), status)) })

describe('parts', () => {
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

  it('does waiting examples oldest first, and learns once none of that part are left', () => {
    expect(nextJob([part({ stale: true, examples: [ex('late', 'waiting', [], '2026-12-02'), ex('early', 'waiting', [], '2026-12-01')] })])).toMatchObject({ kind: 'example', exampleId: 'early' })
    expect(nextJob([part({ stale: true, examples: [ex('a', 'good')] })])).toMatchObject({ kind: 'learn' })
    expect(nextJob([part({ stale: true, examples: [ex('a', 'failed')] })])).toBeNull()
    expect(nextJob([part({ stale: true, error: 'No answer', examples: [ex('a', 'good')] })])).toBeNull()
    expect(nextJob([part({ stale: false, examples: [ex('a', 'good')] })])).toBeNull()
  })

  it('learns a finished part before starting another part’s examples', () => {
    const other = part({ id: 'b', examples: [ex('x', 'waiting')] })
    expect(nextJob([other, part({ id: 'a', stale: true, examples: [ex('a', 'good')] })])).toEqual({ kind: 'learn', partId: 'a' })
  })

  it('knows which shapes a part has been learnt in', () => {
    expect(shapes(part({ examples: [ex('a', 'good'), ex('b', 'weak', [], '', [1080, 1920]), ex('c', 'failed', [], '', [1000, 1000])] }))).toEqual(['landscape', 'portrait'])
  })

  it('loads records saved with fields missing', () => {
    expect(partSchema.parse({ id: ID, name: 'X' })).toMatchObject({ category: 'Uncategorised', examples: [], approved: null, draft: null, stale: false })
    expect(uploadSchema.parse({ id: ID, name: 'ad' })).toMatchObject({ status: 'failed', pieces: [] })
  })
})
