/** Export: the video in each shape, shapes to tick, one button. What was asked for stays here until it is done. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { Popover } from '@base-ui/react/popover'
import { Check, CircleAlert, Ellipsis, FolderOpen, Square, Upload, WandSparkles, X } from 'lucide-react'
import type { ShapesView, ShapeView } from '@shared/compose'
import type { Project, RenderJob, RenderSettings } from '@shared/types'
import { ActionEditor, useActionEditor } from '../editors'
import { api, attempt, cx, useApp } from '../lib'
import { calm, Ring, round } from '../pages/parts-ui'
import { Button, IconButton, Select, Tip } from '../ui'

const NAMES: Record<string, string> = { '9:16': 'Tall', '16:9': 'Wide', '1:1': 'Square' }
const nameOf = (s: ShapeView) => s.shape ? NAMES[s.shape] : 'Original'
const keyOf = (s: ShapeView) => s.own ? 'own' : s.shape!
const busy = (j: RenderJob | undefined) => j?.status === 'queued' || j?.status === 'rendering'
const REMEMBER = 'export-shapes'

/** The scenes one after another, as this shape shows them. */
function Reel({ shape, background }: { shape: ShapeView; background: string }) {
  const list = shape.scenes.filter((s) => s.still), [at, setAt] = useState(0)
  useEffect(() => { if (list.length < 2 || calm()) return; const t = setInterval(() => setAt((n) => n + 1), 1400); return () => clearInterval(t) }, [list.length])
  return (
    <span aria-hidden className="absolute inset-0" style={{ background }}>
      {list.map((s, i) => <img key={i} src={s.still!} alt="" draggable={false} className={cx('absolute inset-0 size-full transition-opacity duration-500', s.made ? 'object-cover' : 'object-contain', i === at % list.length ? 'opacity-100' : 'opacity-0')} />)}
      {!list.length && <span className="skeleton block size-full" />}
    </span>
  )
}

function Tile({ shape, height, background, ticked, job, onTick, onArrange, onStop, canArrange }: {
  shape: ShapeView; height: number; background: string; ticked: boolean; job: RenderJob | undefined
  onTick: () => void; onArrange: () => void; onStop: () => void; canArrange: boolean
}) {
  const name = nameOf(shape), done = job?.status === 'completed' && job.url, failed = job && ['failed', 'interrupted'].includes(job.status), { making } = shape
  const fault = failed ? job.error || 'It could not be exported.' : shape.failed
  return (
    <div data-testid="shape" data-shape={keyOf(shape)} data-state={job?.status ?? (making ? 'arranging' : 'ready')} className="relative shrink-0" style={{ height, width: height * shape.width / shape.height }}>
      <div className={cx('relative size-full overflow-hidden rounded-xl transition-[box-shadow,opacity] duration-200', ticked ? 'shadow-[0_0_0_3px_var(--chrome),0_0_0_5px_var(--accent),0_30px_80px_-30px_var(--accent)]' : 'opacity-45 shadow-[0_0_0_1px_var(--line-strong)] hover:opacity-75')}>
        {done && job.settings.format !== 'mov' ? <video src={job.url!} controls loop muted playsInline autoPlay={!calm()} aria-label={`${name}, finished`} className="absolute inset-0 size-full bg-stage object-contain" /> : <Reel shape={shape} background={background} />}
        {!done && <button type="button" role="checkbox" aria-checked={ticked} aria-label={name} disabled={busy(job)} onClick={onTick} className="absolute inset-0 rounded-xl -outline-offset-4">
          {!busy(job) && <span className={cx('absolute top-3 right-3 flex size-8 items-center justify-center rounded-full', ticked ? 'bg-accent text-on-accent' : 'bg-[oklch(0_0_0/35%)] shadow-[inset_0_0_0_1.5px_oklch(1_0_0/55%)]')}>{ticked && <Check size={17} strokeWidth={2.5} />}</span>}
        </button>}
        {busy(job) && <span role="progressbar" aria-label={`Exporting ${name}`} aria-valuenow={Math.round(job!.progress)} className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[oklch(0_0_0/52%)]"><Ring value={job!.progress / 100} size={72} /></span>}
      </div>
      {busy(job) && <Tip label="Stop" side="top"><button type="button" aria-label={`Stop exporting ${name}`} onClick={() => void attempt(() => api('render.cancel', { id: job!.id }))} className={cx(round, 'absolute inset-0 m-auto size-10 text-[oklch(1_0_0)]')}><Square size={16} fill="currentColor" /></button></Tip>}
      {!job && making && <Tip label="Stop arranging" side="top"><button type="button" aria-label={`Stop arranging ${name}`} onClick={onStop} className={cx(round, 'absolute bottom-3 left-3 size-11 bg-[oklch(0_0_0/62%)] text-[oklch(1_0_0)]')}><Ring value={making.progress} size={40} /><Square size={11} fill="currentColor" className="absolute" /></button></Tip>}
      {!job && !making && shape.todo > 0 && <Tip label={`Arrange for this shape · ${shape.todo} ${shape.todo === 1 ? 'scene' : 'scenes'}`} side="top"><button type="button" aria-label={`Arrange ${shape.todo} ${shape.todo === 1 ? 'scene' : 'scenes'} for ${name}`} disabled={!canArrange} onClick={onArrange} className={cx(round, 'absolute bottom-3 left-3 size-10 bg-[oklch(0_0_0/62%)] text-[oklch(1_0_0)] hover:bg-accent hover:text-on-accent')}><WandSparkles size={17} /></button></Tip>}
      {fault && !making && !busy(job) && <Popover.Root>
        <Popover.Trigger aria-label={`What went wrong with ${name}`} className={cx(round, 'absolute top-3 left-3 size-8 bg-[oklch(0_0_0/62%)] text-bad')}><CircleAlert size={17} /></Popover.Trigger>
        <Popover.Portal><Popover.Positioner side="top" sideOffset={10} className="z-[60]"><Popover.Popup className="pop max-h-60 max-w-96 overflow-auto rounded-2xl bg-panel p-4 text-sm shadow-(--shadow) outline-none"><Popover.Title className="selectable font-normal whitespace-pre-wrap">{fault}</Popover.Title></Popover.Popup></Popover.Positioner></Popover.Portal>
      </Popover.Root>}
    </div>
  )
}

const FPS = [24, 25, 30, 50, 60]
type Choice = Pick<RenderSettings, 'quality' | 'format' | 'fps'>
function Options({ value, own, onChange }: { value: Choice; own: number; onChange: (v: Choice) => void }) {
  return (
    <Popover.Root>
      {/* No hint of its own: it opens with the focus that comes back here, and would take the Escape meant for the screen. */}
      <Popover.Trigger aria-label="Options" className={cx(round, 'size-11 text-fg-2 hover:bg-hover hover:text-fg')}><Ellipsis size={17} /></Popover.Trigger>
      <Popover.Portal><Popover.Positioner side="top" sideOffset={12} className="z-[60]">
        <Popover.Popup className="pop flex w-60 flex-col gap-2 rounded-2xl bg-panel p-3 shadow-(--shadow) outline-none">
          <Popover.Title className="sr-only">Options</Popover.Title>
          <Select label="Quality" value={value.quality} onChange={(quality) => onChange({ ...value, quality })} options={[{ value: 'draft', label: 'Quick draft' }, { value: 'looks', label: 'Good' }, { value: 'delivery', label: 'Best' }]} />
          <Select label="Format" value={value.format} onChange={(format) => onChange({ ...value, format })} options={[{ value: 'mp4', label: 'MP4' }, { value: 'webm', label: 'WebM' }, { value: 'mov', label: 'MOV (ProRes)' }]} />
          <Select label="Frame rate" value={String(value.fps)} onChange={(v) => onChange({ ...value, fps: Number(v) })} options={[...new Set([own, ...FPS])].sort((a, b) => a - b).map((f) => ({ value: String(f), label: `${f} fps` }))} />
        </Popover.Popup>
      </Popover.Positioner></Popover.Portal>
    </Popover.Root>
  )
}

function Screen({ project }: { project: Project }) {
  const settings = useApp((s) => s.settings!), renders = useApp((s) => s.renders), editor = useActionEditor('version')
  const [view, setView] = useState<ShapesView | null>(null), [choice, setChoice] = useState<Choice>({ quality: settings.renderQuality, format: 'mp4', fps: project.fps }), [starting, setStarting] = useState(false)
  const [ticked, setTicked] = useState<string[]>(() => { try { const kept = JSON.parse(localStorage.getItem(`${REMEMBER}:${project.id}`) ?? 'null') as unknown; return Array.isArray(kept) && kept.length ? kept.map(String) : ['own'] } catch { return ['own'] } })
  /** The export of each shape this screen shows: those still at work when it opened, then those it starts. */
  const [jobs, setJobs] = useState<Record<string, string>>(() => Object.fromEntries(renders.filter((r) => r.projectId === project.id && !r.settings.variant && busy(r)).map((r) => [r.settings.shape ?? 'own', r.id])))
  const load = useCallback(() => void api('compose.shapes', { projectId: project.id }).then(setView, () => {}), [project.id])
  useEffect(() => {
    load()
    let timer: ReturnType<typeof setTimeout> | undefined
    const off = window.studio.onEvent((e) => { if (e.type === 'compose-changed' && e.projectId === project.id) { clearTimeout(timer); timer = setTimeout(load, 80) } })
    return () => { off(); clearTimeout(timer) }
  }, [load])
  const stage = useRef<HTMLDivElement>(null), [room, setRoom] = useState({ w: 0, h: 0 })
  useEffect(() => { const o = new ResizeObserver(([e]) => setRoom({ w: e.contentRect.width, h: e.contentRect.height })); o.observe(stage.current!); return () => o.disconnect() }, [])

  const shapes = view?.shapes ?? [], jobOf = (s: ShapeView) => { const j = renders.find((r) => r.id === jobs[keyOf(s)]); return j?.status === 'cancelled' ? undefined : j }
  const tick = (key: string) => setTicked((list) => { const next = list.includes(key) ? list.filter((k) => k !== key) : [...list, key]; localStorage.setItem(`${REMEMBER}:${project.id}`, JSON.stringify(next)); return next })
  const chosen = shapes.filter((s) => ticked.includes(keyOf(s))), open = chosen.filter((s) => { const j = jobOf(s); return !j || ['failed', 'interrupted'].includes(j.status) })
  const finished = shapes.map(jobOf).filter((j) => j?.status === 'completed'), working = shapes.some((s) => busy(jobOf(s))), arranging = open.some((s) => s.making)
  const arrange = async (s: ShapeView) => { const editorId = await editor.start(); if (editorId && s.shape) await attempt(() => api('compose.do', { projectId: project.id, op: { do: 'fit', shape: s.shape!, editorId } }), 'Not started') }
  const start = async () => {
    setStarting(true)
    for (const s of open) {
      const job = await attempt(() => api('render.enqueue', { projectId: project.id, settings: { preset: 'custom', resolution: 'native', gpu: settings.renderGpu, ...choice, ...(s.own ? {} : { shape: s.shape! }) } }), `${nameOf(s)} was not started`)
      if (job) setJobs((now) => ({ ...now, [keyOf(s)]: job.id }))
    }
    setStarting(false)
  }
  // Every shape gets the same area rather than the same height, so none looks more important, and all fit side by side.
  const GAP = 48, ratio = (s: ShapeView) => s.width / s.height
  const size = Math.min(...[460, room.h && Math.min(...shapes.map((s) => (room.h - 16) * Math.sqrt(ratio(s)))), room.w && (room.w - GAP * shapes.length) / Math.max(1, shapes.reduce((n, s) => n + Math.sqrt(ratio(s)), 0))].filter((n): n is number => !!n && n > 0))

  return <>
    <div ref={stage} className="flex min-h-0 flex-1 items-center justify-center" style={{ gap: GAP }}>
      {view && shapes.map((s, i) => <div key={keyOf(s)} className="rise" style={{ '--i': i } as React.CSSProperties}><Tile shape={s} height={size / Math.sqrt(ratio(s))} background={view.background} ticked={ticked.includes(keyOf(s))} job={jobOf(s)}
        onTick={() => tick(keyOf(s))} onArrange={() => void arrange(s)} onStop={() => void attempt(() => api('compose.do', { projectId: project.id, op: { do: 'unfit', shape: s.shape! } }))} canArrange={editor.ready && !working} /></div>)}
    </div>
    <div className="flex h-28 shrink-0 items-center justify-center gap-3">
      <div className="flex flex-1 items-center justify-end gap-3">
        {view?.stuck && <span role="status" className="flex min-w-0 items-center gap-2 text-sm text-fg-2"><CircleAlert size={15} className="shrink-0 text-warn" /><span className="truncate" title={view.stuck.message}>{view.stuck.limit ? 'Limit reached' : view.stuck.message}</span>
          <Button className="!rounded-full" disabled={!editor.ready} onClick={async () => { const editorId = await editor.start(); if (editorId) void attempt(() => api('compose.do', { projectId: project.id, op: { do: 'carryOn', editorId } })) }}>Carry on</Button></span>}
        {!!view?.unmade && !view.stuck && <span role="status" className="flex items-center gap-2 text-sm text-fg-2"><CircleAlert size={15} className="text-warn" />{view.unmade} not made yet</span>}
      </div>
      {!open.length && finished.length > 0 && !working
        ? <Button variant="primary" size="lg" icon={FolderOpen} className="!h-12 !px-8 !text-base" onClick={() => void attempt(() => api('shell.reveal', { path: finished[0]!.output }), 'Folder unavailable')}>Show files</Button>
        : <Button variant="primary" size="lg" icon={Upload} className="!h-12 !px-8 !text-base" busy={starting} disabled={!open.length || arranging} onClick={() => void start()}>Export</Button>}
      <div className="flex flex-1 items-center gap-2"><Options value={choice} own={project.fps} onChange={setChoice} />{shapes.some((s) => s.todo || s.making) && <ActionEditor choice={editor} />}</div>
    </div>
  </>
}

export function ExportScreen({ project, open, onClose }: { project: Project; open: boolean; onClose: () => void }) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="scrim fixed inset-0 z-40 bg-[color-mix(in_oklab,var(--chrome)_78%,transparent)] backdrop-blur-md" />
        <Dialog.Popup data-testid="export" className="modal-fill fixed inset-x-0 top-11 bottom-0 z-50 flex flex-col px-8 outline-none">
          <header className="flex h-12 shrink-0 items-center justify-end"><Dialog.Title className="sr-only">Export</Dialog.Title><Dialog.Close render={<IconButton label="Close" icon={X} className="!size-9 !rounded-full" />} /></header>
          <Screen project={project} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
