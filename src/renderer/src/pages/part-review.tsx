/** Choosing animations from one split video: each clip plays large, to keep or skip. */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKey, type PointerEvent as ReactPointer } from 'react'
import { Dialog as BaseDialog } from '@base-ui/react/dialog'
import { ArrowLeft, Check, ChevronDown, Combine, Pause, Play, Plus, Scissors, X } from 'lucide-react'
import { animationChoices, MAX_PIECE, MIN_PIECE, nameFor, type PartView, type Piece, type PieceGroup, type UploadView } from '@shared/parts'
import { api, attempt, cx } from '../lib'
import { Button, IconButton, Menu, type MenuEntry } from '../ui'
import { PickerFrame } from '../workspace/reference-picker'
import { PartSort } from './part-sort'
import { at, calm, NameDialog } from './parts-ui'

type Choice = 'keep' | 'skip'
/** What has been decided so far, so closing this, or the app, loses nothing. */
const saved = (id: string) => `teach:${id}`
function decided(upload: UploadView): Record<string, Choice> {
  let kept: Record<string, Choice> = {}
  try { kept = JSON.parse(localStorage.getItem(saved(upload.id)) ?? '{}') } catch { /* Starts again. */ }
  return { ...Object.fromEntries(upload.pieces.filter((p) => p.state === 'rejected').map((p) => [p.id, 'skip' as const])), ...kept }
}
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

/** A group's name. Press it to use another, which every clip in it takes. */
function Name({ group, pieces, parts, categories, onChange }: { group: PieceGroup; pieces: Piece[]; parts: PartView[]; categories: string[]; onChange: (patch: Partial<Piece>) => void }) {
  const [typing, setTyping] = useState(false), piece = group.pieces[0]
  const items: MenuEntry[] = [{ label: 'Type a name…', icon: Plus, onSelect: () => setTyping(true) }]
  for (const g of animationChoices(piece, pieces, parts, categories)) items.push('separator', ...g.choices.map((c) => ({ label: c.name, icon: c.chosen ? Check : undefined, onSelect: () => { if (!c.chosen) onChange(c.patch) } })))
  return <>
    <Menu align="start" items={items} trigger={
      <button type="button" aria-label={`Name: ${group.name}`} className="flex h-6 max-w-full min-w-0 items-center gap-1 rounded-sm font-medium transition-colors duration-100 hover:text-accent">
        <span className="truncate">{group.name}</span><ChevronDown size={12} className="shrink-0 text-fg-3" />
      </button>
    } />
    <NameDialog open={typing} title="Name" action="Save" start={{ name: group.part ? '' : group.name }} onClose={() => setTyping(false)} onSave={async (typed) => { onChange(nameFor(typed, piece, pieces, parts, categories)); return true }} />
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

const WHOLE = 'whole'
/** Big and round, beside the picture: the two things there are to decide. */
function Choose({ label, keys, icon: Icon, on, main, onClick }: { label: string; keys?: string; icon: typeof Check; on?: boolean; main?: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} aria-pressed={on} aria-keyshortcuts={keys} title={keys && `${label} (${keys})`} onClick={onClick} className="group/choose flex w-24 shrink-0 flex-col items-center gap-3 rounded-2xl py-3 outline-offset-2">
      <span className={cx('flex size-[76px] items-center justify-center rounded-full transition-[transform,box-shadow,border-color] duration-200 ease-out-strong group-hover/choose:scale-110 group-active/choose:scale-95',
        main ? 'bg-accent text-on-accent shadow-[0_18px_50px_-14px_var(--accent)]' : 'border border-line-strong group-hover/choose:border-fg-3', on && 'shadow-[0_0_0_4px_var(--panel),0_0_0_6px_var(--accent)]')}><Icon size={30} strokeWidth={2} /></span>
      <span className="text-sm font-medium">{label}</span>
    </button>
  )
}

/** One video's clips, one at a time: keep it or skip it. Then the kept ones are sorted. */
export function PartReview({ upload, parts, categories, onClose }: { upload: UploadView; parts: PartView[]; categories: string[]; onClose: () => void }) {
  // A group changed here shows at once, before it is on disk.
  const [moved, setMoved] = useState<Record<string, Partial<Piece>>>({}), moving = useRef<Promise<unknown>>(Promise.resolve())
  const pieces = useMemo(() => upload.pieces.filter((p) => p.state !== 'accepted').map((p) => ({ ...p, ...moved[p.id] })), [upload.pieces, moved])
  const [choices, setChoices] = useState(() => decided(upload)), kept = pieces.filter((p) => choices[p.id] === 'keep'), open = pieces.filter((p) => !choices[p.id])
  const [stage, setStage] = useState<'choose' | 'sort'>(!open.length && kept.length ? 'sort' : 'choose'), [shown, setShown] = useState(() => (open[0] ?? pieces[0])?.id ?? WHOLE)
  const [trimming, setTrimming] = useState(false), [playing, setPlaying] = useState(!calm()), [now, setNow] = useState(0), [busy, setBusy] = useState(false), [hover, setHover] = useState('')
  const [trim, setTrim] = useState<{ id: string; start: number; end: number } | null>(null)
  const stills = useStills(upload.source!, useMemo(() => pieces.map((p) => p.start + (p.end - p.start) * 0.6), [pieces]), 320)
  // One just added is not in the list for a moment; the whole video stays up until it is.
  const was = pieces.find((p) => p.id === shown), piece = was && (trim?.id === was.id ? { ...was, ...trim } : was), index = was ? pieces.indexOf(was) : -1
  const video = useLoop(piece ?? { start: 0, end: upload.duration }, upload.fps, piece ? undefined : setNow), strip = useRef<HTMLUListElement>(null)
  const seek = (time: number) => { if (video.current) video.current.currentTime = time }
  useEffect(() => { localStorage.setItem(saved(upload.id), JSON.stringify(choices)) }, [choices, upload.id])
  useEffect(() => { seek(piece?.start ?? 0); strip.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: calm() ? 'auto' : 'smooth' }) }, [piece?.id, stage])
  useEffect(() => { const v = video.current; if (v) { if (playing) void v.play().catch(() => null); else v.pause() } }, [playing, piece?.id, stage])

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
  useEffect(() => { if (trim && !pending.current && was?.id === trim.id && was.start === trim.start && was.end === trim.end) setTrim(null) }, [trim, was])
  const trimTo = (edge: Edge, time: number) => {
    if (!piece) return
    const snap = Math.round(time * upload.fps) / upload.fps, last = Math.floor(upload.duration * upload.fps) / upload.fps
    const next = edge === 'start' ? { id: piece.id, start: Math.min(Math.max(0, piece.end - MAX_PIECE, snap), piece.end - MIN_PIECE), end: piece.end } : { id: piece.id, start: piece.start, end: Math.max(Math.min(last, piece.start + MAX_PIECE, snap), piece.start + MIN_PIECE) }
    setTrim(next); pending.current = next
    // Show the frame being chosen: the first one, or the run up to the last.
    seek(edge === 'start' ? next.start : Math.max(next.start, next.end - 0.4))
    clearTimeout(saving.current); saving.current = setTimeout(() => void flush(), 500)
  }
  // The strip shows a little either side, and only moves when another clip is shown or this one outgrows it.
  const view = useMemo(() => { if (!was) return null; const pad = Math.max(0.75, (was.end - was.start) * 0.35); return { from: Math.max(0, was.start - pad), to: Math.min(upload.duration, was.end + pad) } }, [was?.id, was && Math.round(was.start * 4), was && Math.round(was.end * 4), upload.duration])

  // ---- Deciding
  const go = (id: string) => { void flush(); setShown(id) }
  const step = (by: number) => { if (pieces.length) go(pieces[(index + by + pieces.length) % pieces.length].id) }
  const choose = (choice: Choice) => {
    if (!piece) return
    const next = { ...choices, [piece.id]: choice }, left = [...pieces.slice(index + 1), ...pieces.slice(0, index)].find((p) => !next[p.id])
    setChoices(next); setTrimming(false)
    if (left) go(left.id)
    else if (pieces.some((p) => next[p.id] === 'keep')) { void flush(); setStage('sort') }
  }
  const join = async () => { if (!piece) return; await flush(); await attempt(() => api('parts.pieceJoin', { id: upload.id, pieceId: piece.id }), 'Not joined'); setTrim(null) }
  const add = async () => {
    const start = Math.max(0, Math.min(now, upload.duration - MIN_PIECE)), before = new Set(upload.pieces.map((p) => p.id))
    const next = await attempt(() => api('parts.pieceAdd', { id: upload.id, start, duration: Math.min(2, upload.duration - start) }), 'Not added'), made = next?.pieces.find((p) => !before.has(p.id))
    if (made) { setTrimming(true); setPlaying(!calm()); setShown(made.id) }
  }
  const move = (ids: string[], patch: Partial<Piece>) => {
    const full = patch.partId ? { partId: patch.partId, newPart: null } : { partId: null, newPart: patch.newPart ?? null }
    setMoved((m) => ({ ...m, ...Object.fromEntries(ids.map((id) => [id, full])) }))
    const send = full.partId ? { partId: full.partId } : { newPart: full.newPart }
    moving.current = moving.current.then(async () => {
      for (const id of ids) if (!(await attempt(() => api('parts.piece', { id: upload.id, pieceId: id, patch: send }), 'Not moved'))) setMoved(({ [id]: _gone, ...rest }) => rest)
    })
  }
  /** Skipped ones are set aside, kept ones become examples, and any not decided stay for next time. */
  const finish = async (learnWith: string | null) => {
    setBusy(true); await flush(); await moving.current
    const into = await attempt(async () => {
      for (const p of pieces) if (choices[p.id] === 'skip' && p.state !== 'rejected') await api('parts.piece', { id: upload.id, pieceId: p.id, patch: { state: 'rejected' } })
      return api('parts.accept', { id: upload.id, ids: kept.map((p) => p.id) })
    }, 'Not kept')
    setBusy(false)
    if (!into) return
    localStorage.removeItem(saved(upload.id))
    onClose()
    if (learnWith) for (const p of into) await attempt(() => api('parts.learn', { id: p.id, on: true, editorId: learnWith }), 'Not started')
  }
  const back = stage === 'sort' ? () => setStage('choose') : trimming ? () => { void flush(); setTrimming(false) } : !piece && pieces.length ? () => go(pieces[0].id) : onClose
  const clip = (p: Piece, play: boolean) => <Clip src={upload.source!} still={stills[pieces.findIndex((x) => x.id === p.id)] ?? null} piece={p} fps={upload.fps} playing={play && !calm()} />

  if (stage === 'sort' && kept.length) return (
    <PickerFrame open testId="animation-picker" onEscape={back}>
      <BaseDialog.Title className="sr-only">Sort {upload.name}</BaseDialog.Title>
      <PartSort pieces={pieces} kept={kept} parts={parts} categories={categories} clip={clip} onMove={move} onBack={back} onClose={onClose} onDone={finish}
        name={(group) => <Name group={group} pieces={pieces} parts={parts} categories={categories} onChange={(patch) => move(group.pieces.map((p) => p.id), patch)} />} />
    </PickerFrame>
  )
  const ratio = upload.width && upload.height ? upload.width / upload.height : 16 / 9
  return (
    // Escape steps back first, then closes.
    <PickerFrame open testId="animation-picker" onEscape={back}>
      <div className="flex h-full min-h-0 flex-col rounded-[inherit]" onKeyDown={(e) => {
        const el = e.target as HTMLElement, key = e.key.toLowerCase()
        if (e.ctrlKey || e.metaKey || e.altKey || el.closest('input')) return
        if (key === ' ' && !el.closest('button')) { e.preventDefault(); setPlaying((p) => !p) }
        if (!piece) return
        if (key === 'k') choose('keep')
        else if (key === 's') choose('skip')
        else if (key === 'arrowleft' || key === 'arrowright') { e.preventDefault(); step(key === 'arrowright' ? 1 : -1) }
      }}>
        <header className="flex h-14 shrink-0 items-center gap-3 px-4">
          <BaseDialog.Title data-own className="min-w-0 flex-1 truncate pl-1 text-xs font-normal text-fg-3">{upload.name}</BaseDialog.Title>
          {pieces.length > 0 && (kept.length > 0 || !open.length) && <Button variant={open.length ? 'secondary' : 'primary'} busy={busy} onClick={() => { if (kept.length) { void flush(); setStage('sort') } else void finish(null) }}>{kept.length ? 'Next' : 'Done'}</Button>}
          <IconButton label="Close" icon={X} onClick={onClose} />
        </header>
        <div className="flex min-h-0 flex-1 items-center justify-center gap-[clamp(8px,3vw,56px)] px-6">
          {piece ? <Choose label="Skip" keys="S" icon={X} on={choices[piece.id] === 'skip'} onClick={() => choose('skip')} /> : pieces.length ? <Choose label="Back" icon={ArrowLeft} onClick={back} /> : <span className="w-24" />}
          <div data-testid="animation-view" role="group" aria-label={piece?.what ?? 'The whole video'} className="[container-type:size] relative h-full min-w-0 flex-1">
            <video ref={video} src={upload.source!} muted playsInline preload="auto" autoPlay={playing} onLoadedMetadata={() => seek(piece?.start ?? 0)} onClick={() => setPlaying((p) => !p)}
              className="absolute inset-0 m-auto rounded-2xl bg-stage shadow-[0_40px_120px_-40px_oklch(0_0_0/80%)]" style={{ aspectRatio: ratio, width: `min(100cqw, ${100 * ratio}cqh)`, height: 'auto' }} />
          </div>
          {piece ? <Choose main label="Keep" keys="K" icon={Check} on={choices[piece.id] === 'keep'} onClick={() => choose('keep')} /> : <Choose main label="Add" icon={Plus} onClick={() => void add()} />}
        </div>
        <footer className="flex h-32 shrink-0 items-center gap-3 px-5">
          <IconButton label={playing ? 'Pause' : 'Play'} keys="Space" icon={playing ? Pause : Play} onClick={() => setPlaying((p) => !p)} />
          {piece && view && trimming ? <>
            <div className="min-w-0 flex-1 px-3.5"><Trimmer piece={piece} upload={upload} view={view} onTrim={trimTo} onDone={() => void flush()} /></div>
            <span className="tnum w-12 shrink-0 text-right text-xs text-fg-3">{at(piece.end - piece.start)}</span>
            {index < pieces.length - 1 && <IconButton label="Join with the next one" icon={Combine} onClick={() => void join()} />}
            <IconButton label="Done trimming" icon={Check} onClick={back} />
          </> : piece ? <>
            <ul ref={strip} aria-label="Animations" className="no-scrollbar mx-auto flex min-w-0 gap-3 overflow-x-auto px-1.5 py-2">
              {pieces.map((p, i) => {
                const on = p.id === piece.id, choice = choices[p.id]
                return (
                  <li key={p.id} data-piece={p.what} data-choice={choice ?? 'open'} className="shrink-0" onPointerEnter={() => setHover(p.id)} onPointerLeave={() => setHover('')}>
                    <button type="button" aria-label={`${i + 1}: ${p.what}${choice ? `, ${choice === 'keep' ? 'kept' : 'skipped'}` : ''}`} aria-current={on || undefined} onClick={() => go(p.id)}
                      className={cx('relative block h-[86px] overflow-hidden rounded-xl bg-stage transition-[opacity,box-shadow] duration-200', on ? 'shadow-[0_0_0_2px_var(--panel),0_0_0_4px_var(--accent)]' : choice === 'skip' && 'opacity-30 hover:opacity-80')} style={{ aspectRatio: Math.min(2, Math.max(0.56, ratio)) }}>
                      {clip(p, hover === p.id && !on)}
                      {choice === 'keep' && <span aria-hidden className="appear absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-accent text-on-accent"><Check size={12} strokeWidth={3} /></span>}
                    </button>
                  </li>
                )
              })}
              <li className="shrink-0"><button type="button" aria-label="Add one by hand" title="Add one by hand" onClick={() => go(WHOLE)} className="flex h-[86px] w-16 items-center justify-center rounded-xl border border-dashed border-line-strong text-fg-3 transition-colors duration-150 hover:border-accent hover:text-accent"><Plus size={18} /></button></li>
            </ul>
            <IconButton label="Trim" icon={Scissors} onClick={() => setTrimming(true)} />
          </> : <>
            <input type="range" aria-label="Place in the video" min={0} max={upload.duration} step={1 / upload.fps} value={now} onChange={(e) => { setPlaying(false); seek(Number(e.target.value)) }} className="block min-w-0 flex-1 accent-(--accent)" />
            <span className="tnum w-12 shrink-0 text-right text-xs text-fg-3">{at(now)}</span>
          </>}
        </footer>
      </div>
    </PickerFrame>
  )
}
