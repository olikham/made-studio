/** Runs the measuring maths away from the main thread. Started by measure.ts, one job per worker. */
import { parentPort, workerData } from 'node:worker_threads'
import { cameraStep, describeCamera, followPatch, sharpness, type Found, type Grey, type Shift } from '@shared/track'
import type { Box } from '@shared/parts'
import { signatureOf } from '@shared/likeness'
import { greyFrames, type FrameSource } from './frames'

export interface Track { name: string; frame: number; box: Box }
export interface FollowedTrack { name: string; /** One per frame, in the clip's own pixels. `match` under 0.6 means it could not be seen. */ points: Found[] }
export type WorkerJob =
  | { kind: 'camera'; source: FrameSource; fps: number; toPixels: number }
  | { kind: 'tracks'; source: FrameSource; toPixels: number; tracks: Track[] }
  | { kind: 'signature'; source: FrameSource }
export interface CameraResult { frames: number; main: Shift[]; second: (Shift | null)[]; sharp: number[]; cuts: number[]; moves: ReturnType<typeof describeCamera> }

/** Two unlike things can reach 0.5 by chance over a wide search. */
export const SEEN = 0.6
const round = (n: number, p = 1000) => Math.round(n * p) / p

async function camera(job: Extract<WorkerJob, { kind: 'camera' }>): Promise<CameraResult> {
  const main: Shift[] = [], second: (Shift | null)[] = [], sharp: number[] = [], cuts: number[] = []
  const pixels = (s: Shift): Shift => ({ dx: round(s.dx * job.toPixels, 10), dy: round(s.dy * job.toPixels, 10), scale: round(s.scale, 10000), share: s.share })
  const steps: Shift[] = []
  let before: Grey | null = null
  for await (const frame of greyFrames(job.source)) {
    if (before) {
      const step = cameraStep(before, frame)
      let change = 0
      for (let i = 0; i < frame.data.length; i++) change += Math.abs(frame.data[i] - before.data[i])
      // Most of the picture is suddenly different, and no camera move explains it.
      if (change / frame.data.length > 25 && step.main.share < 0.3) cuts.push(round(sharp.length / job.fps))
      steps.push(step.main); main.push(pixels(step.main)); second.push(step.second && pixels(step.second))
    }
    sharp.push(round(sharpness(frame), 100000))
    before = frame
  }
  return { frames: sharp.length, main, second, sharp, cuts, moves: describeCamera(steps, job.fps, job.source.w).map((m) => ({ ...m, start: round(m.start), end: round(m.end), peak: round(m.peak), most: [round(m.most[0]), round(m.most[1])] as [number, number] })) }
}

function cut(frame: Grey, b: Box): Grey {
  const x = Math.max(0, Math.floor(b.x)), y = Math.max(0, Math.floor(b.y)), w = Math.min(frame.w - x, Math.max(2, Math.round(b.w))), h = Math.min(frame.h - y, Math.max(2, Math.round(b.h)))
  if (w < 2 || h < 2) return { w: 0, h: 0, data: new Uint8Array() }
  const data = new Uint8Array(w * h)
  for (let j = 0; j < h; j++) data.set(frame.data.subarray((y + j) * frame.w + x, (y + j) * frame.w + x + w), j * w)
  return { w, h, data }
}

async function tracks(job: Extract<WorkerJob, { kind: 'tracks' }>): Promise<FollowedTrack[]> {
  const frames: Grey[] = []
  for await (const f of greyFrames(job.source)) frames.push(f)
  const k = job.toPixels
  return job.tracks.map((t) => {
    const at = Math.min(frames.length - 1, Math.max(0, t.frame)), points: Found[] = Array.from({ length: frames.length })
    const box = { x: t.box.x / k, y: t.box.y / k, w: t.box.w / k, h: t.box.h / k }
    const first = cut(frames[at], box), start: Found = { x: Math.max(0, Math.floor(box.x)) + (first.w - 1) / 2, y: Math.max(0, Math.floor(box.y)) + (first.h - 1) / 2, scale: 1, match: 1 }
    points[at] = start
    for (const way of [1, -1]) {
      let patch = first, base = 1, last = start, vx = 0, vy = 0
      for (let i = at + way; i >= 0 && i < frames.length; i += way) {
        const near = { x: last.x + vx, y: last.y + vy, scale: last.scale / base }
        let found = followPatch(frames[i], patch, near, 12)
        if (found.match < 0.75) { const wide = followPatch(frames[i], patch, { ...near, x: last.x, y: last.y }, 48); if (wide.match > found.match) found = wide }
        if (found.match >= SEEN) {
          const now = { ...found, scale: found.scale * base }
          vx = now.x - last.x; vy = now.y - last.y; last = now; points[i] = now
          // Grown or shrunk a lot: take a fresh picture of it, so it can still be recognised.
          if (found.match > 0.8 && (found.scale > 1.35 || found.scale < 0.74)) {
            const w = first.w * now.scale, h = first.h * now.scale, next = cut(frames[i], { x: now.x - w / 2, y: now.y - h / 2, w, h })
            if (next.w > 3 && next.h > 3) { patch = next; base = now.scale }
          }
        } else { vx = vy = 0; points[i] = { ...last, match: found.match } }
      }
    }
    return { name: t.name, points: points.map((p) => ({ x: round(p.x * k, 10), y: round(p.y * k, 10), scale: round(p.scale), match: round(p.match, 100) })) }
  })
}

async function signature(source: FrameSource) {
  const frames: Grey[] = []
  for await (const f of greyFrames(source)) frames.push(f)
  return signatureOf(frames)
}

const job = workerData as WorkerJob
void (job.kind === 'camera' ? camera(job) : job.kind === 'tracks' ? tracks(job) : signature(job.source)).then(
  (result) => parentPort!.postMessage({ result }),
  (error: Error) => parentPort!.postMessage({ error: error.message }))
