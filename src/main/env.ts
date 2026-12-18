import { app } from 'electron'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, parse } from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * Where Made Studio keeps its own files. Kept on the drive the app is installed on (not C: by default),
 * because render caches and temp files can be large.
 */
export const appRoot = app.getAppPath()
export const dataDir =
  process.env.MADE_STUDIO_DATA_DIR || join(parse(appRoot).root, 'Made Studio Data')
export const dirs = {
  logs: join(dataDir, 'logs'),
  temp: join(dataDir, 'temp'),
  cache: join(dataDir, 'cache'),
  frames: join(dataDir, 'cache', 'frames'),
  bin: join(dataDir, 'bin'),
  backups: join(dataDir, 'backups'),
  /** Deleted business records' files, kept for 30 days (W5). */
  deleted: join(dataDir, 'deleted'),
  chromium: join(dataDir, 'chromium'),
  /** One sign-in folder per editor (CLAUDE_CONFIG_DIR / CODEX_HOME). */
  editors: join(dataDir, 'editors'),
  templates: join(dataDir, 'library', 'templates'),
  components: join(dataDir, 'library', 'components'),
  /** Animations learnt from examples: parts, their examples and the references they came from. */
  parts: join(dataDir, 'library', 'parts'),
  /** Thumbnails and preview copies for portfolio pieces. */
  portfolio: join(dataDir, 'portfolio'),
  /** Example videos and images that teach the editors each saved style. */
  styles: join(dataDir, 'styles'),
  /** Empty working folder for one-off editor questions (no project files in reach). */
  ask: join(dataDir, 'cache', 'ask')
}
for (const dir of Object.values(dirs)) mkdirSync(dir, { recursive: true })
app.setPath('userData', dirs.chromium)

export const defaultRoot = process.env.MADE_STUDIO_PROJECTS_ROOT || join(parse(appRoot).root, 'Made Studio Projects')

export const hyperframesCli = join(appRoot, 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs')
/** Node options for every HyperFrames run: wait for files a virus scanner holds for a moment. */
export const hyperframesNodeArgs = ['--import', pathToFileURL(join(appRoot, 'resources', 'retry-locks.mjs')).href]
export const gsapFile = join(appRoot, 'node_modules', 'gsap', 'dist', 'gsap.min.js')
/** The fonts videos can use: see src/shared/fonts.ts. */
export const fontsDir = join(appRoot, 'resources', 'fonts')
export const hyperframesSkills = join(appRoot, 'node_modules', 'hyperframes', 'dist', 'skills')

export function log(level: 'info' | 'error', message: string, detail?: unknown): void {
  const extra = detail instanceof Error ? detail.stack : detail ? JSON.stringify(detail) : ''
  const line = `${new Date().toISOString()} ${level.toUpperCase()} ${message} ${extra ?? ''}\n`
  try {
    appendFileSync(join(dirs.logs, `studio-${new Date().toISOString().slice(0, 10)}.log`), line)
  } catch {
    /* logging must never crash the app */
  }
  if (level === 'error') console.error(line)
}

/** `hyperframes` on PATH for agent processes, pointing at the pinned local CLI. */
export function writeShims(node: string): void {
  writeFileSync(join(dirs.bin, 'hyperframes.cmd'), `@echo off\r\n"${node}" ${hyperframesNodeArgs.join(' ').replaceAll('%', '%%')} "${hyperframesCli}" %*\r\n`)
  const posix = (p: string) => p.replaceAll('\\', '/')
  writeFileSync(join(dirs.bin, 'hyperframes'), `#!/bin/sh\nexec "${posix(node)}" ${hyperframesNodeArgs.join(' ')} "${posix(hyperframesCli)}" "$@"\n`, { mode: 0o755 })
  // Claude Code hands its sign-in link to $BROWSER. This writes the link to a file so Made Studio can
  // open it in a private window rather than the default browser: each editor can be a different account.
  writeFileSync(signInOpener, '@echo off\r\n>"%MS_SIGNIN_URL_FILE%" echo %*\r\n')
}
export const signInOpener = join(dirs.bin, 'signin-opener.cmd')
