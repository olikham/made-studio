/**
 * The studio as a slowly turning constellation: every client, project, editor and asset is a point of light,
 * linked as in the Graph view. Shown at the top of Home. Hover names a point; click opens it.
 */
import { useEffect, useRef } from 'react'
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from 'd3-force'
import { glow, readPalette, withAlpha, type Palette } from './graph'
import { openNode, useStudioGraph, type GNode, type NodeKind } from './studio-graph'
import { useApp } from './lib'

type Point = { id: string; node: GNode | null; kind: NodeKind; r: number; x: number; y: number; z: number } & SimulationNodeDatum
const SIZE: Record<NodeKind, number> = { client: 4.2, brand: 3, project: 3.6, asset: 1.6, tag: 2.4, editor: 3.4, invoice: 2.2 }
const NAMED = new Set<NodeKind>(['client', 'project', 'editor'])
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** With almost nothing saved yet, a quiet made-up cluster stands in so the sky is never empty. */
function filler(n: number): { points: Point[]; links: [number, number][] } {
  const kinds: NodeKind[] = ['project', 'asset', 'asset', 'tag', 'client', 'asset', 'editor']
  const points = Array.from({ length: n }, (_, i): Point => {
    const kind = kinds[i % kinds.length]
    return { id: `f${i}`, node: null, kind, r: SIZE[kind] * 0.8, x: (Math.random() - 0.5) * 300, y: (Math.random() - 0.5) * 300, z: 0 }
  })
  const links: [number, number][] = points.slice(1).map((_, i) => [i + 1, Math.floor(Math.random() * (i + 1))])
  return { points, links }
}

export function Constellation({ className }: { className?: string }) {
  const graph = useStudioGraph()
  const theme = useApp((s) => s.settings?.theme)
  const accent = useApp((s) => s.settings?.accent)
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const scene = useRef<{ points: Point[]; links: [Point, Point][]; radius: number }>({ points: [], links: [], radius: 1 })
  const palette = useRef<Palette | null>(null)

  useEffect(() => { palette.current = null }, [theme, accent])

  // Lay the points out once per change with the same forces as the Graph view, then give each a depth.
  useEffect(() => {
    const real = graph.nodes.filter((n) => n.kind !== 'invoice')
    let points: Point[], pairs: [number, number][]
    if (real.length >= 6) {
      const index = new Map(real.map((n, i) => [n.id, i]))
      points = real.map((n) => ({ id: n.id, node: n, kind: n.kind, r: SIZE[n.kind], x: (Math.random() - 0.5) * 200, y: (Math.random() - 0.5) * 200, z: 0 }))
      pairs = graph.links.filter((l) => index.has(l.source) && index.has(l.target)).map((l) => [index.get(l.source)!, index.get(l.target)!])
    } else ({ points, links: pairs } = filler(46))
    const sim = forceSimulation<Point>(points)
      .force('charge', forceManyBody<Point>().strength((p) => (p.kind === 'asset' ? -30 : -120)))
      .force('link', forceLink<Point, { source: Point; target: Point }>(pairs.map(([a, b]) => ({ source: points[a], target: points[b] }))).distance(46).strength(0.6))
      .force('x', forceX(0).strength(0.06)).force('y', forceY(0).strength(0.06))
      .force('collide', forceCollide<Point>((p) => p.r + 4))
      .stop()
    for (let i = 0; i < 240; i++) sim.tick()
    const radius = Math.max(60, ...points.map((p) => Math.hypot(p.x!, p.y!)))
    for (const p of points) p.z = (Math.random() - 0.5) * radius * 0.9
    scene.current = { points, links: pairs.map(([a, b]) => [points[a], points[b]]), radius }
  }, [graph.nodes, graph.links])

  useEffect(() => {
    const c = canvas.current!, box = wrap.current!
    const ctx = c.getContext('2d')!
    let width = 0, height = 0, ratio = 1, frame = 0
    const mouse = { x: 0, y: 0, tx: 0, ty: 0, inside: false }
    let hover: Point | null = null
    const still = reduced()
    const resize = () => {
      ratio = window.devicePixelRatio || 1
      width = box.clientWidth; height = box.clientHeight
      c.width = Math.round(width * ratio); c.height = Math.round(height * ratio)
      c.style.width = `${width}px`; c.style.height = `${height}px`
      if (still) draw(0)
    }
    const projected: { p: Point; sx: number; sy: number; s: number; depth: number }[] = []

    function draw(now: number) {
      const p = (palette.current ??= readPalette())
      const { points, links, radius } = scene.current
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.clearRect(0, 0, width, height)
      mouse.x += (mouse.tx - mouse.x) * 0.06; mouse.y += (mouse.ty - mouse.y) * 0.06
      const turn = now / 1000 * 0.07 + mouse.x * 0.35
      const tilt = -0.32 + mouse.y * 0.18
      const scale = (Math.min(width * 0.8, height * 1.1) / 2) / radius
      const cx = width * 0.5, cy = height * 0.52, focal = radius * 3.2
      const [cosT, sinT, cosX, sinX] = [Math.cos(turn), Math.sin(turn), Math.cos(tilt), Math.sin(tilt)]

      projected.length = 0
      const at = new Map<Point, (typeof projected)[number]>()
      for (const pt of points) {
        const x1 = pt.x! * cosT + pt.z * sinT, z1 = -pt.x! * sinT + pt.z * cosT
        const y2 = pt.y! * cosX - z1 * sinX, z2 = pt.y! * sinX + z1 * cosX
        const s = focal / (focal - z2)
        const item = { p: pt, sx: cx + x1 * scale * s, sy: cy + y2 * scale * s, s, depth: (z2 / radius + 1) / 2 }
        projected.push(item); at.set(pt, item)
      }
      projected.sort((a, b) => a.depth - b.depth)

      ctx.lineWidth = 0.7
      for (const [a, b] of links) {
        const pa = at.get(a)!, pb = at.get(b)!
        const lit = hover && (hover === a || hover === b)
        ctx.strokeStyle = lit ? withAlpha(p.accent, 0.7) : withAlpha(p.line.replace(/\s*\/\s*[\d.]+%?\s*\)$/, ')'), 0.08 + 0.3 * Math.min(pa.depth, pb.depth))
        ctx.beginPath(); ctx.moveTo(pa.sx, pa.sy); ctx.lineTo(pb.sx, pb.sy); ctx.stroke()
      }

      ctx.globalCompositeOperation = p.dark ? 'lighter' : 'source-over'
      for (const { p: pt, sx, sy, s, depth } of projected) {
        const color = p.kinds[pt.kind]
        const size = pt.r * s * (pt === hover ? 1.5 : 1)
        const halo = size * (p.dark ? 16 : 7) * (0.55 + depth * 0.75)
        ctx.globalAlpha = 0.45 + depth * 0.55
        ctx.drawImage(glow(color), sx - halo / 2, sy - halo / 2, halo, halo)
        ctx.fillStyle = p.dark ? withAlpha('oklch(0.98 0.01 90)', 0.85) : color
        ctx.beginPath(); ctx.arc(sx, sy, Math.max(0.9, size * 0.55), 0, Math.PI * 2); ctx.fill()
      }
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = 'source-over'

      ctx.font = '500 11px "Inter Variable", sans-serif'
      ctx.textAlign = 'center'
      for (const { p: pt, sx, sy, s, depth } of projected) {
        if (!pt.node || !(pt === hover || (NAMED.has(pt.kind) && depth > 0.55))) continue
        ctx.fillStyle = pt === hover ? p.label : withAlpha(p.labelDim, Math.min(1, (depth - 0.55) * 3))
        ctx.fillText(pt.node.label.length > 26 ? `${pt.node.label.slice(0, 25)}…` : pt.node.label, sx, sy + pt.r * s + 14)
      }
    }

    const loop = (now: number) => {
      frame = requestAnimationFrame(loop)
      if (document.visibilityState === 'visible') draw(now)
    }
    const pick = (e: PointerEvent) => {
      const rect = c.getBoundingClientRect()
      const x = e.clientX - rect.left, y = e.clientY - rect.top
      mouse.tx = x / rect.width - 0.5; mouse.ty = y / rect.height - 0.5
      let best: Point | null = null, dist = 16
      for (const it of projected) {
        const d = Math.hypot(it.sx - x, it.sy - y)
        if (it.p.node && d < dist) { dist = d; best = it.p }
      }
      hover = best
      c.style.cursor = best ? 'pointer' : 'default'
      c.title = best?.node ? `${best.node.label}${best.node.detail ? ` · ${best.node.detail}` : ''}` : ''
      if (still) draw(0)
    }
    const leave = () => { mouse.tx = 0; mouse.ty = 0; hover = null; c.style.cursor = 'default'; if (still) draw(0) }
    const click = () => { if (hover?.node) openNode(hover.node) }
    c.addEventListener('pointermove', pick)
    c.addEventListener('pointerleave', leave)
    c.addEventListener('click', click)
    const observer = new ResizeObserver(resize)
    observer.observe(box); resize()
    if (!still) frame = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(frame); observer.disconnect()
      c.removeEventListener('pointermove', pick); c.removeEventListener('pointerleave', leave); c.removeEventListener('click', click)
    }
  }, [])

  return (
    <div ref={wrap} className={className} aria-hidden>
      <canvas ref={canvas} className="block" />
    </div>
  )
}
