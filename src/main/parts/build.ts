/**
 * An editor builds, the app judges. The editor writes a scene in its own folder; the app checks it, renders it,
 * measures it against the original and shows the editor the two side by side, for up to three corrections.
 */
import { copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { closest, type Signature } from '@shared/likeness'
import type { Box, DiffScore, Learnt, Move, Part, PartExample, PartVersion } from '@shared/parts'
import {
  correctPrompt, labelled, learnPrompt, learntFile, readLearnt, readRebuild, readSample, readTracks, rebuildPrompt, sampleFixPrompt, samplePrompt, starterScene, tracksPrompt,
  type CorrectInput, type SampleInput
} from '@shared/parts-prompts'
import type { RunMode, Shown } from '../agents/editor-run'
import { LOOKS, scenePage, sceneFaults } from '@shared/compose'
import { fontsDir, gsapFile, log } from '../env'
import { renameWithRetry } from '../paths'

export const CORRECTIONS = 3, FIXES = 2, REMAKES = 2
/** Scores this close are the same; the later round then has more put right. */
const SAME = 0.005
/** Everything that takes a browser, a video tool or an editor, so the loop itself can be tested. */
export interface BuildTools {
  ask(prompt: string, o: Shown & { cwd: string; mode: RunMode }): Promise<string>
  /** What stops a scene working. `strict` also counts design faults, such as faint text. */
  check(dir: string, strict: boolean): Promise<string[]>
  render(dir: string, out: string, fps: number): Promise<void>
  diff(original: string, mine: string, out: string): Promise<DiffScore>
  /** Pictures with the original above and the rebuild below. Returns file names inside `out`. */
  pairs(original: string, mine: string, worst: number[], out: string): Promise<string[]>
  /** Sheets of numbered frames. Returns file names inside `out`. */
  sheet(video: string, out: string): Promise<string[]>
  track(folder: string, tracks: { name: string; frame: number; box: Box }[]): Promise<void>
  signature(video: string): Promise<Signature>
}
export interface Rebuilt { status: 'good' | 'weak'; reason: string; score: number | null; moves: Move[]; fontNote: string }

const sheetsOf = (folder: string) => existsSync(join(folder, 'study')) ? readdirSync(join(folder, 'study')).filter((f) => /^sheet-\d+\.jpg$/.test(f)).sort((a, b) => parseInt(a.slice(6)) - parseInt(b.slice(6))) : []
/** The same file in two places costs nothing on one drive. It is copied when it cannot be linked. */
const place = (from: string, to: string) => { try { linkSync(from, to) } catch { copyFileSync(from, to) } }

/** A scene that never played. The editor answered, so this is not a limit or a stop. */
export class NoScene extends Error {}

/** Trying again starts from nothing, so the rebuild an example already has is put aside until the new one is done. */
const aside = (folder: string) => join(folder, 'before')
function putAside(folder: string) {
  if (existsSync(join(folder, 'rebuild.mp4')) && existsSync(join(folder, 'rebuild')) && !existsSync(aside(folder))) renameWithRetry(join(folder, 'rebuild'), aside(folder))
}
/** After a failed try: brings the earlier rebuild back. False when there was none. */
export function bringBack(folder: string): boolean {
  if (!existsSync(aside(folder))) return false
  rmSync(join(folder, 'rebuild'), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  renameWithRetry(aside(folder), join(folder, 'rebuild'))
  return true
}

/** An empty folder with a page to start from, and the fonts it names. */
export function startScene(dir: string, page: string) {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'assets'), { recursive: true })
  copyFileSync(gsapFile, join(dir, 'assets', 'gsap.min.js'))
  mkdirSync(join(dir, 'assets', 'fonts'), { recursive: true })
  for (const f of readdirSync(fontsDir)) if (page.includes(`assets/fonts/${f}`)) copyFileSync(join(fontsDir, f), join(dir, 'assets', 'fonts', f))
  writeFileSync(join(dir, 'index.html'), page)
}

/** Reads what the editor said about a rebuild. Runs that only look leave no record of their own, so an answer that cannot be read is logged whole. */
function heard(answer: string, e: PartExample, round: number, mode: RunMode) {
  const told = readRebuild(answer)
  if (!told) log('error', 'parts unread answer', { example: e.id, round, mode, length: answer.length, answer: answer.length > 12_000 ? `${answer.slice(0, 6000)} … ${answer.slice(-6000)}` : answer })
  return told
}

export async function rebuildExample(folder: string, e: PartExample, t: BuildTools, on: (round: number, what: string) => void): Promise<Rebuilt> {
  const dir = join(folder, 'rebuild'), compare = join(folder, 'compare'), clip = join(folder, 'clip.mp4'), sheets = sheetsOf(folder).map((f) => `study/${f}`)
  on(0, 'Choosing what to measure')
  await t.track(folder, readTracks(await t.ask(tracksPrompt(e, sheets), { cwd: folder, mode: 'look', pictures: sheets, notes: ['study/details.md'] }), e))

  putAside(folder)
  startScene(dir, starterScene(e))
  rmSync(compare, { recursive: true, force: true })
  mkdirSync(compare, { recursive: true })
  const frames = join(folder, 'study', 'frames'), original = join(dir, 'assets', 'original')
  mkdirSync(original, { recursive: true })
  if (existsSync(frames)) for (const f of readdirSync(frames)) place(join(frames, f), join(original, f))
  on(0, 'Rebuilding it')
  const first = heard(await t.ask(rebuildPrompt(e, sheets), { cwd: folder, mode: 'build', pictures: sheets }), e, 0, 'build')
  let moves = first?.moves ?? [], fontNote = first?.fontNote ?? ''

  let best: { round: number; score: DiffScore; faults: string[] } | null = null, good = false, stuck: string[] = [], top = 0
  for (let round = 1; round <= CORRECTIONS + 1; round++) {
    const last = round > CORRECTIONS
    const look = async (input: Omit<CorrectInput, 'last'>) => {
      const ask = async (mode: RunMode, again: boolean) => heard(await t.ask(correctPrompt(e, { ...input, last: mode === 'look', again }), { cwd: folder, mode, pictures: input.pairs }), e, round, mode)
      let told = await ask(last ? 'look' : 'build', false)
      // Asked once more where the answer decides something. Only to look: the scene may already have been changed.
      if (!told && input.score && (last || input.score.pass)) told = await ask('look', true)
      if (told?.moves.length) { moves = told.moves; fontNote = told.fontNote }
      return { faults: told?.faults ?? ['The editor did not say what it saw in the last comparison'], small: told?.small ?? [] }
    }
    const html = join(compare, `round-${round}.html`), video = join(compare, `round-${round}.mp4`)
    on(round, 'Checking it')
    let errors = await t.check(dir, false)
    if (!errors.length) {
      on(round, 'Rendering it')
      try { await t.render(dir, video, e.fps) } catch (error) { errors = [(error as Error).message] }
    }
    if (errors.length) { stuck = errors; if (!last) await look({ score: null, pairs: [], errors }); continue }
    // Kept before the editor changes it, so the best round can be brought back.
    copyFileSync(join(dir, 'index.html'), html)
    on(round, 'Comparing it with the original')
    const score = await t.diff(clip, video, join(compare, 'diff'))
    const pairs = (await t.pairs(clip, video, score.worst, compare)).map((f) => f.startsWith('compare/') ? f : `compare/${f}`)
    const { faults, small } = await look({ score, pairs, errors: [] })
    good = score.pass && !faults.length
    top = Math.max(top, score.mean)
    if (good || !best || score.mean >= top - SAME) best = { round, score, faults }
    // With nothing left to put right nothing was changed, so another render would show the same thing.
    if (good || (!faults.length && !small.length)) break
  }
  if (!best) throw new Error(`The editor could not rebuild this example. ${stuck[0] ?? ''}`.trim().slice(0, 1000))
  copyFileSync(join(compare, `round-${best.round}.html`), join(dir, 'index.html'))
  copyFileSync(join(compare, `round-${best.round}.mp4`), join(folder, 'rebuild.mp4'))
  rmSync(aside(folder), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  // Only the frames a photo or logo is cropped from are still needed.
  const used = new Set([...readFileSync(join(dir, 'index.html'), 'utf8').matchAll(/assets\/original\/([\w.-]+)/g)].map((m) => m[1]))
  for (const f of readdirSync(original)) if (!used.has(f)) rmSync(join(original, f), { force: true })
  const differs = best.score.worst.length ? `It still differs from the original, most of all at ${best.score.worst.slice(0, 2).map((s) => `${s.toFixed(1)}s`).join(' and ')}.` : 'It still differs from the original.'
  const reason = best.faults.length ? `${best.faults.map((f) => f.replace(/[.\s]+$/, '')).join('. ')}.` : differs
  return { status: good ? 'good' : 'weak', reason: good ? '' : reason.slice(0, 2000), score: best.score.mean, moves, fontNote }
}

/** Where things are: the version being made, and each example by id. */
export interface PartFolders { version: string; example: (id: string) => string }

/** Puts the examples' sheets and code inside the version's own folder, which is all the editor is shown. */
export function layOut(part: Part, folders: PartFolders) {
  const study = join(folders.version, 'study')
  rmSync(study, { recursive: true, force: true })
  return labelled(part.examples).map(({ label, example }) => {
    const from = folders.example(example.id), to = join(study, label)
    mkdirSync(to, { recursive: true })
    const sheets = sheetsOf(from), step = Math.max(1, Math.ceil(sheets.length / 4)), shown = sheets.filter((_, i) => i % step === 0)
    for (const f of shown) place(join(from, 'study', f), join(to, f))
    const bring = (path: string, name: string) => {
      if (!existsSync(join(from, path))) return null
      copyFileSync(join(from, path), join(to, name))
      return `study/${label}/${name}`
    }
    return { label, example, sheets: shown.map((f) => `study/${label}/${f}`), code: bring('rebuild/index.html', 'rebuild.html'), details: bring('study/details.md', 'details.md') ?? 'none' }
  })
}

export async function learnPart(part: Part, folders: PartFolders, t: BuildTools): Promise<Learnt> {
  mkdirSync(folders.version, { recursive: true })
  const shown = layOut(part, folders)
  const learnt = readLearnt(await t.ask(learnPrompt(part, shown), { cwd: folders.version, mode: 'look', pictures: shown.flatMap((x) => x.sheets), notes: shown.flatMap((x) => [x.details, ...(x.code ? [x.code] : [])]) }), part.examples)
  writeFileSync(join(folders.version, 'learnt.json'), JSON.stringify(learnt, null, 2))
  writeFileSync(join(folders.version, 'LEARNT.md'), learntFile(part, learnt))
  return learnt
}

export async function makeSamples(part: Part, learnt: Learnt, folders: PartFolders, t: BuildTools, on: (n: number, what: string) => void): Promise<PartVersion['samples']> {
  const examples = layOut(part, folders), only = examples.length === 1 ? examples[0].example : null
  const known: { name: string; signature: Signature }[] = []
  if (!only) for (const x of examples) known.push({ name: x.example.from, signature: await t.signature(join(folders.example(x.example.id), 'clip.mp4')) })
  // The best few are enough to show how good it has to be.
  const shown = [...examples].sort((a, b) => Number(b.example.status === 'good') - Number(a.example.status === 'good')).slice(0, 4)
  const landscape = examples.filter((x) => x.example.width >= x.example.height).length * 2 >= examples.length
  const done: PartVersion['samples'] = []
  // Different parts get different looks, and so do the two samples.
  const tint = [...part.name].reduce((sum, c) => sum + c.charCodeAt(0), 0)

  for (const n of [1, 2]) {
    const dir = join(folders.version, 'samples', String(n)), earlier = join(folders.version, `earlier-${n}`), video = join(dir, 'sample.mp4')
    let told = { name: `Sample ${n}`, idea: '' }, close: string | null = only ? only.from : null, tooClose: SampleInput['tooClose'] = null
    const ask = async (prompt: string, pictures: string[]) => {
      const r = readSample(await t.ask(prompt, { cwd: folders.version, mode: 'build', pictures }))
      if (r) told = { name: r.name || told.name, idea: r.idea || told.idea }
      return r?.faults ?? []
    }
    for (let make = 0; make <= REMAKES; make++) {
      on(n, make ? 'Making it again, less like an example' : 'Making a new one')
      const had = { told, close }
      if (make) renameWithRetry(dir, earlier)
      startScene(dir, scenePage({ width: landscape ? 1920 : 1080, height: landscape ? 1080 : 1920, fps: 30, duration: 6, look: LOOKS[(tint + n * 3) % LOOKS.length].look }))
      const sheets = shown.flatMap((x) => x.sheets.slice(0, 2))
      await ask(samplePrompt({ part, learnt, n, sheets, code: shown.flatMap((x) => x.code ?? []), other: done[0] ?? null, tooClose }), sheets)
      try { await polish({ dir, video, fps: 30, shown: `samples/${n}/look`, faults: (html) => sceneFaults(html, learnt.slots.some((s) => s.kind === 'text')), ask: (sheets, errors) => ask(sampleFixPrompt({ part, n, sheets, errors }), sheets), t, on: (what) => on(n, what) }) } catch (error) {
        if (!make || !(error instanceof NoScene)) throw error
        // The one before it played, so it is kept and marked as close.
        rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
        renameWithRetry(earlier, dir)
        told = had.told; close = had.close
        break
      }
      rmSync(earlier, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
      if (only) break
      const signature = await t.signature(video), match = closest(signature, known)
      close = match?.close ? match.name : null
      tooClose = match?.close ? match : null
      if (!close || make === REMAKES) { if (n === 1) known.push({ name: 'the other sample', signature }); break }
    }
    done.push({ name: told.name, idea: told.idea, close })
  }
  rmSync(join(folders.version, 'study'), { recursive: true, force: true })
  return done
}

export interface Polish {
  dir: string; video: string; fps: number; /** Its sheets' folder, from where the editor works. */ shown: string
  /** Faults in its code, which only stop it while there is a correction left. */ faults: (html: string) => string[]
  /** Shows it to the editor, who fixes it and says what was wrong. */ ask: (sheets: string[], errors: string[]) => Promise<string[]>
  t: BuildTools; on: (what: string) => void
}
/** Checks and renders a new scene and shows it back, for up to two corrections. Keeps the last version that played. */
export async function polish({ dir, video, fps, shown, faults: codeFaults, ask, t, on }: Polish) {
  const html = join(dir, 'index.html'), kept = join(dir, 'kept.html'), look = join(dir, 'look')
  let problem = ''
  for (let fix = 0; fix <= FIXES; fix++) {
    const last = fix === FIXES
    on(fix ? 'Fixing what it found' : 'Checking it')
    let errors = [...codeFaults(readFileSync(html, 'utf8')), ...await t.check(dir, true)]
    // The last version is shown even with a design fault left in it, as long as it plays.
    if (errors.length && last) errors = await t.check(dir, false)
    if (!errors.length) try { await t.render(dir, video, fps); copyFileSync(html, kept) } catch (error) { errors = [(error as Error).message] }
    problem = errors[0] ?? ''
    if (last) break
    const sheets = errors.length ? [] : (await t.sheet(video, look)).map((f) => f.startsWith(`${shown}/`) ? f : `${shown}/${f}`)
    const faults = await ask(sheets, errors)
    if (!errors.length && !faults.length) break
  }
  if (!existsSync(kept)) throw new NoScene(`The editor could not finish a version that plays. ${problem}`.trim().slice(0, 1000))
  copyFileSync(kept, html)
  rmSync(kept, { force: true })
  rmSync(look, { recursive: true, force: true })
}
