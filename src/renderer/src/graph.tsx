/** Graph view: the whole studio as a constellation of linked notes, drawn on a canvas. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation, type SimulationNodeDatum } from 'd3-force'
import { Maximize2, Network, Search } from 'lucide-react'
import { statusLabel } from '@shared/mode'
import { cx, useApp, useBusiness } from './lib'
import { Button, Empty, IconButton, Input, Segmented } from './ui'
import { around, kindsFor, KIND_LABEL, KIND_SINGULAR, NODE_KINDS, openNode, refOf, useStudioGraph, type GNode, type NodeKind, type StudioGraph } from './studio-graph'

type SimNode = GNode & SimulationNodeDatum & { r: number }
type SimLink = { source: SimNode | string; target: SimNode | string }
type Scope = 'local' | 'all'

const BASE: Record<NodeKind, number> = { client: 6.5, brand: 4, project: 5, asset: 2.4, tag: 3.2, editor: 4.6, invoice: 3.4 }
/** Kinds whose names show at normal zoom; the rest appear when zoomed in or highlighted. */
const NAMED = new Set<NodeKind>(['client', 'project', 'editor', 'tag', 'brand'])
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

const stored = <T,>(name: string, fallback: T): T => { try { return (JSON.parse(localStorage.getItem(name) ?? 'null') as T) ?? fallback } catch { return fallback } }
export const withAlpha = (color: string, a: number) => color.replace(/\)\s*$/, ` / ${a})`)

export interface Palette { space: string; line: string; label: string; labelDim: string; accent: string; dark: boolean; kinds: Record<NodeKind, string> }
export function readPalette(): Palette {
  const css = getComputedStyle(document.documentElement)
  const v = (name: string) => css.getPropertyValue(name).trim()
  return {
    space: v('--space'), line: v('--graph-line'), label: v('--fg-2'), labelDim: v('--fg-4'), accent: v('--accent'),
    dark: document.documentElement.dataset.theme !== 'light',
    kinds: Object.fromEntries(NODE_KINDS.map((k) => [k, v(`--node-${k}`)])) as Record<NodeKind, string>
  }
}

/** A soft round glow drawn once per colour and stamped for every node. */
const sprites = new Map<string, HTMLCanvasElement>()
export function glow(color: string): HTMLCanvasElement {
  let sprite = sprites.get(color)
  if (sprite) return sprite
  sprite = document.createElement('canvas')
  sprite.width = sprite.height = 96
  const g = sprite.getContext('2d')!
  const grad = g.createRadialGradient(48, 48, 0, 48, 48, 48)
  grad.addColorStop(0, withAlpha(color, 0.55))
  grad.addColorStop(0.22, withAlpha(color, 0.22))
  grad.addColorStop(0.55, withAlpha(color, 0.06))
  grad.addColorStop(1, withAlpha(color, 0))
  g.fillStyle = grad
  g.fillRect(0, 0, 96, 96)
  sprites.set(color, sprite)
  return sprite
}

interface Star { x: number; y: number; r: number; a: number; phase: number; drift: number }
const makeStars = (n: number): Star[] => Array.from({ length: n }, () => ({
  x: Math.random(), y: Math.random(), r: 0.4 + Math.random() * 1.1, a: 0.08 + Math.random() * 0.3, phase: Math.random() * Math.PI * 2, drift: 0.2 + Math.random() * 0.8
}))

export function GraphView() {
  const graph = useStudioGraph()
  const business = useBusiness()
  const selected = useApp((s) => s.selected)
  const theme = useApp((s) => s.settings?.theme)
  const accent = useApp((s) => s.settings?.accent)
  const [scope, setScopeState] = useState<Scope>(() => stored('graph-scope', 'all'))
  const [hidden, setHiddenState] = useState<NodeKind[]>(() => stored('graph-hidden', []))
  const [depth, setDepthState] = useState(() => stored('graph-depth', 2))
  const [query, setQuery] = useState('')
  const setScope = (s: Scope) => { localStorage.setItem('graph-scope', JSON.stringify(s)); setScopeState(s) }
  const setDepth = (d: number) => { localStorage.setItem('graph-depth', JSON.stringify(d)); setDepthState(d) }
  const toggleKind = (k: NodeKind) => {
    const next = hidden.includes(k) ? hidden.filter((x) => x !== k) : [...hidden, k]
    localStorage.setItem('graph-hidden', JSON.stringify(next)); setHiddenState(next)
  }

  const selectedId = selected && graph.byId.has(selected.id) ? selected.id : null
  const local = scope === 'local' && !!selectedId

  // What is drawn: kinds that are switched on, and in local scope only what is near the selection.
  const visible = useMemo(() => {
    const near = local ? around(graph, selectedId!, depth) : null
    const nodes = graph.nodes.filter((n) => !hidden.includes(n.kind) && (!near || near.has(n.id)))
    const ids = new Set(nodes.map((n) => n.id))
    return { nodes, links: graph.links.filter((l) => ids.has(l.source) && ids.has(l.target)) }
  }, [graph, hidden, local, selectedId, depth])

  const counts = useMemo(() => Object.fromEntries(NODE_KINDS.map((k) => [k, graph.nodes.filter((n) => n.kind === k).length])) as Record<NodeKind, number>, [graph])

  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const view = useRef({ x: 0, y: 0, k: 1, fitted: false })
  const sim = useRef<Simulation<SimNode, SimLink> | null>(null)
  const simNodes = useRef(new Map<string, SimNode>())
  const simLinks = useRef<{ source: SimNode; target: SimNode }[]>([])
  const hover = useRef<string | null>(null)
  const dirty = useRef(true)
  const palette = useRef<Palette | null>(null)
  const live = useRef({ selectedId, query, neighbours: graph.neighbours })
  live.current = { selectedId, query: query.trim().toLowerCase(), neighbours: graph.neighbours }
  dirty.current = true

  useEffect(() => { palette.current = null; sprites.clear(); dirty.current = true }, [theme, accent])

  const fit = (animate = false) => {
    const box = wrap.current?.getBoundingClientRect()
    const list = [...simNodes.current.values()]
    if (!box || !list.length) return
    const xs = list.map((n) => n.x ?? 0), ys = list.map((n) => n.y ?? 0)
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    const k = Math.max(0.25, Math.min(2.2, Math.min((box.width - 120) / Math.max(1, x1 - x0), (box.height - 140) / Math.max(1, y1 - y0))))
    const target = { k, x: box.width / 2 - ((x0 + x1) / 2) * k, y: box.height / 2 + 10 - ((y0 + y1) / 2) * k }
    if (!animate || reduced()) { Object.assign(view.current, target); dirty.current = true; return }
    const from = { ...view.current }, start = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 260), e = 1 - Math.pow(1 - t, 3)
      view.current.k = from.k + (target.k - from.k) * e
      view.current.x = from.x + (target.x - from.x) * e
      view.current.y = from.y + (target.y - from.y) * e
      dirty.current = true
      if (t < 1) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }

  // Keep positions when the data changes; new nodes start beside something they link to.
  useEffect(() => {
    const previous = simNodes.current
    const next = new Map<string, SimNode>()
    for (const n of visible.nodes) {
      const degree = graph.neighbours.get(n.id)?.size ?? 0
      const r = BASE[n.kind] + (n.kind === 'asset' ? 0 : Math.min(6, Math.sqrt(degree) * 0.9))
      const old = previous.get(n.id)
      if (old) { next.set(n.id, Object.assign(old, n, { r })); continue }
      const anchor = [...(graph.neighbours.get(n.id) ?? [])].map((m) => previous.get(m)).find(Boolean)
      const angle = Math.random() * Math.PI * 2, spread = anchor ? 30 : 220 * Math.sqrt(Math.random())
      next.set(n.id, { ...n, r, x: (anchor?.x ?? 0) + Math.cos(angle) * spread, y: (anchor?.y ?? 0) + Math.sin(angle) * spread })
    }
    simNodes.current = next
    simLinks.current = visible.links.map((l) => ({ source: next.get(l.source)!, target: next.get(l.target)! }))
    const nodes = [...next.values()]
    if (!sim.current) {
      sim.current = forceSimulation<SimNode, SimLink>()
        .force('charge', forceManyBody<SimNode>().strength((n) => (n.kind === 'asset' ? -28 : -150)).distanceMax(520))
        .force('x', forceX<SimNode>(0).strength(0.045))
        .force('y', forceY<SimNode>(0).strength(0.045))
        .force('collide', forceCollide<SimNode>((n) => n.r + 3))
        .alphaDecay(0.03)
        .on('tick', () => { dirty.current = true })
    }
    const s = sim.current
    s.nodes(nodes)
    s.force('link', forceLink<SimNode, SimLink>(simLinks.current).id((n) => n.id)
      .distance((l) => ((l.source as SimNode).kind === 'asset' || (l.target as SimNode).kind === 'asset' ? 26 : 70))
      .strength(0.5))
    if (!view.current.fitted && nodes.length) {
      s.alpha(1); for (let i = 0; i < 160; i++) s.tick()
      fit(); view.current.fitted = true
      s.alpha(0.08).restart()
    } else s.alpha(reduced() ? 0 : 0.35).restart()
    if (reduced()) { for (let i = 0; i < 120; i++) s.tick(); s.stop(); dirty.current = true }
  }, [visible, graph.neighbours])

  // Fit again when the scope changes, so the neighbourhood fills the view.
  useEffect(() => { if (view.current.fitted) setTimeout(() => fit(true), 80) }, [local, selectedId && local ? selectedId : null])
  useEffect(() => () => { sim.current?.stop() }, [])

  // One drawing loop. It only paints when something changed, plus a slow star drift in dark theme.
  useEffect(() => {
    const c = canvas.current!, box = wrap.current!
    const ctx = c.getContext('2d')!
    const stars = makeStars(170)
    let frame = 0, width = 0, height = 0, ratio = 1, last = 0
    const resize = () => {
      ratio = window.devicePixelRatio || 1
      width = box.clientWidth; height = box.clientHeight
      c.width = Math.round(width * ratio); c.height = Math.round(height * ratio)
      c.style.width = `${width}px`; c.style.height = `${height}px`
      dirty.current = true
    }
    const observer = new ResizeObserver(resize)
    observer.observe(box); resize()
    const still = reduced()

    const draw = (now: number) => {
      frame = requestAnimationFrame(draw)
      const p = (palette.current ??= readPalette())
      const ambient = p.dark && !still && document.visibilityState === 'visible'
      if (!dirty.current && !(ambient && now - last > 33)) return
      dirty.current = false; last = now
      const { x, y, k } = view.current
      const { selectedId: sel, query: q, neighbours } = live.current
      const focus = hover.current ?? sel
      const lit = focus ? new Set([focus, ...(neighbours.get(focus) ?? [])]) : null
      const matches = q ? new Set([...simNodes.current.values()].filter((n) => n.label.toLowerCase().includes(q)).map((n) => n.id)) : null
      const on = (id: string) => (matches ? matches.has(id) : lit ? lit.has(id) : true)

      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.globalCompositeOperation = 'source-over'
      // In the dark theme the graph floats on the window's own night sky; the light theme keeps its paper.
      ctx.clearRect(0, 0, width, height)
      if (!p.dark) { ctx.fillStyle = p.space; ctx.fillRect(0, 0, width, height) }

      if (p.dark) {
        const t = now / 1000
        for (const s of stars) {
          const sx = ((s.x * width + x * 0.04 * s.drift + t * 2.2 * s.drift) % width + width) % width
          const sy = ((s.y * height + y * 0.04 * s.drift) % height + height) % height
          ctx.globalAlpha = s.a * (still ? 1 : 0.65 + 0.35 * Math.sin(t * 0.8 + s.phase))
          ctx.fillStyle = '#ffffff'
          ctx.beginPath(); ctx.arc(sx, sy, s.r, 0, Math.PI * 2); ctx.fill()
        }
        ctx.globalAlpha = 1
      }

      ctx.setTransform(ratio * k, 0, 0, ratio * k, ratio * x, ratio * y)
      // Links: faint threads; those touching the focus light up in the accent.
      ctx.lineWidth = 1 / k
      ctx.strokeStyle = p.line
      ctx.beginPath()
      for (const l of simLinks.current) {
        if (lit && (l.source.id === focus || l.target.id === focus)) continue
        ctx.globalAlpha = lit || matches ? 0.35 : 1
        ctx.moveTo(l.source.x!, l.source.y!); ctx.lineTo(l.target.x!, l.target.y!)
      }
      ctx.stroke()
      ctx.globalAlpha = 1
      if (lit) {
        ctx.strokeStyle = withAlpha(p.accent, 0.75)
        ctx.lineWidth = 1.4 / k
        ctx.beginPath()
        for (const l of simLinks.current) if (l.source.id === focus || l.target.id === focus) { ctx.moveTo(l.source.x!, l.source.y!); ctx.lineTo(l.target.x!, l.target.y!) }
        ctx.stroke()
      }

      // Glow first, added together so clusters bloom; then the solid cores on top.
      const nodes = [...simNodes.current.values()]
      if (p.dark) {
        ctx.globalCompositeOperation = 'lighter'
        for (const n of nodes) {
          const g = n.r * (n.id === focus ? 9 : 6.5)
          ctx.globalAlpha = on(n.id) ? 1 : 0.16
          ctx.drawImage(glow(p.kinds[n.kind]), n.x! - g, n.y! - g, g * 2, g * 2)
        }
        ctx.globalCompositeOperation = 'source-over'
      }
      for (const n of nodes) {
        ctx.globalAlpha = on(n.id) ? 1 : 0.22
        ctx.fillStyle = p.kinds[n.kind]
        ctx.beginPath(); ctx.arc(n.x!, n.y!, n.r, 0, Math.PI * 2); ctx.fill()
      }
      ctx.globalAlpha = 1
      const ring = sel ? simNodes.current.get(sel) : null
      if (ring) {
        ctx.strokeStyle = p.accent; ctx.lineWidth = 1.6 / k
        ctx.beginPath(); ctx.arc(ring.x!, ring.y!, ring.r + 4 / k + 1.5, 0, Math.PI * 2); ctx.stroke()
      }

      // Names in screen space so they stay crisp at any zoom.
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.textAlign = 'center'; ctx.textBaseline = 'top'
      for (const n of nodes) {
        const strong = n.id === focus || n.id === sel || (matches?.has(n.id) ?? false)
        const show = strong || (lit ? lit.has(n.id) : matches ? false : k > 1.5 || (NAMED.has(n.kind) && k > 0.55))
        if (!show) continue
        ctx.font = `${strong ? 600 : n.kind === 'client' ? 500 : 400} ${n.kind === 'client' || strong ? 12 : 11}px "Inter Variable", "Segoe UI", sans-serif`
        ctx.fillStyle = strong ? (p.dark ? '#fff' : p.label) : on(n.id) ? p.label : p.labelDim
        const text = n.label.length > 28 ? `${n.label.slice(0, 27)}…` : n.label
        ctx.fillText(text, x + n.x! * k, y + (n.y! + n.r) * k + (n.id === sel ? 10 : 5))
      }
    }
    frame = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(frame); observer.disconnect() }
  }, [])

  // Pointer: drag a node, drag the space to pan, wheel to zoom, click to select, double-click to open.
  const hit = (cx_: number, cy_: number): SimNode | null => {
    const { x, y, k } = view.current
    const wx = (cx_ - x) / k, wy = (cy_ - y) / k
    let best: SimNode | null = null, bestD = Infinity
    for (const n of simNodes.current.values()) {
      const d = Math.hypot(n.x! - wx, n.y! - wy)
      if (d < n.r + 6 / k && d < bestD) { best = n; bestD = d }
    }
    return best
  }
  const local_ = (e: { clientX: number; clientY: number }) => {
    const r = canvas.current!.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top] as const
  }
  const press = useRef<{ node: SimNode | null; sx: number; sy: number; vx: number; vy: number; moved: boolean } | null>(null)

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    canvas.current!.setPointerCapture(e.pointerId)
    const [sx, sy] = local_(e)
    const node = hit(sx, sy)
    press.current = { node, sx, sy, vx: view.current.x, vy: view.current.y, moved: false }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const [sx, sy] = local_(e)
    const p = press.current
    if (!p) {
      const n = hit(sx, sy)?.id ?? null
      if (n !== hover.current) { hover.current = n; dirty.current = true }
      return
    }
    if (!p.moved && Math.hypot(sx - p.sx, sy - p.sy) < 3) return
    p.moved = true
    if (p.node) {
      const { x, y, k } = view.current
      p.node.fx = (sx - x) / k; p.node.fy = (sy - y) / k
      if (!reduced()) sim.current?.alphaTarget(0.25).restart()
      else { p.node.x = p.node.fx; p.node.y = p.node.fy }
    } else {
      view.current.x = p.vx + sx - p.sx; view.current.y = p.vy + sy - p.sy
    }
    dirty.current = true
  }
  const onPointerUp = (e: React.PointerEvent) => {
    const p = press.current
    press.current = null
    if (!p) return
    if (p.node) { p.node.fx = null; p.node.fy = null; sim.current?.alphaTarget(0) }
    if (p.moved) return
    if (p.node) {
      useApp.getState().select(refOf(p.node))
    } else useApp.getState().select(null)
  }
  const onDoubleClick = (e: React.MouseEvent) => {
    const [sx, sy] = local_(e)
    const n = hit(sx, sy)
    if (n) openNode(n)
  }
  useEffect(() => {
    const c = canvas.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const [sx, sy] = local_(e)
      const v = view.current
      const k = Math.max(0.15, Math.min(5, v.k * Math.exp(-e.deltaY * 0.0015)))
      v.x = sx - ((sx - v.x) / v.k) * k; v.y = sy - ((sy - v.y) / v.k) * k; v.k = k
      dirty.current = true
    }
    c.addEventListener('wheel', wheel, { passive: false })
    return () => c.removeEventListener('wheel', wheel)
  }, [])

  const onKeyDown = (e: React.KeyboardEvent) => {
    const v = view.current
    const zoom = (f: number) => { const box = wrap.current!.getBoundingClientRect(); const k = Math.max(0.15, Math.min(5, v.k * f)); v.x = box.width / 2 - ((box.width / 2 - v.x) / v.k) * k; v.y = box.height / 2 - ((box.height / 2 - v.y) / v.k) * k; v.k = k; dirty.current = true }
    if (e.key === '+' || e.key === '=') zoom(1.25)
    else if (e.key === '-') zoom(0.8)
    else if (e.key === '0') fit(true)
    else if (e.key === 'Escape') useApp.getState().select(null)
    else if (e.key === 'Enter' && selectedId) openNode(graph.byId.get(selectedId)!)
    else return
    e.preventDefault()
  }

  const shown = visible.nodes.length
  return (
    <div className="relative h-full min-h-0 overflow-hidden in-data-[theme=light]:bg-(--space)" data-testid="graph-view">
      <h1 className="sr-only">Graph</h1>
      <div ref={wrap} className="absolute inset-0">
        <canvas
          ref={canvas} tabIndex={0} role="img"
          aria-label={`Graph of the studio: ${shown} items and ${visible.links.length} links. Click to select, double-click or Enter to open, plus and minus to zoom, 0 to fit.`}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
          onPointerLeave={() => { if (hover.current) { hover.current = null; dirty.current = true } }}
          onDoubleClick={onDoubleClick} onKeyDown={onKeyDown}
          className="block outline-none"
        />
      </div>

      {graph.ready && !graph.nodes.length && (
        <div className="absolute inset-0"><Empty icon={Network} title="Nothing to connect yet">{business ? 'Clients, projects, assets, editors and invoices' : 'Projects, assets and editors'} appear here as you add them, joined by what links them.</Empty></div>
      )}

      <div className="absolute top-3 left-3 flex items-center gap-2">
        <Segmented label="Graph scope" value={scope} onChange={setScope}
          options={[{ value: 'all', label: 'Whole studio' }, { value: 'local', label: 'Around selection' }]} />
        <label className="relative flex items-center">
          <span className="sr-only">Filter the graph</span>
          <Search size={13} className="pointer-events-none absolute left-2 text-fg-3" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find in graph" className="w-52 bg-panel/80 pl-7 backdrop-blur-sm"
            onKeyDown={(e) => { if (e.key === 'Escape') setQuery('') }} />
        </label>
        <IconButton label="Fit to view" keys="0" icon={Maximize2} onClick={() => fit(true)} className="bg-panel/80" />
      </div>
      {scope === 'local' && !selectedId && (
        <p className="absolute top-13 left-3 text-xs text-fg-3">Select something in the explorer or the graph to see what is around it.</p>
      )}

      <fieldset className="glass absolute top-3 right-3 flex w-48 flex-col gap-0.5 rounded-[16px] p-2.5">
        <legend className="sr-only">Show in the graph</legend>
        <p aria-hidden className="label px-1 pb-1">Show</p>
        {kindsFor(business).map((k) => (
          <label key={k} className={cx('flex h-6 items-center gap-2 rounded-sm px-1 text-xs hover:bg-hover has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent', hidden.includes(k) ? 'text-fg-4' : 'text-fg-2')}>
            <input type="checkbox" checked={!hidden.includes(k)} onChange={() => toggleKind(k)} className="sr-only" />
            <span aria-hidden className="size-2 rounded-full transition-opacity duration-100" style={{ background: `var(--node-${k})`, opacity: hidden.includes(k) ? 0.25 : 1, boxShadow: hidden.includes(k) ? 'none' : `0 0 6px var(--node-${k})` }} />
            <span className="flex-1">{KIND_LABEL[k]}</span>
            <span className="tnum text-fg-4">{counts[k]}</span>
          </label>
        ))}
        {local && (
          <label className="mt-1 flex flex-col gap-1 border-t border-line px-1 pt-2 text-xs text-fg-2">
            <span className="flex justify-between">Link depth<span className="tnum font-mono text-2xs">{depth}</span></span>
            <input type="range" min={1} max={4} value={depth} onChange={(e) => setDepth(Number(e.target.value))} className="accent-(--accent)" />
          </label>
        )}
      </fieldset>

      {selectedId && <NodeCard node={graph.byId.get(selectedId)!} graph={graph} />}
      <p className="pointer-events-none absolute bottom-3 left-3 text-2xs text-fg-4">Click to select · Double-click to open · Drag to move · Scroll to zoom</p>
    </div>
  )
}

/** The selected item and everything linked to it, floating over the graph. */
function NodeCard({ node, graph }: { node: GNode; graph: StudioGraph }) {
  const near = [...(graph.neighbours.get(node.id) ?? [])].map((id) => graph.byId.get(id)!).filter(Boolean)
  return (
    <aside aria-label={`${node.label} and what links to it`} aria-live="polite"
      className="absolute right-3 bottom-3 flex max-h-[55%] w-64 flex-col rounded-md border border-line bg-panel/90 shadow-(--shadow) backdrop-blur-sm">
      <div className="border-b border-line p-3">
        <p className="flex items-center gap-1.5 text-2xs text-fg-3">
          <span aria-hidden className="size-1.5 rounded-full" style={{ background: `var(--node-${node.kind})` }} />
          {KIND_SINGULAR[node.kind]}{node.status && ` · ${statusLabel(node.status, useApp.getState().settings!.businessTools)}`}
        </p>
        <p className="mt-0.5 truncate text-base font-semibold tracking-[-0.01em]">{node.label}</p>
        <Button size="sm" variant="primary" className="mt-2" onClick={() => openNode(node)}>Open</Button>
      </div>
      <div className="min-h-0 overflow-auto p-1.5">
        {!near.length && <p className="p-2 text-xs text-fg-3">Nothing links here yet.</p>}
        {NODE_KINDS.map((k) => {
          const list = near.filter((n) => n.kind === k).sort((a, b) => a.label.localeCompare(b.label))
          return list.length > 0 && (
            <section key={k} className="mb-1">
              <h3 className="label px-1.5 pt-1.5 pb-0.5">{KIND_LABEL[k]}</h3>
              {list.map((n) => (
                <button key={n.id} type="button" onClick={() => useApp.getState().select(refOf(n))} onDoubleClick={() => openNode(n)}
                  className="flex h-6.5 w-full items-center gap-2 rounded-sm px-1.5 text-left text-xs text-fg-2 hover:bg-hover hover:text-fg">
                  <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ background: `var(--node-${n.kind})` }} />
                  <span className="truncate">{n.label}</span>
                </button>
              ))}
            </section>
          )
        })}
      </div>
    </aside>
  )
}
