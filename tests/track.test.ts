import { describe, expect, it } from 'vitest'
import { cameraStep, describeCamera, followPatch, sharpness, type Grey, type Shift } from '../src/shared/track'

const W = 320, H = 180
// Smooth seeded noise: detail at several sizes, so it has real corners to match.
const random = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 }
const lattice = (seed: number) => { const r = random(seed); const v = Float64Array.from({ length: 128 * 128 }, r); return (x: number, y: number) => v[((y & 127) << 7) | (x & 127)] }
const noise = (seed: number) => {
  const at = lattice(seed)
  const smooth = (x: number, y: number) => {
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v
  }
  return (x: number, y: number) => 255 * (0.6 * smooth(x / 14, y / 14) + 0.4 * smooth(x / 5, y / 5))
}
const back = noise(1), front = noise(2)
/** Something as distinct as an icon: finer detail than the background. */
const mark = (x: number, y: number) => front(x * 3.5 + 90, y * 3.5 + 90)
const draw = (f: (x: number, y: number) => number): Grey => { const data = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data[y * W + x] = f(x, y); return { w: W, h: H, data } }
/** The picture after a camera move: zoomed about its centre, then shifted. */
const view = (s: number, dx: number, dy: number) => draw((x, y) => back((x - W / 2 - dx) / s + W / 2, (y - H / 2 - dy) / s + H / 2))
const layers = (a: number, b: number) => draw((x, y) => Math.abs(x - b - W / 2) < W * 0.2 ? front(x - b, y) : back(x - a, y))
const flat = () => draw(() => 128)
const withPatch = (cx: number, cy: number, s: number) => draw((x, y) => Math.abs(x - cx) <= 12 * s && Math.abs(y - cy) <= 9 * s ? mark((x - cx) / s, (y - cy) / s) : back(x, y))
const patch: Grey = { w: 24, h: 18, data: Uint8Array.from({ length: 24 * 18 }, (_, i) => mark((i % 24) - 11.5, Math.floor(i / 24) - 8.5)) }
const blurred = (g: Grey): Grey => draw((x, y) => { let n = 0, sum = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const a = x + i, b = y + j; if (a >= 0 && b >= 0 && a < W && b < H) { sum += g.data[b * W + a]; n++ } } return sum / n })
const still = (n: number): Shift[] => Array.from({ length: n }, () => ({ dx: 0, dy: 0, scale: 1, share: 1 }))
const push = (n: number, scale: number): Shift[] => Array.from({ length: n }, () => ({ dx: 0, dy: 0, scale, share: 0.9 }))

describe('measuring movement', () => {
  it('reads a zoom and a slide', () => {
    const s = cameraStep(view(1, 0, 0), view(1.04, 6, -3)).main
    expect(s.scale).toBeCloseTo(1.04, 2); expect(Math.abs(s.dx - 6)).toBeLessThan(0.5); expect(Math.abs(s.dy + 3)).toBeLessThan(0.5)
    expect(s.share).toBeGreaterThan(0.7)
  })

  it('reads a fast push-in', () => expect(Math.abs(cameraStep(view(1, 0, 0), view(1.12, 0, 0)).main.scale - 1.12)).toBeLessThan(0.01))

  it('tells two layers apart', () => {
    const s = cameraStep(layers(0, 0), layers(2, 10))
    expect(Math.abs(s.main.dx - 2)).toBeLessThan(0.5); expect(Math.abs(s.second!.dx - 10)).toBeLessThan(0.5)
  })

  it('one layer is not reported as two', () => expect(cameraStep(view(1, 0, 0), view(1.02, 4, 0)).second).toBeNull())

  it('flat or identical frames are no movement, never NaN', () => {
    expect(cameraStep(flat(), flat()).main).toEqual({ dx: 0, dy: 0, scale: 1, share: 0 })
    expect(cameraStep(view(1, 0, 0), view(1, 0, 0)).main).toMatchObject({ dx: 0, dy: 0, scale: 1 })
    expect(sharpness(flat())).toBe(0)
  })

  it('different pictures do not pass for a camera move', () => expect(cameraStep(view(1, 0, 0), draw(front)).main.share).toBeLessThan(0.3))

  it('follows a patch as it moves and grows, and says when it has gone', () => {
    const found = followPatch(withPatch(108, 64, 1.05), patch, { x: 100, y: 60, scale: 1 })
    expect(found.match).toBeGreaterThan(0.8)
    expect(Math.abs(found.x - 108)).toBeLessThan(1); expect(Math.abs(found.y - 64)).toBeLessThan(1); expect(Math.abs(found.scale - 1.05)).toBeLessThan(0.04)
    expect(followPatch(view(1, 0, 0), patch, { x: 100, y: 60, scale: 1 }).match).toBeLessThan(0.6)
  })

  it('a patch beside the edge, or with nothing in it, gives numbers and not an error', () => {
    expect(Number.isFinite(followPatch(view(1, 0, 0), patch, { x: 1, y: 179, scale: 1 }).match)).toBe(true)
    expect(followPatch(flat(), { w: 4, h: 4, data: new Uint8Array(16) }, { x: 5, y: 5, scale: 1 })).toEqual({ x: 5, y: 5, scale: 1, match: 0 })
  })

  it('a blurred frame is less sharp', () => expect(sharpness(blurred(view(1, 0, 0)))).toBeLessThan(sharpness(view(1, 0, 0)) * 0.7))

  it('puts moves into words with their times', () => {
    expect(describeCamera([...still(30), ...push(4, 1.12), ...still(30)], 30)).toMatchObject([{ start: 1, what: expect.stringMatching(/pushes in 1\.6x/) }])
    const slide = Array.from({ length: 15 }, () => ({ dx: -6.4, dy: 0, scale: 1, share: 0.9 }))
    expect(describeCamera([...still(3), ...slide], 30)[0].what).toBe('slides left 30% of the width')
    expect(describeCamera(still(60), 30)).toEqual([])
    expect(describeCamera([{ dx: 24, dy: 9, scale: 1.4, share: 0.1 }], 30)).toEqual([])
  })

  it('keeps the one blurred frame at the heart of a fast push, and says when most of it happened', () => {
    const slow = push(10, 1.005), blurredFrame = { dx: 30, dy: 0, scale: 1.45, share: 0.19 }
    const [move, ...rest] = describeCamera([...slow, blurredFrame, ...slow], 30)
    expect(rest).toEqual([])
    expect(move.what).toMatch(/pushes in 1\.6x/)
    expect(move.peak).toBeCloseTo(10 / 30, 2)
    expect(move.most[0]).toBeGreaterThan(0.2); expect(move.most[1]).toBeLessThan(0.5)
  })
})
