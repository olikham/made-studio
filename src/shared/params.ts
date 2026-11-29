/**
 * Composition parameters: the values in a HyperFrames composition that can be changed without
 * rewriting it. Detection and application are pure string functions so they are easy to test and
 * never execute the composition.
 *
 * What counts as a parameter:
 * - CSS custom properties holding a colour, a font, a time (0.6s, 300ms) or a size (120px).
 * - `font-family` declarations.
 * - Text in an element with an `id` or `data-param` whose content is plain text (line breaks allowed).
 * - `src` of an `img`, `video`, `audio` or `source` element with an `id` or `data-param`.
 * - `data-start` and `data-duration` of a timed clip with an `id`.
 * An element can name its parameter with `data-param-label="Headline"`.
 */

export type ParamType = 'text' | 'color' | 'font' | 'media' | 'number'
export interface Param {
  /** `file|kind:target`, stable while the composition keeps its ids and property names. */
  key: string
  file: string
  type: ParamType
  label: string
  value: string
  group: 'Text' | 'Colours' | 'Typography' | 'Media' | 'Timing'
  /** For numbers: s, ms or px. For media: image, video or audio. */
  unit: string
}

const TEXT_TAGS = 'p|h[1-6]|span|div|a|li|strong|em|b|i|small|label|figcaption|blockquote|text|tspan|td|th|dt|dd'
const COLOUR = /^(#[0-9a-f]{3,8}|(rgba?|hsla?|oklch|oklab|lab|lch|color-mix)\(.*\))$/i
const TIME = /^(-?\d*\.?\d+)(ms|s)$/
const SIZE = /^(-?\d*\.?\d+)px$/

const humanise = (s: string) => {
  const words = s.replace(/^--/, '').replace(/[-_]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const attr = (tag: string, name: string) => new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag)?.[1] ?? null

export function decodeText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/[ \t\r]*\n[ \t\r]*/g, '\n')
    .replace(/[ \t\r]+/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .trim()
}
export const encodeText = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').split(/\r?\n/).map((l) => l.trim()).join('<br />')

/** Ranges of <script> and <style> bodies, where element-looking text is not markup. */
function codeRanges(html: string, tag: 'script' | 'style'): [number, number][] {
  return [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'gi'))].map((m) => [m.index!, m.index! + m[0].length])
}
const inside = (ranges: [number, number][], at: number) => ranges.some(([a, b]) => at > a && at < b)
const styleText = (html: string) => {
  const blocks = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1])
  const inline = [...html.matchAll(/\sstyle\s*=\s*"([^"]*)"/gi)].map((m) => m[1])
  return [...blocks, ...inline].join('\n')
}

export function detectParams(file: string, html: string): Param[] {
  const out: Param[] = []
  const seen = new Set<string>()
  const add = (p: Omit<Param, 'file' | 'key'> & { target: string }) => {
    const key = `${file}|${p.target}`
    if (seen.has(key)) return
    seen.add(key)
    const { target: _target, ...rest } = p
    out.push({ key, file, ...rest })
  }
  const css = styleText(html)

  for (const m of css.matchAll(/(?:^|[{;\s])(--[\w-]+)\s*:\s*([^;{}]+)/g)) {
    const [name, raw] = [m[1], m[2].trim()]
    if (COLOUR.test(raw)) add({ target: `var:${name}`, type: 'color', group: 'Colours', label: humanise(name), value: raw, unit: '' })
    else if (/font/i.test(name)) add({ target: `var:${name}`, type: 'font', group: 'Typography', label: humanise(name), value: raw, unit: '' })
    else if (TIME.test(raw)) add({ target: `var:${name}`, type: 'number', group: 'Timing', label: humanise(name), value: TIME.exec(raw)![1], unit: TIME.exec(raw)![2] })
    else if (SIZE.test(raw)) add({ target: `var:${name}`, type: 'number', group: 'Typography', label: humanise(name), value: SIZE.exec(raw)![1], unit: 'px' })
  }
  for (const m of css.matchAll(/font-family\s*:\s*([^;{}"]+)/gi)) {
    const value = m[1].trim()
    if (!value || value.startsWith('var(') || value === 'inherit') continue
    add({ target: `font:${value}`, type: 'font', group: 'Typography', label: `Font: ${value.split(',')[0].replace(/['"]/g, '').trim()}`, value, unit: '' })
  }

  const scripts = [...codeRanges(html, 'script'), ...codeRanges(html, 'style')]
  for (const m of html.matchAll(new RegExp(`<(${TEXT_TAGS})\\b([^>]*)>((?:[^<]|<br\\s*\\/?>)*)<\\/\\1>`, 'gi'))) {
    if (inside(scripts, m.index!)) continue
    const name = attr(m[0], 'data-param') ?? attr(m[0], 'id')
    const value = decodeText(m[3])
    if (!name || !value) continue
    add({ target: `text:${name}`, type: 'text', group: 'Text', label: attr(m[0], 'data-param-label') ?? humanise(name), value, unit: '' })
  }
  for (const m of html.matchAll(/<(img|video|audio|source)\b[^>]*>/gi)) {
    if (inside(scripts, m.index!)) continue
    const name = attr(m[0], 'data-param') ?? attr(m[0], 'id')
    const src = attr(m[0], 'src')
    if (!name || src === null) continue
    const kind = m[1].toLowerCase() === 'img' ? 'image' : m[1].toLowerCase() === 'source' ? (/\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(src) ? 'audio' : 'video') : m[1].toLowerCase()
    add({ target: `src:${name}`, type: 'media', group: 'Media', label: attr(m[0], 'data-param-label') ?? humanise(name), value: src, unit: kind })
  }
  for (const m of html.matchAll(/<[a-z][\w-]*\b[^>]*>/gi)) {
    if (inside(scripts, m.index!)) continue
    const tag = m[0]
    const id = attr(tag, 'id')
    if (!id || /data-composition-id/i.test(tag)) continue
    const start = attr(tag, 'data-start')
    const duration = attr(tag, 'data-duration')
    if (start === null || duration === null || !/^\d*\.?\d+$/.test(start) || !/^\d*\.?\d+$/.test(duration)) continue
    const label = attr(tag, 'data-param-label') ?? humanise(id)
    add({ target: `time:${id}:start`, type: 'number', group: 'Timing', label: `${label} starts at`, value: start, unit: 's' })
    add({ target: `time:${id}:duration`, type: 'number', group: 'Timing', label: `${label} length`, value: duration, unit: 's' })
  }
  return out
}

/** Why a value cannot be written, or null when it is fine. Keeps values from breaking out of their place in the file. */
export function invalidValue(type: ParamType, value: string): string | null {
  if (type === 'text') return value.length > 4000 ? 'Text is too long.' : null
  if (type === 'color') return /^[#\w(),.%\s/+-]{1,120}$/.test(value) && !/[;{}<>"]/.test(value) ? null : 'Not a colour.'
  if (type === 'font') return /^[\w\s,'.-]{1,200}$/.test(value) ? null : 'Use font names separated by commas, with single quotes if needed.'
  if (type === 'number') return /^-?\d*\.?\d+$/.test(value.trim()) && Number.isFinite(Number(value)) ? null : 'Not a number.'
  return /^(?:\.\.\/)*(?!\/|[a-z]+:)(?!.*\.\.)[\w ./()&'+,-]{1,300}$/i.test(value) ? null : 'Choose a file inside the project.'
}

/** A media path as seen from the project folder, or null when it leaves the project. */
export function fromProject(file: string, src: string): string | null {
  const parts = file.split('/').slice(0, -1)
  for (const part of src.split('/')) {
    if (part === '..') { if (!parts.length) return null; parts.pop() }
    else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}
/** The path a composition file uses to reach a project-relative path. */
export const fromFile = (file: string, rel: string) => '../'.repeat(file.split('/').length - 1) + rel

/** Find the opening tag of the element with this id or data-param, outside scripts. */
function findTag(html: string, name: string, tags = '[a-z][\\w-]*'): RegExpExecArray | null {
  const scripts = [...codeRanges(html, 'script'), ...codeRanges(html, 'style')]
  const re = new RegExp(`<(${tags})\\b[^>]*\\s(?:data-param|id)\\s*=\\s*"${escapeRe(name)}"[^>]*>`, 'gi')
  for (let m = re.exec(html); m; m = re.exec(html)) if (!inside(scripts, m.index)) return m
  return null
}

function setAttr(html: string, tag: RegExpExecArray, name: string, value: string): string {
  const next = tag[0].replace(new RegExp(`(\\s${name}\\s*=\\s*")[^"]*(")`, 'i'), (_all, a, b) => `${a}${value}${b}`)
  return html.slice(0, tag.index) + next + html.slice(tag.index + tag[0].length)
}

/**
 * Write new values into one file. Keys for other files are ignored. Returns the new text and the keys
 * that could not be found (the composition changed since the values were read).
 */
export function applyParams(file: string, html: string, params: Param[], values: Record<string, string>): { html: string; missing: string[]; errors: string[] } {
  let text = html
  const missing: string[] = []
  const errors: string[] = []
  for (const p of params) {
    if (p.file !== file || !(p.key in values)) continue
    const value = String(values[p.key])
    if (value === p.value) continue
    const problem = invalidValue(p.type, value) ?? (p.type === 'media' && fromProject(file, value.trim()) === null ? 'Choose a file inside the project.' : null)
    if (problem) { errors.push(`${p.label}: ${problem}`); continue }
    const target = p.key.slice(file.length + 1)
    const [kind, ...rest] = target.split(':')
    const name = rest.join(':')
    const before = text
    if (kind === 'var') {
      const unit = p.type === 'number' ? p.unit : ''
      let done = false
      text = text.replace(new RegExp(`((?:^|[{;\\s"])${escapeRe(name)}\\s*:\\s*)([^;{}"]+)`, 'm'), (all, a: string, old: string) => {
        if (done) return all
        done = true
        const trailing = /\s*$/.exec(old)![0]
        return `${a}${value.trim()}${unit}${trailing}`
      })
    } else if (kind === 'font') {
      text = text.replace(new RegExp(`(font-family\\s*:\\s*)${escapeRe(name)}(\\s*[;}"])`, 'gi'), (_all, a, b) => `${a}${value.trim()}${b}`)
    } else if (kind === 'text') {
      const tag = findTag(text, name, TEXT_TAGS)
      if (tag) {
        const close = new RegExp(`^((?:[^<]|<br\\s*\\/?>)*)<\\/${tag[1]}>`, 'i').exec(text.slice(tag.index + tag[0].length))
        if (close) {
          const start = tag.index + tag[0].length
          text = text.slice(0, start) + encodeText(value) + text.slice(start + close[1].length)
        }
      }
    } else if (kind === 'src') {
      const tag = findTag(text, name, 'img|video|audio|source')
      if (tag) text = setAttr(text, tag, 'src', value.trim().replace(/"/g, ''))
    } else if (kind === 'time') {
      const [id, field] = [rest.slice(0, -1).join(':'), rest[rest.length - 1]]
      const tag = findTag(text, id)
      if (tag && (field === 'start' || field === 'duration')) text = setAttr(text, tag, `data-${field}`, String(Number(value)))
    }
    if (text === before) missing.push(p.label)
  }
  return { html: text, missing, errors }
}

/** Composition files that can hold parameters, relative to the project. */
export const isCompositionFile = (rel: string) => rel === 'index.html' || /^compositions\/[^]*\.html$/.test(rel)
