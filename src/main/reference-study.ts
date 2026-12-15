/**
 * Studies a project's own references on this machine, so editors see how they move and not only a few
 * stills: measurements, contact sheets and motion strips, kept in .studio/references until a file changes.
 */
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'
import { motionTarget, type Motion, type MotionTarget } from '@shared/motion'
import type { ReferenceNote } from './context'
import { dirs, log } from './env'
import { writeFileAtomic } from './paths'
import { listReferences, referencesDir } from './references'
import { measureReference } from './style-training'

interface Entry { key: string; facts: string; frames: string[]; motion: Motion | null }
const HOME = '.studio/references'
const root = (dir: string) => join(dir, '.studio', 'references')
/** Letters and digits only, with a check on the full name so two similar names never share a folder. */
const slug = (name: string) => `${name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 60) || 'reference'}-${[...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36)}`

function readIndex(dir: string): Record<string, Entry> {
  try { return JSON.parse(readFileSync(join(root(dir), 'index.json'), 'utf8')) as Record<string, Entry> } catch { return {} }
}
const pictured = (dir: string) => listReferences(dir).filter((r) => r.kind !== 'other')
const keyOf = (dir: string, name: string) => { const s = statSync(join(referencesDir(dir), name)); return `${s.size}|${Math.round(s.mtimeMs)}` }
function known(dir: string, index: Record<string, Entry>, name: string): Entry | null {
  const entry = index[name]
  try { return entry && entry.key === keyOf(dir, name) && entry.frames.every((f) => existsSync(join(root(dir), f))) ? entry : null } catch { return null }
}

export function needsStudy(dir: string): boolean {
  const index = readIndex(dir)
  return pictured(dir).some((r) => !known(dir, index, r.name))
}

/** What editors are told about each reference. One that has not been studied is still listed by name. */
export function referenceNotes(dir: string): { notes: ReferenceNote[]; motion: MotionTarget | null } {
  const index = readIndex(dir)
  const rows = listReferences(dir).map((r) => ({ r, e: known(dir, index, r.name) }))
  return {
    notes: rows.map(({ r, e }) => ({
      name: r.name, facts: e?.facts ?? '', frames: (e?.frames ?? []).map((f) => `${HOME}/${f}`),
      details: e && r.kind === 'video' ? `${HOME}/study/${slug(r.name)}/details.md` : null
    })),
    motion: motionTarget(rows.map(({ e }) => e?.motion))
  }
}

const running = new Map<string, Promise<void>>()

/** Studies what is new. A second call while one runs waits for that one, then picks up anything added since. */
export async function studyReferences(dir: string, onStart: (name: string, n: number, total: number) => void = () => {}): Promise<void> {
  const key = dir.toLowerCase()
  while (running.has(key)) await running.get(key)
  if (!needsStudy(dir)) return
  const work = (async () => {
    const fresh = pictured(dir).filter((r) => !known(dir, readIndex(dir), r.name))
    for (const [i, r] of fresh.entries()) {
      onStart(r.name, i + 1, fresh.length)
      // Studied on a copy outside the project: a file being read cannot be removed on Windows, and nor can its project.
      const work = mkdtempSync(join(dirs.temp, 'study-'))
      try {
        const stamp = keyOf(dir, r.name), id = slug(r.name), path = join(work, `source${extname(r.name)}`)
        copyFileSync(join(referencesDir(dir), r.name), path)
        const study = await measureReference(work, { id, path, name: r.name, kind: r.kind as 'video' | 'image' })
        if (!existsSync(join(referencesDir(dir), r.name))) continue
        const kept = join(root(dir), 'study', id)
        rmSync(kept, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
        if (existsSync(join(work, 'study', id))) cpSync(join(work, 'study', id), kept, { recursive: true })
        mkdirSync(root(dir), { recursive: true })
        // Read again: only this loop writes it, but a reference may have been removed meanwhile.
        const names = new Set(listReferences(dir).map((x) => x.name))
        const index = Object.fromEntries(Object.entries({ ...readIndex(dir), [r.name]: { key: stamp, ...study } }).filter(([name]) => names.has(name)))
        writeFileAtomic(join(root(dir), 'index.json'), JSON.stringify(index, null, 2))
      } catch (error) { log('error', `Could not study the reference ${r.name}`, error) }
      finally { try { rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) } catch { /* the temp folder is cleared by the app */ } }
    }
  })()
  running.set(key, work)
  try { await work } finally { running.delete(key) }
}
