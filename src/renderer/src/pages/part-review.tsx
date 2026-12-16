/** Going through one reference: watch each piece on a loop, trim it, say which part it teaches, keep or skip it. */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKey, type PointerEvent as ReactPointer } from 'react'
import { toast } from 'sonner'
import { ArrowLeft, Check, ChevronDown, Combine, Pause, Play, Plus, X } from 'lucide-react'
import { animationChoices, MAX_PIECE, MIN_PIECE, UNCATEGORISED, type PartView, type Piece, type UploadView } from '@shared/parts'
import { api, attempt, cx } from '../lib'
import { Button, IconButton, Kbd, Menu } from '../ui'
import { at, calm, count, NameDialog } from './parts-ui'

/** Pieces marked to keep, so leaving the screen and coming back loses nothing. */
const marked = new Map<string, Set<string>>()
const THUMBS = 12
type Edge = 'start' | 'end'

/** Small pictures along a stretch of the video, taken one at a time from a second, hidden player. */
function useFilmstrip(src: string, from: number, to: number): (string | null)[] {
  const [shots, setShots] = useState<(string | null)[]>(() => Array(THUMBS).fill(null))
  useEffect(() => {
    let live = true
    setShots(Array(THUMBS).fill(null))
    const video = document.createElement('video'), canvas = document.createElement('canvas')
    video.crossOrigin = 'anonymous'; video.muted = true; video.preload = 'auto'; video.src = src
    const seek = (t: number) => new Promise<void>((done) => { video.onseeked = () => done(); video.currentTime = t })
    video.onloadeddata = async () => {
      canvas.height = 80; canvas.width = Math.max(1, Math.round((80 * video.videoWidth) / video.videoHeight))
      for (let i = 0; i < THUMBS && live; i++) {
        await seek(from + ((i + 0.5) / THUMBS) * (to - from))
        if (!live) return
        canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height)
        const shot = canvas.toDataURL('image/jpeg', 0.7)
        setShots((s) => s.map((x, n) => n === i ? shot : x))
      }
    }
    return () => { live = false; video.removeAttribute('src'); video.load() }
  }, [src, from, to])
  return shots
}

/** The piece on its filmstrip, with a handle at each end. Arrow keys on a handle move it by one frame. */
function Trimmer({ piece, upload, view, onTrim, onDone }: { piece: Piece; upload: UploadView; view: { from: number; to: number }; onTrim: (edge: Edge, time: number) => void; onDone: () => void }) {
  const box = useRef<HTMLDivElement>(null), shots = useFilmstrip(upload.source!, view.from, view.to), span = view.to - view.from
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
        <div key={edge} role="slider" tabIndex={0} aria-label={edge === 'start' ? 'Start of this piece' : 'End of this piece'} aria-valuemin={0} aria-valuemax={upload.duration} aria-valuenow={Math.round(piece[edge] * 100) / 100} aria-valuetext={at(piece[edge])}
          {...drag(edge)} onKeyDown={keys(edge)}
          className={cx('absolute inset-y-0 flex w-3.5 cursor-ew-resize items-center justify-center bg-accent', edge === 'start' ? '-translate-x-full rounded-l-md' : 'rounded-r-md')} style={{ left: place(piece[edge]) }}>
          <span className="h-4 w-0.5 rounded-full bg-on-accent/70" />
        </div>
      ))}
    </div>
  )
}

/** Says which animation a piece is, and so which part it teaches. Starts on what Claude thinks it is. */
function AnimationPicker({ piece, pieces, parts, categories, onOpen, onChange }: { piece: Piece; pieces: Piece[]; parts: PartView[]; categories: string[]; /** Puts this piece on the player, so it is the one being named. */ onOpen: () => void; onChange: (patch: Partial<Piece>) => Promise<boolean> }) {
  const [naming, setNaming] = useState(false), saved = parts.find((p) => p.id === piece.partId)
  const label = saved?.name ?? piece.newPart?.name ?? 'Choose an animation'
  return (
    <div className="mt-2">
      <span aria-hidden className="text-2xs text-fg-3">What animation is this?</span>
      <Menu align="start" trigger={
        <button type="button" onClick={onOpen} aria-label={`What animation is this? ${label}`} className="mt-1 flex h-7 w-full min-w-0 items-center gap-2 rounded-sm border border-line bg-field px-2.5 text-left text-fg transition-colors duration-100 hover:border-line-strong">
          <span className="min-w-0 flex-1 truncate">{label}</span>{!saved && piece.newPart && <span className="shrink-0 text-2xs text-fg-3">New</span>}<ChevronDown size={13} className="shrink-0 text-fg-3" />
        </button>
      } items={[
        { label: 'Type a name…', icon: Plus, onSelect: () => setNaming(true) },
        ...animationChoices(piece, pieces, parts, categories).flatMap((g) => [{ heading: g.title }, ...g.choices.map((c) => ({ label: c.name, hint: c.category, icon: c.chosen ? Check : undefined, onSelect: () => { if (!c.chosen) void onChange(c.patch) } }))])
      ]} />
      <NameDialog open={naming} title="Name this animation" action="Use this name" categories={categories} start={{ name: piece.newPart?.name ?? '', category: piece.newPart?.category ?? saved?.category ?? categories[0] ?? UNCATEGORISED }} onClose={() => setNaming(false)}
        onSave={(name, category) => onChange({ newPart: { name, category } })} />
    </div>
  )
}

export function PartReview({ upload, parts, categories, onBack }: { upload: UploadView; parts: PartView[]; categories: string[]; onBack: () => void }) {
  const pieces = useMemo(() => upload.pieces.filter((p) => p.state !== 'accepted'), [upload.pieces])
  const [chosen, setChosen] = useState(() => (pieces.find((p) => p.state === 'open') ?? pieces[0])?.id ?? '')
  const [kept, setKept] = useState(() => marked.get(upload.id) ?? new Set<string>())
  const [trim, setTrim] = useState<{ id: string; start: number; end: number } | null>(null)
  /** Watching the whole reference instead of one piece. */
  const [whole, setWhole] = useState(pieces.length === 0), [playing, setPlaying] = useState(!calm()), [busy, setBusy] = useState(false), [now, setNow] = useState(0)
  const video = useRef<HTMLVideoElement>(null), saving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), root = useRef<HTMLDivElement>(null)
  const saved = pieces.find((p) => p.id === chosen), piece = saved && (trim?.id === saved.id ? { ...saved, ...trim } : saved)
  const keptOpen = pieces.filter((p) => p.state === 'open' && kept.has(p.id))

  useEffect(() => { root.current?.focus() }, [])
  useEffect(() => { marked.set(upload.id, kept) }, [kept, upload.id])
  // A piece that was joined or removed elsewhere hands over to the nearest one left.
  useEffect(() => { if (!saved && pieces.length) setChosen(pieces[0].id) }, [saved, pieces])

  // ---- Playing. The loop is kept by hand, because a video can only loop from end to end.
  const loop = useRef({ start: 0, end: 0 })
  loop.current = !whole && piece ? { start: piece.start, end: piece.end } : { start: 0, end: upload.duration }
  useEffect(() => {
    let raf = 0
    const tick = () => {
      const v = video.current, { start, end } = loop.current
      if (v) { if (!v.paused && (v.currentTime >= end - 0.5 / upload.fps || v.currentTime < start - 0.1 || v.ended)) { v.currentTime = start; void v.play().catch(() => null) } setNow(v.currentTime) }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [upload.fps])
  useEffect(() => { const v = video.current; if (v) { if (playing) void v.play().catch(() => null); else v.pause() } }, [playing, whole, chosen])
  const go = (time: number) => { if (video.current) video.current.currentTime = time }
  const select = (id: string) => { flush(); setWhole(false); setChosen(id); const p = pieces.find((x) => x.id === id); if (p) go(p.start) }
  const step = (by: number) => { const i = pieces.findIndex((p) => p.id === chosen), next = pieces[i + by]; if (next) select(next.id) }

  // ---- Trimming. Shown at once, saved when the hand stops.
  const pending = useRef<{ id: string; start: number; end: number } | null>(null)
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
    setWhole(false); setTrim(next); pending.current = next
    // Show the frame being chosen: the first one, or the run up to the last.
    go(edge === 'start' ? next.start : Math.max(next.start, next.end - 0.4))
    clearTimeout(saving.current); saving.current = setTimeout(() => void flush(), 500)
  }
  // The strip shows a little either side, and only moves when another piece is chosen or the piece outgrows it.
  const view = useMemo(() => { if (!saved) return null; const pad = Math.max(0.75, (saved.end - saved.start) * 0.35); return { from: Math.max(0, saved.start - pad), to: Math.min(upload.duration, saved.end + pad) } }, [saved?.id, saved && Math.round(saved.start * 4), saved && Math.round(saved.end * 4), upload.duration])

  // ---- Deciding
  const edit = async (id: string, patch: Partial<Piece>) => { await flush(); return (await attempt(() => api('parts.piece', { id: upload.id, pieceId: id, patch }), 'Not changed')) !== undefined }
  const mark = (id: string, keep: boolean) => setKept((s) => { const next = new Set(s); if (keep) next.add(id); else next.delete(id); return next })
  const onward = (id: string) => { const i = pieces.findIndex((p) => p.id === id), next = [...pieces.slice(i + 1), ...pieces.slice(0, i)].find((p) => p.state === 'open' && !kept.has(p.id)); if (next) select(next.id) }
  const keep = (p: Piece) => { if (kept.has(p.id) && p.state === 'open') return mark(p.id, false); if (p.state === 'rejected') void edit(p.id, { state: 'open' }); mark(p.id, true); onward(p.id) }
  const skip = (p: Piece) => { mark(p.id, false); void edit(p.id, { state: p.state === 'rejected' ? 'open' : 'rejected' }); if (p.state !== 'rejected') onward(p.id) }
  const join = async (p: Piece) => { await flush(); await attempt(() => api('parts.pieceJoin', { id: upload.id, pieceId: p.id }), 'Not joined'); setTrim(null) }
  const addPiece = async () => {
    await flush()
    const start = Math.max(0, Math.min(whole || !piece ? now : piece.end, upload.duration - MIN_PIECE)), before = new Set(upload.pieces.map((p) => p.id))
    const next = await attempt(() => api('parts.pieceAdd', { id: upload.id, start, duration: Math.min(2, upload.duration - start) }), 'Not added')
    const made = next?.pieces.find((p) => !before.has(p.id))
    if (made) { setWhole(false); setChosen(made.id); go(made.start) }
  }
  const accept = async () => {
    setBusy(true)
    await flush()
    const into = await attempt(() => api('parts.accept', { id: upload.id, ids: keptOpen.map((p) => p.id) }), 'Not kept')
    setBusy(false)
    if (!into) return
    marked.delete(upload.id); setKept(new Set())
    toast.success(`${count(keptOpen.length, 'piece')} kept`, { description: `Claude is learning ${into.map((p) => p.name).join(', ')}.` })
    if (pieces.every((p) => p.state !== 'open' || keptOpen.includes(p))) onBack()
  }

  const onKey = (e: ReactKey) => {
    const el = e.target as HTMLElement
    if (e.ctrlKey || e.metaKey || e.altKey || el.closest('input, textarea, [role=menu], [role=dialog]')) return
    const key = e.key.toLowerCase(), act = (work: () => void) => { e.preventDefault(); work() }
    if (key === 'escape') return act(onBack)
    if (key === ' ' && !el.closest('button')) return act(() => setPlaying((p) => !p))
    if (key === 'arrowdown') return act(() => step(1))
    if (key === 'arrowup') return act(() => step(-1))
    if (!piece) return
    if (key === 'k') act(() => keep(piece))
    if (key === 's') act(() => skip(piece))
    if (key === 'j') act(() => void join(piece))
    if (key === 'arrowleft' || key === 'arrowright') act(() => { const edge = e.shiftKey ? 'start' : 'end'; trimTo(edge, piece[edge] + (key === 'arrowleft' ? -1 : 1) / upload.fps) })
  }

  return (
    <div ref={root} tabIndex={-1} onKeyDown={onKey} data-testid="part-review" className="flex h-full min-h-[430px] flex-col outline-none">
      <header className="flex items-center gap-3 border-b border-line px-5 py-3">
        <IconButton label="Back to all parts" keys="Esc" icon={ArrowLeft} onClick={onBack} />
        <div className="min-w-0 flex-1"><h2 className="truncate text-base font-semibold tracking-[-0.01em]">{upload.name}</h2><p className="text-xs text-fg-3">Say what animation each piece is, keep the ones you like, then press the button on the right.</p></div>
        <Button variant="primary" busy={busy} disabled={!keptOpen.length} onClick={() => void accept()}>{keptOpen.length ? `Keep ${count(keptOpen.length, 'piece')}` : 'Keep pieces'}</Button>
      </header>
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col gap-3 p-5">
          <div className="relative min-h-0 flex-1 overflow-hidden rounded-lg bg-stage">
            <video ref={video} src={upload.source!} muted playsInline preload="auto" aria-label={whole ? upload.name : piece?.what} onLoadedMetadata={() => go(loop.current.start)} onClick={() => setPlaying((p) => !p)} className="absolute inset-0 size-full object-contain" />
          </div>
          <div className="flex items-center gap-2">
            <IconButton label={playing ? 'Pause' : 'Play'} keys="Space" icon={playing ? Pause : Play} onClick={() => setPlaying((p) => !p)} />
            <span className="w-24 shrink-0 font-mono text-xs text-fg-2 tnum">{at(now)} / {at(upload.duration)}</span>
            {/* The whole reference: press a piece to choose it, or a gap to watch from there. */}
            <div className="relative h-5 min-w-0 flex-1 rounded-sm bg-field" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); flush(); setWhole(true); go(((e.clientX - r.left) / r.width) * upload.duration) }}>
              {pieces.map((p) => (
                <button key={p.id} type="button" tabIndex={-1} aria-label={`${at(p.start)} to ${at(p.end)}, ${p.what}`} onClick={(e) => { e.stopPropagation(); select(p.id) }}
                  className={cx('absolute inset-y-0.5 rounded-sm border border-panel', p.id === chosen && !whole ? 'bg-accent' : kept.has(p.id) && p.state === 'open' ? 'bg-fg-2' : p.state === 'rejected' ? 'bg-hover' : 'bg-fg-4')} style={{ left: `${(p.start / upload.duration) * 100}%`, width: `${((p.end - p.start) / upload.duration) * 100}%` }} />
              ))}
              <span aria-hidden className="pointer-events-none absolute inset-y-0 w-px bg-fg" style={{ left: `${(now / upload.duration) * 100}%` }} />
            </div>
            <Button size="sm" icon={Plus} onClick={() => void addPiece()}>Add a piece</Button>
          </div>
          {piece && view && !whole ? (
            <>
              <div className="px-3.5"><Trimmer piece={piece} upload={upload} view={view} onTrim={trimTo} onDone={() => void flush()} /></div>
              <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-fg-3">
                {[['K', 'Keep'], ['S', 'Skip'], ['J', 'Join with next'], ['← →', 'Move the end one frame'], ['Shift ← →', 'Move the start'], ['↑ ↓', 'Change piece']].map(([k, what]) => <span key={k} className="inline-flex items-center gap-1.5"><Kbd>{k}</Kbd>{what}</span>)}
              </p>
            </>
          ) : <p className="text-xs text-fg-3">{pieces.length ? 'Watching the whole reference. Add a piece from here, or choose one to go back to it.' : 'Claude found no separate animations. Play to a moment you like, then add a piece.'}</p>}
        </div>
        <ul aria-label="Pieces" className="w-[340px] shrink-0 overflow-auto border-l border-line max-[1200px]:w-[300px]">
          {pieces.map((p) => {
            const on = p.id === chosen && !whole, isKept = p.state === 'open' && kept.has(p.id), skipped = p.state === 'rejected', t = trim?.id === p.id ? trim : p
            return (
              <li key={p.id} data-testid="piece" data-state={isKept ? 'kept' : skipped ? 'skipped' : 'open'} className={cx('border-b border-line px-4 py-3', on && 'bg-hover')}>
                <button type="button" aria-current={on || undefined} onClick={() => select(p.id)} className={cx('block w-full rounded-sm text-left', skipped && 'opacity-55')}>
                  <span className="block font-mono text-2xs text-fg-3 tnum">{at(t.start)} to {at(t.end)}</span>
                  <span className={cx('mt-0.5 block', on ? 'font-medium' : 'line-clamp-2 text-fg-2')}>{p.what}</span>
                </button>
                {!skipped && <AnimationPicker piece={p} pieces={pieces} parts={parts} categories={categories} onOpen={() => { if (!on) select(p.id) }} onChange={(patch) => edit(p.id, patch)} />}
                <div className="mt-2 flex items-center gap-1.5">
                  <Button size="sm" variant={isKept ? 'primary' : 'secondary'} icon={Check} aria-pressed={isKept} onClick={() => keep(p)}>{isKept ? 'Keeping' : 'Keep'}</Button>
                  <Button size="sm" variant="ghost" icon={X} aria-pressed={skipped} onClick={() => skip(p)}>{skipped ? 'Skipped' : 'Skip'}</Button>
                  <span className="flex-1" />
                  {on && p !== pieces.at(-1) && <IconButton label="Join with next" keys="J" icon={Combine} onClick={() => void join(p)} />}
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
