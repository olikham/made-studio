import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:net'
import { join, relative, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Finding, FormatId, Timeline, TimelineClip, ValidationReport } from '@shared/types'
import { checkArgs } from '@shared/platform-checks'
import { hyperframesCli, hyperframesNodeArgs, log } from './env'
import { childEnv, extractJson, killTree, nodeBin, run, type RunOptions } from './proc'
import { readParams } from './parameters'
import { houseLint } from '@shared/house-lint'
import { parseReview } from '@shared/review'

const running = new Set<ChildProcess>()
let closing = false
export function hf(args: string[], options: RunOptions = {}) {
  if (closing) return Promise.reject(new Error('Made Studio is closing.'))
  let child: ChildProcess | null = null
  return run(nodeBin(), [...hyperframesNodeArgs, hyperframesCli, ...args], { timeoutMs: 240_000, ...options, onSpawn: (c) => { child = c; running.add(c); options.onSpawn?.(c) } }).finally(() => { if (child) running.delete(child) })
}
/** For when the app closes: one still at work would leave its background checker running for minutes afterwards. */
export async function stopHyperframes(): Promise<void> {
  closing = true
  const ended = [...running].map((c) => new Promise<void>((done) => { c.once('close', () => done()); killTree(c) }))
  await Promise.race([Promise.all(ended), new Promise((r) => setTimeout(r, 2000))])
}

const lastLines = (text: string) => text.trim().split('\n').slice(-6).join('\n')

interface RawRow {
  id: string; label: string | null; kind: string; trackKind: string; absStart: number; absEnd: number
  file: string; trackIndex: number; src: string | null; ref: string | null; children?: RawRow[]; warnings?: unknown[]
  elementId?: string | null; start?: number; host?: string | null
}

/** A scene host's `children` are often only summaries ({ kind, index }), not rows with times; those are left out. */
const isRow = (r: Partial<RawRow>): r is RawRow => typeof r.absStart === 'number' && typeof r.absEnd === 'number' && !!(r.id || r.ref)

export function parseTimeline(raw: { timeline?: { duration: number; tracks: { kind: string; rows: RawRow[] }[] } }): Timeline {
  if (!raw.timeline) throw new Error('HyperFrames returned no timeline.')
  // Hosts of caption scenes (W1): the cues inside them belong in the captions lane, not among the graphics.
  const captionHosts = new Map<string, number>()
  for (const track of raw.timeline.tracks) for (const row of track.rows) if ((row.trackKind || track.kind) === 'captions' && row.id) captionHosts.set(row.id, row.trackIndex)
  const moved: TimelineClip[] = []
  const tracks = {
    duration: raw.timeline.duration,
    tracks: raw.timeline.tracks.map((track) => {
      const clips: TimelineClip[] = []
      const walk = (rows: RawRow[], nested: boolean) => {
        for (const row of rows) {
          if (!isRow(row)) continue
          const host = row.host && captionHosts.has(row.host) && track.kind !== 'captions' ? captionHosts.get(row.host)! : null
          ;(host !== null ? moved : clips).push({
            id: `${row.file}${row.ref ?? row.id}@${row.absStart}`,
            label: row.label || row.id || row.kind,
            tag: row.kind,
            kind: host !== null ? 'captions' : row.trackKind || track.kind,
            start: row.absStart,
            end: row.absEnd,
            file: row.file,
            trackIndex: host ?? row.trackIndex,
            src: row.src,
            ref: row.ref,
            nested: nested || host !== null,
            warnings: (row.warnings ?? []).map((w) => (typeof w === 'string' ? w : JSON.stringify(w))),
            elementId: row.elementId ?? null,
            localStart: typeof row.start === 'number' ? row.start : row.absStart,
            editable: false
          })
          if (row.children?.length) walk(row.children, true)
        }
      }
      walk(track.rows, false)
      return { kind: track.kind, clips }
    })
  }
  if (moved.length) {
    const target = tracks.tracks.find((t) => t.kind === 'captions')
    target?.clips.push(...moved)
  }
  return tracks
}

export async function timeline(dir: string): Promise<Timeline> {
  const result = await hf(['timeline', dir, '--json'], { timeoutMs: 60_000 })
  const data = extractJson<Parameters<typeof parseTimeline>[0]>(result.stdout)
  if (!data?.timeline) throw new Error(lastLines(result.stderr || result.stdout) || 'Could not read the timeline.')
  return markEditable(parseTimeline(data), new Set(readParams(dir).map((p) => p.key)))
}

/** Pure: a clip can be moved and trimmed when both of its timing attributes are rewritable parameters. */
export function markEditable(t: Timeline, keys: Set<string>): Timeline {
  for (const track of t.tracks) {
    for (const clip of track.clips) {
      const base = clip.elementId ? `${clip.file}|time:${clip.elementId}` : null
      clip.editable = !!base && keys.has(`${base}:start`) && keys.has(`${base}:duration`)
    }
  }
  return t
}

const CATEGORIES = ['lint', 'runtime', 'layout', 'motion', 'contrast', 'craft', 'audio'] as const

export function parseCheck(data: Record<string, unknown>): ValidationReport {
  const findings: Finding[] = []
  for (const category of CATEGORIES) {
    const section = data[category] as { findings?: Record<string, unknown>[] } | undefined
    for (const f of section?.findings ?? []) {
      findings.push({
        severity: f.severity === 'error' ? 'error' : f.severity === 'warning' ? 'warning' : 'info',
        category,
        code: String(f.code ?? ''),
        message: String(f.message ?? f.code ?? 'Problem found'),
        time: typeof f.time === 'number' ? f.time : null,
        selector: typeof f.selector === 'string' ? f.selector : null,
        file: typeof f.file === 'string' ? f.file : typeof f.sourceFile === 'string' ? f.sourceFile : null,
        fix: typeof f.fixHint === 'string' ? f.fixHint : typeof f.fix === 'string' ? f.fix : null
      })
    }
  }
  const errorCount = findings.filter((f) => f.severity === 'error').length
  return {
    ok: data.ok === true && errorCount === 0,
    errorCount,
    warningCount: findings.filter((f) => f.severity === 'warning').length,
    findings,
    ranAt: new Date().toISOString(),
    failure: null
  }
}

/** Adds the house quality bar (src/shared/house-lint.ts) to a check report. */
export function withHouseLint(dir: string, report: ValidationReport): ValidationReport {
  let html: string
  try { html = readFileSync(join(dir, 'index.html'), 'utf8') } catch { return report }
  const house = houseLint(html)
  if (!house.length) return report
  const findings = [...report.findings, ...house]
  const errorCount = findings.filter((f) => f.severity === 'error').length
  return { ...report, findings, errorCount, warningCount: findings.filter((f) => f.severity === 'warning').length, ok: report.ok && errorCount === 0 }
}

export async function validate(dir: string, platform: FormatId): Promise<ValidationReport> {
  const result = await hf(['check', dir, '--json', '--no-cache', ...checkArgs(platform)], { timeoutMs: 360_000 })
  const data = extractJson<Record<string, unknown>>(result.stdout)
  if (data && ('lint' in data || 'ok' in data)) {
    const report = parseCheck(data)
    if (!report.ok && !report.errorCount) report.failure = String(data.error ?? lastLines(result.stderr))
    return withHouseLint(dir, report)
  }
  return {
    ok: false, errorCount: 0, warningCount: 0, findings: [], ranAt: new Date().toISOString(),
    failure: result.timedOut ? 'Validation timed out.' : lastLines(result.stderr || result.stdout) || 'Validation could not run.'
  }
}

export async function snapshot(dir: string, time: number): Promise<string> {
  const relOut = join('.studio', 'frames', randomUUID().slice(0, 8))
  const out = join(dir, relOut)
  mkdirSync(out, { recursive: true })
  const result = await hf(['snapshot', dir, '--at', time.toFixed(3), '--no-end', '--output', out], { timeoutMs: 180_000 })
  const frame = readdirSync(out).find((f) => f.endsWith('.png') && !f.includes('sheet'))
  if (!frame) {
    rmSync(out, { recursive: true, force: true })
    throw new Error(`Could not capture the frame. ${lastLines(result.stderr || result.stdout)}`)
  }
  return relative(dir, join(out, frame)).replaceAll('\\', '/')
}

/** Stills at exact times in one call, project-relative, in time order. */
export async function framesAt(dir: string, times: number[]): Promise<string[]> {
  if (!times.length) return []
  const relOut = join('.studio', 'frames', `request-${randomUUID().slice(0, 8)}`)
  const out = join(dir, relOut)
  mkdirSync(out, { recursive: true })
  await hf(['snapshot', dir, '--at', times.map((t) => t.toFixed(3)).join(','), '--no-end', '--output', out], { timeoutMs: 180_000 })
  return readdirSync(out).filter((f) => f.endsWith('.png') && !f.includes('sheet')).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((f) => relative(dir, join(out, f)).replaceAll('\\', '/'))
}

/** Review frames kept on disk: those of the newest editor runs. Older runs show that their frames were cleared. */
export const REVIEWS_KEPT = 30

/** Delete the review folders of all but the `keep` newest runs, never the one in progress. */
export function pruneReviews(dir: string, keep: number, current: string): void {
  const root = join(dir, '.studio', 'review')
  let folders: { name: string; time: number }[]
  try {
    folders = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== current)
      .map((d) => ({ name: d.name, time: statSync(join(root, d.name)).mtimeMs }))
  } catch { return }
  for (const old of folders.sort((a, b) => b.time - a.time).slice(keep)) {
    try { rmSync(join(root, old.name), { recursive: true, force: true }) } catch (error) { log('error', 'prune review frames', error) }
  }
}

/** The review set (`snapshot --review`) for one round of an edit, as project-relative contact sheets. */
export async function reviewSnapshot(dir: string, sessionId: string, round: number): Promise<{ images: string[]; error: string | null }> {
  if (round === 1) pruneReviews(dir, REVIEWS_KEPT, sessionId)
  const out = join(dir, '.studio', 'review', sessionId, String(round))
  mkdirSync(out, { recursive: true })
  const result = await hf(['snapshot', dir, '--review', '--json', '--output', out], { timeoutMs: 300_000 })
  const parsed = parseReview(extractJson(result.stdout), dir)
  if (parsed.error && !extractJson(result.stdout)) parsed.error = result.timedOut ? 'Taking the review frames timed out.' : lastLines(result.stderr || result.stdout) || parsed.error
  return parsed
}

interface Server { child: ChildProcess; url: Promise<{ playerUrl: string; studioUrl: string }>; used: number }

const freePort = () =>
  new Promise<number>((done, fail) => {
    const server = createServer()
    server.on('error', fail)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      server.close(() => (typeof address === 'object' && address ? done(address.port) : fail(new Error('No free port'))))
    })
  })

/** One loopback-only `hyperframes preview` server per open project, at most two at a time. */
export class PreviewServers {
  private servers = new Map<string, Server>()
  /** Origins of the servers this app started, which its own window is allowed to frame. */
  private origins = new Map<string, string>()
  owns(url: string): boolean {
    const origin = new URL(url).origin
    return [...this.origins.values()].includes(origin)
  }

  async start(dir: string): Promise<{ playerUrl: string; studioUrl: string }> {
    const key = resolve(dir).toLowerCase()
    const existing = this.servers.get(key)
    if (existing && existing.child.exitCode === null) {
      existing.used = Date.now()
      return existing.url
    }
    while (this.servers.size >= 2) {
      const [oldest] = [...this.servers.entries()].sort((a, b) => a[1].used - b[1].used)
      this.stop(oldest[0])
    }
    const port = await freePort()
    const child = spawn(nodeBin(), [...hyperframesNodeArgs, hyperframesCli, 'preview', dir, '--no-open', '--foreground', '--force-new', '--port', String(port)], {
      cwd: dir, env: childEnv(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
    })
    let output = ''
    const keep = (chunk: Buffer) => (output = (output + chunk.toString()).slice(-4000))
    child.stdout.on('data', keep)
    child.stderr.on('data', keep)
    child.on('error', (error) => log('error', 'preview server', error))
    const url = this.ready(child, dir, () => output)
    this.servers.set(key, { child, url, used: Date.now() })
    url.catch(() => this.stop(key))
    return url
  }

  private async ready(child: ChildProcess, dir: string, output: () => string) {
    const deadline = Date.now() + 60_000
    while (Date.now() < deadline) {
      if (child.exitCode !== null) break
      // The server may move to another port; trust what it prints.
      const base = /Server\s+(http:\/\/(?:localhost|127\.0\.0\.1):\d+)/.exec(output())?.[1]?.replace('localhost', '127.0.0.1')
      if (base) {
        try {
          this.origins.set(resolve(dir).toLowerCase(), new URL(base).origin)
          const response = await fetch(`${base}/api/projects`, { signal: AbortSignal.timeout(3000) })
          const data = (await response.json()) as { projects: { id: string; dir: string }[] }
          const project = data.projects.find((p) => resolve(p.dir).toLowerCase() === resolve(dir).toLowerCase())
          if (project) {
            const id = encodeURIComponent(project.id)
            return { playerUrl: `${base}/api/projects/${id}/preview`, studioUrl: `${base}/#project/${id}` }
          }
        } catch { /* still starting */ }
      }
      await new Promise((r) => setTimeout(r, 250))
    }
    throw new Error(`The HyperFrames preview did not start. ${lastLines(output())}`)
  }

  stop(key: string): void {
    const server = this.servers.get(key.toLowerCase())
    if (!server) return
    this.servers.delete(key.toLowerCase())
    this.origins.delete(key.toLowerCase())
    killTree(server.child)
  }
  stopFor(dir: string): void { this.stop(resolve(dir)) }
  stopAll(): void { for (const key of [...this.servers.keys()]) this.stop(key) }
}

/**
 * Pure: the warm-check daemons that are ours to stop. HyperFrames starts one, detached, after each check so
 * the next check is fast; it lives on after Made Studio quits. Ours run this install's warmCheck.js on one
 * of our project folders, so other copies of the app (and other tools) are left alone.
 */
export function ownWarmChecks(processes: { ProcessId: number; CommandLine: string | null }[], warmScript: string, projectDirs: string[]): number[] {
  const script = warmScript.toLowerCase()
  const dirs = projectDirs.filter(Boolean).map((d) => d.toLowerCase().replace(/[\\/]+$/, ''))
  return processes.filter((p) => {
    const cmd = (p.CommandLine ?? '').toLowerCase()
    return cmd.includes(script) && dirs.some((d) => cmd.includes(`"${d}"`) || cmd.includes(` ${d} `) || cmd.endsWith(` ${d}`) || cmd.includes(`${d}\\`) || cmd.includes(`${d}/`))
  }).map((p) => p.ProcessId)
}

/** On quit: stop our warm-check daemons (and their browsers). Windows only; a few seconds at most. */
export async function stopWarmChecks(projectDirs: string[]): Promise<number> {
  if (process.platform !== 'win32' || !projectDirs.length) return 0
  const query = "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*warmCheck.js*' } | Select-Object ProcessId, CommandLine | ConvertTo-Json -Compress"
  const result = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', query], { timeoutMs: 5_000 }).catch(() => null)
  if (!result?.stdout.trim()) return 0
  let list: { ProcessId: number; CommandLine: string | null }[]
  try { const parsed = JSON.parse(result.stdout); list = Array.isArray(parsed) ? parsed : [parsed] } catch { return 0 }
  const warmScript = join(resolve(hyperframesCli, '..', '..'), 'dist', 'warmCheck.js')
  const pids = ownWarmChecks(list, warmScript, projectDirs)
  await Promise.all(pids.map((pid) => run('taskkill', ['/pid', String(pid), '/T', '/F'], { timeoutMs: 3_000 }).catch(() => null)))
  return pids.length
}
