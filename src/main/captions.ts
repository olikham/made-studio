/**
 * Captions files for a project (V2): the logged footage's words, placed where each clip plays on the
 * current timeline, grouped by the house rule and written as SRT and WebVTT. Voiceover made inside the
 * composition has no transcript here, so it is not included.
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { captionCues, captionGroups, mergeWords, placeWords, toSrt, toVtt, withoutFillers, type Cue } from '@shared/captions'
import { CAPTION_SCENE, captionBrand, captionScene, withCaptionTrack, type CaptionGroup, type CaptionLook } from '@shared/caption-track'
import type { Asset, Project } from '@shared/types'
import { cachedFootage, speechPlacements, wordsOf } from './footage'
import { timeline } from './hyperframes'
import { writeFileAtomic } from './paths'

async function filmWords(dir: string, assets: Asset[]) {
  const { logs } = cachedFootage(dir, assets)
  if (!logs.some((l) => l.speech)) return []
  const t = await timeline(dir).catch(() => null)
  const placed = await speechPlacements(dir, t, logs, 40)
  return mergeWords(placed.map(({ log, place }) => placeWords(withoutFillers(wordsOf(dir, log), log.fillers), place)))
}

/** The captions of the project as it is now on the timeline. Empty when no logged speech plays. */
export async function projectCues(dir: string, assets: Asset[]): Promise<Cue[]> {
  return captionCues(await filmWords(dir, assets))
}

/**
 * Draws the captions on the video (W1): writes compositions/captions.html and mounts it as the top
 * track of index.html, replacing captions it added before. The caller takes checkpoints around it.
 */
export async function addCaptionTrack(project: Project, assets: Asset[], look: CaptionLook): Promise<{ cues: number; scene: string }> {
  const groups: CaptionGroup[] = captionGroups(await filmWords(project.dir, assets))
  if (!groups.length) throw new Error('No logged speech plays on the timeline yet. Import a talking-head clip, let the footage log finish and put it in the cut.')
  const index = join(project.dir, 'index.html')
  const html = readFileSync(index, 'utf8')
  const root = /<[^>]*data-composition-id[^>]*>/.exec(html)?.[0] ?? ''
  const size = (name: string, fallback: number) => Number(new RegExp(`${name}="(\d+)"`).exec(root)?.[1] ?? fallback)
  const scene = captionScene({ groups, look, brand: captionBrand(project.brand), platform: project.platform, width: size('data-width', project.width), height: size('data-height', project.height) })
  const next = withCaptionTrack(html)
  mkdirSync(join(project.dir, 'compositions'), { recursive: true })
  writeFileAtomic(join(project.dir, ...CAPTION_SCENE.split('/')), scene)
  writeFileAtomic(index, next)
  return { cues: groups.length, scene: CAPTION_SCENE }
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
