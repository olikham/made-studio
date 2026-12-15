/**
 * Whether a new scene came out too close to one of the examples it was learnt from. Two things are
 * compared: how much moves over time, and where the detail sits on screen. Colours and words play no
 * part, so a rebranded copy is still caught. Pure.
 */
import type { Grey } from './track'

export const SIGNATURE = { fps: 15, w: 160, h: 90 }
const POINTS = 48, MOMENTS = 10, COLS = 16, ROWS = 9, VISIBLE = 6

export interface Signature { /** Share of the picture moving, over the clip's length. */ motion: number[]; /** Where the detail is, at even moments. */ detail: number[][] }
export interface Likeness { movement: number; layout: number }

const round = (n: number) => Math.round(n * 1000) / 1000

/** Stretches a curve to a fixed number of points, so clips of different lengths compare. */
function resample(v: number[], points: number): number[] {
  if (!v.length) return Array(points).fill(0)
  return Array.from({ length: points }, (_, i) => {
    const at = (i / (points - 1)) * (v.length - 1), j = Math.min(v.length - 1, Math.floor(at)), k = Math.min(v.length - 1, j + 1)
    return v[j] + (v[k] - v[j]) * (at - j)
  })
}

function detailOf(g: Grey): number[] {
  const { w, h, data } = g, edge = new Float64Array(w * h), mirror = (i: number, n: number) => (i < 0 ? -i : i >= n ? 2 * n - 2 - i : i)
  const at = (x: number, y: number) => data[mirror(y, h) * w + mirror(x, w)]
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const gx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1)
    const gy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1)
    edge[y * w + x] = Math.hypot(gx, gy)
  }
  // One very hard edge must not outweigh everything else in its cell.
  const top = [...edge].sort((a, b) => a - b)[Math.floor(0.99 * (edge.length - 1))]
  const cells = Array(COLS * ROWS).fill(0) as number[], cw = w / COLS, ch = h / ROWS
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) cells[Math.floor(y / ch) * COLS + Math.floor(x / cw)] += Math.min(edge[y * w + x], top) / (cw * ch)
  const mean = cells.reduce((a, b) => a + b, 0) / cells.length, spread = Math.sqrt(cells.reduce((a, b) => a + (b - mean) ** 2, 0) / cells.length)
  return spread < 1e-6 ? cells.map(() => 0) : cells.map((c) => round((c - mean) / spread))
}

/** Takes small grey frames, read at the size and rate in SIGNATURE. */
export function signatureOf(frames: Grey[]): Signature {
  const moving = frames.slice(1).map((f, i) => {
    let n = 0
    for (let k = 0; k < f.data.length; k++) if (Math.abs(f.data[k] - frames[i].data[k]) > VISIBLE) n++
    return n / f.data.length
  })
  const detail = frames.length ? Array.from({ length: MOMENTS }, (_, i) => detailOf(frames[Math.floor((0.05 + (0.9 * i) / (MOMENTS - 1)) * (frames.length - 1))])) : []
  return { motion: resample(moving, POINTS).map((n) => round(Math.sqrt(n))), detail }
}

function correlation(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length)
  if (!n) return 0
  let ma = 0, mb = 0, both = 0, aa = 0, bb = 0
  for (let i = 0; i < n; i++) { ma += a[i] / n; mb += b[i] / n }
  for (let i = 0; i < n; i++) { both += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2 }
  return aa < 1e-9 || bb < 1e-9 ? 0 : both / Math.sqrt(aa * bb)
}

/** 0 is nothing alike, 1 is the same. */
export function likeness(a: Signature, b: Signature): Likeness {
  const moments = Math.min(a.detail.length, b.detail.length)
  let layout = 0
  for (let i = 0; i < moments; i++) layout += Math.max(0, correlation(a.detail[i], b.detail[i])) / moments
  return { movement: round(Math.max(0, correlation(a.motion, b.motion))), layout: round(layout) }
}

/** Set from real copies and real new versions: a rebranded copy scored 0.88 and 0.66, new ones at most 0.27 and 0.33. */
export const tooClose = (l: Likeness) => (l.movement >= 0.7 && l.layout >= 0.5) || l.layout >= 0.8

/** The example it is most like. */
export function closest(own: Signature, others: { name: string; signature: Signature }[]): ({ name: string; close: boolean } & Likeness) | null {
  return others.map((o) => { const l = likeness(own, o.signature); return { name: o.name, ...l, close: tooClose(l) } })
    .sort((a, b) => Number(b.close) - Number(a.close) || b.movement + b.layout - a.movement - a.layout)[0] ?? null
}
