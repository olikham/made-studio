import { createElement, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Camera, Expand, Frame, MonitorPlay, PencilLine, RotateCcw, SquareDashed, TriangleAlert } from 'lucide-react'
import type { HyperframesPlayer } from '@hyperframes/player'
import type { Project } from '@shared/types'
import { keyLabel } from '@shared/shortcuts'
import { api, attempt, cx, timecode, useShortcuts } from '../lib'
import { Button, IconButton, Menu, Segmented, Spinner } from '../ui'
import { Annotate } from './annotate'
import { now, player, trustTime, useWork } from './store'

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

function Player({ src, project }: { src: string; project: Project }) {
  const ref = useRef<HyperframesPlayer>(null)
  const { range, loop } = useWork()
  useLayoutEffect(() => {
    const element = ref.current!
    player.current = element
    const resume = useWork.getState().time
    const on = (name: string, listener: (e: Event) => void) => { element.addEventListener(name, listener); return () => element.removeEventListener(name, listener) }
    const off = [
      on('ready', (e) => {
        const duration = (e as CustomEvent<{ duration: number }>).detail.duration
        element.playbackRate = useWork.getState().rate
        if (resume > 0) element.seek(Math.min(resume, duration))
        useWork.setState({ ready: true, duration, previewError: null })
      }),
      on('durationchange', (e) => useWork.setState({ duration: (e as CustomEvent<{ duration: number }>).detail.duration })),
      on('timeupdate', (e) => { const time = (e as CustomEvent<{ currentTime: number }>).detail.currentTime; if (trustTime(time)) useWork.setState({ time }) }),
      on('play', () => useWork.setState({ playing: true })),
      on('pause', () => useWork.setState({ playing: false, ...(trustTime(element.currentTime) ? { time: element.currentTime } : {}) })),
      on('ended', () => useWork.setState({ playing: false })),
      on('error', (e) => useWork.setState({ previewError: (e as CustomEvent<{ message: string }>).detail?.message ?? 'The composition failed to load.' }))
    ]
    return () => { off.forEach((f) => f()); if (player.current === element) player.current = null }
  }, [])
  useEffect(() => {
    const element = ref.current!
    element.rangeStart = range ? range[0] : null
    element.rangeEnd = range ? range[1] : null
    element.loop = loop
  }, [range, loop])
  return createElement('hyperframes-player', { ref, src, width: project.width, height: project.height, 'disable-fullscreen': '', 'aria-label': 'Video preview' })
}

export function Preview({ project }: { project: Project }) {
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

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }))
    observer.observe(stage.current!)
    const fullscreen = () => setFull(document.fullscreenElement === stage.current)
    const request = () => void (document.fullscreenElement ? document.exitFullscreen() : stage.current?.requestFullscreen())
    document.addEventListener('fullscreenchange', fullscreen)
    window.addEventListener('studio:fullscreen', request)
    return () => { observer.disconnect(); document.removeEventListener('fullscreenchange', fullscreen); window.removeEventListener('studio:fullscreen', request) }
  }, [])

  const pad = full ? 0 : 56
  const fit = Math.max(0, Math.min((size.w - pad) / project.width, (size.h - pad) / project.height))
  const scale = zoom === 'actual' && !full ? 1 : fit
  const aspect = (() => { const g = (a: number, b: number): number => (b ? g(b, a % b) : a); const d = g(project.width, project.height); return `${project.width / d}:${project.height / d}` })()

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
      <div className="@container flex h-11 shrink-0 items-center gap-2 px-2.5">
        <Segmented label="Centre view" value={mode} onChange={(m) => { setMode(m); if (m === 'preview') void useWork.getState().refresh(); if (m === 'preview') useWork.setState((s) => ({ version: s.version + 1, ready: false })) }}
          options={[{ value: 'preview', label: 'Preview' }, { value: 'studio', label: 'HyperFrames Studio' }]} />
        <span className="tnum hidden truncate text-2xs text-fg-4 @2xl:inline">{aspect}</span>
        <span className="flex-1" />
        {mode === 'preview' && <>
          <Menu items={(Object.keys(GUIDES) as Guide[]).filter((g) => !(g in { tiktok: 1, reels: 1, shorts: 1 }) || project.height > project.width)
            .map((g) => ({ label: g === 'off' ? 'No guides' : g === 'safe' ? 'Title and action safe' : `${GUIDES[g]!.label} safe area`, icon: g === guide ? SquareDashed : undefined, onSelect: () => setGuide(g) }))}
            trigger={<button type="button" aria-label="Safe area guides" title="Safe area guides" className={cx('inline-flex size-6.5 items-center justify-center rounded-sm hover:bg-hover', guide === 'off' ? 'text-fg-3' : 'text-accent')}><Frame size={15} strokeWidth={1.75} /></button>} />
          <Segmented label="Preview size" value={zoom} onChange={setZoom} options={[{ value: 'fit', label: 'Fit' }, { value: 'actual', label: '100%' }]} />
          <span aria-hidden className="mx-0.5 h-4 w-px bg-line" />
          {/* Pointing at a frame is how notes reach the editor: show it, or draw on it. */}
          <IconButton label="Show this frame to the editor" icon={Camera} disabled={!ready || capturing} onClick={() => capture(false)} />
          <IconButton label="Draw on this frame for the editor" icon={PencilLine} disabled={!ready || capturing} onClick={() => capture(true)} />
          <span aria-hidden className="mx-0.5 h-4 w-px bg-line" />
          <IconButton label="Fullscreen preview" keys={keyLabel(sc.fullscreen)} icon={Expand} disabled={!ready} onClick={() => window.dispatchEvent(new Event('studio:fullscreen'))} />
        </>}
        <IconButton label="Reload preview" icon={RotateCcw} onClick={() => (urls ? useWork.setState((s) => ({ version: s.version + 1, ready: false, previewError: null })) : void useWork.getState().startPreview())} />
      </div>

      <div ref={stage} data-testid="stage" className={cx('ws-stage relative mx-1.5 mb-1.5 flex min-h-0 flex-1 rounded-[10px]', mode === 'preview' && zoom === 'actual' && !full ? 'overflow-auto' : 'overflow-hidden')}>
        {mode === 'studio' ? (
          urls ? <iframe title="HyperFrames Studio" src={urls.studioUrl} className="h-full w-full border-0" sandbox="allow-scripts allow-same-origin allow-forms allow-downloads allow-popups" /> : <Spinner label="Starting HyperFrames" />
        ) : urls && !previewError ? (
          <div className="relative m-auto shrink-0 overflow-hidden rounded-[3px] shadow-[0_0_0_1px_oklch(1_0_0/9%),0_30px_80px_-24px_oklch(0_0_0/90%)]" style={{ width: project.width * scale, height: project.height * scale }}>
            <Player key={`${urls.playerUrl}:${version}`} src={`${urls.playerUrl}?v=${version}`} project={project} />
            {!full && <Guides guide={guide} />}
          </div>
        ) : null}
        {mode === 'preview' && !urls && !previewError && <Spinner label="Starting the HyperFrames preview" />}
        {mode === 'preview' && urls && !previewError && !ready && <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center"><span role="status" className="rounded-md bg-raised px-2 py-1 text-xs text-fg-3 shadow-(--shadow)">Loading composition</span></div>}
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
        {capturing && <div role="status" className="absolute inset-0 flex items-center justify-center bg-[oklch(0_0_0/45%)]"><span className="rounded-md bg-raised px-3 py-1.5 text-xs shadow-(--shadow)">Capturing the frame at {timecode(now())}</span></div>}
        {full && <div className="absolute right-3 bottom-3 flex items-center gap-2 rounded-md bg-[oklch(0_0_0/60%)] px-2 py-1 text-2xs text-[oklch(0.9_0_0)]"><MonitorPlay size={12} />Space plays · Esc exits</div>}
      </div>
      <Annotate url={annotating} time={annotatedAt} onClose={() => setAnnotating(null)} />
    </div>
  )
}
