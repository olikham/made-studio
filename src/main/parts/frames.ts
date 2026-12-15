/** Reads a video as small grey frames, one at a time, so length costs time and not memory. */
import { spawn } from 'node:child_process'
import type { Grey } from '@shared/track'

export interface FrameSource { ffmpeg: string; file: string; w: number; h: number; /** Read at this rate. Every frame when left out. */ fps?: number; /** Only what is inside this many seconds. */ limit?: number }

export async function* greyFrames(o: FrameSource): AsyncGenerator<Grey> {
  const filters = [...(o.fps ? [`fps=${o.fps}`] : []), `scale=${o.w}:${o.h}:flags=area`, 'format=gray'].join(',')
  const child = spawn(o.ffmpeg, ['-v', 'error', ...(o.limit ? ['-t', String(o.limit)] : []), '-i', o.file, '-an', '-fps_mode', 'passthrough', '-vf', filters, '-f', 'rawvideo', '-'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let errors = ''
  child.stderr.on('data', (d: Buffer) => { errors = (errors + d).slice(-500) })
  const closed = new Promise<number | null>((done) => { child.on('error', () => done(-1)); child.on('close', done) })
  const size = o.w * o.h
  let parts: Buffer[] = [], have = 0, count = 0
  try {
    for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
      parts.push(chunk); have += chunk.length
      if (have < size) continue
      let all = Buffer.concat(parts)
      while (all.length >= size) { count++; yield { w: o.w, h: o.h, data: Uint8Array.prototype.slice.call(all, 0, size) }; all = all.subarray(size) }
      parts = [all]; have = all.length
    }
    if ((await closed) !== 0 && !count) throw new Error(errors.trim() || 'The video could not be read.')
  } finally { child.kill() }
}
