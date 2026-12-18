/** A still of each video for Home: one frame, taken once and kept until the video changes. */
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { nativeImage } from 'electron'
import type { Project } from '@shared/types'
import { snapshot } from './hyperframes'
import { dirs, log } from './env'
import { mediaUrl } from './paths'

const mtime = (path: string) => { try { return statSync(path).mtimeMs } catch { return 0 } }

/** When the video's own files last changed. */
export function editedAt(dir: string): number {
  let files: string[] = []
  try { files = readdirSync(join(dir, 'compositions')).filter((f) => f.endsWith('.html')) } catch { /* a video can be one file */ }
  return Math.max(mtime(join(dir, 'index.html')), ...files.map((f) => mtime(join(dir, 'compositions', f))))
}

/** Pure: whether a picture is one flat colour, so it says nothing about the video. Takes 32-bit pixels. */
export function isFlat(pixels: Uint8Array, spread = 10): boolean {
  for (let channel = 0; channel < 3; channel++) {
    let low = 255, high = 0
    for (let i = channel; i < pixels.length; i += 4) { if (pixels[i] < low) low = pixels[i]; if (pixels[i] > high) high = pixels[i] }
    if (high - low > spread) return false
  }
  return true
}

export class Posters {
  private queue: Promise<unknown> = Promise.resolve()
  /** Videos whose frame could not be taken, and the version that failed, so it is not tried on every visit. */
  private failed = new Map<string, number>()
  private taking: { id: string; done: Promise<unknown> } | null = null
  private away = new Set<string>()
  constructor(private busy: () => boolean) {}

  /** Leaves a video's folder alone, once any frame being taken there is finished, so that it can be moved or deleted. */
  async leave(id: string): Promise<void> { this.away.add(id); if (this.taking?.id === id) await this.taking.done }
  back(id: string): void { this.away.delete(id) }

  private file = (id: string) => join(dirs.cache, 'posters', `${id}.jpg`)

  /** The kept still, even if the video has changed since. An empty file marks a video that was blank. */
  private kept(id: string): { url: string | null; at: number } {
    try {
      const { size, mtimeMs } = statSync(this.file(id))
      return { url: size ? `${mediaUrl(this.file(id))}&v=${Math.round(mtimeMs)}` : null, at: mtimeMs }
    } catch { return { url: null, at: 0 } }
  }

  /** The still for a video. With `make`, a missing or outdated one is taken first, one video at a time. */
  async get(project: Project, make: boolean): Promise<string | null> {
    if (!make) return this.kept(project.id).url
    const turn = this.queue.then(() => {
      if (this.away.has(project.id)) return null
      const done = this.take(project).finally(() => { this.taking = null })
      this.taking = { id: project.id, done: done.catch(() => null) }
      return done
    })
    this.queue = turn.catch(() => null)
    return turn
  }

  private async take(project: Project): Promise<string | null> {
    const { id, dir, duration } = project
    const changed = editedAt(dir), kept = this.kept(id)
    // Never competes with an edit or a render; the next visit to Home takes it.
    if (!changed || Math.abs(kept.at - changed) < 2 || this.failed.get(id) === changed || this.busy()) return kept.url
    let frame = ''
    try {
      frame = join(dir, await snapshot(dir, Math.max(0, duration * 0.4)))
      const image = nativeImage.createFromPath(frame)
      if (image.isEmpty()) throw new Error('The frame could not be read.')
      const file = this.file(id)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, isFlat(image.resize({ width: 48 }).toBitmap()) ? Buffer.alloc(0) : image.resize({ height: 720 }).toJPEG(84))
      // Stamped with the version it shows, so an edit made while it was taken is noticed.
      utimesSync(file, changed / 1000, changed / 1000)
    } catch (error) {
      this.failed.set(id, changed)
      log('error', 'poster', error)
    } finally { if (frame && existsSync(frame)) rmSync(dirname(frame), { recursive: true, force: true }) }
    return this.kept(id).url
  }

  forget(id: string): void { rmSync(this.file(id), { force: true }) }
}
