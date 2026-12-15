/** The video work behind adding a reference: a copy that always plays, sheets to look at, and cutting clips out. */
import type { ChildProcess } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { log } from '../env'
import { hf } from '../hyperframes'
import { probe, thumbnail } from '../media'
import { extractJson, findExecutable, run } from '../proc'
import type { SourceInfo, SourceTools } from './intake'
import { sheetsIn } from './measure'

const ffmpeg = () => {
  const found = findExecutable('ffmpeg')
  if (!found) throw new Error('FFmpeg is not installed, so videos cannot be read.')
  return found
}
async function check(path: string): Promise<SourceInfo> {
  const info = await probe(path).catch(() => null)
  if (!info?.width || !info.height || !info.duration) throw new Error('This file has no video that can be read.')
  return { duration: info.duration, width: info.width, height: info.height, fps: info.fps ?? 30 }
}
const H264 = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart']
async function make(args: string[], what: string, onSpawn?: (c: ChildProcess) => void) {
  const result = await run(ffmpeg(), ['-y', '-v', 'error', ...args], { timeoutMs: 20 * 60_000, onSpawn })
  if (result.code !== 0) { log('error', what, result.stderr.slice(-600)); throw new Error(`${what} ${result.stderr.trim().split('\n').pop()?.slice(0, 200) ?? ''}`.trim()) }
}

export const sourceTools: SourceTools = {
  check,

  /** H.264 at a steady frame rate and without sound, so it plays in the app and every frame has a fixed time. */
  async prepare(from, to, onSpawn) {
    const info = await check(from)
    // Odd rates, such as a phone's 29.83, are kept within what every player handles.
    const fps = info.fps > 60 ? 60 : info.fps < 10 ? 30 : info.fps
    const limit = `scale='if(gte(iw,ih),min(1920,iw),-2)':'if(gte(iw,ih),-2,min(1920,ih))',scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1`
    await make(['-i', from, '-an', '-sn', '-dn', '-map', '0:v:0', '-vf', `fps=${fps},${limit}`, ...H264, '-crf', '15', '-preset', 'fast', to], 'The video could not be copied.', onSpawn)
    return check(to)
  },

  /** Sheets of frames marked with their time, and the exact times of cuts and busy moments. */
  async study(folder, onSpawn) {
    const study = join(folder, 'study'), source = join(folder, 'source.mp4'), info = await check(source)
    rmSync(study, { recursive: true, force: true })
    mkdirSync(study, { recursive: true })
    const every = Math.max(0.2, Math.ceil((info.duration / 288) * 20) / 20), wide = info.width >= info.height
    const marked = `fps=${1 / every}:round=up:start_time=0,drawtext=fontfile='C\\:/Windows/Fonts/arialbd.ttf':text='%{pts\\:flt}':x=w*0.02:y=h*0.02:fontsize=h*0.09:fontcolor=white:box=1:boxcolor=black@0.7:boxborderw=6,`
    const sheet = (label: string) => make(['-i', source, '-an', '-vf', `${label}scale=${wide ? '320:-2' : '-2:400'},tile=${wide ? '4x6' : '8x3'}:padding=4`, '-fps_mode', 'passthrough', '-q:v', '3', join(study, 'sheet-%d.jpg')], 'The video could not be read.', onSpawn)
    await sheet(marked).catch(() => sheet(`fps=${1 / every},`))
    const work = join(study, 'work')
    const found = await hf(['measure', 'events', source, '--out', work, '--json'], { cwd: folder, timeoutMs: 600_000, onSpawn }).then((r) => extractJson<{ events?: unknown }>(r.stdout)).catch((error) => { log('error', 'parts events', error); return null })
    rmSync(work, { recursive: true, force: true })
    const events = (Array.isArray(found?.events) ? found.events : []).filter((e) => typeof e?.t === 'number') as { type: string; t: number; frames?: number; magnitude?: number; seconds?: number }[]
    // A fast blurred camera move is also called a cut, but changes the picture less than a real one.
    const cuts = events.filter((e) => e.type === 'cut' && (e.magnitude ?? 0) >= 20).map((e) => e.t), t = (n: number) => n.toFixed(2)
    const words: Record<string, string> = { cut: 'fast change', flash: 'flash', appear: 'something appears', disappear: 'something leaves', change: 'movement', hold: 'still' }
    writeFileSync(join(study, 'details.md'), [
      `# ${info.width}×${info.height}, ${info.duration.toFixed(2)}s, ${info.fps.toFixed(2)} frames a second`, `The sheets show one frame every ${every.toFixed(2)}s.`,
      '', '## Cuts', ...(cuts.length ? cuts.map((c) => `- ${c.toFixed(3)}s`) : ['- None found.']),
      '', '## What changes, and when', ...events.filter((e) => !cuts.includes(e.t)).slice(0, 300).map((e) => `- ${t(e.t)}${e.seconds ?? (e.frames ?? 0) > 1 ? `–${t(e.t + (e.seconds ?? (e.frames ?? 0) / info.fps))}` : ''}s: ${words[e.type] ?? e.type}`)
    ].join('\n'))
    return { sheets: sheetsIn(folder), cuts }
  },

  async cut(source, folder, piece) {
    mkdirSync(folder, { recursive: true })
    const clip = join(folder, 'clip.mp4'), frames = Math.round((piece.end - piece.start) * piece.fps)
    // Half a frame early, so rounding can never skip the first one.
    await make(['-ss', Math.max(0, piece.start - 0.5 / piece.fps).toFixed(5), '-i', source, '-an', '-frames:v', String(frames), ...H264, '-crf', '12', '-preset', 'fast', clip], 'The piece could not be cut out.')
    await thumbnail(clip, join(folder, 'poster.jpg'), ((piece.end - piece.start) * 0.5))
  }
}
