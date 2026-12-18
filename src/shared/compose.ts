/**
 * Composing a video from animations: what is kept for it, the form every scene has to take so its words and the
 * video's look can change without AI, and the video file made from the scenes. Pure; files are kept by
 * src/main/compose/composer.ts.
 */
import { z } from 'zod'
import { fontFaces, FONTS, fontsIn } from './fonts'
import { aspectOf, versionSize } from './versions'

const colour = z.string().regex(/^#[0-9a-f]{6}$/i)
const font = z.enum(FONTS.map((f) => f.name) as [string, ...string[]])
/** One look for the whole video. Every scene reads it, so a change shows everywhere at once. */
export const lookSchema = z.object({ background: colour, text: colour, accent: colour, surface: colour, heading: font, body: font, /** Roundness of corners, in pixels. */ corners: z.number().min(0).max(60),
  /** The user's logo, as a file in the video's folder. Empty without one. */ logo: z.string().regex(/^(assets\/logo-[0-9a-f]{8}\.(svg|png|webp|jpe?g))?$/).default('') })
export type Look = z.infer<typeof lookSchema>

export const LOOKS: { name: string; look: Look }[] = [
  { name: 'Ember', look: { background: '#15110f', text: '#fff4e8', accent: '#ff9d42', surface: '#2a211c', heading: 'Outfit', body: 'Inter', corners: 24, logo: '' } },
  { name: 'Paper', look: { background: '#f5f0e6', text: '#1f1a17', accent: '#d9482b', surface: '#ffffff', heading: 'Playfair Display', body: 'Inter', corners: 12, logo: '' } },
  { name: 'Clean', look: { background: '#f6f7f9', text: '#12151c', accent: '#2f6bff', surface: '#ffffff', heading: 'Inter', body: 'Inter', corners: 28, logo: '' } },
  { name: 'Forest', look: { background: '#0c2b22', text: '#f3f0dd', accent: '#ffcf56', surface: '#164436', heading: 'Montserrat', body: 'Lato', corners: 20, logo: '' } },
  { name: 'Coral', look: { background: '#ff6b4a', text: '#1d0f0a', accent: '#fff3d6', surface: '#ffd9c7', heading: 'Archivo Black', body: 'Inter', corners: 32, logo: '' } },
  { name: 'Sky', look: { background: '#d7ecf7', text: '#0d2836', accent: '#f25c3c', surface: '#ffffff', heading: 'Nunito', body: 'Nunito', corners: 36, logo: '' } },
  { name: 'Signal', look: { background: '#0b0c0d', text: '#ecf0e8', accent: '#b7f34b', surface: '#1b1e1c', heading: 'Space Mono', body: 'IBM Plex Mono', corners: 4, logo: '' } },
  { name: 'Poster', look: { background: '#f3c22f', text: '#171410', accent: '#1746d1', surface: '#fff6d8', heading: 'League Gothic', body: 'Roboto', corners: 0, logo: '' } }
]

/** One word or line the user can change. Its id is the name of the variable in the scene. */
export const wordSchema = z.object({ id: z.string().max(40), label: z.string().max(80), value: z.string().max(300), max: z.number().nullable().default(null) })
export type Word = z.infer<typeof wordSchema>
const id8 = z.string().regex(/^s[0-9a-f]{8}$/)
export const takeSchema = z.object({
  id: id8, at: z.string().max(40), idea: z.string().max(600).default(''), duration: z.number().min(0.2).max(60), width: z.number(), height: z.number(),
  words: z.array(wordSchema).max(24).default([]), /** Something to show until this video's own version is made. */ standIn: z.boolean().default(false), /** The animation's sample a stand-in is a copy of, counted from 1. */ sample: z.number().nullable().default(null),
  /** The example it stayed too close to. */ close: z.string().max(300).nullable().default(null)
})
export type Take = z.infer<typeof takeSchema>
/** How a scene arrives from the one before it. */
export const JOINS = ['cut', 'slide', 'zoom', 'fade', 'sweep', 'circle'] as const
export type Join = (typeof JOINS)[number]
/** The shapes a video can be exported in, besides its own. */
export const SHAPES = ['9:16', '16:9', '1:1'] as const
export type Shape = (typeof SHAPES)[number]
export const sceneSchema = z.object({
  id: id8, name: z.string().max(80), /** The animation it is made from, or null when described or left to the editor. */ partId: z.string().max(40).nullable(),
  ask: z.string().max(1000).default(''), words: z.record(z.string().max(40), z.string().max(300)).default({}),
  /** Set by the user; otherwise the take's own length. */ length: z.number().min(0.5).max(60).nullable().default(null),
  takes: z.array(takeSchema).max(60).default([]), take: id8.nullable().default(null), /** Videos from before joins keep their cuts. */ join: z.enum(JOINS).default('cut')
})
export type Scene = z.infer<typeof sceneSchema>
export const MAX_SCENES = 60
export const compositionSchema = z.object({ version: z.literal(1).default(1), look: lookSchema.default(LOOKS[0].look), scenes: z.array(sceneSchema).max(MAX_SCENES).default([]), /** Which take of each scene is in the video now. */ mounted: z.record(z.string(), z.string()).default({}) })
export type Composition = z.infer<typeof compositionSchema>

/** What the editor is asked for: the first version, a different one, this one with a change, or this one arranged for another shape. */
export const orderSchema = z.object({ sceneId: id8, /** Only for another shape. */ shape: z.enum(SHAPES).nullable().default(null), kind: z.enum(['first', 'another', 'change', 'fit']), note: z.string().max(1000).default(''), editorId: z.string().max(40), at: z.string().max(40), error: z.string().max(1000).default('') })
export type Order = z.infer<typeof orderSchema>

/** One version of a scene arranged for another shape. It belongs to exactly that version, as it was then. */
export const fitSchema = z.object({ of: id8, hash: z.string().max(64), shape: z.enum(SHAPES), take: takeSchema })
export type Fit = z.infer<typeof fitSchema>

export type ComposeOp =
  | { do: 'add'; partId?: string; ask?: string; index?: number; /** Who makes it. Without one only the stand-in is added. */ editorId?: string }
  | { do: 'remove'; sceneId: string } | { do: 'restore'; scene: Scene; index: number } | { do: 'move'; sceneId: string; to: number }
  | { do: 'words'; sceneId: string; words: Record<string, string> } | { do: 'length'; sceneId: string; seconds: number | null } | { do: 'take'; sceneId: string; takeId: string }
  | { do: 'look'; look: Look } | { do: 'logo'; /** Where it is on disk; null takes it away. */ path: string | null } | { do: 'make'; sceneId: string; kind: Order['kind']; note?: string; editorId: string } | { do: 'stop'; sceneId: string } | { do: 'carryOn'; editorId: string }
  | { do: 'join'; /** The scene that arrives; null for every scene. */ sceneId: string | null; join: Join } | { do: 'fit'; shape: Shape; editorId: string } | { do: 'unfit'; shape: Shape }

export const COMPOSE_OPS = ['add', 'remove', 'restore', 'move', 'words', 'length', 'take', 'look', 'logo', 'make', 'stop', 'carryOn', 'join', 'fit', 'unfit'] as const satisfies ComposeOp['do'][]

export interface SceneView extends Scene {
  still: string | null; /** A sample to play until there is a still. */ clip: string | null; /** A fault found by the check, in plain words. */ problem: string | null
  /** The editor is at work on it, it waits its turn, or it could not be made. */
  making: { state: 'making' | 'waiting' | 'failed'; detail: string; /** 0 to 1 */ progress: number } | null
}
export interface ComposeView { look: Look; /** Where to show the logo from. */ logo: string | null; scenes: SceneView[]; duration: number; /** The editor cannot go on for now. */ stuck: { message: string; limit: boolean } | null }
/** One shape the video can be exported in. */
export interface ShapeView {
  /** Null for a video of a size that has no name. */ shape: Shape | null; own: boolean; width: number; height: number
  /** A picture of each scene, and whether it was made for this shape or is shown whole on the background. */ scenes: { still: string | null; made: boolean }[]
  /** How many scenes could be arranged for it. */ todo: number; making: { progress: number; waiting: boolean } | null; failed: string
}
export interface ShapesView { shapes: ShapeView[]; background: string; /** Scenes that still show a stand-in. */ unmade: number; stuck: ComposeView['stuck'] }
/** Where a word is on the picture, as shares of it. */
export interface Spot { sceneId: string; wordId: string; x: number; y: number; w: number; h: number }

export const takeOf = (scene: Scene): Take | null => scene.takes.find((t) => t.id === scene.take) ?? scene.takes.at(-1) ?? null
export const lengthOf = (scene: Scene): number => scene.length ?? takeOf(scene)?.duration ?? 2
export const wordsOf = (scene: Scene): Word[] => (takeOf(scene)?.words ?? []).map((w) => ({ ...w, value: scene.words[w.id] ?? w.value }))
/** Stands for a scene that is being added, until it is there. */
export const NEW_SCENE = 's00000000'
/** What the screen shows at once, before the change has reached the disk. Anything else waits for the answer. */
export function foresee(view: ComposeView, op: ComposeOp, fps: number, add?: { name: string; clip: string | null; length: number }): ComposeView {
  const swap = (id: string, change: (s: SceneView) => Partial<SceneView>) => view.scenes.map((s) => s.id === id ? { ...s, ...change(s) } : s)
  const insert = (list: SceneView[], s: SceneView, at: number | undefined) => { const next = [...list]; next.splice(Math.max(0, at ?? next.length), 0, s); return next }
  const bare = { still: null, clip: null, problem: null, making: null }
  let scenes = view.scenes, look = view.look
  switch (op.do) {
    case 'add': scenes = insert(scenes, { id: NEW_SCENE, name: add?.name ?? '', partId: op.partId ?? null, ask: op.ask ?? '', words: {}, length: add?.length ?? null, takes: [], take: null, join: nextJoin(scenes), ...bare, clip: add?.clip ?? null }, op.index); break
    case 'remove': scenes = scenes.filter((s) => s.id !== op.sceneId); break
    case 'restore': scenes = insert(scenes.filter((s) => s.id !== op.scene.id), { ...op.scene, ...bare }, op.index); break
    case 'move': { const s = scenes.find((x) => x.id === op.sceneId); if (s) scenes = insert(scenes.filter((x) => x !== s), s, op.to); break }
    case 'words': scenes = swap(op.sceneId, (s) => ({ words: { ...s.words, ...op.words } })); break
    case 'length': scenes = swap(op.sceneId, () => ({ length: op.seconds })); break
    case 'take': scenes = swap(op.sceneId, () => ({ take: op.takeId, length: null })); break
    case 'make': scenes = swap(op.sceneId, () => ({ making: { state: 'waiting', detail: '', progress: 0 } })); break
    case 'stop': scenes = swap(op.sceneId, () => ({ making: null })); break
    case 'look': look = op.look; break
    case 'join': scenes = scenes.map((s) => op.sceneId === null || s.id === op.sceneId ? { ...s, join: op.join } : s); break
    default: return view
  }
  return { ...view, look, scenes, duration: totalOf(scenes, fps) }
}
const round = (n: number) => Math.round(n * 1000) / 1000
/** Each scene with when it starts, one after another, on whole frames. */
export function placed(scenes: Scene[], fps: number): { scene: Scene; start: number; length: number }[] {
  let frame = 0
  return scenes.map((scene) => { const frames = Math.max(1, Math.round(lengthOf(scene) * fps)), start = round(frame / fps); frame += frames; return { scene, start, length: round(frames / fps) } })
}
export const totalOf = (scenes: Scene[], fps: number): number => { const last = placed(scenes, fps).at(-1); return last ? round(last.start + last.length) : 0 }

/** A new scene arrives as the last one did, so a video moves in one way until the user says otherwise. */
export const nextJoin = (scenes: Scene[]): Join => scenes.at(-1)?.join ?? 'slide'
const LONGEST = 0.5
/** The moments where one scene turns into the next. The earlier one is held on its last frame meanwhile, so no length changes. */
export function joinsOf(scenes: Scene[], fps: number): { from: Scene; to: Scene; join: Exclude<Join, 'cut'>; at: number; length: number }[] {
  const list = placed(scenes, fps)
  return list.flatMap((p, i) => {
    const join = p.scene.join ?? 'cut', frames = i ? Math.round(Math.min(LONGEST, list[i - 1].length * 0.4, p.length * 0.4) * fps) : 0
    return join === 'cut' || frames < 3 ? [] : [{ from: list[i - 1].scene, to: p.scene, join, at: p.start, length: round(frames / fps) }]
  })
}

/** The shapes to offer, with the video's own among them. */
export function shapesFor(o: { width: number; height: number }): { shape: Shape | null; own: boolean; width: number; height: number }[] {
  const mine = aspectOf(o.width, o.height), own = SHAPES.find((s) => s === mine) ?? null
  return [...(own ? [] : [{ shape: null, own: true, width: o.width, height: o.height }]), ...SHAPES.map((shape) => shape === own ? { shape, own: true, width: o.width, height: o.height } : { shape, own: false, ...versionSize(shape, o) })]
}

/** The scenes as another shape shows them: arranged for it where that was done, otherwise as they are. Words, order, lengths and joins stay. */
export function reshaped(c: Composition, fitOf: (take: Take) => Take | null): Composition {
  return { ...c, scenes: c.scenes.map((scene) => {
    const take = takeOf(scene), fit = take && fitOf(take)
    return fit ? { ...scene, length: lengthOf(scene), words: Object.fromEntries(wordsOf(scene).map((w) => [w.id, w.value])), takes: [fit], take: fit.id } : scene
  }) }
}

// ---------------------------------------------------------------- the form of a scene

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;')
const unescape = (s: string) => s.replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const variables = (html: string) => /data-composition-variables\s*=\s*(?:'([^']*)'|"([^"]*)")/.exec(html)

/** The look as the variables a scene reads. */
export const lookValues = (l: Look): Record<string, string> => ({
  'look-background': l.background, 'look-text': l.text, 'look-accent': l.accent, 'look-surface': l.surface, 'look-heading': l.heading, 'look-body': l.body, 'look-corners': `${l.corners}px`, 'look-logo': l.logo
})

/** The words a scene lets the user change. */
export function readWords(html: string): Word[] {
  const found = variables(html)
  if (!found) return []
  let list: unknown
  try { list = JSON.parse(unescape(found[1] ?? found[2])) } catch { return [] }
  return (Array.isArray(list) ? list : []).flatMap((v: { id?: unknown; type?: unknown; label?: unknown; default?: unknown; maxLength?: unknown } | null) => {
    if (!v || typeof v.id !== 'string' || !/^[a-z][\w-]{0,39}$/i.test(v.id) || v.id.startsWith('look-') || (v.type ?? 'string') !== 'string' || typeof v.default !== 'string') return []
    return [{ id: v.id, label: (typeof v.label === 'string' && v.label.trim() || v.id).slice(0, 80), value: v.default.slice(0, 300), max: Number(v.maxLength) > 0 ? Number(v.maxLength) : null }]
  }).slice(0, 24)
}

/** How long a scene says it lasts. */
export const readLength = (html: string): number => Number(/data-duration="([\d.]+)"/.exec(/<[^>]*data-composition-id="main"[^>]*>/.exec(html)?.[0] ?? '')?.[1] ?? 0)

/** What would stop the words and look being changed later, in terms the editor can act on. */
export function sceneFaults(html: string, words: boolean): string[] {
  const faults: string[] = [], list = readWords(html), found = variables(html)
  const script = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n'), body = (/<body[^>]*>([\s\S]*)<\/body>/.exec(html)?.[1] ?? html).replace(/<script[\s\S]*?<\/script>/g, '')
  if (!found) faults.push('The <html> element has lost data-composition-variables. Put it back, with the look variables as they were and one variable for each piece of text on screen.')
  else if (words && !list.length) faults.push('No text on screen is a variable. Declare each piece of text in data-composition-variables on <html>, read it with getVariables(), and remove it from the markup and the script.')
  if (!/var\(--look-(?:background|surface|accent|text)/.test(html) && !/look-(?:background|surface|accent|text)['"\]]/.test(script)) faults.push('None of the look colours are used. Every colour has to come from the look variables.')
  if (!/look-(?:heading|body)/.test(html.replace(found?.[0] ?? '', ''))) faults.push('The look fonts are not used. Text uses var(--look-heading) or var(--look-body).')
  for (const w of list) {
    if (w.value.trim().length > 3 && (body.includes(w.value) || [`'`, '"', '`'].some((q) => script.includes(q + w.value + q)))) faults.push(`“${w.value}” is written straight into the scene. It has to come only from the variable "${w.id}".`)
    else if (!script.includes(w.id) && !body.includes(`"${w.id}"`)) faults.push(`The variable "${w.id}" is declared but never shown. Show it, or remove it.`)
    if (!new RegExp(`data-word\\s*=\\s*["']${w.id}["']|dataset\\.word|data-word['"]\\s*,`).test(html)) faults.push(`Nothing has data-word="${w.id}". Put it on the element that shows that text.`)
  }
  return faults
}

/** What would show wrongly in the video: a page of another size, or a scene arranged for another shape that lost words it had. */
export function misfits(html: string, size: { width: number; height: number }, keep: Word[] = []): string[] {
  const root = /<[^>]*data-composition-id="main"[^>]*>/.exec(html)?.[0] ?? '', [w, h] = ['width', 'height'].map((n) => Number(new RegExp(`data-${n}="(\\d+)"`).exec(root)?.[1])), ids = new Set(readWords(html).map((x) => x.id))
  return [
    ...(w === size.width && h === size.height ? [] : [`The root element must stay ${size.width}×${size.height}: data-width="${size.width}" and data-height="${size.height}", with #root the same size.`]),
    ...keep.filter((x) => !ids.has(x.id)).map((x) => `The variable "${x.id}" is gone. Put it back, with its text on screen.`)
  ]
}

export interface PageInput { width: number; height: number; fps: number; duration: number; look: Look }
/** The empty page a scene starts from. It already has the size, the look, the fonts and somewhere to declare words. */
export function scenePage(o: PageInput): string {
  const duration = Number(o.duration.toFixed(4)), look = lookValues(o.look)
  const declared = Object.entries(look).map(([id, value]) => ({ id, type: /^#/.test(value) ? 'color' : 'string', label: id.slice(5), default: value }))
  return `<!doctype html>
<html data-composition-variables='${JSON.stringify(declared, null, 1).replace(/\n\s*(?=")/g, ' ').replace(/\n }/g, ' }').replace(/'/g, '&#39;')}'>
<head><meta charset="utf-8"><script src="assets/gsap.min.js"></script>
<style data-fonts>
${fontFaces([o.look.heading, o.look.body], 'assets/fonts')}
</style>
<style>
*{margin:0;box-sizing:border-box}
#root{position:relative;width:${o.width}px;height:${o.height}px;overflow:hidden;background:var(--look-background);color:var(--look-text);font-family:var(--look-body),sans-serif}
/* your styles */
</style></head>
<body><div id="root" data-composition-id="main" data-start="0" data-duration="${duration}" data-width="${o.width}" data-height="${o.height}" data-fps="${Number(o.fps.toFixed(3))}" data-motion-blur="on" data-motion-blur-events="on">
<!-- your layers -->
</div>
<script>
/* Shrinks an element's type until its text fits this many pixels across. */
function fit(el, width) { const w = el.scrollWidth; if (w > width) el.style.fontSize = parseFloat(getComputedStyle(el).fontSize) * width / w + 'px' }
async function build() {
  const v = window.__hyperframes.getVariables() // the words and the look
  await Promise.all(['400', '700'].flatMap((w) => [v['look-heading'], v['look-body']].map((f) => document.fonts.load(w + ' 40px "' + f + '"'))))
  const tl = gsap.timeline({ paused: true })
  // your animation
  tl.set({}, {}, ${duration}) // the full length
  window.__timelines = window.__timelines || {}
  window.__timelines.main = tl
}
build()
</script></body></html>
`
}

/** A finished scene's page set to another size, for its layout to follow. */
export function resized(html: string, from: { width: number; height: number }, to: { width: number; height: number }): string {
  return html.replace(/<[^>]*data-composition-id="main"[^>]*>/, (tag) => tag.replace(/data-width="\d+"/, `data-width="${to.width}"`).replace(/data-height="\d+"/, `data-height="${to.height}"`))
    .replace(/#root\s*\{[^}]*\}/, (rule) => rule.replace(new RegExp(`(width:\\s*)${from.width}px`), `$1${to.width}px`).replace(new RegExp(`(height:\\s*)${from.height}px`), `$1${to.height}px`))
}

/** A scene as it was made, in the look the video has now: a version can be older than the look. */
export function dressed(html: string, look: Look): string {
  const found = variables(html), now = lookValues(look)
  let page = html.replace(/(<style[^>]*data-fonts[^>]*>)[\s\S]*?(<\/style>)/, (_, open, close) => `${open}\n${fontFaces([look.heading, look.body], 'assets/fonts')}\n${close}`)
  if (!found) return page
  try {
    const list = (JSON.parse(unescape(found[1] ?? found[2])) as { id?: string }[]).map((v) => v.id && v.id in now ? { ...v, default: now[v.id] } : v)
    page = page.replace(found[0], () => `data-composition-variables='${JSON.stringify(list, null, 1).replace(/&/g, '&amp;').replace(/'/g, '&#39;')}'`)
  } catch { /* the checks say what is wrong with it */ }
  return page
}

/** What is shown for a scene nobody has made yet: the look, and what was asked for. */
export function emptyScene(o: PageInput, ask: string): string {
  const size = Math.round(Math.min(o.width, o.height) * 0.055)
  return scenePage(o).replace('/* your styles */', `#ask{position:absolute;left:12%;right:12%;top:50%;font:400 ${size}px/1.35 var(--look-body),sans-serif;text-align:center;opacity:.55}`)
    .replace('<!-- your layers -->', `<div id="ask" data-layout-ignore>${escape(ask)}</div>`)
    .replace('// your animation', `tl.fromTo('#ask', { yPercent: -50, y: 24, opacity: 0 }, { yPercent: -50, y: 0, opacity: 0.55, duration: 0.7, ease: 'power3.out' }, 0)`)
}

/** A scene as a file the video can hold: named for its scene, with only what belongs inside a video. */
export function mountable(html: string, id: string): string {
  const styles = [...html.matchAll(/<style(?![^>]*data-fonts)[^>]*>[\s\S]*?<\/style>/g)].map((m) => m[0]).join('\n')
  const body = (/<body[^>]*>([\s\S]*)<\/body>/.exec(html)?.[1] ?? '').replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/data-composition-id=(["'])main\1/, `data-composition-id="${id}"`).replace(/__timelines\s*(?:\.main\b|\[\s*(['"])main\1\s*\])/g, `__timelines["${id}"]`)
  return `<!doctype html>\n<html ${variables(html)?.[0] ?? ''}>\n<body><template>\n${styles}\n${body.trim()}\n</template></body></html>\n`
}

// ---------------------------------------------------------------- the video

const START = '<!-- scenes: Made Studio writes between these two lines -->', END = '<!-- /scenes -->'
/** Away from the tracks music and captions are put on. */
const SECOND = 40
const attr = (name: string, value: number | string) => ` ${name}="${value}"`

/** The video before its first scene. */
export function videoPage(o: { width: number; height: number; fps: number; duration: number }): string {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=${o.width}, height=${o.height}"><script src="assets/vendor/gsap.min.js"></script>
<style data-scenes></style>
<style>*{margin:0;box-sizing:border-box}html,body{width:${o.width}px;height:${o.height}px;overflow:hidden}</style></head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${o.duration}" data-width="${o.width}" data-height="${o.height}" data-fps="${o.fps}" data-motion-blur="on" data-motion-blur-events="on">
${START}
${END}
<!-- Each scene is compositions/<its id>.html. Its words and look are the data-variable-values on its line above: change them there. Keep the two lines that mark the scenes. Anything else, such as music, captions or an overlay, goes below this line. -->
</div>
<script>
const tl = gsap.timeline({ paused: true })
tl.set({}, {}, Number(document.getElementById('root').dataset.duration))
window.__timelines = window.__timelines || {}
window.__timelines['main'] = tl
</script>
</body>
</html>
`
}

/** Runs after the video's own timeline is there. Each join moves the boxes the two scenes are in, never the scenes. */
const joinScript = (joins: ReturnType<typeof joinsOf>, tall: boolean) => `<script data-joins>
/* Made Studio writes this: how each scene turns into the next. */
(() => {
  const tl = window.__timelines && window.__timelines.main
  if (!tl) return
  for (const [kind, from, to, at, duration] of ${JSON.stringify(joins.map((j) => [j.join, `#in-${j.from.id}`, `#in-${j.to.id}`, j.at, j.length]))}) {
    const o = { duration, ease: 'power3.inOut', immediateRender: false }
    if (kind === 'slide') tl.fromTo(from, { ${tall ? 'y' : 'x'}Percent: 0 }, { ${tall ? 'y' : 'x'}Percent: -100, ...o }, at).fromTo(to, { ${tall ? 'y' : 'x'}Percent: 100 }, { ${tall ? 'y' : 'x'}Percent: 0, ...o }, at)
    if (kind === 'zoom') tl.fromTo(from, { scale: 1 }, { scale: 1.6, ...o }, at).fromTo(to, { scale: 0.7, opacity: 0 }, { scale: 1, opacity: 1, ...o }, at)
    if (kind === 'fade') tl.fromTo(to, { opacity: 0 }, { opacity: 1, ...o, ease: 'sine.inOut' }, at)
    if (kind === 'sweep') tl.fromTo(to, { opacity: 0 }, { opacity: 0, duration: duration / 2, immediateRender: false }, at).set(to, { opacity: 1 }, at + duration / 2).fromTo(to + '-sweep', { ${tall ? 'y' : 'x'}Percent: 101 }, { ${tall ? 'y' : 'x'}Percent: -101, ...o, ease: 'power2.inOut', immediateRender: true }, at)
    if (kind === 'circle') tl.fromTo(to, { clipPath: 'circle(0% at 50% 50%)' }, { clipPath: 'circle(75% at 50% 50%)', ...o }, at)
  }
})()
</script>
`

/** The video with its scenes in place. Anything added to it elsewhere, such as music or captions, is left alone. */
export function writeVideo(html: string, c: Pick<Composition, 'look' | 'scenes'>, o: { width: number; height: number; fps: number; /** Each scene's code, to find the fonts it uses. */ code: string }): string {
  const from = html.indexOf(START), to = html.indexOf(END), head = /<style data-scenes>[\s\S]*?<\/style>/
  if (from < 0 || to < from || !head.test(html)) throw new Error('This video’s main file was rewritten in the editor, so scenes can no longer be changed here. Undo that change to carry on composing.')
  const look = lookValues(c.look), list = placed(c.scenes, o.fps), joins = joinsOf(c.scenes, o.fps)
  const hosts = list.map(({ scene, start, length }, i) => {
    const take = takeOf(scene), w = take?.width ?? o.width, h = take?.height ?? o.height
    const values = { ...look, ...Object.fromEntries(wordsOf(scene).map((x) => [x.id, x.value])) }
    // Two scenes that share a moment cannot share a track.
    const hold = joins.find((j) => j.from === scene)?.length ?? 0, sweeps = joins.some((j) => j.to === scene && j.join === 'sweep')
    const box = (inside: string) => `<div id="in-${scene.id}" class="join">${inside}</div>${sweeps ? `<div id="in-${scene.id}-sweep" class="join sweep" data-layout-ignore></div>` : ''}`
    const host = `<div id="${scene.id}" class="scene"${attr('data-composition-id', scene.id)}${attr('data-composition-src', `compositions/${scene.id}.html`)}${attr('data-start', start)}${attr('data-duration', round(length + hold))}${hold ? attr('data-hold', hold) : ''} data-track-index="${joins.length && i % 2 ? SECOND : 1}"${attr('data-width', w)}${attr('data-height', h)} data-label="${escape(scene.name)}" data-variable-values="${escape(JSON.stringify(values))}"></div>`
    if (w === o.width && h === o.height) return box(host)
    // A stand-in made for another shape is shown whole, in the middle.
    const s = Math.min(o.width / w, o.height / h)
    return box(`<div style="position:absolute;left:${round((o.width - w * s) / 2)}px;top:${round((o.height - h * s) / 2)}px;width:${w}px;height:${h}px;transform:scale(${s.toFixed(5)});transform-origin:0 0">${host}</div>`)
  })
  const css = `<style data-scenes>\n${fontFaces([...new Set([c.look.heading, c.look.body, ...fontsIn(o.code)])], 'assets/fonts')}\n#root{position:relative;width:${o.width}px;height:${o.height}px;overflow:hidden;background:${c.look.background}}\n.join{position:absolute;inset:0;overflow:hidden}.sweep{background:${c.look.accent}}\n</style>`
  let next = `${html.slice(0, from)}${[START, ...hosts].join('\n')}\n${html.slice(to)}`.replace(head, () => css).replace(/<script data-joins>[\s\S]*?<\/script>\n?/, '')
  if (joins.length) next = next.replace(/<\/body>(?![\s\S]*<\/body>)/, () => `${joinScript(joins, o.height > o.width)}</body>`)
  return list.length ? next.replace(/(<[^>]*data-composition-id="main"[^>]*?data-duration=")[\d.]+(")/, `$1${totalOf(c.scenes, o.fps)}$2`) : next
}

/** The video's main file at another size. What was added beside the scenes, such as captions, is shown whole in the middle. */
export function resizedVideo(html: string, from: { width: number; height: number }, to: { width: number; height: number }): string {
  const s = Math.min(to.width / from.width, to.height / from.height), extra = `<style data-shape>#root>[data-composition-src]{transform-origin:0 0;transform:translate(${round((to.width - from.width * s) / 2)}px,${round((to.height - from.height * s) / 2)}px) scale(${s.toFixed(5)})}</style>`
  return html.replace(/content="width=\d+, height=\d+"/, `content="width=${to.width}, height=${to.height}"`)
    .replace(/(html,\s*body\s*\{[^}]*?width:\s*)\d+px/, `$1${to.width}px`).replace(/(html,\s*body\s*\{[^}]*?height:\s*)\d+px/, `$1${to.height}px`)
    .replace(/<[^>]*data-composition-id="main"[^>]*>/, (tag) => tag.replace(/data-width="\d+"/, `data-width="${to.width}"`).replace(/data-height="\d+"/, `data-height="${to.height}"`))
    .replace('</head>', () => `${extra}</head>`)
}

/** Lengths and words changed in the full editor, read back so composing again does not undo them. */
export function readHosts(html: string): Record<string, { length: number; values: Record<string, string> }> {
  return Object.fromEntries([...html.matchAll(/<div id="(s[0-9a-f]{8})" class="scene"[^>]*>/g)].map((m) => {
    let values: Record<string, string> = {}
    try { values = JSON.parse(unescape(/data-variable-values="([^"]*)"/.exec(m[0])?.[1] ?? '{}')) } catch { /* left as they were */ }
    return [m[1], { length: round(Number(/data-duration="([\d.]+)"/.exec(m[0])?.[1] ?? 0) - Number(/data-hold="([\d.]+)"/.exec(m[0])?.[1] ?? 0)), values }]
  }))
}

/** The composition with what the full editor changed taken in. */
export function adopt(c: Composition, html: string, fps: number): Composition {
  const hosts = readHosts(html)
  return { ...c, scenes: c.scenes.map((scene) => {
    const host = hosts[scene.id]
    if (!host) return scene
    const length = host.length > 0 && Math.abs(host.length - lengthOf(scene)) > 1.01 / fps ? Math.min(60, Math.max(0.5, host.length)) : scene.length
    const words = Object.fromEntries(wordsOf(scene).flatMap((w) => typeof host.values[w.id] === 'string' && host.values[w.id] !== w.value ? [[w.id, host.values[w.id].slice(0, 300)]] : []))
    return { ...scene, length, words: { ...scene.words, ...words } }
  }) }
}

/** A mounted scene as a page of its own again, for when it was changed inside the video. */
export function standalone(mounted: string, id: string, look: Look): string {
  const inside = /<template>\s*([\s\S]*?)\s*<\/template>/.exec(mounted)?.[1] ?? '', styles = [...inside.matchAll(/<style[^>]*>[\s\S]*?<\/style>/g)].map((m) => m[0]).join('\n')
  const body = inside.replace(/<style[\s\S]*?<\/style>/g, '').trim().replaceAll(`data-composition-id="${id}"`, 'data-composition-id="main"').replaceAll(`__timelines["${id}"]`, '__timelines.main')
  return `<!doctype html>\n<html ${variables(mounted)?.[0] ?? ''}>\n<head><meta charset="utf-8"><script src="assets/gsap.min.js"></script>\n<style data-fonts>\n${fontFaces([look.heading, look.body], 'assets/fonts')}\n</style>\n${styles}\n</head>\n<body>${body}</body></html>\n`
}
