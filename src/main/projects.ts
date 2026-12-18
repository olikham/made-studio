import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { cp } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import { z } from 'zod'
import { FORMATS, PROJECT_STATUSES, type FormatId, type Project, type ProjectInput, type ProjectStatus } from '@shared/types'
import { VERSION_INFO, aspectOf, resizeComposition, versionInstruction, versionName, versionSize, type VersionAspect } from '@shared/versions'
import type { Database } from './db'
import type { Checkpoints } from './checkpoints'
import { gsapFile, hyperframesSkills } from './env'
import { hf } from './hyperframes'
import { AGENT_INSTRUCTIONS, NOTES_TEMPLATE } from './instructions'
import { slugify, writeFileAtomic } from './paths'
import type { SettingsStore } from './settings'

const text = z.string().max(20_000)
export const projectInput = z.object({
  name: z.string().trim().min(1, 'Give the project a name').max(120),
  client: text, type: text, description: text, brief: text, direction: text, brand: text,
  platform: z.enum(Object.keys(FORMATS) as [FormatId, ...FormatId[]]),
  width: z.number().int().min(160).max(7680).multipleOf(2, 'Width must be an even number'),
  height: z.number().int().min(160).max(7680).multipleOf(2, 'Height must be an even number'),
  fps: z.number().int().min(1).max(120),
  duration: z.number().min(0.5).max(3600),
  deadline: z.string().max(10),
  price: z.number().min(0).max(10_000_000),
  clientId: z.string().max(40).default(''),
  styleId: z.string().max(40).default(''),
  versionOf: z.string().max(40).default('')
})

interface Row { id: string; dir: string; status: ProjectStatus; data: string; createdAt: string; updatedAt: string }
const toProject = (r: Row): Project => ({ ...({ clientId: '', styleId: '', versionOf: '' } as Pick<ProjectInput, 'clientId' | 'styleId' | 'versionOf'>), ...(JSON.parse(r.data) as ProjectInput), id: r.id, dir: r.dir, status: r.status, createdAt: r.createdAt, updatedAt: r.updatedAt })

/** HTML files under a folder (scene compositions). */
function htmlFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? htmlFiles(join(dir, e.name)) : e.name.endsWith('.html') ? [join(dir, e.name)] : [])
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** Adapt the official blank starter to this project's format. */
export function adaptStarter(html: string, input: ProjectInput): string {
  const { width, height, duration, fps, name } = input
  return html
    .replace(/ data-resolution="[^"]*"/, '')
    .replace(/content="width=\d+, height=\d+"/, `content="width=${width}, height=${height}"`)
    .replace(/(html,\s*body\s*\{[^}]*?width:\s*)\d+px/, `$1${width}px`)
    .replace(/(html,\s*body\s*\{[^}]*?height:\s*)\d+px/, `$1${height}px`)
    .replace(/https:\/\/cdn\.jsdelivr\.net\/npm\/gsap@[^"]+\/gsap\.min\.js/, 'assets/vendor/gsap.min.js')
    .replace(/data-width="\d+"/, `data-width="${width}"`)
    .replace(/data-height="\d+"/, `data-height="${height}"\n      data-fps="${fps}"`)
    .replace(/data-duration="10"/g, `data-duration="${duration}"`)
    .replace(/>Title</, () => `>${escapeHtml(name)}<`)
}

/** Pure: the standard project brief written when a project is created. */
export function briefFile(p: ProjectInput, business: boolean): string {
  const section = (title: string, body: string) => `## ${title}\n${body.trim() || '_Not given._'}\n`
  const facts = [
    ...(business ? [['Client', p.client || 'Not given']] : []), ['Project type', p.type || 'Not given'], ['Canvas', `${p.width}×${p.height}, ${p.fps} fps, ${p.duration}s`],
    ['Deadline', p.deadline || 'None'], ...(business ? [['Price', p.price ? `£${p.price}` : 'Not set']] : [])
  ].map(([k, v]) => `- **${k}:** ${v}`).join('\n')
  return [`# Brief: ${p.name}`, '', facts, '', section(business ? 'Client brief and script' : 'Brief and script', p.brief), section('Desired style', p.direction), section('Brand guidelines', p.brand),
    section('Description', p.description), '_Written by Made Studio when the project was created. Edit it freely; it is a record of what was asked for._', ''].join('\n')
}

export class Projects {
  constructor(private db: Database, private settings: SettingsStore, private checkpoints: Checkpoints) {}

  list(): Project[] {
    return this.db.all<Row>('SELECT * FROM projects ORDER BY updatedAt DESC').map(toProject)
  }
  get(id: string): Project {
    const row = this.db.get<Row>('SELECT * FROM projects WHERE id = ?', id)
    if (!row) throw new Error('That project no longer exists.')
    return toProject(row)
  }
  require(id: string): Project {
    const project = this.get(id)
    if (!existsSync(join(project.dir, 'index.html'))) {
      throw new Error(`The project folder is missing or has no index.html: ${project.dir}`)
    }
    return project
  }

  freeDir(root: string, name: string): string {
    const base = join(root, slugify(name))
    let dir = base
    for (let n = 2; existsSync(dir) || this.db.get('SELECT 1 FROM projects WHERE dir = ?', dir); n++) dir = `${base}-${n}`
    return dir
  }

  private insert(dir: string, input: ProjectInput, status: ProjectStatus): Project {
    const id = randomUUID()
    const now = new Date().toISOString()
    this.db.run('INSERT INTO projects(id, dir, status, data, createdAt, updatedAt) VALUES(?,?,?,?,?,?)', id, dir, status, JSON.stringify(input), now, now)
    const project = this.get(id)
    this.writeManifest(project)
    return project
  }

  writeManifest(project: Project): void {
    if (!existsSync(project.dir)) return
    const assets = this.db.all('SELECT relPath, kind, sourcePath, fingerprint, licence FROM assets WHERE projectId = ?', project.id)
    mkdirSync(join(project.dir, 'studio'), { recursive: true })
    const { dir: _dir, ...config } = project
    writeFileAtomic(join(project.dir, 'studio', 'project.json'), JSON.stringify({ schema: 1, ...config, media: assets }, null, 2))
  }

  /** Agent instructions and official HyperFrames skills. Existing files are never overwritten. */
  private async equip(dir: string): Promise<void> {
    mkdirSync(join(dir, 'studio'), { recursive: true })
    const notes = join(dir, 'studio', 'NOTES.md')
    if (!existsSync(notes)) writeFileAtomic(notes, NOTES_TEMPLATE)
    for (const base of ['.claude', '.agents']) {
      const target = join(dir, base, 'skills')
      if (!existsSync(join(target, 'hyperframes'))) await cp(hyperframesSkills, target, { recursive: true, force: false })
    }
  }

  /** `template` copies a saved template's files over the new project before the first checkpoint. */
  async create(raw: ProjectInput, template?: (dir: string) => Promise<void>, label = template ? 'Project created from a template' : 'Project created'): Promise<Project> {
    const input = projectInput.parse(raw)
    const root = this.settings.get().projectsRoot
    mkdirSync(root, { recursive: true })
    const dir = this.freeDir(root, input.name)
    const orientation = input.width === input.height ? 'square' : input.width > input.height ? 'landscape' : 'portrait'
    const slug = relative(root, dir)
    const result = await hf(['init', slug, '--non-interactive', '--skip-skills', '--resolution', orientation], { cwd: root, timeoutMs: 180_000 })
    const index = join(dir, 'index.html')
    if (!existsSync(index)) {
      throw new Error(`HyperFrames could not create the project. ${(result.stderr || result.stdout).trim().slice(-600)}`)
    }
    for (const folder of ['assets/vendor', 'assets/video', 'assets/images', 'assets/audio', 'assets/fonts', 'compositions', 'renders']) {
      mkdirSync(join(dir, folder), { recursive: true })
    }
    copyFileSync(gsapFile, join(dir, 'assets', 'vendor', 'gsap.min.js'))
    writeFileAtomic(index, adaptStarter(readFileSync(index, 'utf8'), input))
    if (this.settings.get().automation.briefFile) {
      mkdirSync(join(dir, 'studio'), { recursive: true })
      writeFileAtomic(join(dir, 'studio', 'BRIEF.md'), briefFile(input, this.settings.get().businessTools))
    }
    if (template) await template(dir)
    writeFileAtomic(join(dir, 'CLAUDE.md'), AGENT_INSTRUCTIONS)
    writeFileAtomic(join(dir, 'AGENTS.md'), AGENT_INSTRUCTIONS)
    await this.equip(dir)
    const project = this.insert(dir, input, 'brief')
    await this.checkpoints.save(project.id, dir, label)
    return project
  }

  /** Register an existing HyperFrames project in place; nothing is copied or overwritten. */
  async import(path: string): Promise<Project> {
    const dir = resolve(path)
    const index = join(dir, 'index.html')
    if (!existsSync(index)) throw new Error('That folder has no index.html, so it is not a HyperFrames project.')
    const html = readFileSync(index, 'utf8')
    const root = /<[^>]*data-composition-id[^>]*>/.exec(html)?.[0]
    if (!root) throw new Error('index.html has no data-composition-id root, so it is not a HyperFrames composition.')
    if (this.db.get('SELECT 1 FROM projects WHERE lower(dir) = lower(?)', dir)) throw new Error('That project is already in Made Studio.')
    const attr = (name: string, fallback: number) => Number(new RegExp(`${name}="([\\d.]+)"`).exec(root)?.[1] ?? fallback)
    for (const file of ['CLAUDE.md', 'AGENTS.md']) {
      if (!existsSync(join(dir, file))) writeFileAtomic(join(dir, file), AGENT_INSTRUCTIONS)
    }
    await this.equip(dir)
    const project = this.insert(dir, {
      name: dir.split(sep).pop() ?? 'Imported project', client: '', type: '', description: '', brief: '', direction: '', brand: '',
      platform: 'custom',
      width: attr('data-width', 1920), height: attr('data-height', 1080),
      fps: attr('data-fps', 30), duration: attr('data-duration', 10), deadline: '', price: 0, clientId: '', styleId: ''
    }, 'editing')
    await this.checkpoints.save(project.id, dir, 'Imported into Made Studio')
    return project
  }

  update(id: string, patch: Partial<ProjectInput> & { status?: ProjectStatus }): Project {
    const current = this.get(id)
    const { status, ...fields } = patch
    const { id: _i, dir: _d, status: _s, createdAt: _c, updatedAt: _u, ...data } = current
    const next = projectInput.parse({ ...data, ...fields })
    const nextStatus = status ? z.enum(PROJECT_STATUSES).parse(status) : current.status
    this.db.run('UPDATE projects SET data = ?, status = ?, updatedAt = ? WHERE id = ?', JSON.stringify(next), nextStatus, new Date().toISOString(), id)
    const project = this.get(id)
    this.writeManifest(project)
    this.followBrief(current, project)
    return project
  }

  /** A brief filled in after the video was made still reaches studio/BRIEF.md, unless someone has edited that file. */
  private followBrief(before: Project, after: Project): void {
    const file = join(after.dir, 'studio', 'BRIEF.md')
    let text: string
    try { text = readFileSync(file, 'utf8') } catch { return }
    for (const business of [true, false]) if (text === briefFile(before, business)) {
      const next = briefFile(after, this.settings.get().businessTools)
      if (next !== text) writeFileAtomic(file, next)
      return
    }
  }

  touch(id: string): void {
    this.db.run('UPDATE projects SET updatedAt = ? WHERE id = ?', new Date().toISOString(), id)
  }

  async duplicate(id: string): Promise<Project> {
    const source = this.require(id)
    // A copy is its own project: it is not a version of anything.
    return this.copy(source, { name: `${source.name} copy`.slice(0, 120), versionOf: '' }, `Duplicated from ${source.name}`)
  }

  /**
   * A platform version (W2): a linked copy at the new frame. Made Studio sets the canvas; the editor
   * reflows the scenes from the brief the caller sends. A version of a version links to the original.
   */
  async makeVersion(id: string, aspect: VersionAspect): Promise<{ project: Project; instruction: string }> {
    const source = this.require(id)
    let original = source
    if (source.versionOf) try { original = this.require(source.versionOf) } catch { /* the original was removed: version this one */ }
    if (aspectOf(original.width, original.height) === aspect) throw new Error(`${original.name} is already ${VERSION_INFO[aspect].label}.`)
    const existing = this.list().find((p) => p.versionOf === original.id && aspectOf(p.width, p.height) === aspect)
    if (existing) throw new Error(`There is already a ${VERSION_INFO[aspect].label} version: ${existing.name}.`)
    const to = versionSize(aspect, original)
    const from = { width: original.width, height: original.height }
    const info = VERSION_INFO[aspect]
    const project = await this.copy(original, {
      name: versionName(original.name, aspect), versionOf: original.id, ...to,
      platform: info.platform === 'custom' || FORMATS[info.platform].width === to.width ? info.platform : 'custom'
    }, `${info.label} version of ${original.name}`, (dir) => {
      // Its scenes are rearranged for the new shape by an editor, so it opens there and not in Compose.
      rmSync(join(dir, 'studio', 'compose.json'), { force: true })
      const files = [join(dir, 'index.html'), ...htmlFiles(join(dir, 'compositions'))]
      for (const file of files) if (existsSync(file)) writeFileAtomic(file, resizeComposition(readFileSync(file, 'utf8'), from, to))
    })
    return { project, instruction: versionInstruction({ name: original.name, aspect, from, to }) }
  }

  private async copy(source: Project, patch: Partial<ProjectInput>, label: string, prepare?: (dir: string) => void): Promise<Project> {
    const name = patch.name ?? source.name
    const dir = this.freeDir(this.settings.get().projectsRoot, name)
    const skip = new Set(['renders', '.hyperframes', '.studio', 'node_modules', '.git'])
    await cp(source.dir, dir, { recursive: true, filter: (from) => !skip.has(relative(source.dir, from).split(sep)[0]) })
    mkdirSync(join(dir, 'renders'), { recursive: true })
    // Scenes arranged for other shapes took an editor's time, and belong to the scenes that were copied.
    const fits = join(source.dir, '.studio', 'fits')
    if (existsSync(fits)) await cp(fits, join(dir, '.studio', 'fits'), { recursive: true })
    const { id: _i, dir: _d, status: _s, createdAt: _c, updatedAt: _u, ...data } = source
    prepare?.(dir)
    const copy = this.insert(dir, { ...data, ...patch, name }, 'planning')
    for (const row of this.db.all<Record<string, string | number | null>>('SELECT * FROM assets WHERE projectId = ?', source.id)) {
      this.db.run(
        'INSERT INTO assets(id,projectId,name,kind,relPath,sourcePath,size,width,height,duration,fingerprint,favourite,licence,createdAt) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        randomUUID(), copy.id, row.name, row.kind, row.relPath, row.sourcePath, row.size, row.width, row.height, row.duration, row.fingerprint, row.favourite, row.licence, row.createdAt
      )
    }
    this.writeManifest(copy)
    await this.checkpoints.save(copy.id, dir, label)
    return copy
  }

  forget(id: string): void {
    this.db.run('DELETE FROM projects WHERE id = ?', id)
  }
}
