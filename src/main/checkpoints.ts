import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Checkpoint } from '@shared/types'
import { dataDir } from './env'
import { run } from './proc'

const EXCLUDE = [
  'renders/', 'node_modules/', '.hyperframes/', '.studio/', '.git/', '.env*', '*.tmp-*',
  ...['mp4', 'mov', 'webm', 'mkv', 'avi', 'mxf', 'wav', 'mp3', 'm4a', 'aac', 'flac', 'ogg',
    'png', 'jpg', 'jpeg', 'webp', 'gif', 'tif', 'tiff', 'psd', 'zip']
    .flatMap((ext) => [`*.${ext}`, `*.${ext.toUpperCase()}`])
].join('\n')

const LOCK_WAITS = [100, 250, 500, 1000, 2000]
/** True when Git failed because Windows refused a file for a moment, which a second try gets past. */
export const heldForAMoment = (stderr: string) => /permission denied|resource busy|unable to (write|create|append|unlink)|could not (write|lock)|failed to write|access is denied|invalid argument/i.test(stderr) && !/\.lock': File exists/i.test(stderr)

/**
 * Git finishes each history file by renaming it, and Windows refuses to rename a file a virus scanner has
 * open: on the E: drive 18 to 58% of them, so a new project's 275 files ran out of tries. A hard link is
 * not refused. Git goes back to renaming on a drive without hard links.
 */
export const historyArgs = (gitDir: string, dir: string): string[] => [
  `--git-dir=${gitDir}`, `--work-tree=${dir}`,
  '-c', 'user.name=Made Studio', '-c', 'user.email=studio@localhost',
  '-c', 'core.autocrlf=false', '-c', 'core.longpaths=true', '-c', 'core.quotepath=false',
  '-c', 'core.createObject=link'
]

/** What `git init` would write, less its samples. */
const CONFIG = `[core]
\trepositoryformatversion = 0
\tfilemode = false
\tbare = false
\tsymlinks = false
\tignorecase = true
`

/**
 * Project history lives in Made Studio's data folder, not inside the project: agents cannot
 * rewrite it, and a project's own Git repository is never touched. Source media is excluded.
 */
export class Checkpoints {
  gitDir(projectId: string): string {
    return join(dataDir, 'checkpoints', `${projectId}.git`)
  }

  private async git(projectId: string, dir: string, args: string[]): Promise<string> {
    const base = historyArgs(this.gitDir(projectId), dir)
    let result = await run('git', [...base, ...args], { cwd: dir, timeoutMs: 120_000 })
    // A virus scanner holding a new history file for a moment must not lose the user's request.
    for (let i = 0; result.code !== 0 && i < LOCK_WAITS.length && heldForAMoment(result.stderr); i++) {
      await new Promise((done) => setTimeout(done, LOCK_WAITS[i]))
      result = await run('git', [...base, ...args], { cwd: dir, timeoutMs: 120_000 })
    }
    if (result.code !== 0) throw new Error(`Git failed: ${result.stderr.trim() || result.stdout.trim()}`)
    return result.stdout
  }

  async ensure(projectId: string, dir: string): Promise<void> {
    const gitDir = this.gitDir(projectId)
    if (!existsSync(join(gitDir, 'HEAD'))) {
      // Written here because `git init` renames its config file several times, and is refused the same way.
      for (const folder of ['objects', 'refs/heads']) mkdirSync(join(gitDir, folder), { recursive: true })
      writeFileSync(join(gitDir, 'config'), CONFIG)
      writeFileSync(join(gitDir, 'HEAD'), 'ref: refs/heads/main\n')
    }
    mkdirSync(join(gitDir, 'info'), { recursive: true })
    writeFileSync(join(gitDir, 'info', 'exclude'), EXCLUDE)
  }

  async head(projectId: string, dir: string): Promise<string | null> {
    try { return (await this.git(projectId, dir, ['rev-parse', '--verify', 'HEAD'])).trim() } catch { return null }
  }

  /**
   * Commit the current state. Returns the commit that represents it (new or existing). `taken` is called once the
   * state is captured: what is written after that belongs to the next checkpoint, though this one is still being filed.
   */
  async save(projectId: string, dir: string, label: string, taken?: () => void): Promise<string> {
    await this.ensure(projectId, dir)
    const head = await this.head(projectId, dir)
    // The first checkpoint holds hundreds of skill files. One pack for all of them is two files to write.
    await this.git(projectId, dir, [...(head ? [] : ['-c', 'core.bigFileThreshold=1']), 'add', '--all'])
    taken?.()
    const dirty = (await this.git(projectId, dir, ['diff', '--cached', '--name-only'])).trim()
    if (head && !dirty) return head
    const message = label.replace(/\s+/g, ' ').trim().slice(0, 140) || 'Checkpoint'
    await this.git(projectId, dir, ['commit', '--quiet', '--allow-empty', '-m', message])
    return (await this.head(projectId, dir))!
  }

  async list(projectId: string, dir: string): Promise<Checkpoint[]> {
    await this.ensure(projectId, dir)
    const head = await this.head(projectId, dir)
    if (!head) return []
    const out = await this.git(projectId, dir, ['log', '--max-count=200', '--format=%H%x09%cI%x09%s'])
    return out.trim().split('\n').filter(Boolean).map((line) => {
      const [sha, createdAt, ...label] = line.split('\t')
      return { sha, createdAt, label: label.join('\t'), current: sha === head }
    })
  }

  /** Restore files to a checkpoint. The present state is saved first, so nothing is lost. */
  async restore(projectId: string, dir: string, sha: string): Promise<void> {
    if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('Unknown checkpoint.')
    await this.ensure(projectId, dir)
    const label = (await this.git(projectId, dir, ['log', '-1', '--format=%s', sha])).trim()
    await this.save(projectId, dir, 'Before restore')
    await this.git(projectId, dir, ['restore', `--source=${sha}`, '--staged', '--worktree', '--', ':/'])
    await this.git(projectId, dir, ['commit', '--quiet', '--allow-empty', '-m', `Restored: ${label}`.slice(0, 140)])
  }

  // ------------------------------------------------------------ named variants (W3)

  /** Name a commit as a variant (refs/variants/<name>); it stays reachable whatever happens to main. */
  async setVariant(projectId: string, dir: string, name: string, sha: string): Promise<void> {
    if (!/^[a-z0-9-]{1,40}$/.test(name) || !/^[0-9a-f]{40}$/.test(sha)) throw new Error('Bad variant.')
    await this.ensure(projectId, dir)
    await this.git(projectId, dir, ['update-ref', `refs/variants/${name}`, sha])
  }

  async variants(projectId: string, dir: string): Promise<{ name: string; sha: string; label: string; createdAt: string }[]> {
    await this.ensure(projectId, dir)
    const out = await this.git(projectId, dir, ['for-each-ref', '--sort=refname', '--format=%(refname)%09%(objectname)%09%(creatordate:iso-strict)%09%(subject)', 'refs/variants/'])
    return out.trim().split('\n').filter(Boolean).map((line) => {
      const [ref, sha, createdAt, ...label] = line.split('\t')
      return { name: ref.replace('refs/variants/', ''), sha, createdAt, label: label.join('\t') }
    })
  }

  async clearVariants(projectId: string, dir: string): Promise<void> {
    for (const v of await this.variants(projectId, dir)) await this.git(projectId, dir, ['update-ref', '-d', `refs/variants/${v.name}`])
  }

  /**
   * Put a commit's files in the folder without recording anything, for a render of a variant. The
   * caller saves the present state first and swaps back to it afterwards.
   */
  async swapTo(projectId: string, dir: string, sha: string): Promise<void> {
    if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('Unknown checkpoint.')
    await this.git(projectId, dir, ['restore', `--source=${sha}`, '--staged', '--worktree', '--', ':/'])
  }

  async changes(projectId: string, dir: string, from: string, to: string): Promise<{ path: string; change: string }[]> {
    if (from === to) return []
    const names: Record<string, string> = { A: 'added', M: 'modified', D: 'deleted' }
    const out = await this.git(projectId, dir, ['diff', '--name-status', '--no-renames', from, to])
    return out.trim().split('\n').filter(Boolean).map((line) => {
      const [code, path] = line.split('\t')
      return { path, change: names[code] ?? 'changed' }
    })
  }

  /** Lines added to or taken out of each file between two checkpoints. Binary files count as none. */
  async changedLines(projectId: string, dir: string, from: string, to: string): Promise<{ path: string; lines: number }[]> {
    if (from === to) return []
    const out = await this.git(projectId, dir, ['diff', '--numstat', '--no-renames', from, to])
    return out.trim().split('\n').filter(Boolean).map((line) => {
      const [added, removed, path] = line.split('\t')
      return { path, lines: (Number(added) || 0) + (Number(removed) || 0) }
    })
  }
}
