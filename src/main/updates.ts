import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** The entry file of each part. The page names its scripts by content, so it changes whenever they do. */
const ENTRIES = [['main', 'index.js'], ['preload', 'index.cjs'], ['renderer', 'index.html']]

/** A fingerprint of the build by content, or null while any part is missing (in the middle of a build). */
function buildStamp(dir: string): string | null {
  const hash = createHash('sha1')
  try {
    for (const entry of ENTRIES) hash.update(readFileSync(join(dir, ...entry)))
  } catch { return null }
  return hash.digest('hex')
}

/**
 * Notices when Made Studio is rebuilt while it is open. The open window keeps running the old code, and
 * pages it has not opened yet are gone from disk, so it needs a restart.
 */
export class BuildWatcher {
  private started: string | null
  private last: string | null
  constructor(private dir: string) { this.started = this.last = buildStamp(dir) }
  /** True when a different build is on disk and has not changed since the previous check, so it is finished. */
  check(): boolean {
    const now = buildStamp(this.dir)
    const settled = now !== null && now === this.last
    this.last = now
    return settled && this.started !== null && now !== this.started
  }
}
