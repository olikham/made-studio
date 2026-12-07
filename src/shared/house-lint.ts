/**
 * The house quality bar (CLAUDE.md / AGENTS.md "Quality bar"), checked from the composition's source:
 * the measurable rules a model can forget. Type size, words on screen, hold time, the ending, linear
 * motion and placeholder text. Pure and static: no browser. Findings are category "house"; only
 * placeholder text is an error, the rest are warnings an editor weighs.
 */
import type { Finding } from './types'

const num = (v: string | undefined) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v))
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'))?.slice(1).find((v) => v !== undefined)

interface Clip { tag: string; id: string | null; start: number; duration: number; text: string; media: boolean; from: number; to: number }

const VOID = new Set(['img', 'video', 'audio', 'source', 'br', 'hr', 'input', 'meta', 'link'])
const MEDIA = new Set(['img', 'video', 'audio'])

/** Visible words in a piece of HTML: tags, scripts and styles removed, entities simplified. */
export function visibleText(html: string): string {
  return html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&[a-z#0-9]+;/gi, '').replace(/\s+/g, ' ').trim()
}
export const wordCount = (text: string) => (text ? text.split(' ').filter((w) => /[\p{L}\p{N}]/u.test(w)).length : 0)

/** The element's inner HTML, found by matching open and close tags of the same name. */
function innerOf(html: string, openEnd: number, name: string): [string, number] {
  const re = new RegExp(`<(/?)${name}\\b[^>]*?(/?)>`, 'gi')
  re.lastIndex = openEnd
  let depth = 1
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (m[2] === '/') continue
    depth += m[1] ? -1 : 1
    if (!depth) return [html.slice(openEnd, m.index), m.index]
  }
  return [html.slice(openEnd), html.length]
}

/** Every timed clip (class "clip" with data-start and data-duration), with its visible text. */
export function clipsOf(html: string): Clip[] {
  const out: Clip[] = []
  const re = /<([a-z][a-z0-9-]*)\b([^>]*)>/gi
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const [whole, rawName, attrs] = m
    const name = rawName.toLowerCase()
    const cls = attr(whole, 'class') ?? ''
    if (!/(^|\s)clip(\s|$)/.test(cls)) continue
    const start = num(attr(whole, 'data-start')), duration = num(attr(whole, 'data-duration'))
    if (start === null || duration === null) continue
    const openEnd = m.index + whole.length
    const [inner, to] = VOID.has(name) || attrs.trim().endsWith('/') ? ['', openEnd] : innerOf(html, openEnd, name)
    out.push({ tag: name, id: attr(whole, 'id') ?? null, start, duration, text: visibleText(inner), media: MEDIA.has(name), from: m.index, to })
  }
  return out
}

const finding = (severity: Finding['severity'], code: string, message: string, extra: Partial<Finding> = {}): Finding =>
  ({ severity, category: 'house', code, message, time: null, selector: null, file: 'index.html', fix: null, ...extra })

const round = (n: number) => Math.round(n * 100) / 100

/** House findings for one composition file (index.html). */
export function houseLint(html: string): Finding[] {
  const findings: Finding[] = []
  const rootTag = html.match(/<[a-z][^>]*data-composition-id[^>]*>/i)?.[0] ?? ''
  const width = num(attr(rootTag, 'data-width')) ?? 1080
  const height = num(attr(rootTag, 'data-height')) ?? 1920
  const total = num(attr(rootTag, 'data-duration'))
  // The rule is written for 1080 wide; a landscape frame is judged on its short side.
  const scale = 1080 / Math.max(1, Math.min(width, height))

  // 1. Type size, from CSS rules and inline styles.
  const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n').replace(/\/\*[\s\S]*?\*\//g, '')
  const small = new Map<string, number>()
  for (const rule of css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
    const selector = rule[1].trim()
    const size = rule[2].match(/font-size\s*:\s*([\d.]+)px/i)
    if (size && Number(size[1]) * scale < 40) small.set(selector, Number(size[1]))
  }
  for (const m of html.matchAll(/<([a-z][a-z0-9-]*)\b[^>]*style\s*=\s*"[^"]*font-size\s*:\s*([\d.]+)px[^"]*"[^>]*>/gi)) {
    if (Number(m[2]) * scale < 40) small.set(attr(m[0], 'id') ? `#${attr(m[0], 'id')}` : m[1], Number(m[2]))
  }
  for (const [selector, px] of small) {
    findings.push(finding('warning', 'house_small_text', `Text at ${px}px (${selector}) is under the 40px minimum for supporting text at 1080 wide${scale !== 1 ? ` (${round(px * scale)}px here)` : ''}.`,
      { selector, fix: 'Raise it to at least 40px, or cut the text if it is not needed.' }))
  }

  // 2 and 3. Words on screen and hold time, per text clip.
  const clips = clipsOf(html)
  // A clip that holds other clips (a scene of timed parts) is judged through its parts.
  const parent = (c: Clip) => clips.some((o) => o !== c && o.from > c.from && o.from < c.to)
  for (const c of clips) {
    if (c.media || parent(c)) continue
    const words = wordCount(c.text)
    if (!words) continue
    const selector = c.id ? `#${c.id}` : null
    if (words > 8) {
      findings.push(finding('warning', 'house_too_many_words', `${words} words on screen in one beat (about seven at most): "${c.text.slice(0, 80)}${c.text.length > 80 ? '…' : ''}".`,
        { time: c.start, selector, fix: 'Split it across beats or cut words.' }))
    }
    const need = Math.max(1, round(0.3 * words))
    if (c.duration + 1e-6 < need) {
      findings.push(finding('warning', 'house_short_hold', `"${c.text.slice(0, 60)}" is on screen for ${round(c.duration)}s; ${words} words need about ${need}s to read.`,
        { time: c.start, selector, fix: `Hold it for at least ${need}s.` }))
    }
  }

  // 4. The ending: something on screen to the end, and the last beat held at least 1.5s.
  const visual = clips.filter((c) => c.tag !== 'audio')
  if (total && visual.length) {
    const lastEnd = Math.max(...visual.map((c) => c.start + c.duration))
    if (lastEnd < total - 0.1) {
      findings.push(finding('warning', 'house_empty_ending', `Nothing is on screen for the last ${round(total - lastEnd)}s.`,
        { time: lastEnd, fix: 'Hold the brand or call to action to the end, or shorten the video.' }))
    } else {
      const last = visual.filter((c) => c.start + c.duration >= total - 0.1).sort((a, b) => b.start - a.start)[0]
      if (last && total - last.start < 1.5 && !last.media) {
        findings.push(finding('warning', 'house_short_ending', `The final beat is held for ${round(total - last.start)}s; the brand or call to action needs at least 1.5s.`,
          { time: last.start, selector: last.id ? `#${last.id}` : null, fix: 'Bring the last beat in earlier or extend the ending.' }))
      }
    }
  }

  // 5. Linear motion.
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join('\n')
  const linear = [...scripts.matchAll(/\.(from|fromTo|to)\s*\(\s*(["'`][^"'`]+["'`])[^;]*?ease\s*:\s*["'](none|linear|power0\.\w+)["']/g)]
  for (const m of linear.slice(0, 5)) {
    findings.push(finding('warning', 'house_linear_ease', `A linear ease ("${m[3]}") on ${m[2]}: moves should ease out (power3 or expo).`,
      { selector: m[2].slice(1, -1), fix: 'Use ease: "power3.out" for entrances; keep linear only for steady drifts, tickers or progress.' }))
  }

  // 6. Placeholder text that would ship.
  const body = visibleText(html.replace(/^[\s\S]*?<body[^>]*>/i, ''))
  const placeholder = body.match(/lorem ipsum|dolor sit amet|\[(your|client|brand|logo|insert)[^\]]*\]|\bplaceholder\b|\bTODO\b|\bTBD\b/i)
  if (placeholder) findings.push(finding('error', 'house_placeholder', `Placeholder text on screen: "${placeholder[0]}".`, { fix: 'Replace it with the real copy from the brief, or remove it.' }))

  return findings
}
