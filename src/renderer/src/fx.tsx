import { useEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import { useApp } from './lib'

/**
 * The window's light layer: a comet trail behind the pointer and a shockwave where you click. Off in
 * the full editor and the graph, where the pointer is a precision tool, and off entirely for reduced motion.
 */
type Spark = { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number }
type Wave = { x: number; y: number; t: number; dur: number; reach: number; width: number }

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const quiet = () => { const s = useApp.getState(); return !s.newProject && (s.page === 'graph' || (s.page === 'workspace' && !s.composing)) }
/** How long the comet's tail lasts, in milliseconds. */
const TAIL = 340
const last = { x: innerWidth / 2, y: innerHeight / 2, at: 0, key: 0 }

/**
 * Page changes crossfade in 180ms (styles.css). Keyboard navigation and reduced motion switch at once:
 * motion on a shortcut only slows down someone who already knows where they are going.
 */
export function installTransitions() {
  const go = useApp.getState().go
  addEventListener('keydown', () => { last.key = performance.now() }, { capture: true, passive: true })
  addEventListener('pointerdown', () => { last.at = performance.now() }, { capture: true, passive: true })
  useApp.setState({
    go(page, projectId, at) {
      const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown }
      const byKey = last.key > last.at
      if (page === useApp.getState().page || page === 'renders' || !doc.startViewTransition || still() || byKey) return go(page, projectId, at)
      // The page changes a moment later. A search opened in between stays open.
      useApp.setState({ palette: false })
      doc.startViewTransition(() => { const { palette } = useApp.getState(); flushSync(() => { go(page, projectId, at); useApp.setState({ palette }) }) })
    }
  })
}

export function Fx() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    const dpr = Math.min(2, devicePixelRatio || 1)
    let accent = '#fff'
    const readAccent = () => { accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#fff' }
    const resize = () => { canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr; readAccent() }
    resize()
    const sparks: Spark[] = [], waves: Wave[] = [], trail: { x: number; y: number; t: number }[] = []
    let raf = 0, prev = performance.now()
    const kick = () => { if (!raf) { prev = performance.now(); raf = requestAnimationFrame(frame) } }

    const move = (e: PointerEvent) => {
      if (still() || quiet() || e.pointerType === 'touch') { trail.length = 0; return }
      const now = performance.now()
      const p = trail[trail.length - 1]
      const steps = p ? Math.min(6, Math.ceil(Math.hypot(e.clientX - p.x, e.clientY - p.y) / 10)) : 1
      for (let i = 1; i <= steps; i++) {
        const x = p ? p.x + (e.clientX - p.x) * (i / steps) : e.clientX, y = p ? p.y + (e.clientY - p.y) * (i / steps) : e.clientY
        if (Math.random() < 0.55) sparks.push({ x, y, vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30 + 12, life: 0, max: 0.45 + Math.random() * 0.5, size: 0.8 + Math.random() * 1.8 })
      }
      trail.push({ x: e.clientX, y: e.clientY, t: now })
      kick()
    }
    const down = (e: PointerEvent) => {
      last.x = e.clientX; last.y = e.clientY; last.at = performance.now()
      if (still() || quiet()) return
      waves.push({ x: e.clientX, y: e.clientY, t: 0, dur: 520, reach: 70, width: 2 })
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2, v = 90 + Math.random() * 120
        sparks.push({ x: e.clientX, y: e.clientY, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, max: 0.4 + Math.random() * 0.3, size: 1 + Math.random() * 1.5 })
      }
      kick()
    }

    function frame(now: number) {
      const dt = Math.min(0.05, (now - prev) / 1000); prev = now
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, innerWidth, innerHeight)
      ctx.globalCompositeOperation = 'lighter'
      // The comet's tail: one curve through the last pointer positions, wide and soft underneath, thin and bright on top.
      while (trail.length && now - trail[0].t > TAIL) trail.shift()
      ctx.lineCap = 'round'
      for (const [width, strength, colour] of [[16, 0.1, accent], [6, 0.35, accent], [2, 0.8, '#fff']] as const) {
        ctx.strokeStyle = colour
        for (let i = 1; i < trail.length - 1; i++) {
          const a = trail[i - 1], b = trail[i], c = trail[i + 1]
          const age = 1 - (now - b.t) / TAIL, k = age * age * (3 - 2 * age)
          ctx.globalAlpha = k * strength; ctx.lineWidth = Math.max(0.4, k * width)
          ctx.beginPath(); ctx.moveTo((a.x + b.x) / 2, (a.y + b.y) / 2); ctx.quadraticCurveTo(b.x, b.y, (b.x + c.x) / 2, (b.y + c.y) / 2); ctx.stroke()
        }
      }
      ctx.shadowBlur = 0
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i]
        s.life += dt; if (s.life >= s.max) { sparks.splice(i, 1); continue }
        s.vx *= 0.94; s.vy = s.vy * 0.94 + 40 * dt; s.x += s.vx * dt; s.y += s.vy * dt
        const k = 1 - s.life / s.max
        ctx.globalAlpha = k
        const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.size * 4)
        g.addColorStop(0, '#fff'); g.addColorStop(0.25, accent); g.addColorStop(1, 'transparent')
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(s.x, s.y, s.size * 4, 0, Math.PI * 2); ctx.fill()
      }
      for (let i = waves.length - 1; i >= 0; i--) {
        const w = waves[i]
        w.t += dt * 1000; if (w.t >= w.dur) { waves.splice(i, 1); continue }
        const p = w.t / w.dur, e = 1 - Math.pow(1 - p, 3)
        ctx.globalAlpha = (1 - p) * 0.9
        ctx.strokeStyle = accent; ctx.lineWidth = w.width * (1 - p * 0.6); ctx.shadowColor = accent; ctx.shadowBlur = 24
        ctx.beginPath(); ctx.arc(w.x, w.y, Math.max(0, e * w.reach), 0, Math.PI * 2); ctx.stroke()
        ctx.shadowBlur = 0
      }
      ctx.globalAlpha = 1
      if (sparks.length || waves.length || trail.length) raf = requestAnimationFrame(frame)
      else { raf = 0; ctx.clearRect(0, 0, innerWidth, innerHeight) }
    }

    addEventListener('pointermove', move, { passive: true })
    addEventListener('pointerdown', down, { passive: true, capture: true })
    addEventListener('resize', resize)
    const theme = new MutationObserver(readAccent)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-accent'] })
    return () => {
      cancelAnimationFrame(raf); theme.disconnect()
      removeEventListener('pointermove', move); removeEventListener('pointerdown', down, { capture: true }); removeEventListener('resize', resize)
    }
  }, [])
  return <canvas ref={ref} aria-hidden className="pointer-events-none fixed inset-0 z-[85] size-full" />
}
