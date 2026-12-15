import { describe, expect, it } from 'vitest'
// The kit is a plain browser script that puts itself on the global object.
import '../resources/skills/advanced-motion/assets/motion-kit.js'
const MK = (globalThis as any).MK

describe('motion kit', () => {
  const keys = [{ t: 0, x: 0, zoom: 1 }, { t: 1, x: 300, zoom: 2 }, { t: 1.5, x: 900, zoom: 2 }, { t: 3, x: 1000, zoom: 14 }]
  const cam = MK.path(keys)
  it('passes through every key and stays put outside them', () => {
    for (const k of keys) expect(cam(k.t).x).toBeCloseTo(k.x, 6)
    expect(cam(-1).x).toBe(0)
    expect(cam(9)).toEqual({ x: 1000, zoom: 14 })
  })
  it('keeps its speed through a key and never overshoots', () => {
    const before = (cam(1).x - cam(0.999).x) / 0.001, after = (cam(1.001).x - cam(1).x) / 0.001
    expect(before).toBeGreaterThan(200)
    expect(Math.abs(before - after)).toBeLessThan(before * 0.02)
    let last = -1
    for (let t = 0; t <= 3; t += 0.01) { const x = cam(t).x; expect(x).toBeGreaterThanOrEqual(last); last = x }
  })
  it('stops where a key says hold', () => {
    const held = MK.path(keys.map((k, i) => (i === 1 ? { ...k, hold: true } : k)))
    expect((held(1.001).x - held(1).x) / 0.001).toBeLessThan(10)
    expect(held(1)).not.toHaveProperty('hold')
  })
  it('springs from 0 to 1, overshooting only when underdamped', () => {
    const top = (d: number) => Math.max(...Array.from({ length: 300 }, (_, i) => MK.spring(i / 100, d, 2.4)))
    expect(MK.spring(0)).toBe(0)
    expect(MK.spring(3, 0.6)).toBeCloseTo(1, 3)
    expect(top(0.6)).toBeGreaterThan(1.05)
    expect(top(1)).toBeLessThanOrEqual(1)
  })
  it('puts near things in front and draws a closed blob', () => {
    expect(MK.orbit(0, 400).scale).toBeGreaterThan(MK.orbit(180, 400).scale)
    expect(MK.orbit(0, 400).blur).toBe(0)
    expect(MK.blob(540, 960, 100, 0.2, 1)).toMatch(/^M[\d. C-]+Z$/)
    expect(MK.camera({ x: 540, y: 960 })).toBe('translate(540px, 960px) rotate(0deg) scale(1) translate(-540px, -960px)')
  })
})
