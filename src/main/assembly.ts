/**
 * Builds the rough assembly into a project's index.html from its footage log (see
 * src/shared/assembly.ts). The caller holds the project's checkpoint lock and saves checkpoints.
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { assemblyHtml, assemblyMarkdown, cutsOf, keptSegments, keptWords, layout } from '@shared/assembly'
import { parseWords, type FootageLog } from '@shared/footage'
import type { Asset } from '@shared/types'
import { cachedFootage } from './footage'
import { within, writeFileAtomic } from './paths'

export interface AssemblyResult { clips: number; total: number; source: string; sourceDuration: number | null; cut: number; music: string | null }

/** The speech clip with the most to say, and the longest clip with no voice to sit under it. */
export function pickFootage(logs: FootageLog[]): { speech: FootageLog | null; music: FootageLog | null } {
  const talk = logs.filter((l) => l.speech && l.wordsFile && l.lines.length)
  const speech = talk.sort((a, b) => (b.duration ?? 0) - (a.duration ?? 0))[0] ?? null
  const music = logs.filter((l) => l.kind === 'audio' && !l.speech).sort((a, b) => (b.duration ?? 0) - (a.duration ?? 0))[0] ?? null
  return { speech, music }
}

export function buildAssembly(dir: string, assets: Asset[]): AssemblyResult {
  const { logs } = cachedFootage(dir, assets)
  const { speech, music } = pickFootage(logs)
  if (!speech?.wordsFile) {
    throw new Error(logs.length ? 'None of the logged footage has speech to assemble. Rough assembly is for talking-head clips.' : 'Import a talking-head clip and let the footage log finish first.')
  }
  const words = keptWords(parseWords(JSON.parse(readFileSync(within(dir, speech.wordsFile), 'utf8'))), speech.fillers ?? [], speech.retakes ?? [])
  const segments = keptSegments(words, speech.duration)
  if (!segments.length) throw new Error('The clip’s transcript has no words to keep.')
  const { clips, total } = layout(segments)
  const input = { video: speech.relPath, clips, total, music: music ? { src: music.relPath, duration: music.duration } : null }
  const index = join(dir, 'index.html')
  const html = assemblyHtml(readFileSync(index, 'utf8'), input)
  writeFileAtomic(index, html)
  const scored = html.includes('id="assembly-music"')
  const cuts = cutsOf(segments, clips, speech.fillers ?? [], speech.retakes ?? [])
  mkdirSync(join(dir, 'studio'), { recursive: true })
  writeFileAtomic(join(dir, 'studio', 'ASSEMBLY.md'), assemblyMarkdown({ ...input, music: scored ? input.music : null, sourceDuration: speech.duration, cuts, segments }))
  return { clips: clips.length, total, source: speech.relPath, sourceDuration: speech.duration, cut: cuts.reduce((s, c) => s + c.removed, 0), music: scored ? music!.relPath : null }
}
