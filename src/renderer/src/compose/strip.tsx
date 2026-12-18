/** The video as a row of its scenes. Drag one to move it, drag its edge to change how long it lasts. */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKey, type PointerEvent as ReactPointer } from 'react'
import { Pause, Play, Plus } from 'lucide-react'
import { NEW_SCENE, type SceneView } from '@shared/compose'
import { cx } from '../lib'
import { Tip } from '../ui'
import { calm } from '../pages/parts-ui'
import { toggle, useWork } from '../workspace/store'
import type { Compose } from './use-compose'

const GAP = 10, MIN = 76, GLIDE = 'transform 260ms var(--ease-out-strong), width 260ms var(--ease-out-strong)'

/** How far along something is. */
function Ring({ value, size = 34 }: { value: number; size?: number }) {
  const r = size / 2 - 2.5, around = 2 * Math.PI * r, circle = { cx: size / 2, cy: size / 2, r, fill: 'none', strokeWidth: 3 }
  return (
    <svg aria-hidden width={size} height={size} className="-rotate-90">
      <circle {...circle} stroke="oklch(1 0 0 / 28%)" />
      {value > 0 && <circle {...circle} stroke="var(--accent)" strokeLinecap="round" strokeDasharray={around} strokeDashoffset={around * (1 - value)} style={{ transition: 'stroke-dashoffset 600ms var(--ease-out-strong)' }} />}
    </svg>
  )
}

interface Edge { id: string; left: number; width: number; start: number; length: number }
/** Where the video is, moved without redrawing the row. */
function Playhead({ edges }: { edges: Edge[] }) {
  const line = useRef<HTMLSpanElement>(null), now = useRef(edges)
  now.current = edges
  const place = (time: number) => {
    const e = now.current.find((x) => time < x.start + x.length - 0.0001) ?? now.current.at(-1)
    if (line.current && e) line.current.style.transform = `translateX(${e.left + e.width * Math.min(1, Math.max(0, (time - e.start) / e.length))}px)`
  }
  useLayoutEffect(() => place(useWork.getState().time))
  useEffect(() => useWork.subscribe((s) => place(s.time)), [])
  return <span ref={line} aria-hidden className="pointer-events-none absolute -top-1.5 -bottom-1.5 left-0 z-10 w-0.5 rounded-full bg-fg shadow-[0_0_10px_var(--accent)]" />
}

type Drag = { id: string; kind: 'move' | 'edge'; x: number; dx: number; moved: boolean }
const stateOf = (s: SceneView) => s.making?.state === 'making' ? s.making.detail : s.making?.state === 'waiting' ? 'Waiting' : s.making ? 'Not made' : s.problem ? 'Problem' : ''

export function Strip({ c, onDescribe }: { c: Compose; onDescribe: () => void }) {
  const { view, places, selected } = c, playing = useWork((s) => s.playing), ready = useWork((s) => s.ready)
  const last = useRef(new Map<string, string>()), row = useRef<HTMLDivElement>(null), [room, setRoom] = useState(900), [drag, setDrag] = useState<Drag | null>(null)
  useLayoutEffect(() => { const o = new ResizeObserver(([e]) => setRoom(e.contentRect.width)); o.observe(row.current!); return () => o.disconnect() }, [])
  const scale = Math.min(84, Math.max(30, (room - 90 - places.length * GAP) / Math.max(view.duration, 0.1)))
  const length = (p: (typeof places)[number]) => drag?.kind === 'edge' && drag.moved && drag.id === p.scene.id ? Math.min(60, Math.max(0.5, Math.round((p.length + drag.dx / scale) * 10) / 10)) : p.length
  // After a change the picture before it stays until the new one is taken.
  for (const s of view.scenes) if (s.still) last.current.set(s.id, s.still)
  let left = 0
  const edges: Edge[] = places.map((p) => { const width = Math.max(MIN, length(p) * scale), e = { id: p.scene.id, left, width, start: p.start, length: p.length }; left += width + GAP; return e })
  const held = drag?.kind === 'move' && drag.moved ? edges.find((e) => e.id === drag.id) : undefined
  // Where it would land: after every other scene whose middle it has passed.
  const middle = held ? held.left + held.width / 2 + drag!.dx : 0, from = held ? edges.indexOf(held) : -1, to = held ? edges.filter((e) => e !== held && e.left + e.width / 2 < middle).length : -1
  const shift = (i: number) => !held || i === from ? 0 : i > from && i <= to ? -(held.width + GAP) : i < from && i >= to ? held.width + GAP : 0
  const reach = (id: string) => row.current?.querySelector<HTMLElement>(`[data-scene="${id}"]`)
  useEffect(() => { if (selected) reach(selected)?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }) }, [selected, view.scenes.length])

  const grab = (e: ReactPointer, id: string, kind: Drag['kind']) => { if (e.button) return; e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); setDrag({ id, kind, x: e.clientX, dx: 0, moved: false }) }
  const move = (e: ReactPointer) => setDrag((d) => d && { ...d, dx: e.clientX - d.x, moved: d.moved || Math.abs(e.clientX - d.x) > 4 })
  const drop = async () => {
    const d = drag, p = places.find((x) => x.scene.id === d?.id)
    if (!d || !p) return setDrag(null)
    if (d.kind === 'move' && !d.moved) c.select(d.id)
    else if (d.kind === 'edge' && d.moved) await c.run({ do: 'length', sceneId: d.id, seconds: length(p) })
    else if (d.moved && to !== from) await c.run({ do: 'move', sceneId: d.id, to })
    setDrag(null)
  }
  const dragging = (id: string, kind: Drag['kind']) => ({ onPointerDown: (e: ReactPointer) => grab(e, id, kind), onPointerMove: move, onPointerUp: () => void drop(), onPointerCancel: () => setDrag(null) })
  /** Arrows go along the row; with Alt they move the scene, with Shift they change its length. */
  const keys = (e: ReactKey, s: SceneView, i: number) => {
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
    if (!step && !['Delete', 'Backspace', 'Enter', ' '].includes(e.key)) return
    e.preventDefault(); e.stopPropagation()
    if (e.key === 'Enter' || e.key === ' ') return c.select(s.id)
    if (!step) return void c.remove(s.id)
    if (e.altKey) return void c.run({ do: 'move', sceneId: s.id, to: Math.max(0, i + step) })
    if (e.shiftKey) return void c.run({ do: 'length', sceneId: s.id, seconds: Math.max(0.5, Math.round((places[i].length + step * 0.1) * 10) / 10) })
    const next = view.scenes[i + step]
    if (next) { c.select(next.id); reach(next.id)?.querySelector('button')?.focus() }
  }

  return (
    <div className="flex h-[140px] shrink-0 items-center gap-5 px-1">
      <button type="button" aria-label={playing ? 'Pause' : 'Play'} disabled={!ready || !view.scenes.length} onClick={toggle}
        className="flex size-14 shrink-0 items-center justify-center rounded-full bg-fg text-chrome shadow-[0_10px_40px_-10px_var(--accent)] transition-[transform,opacity] duration-150 ease-out-strong hover:scale-105 active:scale-95 disabled:opacity-30">
        {playing ? <Pause size={20} fill="currentColor" strokeWidth={0} /> : <Play size={20} fill="currentColor" strokeWidth={0} className="ml-0.5" />}
      </button>
      <div ref={row} className="no-scrollbar min-w-0 flex-1 overflow-x-auto py-5 pl-1">
        <div className="relative h-24" style={{ width: left + 76 }}>
          <div role="list" aria-label="Scenes" data-testid="scenes">
            {view.scenes.map((s, i) => {
              const e = edges[i], on = s.id === selected, grabbed = held?.id === s.id, sizing = drag?.kind === 'edge' && drag.moved && drag.id === s.id, making = s.making, words = stateOf(s), shown = s.still ?? last.current.get(s.id)
              return (
                <div key={s.id === NEW_SCENE ? `new ${i}` : s.id} role="listitem" data-scene={s.id} data-state={making?.state ?? (s.problem ? 'problem' : 'ready')} className={cx('appear absolute top-0 h-full', grabbed && 'z-20')}
                  style={{ width: e.width, transform: `translateX(${e.left + (grabbed ? drag!.dx : shift(i))}px)${grabbed ? ' scale(1.04)' : ''}`, transition: grabbed || sizing ? 'none' : GLIDE } as CSSProperties}>
                  <button type="button" aria-label={`Scene ${i + 1}: ${s.name}${words ? `, ${words}` : ''}`} aria-pressed={on} {...dragging(s.id, 'move')} onKeyDown={(x) => keys(x, s, i)}
                    className={cx('relative block size-full touch-none overflow-hidden rounded-xl bg-raised outline-offset-4 transition-shadow duration-200', on ? 'shadow-[0_0_0_2px_var(--chrome),0_0_0_4px_var(--accent),0_14px_40px_-14px_var(--accent)]' : 'shadow-[0_0_0_1px_var(--glass-edge)] hover:shadow-[0_0_0_1.5px_var(--line-strong)]')}>
                    {!shown && (s.clip ? <video src={s.clip} muted loop playsInline autoPlay={!calm()} className="size-full object-cover" /> : <span className="skeleton block size-full" />)}
                    {shown && <img key={shown} src={shown} alt="" draggable={false} className="appear size-full object-cover" />}
                    {making && making.state !== 'failed' && <span className="absolute inset-0 flex items-center justify-center bg-[oklch(0_0_0/48%)]"><Ring value={making.progress} /></span>}
                    {(making?.state === 'failed' || (!making && s.problem)) && <span className="absolute top-2 left-2 size-2.5 rounded-full bg-bad shadow-[0_0_0_2px_oklch(0_0_0/55%)]" />}
                  </button>
                  <span aria-hidden data-testid="scene-edge" {...dragging(s.id, 'edge')} className="group/edge absolute inset-y-0 -right-2 z-10 flex w-4 cursor-ew-resize touch-none items-center justify-center">
                    <span className={cx('h-9 w-1 rounded-full bg-fg transition-opacity duration-150', sizing ? 'opacity-100' : 'opacity-0 group-hover/edge:opacity-80')} />
                  </span>
                  {sizing && <span className="tnum pointer-events-none absolute -top-5 right-0 rounded-full bg-fg px-2 text-xs font-semibold text-chrome">{length(places[i]).toFixed(1)}s</span>}
                </div>
              )
            })}
          </div>
          {!!edges.length && !held && <Playhead edges={edges} />}
          <div className="absolute top-0 h-full" style={{ transform: `translateX(${left}px)`, transition: drag ? 'none' : GLIDE }}>
            <Tip label="Describe a scene" side="top">
              <button type="button" aria-label="New scene" onClick={onDescribe} className="flex h-full w-[68px] items-center justify-center rounded-xl border border-dashed border-line-strong text-fg-3 transition-colors duration-150 hover:border-accent hover:text-accent"><Plus size={20} strokeWidth={1.5} /></button>
            </Tip>
          </div>
        </div>
      </div>
    </div>
  )
}
