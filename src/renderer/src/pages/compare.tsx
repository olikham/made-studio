/**
 * Two renders of one project played as one (V6): side by side or with a wipe, one transport, frame steps,
 * and the project's timed QA issues marked on the scrub bar. Renderer only; the videos are the render files.
 */
import { useEffect, useRef, useState } from 'react'
import { Columns2, Pause, Play, SplitSquareHorizontal, Volume2 } from 'lucide-react'
import type { QaIssue, RenderJob } from '@shared/types'
import { ago, api, cx, timecode } from '../lib'
import { Button, Dialog } from '../ui'

const label = (job: RenderJob) => `${job.settings.quality} · ${job.finishedAt ? ago(job.finishedAt) : ago(job.createdAt)}`

export function CompareDialog({ a, b, open, onClose }: { a: RenderJob; b: RenderJob; open: boolean; onClose: () => void }) {
  // Older on the left (A), newer on the right (B).
  const [older, newer] = new Date(a.createdAt) <= new Date(b.createdAt) ? [a, b] : [b, a]
  const left = useRef<HTMLVideoElement>(null)
  const right = useRef<HTMLVideoElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [mode, setMode] = useState<'side' | 'wipe'>('side')
  const [wipe, setWipe] = useState(50)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [hear, setHear] = useState<'older' | 'newer'>('newer')
  const [issues, setIssues] = useState<QaIssue[]>([])
  const fps = newer.settings.fps || 30

  useEffect(() => {
    if (!open) return
    setTime(0); setPlaying(false)
    void api('qa.get', { projectId: newer.projectId }).then((qa) => setIssues(qa.issues.filter((i) => i.time !== null)), () => setIssues([]))
  }, [open, newer.id])

  // The newer video leads; the older follows within a frame while playing.
  useEffect(() => {
    if (!open || !playing) return
    let frame = 0
    const tick = () => {
      const lead = right.current
      const follow = left.current
      if (lead && follow) {
        if (Math.abs(follow.currentTime - lead.currentTime) > 1 / fps) follow.currentTime = lead.currentTime
        setTime(lead.currentTime)
        if (lead.ended) setPlaying(false)
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [open, playing, fps])

  const seek = (t: number) => {
    const to = Math.max(0, Math.min(duration || t, t))
    for (const v of [left.current, right.current]) if (v) v.currentTime = to
    setTime(to)
  }
  const play = (on: boolean) => {
    for (const v of [left.current, right.current]) {
      if (!v) continue
      if (on) { if (v.ended) v.currentTime = 0; void v.play().catch(() => setPlaying(false)) } else v.pause()
    }
    if (!on) seek(right.current?.currentTime ?? time)
    setPlaying(on)
  }

  const keys = (e: React.KeyboardEvent) => {
    const step = (n: number) => { play(false); seek(time + n / fps) }
    if (e.key === ' ' || e.key === 'k' || e.key === 'K') { e.preventDefault(); play(!playing) }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1) }
    else if (e.key === 'ArrowRight') { e.preventDefault(); step(1) }
    else if (e.key === 'j' || e.key === 'J') { e.preventDefault(); seek(time - 1) }
    else if (e.key === 'l' || e.key === 'L') { e.preventDefault(); play(true) }
    else if (e.key === 'w' || e.key === 'W') { e.preventDefault(); setMode(mode === 'side' ? 'wipe' : 'side') }
  }

  const drag = (e: React.PointerEvent) => {
    const box = stage.current?.getBoundingClientRect()
    if (!box) return
    const move = (x: number) => setWipe(Math.max(0, Math.min(100, ((x - box.left) / box.width) * 100)))
    move(e.clientX)
    const onMove = (ev: PointerEvent) => move(ev.clientX)
    const onUp = () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp) }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const video = (job: RenderJob, ref: React.RefObject<HTMLVideoElement | null>, which: 'older' | 'newer', extra?: string, style?: React.CSSProperties) => (
    <video ref={ref} src={job.url ?? undefined} muted={hear !== which} preload="auto" playsInline data-testid={`compare-${which}`}
      onLoadedMetadata={(e) => { if (which === 'newer') setDuration(e.currentTarget.duration) }}
      className={cx('block h-full max-h-[62vh] w-full bg-stage object-contain', extra)} style={style} />
  )

  return (
    <Dialog open={open} onClose={() => { play(false); onClose() }} title="Compare versions" width={1200}
      description={`${newer.projectName} · left: ${label(older)} · right: ${label(newer)}`}>
      <div tabIndex={0} onKeyDown={keys} className="outline-none" aria-label="Comparison player. Space plays, arrows step a frame, J back a second, L plays, W switches the view.">
        {mode === 'side' ? (
          <div className="grid grid-cols-2 gap-2">
            <figure className="m-0">{video(older, left, 'older')}<figcaption className="mt-1 text-2xs text-fg-3">Before · {label(older)}</figcaption></figure>
            <figure className="m-0">{video(newer, right, 'newer')}<figcaption className="mt-1 text-2xs text-fg-3">After · {label(newer)}</figcaption></figure>
          </div>
        ) : (
          <div ref={stage} className="relative select-none overflow-hidden rounded-sm" data-testid="compare-wipe">
            {video(older, left, 'older')}
            {video(newer, right, 'newer', 'absolute inset-0', { clipPath: `inset(0 0 0 ${wipe}%)` })}
            <div role="slider" tabIndex={0} aria-label="Wipe position" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(wipe)}
              onPointerDown={drag} onKeyDown={(e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.stopPropagation(); e.preventDefault(); setWipe((w) => Math.max(0, Math.min(100, w + (e.key === 'ArrowLeft' ? -5 : 5)))) } }}
              className="absolute inset-y-0 w-4 -translate-x-1/2 cursor-ew-resize" style={{ left: `${wipe}%` }}>
              <div className="mx-auto h-full w-0.5 bg-white/85 shadow-[0_0_6px_black]" />
            </div>
            <span className="pointer-events-none absolute top-2 left-2 rounded-sm bg-black/60 px-1.5 text-2xs text-white">Before</span>
            <span className="pointer-events-none absolute top-2 right-2 rounded-sm bg-black/60 px-1.5 text-2xs text-white">After</span>
          </div>
        )}

        <div className="mt-3 flex items-center gap-2">
          <Button size="sm" icon={playing ? Pause : Play} onClick={() => play(!playing)} aria-label={playing ? 'Pause' : 'Play'}>{playing ? 'Pause' : 'Play'}</Button>
          <span className="tnum shrink-0 font-mono text-2xs whitespace-nowrap text-fg-3" data-testid="compare-time">{timecode(time)} / {timecode(duration)}</span>
          <div className="relative flex-1">
            <input type="range" aria-label="Position" min={0} max={duration || 0} step={1 / fps} value={time}
              onChange={(e) => { play(false); seek(Number(e.target.value)) }} className="w-full accent-(--accent)" />
            {duration > 0 && issues.map((i) => (
              <button key={i.id} type="button" title={`${timecode(i.time!)} ${i.text}`} aria-label={`Note at ${timecode(i.time!)}: ${i.text}`}
                onClick={() => { play(false); seek(i.time!) }}
                className={cx('absolute -top-1.5 h-2 w-1 -translate-x-1/2 rounded-full', i.done ? 'bg-ok' : 'bg-warn')} style={{ left: `${Math.min(100, (i.time! / duration) * 100)}%` }} />
            ))}
          </div>
          <Button size="sm" variant="ghost" icon={mode === 'side' ? SplitSquareHorizontal : Columns2} onClick={() => setMode(mode === 'side' ? 'wipe' : 'side')}>{mode === 'side' ? 'Wipe' : 'Side by side'}</Button>
          <Button size="sm" variant="ghost" icon={Volume2} onClick={() => setHear(hear === 'newer' ? 'older' : 'newer')}>Hear {hear === 'newer' ? 'after' : 'before'}</Button>
        </div>
        {issues.length > 0 && <p className="mt-1 text-2xs text-fg-3">Marks are the project's timed QA notes: amber open, green fixed. Click one to go there.</p>}
      </div>
    </Dialog>
  )
}
