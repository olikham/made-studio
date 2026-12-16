import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { Signature } from '../src/shared/likeness'
import { partSchema, type Part, type PartExample } from '../src/shared/parts'
import type { BuildTools } from '../src/main/parts/build'
import saved from './fixtures/parts/signatures.json'

const sandbox = vi.hoisted(() => {
  const dir = `${process.env.TEMP ?? '/tmp'}/made-studio-build-${process.pid}`
  process.env.MADE_STUDIO_DATA_DIR = `${dir}/data`
  return dir
})
vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), setPath: () => {} } }))
const { learnPart, makeSamples, rebuildExample } = await import('../src/main/parts/build')
const { LimitReached } = await import('../src/main/agents/editor-run')
afterAll(() => rmSync(sandbox, { recursive: true, force: true }))

const S = saved as Record<string, Signature>
const example = (id: string, patch: Partial<PartExample> = {}): PartExample => ({ id, from: id, what: 'Typing', duration: 3, width: 1920, height: 1080, fps: 30, status: 'good', reason: '', score: 0.95, moves: [], fontNote: '', acceptedAt: '', ...patch })
let n = 0
const folder = () => {
  const dir = join(sandbox, String(n++))
  mkdirSync(join(dir, 'study', 'frames'), { recursive: true })
  for (const f of ['study/sheet-1.jpg', 'study/details.md', 'study/frames/0001.jpg', 'clip.mp4']) writeFileSync(join(dir, f), 'x')
  return dir
}
/** A fault starting with ~ is one nobody would notice. */
const reply = (all: string[]) => JSON.stringify({ moves: [{ name: 'settle', value: 0.6, unit: 's' }], fontNote: '', faults: all.filter((f) => f[0] !== '~'), small: all.filter((f) => f[0] === '~') })

/** Runs a rebuild where each render scores the next number and Claude then declares the next faults. */
async function rebuild(o: { scores?: number[]; faults?: string[][]; checks?: string[][]; askThrows?: Error; /** Answers to the comparisons, in order, given instead of the faults. Null gives the faults. */ answers?: (string | null)[] }) {
  const dir = folder(), prompts: string[] = [], modes: string[] = []
  const scores = [...(o.scores ?? [])], faults = [...(o.faults ?? [])], checks = [...(o.checks ?? [])], answers = [...(o.answers ?? [])]
  let renders = 0, version = 0
  const tools: BuildTools = {
    ask: async (prompt, run) => {
      if (o.askThrows) throw o.askThrows
      prompts.push(prompt); modes.push(run.mode)
      if (prompts.length === 1) return '{"tracks":[{"name":"cursor","frame":3,"box":{"x":1,"y":2,"w":30,"h":30}}]}'
      if (run.mode === 'build') writeFileSync(join(dir, 'rebuild', 'index.html'), `round ${++version}`)
      return prompt.includes('compare/pairs') ? answers.shift() ?? reply(faults.shift() ?? []) : reply([])
    },
    check: async () => checks.shift() ?? [],
    render: async (_d, out) => { renders++; writeFileSync(out, `video ${version}`) },
    diff: async () => { const mean = scores.shift() ?? 0; return { pass: mean >= 0.92, mean, worst: [1.3], missing: [] } },
    pairs: async () => ['pairs-1.jpg'], sheet: async () => [], track: async () => {}, signature: async () => S.A
  }
  const result = await rebuildExample(dir, example('a'), tools, () => {})
  return { ...result, renders, prompts, modes, corrections: modes.filter((m) => m === 'build').length - 1, html: readFileSync(join(dir, 'rebuild', 'index.html'), 'utf8'), video: readFileSync(join(dir, 'rebuild.mp4'), 'utf8') }
}

describe('rebuilding an example', () => {
  it('a first try that passes with no faults is good', async () => {
    const r = await rebuild({ scores: [0.95], faults: [[]] })
    expect(r).toMatchObject({ status: 'good', score: 0.95, reason: '', moves: [{ name: 'settle', value: 0.6, unit: 's' }], renders: 1 })
  })

  it('a pass mark with faults declared is corrected, not accepted', async () => {
    const r = await rebuild({ scores: [0.95, 0.96], faults: [['Cursor too slow'], []] })
    expect(r).toMatchObject({ status: 'good', score: 0.96, renders: 2 })
  })

  it('no faults declared is not enough when the measurement fails', async () => {
    expect(await rebuild({ scores: [0.5], faults: [[]] })).toMatchObject({ status: 'weak', reason: expect.stringMatching(/1\.3s/), renders: 1 })
  })

  it('small things put right are measured again when it had not passed, and never hold back one that has', async () => {
    expect(await rebuild({ scores: [0.91, 0.93], faults: [['~Box 3 pixels low'], []] })).toMatchObject({ status: 'good', score: 0.93, renders: 2 })
    expect(await rebuild({ scores: [0.95], faults: [['~Other font']] })).toMatchObject({ status: 'good', renders: 1 })
  })

  it('after three corrections keeps the best round as weaker, with its faults as the reason', async () => {
    const r = await rebuild({ scores: [0.80, 0.90, 0.88, 0.85], faults: [['a'], ['Blur missing'], ['c'], ['d']] })
    expect(r).toMatchObject({ status: 'weak', score: 0.90, reason: 'Blur missing.', corrections: 3, renders: 4, html: 'round 2', video: 'video 2' })
    expect(r.modes.at(-1)).toBe('look')
  })

  it('of rounds that measure the same, keeps the latest, which has the most put right', async () => {
    const r = await rebuild({ scores: [0.940, 0.940, 0.915, 0.938], faults: [['a'], ['b'], ['c'], ['Softer blur']] })
    expect(r).toMatchObject({ status: 'weak', score: 0.938, reason: 'Softer blur.', html: 'round 4', video: 'video 4' })
  })

  // Seen on 16 December 2026: a rebuild that scored 0.982 and passed was marked weaker only because its last answer could not be read.
  describe('an answer that cannot be read', () => {
    const CLOSE = { scores: [0.97, 0.975, 0.98, 0.982], faults: [['a'], ['b'], ['c']] }, three = [null, null, null]
    const cases = { 'no JSON': 'I opened every picture and nothing stands out.', 'broken JSON': '{"moves":[],"faults":["The "faster." pair is sharp"]}', 'no list of faults': '{"moves":[]}', 'faults that are not sentences': '{"faults":[{"what":"Late"}]}' }
    for (const [name, bad] of Object.entries(cases)) it(`is asked for once more after the last look: ${name}`, async () => {
      const r = await rebuild({ ...CLOSE, answers: [...three, bad] })
      expect(r).toMatchObject({ status: 'good', score: 0.982, reason: '', renders: 4, corrections: 3, html: 'round 4' })
      expect(r.modes.slice(-2)).toEqual(['look', 'look'])
      expect(r.prompts.at(-1)).toMatch(/could not be read/)
    })
    it('faults in the second answer still make it weaker', async () => {
      expect(await rebuild({ ...CLOSE, faults: [...CLOSE.faults, ['Blur missing']], answers: [...three, 'Sorry'] })).toMatchObject({ status: 'weak', reason: 'Blur missing.' })
    })
    it('is not asked for a third time, and is never taken as no faults', async () => {
      const r = await rebuild({ ...CLOSE, answers: [...three, 'Sorry', 'Sorry'] })
      expect(r).toMatchObject({ status: 'weak', score: 0.982, reason: 'The editor did not say what it saw in the last comparison.' })
      expect(r.modes.filter((m) => m === 'look')).toHaveLength(3)
    })
    it('from an earlier round that passed is asked for without changing the scene again', async () => {
      expect(await rebuild({ scores: [0.95], answers: ['Sorry'] })).toMatchObject({ status: 'good', renders: 1, corrections: 1, html: 'round 1' })
    })
    it('from an earlier round that did not pass just goes on to the next round', async () => {
      const r = await rebuild({ scores: [0.5, 0.95], answers: ['Sorry'] })
      expect(r).toMatchObject({ status: 'good', renders: 2 }); expect(r.modes.filter((m) => m === 'look')).toHaveLength(1)
    })
    it('is written to the log, so the cause can be seen', async () => {
      await rebuild({ ...CLOSE, answers: [...three, 'Nothing stands out to me.'] })
      const logs = join(sandbox, 'data', 'logs'), text = readdirSync(logs).map((f) => readFileSync(join(logs, f), 'utf8')).join('')
      expect(text).toMatch(/parts unread answer .*"round":4.*Nothing stands out to me\./)
    })
  })

  it('a failed check goes back to Claude without rendering', async () => {
    const r = await rebuild({ checks: [['Text is cut off'], []], scores: [0.95], faults: [[]] })
    expect(r).toMatchObject({ status: 'good', renders: 1 }); expect(r.prompts[2]).toContain('Text is cut off')
  })

  it('one that never works gives a reason, not a weak result', async () => {
    await expect(rebuild({ checks: [['Broken'], ['Broken'], ['Broken'], ['Broken']] })).rejects.toThrow(/could not rebuild.*Broken/i)
  })

  it('a spent limit is passed on, never saved as a weak result', async () => {
    await expect(rebuild({ askThrows: new LimitReached(5) })).rejects.toBeInstanceOf(LimitReached)
  })
})

/** Makes samples where each render looks like the next entry: a name from the saved signatures, or something new. */
async function samples(o: { looks?: string[]; examples?: string[]; checks?: string[][]; notes?: string[] }) {
  const root = folder(), ids = o.examples ?? ['codex', 'grok'], prompts: string[] = [], at = (id: string) => join(root, 'examples', id)
  for (const id of ids) {
    for (const d of ['study', 'rebuild']) mkdirSync(join(at(id), d), { recursive: true })
    for (const f of ['clip.mp4', 'study/sheet-1.jpg', 'rebuild/index.html']) writeFileSync(join(at(id), f), id)
  }
  const part: Part = { ...partSchema.parse({ id: 'p', name: 'AI prompting' }), examples: ids.map((id) => example(id)), notes: (o.notes ?? []).map((text) => ({ at: '', text })) }
  const looks = [...(o.looks ?? ['A', 'B'])], checks = [...(o.checks ?? [])], version = join(root, 'versions', 'v')
  const tools: BuildTools = {
    ask: async (prompt) => { prompts.push(prompt); return JSON.stringify({ name: 'Calendar', idea: 'A drop opens.', faults: [] }) },
    check: async () => checks.shift() ?? [], render: async (_d, out) => writeFileSync(out, looks.shift() ?? 'B'),
    diff: async () => { throw new Error('not used') }, pairs: async () => [], sheet: async () => ['sheet-1.jpg'], track: async () => {},
    signature: async (video) => S[readFileSync(video, 'utf8')]
  }
  const learnt = { always: ['A box arrives'], options: [{ moment: 'Arrival', ways: ['drops', 'opens'] }], quality: [], ranges: [], slots: [], length: { low: 2, high: 4 }, starts: [], ends: [] }
  const result = await makeSamples(part, learnt, { version, example: at }, tools, () => {})
  return { result, prompts, remakes: prompts.filter((p) => p.includes('came out too close to')).length, version }
}

describe('making samples', () => {
  it('makes two, and tells the second what the first did', async () => {
    const { result, prompts, version } = await samples({})
    expect(result).toEqual([1, 2].map(() => ({ name: 'Calendar', idea: 'A drop opens.', close: null })))
    expect(prompts.find((p) => p.includes('samples/2/'))).toContain('A drop opens.')
    for (const i of [1, 2]) expect(existsSync(join(version, 'samples', String(i), 'sample.mp4'))).toBe(true)
    expect(existsSync(join(version, 'study'))).toBe(false)
  })
  it('one that matches an example is made again', async () => { const s = await samples({ looks: ['rebranded', 'A', 'B'] }); expect(s.remakes).toBe(1); expect(s.result[0].close).toBeNull() })
  it('one that still matches is kept and marked', async () => { const s = await samples({ looks: ['rebranded', 'rebranded', 'rebranded', 'B'] }); expect(s.remakes).toBe(2); expect(s.result.map((r) => r.close)).toEqual(['codex', null]) })
  it('one that cannot be made again keeps the one that played, marked as close', async () => {
    const s = await samples({ looks: ['rebranded', 'B'], checks: [[], ['Broken'], ['Broken'], ['Broken'], ['Broken']] })
    expect(s.result.map((r) => r.close)).toEqual(['codex', null])
    expect(readFileSync(join(s.version, 'samples', '1', 'sample.mp4'), 'utf8')).toBe('rebranded')
    expect(readdirSync(join(s.version, 'samples')).sort()).toEqual(['1', '2'])
  })
  it('the second may not copy the first', async () => { const s = await samples({ looks: ['A', 'A', 'A', 'A'] }); expect(s.remakes).toBe(2); expect(s.result[1].close).toBe('the other sample') })
  it('with one example, both are marked close to it and not made again', async () => { const s = await samples({ examples: ['codex'], looks: ['rebuilt', 'rebuilt'] }); expect(s.result.map((x) => x.close)).toEqual(['codex', 'codex']); expect(s.remakes).toBe(0) })
  it('the user’s notes are rules in every prompt', async () => { const s = await samples({ notes: ['Quicker cursor'] }); expect(s.prompts).toHaveLength(4); for (const p of s.prompts) expect(p).toContain('Quicker cursor') })
  it('faults found by the check go back to Claude', async () => { const s = await samples({ checks: [['Contrast is 2.1:1'], []] }); expect(s.prompts[1]).toContain('Contrast is 2.1:1') })
})

describe('learning a part', () => {
  it('fills in the numbers from the examples and writes it in plain words', async () => {
    const root = folder(), version = join(root, 'versions', 'v')
    const move = (name: string, value: number) => [{ name, value, unit: 's' as const }]
    const part: Part = { ...partSchema.parse({ id: 'p', name: 'AI prompting' }), examples: [example('a', { duration: 2, moves: move('settle', 0.5) }), example('b', { duration: 3.5, moves: move('settling', 0.8) }), example('c', { status: 'failed' })] }
    let asked = ''
    const answer = { always: ['A box arrives'], options: [{ moment: 'Arrival', ways: ['Drops in'] }], ranges: [{ name: 'Settle', from: [{ example: 'E1', move: 'settle' }, { example: 'E2', move: 'settling' }, { example: 'E9', move: 'x' }] }, { name: 'Made up', from: [] }] }
    const tools = { ask: async (p: string) => { asked = p; return JSON.stringify(answer) } } as unknown as BuildTools
    const learnt = await learnPart(part, { version, example: (id) => join(root, 'examples', id) }, tools)
    expect(learnt).toMatchObject({ ranges: [{ name: 'Settle', low: 0.5, high: 0.8, typical: 0.65 }], length: { low: 2, high: 3.5 } })
    expect(learnt.ranges).toHaveLength(1)
    expect(asked).not.toContain('E3')
    expect(readFileSync(join(version, 'LEARNT.md'), 'utf8')).toMatch(/A box arrives[\s\S]*Settle: 0\.5 to 0\.8 s/)
  })
})
