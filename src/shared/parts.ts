/**
 * Parts: animations learnt from several examples the user chose, so each use can be made fresh. This file
 * holds the records, how well trained a part is, and which job comes next. Pure: the files on disk are
 * kept by src/main/parts/store.ts.
 */
import { z } from 'zod'

export const UNCATEGORISED = 'Uncategorised'
export const START_CATEGORIES = ['Motion graphics', 'Text', 'Interface', 'Logo and endings', 'Backgrounds', 'Transitions']
export const MIN_PIECE = 0.5, MAX_PIECE = 20
/** The longest reference that can be split, in seconds. */
export const MAX_REFERENCE = 600
/** Beyond these a record could not be read back, so adding more is refused. */
export const MAX_PIECES = 60, MAX_EXAMPLES = 200, MAX_NOTES = 100

const text = (max: number) => z.string().max(max).default('')
const num = z.number().default(0)

/** An area of the picture, in the clip's own pixels. */
export interface Box { x: number; y: number; w: number; h: number }

export const pieceSchema = z.object({
  id: z.string().max(40), start: z.number(), end: z.number(), what: text(300),
  /** The part it goes to: one that exists, or a new one. */
  partId: z.string().max(40).nullable().default(null),
  newPart: z.object({ name: z.string().max(80), category: z.string().max(60) }).nullable().default(null),
  state: z.enum(['open', 'accepted', 'rejected']).default('open')
})
export type Piece = z.infer<typeof pieceSchema>

/** A reference the user added, split into pieces that wait for a decision. */
export const uploadSchema = z.object({
  id: z.string().max(40), name: text(300), /** The user's own file, only needed until it has been copied. */ path: text(2000), at: text(40), status: z.enum(['reading', 'review', 'failed']).default('failed'), error: text(1000),
  duration: num, width: num, height: num, fps: num, pieces: z.array(pieceSchema).max(MAX_PIECES).default([]),
  /** The part it was added for, when it was added from that part's page. */
  partId: z.string().max(40).nullable().default(null),
  /** The editor that splits it. Empty in records saved before one could be chosen. */
  editorId: text(40)
})
export type Upload = z.infer<typeof uploadSchema>

const UNITS = ['s', 'frames', 'x', 'px', '%', 'chars/s', 'deg'] as const
/** One measured move in an example, such as "camera settle, 0.6 s". */
export const moveSchema = z.object({ name: z.string().min(1).max(80), value: z.number(), unit: z.enum(UNITS) })
export type Move = z.infer<typeof moveSchema>

const exampleSchema = z.object({
  id: z.string().max(40), /** The reference it came from. */ from: text(300), what: text(300),
  duration: num, width: num, height: num, fps: num,
  status: z.enum(['waiting', 'measuring', 'rebuilding', 'good', 'weak', 'failed']).default('waiting'),
  /** Why it is weaker or failed, in plain words. */
  reason: text(2000), score: z.number().nullable().default(null), moves: z.array(moveSchema).max(60).default([]),
  fontNote: text(300), acceptedAt: text(40)
})
export type PartExample = z.infer<typeof exampleSchema>
export type ExampleStatus = PartExample['status']

const rangeSchema = z.object({ name: z.string().max(80), unit: z.enum(UNITS), low: z.number(), high: z.number(), typical: z.number() })
export type Range = z.infer<typeof rangeSchema>

const lines = (max: number) => z.array(z.string().max(600)).max(max).default([])
/** What a part has learnt: what is always there, how it may vary, and the numbers behind it. */
export const learntSchema = z.object({
  always: lines(20),
  options: z.array(z.object({ moment: z.string().max(120), ways: lines(12) })).max(16).default([]),
  quality: lines(20), ranges: z.array(rangeSchema).max(40).default([]),
  slots: z.array(z.object({ name: z.string().max(80), kind: z.enum(['text', 'image', 'logo']), min: num, max: num })).max(20).default([]),
  length: z.object({ low: num, high: num }).default({ low: 0, high: 0 }), starts: lines(8), ends: lines(8)
})
export type Learnt = z.infer<typeof learntSchema>

const versionSchema = z.object({
  id: z.string().max(40), at: text(40), learnt: learntSchema, exampleIds: z.array(z.string().max(40)).max(200).default([]),
  /** `close` names the example a sample stayed too close to. */
  samples: z.array(z.object({ name: text(120), idea: text(600), close: z.string().max(300).nullable().default(null) })).max(4).default([])
})
export type PartVersion = z.infer<typeof versionSchema>

export const partSchema = z.object({
  id: z.string().max(40), name: z.string().min(1).max(80), category: z.string().min(1).max(60).default(UNCATEGORISED), createdAt: text(40),
  examples: z.array(exampleSchema).max(MAX_EXAMPLES).default([]),
  notes: z.array(z.object({ at: text(40), text: z.string().max(1000) })).max(MAX_NOTES).default([]),
  /** The version in use, and the newer one waiting for a decision. */
  approved: versionSchema.nullable().default(null), draft: versionSchema.nullable().default(null),
  /** It needs to learn again: examples or notes changed. */
  stale: z.boolean().default(false), error: text(1000),
  /** When the user asked for it to learn, until that is done. No editor does anything for a part without this. */
  learnAt: text(40),
  /** The editor that rebuilds and learns it. Empty in records saved before one could be chosen. */
  editorId: text(40)
})
export type Part = z.infer<typeof partSchema>

/** An editor that cannot go on for now. Only parts that use it wait; another is never used in its place unless the user says so. */
const stuckSchema = z.object({ editorId: text(40), /** Its limit is spent, or it cannot be asked at all. */ reason: z.enum(['limit', 'editor']), resumeAt: z.string().nullable().default(null), message: text(500) })
export type StuckEditor = z.infer<typeof stuckSchema>
/** Before an editor could be chosen, the queue had one reason to wait, for the one Claude editor it used. */
function fromOldQueue(value: unknown): unknown {
  const v = value as { paused?: unknown; reason?: unknown; resumeAt?: unknown; message?: unknown } | null
  if (typeof v?.reason !== 'string') return value
  const reason = v.paused ? { limit: 'limit', claude: 'editor' }[v.reason] : undefined
  return { paused: v.paused === true && !reason, stuck: reason ? [{ editorId: '', reason, resumeAt: v.resumeAt ?? null, message: v.message ?? '' }] : [] }
}
export const queueSchema = z.preprocess(fromOldQueue, z.object({ /** The user paused it. */ paused: z.boolean().default(false), stuck: z.array(stuckSchema).max(60).default([]) }))
export type PartsQueue = z.infer<typeof queueSchema>
/** What the queue is doing now. `round` is the correction while rebuilding, and the sample while making samples. */
export interface PartsProgress { partId: string; /** The editor doing it. */ editorId: string; exampleId: string | null; phase: 'measuring' | 'rebuilding' | 'comparing' | 'learning' | 'samples'; round: number; detail: string; waiting: number }
export type Job = { kind: 'example'; partId: string; exampleId: string } | { kind: 'learn'; partId: string }

export interface DiffScore { pass: boolean; mean: number; /** Seconds where the two differ most. */ worst: number[]; /** Moments where something is missing. */ missing: string[] }
/**
 * The pass mark. The last number is the worst small area of the picture: a rebuild the user approved
 * scored 0.73 there, since the exact font is rarely available, and one with its photo redrawn 0.69.
 */
const PASS = { mean: 0.92, p05: 0.85, cell: 0.7 }
/** Reads what `hyperframes diff` measured. Null when it measured nothing. */
export function scoreOf(data: unknown): DiffScore | null {
  const d = data as { ssim?: { mean?: unknown; p05?: unknown; cell_p05?: unknown }; missing_content?: { pass?: boolean; spans?: unknown }; cuts?: { missing?: unknown }; worst?: unknown } | null
  const { mean, p05, cell_p05: cell } = d?.ssim ?? {}, array = (v: unknown): unknown[] => Array.isArray(v) ? v : []
  if (typeof mean !== 'number' || typeof p05 !== 'number' || typeof cell !== 'number') return null
  const spans = array(d!.missing_content?.spans).flatMap((s) => { const [a, b] = array(s).map(Number); return b >= a ? [a.toFixed(1) === b.toFixed(1) ? `${b.toFixed(1)}s` : `${a.toFixed(1)} to ${b.toFixed(1)}s`] : [] })
  const changes = array(d!.cuts?.missing).flatMap((t) => typeof t === 'number' && t > 0.1 ? [`${t.toFixed(1)}s (a sudden change)`] : [])
  return {
    pass: mean >= PASS.mean && p05 >= PASS.p05 && cell >= PASS.cell && d!.missing_content?.pass !== false, mean: Math.round(mean * 1000) / 1000,
    worst: array(d!.worst).flatMap((w) => { const t = (w as { t?: unknown } | null)?.t; return typeof t === 'number' ? [t] : [] }).slice(0, 4), missing: [...spans, ...changes].slice(0, 8)
  }
}

/** Names for the animations most edits are made of. Only names: nothing exists until the user teaches it. */
const COMMON: [string, string][] = [
  ['AI prompting', 'Interface'], ['Chat message', 'Interface'], ['Button click', 'Interface'], ['Text reveal', 'Text'], ['Chart build', 'Motion graphics'], ['Logo reveal', 'Logo and endings'], ['End card', 'Logo and endings'], ['Scene transition', 'Transitions']
]
export interface AnimationChoice { name: string; category: string; chosen: boolean; /** What to change on the piece. */ patch: Partial<Piece> }

/** What a piece can be called: the user's parts, names already used in the same video, then common ones. Each name once. */
export function animationChoices(piece: Piece, pieces: Piece[], parts: Pick<Part, 'id' | 'name' | 'category'>[], categories: string[]): { title: string; choices: AnimationChoice[] }[] {
  const key = (name: string) => name.trim().toLowerCase(), own = piece.partId ? null : piece.newPart
  const saved = parts.map((p) => ({ name: p.name, category: p.category, chosen: p.id === piece.partId || (!!own && key(own.name) === key(p.name) && own.category === p.category), patch: { partId: p.id } }))
  const used = new Set(saved.map((c) => key(c.name))), here: AnimationChoice[] = []
  const named = (name: string, category: string, chosen = false): AnimationChoice => ({ name, category, chosen, patch: { newPart: { name, category } } })
  // Its own name always shows, even when a part in another category shares it, or nothing would be ticked.
  if (own && !saved.some((c) => c.chosen)) { here.push(named(own.name, own.category, true)); used.add(key(own.name)) }
  for (const p of pieces) if (p.id !== piece.id && p.state === 'open' && !p.partId && p.newPart && !used.has(key(p.newPart.name))) { here.push(named(p.newPart.name, p.newPart.category)); used.add(key(p.newPart.name)) }
  const byName = <T extends { name: string }>(list: T[]) => list.sort((a, b) => a.name.localeCompare(b.name))
  return [
    { title: 'Your animations', choices: byName(saved) }, { title: 'In this video', choices: byName(here) },
    { title: 'Common animations', choices: COMMON.filter(([name]) => !used.has(key(name))).map(([name, category]) => named(name, categories.includes(category) ? category : UNCATEGORISED)) }
  ].filter((g) => g.choices.length)
}

export interface PieceGroup { key: string; name: string; /** The animation they join, when there is one already. */ part: Pick<Part, 'id' | 'name' | 'category'> | null; pieces: Piece[]; /** What puts another piece with them. */ patch: Partial<Piece> }
/** Kept pieces by the animation they will teach, in the order they come in the video. */
export function groupPieces(pieces: Piece[], parts: Pick<Part, 'id' | 'name' | 'category'>[]): PieceGroup[] {
  const groups = new Map<string, PieceGroup>(), key = (s: string) => s.trim().toLowerCase()
  for (const p of pieces) {
    const own = p.newPart ?? { name: p.what, category: UNCATEGORISED }
    const part = parts.find((x) => p.partId ? x.id === p.partId : key(x.name) === key(own.name) && x.category === own.category) ?? null
    const id = part?.id ?? `${key(own.name)}|${own.category}`, group = groups.get(id)
    if (group) group.pieces.push(p)
    else groups.set(id, { key: id, name: part?.name ?? own.name, part, pieces: [p], patch: part ? { partId: part.id, newPart: null } : { partId: null, newPart: { ...own } } })
  }
  return [...groups.values()]
}

/** What a typed name means: the animation already called that, or a new one in the category the piece has. */
export function nameFor(typed: string, piece: Piece, pieces: Piece[], parts: Pick<Part, 'id' | 'name' | 'category'>[], categories: string[]): Partial<Piece> {
  const name = typed.trim(), same = animationChoices(piece, pieces, parts, categories).flatMap((g) => g.choices).find((c) => c.name.trim().toLowerCase() === name.toLowerCase())
  return same?.patch ?? { newPart: { name, category: piece.newPart?.category ?? parts.find((p) => p.id === piece.partId)?.category ?? UNCATEGORISED } }
}

const tidy = (n: number) => Math.round(n * 1000) / 1000

/** The piece on exact frames and inside the clip, or null when it cannot be used. */
export function clampPiece(p: Piece, duration: number, fps: number): Piece | null {
  if (!Number.isFinite(p.start) || !Number.isFinite(p.end) || !(fps > 0)) return null
  const last = Math.floor(duration * fps + 1e-6)
  const at = (s: number) => Math.min(last, Math.max(0, Math.round(s * fps)))
  const from = at(p.start), to = at(p.end), length = (to - from) / fps
  if (length < MIN_PIECE - 1e-6 || length > MAX_PIECE + 1e-6) return null
  return { ...p, start: from / fps, end: to / fps }
}

const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b), mid = s.length >> 1; return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2 }

/** Ranges worked out from what the examples measured. The editor only says which measurements belong together. */
export function rangesFrom(examples: PartExample[], sources: Record<string, { exampleId: string; name: string }[]>): Range[] {
  return Object.entries(sources).flatMap(([name, from]) => {
    const found = from.flatMap((f) => {
      const e = examples.find((x) => x.id === f.exampleId), move = e?.moves.find((x) => x.name === f.name)
      return e && move ? [{ good: e.status === 'good', move }] : []
    })
    const kept = found.some((f) => f.good) ? found.filter((f) => f.good) : found
    if (!kept.length) return []
    const unit = kept[0].move.unit, values = kept.filter((f) => f.move.unit === unit).map((f) => f.move.value)
    return [{ name, unit, low: tidy(Math.min(...values)), high: tidy(Math.max(...values)), typical: tidy(median(values)) }]
  })
}

/** How well trained it is. Weaker examples are learnt from but not counted. */
export function level(part: Pick<Part, 'examples'>): { count: number; label: string } {
  const count = part.examples.filter((e) => e.status === 'good').length
  if (!count) return { count, label: part.examples.some((e) => e.status === 'weak') ? 'Only weaker examples' : 'Nothing learnt yet' }
  return { count, label: count === 1 ? 'Close to its only example' : count < 5 ? 'Starting to vary' : 'Well trained' }
}

export const usable = (e: Pick<PartExample, 'status'>) => e.status === 'good' || e.status === 'weak'
type Teachable = Pick<Part, 'examples' | 'stale' | 'learnAt'>

/** Examples still to rebuild for what the user asked for. Ones added after that wait for the next time. */
export const toRebuild = (p: Pick<Part, 'examples' | 'learnAt'>): PartExample[] => p.learnAt ? p.examples.filter((e) => e.status === 'waiting' && e.acceptedAt <= p.learnAt).sort((a, b) => a.acceptedAt.localeCompare(b.acceptedAt)) : []
/** Whether pressing Learn would do something. */
export const canLearn = (p: Teachable): boolean => !p.learnAt && p.stale && p.examples.some((e) => e.status === 'waiting' || usable(e))

/** How far along learning is, from 0 to 1. Each example is a step, then the learning, then each of two samples. */
export function howFar(part: Pick<Part, 'id' | 'examples' | 'learnAt'>, running: PartsProgress | null): number {
  if (!part.learnAt) return 0
  const asked = part.examples.filter((e) => e.acceptedAt <= part.learnAt), left = asked.filter((e) => ['waiting', 'measuring', 'rebuilding'].includes(e.status)).length
  const now = running?.partId !== part.id ? 0 : running.phase === 'samples' ? Math.min(2, Math.max(1, running.round)) : { measuring: 0.1, rebuilding: 0.3, comparing: 0.7, learning: 0.3 }[running.phase]
  return Math.min(0.97, (asked.length - left + now) / (asked.length + 3))
}

/** Only parts the user asked for, in that order: each one's waiting examples, oldest first, and then the learning. */
export function nextJob(parts: Part[]): Job | null {
  for (const p of parts.filter((x) => x.learnAt).sort((a, b) => a.learnAt.localeCompare(b.learnAt))) {
    const next = toRebuild(p)[0]
    if (next) return { kind: 'example', partId: p.id, exampleId: next.id }
    if (p.stale && !p.error && p.examples.some(usable)) return { kind: 'learn', partId: p.id }
  }
  return null
}

/** A part, example or version with addresses the window can play. Null when the file is not there. */
export interface ExampleView extends PartExample { clip: string; poster: string | null; rebuild: string | null }
export interface VersionView extends Omit<PartVersion, 'samples'> { samples: (PartVersion['samples'][number] & { video: string | null })[] }
export interface PartView extends Omit<Part, 'examples' | 'approved' | 'draft'> { examples: ExampleView[]; approved: VersionView | null; draft: VersionView | null }
export interface UploadView extends Omit<Upload, 'path'> { source: string | null }
export interface PartsLibrary { parts: PartView[]; uploads: UploadView[]; categories: string[]; queue: PartsQueue; progress: PartsProgress | null }

export type Shape = 'landscape' | 'square' | 'portrait'
export const shapeOf = (width: number, height: number): Shape => width > height * 1.1 ? 'landscape' : height > width * 1.1 ? 'portrait' : 'square'
/** The shapes it has been learnt in. */
export function shapes(part: Pick<Part, 'examples'>): Shape[] {
  const seen = new Set(part.examples.filter(usable).map((e) => shapeOf(e.width, e.height)))
  return (['landscape', 'square', 'portrait'] as const).filter((s) => seen.has(s))
}
