/** The browser, video and Claude work behind building a scene. The loop that uses it is in build.ts. */
import type { ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { Ask } from '../agents/claude-run'
import { log } from '../env'
import { hf, parseCheck } from '../hyperframes'
import { probe } from '../media'
import { extractJson, findExecutable, run } from '../proc'
import type { BuildTools, DiffScore } from './build'
import { numberedSheets, signatureOfVideo, trackMore } from './measure'

/** Only what stops a scene playing. The rest is design, which a rebuild takes from its original. */
const WORKING = new Set(['lint', 'runtime'])
/** Frame numbers are drawn with a font every Windows machine has. */
const FONT = "fontfile='C\\:/Windows/Fonts/arialbd.ttf'"
const tail = (text: string) => text.trim().split('\n').slice(-4).join(' ').slice(0, 600)

export function realTools(ask: Ask, onSpawn: (child: ChildProcess) => void): BuildTools {
  const cli = (args: string[], timeoutMs: number) => hf(args, { timeoutMs, onSpawn })
  const ffmpeg = async (args: string[]) => {
    const file = findExecutable('ffmpeg')
    if (!file) throw new Error('FFmpeg is not installed, so videos cannot be compared.')
    return run(file, ['-y', '-v', 'error', ...args], { timeoutMs: 300_000, onSpawn })
  }
  return {
    ask: (prompt, o) => ask(prompt, { ...o, timeoutMs: o.mode === 'build' ? 60 * 60_000 : 20 * 60_000, onSpawn, onTool: () => {} }),

    async check(dir, strict) {
      const result = await cli(['check', dir, '--json', '--no-cache'], 360_000), data = extractJson<Record<string, unknown>>(result.stdout)
      if (!data || !('lint' in data || 'ok' in data)) return [`The scene could not be checked. ${tail(result.stderr || result.stdout)}`]
      const report = parseCheck(data)
      if (!report.findings.length && data.error) return [String(data.error).slice(0, 600)]
      return report.findings.filter((f) => f.severity === 'error' && (strict || WORKING.has(f.category)))
        .map((f) => `${f.time === null ? '' : `At ${f.time.toFixed(2)}s: `}${f.message}${f.selector ? ` (${f.selector})` : ''}${f.fix ? ` Fix: ${f.fix}` : ''}`.slice(0, 600)).slice(0, 20)
    },

    async render(dir, out, fps) {
      rmSync(out, { force: true })
      const result = await cli(['render', dir, '--output', out, '--fps', String(Math.max(1, Math.round(fps))), '--quality', 'high', '--quiet'], 15 * 60_000)
      if (!existsSync(out)) throw new Error(`The scene could not be rendered. ${tail(result.stderr || result.stdout)}`)
    },

    async diff(original, mine, out): Promise<DiffScore> {
      const result = await cli(['diff', original, mine, '--json', '--out', out], 600_000)
      const data = extractJson<any>(result.stdout)
      if (typeof data?.ssim?.mean !== 'number') { log('error', 'parts diff', result.stderr.slice(-600)); throw new Error(`The rebuild could not be compared with the original. ${tail(result.stderr)}`) }
      const spans = Array.isArray(data.missing_content?.spans) ? data.missing_content.spans : []
      const span = (s: any) => { const [a, b] = Array.isArray(s) ? s : [s?.start ?? s?.from, s?.end ?? s?.to]; return typeof a === 'number' && typeof b === 'number' ? [`${a.toFixed(1)}–${b.toFixed(1)}s`] : [] }
      return {
        pass: data.pass === true, mean: Math.round(data.ssim.mean * 1000) / 1000,
        worst: (Array.isArray(data.worst) ? data.worst : []).map((w: any) => w?.t).filter((t: unknown) => typeof t === 'number').slice(0, 4), missing: spans.flatMap(span).slice(0, 6)
      }
    },

    async pairs(original, mine, worst, out) {
      const a = await probe(original), b = await probe(mine), fps = a.fps ?? 30, frames = Math.max(1, Math.floor(Math.min(a.duration ?? 0, b.duration ?? 0) * fps)), wide = (a.width ?? 1) >= (a.height ?? 1)
      const all = join(out, 'frames')
      rmSync(all, { recursive: true, force: true })
      mkdirSync(all, { recursive: true })
      await ffmpeg(['-i', mine, '-an', '-fps_mode', 'passthrough', '-vf', wide ? "scale='min(1280,iw)':-2" : "scale=-2:'min(1280,ih)'", '-q:v', '3', join(all, '%04d.jpg')])
      const at = [...new Set([...worst.map((t) => Math.round(t * fps)), ...Array.from({ length: 12 }, (_, i) => Math.round((i / 11) * (frames - 1)))].map((n) => Math.min(frames - 1, Math.max(0, n))))].sort((x, y) => x - y)
      const made: string[] = []
      for (let i = 0; i < at.length; i += 4) {
        const group = at.slice(i, i + 4), name = `pairs-${made.length + 1}.jpg`, pick = group.map((n) => `eq(n\\,${n})`).join('+')
        const row = (from: number, word: string) => `[${from}:v]fps=${fps},drawtext=${FONT}:text='${word} %{eif\\:n+1\\:d}':x=w*0.02:y=h*0.02:fontsize=h*0.06:fontcolor=white:box=1:boxcolor=black@0.7:boxborderw=6,select='${pick}',scale=${wide ? '480:-2' : '-2:640'},tile=${group.length}x1:padding=4`
        const result = await ffmpeg(['-i', original, '-i', mine, '-filter_complex', `${row(0, 'ORIGINAL')}[a];${row(1, 'YOURS')}[b];[b][a]scale2ref[b2][a2];[a2][b2]vstack`, '-frames:v', '1', '-fps_mode', 'passthrough', '-q:v', '2', join(out, name)])
        if (result.code === 0) made.push(name); else log('error', 'parts pairs', result.stderr.slice(-400))
      }
      if (!made.length) throw new Error('The rebuild could not be shown beside the original.')
      return made
    },

    async sheet(video, out) {
      const info = await probe(video)
      if (!info.width || !info.height || !info.fps || !info.duration) throw new Error('The sample could not be read.')
      rmSync(out, { recursive: true, force: true })
      mkdirSync(out, { recursive: true })
      return (await numberedSheets(video, out, { width: info.width, height: info.height, fps: info.fps, frames: Math.round(info.duration * info.fps) })).files.map((f) => basename(f))
    },

    async track(folder, tracks) { await trackMore(folder, tracks) },
    signature: signatureOfVideo
  }
}
