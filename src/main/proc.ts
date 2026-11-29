import { spawn, execFile, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'
import { dirs } from './env'

/** Environment variables that could switch an agent to paid API billing or leak a parent session. */
const BLOCKED_ENV = /^(ANTHROPIC_|OPENAI_|CLAUDE|CODEX_(?!HOME$))/i

export function childEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (!BLOCKED_ENV.test(key) && key !== 'ELECTRON_RUN_AS_NODE') env[key] = value
  }
  const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH'
  env[pathKey] = [dirs.bin, env[pathKey]].filter(Boolean).join(delimiter)
  return {
    ...env,
    TEMP: dirs.temp,
    TMP: dirs.temp,
    HYPERFRAMES_NO_TELEMETRY: '1',
    HYPERFRAMES_SKIP_SKILLS: '1',
    HYPERFRAMES_EXTRACT_CACHE_DIR: dirs.frames,
    NO_COLOR: '1',
    ...extra
  }
}

/** Resolve a program on PATH to a real executable. Never goes through a shell. */
export function findExecutable(name: string): string | null {
  if (isAbsolute(name)) return existsSync(name) ? name : null
  const path = process.env.PATH ?? process.env.Path ?? ''
  const extensions = process.platform === 'win32' ? ['.exe', ''] : ['']
  for (const dir of path.split(delimiter)) {
    for (const ext of extensions) {
      const candidate = join(dir, name + ext)
      if ((ext || process.platform !== 'win32') && existsSync(candidate)) return candidate
    }
  }
  return null
}

export const nodeBin = (): string => findExecutable('node') ?? 'node'

export function killTree(child: ChildProcess): void {
  if (!child.pid || child.exitCode !== null) return
  if (process.platform === 'win32') {
    execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {})
  } else child.kill('SIGKILL')
}

export interface RunOptions {
  cwd?: string
  timeoutMs?: number
  input?: string
  env?: NodeJS.ProcessEnv
  onLine?: (line: string, stream: 'stdout' | 'stderr') => void
  onSpawn?: (child: ChildProcess) => void
}
export interface RunResult { code: number; stdout: string; stderr: string; timedOut: boolean }

/** Run a program with an argument array (no shell), collecting bounded output. */
export function run(file: string, args: string[], options: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      cwd: options.cwd,
      env: options.env ?? childEnv(),
      windowsHide: true,
      shell: false
    })
    const output = { stdout: '', stderr: '' }
    const partial = { stdout: '', stderr: '' }
    let timedOut = false
    const timer = options.timeoutMs
      ? setTimeout(() => { timedOut = true; killTree(child) }, options.timeoutMs)
      : null
    for (const stream of ['stdout', 'stderr'] as const) {
      child[stream].setEncoding('utf8')
      child[stream].on('data', (chunk: string) => {
        output[stream] = (output[stream] + chunk).slice(-8_000_000)
        if (!options.onLine) return
        const lines = (partial[stream] + chunk).split(/\r?\n/)
        partial[stream] = lines.pop() ?? ''
        for (const line of lines) options.onLine(line, stream)
      })
    }
    child.on('error', (error) => { if (timer) clearTimeout(timer); reject(error) })
    child.on('close', (code) => {
      if (timer) clearTimeout(timer)
      for (const stream of ['stdout', 'stderr'] as const) {
        if (partial[stream]) options.onLine?.(partial[stream], stream)
      }
      resolve({ code: code ?? 1, ...output, timedOut })
    })
    child.stdin.on('error', () => {})
    child.stdin.end(options.input ?? '')
    options.onSpawn?.(child)
  })
}

/** HyperFrames prints progress lines before its JSON; take the outermost object. */
export function extractJson<T>(text: string): T | null {
  const start = text.search(/^\{/m)
  const end = text.lastIndexOf('}')
  if (start < 0 || end < start) return null
  try { return JSON.parse(text.slice(start, end + 1)) as T } catch { return null }
}
