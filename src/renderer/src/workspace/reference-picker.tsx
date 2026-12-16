/** The reference picker: a large view over the editor for choosing the looks and the saved style a video should follow. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Dialog as BaseDialog } from '@base-ui/react/dialog'
import { toast } from 'sonner'
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Clapperboard, FileText, Maximize2, Palette, Search, Upload, X } from 'lucide-react'
import { fileKind } from '@shared/library'
import { matches, pickerItems, referenceChanges, type PickerItem } from '@shared/reference-picker'
import type { Project, Reference } from '@shared/types'
import { cx, timecode } from '../lib'
import { Button, Empty, IconButton, Input, Segmented } from '../ui'
import { useLibrary } from '../pages/asset-library'
import { useRecords } from '../pages/business-ui'
import { startNewStyle, StyleChoices } from '../style-choice'

/** Shapes read from the files themselves, for those the library has not measured. Width over height. */
const shapes = new Map<string, number>()
type Pictured = Pick<PickerItem, 'name' | 'kind' | 'url'> & Partial<Pick<PickerItem, 'thumbUrl' | 'width' | 'height'>>

export function useShape(item: Pictured): [number, (w: number, h: number) => void] {
  const [read, setRead] = useState(item.url ? shapes.get(item.url) : undefined)
  const ratio = item.width && item.height ? item.width / item.height : read ?? 9 / 16
  return [Math.min(2.4, Math.max(0.45, ratio)), (w, h) => { if (w && h && item.url) { shapes.set(item.url, w / h); setRead(w / h) } }]
}

/** A still of an image or clip. Clips play, silently, while `playing`. */
export function Picture({ item, playing = false, onShape }: { item: Pictured; playing?: boolean; onShape?: (w: number, h: number) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const el = video.current
    if (!el) return
    if (playing) void el.play().catch(() => null)
    else { el.pause(); if (el.readyState > 0) el.currentTime = Math.min(0.5, el.duration / 2 || 0) }
  }, [playing])
  const fill = 'absolute inset-0 size-full object-cover'
  if (item.kind === 'other' || !item.url || (failed && !item.thumbUrl)) return (
    <span className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 p-2 text-center text-2xs text-fg-3"><FileText size={18} strokeWidth={1.5} />{failed ? 'No preview' : null}</span>
  )
  if (item.kind === 'image') return <img src={item.thumbUrl ?? item.url} alt="" loading="lazy" draggable={false} className={fill} onError={() => setFailed(true)} onLoad={(e) => onShape?.(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)} />
  return <>
    {item.thumbUrl && <img src={item.thumbUrl} alt="" loading="lazy" draggable={false} className={fill} />}
    {/* With a thumbnail the clip itself is only loaded once it is wanted. */}
    {(!item.thumbUrl || playing) && !failed && <video ref={video} src={item.thumbUrl ? item.url : `${item.url}#t=0.5`} autoPlay={playing} muted loop playsInline preload="metadata" className={fill}
      onError={() => setFailed(true)} onLoadedMetadata={(e) => onShape?.(e.currentTarget.videoWidth, e.currentTarget.videoHeight)} />}
  </>
}

/** Rows of tiles that keep their own shape: every tile in a row ends up the same height. */
export function Rows({ children, label }: { children: ReactNode; label: string }) {
  return <ul aria-label={label} className="flex flex-wrap gap-3">{children}<li aria-hidden className="h-0 grow-[9999]" /></ul>
}
export const rowStyle = (shape: number, height: number) => ({ flexGrow: shape, flexBasis: shape * height, maxWidth: shape * height * 1.35 })

/** The large view every picker opens in. `onEscape` also runs when the space around it is pressed. */
export function PickerFrame({ open, testId, onEscape, children }: { open: boolean; testId: string; onEscape: () => void; children: ReactNode }) {
  return (
    <BaseDialog.Root open={open} onOpenChange={(o) => { if (!o) onEscape() }}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="scrim fixed inset-0 z-40 bg-[oklch(0_0_0/65%)]" />
        <BaseDialog.Popup data-testid={testId} className="modal fixed inset-x-8 top-11 bottom-6 z-50 rounded-lg bg-panel shadow-(--shadow) outline-none">{children}</BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  )
}

/** `unusable` is the reason a file cannot be chosen here; it is shown in place of the choice. `media` and `caption` replace the picture and the name. */
export function Tile({ item, on, unusable, height = 280, media, caption, onToggle, onView }: { item: PickerItem; on: boolean; unusable?: string; height?: number; media?: (playing: boolean) => ReactNode; caption?: ReactNode; onToggle: () => void; onView: () => void }) {
  const [hover, setHover] = useState(false)
  const [shape, setShape] = useShape(item)
  return (
    <li style={rowStyle(shape, height)} data-reference={item.name} className="min-w-0">
      <div className="group relative" style={{ aspectRatio: shape }} onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}>
        <button type="button" aria-pressed={on} aria-label={unusable ? `${item.name}, ${unusable.toLowerCase()}` : item.name} disabled={!!unusable} onClick={onToggle}
          className={cx('absolute inset-0 overflow-hidden rounded-lg bg-stage outline-offset-2 transition-[outline-color] duration-100 focus-visible:outline-2 focus-visible:outline-accent', on && 'outline-2 outline-accent', unusable && 'opacity-50')}>
          {media ? media(hover) : <Picture item={item} playing={hover} onShape={setShape} />}
          {!unusable && <span aria-hidden className={cx('absolute top-2 left-2 flex size-6 items-center justify-center rounded-full transition-opacity duration-100',
            on ? 'bg-accent text-on-accent' : 'border border-[oklch(1_0_0/70%)] bg-[oklch(0_0_0/45%)] opacity-0 group-hover:opacity-100')}>{on && <Check size={14} strokeWidth={2.5} />}</span>}
          {!!item.duration && <span className="tnum absolute bottom-2 left-2 rounded-sm bg-[oklch(0_0_0/65%)] px-1.5 py-0.5 text-2xs text-[oklch(0.95_0_0)]">{timecode(item.duration, false)}</span>}
        </button>
        {!unusable && <button type="button" aria-label={`View ${item.name} full size`} title="View full size" onClick={onView}
          className="absolute top-2 right-2 flex size-7 items-center justify-center rounded-full bg-[oklch(0_0_0/65%)] text-[oklch(0.95_0_0)] opacity-0 transition-opacity duration-100 group-hover:opacity-100 focus-visible:opacity-100"><Maximize2 size={13} /></button>}
      </div>
      {caption ?? <p title={item.name} className={cx('mt-1.5 truncate text-xs', on ? 'text-fg' : 'text-fg-3')}>{item.name.replace(/\.[^.]+$/, '')}{unusable && <span className="text-warn"> · {unusable}</span>}</p>}
    </li>
  )
}

/** One reference at full size, with sound. */
export function Viewer({ item, on, position, onToggle, onBack, onStep }: { item: PickerItem; on: boolean; position: string; onToggle: () => void; onBack: () => void; onStep: (by: 1 | -1) => void }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => box.current?.focus(), [])
  return (
    <div ref={box} tabIndex={-1} role="group" aria-label={`Viewing ${item.name}`} data-testid="reference-viewer" className="absolute inset-0 z-10 flex flex-col rounded-[inherit] bg-panel outline-none"
      onKeyDown={(e) => {
        // The clip's own controls keep their keys.
        if (e.target instanceof HTMLVideoElement || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
        e.preventDefault(); onStep(e.key === 'ArrowRight' ? 1 : -1)
      }}>
      <div className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-4">
        <Button variant="ghost" icon={ArrowLeft} onClick={onBack}>All references</Button>
        <p className="min-w-0 flex-1 truncate text-center text-sm font-medium">{item.name}</p>
        <Button variant={on ? 'secondary' : 'primary'} icon={on ? Check : undefined} aria-pressed={on} onClick={onToggle}>{on ? 'Chosen' : 'Choose this'}</Button>
      </div>
      <div className="flex min-h-0 flex-1 items-center gap-2 bg-stage p-3">
        <IconButton label="Previous reference" keys="←" icon={ChevronLeft} onClick={() => onStep(-1)} />
        <div className="flex h-full min-w-0 flex-1 items-center justify-center">
          {item.kind === 'video' && item.url ? <video key={item.key} src={item.url} poster={item.thumbUrl ?? undefined} controls autoPlay loop playsInline className="h-full max-w-full object-contain" />
            : item.kind === 'image' && item.url ? <img src={item.url} alt={item.name} className="max-h-full max-w-full object-contain" />
              : <p className="text-sm text-fg-3">This file has no preview.</p>}
        </div>
        <IconButton label="Next reference" keys="→" icon={ChevronRight} onClick={() => onStep(1)} />
      </div>
      <p className="tnum shrink-0 border-t border-line py-2 text-center text-2xs text-fg-3">{position}</p>
    </div>
  )
}

type View = 'all' | 'library' | 'styles' | 'video'
const VIEWS: { value: View; label: string }[] = [{ value: 'all', label: 'Everything' }, { value: 'library', label: 'Library' }, { value: 'styles', label: 'Styles' }, { value: 'video', label: 'In this video' }]

export interface PickerResult { add: string[]; remove: string[]; styleId: string }
interface PickerProps { project: Project; refs: Reference[]; dropped: File[]; onApply: (result: PickerResult) => Promise<boolean> }

function Contents({ project, refs, dropped, onApply, onClose, viewing, setViewing }: PickerProps & { onClose: () => void; viewing: string | null; setViewing: (key: string | null) => void }) {
  const { items: library } = useLibrary()
  const styles = useRecords('styles').items
  const [view, setView] = useState<View>('all')
  const [query, setQuery] = useState('')
  const [files, setFiles] = useState<PickerItem[]>([])
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(refs.map((r) => `ref:${r.name}`)))
  const [styleId, setStyleId] = useState(project.styleId ?? '')
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const upload = useRef<HTMLInputElement>(null)
  const urls = useRef<string[]>([])
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), [])

  const known = useMemo(() => pickerItems(refs, library ?? []), [refs, library])
  const items = useMemo(() => [...files, ...known], [files, known])

  /** Files from the computer are shown and chosen at once; they are copied in with everything else. */
  const addFiles = (list: File[]) => {
    const fresh: PickerItem[] = []
    const pick: string[] = []
    let skipped = 0
    for (const file of list) {
      const path = window.studio.pathForFile(file)
      const kind = fileKind(file.name)
      if (!path || (kind !== 'video' && kind !== 'image')) { skipped++; continue }
      const same = [...items, ...fresh].find((i) => i.path === path)
      if (same) { pick.push(same.key); continue }
      const url = URL.createObjectURL(file)
      urls.current.push(url)
      fresh.push({ key: `file:${path}`, name: file.name, kind, url, thumbUrl: null, width: null, height: null, duration: null, tags: [], refName: null, path, inLibrary: false })
      pick.push(`file:${path}`)
    }
    if (fresh.length) setFiles((f) => [...fresh, ...f])
    if (pick.length) { setChosen((c) => new Set([...c, ...pick])); setView('all'); setQuery('') }
    if (skipped) toast.warning(`Skipped ${skipped} ${skipped === 1 ? 'file' : 'files'}`, { description: 'References are videos or images.' })
  }
  // Files dropped on the conversation arrive already chosen. Once only: strict mode runs effects twice.
  const arrived = useRef(false)
  useEffect(() => { if (!arrived.current && dropped.length) { arrived.current = true; addFiles(dropped) } }, [])

  const toggle = (key: string) => setChosen((c) => { const next = new Set(c); if (!next.delete(key)) next.add(key); return next })
  const found = items.filter((i) => matches(i, query))
  const groups = [
    { id: 'computer', title: 'From your computer', items: view === 'all' || view === 'video' ? found.filter((i) => i.key.startsWith('file:')) : [] },
    { id: 'video', title: 'In this video', items: view === 'all' || view === 'video' ? found.filter((i) => i.refName) : [] },
    { id: 'library', title: 'Library', items: view === 'library' ? found.filter((i) => i.inLibrary) : view === 'all' ? found.filter((i) => i.inLibrary && !i.refName) : [] }
  ].filter((g) => g.items.length)
  const shownStyles = view === 'all' || view === 'styles' ? (styles ?? []).filter((s) => `${s.name} ${s.summary}`.toLowerCase().includes(query.trim().toLowerCase())) : []

  const changes = referenceChanges(items, chosen)
  const changed = changes.add.length + changes.remove.length > 0 || styleId !== (project.styleId ?? '')
  const count = items.filter((i) => chosen.has(i.key)).length
  const styleName = styles?.find((s) => s.id === styleId)?.name
  const apply = async () => {
    if (!changed) return onClose()
    setBusy(true)
    const done = await onApply({ ...changes, styleId })
    setBusy(false)
    if (done) onClose()
  }

  const row = groups.flatMap((g) => g.items)
  const at = row.findIndex((i) => i.key === viewing)
  const loading = library === null || styles === null

  return (
    <div className="flex h-full min-h-0 flex-col rounded-[inherit]" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }}
      onDrop={(e) => { e.preventDefault(); setOver(false); addFiles([...e.dataTransfer.files]) }}>
      <header className="flex h-14 shrink-0 items-center gap-4 border-b border-line px-5">
        <BaseDialog.Title className="text-lg font-semibold tracking-[-0.01em]">References and style</BaseDialog.Title>
        <Segmented plain label="Show" value={view} onChange={setView} options={VIEWS} />
        <span className="flex-1" />
        <div className="relative w-56 min-w-32 shrink">
          <Search size={14} aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 z-10 -translate-y-1/2 text-fg-3" />
          <Input aria-label="Search references" placeholder="Search names and tags" value={query} onChange={(e) => setQuery(e.target.value)} className="w-full !pl-8" />
        </div>
        <Button icon={Upload} onClick={() => upload.current?.click()}>From computer</Button>
        <input ref={upload} type="file" multiple hidden accept="video/*,image/*" data-testid="reference-files" onChange={(e) => { addFiles([...(e.target.files ?? [])]); e.target.value = '' }} />
        <IconButton label="Close" icon={X} onClick={onClose} />
      </header>

      <div className="min-h-0 flex-1 overflow-auto p-5" data-testid="reference-options">
        {shownStyles.length > 0 && (
          <section aria-label="Styles" className="mb-7">
            <h3 className="mb-2.5 text-lg font-semibold tracking-[-0.01em]">Style <span className="text-xs font-normal tracking-normal text-fg-3">The whole video follows it</span></h3>
            <StyleChoices label="Saved styles" min={240} styles={shownStyles} value={styles?.some((s) => s.id === styleId) ? styleId : ''} onChange={setStyleId} onNew={() => { onClose(); startNewStyle() }} />
          </section>
        )}
        {groups.map((g) => (
          <section key={g.id} aria-label={g.title} className="mb-7">
            <h3 className="mb-2.5 text-lg font-semibold tracking-[-0.01em]">{g.title} <span className="tnum text-xs font-normal text-fg-3">{g.items.length}</span></h3>
            <Rows label={g.title}>{g.items.map((i) => <Tile key={i.key} item={i} on={chosen.has(i.key)} onToggle={() => toggle(i.key)} onView={() => setViewing(i.key)} />)}</Rows>
          </section>
        ))}
        {!groups.length && !shownStyles.length && (loading ? (
          <div className="flex gap-3">{[0.56, 1.78, 0.56, 1].map((r, i) => <div key={i} className="skeleton h-70 rounded-lg" style={{ aspectRatio: r }} />)}</div>
        ) : query.trim() ? <Empty icon={Search} title={`Nothing matches “${query.trim()}”`} />
          : view === 'styles' ? <Empty icon={Palette} title="No saved styles yet" action={<Button variant="primary" onClick={() => { onClose(); startNewStyle() }}>Make a style</Button>}>A style is learnt from videos you love and used again and again.</Empty>
            : <Empty icon={Clapperboard} title="Drop in videos or images you love" action={<Button icon={Upload} onClick={() => upload.current?.click()}>Choose from computer</Button>}>
              {view === 'video' ? 'This video has no references yet.' : 'Files in your asset library under Reference videos show here too, ready for every project.'}
            </Empty>)}
      </div>

      <footer className="flex h-14 shrink-0 items-center gap-3 border-t border-line px-5">
        <p className="tnum min-w-0 truncate text-xs text-fg-2" role="status">{count ? `${count} chosen` : 'None chosen'}{` · ${styleName ? `${styleName} style` : 'No style'}`}</p>
        <span className="flex-1" />
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" size="lg" busy={busy} onClick={() => void apply()}>{!changed ? 'Done' : count ? `Use ${count} ${count === 1 ? 'reference' : 'references'}` : 'Save changes'}</Button>
      </footer>

      {over && <div aria-hidden className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center rounded-lg border-2 border-dashed border-accent bg-panel/85 text-lg font-medium">Drop to add as references</div>}
      {at >= 0 && <Viewer item={row[at]} on={chosen.has(row[at].key)} position={`${at + 1} of ${row.length}`} onToggle={() => toggle(row[at].key)} onBack={() => setViewing(null)} onStep={(by) => setViewing(row[(at + by + row.length) % row.length].key)} />}
    </div>
  )
}

export function ReferencePicker({ open, onClose, ...rest }: PickerProps & { open: boolean; onClose: () => void }) {
  const [viewing, setViewing] = useState<string | null>(null)
  const close = () => { setViewing(null); onClose() }
  return (
    // Escape steps back from a full-size view first, then closes.
    <PickerFrame open={open} testId="reference-picker" onEscape={() => (viewing ? setViewing(null) : close())}>
      <Contents {...rest} onClose={close} viewing={viewing} setViewing={setViewing} />
    </PickerFrame>
  )
}
