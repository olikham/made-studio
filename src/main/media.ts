import { spawn } from 'node:child_process'
import { extname } from 'node:path'
import type { AssetKind } from '@shared/types'
import { childEnv, findExecutable, run } from './proc'

const KINDS: Record<string, AssetKind> = {}
const register = (kind: AssetKind, list: string) => list.split(' ').forEach((e) => (KINDS[`.${e}`] = kind))
register('video', 'mp4 mov webm mkv avi m4v mxf')
register('image', 'png jpg jpeg webp gif svg avif tif tiff bmp')
register('audio', 'wav mp3 m4a aac flac ogg opus')
register('font', 'ttf otf woff woff2')
register('document', 'txt md pdf srt vtt json csv docx')

export const kindOf = (path: string): AssetKind => KINDS[extname(path).toLowerCase()] ?? 'other'

export interface Probe {
  duration: number | null
  width: number | null
  height: number | null
  fps: number | null
  videoCodec: string | null
  audioCodec: string | null
  pixelFormat: string | null
}

export async function probe(path: string): Promise<Probe> {
  const ffprobe = findExecutable('ffprobe')
  if (!ffprobe) throw new Error('FFprobe is not installed or not on PATH.')
  const result = await run(ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path], { timeoutMs: 60_000 })
  if (result.code !== 0) throw new Error(result.stderr.trim() || 'FFprobe could not read the file.')
  const data = JSON.parse(result.stdout) as {
    format?: { duration?: string }
    streams?: { codec_type: string; codec_name: string; width?: number; height?: number; r_frame_rate?: string; pix_fmt?: string }[]
  }
  const video = data.streams?.find((s) => s.codec_type === 'video')
  const audio = data.streams?.find((s) => s.codec_type === 'audio')
  const [num, den] = (video?.r_frame_rate ?? '').split('/').map(Number)
  const duration = Number(data.format?.duration)
  return {
    duration: Number.isFinite(duration) ? duration : null,
    width: video?.width ?? null,
    height: video?.height ?? null,
    fps: num && den ? num / den : null,
    videoCodec: video?.codec_name ?? null,
    audioCodec: audio?.codec_name ?? null,
    pixelFormat: video?.pix_fmt ?? null
  }
}

export async function thumbnail(source: string, target: string, atSeconds = 0): Promise<boolean> {
  const ffmpeg = findExecutable('ffmpeg')
  if (!ffmpeg) return false
  const result = await run(ffmpeg, [
    '-y', '-v', 'error', '-ss', String(atSeconds), '-i', source,
    '-frames:v', '1', '-vf', 'scale=360:360:force_original_aspect_ratio=decrease', '-q:v', '4', target
  ], { timeoutMs: 60_000 })
  return result.code === 0
}

/** Loudest sample per bucket, 0..1, for drawing a waveform. */
export function waveform(path: string, buckets = 600): Promise<number[]> {
  return new Promise((resolve, reject) => {
    const ffmpeg = findExecutable('ffmpeg')
    if (!ffmpeg) return reject(new Error('FFmpeg is not installed.'))
    const child = spawn(ffmpeg, ['-v', 'error', '-i', path, '-vn', '-ac', '1', '-ar', '4000', '-f', 's16le', '-'], {
      env: childEnv(), windowsHide: true
    })
    const chunks: Buffer[] = []
    let size = 0
    child.stdout.on('data', (c: Buffer) => { size += c.length; if (size < 120_000_000) chunks.push(c) })
    child.on('error', reject)
    child.on('close', () => {
      const data = Buffer.concat(chunks)
      const samples = Math.floor(data.length / 2)
      if (!samples) return resolve([])
      const per = Math.max(1, Math.floor(samples / buckets))
      const peaks: number[] = []
      for (let start = 0; start < samples; start += per) {
        let peak = 0
        for (let i = start; i < Math.min(start + per, samples); i++) peak = Math.max(peak, Math.abs(data.readInt16LE(i * 2)))
        peaks.push(Math.round((peak / 32768) * 1000) / 1000)
      }
      resolve(peaks)
    })
  })
}

export async function audioLevels(path: string): Promise<{ max: number; mean: number; silences: [number, number][] } | null> {
  const ffmpeg = findExecutable('ffmpeg')
  if (!ffmpeg) return null
  const result = await run(ffmpeg, ['-hide_banner', '-nostats', '-i', path, '-vn', '-af', 'volumedetect,silencedetect=noise=-50dB:d=1.5', '-f', 'null', '-'], { timeoutMs: 300_000 })
  const max = Number(/max_volume: (-?[\d.]+) dB/.exec(result.stderr)?.[1])
  const mean = Number(/mean_volume: (-?[\d.]+) dB/.exec(result.stderr)?.[1])
  if (!Number.isFinite(max)) return null
  const starts = [...result.stderr.matchAll(/silence_start: (-?[\d.]+)/g)].map((m) => Number(m[1]))
  const ends = [...result.stderr.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]))
  return { max, mean, silences: starts.map((s, i) => [Math.max(0, s), ends[i] ?? s]) }
}
