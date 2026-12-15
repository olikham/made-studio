/**
 * Trains an editing style. Each reference is measured on this machine (shots, sound, speech, contact
 * sheets and motion strips), then Claude studies the pictures and writes the guide. Claude runs in the
 * style's own folder with the Read tool only, so it can look at the references and nothing else.
 */
import type { ChildProcess } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import {
  answersPrompt, guideChanges, guideOf, hasGuide, keyFrames, mergeGuide, readTraining, referenceFacts, studyPrompt,
  type Style, type StyleExample, type StyleProposal, type TrainingProgress
} from '@shared/style'
import { MOTION_FPS, strongestWindows, summariseMotion } from '@shared/motion'
import { groupLines, hasSpeech, parseSheets } from '@shared/footage'
import type { Settings, StudioEvent } from '@shared/types'
import { claudeParser } from './agents/adapters'
import { claudeCommand } from './agents/detect'
import type { Editors } from './agents/editors'
import { readLimitsEvent } from './agents/usage'
import type { Business } from './business'
import { log } from './env'
import { transcribe } from './footage'
import { hf } from './hyperframes'
import { probe } from './media'
import { motionSteps } from './motion'
import { renameWithRetry } from './paths'
import { childEnv, extractJson, findExecutable, killTree, run } from './proc'

export interface AskRun { cwd: string; look: boolean; onSpawn: (child: ChildProcess) => void; onPicture: (count: number) => void }
export type Ask = (prompt: string, o: AskRun) => Promise<string>

/** Pure: a Claude run that can only open pictures and notes in its own folder, or nothing at all. */
export function trainingArgs(o: { model: string; effort: string; look: boolean }): string[] {
  return [
    '-p', '--output-format', 'stream-json', '--verbose', '--no-session-persistence',
    '--setting-sources', 'project,local', '--strict-mcp-config', '--permission-prompts', 'none',
    ...(o.model ? ['--model', o.model] : []),
    ...(o.effort ? ['--effort', o.effort] : []),
    '--tools', o.look ? 'Read' : ''
  ]
}

/** Finds a signed-in Claude editor and returns a way to ask it. Throws when there is none to use. */
export async function claudeForTraining(editors: Editors, settings: Settings): Promise<Ask> {
  const row = await editors.signedIn('claude')
  if (!row) throw new Error('Styles are trained by Claude. Add a Claude editor in Editors.')
  if (!settings.consent.claude) throw new Error('Claude has not been allowed to receive your content yet. Allow it in Settings › Agent tools.')
  if (!(await editors.signIn(row)).ok) throw new Error(`${row.name} is not signed in. Sign it in from Settings › Editors.`)
  const command = claudeCommand(settings)
  if (!command) throw new Error('The Claude Code program was not found.')
  const { env } = editors.resolve(row.id)
  return async (prompt, o) => {
    let answer = '', failure = '', pictures = 0, child: ChildProcess | null = null
    const parser = claudeParser((event) => {
      if (event.t === 'tool' && event.status === 'running') o.onPicture(++pictures)
      if (event.t === 'error') failure = event.text
      if (event.t === 'limits') try { editors.recordUsage(row.id, readLimitsEvent(event.windows), 'edit') } catch (error) { log('error', 'record limits', error) }
    })
    const result = await run(command.file, [...command.prefix, ...trainingArgs({ model: row.model, effort: row.effort, look: o.look })], {
      cwd: o.cwd, env: childEnv(env), input: prompt, timeoutMs: 30 * 60_000,
      onSpawn: (c) => { child = c; o.onSpawn(c) },
      onLine: (text, stream) => {
        if (stream === 'stderr') return
        parser.line(text)
        if (parser.state.billingBlocked && child) killTree(child)
        if (text.includes('"type":"result"')) try { answer = String((JSON.parse(text) as { result?: string }).result ?? '') } catch { /* not the result line */ }
      }
    })
    if (result.timedOut) throw new Error('Claude studied for 30 minutes and was stopped. Try fewer references at once.')
    if (parser.state.failed || result.code !== 0 || !answer) throw new Error(failure || result.stderr.trim().split('\n').slice(-3).join(' ').slice(0, 400) || 'Claude stopped without an answer.')
    return answer
  }
}

// ---------------------------------------------------------------- measuring

const json = async (args: string[], cwd: string) => {
  try {
    const result = await hf(args, { cwd, timeoutMs: 600_000 })
    const data = extractJson<Record<string, any>>(result.stdout)
    // What could not be measured is left out of the facts, but never silently.
    if (result.code !== 0 || data?.ok === false) log('error', `measuring: ${args.slice(0, 2).join(' ')}`, data?.error ?? result.stderr.slice(-400))
    return data
  } catch (error) { log('error', `measuring: ${args.slice(0, 2).join(' ')}`, error); return null }
}

/**
 * Measures one reference into `study/<id>` in the style's folder. Whatever cannot be measured is left
 * out of the facts; a file that gives no picture at all returns no frames.
 */
export async function measureReference(folder: string, e: Pick<StyleExample, 'id' | 'path' | 'name' | 'kind'>): Promise<Pick<StyleExample, 'facts' | 'frames' | 'motion'>> {
  const out = join(folder, 'study', e.id)
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  const stored = (name: string) => `study/${e.id}/${name}`
  const info = await probe(e.path).catch(() => null)
  const size = { width: info?.width ?? null, height: info?.height ?? null }
  const details = [`# ${e.name}`, '']

  if (e.kind === 'image' && extname(e.path).toLowerCase() !== '.gif') {
    const ffmpeg = findExecutable('ffmpeg')
    const made = ffmpeg && (await run(ffmpeg, ['-y', '-v', 'error', '-i', e.path, '-frames:v', '1', '-vf', "scale='min(1600,iw)':-2", '-q:v', '3', join(out, 'image.jpg')], { timeoutMs: 60_000 })).code === 0
    const name = made ? 'image.jpg' : `image${extname(e.path).toLowerCase()}`
    if (!made) copyFileSync(e.path, join(out, name))
    const facts = referenceFacts({ kind: 'image', duration: null, ...size, shots: [], changes: 0, bpm: null, words: 0, look: null })
    writeFileSync(join(out, 'details.md'), [...details, facts].join('\n'))
    return { facts, frames: [stored(name)], motion: null }
  }

  const duration = info?.duration ?? null
  const work = join(out, 'work')
  const every = Math.max(0.25, Math.round(((duration ?? 24) / 48) * 100) / 100)
  const events = await json(['measure', 'events', e.path, '--map', '--out', work, '--json'], folder)
  const look = await json(['measure', 'look', e.path, '--json'], folder)
  const sheets = parseSheets(await json(['measure', 'frames', e.path, '--every', String(every), '--out', work, '--json'], folder))
  // Motion strips come from the first minute, where the style is set: the moments where the most moves.
  const steps = await motionSteps(e.path)
  const motion = summariseMotion(steps)
  const windows = await json(['measure', 'frames', e.path, '--events', '--end', String(Math.min(60, duration ?? 60)), '--out', work, '--json'], folder)
  const strips = (Array.isArray(windows?.windows) ? windows.windows : []).filter((w: any) => typeof w?.strip === 'string' && w.frames >= 4)
  const spread = strongestWindows(strips as { start: number; end: number }[], steps, MOTION_FPS, 6)
  const frames: string[] = []
  const take = (path: string, name: string) => {
    const from = join(work, basename(path))
    if (!existsSync(from)) return
    renameWithRetry(from, join(out, name + extname(from)))
    frames.push(stored(name + extname(from)))
  }
  // Two strips for every sheet, so wherever only the first few pictures are used, motion is among them.
  for (let i = 0; i < 3; i++) {
    if (sheets[i]) take(sheets[i], `sheet-${i + 1}`)
    for (const n of [i * 2, i * 2 + 1]) if (spread[n]) take((spread[n] as any).strip, `motion-${n + 1}`)
  }

  const audio = info?.audioCodec ? await json(['audio', e.path, '--only', 'bpm', '--quality', 'local', '--json'], folder) : null
  const words = info?.audioCodec && (duration ?? 0) <= 20 * 60 ? (await transcribe(e.path, work, folder).catch(() => ({ words: [] }))).words : []
  const speech = hasSpeech(words, duration)
  const item = audio?.items?.[0]
  const shots: { start: number; end: number }[] = (Array.isArray(events?.shots) ? events.shots : []).filter((s: any) => typeof s?.start === 'number' && typeof s.end === 'number')
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  const facts = referenceFacts({
    kind: 'video', duration, ...size, shots, motion, changes: Array.isArray(events?.windows) ? events.windows.length : 0, bpm: num(item?.bpm?.value) ?? num(events?.sound?.bpm), words: speech ? words.length : 0,
    look: look && num(look.luma) !== null ? { luma: look.luma, contrast: num(look.contrast) ?? 0, saturation: num(look.saturation) ?? 0, warmth: num(look.warmth) ?? 0 } : null
  })
  details.push(facts, '', `The sheets show one frame every ${every}s.`, '', '## Shots', ...shots.slice(0, 300).map((s, i) => `${i + 1}. ${s.start.toFixed(2)}–${s.end.toFixed(2)}s (${(s.end - s.start).toFixed(2)}s)`))
  if (spread.length) details.push('', '## Motion strips', ...spread.map((w: any, i: number) => `- motion-${i + 1}: ${w.start}–${w.end}s, ${w.frames} frames, ${(w.what ?? []).join('; ')}`))
  if (speech) details.push('', '## Transcript', ...groupLines(words).slice(0, 200).map((l) => `- ${l.start.toFixed(2)}–${l.end.toFixed(2)}: ${l.text}`))
  writeFileSync(join(out, 'details.md'), details.join('\n'))
  rmSync(work, { recursive: true, force: true })
  return { facts, frames, motion }
}

// ---------------------------------------------------------------- training

interface Training { progress: TrainingProgress; child: ChildProcess | null; stopped: boolean; done: Promise<void> }
export type TrainingOutcome = 'questions' | 'review' | 'ready' | 'same'
class Stopped extends Error {}

export class StyleTrainer {
  private active = new Map<string, Training>()
  constructor(private business: Business, private send: (event: StudioEvent) => void, private claude: () => Promise<Ask>, private measure = measureReference) {}

  running(): Record<string, TrainingProgress> { return Object.fromEntries([...this.active].map(([id, t]) => [id, t.progress])) }

  /** Resolves once training has started; how it ends arrives as a `style-training` event. */
  async train(id: string): Promise<void> {
    const style = this.business.get('styles', id)
    if (!style.examples.some((e) => e.kind !== 'missing')) throw new Error('Add at least one reference video or image first.')
    await this.begin(id, { phase: 'measuring', done: 0, total: style.examples.length, detail: '' }, (ask, t) => this.study(id, ask, t))
  }

  /** Answers to Claude's questions, by question id. Anything left out or empty is skipped. */
  async answer(id: string, answers: Record<string, string>): Promise<void> {
    const proposal = this.business.get('styles', id).proposal
    if (proposal?.stage !== 'questions') throw new Error('There are no questions waiting for this style.')
    const asked: StyleProposal = { ...proposal, questions: proposal.questions.map((q) => ({ ...q, answer: (answers[q.id] ?? '').trim().slice(0, 1000) || null })) }
    // Kept first, so a failed run never loses what was typed.
    this.business.setProposal(id, asked)
    if (!asked.questions.some((q) => q.answer)) return this.over(id, this.conclude(id, asked))
    await this.begin(id, { phase: 'finishing', done: 0, total: 0, detail: '' }, async (ask, t) => {
      const style = this.business.get('styles', id)
      const reply = readTraining(await ask(answersPrompt(style, asked.guide, asked.questions), this.runOptions(id, t, false)), { questions: false })
      this.check(t)
      return this.conclude(id, { ...asked, guide: mergeGuide(asked.guide, reply.guide, []), why: { ...asked.why, ...reply.why } })
    })
  }

  /** Keep the changes a retraining proposed, or throw them (or the open questions) away. */
  decide(id: string, keep: boolean): Style {
    const proposal = this.business.get('styles', id).proposal
    if (!proposal) throw new Error('There are no changes waiting for this style.')
    if (this.active.has(id)) throw new Error('This style is training. Stop it first.')
    return keep ? this.business.applyTraining(id, proposal) : this.business.setProposal(id, null)
  }

  async stop(id: string): Promise<void> {
    const t = this.active.get(id)
    if (!t) return
    t.stopped = true
    if (t.child) killTree(t.child)
    await t.done
  }
  async stopAll(): Promise<void> {
    await Promise.race([Promise.all([...this.active.keys()].map((id) => this.stop(id))), new Promise((r) => setTimeout(r, 4000))])
  }

  private async begin(id: string, progress: TrainingProgress, work: (ask: Ask, t: Training) => Promise<TrainingOutcome>): Promise<void> {
    if (this.active.has(id)) throw new Error('This style is already training.')
    const t: Training = { progress, child: null, stopped: false, done: Promise.resolve() }
    this.active.set(id, t)
    let ask: Ask
    try { ask = await this.claude() } catch (error) { this.active.delete(id); throw error }
    this.tell(id, t, {})
    t.done = work(ask, t).then(
      (outcome) => this.over(id, outcome),
      (error: Error) => {
        const stopped = t.stopped || error instanceof Stopped
        if (!stopped) log('error', 'style training', error)
        this.over(id, null, stopped ? undefined : error.message)
      })
  }

  private async study(id: string, ask: Ask, t: Training): Promise<TrainingOutcome> {
    const folder = this.business.styleFolder(id)
    const examples = this.business.get('styles', id).examples.filter((e) => e.kind !== 'missing')
    for (const [i, e] of examples.entries()) {
      this.check(t)
      this.tell(id, t, { done: i, total: examples.length, detail: e.name })
      // References measured before motion was are measured again.
      const measured = e.frames.length && (e.kind !== 'video' || e.motion) && e.frames.every((f) => existsSync(join(folder, f))) && existsSync(join(folder, 'study', e.id, 'details.md'))
      if (!measured && existsSync(e.path)) this.business.setExampleStudy(id, e.id, await this.measure(folder, e))
    }
    this.check(t)
    const style = this.business.get('styles', id)
    const ids = new Set(examples.map((e) => e.id))
    const seen = style.examples.filter((e) => ids.has(e.id) && e.frames.length)
    if (!seen.length) throw new Error('None of the references could be read. Try different files.')
    // With nothing new, training again takes a fresh look at all of them.
    const anyNew = seen.some((e) => !e.learnt)
    const fresh = seen.filter((e) => !anyNew || !e.learnt), old = seen.filter((e) => anyNew && e.learnt)
    const frames = new Map([...keyFrames(fresh, 48), ...keyFrames(old, 12)])
    const refs = [...fresh.map((e) => ({ e, isNew: true })), ...old.map((e) => ({ e, isNew: false }))]
      .map(({ e, isNew }) => ({ name: e.name, facts: e.facts, frames: frames.get(e.id) ?? [], details: `study/${e.id}/details.md`, isNew }))
    this.tell(id, t, { phase: 'studying', done: 0, total: refs.reduce((n, r) => n + r.frames.length, 0), detail: '' })
    const reply = readTraining(await ask(studyPrompt(style, refs), this.runOptions(id, t, true)))
    this.check(t)
    const proposal: StyleProposal = {
      stage: reply.questions.length ? 'questions' : 'review', at: new Date().toISOString(), guide: reply.guide, why: reply.why as Record<string, string>,
      questions: reply.questions, exampleIds: seen.map((e) => e.id)
    }
    if (proposal.stage === 'review') return this.conclude(id, proposal)
    this.business.setProposal(id, proposal)
    return 'questions'
  }

  /** A first guide is the style at once; later changes wait to be kept. */
  private conclude(id: string, proposal: StyleProposal): TrainingOutcome {
    const style = this.business.get('styles', id)
    const changes = guideChanges(guideOf(style), mergeGuide(guideOf(style), proposal.guide, style.locked))
    if (hasGuide(style) && changes.length) { this.business.setProposal(id, { ...proposal, stage: 'review' }); return 'review' }
    const first = !hasGuide(style)
    this.business.applyTraining(id, proposal)
    return first ? 'ready' : 'same'
  }

  private runOptions = (id: string, t: Training, look: boolean): AskRun => ({
    cwd: this.business.styleFolder(id), look,
    onSpawn: (child) => { t.child = child; if (t.stopped) killTree(child) },
    onPicture: (n) => this.tell(id, t, { done: Math.min(n, t.progress.total) })
  })
  private check(t: Training): void { if (t.stopped) throw new Stopped() }
  private tell(id: string, t: Training, patch: Partial<TrainingProgress>): void {
    t.progress = { ...t.progress, ...patch }
    this.send({ type: 'style-training', styleId: id, progress: t.progress })
  }
  private over(id: string, outcome: TrainingOutcome | null, error?: string): void {
    this.active.delete(id)
    this.send({ type: 'style-training', styleId: id, progress: null, ...(outcome ? { outcome } : {}), ...(error ? { error } : {}) })
  }
}
