/** What the reference picker shows, and what choosing in it changes. Pure: the view lives in workspace/reference-picker.tsx. */
import type { LibraryItem } from './library'
import { MAX_REFERENCE } from './parts'
import type { Reference } from './types'

export interface PickerItem {
  key: string
  name: string
  kind: Reference['kind']
  url: string | null
  thumbUrl: string | null
  width: number | null
  height: number | null
  duration: number | null
  tags: string[]
  /** Set when the file is already a reference of this video. */
  refName: string | null
  /** Where to copy it from when it is not one yet. */
  path: string | null
  inLibrary: boolean
}

/** This video's references first, then the library's reference videos and images that are not in it yet. */
export function pickerItems(refs: Reference[], library: LibraryItem[]): PickerItem[] {
  const offered = library.filter((i) => i.category === 'reference' && !i.missing && (i.kind === 'video' || i.kind === 'image'))
  const byPrint = new Map(offered.map((i) => [i.fingerprint, i]))
  const used = new Set(refs.map((r) => r.fingerprint))
  return [
    ...refs.map((r): PickerItem => {
      const same = r.fingerprint ? byPrint.get(r.fingerprint) : undefined
      return {
        key: `ref:${r.name}`, name: r.name, kind: r.kind, url: r.url, thumbUrl: same?.thumbUrl ?? null, width: same?.width ?? null, height: same?.height ?? null,
        duration: same?.duration ?? null, tags: same?.tags ?? [], refName: r.name, path: null, inLibrary: !!same
      }
    }),
    ...offered.filter((i) => !used.has(i.fingerprint)).map((i): PickerItem => ({
      key: `lib:${i.id}`, name: i.name, kind: i.kind as 'video' | 'image', url: i.url, thumbUrl: i.thumbUrl, width: i.width, height: i.height,
      duration: i.duration, tags: i.tags, refName: null, path: i.path, inLibrary: true
    }))
  ]
}

/** The library's reference videos, newest first, for splitting into animations. `unusable` says why one cannot be chosen. */
export function videoChoices(library: LibraryItem[]): (PickerItem & { unusable: string })[] {
  return pickerItems([], [...library].sort((a, b) => b.createdAt.localeCompare(a.createdAt))).filter((i) => i.kind === 'video')
    .map((i) => ({ ...i, unusable: (i.duration ?? 0) > MAX_REFERENCE ? `Over ${MAX_REFERENCE / 60} minutes` : '' }))
}

/** Files to copy in and references to take out so the video ends up with exactly the chosen ones. */
export function referenceChanges(items: PickerItem[], chosen: ReadonlySet<string>): { add: string[]; remove: string[] } {
  return {
    add: items.flatMap((i) => (i.path && !i.refName && chosen.has(i.key) ? [i.path] : [])),
    remove: items.flatMap((i) => (i.refName && !chosen.has(i.key) ? [i.refName] : []))
  }
}

export function matches(item: PickerItem, query: string): boolean {
  const text = `${item.name} ${item.tags.join(' ')}`.toLowerCase()
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => text.includes(word))
}
