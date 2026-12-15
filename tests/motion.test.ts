import { describe, expect, it, vi } from 'vitest'
import { motionFacts, motionTarget, motionTooWeak, quietSeconds, strongestWindows, summariseMotion, motionShare } from '../src/shared/motion'

vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), setPath: () => {} } }))
process.env.MADE_STUDIO_DATA_DIR = `${process.env.TEMP ?? '/tmp'}/made-studio-motion-${process.pid}`

// Measured from the user's real files: three references, and the edit they called too minimal.
const refs = [{ move: 0.066, big: 0.27, still: 0.07 }, { move: 0.082, big: 0.37, still: 0 }, { move: 0.11, big: 0.39, still: 0.02 }]
const minimal = { move: 0.024, big: 0.02, still: 0.03 }

describe('motion', () => {
  it('measures the share of the picture that changes between two frames', () => {
    expect(motionShare(new Uint8Array([0, 0, 0, 0]), new Uint8Array([0, 3, 90, 90]))).toEqual({ share: 0.5, change: 45.75 })
  })
  it('leaves hard cuts out, so cutting is not mistaken for moving', () => {
    const cut = { share: 1, change: 120 }, small = { share: 0.02, change: 1 }
    expect(summariseMotion([small, cut, small])).toEqual({ move: 0.02, big: 0, still: 0 })
    expect(summariseMotion([cut])).toBeNull()
  })
  it('calls the minimal edit too weak and an edit like the references fine', () => {
    const target = motionTarget(refs)!
    expect(target.low).toBeCloseTo(0.066)
    expect(target.high).toBeCloseTo(0.11)
    expect(motionTooWeak(minimal, target)).toBe(true)
    expect(motionTooWeak({ move: 0.07, big: 0.25, still: 0.1 }, target)).toBe(false)
    expect(motionTooWeak(refs[0], target)).toBe(false)
    expect(motionTarget([])).toBeNull()
  })
  it('never calls an edit weak against calm references', () => {
    expect(motionTooWeak({ move: 0.005, big: 0, still: 0.5 }, motionTarget([{ move: 0.006, big: 0, still: 0.6 }])!)).toBe(false)
  })
  it('finds the quiet seconds to fix, as ranges', () => {
    const f = (share: number) => Array.from({ length: 10 }, () => ({ share, change: 1 }))
    expect(quietSeconds([...f(0.1), ...f(0.01), ...f(0.01), ...f(0.1), ...f(0.01)], 10, 0.05)).toEqual(['1–3s', '4–5s'])
  })
  it('picks the strongest moments to show, in time order', () => {
    const series = [0, 0, 0.3, 0.3, 0, 0, 0.1, 0.1].map((share) => ({ share, change: 1 }))
    const w = [{ start: 0, end: 2 }, { start: 2, end: 4 }, { start: 4, end: 6 }, { start: 6, end: 8 }]
    expect(strongestWindows(w, series, 1, 2)).toEqual([w[1], w[3]])
    expect(strongestWindows(w, [], 1, 2)).toEqual([w[0], w[1]])
  })
  it('says it in plain words', () => {
    expect(motionFacts(refs[2])).toBe('Motion: 11% of the picture changes from one moment to the next on average, with big full-frame moves 39% of the time.')
  })
})

describe('references come first', () => {
  const project = { name: 'P', client: '', type: '', status: 'editing', deadline: '', width: 1080, height: 1920, fps: 30, duration: 10, platform: 'tiktok', description: '', brief: '', direction: '', brand: '' } as never
  const base = { project, timeline: null, assets: [], history: [], version: null, skills: [{ name: 'mograph', description: 'Calm house style' }] }
  const note = { name: 'fluid.mp4', facts: 'Motion: 11%.', frames: ['.studio/references/study/fluid/motion-1.jpg'], details: '.studio/references/study/fluid/details.md' }
  it('puts them above the house style, with their motion strips and a figure to match', async () => {
    const { buildContext } = await import('../src/main/context')
    const text = buildContext({ ...base, references: [note], motion: motionTarget(refs) }, '')
    expect(text.indexOf('## References')).toBeLessThan(text.indexOf('## House style'))
    for (const part of ['They win over the house style', note.frames[0], '6.6% to 11% of the picture changing', 'do not start from its templates']) expect(text).toContain(part)
  })
  it('leaves the house style in charge when there is nothing to match', async () => {
    const { buildContext } = await import('../src/main/context')
    const text = buildContext(base, '')
    expect(text).not.toContain('## References')
    expect(text).not.toContain('do not start from its templates')
  })
  it('does not push calm references to move more', async () => {
    const { buildContext } = await import('../src/main/context')
    const text = buildContext({ ...base, references: [note], motion: motionTarget([{ move: 0.01, big: 0, still: 0.4 }]) }, '')
    expect(text).toContain('keep the edit as calm as they are')
    expect(text).not.toContain('sends it back')
  })
})

describe('the review round', () => {
  it('leaves small requests about something else alone', async () => {
    const { motionMatters } = await import('../src/shared/review')
    expect(motionMatters('Make the title bigger and move it up', 6)).toBe(false)
    expect(motionMatters('the motion is not crazy and fluid like in the references', 4)).toBe(true)
    expect(motionMatters('Build the first cut', 300)).toBe(true)
  })
  it('sends a weak edit back with the figures and the quiet seconds', async () => {
    const { decideRound, motionGap, reviewPrompt } = await import('../src/shared/review')
    const gap = motionGap(minimal, motionTarget(refs), ['0–1s', '7–9s'])!
    expect(decideRound({ agent: 'claude', reviewed: true, enabled: true, images: [], cancelled: false, weakMotion: !!gap })).toBe(true)
    const prompt = reviewPrompt(['a.jpg'], 'claude', undefined, [], gap)
    for (const part of ['2.4%', '6.6% to 11%', '0–1s, 7–9s', 'a.jpg']) expect(prompt).toContain(part)
    expect(prompt).not.toContain('change nothing')
    expect(reviewPrompt([], 'claude', undefined, [], gap)).not.toContain('it failed')
    expect(motionGap(refs[1], motionTarget(refs), [])).toBeNull()
    expect(motionGap(null, motionTarget(refs), [])).toBeNull()
  })
})

describe('a file held for a moment', () => {
  it('is worth another try in Git, and a real mistake is not', async () => {
    const { heldForAMoment } = await import('../src/main/checkpoints')
    // Word for word what lost a user's request on 14 December 2026.
    expect(heldForAMoment('error: unable to write file E:\\x.git/objects/2f/c8d8: Permission denied\nfatal: failed to write commit object')).toBe(true)
    expect(heldForAMoment('fatal: ambiguous argument HEAD')).toBe(false)
    expect(heldForAMoment("fatal: Unable to create 'E:/x.git/index.lock': File exists.")).toBe(false)
  })
})
