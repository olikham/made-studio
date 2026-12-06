import { isAbsolute, relative, resolve, sep } from 'node:path'
import { realpathSync } from 'node:fs'

/** True when `target` is `root` or lives inside it (symlinks resolved when the file exists). */
export function isInside(root: string, target: string): boolean {
  const real = (p: string) => {
    try { return realpathSync.native(p) } catch { return resolve(p) }
  }
  const rel = relative(real(root), real(target))
  return rel === '' || (!rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel))
}

/** Resolve a project-relative path, refusing anything that escapes the project. */
export function within(root: string, rel: string): string {
  if (rel.includes('\0')) throw new Error('That path is not valid.')
  const target = resolve(root, rel)
  if (!isInside(root, target)) throw new Error('That path is outside the project folder.')
  return target
}

/** The paths that resolve inside `root`, resolved; anything else (outside, malformed) is dropped, never thrown. */
export function insideOnly(root: string, paths: string[]): string[] {
  return paths.flatMap((p) => {
    try { return [within(root, p)] } catch { return [] }
  })
}

export function slugify(name: string): string {
  const slug = name
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48)
  const reserved = /^(con|prn|aux|nul|com\d|lpt\d)$/
  return !slug || reserved.test(slug) ? `project-${slug || 'untitled'}` : slug
}

export const mediaUrl = (path: string): string => `msmedia://file/?p=${encodeURIComponent(path)}`
