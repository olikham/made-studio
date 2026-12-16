import { describe, expect, it } from 'vitest'
import type { LibraryItem } from '../src/shared/library'
import { matches, pickerItems, referenceChanges, videoChoices } from '../src/shared/reference-picker'
import type { Reference } from '../src/shared/types'

const ref = (name: string, fingerprint?: string, kind: Reference['kind'] = 'video'): Reference => ({ name, kind, url: `msmedia://${name}`, addedAt: 1, fingerprint })
const lib = (id: string, over: Partial<LibraryItem> = {}): LibraryItem => ({
  id, name: `${id}.mp4`, kind: 'video', category: 'reference', relPath: `Reference videos/${id}.mp4`, folder: 'Reference videos', path: `C:/lib/${id}.mp4`,
  size: 1, width: 1080, height: 1920, duration: 12, fingerprint: `print-${id}`, favourite: false, tags: [], licence: '', sourcePath: '', createdAt: '', missing: false,
  url: `msmedia://${id}`, thumbUrl: `msmedia://thumb-${id}`, ...over
})

describe('reference picker', () => {
  it('shows a library file already in the video once, with the library’s thumbnail and shape', () => {
    const items = pickerItems([ref('hook.mp4', 'print-a')], [lib('a'), lib('b')])
    expect(items.map((i) => i.key)).toEqual(['ref:hook.mp4', 'lib:b'])
    expect(items[0]).toMatchObject({ refName: 'hook.mp4', inLibrary: true, thumbUrl: 'msmedia://thumb-a', width: 1080, height: 1920 })
  })

  it('offers only usable reference videos and images from the library', () => {
    const items = pickerItems([], [lib('a'), lib('song', { kind: 'audio', category: 'music' }), lib('shot', { category: 'footage' }), lib('gone', { missing: true }), lib('still', { kind: 'image' })])
    expect(items.map((i) => i.key)).toEqual(['lib:a', 'lib:still'])
  })

  it('keeps two copies of the same file in a video apart, so each can be removed', () => {
    expect(pickerItems([ref('a.mp4', 'same'), ref('a 2.mp4', 'same')], []).map((i) => i.key)).toEqual(['ref:a.mp4', 'ref:a 2.mp4'])
  })

  it('works out what to copy in and what to take out', () => {
    const items = pickerItems([ref('keep.mp4', 'k'), ref('drop.mp4', 'd')], [lib('a'), lib('b')])
    expect(referenceChanges(items, new Set(['ref:keep.mp4', 'lib:b']))).toEqual({ add: ['C:/lib/b.mp4'], remove: ['drop.mp4'] })
    expect(referenceChanges(items, new Set(['ref:keep.mp4', 'ref:drop.mp4']))).toEqual({ add: [], remove: [] })
  })

  it('searches names and tags, every word', () => {
    const [item] = pickerItems([], [lib('apple-ad', { tags: ['kinetic type'] })])
    expect(matches(item, 'apple kinetic')).toBe(true)
    expect(matches(item, 'apple podcast')).toBe(false)
    expect(matches(item, '  ')).toBe(true)
  })

  it('offers only reference videos to learn from, newest first, and says which are too long', () => {
    const items = videoChoices([lib('old', { createdAt: '2026-12-01' }), lib('still', { kind: 'image' }), lib('new', { createdAt: '2026-12-14' }), lib('talk', { createdAt: '2026-12-02', duration: 601 }), lib('gone', { missing: true }), lib('shot', { category: 'footage' })])
    expect(items.map((i) => [i.name, i.unusable])).toEqual([['new.mp4', ''], ['talk.mp4', 'Over 10 minutes'], ['old.mp4', '']])
    expect(items[0].path).toBe('C:/lib/new.mp4')
  })
})
