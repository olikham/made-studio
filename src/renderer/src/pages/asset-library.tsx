/** The app-wide asset library: one visual browser for fonts, reference videos, footage, images, music and sound effects. */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { create } from 'zustand'
import { toast } from 'sonner'
import {
  AudioLines, Check, ChevronDown, Clapperboard, File, FilePlus2, Film, Folder, FolderOpen, Hash, Images, LayoutGrid, Library, List, Music, Pause, Play,
  Plus, SlidersHorizontal, Star, Trash2, Type, Video, X, type LucideIcon
} from 'lucide-react'
import { CATEGORIES, categoryOf, filterItems, fits, folderList, tagCounts, type LibraryCategory, type LibraryFilter, type LibraryItem } from '@shared/library'
import { api, attempt, bytes, cx, timecode, useApp } from '../lib'
import { Button, ContextMenu, Empty, Field, IconButton, Input, Quiet, Segmented, Select, Tip, type MenuEntry } from '../ui'
import { droppedPaths } from './actions'
import { parseTags } from './library-dialogs'

export const CATEGORY_ICON: Record<LibraryCategory, LucideIcon> = {
  font: Type, reference: Clapperboard, footage: Film, image: Images, music: Music, sfx: AudioLines, other: File
}

// ——— Data ———

export function useLibrary() {
  const [items, setItems] = useState<LibraryItem[] | null>(null)
  const reload = useCallback(async () => {
    const list = await attempt(() => api('library.list'), 'Could not read the asset library')
    setItems(list ?? [])
  }, [])
  useEffect(() => {
    void reload()
    let timer: ReturnType<typeof setTimeout> | undefined
    // Thumbnails arrive in batches while the library is indexed; one reload per burst is enough.
    const off = window.studio.onEvent((e) => { if (e.type === 'library-changed') { clearTimeout(timer); timer = setTimeout(() => void reload(), 250) } })
    return () => { off(); clearTimeout(timer) }
  }, [reload])
  return { items, reload }
}

export async function addToLibrary(paths?: string[], category?: LibraryCategory): Promise<string[]> {
  if (paths && !paths.length) return []
  const id = paths ? toast.loading(`Adding ${paths.length === 1 ? 'file' : `${paths.length} items`} to the library`) : undefined
  const result = await attempt(() => api('library.import', { paths, category }), 'Not added')
  if (id !== undefined) toast.dismiss(id)
  if (!result) return []
  const skipped = result.skipped.filter((s) => !s.endsWith('already in the library folder'))
  if (result.added) toast.success(`Added ${result.added} ${result.added === 1 ? 'asset' : 'assets'} to the library`)
  if (skipped.length) toast.warning(`Skipped ${skipped.length}`, { description: skipped.slice(0, 4).join('\n') })
  return result.ids
}

/** Copy library assets into a project. Returns the project paths, ready to attach to a prompt. */
export async function copyToProject(ids: string[], projectId: string): Promise<string[]> {
  const project = useApp.getState().projects.find((p) => p.id === projectId)
  const result = await attempt(() => api('library.use', { ids, projectId }), 'Not added to the project')
  if (!result) return []
  window.dispatchEvent(new CustomEvent('studio:assets', { detail: projectId }))
  const count = ids.length - result.skipped.length
  if (count > 0) {
    toast.success(`${result.added ? 'Added' : 'Already in'} ${project?.name ?? 'the project'}`, {
      description: result.added ? `${result.added} ${result.added === 1 ? 'file' : 'files'} copied into its assets folder.` : undefined,
      action: useApp.getState().page === 'workspace' ? undefined : { label: 'Open', onClick: () => useApp.getState().go('workspace', projectId) }
    })
  }
  if (result.skipped.length) toast.warning(`Skipped ${result.skipped.length}`, { description: result.skipped.slice(0, 4).join('\n') })
  return result.relPaths
}

/** Hands the file to Windows as a real file drag: drop it on the editor, File Explorer, After Effects or anywhere else. */
const startDrag = (e: React.DragEvent, item: LibraryItem) => {
  if (item.missing) return
  e.preventDefault()
  void api('library.drag', { id: item.id })
}

// ——— Previews ———

const fonts = new Map<string, Promise<string | null>>()
/** Loads a font file from the library and returns a family name to render text in. */
function useFontFamily(item: LibraryItem): string | null {
  const [family, setFamily] = useState<string | null>(null)
  useEffect(() => {
    if (item.kind !== 'font' || !item.url) return
    const key = item.fingerprint
    if (!fonts.has(key)) {
      const name = `lib-${key.slice(0, 16)}`
      fonts.set(key, new FontFace(name, `url("${item.url}")`).load().then((face) => { document.fonts.add(face); return name }, () => null))
    }
    let live = true
    void fonts.get(key)!.then((f) => live && setFamily(f))
    return () => { live = false }
  }, [item.fingerprint, item.url, item.kind])
  return family
}

const fontStem = (name: string) => name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ')

const useSample = create<{ text: string; set: (text: string) => void }>((set) => ({
  text: localStorage.getItem('library:sample') ?? 'Make it move',
  set: (text) => { localStorage.setItem('library:sample', text); set({ text }) }
}))

/** One shared player, so starting a sound stops the last one. */
const usePlayer = create<{ id: string | null; time: number; length: number }>(() => ({ id: null, time: 0, length: 0 }))
let audio: HTMLAudioElement | null = null
export function togglePlay(item: LibraryItem) {
  if (!item.url) return
  if (!audio) {
    audio = new Audio()
    audio.ontimeupdate = () => usePlayer.setState({ time: audio!.currentTime, length: audio!.duration || 0 })
    audio.onended = () => usePlayer.setState({ id: null, time: 0 })
  }
  if (usePlayer.getState().id === item.id) { audio.pause(); usePlayer.setState({ id: null, time: 0 }); return }
  audio.src = item.url
  audio.currentTime = 0
  void audio.play().catch(() => usePlayer.setState({ id: null }))
  usePlayer.setState({ id: item.id, time: 0, length: item.duration ?? 0 })
}
const stopAudio = () => { audio?.pause(); usePlayer.setState({ id: null, time: 0 }) }

const peaks = new Map<string, Promise<number[]>>()
/** A waveform, fetched once the card is on screen. */
function Waveform({ item, bars = 48, className }: { item: LibraryItem; bars?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [data, setData] = useState<number[] | null>(null)
  const playing = usePlayer((s) => (s.id === item.id ? (s.length ? s.time / s.length : 0) : null))
  useEffect(() => {
    const el = ref.current
    if (!el || item.missing) return
    let live = true
    const io = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      io.disconnect()
      if (!peaks.has(item.fingerprint)) peaks.set(item.fingerprint, api('library.peaks', { id: item.id }).catch(() => []))
      void peaks.get(item.fingerprint)!.then((p) => live && setData(p))
    })
    io.observe(el)
    return () => { live = false; io.disconnect() }
  }, [item.id, item.fingerprint, item.missing])
  const shown = useMemo(() => {
    if (!data?.length) return null
    const per = data.length / bars
    const out = Array.from({ length: bars }, (_, i) => Math.max(...data.slice(Math.floor(i * per), Math.max(Math.floor(i * per) + 1, Math.floor((i + 1) * per)))))
    // Scaled to the loudest moment, so quiet files still show their shape.
    const top = Math.max(...out) || 1
    return out.map((v) => v / top)
  }, [data, bars])
  return (
    <div ref={ref} aria-hidden className={cx('flex items-center gap-px', className)}>
      {shown ? shown.map((v, i) => (
        <span key={i} className={cx('flex-1 rounded-full', playing !== null && i / bars < playing ? 'bg-accent' : 'bg-fg-3/70')} style={{ height: `${Math.max(6, v * 100)}%` }} />
      )) : <span className="h-px w-full bg-line-strong" />}
    </div>
  )
}

function PlayButton({ item, size = 'md' }: { item: LibraryItem; size?: 'sm' | 'md' }) {
  const on = usePlayer((s) => s.id === item.id)
  return (
    <button type="button" aria-label={on ? `Stop ${item.name}` : `Play ${item.name}`} disabled={item.missing}
      onClick={(e) => { e.stopPropagation(); togglePlay(item) }}
      className={cx('flex shrink-0 items-center justify-center rounded-full border border-line-strong bg-raised text-fg transition-[background-color,transform] duration-100 hover:bg-hover active:scale-[0.94] disabled:opacity-40',
        size === 'sm' ? 'size-6' : 'size-8', on && 'border-accent text-accent')}>
      {on ? <Pause size={size === 'sm' ? 11 : 13} /> : <Play size={size === 'sm' ? 11 : 13} className="translate-x-px" />}
    </button>
  )
}

/** A poster frame that becomes the video under the pointer: move across it to scrub. */
function VideoThumb({ item, fit = 'contain' }: { item: LibraryItem; fit?: 'contain' | 'cover' }) {
  const [hover, setHover] = useState<number | null>(null)
  const video = useRef<HTMLVideoElement>(null)
  const scrub = (e: React.PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect()
    const at = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width))
    setHover(at)
    const v = video.current
    if (v && v.duration) v.currentTime = at * v.duration
  }
  return (
    <span className="relative flex h-full w-full items-center justify-center" onPointerEnter={scrub} onPointerMove={scrub} onPointerLeave={() => setHover(null)}>
      {item.thumbUrl ? <img src={item.thumbUrl} alt="" loading="lazy" draggable={false} className={cx('h-full w-full', fit === 'cover' ? 'object-cover' : 'object-contain')} />
        : <Video size={20} strokeWidth={1.5} className="text-fg-4" />}
      {hover !== null && item.url && (
        <>
          <video ref={video} src={item.url} muted preload="auto" playsInline draggable={false}
            onLoadedMetadata={(e) => { e.currentTarget.currentTime = hover * (e.currentTarget.duration || 0) }}
            className={cx('absolute inset-0 h-full w-full bg-stage', fit === 'cover' ? 'object-cover' : 'object-contain')} />
          <span className="absolute inset-x-0 bottom-0 h-0.5 bg-black/40"><span className="block h-full bg-accent" style={{ width: `${hover * 100}%` }} /></span>
          {item.duration ? <span className="tnum absolute right-1 bottom-1.5 rounded-sm bg-black/65 px-1 font-mono text-[10px] text-white">{timecode(hover * item.duration, false)}</span> : null}
        </>
      )}
    </span>
  )
}

function FontSample({ item, className, text }: { item: LibraryItem; className?: string; text?: string }) {
  const family = useFontFamily(item)
  const sample = useSample((s) => s.text)
  return (
    <span data-own className={cx('block truncate leading-tight', !family && 'text-fg-4', className)} style={family ? { fontFamily: `"${family}"` } : undefined}>
      {family ? text ?? (sample || fontStem(item.name)) : item.missing ? 'Missing' : 'Loading font…'}
    </span>
  )
}

/** The picture at the top of a card: the frame, the image, the font itself or the sound. */
function Thumb({ item, small }: { item: LibraryItem; small?: boolean }) {
  if (item.missing) return <span className="text-2xs text-bad">Missing</span>
  if (item.kind === 'video') return <VideoThumb item={item} fit={small ? 'cover' : 'contain'} />
  if (item.kind === 'image') return item.thumbUrl
    ? <img src={item.thumbUrl} alt="" loading="lazy" draggable={false} className={cx('h-full w-full', small ? 'object-cover' : 'object-contain')} />
    : <Images size={20} strokeWidth={1.5} className="text-fg-4" />
  if (item.kind === 'font') return small ? <FontSample item={item} text="Aa" className="text-[15px] text-fg" /> : <FontSample item={item} className="px-3 text-[26px] text-fg" />
  if (item.kind === 'audio') return small ? <Waveform item={item} bars={12} className="h-5 w-9" /> : (
    <span className="flex h-full w-full items-center gap-3 px-3">
      <PlayButton item={item} />
      <Waveform item={item} className="h-12 min-w-0 flex-1" />
    </span>
  )
  const Icon = CATEGORY_ICON[item.category]
  return (
    <span className="flex flex-col items-center gap-1 text-fg-4">
      <Icon size={small ? 14 : 20} strokeWidth={1.5} />
      {!small && <span data-own className="font-mono text-[10px] uppercase">{item.name.split('.').pop()}</span>}
    </span>
  )
}

/** "0.8s" for a short sound, "01:24" for a track. */
const length = (d: number) => (d < 10 ? `${d.toFixed(1)}s` : d < 60 ? `${Math.round(d)}s` : timecode(d, false))
/** The folder below its category folder, which the category already says. */
const subfolder = (i: LibraryItem) => (i.folder.split('/')[0] === categoryOf(i.category).folder ? i.folder.split('/').slice(1).join('/') : i.folder)

const meta = (i: LibraryItem) => [
  i.duration ? length(i.duration) : null,
  i.width && i.kind !== 'audio' ? `${i.width}×${i.height}` : null,
  bytes(i.size)
].filter(Boolean).join(' · ')

// ——— Menus and actions ———

function itemMenu(item: LibraryItem, picked: string[], ctx: { projectId: string | undefined; onSelect: () => void; reload: () => void }): MenuEntry[] {
  const ids = picked.includes(item.id) ? picked : [item.id]
  const project = useApp.getState().projects.find((p) => p.id === ctx.projectId)
  return [
    { label: project ? `Use in ${project.name}` : 'Use in a project', icon: Plus, disabled: !project, onSelect: () => void copyToProject(ids, project!.id) },
    { label: item.favourite ? 'Remove from favourites' : 'Add to favourites', icon: Star, onSelect: () => void attempt(() => api('library.update', { id: item.id, favourite: !item.favourite })).then(ctx.reload) },
    { label: 'Reveal in File Explorer', icon: FolderOpen, disabled: item.missing, onSelect: () => void attempt(() => api('library.reveal', { id: item.id })) },
    { label: 'Details', icon: File, onSelect: ctx.onSelect },
    'separator',
    { label: ids.length > 1 ? `Move ${ids.length} to Recycle Bin` : 'Move to Recycle Bin', icon: Trash2, danger: true, onSelect: () => void removeItems(ids, ctx.reload) }
  ]
}

async function removeItems(ids: string[], reload: () => void) {
  if (!confirm(ids.length === 1 ? 'Move this asset to the Recycle Bin? Projects that already use it keep their own copy.' : `Move ${ids.length} assets to the Recycle Bin? Projects that already use them keep their own copies.`)) return
  await attempt(() => api('library.remove', { ids }), 'Not removed')
  reload()
}

// ——— Cards and rows ———

interface CardProps {
  item: LibraryItem; on: boolean; active: boolean; menu: MenuEntry[]
  onPick: (e: React.MouseEvent) => void; onToggle: () => void
}

/** How wide a card is for its height. Pictures keep their own shape, so a row of them fills the width. */
const ratioOf = (i: LibraryItem) => i.kind === 'audio' ? 1.9 : i.kind === 'font' ? 1.7 : i.width && i.height ? Math.min(2.4, Math.max(0.56, i.width / i.height)) : 1

const Card = memo(function Card({ item, on, active, menu, onPick, onToggle }: CardProps) {
  const ratio = ratioOf(item)
  // A picture says what it is. A sound does not, so its name stays in view.
  const named = !['video', 'image', 'font'].includes(item.kind) || item.missing
  return (
    <ContextMenu items={menu} className="min-w-0" style={{ flex: `${ratio} 1 ${Math.round(168 * ratio)}px` }}>
      <div data-library-card={item.name} draggable={!item.missing} onDragStart={(e) => startDrag(e, item)} style={{ aspectRatio: ratio }}
        className={cx('group relative overflow-hidden rounded-xl bg-stage transition-shadow duration-150', active ? 'shadow-[0_0_0_2px_var(--accent)]' : on ? 'shadow-[0_0_0_2px_color-mix(in_oklab,var(--accent)_60%,transparent)]' : 'hover:shadow-[0_0_0_1px_var(--line-strong),0_20px_50px_-24px_oklch(0_0_0/80%)]')}>
        <input type="checkbox" aria-label={`Select ${item.name}`} checked={on} onChange={onToggle}
          className={cx('absolute top-2.5 left-2.5 z-2 accent-(--accent)', !on && 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100')} />
        {item.favourite && <Star size={13} aria-label="Favourite" className="absolute top-2.5 right-2.5 z-2 fill-accent text-accent" />}
        {/* The picture is a mouse shortcut for the name button below, which is the keyboard way in. */}
        <div className={cx('flex size-full items-center justify-center overflow-hidden', named && 'pb-6')} onClick={onPick}><Thumb item={item} /></div>
        <button type="button" onClick={onPick} aria-label={`${item.name}, ${categoryOf(item.category).label}`} title={`${item.name} · ${meta(item)}`}
          className={cx('absolute inset-x-0 bottom-0 z-1 block px-3 pt-7 pb-2.5 text-left', named ? 'text-fg-2' : 'pointer-events-none bg-[linear-gradient(transparent,oklch(0_0_0/75%))] text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100 focus-visible:opacity-100')}>
          <span data-own className="block truncate text-xs">{item.name}</span>
        </button>
      </div>
    </ContextMenu>
  )
})

const Row = memo(function Row({ item, on, active, menu, onPick, onToggle, compact, action }: CardProps & { compact?: boolean; action?: ReactNode }) {
  return (
    <ContextMenu items={menu}>
      <div data-library-row={item.name} draggable={!item.missing} onDragStart={(e) => startDrag(e, item)}
        className={cx('group flex items-center gap-2.5 rounded-[8px] px-1.5 [content-visibility:auto] [contain-intrinsic-size:auto_44px]', compact ? 'h-11' : 'h-10', active ? 'bg-accent-soft' : 'hover:bg-hover')}>
        {!compact && <input type="checkbox" aria-label={`Select ${item.name}`} checked={on} onChange={onToggle} className="accent-(--accent)" />}
        <span className="flex h-8 w-12 shrink-0 items-center justify-center overflow-hidden rounded-[5px] bg-stage">
          <Thumb item={item} small />
        </span>
        {item.kind === 'audio' && <PlayButton item={item} size="sm" />}
        <button type="button" onClick={onPick} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="truncate text-xs" title={item.name}>{item.name}</span>
              {item.favourite && <Star size={11} aria-label="Favourite" className="shrink-0 fill-accent text-accent" />}
            </span>
            {compact && <span className="tnum block truncate text-2xs text-fg-3">{meta(item)}</span>}
          </span>
          {!compact && <>
            {item.kind === 'font' && <FontSample item={item} className="w-56 text-[17px]" />}
            <span className="w-32 truncate text-2xs text-fg-3">{categoryOf(item.category).label}</span>
            <span className="w-40 truncate text-2xs text-fg-3">{subfolder(item) || '—'}</span>
            <span className="tnum w-36 text-right text-2xs text-fg-3">{meta(item)}</span>
          </>}
        </button>
        {action}
      </div>
    </ContextMenu>
  )
})

// ——— Detail panel ———

function Detail({ item, projectId, setProjectId, onClose, reload }: {
  item: LibraryItem; projectId: string | undefined; setProjectId: (id: string) => void; onClose: () => void; reload: () => void
}) {
  const projects = useApp((s) => s.projects).filter((p) => p.status !== 'archived')
  const [busy, setBusy] = useState(false)
  const update = async (patch: { category?: LibraryCategory; favourite?: boolean; tags?: string[]; licence?: string }) => {
    if (await attempt(() => api('library.update', { id: item.id, ...patch }), 'Not saved')) reload()
  }
  const family = useFontFamily(item)
  return (
    <Quiet value={true}><aside aria-label="Asset details" data-testid="library-detail" className="glass mr-8 mb-6 flex w-80 shrink-0 flex-col overflow-hidden rounded-2xl">
      <div className="flex h-11 shrink-0 items-center gap-1 pr-2 pl-4">
        <span data-own className="min-w-0 flex-1 truncate font-medium" title={item.name}>{item.name}</span>
        <IconButton label={item.favourite ? 'Remove from favourites' : 'Add to favourites'} icon={Star} active={item.favourite} onClick={() => void update({ favourite: !item.favourite })} />
        <IconButton label="Close details" icon={X} onClick={onClose} />
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-auto px-4 pb-4">
        <div data-own className="flex min-h-36 items-center justify-center overflow-hidden rounded-xl bg-stage">
          {item.missing ? <p className="p-6 text-center text-xs text-bad">This file is missing from the library folder.</p>
            : item.kind === 'video' ? <video key={item.id} src={item.url!} controls className="max-h-64 w-full" />
            : item.kind === 'image' ? <img src={item.url!} alt={item.name} className="max-h-64" />
            : item.kind === 'audio' ? <div className="flex w-full items-center gap-3 p-4"><PlayButton item={item} /><Waveform item={item} bars={64} className="h-14 flex-1" /></div>
            : item.kind === 'font' ? (
              <div className="w-full space-y-1 overflow-hidden p-4" style={family ? { fontFamily: `"${family}"` } : undefined}>
                <p className="truncate text-[40px] leading-none">{fontStem(item.name)}</p>
                <p className="truncate text-[20px]">ABCDEFGHIJKLM nopqrstuvwxyz</p>
                <p className="truncate text-[14px]">0123456789 !?&amp;@£$%</p>
              </div>
            ) : <Thumb item={item} />}
        </div>

        <section className="space-y-2" aria-label="Use in a project">
          <Field label="Use in a project" hint="Copies it into the project. You can also drag it onto the editor, File Explorer or another app.">
            <div className="flex gap-1.5">
              <Select label="Project" className="min-w-0 flex-1" value={projectId ?? ''} onChange={setProjectId}
                options={projects.length ? projects.map((p) => ({ value: p.id, label: p.name })) : [{ value: '', label: 'No projects yet' }]} disabled={!projects.length} />
              <Button variant="primary" icon={Plus} busy={busy} disabled={!projectId || item.missing}
                onClick={async () => { setBusy(true); await copyToProject([item.id], projectId!); setBusy(false) }}>Use</Button>
            </div>
          </Field>
        </section>

        <details className="group/more">
          <summary className="flex cursor-default list-none items-center justify-between py-1 text-xs text-fg-2 hover:text-fg">Details<ChevronDown size={14} className="transition-transform duration-150 group-open/more:rotate-180" /></summary>
          <div className="space-y-4 pt-3">
        <Field label="Category">
          <Select label="Category" value={item.category} onChange={(category) => void update({ category })}
            options={CATEGORIES.filter((c) => fits(item.kind, c.id)).map((c) => ({ value: c.id, label: c.label }))} />
        </Field>
        <Field label="Tags" hint="Separate with commas. Search finds them.">
          <Input key={`t-${item.id}`} defaultValue={item.tags.join(', ')} placeholder="logo, upbeat, brand kit" aria-label="Tags"
            onBlur={(e) => { const tags = parseTags(e.target.value); if (tags.join() !== item.tags.join()) void update({ tags }) }} />
        </Field>
        <Field label="Licence and source">
          <Input key={`l-${item.id}`} defaultValue={item.licence} placeholder="Licence name or source URL" aria-label="Licence and source"
            onBlur={(e) => { if (e.target.value !== item.licence) void update({ licence: e.target.value }) }} />
        </Field>

        <dl className="selectable grid grid-cols-[84px_1fr] gap-y-1 text-2xs">
          {([['Kind', item.kind], ['Size', bytes(item.size)], ['Dimensions', item.width ? `${item.width}×${item.height}` : '—'],
            ['Length', item.duration ? timecode(item.duration) : '—'], ['In folder', item.folder || 'Top level'], ['Added', new Date(item.createdAt).toLocaleDateString('en-GB')],
            ['Came from', item.sourcePath || 'Put in the folder directly']] as const).map(([k, v]) => (
            <div key={k} className="contents"><dt className="text-fg-3">{k}</dt><dd className="tnum break-all text-fg-2">{v}</dd></div>
          ))}
        </dl>
          </div>
        </details>
      </div>
      <div className="flex shrink-0 items-center justify-end gap-1 p-2">
        <IconButton label="Reveal in File Explorer" icon={FolderOpen} disabled={item.missing} onClick={() => void attempt(() => api('library.reveal', { id: item.id }))} />
        <IconButton label="Move to Recycle Bin" icon={Trash2} onClick={() => void removeItems([item.id], () => { onClose(); reload() })} />
      </div>
    </aside></Quiet>
  )
}

// ——— The browser ———

type View = 'grid' | 'list'
type Scope = LibraryFilter['category']

/** One kind of file, as a round icon. */
function Kind({ icon: Icon, label, count, active, onClick }: { icon: LucideIcon; label: string; count?: number; active: boolean; onClick: () => void }) {
  return (
    <Tip label={count === undefined ? label : `${label}, ${count}`}>
      <button type="button" aria-label={label} aria-pressed={active} onClick={onClick}
        className={cx('flex size-10 items-center justify-center rounded-full transition-[color,background-color,transform] duration-150 active:scale-[0.94]', active ? 'bg-accent-soft text-accent shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--accent)_45%,transparent)]' : 'text-fg-3 hover:bg-raised/60 hover:text-fg')}>
        <Icon size={17} strokeWidth={1.7} />
      </button>
    </Tip>
  )
}
function Pill({ icon: Icon, label, active, onClick }: { icon: LucideIcon; label: string; active: boolean; onClick: () => void }) {
  return (
    <button type="button" data-own aria-pressed={active} onClick={onClick} className={cx('flex h-7 items-center gap-1.5 rounded-full px-3 text-xs transition-colors duration-100', active ? 'bg-accent-soft text-accent' : 'bg-raised/50 text-fg-2 hover:text-fg')}>
      <Icon size={12} strokeWidth={1.75} />{label}
    </button>
  )
}

/**
 * The whole library, or (compact) the narrow version that sits in the editor's left panel.
 * `projectId` is the project "Use in project" adds to.
 */
export function LibraryBrowser({ compact, projectId: fixedProject, onAdded }: { compact?: boolean; projectId?: string; onAdded?: (relPaths: string[]) => void }) {
  const { items, reload } = useLibrary()
  const { projects, projectId: openProject } = useApp()
  const [scope, setScope] = useState<Scope>(() => (localStorage.getItem('library:scope') as Scope | null) ?? 'all')
  const [folder, setFolder] = useState<string | null>(null)
  const [tag, setTag] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [view, setView] = useState<View>(() => (localStorage.getItem('library:view') as View | null) ?? 'grid')
  const [picked, setPicked] = useState<string[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [limit, setLimit] = useState(240)
  const [over, setOver] = useState(false)
  const [filters, setFilters] = useState(false)
  const [target, setTarget] = useState<string | undefined>(undefined)
  const search = useRef<HTMLInputElement>(null)
  const sample = useSample()
  const live = projects.filter((p) => p.status !== 'archived')
  const into = fixedProject ?? (target && live.some((p) => p.id === target) ? target : openProject && live.some((p) => p.id === openProject) ? openProject : live[0]?.id)

  useEffect(() => { localStorage.setItem('library:scope', scope) }, [scope])
  useEffect(() => { localStorage.setItem('library:view', view) }, [view])
  useEffect(() => () => stopAudio(), [])
  // Projects made elsewhere (another page, another window) should be offered too.
  useEffect(() => { void useApp.getState().loadProjects() }, [])
  useEffect(() => { setLimit(240) }, [scope, folder, tag, query])

  const all = items ?? []
  const shown = useMemo(() => filterItems(all, { category: scope, query, folder, tag }), [all, scope, query, folder, tag])
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: all.length, favourites: all.filter((i) => i.favourite).length }
    for (const i of all) c[i.category] = (c[i.category] ?? 0) + 1
    return c
  }, [all])
  const folders = useMemo(() => folderList(all), [all])
  const tags = useMemo(() => tagCounts(all).slice(0, 30), [all])
  const current = all.find((i) => i.id === selected) ?? null
  const fontsShown = shown.some((i) => i.kind === 'font')

  const toggle = useCallback((id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id])), [])
  const pick = (item: LibraryItem, e: React.MouseEvent) => {
    if (e.ctrlKey || e.metaKey || picked.length) toggle(item.id)
    else setSelected(selected === item.id && compact ? null : item.id)
  }
  const add = async (ids: string[]) => {
    if (!into) return toast.error('Create a project first')
    const relPaths = await copyToProject(ids, into)
    onAdded?.(relPaths)
  }
  const drop = async (e: React.DragEvent) => {
    e.preventDefault(); setOver(false)
    const ids = await addToLibrary(droppedPaths(e.dataTransfer.files), scope === 'all' || scope === 'favourites' ? undefined : scope)
    if (ids.length === 1) setSelected(ids[0])
  }

  // Keyboard: Ctrl+F searches, Escape clears the selection, Delete removes it, Space plays the chosen sound.
  useEffect(() => {
    if (compact) return
    const keys = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest?.('input, textarea, select, [contenteditable]')
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); search.current?.focus(); return }
      if (typing) return
      if (e.key === 'Escape' && (picked.length || selected)) { setPicked([]); setSelected(null) }
      if (e.key === 'Delete' && (picked.length || selected)) void removeItems(picked.length ? picked : [selected!], () => { setPicked([]); setSelected(null); void reload() })
      if (e.key === ' ' && current?.kind === 'audio' && !(e.target as HTMLElement).closest?.('button')) { e.preventDefault(); togglePlay(current) }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [compact, picked, selected, current, reload])

  const menuFor = (item: LibraryItem) => itemMenu(item, picked, { projectId: into, onSelect: () => setSelected(item.id), reload: () => void reload() })

  const loading = items === null
  const list = (
    <div className={cx('min-h-0 flex-1 overflow-auto', over && 'bg-accent-soft')}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }} onDrop={drop}>
      {loading ? (
        <div className={cx(compact ? 'space-y-1 p-2' : 'grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3 px-8 py-2')}>
          {Array.from({ length: compact ? 6 : 10 }, (_, i) => <div key={i} className={cx('skeleton rounded-md', compact ? 'h-10' : 'h-44')} />)}
        </div>
      ) : !all.length ? (
        compact ? (
          <Empty icon={Library} title="The library is empty" action={<Button size="sm" icon={FolderOpen} onClick={() => useApp.getState().go('assets')}>Open Media</Button>} />
        ) : (
          <Empty big icon={Library} title="Drop files here" action={<Button variant="primary" icon={FilePlus2} onClick={() => void addToLibrary()}>Add files</Button>} />
        )
      ) : !shown.length ? (
        <Empty icon={Library} title="Nothing matches" action={<Button size="sm" onClick={() => { setQuery(''); setFolder(null); setTag(null); setScope('all') }}>Show everything</Button>} />
      ) : view === 'grid' && !compact ? (
        <div className="flex flex-wrap gap-3 px-8 pt-1 pb-8" data-testid="library-grid">
          {shown.slice(0, limit).map((item) => (
            <Card key={item.id} item={item} on={picked.includes(item.id)} active={selected === item.id} menu={menuFor(item)}
              onPick={(e) => pick(item, e)} onToggle={() => toggle(item.id)} />
          ))}
          {/* Takes the room left in the last row, so its pictures do not swell to fill it. */}
          <span aria-hidden className="-ml-3 h-0" style={{ flex: '1000 1 0' }} />
        </div>
      ) : (
        <div className={cx(compact ? 'px-1.5 pb-2' : 'glass mx-8 mb-8 rounded-2xl p-2')} data-testid="library-list">
          {shown.slice(0, limit).map((item) => (
            <div key={item.id}>
              <Row item={item} compact={compact} on={picked.includes(item.id)} active={selected === item.id} menu={menuFor(item)}
                onPick={(e) => pick(item, e)} onToggle={() => toggle(item.id)}
                action={compact ? <IconButton label={`Add ${item.name} to this project`} icon={Plus} disabled={item.missing} onClick={() => void add([item.id])}
                  className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" /> : undefined} />
              {compact && selected === item.id && (
                <div className="mx-1.5 mb-1.5 space-y-2 rounded-[8px] border border-line p-2">
                  <div className="flex h-24 items-center justify-center overflow-hidden rounded-[5px] bg-stage"><Thumb item={item} /></div>
                  <Button size="sm" variant="primary" icon={Plus} className="w-full" disabled={item.missing} onClick={() => void add([item.id])}>Add to project</Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {shown.length > limit && <div className="flex justify-center pb-4"><Button onClick={() => setLimit(limit + 240)}>Show more ({shown.length - limit} more)</Button></div>}
    </div>
  )

  if (compact) return (
    <div className="flex h-full min-h-0 flex-col" data-testid="library-compact">
      <div className="flex shrink-0 gap-1.5 px-3 pb-2">
        <Input aria-label="Search the library" placeholder="Search the library" className="min-w-0 flex-1" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Select label="Library category" className="w-28" value={scope} onChange={setScope}
          options={[{ value: 'all', label: 'Everything' }, { value: 'favourites', label: 'Favourites' }, ...CATEGORIES.map((c) => ({ value: c.id, label: c.label }))]} />
      </div>
      {list}
    </div>
  )

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        {all.length > 0 && <nav aria-label="Library sections" className="flex shrink-0 flex-col gap-3 px-8 pb-4">
          <div className="flex items-center gap-1">
            <Kind icon={LayoutGrid} label="Everything" count={counts.all} active={scope === 'all' && !folder && !tag} onClick={() => { setScope('all'); setFolder(null); setTag(null) }} />
            {counts.favourites > 0 && <Kind icon={Star} label="Favourites" count={counts.favourites} active={scope === 'favourites'} onClick={() => setScope('favourites')} />}
            {CATEGORIES.map((c) => counts[c.id] > 0 && <Kind key={c.id} icon={CATEGORY_ICON[c.id]} label={c.label} count={counts[c.id]} active={scope === c.id} onClick={() => setScope(c.id)} />)}
            <span className="flex-1" />
            <Input ref={search} type="search" aria-label="Search the library" placeholder="Search" className="!h-9 w-52 !rounded-full !px-4" value={query} onChange={(e) => setQuery(e.target.value)} />
            <Tip label="Filter"><button type="button" aria-label="Filter" aria-expanded={filters} onClick={() => setFilters(!filters)}
              className={cx('flex size-9 items-center justify-center rounded-full transition-colors duration-150 hover:bg-raised/60 hover:text-fg', filters || folder || tag ? 'text-accent' : 'text-fg-3')}><SlidersHorizontal size={16} /></button></Tip>
          </div>
          {filters && <div className="rise flex flex-wrap items-center gap-2">
            <Segmented label="View" value={view} onChange={setView} options={[{ value: 'grid', label: 'Grid', icon: LayoutGrid }, { value: 'list', label: 'List', icon: List }]} />
            {fontsShown && <Input aria-label="Font sample text" className="w-44" value={sample.text} placeholder="Font sample" onChange={(e) => sample.set(e.target.value)} />}
            {folders.map((f) => <Pill key={f} icon={Folder} label={f} active={folder === f} onClick={() => setFolder(folder === f ? null : f)} />)}
            {tags.map(([t]) => <Pill key={t} icon={Hash} label={t} active={tag === t} onClick={() => setTag(tag === t ? null : t)} />)}
          </div>}
        </nav>}
        {picked.length > 0 && (
          <div role="toolbar" aria-label="Selected assets" className="glass mx-8 mb-4 flex h-11 shrink-0 items-center gap-2 rounded-full pr-2 pl-5">
            <span className="tnum text-xs">{picked.length} selected</span>
            <Button size="sm" variant="primary" icon={Plus} disabled={!into} onClick={() => void add(picked)}>Use in project</Button>
            <BulkTag ids={picked} reload={() => void reload()} />
            <Button size="sm" variant="danger" icon={Trash2} onClick={() => void removeItems(picked, () => { setPicked([]); void reload() })}>Recycle Bin</Button>
            <span className="flex-1" />
            <IconButton label="Clear selection" keys="Esc" icon={X} onClick={() => setPicked([])} />
          </div>
        )}
        {list}
      </div>

      {current && <Detail item={current} projectId={into} setProjectId={setTarget} onClose={() => setSelected(null)} reload={() => void reload()} />}
    </div>
  )
}

function BulkTag({ ids, reload }: { ids: string[]; reload: () => void }) {
  const [text, setText] = useState('')
  const apply = async (on: boolean) => {
    const tag = text.trim().toLowerCase()
    if (!tag) return
    if (await attempt(() => api('library.tag', { ids, tag, on }).then(() => true), 'Tag not saved')) { setText(''); reload() }
  }
  return (
    <span className="flex items-center gap-1">
      <Input aria-label="Tag for the selected assets" placeholder="Tag" className="!h-6 w-28" value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') void apply(true) }} />
      <IconButton label="Add tag" icon={Check} disabled={!text.trim()} onClick={() => void apply(true)} />
      <IconButton label="Remove tag" icon={X} disabled={!text.trim()} onClick={() => void apply(false)} />
    </span>
  )
}
