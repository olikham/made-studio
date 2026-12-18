/**
 * Composing a video from animations: what is kept for it, the form every scene has to take so its words and the
 * video's look can change without AI, and the video file made from the scenes. Pure; files are kept by
 * src/main/compose/composer.ts.
 */
import { z } from 'zod'
import { fontFaces, FONTS, fontsIn } from './fonts'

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
export const sceneSchema = z.object({
  id: id8, name: z.string().max(80), /** The animation it is made from, or null when described or left to the editor. */ partId: z.string().max(40).nullable(),
  ask: z.string().max(1000).default(''), words: z.record(z.string().max(40), z.string().max(300)).default({}),
  /** Set by the user; otherwise the take's own length. */ length: z.number().min(0.5).max(60).nullable().default(null),
  takes: z.array(takeSchema).max(60).default([]), take: id8.nullable().default(null)
})
export type Scene = z.infer<typeof sceneSchema>
export const MAX_SCENES = 60
export const compositionSchema = z.object({ version: z.literal(1).default(1), look: lookSchema.default(LOOKS[0].look), scenes: z.array(sceneSchema).max(MAX_SCENES).default([]), /** Which take of each scene is in the video now. */ mounted: z.record(z.string(), z.string()).default({}) })
export type Composition = z.infer<typeof compositionSchema>

/** What the editor is asked for: the first version, a different one, or this one with a change. */
export const orderSchema = z.object({ sceneId: id8, kind: z.enum(['first', 'another', 'change']), note: z.string().max(1000).default(''), editorId: z.string().max(40), at: z.string().max(40), error: z.string().max(1000).default('') })
export type Order = z.infer<typeof orderSchema>

export type ComposeOp =
  | { do: 'add'; partId?: string; ask?: string; index?: number; /** Who makes it. Without one only the stand-in is added. */ editorId?: string }
  | { do: 'remove'; sceneId: string } | { do: 'restore'; scene: Scene; index: number } | { do: 'move'; sceneId: string; to: number }
  | { do: 'words'; sceneId: string; words: Record<string, string> } | { do: 'length'; sceneId: string; seconds: number | null } | { do: 'take'; sceneId: string; takeId: string }
  | { do: 'look'; look: Look } | { do: 'logo'; /** Where it is on disk; null takes it away. */ path: string | null } | { do: 'make'; sceneId: string; kind: Order['kind']; note?: string; editorId: string } | { do: 'stop'; sceneId: string } | { do: 'carryOn'; editorId: string }

export const COMPOSE_OPS = ['add', 'remove', 'restore', 'move', 'words', 'length', 'take', 'look', 'logo', 'make', 'stop', 'carryOn'] as const satisfies ComposeOp['do'][]

export interface SceneView extends Scene {
  still: string | null; /** A sample to play until there is a still. */ clip: string | null; /** A fault found by the check, in plain words. */ problem: string | null
  /** The editor is at work on it, it waits its turn, or it could not be made. */
  making: { state: 'making' | 'waiting' | 'failed'; detail: string; /** 0 to 1 */ progress: number } | null
}
export interface ComposeView { look: Look; /** Where to show the logo from. */ logo: string | null; scenes: SceneView[]; duration: number; /** The editor cannot go on for now. */ stuck: { message: string; limit: boolean } | null }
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
    case 'add': scenes = insert(scenes, { id: NEW_SCENE, name: add?.name ?? '', partId: op.partId ?? null, ask: op.ask ?? '', words: {}, length: add?.length ?? null, takes: [], take: null, ...bare, clip: add?.clip ?? null }, op.index); break
    case 'remove': scenes = scenes.filter((s) => s.id !== op.sceneId); break
    case 'restore': scenes = insert(scenes.filter((s) => s.id !== op.scene.id), { ...op.scene, ...bare }, op.index); break
    case 'move': { const s = scenes.find((x) => x.id === op.sceneId); if (s) scenes = insert(scenes.filter((x) => x !== s), s, op.to); break }
    case 'words': scenes = swap(op.sceneId, (s) => ({ words: { ...s.words, ...op.words } })); break
    case 'length': scenes = swap(op.sceneId, () => ({ length: op.seconds })); break
    case 'take': scenes = swap(op.sceneId, () => ({ take: op.takeId, length: null })); break
    case 'make': scenes = swap(op.sceneId, () => ({ making: { state: 'waiting', detail: '', progress: 0 } })); break
    case 'stop': scenes = swap(op.sceneId, () => ({ making: null })); break
    case 'look': look = op.look; break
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

/** The video with its scenes in place. Anything added to it elsewhere, such as music or captions, is left alone. */
export function writeVideo(html: string, c: Pick<Composition, 'look' | 'scenes'>, o: { width: number; height: number; fps: number; /** Each scene's code, to find the fonts it uses. */ code: string }): string {
  const from = html.indexOf(START), to = html.indexOf(END), head = /<style data-scenes>[\s\S]*?<\/style>/
  if (from < 0 || to < from || !head.test(html)) throw new Error('This video’s main file was rewritten in the editor, so scenes can no longer be changed here. Undo that change to carry on composing.')
  const look = lookValues(c.look), list = placed(c.scenes, o.fps)
  const hosts = list.map(({ scene, start, length }) => {
    const take = takeOf(scene), w = take?.width ?? o.width, h = take?.height ?? o.height
    const values = { ...look, ...Object.fromEntries(wordsOf(scene).map((x) => [x.id, x.value])) }
    const host = `<div id="${scene.id}" class="scene"${attr('data-composition-id', scene.id)}${attr('data-composition-src', `compositions/${scene.id}.html`)}${attr('data-start', start)}${attr('data-duration', length)} data-track-index="1"${attr('data-width', w)}${attr('data-height', h)} data-label="${escape(scene.name)}" data-variable-values="${escape(JSON.stringify(values))}"></div>`
    if (w === o.width && h === o.height) return host
    // A stand-in made for another shape is shown whole, in the middle.
    const s = Math.min(o.width / w, o.height / h)
    return `<div style="position:absolute;left:${round((o.width - w * s) / 2)}px;top:${round((o.height - h * s) / 2)}px;width:${w}px;height:${h}px;transform:scale(${s.toFixed(5)});transform-origin:0 0">${host}</div>`
  })
  const css = `<style data-scenes>\n${fontFaces([...new Set([c.look.heading, c.look.body, ...fontsIn(o.code)])], 'assets/fonts')}\n#root{position:relative;width:${o.width}px;height:${o.height}px;overflow:hidden;background:${c.look.background}}\n</style>`
  const next = `${html.slice(0, from)}${[START, ...hosts].join('\n')}\n${html.slice(to)}`.replace(head, () => css)
  return list.length ? next.replace(/(<[^>]*data-composition-id="main"[^>]*?data-duration=")[\d.]+(")/, `$1${totalOf(c.scenes, o.fps)}$2`) : next
}

/** Lengths and words changed in the full editor, read back so composing again does not undo them. */
export function readHosts(html: string): Record<string, { length: number; values: Record<string, string> }> {
  return Object.fromEntries([...html.matchAll(/<div id="(s[0-9a-f]{8})" class="scene"[^>]*>/g)].map((m) => {
    let values: Record<string, string> = {}
    try { values = JSON.parse(unescape(/data-variable-values="([^"]*)"/.exec(m[0])?.[1] ?? '{}')) } catch { /* left as they were */ }
    return [m[1], { length: Number(/data-duration="([\d.]+)"/.exec(m[0])?.[1] ?? 0), values }]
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
