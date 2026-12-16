import { describe, expect, it } from 'vitest'
import { scoreOf } from '../src/shared/parts'

/** Real measurements of one 3.4 second clip: a rebuild the user approved, and one with its photo redrawn as a gradient. */
const measured = (mean: number, p05: number, cell: number, missing = true) => ({ ssim: { mean, p05, cell_p05: cell }, missing_content: { pass: missing, spans: [[2.467, 2.5]] }, cuts: { pass: false, missing: [0.033, 3.233] }, worst: [{ t: 1.4 }, { t: 2.3 }] })

describe('the pass mark', () => {
  it('passes the rebuild the user approved', () => expect(scoreOf(measured(0.9481, 0.9232, 0.7336))).toMatchObject({ pass: true, mean: 0.948, worst: [1.4, 2.3] }))
  it('fails one with its background redrawn', () => expect(scoreOf(measured(0.9397, 0.9145, 0.6861))!.pass).toBe(false))
  it('fails one that is off overall, for a stretch, or missing something', () => {
    for (const m of [measured(0.91, 0.9, 0.8), measured(0.95, 0.84, 0.8), measured(0.95, 0.9, 0.8, false)]) expect(scoreOf(m)!.pass).toBe(false)
  })
  it('says where something is missing, leaving out the first frames', () => expect(scoreOf(measured(0.9, 0.9, 0.7))!.missing).toEqual(['2.5s', '3.2s (a sudden change)']))
  it('is null when nothing was measured', () => { for (const bad of [null, {}, { ssim: {} }, { ssim: { mean: 'x' } }]) expect(scoreOf(bad)).toBeNull() })
})
