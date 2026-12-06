/** The app-wide asset library: one folder on disk, sorted into category folders. Pure helpers shared by main and renderer. */
import type { AssetKind } from './types'

export type LibraryCategory = 'font' | 'reference' | 'footage' | 'image' | 'music' | 'sfx' | 'other'

export interface LibraryItem {
  id: string
  name: string
  kind: AssetKind
  category: LibraryCategory
  /** Relative to the library folder, forward slashes. */
  relPath: string
  /** The sub-folder it sits in, relative to the library folder ('' at the top). */
  folder: string
  path: string
  size: number
  width: number | null
  height: number | null
  duration: number | null
  fingerprint: string
  favourite: boolean
  tags: string[]
  licence: string
  sourcePath: string
  createdAt: string
  missing: boolean
  url: string | null
  thumbUrl: string | null
}

/** Display order, label and the folder each category lives in on disk. */
export const CATEGORIES: { id: LibraryCategory; label: string; folder: string }[] = [
  { id: 'font', label: 'Fonts', folder: 'Fonts' },
  { id: 'reference', label: 'Reference videos', folder: 'Reference videos' },
  { id: 'footage', label: 'Footage', folder: 'Footage' },
  { id: 'image', label: 'Images', folder: 'Images' },
  { id: 'music', label: 'Music', folder: 'Music' },
  { id: 'sfx', label: 'Sound effects', folder: 'Sound effects' },
  { id: 'other', label: 'Other files', folder: 'Other' }
]
export const CATEGORY_IDS = CATEGORIES.map((c) => c.id) as [LibraryCategory, ...LibraryCategory[]]
export const categoryOf = (id: LibraryCategory) => CATEGORIES.find((c) => c.id === id)!

const KINDS: Record<string, AssetKind> = {}
const register = (kind: AssetKind, list: string) => list.split(' ').forEach((e) => (KINDS[`.${e}`] = kind))
register('video', 'mp4 mov webm mkv avi m4v mxf')
register('image', 'png jpg jpeg webp gif svg avif tif tiff bmp')
register('audio', 'wav mp3 m4a aac flac ogg opus')
register('font', 'ttf otf woff woff2')
register('document', 'txt md pdf srt vtt json csv docx')

export function fileKind(name: string): AssetKind {
  const dot = name.lastIndexOf('.')
  return (dot < 0 ? undefined : KINDS[name.slice(dot).toLowerCase()]) ?? 'other'
}

/** Which kinds of file each category may hold. */
const FITS: Record<LibraryCategory, AssetKind[]> = {
  font: ['font'], reference: ['video', 'image'], footage: ['video'], image: ['image'], music: ['audio'], sfx: ['audio'],
  other: ['video', 'image', 'audio', 'font', 'document', 'other']
}
export const fits = (kind: AssetKind, category: LibraryCategory) => FITS[category].includes(kind)

/** Folder names people already use, mapped to a category. */
const ALIASES: Record<string, LibraryCategory> = {
  fonts: 'font', font: 'font', typefaces: 'font', type: 'font',
  'reference videos': 'reference', references: 'reference', reference: 'reference', refs: 'reference', inspiration: 'reference',
  footage: 'footage', 'b-roll': 'footage', broll: 'footage', stock: 'footage', 'stock footage': 'footage', clips: 'footage',
  images: 'image', image: 'image', img: 'image', pictures: 'image', photos: 'image', logos: 'image', graphics: 'image',
  music: 'music', songs: 'music', tracks: 'music', soundtracks: 'music',
  'sound effects': 'sfx', sfx: 'sfx', sounds: 'sfx', fx: 'sfx', 'sound fx': 'sfx',
  other: 'other', misc: 'other'
}

const SFX_WORDS = /(^|[^a-z])(sfx|fx|whoosh|swoosh|swish|whip|hit|impact|riser|rise|click|pop|boom|ding|blip|beep|glitch|transition|ui|notification|tick|snap|thud|sweep)([^a-z]|$)/i
const MUSIC_WORDS = /(^|[^a-z])(music|song|track|beat|loop|bgm|theme|instrumental|mix)([^a-z]|$)/i
const FOOTAGE_WORDS = /(^|[^a-z])(b-?roll|footage|stock|clip)([^a-z]|$)/i

/** A short sound is an effect; a long one is music. */
export const SFX_MAX_SECONDS = 12

/**
 * The category a file belongs in: the category folder it sits in when that fits the file,
 * otherwise a guess from its type, its name and (for audio) its length.
 */
export function detectCategory(relPath: string, duration: number | null = null): LibraryCategory {
  const parts = relPath.split('/')
  const name = parts[parts.length - 1]
  const kind = fileKind(name)
  for (const dir of parts.slice(0, -1)) {
    const named = ALIASES[dir.trim().toLowerCase()] ?? CATEGORIES.find((c) => c.folder.toLowerCase() === dir.trim().toLowerCase())?.id
    if (named && fits(kind, named)) return named
  }
  switch (kind) {
    case 'font': return 'font'
    case 'image': return 'image'
    case 'video': return FOOTAGE_WORDS.test(name) ? 'footage' : 'reference'
    case 'audio':
      if (SFX_WORDS.test(name)) return 'sfx'
      if (MUSIC_WORDS.test(name)) return 'music'
      return duration !== null && duration < SFX_MAX_SECONDS ? 'sfx' : 'music'
    default: return 'other'
  }
}

/** Where a file moves when its category changes: only files filed in a category folder move. */
export function recategorisedPath(relPath: string, from: LibraryCategory, to: LibraryCategory): string | null {
  const prefix = `${categoryOf(from).folder}/`
  if (from === to || !relPath.startsWith(prefix)) return null
  return `${categoryOf(to).folder}/${relPath.slice(prefix.length)}`
}

/** A file name safe to use inside HTML attributes and on every file system. */
export function safeName(name: string): string {
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot).toLowerCase() : ''
  const stem = (dot > 0 ? name.slice(0, dot) : name).replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'asset'
  return `${stem}${ext}`
}

export interface LibraryFilter { category: LibraryCategory | 'all' | 'favourites'; query: string; folder: string | null; tag: string | null }

export function filterItems(items: LibraryItem[], f: LibraryFilter): LibraryItem[] {
  const words = f.query.toLowerCase().split(/\s+/).filter(Boolean)
  return items.filter((i) =>
    (f.category === 'all' || (f.category === 'favourites' ? i.favourite : i.category === f.category)) &&
    (f.folder === null || i.folder === f.folder || i.folder.startsWith(`${f.folder}/`)) &&
    (f.tag === null || i.tags.includes(f.tag)) &&
    words.every((w) => `${i.name} ${i.folder} ${i.tags.join(' ')} ${categoryOf(i.category).label} ${i.licence}`.toLowerCase().includes(w)))
}

/** Sub-folders worth filtering by: every folder below a category folder, plus folders outside them. */
export function folderList(items: LibraryItem[]): string[] {
  const tops = new Set(CATEGORIES.map((c) => c.folder))
  const out = new Set<string>()
  for (const i of items) {
    const parts = i.folder.split('/').filter(Boolean)
    for (let n = 1; n <= parts.length; n++) {
      const path = parts.slice(0, n).join('/')
      if (!(n === 1 && tops.has(parts[0]))) out.add(path)
    }
  }
  return [...out].sort((a, b) => a.localeCompare(b))
}

export function tagCounts(items: LibraryItem[]): [string, number][] {
  const counts = new Map<string, number>()
  for (const i of items) for (const t of i.tags) counts.set(t, (counts.get(t) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}
