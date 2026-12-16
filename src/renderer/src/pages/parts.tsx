/**
 * Parts: animations Claude has learnt from several examples the user chose. References come in here,
 * are reviewed piece by piece, and what is kept is learnt in the background.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Blend, CircleAlert, Ellipsis, Film, LoaderCircle, Pause, Pencil, Play, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { canLearn, level, toRebuild, UNCATEGORISED, type PartsLibrary, type PartView, type UploadView } from '@shared/parts'
import { api, attempt, cx } from '../lib'
import { Button, Empty, IconButton, Menu, Spinner } from '../ui'
import { droppedPaths } from './actions'
import { PartDetail } from './part-detail'
import { PartReview } from './part-review'
import { VideoPicker } from './video-picker'
import { calm, count, LearnButton, NameDialog } from './parts-ui'

const VIDEO = /\.(mp4|mov|webm|m4v)$/i

/** The library as it is on disk now, read again whenever something changes. */
function useParts() {
  const [library, setLibrary] = useState<PartsLibrary | null>(null), [failed, setFailed] = useState(false)
  const load = useCallback(async () => { const next = await attempt(() => api('parts.list'), 'Could not load your parts'); if (next) setLibrary(next); setFailed(!next) }, [])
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

export function partStatus(part: PartView): { label: string; tone: string; busy?: boolean } | null {
  if (part.draft) return { label: 'Samples ready', tone: 'text-accent' }
  if (part.error || part.examples.some((e) => e.status === 'failed')) return { label: 'Needs attention', tone: 'text-warn' }
  if (part.learnAt) return { label: 'Learning', tone: 'text-fg-2', busy: true }
  return null
}

function Tile({ part, onOpen }: { part: PartView; onOpen: () => void }) {
  const video = useRef<HTMLVideoElement>(null), [playing, setPlaying] = useState(false)
  const sample = part.approved?.samples.find((s) => s.video)?.video, example = part.examples[0]
  const src = sample ?? example?.clip, status = partStatus(part)
  const play = () => { setPlaying(true); void video.current?.play().catch(() => null) }
  const stop = () => { setPlaying(false); const v = video.current; if (v) { v.pause(); v.currentTime = 0.5 } }
  return (
    <li data-testid="part-tile" className="relative" onMouseEnter={() => !calm() && play()} onMouseLeave={() => !calm() && stop()}>
      <button type="button" onClick={onOpen} onFocus={(e) => !calm() && e.currentTarget.matches(':focus-visible') && play()} onBlur={() => !calm() && stop()}
        className="flex w-full flex-col overflow-hidden rounded-lg border border-line text-left transition-colors duration-100 hover:border-line-strong">
        <span className="relative block aspect-video w-full bg-stage">
          {src ? <video ref={video} src={`${src}#t=0.5`} poster={sample ? undefined : example?.poster ?? undefined} muted loop playsInline preload="metadata" aria-hidden className="size-full object-contain" />
            : <span className="flex size-full items-center justify-center text-fg-4"><Film size={20} /></span>}
          {status && (
            <span className={cx('absolute top-2 right-2 flex items-center gap-1.5 rounded-sm bg-panel px-1.5 py-0.5 text-2xs font-medium', status.tone)}>
              {status.busy ? <LoaderCircle size={11} className="spin" /> : status.label === 'Needs attention' && <CircleAlert size={11} />}{status.label}
            </span>
          )}
        </span>
        <span className="flex flex-col gap-0.5 px-3 py-2.5">
          <span className="truncate font-medium">{part.name}</span>
          <span className="truncate text-xs text-fg-3">{part.category}</span>
          <span className={cx('truncate text-xs text-fg-3 tnum', canLearn(part) && 'pr-24')}>{part.examples.length ? canLearn(part) ? count(part.examples.length, 'example') : `${count(part.examples.length, 'example')} · ${level(part).label}` : 'No examples yet'}</span>
        </span>
      </button>
      {canLearn(part) && <LearnButton part={part} size="sm" className="absolute right-2.5 bottom-2.5" />}
      {calm() && src && <IconButton label={`${playing ? 'Stop' : 'Play'} ${part.name}`} icon={playing ? Pause : Play} onClick={playing ? stop : play} className="absolute top-2 left-2 bg-panel" />}
    </li>
  )
}

/** What is being worked on, what waits, and the way to stop or carry on. */
function QueueStrip({ library }: { library: PartsLibrary }) {
  const { parts, queue, progress } = library, [busy, setBusy] = useState(false)
  const waiting = parts.reduce((n, p) => n + toRebuild(p).length, 0)
  const toLearn = parts.filter((p) => p.learnAt && p.id !== (progress?.exampleId ? '' : progress?.partId)).length
  if (!progress && !queue.paused) return null
  if (queue.paused && !waiting && !toLearn && !progress) return null
  const part = parts.find((p) => p.id === progress?.partId), example = part?.examples.find((e) => e.id === progress?.exampleId)
  const left = waiting ? `${count(waiting, 'example')} waiting` : toLearn ? `${count(toLearn, 'part')} to learn` : ''
  const clock = queue.resumeAt && new Date(queue.resumeAt)
  const when = clock && `${clock.toDateString() === new Date().toDateString() ? '' : `${clock.toLocaleDateString('en-GB', { weekday: 'long' })} `}${clock.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
  const doing = progress?.phase === 'measuring' ? 'Measuring' : progress?.phase === 'learning' ? 'Learning' : progress?.phase === 'samples' ? `Making sample ${progress.round} of` : 'Rebuilding'
  const text = queue.paused
    ? queue.reason === 'limit' ? `Claude’s limit is reached. ${when ? `Carries on at ${when}.` : 'Press Carry on once it has reset.'}`
      : queue.reason === 'claude' ? queue.message || 'Claude could not be asked.' : progress ? 'Stopping' : 'Paused'
    : `${doing} ${example?.what ?? part?.name ?? ''}`
  const turn = async (channel: 'parts.pause' | 'parts.resume') => { setBusy(true); await attempt(() => api(channel)); setBusy(false) }
  return (
    <div role="status" data-testid="parts-queue" className="flex h-11 shrink-0 items-center gap-2.5 border-b border-line px-5 text-xs">
      {queue.paused ? <Pause size={13} className="shrink-0 text-fg-3" /> : <LoaderCircle size={13} className="spin shrink-0 text-accent" />}
      <span className="truncate font-medium">{text}</span>
      {!queue.paused && progress?.detail && <span className="hidden truncate text-fg-3 lg:block">{progress.detail}{progress.phase !== 'samples' && progress.round > 1 ? `, correction ${progress.round - 1} of 3` : ''}</span>}
      <span className="flex-1" />
      {left && <span className="shrink-0 text-fg-3 tnum">{left}</span>}
      {queue.paused
        ? <Button size="sm" icon={Play} busy={busy} onClick={() => void turn('parts.resume')}>Carry on</Button>
        : <Button size="sm" icon={Pause} busy={busy} onClick={() => void turn('parts.pause')}>Pause</Button>}
    </div>
  )
}

function UploadRow({ upload, onReview }: { upload: UploadView; onReview: () => void }) {
  const open = upload.pieces.filter((p) => p.state === 'open').length
  return (
    <li data-testid="upload-row" className="flex min-h-11 items-center gap-3 border-b border-line px-3 py-2 last:border-0">
      {upload.status === 'reading' ? <LoaderCircle size={14} className="spin shrink-0 text-accent" /> : upload.status === 'failed' ? <CircleAlert size={14} className="shrink-0 text-warn" /> : <Film size={14} className="shrink-0 text-fg-3" />}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium" title={upload.name}>{upload.name}</span>
        <span className={cx('block text-xs text-fg-3', upload.status !== 'failed' && 'truncate')}>
          {upload.status === 'reading' ? 'Claude is finding the separate animations' : upload.status === 'failed' ? upload.error || 'It could not be read.' : open ? count(open, 'animation') : 'Nothing left to choose'}
        </span>
      </span>
      {upload.status === 'review' && <Button variant="primary" size="sm" onClick={onReview}>Choose</Button>}
      {upload.status === 'failed' && <Button size="sm" icon={RotateCcw} onClick={() => void attempt(() => api('parts.uploadRetry', { id: upload.id }))}>Try again</Button>}
      {upload.status === 'failed' && upload.source && <Button size="sm" onClick={onReview}>Choose them myself</Button>}
      <IconButton label={`Remove ${upload.name}`} icon={Trash2} onClick={() => void attempt(() => api('parts.uploadRemove', { id: upload.id }), 'Not removed')} />
    </li>
  )
}

export function Parts({ query }: { query: string }) {
  const { library, failed, load } = useParts()
  const [view, setView] = useState<string | null>(null), [reviewing, setReviewing] = useState<string | null>(null)
  const [category, setCategory] = useState(''), [naming, setNaming] = useState<'add' | 'rename' | null>(null), [over, setOver] = useState(false), [adding, setAdding] = useState(false), [choosing, setChoosing] = useState(false)
  const back = useCallback(() => setView(null), []), part = library?.parts.find((p) => p.id === view)

  const add = async (paths?: string[]) => {
    const videos = paths?.filter((p) => VIDEO.test(p))
    if (paths && videos!.length < paths.length) toast.error('Only videos can be added here', { description: 'MP4, MOV, WebM and M4V work.' })
    if (paths && !videos!.length) return false
    setAdding(true)
    const added = await attempt(() => api('parts.upload', { paths: videos, partId: part?.id }), 'Not added')
    setAdding(false)
    return !!added
  }
  const shown = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return (library?.parts ?? []).filter((p) => (!category || p.category === category) && words.every((w) => `${p.name} ${p.category}`.toLowerCase().includes(w)))
  }, [library, query, category])

  if (!library) return failed ? <Empty icon={CircleAlert} title="Your parts could not be loaded" action={<Button icon={RotateCcw} onClick={() => void load()}>Try again</Button>} /> : <Spinner label="Loading parts" />
  const { parts, uploads, categories } = library
  const upload = uploads.find((u) => u.id === reviewing), listed = part ? uploads.filter((u) => u.partId === part.id) : uploads
  const references = listed.length > 0 && <ul className="rounded-lg border border-line">{listed.map((u) => <UploadRow key={u.id} upload={u} onReview={() => setReviewing(u.id)} />)}</ul>
  const boxes = <>
    {upload && upload.source && <PartReview key={upload.id} upload={upload} parts={parts} categories={categories} onClose={() => setReviewing(null)} />}
    <VideoPicker open={choosing} onClose={() => setChoosing(false)} onAdd={add} onComputer={() => void add().then((added) => { if (added) setChoosing(false) })} />
  </>
  if (part) return <><PartDetail key={part.id} part={part} library={library} references={references} adding={adding} onAdd={() => setChoosing(true)} onBack={back} />{boxes}</>

  const tabs = [...categories, ...(parts.some((p) => p.category === UNCATEGORISED) ? [UNCATEGORISED] : [])]
  const addButton = <Button variant="primary" icon={Plus} busy={adding} onClick={() => setChoosing(true)}>Add references</Button>
  return (
    <div className={cx('flex min-h-full flex-col rounded-[inherit]', over && 'bg-accent-soft outline-2 -outline-offset-2 outline-accent')} data-testid="parts"
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) }}
      onDrop={(e) => { e.preventDefault(); setOver(false); void add(droppedPaths(e.dataTransfer.files)) }}>
      <QueueStrip library={library} />
      {!parts.length && !uploads.length ? (
        <Empty big icon={Blend} title="Teach Made Studio an animation" action={addButton}>Add a few videos that do it well, keep the moments you like, and use it in any video.</Empty>
      ) : (
        <div className="flex flex-col gap-5 p-5">
          <div className="flex items-start gap-4">
            <div role="group" aria-label="Category" className="flex min-h-7 min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1">
              {['', ...tabs].map((c) => {
                const n = c ? parts.filter((p) => p.category === c).length : parts.length
                return <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)} className={cx('h-6 rounded-sm text-xs font-medium transition-colors duration-100', category === c ? 'text-fg' : 'text-fg-3 hover:text-fg-2')}>{c || 'All'} <span className="font-normal text-fg-3 tnum">{n || ''}</span></button>
              })}
              <Menu align="start" trigger={<button type="button" aria-label="Category options" className="inline-flex size-6.5 items-center justify-center rounded-md text-fg-3 hover:bg-hover hover:text-fg"><Ellipsis size={15} /></button>} items={[
                { label: 'Add a category', icon: Plus, onSelect: () => setNaming('add') },
                ...(category && category !== UNCATEGORISED ? [
                  { label: `Rename ${category}`, icon: Pencil, onSelect: () => setNaming('rename') },
                  { label: `Delete ${category}`, icon: Trash2, danger: true, onSelect: () => void attempt(async () => { await api('parts.categories', { from: category, to: null }); setCategory(''); toast(`${category} deleted`, { description: `Its parts are kept under ${UNCATEGORISED}.` }) }) }
                ] : [])
              ]} />
            </div>
            {addButton}
          </div>
          {references && (
            <section aria-label="References">
              <h2 className="label mb-1.5">References</h2>
              {references}
            </section>
          )}
          {shown.length ? <ul aria-label="Parts" className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-4">{shown.map((p) => <Tile key={p.id} part={p} onOpen={() => setView(p.id)} />)}</ul>
            : parts.length ? <p className="py-10 text-center text-xs text-fg-3">{query.trim() ? `No parts match “${query.trim()}”.` : `No parts in ${category} yet.`}</p>
              : <p className="py-10 text-center text-xs text-fg-3">Your parts appear here once you keep some animations.</p>}
        </div>
      )}
      {boxes}
      <NameDialog open={naming !== null} title={naming === 'rename' ? 'Rename category' : 'Add a category'} action={naming === 'rename' ? 'Rename' : 'Add'} start={{ name: naming === 'rename' ? category : '' }} onClose={() => setNaming(null)}
        onSave={async (name) => { const next = await attempt(() => api('parts.categories', { from: naming === 'rename' ? category : null, to: name }), 'Not saved'); if (next) setCategory(name); return !!next }} />
    </div>
  )
}
