import { createElement, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, AppWindow, Camera, Check, Ellipsis, Expand, MonitorPlay, PencilLine, RotateCcw, Scan, TriangleAlert } from 'lucide-react'
import type { HyperframesPlayer } from '@hyperframes/player'
import type { Project } from '@shared/types'
import { keyLabel } from '@shared/shortcuts'
import { api, attempt, cx, timecode, useShortcuts } from '../lib'
import { Button, IconButton, Menu, Spinner } from '../ui'
import { Annotate } from './annotate'
import { now, player, seek, trustTime, useWork } from './store'

/** Approximate areas covered by each platform's own interface, as fractions: top, right, bottom, left. */
const GUIDES = {
  off: null, safe: null,
  tiktok: { label: 'TikTok', inset: [0.07, 0.13, 0.25, 0.055] },
  reels: { label: 'Reels', inset: [0.11, 0.11, 0.22, 0.055] },
  shorts: { label: 'Shorts', inset: [0.09, 0.12, 0.2, 0.045] }
} as const
type Guide = keyof typeof GUIDES

function Guides({ guide }: { guide: Guide }) {
  if (guide === 'off') return null
  const box = (inset: readonly number[], className: string) => (
    <div className={cx('absolute border', className)} style={{ top: `${inset[0] * 100}%`, right: `${inset[1] * 100}%`, bottom: `${inset[2] * 100}%`, left: `${inset[3] * 100}%` }} />
  )
  const platform = GUIDES[guide]
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {platform ? box(platform.inset, 'border-dashed border-accent') : <>
        {box([0.05, 0.05, 0.05, 0.05], 'border-dashed border-[oklch(0.85_0_0/60%)]')}
        {box([0.1, 0.1, 0.1, 0.1], 'border-dashed border-accent')}
      </>}
      <span className="absolute top-1 left-1 rounded-sm bg-[oklch(0_0_0/65%)] px-1 text-2xs text-[oklch(0.95_0_0)]">{platform ? `${platform.label} safe area (approx.)` : 'Action 90% · title 80%'}</span>
    </div>
  )
}

/**
 * One HyperFrames player. Only the live player drives the playhead and play state; a stale one (the
 * previous version, kept on screen while the new one loads) is paused and its events are ignored.
 */
function Player({ src, project, live = true }: { src: string; project: Project; live?: boolean }) {
  const ref = useRef<HyperframesPlayer>(null)
  const isLive = useRef(live)
  isLive.current = live
  const { range, loop } = useWork()
  useLayoutEffect(() => {
    const element = ref.current!
    if (isLive.current) player.current = element
    const on = (name: string, listener: (e: Event) => void) => {
      const guarded = (e: Event) => { if (isLive.current) listener(e) }
      element.addEventListener(name, guarded)
      return () => element.removeEventListener(name, guarded)
    }
    const off = [
      on('ready', (e) => {
        const duration = (e as CustomEvent<{ duration: number }>).detail.duration
        const { rate, time } = useWork.getState()
        element.playbackRate = rate
        useWork.setState({ ready: true, duration, previewError: null })
        // Scenes inside the video can still be loading, and go back to the start when they are done.
        const hold = (tries: number) => {
          if (!isLive.current || !element.paused || Math.abs(useWork.getState().time - time) > 0.02) return
          seek(time)
          if (tries) setTimeout(() => hold(tries - 1), 160)
        }
        if (time > 0) hold(6)
      }),
      on('durationchange', (e) => useWork.setState({ duration: (e as CustomEvent<{ duration: number }>).detail.duration })),
      on('timeupdate', (e) => { const time = (e as CustomEvent<{ currentTime: number }>).detail.currentTime; if (useWork.getState().ready && trustTime(time)) useWork.setState({ time }) }),
      on('play', () => useWork.setState({ playing: true })),
      on('pause', () => useWork.setState({ playing: false, ...(useWork.getState().ready && trustTime(element.currentTime) ? { time: element.currentTime } : {}) })),
      on('ended', () => useWork.setState({ playing: false })),
      on('error', (e) => useWork.setState({ previewError: (e as CustomEvent<{ message: string }>).detail?.message ?? 'The composition failed to load.' }))
    ]
    return () => { off.forEach((f) => f()); if (player.current === element) player.current = null }
  }, [])
  useEffect(() => {
    if (live) return
    const element = ref.current!
    element.pause()
    if (player.current === element) player.current = null
  }, [live])
  useEffect(() => {
    const element = ref.current!
    element.rangeStart = range ? range[0] : null
    element.rangeEnd = range ? range[1] : null
    element.loop = loop
  }, [range, loop])
  return createElement('hyperframes-player', { ref, src, width: project.width, height: project.height, 'disable-fullscreen': '', 'aria-label': 'Video preview' })
}

/** `bare` is the picture alone, for Compose; `children` lie over it. */
export function Preview({ project, bare = false, children }: { project: Project; bare?: boolean; children?: ReactNode }) {
  const sc = useShortcuts()
  const { urls, version, ready, previewError, projectId } = useWork()
  const [mode, setMode] = useState<'preview' | 'studio'>('preview')
  const [guide, setGuide] = useState<Guide>('off')
  const [zoom, setZoom] = useState<'fit' | 'actual'>('fit')
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [capturing, setCapturing] = useState(false)
  const [annotating, setAnnotating] = useState<string | null>(null)
  const [annotatedAt, setAnnotatedAt] = useState<number | null>(null)
  const [full, setFull] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  // The player (and its runtime) loads with the editor, not with the app.
  const [playerLoaded, setPlayerLoaded] = useState(() => !!customElements.get('hyperframes-player'))
  useEffect(() => {
    if (playerLoaded) return
    void import('@hyperframes/player').then(() => setPlayerLoaded(true), (error: Error) => useWork.setState({ previewError: `The player could not load: ${error.message}` }))
  }, [playerLoaded])
  // Keep the last version's frame on screen while a reload loads, instead of flashing to black.
  const src = urls ? `${urls.playerUrl}?v=${version}` : null
  // Worked out during render (not in an effect) so the old player's key never leaves the list and React
  // keeps its instance, frame and all.
  const [stale, setStale] = useState<string | null>(null)
  const [shown, setShown] = useState(src)
  if (src !== shown) {
    setShown(src)
    setStale(shown && src && shown.split('?')[0] === src.split('?')[0] ? shown : null)
  }
  useEffect(() => { if (ready || previewError) setStale(null) }, [ready, previewError])

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }))
    observer.observe(stage.current!)
    const fullscreen = () => setFull(document.fullscreenElement === stage.current)
    const request = () => void (document.fullscreenElement ? document.exitFullscreen() : stage.current?.requestFullscreen())
    document.addEventListener('fullscreenchange', fullscreen)
    window.addEventListener('studio:fullscreen', request)
    return () => { observer.disconnect(); document.removeEventListener('fullscreenchange', fullscreen); window.removeEventListener('studio:fullscreen', request) }
  }, [])

  const pad = full ? 0 : bare ? 0 : 56
  const fit = Math.max(0, Math.min((size.w - pad) / project.width, (size.h - pad) / project.height))
  const scale = zoom === 'actual' && !full ? 1 : fit

  const capture = async (annotate: boolean) => {
    player.current?.pause()
    const time = now()
    setCapturing(true)
    const frame = await attempt(() => api('frames.capture', { projectId, time }), 'Could not capture the frame')
    setCapturing(false)
    if (!frame) return
    if (annotate) { setAnnotating(frame.url); setAnnotatedAt(time) }
    else useWork.getState().attach(frame)
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={stage} data-testid="stage" className={cx(!bare && 'ws-stage', 'relative flex min-h-0 flex-1', mode === 'preview' && zoom === 'actual' && !full ? 'overflow-auto' : !bare && 'overflow-hidden')}>
        {mode === 'studio' ? (
          urls ? <iframe title="HyperFrames Studio" src={urls.studioUrl} className="h-full w-full border-0" sandbox="allow-scripts allow-same-origin allow-forms allow-downloads allow-popups" /> : <Spinner label="Starting HyperFrames" />
        ) : urls && !previewError && playerLoaded ? (
          <div className="relative m-auto shrink-0 overflow-hidden rounded-[3px] shadow-[0_0_0_1px_oklch(1_0_0/9%),0_30px_80px_-24px_oklch(0_0_0/90%)]" style={{ width: project.width * scale, height: project.height * scale }}>
            {/* Keyed siblings, so the previous player keeps its instance (and its frame) when it turns stale. */}
            {[stale, src].filter((u): u is string => !!u).map((u) => u === src
              ? <div key={u} className={cx('absolute inset-0', stale && !ready && 'opacity-0')}><Player src={u} project={project} /></div>
              : <div key={u} data-testid="stale-frame" aria-hidden className="pointer-events-none absolute inset-0"><Player src={u} project={project} live={false} /></div>)}
            {!full && <Guides guide={guide} />}
            {!full && children}
          </div>
        ) : null}
        {mode === 'preview' && (!urls || !playerLoaded) && !previewError && (bare ? <div role="status" aria-label="Opening" className="skeleton m-auto rounded-[3px]" style={{ width: project.width * scale, height: project.height * scale }} /> : <Spinner label="Starting the HyperFrames preview" />)}
        {mode === 'preview' && urls && !previewError && !ready && !bare && <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center"><span role="status" className="rounded-md bg-raised px-2 py-1 text-xs text-fg-3 shadow-(--shadow)">Loading composition</span></div>}
        {mode === 'preview' && previewError && (
          <div role="alert" className="m-auto flex max-w-md flex-col items-center gap-2 p-6 text-center">
            <TriangleAlert size={20} className="text-bad" />
            <p className="font-medium">The preview could not load</p>
            <p className="selectable text-xs text-fg-3">{previewError}</p>
            <div className="mt-1 flex gap-2">
              <Button onClick={() => (urls ? useWork.setState((s) => ({ previewError: null, version: s.version + 1 })) : void useWork.getState().startPreview())}>Try again</Button>
              <Button variant="primary" onClick={() => useWork.setState({ draft: `The preview fails to load with this error: "${previewError}". Diagnose it with hyperframes check and fix the composition.` })}>Ask the agent to fix it</Button>
            </div>
          </div>
        )}
        {/* The few tools the preview needs float on the stage, so the video gets the whole card. */}
        {!full && !bare && (mode === 'studio' ? (
          <div className="absolute top-2.5 left-2.5 z-10"><Button size="sm" icon={ArrowLeft} onClick={() => { setMode('preview'); void useWork.getState().refresh(); useWork.setState((s) => ({ version: s.version + 1, ready: false })) }}>Back to preview</Button></div>
        ) : (
          <div className="glass absolute top-2.5 right-2.5 z-10 flex items-center gap-0.5 rounded-full p-0.5 opacity-75 transition-opacity duration-150 hover:opacity-100 focus-within:opacity-100" data-testid="preview-tools">
            {/* Pointing at a frame is how notes reach the editor: show it, or draw on it. */}
            <IconButton label="Show this frame to the editor" icon={Camera} disabled={!ready || capturing} onClick={() => capture(false)} className="!rounded-full" />
            <IconButton label="Draw on this frame for the editor" icon={PencilLine} disabled={!ready || capturing} onClick={() => capture(true)} className="!rounded-full" />
            <IconButton label="Fullscreen preview" keys={keyLabel(sc.fullscreen)} icon={Expand} disabled={!ready} onClick={() => window.dispatchEvent(new Event('studio:fullscreen'))} className="!rounded-full" />
            <Menu trigger={<button type="button" aria-label="More preview options" className="inline-flex size-6.5 items-center justify-center rounded-full text-fg-3 hover:bg-hover hover:text-fg"><Ellipsis size={15} /></button>}
              items={[
                { label: zoom === 'fit' ? 'Show at 100%' : 'Fit to the panel', icon: Scan, onSelect: () => setZoom(zoom === 'fit' ? 'actual' : 'fit') },
                'separator',
                ...(Object.keys(GUIDES) as Guide[]).filter((g) => !(g in { tiktok: 1, reels: 1, shorts: 1 }) || project.height > project.width)
                  .map((g) => ({ label: g === 'off' ? 'No guides' : g === 'safe' ? 'Title and action safe' : `${GUIDES[g]!.label} safe area`, icon: g === guide ? Check : undefined, onSelect: () => setGuide(g) })),
                'separator',
                { label: 'Reload preview', icon: RotateCcw, onSelect: () => (urls ? useWork.setState((s) => ({ version: s.version + 1, ready: false, previewError: null })) : void useWork.getState().startPreview()) },
                { label: 'Open HyperFrames Studio', icon: AppWindow, onSelect: () => setMode('studio') }
              ]} />
          </div>
        ))}
        {capturing && <div role="status" className="absolute inset-0 flex items-center justify-center bg-[oklch(0_0_0/45%)]"><span className="rounded-md bg-raised px-3 py-1.5 text-xs shadow-(--shadow)">Capturing the frame at {timecode(now())}</span></div>}
        {full && <div className="absolute right-3 bottom-3 flex items-center gap-2 rounded-md bg-[oklch(0_0_0/60%)] px-2 py-1 text-2xs text-[oklch(0.9_0_0)]"><MonitorPlay size={12} />Space plays · Esc exits</div>}
      </div>
      <Annotate url={annotating} time={annotatedAt} onClose={() => setAnnotating(null)} />
    </div>
  )
}
