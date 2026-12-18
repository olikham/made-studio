/**
 * The animations the user has taught, as a wall of playing tiles. Videos dropped in are split, chosen from
 * clip by clip, and what is kept is learnt in the background, each step by the editor chosen for it.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { toast } from 'sonner'
import { Check, CircleAlert, Ellipsis, Film, Hand, ListFilter, Pause, Pencil, Play, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { canLearn, howFar, UNCATEGORISED, type PartsLibrary, type PartsProgress, type PartView, type StuckEditor, type UploadView } from '@shared/parts'
import { ActionEditor, EditorPicker, useActionEditor, useConsent, useEditorName } from '../editors'
import { api, attempt, cx, useApp } from '../lib'
import { Button, Dialog, Empty, IconButton, Menu, Spinner } from '../ui'
import { droppedPaths } from './actions'
import { PartDetail } from './part-detail'
import { PartReview } from './part-review'
import { VideoPicker } from './video-picker'
import { calm, LearnButton, NameDialog, Ring, round } from './parts-ui'

const VIDEO = /\.(mp4|mov|webm|m4v)$/i

/** The library as it is on disk now, read again whenever something changes. */
export function useParts() {
  const [library, setLibrary] = useState<PartsLibrary | null>(null), [failed, setFailed] = useState(false)
  const load = useCallback(async () => { const next = await attempt(() => api('parts.list'), 'Could not load your animations'); if (next) setLibrary(next); setFailed(!next) }, [])
  useEffect(() => {
    void load()
    let timer: ReturnType<typeof setTimeout> | undefined
    const off = window.studio.onEvent((e) => {
      if (e.type === 'parts-changed') { clearTimeout(timer); timer = setTimeout(() => void load(), 120) }
      if (e.type === 'parts-progress') setLibrary((l) => l && { ...l, progress: e.progress })
    })
    return () => { off(); clearTimeout(timer) }
  }, [load])
  return { library, failed, load }
}

const tile = 'lit-hover relative block aspect-video w-full overflow-hidden rounded-2xl bg-stage text-left outline-offset-4'
const wall = 'grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-x-5 gap-y-6'
const shade = 'absolute inset-0 flex items-center justify-center bg-[oklch(0_0_0/48%)]'
const dot = 'absolute top-3 left-3 flex size-6 items-center justify-center rounded-full bg-[oklch(0_0_0/65%)] text-warn'
const order = (i: number) => ({ '--i': Math.min(i, 12) }) as CSSProperties

function Tile({ part, progress, index, onOpen }: { part: PartView; progress: PartsProgress | null; index: number; onOpen: () => void }) {
  const video = useRef<HTMLVideoElement>(null), [playing, setPlaying] = useState(false)
  const sample = (part.approved ?? part.draft)?.samples.find((s) => s.video)?.video, example = part.examples[0], src = sample ?? example?.clip
  const bad = !!part.error || part.examples.some((e) => e.status === 'failed')
  const status = part.learnAt ? 'learning' : part.draft ? 'samples ready' : bad ? 'needs attention' : ''
  const play = () => { setPlaying(true); void video.current?.play().catch(() => null) }
  const stop = () => { setPlaying(false); const v = video.current; if (v) { v.pause(); v.currentTime = 0.5 } }
  return (
    <li data-testid="part-tile" data-status={status} className="rise-in relative min-w-0" style={order(index)} onMouseEnter={() => !calm() && play()} onMouseLeave={() => !calm() && stop()}>
      <button type="button" aria-label={`${part.name}${status ? `, ${status}` : ''}`} onClick={onOpen} onFocus={(e) => !calm() && e.currentTarget.matches(':focus-visible') && play()} onBlur={() => !calm() && stop()} className={tile}>
        {src ? <video ref={video} src={`${src}#t=0.5`} poster={sample ? undefined : example?.poster ?? undefined} muted loop playsInline preload="metadata" aria-hidden className="size-full object-cover" />
          : <span className="flex size-full items-center justify-center text-fg-4"><Film size={22} /></span>}
        {part.learnAt ? <span className={shade}><Ring value={howFar(part, progress)} size={52} /></span>
          : part.draft ? <span className="absolute top-3 right-3 flex size-7 items-center justify-center rounded-full bg-accent text-on-accent shadow-[0_0_24px_-2px_var(--accent)]"><Check size={15} strokeWidth={2.75} /></span>
            : bad && <span className={dot}><CircleAlert size={14} /></span>}
      </button>
      <span aria-hidden data-own className="mt-2.5 block truncate text-[13px] font-medium text-fg-2">{part.name}</span>
      {canLearn(part) && !part.draft && <LearnButton part={part} icon className="absolute top-3 right-3" />}
      {calm() && src && <IconButton label={`${playing ? 'Stop' : 'Play'} ${part.name}`} icon={playing ? Pause : Play} onClick={playing ? stop : play} className="absolute top-3 left-3 bg-panel" />}
    </li>
  )
}

/** A video that was dropped in: being looked at, ready to choose from, or not readable. */
export function UploadTile({ upload, index, onReview }: { upload: UploadView; index: number; onReview: () => void }) {
  const [asking, setAsking] = useState(false), split = useActionEditor('split'), open = upload.pieces.filter((p) => p.state === 'open').length
  const again = async () => { const editorId = await split.start(); if (editorId && (await attempt(async () => { await api('parts.uploadRetry', { id: upload.id, editorId }); return true }))) setAsking(false) }
  const says = { reading: 'being split', review: `${open} to choose from`, failed: 'could not be split' }[upload.status]
  return (
    <li data-testid="upload-tile" data-status={upload.status} className="rise-in relative min-w-0" style={order(index)}>
      <button type="button" aria-label={`${upload.name}, ${says}`} disabled={upload.status === 'reading'} onClick={upload.status === 'review' ? onReview : () => setAsking(true)} className={cx(tile, upload.status === 'review' && 'shadow-[0_0_0_2px_var(--accent),0_24px_70px_-30px_var(--accent)]')}>
        {upload.source && <video src={`${upload.source}#t=${(upload.duration * 0.3).toFixed(1)}`} muted playsInline preload="metadata" aria-hidden className="size-full object-cover" />}
        {upload.status === 'reading' && <span className={shade}><span className="spin flex"><Ring value={0.22} size={52} /></span></span>}
        {upload.status === 'review' && <span className={shade}><span className="tnum flex size-14 items-center justify-center rounded-full bg-accent text-xl font-semibold text-on-accent shadow-[0_0_50px_-4px_var(--accent)]">{open}</span></span>}
        {upload.status === 'failed' && <span className={dot}><CircleAlert size={14} /></span>}
      </button>
      <span aria-hidden data-own className="mt-2.5 block truncate text-[13px] font-medium text-fg-2">{upload.name}</span>
      <span className="absolute top-3 right-3"><Menu trigger={<button type="button" aria-label={`Options for ${upload.name}`} className={cx(round, 'size-7 bg-[oklch(0_0_0/62%)] text-[oklch(0.95_0_0)]')}><Ellipsis size={15} /></button>} items={[
        { label: 'Remove', icon: Trash2, danger: true, onSelect: () => void attempt(() => api('parts.uploadRemove', { id: upload.id }), 'Not removed') }
      ]} /></span>
      <Dialog open={asking} onClose={() => setAsking(false)} title={upload.name} width={440} footer={<>
        <ActionEditor choice={split} /><span className="flex-1" />
        {upload.source && <Button icon={Hand} onClick={() => { setAsking(false); onReview() }}>By hand</Button>}
        <Button variant="primary" icon={RotateCcw} disabled={!split.ready} onClick={() => void again()}>Try again</Button>
      </>}><p className="text-fg-2">{upload.error || 'It could not be read.'}</p></Dialog>
    </li>
  )
}

/** The way in, as on Home: an amber tile with light running round it. `quiet` is for a page where something else leads. */
export function AddTile({ busy, quiet, onClick }: { busy: boolean; quiet?: boolean; onClick: () => void }) {
  if (quiet) return (
    <li className="min-w-0"><button type="button" aria-label="Add videos" title="Add videos" disabled={busy} onClick={onClick} className="flex aspect-video w-full items-center justify-center rounded-xl border border-dashed border-line-strong text-fg-3 outline-offset-4 transition-colors duration-150 hover:border-accent hover:text-accent"><Plus size={22} strokeWidth={1.5} /></button></li>
  )
  return (
    <li className="rise-in min-w-0">
      <button type="button" aria-label="Add videos" disabled={busy} onClick={onClick} className="halo group/add block w-full rounded-2xl outline-offset-4 transition-transform duration-300 ease-out-strong hover:-translate-y-1 active:scale-[0.98]">
        <span className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-2xl bg-accent text-on-accent shadow-[inset_0_1px_0_oklch(1_0_0/35%),0_24px_60px_-24px_var(--accent)]">
          <span aria-hidden className="absolute inset-0 bg-[radial-gradient(80%_80%_at_30%_0%,oklch(1_0_0/40%),transparent_70%)]" />
          <Plus size={36} strokeWidth={2} className="relative transition-transform duration-700 ease-out-strong group-hover/add:rotate-180 group-hover/add:scale-110" />
        </span>
      </button>
      <span aria-hidden className="mt-2.5 block text-[13px] font-medium text-fg-2">Add</span>
    </li>
  )
}

/** An editor that cannot go on. What waits for it moves to another only when the user says so here. */
function Stuck({ stuck }: { stuck: StuckEditor }) {
  const editors = useApp((s) => s.editors) ?? [], name = useEditorName(stuck.editorId), { allow, dialog } = useConsent()
  const [to, setTo] = useState(stuck.editorId), [busy, setBusy] = useState(false), next = editors.find((e) => e.id === to)
  const clock = stuck.resumeAt && new Date(stuck.resumeAt)
  const when = clock && `${clock.toDateString() === new Date().toDateString() ? '' : `${clock.toLocaleDateString('en-GB', { weekday: 'long' })} `}${clock.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
  const go = async () => { if (!next || !(await allow(next.provider))) return; setBusy(true); await attempt(() => api('parts.carryOn', { from: stuck.editorId, editorId: next.id })); setBusy(false) }
  return (
    <div role="status" data-testid="parts-stuck" className="glass flex min-h-12 items-center gap-3 rounded-2xl px-4 py-2 text-xs">
      <CircleAlert size={14} className="shrink-0 text-warn" />
      <span className="min-w-0 flex-1 font-medium">{stuck.reason === 'limit' ? `${name}’s limit is reached${when ? ` until ${when}` : ''}` : stuck.message || `${name} could not be asked.`}</span>
      <EditorPicker compact action="the waiting animations" value={to} onChange={setTo} />
      <Button icon={Play} busy={busy} disabled={!next?.signedIn} onClick={() => void go()}>Carry on</Button>
      {dialog}
    </div>
  )
}

const DOING = { measuring: 'Measuring', rebuilding: 'Rebuilding', comparing: 'Comparing', learning: 'Learning', samples: 'Making samples of' }
/** Pauses everything being learnt, or carries on. What each animation is up to shows as a ring on its own tile. */
function PauseButton({ library }: { library: PartsLibrary }) {
  const { parts, queue, progress } = library, [busy, setBusy] = useState(false), part = parts.find((p) => p.id === progress?.partId), name = useEditorName(progress?.editorId)
  if (!progress && !(queue.paused && parts.some((p) => p.learnAt))) return null
  const turn = async () => { setBusy(true); await attempt(() => api(queue.paused ? 'parts.resume' : 'parts.pause')); setBusy(false) }
  return (
    <span data-testid="parts-queue" role="status" aria-label={queue.paused ? 'Paused' : progress ? `${DOING[progress.phase]} ${part?.name ?? ''} with ${name}` : ''} className="flex items-center">
      {queue.paused ? <Button icon={Play} busy={busy} onClick={() => void turn()}>Carry on</Button> : <IconButton label="Pause learning" icon={Pause} disabled={busy} onClick={() => void turn()} />}
    </span>
  )
}

export function Parts({ query }: { query: string }) {
  const { library, failed, load } = useParts()
  const [view, setView] = useState<string | null>(() => { const id = sessionStorage.getItem('open-part'); sessionStorage.removeItem('open-part'); return id }), [reviewing, setReviewing] = useState<string | null>(null)
  const [category, setCategory] = useState(''), [naming, setNaming] = useState<'add' | 'rename' | null>(null), [over, setOver] = useState(false), [adding, setAdding] = useState(false), [choosing, setChoosing] = useState(false)
  const split = useActionEditor('split'), back = useCallback(() => setView(null), []), part = library?.parts.find((p) => p.id === view)

  const add = async (editorId: string, paths?: string[]) => {
    const videos = paths?.filter((p) => VIDEO.test(p))
    if (paths && videos!.length < paths.length) toast.error('Only videos can be added here', { description: 'MP4, MOV, WebM and M4V work.' })
    if (paths && !videos!.length) return false
    setAdding(true)
    const added = await attempt(() => api('parts.upload', { paths: videos, partId: part?.id, editorId }), 'Not added')
    setAdding(false)
    return !!added
  }
  /** Dropped videos are split straight away, with the editor shown on this page. */
  const drop = (paths: string[]) => {
    if (!split.ready) return void toast.error('Choose an editor first', { description: 'It has to be signed in.' })
    void split.start().then((editorId) => { if (editorId) void add(editorId, paths) })
  }
  const shown = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const found = (library?.parts ?? []).filter((p) => (!category || p.category === category) && words.every((w) => `${p.name} ${p.category}`.toLowerCase().includes(w)))
    // Samples waiting for a yes come first.
    return [...found.filter((p) => p.draft), ...found.filter((p) => !p.draft)]
  }, [library, query, category])

  if (!library) return failed ? <Empty icon={CircleAlert} title="Your animations could not be loaded" action={<Button icon={RotateCcw} onClick={() => void load()}>Try again</Button>} /> : <Spinner label="Loading animations" />
  const { parts, uploads, categories, queue, progress } = library, upload = uploads.find((u) => u.id === reviewing)
  const stuck = queue.stuck.filter((s) => parts.some((p) => p.learnAt && p.editorId === s.editorId))
  const tabs = [...categories, ...(parts.some((p) => p.category === UNCATEGORISED) ? [UNCATEGORISED] : [])]
  const plain = !query.trim() && !category, empty = !parts.length && !uploads.length
  const boxes = <>
    {upload && upload.source && <PartReview key={upload.id} upload={upload} parts={parts} categories={categories} onClose={() => setReviewing(null)} />}
    <VideoPicker open={choosing} onClose={() => setChoosing(false)} onAdd={add} onComputer={(editorId) => void add(editorId).then((added) => { if (added) setChoosing(false) })} />
  </>
  return (
    <div className="relative flex min-h-full flex-col rounded-[inherit]" data-testid={part ? undefined : 'parts'}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) }}
      onDrop={(e) => { e.preventDefault(); setOver(false); drop(droppedPaths(e.dataTransfer.files)) }}>
      {over && <div aria-hidden className="appear pointer-events-none absolute inset-2 z-20 flex items-center justify-center rounded-2xl border-2 border-dashed border-accent bg-[color-mix(in_oklab,var(--accent)_14%,transparent)] backdrop-blur-sm"><Plus size={64} strokeWidth={1.25} className="text-accent" /></div>}
      {part ? <PartDetail key={part.id} part={part} library={library} onBack={back} onAdd={() => setChoosing(true)} adding={adding} onReview={setReviewing} />
        : empty ? <Empty big icon={Film} title="Drop videos in" action={<div className="flex flex-col items-center gap-3"><Button variant="primary" size="lg" icon={Plus} busy={adding} onClick={() => setChoosing(true)}>Add videos</Button><ActionEditor choice={split} /></div>} />
          : (
            <div className="flex flex-col gap-5 p-5">
              <div className="flex h-7 items-center justify-end gap-2">
                <PauseButton library={library} />
                <ActionEditor choice={split} />
                <Menu trigger={<button type="button" aria-label="Category" title="Category" className={cx('inline-flex h-7 items-center gap-1.5 rounded-md px-1.5 text-xs font-medium hover:bg-hover hover:text-fg', category ? 'text-accent' : 'text-fg-3')}><ListFilter size={15} />{category}</button>} items={[
                  { label: 'All', icon: category ? undefined : Check, onSelect: () => setCategory('') },
                  ...tabs.map((c) => ({ label: c, icon: category === c ? Check : undefined, onSelect: () => setCategory(c) })),
                  'separator',
                  { label: 'Add a category', icon: Plus, onSelect: () => setNaming('add') },
                  ...(category && category !== UNCATEGORISED ? [
                    { label: `Rename ${category}`, icon: Pencil, onSelect: () => setNaming('rename') },
                    { label: `Delete ${category}`, icon: Trash2, danger: true, onSelect: () => void attempt(async () => { await api('parts.categories', { from: category, to: null }); setCategory(''); toast(`${category} deleted`, { description: `Its animations are under ${UNCATEGORISED}.` }) }) }
                  ] : [])
                ]} />
              </div>
              {stuck.map((s) => <Stuck key={s.editorId} stuck={s} />)}
              <ul aria-label="Your animations" className={wall}>
                {plain && <AddTile busy={adding} onClick={() => setChoosing(true)} />}
                {plain && uploads.map((u, i) => <UploadTile key={u.id} upload={u} index={i + 1} onReview={() => setReviewing(u.id)} />)}
                {shown.map((p, i) => <Tile key={p.id} part={p} progress={progress} index={i + 1 + uploads.length} onOpen={() => setView(p.id)} />)}
              </ul>
              {!plain && !shown.length && <p className="py-10 text-center text-xs text-fg-3">Nothing here</p>}
            </div>
          )}
      {boxes}
      <NameDialog open={naming !== null} title={naming === 'rename' ? 'Rename category' : 'Add a category'} action={naming === 'rename' ? 'Rename' : 'Add'} start={{ name: naming === 'rename' ? category : '' }} onClose={() => setNaming(null)}
        onSave={async (name) => { const next = await attempt(() => api('parts.categories', { from: naming === 'rename' ? category : null, to: name }), 'Not saved'); if (next) setCategory(name); return !!next }} />
    </div>
  )
}
