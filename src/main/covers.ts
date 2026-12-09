/**
 * Covers for a render (V3): FFmpeg pulls a small frame at each candidate moment, the black and repeated
 * ones are dropped (src/shared/covers.ts), and the chosen moment is saved beside the render at full size
 * and as a 1280-pixel JPEG for upload forms and the portfolio.
 */
import { execFile } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { coverTimes, pickCovers } from '@shared/covers'
import { dirs } from './env'
import { mediaUrl } from './paths'
import { findExecutable, run } from './proc'

const ffmpegBin = () => findExecutable('ffmpeg') ?? 'ffmpeg'

/** One frame at `time`: a 480-pixel JPEG for the picker and a 16×16 greyscale signature for comparing. */
function grab(file: string, time: number, jpg: string): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    execFile(ffmpegBin(), [
      '-v', 'error', '-nostdin', '-y', '-ss', String(time), '-i', file,
      '-map', '0:v:0', '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '4', jpg,
      '-map', '0:v:0', '-frames:v', '1', '-vf', 'scale=16:16,format=gray', '-f', 'rawvideo', '-'
    ], { encoding: 'buffer', windowsHide: true, timeout: 30_000, maxBuffer: 1 << 20 }, (error, stdout) => {
      resolve(!error && stdout.length === 256 ? new Uint8Array(stdout) : null)
    })
  })
}

export const coverFolder = (jobId: string) => join(dirs.cache, 'covers', jobId.replace(/[^a-z0-9-]/gi, ''))

/** Candidate covers for a finished render, four FFmpeg processes at a time. */
export async function coverCandidates(jobId: string, file: string, duration: number, sceneStarts: number[]): Promise<{ time: number; url: string }[]> {
  const folder = coverFolder(jobId)
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  const times = coverTimes(duration, sceneStarts)
  const frames: { time: number; pixels: Uint8Array; jpg: string }[] = []
  for (let i = 0; i < times.length; i += 4) {
    const batch = await Promise.all(times.slice(i, i + 4).map(async (time) => {
      const jpg = join(folder, `t-${Math.round(time * 1000)}.jpg`)
      const pixels = await grab(file, time, jpg)
      return pixels ? { time, pixels, jpg } : null
    }))
    frames.push(...batch.filter((f) => f !== null))
  }
  return pickCovers(frames).map((f) => ({ time: f.time, url: mediaUrl(f.jpg) }))
}

/** The cover files' paths for a render: `<render>-cover.png` and `<render>-cover-1280.jpg`. */
export const coverPaths = (output: string) => {
  const base = output.replace(/\.[a-z0-9]+$/i, '')
  return { png: `${base}-cover.png`, jpg: `${base}-cover-1280.jpg` }
}

/** Saves the frame at `time` as the render's cover, full size and with its long side at 1280 pixels. */
export async function saveCover(output: string, time: number): Promise<{ png: string; jpg: string }> {
  const paths = coverPaths(output)
  const at = ['-v', 'error', '-nostdin', '-y', '-ss', String(Math.max(0, time)), '-i', output, '-map', '0:v:0', '-frames:v', '1']
  const full = await run(ffmpegBin(), [...at, paths.png], { timeoutMs: 60_000 })
  if (full.code !== 0) throw new Error(full.stderr.trim().split('\n').pop() || 'FFmpeg could not take that frame.')
  const small = await run(ffmpegBin(), [...at, '-vf', "scale='if(gte(iw,ih),1280,-2)':'if(gte(iw,ih),-2,1280)'", '-q:v', '3', paths.jpg], { timeoutMs: 60_000 })
  if (small.code !== 0) throw new Error(small.stderr.trim().split('\n').pop() || 'FFmpeg could not make the small cover.')
  return paths
}
