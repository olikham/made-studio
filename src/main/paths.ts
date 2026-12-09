import { isAbsolute, relative, resolve, sep } from 'node:path'
import { closeSync, fsyncSync, openSync, realpathSync, renameSync, rmSync, writeSync } from 'node:fs'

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

/**
 * Write a file so a crash or power cut never leaves it half-written: write a temporary file beside it,
 * flush it to disk, then rename it over the old one (atomic on the same volume). If anything fails, the
 * old file is untouched and the temporary file is removed. For project and user documents; logs and
 * caches use plain writes.
 */
export function writeFileAtomic(path: string, data: string | Uint8Array): void {
  const temp = `${path}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`
  let fd: number | null = null
  try {
    fd = openSync(temp, 'w')
    const bytes = typeof data === 'string' ? Buffer.from(data, 'utf8') : data
    let written = 0
    while (written < bytes.length) written += writeSync(fd, bytes, written, bytes.length - written)
    fsyncSync(fd)
    closeSync(fd)
    fd = null
    renameWithRetry(temp, path)
  } catch (error) {
    if (fd !== null) try { closeSync(fd) } catch { /* already closed */ }
    rmSync(temp, { force: true })
    throw error
  }
}

/** Windows refuses a rename for a moment while a virus scanner or indexer has the target open. */
export function renameWithRetry(from: string, to: string): void {
  for (let attempt = 0; ; attempt++) {
    try { renameSync(from, to); return } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (attempt >= 4 || (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY')) throw error
      const until = Date.now() + 25 * (attempt + 1)
      while (Date.now() < until) { /* brief wait; this path is rare and the files are small */ }
    }
  }
}
