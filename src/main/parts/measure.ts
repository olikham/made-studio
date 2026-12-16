/**
 * Measures one clip on this machine: every frame as a picture, numbered sheets, how the camera moved,
 * and where chosen things went. The answers are written into the clip's folder for the editor to read.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { WorkerOptions } from 'node:worker_threads'
import { SIGNATURE, type Signature } from '@shared/likeness'
import type { Shift } from '@shared/track'
import { log } from '../env'
import { probe } from '../media'
import { writeFileAtomic } from '../paths'
import { findExecutable, run } from '../proc'
import createWorker from './measure-worker?nodeWorker'
import type { CameraResult, FollowedTrack, Track, WorkerJob } from './measure-worker'

export type { Track } from './measure-worker'
export interface ClipMeasure {
  fps: number; frames: number; width: number; height: number
  /** One step per frame after the first, in the clip's own pixels. */
  camera: { main: Shift[]; second: (Shift | null)[] }
  sharp: number[]; cuts: number[]; moves: CameraResult['moves']; tracks: FollowedTrack[]
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)
const CLIP = 'clip.mp4'

function work<T>(job: WorkerJob): Promise<T> {
  return new Promise((done, fail) => {
    const worker = createWorker({ workerData: job } as WorkerOptions)
    const timer = setTimeout(() => { void worker.terminate(); fail(new Error('Measuring took too long.')) }, 15 * 60_000)
    const end = () => { clearTimeout(timer); void worker.terminate() }
    worker.once('message', (m: { result?: T; error?: string }) => { end(); if (m.error !== undefined) fail(new Error(m.error)); else done(m.result as T) })
    worker.once('error', (error) => { end(); fail(error) })
    worker.once('exit', () => { clearTimeout(timer); fail(new Error('Measuring stopped unexpectedly.')) })
  })
}

async function open(folder: string) {
  const ffmpeg = findExecutable('ffmpeg'), file = join(folder, CLIP)
  if (!ffmpeg) throw new Error('FFmpeg is not installed, so videos cannot be measured.')
  const info = await probe(file)
  if (!info.width || !info.height || !info.fps) throw new Error('The clip has no picture that can be read.')
  return { ffmpeg, file, width: info.width, height: info.height, fps: info.fps }
}

/** Every frame, and sheets of numbered frames that show the whole clip at a glance. */
async function pictures(folder: string, clip: Awaited<ReturnType<typeof open>>, frames: number) {
  const study = join(folder, 'study'), shots = join(study, 'frames')
  rmSync(study, { recursive: true, force: true })
  mkdirSync(shots, { recursive: true })
  const wide = clip.width >= clip.height
  const make = (filter: string, out: string) => run(clip.ffmpeg, ['-y', '-v', 'error', '-i', clip.file, '-an', '-fps_mode', 'passthrough', '-vf', filter, '-q:v', '3', out], { timeoutMs: 300_000 })
  const every = await make(wide ? "scale='min(1280,iw)':-2" : "scale=-2:'min(1280,ih)'", join(shots, '%04d.jpg'))
  if (every.code !== 0) throw new Error(`The frames could not be read. ${every.stderr.slice(-200)}`)
  return (await numberedSheets(clip.file, study, { ...clip, frames })).skip
}

/**
 * Sheets of 24 frames, each marked with its number, at most 12 of them. A 60 fps clip shows every second
 * frame; the numbers stay true.
 */
export async function numberedSheets(file: string, out: string, v: { width: number; height: number; fps: number; frames: number }): Promise<{ files: string[]; skip: number }> {
  const ffmpeg = findExecutable('ffmpeg')
  if (!ffmpeg) throw new Error('FFmpeg is not installed, so videos cannot be read.')
  const wide = v.width >= v.height, skip = Math.max(1, Math.round(v.fps / 30), Math.ceil(v.frames / (24 * 12)))
  const sheet = (label: string) => run(ffmpeg, ['-y', '-v', 'error', '-i', file, '-an', '-fps_mode', 'passthrough', '-vf', `${label}select='not(mod(n\\,${skip}))',scale=${wide ? '320:-2' : '-2:400'},tile=${wide ? '4x6' : '8x3'}:padding=4`, '-q:v', '3', join(out, 'sheet-%d.jpg')], { timeoutMs: 300_000 })
  const numbered = `drawtext=fontfile='C\\:/Windows/Fonts/arialbd.ttf':text='%{eif\\:n+1\\:d}':x=w*0.02:y=h*0.02:fontsize=h*0.09:fontcolor=white:box=1:boxcolor=black@0.7:boxborderw=6,`
  const labelled = await sheet(numbered)
  if (labelled.code !== 0) { log('error', 'sheet numbers', labelled.stderr.slice(-300)); await sheet('') }
  return { files: sheetNames(out), skip }
}
const sheetNames = (dir: string) => existsSync(dir) ? readdirSync(dir).filter((f) => /^sheet-\d+\.jpg$/.test(f)).sort((a, b) => parseInt(a.slice(6)) - parseInt(b.slice(6))) : []

/** A clip's sheets, as paths from its folder. */
export const sheetsIn = (folder: string) => sheetNames(join(folder, 'study')).map((f) => `study/${f}`)

function writeDetails(folder: string, m: ClipMeasure, skip: number) {
  const s = (frame: number) => (frame / m.fps).toFixed(3)
  const first = m.sharp.length ? Math.max(...m.sharp) : 0
  const lines = [
    '# Measured from every frame', '',
    `${m.width}×${m.height}, ${m.fps.toFixed(2)} frames a second, ${m.frames} frames, ${s(m.frames)}s. Frame 1 is 0.000s; frame n is at (n - 1) / ${m.fps.toFixed(2)}.`,
    `Every frame is in study/frames. The sheets show ${skip === 1 ? 'every frame' : `one frame in ${skip}`}, with its number.`, '',
    '## Camera and whole-picture moves', ...(m.moves.length ? m.moves.map((x) => `- ${x.start.toFixed(2)}–${x.end.toFixed(2)}s: ${x.what}. Most of it happens in ${x.most[0].toFixed(2)}–${x.most[1].toFixed(2)}s`) : ['- None large enough to name.']),
    ...(m.cuts.length ? ['', '## Sudden changes of picture', ...m.cuts.map((t) => `- ${t.toFixed(3)}s`)] : []),
    ...m.tracks.flatMap((t) => ['', `## ${t.name}`, 'frame | time s | centre x | centre y | size | sure', ...t.points.map((p, i) => `${i + 1} | ${s(i)} | ${p.x} | ${p.y} | ${p.scale} | ${p.match < 0.6 ? 'not seen' : p.match}`)]),
    '', '## Frame by frame', 'Zoom and shift from the frame before, in pixels, about the centre. "sure" is the share of detailed areas that agree; under 0.3 is a cut, a morph or a very fast blurred move, so look at the frames. "sharp" is against the sharpest frame: a dip while moving is motion blur.',
    'frame | time s | zoom | x | y | sure | second layer zoom, x, y | sharp',
    ...m.camera.main.map((c, i) => { const o = m.camera.second[i]; return `${i + 2} | ${s(i + 1)} | ${c.scale} | ${c.dx} | ${c.dy} | ${c.share} | ${o ? `${o.scale}, ${o.dx}, ${o.dy}` : '-'} | ${first ? (m.sharp[i + 1] / first).toFixed(2) : '-'}` })
  ]
  writeFileSync(join(folder, 'study', 'details.md'), lines.join('\n'))
}

const saved = (folder: string) => join(folder, 'measure.json')
const read = (folder: string) => JSON.parse(readFileSync(saved(folder), 'utf8')) as { measure: ClipMeasure; skip: number }
/** Whether this clip has been measured already, so a restart does not do it again. */
export function measured(folder: string): boolean {
  try { read(folder); return existsSync(join(folder, 'study', 'details.md')) && sheetsIn(folder).length > 0 } catch { return false }
}

export async function measureClip(folder: string): Promise<ClipMeasure> {
  const clip = await open(folder)
  const k = Math.min(1, 320 / clip.width), w = even(clip.width * k), h = even(clip.height * k)
  const c = await work<CameraResult>({ kind: 'camera', source: { ffmpeg: clip.ffmpeg, file: clip.file, w, h }, fps: clip.fps, toPixels: clip.width / w })
  if (!c.frames) throw new Error('The clip has no frames that can be read.')
  const skip = await pictures(folder, clip, c.frames)
  const measure: ClipMeasure = { fps: clip.fps, frames: c.frames, width: clip.width, height: clip.height, camera: { main: c.main, second: c.second }, sharp: c.sharp, cuts: c.cuts, moves: c.moves, tracks: [] }
  writeDetails(folder, measure, skip)
  writeFileAtomic(saved(folder), JSON.stringify({ measure, skip }))
  return measure
}

/** What a clip looks like in numbers, for telling whether another came out too close to it. */
export async function signatureOfVideo(path: string): Promise<Signature> {
  const ffmpeg = findExecutable('ffmpeg')
  if (!ffmpeg) throw new Error('FFmpeg is not installed, so videos cannot be compared.')
  return work<Signature>({ kind: 'signature', source: { ffmpeg, file: path, w: SIGNATURE.w, h: SIGNATURE.h, fps: SIGNATURE.fps } })
}

/** Follows the things the editor named. A name already followed is replaced. */
export async function trackMore(folder: string, tracks: Track[]): Promise<ClipMeasure> {
  const { measure, skip } = read(folder)
  if (!tracks.length) return measure
  const clip = await open(folder), k = Math.min(1, 640 / clip.width), w = even(clip.width * k), h = even(clip.height * k)
  const found = await work<FollowedTrack[]>({ kind: 'tracks', source: { ffmpeg: clip.ffmpeg, file: clip.file, w, h }, toPixels: clip.width / w, tracks })
  const next = { ...measure, tracks: [...measure.tracks.filter((t) => !found.some((f) => f.name === t.name)), ...found] }
  writeDetails(folder, next, skip)
  writeFileAtomic(saved(folder), JSON.stringify({ measure: next, skip }))
  return next
}
