/**
 * Captions files (SRT and WebVTT) from the footage's word timings, placed where each clip plays on the
 * timeline. Pure: src/main/captions.ts reads the words and placements and writes the files.
 *
 * House rule for social captions: two to five words a group, a new group at a pause of 0.3s or a sentence
 * end, at most 42 characters, on screen for at least 0.7s. Filler words are left out.
 */
import type { Filler, Word } from './footage'

export interface Cue { start: number; end: number; text: string }

export const CAPTION_RULES = { maxWords: 5, maxChars: 42, pause: 0.3, minSeconds: 0.7 }

const round = (t: number) => Math.round(t * 1000) / 1000

/** Moves words from file time into film time for one placement of a clip, keeping the words that play. */
export function placeWords(words: Word[], p: { start: number; end: number; mediaStart: number; playbackRate: number }): Word[] {
  const rate = p.playbackRate > 0 ? p.playbackRate : 1
  return words.flatMap((w) => {
    const start = round(p.start + (w.start - p.mediaStart) / rate)
    const end = round(p.start + (w.end - p.mediaStart) / rate)
    const mid = (start + end) / 2
    return mid >= p.start && mid < p.end ? [{ text: w.text, start: Math.max(start, p.start), end: Math.min(end, p.end) }] : []
  })
}

/** Words of one clip without the fillers the log found (matched on their time in the file). */
export function withoutFillers(words: Word[], fillers: Filler[] = []): Word[] {
  return words.filter((w) => !fillers.some((f) => Math.abs(f.start - w.start) < 0.02 && w.end <= f.end + 0.02))
}

/**
 * Film-time words from every clip, in order. Where two clips speak at once (a layered take), the word
 * that started first keeps its place and the overlapping one is dropped, so captions never stack.
 */
export function mergeWords(groups: Word[][]): Word[] {
  const all = groups.flat().sort((a, b) => a.start - b.start || a.end - b.end)
  const out: Word[] = []
  for (const w of all) {
    const last = out[out.length - 1]
    if (last && w.start < last.end - 0.05) continue
    out.push(w)
  }
  return out
}

const sentenceEnd = (text: string) => /[.?!…]["”’)]*$/.test(text)

/** Words grouped into caption cues by the house rule. */
export function captionCues(words: Word[], rules = CAPTION_RULES): Cue[] {
  return captionGroups(words, rules).map(({ start, end, text }) => ({ start, end, text }))
}

/** The same cues with their words, for captions drawn on the video (W1). */
export function captionGroups(words: Word[], rules = CAPTION_RULES): (Cue & { words: Word[] })[] {
  const groups: Word[][] = []
  let group: Word[] = []
  for (const w of words) {
    const last = group[group.length - 1]
    const text = [...group, w].map((x) => x.text).join(' ')
    const breakHere = last && (
      group.length >= rules.maxWords || text.length > rules.maxChars ||
      w.start - last.end >= rules.pause || sentenceEnd(last.text)
    )
    if (breakHere) { groups.push(group); group = [] }
    group.push(w)
  }
  if (group.length) groups.push(group)
  const cues = groups.map((g) => ({ start: g[0].start, end: g[g.length - 1].end, text: g.map((w) => w.text).join(' '), words: g }))
  // Long enough to read, but never running into the next cue.
  return cues.map((c, i) => {
    const next = cues[i + 1]?.start ?? Infinity
    return { ...c, start: round(c.start), end: round(Math.min(Math.max(c.end, c.start + rules.minSeconds), next)) }
  })
}

const pad = (n: number, size = 2) => String(n).padStart(size, '0')
function stamp(seconds: number, separator: ',' | '.'): string {
  const ms = Math.max(0, Math.round(seconds * 1000))
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}${separator}${pad(ms % 1000, 3)}`
}

/** SubRip: numbered cues, comma before milliseconds, CRLF line ends (what most players and YouTube expect). */
export function toSrt(cues: Cue[]): string {
  return cues.map((c, i) => `${i + 1}\r\n${stamp(c.start, ',')} --> ${stamp(c.end, ',')}\r\n${c.text}\r\n`).join('\r\n')
}

/** WebVTT: a header, full stop before milliseconds, and "-->" escaped out of the text. */
export function toVtt(cues: Cue[]): string {
  const safe = (t: string) => t.replace(/-->/g, '→').replace(/&/g, '&amp;').replace(/</g, '&lt;')
  return `WEBVTT\n\n${cues.map((c) => `${stamp(c.start, '.')} --> ${stamp(c.end, '.')}\n${safe(c.text)}\n`).join('\n')}`
}
