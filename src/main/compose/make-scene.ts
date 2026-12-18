/** One scene, made by an editor in a folder of its own: built, checked, rendered, looked at and corrected, then handed back as code. */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { dressed, readLength, readWords, scenePage, misfits, sceneFaults, type Take } from '@shared/compose'
import { closest } from '@shared/likeness'
import { shapeOf, shapes, type Part } from '@shared/parts'
import { readSample } from '@shared/parts-prompts'
import { sceneFixPrompt, scenePrompt, type SceneInput } from '@shared/scene-prompts'
import { layOut, NoScene, polish, startScene, type BuildTools } from '../parts/build'

export interface SceneJob extends Omit<SceneInput, 'part' | 'tooClose' | 'before' | 'after'> {
  /** An approved part, and where its examples are. */ part: Part | null; example: (id: string) => string
  /** Pictures on disk of the neighbouring scenes. */ before: string | null; after: string | null
  /** The user's logo on disk. */ logo: string | null
  /** The code a change starts from, or a scene set to its new shape. */ code: string | null
}
export type Made = Omit<Take, 'id' | 'at' | 'standIn' | 'sample'> & { html: string }

export async function makeScene(dir: string, job: SceneJob, t: BuildTools, on: (detail: string, progress: number) => void): Promise<Made> {
  const { width, height, fps, look } = job, video = join(dir, 'scene.mp4')
  const learnt = job.part?.approved?.learnt ?? null
  // These start from a finished scene; the others from an empty page.
  const redo = job.kind === 'change' || job.kind === 'fit'
  let idea = redo ? job.earlier : '', close: string | null = null, tooClose = false, kept: Made | null = null

  for (let attempt = 0; attempt < 2; attempt++) {
    on('Starting', 0.04)
    startScene(dir, redo && job.code ? dressed(job.code, look) : scenePage({ width, height, fps, look, duration: learnt ? Math.min(8, Math.max(learnt.length.low, 1.5) + 1) : 3 }))
    if (job.logo && look.logo && existsSync(job.logo)) copyFileSync(job.logo, join(dir, look.logo))
    const shown = job.part && learnt && !redo ? layOut(job.part, { version: dir, example: job.example }).sort((a, b) => Number(b.example.status === 'good') - Number(a.example.status === 'good')).slice(0, 4) : []
    mkdirSync(join(dir, 'study'), { recursive: true })
    const bring = (path: string | null, name: string) => { if (!path || !existsSync(path)) return null; copyFileSync(path, join(dir, 'study', name)); return `study/${name}` }
    const before = bring(job.before, 'before.png'), after = bring(job.after, 'after.png')
    const whole = bring(job.was?.picture ?? null, 'original.png'), was = job.was && { ...job.was, picture: whole }
    const sheets = shown.flatMap((x) => x.sheets.slice(0, 2)), code = shown.flatMap((x) => x.code ?? [])

    const ask = async (prompt: string, pictures: string[]) => {
      const r = readSample(await t.ask(prompt, { cwd: dir, mode: 'build', pictures }))
      if (r?.idea) idea = r.idea
      return r?.faults ?? []
    }
    const part = job.part && learnt ? { part: job.part, learnt, sheets, code, newShape: !shapes(job.part).includes(shapeOf(width, height)) } : null
    on('Building it', 0.1)
    await ask(scenePrompt({ ...job, part, before, after, was, tooClose }), [...sheets, ...[whole, before, after].filter((x): x is string => !!x)])
    let step = 0
    const stages = { 'Checking it': 0.6, 'Fixing what it found': 0.8 } as Record<string, number>
    try {
      await polish({
        dir, video, fps, shown: 'look', t, faults: (html) => [...sceneFaults(html, !redo || job.words.length > 0), ...misfits(html, { width, height }, job.kind === 'fit' ? job.words : [])],
        ask: (made, errors) => ask(sceneFixPrompt({ sheets: made, errors, change: job.kind === 'change' ? job.note : job.kind === 'fit' ? `arrange the scene for ${width}×${height}, filling the frame, and change nothing else` : '' }), made),
        on: (what) => on(what, Math.min(0.95, (stages[what] ?? 0.6) + 0.05 * step++))
      })
    } catch (error) {
      if (kept && error instanceof NoScene) return kept
      throw error
    }
    const html = readFileSync(join(dir, 'index.html'), 'utf8'), duration = readLength(html)
    // The scene can already be shown whole in the other shape, so one with words missing or cut off is worse than none.
    if (job.kind === 'fit' && (misfits(html, { width, height }, job.words).length || (await t.check(dir, true)).some((e) => /extends outside/i.test(e)))) throw new NoScene('Its words did not fit this shape, so it is still shown whole.')
    if (!(duration > 0)) throw new NoScene('The scene does not say how long it is.')
    // With one example nothing can be promised, so it is said instead.
    const others = job.part && !redo ? job.part.examples.filter((e) => e.status === 'good' || e.status === 'weak') : []
    if (others.length === 1) close = others[0].from
    else if (others.length) {
      const own = await t.signature(video), known = []
      for (const e of others) known.push({ name: e.from, signature: await t.signature(join(job.example(e.id), 'clip.mp4')) })
      const match = closest(own, known)
      close = match?.close ? match.name : null
    }
    kept = { html, idea, duration: Math.min(60, duration), width, height, words: readWords(html), close }
    if (!close || others.length === 1) break
    tooClose = true
  }
  return kept!
}

/** The folder is only needed while the scene is made. */
export const clearAway = (dir: string) => { try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* the next start clears it */ } }
