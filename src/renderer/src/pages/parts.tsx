/**
 * Parts: animations learnt from several examples the user chose. References come in here, are reviewed
 * piece by piece, and what is kept is learnt in the background, each step by the editor chosen for it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Blend, CircleAlert, Ellipsis, Film, LoaderCircle, Pause, Pencil, Play, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { canLearn, level, toRebuild, UNCATEGORISED, type PartsLibrary, type PartView, type StuckEditor, type UploadView } from '@shared/parts'
import { ActionEditor, EditorPicker, useActionEditor, useConsent, useEditorName } from '../editors'
import { api, attempt, cx, useApp } from '../lib'
import { Button, Empty, IconButton, Menu, Spinner } from '../ui'
import { droppedPaths } from './actions'
import { PartDetail } from './part-detail'
import { PartReview } from './part-review'
import { VideoPicker } from './video-picker'
import { calm, count, LearnButton, NameDialog } from './parts-ui'

const VIDEO = /\.(mp4|mov|webm|m4v)$/i

/** The library as it is on disk now, read again whenever something changes. */
export function useParts() {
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

const remaining = (examples: number, parts: number) => examples ? `${count(examples, 'example')} waiting` : parts ? `${count(parts, 'part')} to learn` : ''
const strip = 'flex min-h-11 shrink-0 items-center gap-2.5 border-b border-line px-5 py-1.5 text-xs'

/** An editor that cannot go on, and the parts that wait for it. They move to another only when the user says so here. */
function StuckRow({ stuck, parts }: { stuck: StuckEditor; parts: PartView[] }) {
  const editors = useApp((s) => s.editors) ?? [], name = useEditorName(stuck.editorId), { allow, dialog } = useConsent()
  const [to, setTo] = useState(stuck.editorId), [busy, setBusy] = useState(false), next = editors.find((e) => e.id === to)
  const clock = stuck.resumeAt && new Date(stuck.resumeAt)
  const when = clock && `${clock.toDateString() === new Date().toDateString() ? '' : `${clock.toLocaleDateString('en-GB', { weekday: 'long' })} `}${clock.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
  const go = async () => { if (!next || !(await allow(next.provider))) return; setBusy(true); await attempt(() => api('parts.carryOn', { from: stuck.editorId, editorId: next.id })); setBusy(false) }
  return (
    <div role="status" data-testid="parts-stuck" className={strip}>
      <CircleAlert size={13} className="shrink-0 text-warn" />
      <span className="min-w-0 flex-1 font-medium">{stuck.reason === 'limit' ? `${name}’s limit is reached. ${when ? `Carries on at ${when}, or choose another editor.` : 'Carry on once it has reset, or choose another editor.'}` : stuck.message || `${name} could not be asked.`}</span>
      <span className="shrink-0 text-fg-3 tnum">{remaining(parts.reduce((n, p) => n + toRebuild(p).length, 0), parts.length)}</span>
      <EditorPicker compact action="the waiting parts" value={to} onChange={setTo} />
      <Button size="sm" icon={Play} busy={busy} disabled={!next?.signedIn} onClick={() => void go()}>Carry on</Button>
      {dialog}
    </div>
  )
}

/** What is being worked on, what waits, and the way to stop or carry on. */
function QueueStrip({ library }: { library: PartsLibrary }) {
  const { parts, queue, progress } = library, [busy, setBusy] = useState(false), name = useEditorName(progress?.editorId)
  const held = queue.stuck.map((stuck) => ({ stuck, parts: parts.filter((p) => p.learnAt && p.editorId === stuck.editorId) })).filter((h) => h.parts.length)
  const free = parts.filter((p) => p.learnAt && !held.some((h) => h.stuck.editorId === p.editorId))
  const waiting = free.reduce((n, p) => n + toRebuild(p).length, 0), toLearn = free.filter((p) => p.id !== (progress?.exampleId ? '' : progress?.partId)).length
  const part = parts.find((p) => p.id === progress?.partId), example = part?.examples.find((e) => e.id === progress?.exampleId)
  const left = remaining(waiting, toLearn)
  const doing = progress?.phase === 'measuring' ? 'Measuring' : progress?.phase === 'learning' ? 'Learning' : progress?.phase === 'samples' ? `Making sample ${progress.round} of` : 'Rebuilding'
  const text = queue.paused ? progress ? 'Stopping' : 'Paused' : `${doing} ${example?.what ?? part?.name ?? ''}`
  const turn = async (channel: 'parts.pause' | 'parts.resume') => { setBusy(true); await attempt(() => api(channel)); setBusy(false) }
  return <>
    {(progress || (queue.paused && left)) && (
      <div role="status" data-testid="parts-queue" className={strip}>
        {queue.paused ? <Pause size={13} className="shrink-0 text-fg-3" /> : <LoaderCircle size={13} className="spin shrink-0 text-accent" />}
        <span className="truncate font-medium">{text}</span>
        {!queue.paused && <span className="hidden truncate text-fg-3 lg:block">{[name, progress?.detail && `${progress.detail}${progress.phase !== 'samples' && progress.round > 1 ? `, correction ${progress.round - 1} of 3` : ''}`].filter(Boolean).join(' · ')}</span>}
        <span className="flex-1" />
        {left && <span className="shrink-0 text-fg-3 tnum">{left}</span>}
        {queue.paused
          ? <Button size="sm" icon={Play} busy={busy} onClick={() => void turn('parts.resume')}>Carry on</Button>
          : <Button size="sm" icon={Pause} busy={busy} onClick={() => void turn('parts.pause')}>Pause</Button>}
      </div>
    )}
    {held.map((h) => <StuckRow key={h.stuck.editorId} stuck={h.stuck} parts={h.parts} />)}
  </>
}

function UploadRow({ upload, onReview }: { upload: UploadView; onReview: () => void }) {
  const open = upload.pieces.filter((p) => p.state === 'open').length, name = useEditorName(upload.editorId), split = useActionEditor('split')
  const again = async () => { const editorId = await split.start(); if (editorId) await attempt(() => api('parts.uploadRetry', { id: upload.id, editorId })) }
  return (
    <li data-testid="upload-row" className="flex min-h-11 items-center gap-3 border-b border-line px-3 py-2 last:border-0">
      {upload.status === 'reading' ? <LoaderCircle size={14} className="spin shrink-0 text-accent" /> : upload.status === 'failed' ? <CircleAlert size={14} className="shrink-0 text-warn" /> : <Film size={14} className="shrink-0 text-fg-3" />}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium" title={upload.name}>{upload.name}</span>
        <span className={cx('block text-xs text-fg-3', upload.status !== 'failed' && 'truncate')}>
          {upload.status === 'reading' ? `${name} is finding the separate animations` : upload.status === 'failed' ? upload.error || 'It could not be read.' : open ? count(open, 'animation') : 'Nothing left to choose'}
        </span>
      </span>
      {upload.status === 'review' && <Button variant="primary" size="sm" onClick={onReview}>Choose</Button>}
      {upload.status === 'failed' && <><ActionEditor choice={split} /><Button size="sm" icon={RotateCcw} disabled={!split.ready} onClick={() => void again()}>Try again</Button></>}
      {upload.status === 'failed' && upload.source && <Button size="sm" onClick={onReview}>Choose them myself</Button>}
      <IconButton label={`Remove ${upload.name}`} icon={Trash2} onClick={() => void attempt(() => api('parts.uploadRemove', { id: upload.id }), 'Not removed')} />
    </li>
  )
}

export function Parts({ query }: { query: string }) {
  const { library, failed, load } = useParts()
  const [view, setView] = useState<string | null>(() => { const id = sessionStorage.getItem('open-part'); sessionStorage.removeItem('open-part'); return id }), [reviewing, setReviewing] = useState<string | null>(null)
  const [category, setCategory] = useState(''), [naming, setNaming] = useState<'add' | 'rename' | null>(null), [over, setOver] = useState(false), [adding, setAdding] = useState(false), [choosing, setChoosing] = useState(false)
  const split = useActionEditor('split'), learn = useActionEditor('learn')
  const back = useCallback(() => setView(null), []), part = library?.parts.find((p) => p.id === view)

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
    if (!split.ready) return void toast.error('Choose an editor to split with first', { description: 'It has to be signed in.' })
    void split.start().then((editorId) => { if (editorId) void add(editorId, paths) })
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
    <VideoPicker open={choosing} onClose={() => setChoosing(false)} onAdd={add} onComputer={(editorId) => void add(editorId).then((added) => { if (added) setChoosing(false) })} />
  </>
  if (part) return <><PartDetail key={part.id} part={part} library={library} references={references} adding={adding} onAdd={() => setChoosing(true)} onBack={back} />{boxes}</>

  const tabs = [...categories, ...(parts.some((p) => p.category === UNCATEGORISED) ? [UNCATEGORISED] : [])]
  const addButton = <Button variant="primary" icon={Plus} busy={adding} onClick={() => setChoosing(true)}>Add references</Button>
  return (
    <div className={cx('flex min-h-full flex-col rounded-[inherit]', over && 'bg-accent-soft outline-2 -outline-offset-2 outline-accent')} data-testid="parts"
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) }}
      onDrop={(e) => { e.preventDefault(); setOver(false); drop(droppedPaths(e.dataTransfer.files)) }}>
      <QueueStrip library={library} />
      {!parts.length && !uploads.length ? (
        <Empty big icon={Blend} title="Teach Made Studio an animation" action={<div className="flex flex-col items-center gap-3">{addButton}<ActionEditor choice={split} label="Split with" /></div>} />
      ) : (
        <div className="flex flex-col gap-5 p-5">
          <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
            <div role="group" aria-label="Category" className="flex min-h-7 min-w-64 flex-1 flex-wrap items-center gap-x-4 gap-y-1">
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
            <ActionEditor choice={split} label="Split with" />
            <ActionEditor choice={learn} label="Learn with" />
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
