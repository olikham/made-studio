import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), setPath: () => {} }, nativeImage: {} }))

import { isFlat } from '../src/main/posters'
import { formatFor, freeName, shapeOf } from '../src/shared/shapes'

describe('shapes', () => {
  it('names the shape of a size', () => {
    expect([shapeOf(1080, 1920), shapeOf(1920, 1080), shapeOf(1080, 1080)]).toEqual(['tall', 'wide', 'square'])
  })
  it('uses the default format when it has the shape, else the usual one', () => {
    expect(formatFor('tall', 'reels')).toBe('reels')
    expect(formatFor('wide', 'youtube-4k')).toBe('youtube-4k')
    expect(formatFor('wide', 'reels')).toBe('youtube')
    expect(formatFor('tall', 'youtube')).toBe('tiktok')
    expect(formatFor('wide', 'custom')).toBe('youtube')
    expect(formatFor('square', 'custom')).toBe('square')
  })
  it('gives an unnamed video the first free name', () => {
    expect(freeName([])).toBe('Untitled')
    expect(freeName(['untitled', 'Untitled 2', 'Launch'])).toBe('Untitled 3')
  })
})

describe('isFlat', () => {
  const pixels = (...colours: number[][]) => Uint8Array.from(colours.flatMap(([r, g, b]) => [r, g, b, 255]))
  it('treats a single colour, or nearly one, as saying nothing', () => {
    expect(isFlat(pixels([10, 10, 10], [12, 10, 14]))).toBe(true)
    expect(isFlat(pixels([10, 10, 10], [10, 200, 10]))).toBe(false)
  })
})
