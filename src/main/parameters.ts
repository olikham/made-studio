/** Reads and writes composition parameters across a project's composition files. */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { applyParams, detectParams, type Param } from '@shared/params'
import { writeFileAtomic } from './paths'

function compositionFiles(dir: string): string[] {
  const files = existsSync(join(dir, 'index.html')) ? ['index.html'] : []
  const walk = (rel: string) => {
    const abs = join(dir, rel)
    if (!existsSync(abs)) return
    for (const entry of readdirSync(abs, { withFileTypes: true })) {
      const path = `${rel}/${entry.name}`
      if (entry.isDirectory()) walk(path)
      else if (entry.name.endsWith('.html')) files.push(path)
    }
  }
  walk('compositions')
  return files
}

export function readParams(dir: string): Param[] {
  return compositionFiles(dir).flatMap((file) => detectParams(file, readFileSync(join(dir, file), 'utf8')))
}

/**
 * Write the changed values. Nothing is written when any value is invalid, so a project is never left
 * half changed.
 */
export function writeParams(dir: string, values: Record<string, string>): { changed: number; missing: string[] } {
  const params = readParams(dir)
  const known = new Set(params.map((p) => p.key))
  const unknown = Object.keys(values).filter((k) => !known.has(k))
  const results = compositionFiles(dir).map((file) => {
    const path = join(dir, file)
    const before = readFileSync(path, 'utf8')
    return { path, before, ...applyParams(file, before, params, values) }
  })
  const errors = results.flatMap((r) => r.errors)
  if (errors.length) throw new Error(errors.slice(0, 3).join(' '))
  for (const r of results) if (r.html !== r.before) writeFileAtomic(r.path, r.html)
  const missing = [...results.flatMap((r) => r.missing), ...unknown.map((k) => k.split('|').pop() ?? k)]
  const differing = params.filter((p) => p.key in values && String(values[p.key]) !== p.value).length
  return { changed: Math.max(0, differing - results.flatMap((r) => r.missing).length), missing }
}
