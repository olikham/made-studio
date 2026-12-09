/**
 * Captions drawn on the video (W1), built without AI from the same cues as the SRT/VTT files (V2).
 * Pure: builds compositions/captions.html (a HyperFrames scene with one group per cue and the spoken
 * word highlighted) and the host element in index.html. src/main/captions.ts reads and writes the files.
 */
import type { Cue } from './captions'
import type { Word } from './footage'
import type { FormatId } from './types'

export const CAPTION_LOOKS = {
  clean: { label: 'Clean', hint: 'White words with a soft shadow; the spoken word in the brand colour.' },
  bold: { label: 'Bold pop', hint: 'Heavy capitals; the spoken word sits in a brand-colour box.' },
  minimal: { label: 'Minimal lower', hint: 'Small and quiet, low in the frame; the other words dim.' }
} as const
export type CaptionLook = keyof typeof CAPTION_LOOKS

export const CAPTION_SCENE = 'compositions/captions.html'
const MARK = 'data-studio-captions'

export interface CaptionGroup extends Cue { words: Word[] }
export interface CaptionBrand { font: string; accent: string; text: string }
export interface CaptionBox { top: number; bottom: number; left: number; right: number }

/** House look when the brand kit says nothing usable. */
export const HOUSE_BRAND: CaptionBrand = { font: 'Inter', accent: '#FFD23F', text: '#FFFFFF' }

/**
 * Where text may sit, as fractions of the frame: the same clear bands `hyperframes check` uses for
 * --safe-zone (the lower band on TikTok, where its buttons leave room), or title-safe 10% margins.
 */
export function captionBox(platform: FormatId, width: number, height: number): CaptionBox {
  const vertical = height > width
  if (vertical && platform === 'tiktok') return { top: 560 / 1280, bottom: 840 / 1280, left: 80 / 720, right: 520 / 720 }
  if (vertical && platform === 'reels') return { top: 0.14, bottom: 0.65, left: 0.06, right: 0.94 }
  if (vertical && platform === 'shorts') return { top: 288 / 1920, bottom: 1248 / 1920, left: 48 / 1080, right: 888 / 1080 }
  return { top: 0.1, bottom: 0.9, left: 0.1, right: 0.9 }
}

const HEX = /#(?:[0-9a-f]{3}){1,2}\b/gi
const expand = (hex: string) => (hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex).toUpperCase()
const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
/** How colourful a colour is (0 for greys, black and white). */
const chroma = (hex: string) => { const c = channels(hex); return Math.max(...c) - Math.min(...c) }
const luminance = (hex: string) => {
  const [r, g, b] = channels(hex).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** The caption font and highlight colour from a brand kit's "Colours:" and "Fonts:" lines, else the house look. */
export function captionBrand(kit: string): CaptionBrand {
  const line = (name: string) => new RegExp(`^\\s*${name}\\s*:\\s*(.+)$`, 'im').exec(kit)?.[1] ?? ''
  const colours = (line('Colou?rs').match(HEX) ?? []).map(expand)
  // The most colourful kit colour highlights; greys, black and white make poor highlights on footage.
  const accent = colours.filter((c) => chroma(c) > 0.25).sort((a, b) => chroma(b) - chroma(a))[0] ?? HOUSE_BRAND.accent
  const font = line('Fonts?').split(',')[0]?.replace(/["'`;{}<>\\]/g, '').trim().slice(0, 60) || HOUSE_BRAND.font
  return { font, accent, text: HOUSE_BRAND.text }
}

/** Dark or white text on the accent box, whichever reads. */
export const onAccent = (accent: string) => (luminance(accent) > 0.4 ? '#111111' : '#FFFFFF')

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const r3 = (n: number) => Math.round(n * 1000) / 1000
const pct = (n: number) => `${r3(n * 100)}%`

export interface CaptionTrackInput {
  groups: CaptionGroup[]
  look: CaptionLook
  brand: CaptionBrand
  platform: FormatId
  width: number
  height: number
}

/** When each word is lit: from its start until the next word starts (or the cue ends), so it never flickers in a gap. */
export function wordSpans(group: CaptionGroup): { start: number; end: number }[] {
  return group.words.map((w, i) => ({ start: r3(Math.max(w.start, group.start)), end: r3(Math.min(group.words[i + 1]?.start ?? group.end, group.end)) }))
}

/** compositions/captions.html: one group per cue, timed in film time, the spoken word highlighted. */
export function captionScene(a: CaptionTrackInput): string {
  const box = captionBox(a.platform, a.width, a.height)
  const short = Math.min(a.width, a.height)
  const size = Math.round(short * (a.look === 'bold' ? 0.068 : a.look === 'minimal' ? 0.042 : 0.058))
  const font = `"${a.brand.font}", "Inter", "Segoe UI", system-ui, sans-serif`
  // Anchored to the bottom of the clear band, so a second line grows upwards and stays inside it.
  const lift = a.look === 'minimal' ? 0.01 : 0.03
  const bottom = 1 - box.bottom + lift
  const look = {
    clean: `font-weight:700;color:${a.brand.text};text-shadow:0 2px 6px rgb(0 0 0/55%),0 0 2px rgb(0 0 0/60%);`,
    bold: `font-weight:900;text-transform:uppercase;letter-spacing:0.01em;color:${a.brand.text};-webkit-text-stroke:${Math.max(1, Math.round(size / 28))}px #000;paint-order:stroke fill;text-shadow:0 3px 0 rgb(0 0 0/45%);`,
    minimal: `font-weight:500;color:${a.brand.text};text-shadow:0 1px 3px rgb(0 0 0/60%);`
  }[a.look]
  const word = a.look === 'bold' ? 'display:inline-block;padding:0 0.12em;border-radius:0.14em;' : a.look === 'minimal' ? 'opacity:0.55;' : ''
  const on = {
    clean: { color: a.brand.accent },
    bold: { color: onAccent(a.brand.accent), backgroundColor: a.brand.accent, webkitTextStroke: '0px #000' },
    minimal: { opacity: 1 }
  }[a.look]
  const off = { clean: { color: a.brand.text }, bold: { color: a.brand.text, backgroundColor: 'rgba(0,0,0,0)', webkitTextStroke: `${Math.max(1, Math.round(size / 28))}px #000` }, minimal: { opacity: 0.55 } }[a.look]

  const cues = a.groups.map((g, i) => {
    const words = g.words.map((w, j) => `<span id="captions-${i + 1}-${j + 1}" class="captions-word">${esc(w.text)}</span>`).join(' ')
    return `    <div id="captions-${i + 1}" class="clip captions-cue" data-start="${r3(g.start)}" data-duration="${r3(Math.max(0.05, g.end - g.start))}" data-track-index="0">${words}</div>`
  })
  const sets = a.groups.flatMap((g, i) => wordSpans(g).flatMap((s, j) => [
    `  tl.set("#captions-${i + 1}-${j + 1}", ${JSON.stringify(on)}, ${s.start});`,
    `  tl.set("#captions-${i + 1}-${j + 1}", ${JSON.stringify(off)}, ${s.end});`
  ]))
  return [
    '<template>',
    '  <style>',
    `    #captions { position: absolute; inset: 0; pointer-events: none; }`,
    `    .captions-cue { position: absolute; left: ${pct(box.left)}; right: ${pct(1 - box.right)}; bottom: ${pct(bottom)}; text-align: center; font-family: ${font}; font-size: ${size}px; line-height: 1.15; ${look} }`,
    `    .captions-word { ${word} }`,
    '  </style>',
    `  <div id="captions" data-composition-id="captions" data-width="${a.width}" data-height="${a.height}">`,
    ...cues,
    '  </div>',
    '  <script>',
    '  const tl = gsap.timeline({ paused: true });',
    ...sets,
    '  window.__timelines["captions"] = tl;',
    '  </script>',
    '</template>',
    ''
  ].join('\n')
}

/**
 * index.html with the captions scene mounted as the top track for the whole film. A host it added
 * before is replaced, so running it again never stacks two sets of captions.
 */
export function withCaptionTrack(html: string): string {
  const out = html
    .replace(new RegExp(String.raw`[ \t]*<div\b[^>]*\b${MARK}\b[^>]*>\s*</div>[ \t]*\r?\n?`, 'g'), '')
    .replace(new RegExp(String.raw`[ \t]*<style\b[^>]*\b${MARK}\b[^>]*>[\s\S]*?</style>[ \t]*\r?\n?`, 'g'), '')
  const root = /<[^>]*\bdata-composition-id\b[^>]*>/.exec(out)
  if (!root) throw new Error('index.html has no data-composition-id root.')
  const attr = (name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(root[0])?.[1]
  const duration = Number(attr('data-duration'))
  if (!(duration > 0)) throw new Error('The composition has no length yet (data-duration on the root).')
  const width = attr('data-width') ?? '1920', height = attr('data-height') ?? '1080'
  const top = Math.max(0, ...[...out.matchAll(/\bdata-track-index="(\d+)"/g)].map((m) => Number(m[1]))) + 1
  const indent = `${/\n([ \t]*)<[^>]*\bdata-composition-id\b/.exec(out)?.[1] ?? '    '}  `
  const host = `${indent}<div id="captions" ${MARK} data-composition-id="captions" data-composition-src="${CAPTION_SCENE}" data-start="0" data-duration="${duration}" data-track-index="${top}" data-track-kind="captions" data-width="${width}" data-height="${height}"></div>`
  // Paint order follows z-index, not the lane: captions sit above footage and graphics.
  const style = `<style ${MARK}>#captions{position:absolute;inset:0;z-index:50}</style>`
  const placed = out.slice(0, root.index + root[0].length) + `\n${host}` + out.slice(root.index + root[0].length)
  return placed.replace(/([ \t]*)<\/head>/i, (_, ws: string) => `${ws}${style}\n${ws}</head>`)
}

/** Whether index.html already carries the captions track. */
export const hasCaptionTrack = (html: string): boolean => html.includes(MARK)
