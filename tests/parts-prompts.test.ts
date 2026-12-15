import { describe, expect, it, vi } from 'vitest'
import { readPieces, splitPrompt } from '../src/shared/parts-prompts'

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
