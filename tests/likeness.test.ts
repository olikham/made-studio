import { describe, expect, it } from 'vitest'
import { closest, likeness, signatureOf, type Signature } from '../src/shared/likeness'
import type { Grey } from '../src/shared/track'
import saved from './fixtures/parts/signatures.json'

// Numbers only, read from the two tests that proved the method: six examples, two copies of one, two new versions.
const S = saved as Record<string, Signature>
const examples = ['codex', 'grok', 'gradient', 'gemini', 'portfolio', 'claudehook'].map((name) => ({ name, signature: S[name] }))
const flat = (): Grey => ({ w: 160, h: 90, data: new Uint8Array(160 * 90).fill(90) })

describe('too close to an example', () => {
  it('catches a rebuild, and a copy with new words and colours', () => { for (const k of ['rebuilt', 'rebranded']) expect(closest(S[k], examples)).toMatchObject({ name: 'codex', close: true }) })
  it('lets new versions through', () => { for (const k of ['A', 'B']) expect(closest(S[k], examples)!.close).toBe(false) })
  it('does not mix up the examples', () => { for (const a of examples) expect(closest(a.signature, examples.filter((b) => b !== a))!.close).toBe(false) })
  it('knows a clip from itself', () => { for (const a of examples) expect(likeness(a.signature, a.signature)).toEqual({ movement: 1, layout: 1 }) })
  it('still clips give 0, not NaN', () => {
    expect(likeness(signatureOf([flat(), flat()]), S.A)).toEqual({ movement: 0, layout: 0 })
    expect(likeness(signatureOf([]), S.A)).toEqual({ movement: 0, layout: 0 })
  })
  it('has nothing to say with no examples', () => expect(closest(S.A, [])).toBeNull())
})
