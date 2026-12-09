import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

// A switch to make the next write fail halfway, as a full disk or a crash would.
const failing = vi.hoisted(() => ({ on: false }))
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>()
  const writeSync = ((fd: number, buffer: Uint8Array, offset: number, length: number) => {
    if (failing.on) { fs.writeSync(fd, buffer, offset, Math.floor(length / 2)); throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' }) }
    return fs.writeSync(fd, buffer, offset, length)
  }) as typeof fs.writeSync
  return { ...fs, default: { ...fs, writeSync }, writeSync }
})

const { writeFileAtomic } = await import('../src/main/paths')
const dir = mkdtempSync(join(tmpdir(), 'ms-atomic-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('writeFileAtomic (U16)', () => {
  it('replaces the file with the new content', () => {
    const file = join(dir, 'STORYBOARD.md')
    writeFileSync(file, 'old')
    writeFileAtomic(file, '# New storyboard\n')
    expect(readFileSync(file, 'utf8')).toBe('# New storyboard\n')
    expect(readdirSync(dir).filter((f) => f.includes('.tmp-'))).toEqual([])
  })

  it('creates a file that did not exist', () => {
    const file = join(dir, 'QA.md')
    writeFileAtomic(file, Buffer.from('bytes'))
    expect(readFileSync(file, 'utf8')).toBe('bytes')
  })

  it('leaves the old content and no temporary file when the write fails', () => {
    const file = join(dir, 'index.html')
    writeFileSync(file, '<html>the client-approved cut</html>')
    failing.on = true
    try {
      expect(() => writeFileAtomic(file, '<html>' + 'x'.repeat(10_000) + '</html>')).toThrow(/ENOSPC/)
    } finally { failing.on = false }
    expect(readFileSync(file, 'utf8')).toBe('<html>the client-approved cut</html>')
    expect(readdirSync(dir).filter((f) => f.includes('.tmp-'))).toEqual([])
  })
})
