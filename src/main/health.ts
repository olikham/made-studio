import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { statfs } from 'node:fs/promises'
import { join, parse } from 'node:path'
import type { HealthCheck, Settings } from '@shared/types'
import { claudeStatus, codexStatus } from './agents/detect'
import { dataDir } from './env'
import { hf } from './hyperframes'
import { extractJson, findExecutable, run } from './proc'

async function version(id: string, label: string, program: string, args: string[], fix: string, minimum = 0): Promise<HealthCheck> {
  const file = findExecutable(program)
  if (!file) return { id, label, status: 'fail', detail: 'Not found on PATH', fix }
  try {
    const result = await run(file, args, { timeoutMs: 30_000 })
    const first = (result.stdout || result.stderr).split('\n')[0].trim()
    if (result.code !== 0) return { id, label, status: 'fail', detail: first || 'Failed to start', fix }
    const major = Number(/(\d+)\./.exec(first)?.[1] ?? minimum)
    return major < minimum
      ? { id, label, status: 'fail', detail: `${first} (version ${minimum}+ required)`, fix }
      : { id, label, status: 'ok', detail: first.replace(/ Copyright.*/, ''), fix: null }
  } catch (error) {
    return { id, label, status: 'fail', detail: (error as Error).message, fix }
  }
}

function writable(label: string, id: string, dir: string): HealthCheck {
  try {
    mkdirSync(dir, { recursive: true })
    const probe = join(dir, `.write-test-${process.pid}`)
    writeFileSync(probe, 'ok')
    rmSync(probe)
    return { id, label, status: 'ok', detail: dir, fix: null }
  } catch (error) {
    return { id, label, status: 'fail', detail: (error as Error).message, fix: 'Choose a folder you can write to in Settings.' }
  }
}

async function disk(id: string, label: string, dir: string): Promise<HealthCheck> {
  try {
    const s = await statfs(parse(dir).root)
    const gb = (s.bavail * s.bsize) / 1024 ** 3
    return {
      id, label, detail: `${gb.toFixed(1)} GB free on ${parse(dir).root}`,
      status: gb < 2 ? 'fail' : gb < 15 ? 'warn' : 'ok',
      fix: gb < 15 ? 'Free up space on this drive. Renders, browsers and temporary files need room.' : null
    }
  } catch (error) {
    return { id, label, status: 'warn', detail: (error as Error).message, fix: null }
  }
}

async function hyperframes(): Promise<HealthCheck[]> {
  const result = await hf(['doctor', '--json'], { timeoutMs: 90_000 }).catch(() => null)
  const data = result && extractJson<{ checks: { name: string; ok: boolean; detail: string; hint?: string }[] }>(result.stdout)
  if (!data) return [{ id: 'hyperframes', label: 'HyperFrames', status: 'fail', detail: 'The HyperFrames CLI did not run.', fix: 'Run "npm install" in the Made Studio folder, and check Node.js 22+ is installed.' }]
  const find = (name: string) => data.checks.find((c) => c.name === name)
  const item = (id: string, label: string, name: string, fix: string): HealthCheck => {
    const check = find(name)
    return { id, label, status: check?.ok ? 'ok' : 'fail', detail: check?.detail ?? 'Unknown', fix: check?.ok ? null : fix }
  }
  return [
    item('hyperframes', 'HyperFrames', 'Version', 'Run "npm install" in the Made Studio folder.'),
    item('chrome', 'Render browser', 'Chrome', 'Run "npx hyperframes browser ensure" in the Made Studio folder.')
  ]
}

export async function health(settings: Settings): Promise<HealthCheck[]> {
  const [node, ffmpeg, ffprobe, git, hfChecks, claude, codex, projectsDisk, systemDisk] = await Promise.all([
    version('node', 'Node.js', 'node', ['--version'], 'Install Node.js 22 or newer from nodejs.org.', 22),
    version('ffmpeg', 'FFmpeg', 'ffmpeg', ['-version'], 'Run "winget install Gyan.FFmpeg", then restart Made Studio.'),
    version('ffprobe', 'FFprobe', 'ffprobe', ['-version'], 'FFprobe ships with FFmpeg: "winget install Gyan.FFmpeg".'),
    version('git', 'Git', 'git', ['--version'], 'Run "winget install Git.Git", then restart Made Studio.'),
    hyperframes(),
    claudeStatus(settings),
    codexStatus(settings),
    disk('disk', 'Disk space (projects)', settings.projectsRoot),
    disk('system-disk', 'Disk space (system drive)', process.env.SystemDrive ? `${process.env.SystemDrive}\\` : '/')
  ])
  return [
    ...hfChecks, node, ffmpeg, ffprobe, git,
    { id: 'claude', label: 'Claude Code', status: claude.ok ? 'ok' : 'warn', detail: claude.detail, fix: claude.ok ? null : 'Run "claude auth login" in a terminal.' },
    { id: 'codex', label: 'Codex', status: codex.ok ? 'ok' : 'warn', detail: codex.detail, fix: codex.ok ? null : 'Run "codex login" in a terminal.' },
    writable('Project folder', 'projects', settings.projectsRoot),
    writable('Export folder', 'exports', settings.exportsDir),
    writable('Application data', 'data', dataDir),
    projectsDisk, systemDisk
  ]
}
