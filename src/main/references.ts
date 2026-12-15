/**
 * References: images and clips that show the look the user wants. They live in the project's
 * studio/references folder, so editors can open them, and are listed in PROJECT_CONTEXT.md.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type { Reference } from '@shared/types'
import { fingerprint } from './assets'
import { mediaUrl } from './paths'

const IMAGE = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.svg'])
const VIDEO = new Set(['.mp4', '.mov', '.webm', '.m4v'])

export const referencesDir = (dir: string) => join(dir, 'studio', 'references')

const kindOf = (name: string): Reference['kind'] => {
  const ext = extname(name).toLowerCase()
  return IMAGE.has(ext) ? 'image' : VIDEO.has(ext) ? 'video' : 'other'
}

export function listReferences(dir: string): Reference[] {
  const folder = referencesDir(dir)
  if (!existsSync(folder)) return []
  return readdirSync(folder, { withFileTypes: true })
    .filter((e) => e.isFile() && !e.name.startsWith('.'))
    .map((e) => ({ name: e.name, kind: kindOf(e.name), url: mediaUrl(join(folder, e.name)), addedAt: statSync(join(folder, e.name)).mtimeMs }))
    .sort((a, b) => a.addedAt - b.addedAt)
}

/** Copies files in, never overwriting: a name already taken gets a number. */
export function addReferences(dir: string, paths: string[]): Reference[] {
  const folder = referencesDir(dir)
  mkdirSync(folder, { recursive: true })
  for (const path of paths) {
    if (!existsSync(path) || !statSync(path).isFile()) continue
    const ext = extname(path)
    const stem = basename(path, ext)
    let name = basename(path)
    for (let n = 2; existsSync(join(folder, name)); n++) name = `${stem} ${n}${ext}`
    copyFileSync(path, join(folder, name))
  }
  return listReferences(dir)
}

export function removeReference(dir: string, name: string): Reference[] {
  // Only a bare file name inside the folder can be removed.
  if (name === basename(name) && name !== '..') rmSync(join(referencesDir(dir), name), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  return listReferences(dir)
}

const prints = new Map<string, string>()

/** Adds each file's content fingerprint, so a reference that came from the asset library is recognised there. */
export async function withFingerprints(dir: string, refs: Reference[]): Promise<Reference[]> {
  return Promise.all(refs.map(async (ref) => {
    const path = join(referencesDir(dir), ref.name)
    try {
      const { size, mtimeMs } = statSync(path)
      const key = `${path}|${size}|${mtimeMs}`
      const print = prints.get(key) ?? await fingerprint(path, size)
      prints.set(key, print)
      return { ...ref, fingerprint: print }
    } catch { return ref }
  }))
}
