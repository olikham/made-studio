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

/**
 * Project history lives in Made Studio's data folder, not inside the project: agents cannot
 * rewrite it, and a project's own Git repository is never touched. Source media is excluded.
 */
export class Checkpoints {
  private gitDir(projectId: string): string {
    return join(dataDir, 'checkpoints', `${projectId}.git`)
  }

  private async git(projectId: string, dir: string, args: string[]): Promise<string> {
    const base = [
      `--git-dir=${this.gitDir(projectId)}`, `--work-tree=${dir}`,
      '-c', 'user.name=Made Studio', '-c', 'user.email=studio@localhost',
      '-c', 'core.autocrlf=false', '-c', 'core.longpaths=true', '-c', 'core.quotepath=false'
    ]
    const result = await run('git', [...base, ...args], { cwd: dir, timeoutMs: 120_000 })
    if (result.code !== 0) throw new Error(`Git failed: ${result.stderr.trim() || result.stdout.trim()}`)
    return result.stdout
  }

  async ensure(projectId: string, dir: string): Promise<void> {
    const gitDir = this.gitDir(projectId)
    if (!existsSync(join(gitDir, 'HEAD'))) {
      mkdirSync(gitDir, { recursive: true })
      const result = await run('git', ['init', '--bare', '--quiet', '--initial-branch=main', gitDir])
      if (result.code !== 0) throw new Error(`Could not start project history: ${result.stderr}`)
      await this.git(projectId, dir, ['config', 'core.bare', 'false'])
    }
    mkdirSync(join(gitDir, 'info'), { recursive: true })
    writeFileSync(join(gitDir, 'info', 'exclude'), EXCLUDE)
  }

  async head(projectId: string, dir: string): Promise<string | null> {
    try { return (await this.git(projectId, dir, ['rev-parse', '--verify', 'HEAD'])).trim() } catch { return null }
  }

  /** Commit the current state. Returns the commit that represents it (new or existing). */
  async save(projectId: string, dir: string, label: string): Promise<string> {
    await this.ensure(projectId, dir)
    await this.git(projectId, dir, ['add', '--all'])
    const head = await this.head(projectId, dir)
    const dirty = (await this.git(projectId, dir, ['status', '--porcelain'])).trim()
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

  async changes(projectId: string, dir: string, from: string, to: string): Promise<{ path: string; change: string }[]> {
    if (from === to) return []
    const names: Record<string, string> = { A: 'added', M: 'modified', D: 'deleted' }
    const out = await this.git(projectId, dir, ['diff', '--name-status', '--no-renames', from, to])
    return out.trim().split('\n').filter(Boolean).map((line) => {
      const [code, path] = line.split('\t')
      return { path, change: names[code] ?? 'changed' }
    })
  }
}
