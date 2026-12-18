import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, nativeImage, net, shell } from 'electron'
import { z } from 'zod'
import { FORMATS, type Api, type Channel, type FormatId, type PromptPreset } from '@shared/types'
import { AgentRunner } from './agents/runner'
import { agentInfo } from './agents/detect'
import { Editors } from './agents/editors'
import { listBrowsers } from './browsers'
import { Library } from './library'
import { Studio } from './studio'
import { readParams, writeParams } from './parameters'
import { Business } from './business'
import { StyleTrainer } from './style-training'
import { askOn } from './agents/editor-run'
import { COMPOSE_OPS, type ComposeOp } from '@shared/compose'
import { Composer } from './compose/composer'
import { wordSpots } from './compose/spots'
import { Intake } from './parts/intake'
import { measureClip, measured } from './parts/measure'
import { sourceTools } from './parts/source'
import { PartsStore } from './parts/store'
import { realTools } from './parts/tools'
import { PartsTrainer } from './parts/trainer'
import { Asker, applicationPrompt, caseStudyPrompt, hookIdeasPrompt, readCaseStudy, readHookIdeas, leadsPrompt, listingPrompt, mergeListing, outreachPrompt, proposalPrompt, readApplication, readLeads, readProposal, researchPrompt, vocabulary } from './agents/ask'
import { proposalFileName, proposalHtml } from '@shared/proposals'
import { VERSION_ASPECTS, VERSION_INFO, aspectOf } from '@shared/versions'
import { HOOK_NAMES } from '@shared/hooks'
import { HookVariants } from './hooks'
import { bookedHours, landing, typicalHours, weekLoads, type JobSample } from '@shared/capacity'
import { CASE_STUDY_STYLE, caseStudyFileName, caseStudyHtml, caseStudyPage, resultsFor } from '@shared/case-study'
import { RECORDS, canPublish, gbp, type RecordKind } from '@shared/business'
import { invoiceFileName, invoiceHtml } from '@shared/invoice'
import { sheetCsvUrl, sheetHostAllowed } from '@shared/sheets'
import { leadSuggestion } from '@shared/outreach'
import { Assets } from './assets'
import { AssetLibrary } from './asset-library'
import { Checkpoints } from './checkpoints'
import type { Database } from './db'
import { appRoot, dataDir, dirs, log } from './env'
import { beatMap } from './beats'
import { buildAssembly } from './assembly'
import { addCaptionTrack, writeCaptions } from './captions'
import { hasCaptionTrack } from '@shared/caption-track'
import { searchSpoken } from './transcript-search'
import { coverCandidates, saveCover } from './covers'
import { cachedFootage, footageRunning, loggable } from './footage'
import { health } from './health'
import { framesAt, PreviewServers, snapshot, timeline, validate } from './hyperframes'
import { Posters } from './posters'
import { Locks } from './locks'
import { probe, waveform } from './media'
import { isInside, mediaUrl, slugify, within } from './paths'
import { Projects } from './projects'
import { RenderQueue } from './render'
import { Storage } from './storage'
import { SettingsStore } from './settings'
import { houseSkills } from './skills'
import { addReferences, listReferences, removeReference, withFingerprints } from './references'
import { checkInput } from './ipc-input'

export function createServices(db: Database, window: () => BrowserWindow | null, notify: (title: string, body: string) => void) {
  const send = (event: unknown) => window()?.webContents.send('studio:event', event)
  const settings = new SettingsStore(db)
  const checkpoints = new Checkpoints()
  const projects = new Projects(db, settings, checkpoints)
  const assets = new Assets(db, projects, settings)
  const assetLibrary = new AssetLibrary(db, settings, send)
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
  // ChatGPT limits cost nothing to read, so fetch them once the app has settled (Claude's arrive with edits).
  setTimeout(() => {
    for (const row of db.all<{ id: string }>("SELECT id FROM editors WHERE provider = 'codex'")) editors!.checkUsage(row.id).catch(() => null)
  }, 8_000).unref?.()
  const previews = new PreviewServers()
  const library = new Library()
  try { library.seedBundled() } catch (error) { log('error', 'seeding starter templates', error) }
  const studio = new Studio(db, projects, assets, checkpoints, renders)
  const business = new Business(db, projects, settings, library)
  const storage = new Storage(db, projects, renders, checkpoints, settings, locks, (path) => shell.trashItem(path), (dir) => previews.stopFor(dir))
  agents.prepareStyle = (project) => business.prepareStyle(project)
  agents.styleMotion = (project) => business.motionOf(project)
  business.deliveries = () => {
    const live = new Map(projects.list().map((p) => [p.id, p]))
    return renders.all().filter((j) => j.delivered && live.has(j.projectId))
      .map((j) => ({ projectId: j.projectId, name: live.get(j.projectId)!.name, client: live.get(j.projectId)!.client, at: j.deliveredAt ?? j.finishedAt ?? j.createdAt }))
  }
  const asker = new Asker(() => editors!, () => settings.get())
  const ask = (editorId: string) => askOn(editors!, settings.get(), editorId)
  const trainer = new StyleTrainer(business, send, ask)
  const parts = new PartsStore((path) => shell.trashItem(path), () => send({ type: 'parts-changed' }))
  try { parts.seedIncluded() } catch (error) { log('error', 'adding the included animations', error) }
  const partsTrainer = new PartsTrainer(parts, async (editorId, onSpawn) => realTools(await ask(editorId), onSpawn), { done: measured, clip: measureClip }, send)
  const intake = new Intake(parts, ask, sourceTools)
  const composer = new Composer({ projects, parts, checkpoints, locks, send, frames: framesAt, style: (project) => { try { return business.prepareStyle(project) ? readFileSync(join(project.dir, 'studio', 'STYLE.md'), 'utf8') : '' } catch (error) { log('error', 'compose style', error); return '' } }, check: (project) => validate(project.dir, project.platform), tools: async (editorId, onSpawn) => realTools(await ask(editorId), onSpawn) })
  editors.busyWith = (id) => composer.using() === id ? 'making a scene' : partsTrainer.using() === id ? 'learning a part' : trainer.using().includes(id) ? 'training a style' : intake.using().includes(id) ? 'splitting a reference' : null
  /** Carries on with what was running when the app closed. */
  const recoverParts = async () => {
    try { const claude = await editors!.signedIn('claude'); if (claude) parts.adopt(claude.id) } catch (error) { log('error', 'parts editors', error) }
    intake.recover()
    partsTrainer.recover()
    composer.recover()
  }
  const posters = new Posters(() => locks.any())
  const hooks = new HookVariants(projects, checkpoints, agents, locks, (projectId) => studio.storyboard(projectId), send)
  renders.swapVariant = (projectId, dir, name) => hooks.swapIn(projectId, dir, name)
  renders.shapeFor = (projectId, shape) => composer.forRender(projectId, shape)

  agents.onFinished = ({ projectId, editor, status, edited, checked }) => {
    const s = settings.get()
    const project = projects.get(projectId)
    if (s.notifyAgents && status !== 'cancelled' && !window()?.isFocused()) {
      notify(status === 'completed' ? `${editor} finished` : `${editor} stopped with an error`, project.name)
    }
    // Only an edit that passed the check, so a broken composition never fills the queue.
    if (s.automation.draftRender && status === 'completed' && edited && checked === true) {
      const fits = (id: FormatId) => { const f = FORMATS[id]; return id === 'custom' || (f.width === project.width && f.height === project.height) }
      try {
        renders.enqueue(projectId, { preset: fits(project.platform) ? project.platform : 'custom', format: 'mp4', quality: 'draft', fps: project.fps, resolution: 'native', gpu: s.renderGpu })
      } catch (error) { log('error', 'draft render', error) }
    }
  }

  /** Desktop reminders: each due item once a day, while the setting is on. */
  const remind = () => {
    const s = settings.get()
    if (!s.automation.reminders || !s.notifyReminders) return
    const today = new Date().toISOString().slice(0, 10)
    const due = business.reminders(0).filter((r) => r.overdue || r.date === today)
    const fresh = due.filter((r) => s.remindedOn[`${r.kind}:${r.id}`] !== today)
    if (!fresh.length) return
    notify(fresh.length === 1 ? fresh[0].title : `${fresh.length} things need attention today`,
      fresh.length === 1 ? `${fresh[0].detail}${fresh[0].overdue ? ' · overdue' : ''}` : fresh.slice(0, 3).map((r) => r.title).join(', '))
    const kept = Object.fromEntries(Object.entries(s.remindedOn).filter(([, d]) => d === today))
    settings.set({ remindedOn: { ...kept, ...Object.fromEntries(fresh.map((r) => [`${r.kind}:${r.id}`, today])) } })
  }

  return { db, settings, checkpoints, projects, assets, assetLibrary, locks, renders, agents, previews, editors, library, studio, business, storage, asker, trainer, parts, partsTrainer, intake, composer, recoverParts, hooks, posters, remind }
}
export type Services = ReturnType<typeof createServices>

const id = z.string().uuid()

/** The editor the user picked for an action. */
const by = (editorId: unknown): string => z.string({ error: 'Choose an editor first.' }).min(1, 'Choose an editor first.').max(40).parse(editorId)

export function createHandlers(
  s: Services, window: () => BrowserWindow | null, themed: (theme: 'dark' | 'light') => void,
  signInWindow: (url: string, title: string, onClosed: () => void) => BrowserWindow
) {
  const { db, projects, assets, assetLibrary, checkpoints, locks, renders, agents, previews, settings, editors, library, studio, business, storage, asker, trainer, parts, partsTrainer, intake, composer, hooks, posters } = s
  /** Stills and scenes are made in the background. Written a moment after its folder has gone, they would bring the folder back. */
  const leaveAlone = async <T>(projectId: string, work: () => Promise<T>): Promise<T> => {
    if (locks.get(projectId)) return work()
    try { await Promise.all([posters.leave(projectId), composer.leave(projectId)]); return await work() } finally { posters.back(projectId); composer.back(projectId) }
  }
  const kind = z.enum(Object.keys(RECORDS) as [RecordKind, ...RecordKind[]])
  const businessInfo = () => ({ name: settings.get().businessName, website: settings.get().businessWebsite })
  const caseBusiness = () => ({ name: settings.get().businessName, email: settings.get().businessEmail, website: settings.get().businessWebsite })
  /** Asks where to save, then prints the page in a hidden, script-free window in its own session that can load nothing from outside. */
  const savePdf = async (html: string, title: string, defaultPath: string): Promise<string | null> => {
    const result = await dialog.showSaveDialog(window()!, { title, defaultPath, filters: [{ name: 'PDF', extensions: ['pdf'] }] })
    if (result.canceled || !result.filePath) return null
    const printer = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true, partition: 'invoice-print' } })
    try {
      printer.webContents.on('will-navigate', (e) => e.preventDefault())
      printer.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_d, done) => done({ cancel: true }))
      await printer.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
      const pdf = await printer.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } })
      writeFileSync(result.filePath, pdf)
    } finally {
      printer.destroy()
    }
    shell.showItemInFolder(result.filePath)
    return result.filePath
  }
  const backupInfo = () => {
    const files = existsSync(dirs.backups) ? readdirSync(dirs.backups).filter((f) => f.endsWith('.db')).sort() : []
    const latest = files.length ? statSync(join(dirs.backups, files[files.length - 1])).mtime.toISOString() : null
    return { count: files.length, latest, dir: dirs.backups }
  }
  /** Agent and render time per project, kept apart from the hours the user logs. */
  const durations = () => {
    const agentMs = db.all<{ projectId: string; ms: number }>('SELECT projectId, SUM(durationMs) AS ms FROM sessions GROUP BY projectId')
    const renderMs = new Map<string, number>()
    for (const r of renders.list()) {
      if (r.startedAt && r.finishedAt) renderMs.set(r.projectId, (renderMs.get(r.projectId) ?? 0) + Date.parse(r.finishedAt) - Date.parse(r.startedAt))
    }
    const ids = new Set([...agentMs.map((a) => a.projectId), ...renderMs.keys()])
    return [...ids].map((projectId) => ({ projectId, agentMs: agentMs.find((a) => a.projectId === projectId)?.ms ?? 0, renderMs: renderMs.get(projectId) ?? 0 }))
  }
  /** Each platform version's newest finished render with no failed check (W2). */
  const readyVersions = (projectId: string) => projects.list().filter((p) => p.versionOf === projectId).flatMap((p) => {
    const job = renders.all().filter((j) => j.projectId === p.id && !j.settings.shape && j.status === 'completed' && !j.qa.some((q) => q.status === 'fail'))
      .sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''))[0]
    const aspect = aspectOf(p.width, p.height)
    return job ? [{ jobId: job.id, size: aspect ? VERSION_INFO[aspect].slug : `${p.width}x${p.height}` }] : []
  })
  /** Each hook variant's newest finished render with no failed check (W3). */
  const readyHooks = (projectId: string) => HOOK_NAMES.flatMap((name) => {
    const job = renders.all().filter((j) => j.projectId === projectId && j.settings.variant === name && !j.settings.shape && j.status === 'completed' && !j.qa.some((q) => q.status === 'fail'))
      .sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''))[0]
    return job ? [{ jobId: job.id, name }] : []
  })
  /** Measured finished jobs and the work still booked, for the capacity view (W7). */
  const capacity = () => {
    const minutes = new Map<string, number>()
    for (const t of business.list('time')) minutes.set(t.projectId, (minutes.get(t.projectId) ?? 0) + t.minutes)
    const agent = new Map(durations().map((d) => [d.projectId, d.agentMs]))
    const all = projects.list()
    const done = new Set(['delivered', 'approved', 'archived'])
    const samples: JobSample[] = all.filter((p) => done.has(p.status)).map((p) => ({ type: p.type, finishedAt: p.updatedAt, minutes: minutes.get(p.id) ?? 0, agentMs: agent.get(p.id) ?? 0 }))
    const s = settings.get()
    const today = new Date().toISOString().slice(0, 10)
    const booked = bookedHours(all.filter((p) => !done.has(p.status) && p.deadline).map((p) => ({ id: p.id, name: p.name, type: p.type, deadline: p.deadline, loggedMinutes: minutes.get(p.id) ?? 0 })), samples, s.defaultJobHours)
    return { samples, booked, today, weekly: s.weeklyHours, fallback: s.defaultJobHours }
  }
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
    const roots = [config.projectsRoot, config.exportsDir, dataDir, config.libraryDir, config.archiveDir, ...projects.list().map((p) => p.dir)].filter(Boolean)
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
    'app.restart': async () => {
      const working = locks.any() || renders.list().some((r) => r.status === 'queued') || Object.keys(trainer.running()).length > 0
      if (working) {
        const { response } = await dialog.showMessageBox(window()!, {
          type: 'warning', title: 'Made Studio', buttons: ['Restart anyway', 'Not yet'], defaultId: 1, cancelId: 1,
          message: 'Made Studio is still working.',
          detail: 'Restarting stops any edit, render or style training in progress. You can restart when it has finished.'
        })
        if (response !== 0) return
      }
      app.relaunch()
      app.quit()
    },
    'app.backups': () => backupInfo(),
    'app.backupNow': () => { s.db.backup(dirs.backups, settings.get().backupKeep, true); return backupInfo() },
    'settings.get': () => settings.get(),
    'settings.set': (patch) => {
      const { libraryDir: before, businessTools: was } = settings.get()
      const next = settings.set(patch)
      if (next.businessTools && !was) business.resumeBin()
      if (patch.theme) themed(next.theme)
      if (next.libraryDir !== before) void assetLibrary.scan().catch((error) => log('error', 'library scan', error))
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
    'projects.poster': ({ id: pid, make }) => posters.get(projects.require(id.parse(pid)), make === true),
    'projects.create': async ({ templateId, params, compose, ...input }) => {
      if (!templateId) return projects.create(input, compose === true ? async (dir) => composer.begin(dir, input) : undefined, compose === true ? 'Project created' : undefined)
      // A template fixes the canvas: its compositions are built for that size and length.
      const t = library.getTemplate(id.parse(templateId))
      const project = await projects.create({ ...input, width: t.width, height: t.height, fps: t.fps, duration: t.duration, platform: t.platform },
        (dir) => library.applyTemplate(t.id, dir, z.record(z.string(), z.string().max(4000)).optional().parse(params)))
      await assets.rescan(project.id).catch(() => null)
      return project
    },
    // Import validates that the folder really is a HyperFrames composition and never overwrites its files.
    'projects.import': ({ dir }) => projects.import(dir),
    'projects.update': ({ id: pid, patch }) => projects.update(id.parse(pid), patch),
    'projects.duplicate': ({ id: pid }) => projects.duplicate(pid),
    'hooks.state': ({ projectId }) => hooks.state(id.parse(projectId)),
    'hooks.make': ({ projectId, ideas, agent, editorId, model, effort }) => hooks.start({
      projectId: id.parse(projectId), ideas: z.array(z.string().max(600)).max(3).parse(ideas), agent: z.enum(['claude', 'codex', 'manual']).parse(agent),
      editorId: z.string().max(80).parse(editorId), model: z.string().max(120).parse(model ?? ''), effort: z.string().max(40).parse(effort ?? '')
    }),
    'hooks.use': ({ projectId, name }) => hooks.use(id.parse(projectId), z.enum(HOOK_NAMES).parse(name)),
    'ai.hooks': async ({ projectId, editorId }) => {
      const project = projects.require(id.parse(projectId))
      let opening = ''
      try { const first = studio.storyboard(project.id).scenes[0]; if (first) opening = [first.title, first.visuals, first.dialogue].filter(Boolean).join(' · ') } catch { /* no storyboard */ }
      const footage = join(project.dir, 'studio', 'FOOTAGE.md')
      const answer = await asker.ask(hookIdeasPrompt(project, opening, existsSync(footage) ? readFileSync(footage, 'utf8') : ''), { editorId: by(editorId) })
      return { ideas: readHookIdeas(answer.text), editor: answer.editor }
    },
    'projects.version': ({ id: pid, aspect }) => projects.makeVersion(id.parse(pid), z.enum(VERSION_ASPECTS).parse(aspect)),
    'projects.remove': async ({ id: pid, deleteFiles }) => {
      const project = projects.get(pid)
      await leaveAlone(pid, async () => {
      const release = locks.acquire(pid, 'checkpoint')
      try {
        previews.stopFor(project.dir)
        if (deleteFiles && existsSync(project.dir)) await shell.trashItem(project.dir)
        projects.forget(pid)
        posters.forget(pid)
      } finally { release() }
      })
    },
    'assets.list': ({ projectId }) => assets.list(projectId, true),
    'assets.import': async ({ projectId, paths }) => {
      const release = locks.acquire(projectId, 'checkpoint')
      try { return await assets.import(projectId, z.array(z.string()).max(500).parse(paths)) } finally {
        release()
        void agents.logFootage(projectId).catch(() => null)
      }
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
    'beats.get': async ({ projectId }) => {
      const dir = projects.require(projectId).dir
      return beatMap(dir, await timeline(dir).catch(() => null)).catch((error: Error) => { log('error', 'beat map', error); return null })
    },
    'footage.get': ({ projectId }) => {
      const dir = projects.require(projectId).dir
      const list = assets.list(projectId)
      const { logs, film } = cachedFootage(dir, list)
      return { logs, film, running: footageRunning(dir), pending: loggable(dir, list).length - logs.length }
    },
    'footage.log': ({ projectId }) => agents.logFootage(projectId),
    'transcripts.search': ({ query, projectId }) => searchSpoken(
      projects.list(), (p) => cachedFootage(p.dir, assets.list(p.id)).logs, z.string().max(200).parse(query), projectId ?? null),
    'captions.export': async ({ projectId }) => {
      const project = projects.require(projectId)
      return writeCaptions(project.dir, assets.list(projectId), join(project.dir, 'renders'), `${slugify(project.name)}-captions`)
    },
    'captions.burn': async ({ projectId, look }) => {
      const project = projects.require(id.parse(projectId))
      const chosen = z.enum(['clean', 'bold', 'minimal']).parse(look)
      const release = locks.acquire(projectId, 'checkpoint')
      try {
        const before = await checkpoints.save(projectId, project.dir, 'Before captions on the video')
        const result = await addCaptionTrack(project, assets.list(projectId), chosen)
        await checkpoints.save(projectId, project.dir, `Captions on the video: ${result.cues} groups, ${chosen}`)
        return { ...result, before }
      } finally {
        release()
        send({ type: 'project-changed', projectId })
      }
    },
    'assembly.build': async ({ projectId }) => {
      const dir = projects.require(id.parse(projectId)).dir
      const release = locks.acquire(projectId, 'checkpoint')
      try {
        const before = await checkpoints.save(projectId, dir, 'Before rough assembly')
        const result = buildAssembly(dir, assets.list(projectId))
        await checkpoints.save(projectId, dir, `Rough assembly: ${result.clips} pieces, ${result.total.toFixed(1)}s`)
        return { ...result, before }
      } finally {
        release()
        send({ type: 'project-changed', projectId })
      }
    },
    'studio.progress': ({ projectId }) => {
      const dir = projects.require(projectId).dir
      const has = (name: string) => existsSync(join(dir, 'studio', name))
      const qa = studio.qa(projectId)
      let captions = false
      try { captions = hasCaptionTrack(readFileSync(join(dir, 'index.html'), 'utf8')) } catch { /* no index yet */ }
      return { analysis: has('ANALYSIS.md'), direction: has('DIRECTION.md'), storyboard: has('STORYBOARD.md'), reviewed: has('QA.md'), openIssues: qa.issues.filter((i) => !i.done).length, captions }
    },
    'validate.run': async ({ projectId }) => studio.recordValidation(projectId, await validate(projects.require(projectId).dir, projects.require(projectId).platform)),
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
    'checkpoints.list': async ({ projectId }) => { await composer.settled(projectId); return checkpoints.list(projectId, projects.require(projectId).dir) },
    'checkpoints.create': async ({ projectId, label }) => {
      const dir = projects.require(projectId).dir
      const release = locks.acquire(projectId, 'checkpoint')
      try {
        await checkpoints.save(projectId, dir, label)
        return (await checkpoints.list(projectId, dir))[0] ?? null
      } finally { release() }
    },
    'checkpoints.restore': async ({ projectId, sha }) => {
      await composer.settled(projectId)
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
    'skills.list': () => houseSkills(settings.get().houseSkills),
    'references.list': ({ projectId }) => {
      const { dir } = projects.get(id.parse(projectId))
      return withFingerprints(dir, listReferences(dir))
    },
    'references.add': async ({ projectId, paths }) => {
      const project = projects.get(id.parse(projectId))
      const files = paths ? z.array(z.string().max(1000)).max(100).parse(paths) : await pick('Choose references: images or clips of the look you want', ['openFile', 'multiSelections'])
      const refs = await withFingerprints(project.dir, addReferences(project.dir, files))
      agents.studyReferences(project.id)
      return refs
    },
    'references.remove': ({ projectId, name }) => {
      const { dir } = projects.get(id.parse(projectId))
      return withFingerprints(dir, removeReference(dir, z.string().max(260).parse(name)))
    },
    'presets.list': () => db.all<PromptPreset>('SELECT * FROM presets ORDER BY title'),
    'presets.save': ({ title, text }) => {
      const preset = { id: randomUUID(), title: z.string().trim().min(1).max(80).parse(title), text: z.string().trim().min(1).max(4000).parse(text) }
      db.run('INSERT INTO presets(id, title, text) VALUES(?,?,?)', preset.id, preset.title, preset.text)
      return preset
    },
    'presets.remove': ({ id: pid }) => db.run('DELETE FROM presets WHERE id = ?', pid),
    // A composed video's newest length reaches its record a moment after the change.
    'render.enqueue': async ({ projectId, settings: s2 }) => { await composer.settled(projectId); return renders.enqueue(projectId, s2) },
    'render.list': () => renders.list(),
    'render.cancel': ({ id: rid }) => renders.cancel(rid),
    'render.retry': ({ id: rid }) => renders.retry(rid),
    'render.log': ({ id: rid }) => renders.readLog(rid),
    'covers.candidates': async ({ id: rid }) => {
      const job = renders.get(rid)
      if (job.status !== 'completed' || !existsSync(job.output)) throw new Error('Only a completed render has a cover to choose.')
      // The file's own length: the project's stored duration can be out of date after an edit.
      const length = (await probe(job.output).catch(() => null))?.duration ?? projects.require(job.projectId).duration
      const scenes = (() => { try { return studio.storyboard(job.projectId).scenes.map((s) => s.start) } catch { return [] } })()
      return coverCandidates(job.id, job.output, length, scenes)
    },
    'covers.choose': async ({ id: rid, time }) => {
      const job = renders.get(rid)
      if (job.status !== 'completed' || !existsSync(job.output)) throw new Error('Only a completed render has a cover to choose.')
      const { png } = await saveCover(job.output, z.number().finite().min(0).max(24 * 3600).parse(time))
      return renders.setCover(rid, png)
    },
    'review.make': ({ id: rid, zip }) => renders.reviewPage(rid, !!zip),
    'render.deliver': ({ id: rid, includeSource, zip, versions, hooks: withHooks }) => {
      const job = renders.get(rid)
      const project = projects.require(job.projectId)
      return renders.deliver(rid, !!includeSource, {
        zip: !!zip,
        versions: versions ? readyVersions(project.id) : [],
        hooks: withHooks ? readyHooks(project.id) : [],
        captions: (folder) => writeCaptions(project.dir, assets.list(job.projectId), folder),
        closedIssues: () => { try { return studio.qa(job.projectId).issues.filter((i) => i.done) } catch { return [] } }
      })
    },

    'editors.list': () => editors.list(),
    'editors.create': (input) => editors.create(input),
    'editors.update': ({ id: eid, ...patch }) => editors.update(id.parse(eid), patch),
    'editors.remove': ({ id: eid }) => editors.remove(id.parse(eid)),
    'editors.browsers': async () => (await listBrowsers()).map(({ id: bid, name, isDefault }) => ({ id: bid, name, isDefault })),
    'editors.signIn': async ({ id: eid, browser }) => {
      const chosen = browser ? (await listBrowsers()).find((b) => b.id === browser) : null
      if (chosen === undefined) throw new Error('That browser is no longer installed. Choose another one.')
      await editors.startSignIn(id.parse(eid), signInWindow, chosen)
    },
    'editors.signInCancel': ({ id: eid }) => editors.cancel(id.parse(eid)),
    'editors.signInExternal': ({ id: eid }) => editors.external(id.parse(eid), (url) => void shell.openExternal(url)),
    'editors.signOut': ({ id: eid }) => editors.signOut(id.parse(eid)),
    'editors.checkUsage': ({ id: eid }) => editors.checkUsage(id.parse(eid)),

    'templates.list': () => library.listTemplates(),
    'templates.save': async ({ projectId, ...input }) => {
      const release = locks.acquire(projectId, 'checkpoint')
      try { return await library.saveTemplate(projects.require(projectId), { ...input, includeMedia: !!input.includeMedia }) } finally { release() }
    },
    'templates.update': ({ id: tid, ...patch }) => library.updateTemplate(tid, patch),
    'templates.remove': ({ id: tid }) => library.removeTemplate(tid),
    'templates.refreshParams': ({ id: tid }) => library.refreshTemplateParams(tid),
    'timeline.edit': async ({ projectId, file, elementId, start, duration, label }) => {
      const dir = projects.require(projectId).dir
      const seconds = z.number().finite().min(0).max(36_000)
      const base = `${z.string().max(400).parse(file)}|time:${z.string().max(200).parse(elementId)}`
      const format = (n: number) => String(Math.round(n * 1000) / 1000)
      const values: Record<string, string> = {}
      if (start !== undefined) values[`${base}:start`] = format(seconds.parse(start))
      if (duration !== undefined) values[`${base}:duration`] = format(seconds.min(0.01).parse(duration))
      if (!Object.keys(values).length) throw new Error('Nothing to change.')
      const release = locks.acquire(projectId, 'checkpoint')
      try {
        const known = new Set(readParams(dir).map((p) => p.key))
        if (Object.keys(values).some((k) => !known.has(k))) throw new Error('That clip’s timing is no longer a plain value in the file. Reload the timeline.')
        const before = await checkpoints.save(projectId, dir, `Before: ${String(label).slice(0, 100)}`)
        const result = writeParams(dir, values)
        if (result.changed) await checkpoints.save(projectId, dir, String(label).slice(0, 120))
        return { before, changed: result.changed }
      } finally {
        release()
        send({ type: 'project-changed', projectId })
      }
    },
    'params.list': ({ projectId }) => readParams(projects.require(projectId).dir),
    'params.apply': async ({ projectId, values }) => {
      const dir = projects.require(projectId).dir
      const clean = z.record(z.string().max(400), z.string().max(4000)).parse(values)
      const release = locks.acquire(projectId, 'checkpoint')
      try {
        await checkpoints.save(projectId, dir, 'Before changing parameters')
        const result = writeParams(dir, clean)
        if (result.changed) await checkpoints.save(projectId, dir, `Changed ${result.changed} ${result.changed === 1 ? 'parameter' : 'parameters'}`)
        return result
      } finally {
        release()
        send({ type: 'project-changed', projectId })
      }
    },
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
    'qa.clientNotes': ({ projectId, text }) => {
      const state = studio.addClientNotes(id.parse(projectId), text, settings.get().businessTools)
      window()?.webContents.send('studio:event', { type: 'project-changed', projectId })
      return state
    },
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
    'assets.rescan': async ({ projectId }) => {
      const result = await assets.rescan(projectId)
      if (result.added) void agents.logFootage(projectId).catch(() => null)
      return result
    },
    'library.list': () => assetLibrary.list(),
    'library.import': async ({ paths, category }) => {
      const files = paths ?? await pick('Add to the asset library', ['openFile', 'multiSelections'])
      return files.length ? assetLibrary.import(files, category) : { added: 0, skipped: [], ids: [] }
    },
    'library.update': ({ id: lid, ...patch }) => assetLibrary.update(lid, patch),
    'library.tag': ({ ids, tag, on }) => assetLibrary.tag(ids, tag, z.boolean().parse(on)),
    'library.remove': async ({ ids }) => {
      for (const lid of z.array(id).min(1).max(500).parse(ids)) {
        const item = assetLibrary.get(lid)
        if (!item.missing) await shell.trashItem(within(assetLibrary.root(), item.relPath))
        assetLibrary.forget(lid)
      }
    },
    'library.scan': () => assetLibrary.scan(),
    'library.reveal': async ({ id: lid }) => {
      if (lid) shell.showItemInFolder(assetLibrary.path(lid))
      else await shell.openPath(assetLibrary.ensureFolders())
    },
    'library.peaks': ({ id: lid }) => assetLibrary.peaks(lid),
    'library.drag': ({ id: lid }) => {
      const item = assetLibrary.get(lid)
      const thumb = join(dirs.cache, `thumb-${item.fingerprint.slice(0, 32)}.jpg`)
      let icon = existsSync(thumb) ? nativeImage.createFromPath(thumb) : nativeImage.createEmpty()
      if (!icon.isEmpty()) icon = icon.resize({ width: 96 })
      else icon = nativeImage.createFromBitmap(Buffer.alloc(32 * 32 * 4, 0x80), { width: 32, height: 32 })
      window()?.webContents.startDrag({ file: assetLibrary.path(lid), icon })
    },
    'library.use': async ({ ids, projectId }) => {
      const files = assetLibrary.paths(ids)
      const release = locks.acquire(projectId, 'checkpoint')
      try {
        const result = await assets.import(projectId, files)
        const prints = new Set(z.array(id).parse(ids).map((lid) => assetLibrary.get(lid).fingerprint))
        const relPaths = db.all<{ relPath: string; fingerprint: string }>('SELECT relPath, fingerprint FROM assets WHERE projectId = ?', projectId)
          .filter((a) => prints.has(a.fingerprint)).map((a) => a.relPath)
        return { ...result, skipped: result.skipped.filter((s) => !s.endsWith('already in this project')), relPaths }
      } finally { release() }
    },
    'collections.list': () => assets.collections(),
    'collections.create': ({ name }) => assets.createCollection(name),
    'collections.add': ({ id: cid, assetIds }) => assets.addToCollection(id.parse(cid), assetIds),
    'collections.removeItems': ({ id: cid, assetIds }) => assets.removeFromCollection(id.parse(cid), assetIds),
    'collections.remove': ({ id: cid }) => assets.removeCollection(id.parse(cid)),

    'records.list': ({ kind: k }) => business.list(kind.parse(k)),
    'records.save': ({ kind: k, id: rid, data }) => {
      const recordKind = kind.parse(k)
      // Client work goes public only with the client's permission.
      if (recordKind === 'portfolio') {
        const piece = RECORDS.portfolio.parse(data)
        if (piece.publication === 'published' && !canPublish(piece)) throw new Error('Client work can be marked published only once the client has given permission.')
      }
      return business.save(recordKind, rid === null ? null : id.parse(rid), data)
    },
    'records.remove': async ({ kind: k, id: rid }) => {
      // A style's folder cannot move to the bin while an editor is reading it.
      if (k === 'styles') await trainer.stop(id.parse(rid))
      business.remove(kind.parse(k), id.parse(rid))
    },
    'records.bin': () => business.bin(),
    'storage.usage': () => storage.usage(),
    'capacity.weeks': () => { const c = capacity(); return weekLoads(c.booked, c.today, c.weekly) },
    'capacity.landing': ({ name, type, deadline }) => {
      const c = capacity()
      const typical = typicalHours(c.samples, z.string().max(120).parse(type), c.fallback)
      return landing(c.booked, { name: z.string().max(200).parse(name), hours: typical.hours, deadline: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).parse(deadline), typical }, c.today, c.weekly)
    },
    'storage.tidyPlan': ({ days }) => storage.tidyPlan(z.number().int().min(1).max(3650).parse(days)),
    'storage.tidy': ({ days, keys }) => storage.tidy(z.number().int().min(1).max(3650).parse(days), z.array(z.string().max(2000)).max(5000).parse(keys)),
    'storage.archive': ({ id: pid }) => leaveAlone(id.parse(pid), () => storage.archive(pid)),
    'storage.archives': () => storage.archives(),
    'storage.restore': ({ path }) => storage.restore(z.string().min(3).max(1000).parse(path)),
    'records.restore': ({ kind: k, id: rid }) => business.restore(kind.parse(k), id.parse(rid)),
    'records.purge': ({ kind: k, id: rid }) => business.purge(kind.parse(k), id.parse(rid)),
    'business.finance': ({ month }) => business.finance(z.string().regex(/^\d{4}-\d{2}$/).parse(month), durations()),
    'business.analysis': () => business.analysis(),
    'business.reminders': ({ days }) => business.reminders(z.number().int().min(0).max(60).parse(days)),
    'portfolio.fromProject': ({ projectId }) => business.fromProject(id.parse(projectId), renders.list()),
    'portfolio.attach': async ({ id: pid, field }) => {
      const kindOf = z.enum(['thumbnail', 'preview']).parse(field)
      const result = await dialog.showOpenDialog(window()!, {
        title: kindOf === 'thumbnail' ? 'Choose a thumbnail image' : 'Choose a preview video', properties: ['openFile'],
        filters: [kindOf === 'thumbnail' ? { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] } : { name: 'Videos', extensions: ['mp4', 'mov', 'webm', 'm4v'] }]
      })
      return result.canceled || !result.filePaths[0] ? null : business.attach(id.parse(pid), kindOf, result.filePaths[0])
    },
    'styles.addExamples': async ({ id: sid, paths }) => {
      if (paths?.length) return business.addStyleExamples(id.parse(sid), paths)
      const result = await dialog.showOpenDialog(window()!, {
        title: 'Add references for this style', properties: ['openFile', 'multiSelections'],
        filters: [{ name: 'Videos and images', extensions: ['mp4', 'mov', 'webm', 'm4v', 'png', 'jpg', 'jpeg', 'webp', 'gif'] }]
      })
      return result.canceled || !result.filePaths.length ? null : business.addStyleExamples(id.parse(sid), result.filePaths.slice(0, 60))
    },
    'styles.removeExample': ({ id: sid, exampleId }) => business.removeStyleExample(id.parse(sid), id.parse(exampleId)),
    'styles.edit': ({ id: sid, patch }) => business.editStyle(id.parse(sid), patch),
    'styles.train': ({ id: sid, editorId }) => trainer.train(id.parse(sid), by(editorId)),
    'styles.stop': ({ id: sid }) => trainer.stop(id.parse(sid)),
    'styles.running': () => trainer.running(),
    'styles.answer': ({ id: sid, values, editorId }) => trainer.answer(id.parse(sid), z.record(z.string(), z.string().max(1000)).parse(values), by(editorId)),
    'styles.decide': ({ id: sid, on }) => trainer.decide(id.parse(sid), on),
    'styles.versions': ({ id: sid }) => business.styleVersions(id.parse(sid)),
    'styles.reveal': ({ id: sid }) => shell.showItemInFolder(join(business.styleFolder(id.parse(sid)), 'STYLE.md')),
    'styles.restore': ({ id: sid, versionId }) => business.restoreStyleVersion(id.parse(sid), z.string().max(60).parse(versionId)),
    'parts.list': () => ({ parts: parts.list().map((p) => parts.view(p)), uploads: parts.uploads().map((u) => parts.uploadView(u)), categories: parts.categories(), queue: parts.queue(), progress: partsTrainer.running() }),
    'compose.get': ({ projectId }) => { const pid = id.parse(projectId); return composer.has(pid) ? composer.open(pid) : null },
    'compose.do': ({ projectId, op }) => composer.do(id.parse(projectId), z.looseObject({ do: z.enum(COMPOSE_OPS) }).parse(op) as ComposeOp),
    'compose.shapes': ({ projectId }) => composer.shapes(id.parse(projectId)),
    'compose.spots': ({ projectId }) => composer.has(id.parse(projectId)) ? wordSpots(window(), (url) => previews.owns(url)) : [],
    'parts.create': ({ name, category }) => parts.view(parts.create(name, category)),
    'parts.update': ({ id: pid, patch }) => parts.view(parts.update(id.parse(pid), z.object({ name: z.string().optional(), category: z.string().optional() }).parse(patch))),
    'parts.remove': async ({ id: pid }) => { const part = id.parse(pid); await partsTrainer.change(part, null, () => parts.remove(part)) },
    'parts.retry': ({ id: pid, exampleId, editorId }) => partsTrainer.retry(id.parse(pid), exampleId ? id.parse(exampleId) : null, by(editorId)),
    'parts.learn': async ({ id: pid, on, editorId }) => { const part = id.parse(pid); if (on) partsTrainer.learn(part, by(editorId)); else await partsTrainer.unlearn(part) },
    'parts.approve': ({ id: pid }) => parts.view(parts.approve(id.parse(pid))),
    'parts.note': ({ id: pid, note, editorId }) => { const chosen = by(editorId), part = parts.addNote(id.parse(pid), note); partsTrainer.learn(part.id, chosen); return parts.view(parts.get(part.id)) },
    'parts.categories': ({ from, to }) => parts.setCategories({ from, to }),
    'parts.upload': async ({ paths, partId, editorId }) => {
      const splitter = by(editorId)
      let chosen = paths
      if (!chosen?.length) {
        const result = await dialog.showOpenDialog(window()!, { title: 'Add videos', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Videos', extensions: ['mp4', 'mov', 'webm', 'm4v'] }] })
        if (result.canceled || !result.filePaths.length) return null
        chosen = result.filePaths
      }
      return (await intake.add(chosen.slice(0, 20), partId ? id.parse(partId) : null, splitter)).map((u) => parts.uploadView(u))
    },
    'parts.uploadRetry': ({ id: uid, editorId }) => intake.retry(id.parse(uid), by(editorId)),
    'parts.uploadRemove': async ({ id: uid }) => intake.remove(id.parse(uid)),
    'parts.piece': ({ id: uid, pieceId, patch }) => parts.uploadView(intake.edit(id.parse(uid), pieceId, patch)),
    'parts.pieceJoin': ({ id: uid, pieceId }) => parts.uploadView(intake.join(id.parse(uid), pieceId)),
    'parts.pieceAdd': ({ id: uid, start, duration }) => parts.uploadView(intake.addPiece(id.parse(uid), start, start + duration)),
    'parts.accept': async ({ id: uid, ids }) => (await intake.accept(id.parse(uid), ids)).map((p) => parts.view(p)),
    'parts.exampleMove': async ({ id: pid, exampleId, to }) => { const part = id.parse(pid), example = id.parse(exampleId), target = id.parse(to); await partsTrainer.change(part, example, () => parts.moveExample(example, part, target)) },
    'parts.exampleRemove': async ({ id: pid, exampleId }) => { const part = id.parse(pid), example = id.parse(exampleId); await partsTrainer.change(part, example, () => parts.removeExample(part, example)) },
    'parts.pause': () => partsTrainer.pause(),
    'parts.resume': () => partsTrainer.resume(),
    'parts.carryOn': ({ from, editorId }) => partsTrainer.carryOn(z.string().max(40).parse(from), by(editorId)),
    'outreach.import': async () => {
      const result = await dialog.showOpenDialog(window()!, { title: 'Import prospects from CSV', properties: ['openFile'], filters: [{ name: 'CSV', extensions: ['csv'] }] })
      if (result.canceled || !result.filePaths[0]) return null
      if (statSync(result.filePaths[0]).size > 20e6) throw new Error('That CSV is over 20 MB.')
      return business.importProspects(readFileSync(result.filePaths[0], 'utf8'))
    },
    'outreach.importSheet': async ({ url }) => {
      const csvUrl = sheetCsvUrl(z.string().max(600).parse(url))
      if (!csvUrl) throw new Error('Paste a Google Sheets link (docs.google.com/spreadsheets/…).')
      const response = await net.fetch(csvUrl, { redirect: 'follow', credentials: 'omit', cache: 'no-store' })
      if (!sheetHostAllowed(new URL(response.url).hostname)) throw new Error('The sheet link went somewhere unexpected, so it was not read.')
      if (!response.ok) throw new Error(response.status === 404 ? 'That sheet was not found.' : `Google Sheets answered ${response.status}.`)
      const type = response.headers.get('content-type') ?? ''
      // A private sheet answers with a sign-in page instead of CSV.
      if (!/text\/csv|text\/plain|application\/octet-stream/.test(type)) throw new Error('The sheet is not readable without signing in. In Google Sheets choose File › Share › Publish to web, pick the tab and CSV, then paste that link. Or share it as “Anyone with the link can view”.')
      const text = await response.text()
      if (text.length > 20e6) throw new Error('That sheet is over 20 MB.')
      return business.importProspects(text)
    },
    'invoices.pdf': async ({ id: iid }) => {
      const invoice = business.get('invoices', id.parse(iid))
      const client = invoice.clientId ? business.list('clients').find((c) => c.id === invoice.clientId) ?? null : null
      const project = invoice.projectId ? projects.list().find((p) => p.id === invoice.projectId)?.name ?? null : null
      // Payments may be in another currency: convert through GBP using each record's own rate.
      const linked = business.list('payments').filter((p) => p.invoiceId === invoice.id)
      const paid = linked.reduce((n, p) => n + (p.currency === invoice.currency ? p.amount : invoice.rate > 0 ? gbp(p) / invoice.rate : 0), 0)
      const s = settings.get()
      const html = invoiceHtml({
        invoice, client, project, paid,
        business: { name: s.businessName, email: s.businessEmail, website: s.businessWebsite, address: s.businessAddress, paymentDetails: s.paymentDetails, footer: s.invoiceFooter }
      })
      const folder = join(s.exportsDir, 'Invoices')
      mkdirSync(folder, { recursive: true })
      return savePdf(html, 'Save invoice as PDF', join(folder, invoiceFileName({ invoice, client })))
    },
    'proposals.pdf': async ({ id: pid }) => {
      const proposal = business.get('proposals', id.parse(pid))
      const s = settings.get()
      let html = proposalHtml(proposal, { name: s.businessName, email: s.businessEmail, website: s.businessWebsite, proof: s.outreach.proof }, new Date().toISOString().slice(0, 10))
      // Attached case studies follow as their own pages (W6); one that can no longer be shown is left out.
      const studies = proposal.caseStudies.flatMap((pid) => { try { return [caseStudyPage(business.caseStudy(pid), caseBusiness())] } catch { return [] } })
      if (studies.length) {
        html = html.replace("style-src 'unsafe-inline'\">", "style-src 'unsafe-inline'; img-src data:\">")
          .replace('</style></head>', `${CASE_STUDY_STYLE}</style></head>`)
          .replace(/<\/body>/, `${studies.join('\n')}</body>`)
      }
      const folder = join(s.exportsDir, 'Proposals')
      mkdirSync(folder, { recursive: true })
      return savePdf(html, 'Save proposal as PDF', join(folder, proposalFileName(proposal)))
    },
    'portfolio.caseStudyPdf': async ({ id: pid }) => {
      const study = business.caseStudy(id.parse(pid))
      const folder = join(settings.get().exportsDir, 'Case studies')
      mkdirSync(folder, { recursive: true })
      return savePdf(caseStudyHtml(study, caseBusiness()), 'Save case study as PDF', join(folder, caseStudyFileName(study.title)))
    },
    'proposals.accept': ({ id: pid, chosen }) => business.acceptProposal(id.parse(pid), z.number().int().min(0).max(3).parse(chosen)),
    'invoices.balance': ({ projectId }) => business.balanceFor(id.parse(projectId)),
    'invoices.draftBalance': ({ projectId }) => {
      const invoice = business.draftBalanceInvoice(id.parse(projectId))
      return invoice && { id: invoice.id, number: invoice.number, amount: invoice.amount }
    },
    'outreach.export': async () => {
      const result = await dialog.showSaveDialog(window()!, {
        title: 'Export prospects', defaultPath: join(app.getPath('documents'), `made-studio-prospects-${new Date().toISOString().slice(0, 10)}.csv`),
        filters: [{ name: 'CSV', extensions: ['csv'] }]
      })
      if (result.canceled || !result.filePath) return null
      // Always a file the user chose in the dialog; nothing else is written.
      writeFileSync(result.filePath, `\uFEFF${business.exportProspects()}`)
      return result.filePath
    },
    'ai.readListing': async ({ id: oid, editorId }) => {
      const current = business.get('opportunities', id.parse(oid))
      if (!current.message.trim()) throw new Error('Paste the original message first.')
      const answer = await asker.ask(listingPrompt(current, vocabulary(business.list('opportunities'))), { editorId: by(editorId) })
      const { next, filled } = mergeListing(current, answer.text)
      return { record: business.save('opportunities', current.id, next), filled, editor: answer.editor }
    },
    'ai.application': async ({ id: oid, editorId }) => {
      const current = business.get('opportunities', id.parse(oid))
      const pieces = business.list('portfolio').filter((p) => p.publication !== 'draft' && canPublish(p))
      const answer = await asker.ask(applicationPrompt(current, pieces, businessInfo()), { editorId: by(editorId) })
      const draft = readApplication(answer.text, pieces.map((p) => p.id))
      return { record: business.save('opportunities', current.id, { ...current, draft: draft.message, portfolioIds: draft.pieces }), why: draft.why, editor: answer.editor }
    },
    'ai.research': async ({ id: pid, web, editorId }) => {
      const current = business.get('prospects', id.parse(pid))
      const answer = await asker.ask(researchPrompt(current, !!web), { editorId: by(editorId), web: !!web })
      return { record: business.save('prospects', current.id, { ...current, research: answer.text.slice(0, 20_000) }), editor: answer.editor }
    },
    'ai.outreach': async ({ id: pid, editorId }) => {
      const current = business.get('prospects', id.parse(pid))
      const pieces = business.list('portfolio').filter((p) => p.publication !== 'draft' && canPublish(p))
      const answer = await asker.ask(outreachPrompt(current, pieces, businessInfo(), settings.get().outreach), { editorId: by(editorId) })
      return { record: business.save('prospects', current.id, { ...current, draft: answer.text.slice(0, 20_000) }), editor: answer.editor }
    },
    'ai.leads': async ({ web, focus, editorId }) => {
      const existing = business.list('prospects').map((p) => p.company)
      const answer = await asker.ask(leadsPrompt(settings.get().outreach, existing, z.string().max(300).parse(focus ?? ''), !!web), { editorId: by(editorId), web: !!web })
      return { leads: readLeads(answer.text), editor: answer.editor }
    },
    'outreach.addLeads': ({ leads }) => business.addLeads(z.array(leadSuggestion).max(20).parse(leads)),
    'outreach.won': ({ id: pid }) => business.winProspect(id.parse(pid)),
    'ai.caseStudy': async ({ id: pid, editorId }) => {
      const piece = business.get('portfolio', id.parse(pid))
      let project = null
      if (piece.projectId) try { project = projects.get(piece.projectId) } catch { /* removed */ }
      const results = resultsFor(business.list('results'), piece)
      const answer = await asker.ask(caseStudyPrompt(piece, project, results, businessInfo()), { editorId: by(editorId) })
      return { record: business.save('portfolio', piece.id, readCaseStudy(piece, answer.text)), editor: answer.editor }
    },
    'ai.proposal': async ({ id: pid, editorId }) => {
      const current = business.get('proposals', id.parse(pid))
      const prospect = current.prospectId ? business.list('prospects').find((p) => p.id === current.prospectId) ?? null : null
      const client = current.clientId ? business.list('clients').find((c) => c.id === current.clientId) ?? null : null
      const listing = current.opportunityId ? business.list('opportunities').find((o) => o.id === current.opportunityId) ?? null : null
      const answer = await asker.ask(proposalPrompt(current, { prospect, client, listing }, settings.get().outreach, businessInfo()), { editorId: by(editorId) })
      return { record: business.save('proposals', current.id, readProposal(current, answer.text)), editor: answer.editor }
    }
  }
  // Every call is checked at the door before its handler runs (see ipc-input.ts).
  const checked = handlers as Record<string, (input: unknown) => unknown>
  for (const channel of Object.keys(checked)) {
    const handle = checked[channel]
    checked[channel] = (input) => handle(checkInput(channel, input))
  }
  return handlers
}
