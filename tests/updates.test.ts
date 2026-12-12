import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BuildWatcher } from '../src/main/updates'
import { Locks } from '../src/main/locks'

describe('noticing that Made Studio was rebuilt while it is open', () => {
  let out: string
  const write = (main: string, page: string) => {
    for (const dir of ['main', 'preload', 'renderer']) mkdirSync(join(out, dir), { recursive: true })
    writeFileSync(join(out, 'main', 'index.js'), main)
    writeFileSync(join(out, 'preload', 'index.cjs'), 'bridge')
    writeFileSync(join(out, 'renderer', 'index.html'), page)
  }
  beforeEach(() => { out = mkdtempSync(join(tmpdir(), 'ms-build-')); write('one', 'index-a.js') })
  afterEach(() => rmSync(out, { recursive: true, force: true }))

  it('stays quiet while the build is the one it started from', () => {
    const watcher = new BuildWatcher(out)
    expect([watcher.check(), watcher.check()]).toEqual([false, false])
  })

  it('stays quiet when a rebuild produced the same files', () => {
    const watcher = new BuildWatcher(out)
    write('one', 'index-a.js')
    expect([watcher.check(), watcher.check()]).toEqual([false, false])
  })

  it('speaks up once a new build has stopped changing', () => {
    const watcher = new BuildWatcher(out)
    write('two', 'index-a.js')
    expect(watcher.check()).toBe(false) // could still be half-written
    write('two', 'index-b.js')
    expect(watcher.check()).toBe(false)
    expect(watcher.check()).toBe(true)
  })

  it('notices a change to the interface alone', () => {
    const watcher = new BuildWatcher(out)
    write('one', 'index-b.js')
    watcher.check()
    expect(watcher.check()).toBe(true)
  })

  it('waits while files are missing in the middle of a build', () => {
    const watcher = new BuildWatcher(out)
    rmSync(join(out, 'renderer'), { recursive: true })
    expect([watcher.check(), watcher.check()]).toEqual([false, false])
  })

  it('never speaks up when there was no build to start from', () => {
    rmSync(join(out, 'main'), { recursive: true })
    const watcher = new BuildWatcher(out)
    write('one', 'index-a.js')
    expect([watcher.check(), watcher.check()]).toEqual([false, false])
  })
})

it('locks say whether any project is busy, so a restart can ask first', () => {
  const locks = new Locks()
  expect(locks.any()).toBe(false)
  const release = locks.acquire('p', 'agent')
  expect(locks.any()).toBe(true)
  release()
  expect(locks.any()).toBe(false)
})
