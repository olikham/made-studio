/**
 * Captions files for a project (V2): the logged footage's words, placed where each clip plays on the
 * current timeline, grouped by the house rule and written as SRT and WebVTT. Voiceover made inside the
 * composition has no transcript here, so it is not included.
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { captionCues, mergeWords, placeWords, toSrt, toVtt, withoutFillers, type Cue } from '@shared/captions'
import type { Asset } from '@shared/types'
import { cachedFootage, speechPlacements, wordsOf } from './footage'
import { timeline } from './hyperframes'
import { writeFileAtomic } from './paths'

/** The captions of the project as it is now on the timeline. Empty when no logged speech plays. */
export async function projectCues(dir: string, assets: Asset[]): Promise<Cue[]> {
  const { logs } = cachedFootage(dir, assets)
  if (!logs.some((l) => l.speech)) return []
  const t = await timeline(dir).catch(() => null)
  const placed = await speechPlacements(dir, t, logs, 40)
  return captionCues(mergeWords(placed.map(({ log, place }) => placeWords(withoutFillers(wordsOf(dir, log), log.fillers), place))))
}

/** Writes captions.srt and captions.vtt into `folder` (named after `base` when given). Null when there are none. */
export async function writeCaptions(dir: string, assets: Asset[], folder: string, base = 'captions'): Promise<{ srt: string; vtt: string; cues: number } | null> {
  const cues = await projectCues(dir, assets)
  if (!cues.length) return null
  mkdirSync(folder, { recursive: true })
  const srt = join(folder, `${base}.srt`)
  const vtt = join(folder, `${base}.vtt`)
  writeFileAtomic(srt, toSrt(cues))
  writeFileAtomic(vtt, toVtt(cues))
  return { srt, vtt, cues: cues.length }
}
