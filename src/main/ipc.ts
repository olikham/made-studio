import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, dialog, shell, type BrowserWindow } from 'electron'
import { z } from 'zod'
import type { Api, Channel, PromptPreset } from '@shared/types'
import { AgentRunner } from './agents/runner'
import { agentInfo } from './agents/detect'
import { Editors } from './agents/editors'
import { Library } from './library'
import { Studio } from './studio'
import { Assets } from './assets'
import { Checkpoints } from './checkpoints'
import type { Database } from './db'
import { appRoot, dataDir } from './env'
import { health } from './health'
import { PreviewServers, snapshot, timeline, validate } from './hyperframes'
import { Locks } from './locks'
import { waveform } from './media'
import { isInside, mediaUrl, within } from './paths'
import { Projects } from './projects'
import { RenderQueue } from './render'
import { SettingsStore } from './settings'

export function createServices(db: Database, window: () => BrowserWindow | null, notify: (title: string, body: string) => void) {
  const send = (event: unknown) => window()?.webContents.send('studio:event', event)
  const settings = new SettingsStore(db)
  const checkpoints = new Checkpoints()
  const projects = new Projects(db, settings, checkpoints)
  const assets = new Assets(db, projects, settings)
  let renders: RenderQueue | null = null
  const locks = new Locks((projectId, busy) => {
    send({ type: 'busy', projectId, busy })
    if (!busy) queueMicrotask(() => renders?.pump())
  })
  renders = new RenderQueue(db, projects, settings, locks, send, (job) => {
    if (settings.get().notifications && job.status !== 'cancelled') {
      notify(job.status === 'completed' ? 'Render complete' : 'Render failed', job.projectName)
    }
  })
  let editors: Editors | null = null
  const agents = new AgentRunner(db, projects, assets, checkpoints, settings, locks, send, () => editors!)
  editors = new Editors(db, settings, send, () => agents.working())
  editors.seed()
  const previews = new PreviewServers()
  const library = new Library()
  const studio = new Studio(db, projects, assets, checkpoints, renders)
  return { db, settings, checkpoints, projects, assets, locks, renders, agents, previews, editors, library, studio }
}
export type Services = ReturnType<typeof createServices>

const id = z.string().uuid()

export function createHandlers(
  s: Services, window: () => BrowserWindow | null, themed: (theme: 'dark' | 'light') => void,
  signInWindow: (url: string, title: string, onClosed: () => void) => BrowserWindow
) {
  const { db, projects, assets, checkpoints, locks, renders, agents, previews, settings, editors, library, studio } = s
  /** Change a project's files with the project locked, then checkpoint the result. */
  const changing = async <T>(projectId: string, label: string, work: () => Promise<T>): Promise<T> => {
    const dir = projects.require(projectId).dir
    const release = locks.acquire(projectId, 'checkpoint')
    try {
      const result = await work()
      await checkpoints.save(projectId, dir, label)
      return result
    } finally {
      release()
      window()?.webContents.send('studio:event', { type: 'project-changed', projectId })
    }
  }

  /** Only paths Made Studio manages may be opened from the interface. */
  const managed = (path: string) => {
    const config = settings.get()
    const roots = [config.projectsRoot, config.exportsDir, dataDir, config.libraryDir, ...projects.list().map((p) => p.dir)].filter(Boolean)
    if (!roots.some((root) => isInside(root, path)) || !existsSync(path)) throw new Error('That location is not available.')
    return path
  }
  const send = (event: unknown) => window()?.webContents.send('studio:event', event)
  const pick = async (title: string, properties: ('openFile' | 'openDirectory' | 'multiSelections')[]) => {
    const win = window()!
    const result = await dialog.showOpenDialog(win, { title, properties })
    return result.canceled ? [] : result.filePaths
  }

  const handlers: { [C in Channel]: (input: Api[C][0]) => Api[C][1] | Promise<Api[C][1]> } = {
    'app.info': () => ({
      version: app.getVersion(), electron: process.versions.electron, dataDir,
      hyperframes: (JSON.parse(readFileSync(join(appRoot, 'node_modules', 'hyperframes', 'package.json'), 'utf8')) as { version: string }).version
    }),
    'app.health': () => health(settings.get()),
    'settings.get': () => settings.get(),
    'settings.set': (patch) => {
      const next = settings.set(patch)
      if (patch.theme) themed(next.theme)
      return next
    },
    'dialog.folder': async ({ title }) => (await pick(String(title), ['openDirectory']))[0] ?? null,
    'dialog.files': ({ title }) => pick(String(title), ['openFile', 'multiSelections']),
    // openPath is limited to folders so the interface can never launch a program.
    'shell.openPath': async ({ path }) => {
      const target = managed(path)
      if (statSync(target).isDirectory()) await shell.openPath(target)
      else shell.showItemInFolder(target)
    },
    'shell.reveal': ({ path }) => shell.showItemInFolder(managed(path)),
    'dashboard.get': () => ({
      projects: projects.list(),
      renders: renders.list().slice(0, 8),
      sessions: db.all<Api['dashboard.get'][1]['sessions'][number]>('SELECT * FROM sessions ORDER BY startedAt DESC LIMIT 8')
    }),
    'projects.list': () => projects.list(),
    'projects.get': ({ id: pid }) => ({ project: projects.get(pid), busy: locks.get(pid) }),
    'projects.create': async ({ templateId, ...input }) => {
      if (!templateId) return projects.create(input)
      // A template fixes the canvas: its compositions are built for that size and length.
      const t = library.getTemplate(id.parse(templateId))
      const project = await projects.create({ ...input, width: t.width, height: t.height, fps: t.fps, duration: t.duration, platform: t.platform },
        (dir) => library.applyTemplate(t.id, dir))
      await assets.rescan(project.id).catch(() => null)
      return project
    },
    // Import validates that the folder really is a HyperFrames composition and never overwrites its files.
    'projects.import': ({ dir }) => projects.import(dir),
    'projects.update': ({ id: pid, patch }) => projects.update(id.parse(pid), patch),
    'projects.duplicate': ({ id: pid }) => projects.duplicate(pid),
    'projects.remove': async ({ id: pid, deleteFiles }) => {
      const project = projects.get(pid)
      const release = locks.acquire(pid, 'checkpoint')
      try {
        previews.stopFor(project.dir)
        if (deleteFiles && existsSync(project.dir)) await shell.trashItem(project.dir)
        projects.forget(pid)
      } finally { release() }
    },
    'assets.list': ({ projectId }) => assets.list(projectId, true),
    'assets.import': async ({ projectId, paths }) => {
      const release = locks.acquire(projectId, 'checkpoint')
      try { return await assets.import(projectId, z.array(z.string()).max(500).parse(paths)) } finally { release() }
    },
    'assets.update': ({ id: aid, ...patch }) => assets.update(aid, patch),
    'assets.remove': async ({ id: aid }) => {
      const { projectId, path } = assets.locate(aid)
      const release = locks.acquire(projectId, 'checkpoint')
      try {
        if (existsSync(path)) await shell.trashItem(path)
        assets.forget(aid)
      } finally { release() }
    },
    'assets.peaks': ({ projectId, src }) => waveform(within(projects.require(projectId).dir, decodeURIComponent(src))),
    'preview.start': ({ projectId }) => previews.start(projects.require(projectId).dir),
    'timeline.get': ({ projectId }) => timeline(projects.require(projectId).dir),
    'validate.run': async ({ projectId }) => studio.recordValidation(projectId, await validate(projects.require(projectId).dir)),
    'frames.capture': async ({ projectId, time }) => {
      const dir = projects.require(projectId).dir
      const relPath = await snapshot(dir, z.number().min(0).parse(time))
      return { relPath, url: mediaUrl(join(dir, relPath)) }
    },
    'frames.save': ({ projectId, dataUrl }) => {
      const dir = projects.require(projectId).dir
      const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl)
      if (!match || match[1].length > 30_000_000) throw new Error('The annotated frame could not be saved.')
      const relPath = `.studio/frames/annotated-${randomUUID().slice(0, 8)}.png`
      mkdirSync(join(dir, '.studio', 'frames'), { recursive: true })
      writeFileSync(join(dir, relPath), Buffer.from(match[1], 'base64'))
      return { relPath, url: mediaUrl(join(dir, relPath)) }
    },
    'checkpoints.list': ({ projectId }) => checkpoints.list(projectId, projects.require(projectId).dir),
    'checkpoints.create': async ({ projectId, label }) => {
      const dir = projects.require(projectId).dir
      const release = locks.acquire(projectId, 'checkpoint')
      try {
        await checkpoints.save(projectId, dir, label)
        return (await checkpoints.list(projectId, dir))[0] ?? null
      } finally { release() }
    },
    'checkpoints.restore': async ({ projectId, sha }) => {
      const dir = projects.require(projectId).dir
      const release = locks.acquire(projectId, 'checkpoint')
      try { await checkpoints.restore(projectId, dir, sha) } finally {
        release()
        send({ type: 'project-changed', projectId })
      }
    },
    'markers.list': ({ projectId }) => db.all<Api['markers.list'][1][number]>('SELECT * FROM markers WHERE projectId = ? ORDER BY time', projectId),
    'markers.add': ({ projectId, time, label }) => {
      const marker = { id: randomUUID(), projectId, time: z.number().min(0).parse(time), label: String(label).slice(0, 120) }
      db.run('INSERT INTO markers(id, projectId, time, label) VALUES(?,?,?,?)', marker.id, projectId, marker.time, marker.label)
      return marker
    },
    'markers.remove': ({ id: mid }) => db.run('DELETE FROM markers WHERE id = ?', mid),
    'agents.info': () => agentInfo(settings.get()),
    'agent.send': (request) => agents.start(request),
    'agent.stop': ({ projectId }) => agents.stop(projectId),
    'agent.history': ({ projectId }) => agents.history(projectId),
    'agent.handoff': (request) => agents.handoff(request),
    'agent.allow': ({ projectId, rule }) => agents.allow(projectId, rule),
    'presets.list': () => db.all<PromptPreset>('SELECT * FROM presets ORDER BY title'),
    'presets.save': ({ title, text }) => {
      const preset = { id: randomUUID(), title: z.string().trim().min(1).max(80).parse(title), text: z.string().trim().min(1).max(4000).parse(text) }
      db.run('INSERT INTO presets(id, title, text) VALUES(?,?,?)', preset.id, preset.title, preset.text)
      return preset
    },
    'presets.remove': ({ id: pid }) => db.run('DELETE FROM presets WHERE id = ?', pid),
    'render.enqueue': ({ projectId, settings: s2 }) => renders.enqueue(projectId, s2),
    'render.list': () => renders.list(),
    'render.cancel': ({ id: rid }) => renders.cancel(rid),
    'render.retry': ({ id: rid }) => renders.retry(rid),
    'render.log': ({ id: rid }) => renders.readLog(rid),
    'render.deliver': ({ id: rid, includeSource }) => renders.deliver(rid, !!includeSource),

    'editors.list': () => editors.list(),
    'editors.create': (input) => editors.create(input),
    'editors.update': ({ id: eid, ...patch }) => editors.update(id.parse(eid), patch),
    'editors.remove': ({ id: eid }) => editors.remove(id.parse(eid)),
    'editors.signIn': ({ id: eid }) => editors.startSignIn(id.parse(eid), signInWindow),
    'editors.signInCancel': ({ id: eid }) => editors.cancel(id.parse(eid)),
    'editors.signInExternal': ({ id: eid }) => editors.external(id.parse(eid), (url) => void shell.openExternal(url)),
    'editors.signOut': ({ id: eid }) => editors.signOut(id.parse(eid)),

    'templates.list': () => library.listTemplates(),
    'templates.save': async ({ projectId, ...input }) => {
      const release = locks.acquire(projectId, 'checkpoint')
      try { return await library.saveTemplate(projects.require(projectId), { ...input, includeMedia: !!input.includeMedia }) } finally { release() }
    },
    'templates.update': ({ id: tid, ...patch }) => library.updateTemplate(tid, patch),
    'templates.remove': ({ id: tid }) => library.removeTemplate(tid),
    'components.list': () => library.listComponents(),
    'components.files': ({ projectId }) => library.compositionFiles(projects.require(projectId)),
    'components.save': ({ projectId, ...input }) => library.saveComponent(projects.require(projectId), input),
    'components.insert': ({ id: cid, projectId }) => changing(projectId, 'Inserted a saved component', async () => {
      const result = library.insertComponent(cid, projects.require(projectId))
      await assets.rescan(projectId)
      return { file: result.file }
    }),
    'components.remove': ({ id: cid }) => library.removeComponent(cid),
    'registry.list': ({ query }) => library.registry(String(query ?? '').slice(0, 120)),
    'registry.add': ({ projectId, name }) => changing(projectId, `Added ${String(name).slice(0, 60)} from the HyperFrames registry`, async () => {
      const result = await library.addFromRegistry(projects.require(projectId), name)
      await assets.rescan(projectId)
      return result
    }),

    'storyboard.get': ({ projectId }) => studio.storyboard(projectId),
    'storyboard.save': ({ projectId, storyboard }) => {
      const release = locks.acquire(projectId, 'checkpoint')
      try { return studio.saveStoryboard(projectId, storyboard) } finally { release() }
    },
    'qa.get': ({ projectId }) => studio.qa(projectId),
    'qa.issue': ({ projectId, id: issue, done }) => studio.setIssue(projectId, issue, !!done),
    'qa.addIssue': ({ projectId, text, time }) => studio.addIssue(projectId, text, time ?? null),
    'qa.manual': ({ projectId, item, status, note }) => studio.setManual(projectId, item, status, note),
    'qa.signOff': async ({ projectId }) => {
      const release = locks.acquire(projectId, 'checkpoint')
      try { return await studio.signOff(projectId) } finally {
        release()
        window()?.webContents.send('studio:event', { type: 'project-changed', projectId })
      }
    },

    'assets.tag': ({ ids, tags }) => assets.setTags(ids, tags),
    'assets.copyTo': async ({ ids, projectId }) => {
      const release = locks.acquire(projectId, 'checkpoint')
      try { return await assets.copyTo(ids, projectId) } finally { release() }
    },
    'assets.rescan': ({ projectId }) => assets.rescan(projectId),
    'assets.library': () => assets.library(),
    'collections.list': () => assets.collections(),
    'collections.create': ({ name }) => assets.createCollection(name),
    'collections.add': ({ id: cid, assetIds }) => assets.addToCollection(id.parse(cid), assetIds),
    'collections.removeItems': ({ id: cid, assetIds }) => assets.removeFromCollection(id.parse(cid), assetIds),
    'collections.remove': ({ id: cid }) => assets.removeCollection(id.parse(cid))
  }
  return handlers
}
