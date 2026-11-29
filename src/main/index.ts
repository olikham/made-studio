import { createReadStream, statSync } from 'node:fs'
import { extname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, ipcMain, Menu, Notification, protocol, session, shell } from 'electron'
import { ZodError } from 'zod'
import type { Channel } from '@shared/types'
import { Database } from './db'
import { dataDir, dirs, log, writeShims } from './env'
import { createHandlers, createServices, type Services } from './ipc'
import { isInside } from './paths'
import { nodeBin } from './proc'

const __dir = import.meta.dirname

protocol.registerSchemesAsPrivileged([
  { scheme: 'msmedia', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }
])
// The preview player is driven from our own buttons, which Chromium does not count as a gesture in its frame.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

const MIME: Record<string, string> = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac', '.ogg': 'audio/ogg',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.avif': 'image/avif'
}

/** Serves media from managed folders only, with range support so video can seek. */
function serveMedia(services: Services) {
  protocol.handle('msmedia', (request) => {
    const path = new URL(request.url).searchParams.get('p') ?? ''
    const type = MIME[extname(path).toLowerCase()]
    const roots = [dirs.cache, ...services.projects.list().map((p) => p.dir), services.settings.get().exportsDir]
    if (!type || !roots.some((root) => isInside(root, path))) return new Response('Forbidden', { status: 403, headers: { 'Access-Control-Allow-Origin': '*' } })
    let size: number
    try { size = statSync(path).size } catch { return new Response('Not found', { status: 404 }) }
    const range = /bytes=(\d*)-(\d*)/.exec(request.headers.get('range') ?? '')
    let start = 0
    let end = size - 1
    if (range) {
      if (range[1]) { start = Number(range[1]); if (range[2]) end = Math.min(Number(range[2]), end) }
      else start = Math.max(0, size - Number(range[2]))
      if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
    }
    const body = Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream
    return new Response(body, {
      status: range ? 206 : 200,
      headers: {
        'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1),
        'Access-Control-Allow-Origin': '*',
        ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {})
      }
    })
  })
}

/**
 * The HyperFrames preview server treats every other origin as hostile: it refuses framing and serves
 * a sandboxed page with no timeline. Made Studio starts these servers itself and is their only
 * intended host, so for them alone (loopback origins this process spawned) we
 *  1. mark the frames our own window creates as first-party, and
 *  2. add our window's origin to `frame-ancestors`.
 * The composition stays in a frame on a different origin, with no access to the app or its bridge.
 */
function hostPreviewFrames(services: Services) {
  const parent = process.env.ELECTRON_RENDERER_URL ? new URL(process.env.ELECTRON_RENDERER_URL).origin : 'file:'
  const filter = { urls: ['http://127.0.0.1/*'] }
  session.defaultSession.webRequest.onBeforeSendHeaders(filter, (details, done) => {
    const headers = details.requestHeaders
    const ours = details.resourceType === 'subFrame' && !!window && details.frame?.parent === window.webContents.mainFrame
    if (ours && services.previews.owns(details.url)) headers['Sec-Fetch-Site'] = 'same-origin'
    done({ requestHeaders: headers })
  })
  session.defaultSession.webRequest.onHeadersReceived(filter, (details, done) => {
    const headers = details.responseHeaders ?? {}
    if (services.previews.owns(details.url)) {
      for (const name of Object.keys(headers)) {
        if (name.toLowerCase() === 'content-security-policy') {
          headers[name] = headers[name].map((v) => v.replace("frame-ancestors 'self'", `frame-ancestors 'self' ${parent}`))
        }
      }
    }
    done({ responseHeaders: headers })
  })
}
let window: BrowserWindow | null = null

const overlay = (theme: 'dark' | 'light') => ({
  color: theme === 'dark' ? '#0c0d0f' : '#eceef0', symbolColor: theme === 'dark' ? '#a5a8ad' : '#43464c', height: 39
})

function createWindow(theme: 'dark' | 'light') {
  window = new BrowserWindow({
    width: 1560, height: 960, minWidth: 1100, minHeight: 680,
    show: false,
    backgroundColor: theme === 'dark' ? '#101113' : '#f4f5f6',
    title: 'Made Studio',
    titleBarStyle: 'hidden',
    titleBarOverlay: overlay(theme),
    webPreferences: {
      preload: join(__dir, '../preload/index.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true
    }
  })
  const contents = window.webContents
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  contents.on('will-navigate', (event) => event.preventDefault())
  contents.on('render-process-gone', (_e, details) => {
    log('error', 'renderer stopped', details)
    if (details.reason !== 'clean-exit') contents.reload()
  })
  contents.on('console-message', (event) => { if (event.level === 'error') log('error', `renderer: ${event.message}`) })
  window.once('ready-to-show', () => window?.show())
  window.on('closed', () => (window = null))
  const dev = process.env.ELECTRON_RENDERER_URL
  void window.loadURL(dev ?? pathToFileURL(join(__dir, '../renderer/index.html')).href)
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => { window?.restore(); window?.focus() })
  process.on('uncaughtException', (error) => log('error', 'uncaught', error))
  process.on('unhandledRejection', (error) => log('error', 'unhandled rejection', error))

  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null)
    app.setAppUserModelId('com.madebyollie.studio')
    writeShims(nodeBin())
    const db = new Database(join(dataDir, 'made-studio.db'))
    try { db.backup(dirs.backups) } catch (error) { log('error', 'backup', error) }
    const services = createServices(db, () => window, (title, body) => new Notification({ title, body }).show())
    services.agents.recover()
    services.renders.recover()
    serveMedia(services)
    hostPreviewFrames(services)
    session.defaultSession.setPermissionRequestHandler((_c, permission, done) => done(permission === 'fullscreen' || permission === 'clipboard-sanitized-write'))
    const handlers = createHandlers(services, () => window, (theme) => window?.setTitleBarOverlay(overlay(theme))) as Record<string, (input: unknown) => unknown>
    ipcMain.handle('studio:invoke', async (event, channel: Channel, input: unknown) => {
      // Only the application's own top frame may call in; composition iframes cannot.
      if (event.senderFrame !== window?.webContents.mainFrame) return { ok: false, error: 'Blocked' }
      if (!Object.hasOwn(handlers, channel)) return { ok: false, error: `Unknown request: ${channel}` }
      try {
        return { ok: true, value: await handlers[channel](input ?? undefined) }
      } catch (error) {
        const message = error instanceof ZodError ? error.issues.map((i) => i.message).join('. ') : (error as Error).message
        log('error', channel, error)
        return { ok: false, error: message }
      }
    })
    createWindow(services.settings.get().theme)

    let quitting = false
    app.on('before-quit', (event) => {
      if (quitting) return
      event.preventDefault()
      quitting = true
      // Reopening during shutdown must start a fresh copy, not exit silently.
      app.releaseSingleInstanceLock()
      services.renders.stopAll()
      services.previews.stopAll()
      void services.agents.stopAll().finally(() => setTimeout(() => app.quit(), 300))
    })
  })
  app.on('window-all-closed', () => app.quit())
}
