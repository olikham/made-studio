/**
 * Rough assembly: the first, mechanical pass of a talking-head edit, done by code instead of an AI
 * run. From the footage log's word timings it keeps the speech, cuts every pause of 0.3s or more,
 * the filler words and the earlier take of each retake, and lays the kept pieces back to back with
 * short handles and 10ms audio fades. Music, if any, goes underneath at -18 dB. The editor then
 * improves this base (hook, captions, B-roll, motion) instead of spending a run building it. Pure.
 */
import { CUT_PAUSE, type Filler, type Retake, type Word } from './footage'

export interface Segment { from: number; to: number }
export interface AssemblyClip { start: number; duration: number; mediaStart: number }
export interface Cut { at: number; removed: number; reason: string }

/** Kept around every piece of speech so words are not clipped. */
export const HANDLE = 0.08
/** Every audio edit gets a 10ms fade so cuts do not click. */
export const CUT_FADE = 0.01
/** Music under speech sits about 18 dB down. */
export const MUSIC_DB = -18

const r3 = (n: number) => Math.round(n * 1000) / 1000
const inside = (w: Word, from: number, to: number) => w.start >= from - 0.02 && w.end <= to + 0.02

/** The words worth keeping: not fillers, and not part of the first take of a retake. */
export function keptWords(words: Word[], fillers: Filler[] = [], retakes: Retake[] = []): Word[] {
  return words.filter((w) => !fillers.some((f) => inside(w, f.start, f.end)) && !retakes.some((r) => inside(w, r.a.start, r.a.end)))
}

/**
 * Kept words into segments of the source file: words closer than `pause` stay together, every
 * segment gets `handle` either side (never into its neighbour, never outside the file).
 */
export function keptSegments(words: Word[], duration: number | null, pause = CUT_PAUSE, handle = HANDLE): Segment[] {
  const sorted = [...words].sort((a, b) => a.start - b.start)
  const groups: Segment[] = []
  for (const w of sorted) {
    const last = groups.at(-1)
    if (last && w.start - last.to < pause) last.to = Math.max(last.to, w.end)
    else groups.push({ from: w.start, to: w.end })
  }
  const end = duration ?? Infinity
  return groups.map((g, i) => {
    const prev = groups[i - 1], next = groups[i + 1]
    const from = Math.max(0, g.from - handle, prev ? (prev.to + g.from) / 2 : 0)
    const to = Math.min(end, g.to + handle, next ? (g.to + next.from) / 2 : end)
    return { from: r3(from), to: r3(to) }
  }).filter((s) => s.to - s.from >= 0.05)
}

/** Segments laid back to back from `at`. */
export function layout(segments: Segment[], at = 0): { clips: AssemblyClip[]; total: number } {
  let t = at
  const clips = segments.map((s) => {
    const clip = { start: r3(t), duration: r3(s.to - s.from), mediaStart: s.from }
    t += s.to - s.from
    return clip
  })
  return { clips, total: r3(t) }
}

/** What was taken out, for studio/ASSEMBLY.md: every gap between kept segments, in film time. */
export function cutsOf(segments: Segment[], clips: AssemblyClip[], fillers: Filler[], retakes: Retake[]): Cut[] {
  const cuts: Cut[] = []
  segments.forEach((s, i) => {
    const prevEnd = i === 0 ? 0 : segments[i - 1].to
    const gap = r3(s.from - prevEnd)
    if (gap < 0.02) return
    const reasons = [
      retakes.some((r) => r.a.start >= prevEnd - 0.05 && r.a.end <= s.from + 0.05) && 'earlier take',
      fillers.some((f) => f.start >= prevEnd - 0.05 && f.end <= s.from + 0.05) && 'filler',
      i === 0 ? 'lead-in' : 'pause'
    ].filter(Boolean) as string[]
    cuts.push({ at: clips[i].start, removed: gap, reason: reasons.slice(0, 2).join(' + ') })
  })
  return cuts
}

const ATTR = 'data-assembly'
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

export interface AssemblyInput {
  /** Project-relative path of the speech clip. */
  video: string
  clips: AssemblyClip[]
  total: number
  /** Project-relative path and length of the music bed, if there is one. */
  music?: { src: string; duration: number | null } | null
}

/**
 * Writes the assembly into a composition: removes any earlier assembly (so it can be rebuilt),
 * adds the footage clips on track 1 and the music on track 2, sets the root's length, and leaves
 * everything else (titles, graphics, scripts) as it was.
 */
export function assemblyHtml(html: string, a: AssemblyInput): string {
  if (!a.clips.length) throw new Error('No speech to assemble.')
  let out = html
    .replace(new RegExp(String.raw`[ \t]*<(video|audio)\b[^>]*\b${ATTR}\b[^>]*>\s*</\1>[ \t]*\r?\n?`, 'g'), '')
    .replace(new RegExp(String.raw`[ \t]*<style\b[^>]*\b${ATTR}\b[^>]*>[\s\S]*?</style>[ \t]*\r?\n?`, 'g'), '')
  const root = /<[^>]*\bdata-composition-id\b[^>]*>/.exec(out)
  if (!root) throw new Error('index.html has no data-composition-id root.')
  const indent = /\n([ \t]*)<[^>]*\bdata-composition-id\b/.exec(out)?.[1] ?? '    '
  const inner = `${indent}  `
  const fadeOut = (i: number) => (i === a.clips.length - 1 ? 0.15 : CUT_FADE)
  const footage = a.clips.map((c, i) => `${inner}<video id="assembly-${i + 1}" class="clip assembly-footage" ${ATTR} src="${esc(a.video)}" data-start="${c.start}" data-duration="${c.duration}" data-media-start="${c.mediaStart}" data-track-index="1" data-has-audio="true" data-fade-in="${CUT_FADE}" data-fade-out="${fadeOut(i)}" playsinline></video>`)
  const musicLength = a.music ? r3(Math.min(a.total, a.music.duration ?? a.total)) : 0
  // Music the composition already has (placed by you or the editor) is kept instead of adding a second bed.
  const ownAudio = /<audio\b(?![^>]*\bdata-assembly\b)/i.test(out)
  const music = a.music && musicLength > 0.5 && !ownAudio
    ? [`${inner}<audio id="assembly-music" ${ATTR} src="${esc(a.music.src)}" data-start="0" data-duration="${musicLength}" data-media-start="0" data-track-index="2" data-volume="${r3(10 ** (MUSIC_DB / 20))}" data-fade-in="0.5" data-fade-out="${musicLength > 4 ? 1.5 : 0.3}"></audio>`]
    : []
  // Footage fills the frame behind whatever the composition already shows (titles, graphics): the root
  // becomes a stacking context and the footage sits at its back, so overlays keep their own positioning.
  const style = `<style ${ATTR}>#root{position:relative;isolation:isolate}.assembly-footage{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:-1}#root>:not(.assembly-footage):not(audio){text-shadow:0 0 3px rgb(0 0 0/70%),0 2px 18px rgb(0 0 0/60%)}</style>`
  let rootTag = root[0]
  rootTag = /\bdata-duration="[^"]*"/.test(rootTag) ? rootTag.replace(/\bdata-duration="[^"]*"/, `data-duration="${a.total}"`) : rootTag.replace(/>$/, ` data-duration="${a.total}">`)
  out = out.slice(0, root.index) + rootTag + `\n${[...footage, ...music].join('\n')}` + out.slice(root.index + root[0].length)
  return out.replace(/([ \t]*)<\/head>/i, (_, ws: string) => `${ws}${style}\n${ws}</head>`)
}

const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`

/** studio/ASSEMBLY.md: what the assembly kept and cut, so the editor and you can check it. */
export function assemblyMarkdown(a: AssemblyInput & { sourceDuration: number | null; cuts: Cut[]; segments: Segment[] }): string {
  const removed = a.cuts.reduce((s, c) => s + c.removed, 0)
  return [
    '# Rough assembly',
    '',
    `Built by Made Studio from the footage log of \`${a.video}\`, without AI. Every pause of ${CUT_PAUSE}s or more, the filler words and the earlier take of each retake are cut, with ${HANDLE}s handles and ${CUT_FADE * 1000}ms audio fades.`,
    '',
    `- Source: ${a.sourceDuration !== null ? `${a.sourceDuration.toFixed(1)}s` : 'unknown length'} → film: ${a.total.toFixed(1)}s (${removed.toFixed(1)}s cut in ${a.cuts.length} places)`,
    `- Pieces kept: ${a.clips.length} (ids assembly-1 to assembly-${a.clips.length}, track 1)`,
    a.music ? `- Music: \`${a.music.src}\` on track 2 at ${MUSIC_DB} dB` : '- Music: none found',
    '',
    'Next for the editor: the hook, captions, B-roll and motion. Keep these cuts unless a line reads better whole.',
    '',
    '## Cuts',
    '',
    '| Film time | Removed | Why |',
    '| --- | --- | --- |',
    ...a.cuts.map((c) => `| ${clock(c.at)} | ${c.removed.toFixed(2)}s | ${c.reason} |`),
    '',
    '## Kept pieces (source time → film time)',
    '',
    ...a.segments.map((s, i) => `- ${clock(s.from)}–${clock(s.to)} → ${clock(a.clips[i].start)}`),
    ''
  ].join('\n')
}
