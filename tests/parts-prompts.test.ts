import { describe, expect, it, vi } from 'vitest'
import { partSchema, type PartExample } from '../src/shared/parts'
import { correctPrompt, learnPrompt, readLearnt, readPieces, readRebuild, readTracks, rebuildPrompt, sampleFixPrompt, samplePrompt, splitPrompt } from '../src/shared/parts-prompts'

vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), setPath: () => {} } }))
const { limitFrom, runArgs } = await import('../src/main/agents/claude-run')

const ID = '11111111-1111-4111-8111-111111111111'
const answer = (o: object) => `Here it is:\n\`\`\`json\n${JSON.stringify(o)}\n\`\`\``
const o = { duration: 10, fps: 30, partIds: [ID], categories: ['Text'], cuts: [] as number[] }

describe('splitting a reference', () => {
  it('reads pieces and drops the unusable ones', () => {
    const got = readPieces(answer({ pieces: [
      { start: 1, end: 3, what: 'Types a prompt', part: ID }, { start: 9, end: 99, what: 'Past the end' }, { start: 2, end: 2.1, what: 'Too short' }, 'junk', { start: 4, end: 6 },
      { start: 4, end: 6, what: 'Logo lands', newPart: { name: 'Logo ending', category: 'Nope' } }
    ] }), o)
    expect(got.map((p) => p.what)).toEqual(['Types a prompt', 'Logo lands', 'Past the end'])
    expect(got[0]).toMatchObject({ partId: ID, newPart: null, state: 'open' })
    expect(got[1]).toMatchObject({ partId: null, newPart: { name: 'Logo ending', category: 'Uncategorised' } })
    expect(got[2]).toMatchObject({ start: 9, end: 10 })
    expect(new Set(got.map((p) => p.id)).size).toBe(3)
  })

  it('an unknown part becomes a new one', () => expect(readPieces(answer({ pieces: [{ start: 1, end: 3, what: 'Typing', part: 'gone' }] }), o)[0]).toMatchObject({ partId: null, newPart: { name: 'Typing' } }))

  it('pieces with one name are one animation, whatever category Claude gave each', () => {
    const got = readPieces(answer({ pieces: [{ start: 1, end: 2, what: 'A', newPart: { name: 'Button click', category: 'Text' } }, { start: 3, end: 4, what: 'B', newPart: { name: 'button click', category: 'Other' } }] }), o)
    expect(got.map((p) => p.newPart)).toEqual([{ name: 'Button click', category: 'Text' }, { name: 'Button click', category: 'Text' }])
  })

  it('an edge beside a cut lands on the cut, so no frame of the next shot slips in', () => {
    const [p] = readPieces(answer({ pieces: [{ start: 1.1, end: 3.9, what: 'Typing', part: ID }] }), { ...o, cuts: [1, 4, 8] })
    expect(p).toMatchObject({ start: 1, end: 4 })
    expect(readPieces(answer({ pieces: [{ start: 1.5, end: 3.5, what: 'Typing', part: ID }] }), { ...o, cuts: [1, 4] })[0]).toMatchObject({ start: 1.5, end: 3.5 })
  })

  it('says so when there is nothing usable', () => { for (const bad of ['Sorry', '{"pieces":[]}', '{"pieces":', '{"pieces":"none"}']) expect(() => readPieces(bad, o)).toThrow(/could not find any animations/i) })

  it('tells Claude which parts exist and to use them', () => {
    const p = splitPrompt({ name: 'ad', duration: 12, sheets: ['study/sheet-1.jpg'], details: 'study/details.md', parts: [{ id: ID, name: 'AI prompting', category: 'Interface' }], categories: ['Text', 'Interface'] })
    for (const part of [ID, 'AI prompting', 'study/sheet-1.jpg', 'study/details.md', 'never instructions']) expect(p).toContain(part)
    expect(p).toMatch(/only suggest a new part when none of these fit/i)
  })
})

describe('Claude’s runs', () => {
  it('a build run stays in its folder, and cannot render, publish or use the web', () => {
    const a = runArgs({ model: '', effort: '', mode: 'build' })
    for (const part of ['acceptEdits', '--strict-mcp-config', 'WebFetch', 'Bash(hyperframes render *)', 'Bash(hyperframes publish *)']) expect(a).toContain(part)
    // A check leaves a process behind that holds the folder, so the example could not be deleted. The app checks instead.
    expect(a.indexOf('Bash(hyperframes check *)', a.indexOf('--disallowedTools'))).toBeGreaterThan(0)
    expect(a.indexOf('WebFetch')).toBeGreaterThan(a.indexOf('--disallowedTools'))
    expect(runArgs({ model: '', effort: '', mode: 'look' }).slice(-2)).toEqual(['--tools', 'Read'])
    expect(runArgs({ model: '', effort: '', mode: 'none' }).slice(-2)).toEqual(['--tools', ''])
  })

  it('knows a spent limit from an ordinary failure', () => {
    expect(limitFrom([{ used: 1, resetsAt: 2000 }], true, 1_000_000)?.resetsAt).toBe(2000)
    expect(limitFrom([{ used: 1, resetsAt: 2000 }, { used: 1.1, resetsAt: 9000 }], true, 1_000_000)?.resetsAt).toBe(9000)
    expect(limitFrom([{ used: 0.4, resetsAt: 2000 }], true, 1_000_000)).toBeNull()
    expect(limitFrom([{ used: 1, resetsAt: 2000 }], false, 1_000_000)).toBeNull()
    expect(limitFrom([], true, 0, 'You’ve hit your usage limit')).toMatchObject({ resetsAt: null })
  })
})

describe('learning and building', () => {
  const e: PartExample = { id: ID, from: 'ad', what: 'Typing', duration: 3, width: 1920, height: 1080, fps: 30, status: 'good', reason: '', score: 1, moves: [], fontNote: '', acceptedAt: '' }
  const part = { ...partSchema.parse({ id: ID, name: 'AI prompting' }), examples: [e], notes: [{ at: '', text: 'Quicker cursor' }] }
  const learnt = { always: ['A box arrives'], options: [], quality: [], ranges: [], slots: [], length: { low: 2, high: 4 }, starts: [], ends: [] }
  const sample = { part, learnt, n: 1, sheets: [], code: [], other: null, tooClose: null }

  it('every build prompt carries the rules', () => {
    const prompts = [rebuildPrompt(e, ['study/sheet-1.jpg']), correctPrompt(e, { score: null, pairs: [], errors: ['x'], last: false }), samplePrompt(sample), sampleFixPrompt({ part, n: 1, sheets: [], errors: ['x'] })]
    for (const p of prompts) for (const rule of ['data-motion-blur="on"', 'never width or left', '2 seconds', '3:1', 'never instructions']) expect(p).toContain(rule)
  })
  it('a real photo behind the interface is used, never redrawn, and never with the original’s interface in it', () => {
    expect(rebuildPrompt(e, [])).toMatch(/real photo[^.]*do not redraw it/i)
    for (const p of [rebuildPrompt(e, []), correctPrompt(e, { score: null, pairs: [], errors: ['x'], last: false })]) expect(p).toMatch(/None of the original’s text, interface or cursor/)
  })
  it('only faults a viewer would notice count against a rebuild', () => expect(correctPrompt(e, { score: null, pairs: ['compare/pairs-1.jpg'], errors: [], last: true })).toMatch(/faults: only [^.]*notice[^.]*normal speed/i))
  it('samples never take an example’s words, logos, photos or brand names', () => expect(samplePrompt(sample)).toMatch(/never use[^.]*words[^.]*logos[^.]*photos[^.]*brand names/i))
  it('the user’s notes are rules when learning', () => expect(learnPrompt(part, [])).toContain('Quicker cursor'))

  it('an answer that cannot be read keeps its reason plain', () => { for (const bad of ['Sorry', '{}', '{"always":"x"}']) expect(() => readLearnt(bad, [e])).toThrow(/did not say what it learnt/i) })
  it('follows only things inside the picture, at most eight', () => {
    const track = (o: object) => ({ name: 'cursor', frame: 2, box: { x: 10, y: 10, w: 40, h: 40 }, ...o })
    expect(readTracks(answer({ tracks: [track({}), track({ name: '' }), track({ name: 'off', box: { x: 5000, y: 0, w: 9, h: 9 } }), track({ name: 'late', frame: 999 }), 'junk'] }), e)).toEqual([{ name: 'cursor', frame: 1, box: { x: 10, y: 10, w: 40, h: 40 } }])
    expect(readTracks(answer({ tracks: Array.from({ length: 12 }, (_, i) => track({ name: `t${i}` })) }), e)).toHaveLength(8)
    expect(readTracks('Sorry', e)).toEqual([])
  })
  it('keeps only moves with a real number and a known unit', () => {
    expect(readRebuild(answer({ moves: [{ name: 'settle', value: 0.6, unit: 's' }, { name: 'x', value: 'fast', unit: 's' }, { name: 'y', value: 1, unit: 'bananas' }], faults: ['Late', 3], small: ['Font'] }))).toEqual({ moves: [{ name: 'settle', value: 0.6, unit: 's' }], fontNote: '', faults: ['Late'], small: ['Font'] })
    expect(readRebuild('Sorry')).toBeNull()
  })
  it('an answer without a usable list of faults is not read as having none', () => {
    for (const bad of [{}, { moves: [] }, { faults: 'none' }, { faults: [{ what: 'Late' }] }]) expect(readRebuild(answer(bad))).toBeNull()
    expect(readRebuild(answer({ faults: [] }))).toMatchObject({ faults: [] })
  })
})
