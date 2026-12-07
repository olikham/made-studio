import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { AudioLines, Bookmark, BookmarkPlus, Check, Ellipsis, ChevronLeft, ChevronRight, CircleHelp, Lock, MessageSquare, Pause, Play, Repeat, Scissors, SkipBack, RotateCcw, Scan, TextSelect, Trash2, Wand2, X, ZoomIn, ZoomOut, Zap } from 'lucide-react'
import { quickEdits } from '@shared/quick-edits'
import type { Project, TimelineClip } from '@shared/types'
import { keyLabel } from '@shared/shortcuts'
import { dragResult, lanesOf, snapTargets, timingChange } from '@shared/timeline-edit'
import { ago, api, attempt, cx, timecode, useShortcuts } from '../lib'
import { Button, ContextMenu, Dialog, Empty, IconButton, Menu, Segmented, Select, Spinner, Tip } from '../ui'
import { Storyboard } from './storyboard'
import { QaPanel } from './qa'
import { addMarker, compose, player, seek, setRate, step, toggle, useWork } from './store'

const COLOR: Record<string, string> = { graphics: 'var(--track-graphics)', video: 'var(--track-video)', audio: 'var(--track-audio)', captions: 'var(--track-captions)' }
const LABEL_WIDTH = 108

function Wave({ clip }: { clip: TimelineClip }) {
  const projectId = useWork((s) => s.projectId)
  const [peaks, setPeaks] = useState<number[]>([])
  useEffect(() => {
    if (clip.src && !/^[a-z]+:/i.test(clip.src)) void api('assets.peaks', { projectId, src: clip.src }).then(setPeaks, () => setPeaks([]))
  }, [clip.src, projectId])
  if (!peaks.length) return null
  return (
    <svg aria-hidden viewBox={`0 0 ${peaks.length} 100`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full opacity-45">
      <path d={peaks.map((p, i) => `M${i + 0.5} ${50 - p * 46}V${50 + p * 46 + 0.5}`).join('')} stroke="var(--fg)" strokeWidth="0.8" fill="none" />
    </svg>
  )
}

type Edge = { start: number; end: number }

/** Show the timeline and fit the selected range (or clip) to its width. Shift+Z, the playback menu and the command menu. */
export function zoomToSelection() {
  window.dispatchEvent(new CustomEvent('studio:dock', { detail: 'timeline' }))
  setTimeout(() => window.dispatchEvent(new Event('studio:zoom-selection')), 0)
}

/** Clips narrower than this show no label; their tooltip names them. */
const MIN_LABEL_WIDTH = 28

function Tracks({ fps, zoom, setZoom }: { fps: number; zoom: number; setZoom: (zoom: number) => void }) {
  const { timeline, timelineError, markers, beats, range, duration, projectId, busy } = useWork()
  // A clip being dragged or nudged shows where it will land until the new timeline arrives.
  const [moving, setMoving] = useState<({ id: string } & Edge) | null>(null)
  const dragged = useRef(false)
  const nudge = useRef<{ clip: TimelineClip; dt: number; timer: ReturnType<typeof setTimeout> } | null>(null)
  useEffect(() => setMoving(null), [timeline])
  const [width, setWidth] = useState(800)
  const [selected, setSelected] = useState<string | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLDivElement>(null)
  const total = Math.max(duration || timeline?.duration || 1, 0.1)
  const lane = Math.max(200, width - LABEL_WIDTH - 12) * zoom
  const x = (t: number) => (t / total) * lane

  useEffect(() => {
    const observer = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    if (scroller.current) observer.observe(scroller.current)
    return () => observer.disconnect()
  }, [!!timeline])

  // Zoom to selection: fit the range, or else the selected clip, with a little room either side.
  const pendingScroll = useRef<number | null>(null)
  useEffect(() => {
    const on = () => {
      const clip = timeline?.tracks.flatMap((t) => t.clips).find((c) => c.id === selected)
      const span = range ?? (clip ? [clip.start, Math.min(clip.end, total)] as const : null)
      if (!span || span[1] - span[0] <= 0) { toast('Select a clip or a range first', { description: 'Click a clip, or Shift-drag the ruler, then zoom.' }); return }
      const room = (span[1] - span[0]) * 0.08
      const next = Math.min(40, Math.max(1, total / (span[1] - span[0] + room * 2)))
      pendingScroll.current = Math.max(0, span[0] - room)
      setZoom(next)
    }
    window.addEventListener('studio:zoom-selection', on)
    return () => window.removeEventListener('studio:zoom-selection', on)
  })
  useLayoutEffect(() => {
    if (pendingScroll.current === null || !scroller.current) return
    scroller.current.scrollLeft = x(pendingScroll.current)
    pendingScroll.current = null
  }, [zoom])

  // The playhead moves outside React so playback never re-renders the timeline.
  useEffect(() => {
    let frame = 0
    const draw = () => {
      const t = player.current && useWork.getState().ready && !player.current.paused ? player.current.currentTime : useWork.getState().time
      if (head.current) head.current.style.transform = `translateX(${(t / total) * lane}px)`
    }
    const loop = () => { draw(); frame = useWork.getState().playing ? requestAnimationFrame(loop) : 0 }
    const unsubscribe = useWork.subscribe(() => { if (!frame) loop() })
    loop()
    return () => { unsubscribe(); cancelAnimationFrame(frame) }
  }, [lane, total, !!timeline])

  if (!timeline) {
    return timelineError
      ? <Empty icon={AudioLines} title="The timeline could not be read" action={<Button onClick={() => void useWork.getState().refresh()}>Try again</Button>}>{timelineError}</Empty>
      : <Spinner label="Reading the timeline" />
  }

  const interval = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120].find((s) => x(s) >= 62) ?? 300
  const ticks = Array.from({ length: Math.floor(total / interval) + 1 }, (_, i) => i * interval)

  const scrub = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const element = e.currentTarget
    const at = (clientX: number) => Math.min(total, Math.max(0, ((clientX - element.getBoundingClientRect().left) / lane) * total))
    const start = at(e.clientX)
    const selecting = e.shiftKey
    element.setPointerCapture(e.pointerId)
    if (!selecting) seek(start)
    const move = (m: PointerEvent) => {
      const now = at(m.clientX)
      if (selecting) useWork.setState({ range: Math.abs(now - start) > 0.02 ? [Math.min(start, now), Math.max(start, now)] : null })
      else seek(now)
    }
    const up = () => { element.removeEventListener('pointermove', move); element.removeEventListener('pointerup', up) }
    element.addEventListener('pointermove', move)
    element.addEventListener('pointerup', up)
  }
  const pick = (clip: TimelineClip) => {
    if (dragged.current) { dragged.current = false; return }
    setSelected(clip.id); seek(clip.start)
  }

  const commit = async (clip: TimelineClip, next: Edge) => {
    const change = timingChange(clip, next)
    if (change.start === undefined && change.duration === undefined) return setMoving(null)
    const label = change.start === undefined
      ? `Trimmed ${clip.label} to ${(next.end - next.start).toFixed(2)}s`
      : `Moved ${clip.label} to ${timecode(next.start)}`
    const result = await attempt(() => api('timeline.edit', { projectId, file: clip.file, elementId: clip.elementId!, ...change, label }), 'Timing not changed')
    if (!result) return setMoving(null)
    toast.success(label, {
      description: 'Animations inside the clip keep their own timing.',
      action: { label: 'Undo', onClick: () => void attempt(() => api('checkpoints.restore', { projectId, sha: result.before }), 'Undo failed') }
    })
  }

  const snapPoints = (clip: TimelineClip) => snapTargets({
    total, time: useWork.getState().time, markers: markers.map((m) => m.time), range,
    clips: timeline.tracks.flatMap((t) => t.clips), skip: clip.id, beats: beats?.beats ?? []
  })

  const grab = (e: React.PointerEvent<HTMLButtonElement>, clip: TimelineClip) => {
    if (!clip.editable || e.button !== 0 || busy) return
    const element = e.currentTarget
    const mode = e.clientX > element.getBoundingClientRect().right - 7 ? 'trim' : 'move'
    const x0 = e.clientX
    const points = snapPoints(clip)
    let last: Edge | null = null
    element.setPointerCapture(e.pointerId)
    const move = (m: PointerEvent) => {
      const dx = m.clientX - x0
      if (!last && Math.abs(dx) < 3) return
      // Alt turns snapping off; positions still land on whole frames.
      last = dragResult(clip, mode, (dx / lane) * total, { points, threshold: (6 / lane) * total, fps, snap: !m.altKey })
      setMoving({ id: clip.id, ...last })
    }
    const up = () => {
      element.removeEventListener('pointermove', move)
      element.removeEventListener('pointerup', up)
      element.removeEventListener('pointercancel', up)
      if (last) { dragged.current = true; void commit(clip, last) }
    }
    element.addEventListener('pointermove', move)
    element.addEventListener('pointerup', up)
    element.addEventListener('pointercancel', up)
  }

  /** Right-click: the edits a professional asks for most, aimed at this clip's time range. */
  const MOMENT = quickEdits({ moment: true, built: true, music: false, speech: false, footage: false })
  const clipMenu = (clip: TimelineClip) => {
    const span: [number, number] = [clip.start, Math.min(clip.end, total)]
    const ask = (id: string) => { const q = MOMENT.find((m) => m.id === id)!; setSelected(clip.id); compose(q.text, { role: q.role, range: span }) }
    return [
      { label: 'Tighten this clip', icon: Scissors, onSelect: () => ask('m-tighten') },
      { label: 'Make it hit harder', icon: Zap, onSelect: () => ask('m-punch') },
      ...(clip.kind === 'video' || clip.tag === 'video' || clip.tag === 'img' ? [{ label: 'Find a better shot', icon: Wand2, onSelect: () => ask('m-shot') }] : []),
      ...(clip.kind === 'audio' ? [] : [{ label: 'Fix readability', icon: TextSelect, onSelect: () => ask('m-read') }]),
      { label: 'Remove this clip', icon: Trash2, danger: true, onSelect: () => ask('m-remove') },
      'separator' as const,
      { label: 'Ask the editor about this clip', icon: MessageSquare, onSelect: () => { setSelected(clip.id); compose('', { range: span }) } },
      { label: 'Select its time range', icon: Check, onSelect: () => useWork.setState({ range: span }) }
    ]
  }

  /** Alt+Left/Right moves the focused clip a frame (Shift: ten); a pause of half a second saves it. */
  const nudgeKey = (e: React.KeyboardEvent<HTMLButtonElement>, clip: TimelineClip) => {
    if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || !clip.editable || busy) return
    e.preventDefault()
    e.stopPropagation()
    const base = nudge.current?.clip.id === clip.id ? nudge.current : null
    if (base) clearTimeout(base.timer)
    const dt = (base?.dt ?? 0) + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1) / fps
    const next = dragResult(clip, 'move', dt, { points: [], threshold: 0, fps, snap: false })
    setMoving({ id: clip.id, ...next })
    nudge.current = { clip, dt, timer: setTimeout(() => { nudge.current = null; void commit(clip, next) }, 500) }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={scroller} className="relative min-h-0 flex-1 overflow-auto" data-testid="timeline">
        <div className="relative" style={{ width: LABEL_WIDTH + lane + 12 }}>
          <div className="sticky top-0 z-20 flex h-7 border-b border-line bg-panel">
            {/* The corner holds the how-to, instead of a line of small print under every edit. */}
            <div className="sticky left-0 z-10 flex shrink-0 items-center bg-panel px-2.5" style={{ width: LABEL_WIDTH }}>
              <Tip label={busy ? 'Timing is locked while the project is busy.' : 'Right-click a clip for quick edits. Drag a clip to move it, drag its right edge to trim. Alt+←/→ nudges a frame; hold Alt while dragging to skip snapping. Shift-drag the ruler to select a range. Ctrl+Z undoes.'} side="top">
                <button type="button" aria-label="How to edit timing" className="flex items-center gap-1 text-2xs text-fg-4 hover:text-fg-2">{busy ? <Lock size={12} /> : <CircleHelp size={12} />}{busy ? 'Locked' : ''}</button>
              </Tip>
            </div>
            <div className="relative h-full cursor-ew-resize" style={{ width: lane }} onPointerDown={scrub}
              role="slider" tabIndex={0} aria-label="Playhead" aria-valuemin={0} aria-valuemax={total} aria-valuenow={useWork.getState().time}>
              {ticks.map((t) => (
                <span key={t} className="tnum pointer-events-none absolute bottom-0 h-full border-l border-line pt-1 pl-1 font-mono text-[10px] text-fg-4" style={{ left: x(t) }}>
                  {interval < 1 ? t.toFixed(2) : timecode(t, false)}
                </span>
              ))}
              {beats && (
                <Tip label={`Music: ${beats.bpm ? `${Math.round(beats.bpm)} bpm, ` : ''}${beats.beats.length} beats (${beats.file.split('/').pop()}). Clips snap to beats.`} side="bottom">
                  <span data-testid="beat-lane" className="absolute inset-x-0 bottom-0 h-1.5">
                    {beats.beats.map((t) => {
                      const down = beats.downbeats.some((d) => Math.abs(d - t) < 0.02)
                      return <span key={t} aria-hidden data-testid="beat" data-downbeat={down} className={cx('pointer-events-none absolute bottom-0 w-px bg-(--track-audio)', down ? 'h-full opacity-70' : 'h-1/2 opacity-35')} style={{ left: x(t) }} />
                    })}
                  </span>
                </Tip>
              )}
              {markers.map((m) => (
                <span key={m.id} className="absolute bottom-0" style={{ left: x(m.time) - 6 }} onPointerDown={(e) => e.stopPropagation()}>
                  <ContextMenu items={[{ label: `Remove ${m.label}`, icon: X, onSelect: () => void api('markers.remove', { id: m.id }).then(() => useWork.getState().refresh()) }]}>
                    <Tip label={`${m.label} · ${timecode(m.time)}`} side="top"><button type="button" aria-label={`${m.label} at ${timecode(m.time)}`} onClick={() => seek(m.time)} className="flex text-accent"><Bookmark size={12} className="fill-current" /></button></Tip>
                  </ContextMenu>
                </span>
              ))}
            </div>
          </div>

          {timeline.tracks.flatMap((track, index) => lanesOf(track).map((laneInfo, n) => ({ track, index, laneInfo, first: n === 0 }))).map(({ track, index, laneInfo, first }) => {
            const { rows } = laneInfo
            const tall = track.kind === 'audio' || track.kind === 'video' ? 40 : 30
            return (
              <div key={`${track.kind}${index}:${laneInfo.index}`} data-testid="lane" data-lane={laneInfo.label} className={cx('flex', !first && 'border-t border-line/60')}>
                <div className="sticky left-0 z-10 flex shrink-0 items-start gap-2 bg-panel px-2.5 pt-2.5 text-xs text-fg-2 capitalize" style={{ width: LABEL_WIDTH }}>
                  <span aria-hidden className="mt-1 size-2 shrink-0 rounded-full" style={{ background: COLOR[track.kind] ?? 'var(--track-other)' }} /><span title={laneInfo.label} className="flex min-w-0 gap-1"><span className="truncate">{track.kind}</span>{laneInfo.number && <span className="tnum shrink-0 text-fg-3">{laneInfo.number}</span>}</span>
                </div>
                <div className="py-1" style={{ width: lane }}>
                  {rows.map((row, r) => (
                    <div key={r} className="relative my-px" style={{ height: tall }}>
                      {row.map((clip) => {
                        const live = moving?.id === clip.id ? moving : null
                        const start = live?.start ?? clip.start
                        const end = live?.end ?? clip.end
                        const width = Math.max(3, x(Math.min(end, total) - start) - 2)
                        const narrow = width < MIN_LABEL_WIDTH && !live
                        return (
                          <ContextMenu key={clip.id} className="contents" items={clipMenu(clip)}>
                          <button type="button" data-clip={clip.label} data-editable={clip.editable || undefined} data-narrow={narrow || undefined} aria-label={narrow ? `${clip.label}, ${timecode(clip.start)} to ${timecode(clip.end)}` : undefined}
                            onClick={() => pick(clip)} onPointerDown={(e) => grab(e, clip)} onKeyDown={(e) => nudgeKey(e, clip)}
                            onDoubleClick={() => useWork.setState({ range: [clip.start, Math.min(clip.end, total)] })}
                            title={`${clip.label} · ${timecode(clip.start)} – ${timecode(clip.end)} · ${clip.file}${clip.editable ? ' · drag to move, drag the right edge to trim, Alt+←/→ to nudge' : ' · timing is set in code; ask the editor to change it'}${clip.warnings.length ? ` · ${clip.warnings.join(' ')}` : ''}`}
                            className={cx('group absolute top-0 h-full touch-none overflow-hidden rounded-[7px] border px-2 text-left text-xs font-medium text-fg shadow-[inset_0_1px_0_oklch(1_0_0/14%)] transition-[border-color,box-shadow] duration-100',
                              clip.editable && !busy && 'cursor-grab active:cursor-grabbing',
                              live ? 'z-10 border-accent shadow-(--shadow)' : selected === clip.id ? 'border-accent shadow-[0_0_0_1px_var(--accent),inset_0_1px_0_oklch(1_0_0/14%)]' : 'border-[oklch(1_0_0/8%)] hover:border-[oklch(1_0_0/25%)]')}
                            style={{ left: x(start), width, background: `linear-gradient(180deg, color-mix(in oklab, ${COLOR[clip.kind] ?? 'var(--track-other)'} 78%, var(--panel)), color-mix(in oklab, ${COLOR[clip.kind] ?? 'var(--track-other)'} 58%, var(--panel)))` }}>
                            {clip.tag === 'audio' && <Wave clip={clip} />}
                            {!narrow && <span className="relative block truncate" style={{ lineHeight: `${tall - 2}px` }}>
                              {live ? <span className="tnum font-mono">{timecode(start)} · {(end - start).toFixed(2)}s</span> : clip.label}
                            </span>}
                            {clip.editable && !busy && <span aria-hidden className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize bg-fg/0 transition-colors duration-100 group-hover:bg-fg/35" />}
                          </button>
                          </ContextMenu>
                        )
                      })}
                    </div>
                  ))}
                </div>
              </div>
            )
          })}
          {!timeline.tracks.length && <p className="px-4 py-3 text-xs text-fg-3">This composition has no timed clips yet.</p>}

          <div className="pointer-events-none absolute top-0 bottom-0 z-[5]" style={{ left: LABEL_WIDTH, width: lane }}>
            {range && <div data-testid="range" className="absolute top-0 bottom-0 border-x border-accent bg-accent-soft" style={{ left: x(range[0]), width: x(range[1] - range[0]) }} />}
          </div>
          <div className="pointer-events-none absolute top-0 bottom-0 z-[15] w-0" style={{ left: LABEL_WIDTH }}>
            <div ref={head} data-testid="playhead" className="relative h-full w-0.5 -translate-x-px bg-accent shadow-[0_0_10px_var(--accent)]"><span className="absolute top-0.5 -left-[5px] size-3 rounded-full bg-accent shadow-[0_0_0_2px_var(--panel)]" /></div>
          </div>
        </div>
      </div>
    </div>
  )
}

function Revisions() {
  const { checkpoints, projectId, busy } = useWork()
  const [target, setTarget] = useState<{ sha: string; label: string } | null>(null)
  const [working, setWorking] = useState(false)
  return (
    <div className="h-full overflow-auto" data-testid="revisions">
      <div className="flex h-8 items-center justify-between border-b border-line px-3">
        <span className="text-xs text-fg-3">Compositions are versioned. Source media is never rewritten.</span>
        <Button size="sm" disabled={!!busy} onClick={async () => { await attempt(() => api('checkpoints.create', { projectId, label: 'Manual checkpoint' }), 'Not saved'); await useWork.getState().refresh() }}>Save checkpoint</Button>
      </div>
      {checkpoints.map((c) => (
        <div key={c.sha} data-checkpoint={c.label} className="group flex h-8 items-center gap-3 border-b border-line px-3 hover:bg-hover">
          <span className={cx('size-1.5 shrink-0 rounded-full', c.current ? 'bg-accent' : 'bg-fg-4')} />
          <span className="min-w-0 flex-1 truncate">{c.label}</span>
          {c.current && <span className="text-2xs text-accent">Current</span>}
          <span className="tnum font-mono text-2xs text-fg-4">{c.sha.slice(0, 7)}</span>
          <span className="w-16 text-right text-2xs text-fg-3">{ago(c.createdAt)}</span>
          <Button size="sm" icon={RotateCcw} disabled={c.current || !!busy} onClick={() => setTarget(c)}>Restore</Button>
        </div>
      ))}
      <Dialog open={!!target} onClose={() => setTarget(null)} title="Restore this checkpoint?" description="The current state is saved first, so you can come back to it."
        footer={<><Button variant="ghost" onClick={() => setTarget(null)}>Cancel</Button><Button variant="primary" busy={working} onClick={async () => {
          setWorking(true)
          await attempt(() => api('checkpoints.restore', { projectId, sha: target!.sha }), 'Restore failed')
          setWorking(false); setTarget(null)
        }}>Restore</Button></>}>
        <p>{target?.label}</p>
      </Dialog>
    </div>
  )
}

type DockTab = 'timeline' | 'storyboard' | 'qa' | 'history'

export function Dock({ project }: { project: Project }) {
  const sc = useShortcuts()
  const { time, duration, playing, ready, rate, loop, range } = useWork()
  const [tab, setTab] = useState<DockTab>((localStorage.getItem('dock-tab') as DockTab) || 'timeline')
  const [zoom, setZoom] = useState(1)
  useEffect(() => { const on = (e: Event) => setTab((e as CustomEvent<DockTab>).detail); window.addEventListener('studio:dock', on); return () => window.removeEventListener('studio:dock', on) }, [])
  useEffect(() => localStorage.setItem('dock-tab', tab), [tab])
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="@container flex h-11 shrink-0 items-center gap-2 border-b border-line px-3.5">
        <Segmented plain label="Bottom panel" value={tab} onChange={setTab} options={[{ value: 'timeline', label: 'Timeline' }, { value: 'storyboard', label: 'Storyboard' }, { value: 'qa', label: 'QA' }, { value: 'history', label: 'Revisions' }]} />
        <div className="flex min-w-0 flex-1 items-center justify-center gap-1">
          <IconButton label="Previous frame" keys={keyLabel(sc.prevFrame)} icon={ChevronLeft} disabled={!ready} onClick={() => step(-1)} />
          <Tip label={playing ? 'Pause' : 'Play'} keys={keyLabel(sc.playPause)}>
            <button type="button" aria-label={playing ? 'Pause' : 'Play'} disabled={!ready} onClick={toggle} className="mx-1 inline-flex size-7.5 items-center justify-center rounded-full bg-fg text-panel transition-[transform,opacity] duration-100 hover:opacity-90 active:scale-[0.94] disabled:opacity-40">
              {playing ? <Pause size={13} className="fill-current" /> : <Play size={13} className="translate-x-px fill-current" />}
            </button>
          </Tip>
          <IconButton label="Next frame" keys={keyLabel(sc.nextFrame)} icon={ChevronRight} disabled={!ready} onClick={() => step(1)} />
          <span data-testid="timecode" className="tnum ml-2 font-mono text-[13px] whitespace-nowrap"><span className="text-fg">{timecode(time)}</span><span className="hidden text-fg-4 @3xl:inline"> / {timecode(duration)}</span></span>
        </div>
        <div className="flex shrink-0 items-center justify-end gap-1">
        {range && <span className="tnum flex items-center gap-1 rounded-sm bg-accent-soft py-0.5 pr-0.5 pl-2 font-mono text-2xs text-accent">{timecode(range[0])}–{timecode(range[1])}<IconButton label="Clear selection" keys="X" icon={X} className="size-5" onClick={() => useWork.setState({ range: null })} /></span>}
        {rate !== 1 && <button type="button" title="Back to normal speed" onClick={() => setRate(1)} className="tnum rounded-sm bg-accent-soft px-1.5 py-0.5 font-mono text-2xs text-accent">{rate}×</button>}
        {loop && <IconButton label="Stop looping" icon={Repeat} active onClick={() => useWork.setState({ loop: false })} />}
        {/* Playback extras are a key or a click away, not always on show. */}
        <Menu trigger={<button type="button" aria-label="Playback options" className="inline-flex size-6.5 items-center justify-center rounded-[8px] text-fg-3 hover:bg-hover hover:text-fg"><Ellipsis size={15} /></button>}
          items={[
            { label: 'Go to start', icon: SkipBack, keys: keyLabel(sc.start), disabled: !ready, onSelect: () => seek(0) },
            { label: 'Add marker', icon: BookmarkPlus, keys: keyLabel(sc.marker), disabled: !ready, onSelect: () => void addMarker() },
            { label: loop ? 'Stop looping' : 'Loop playback', icon: Repeat, onSelect: () => useWork.setState({ loop: !loop }) },
            { label: 'Zoom to selection', icon: Scan, keys: keyLabel(sc.zoomSelection), onSelect: zoomToSelection },
            'separator',
            ...[0.25, 0.5, 1, 1.5, 2].map((r) => ({ label: `Speed ${r}×`, icon: r === rate ? Check : undefined, onSelect: () => setRate(r) }))
          ]} />
        {tab === 'timeline' && <>
          <IconButton label="Zoom out" icon={ZoomOut} disabled={zoom <= 1} onClick={() => setZoom(Math.max(1, zoom / 1.6))} />
          <IconButton label="Zoom in" icon={ZoomIn} disabled={zoom >= 40} onClick={() => setZoom(Math.min(40, zoom * 1.6))} />
        </>}
        </div>
      </div>
      <div className="min-h-0 flex-1">{tab === 'timeline' ? <Tracks fps={project.fps} zoom={zoom} setZoom={setZoom} /> : tab === 'storyboard' ? <Storyboard project={project} /> : tab === 'qa' ? <QaPanel project={project} /> : <Revisions />}</div>
    </div>
  )
}
