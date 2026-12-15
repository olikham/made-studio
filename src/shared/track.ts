/**
 * Reads movement out of small grey frames: how the camera moved between two of them, whether a second
 * layer moved differently, where a chosen thing went, and how sharp the picture is. Pure, so it can be
 * tested with drawn frames; the frames are read in src/main/parts.
 */
export interface Grey { w: number; h: number; data: Uint8Array }
/** A move from one frame to the next, in pixels of the frame it was read from: zoom about the centre, then shift. */
export interface Shift { dx: number; dy: number; scale: number; /** Share of the detailed areas that agree. */ share: number }
export interface Found { x: number; y: number; scale: number; /** 1 is the same picture, under 0.6 is something else. */ match: number }

const BLOCK = 16, REACH = 24, AGREE = 1.5, SECOND = 0.12
const NONE: Shift = { dx: 0, dy: 0, scale: 1, share: 0 }
/** One block: where it was, from the centre, and how far it went. */
interface Vote { x: number; y: number; dx: number; dy: number }

function half(g: Grey): Grey {
  const w = g.w >> 1, h = g.h >> 1, data = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * 2 * g.w + x * 2
    data[y * w + x] = (g.data[i] + g.data[i + 1] + g.data[i + g.w] + g.data[i + g.w + 1] + 2) >> 2
  }
  return { w, h, data }
}

/** Difference between a block of `a` and a shifted one of `b`, giving up once it is worse than `limit`. */
function difference(a: Grey, b: Grey, x: number, y: number, size: number, dx: number, dy: number, limit: number): number {
  const bx = x + dx, by = y + dy
  if (bx < 0 || by < 0 || bx + size > b.w || by + size > b.h) return Infinity
  let sum = 0
  for (let j = 0; j < size; j++) {
    const p = (y + j) * a.w + x, q = (by + j) * b.w + bx
    for (let i = 0; i < size; i++) { const d = a.data[p + i] - b.data[q + i]; sum += d < 0 ? -d : d }
    if (sum > limit) return Infinity
  }
  return sum
}

/** Whether a block has detail in both directions. Flat areas and straight edges cannot say where they went. */
function hasCorners(g: Grey, x: number, y: number): boolean {
  let xx = 0, yy = 0, xy = 0
  for (let j = Math.max(1, y); j < Math.min(g.h - 1, y + BLOCK); j++) for (let i = Math.max(1, x); i < Math.min(g.w - 1, x + BLOCK); i++) {
    const k = j * g.w + i, gx = g.data[k + 1] - g.data[k - 1], gy = g.data[k + g.w] - g.data[k - g.w]
    xx += gx * gx; yy += gy * gy; xy += gx * gy
  }
  const n = BLOCK * BLOCK, mean = (xx + yy) / 2, weakest = mean - Math.sqrt(((xx - yy) / 2) ** 2 + xy * xy)
  return weakest / n > 12
}

/** Between whole pixels, from the differences either side of the best one. */
const between = (l: number, m: number, r: number) => {
  if (!Number.isFinite(l) || !Number.isFinite(r) || m === 0) return 0
  const steep = Math.max(l - m, r - m)
  return steep > 0 ? Math.max(-0.5, Math.min(0.5, (l - r) / (2 * steep))) : 0
}

function votes(a: Grey, b: Grey): { list: Vote[]; detailed: number } {
  const ha = half(a), hb = half(b), list: Vote[] = [], size = BLOCK >> 1, reach = REACH >> 1
  let detailed = 0
  for (let y = 0; y + BLOCK <= a.h; y += BLOCK) for (let x = 0; x + BLOCK <= a.w; x += BLOCK) {
    if (!hasCorners(a, x, y)) continue
    detailed++
    // Staying still is tried first, so ties never invent movement.
    let cost = difference(ha, hb, x >> 1, y >> 1, size, 0, 0, Infinity), cx = 0, cy = 0
    for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
      const d = difference(ha, hb, x >> 1, y >> 1, size, dx, dy, cost)
      if (d < cost) { cost = d; cx = dx; cy = dy }
    }
    let best = Infinity, bx = cx * 2, by = cy * 2
    for (let dy = cy * 2 - 2; dy <= cy * 2 + 2; dy++) for (let dx = cx * 2 - 2; dx <= cx * 2 + 2; dx++) {
      const d = difference(a, b, x, y, BLOCK, dx, dy, best)
      if (d < best) { best = d; bx = dx; by = dy }
    }
    // Nothing alike nearby: it left the picture, changed, or was covered.
    if (best / (BLOCK * BLOCK) > 16) continue
    const near = (dx: number, dy: number) => difference(a, b, x, y, BLOCK, bx + dx, by + dy, Infinity)
    list.push({
      x: x + BLOCK / 2 - a.w / 2, y: y + BLOCK / 2 - a.h / 2,
      dx: bx + between(near(-1, 0), best, near(1, 0)), dy: by + between(near(0, -1), best, near(0, 1))
    })
  }
  return { list, detailed }
}

type Move = Omit<Shift, 'share'>
const miss = (m: Move, v: Vote) => Math.hypot((m.scale - 1) * v.x + m.dx - v.dx, (m.scale - 1) * v.y + m.dy - v.dy)

/** Least squares over the blocks given. */
function fit(v: Vote[]): Move {
  const n = v.length
  let mx = 0, my = 0, mu = 0, mv = 0
  for (const p of v) { mx += p.x; my += p.y; mu += p.dx; mv += p.dy }
  mx /= n; my /= n; mu /= n; mv /= n
  let top = 0, under = 0
  for (const p of v) { top += (p.x - mx) * (p.dx - mu) + (p.y - my) * (p.dy - mv); under += (p.x - mx) ** 2 + (p.y - my) ** 2 }
  const k = under > 1 ? top / under : 0
  return { scale: 1 + k, dx: mu - k * mx, dy: mv - k * my }
}

/** The move most blocks agree on. Each guess comes from one or two blocks, so a second layer cannot pull it off. */
function agree(v: Vote[]): { move: Move; inside: Vote[] } | null {
  if (v.length < 3) return null
  let move: Move | null = null, count = 0
  const attempt = (m: Move) => {
    if (m.scale < 0.6 || m.scale > 1.7) return
    let n = 0
    for (const p of v) if (miss(m, p) <= AGREE) n++
    if (n > count) { count = n; move = m }
  }
  for (const p of v) attempt({ dx: p.dx, dy: p.dy, scale: 1 })
  for (let step = 1; step < v.length; step += Math.max(1, Math.floor(v.length / 8))) for (let i = 0; i < v.length; i++) attempt(fit([v[i], v[(i + step) % v.length]]))
  if (!move || count < 3) return null
  let inside = v.filter((p) => miss(move!, p) <= AGREE)
  for (let i = 0; i < 3; i++) {
    const next = fit(inside), kept = v.filter((p) => miss(next, p) <= AGREE)
    if (kept.length < inside.length) break
    move = next; inside = kept
  }
  return { move, inside }
}

const clean = (m: Move, share: number): Shift => ({
  dx: Math.abs(m.dx) < 0.05 ? 0 : m.dx, dy: Math.abs(m.dy) < 0.05 ? 0 : m.dy, scale: Math.abs(m.scale - 1) < 0.0005 ? 1 : m.scale, share
})

/** How the picture moved between two frames, and how a second layer did when enough of it moved another way. */
export function cameraStep(a: Grey, b: Grey): { main: Shift; second: Shift | null } {
  const { list, detailed } = votes(a, b), main = agree(list)
  if (!main) return { main: NONE, second: null }
  const inside = new Set(main.inside), other = agree(list.filter((v) => !inside.has(v)))
  const share = (n: number) => Math.round((n / detailed) * 1000) / 1000
  return {
    main: clean(main.move, share(main.inside.length)),
    second: other && other.inside.length >= Math.max(4, detailed * SECOND) ? clean(other.move, share(other.inside.length)) : null
  }
}

function sample(g: Grey, x: number, y: number): number {
  const cx = Math.min(g.w - 1, Math.max(0, x)), cy = Math.min(g.h - 1, Math.max(0, y))
  const i = Math.min(g.w - 2, Math.floor(cx)), j = Math.min(g.h - 2, Math.floor(cy)), u = cx - i, v = cy - j, k = j * g.w + i
  return (g.data[k] * (1 - u) + g.data[k + 1] * u) * (1 - v) + (g.data[k + g.w] * (1 - u) + g.data[k + g.w + 1] * u) * v
}

/** Finds a patch again near where it was. `x` and `y` are its centre; `reach` is how far to look. */
export function followPatch(frame: Grey, patch: Grey, near: { x: number; y: number; scale: number }, reach = 20): Found {
  const lost = { x: near.x, y: near.y, scale: near.scale, match: 0 }
  if (patch.w < 2 || patch.h < 2) return lost
  const cols = Math.min(24, patch.w), rows = Math.min(24, patch.h), n = cols * rows
  const ox = new Float64Array(n), oy = new Float64Array(n), want = new Float64Array(n)
  let mean = 0
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c, x = ((c + 0.5) / cols) * patch.w - 0.5, y = ((r + 0.5) / rows) * patch.h - 0.5
    ox[i] = x - (patch.w - 1) / 2; oy[i] = y - (patch.h - 1) / 2; want[i] = sample(patch, x, y); mean += want[i] / n
  }
  let power = 0
  for (let i = 0; i < n; i++) { want[i] -= mean; power += want[i] ** 2 }
  if (power < n) return lost
  const score = (x: number, y: number, s: number) => {
    let sum = 0, squares = 0, both = 0
    for (let i = 0; i < n; i++) { const v = sample(frame, x + ox[i] * s, y + oy[i] * s); sum += v; squares += v * v; both += v * want[i] }
    const spread = squares - (sum * sum) / n
    return spread < n ? 0 : both / Math.sqrt(spread * power)
  }
  const better = (best: Found, x: number, y: number, s: number): Found => {
    if (x < 0 || y < 0 || x > frame.w || y > frame.h) return best
    const match = score(x, y, s)
    return match > best.match ? { x, y, scale: s, match } : best
  }
  const step = Math.max(1, Math.min(3, Math.min(patch.w, patch.h) / 8))
  let best: Found = { ...lost, match: -1 }
  // Each size is refined on its own: on a coarse grid the wrong size can look best.
  for (const size of [1, 0.95, 1.05, 0.9, 1.1]) {
    let own: Found = { ...lost, match: -1 }
    for (let dy = -reach; dy <= reach; dy += step) for (let dx = -reach; dx <= reach; dx += step) own = better(own, near.x + dx, near.y + dy, near.scale * size)
    for (const [move, grow] of [[step / 2, 0], [step / 4, 0.02], [step / 8, 0.01], [step / 8, 0.005]]) {
      const from = own
      for (const s of grow ? [1 - grow, 1, 1 + grow] : [1]) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) own = better(own, from.x + dx * move, from.y + dy * move, from.scale * s)
    }
    if (own.match > best.match) best = own
  }
  return { ...best, match: Math.max(0, best.match) }
}

/** How crisp the picture is, whatever its contrast. Only worth comparing within one clip. */
export function sharpness(g: Grey): number {
  let sum = 0, squares = 0, edges = 0
  const n = g.data.length
  for (let i = 0; i < n; i++) { sum += g.data[i]; squares += g.data[i] ** 2 }
  const spread = squares / n - (sum / n) ** 2
  if (spread < 1) return 0
  for (let y = 1; y < g.h - 1; y++) for (let x = 1; x < g.w - 1; x++) {
    const i = y * g.w + x
    edges += (4 * g.data[i] - g.data[i - 1] - g.data[i + 1] - g.data[i - g.w] - g.data[i + g.w]) ** 2
  }
  return edges / n / spread
}

export interface CameraMove { start: number; end: number; what: string; /** When it is fastest. */ peak: number; /** The shortest stretch holding most of it. */ most: [number, number] }

/** The moves in words, with times in seconds. `width` is the width of the frames the steps were read from. */
export function describeCamera(steps: Shift[], fps: number, width = 320): CameraMove[] {
  const speedOf = (s: Shift) => Math.max(Math.abs(Math.log(s.scale)), Math.hypot(s.dx, s.dy) / width)
  const SLOW = 0.0015, agreed = (s: Shift | undefined) => !!s && s.share >= 0.3 && speedOf(s) >= SLOW
  // Steps few areas agree on are cuts or morphs, not the camera. The exception is one blurred frame in the
  // middle of a move already going the same way: that is the fastest part of it.
  const sure = steps.map((s, i) => {
    if (s.share >= 0.3) return s
    const a = steps[i - 1], b = steps[i + 1]
    const same = (n: Shift) => Math.abs(Math.log(s.scale)) > 0.02 ? (n.scale - 1) * (s.scale - 1) > 0 : n.dx * s.dx + n.dy * s.dy > 0
    return s.share >= 0.1 && agreed(a) && agreed(b) && same(a) && same(b) ? s : NONE
  })
  const speed = sure.map(speedOf), out: CameraMove[] = []
  for (let i = 0; i < sure.length; i++) {
    if (speed[i] < SLOW) continue
    let end = i
    for (let j = i; j < sure.length && j - end <= 3; j++) if (speed[j] >= SLOW) end = j
    let scale = 1, dx = 0, dy = 0, peak = i, total = 0
    for (let j = i; j <= end; j++) { scale *= sure[j].scale; dx += sure[j].dx; dy += sure[j].dy; total += speed[j]; if (speed[j] > speed[peak]) peak = j }
    let from = peak, to = peak, held = speed[peak]
    while (held < total * 0.7) if ((speed[from - 1] ?? 0) * Number(from > i) >= (speed[to + 1] ?? 0) * Number(to < end)) held += speed[--from]; else held += speed[++to]
    const part = (n: number) => `${Math.round((Math.abs(n) / width) * 100)}% of the width`
    const words = [
      scale >= 1.03 ? `pushes in ${scale.toFixed(scale < 1.1 ? 2 : 1)}x` : scale <= 0.97 ? `pulls out to ${scale.toFixed(2)}x` : '',
      Math.abs(dx) / width >= 0.03 ? `slides ${dx < 0 ? 'left' : 'right'} ${part(dx)}` : '',
      Math.abs(dy) / width >= 0.03 ? `slides ${dy < 0 ? 'up' : 'down'} ${part(dy)}` : ''
    ].filter(Boolean)
    if (words.length) out.push({ start: i / fps, end: (end + 1) / fps, what: words.join(', '), peak: peak / fps, most: [from / fps, (to + 1) / fps] })
    i = end
  }
  return out
}
