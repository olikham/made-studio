/** Reads how much a video moves, and renders a small copy of an edit to measure it the same way. */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { MOTION_FPS, motionShare, type Step } from '@shared/motion'
import { hf } from './hyperframes'
import { probe } from './media'
import { childEnv, findExecutable, killTree } from './proc'

const SHORT_SIDE = 160

/** One step per 1/15s of the video. Frames are read one at a time, so length costs time but not memory. */
export async function motionSteps(file: string, limit = 180): Promise<Step[]> {
  const ffmpeg = findExecutable('ffmpeg')
  const info = await probe(file).catch(() => null)
  if (!ffmpeg || !info?.width || !info.height) return []
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)
  const scale = SHORT_SIDE / Math.min(info.width, info.height)
  const w = even(info.width * scale), h = even(info.height * scale), size = w * h
  return new Promise((done) => {
    const steps: Step[] = []
    const child = spawn(ffmpeg, ['-v', 'error', '-t', String(limit), '-i', file, '-vf', `fps=${MOTION_FPS},scale=${w}:${h}:flags=area,format=gray`, '-f', 'rawvideo', '-'], { env: childEnv(), windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    const timer = setTimeout(() => killTree(child), 180_000)
    let rest: Buffer = Buffer.alloc(0), before: Uint8Array | null = null
    child.stdout.on('data', (chunk: Buffer) => {
      rest = rest.length ? Buffer.concat([rest, chunk]) : chunk
      while (rest.length >= size) {
        const frame = Uint8Array.prototype.slice.call(rest, 0, size)
        if (before) steps.push(motionShare(before, frame))
        before = frame
        rest = rest.subarray(size)
      }
    })
    const end = () => { clearTimeout(timer); done(steps) }
    child.on('error', end)
    child.on('close', end)
  })
}

/** Renders the edit small and quick, only to measure it. Returns no steps when it could not be rendered. */
export async function editMotion(dir: string): Promise<Step[]> {
  const folder = join(dir, '.studio', 'motion')
  const file = join(folder, 'check.mp4')
  mkdirSync(folder, { recursive: true })
  rmSync(file, { force: true })
  try {
    await hf(['render', dir, '--quality', 'draft', '--fps', String(MOTION_FPS), '--output', file], { cwd: dir, timeoutMs: 300_000 })
    return existsSync(file) ? await motionSteps(file) : []
  } finally { try { rmSync(file, { force: true, maxRetries: 10, retryDelay: 100 }) } catch { /* replaced next time */ } }
}
