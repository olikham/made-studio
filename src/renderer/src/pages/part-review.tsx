/** Choosing animations from one split video: a grid of clips to pick from, and a full-size view to trim one. */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKey, type PointerEvent as ReactPointer } from 'react'
import { Dialog as BaseDialog } from '@base-ui/react/dialog'
import { toast } from 'sonner'
import { ArrowLeft, Check, ChevronDown, ChevronLeft, ChevronRight, Combine, Pause, Play, Plus, X } from 'lucide-react'
import { animationChoices, MAX_PIECE, MIN_PIECE, nameFor, type PartView, type Piece, type UploadView } from '@shared/parts'
import { api, attempt, cx } from '../lib'
import { Button, IconButton, Menu, type MenuEntry } from '../ui'
import { PickerFrame, Rows, Tile } from '../workspace/reference-picker'
import { at, calm, count, NameDialog } from './parts-ui'

/** What is chosen so far, so closing this and coming back loses nothing. */
const marked = new Map<string, ReadonlySet<string>>()
const THUMBS = 12
type Edge = 'start' | 'end'

/** Stills from the video, taken one at a time by a second, hidden player. */
function useStills(src: string, times: number[], height: number): (string | null)[] {
  const key = times.map((t) => t.toFixed(2)).join(), [shots, setShots] = useState<{ key: string; list: (string | null)[] }>({ key: '', list: [] })
  useEffect(() => {
    let live = true
    setShots((s) => ({ key, list: times.map((_, i) => s.list.length === times.length ? s.list[i] : null) }))
    const video = document.createElement('video'), canvas = document.createElement('canvas')
    video.crossOrigin = 'anonymous'; video.muted = true; video.preload = 'auto'; video.src = src
    const seek = (t: number) => new Promise<void>((done) => { video.onseeked = () => done(); video.currentTime = t })
    video.onloadeddata = async () => {
      canvas.height = height; canvas.width = Math.max(1, Math.round((height * video.videoWidth) / video.videoHeight))
      for (let i = 0; i < times.length && live; i++) {
        await seek(times[i])
        if (!live) return
        canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height)
        const shot = canvas.toDataURL('image/jpeg', 0.75)
        setShots((s) => ({ key, list: s.list.map((x, n) => n === i ? shot : x) }))
      }
    }
    return () => { live = false; video.removeAttribute('src'); video.load() }
  }, [src, key, height])
  return shots.list
}

/** Keeps a player inside one stretch. Done by hand, because a video can only loop from end to end. */
function useLoop(range: { start: number; end: number }, fps: number, onTime?: (t: number) => void) {
  const video = useRef<HTMLVideoElement>(null), now = useRef({ range, onTime })
  now.current = { range, onTime }
  useEffect(() => {
    let raf = 0
    const tick = () => {
      const v = video.current, { start, end } = now.current.range
      if (v) { if (!v.paused && (v.currentTime >= end - 0.5 / fps || v.currentTime < start - 0.1 || v.ended)) { v.currentTime = start; void v.play().catch(() => null) } now.current.onTime?.(v.currentTime) }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [fps])
  return video
}

/** A still that plays its own stretch of the video while pointed at. */
function Clip({ src, still, piece, fps, playing }: { src: string; still: string | null; piece: Piece; fps: number; playing: boolean }) {
  return <>
    {still && <img src={still} alt="" draggable={false} className="absolute inset-0 size-full object-cover" />}
    {playing && <Playing src={src} piece={piece} fps={fps} />}
  </>
}
function Playing({ src, piece, fps }: { src: string; piece: Piece; fps: number }) {
  const video = useLoop(piece, fps)
  return <video ref={video} src={`${src}#t=${piece.start}`} autoPlay muted playsInline className="absolute inset-0 size-full object-cover" />
}

/** The animation's name. Press it to use another. */
function Name({ piece, pieces, parts, categories, onChange, className }: { piece: Piece; pieces: Piece[]; parts: PartView[]; categories: string[]; onChange: (patch: Partial<Piece>) => Promise<boolean>; className?: string }) {
  const [typing, setTyping] = useState(false), name = parts.find((p) => p.id === piece.partId)?.name ?? piece.newPart?.name ?? 'Name it'
  const items: MenuEntry[] = [{ label: 'Type a name…', icon: Plus, onSelect: () => setTyping(true) }]
  for (const group of animationChoices(piece, pieces, parts, categories)) items.push('separator', ...group.choices.map((c) => ({ label: c.name, icon: c.chosen ? Check : undefined, onSelect: () => { if (!c.chosen) void onChange(c.patch) } })))
  return <>
    <Menu align="start" items={items} trigger={
      <button type="button" aria-label={`Name: ${name}`} className={cx('flex h-6 max-w-full min-w-0 items-center gap-1 rounded-sm text-fg-2 transition-colors duration-100 hover:text-fg', className)}>
        <span className="truncate">{name}</span><ChevronDown size={12} className="shrink-0 text-fg-3" />
      </button>
    } />
    <NameDialog open={typing} title="Name this animation" action="Save" start={{ name: piece.newPart?.name ?? '' }} onClose={() => setTyping(false)} onSave={(typed) => onChange(nameFor(typed, piece, pieces, parts, categories))} />
  </>
}

/** The animation on its filmstrip, with a handle at each end. Arrow keys on a handle move it by one frame. */
function Trimmer({ piece, upload, view, onTrim, onDone }: { piece: Piece; upload: UploadView; view: { from: number; to: number }; onTrim: (edge: Edge, time: number) => void; onDone: () => void }) {
  const box = useRef<HTMLDivElement>(null), span = view.to - view.from
  const shots = useStills(upload.source!, useMemo(() => Array.from({ length: THUMBS }, (_, i) => view.from + ((i + 0.5) / THUMBS) * span), [view.from, span]), 80)
  const place = (t: number) => `${Math.min(100, Math.max(0, ((t - view.from) / span) * 100))}%`
  const drag = (edge: Edge) => ({
    onPointerDown: (e: ReactPointer) => { e.currentTarget.setPointerCapture(e.pointerId) },
    onPointerMove: (e: ReactPointer) => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
      const r = box.current!.getBoundingClientRect()
      onTrim(edge, view.from + Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * span)
    },
    onPointerUp: onDone
  })
  const keys = (edge: Edge) => (e: ReactKey) => {
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
    if (!step) return
    e.preventDefault(); e.stopPropagation()
    onTrim(edge, piece[edge] + (step * (e.shiftKey ? 10 : 1)) / upload.fps)
  }
  return (
    <div ref={box} className="relative h-14 touch-none select-none" data-testid="trimmer">
      <div className="absolute inset-0 flex overflow-hidden rounded-md bg-stage">{shots.map((s, i) => <span key={i} className="h-full min-w-0 flex-1 bg-cover bg-center" style={s ? { backgroundImage: `url(${s})` } : undefined} />)}</div>
      <div className="absolute inset-y-0 left-0 rounded-l-md bg-[oklch(0_0_0/65%)]" style={{ width: place(piece.start) }} />
      <div className="absolute inset-y-0 right-0 rounded-r-md bg-[oklch(0_0_0/65%)]" style={{ left: place(piece.end) }} />
      <div className="pointer-events-none absolute inset-y-0 border-y-2 border-accent" style={{ left: place(piece.start), width: `calc(${place(piece.end)} - ${place(piece.start)})` }} />
      {(['start', 'end'] as const).map((edge) => (
        <div key={edge} role="slider" tabIndex={0} aria-label={edge === 'start' ? 'Start of this animation' : 'End of this animation'} aria-valuemin={0} aria-valuemax={upload.duration} aria-valuenow={Math.round(piece[edge] * 100) / 100} aria-valuetext={at(piece[edge])}
          {...drag(edge)} onKeyDown={keys(edge)}
          className={cx('absolute inset-y-0 flex w-3.5 cursor-ew-resize items-center justify-center bg-accent', edge === 'start' ? '-translate-x-full rounded-l-md' : 'rounded-r-md')} style={{ left: place(piece[edge]) }}>
          <span className="h-4 w-0.5 rounded-full bg-on-accent/70" />
        </div>
      ))}
    </div>
  )
}

interface ReviewProps { upload: UploadView; parts: PartView[]; categories: string[]; onClose: () => void }
interface FullProps extends Omit<ReviewProps, 'onClose'> {
  pieces: Piece[]; /** Null shows the whole video, to add an animation from it. */ id: string | null; chosen: ReadonlySet<string>
  onToggle: (id: string) => void; onEdit: (id: string, patch: Partial<Piece>) => Promise<boolean>; onGo: (id: string) => void; onBack: () => void
}

/** One animation at full size, with its ends to trim. */
function Full({ upload, parts, categories, pieces, id, chosen, onToggle, onEdit, onGo, onBack }: FullProps) {
  const [trim, setTrim] = useState<{ id: string; start: number; end: number } | null>(null), [playing, setPlaying] = useState(!calm()), [now, setNow] = useState(0)
  const saved = pieces.find((p) => p.id === id), piece = saved && (trim?.id === saved.id ? { ...saved, ...trim } : saved), index = pieces.findIndex((p) => p.id === id)
  const video = useLoop(piece ?? { start: 0, end: upload.duration }, upload.fps, setNow), box = useRef<HTMLDivElement>(null)
  const go = (time: number) => { if (video.current) video.current.currentTime = time }
  useEffect(() => box.current?.focus(), [])
  useEffect(() => { go(piece?.start ?? 0) }, [id])
  useEffect(() => { const v = video.current; if (v) { if (playing) void v.play().catch(() => null); else v.pause() } }, [playing, id])

  // ---- Trimming. Shown at once, saved when the hand stops.
  const pending = useRef<{ id: string; start: number; end: number } | null>(null), saving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const flush = useCallback(() => {
    clearTimeout(saving.current)
    const t = pending.current
    pending.current = null
    if (t) return attempt(() => api('parts.piece', { id: upload.id, pieceId: t.id, patch: { start: t.start, end: t.end } }), 'Not trimmed').then((next) => {
      // It stays on show until the list has it too, or the handle would jump back for a moment.
      const got = next?.pieces.find((p) => p.id === t.id)
      setTrim((x) => x !== t ? x : got ? { id: t.id, start: got.start, end: got.end } : null)
    })
    return Promise.resolve(undefined)
  }, [upload.id])
  useEffect(() => () => void flush(), [flush])
  useEffect(() => { if (trim && !pending.current && saved?.id === trim.id && saved.start === trim.start && saved.end === trim.end) setTrim(null) }, [trim, saved])
  const trimTo = (edge: Edge, time: number) => {
    if (!piece) return
    const snap = Math.round(time * upload.fps) / upload.fps, last = Math.floor(upload.duration * upload.fps) / upload.fps
    const next = edge === 'start' ? { id: piece.id, start: Math.min(Math.max(0, piece.end - MAX_PIECE, snap), piece.end - MIN_PIECE), end: piece.end } : { id: piece.id, start: piece.start, end: Math.max(Math.min(last, piece.start + MAX_PIECE, snap), piece.start + MIN_PIECE) }
    setTrim(next); pending.current = next
    // Show the frame being chosen: the first one, or the run up to the last.
    go(edge === 'start' ? next.start : Math.max(next.start, next.end - 0.4))
    clearTimeout(saving.current); saving.current = setTimeout(() => void flush(), 500)
  }
  // The strip shows a little either side, and only moves when another clip is shown or this one outgrows it.
  const view = useMemo(() => { if (!saved) return null; const pad = Math.max(0.75, (saved.end - saved.start) * 0.35); return { from: Math.max(0, saved.start - pad), to: Math.min(upload.duration, saved.end + pad) } }, [saved?.id, saved && Math.round(saved.start * 4), saved && Math.round(saved.end * 4), upload.duration])

  const step = (by: number) => { if (pieces.length) { void flush(); onGo(pieces[(index + by + pieces.length) % pieces.length].id) } }
  const join = async () => { if (!piece) return; await flush(); await attempt(() => api('parts.pieceJoin', { id: upload.id, pieceId: piece.id }), 'Not joined'); setTrim(null) }
  const add = async () => {
    const start = Math.max(0, Math.min(now, upload.duration - MIN_PIECE)), before = new Set(upload.pieces.map((p) => p.id))
    const next = await attempt(() => api('parts.pieceAdd', { id: upload.id, start, duration: Math.min(2, upload.duration - start) }), 'Not added'), made = next?.pieces.find((p) => !before.has(p.id))
    if (made) { onToggle(made.id); onGo(made.id) }
  }
  const on = !!piece && chosen.has(piece.id)
  return (
    <div ref={box} tabIndex={-1} role="group" aria-label={piece?.what ?? 'The whole video'} data-testid="animation-view" className="absolute inset-0 z-10 flex flex-col rounded-[inherit] bg-panel outline-none"
      onKeyDown={(e) => {
        const el = e.target as HTMLElement
        if (e.ctrlKey || e.metaKey || e.altKey || el.closest('input, [role=menu], [role=dialog] [role=dialog]')) return
        if (e.key === ' ' && !el.closest('button')) { e.preventDefault(); setPlaying((p) => !p) }
        if (piece && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); step(e.key === 'ArrowRight' ? 1 : -1) }
      }}>
      <div className="grid h-14 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 border-b border-line px-4">
        <Button variant="ghost" icon={ArrowLeft} onClick={onBack} className="justify-self-start">All animations</Button>
        {piece ? <Name piece={piece} pieces={pieces} parts={parts} categories={categories} onChange={(patch) => onEdit(piece.id, patch)} className="text-sm font-medium !text-fg" /> : <span className="text-sm font-medium">Find the start, then add it</span>}
        {piece ? <Button variant={on ? 'secondary' : 'primary'} icon={on ? Check : undefined} aria-pressed={on} onClick={() => onToggle(piece.id)} className="justify-self-end">{on ? 'Chosen' : 'Choose this'}</Button>
          : <Button variant="primary" icon={Plus} onClick={() => void add()} className="justify-self-end">Add from here</Button>}
      </div>
      <div className="flex min-h-0 flex-1 items-center gap-2 bg-stage p-3">
        {piece && <IconButton label="Previous animation" keys="←" icon={ChevronLeft} onClick={() => step(-1)} />}
        <div className="relative h-full min-w-0 flex-1"><video ref={video} src={upload.source!} muted playsInline preload="auto" onLoadedMetadata={() => go(piece?.start ?? 0)} onClick={() => setPlaying((p) => !p)} className="absolute inset-0 size-full object-contain" /></div>
        {piece && <IconButton label="Next animation" keys="→" icon={ChevronRight} onClick={() => step(1)} />}
      </div>
      <div className="flex shrink-0 items-center gap-3 border-t border-line px-4 py-3">
        <IconButton label={playing ? 'Pause' : 'Play'} keys="Space" icon={playing ? Pause : Play} onClick={() => setPlaying((p) => !p)} />
        <div className="min-w-0 flex-1 px-3.5">
          {piece && view ? <Trimmer piece={piece} upload={upload} view={view} onTrim={trimTo} onDone={() => void flush()} />
            : <input type="range" aria-label="Place in the video" min={0} max={upload.duration} step={1 / upload.fps} value={now} onChange={(e) => { setPlaying(false); go(Number(e.target.value)) }} className="block w-full accent-(--accent)" />}
        </div>
        <span className="tnum w-12 shrink-0 text-right text-xs text-fg-3">{at(piece ? piece.end - piece.start : now)}</span>
        {piece && index < pieces.length - 1 && <IconButton label="Join with the next one" icon={Combine} onClick={() => void join()} />}
      </div>
    </div>
  )
}

export function PartReview({ upload, parts, categories, onClose }: ReviewProps) {
  const pieces = useMemo(() => upload.pieces.filter((p) => p.state !== 'accepted'), [upload.pieces])
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => marked.get(upload.id) ?? new Set()), [busy, setBusy] = useState(false)
  /** The one at full size; `whole` is the whole video. */
  const [full, setFull] = useState<string | 'whole' | null>(pieces.length ? null : 'whole')
  const stills = useStills(upload.source!, useMemo(() => pieces.map((p) => p.start + (p.end - p.start) * 0.6), [pieces]), 400)
  const target = parts.find((p) => p.id === upload.partId), picked = pieces.filter((p) => chosen.has(p.id))
  useEffect(() => { marked.set(upload.id, chosen) }, [chosen, upload.id])
  const toggle = (id: string) => setChosen((c) => { const next = new Set(c); if (!next.delete(id)) next.add(id); return next })
  const edit = async (id: string, patch: Partial<Piece>) => (await attempt(() => api('parts.piece', { id: upload.id, pieceId: id, patch }), 'Not changed')) !== undefined
  const keep = async () => {
    setBusy(true)
    const into = await attempt(() => api('parts.accept', { id: upload.id, ids: picked.map((p) => p.id) }), 'Not kept')
    setBusy(false)
    if (!into) return
    marked.delete(upload.id)
    toast.success(`${count(picked.length, 'animation')} kept`, { description: 'Press Learn when you are ready.' })
    onClose()
  }
  const back = full && pieces.length ? () => setFull(null) : onClose
  // One just added is not in the list for a moment; the whole video stays up until it is.
  const fullId = !full ? undefined : pieces.some((p) => p.id === full) ? full : null

  return (
    // Escape steps back from a full-size view first, then closes.
    <PickerFrame open testId="animation-picker" onEscape={back}>
      <div className="flex h-full min-h-0 flex-col rounded-[inherit]">
        <header className="flex h-14 shrink-0 items-center gap-4 border-b border-line px-5">
          <BaseDialog.Title className="min-w-0 flex-1 truncate text-lg font-semibold tracking-[-0.01em]">{target ? `Add to ${target.name}` : upload.name}</BaseDialog.Title>
          <Button icon={Plus} onClick={() => setFull('whole')}>Add one</Button>
          <IconButton label="Close" icon={X} onClick={onClose} />
        </header>
        <div className="min-h-0 flex-1 overflow-auto p-5">
          <Rows label="Animations">{pieces.map((p, i) => (
            <Tile key={p.id} height={190} item={{ key: p.id, name: p.what, kind: 'video', url: null, thumbUrl: null, width: upload.width, height: upload.height, duration: null, tags: [], refName: null, path: null, inLibrary: false }}
              on={chosen.has(p.id)} onToggle={() => toggle(p.id)} onView={() => setFull(p.id)}
              media={(playing) => <Clip src={upload.source!} still={stills[i] ?? null} piece={p} fps={upload.fps} playing={playing && !full && !calm()} />}
              caption={<Name piece={p} pieces={pieces} parts={parts} categories={categories} onChange={(patch) => edit(p.id, patch)} className="mt-1 text-xs" />} />
          ))}</Rows>
        </div>
        <footer className="flex h-14 shrink-0 items-center gap-3 border-t border-line px-5">
          <p className="tnum text-xs text-fg-2" role="status">{picked.length ? `${picked.length} chosen` : 'None chosen'}</p>
          <span className="flex-1" />
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" size="lg" busy={busy} disabled={!picked.length} onClick={() => void keep()}>{picked.length ? `Keep ${count(picked.length, 'animation')}` : 'Choose animations'}</Button>
        </footer>
        {fullId !== undefined && <Full upload={upload} parts={parts} categories={categories} pieces={pieces} id={fullId} chosen={chosen} onToggle={toggle} onEdit={edit} onGo={setFull} onBack={back} />}
      </div>
    </PickerFrame>
  )
}
