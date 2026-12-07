import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), setPath: () => {} }, shell: { trashItem: async () => {} } }))

const { dragResult, lanesOf, nearest, timingChange } = await import('../src/shared/timeline-edit')
const { peakUse, roomiestEditor, usageSummary, usedNow } = await import('../src/shared/limits')
const { invoiceFileName, invoiceHtml, money } = await import('../src/shared/invoice')
const { markEditable } = await import('../src/main/hyperframes')

describe('moving and trimming clips', () => {
  const clip = { start: 2, end: 4, localStart: 1 } // inside a composition that starts at 1s
  const o = { points: [0, 3, 6.02], threshold: 0.1, fps: 30, snap: true }

  it('moves by whole frames and keeps the length', () => {
    const r = dragResult(clip, 'move', 0.517, { ...o, snap: false })
    expect(r.start).toBeCloseTo(76 / 30, 6) // 2.517s rounds to frame 76
    expect(r.end - r.start).toBeCloseTo(2)
  })

  it('snaps whichever edge is nearer a point', () => {
    expect(dragResult(clip, 'move', 0.95, o).start).toBe(3) // start lands on 3
    expect(dragResult(clip, 'move', 1.99, o).end).toBeCloseTo(6.02) // end lands on 6.02
  })

  it('never moves before its parent composition starts, and trims to at least one frame', () => {
    expect(dragResult(clip, 'move', -5, o).start).toBe(1)
    expect(dragResult(clip, 'trim', -5, o)).toEqual({ start: 2, end: 2 + 1 / 30 })
    expect(dragResult(clip, 'trim', 0.98, o).end).toBeCloseTo(149 / 30, 6) // no point near 4.98 → nearest whole frame
  })

  it('writes local times, and only what changed', () => {
    expect(timingChange(clip, { start: 3, end: 5 })).toEqual({ start: 2 })
    expect(timingChange(clip, { start: 2, end: 3.5 })).toEqual({ duration: 1.5 })
    expect(timingChange(clip, { start: 2, end: 4 })).toEqual({})
  })

  it('finds the nearest point within reach only', () => {
    expect(nearest(2.93, [3, 2.9], 0.1)).toBe(2.9)
    expect(nearest(2, [3], 0.1)).toBeNull()
  })

  it('marks clips editable only when both timing values are plain parameters', () => {
    const t = { duration: 6, tracks: [{ kind: 'graphics', clips: [
      { elementId: 'title', file: 'index.html' }, { elementId: 'logo', file: 'index.html' }, { elementId: null, file: 'index.html' }
    ] }] } as never
    const keys = new Set(['index.html|time:title:start', 'index.html|time:title:duration', 'index.html|time:logo:start'])
    expect((markEditable(t, keys) as any).tracks[0].clips.map((c: any) => c.editable)).toEqual([true, false, false])
  })
})

describe('choosing an editor with room', () => {
  const now = 1_796_000_000_000
  const later = now / 1000 + 3600
  const usage = (five: number | null, week: number | null, resetsAt = later) => ({
    fiveHour: five === null ? null : { used: five, resetsAt }, week: week === null ? null : { used: week, resetsAt },
    checkedAt: null, source: null, plan: null, account: null
  })
  const editor = (id: string, u: ReturnType<typeof usage>, signedIn = true) => ({ id, name: id, signedIn, usage: u }) as never

  it('treats a window that has reset as empty, and reads the fuller window', () => {
    expect(usedNow({ used: 0.9, resetsAt: now / 1000 - 1 }, now)).toBe(0)
    expect(peakUse(usage(0.2, 0.7), now)).toBe(0.7)
    expect(peakUse(usage(null, null), now)).toBeNull()
    expect(usageSummary(usage(0.214, 0.3), now)).toBe('5h 21% · week 30%')
  })

  it('suggests the signed-in editor with the most room, never one that is also nearly out', () => {
    const list = [editor('a', usage(0.95, 0.4)), editor('b', usage(0.5, 0.6)), editor('c', usage(0.1, 0.2)), editor('d', usage(0, 0), false), editor('e', usage(0.92, 0.1))]
    expect((roomiestEditor(list, 'a', now) as any).id).toBe('c')
    expect(roomiestEditor([editor('a', usage(0.95, 0.4)), editor('e', usage(0.92, 0.1))], 'a', now)).toBeNull()
  })
})

describe('invoice PDF page', () => {
  const invoice = {
    id: 'i1', clientId: 'c', projectId: 'p', number: 'MBO-007', amount: 400, currency: 'GBP', rate: 1, issuedAt: '2026-12-01', dueAt: '2026-12-15',
    status: 'sent' as const, note: '', createdAt: '', updatedAt: ''
  }
  const business = { name: 'Made by Ollie', email: 'hi@example.com', website: '', address: '1 High St\nLondon', paymentDetails: 'Sort code 00-00-00', footer: '' }
  const client = { name: 'Sam <script>', company: 'Acme & Co', email: 'sam@acme.test' }

  it('prints totals, what is left to pay and how to pay, with text escaped', () => {
    const html = invoiceHtml({ invoice, client, project: 'Spring launch', business, paid: 150 })
    expect(html).toContain('Acme &amp; Co')
    expect(html).toContain('Sam &lt;script&gt;')
    expect(html).not.toContain('<script>')
    expect(html).toContain('1 High St<br>London')
    expect(html).toContain(money(250, 'GBP'))
    expect(html).toContain('Video editing: Spring launch')
    expect(html).toContain('Sort code 00-00-00')
    expect(html).toContain("default-src 'none'")
  })

  it('stamps paid and void invoices and leaves payment details off them', () => {
    const paid = invoiceHtml({ invoice, client, project: null, business, paid: 400 })
    expect(paid).toContain('>Paid<')
    expect(paid).not.toContain('Sort code')
    const voided = invoiceHtml({ invoice: { ...invoice, status: 'void' }, client: null, project: null, business, paid: 0 })
    expect(voided).toContain('>Void<')
    expect(voided).toContain('Nothing due')
  })

  it('makes a safe file name', () => {
    expect(invoiceFileName({ invoice: { ...invoice, number: 'A/B:7' }, client })).toBe('Invoice A-B-7 - Acme & Co.pdf')
  })
})

describe('timeline lanes (U21)', () => {
  const clip = (id: string, trackIndex: number, start: number, end: number) => ({
    id, label: id, tag: 'div', kind: 'graphics', start, end, file: 'index.html', trackIndex, src: null, ref: null,
    nested: false, warnings: [], elementId: id, localStart: start, editable: true
  })
  it('gives each track index its own numbered lane, in order', () => {
    const lanes = lanesOf({ kind: 'graphics', clips: [clip('a', 2, 0, 1), clip('b', 0, 0, 1), clip('c', 1, 0, 1), clip('d', 0, 1, 2)] })
    expect(lanes.map((l) => l.label)).toEqual(['graphics 1', 'graphics 2', 'graphics 3'])
    expect(lanes[0].rows).toEqual([[expect.objectContaining({ id: 'b' }), expect.objectContaining({ id: 'd' })]])
  })
  it('keeps the plain kind name when there is one lane', () => {
    expect(lanesOf({ kind: 'audio', clips: [clip('m', 3, 0, 5)] }).map((l) => l.label)).toEqual(['audio'])
  })
  it('stacks overlapping clips on the same index into sub-rows', () => {
    const [lane] = lanesOf({ kind: 'graphics', clips: [clip('a', 0, 0, 2), clip('b', 0, 1, 3), clip('c', 0, 2, 4)] })
    expect(lane.rows.map((r) => r.map((c) => c.id))).toEqual([['a', 'c'], ['b']])
  })
})
